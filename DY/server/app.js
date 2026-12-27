import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import {
  AUTH_COOKIE,
  DEFAULT_JWT_SECRET,
  clearAuthCookie,
  hashPassword,
  setAuthCookie,
  signToken,
  verifyToken,
} from './auth.js';
import {
  DEFAULT_WX_BASE_URL,
  DEFAULT_WX_CLIENT_ID,
  DEFAULT_WX_CLIENT_SECRET,
  DEFAULT_WX_REDIRECT_URI,
  WechatOAuthError,
  createWechatClient,
} from './wechat.js';
import {
  DEFAULT_AD_MEMBER_KEY,
  DEFAULT_AD_MEMBER_SECRET,
  DEFAULT_AD_REQUEST_TIMEOUT_MS,
  createAdMemberClient,
} from './ad-client.js';

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const COVER_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const WX_STATE_COOKIE = 'yingke_wx_state';
const DEFAULT_WX_STATE_TTL_MS = 10 * 60 * 1000;
const AD_SLOT_RE = /^[a-z][a-z0-9_]{1,63}$/;
const AD_REQUEST_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** 仅允许站内相对路径作为登录后的回跳地址，避免开放重定向。 */
function safeReturnTo(value) {
  if (typeof value !== 'string' || !value) return '/';
  if (value.length > 512 || /[\u0000-\u001f\u007f\\]/.test(value)) return '/';
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  try {
    const parsed = new URL(value, 'http://yingke.local');
    if (parsed.origin !== 'http://yingke.local') return '/';
    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return '/';
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/';
  }
}

