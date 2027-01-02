'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDatabase, runInTransaction } = require('./db');
const { generateSessionToken, hashToken } = require('./security');
const { AdOutbox } = require('./ad-outbox');

const COOKIE_NAME = 'chengtao_sid';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FREE_SHIPPING_THRESHOLD_CENTS = 9900;
const FLAT_SHIPPING_CENTS = 800;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_UPLOAD_BODY_BYTES = 4 * 1024 * 1024;
const MAX_UPLOAD_FILE_BYTES = 2 * 1024 * 1024;
const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const AD_UID_PATTERN = /^u_[a-f0-9]{24}$/;
const AD_CLICK_COOKIE = 'chengtao_ad_click';
const AD_CLICK_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const AD_CLICK_TTL_SECONDS = 7 * 24 * 60 * 60;

// 橙淘作为 OAuth 客户端连接 WX 目录里的模拟微信开放平台。
const WECHAT_STATE_COOKIE = 'chengtao_wx_state';
const WECHAT_STATE_TTL_MS = 10 * 60 * 1000;
const WECHAT_FETCH_TIMEOUT_MS = 8000;
const WECHAT_RETURN_PATHS = new Set(['/', '/cart', '/orders', '/merchant']);
const DEFAULT_WECHAT_BASE_URL = 'http://127.0.0.1:8090';
const DEFAULT_WECHAT_CLIENT_ID = 'chengtao-demo-app';
const DEFAULT_WECHAT_CLIENT_SECRET = 'chengtao-demo-secret-2026';
const DEFAULT_AD_KEY = 'tb';
const DEFAULT_AD_SECRET = 'tb-member-dev-secret-2026';

const SORTS = {
  default: 'p.sales DESC, p.rating DESC, p.id ASC',
  sales: 'p.sales DESC, p.id ASC',
  price_asc: 'p.price_cents ASC, p.id ASC',
  price_desc: 'p.price_cents DESC, p.id ASC',
  rating: 'p.rating DESC, p.review_count DESC, p.id ASC',
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const PRODUCT_COLUMNS = `
  p.id, p.merchant_id AS merchantId, m.shop_name AS merchantName,
  p.title, p.subtitle, p.description,
  p.category_id AS categoryId, c.slug AS categorySlug, c.name AS categoryName,
  p.price_cents AS priceCents, p.original_price_cents AS originalPriceCents,
  p.stock, p.sales, p.rating, p.review_count AS reviewCount,
  p.badge, p.keywords, p.image, p.status,
  p.created_at AS createdAt, p.updated_at AS updatedAt
`;
const PRODUCT_JOINS = 'JOIN categories c ON c.id = p.category_id JOIN merchants m ON m.id = p.merchant_id';

const USER_WITH_MERCHANT_SELECT = `
  SELECT u.id, u.wx_unionid AS wxUnionid, u.wx_openid AS wxOpenid, u.ad_uid AS adUid,
         u.nickname, u.avatar_color AS avatarColor, u.created_at AS createdAt, u.last_login_at AS lastLoginAt,
         wa.nickname AS wechatNickname, wa.openid AS wechatOpenid,
         m.id AS merchantId, m.shop_name AS merchantShopName, m.description AS merchantDescription,
         m.status AS merchantStatus, m.bind_status AS merchantBindStatus, m.bind_error AS merchantBindError
  FROM users u
  LEFT JOIN wechat_accounts wa ON wa.user_id = u.id
  LEFT JOIN merchants m ON m.wx_unionid = u.wx_unionid
`;

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', body.length);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

function appendSetCookie(res, cookie) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) res.setHeader('Set-Cookie', cookie);
  else if (Array.isArray(existing)) res.setHeader('Set-Cookie', [...existing, cookie]);
  else res.setHeader('Set-Cookie', [String(existing), cookie]);
}

function normalizeHttpUrl(raw, label) {
  let parsed;
  try {
    parsed = new URL(String(raw || '').trim());
  } catch {
    throw new Error(`${label} 必须是有效的 http(s) 地址`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label} 必须是有效的 http(s) 地址`);
  }
  return String(raw).trim().replace(/\/+$/, '');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

async function readJsonBody(req, options = {}) {
  const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_BODY_BYTES;
  const declared = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, '请求内容过大');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new HttpError(413, '请求内容过大');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    if (options.allowEmpty) return {};
    throw new HttpError(400, '请求内容不能为空');
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(400, '请求内容不是有效的 JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  return data;
}

function serializeMerchant(row) {
  return {
    id: Number(row.id),
    shopName: row.shop_name,
    description: row.description || '',
    status: row.status,
    bindStatus: row.bind_status,
    bindError: row.bind_error || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeUser(row) {
  const wechatNickname = row.wechatNickname ?? row.wechat_nickname ?? row.nickname ?? null;
  const nickname = row.nickname ?? wechatNickname ?? '';
  const merchantId = row.merchantId ?? row.merchant_id ?? null;
  return {
    id: Number(row.id),
    adUid: row.adUid || row.ad_uid || null,
    nickname,
    displayName: wechatNickname || nickname || '微信用户',
    avatarColor: row.avatarColor ?? row.avatar_color ?? '#4b5de6',
    loginProvider: 'wechat',
    wechat: wechatNickname ? { nickname: wechatNickname } : null,
    merchant: merchantId
      ? {
          id: Number(merchantId),
          shopName: row.merchantShopName ?? row.shop_name,
          description: row.merchantDescription ?? row.description ?? '',
          status: row.merchantStatus ?? row.status,
          bindStatus: row.merchantBindStatus ?? row.bind_status,
          bindError: row.merchantBindError ?? row.bind_error ?? null,
        }
      : null,
  };
}

function normalizeWechatProfile(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const openid = typeof payload.openid === 'string' ? payload.openid.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(openid)) return null;

  let unionid = null;
  if (payload.unionid !== undefined && payload.unionid !== null) {
    if (typeof payload.unionid !== 'string') return null;
    const candidate = payload.unionid.trim();
    if (candidate) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(candidate)) return null;
      unionid = candidate;
    }
  }

  const nickname = typeof payload.nickname === 'string' ? payload.nickname.trim() : '';
  if (!nickname || nickname.length > 40) return null;
  const avatarColor =
    typeof payload.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(payload.avatarColor)
      ? payload.avatarColor
      : '#07c160';
  const rawAdUid = typeof payload.ad_uid === 'string' ? payload.ad_uid.trim() : payload.adUid;
  const adUid = typeof rawAdUid === 'string' && AD_UID_PATTERN.test(rawAdUid.trim()) ? rawAdUid.trim() : null;
  return { openid, unionid, nickname, avatarColor, adUid };
}

function serializeProduct(row) {
  return {
    id: Number(row.id),
    merchantId: Number(row.merchantId),
    merchantName: row.merchantName,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    categoryId: Number(row.categoryId),
    categorySlug: row.categorySlug,
    categoryName: row.categoryName,
    priceCents: Number(row.priceCents),
    originalPriceCents:
      row.originalPriceCents === null || row.originalPriceCents === undefined
        ? null
        : Number(row.originalPriceCents),
    stock: Number(row.stock),
    sales: Number(row.sales),
    rating: Number(row.rating),
    reviewCount: Number(row.reviewCount),
    badge: row.badge || '',
    keywords: row.keywords || '',
    image: row.image,
    status: row.status || 'on',
    createdAt: row.createdAt || null,
    updatedAt: row.updatedAt || null,
  };
}

function parsePathId(raw) {
  if (!/^\d+$/.test(String(raw))) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function readQueryInt(raw, fallback, min, max, message) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(String(raw))) throw new HttpError(400, message);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new HttpError(400, message);
  }
  return value;
}

function readBodyInt(value, message, min = 1, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, message);
  }
  return value;
}

function parsePriceQuery(raw, label) {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  if (!/^\d+(\.\d{1,4})?$/.test(text)) {
    throw new HttpError(400, `${label}参数无效`);
  }
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 10000000) {
    throw new HttpError(400, `${label}参数无效`);
  }
  return Math.round(value * 100);
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function readText(value, label, min, max) {
  if (typeof value !== 'string') throw new HttpError(400, `请输入${label}`);
  const text = value.trim();
  if (text.length < min || text.length > max) {
    throw new HttpError(400, `${label}长度需为 ${min === 0 ? `0-${max}` : `${min}-${max}`} 个字符`);
  }
  return text;
}

function getCart(db, userId) {
  const rows = db
    .prepare(
      `SELECT ci.id AS itemId, ci.product_id AS productId, ci.quantity, ci.selected,
              p.title, p.subtitle, p.price_cents AS priceCents, p.merchant_id AS merchantId,
              p.original_price_cents AS originalPriceCents, p.image, p.stock,
              c.name AS categoryName
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       JOIN categories c ON c.id = p.category_id
       WHERE ci.user_id = ? AND p.status = 'on'
       ORDER BY ci.id DESC`,
    )
    .all(userId);

  const items = rows.map((row) => ({
    id: Number(row.itemId),
    productId: Number(row.productId),
    merchantId: Number(row.merchantId),
    quantity: Number(row.quantity),
    selected: Boolean(row.selected),
    title: row.title,
    subtitle: row.subtitle,
    priceCents: Number(row.priceCents),
    originalPriceCents:
      row.originalPriceCents === null || row.originalPriceCents === undefined
        ? null
        : Number(row.originalPriceCents),
    image: row.image,
    stock: Number(row.stock),
    categoryName: row.categoryName,
    lineTotalCents: Number(row.priceCents) * Number(row.quantity),
  }));

  const selected = items.filter((item) => item.selected && item.stock > 0);
  const subtotalCents = selected.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const shippingCents =
    subtotalCents === 0
      ? 0
      : subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
        ? 0
        : FLAT_SHIPPING_CENTS;

  return {
    items,
    summary: {
      totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
      selectedCount: selected.length,
      selectedQuantity: selected.reduce((sum, item) => sum + item.quantity, 0),
      subtotalCents,
      shippingCents,
      totalCents: subtotalCents + shippingCents,
      freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
      amountToFreeShippingCents:
        subtotalCents > 0 && subtotalCents < FREE_SHIPPING_THRESHOLD_CENTS
          ? FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents
          : 0,
    },
  };
}

function getOrderById(db, orderId) {
  const row = db
    .prepare(
      `SELECT id, order_no AS orderNo, status, subtotal_cents AS subtotalCents,
              shipping_cents AS shippingCents, total_cents AS totalCents,
              receiver_name AS receiverName, receiver_phone AS receiverPhone,
              receiver_address AS receiverAddress, ad_click_token AS adClickToken, created_at AS createdAt
       FROM orders WHERE id = ?`,
    )
    .get(orderId);
  if (!row) return null;

  const items = db
    .prepare(
      `SELECT product_id AS productId, title, image, unit_price_cents AS unitPriceCents,
              quantity, subtotal_cents AS subtotalCents
       FROM order_items WHERE order_id = ? ORDER BY id ASC`,
    )
    .all(orderId)
    .map((item) => ({
      productId: item.productId === null ? null : Number(item.productId),
      title: item.title,
      image: item.image,
      unitPriceCents: Number(item.unitPriceCents),
      quantity: Number(item.quantity),
      subtotalCents: Number(item.subtotalCents),
    }));

  const conversion = db.prepare('SELECT status, attempts, last_error AS lastError, updated_at AS updatedAt FROM ad_conversion_outbox WHERE order_id = ?').get(orderId);

  return {
    id: Number(row.id),
    orderNo: row.orderNo,
    status: row.status,
    statusLabel: row.status === 'pending' ? '待发货' : row.status,
    subtotalCents: Number(row.subtotalCents),
    shippingCents: Number(row.shippingCents),
    totalCents: Number(row.totalCents),
    receiverName: row.receiverName,
    receiverPhone: row.receiverPhone,
    receiverAddress: row.receiverAddress,
    createdAt: row.createdAt,
    adAttribution: conversion
      ? { tracked: true, status: conversion.status, attempts: Number(conversion.attempts) }
      : null,
    items,
  };
}

function createApp(options = {}) {
  const dbPath = options.dbPath || process.env.DB_PATH || path.join(__dirname, '..', 'data', 'shop.db');
  const publicDir = path.resolve(options.publicDir || path.join(__dirname, '..', 'public'));
  const uploadDir = path.join(publicDir, 'images', 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const seed = options.seed !== false;
  const db = createDatabase(dbPath, { seed, demoSeed: options.demoSeed });
  const secureCookie = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';

  const wxBaseUrl = normalizeHttpUrl(
    options.wxBaseUrl || process.env.WX_BASE_URL || DEFAULT_WECHAT_BASE_URL,
    'WX_BASE_URL',
  );
  const wxClientId = String(
    options.wxClientId || process.env.WX_CLIENT_ID || DEFAULT_WECHAT_CLIENT_ID,
  ).trim();
  const wxClientSecret = String(
    options.wxClientSecret || process.env.WX_CLIENT_SECRET || DEFAULT_WECHAT_CLIENT_SECRET,
  );
  if (!wxClientId || !wxClientSecret) {
    throw new Error('WX_CLIENT_ID 和 WX_CLIENT_SECRET 不能为空');
  }
  const defaultPort = Number(process.env.PORT) || 3000;
  const wxRedirectUri = normalizeHttpUrl(
    options.wxRedirectUri ||
      process.env.WX_REDIRECT_URI ||
      `http://127.0.0.1:${defaultPort}/api/auth/wechat/callback`,
    'WX_REDIRECT_URI',
  );
  const publicBaseUrl = normalizeHttpUrl(
    options.publicBaseUrl || process.env.PUBLIC_BASE_URL || `http://127.0.0.1:${defaultPort}`,
    'PUBLIC_BASE_URL',
  );
  const configuredStateTtl = Number(options.wxStateTtlMs);
  const wxStateTtlMs =
    Number.isFinite(configuredStateTtl) && configuredStateTtl > 0
      ? configuredStateTtl
      : WECHAT_STATE_TTL_MS;
  const configuredFetchTimeout = Number(options.wxFetchTimeoutMs);
  const wxFetchTimeoutMs =
    Number.isFinite(configuredFetchTimeout) && configuredFetchTimeout > 0
      ? configuredFetchTimeout
      : WECHAT_FETCH_TIMEOUT_MS;

  const wxAdKey = String(options.wxAdKey ?? process.env.WX_AD_KEY ?? DEFAULT_AD_KEY).trim() || DEFAULT_AD_KEY;
  const wxAdSecret = String(options.wxAdSecret ?? process.env.WX_AD_SECRET ?? DEFAULT_AD_SECRET);
  const outbox = options.outbox || new AdOutbox({
    db,
    wxBaseUrl,
    key: wxAdKey,
    secret: wxAdSecret,
    fetchImpl: options.fetchImpl,
    retryDelaysMs: options.outboxRetryDelaysMs,
    tickMs: options.outboxTickMs,
    timeoutMs: options.outboxTimeoutMs,
    autoStart: options.outboxAutoStart !== false,
    now: options.now,
  });

  function cartCount(userId) {
    const row = db
      .prepare(
        `SELECT COALESCE(SUM(ci.quantity), 0) AS count
         FROM cart_items ci JOIN products p ON p.id = ci.product_id
         WHERE ci.user_id = ? AND p.status = 'on'`,
      )
      .get(userId);
    return Number(row.count);
  }

  function getMerchantByUserId(userId) {
    return db
      .prepare(
        `SELECT m.* FROM merchants m JOIN users u ON u.wx_unionid = m.wx_unionid WHERE u.id = ?`,
      )
      .get(userId);
  }

  function scheduleBindForUser(userId) {
    const merchant = getMerchantByUserId(userId);
    if (merchant && merchant.status === 'active' && merchant.bind_status !== 'bound') {
      outbox.queueBind(merchant, { reset: false });
    }
  }

  async function fetchWechatJson(apiPath, fetchOptions = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), wxFetchTimeoutMs);
    try {
      const response = await fetch(`${wxBaseUrl}${apiPath}`, {
        ...fetchOptions,
        headers: { Accept: 'application/json', ...(fetchOptions.headers || {}) },
        signal: controller.signal,
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      return {
        status: response.status,
        ok: response.ok,
        data: data && typeof data === 'object' ? data : {},
      };
    } catch {
      throw new HttpError(
        503,
        'WX 模拟微信服务暂时不可用，请确认已在 WX 目录启动服务',
        'WECHAT_UNAVAILABLE',
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async function ensureWechatAvailable() {
    const result = await fetchWechatJson('/api/health');
    if (!result.ok || result.data.ok !== true || result.data.service !== 'wx-mock-oauth') {
      throw new HttpError(
        503,
        'WX 模拟微信服务暂时不可用，请确认已在 WX 目录启动服务',
        'WECHAT_UNAVAILABLE',
      );
    }
  }

  function setWechatStateCookie(res, state) {
    appendSetCookie(
      res,
      `${WECHAT_STATE_COOKIE}=${state}; HttpOnly; SameSite=Lax; Path=/api/auth/wechat; Max-Age=${Math.floor(
        wxStateTtlMs / 1000,
      )}${secureCookie}`,
    );
  }

  function clearWechatStateCookie(res) {
    appendSetCookie(
      res,
      `${WECHAT_STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/auth/wechat; Max-Age=0${secureCookie}`,
    );
  }

  function redirectSeeOther(res, location) {
    res.statusCode = 302;
    res.setHeader('Location', location);
    res.setHeader('Cache-Control', 'no-store');
    res.end();
  }

  function buildWechatReturnUrl(returnTo, params) {
    const query = new URLSearchParams(params).toString();
    return query ? `${returnTo}?${query}` : returnTo;
  }

  function getWechatUserRow(userId) {
    return db.prepare(`${USER_WITH_MERCHANT_SELECT} WHERE u.id = ?`).get(userId);
  }

  function upsertWechatUser(profile) {
    return runInTransaction(db, () => {
      const now = new Date().toISOString();
      const existingAccount = db
        .prepare('SELECT user_id AS userId FROM wechat_accounts WHERE openid = ?')
        .get(profile.openid);
      if (existingAccount) {
        const userId = Number(existingAccount.userId);
        db.prepare(
          `UPDATE wechat_accounts
           SET unionid = COALESCE(?, unionid), nickname = ?, avatar_color = ?, updated_at = ?, last_login_at = ?
           WHERE openid = ?`,
        ).run(profile.unionid, profile.nickname, profile.avatarColor, now, now, profile.openid);
        db.prepare(
          `UPDATE users
           SET wx_unionid = COALESCE(?, wx_unionid), wx_openid = ?, ad_uid = COALESCE(?, ad_uid),
               nickname = ?, avatar_color = ?, last_login_at = ?
           WHERE id = ?`,
        ).run(profile.unionid, profile.openid, profile.adUid, profile.nickname, profile.avatarColor, now, userId);
        return { userId, isNewUser: false };
      }

      if (profile.unionid) {
        const existingUnion = db
          .prepare('SELECT user_id AS userId FROM wechat_accounts WHERE unionid = ?')
          .get(profile.unionid);
        if (existingUnion) {
          const userId = Number(existingUnion.userId);
          db.prepare(
            `UPDATE wechat_accounts
             SET openid = ?, nickname = ?, avatar_color = ?, updated_at = ?, last_login_at = ?
             WHERE unionid = ? AND user_id = ?`,
          ).run(profile.openid, profile.nickname, profile.avatarColor, now, now, profile.unionid, userId);
          db.prepare(
            `UPDATE users
             SET wx_unionid = ?, wx_openid = ?, ad_uid = COALESCE(?, ad_uid),
                 nickname = ?, avatar_color = ?, last_login_at = ?
             WHERE id = ?`,
          ).run(profile.unionid, profile.openid, profile.adUid, profile.nickname, profile.avatarColor, now, userId);
          return { userId, isNewUser: false };
        }
      }

      const info = db
        .prepare(
          `INSERT INTO users (wx_unionid, wx_openid, ad_uid, nickname, avatar_color, created_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(profile.unionid, profile.openid, profile.adUid, profile.nickname, profile.avatarColor, now, now);
      const userId = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO wechat_accounts
          (user_id, openid, unionid, nickname, avatar_color, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(userId, profile.openid, profile.unionid, profile.nickname, profile.avatarColor, now, now, now);
      return { userId, isNewUser: true };
    });
  }

  async function handleWechatCallback(req, res, url) {
    clearWechatStateCookie(res);
    const redirectResult = (returnTo, params) =>
      redirectSeeOther(res, buildWechatReturnUrl(returnTo, params));
    const fail = (returnTo, reason) =>
      redirectResult(returnTo, { wechat: 'error', reason });
    const failState = () =>
      redirectSeeOther(res, buildWechatReturnUrl('/', { wechat: 'error', reason: 'state' }));

    const state = url.searchParams.get('state') || '';
    const cookieState = parseCookies(req)[WECHAT_STATE_COOKIE] || '';
    if (!/^[a-f0-9]{48}$/.test(state) || !cookieState || state !== cookieState) {
      failState();
      return;
    }

    const stateHash = hashToken(state);
    const record = db
      .prepare(
        `SELECT redirect_uri AS redirectUri, return_to AS returnTo,
                expires_at AS expiresAt, used_at AS usedAt
         FROM oauth_states WHERE state_hash = ?`,
      )
      .get(stateHash);
    const now = new Date().toISOString();
    if (!record || record.usedAt || record.expiresAt <= now) {
      failState();
      return;
    }

    const consumed = db
      .prepare('UPDATE oauth_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL')
      .run(now, stateHash);
    if (Number(consumed.changes) !== 1) {
      failState();
      return;
    }

    const returnTo = WECHAT_RETURN_PATHS.has(record.returnTo) ? record.returnTo : '/';
    const returnedError = url.searchParams.get('error');
    if (returnedError) {
      if (returnedError === 'access_denied') {
        redirectResult(returnTo, { wechat: 'cancelled' });
      } else {
        fail(returnTo, 'denied');
      }
      return;
    }

    const code = url.searchParams.get('code') || '';
    if (!/^[a-f0-9]{48}$/.test(code)) {
      fail(returnTo, 'invalid_code');
      return;
    }

    let tokenResult;
    try {
      tokenResult = await fetchWechatJson('/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: wxClientId,
          client_secret: wxClientSecret,
          code,
          redirect_uri: record.redirectUri,
        }).toString(),
      });
    } catch {
      fail(returnTo, 'unavailable');
      return;
    }
    const accessToken = tokenResult.data.access_token;
    if (
      !tokenResult.ok ||
      typeof accessToken !== 'string' ||
      accessToken.length < 16 ||
      accessToken.length > 512
    ) {
      fail(returnTo, 'token');
      return;
    }

    let profileResult;
    try {
      profileResult = await fetchWechatJson('/oauth/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      fail(returnTo, 'unavailable');
      return;
    }
    if (!profileResult.ok) {
      fail(returnTo, 'profile');
      return;
    }
    const profile = normalizeWechatProfile(profileResult.data);
    if (!profile) {
      fail(returnTo, 'profile');
      return;
    }

    const { userId, isNewUser } = upsertWechatUser(profile);
    startSession(userId, res);
    scheduleBindForUser(userId);
    const params = { wechat: 'login' };
    if (isNewUser) params.new = '1';
    redirectResult(returnTo, params);
  }

  function startSession(userId, res) {
    const token = generateSessionToken();
    const tokenHash = hashToken(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now.toISOString());
    db.prepare(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
    ).run(tokenHash, userId, expiresAt, now.toISOString());
    appendSetCookie(
      res,
      `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(
        SESSION_TTL_MS / 1000,
      )}${secureCookie}`,
    );
  }

  function clearSessionCookie(res) {
    appendSetCookie(
      res,
      `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie}`,
    );
  }

  function getAuth(req) {
    const token = parseCookies(req)[COOKIE_NAME];
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const tokenHash = hashToken(token);
    const row = db
      .prepare(
        `SELECT x.*, s.token_hash AS tokenHash, s.expires_at AS expiresAt
         FROM (${USER_WITH_MERCHANT_SELECT} WHERE 1 = 1) x
         JOIN sessions s ON s.user_id = x.id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash);
    if (!row) return null;
    if (row.expiresAt <= new Date().toISOString()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return { user: serializeUser(row), tokenHash, row };
  }

  function requireAuth(req) {
    const auth = getAuth(req);
    if (!auth) throw new HttpError(401, '请先登录后再操作', 'UNAUTHORIZED');
    return auth.user;
  }

  function requireMerchant(req, { active = false } = {}) {
    const user = requireAuth(req);
    const merchant = getMerchantByUserId(user.id);
    if (!merchant) throw new HttpError(404, '您还没有开通商家店铺', 'MERCHANT_NOT_FOUND');
    if (active && merchant.status !== 'active') {
      throw new HttpError(403, '店铺已被禁用，暂时无法执行该操作', 'MERCHANT_DISABLED');
    }
    return { user, merchant };
  }

  function assertCategoryExists(categoryId) {
    const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
    if (!category) throw new HttpError(400, '商品分类不存在');
  }

  function validateProductImage(raw) {
    if (typeof raw !== 'string' || !raw.trim()) throw new HttpError(400, '请选择或上传商品图片');
    const image = raw.trim();
    const presetMatch = /^\/images\/products\/([A-Za-z0-9._-]+\.(?:svg|png|jpg|jpeg|webp))$/.exec(image);
    if (presetMatch && presetMatch[1] && !presetMatch[1].includes('..')) {
      if (fs.existsSync(path.join(publicDir, 'images', 'products', presetMatch[1]))) return image;
    }
    const uploadMatch = /^\/images\/uploads\/([A-Za-z0-9-]+\.(?:svg|png|jpg|jpeg|webp))$/.exec(image);
    if (uploadMatch && fs.existsSync(path.join(uploadDir, uploadMatch[1]))) return image;
    throw new HttpError(400, '商品图片无效，请选择预置图片或重新上传');
  }

  function readProductInput(body, existing = null) {
    const isCreate = !existing;
    const provided = (name) => Object.hasOwn(body, name);
    const out = {};

    if (isCreate || provided('title')) {
      out.title = readText(body.title, '商品标题', 1, 80);
    }
    if (isCreate || provided('subtitle')) {
      out.subtitle = body.subtitle === undefined || body.subtitle === null ? '' : readText(body.subtitle, '商品副标题', 0, 120);
    }
    if (isCreate || provided('description')) {
      out.description = body.description === undefined || body.description === null ? '' : readText(body.description, '商品描述', 0, 2000);
    }
    if (isCreate || provided('categoryId')) {
      out.categoryId = readBodyInt(body.categoryId, '请选择商品分类', 1, 1000000);
      assertCategoryExists(out.categoryId);
    }
    if (isCreate || provided('priceCents')) {
      out.priceCents = readBodyInt(body.priceCents, '商品售价需为正整数（单位：分）', 1, 99999999);
    }
    if (isCreate || provided('originalPriceCents')) {
      if (body.originalPriceCents === null || body.originalPriceCents === undefined || body.originalPriceCents === '') {
        out.originalPriceCents = null;
      } else {
        out.originalPriceCents = readBodyInt(body.originalPriceCents, '商品原价无效', 1, 99999999);
      }
    }
    if (isCreate || provided('stock')) {
      out.stock = readBodyInt(body.stock === undefined ? 0 : body.stock, '库存数量需为 0-99999 的整数', 0, 99999);
    }
    if (isCreate || provided('badge')) {
      out.badge = body.badge === undefined || body.badge === null ? '' : readText(body.badge, '商品标签', 0, 12);
    }
    if (isCreate || provided('keywords')) {
      out.keywords = body.keywords === undefined || body.keywords === null ? '' : readText(body.keywords, '搜索关键词', 0, 200);
    }
    if (isCreate || provided('image')) {
      out.image = validateProductImage(body.image);
    }
    if (isCreate || provided('status')) {
      const status = body.status === undefined ? 'on' : body.status;
      if (status !== 'on' && status !== 'off') throw new HttpError(400, '商品状态无效');
      out.status = status;
    }
    const keys = Object.keys(out);
    if (!isCreate && !keys.length) throw new HttpError(400, '请提供要修改的商品内容');
    return out;
  }

  function getProductRowById(id) {
    return db
      .prepare(`SELECT ${PRODUCT_COLUMNS} FROM products p ${PRODUCT_JOINS} WHERE p.id = ?`)
      .get(id);
  }

  function listMerchantOrders(merchantId) {
    const rows = db
      .prepare(
        `SELECT DISTINCT o.id, o.order_no AS orderNo, o.status, o.receiver_name AS receiverName,
                o.receiver_phone AS receiverPhone, o.receiver_address AS receiverAddress, o.created_at AS createdAt
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
         WHERE oi.merchant_id = ? ORDER BY o.created_at DESC, o.id DESC`,
      )
      .all(merchantId);
    const itemsStmt = db.prepare(
      `SELECT product_id AS productId, title, image, unit_price_cents AS unitPriceCents,
              quantity, subtotal_cents AS subtotalCents
       FROM order_items WHERE order_id = ? AND merchant_id = ? ORDER BY id ASC`,
    );
    return rows.map((row) => {
      const items = itemsStmt.all(row.id, merchantId).map((item) => ({
        productId: item.productId === null ? null : Number(item.productId),
        title: item.title,
        image: item.image,
        unitPriceCents: Number(item.unitPriceCents),
        quantity: Number(item.quantity),
        subtotalCents: Number(item.subtotalCents),
      }));
      return {
        id: Number(row.id),
        orderNo: row.orderNo,
        status: row.status,
        statusLabel: row.status === 'pending' ? '待发货' : row.status,
        receiverName: row.receiverName,
        receiverPhone: row.receiverPhone,
        receiverAddress: row.receiverAddress,
        createdAt: row.createdAt,
        itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
        subtotalCents: items.reduce((sum, item) => sum + item.subtotalCents, 0),
        items,
      };
    });
  }

  function decodeUpload(body) {
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase().trim() : '';
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'].includes(mimeType)) {
      throw new HttpError(400, '只支持上传 JPG、PNG、WebP 或 SVG 图片');
    }
    if (typeof body.dataBase64 !== 'string' || !body.dataBase64.trim()) {
      throw new HttpError(400, '图片内容不能为空');
    }
    let rawBase64 = body.dataBase64.trim();
    const dataUrlMatch = /^data:([^;,]+);base64,(.*)$/s.exec(rawBase64);
    if (dataUrlMatch) {
      if (dataUrlMatch[1].toLowerCase() !== mimeType) throw new HttpError(400, '图片内容与类型不一致');
      rawBase64 = dataUrlMatch[2];
    }
    rawBase64 = rawBase64.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64) || rawBase64.length % 4 !== 0) {
      throw new HttpError(400, '图片编码格式无效');
    }
    const buffer = Buffer.from(rawBase64, 'base64');
    if (!buffer.length) throw new HttpError(400, '图片内容不能为空');
    if (buffer.length > MAX_UPLOAD_FILE_BYTES) throw new HttpError(413, '图片大小不能超过 2MB');

    let ext;
    if (mimeType === 'image/jpeg') {
      if (!(buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)) throw new HttpError(400, 'JPG 图片内容无效');
      ext = 'jpg';
    } else if (mimeType === 'image/png') {
      if (buffer.length < 8 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new HttpError(400, 'PNG 图片内容无效');
      ext = 'png';
    } else if (mimeType === 'image/webp') {
      if (buffer.length < 12 || buffer.subarray(0, 4).toString('ascii') !== 'RIFF' || buffer.subarray(8, 12).toString('ascii') !== 'WEBP') throw new HttpError(400, 'WebP 图片内容无效');
      ext = 'webp';
    } else {
      const text = buffer.toString('utf8').trim();
      const lower = text.toLowerCase();
      if (!/^(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text) || !lower.includes('</svg>')) throw new HttpError(400, 'SVG 图片内容无效');
      if (/<script|<foreignobject|<iframe|<object|<embed|<!entity|javascript:|\son[a-z]+\s*=/i.test(text)) {
        throw new HttpError(400, 'SVG 图片包含不允许的内容');
      }
      ext = 'svg';
    }
    return { buffer, ext };
  }

  function productValuesForUpdate(input) {
    const columnMap = {
      title: 'title', subtitle: 'subtitle', description: 'description', categoryId: 'category_id',
      priceCents: 'price_cents', originalPriceCents: 'original_price_cents', stock: 'stock',
      badge: 'badge', keywords: 'keywords', image: 'image', status: 'status',
    };
    const sets = [];
    const values = [];
    for (const [key, column] of Object.entries(columnMap)) {
      if (Object.hasOwn(input, key)) {
        sets.push(`${column} = ?`);
        values.push(input[key]);
      }
    }
    return { sets, values };
  }

  function getAdUid(req) {
    const auth = getAuth(req);
    return auth && auth.user && AD_UID_PATTERN.test(auth.user.adUid || '') ? auth.user.adUid : null;
  }

  async function handleApi(req, res, url, pathname) {
    const method = req.method;

    if (pathname === '/api/health' && method === 'GET') {
      sendJson(res, 200, { ok: true, service: 'chengtao-shop', time: new Date().toISOString() });
      return;
    }

    if (pathname === '/api/categories' && method === 'GET') {
      const rows = db
        .prepare(
          `SELECT c.id, c.slug, c.name, c.icon, c.description,
                  COUNT(p.id) AS productCount
           FROM categories c
           LEFT JOIN products p ON p.category_id = c.id AND p.status = 'on'
           GROUP BY c.id
           ORDER BY c.id ASC`,
        )
        .all();
      sendJson(res, 200, {
        categories: rows.map((row) => ({
          id: Number(row.id),
          slug: row.slug,
          name: row.name,
          icon: row.icon,
          description: row.description,
          productCount: Number(row.productCount),
        })),
      });
      return;
    }

    if (pathname === '/api/products' && method === 'GET') {
      const params = url.searchParams;
      const q = (params.get('q') || '').trim();
      if (q.length > 60) throw new HttpError(400, '搜索关键词不能超过 60 个字符');
      const categorySlug = (params.get('category') || '').trim();
      const sort = params.get('sort') || 'default';
      if (!Object.hasOwn(SORTS, sort)) throw new HttpError(400, '排序方式无效');

      const page = readQueryInt(params.get('page'), 1, 1, 100000, '页码参数无效');
      const pageSize = readQueryInt(params.get('pageSize'), 8, 1, 24, '每页数量参数无效');
      const minPriceCents = parsePriceQuery(params.get('minPrice'), '最低价');
      const maxPriceCents = parsePriceQuery(params.get('maxPrice'), '最高价');
      if (minPriceCents !== null && maxPriceCents !== null && minPriceCents > maxPriceCents) {
        throw new HttpError(400, '最低价不能高于最高价');
      }

      const where = ["p.status = 'on'"];
      const values = [];

      if (categorySlug) {
        const category = db.prepare('SELECT id FROM categories WHERE slug = ?').get(categorySlug);
        if (!category) throw new HttpError(400, '商品分类不存在');
        where.push('c.slug = ?');
        values.push(categorySlug);
      }

      if (minPriceCents !== null) {
        where.push('p.price_cents >= ?');
        values.push(minPriceCents);
      }
      if (maxPriceCents !== null) {
        where.push('p.price_cents <= ?');
        values.push(maxPriceCents);
      }

      if (q) {
        const terms = q.split(/\s+/).filter(Boolean).slice(0, 6);
        for (const term of terms) {
          const like = `%${escapeLike(term)}%`;
          where.push(
            `(p.title LIKE ? ESCAPE '\\' OR p.subtitle LIKE ? ESCAPE '\\' OR p.keywords LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')`,
          );
          values.push(like, like, like, like);
        }
      }

      const fromSql = `FROM products p ${PRODUCT_JOINS} WHERE ${where.join(' AND ')}`;
      const total = Number(db.prepare(`SELECT COUNT(*) AS count ${fromSql}`).get(...values).count);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const items = db
        .prepare(`SELECT ${PRODUCT_COLUMNS} ${fromSql} ORDER BY ${SORTS[sort]} LIMIT ? OFFSET ?`)
        .all(...values, pageSize, (safePage - 1) * pageSize)
        .map(serializeProduct);

      if (q && total > 0) {
        const adUid = getAdUid(req);
        if (adUid) {
          const topCategory = db
            .prepare(`SELECT c.name AS name, COUNT(*) AS cnt ${fromSql} GROUP BY c.id ORDER BY cnt DESC, c.id ASC LIMIT 1`)
            .get(...values);
          outbox.enqueueEvent({
            adUid,
            type: 'search',
            productId: null,
            category: topCategory ? topCategory.name : '',
            title: q,
            query: q,
            occurredAt: new Date().toISOString(),
          });
        }
      }

      sendJson(res, 200, {
        items,
        total,
        page: safePage,
        pageSize,
        totalPages,
        q,
        category: categorySlug,
        sort,
      });
      return;
    }

    let match = pathname.match(/^\/api\/products\/(\d+)$/);
    if (match && method === 'GET') {
      const id = parsePathId(match[1]);
      if (!id) throw new HttpError(404, '商品不存在');
      const row = db
        .prepare(`SELECT ${PRODUCT_COLUMNS} FROM products p ${PRODUCT_JOINS} WHERE p.id = ? AND p.status = 'on'`)
        .get(id);
      if (!row) throw new HttpError(404, '商品不存在或已下架');
      const product = serializeProduct(row);
      const adUid = getAdUid(req);
      if (adUid) {
        outbox.enqueueEvent({
          adUid,
          type: 'view',
          productId: product.id,
          category: product.categoryName,
          title: product.title,
          occurredAt: new Date().toISOString(),
        });
      }
      sendJson(res, 200, { product });
      return;
    }

    // ------------------------------ 橙淘挂载广告平台：商家选品接口 ------------------------------
    if (pathname === '/api/ad/partner/products' && method === 'GET') {
      const rawMerchantId = url.searchParams.get('merchantId');
      const merchantId = parsePathId(rawMerchantId || '');
      if (!merchantId) throw new HttpError(400, 'merchantId 参数无效');
      const merchant = db.prepare('SELECT id, shop_name AS shopName, status FROM merchants WHERE id = ?').get(merchantId);
      if (!merchant) throw new HttpError(404, '商家不存在', 'MERCHANT_NOT_FOUND');
      const rows = merchant.status === 'active'
        ? db.prepare(
          `SELECT ${PRODUCT_COLUMNS} FROM products p ${PRODUCT_JOINS}
           WHERE p.merchant_id = ? AND p.status = 'on' ORDER BY p.sales DESC, p.id ASC`,
        ).all(merchantId)
        : [];
      sendJson(res, 200, {
        ok: true,
        merchant: { id: Number(merchant.id), shopName: merchant.shopName },
        products: rows.map((row) => {
          const product = serializeProduct(row);
          return {
            id: product.id,
            title: product.title,
            subtitle: product.subtitle,
            categoryId: product.categoryId,
            categoryName: product.categoryName,
            priceCents: product.priceCents,
            originalPriceCents: product.originalPriceCents,
            image: product.image,
            badge: product.badge,
            detailUrl: `${publicBaseUrl}/?product=${product.id}`,
          };
        }),
      });
      return;
    }

    // ------------------------------ 认证 ------------------------------
    if (pathname === '/api/auth/logout' && method === 'POST') {
      const token = parseCookies(req)[COOKIE_NAME];
      if (token && /^[a-f0-9]{64}$/.test(token)) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
      }
      clearSessionCookie(res);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const auth = getAuth(req);
      if (!auth) {
        sendJson(res, 200, { user: null, cartCount: 0 });
      } else {
        if (auth.user.merchant && auth.user.merchant.bindStatus !== 'bound') {
          scheduleBindForUser(auth.user.id);
        }
        sendJson(res, 200, { user: auth.user, cartCount: cartCount(auth.user.id) });
      }
      return;
    }

    // ------------------------------ 商家中心 ------------------------------
    if (pathname === '/api/merchant/open' && method === 'POST') {
      const user = requireAuth(req);
      const rawUser = db.prepare('SELECT id, wx_unionid AS wxUnionid FROM users WHERE id = ?').get(user.id);
      if (!rawUser || !rawUser.wxUnionid) {
        throw new HttpError(400, '当前微信账号缺少 unionid，暂时无法开通商家');
      }
      const existing = db.prepare('SELECT id FROM merchants WHERE wx_unionid = ?').get(rawUser.wxUnionid);
      if (existing) throw new HttpError(409, '您已经开通过商家店铺', 'MERCHANT_EXISTS');
      const body = await readJsonBody(req);
      const shopName = readText(body.shopName, '店铺名称', 1, 60);
      const description = body.description === undefined || body.description === null ? '' : readText(body.description, '店铺简介', 0, 500);
      const now = new Date().toISOString();
      const info = db.prepare(
        `INSERT INTO merchants (wx_unionid, shop_name, description, status, bind_status, bind_error, created_at, updated_at)
         VALUES (?, ?, ?, 'active', 'pending', NULL, ?, ?)`,
      ).run(rawUser.wxUnionid, shopName, description, now, now);
      const merchantId = Number(info.lastInsertRowid);
      const created = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchantId);
      outbox.queueBind(created, { reset: true });
      const fresh = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchantId);
      sendJson(res, 201, { ok: true, merchant: serializeMerchant(fresh) });
      return;
    }

    if (pathname === '/api/merchant/me' && method === 'GET') {
      const user = requireAuth(req);
      const merchant = getMerchantByUserId(user.id);
      if (!merchant) {
        sendJson(res, 200, { merchant: null });
      } else {
        if (merchant.status === 'active' && merchant.bind_status !== 'bound') {
          outbox.queueBind(merchant, { reset: false });
        }
        sendJson(res, 200, { merchant: serializeMerchant(merchant) });
      }
      return;
    }

    if (pathname === '/api/merchant/me' && method === 'PATCH') {
      const { merchant } = requireMerchant(req, { active: true });
      const body = await readJsonBody(req);
      const updates = [];
      const values = [];
      let nameChanged = false;
      if (Object.hasOwn(body, 'shopName')) {
        const shopName = readText(body.shopName, '店铺名称', 1, 60);
        if (shopName !== merchant.shop_name) nameChanged = true;
        updates.push('shop_name = ?');
        values.push(shopName);
      }
      if (Object.hasOwn(body, 'description')) {
        const description = body.description === null ? '' : readText(body.description, '店铺简介', 0, 500);
        updates.push('description = ?');
        values.push(description);
      }
      if (!updates.length) throw new HttpError(400, '请提供要修改的店铺信息');
      updates.push('updated_at = ?');
      values.push(new Date().toISOString(), merchant.id);
      db.prepare(`UPDATE merchants SET ${updates.join(', ')} WHERE id = ?`).run(...values);
      let fresh = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchant.id);
      if (nameChanged) {
        outbox.queueBind(fresh, { reset: true });
        fresh = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchant.id);
      }
      sendJson(res, 200, { ok: true, merchant: serializeMerchant(fresh) });
      return;
    }

    if (pathname === '/api/merchant/bind-advertiser/retry' && method === 'POST') {
      const { merchant } = requireMerchant(req, { active: true });
      if (merchant.bind_status !== 'bound') {
        outbox.queueBind(merchant, { reset: true });
      }
      const fresh = db.prepare('SELECT * FROM merchants WHERE id = ?').get(merchant.id);
      sendJson(res, 200, { ok: true, merchant: serializeMerchant(fresh) });
      return;
    }

    if (pathname === '/api/merchant/upload' && method === 'POST') {
      requireMerchant(req, { active: true });
      const body = await readJsonBody(req, { maxBytes: MAX_UPLOAD_BODY_BYTES });
      const { buffer, ext } = decodeUpload(body);
      const filename = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
      fs.mkdirSync(uploadDir, { recursive: true });
      fs.writeFileSync(path.join(uploadDir, filename), buffer);
      sendJson(res, 201, { ok: true, url: `/images/uploads/${filename}`, size: buffer.length, mimeType: body.mimeType });
      return;
    }

    if (pathname === '/api/merchant/products' && method === 'GET') {
      const { merchant } = requireMerchant(req);
      const rows = db
        .prepare(`SELECT ${PRODUCT_COLUMNS} FROM products p ${PRODUCT_JOINS} WHERE p.merchant_id = ? ORDER BY p.id DESC`)
        .all(merchant.id)
        .map(serializeProduct);
      sendJson(res, 200, { products: rows });
      return;
    }

    if (pathname === '/api/merchant/products' && method === 'POST') {
      const { merchant } = requireMerchant(req, { active: true });
      const body = await readJsonBody(req);
      const input = readProductInput(body, null);
      const now = new Date().toISOString();
      const info = db.prepare(
        `INSERT INTO products (
           merchant_id, title, subtitle, description, category_id, price_cents, original_price_cents,
           stock, sales, rating, review_count, badge, keywords, image, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 5.0, 0, ?, ?, ?, ?, ?, ?)`,
      ).run(
        merchant.id, input.title, input.subtitle, input.description, input.categoryId, input.priceCents,
        input.originalPriceCents, input.stock, input.badge, input.keywords, input.image, input.status, now, now,
      );
      const product = serializeProduct(getProductRowById(Number(info.lastInsertRowid)));
      sendJson(res, 201, { ok: true, product });
      return;
    }

    match = pathname.match(/^\/api\/merchant\/products\/(\d+)\/status$/);
    if (match && method === 'PATCH') {
      const { merchant } = requireMerchant(req, { active: true });
      const productId = parsePathId(match[1]);
      const owned = productId ? db.prepare('SELECT id FROM products WHERE id = ? AND merchant_id = ?').get(productId, merchant.id) : null;
      if (!owned) throw new HttpError(404, '商品不存在或不属于当前商家', 'PRODUCT_NOT_FOUND');
      const body = await readJsonBody(req);
      if (body.status !== 'on' && body.status !== 'off') throw new HttpError(400, '商品状态无效');
      db.prepare('UPDATE products SET status = ?, updated_at = ? WHERE id = ? AND merchant_id = ?')
        .run(body.status, new Date().toISOString(), productId, merchant.id);
      sendJson(res, 200, { ok: true, product: serializeProduct(getProductRowById(productId)) });
      return;
    }

    match = pathname.match(/^\/api\/merchant\/products\/(\d+)$/);
    if (match && method === 'PUT') {
      const { merchant } = requireMerchant(req, { active: true });
      const productId = parsePathId(match[1]);
      const owned = productId ? db.prepare('SELECT * FROM products WHERE id = ? AND merchant_id = ?').get(productId, merchant.id) : null;
      if (!owned) throw new HttpError(404, '商品不存在或不属于当前商家', 'PRODUCT_NOT_FOUND');
      const body = await readJsonBody(req);
      const input = readProductInput(body, owned);
      const { sets, values } = productValuesForUpdate(input);
      sets.push('updated_at = ?');
      values.push(new Date().toISOString(), productId, merchant.id);
      db.prepare(`UPDATE products SET ${sets.join(', ')} WHERE id = ? AND merchant_id = ?`).run(...values);
      sendJson(res, 200, { ok: true, product: serializeProduct(getProductRowById(productId)) });
      return;
    }

    if (match && method === 'DELETE') {
      const { merchant } = requireMerchant(req, { active: true });
      const productId = parsePathId(match[1]);
      const owned = productId ? db.prepare('SELECT id FROM products WHERE id = ? AND merchant_id = ?').get(productId, merchant.id) : null;
      if (!owned) throw new HttpError(404, '商品不存在或不属于当前商家', 'PRODUCT_NOT_FOUND');
      const used = Number(db.prepare('SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?').get(productId).count);
      if (used > 0) throw new HttpError(409, '该商品已有订单记录，只能下架不能删除', 'PRODUCT_HAS_ORDERS');
      runInTransaction(db, () => {
        db.prepare('DELETE FROM cart_items WHERE product_id = ?').run(productId);
        db.prepare('DELETE FROM products WHERE id = ? AND merchant_id = ?').run(productId, merchant.id);
      });
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/merchant/orders' && method === 'GET') {
      const { merchant } = requireMerchant(req);
      sendJson(res, 200, { orders: listMerchantOrders(merchant.id) });
      return;
    }

    // ------------------------------ 微信 OAuth 登录（模拟开放平台） ------------------------------
    if (pathname === '/api/auth/wechat/authorize' && method === 'POST') {
      const body = await readJsonBody(req, { allowEmpty: true });
      const requestedReturnTo =
        typeof body.returnTo === 'string' ? body.returnTo.split('?')[0] : '/';
      if (!WECHAT_RETURN_PATHS.has(requestedReturnTo)) {
        throw new HttpError(400, '登录后的返回路径无效', 'WECHAT_RETURN_INVALID');
      }

      await ensureWechatAvailable();

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + wxStateTtlMs).toISOString();
      const state = crypto.randomBytes(24).toString('hex');
      db.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').run(nowIso);
      db.prepare(
        `INSERT INTO oauth_states
          (state_hash, redirect_uri, return_to, created_at, expires_at, used_at)
         VALUES (?, ?, ?, ?, ?, NULL)`,
      ).run(hashToken(state), wxRedirectUri, requestedReturnTo, nowIso, expiresAt);
      setWechatStateCookie(res, state);

      const authorizeUrl = new URL(`${wxBaseUrl}/oauth/authorize`);
      authorizeUrl.search = new URLSearchParams({
        client_id: wxClientId,
        redirect_uri: wxRedirectUri,
        response_type: 'code',
        scope: 'snsapi_login',
        state,
      }).toString();
      sendJson(res, 200, { authorizeUrl: authorizeUrl.toString(), expiresAt });
      return;
    }

    if (pathname === '/api/auth/wechat/callback') {
      if (method !== 'GET') throw new HttpError(405, '请求方法不支持');
      await handleWechatCallback(req, res, url);
      return;
    }

    // ------------------------------ 购物车 ------------------------------
    if (pathname === '/api/cart' && method === 'GET') {
      const user = requireAuth(req);
      sendJson(res, 200, { cart: getCart(db, user.id) });
      return;
    }

    if (pathname === '/api/cart/items' && method === 'POST') {
      const user = requireAuth(req);
      const body = await readJsonBody(req);
      const productId = readBodyInt(body.productId, '商品编号无效');
      const quantity = body.quantity === undefined ? 1 : readBodyInt(body.quantity, '购买数量需为 1-99 的整数', 1, 99);

      const product = db
        .prepare(
          `SELECT p.id, p.title, p.stock, p.status, p.category_id AS categoryId, c.name AS categoryName
           FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?`,
        )
        .get(productId);
      if (!product) throw new HttpError(404, '商品不存在');
      if (product.status !== 'on') throw new HttpError(409, '商品已下架，无法加入购物车', 'PRODUCT_OFF_SALE');
      if (Number(product.stock) <= 0) throw new HttpError(409, '商品暂时缺货');

      const existing = db
        .prepare('SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?')
        .get(user.id, productId);
      const existingQuantity = existing ? Number(existing.quantity) : 0;
      const nextQuantity = existingQuantity + quantity;
      const maxQuantity = Math.min(Number(product.stock), 99);
      if (nextQuantity > maxQuantity) {
        throw new HttpError(
          409,
          existing
            ? `购物车中已有 ${existingQuantity} 件，当前库存最多可购买 ${maxQuantity} 件`
            : `当前库存最多可购买 ${maxQuantity} 件`,
        );
      }

      const now = new Date().toISOString();
      if (existing) {
        db.prepare('UPDATE cart_items SET quantity = ?, selected = 1, updated_at = ? WHERE id = ?').run(nextQuantity, now, existing.id);
      } else {
        db.prepare(
          `INSERT INTO cart_items (user_id, product_id, quantity, selected, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`,
        ).run(user.id, productId, nextQuantity, now, now);
      }
      outbox.enqueueEvent({
        adUid: user.adUid,
        type: 'cart',
        productId: Number(product.id),
        category: product.categoryName,
        title: product.title,
        occurredAt: now,
      });
      sendJson(res, 201, { cart: getCart(db, user.id) });
      return;
    }

    if (pathname === '/api/cart/select-all' && method === 'PATCH') {
      const user = requireAuth(req);
      const body = await readJsonBody(req);
      if (typeof body.selected !== 'boolean') throw new HttpError(400, '选中状态参数无效');
      db.prepare('UPDATE cart_items SET selected = ?, updated_at = ? WHERE user_id = ?').run(body.selected ? 1 : 0, new Date().toISOString(), user.id);
      sendJson(res, 200, { cart: getCart(db, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/cart\/items\/(\d+)$/);
    if (match && (method === 'PATCH' || method === 'DELETE')) {
      const user = requireAuth(req);
      const itemId = parsePathId(match[1]);
      if (!itemId) throw new HttpError(404, '购物车商品不存在');
      const item = db
        .prepare(
          `SELECT ci.id, ci.quantity, ci.selected, p.stock, p.status
           FROM cart_items ci JOIN products p ON p.id = ci.product_id
           WHERE ci.id = ? AND ci.user_id = ?`,
        )
        .get(itemId, user.id);
      if (!item) throw new HttpError(404, '购物车商品不存在');

      if (method === 'DELETE') {
        db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?').run(itemId, user.id);
        sendJson(res, 200, { cart: getCart(db, user.id) });
        return;
      }

      if (item.status !== 'on') throw new HttpError(409, '商品已下架，请移除后再结算', 'PRODUCT_OFF_SALE');
      const body = await readJsonBody(req);
      const updates = [];
      const values = [];
      if (Object.hasOwn(body, 'quantity')) {
        const maxQuantity = Math.min(Number(item.stock), 99);
        if (maxQuantity <= 0) throw new HttpError(409, '商品库存不足');
        const quantity = readBodyInt(body.quantity, `购买数量需为 1-${maxQuantity} 的整数`, 1, maxQuantity);
        updates.push('quantity = ?');
        values.push(quantity);
      }
      if (Object.hasOwn(body, 'selected')) {
        if (typeof body.selected !== 'boolean') throw new HttpError(400, '选中状态参数无效');
        updates.push('selected = ?');
        values.push(body.selected ? 1 : 0);
      }
      if (!updates.length) throw new HttpError(400, '请提供要修改的数量或选中状态');
      updates.push('updated_at = ?');
      values.push(new Date().toISOString(), itemId, user.id);
      db.prepare(`UPDATE cart_items SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...values);
      sendJson(res, 200, { cart: getCart(db, user.id) });
      return;
    }

    // ------------------------------ 订单 ------------------------------
    if (pathname === '/api/orders' && method === 'GET') {
      const user = requireAuth(req);
      const rows = db.prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(user.id);
      sendJson(res, 200, { orders: rows.map((row) => getOrderById(db, row.id)) });
      return;
    }

    if (pathname === '/api/orders' && method === 'POST') {
      const user = requireAuth(req);
      const body = await readJsonBody(req);
      if (typeof body.receiverName !== 'string') throw new HttpError(400, '请输入收货人姓名');
      const receiverName = body.receiverName.trim();
      if (receiverName.length < 2 || receiverName.length > 20) throw new HttpError(400, '收货人姓名需为 2-20 个字符');
      if (typeof body.phone !== 'string' || !PHONE_PATTERN.test(body.phone.trim())) throw new HttpError(400, '请输入正确的 11 位手机号');
      const phone = body.phone.trim();
      if (typeof body.address !== 'string') throw new HttpError(400, '请输入收货地址');
      const address = body.address.trim();
      if (address.length < 5 || address.length > 120) throw new HttpError(400, '收货地址需为 5-120 个字符');

      const cookieClick = parseCookies(req)[AD_CLICK_COOKIE];
      const adClickToken = typeof cookieClick === 'string' && AD_CLICK_PATTERN.test(cookieClick) ? cookieClick : null;
      let queuedOrderEvents = false;
      let queuedConversion = false;
      const orderId = runInTransaction(db, () => {
        const cartRows = db
          .prepare(
            `SELECT ci.id AS cartItemId, ci.quantity, p.id AS productId, p.merchant_id AS merchantId,
                    p.title, p.image, p.price_cents AS priceCents, p.stock, c.name AS categoryName
             FROM cart_items ci
             JOIN products p ON p.id = ci.product_id
             JOIN categories c ON c.id = p.category_id
             WHERE ci.user_id = ? AND ci.selected = 1 AND p.status = 'on'
             ORDER BY ci.id ASC`,
          )
          .all(user.id);
        if (!cartRows.length) throw new HttpError(400, '请先选择要结算的在售商品');

        for (const row of cartRows) {
          if (Number(row.quantity) > Number(row.stock)) {
            throw new HttpError(409, `“${row.title}”库存不足，仅剩 ${Number(row.stock)} 件，请调整数量后重试`);
          }
        }

        const subtotalCents = cartRows.reduce((sum, row) => sum + Number(row.priceCents) * Number(row.quantity), 0);
        const shippingCents = subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS ? 0 : FLAT_SHIPPING_CENTS;
        const totalCents = subtotalCents + shippingCents;
        const itemCount = cartRows.reduce((sum, row) => sum + Number(row.quantity), 0);
        const now = new Date();
        const nowIso = now.toISOString();
        const orderNo = `CT${nowIso.replace(/[-:TZ.]/g, '').slice(0, 14)}${crypto.randomInt(1000, 10000)}`;

        const info = db
          .prepare(
            `INSERT INTO orders
              (order_no, user_id, buyer_ad_uid, status, subtotal_cents, shipping_cents, total_cents, item_count,
               receiver_name, receiver_phone, receiver_address, ad_click_token, created_at)
             VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(orderNo, user.id, user.adUid || null, subtotalCents, shippingCents, totalCents, itemCount, receiverName, phone, address, adClickToken, nowIso);
        const newOrderId = Number(info.lastInsertRowid);

        const insertItem = db.prepare(
          `INSERT INTO order_items
            (order_id, product_id, merchant_id, title, image, unit_price_cents, quantity, subtotal_cents)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const updateProduct = db.prepare(
          `UPDATE products SET stock = stock - ?, sales = sales + ?, updated_at = ?
           WHERE id = ? AND stock >= ? AND status = 'on'`,
        );
        const deleteCartItem = db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?');

        for (const row of cartRows) {
          const quantity = Number(row.quantity);
          const priceCents = Number(row.priceCents);
          const updated = updateProduct.run(quantity, quantity, nowIso, row.productId, quantity);
          if (Number(updated.changes) !== 1) {
            throw new HttpError(409, `“${row.title}”库存不足或已下架，请调整后重试`);
          }
          insertItem.run(newOrderId, row.productId, row.merchantId, row.title, row.image, priceCents, quantity, priceCents * quantity);
          deleteCartItem.run(row.cartItemId, user.id);
        }

        const categoriesInOrder = [...new Set(cartRows.map((row) => row.categoryName).filter(Boolean))];
        if (AD_UID_PATTERN.test(user.adUid || '')) {
          for (const category of categoriesInOrder) {
            const eventId = outbox.enqueueEvent(
              { adUid: user.adUid, type: 'order', productId: null, category, title: `订单 ${orderNo}`, orderId: orderNo, occurredAt: nowIso },
              { dispatch: false },
            );
            if (eventId) queuedOrderEvents = true;
          }
        }
        // 购物车可跨店铺；仅与被点击广告落地商品同商家的明细计入成交归因。
        // 金额由服务端从订单行重算，WX 还会按点击对应广告的商家做二次校验。
        const adLanding = adClickToken
          ? db.prepare('SELECT merchant_id FROM ad_click_landings WHERE click_token = ?').get(adClickToken)
          : null;
        const attributedRows = adLanding
          ? cartRows.filter((row) => Number(row.merchantId) === Number(adLanding.merchant_id))
          : [];
        const attributedAmountLi = attributedRows.reduce(
          (sum, row) => sum + Number(row.priceCents) * Number(row.quantity) * 10,
          0,
        );
        if (adLanding && attributedRows.length > 0 && attributedAmountLi > 0) {
          const conversionId = outbox.enqueueConversion(
            {
              orderId: newOrderId,
              orderNo,
              clickToken: adClickToken,
              orderAmountLi: attributedAmountLi,
              orderTotalLi: totalCents * 10,
              occurredAt: nowIso,
              items: cartRows.map((row) => ({
                productId: Number(row.productId),
                merchantId: Number(row.merchantId),
                quantity: Number(row.quantity),
                amountLi: Number(row.priceCents) * Number(row.quantity) * 10,
                title: row.title,
              })),
            },
            { dispatch: false },
          );
          if (conversionId) queuedConversion = true;
        }
        return newOrderId;
      });

      if (queuedOrderEvents && outbox.autoStart !== false) outbox.dispatchSoon();
      if (queuedConversion && outbox.autoStart !== false) outbox.dispatchSoon();
      const order = getOrderById(db, orderId);
      sendJson(res, 201, { order, cart: getCart(db, user.id) });
      return;
    }

    throw new HttpError(404, '接口不存在');
  }

  function serveStatic(req, res, pathname) {
    let relativePath;
    if (
      pathname === '/' ||
      pathname === '/index.html' ||
      pathname === '/cart' ||
      pathname === '/orders' ||
      pathname === '/merchant'
    ) {
      relativePath = 'index.html';
    } else {
      if (pathname.includes('\0')) throw new HttpError(400, '请求路径无效');
      relativePath = pathname.replace(/^\/+/, '');
    }

    const filePath = path.resolve(publicDir, relativePath);
    if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
      throw new HttpError(404, '页面不存在');
    }

    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      throw new HttpError(404, '页面不存在');
    }
    if (!stat.isFile()) throw new HttpError(404, '页面不存在');

    const ext = path.extname(filePath).toLowerCase();
    const isImage = ['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico'].includes(ext);
    const data = fs.readFileSync(filePath);
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.setHeader('Content-Length', data.length);
    res.setHeader(
      'Cache-Control',
      relativePath === 'index.html' || !isImage ? 'no-cache' : 'public, max-age=3600',
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  function handleError(error, req, res) {
    if (res.headersSent) {
      res.end();
      return;
    }
    const isHttpError = error instanceof HttpError;
    if (!isHttpError) console.error('[server] 未处理的错误:', error);
    const status = isHttpError ? error.status : 500;
    const message = isHttpError ? error.message : '服务器开小差了，请稍后再试';
    let isApi = false;
    try {
      isApi = new URL(req.url, 'http://localhost').pathname.startsWith('/api/');
    } catch {
      isApi = false;
    }
    if (isApi) {
      sendJson(res, status, {
        error: message,
        ...(isHttpError && error.code ? { code: error.code } : {}),
      });
    } else {
      res.statusCode = status;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(status === 404 ? '404 - 页面不存在' : `${status} - ${message}`);
    }
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    // 公网经 Cloudflare 代理时，代理会注入同账号的 Web Analytics beacon；仅在配置公网地址时放行。
    const cfBeaconScript = publicBaseUrl ? ' https://static.cloudflareinsights.com' : '';
    const cfBeaconConnect = publicBaseUrl ? ' https://cloudflareinsights.com' : '';
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'${cfBeaconScript}; connect-src 'self'${cfBeaconConnect}; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`,
    );

    try {
      const url = new URL(req.url || '/', 'http://localhost');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        throw new HttpError(400, '请求路径无效');
      }

      const landingClick = (req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/')
        ? url.searchParams.get('wx_click')
        : null;
      if (landingClick && AD_CLICK_PATTERN.test(landingClick)) {
        // 广告落地页携带的一次性点击凭证写入 HttpOnly Cookie；后续下单由服务端读取并生成转化事件。
        appendSetCookie(
          res,
          `${AD_CLICK_COOKIE}=${encodeURIComponent(landingClick)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${AD_CLICK_TTL_SECONDS}${secureCookie}`,
        );
        // 记录被点击广告的落地商品归属，供下单时区分跨店购物车中应归因给哪家商家的明细。
        // 该上下文只用于计算上报金额；最终归因商家和金额仍由 WX 根据点击凭证重新校验。
        const landingProductId = Number(url.searchParams.get('product'));
        if (Number.isInteger(landingProductId) && landingProductId > 0) {
          const landingProduct = db.prepare('SELECT id, merchant_id FROM products WHERE id = ?').get(landingProductId);
          if (landingProduct) {
            db.prepare(`
              INSERT OR IGNORE INTO ad_click_landings (click_token, product_id, merchant_id, created_at)
              VALUES (?, ?, ?, ?)
            `).run(landingClick, Number(landingProduct.id), Number(landingProduct.merchant_id), new Date().toISOString());
          }
        }
      }

      if (pathname.startsWith('/api/')) {
        await handleApi(req, res, url, pathname);
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        throw new HttpError(405, '请求方法不支持');
      }
      serveStatic(req, res, pathname);
    } catch (error) {
      handleError(error, req, res);
    }
  });

  let closed = false;
  function close() {
    return new Promise((resolve) => {
      const finish = async () => {
        if (closed) return;
        closed = true;
        try { await outbox.close(); } catch (_) { /* ignore */ }
        try {
          db.close();
        } catch {
          // 数据库可能已关闭
        }
        resolve();
      };
      if (!server.listening) {
        finish();
        return;
      }
      server.close(() => { finish(); });
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
  }

  return { server, db, outbox, close };
}

module.exports = { createApp };