/** 把 WX 返回的微信风格纯色生成一张本地头像，不发起任何外部图片请求。 */
function wechatAvatarDataUrl(color) {
  const safeColor = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#07c160';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${safeColor}"/><stop offset="1" stop-color="#123a2a"/>` +
    `</linearGradient></defs><rect width="96" height="96" rx="48" fill="url(#g)"/>` +
    `<g fill="#fff"><ellipse cx="36" cy="43" rx="21" ry="17"/><ellipse cx="61" cy="52" rx="18" ry="14.5"/>` +
    `<circle cx="29" cy="41" r="2.3" fill="${safeColor}"/><circle cx="43" cy="41" r="2.3" fill="${safeColor}"/>` +
    `<circle cx="55" cy="50" r="2" fill="${safeColor}"/><circle cx="67" cy="50" r="2" fill="${safeColor}"/>` +
    `</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function wechatErrorReason(error) {
  if (error instanceof WechatOAuthError) {
    if (error.code === 'unavailable' || (typeof error.status === 'number' && error.status >= 500)) {
      return 'unavailable';
    }
    if (error.code === 'token_failed') return 'token';
  }
  return 'profile';
}

function parseId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function parsePaging(value, fallback, max) {
  const number = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(number) || number < 1) return fallback;
  return Math.min(number, max);
}

function safeTags(raw) {
  try {
    const value = JSON.parse(raw || '[]');
    return Array.isArray(value) ? value.filter((tag) => typeof tag === 'string') : [];
  } catch {
    return [];
  }
}

function parseTagsInput(raw) {
  let parts = [];
  if (Array.isArray(raw)) {
    parts = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    const input = raw.trim();
    if (input.startsWith('[')) {
      try {
        const parsed = JSON.parse(input);
        if (Array.isArray(parsed)) parts = parsed;
      } catch {
        parts = input.split(/[\s,，#]+/u);
      }
    } else {
      parts = input.split(/[\s,，#]+/u);
    }
  }

  const tags = [];
  const seen = new Set();
  for (const part of parts) {
    if (typeof part !== 'string') continue;
    const tag = part.replace(/^#+/, '').trim();
    if (!tag) continue;
    if (tag.length > 16) throw new HttpError(400, '每个话题不能超过 16 个字');
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }
  if (tags.length > 5) throw new HttpError(400, '最多添加 5 个话题');
  return tags;
}

function toPublicUser(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    username: row.username,
    nickname: row.nickname,
    avatarUrl: row.avatar_url ?? null,
    bio: row.bio ?? '',
    createdAt: row.created_at,
    adUid: row.ad_uid ?? null,
  };
}

function formatVideo(row) {
  return {
    id: Number(row.id),
    title: row.title,
    description: row.description,
    tags: safeTags(row.tags),
    videoUrl: row.video_url,
    coverUrl: row.cover_url,
    duration: Number(row.duration) || 0,
    musicTitle: row.music_title || '',
    location: row.location || '',
    viewsCount: Number(row.views_count) || 0,
    likeCount: Number(row.like_count) || 0,
    commentCount: Number(row.comment_count) || 0,
    favoriteCount: Number(row.favorite_count) || 0,
    shareCount: Number(row.share_count) || 0,
    createdAt: row.created_at,
    author: {
      id: Number(row.user_id),
      username: row.author_username,
      nickname: row.author_nickname,
      avatarUrl: row.author_avatar_url ?? null,
    },
    isLiked: Boolean(row.is_liked),
    isFavorited: Boolean(row.is_favorited),
    isFollowing: Boolean(row.is_following),
  };
}

function recommendationScore(video, now = Date.now()) {
  const ageHours = Math.max(0, (now - Date.parse(video.createdAt)) / 3_600_000);
  const engagement =
    15 +
    video.likeCount * 4 +
    video.commentCount * 5 +
    video.favoriteCount * 3 +
    video.viewsCount * 0.12;
  let score = engagement / Math.pow(ageHours + 3, 0.25);
  if (ageHours < 12) score *= 1.28;
  return score;
}

function adText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

/** 只向浏览器下发渲染广告所需的字段，不转发匹配分、兴趣快照或平台内部标识。 */
function sanitizeServedAd(data, slotCode) {
  if (!data || data.filled !== true) return null;
  if (typeof data.requestId !== 'string' || !AD_REQUEST_ID_RE.test(data.requestId)) return null;
  const nested = data.ad && typeof data.ad === 'object' && !Array.isArray(data.ad) ? data.ad : {};
  const title = adText(data.title ?? nested.title, 160);
  const copy = adText(data.copy ?? nested.copy, 500);
  const imageUrl = adText(data.imageUrl ?? nested.imageUrl, 1024);
  if (!title || !copy || !imageUrl) return null;
  if (!/^(https?:\/\/|\/(?!\/))/i.test(imageUrl)) return null;
  const tags = Array.isArray(nested.tags)
    ? nested.tags
        .filter((tag) => typeof tag === 'string' && tag.trim())
        .map((tag) => tag.trim().slice(0, 24))
        .slice(0, 8)
    : [];
  return {
    filled: true,
    requestId: data.requestId,
    slotCode: AD_SLOT_RE.test(String(data.slotCode || '')) ? data.slotCode : slotCode,
    ad: {
      title,
      copy,
      imageUrl,
      ctaLabel: adText(data.ctaLabel ?? nested.ctaLabel, 16) || '去看看',
      sponsorName: adText(data.sponsorName ?? nested.sponsorName, 60),
      category: adText(nested.category, 40),
      tags,
    },
  };
}

function withAdUnavailable(returnTo) {
  const target = new URL(safeReturnTo(returnTo), 'http://yingke.local');
  target.searchParams.set('ads_unavailable', '1');
  return `${target.pathname}${target.search}${target.hash}`;
}

export function createApp({
  db,
  uploadDir,
  clientDist = null,
  jwtSecret = DEFAULT_JWT_SECRET,
  wxBaseUrl = process.env.WX_BASE_URL || DEFAULT_WX_BASE_URL,
  wxClientId = process.env.WX_CLIENT_ID || DEFAULT_WX_CLIENT_ID,
  wxClientSecret = process.env.WX_CLIENT_SECRET || DEFAULT_WX_CLIENT_SECRET,
  wxRedirectUri = process.env.WX_REDIRECT_URI || DEFAULT_WX_REDIRECT_URI,
  wxStateTtlMs = DEFAULT_WX_STATE_TTL_MS,
  wxFetch = fetch,
  wxClient: providedWechatClient = null,
  adMemberBaseUrl = process.env.AD_MEMBER_BASE_URL || wxBaseUrl,
  adMemberKey = process.env.AD_MEMBER_KEY || DEFAULT_AD_MEMBER_KEY,
  adMemberSecret = process.env.AD_MEMBER_SECRET || DEFAULT_AD_MEMBER_SECRET,
  adRequestTimeoutMs = Number(process.env.AD_REQUEST_TIMEOUT_MS || DEFAULT_AD_REQUEST_TIMEOUT_MS),
  adFetch = fetch,
  adMemberClient: providedAdMemberClient = null,
} = {}) {
  if (!db) throw new Error('createApp 需要 db');
  if (!uploadDir) throw new Error('createApp 需要 uploadDir');

  const wechatClient =
    providedWechatClient ||
    createWechatClient({
      baseUrl: wxBaseUrl,
      clientId: wxClientId,
      clientSecret: wxClientSecret,
      redirectUri: wxRedirectUri,
      fetchImpl: wxFetch,
    });
  const adMemberClient =
    providedAdMemberClient ||
    createAdMemberClient({
      baseUrl: adMemberBaseUrl,
      key: adMemberKey,
      secret: adMemberSecret,
      timeoutMs: adRequestTimeoutMs,
      fetchImpl: adFetch,
    });
  const wxStateCookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/api/auth/wechat',
  };

  const videoDir = path.join(uploadDir, 'videos');
  const coverDir = path.join(uploadDir, 'covers');
  fs.mkdirSync(videoDir, { recursive: true });
  fs.mkdirSync(coverDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // ---------- 公共查询辅助 ----------
  const findUserById = db.prepare(
    'SELECT id, username, nickname, avatar_url, ad_uid, bio, created_at FROM users WHERE id = ?'
  );
  const findUserByUsername = db.prepare(
    'SELECT id, username, nickname, password_hash, avatar_url, ad_uid, bio, created_at FROM users WHERE username = ?'
  );
  const findWechatAccountByOpenid = db.prepare(
    'SELECT openid, unionid, user_id, nickname, avatar_color FROM wechat_accounts WHERE openid = ?'
  );
  const findWechatAccountByUnionid = db.prepare(
    'SELECT openid, unionid, user_id, nickname, avatar_color FROM wechat_accounts WHERE unionid = ? ORDER BY created_at ASC LIMIT 1'
  );
  const findOauthState = db.prepare(
    'SELECT state_hash, redirect_uri, return_to, expires_at, used_at FROM oauth_states WHERE state_hash = ?'
  );

  const VIDEO_SELECT = `
    SELECT v.id, v.user_id, v.title, v.description, v.tags, v.video_url, v.cover_url,
           v.duration, v.music_title, v.location, v.views_count, v.like_count,
           v.comment_count, v.favorite_count, v.share_count, v.created_at,
           u.username AS author_username, u.nickname AS author_nickname,
           u.avatar_url AS author_avatar_url,
           EXISTS(SELECT 1 FROM likes l WHERE l.video_id = v.id AND l.user_id = ?) AS is_liked,
           EXISTS(SELECT 1 FROM favorites f WHERE f.video_id = v.id AND f.user_id = ?) AS is_favorited,
           EXISTS(SELECT 1 FROM follows fo WHERE fo.following_id = v.user_id AND fo.follower_id = ?) AS is_following
    FROM videos v
    JOIN users u ON u.id = v.user_id
  `;

  function queryVideoCards({ viewerId = null, tail = '', params = [] } = {}) {
    const viewer = viewerId ?? -1;
    return db
      .prepare(`${VIDEO_SELECT} ${tail}`)
      .all(viewer, viewer, viewer, ...params)
      .map(formatVideo);
  }

  function getVideoCard(id, viewerId = null) {
    const rows = queryVideoCards({
      viewerId,
      tail: 'WHERE v.id = ?',
      params: [id],
    });
    return rows[0] ?? null;
  }

  function getFollowStats(userId) {
    return {
      followersCount: db
        .prepare('SELECT COUNT(*) AS n FROM follows WHERE following_id = ?')
        .get(userId).n,
      followingCount: db
        .prepare('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?')
        .get(userId).n,
    };
  }

  function runInTransaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  // ---------- 身份解析 ----------
  app.use((req, _res, next) => {
    req.user = null;
    let token = null;
    const header = req.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      token = header.slice(7).trim();
    } else if (req.cookies?.[AUTH_COOKIE]) {
      token = req.cookies[AUTH_COOKIE];
    }
    if (token) {
      const userId = verifyToken(token, jwtSecret);
      if (userId) {
        const id = parseId(userId);
        if (id) req.user = findUserById.get(id) ?? null;
      }
    }
    next();
  });

  function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: '请先登录后再进行此操作' });
    next();
  }

  // ---------- 健康检查 ----------
  app.get('/api/health', (_req, res) => {
    const row = db.prepare('SELECT 1 AS ok').get();
    res.json({ ok: row?.ok === 1, service: 'yingke-api', time: new Date().toISOString() });
  });

  // ---------- 认证 ----------
  // 阶段 4：映刻已接入 WX 统一身份，不再提供本地用户名/密码注册或登录。
  function wechatOnly(_req, res) {
    return res.status(410).json({
      error: '映刻已接入 WX 统一身份，请使用微信登录',
      code: 'wechat_login_only',
    });
  }
  app.post(['/api/auth/register', '/api/auth/login'], wechatOnly);

  app.post('/api/auth/logout', (_req, res) => {
    clearAuthCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    res.json({ user: req.user ? toPublicUser(req.user) : null });
  });

  // ---------- 微信登录（WX 模拟微信开放平台 OAuth 2.0） ----------
  function wxRedirect(res, returnTo, params) {
    const target = new URL(safeReturnTo(returnTo), 'http://yingke.local');
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        target.searchParams.set(key, String(value));
      }
    }
    return res.redirect(302, `${target.pathname}${target.search}${target.hash}`);
  }

  app.post('/api/auth/wechat/authorize', (req, res) => {
    const body = req.body ?? {};
    const returnTo = safeReturnTo(body.returnTo);
    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + wxStateTtlMs).toISOString();
    const state = randomBytes(24).toString('hex');
    const authorizeUrl = wechatClient.buildAuthorizeUrl({ state });

    db.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').run(createdAt);
    db.prepare(
      `INSERT INTO oauth_states (state_hash, redirect_uri, return_to, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sha256Hex(state), wechatClient.redirectUri, returnTo, createdAt, expiresAt);
    res.cookie(WX_STATE_COOKIE, state, { ...wxStateCookieOptions, maxAge: wxStateTtlMs });
    res.json({ authorizeUrl, expiresAt });
  });

  app.get('/api/auth/wechat/callback', async (req, res) => {
    const rawState = typeof req.query.state === 'string' ? req.query.state : '';
    const cookieState = typeof req.cookies?.[WX_STATE_COOKIE] === 'string' ? req.cookies[WX_STATE_COOKIE] : '';
    const stateHash = /^[a-f0-9]{48}$/.test(rawState) ? sha256Hex(rawState) : '';
    const stateRow = stateHash ? findOauthState.get(stateHash) : null;
    const returnTo = safeReturnTo(stateRow?.return_to);
    const nowIso = new Date().toISOString();
    res.clearCookie(WX_STATE_COOKIE, wxStateCookieOptions);

    const stateFormatValid = /^[a-f0-9]{48}$/.test(rawState) && /^[a-f0-9]{48}$/.test(cookieState);
    if (
      !stateRow ||
      !stateFormatValid ||
      !timingSafeEqual(Buffer.from(cookieState, 'hex'), Buffer.from(rawState, 'hex')) ||
      stateRow.used_at ||
      stateRow.expires_at <= nowIso
    ) {
      return wxRedirect(res, returnTo, { wechat: 'error', reason: 'state' });
    }
    const consumed = db
      .prepare('UPDATE oauth_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL')
      .run(nowIso, stateHash);
    if (consumed.changes !== 1) {
      return wxRedirect(res, returnTo, { wechat: 'error', reason: 'state' });
    }

    if (req.query.error) {
      if (req.query.error === 'access_denied') {
        return wxRedirect(res, returnTo, { wechat: 'cancelled' });
      }
      return wxRedirect(res, returnTo, { wechat: 'error', reason: 'denied' });
    }
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!/^[a-f0-9]{48}$/.test(code)) {
      return wxRedirect(res, returnTo, { wechat: 'error', reason: 'invalid_code' });
    }

    try {
      const token = await wechatClient.exchangeCode(code, stateRow.redirect_uri);
      const profile = await wechatClient.fetchUserInfo(token.accessToken);
      if (profile.openid !== token.openid) {
        throw new WechatOAuthError('bad_response', '微信用户身份不一致', 502);
      }
      const unionid = profile.unionid || token.unionid || null;

      const { userId, created } = runInTransaction(() => {
        let account = findWechatAccountByOpenid.get(profile.openid);
        if (!account && unionid) account = findWechatAccountByUnionid.get(unionid);

        if (account) {
          db.prepare(
            `UPDATE wechat_accounts
             SET openid = ?, unionid = COALESCE(?, unionid), nickname = ?, avatar_color = ?, last_login_at = ?
             WHERE openid = ?`
          ).run(profile.openid, unionid, profile.nickname, profile.avatarColor, nowIso, account.openid);
          db.prepare('UPDATE users SET avatar_url = ?, ad_uid = COALESCE(?, ad_uid) WHERE id = ?').run(
            wechatAvatarDataUrl(profile.avatarColor),
            profile.adUid || null,
            account.user_id
          );
          return { userId: account.user_id, created: false };
        }

        let username = '';
        do {
          username = `wx_${randomBytes(4).toString('hex')}`;
        } while (findUserByUsername.get(username));
        const inserted = db
          .prepare(
            `INSERT INTO users (username, nickname, password_hash, avatar_url, ad_uid, bio)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            username,
            profile.nickname,
            hashPassword(randomBytes(24).toString('hex')),
            wechatAvatarDataUrl(profile.avatarColor),
            profile.adUid || null,
            '通过微信登录加入映刻'
          );
        const nextUserId = Number(inserted.lastInsertRowid);
        db.prepare(
          `INSERT INTO wechat_accounts (openid, unionid, user_id, nickname, avatar_color, created_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(profile.openid, unionid, nextUserId, profile.nickname, profile.avatarColor, nowIso, nowIso);
        return { userId: nextUserId, created: true };
      });

      const user = findUserById.get(userId);
      if (!user) throw new Error('微信对应的映刻用户不存在');
      setAuthCookie(res, signToken(String(user.id), jwtSecret));
      return wxRedirect(res, returnTo, { wechat: 'login', ...(created ? { new: '1' } : {}) });
    } catch (error) {
      return wxRedirect(res, returnTo, { wechat: 'error', reason: wechatErrorReason(error) });
    }
  });

  // ---------- 映刻 × WX 广告平台：服务端会员签名代理 ----------
  // 浏览器只和映刻通信；映刻只使用当前登录用户的匿名 ad_uid 请求广告。
  // WX 超时或不可用时静默降级，不阻断映刻页面与登录流程。
  app.get('/api/ads/serve', async (req, res) => {
    const slotCode = typeof req.query.slotCode === 'string' ? req.query.slotCode.trim() : '';
    if (!AD_SLOT_RE.test(slotCode)) {
      return res.status(400).json({ error: '广告位编码无效', code: 'invalid_slot' });
    }
    try {
      const data = await adMemberClient.serve({
        slotCode,
        adUid: req.user?.ad_uid || null,
        context: slotCode,
      });
      if (data?.filled === false) {
        return res.json({
          filled: false,
          reason: typeof data.reason === 'string' ? data.reason.slice(0, 64) : 'no_fill',
        });
      }
      const payload = sanitizeServedAd(data, slotCode);
      if (!payload) return res.json({ filled: false, degraded: true, reason: 'bad_response' });
      return res.json(payload);
    } catch (error) {
      return res.json({
        filled: false,
        degraded: true,
        reason: error instanceof Error && typeof error.code === 'string' ? error.code : 'platform_unavailable',
      });
    }
  });

  app.post('/api/ads/impression', async (req, res) => {
    const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId.trim() : '';
    if (!AD_REQUEST_ID_RE.test(requestId)) {
      return res.status(400).json({ error: '广告请求凭证无效', code: 'invalid_request_id' });
    }
    try {
      const data = await adMemberClient.report({
        requestId,
        type: 'impression',
        adUid: req.user?.ad_uid || null,
      });
      return res.json({
        ok: data.ok === true,
        duplicate: Boolean(data.duplicate),
        billable: Boolean(data.billable),
        unbillableReason: data.unbillableReason || data.reason || null,
      });
    } catch (error) {
      return res.json({
        ok: false,
        degraded: true,
        reason: error instanceof Error && typeof error.code === 'string' ? error.code : 'platform_unavailable',
      });
    }
  });

  app.get('/api/ads/click', async (req, res) => {
    const requestId = typeof req.query.requestId === 'string' ? req.query.requestId.trim() : '';
    const fallback = withAdUnavailable(req.query.returnTo);
    if (!AD_REQUEST_ID_RE.test(requestId)) return res.redirect(302, fallback);
    try {
      const data = await adMemberClient.report({
        requestId,
        type: 'click',
        adUid: req.user?.ad_uid || null,
      });
      const target = typeof data.redirectUrl === 'string' ? data.redirectUrl.trim() : '';
      if (/^https?:\/\//i.test(target)) return res.redirect(302, target);
    } catch {
      // 广告平台不可用时仍让用户回到映刻原页面，不暴露上游错误细节。
    }
    return res.redirect(302, fallback);
  });

  // ---------- 用户资料 ----------
  app.patch('/api/users/me', requireAuth, (req, res) => {
    const body = req.body ?? {};
    const current = findUserById.get(req.user.id);
    let nickname = current.nickname;
    let bio = current.bio;
    let avatarUrl = current.avatar_url;

    if (body.nickname !== undefined) {
      if (typeof body.nickname !== 'string') {
        return res.status(400).json({ error: '昵称格式不正确' });
      }
      nickname = body.nickname.trim();
      if (!nickname || nickname.length > 20) {
        return res.status(400).json({ error: '昵称长度需为 1–20 个字符' });
      }
    }
    if (body.bio !== undefined) {
      if (typeof body.bio !== 'string') {
        return res.status(400).json({ error: '简介格式不正确' });
      }
      bio = body.bio.trim();
      if (bio.length > 100) {
        return res.status(400).json({ error: '个人简介不能超过 100 个字' });
      }
    }
    if (body.avatarUrl !== undefined) {
      if (body.avatarUrl === null || body.avatarUrl === '') {
        avatarUrl = null;
      } else if (
        typeof body.avatarUrl === 'string' &&
        /^\/media\/avatars\/[a-z0-9_-]+\.svg$/.test(body.avatarUrl)
      ) {
        avatarUrl = body.avatarUrl;
      } else {
        return res.status(400).json({ error: '头像地址无效' });
      }
    }

    db.prepare('UPDATE users SET nickname = ?, bio = ?, avatar_url = ? WHERE id = ?').run(
      nickname,
      bio,
      avatarUrl,
      req.user.id
    );
    return res.json({ user: toPublicUser(findUserById.get(req.user.id)) });
  });

  app.get('/api/users/:id', (req, res) => {
    const id = parseId(req.params.id);
    const user = id ? findUserById.get(id) : null;
    if (!user) return res.status(404).json({ error: '用户不存在' });

    const videoStats = db
      .prepare(
        'SELECT COUNT(*) AS videosCount, COALESCE(SUM(like_count), 0) AS likesReceived FROM videos WHERE user_id = ?'
      )
      .get(id);
    const { followersCount, followingCount } = getFollowStats(id);
    const isFollowing = req.user
      ? Boolean(
          db
            .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
            .get(req.user.id, id)
        )
      : false;

    return res.json({
      user: toPublicUser(user),
      stats: {
        videosCount: videoStats.videosCount,
        likesReceived: videoStats.likesReceived,
        followersCount,
        followingCount,
      },
      isFollowing,
      isSelf: Boolean(req.user && req.user.id === id),
    });
  });

  app.get('/api/users/:id/videos', (req, res) => {
    const id = parseId(req.params.id);
    const user = id ? findUserById.get(id) : null;
    if (!user) return res.status(404).json({ error: '用户不存在' });

    const type = ['works', 'likes', 'favorites'].includes(req.query.type)
      ? req.query.type
      : 'works';

    if (type !== 'works') {
      if (!req.user) return res.status(401).json({ error: '请先登录' });
      if (req.user.id !== id) {
        return res.status(403).json({ error: '只能查看自己的喜欢和收藏' });
      }
    }

    let tail = '';
    let params = [];
    if (type === 'works') {
      tail = 'WHERE v.user_id = ? ORDER BY v.created_at DESC, v.id DESC';
      params = [id];
    } else if (type === 'likes') {
      tail =
        'JOIN likes lk ON lk.video_id = v.id WHERE lk.user_id = ? ORDER BY lk.created_at DESC, v.id DESC';
      params = [id];
    } else {
      tail =
        'JOIN favorites fk ON fk.video_id = v.id WHERE fk.user_id = ? ORDER BY fk.created_at DESC, v.id DESC';
      params = [id];
    }

    const items = queryVideoCards({ viewerId: req.user?.id ?? null, tail, params });
    return res.json({ items, total: items.length, type });
  });

  app.post('/api/users/:id/follow', requireAuth, (req, res) => {
    const id = parseId(req.params.id);
    const target = id ? findUserById.get(id) : null;
    if (!target) return res.status(404).json({ error: '用户不存在' });
    if (id === req.user.id) return res.status(400).json({ error: '不能关注自己' });

    const result = runInTransaction(() => {
      const existing = db
        .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
        .get(req.user.id, id);
      if (existing) {
        db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(
          req.user.id,
          id
        );
      } else {
        db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)').run(
          req.user.id,
          id
        );
      }
      return {
        following: !existing,
        followersCount: db
          .prepare('SELECT COUNT(*) AS n FROM follows WHERE following_id = ?')
          .get(id).n,
      };
    });
    return res.json(result);
  });

  // ---------- 视频流 / 搜索 ----------
  app.get('/api/videos', (req, res) => {
    const tab = req.query.tab === 'following' ? 'following' : 'recommend';
    const page = parsePaging(req.query.page, 1, 10_000);
    const limit = parsePaging(req.query.limit, 10, 20);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().slice(0, 30) : '';
    const viewerId = req.user?.id ?? null;

    if (tab === 'following' && !req.user) {
      return res.status(401).json({ error: '登录后即可查看关注动态' });
    }

    let items = queryVideoCards({ viewerId });
    const now = Date.now();

    if (tab === 'following') {
      const following = new Set(
        db
          .prepare('SELECT following_id FROM follows WHERE follower_id = ?')
          .all(req.user.id)
          .map((row) => Number(row.following_id))
      );
      items = items
        .filter((video) => following.has(video.author.id))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    } else {
      items.sort((a, b) => recommendationScore(b, now) - recommendationScore(a, now));
    }

    if (tag) {
      const needle = tag.replace(/^#/, '').toLowerCase();
      items = items.filter((video) => video.tags.some((t) => t.toLowerCase() === needle));
    }
    if (q) {
      const needle = q.toLowerCase().replace(/^#/, '');
      items = items.filter((video) => {
        const haystack = [
          video.title,
          video.description,
          video.tags.join(' '),
          video.author.nickname,
          video.author.username,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(needle);
      });
    }

    const total = items.length;
    const start = (page - 1) * limit;
    return res.json({
      items: items.slice(start, start + limit),
      page,
      limit,
      total,
      hasMore: start + limit < total,
    });
  });

  app.get('/api/videos/:id', (req, res) => {
    const id = parseId(req.params.id);
    const video = id ? getVideoCard(id, req.user?.id ?? null) : null;
    if (!video) return res.status(404).json({ error: '视频不存在或已被删除' });
    return res.json({ video });
  });

  app.post('/api/videos/:id/view', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: '视频不存在或已被删除' });
    const result = db
      .prepare('UPDATE videos SET views_count = views_count + 1 WHERE id = ?')
      .run(id);
    if (result.changes === 0) return res.status(404).json({ error: '视频不存在或已被删除' });
    const row = db.prepare('SELECT views_count FROM videos WHERE id = ?').get(id);
    return res.json({ viewsCount: row.views_count });
  });

  app.post('/api/videos/:id/share', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(404).json({ error: '视频不存在或已被删除' });
    const result = db
      .prepare('UPDATE videos SET share_count = share_count + 1 WHERE id = ?')
      .run(id);
    if (result.changes === 0) return res.status(404).json({ error: '视频不存在或已被删除' });
    const row = db.prepare('SELECT share_count FROM videos WHERE id = ?').get(id);
    return res.json({ shareCount: row.share_count });
  });

  app.post('/api/videos/:id/like', requireAuth, (req, res) => {
    const id = parseId(req.params.id);
    const exists = id ? db.prepare('SELECT 1 FROM videos WHERE id = ?').get(id) : null;
    if (!exists) return res.status(404).json({ error: '视频不存在或已被删除' });

    const result = runInTransaction(() => {
      const liked = db
        .prepare('SELECT 1 FROM likes WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, id);
      if (liked) {
        db.prepare('DELETE FROM likes WHERE user_id = ? AND video_id = ?').run(req.user.id, id);
        db.prepare(
          'UPDATE videos SET like_count = MAX(like_count - 1, 0) WHERE id = ?'
        ).run(id);
      } else {
        db.prepare('INSERT INTO likes (user_id, video_id) VALUES (?, ?)').run(req.user.id, id);
        db.prepare('UPDATE videos SET like_count = like_count + 1 WHERE id = ?').run(id);
      }
      return {
        liked: !liked,
        likeCount: db.prepare('SELECT like_count FROM videos WHERE id = ?').get(id).like_count,
      };
    });
    return res.json(result);
  });

  app.post('/api/videos/:id/favorite', requireAuth, (req, res) => {
    const id = parseId(req.params.id);
    const exists = id ? db.prepare('SELECT 1 FROM videos WHERE id = ?').get(id) : null;
    if (!exists) return res.status(404).json({ error: '视频不存在或已被删除' });

    const result = runInTransaction(() => {
      const favorited = db
        .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, id);
      if (favorited) {
        db.prepare('DELETE FROM favorites WHERE user_id = ? AND video_id = ?').run(
          req.user.id,
          id
        );
        db.prepare(
          'UPDATE videos SET favorite_count = MAX(favorite_count - 1, 0) WHERE id = ?'
        ).run(id);
      } else {
        db.prepare('INSERT INTO favorites (user_id, video_id) VALUES (?, ?)').run(
          req.user.id,
          id
        );
        db.prepare('UPDATE videos SET favorite_count = favorite_count + 1 WHERE id = ?').run(id);
      }
      return {
        favorited: !favorited,
        favoriteCount: db
          .prepare('SELECT favorite_count FROM videos WHERE id = ?')
          .get(id).favorite_count,
      };
    });
    return res.json(result);
  });

  // ---------- 评论 ----------
  app.get('/api/videos/:id/comments', (req, res) => {
    const id = parseId(req.params.id);
    const video = id ? db.prepare('SELECT id, comment_count FROM videos WHERE id = ?').get(id) : null;
    if (!video) return res.status(404).json({ error: '视频不存在或已被删除' });

    const rows = db
      .prepare(
        `SELECT c.id, c.content, c.created_at, c.user_id, v.user_id AS video_author_id,
                u.username, u.nickname, u.avatar_url
         FROM comments c
         JOIN users u ON u.id = c.user_id
         JOIN videos v ON v.id = c.video_id
         WHERE c.video_id = ?
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT 100`
      )
      .all(id);

    const items = rows.map((row) => ({
      id: Number(row.id),
      content: row.content,
      createdAt: row.created_at,
      author: {
        id: Number(row.user_id),
        username: row.username,
        nickname: row.nickname,
        avatarUrl: row.avatar_url ?? null,
      },
      isVideoAuthor: Number(row.user_id) === Number(row.video_author_id),
      canDelete: Boolean(req.user && (req.user.id === Number(row.user_id) || req.user.id === Number(row.video_author_id))),
    }));
    return res.json({ items, total: video.comment_count });
  });

  app.post('/api/videos/:id/comments', requireAuth, (req, res) => {
    const id = parseId(req.params.id);
    const video = id
      ? db.prepare('SELECT id, user_id FROM videos WHERE id = ?').get(id)
      : null;
    if (!video) return res.status(404).json({ error: '视频不存在或已被删除' });

    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content) return res.status(400).json({ error: '评论内容不能为空' });
    if (content.length > 200) return res.status(400).json({ error: '评论最多 200 个字' });

    const result = runInTransaction(() => {
      const inserted = db
        .prepare('INSERT INTO comments (video_id, user_id, content) VALUES (?, ?, ?)')
        .run(id, req.user.id, content);
      db.prepare('UPDATE videos SET comment_count = comment_count + 1 WHERE id = ?').run(id);
      return {
        id: Number(inserted.lastInsertRowid),
        commentCount: db.prepare('SELECT comment_count FROM videos WHERE id = ?').get(id)
          .comment_count,
      };
    });

    const row = db
      .prepare('SELECT id, content, created_at, user_id FROM comments WHERE id = ?')
      .get(result.id);
    return res.status(201).json({
      comment: {
        id: Number(row.id),
        content: row.content,
        createdAt: row.created_at,
        author: {
          id: req.user.id,
          username: req.user.username,
          nickname: req.user.nickname,
          avatarUrl: req.user.avatar_url ?? null,
        },
        isVideoAuthor: req.user.id === Number(video.user_id),
        canDelete: true,
      },
      commentCount: result.commentCount,
    });
  });

  app.delete('/api/comments/:id', requireAuth, (req, res) => {
    const id = parseId(req.params.id);
    const row = id
      ? db
          .prepare(
            `SELECT c.id, c.video_id, c.user_id, v.user_id AS video_author_id
             FROM comments c JOIN videos v ON v.id = c.video_id WHERE c.id = ?`
          )
          .get(id)
      : null;
    if (!row) return res.status(404).json({ error: '评论不存在或已被删除' });
    if (req.user.id !== Number(row.user_id) && req.user.id !== Number(row.video_author_id)) {
      return res.status(403).json({ error: '没有权限删除这条评论' });
    }
    const commentCount = runInTransaction(() => {
      db.prepare('DELETE FROM comments WHERE id = ?').run(id);
      db.prepare(
        'UPDATE videos SET comment_count = MAX(comment_count - 1, 0) WHERE id = ?'
      ).run(row.video_id);
      return db.prepare('SELECT comment_count FROM videos WHERE id = ?').get(row.video_id)
        .comment_count;
    });
    return res.json({ ok: true, commentCount });
  });

  // ---------- 发现页 ----------
  app.get('/api/discover', (req, res) => {
    const viewerId = req.user?.id ?? -1;
    const all = queryVideoCards({ viewerId: req.user?.id ?? null });
    const tagCounter = new Map();
    for (const video of all) {
      for (const tag of video.tags) {
        tagCounter.set(tag, (tagCounter.get(tag) || 0) + 1);
      }
    }
    const shuffled = [...all].sort(
      (a, b) => b.likeCount + b.favoriteCount * 2 - (a.likeCount + a.favoriteCount * 2)
    );
    const tags = [...tagCounter.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
      .slice(0, 14);

    const creators = db
      .prepare(
        `SELECT u.id, u.username, u.nickname, u.avatar_url, u.bio,
                (SELECT COUNT(*) FROM videos v WHERE v.user_id = u.id) AS videos_count,
                (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers_count,
                (SELECT COALESCE(SUM(v.like_count), 0) FROM videos v WHERE v.user_id = u.id) AS likes_received,
                EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = u.id) AS is_following
         FROM users u
         WHERE EXISTS(SELECT 1 FROM videos v WHERE v.user_id = u.id)
         ORDER BY followers_count DESC, likes_received DESC, u.id ASC
         LIMIT 6`
      )
      .all(viewerId)
      .map((row) => ({
        ...toPublicUser(row),
        videosCount: row.videos_count,
        followersCount: row.followers_count,
        likesReceived: row.likes_received,
        isFollowing: Boolean(row.is_following),
        isSelf: Boolean(req.user && req.user.id === Number(row.id)),
      }));

    return res.json({
      tags,
      creators,
      featured: shuffled.slice(0, 4),
      latest: [...all]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 8),
    });
  });

  // ---------- 上传发布 ----------
  const storage = multer.diskStorage({
    destination(_req, file, cb) {
      cb(null, file.fieldname === 'video' ? videoDir : coverDir);
    },
    filename(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${Date.now()}-${randomBytes(6).toString('hex')}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: MAX_VIDEO_BYTES, files: 2, fields: 12, fieldSize: 64 * 1024 },
    fileFilter(_req, file, cb) {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (file.fieldname === 'video') {
        if (!VIDEO_EXTENSIONS.has(ext)) {
          return cb(new HttpError(400, '视频格式仅支持 MP4、WebM、MOV、M4V'));
        }
        return cb(null, true);
      }
      if (file.fieldname === 'cover') {
        if (!COVER_EXTENSIONS.has(ext)) {
          return cb(new HttpError(400, '封面格式仅支持 JPG、PNG、WebP'));
        }
        return cb(null, true);
      }
      return cb(new HttpError(400, '不支持的上传字段'));
    },
  }).fields([
    { name: 'video', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]);

  app.post('/api/videos', requireAuth, upload, (req, res, next) => {
    const videoFile = req.files?.video?.[0] ?? null;
    const coverFile = req.files?.cover?.[0] ?? null;
    const cleanup = () => {
      for (const file of [videoFile, coverFile]) {
        if (file?.path) fs.rmSync(file.path, { force: true });
      }
    };

    try {
      if (!videoFile) throw new HttpError(400, '请选择要上传的视频文件');
      if (coverFile && coverFile.size > MAX_COVER_BYTES) {
        throw new HttpError(400, '封面图片不能超过 5MB');
      }

      const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
      const description =
        typeof req.body.description === 'string' ? req.body.description.trim() : '';
      const location = typeof req.body.location === 'string' ? req.body.location.trim() : '';
      const musicTitle =
        typeof req.body.musicTitle === 'string' && req.body.musicTitle.trim()
          ? req.body.musicTitle.trim()
          : `原声 - ${req.user.nickname}`;

      if (!title) throw new HttpError(400, '请填写视频标题');
      if (title.length > 60) throw new HttpError(400, '视频标题不能超过 60 个字');
      if (description.length > 500) throw new HttpError(400, '视频描述不能超过 500 个字');
      if (location.length > 30) throw new HttpError(400, '拍摄地点不能超过 30 个字');
      if (musicTitle.length > 60) throw new HttpError(400, '音乐名称不能超过 60 个字');

      const tags = parseTagsInput(req.body.tags);
      let duration = Number.parseFloat(String(req.body.duration ?? '0'));
      if (!Number.isFinite(duration) || duration < 0) duration = 0;
      duration = Math.min(Math.round(duration * 10) / 10, 7200);

      const videoUrl = `/uploads/videos/${videoFile.filename}`;
      const coverUrl = coverFile
        ? `/uploads/covers/${coverFile.filename}`
        : '/media/covers/default.svg';

      const result = db
        .prepare(
          `INSERT INTO videos (
             user_id, title, description, tags, video_url, cover_url, duration,
             music_title, location, views_count, like_count, comment_count,
             favorite_count, share_count
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0)`
        )
        .run(
          req.user.id,
          title,
          description,
          JSON.stringify(tags),
          videoUrl,
          coverUrl,
          duration,
          musicTitle,
          location
        );

      const video = getVideoCard(Number(result.lastInsertRowid), req.user.id);
      return res.status(201).json({ video });
    } catch (error) {
      cleanup();
      return next(error);
    }
  });

  // ---------- 上传文件与前端静态资源 ----------
  app.use(
    '/uploads',
    express.static(uploadDir, {
      fallthrough: false,
      index: false,
      maxAge: '7d',
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '接口不存在' });
  });

  if (clientDist && fs.existsSync(path.join(clientDist, 'index.html'))) {
    app.use(
      express.static(clientDist, {
        index: false,
        maxAge: '1h',
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/uploads')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // ---------- 统一错误处理 ----------
  app.use((error, req, res, _next) => {
    if (res.headersSent) return;
    if (error instanceof multer.MulterError) {
      const message =
        error.code === 'LIMIT_FILE_SIZE'
          ? '视频文件不能超过 200MB'
          : error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE'
            ? '上传的文件数量或字段不正确'
            : '上传失败，请检查文件后重试';
      res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: message });
      return;
    }
    if (error?.expose || error instanceof HttpError) {
      res.status(error.status || 400).json({ error: error.message || '请求有误' });
      return;
    }
    if (error?.type === 'entity.parse.failed') {
      res.status(400).json({ error: '请求内容不是有效的 JSON' });
      return;
    }
    if (error?.status === 404 && req.path.startsWith('/uploads')) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }
    console.error('[api error]', error);
    res.status(500).json({ error: '服务器开小差了，请稍后再试' });
  });

  return app;
}
