'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  MAX_BODY_BYTES,
  MockError,
  positiveNumber,
  sendJson,
  sendHtml,
  readRawBody,
  readJsonBody,
  parseCookies,
} = require('../http-utils');
const {
  randomToken,
  sha256,
  safeEqualHash,
  hmacSha256Hex,
  hashPassword,
  verifyPassword,
} = require('../security');
const {
  DEFAULT_AD_UID_SECRET,
  DEFAULT_AD_REQUEST_TTL_MINUTES,
  DEFAULT_AD_IMPRESSION_WINDOW_MINUTES,
  DEFAULT_AD_PLATFORM_FEE_BPS,
  DEFAULT_AD_FREQUENCY_CAP,
  DEFAULT_AD_FREQUENCY_WINDOW_HOURS,
  DEFAULT_AD_HOLDOUT_PERCENT,
  DEFAULT_AD_ATTRIBUTION_WINDOW_DAYS,
} = require('./config');
const { createInterestService } = require('./interests');
const { createDeliveryService } = require('./delivery');
const {
  createAdSupply,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_DATA_URL,
} = require('./ads');

const SESSION_COOKIE = 'wx_ad_session';
const DEFAULT_CONSOLE_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MEMBER_TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const MEMBER_ROUTE_PATTERN = /^\/api\/ad\/members\/([a-z][a-z0-9_-]*)\/(events|advertisers\/bind|serve|report|conversion)$/;
const MEMBER_PATCH_PATTERN = /^\/api\/ad\/admin\/members\/(\d+)$/;
const ADVERTISER_AD_PATTERN = /^\/api\/ad\/advertiser\/ads\/(\d+)$/;
const ADVERTISER_AD_ACTION_PATTERN = /^\/api\/ad\/advertiser\/ads\/(\d+)\/(submit|pause|resume)$/;
const ADMIN_AD_PATTERN = /^\/api\/ad\/admin\/ads\/(\d+)$/;
const ADMIN_AD_ACTION_PATTERN = /^\/api\/ad\/admin\/ads\/(\d+)\/(approve|reject|take-down)$/;
const PUBLISHER_SLOT_PATTERN = /^\/api\/ad\/publisher\/slots\/(\d+)$/;
const ADVERTISER_AD_STATS_PATTERN = /^\/api\/ad\/advertiser\/ads\/(\d+)\/stats$/;
const ADMIN_SETTLEMENT_SETTLE_PATTERN = /^\/api\/ad\/admin\/settlements\/(\d+)\/settle$/;

const AVATAR_CLASSES = Object.freeze({
  '#07c160': 'wx-avatar--green',
  '#2f8fb3': 'wx-avatar--blue',
  '#e59b2d': 'wx-avatar--amber',
  '#d85d8e': 'wx-avatar--rose',
  '#2f9e7a': 'wx-avatar--teal',
  '#8b6fe8': 'wx-avatar--violet',
});

function avatarClassFor(color) {
  return AVATAR_CLASSES[String(color || '').toLowerCase()] || 'wx-avatar--green';
}

function headerText(value) {
  if (Array.isArray(value)) return value.length === 1 ? String(value[0]) : '';
  return typeof value === 'string' ? value : '';
}

function createAdPlatform({
  db, publicDir, sessionTtlMs, adUidSecret, now, tbBaseUrl, publicBaseUrl, uploadsDir, fetchImpl,
  requestTtlMs, impressionWindowMs, feeBps,
  frequencyCap, frequencyWindowMs, holdoutPercent, attributionWindowMs, holdoutSalt,
} = {}) {
  if (!db) throw new Error('createAdPlatform 需要 db');
  const ttlMs = positiveNumber(sessionTtlMs, DEFAULT_CONSOLE_SESSION_TTL_MS);
  const adPublicDir = path.resolve(publicDir || path.join(__dirname, '..', '..', 'public', 'ad'));
  const tbAppUrl = String(tbBaseUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const publicAssetBase = String(publicBaseUrl || '').trim().replace(/\/+$/, '');
  const secureCookie = ['1', 'true'].includes(String(process.env.COOKIE_SECURE || '').toLowerCase())
    ? '; Secure'
    : '';
  const dummyPasswordHash = hashPassword(crypto.randomBytes(18).toString('hex'));
  const interests = createInterestService({
    db,
    adUidSecret: adUidSecret || DEFAULT_AD_UID_SECRET,
    now,
  });
  const ads = createAdSupply({ db, uploadsDir, tbBaseUrl, fetchImpl, now });
  const delivery = createDeliveryService({
    db,
    interests,
    ads,
    now,
    requestTtlMs,
    impressionWindowMs,
    feeBps,
    frequencyCap,
    frequencyWindowMs,
    holdoutPercent,
    attributionWindowMs,
    holdoutSalt,
  });

  function assertMethod(req, expected) {
    if (req.method !== expected) {
      throw new MockError(405, 'method_not_allowed', '不支持该请求方法', { Allow: expected });
    }
  }

  function cookieAttributes(maxAgeSeconds) {
    return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secureCookie}`;
  }

  function clearSessionCookie() {
    return `${SESSION_COOKIE}=; ${cookieAttributes(0)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }

  function createSession({ adminId = null, wxUserId = null } = {}) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    db.prepare('DELETE FROM console_sessions WHERE expires_at <= ?').run(nowIso);
    const token = randomToken(32);
    const expiresAt = new Date(nowMs + ttlMs).toISOString();
    db.prepare(
      `INSERT INTO console_sessions (token_hash, admin_id, wx_user_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(sha256(token), adminId, wxUserId, nowIso, expiresAt);
    return token;
  }

  function sessionTokenFromRequest(req) {
    const cookies = parseCookies(req.headers.cookie);
    return typeof cookies[SESSION_COOKIE] === 'string' && cookies[SESSION_COOKIE]
      ? cookies[SESSION_COOKIE]
      : '';
  }

  function deleteSessionByToken(token) {
    if (!token) return;
    db.prepare('DELETE FROM console_sessions WHERE token_hash = ?').run(sha256(token));
  }

  function sessionRowFromRequest(req) {
    const token = sessionTokenFromRequest(req);
    if (!token) return null;
    const tokenHash = sha256(token);
    const row = db
      .prepare(
        `SELECT token_hash, admin_id, wx_user_id, expires_at
           FROM console_sessions
          WHERE token_hash = ?`,
      )
      .get(tokenHash);
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      db.prepare('DELETE FROM console_sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return row;
  }

  function loadWxUser(wxUserId) {
    return db
      .prepare('SELECT id, nickname, avatar_color FROM wx_users WHERE id = ?')
      .get(wxUserId);
  }

  function buildAdminUser(adminRow) {
    return {
      kind: 'admin',
      displayName: adminRow.display_name,
      roles: ['admin'],
      admin: {
        id: Number(adminRow.id),
        username: adminRow.username,
        displayName: adminRow.display_name,
      },
      wechat: null,
      advertiser: null,
      publisher: null,
    };
  }

  function buildWechatUser(wxRow) {
    const advertiser = db
      .prepare(
        `SELECT a.id, a.member_id, a.tb_merchant_id, a.shop_name, a.status,
                m.code AS member_code, m.name AS member_name, m.status AS member_status
           FROM advertiser_accounts a
           JOIN members m ON m.id = a.member_id
          WHERE a.wx_user_id = ?`,
      )
      .get(wxRow.id);
    const publisher = db
      .prepare(
        `SELECT p.id, p.member_id, p.display_name, p.status,
                m.code AS member_code, m.name AS member_name, m.status AS member_status
           FROM publisher_accounts p
           JOIN members m ON m.id = p.member_id
          WHERE p.wx_user_id = ?`,
      )
      .get(wxRow.id);

    const roles = [];
    if (advertiser && advertiser.status === 'active' && advertiser.member_status === 'active') {
      roles.push('advertiser');
    }
    if (publisher && publisher.status === 'active' && publisher.member_status === 'active') {
      roles.push('publisher');
    }

    return {
      kind: 'wechat',
      displayName: wxRow.nickname,
      roles,
      admin: null,
      wechat: {
        id: Number(wxRow.id),
        nickname: wxRow.nickname,
        avatarColor: wxRow.avatar_color,
        avatarClass: avatarClassFor(wxRow.avatar_color),
      },
      advertiser: advertiser
        ? {
            id: Number(advertiser.id),
            memberId: Number(advertiser.member_id),
            memberCode: advertiser.member_code,
            memberName: advertiser.member_name,
            tbMerchantId: Number(advertiser.tb_merchant_id),
            shopName: advertiser.shop_name,
            status: advertiser.status,
          }
        : null,
      publisher: publisher
        ? {
            id: Number(publisher.id),
            memberId: Number(publisher.member_id),
            memberCode: publisher.member_code,
            memberName: publisher.member_name,
            displayName: publisher.display_name,
            status: publisher.status,
          }
        : null,
    };
  }

  function buildUserFromSession(row) {
    if (row.admin_id !== null && row.admin_id !== undefined) {
      const admin = db
        .prepare('SELECT id, username, display_name, status FROM platform_admins WHERE id = ?')
        .get(row.admin_id);
      if (!admin || admin.status !== 'active') return null;
      return buildAdminUser(admin);
    }
    if (row.wx_user_id !== null && row.wx_user_id !== undefined) {
      const wx = loadWxUser(row.wx_user_id);
      if (!wx) return null;
      return buildWechatUser(wx);
    }
    return null;
  }

  function requireSession(req) {
    const row = sessionRowFromRequest(req);
    if (!row) throw new MockError(401, 'unauthenticated', '请先登录广告投送控制台');
    const user = buildUserFromSession(row);
    if (!user) throw new MockError(401, 'unauthenticated', '登录状态已失效，请重新登录');
    return { row, user };
  }

  function requireRole(req, role) {
    const context = requireSession(req);
    if (context.user.roles.length === 0) {
      throw new MockError(403, 'no_console_role', '该微信用户尚未成为广告投放商或广告位提供者');
    }
    if (!context.user.roles.includes(role)) {
      throw new MockError(403, 'forbidden', '当前身份无权访问该功能');
    }
    return context;
  }

  function publicMember(row) {
    return {
      id: Number(row.id),
      code: row.code,
      name: row.name,
      type: row.type,
      status: row.status,
      contactName: row.contact_name,
      key: row.key,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async function handleOptions(req, res) {
    assertMethod(req, 'GET');
    const rows = db
      .prepare('SELECT id, nickname, avatar_color FROM wx_users ORDER BY id ASC')
      .all();
    const wechatUsers = rows
      .map((row) => buildWechatUser(row))
      // 只暴露能进入控制台的账号：普通消费者没有控制台角色，不放在登录列表里。
      .filter((user) => user.roles.length > 0)
      .map((user) => ({
        id: user.wechat.id,
        nickname: user.wechat.nickname,
        avatarColor: user.wechat.avatarColor,
        avatarClass: user.wechat.avatarClass,
        roles: user.roles,
        advertiser: user.advertiser
          ? {
              memberCode: user.advertiser.memberCode,
              memberName: user.advertiser.memberName,
              tbMerchantId: user.advertiser.tbMerchantId,
              shopName: user.advertiser.shopName,
              status: user.advertiser.status,
            }
          : null,
        publisher: user.publisher
          ? {
              memberCode: user.publisher.memberCode,
              memberName: user.publisher.memberName,
              displayName: user.publisher.displayName,
              status: user.publisher.status,
            }
          : null,
      }));
    sendJson(res, 200, { ok: true, wechatUsers });
  }

  async function handleLogin(req, res) {
    assertMethod(req, 'POST');
    const body = await readJsonBody(req);

    if (body.mode === 'admin') {
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!username || !password) {
        throw new MockError(400, 'invalid_request', '请输入管理员账号和密码');
      }
      const admin = db
        .prepare(
          'SELECT id, username, password_hash, display_name, status FROM platform_admins WHERE username = ?',
        )
        .get(username);
      const valid = verifyPassword(password, admin ? admin.password_hash : dummyPasswordHash);
      if (!admin || !valid || admin.status !== 'active') {
        throw new MockError(401, 'invalid_credentials', '管理员账号或密码不正确');
      }
      const token = createSession({ adminId: Number(admin.id) });
      db.prepare('UPDATE platform_admins SET last_login_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        admin.id,
      );
      return sendJson(
        res,
        200,
        { ok: true, user: buildAdminUser(admin) },
        { 'Set-Cookie': `${SESSION_COOKIE}=${token}; ${cookieAttributes(Math.max(1, Math.floor(ttlMs / 1000)))}` },
      );
    }

    if (body.mode === 'wechat') {
      const wxUserId = Number(body.wxUserId);
      if (!Number.isInteger(wxUserId) || wxUserId <= 0) {
        throw new MockError(400, 'invalid_request', '请选择一个有效的微信用户');
      }
      const wx = loadWxUser(wxUserId);
      if (!wx) throw new MockError(404, 'wechat_user_not_found', '该微信用户不存在');
      const user = buildWechatUser(wx);
      if (user.roles.length === 0) {
        throw new MockError(403, 'no_console_role', '该微信用户尚未成为广告投放商或广告位提供者');
      }
      const token = createSession({ wxUserId: Number(wx.id) });
      return sendJson(
        res,
        200,
        { ok: true, user },
        { 'Set-Cookie': `${SESSION_COOKIE}=${token}; ${cookieAttributes(Math.max(1, Math.floor(ttlMs / 1000)))}` },
      );
    }

    throw new MockError(400, 'invalid_request', '不支持的登录方式');
  }

  async function handleMe(req, res) {
    assertMethod(req, 'GET');
    const { user } = requireSession(req);
    if (user.roles.length === 0) {
      throw new MockError(403, 'no_console_role', '该微信用户尚未成为广告投放商或广告位提供者');
    }
    sendJson(res, 200, { ok: true, user });
  }

  async function handleLogout(req, res) {
    assertMethod(req, 'POST');
    deleteSessionByToken(sessionTokenFromRequest(req));
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
  }

  async function handleListMembers(req, res) {
    assertMethod(req, 'GET');
    requireRole(req, 'admin');
    const rows = db
      .prepare(
        `SELECT id, code, name, type, status, contact_name, key, created_at, updated_at
           FROM members
          ORDER BY CASE code WHEN 'tb' THEN 0 ELSE 1 END, id ASC`,
      )
      .all();
    sendJson(res, 200, { ok: true, members: rows.map(publicMember) });
  }

  async function handlePatchMember(req, res, memberId, rawBody) {
    requireRole(req, 'admin');
    const body = await parseJsonObject(rawBody);
    const allowed = new Set(['name', 'contactName', 'status']);
    const keys = Object.keys(body);
    if (keys.length === 0) throw new MockError(400, 'invalid_request', '至少提供一个要修改的字段');
    for (const key of keys) {
      if (!allowed.has(key)) throw new MockError(400, 'invalid_request', `不支持修改字段：${key}`);
    }

    const updates = [];
    const values = [];
    if (Object.prototype.hasOwnProperty.call(body, 'name')) {
      if (typeof body.name !== 'string') throw new MockError(400, 'invalid_request', '会员名称必须是字符串');
      const name = body.name.trim();
      if (!name || name.length > 40) throw new MockError(400, 'invalid_request', '会员名称长度必须在 1–40 个字符之间');
      updates.push('name = ?');
      values.push(name);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'contactName')) {
      if (typeof body.contactName !== 'string') throw new MockError(400, 'invalid_request', '联系人必须是字符串');
      const contactName = body.contactName.trim();
      if (contactName.length > 40) throw new MockError(400, 'invalid_request', '联系人长度不能超过 40 个字符');
      updates.push('contact_name = ?');
      values.push(contactName);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'status')) {
      if (body.status !== 'active' && body.status !== 'disabled') {
        throw new MockError(400, 'invalid_request', '状态只能是 active 或 disabled');
      }
      updates.push('status = ?');
      values.push(body.status);
    }

    const existing = db
      .prepare('SELECT id FROM members WHERE id = ?')
      .get(memberId);
    if (!existing) throw new MockError(404, 'member_not_found', '会员不存在');

    const nowIso = new Date().toISOString();
    updates.push('updated_at = ?');
    values.push(nowIso, memberId);
    db.prepare(`UPDATE members SET ${updates.join(', ')} WHERE id = ?`).run(...values);
    const row = db
      .prepare(
        `SELECT id, code, name, type, status, contact_name, key, created_at, updated_at
           FROM members WHERE id = ?`,
      )
      .get(memberId);
    sendJson(res, 200, { ok: true, member: publicMember(row) });
  }

  async function parseJsonObject(rawBody) {
    const text = rawBody.toString('utf8').trim();
    if (!text) throw new MockError(400, 'invalid_request', '请求内容不能为空');
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new MockError(400, 'invalid_request', '请求内容不是有效的 JSON');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new MockError(400, 'invalid_request', '请求内容格式不正确');
    }
    return data;
  }

  async function handleMemberSkeleton(req, res, pathname, memberCode, action) {
    if (req.method !== 'POST') {
      throw new MockError(405, 'method_not_allowed', '会员接口仅支持 POST', { Allow: 'POST' });
    }

    const key = headerText(req.headers['x-wx-key']);
    const timestampText = headerText(req.headers['x-wx-timestamp']);
    const requestId = headerText(req.headers['x-wx-request-id']);
    const signature = headerText(req.headers['x-wx-signature']);
    if (!key || !timestampText || !requestId || !signature) {
      throw new MockError(401, 'invalid_member_signature', '缺少会员签名请求头');
    }
    if (!/^\d{10,16}$/.test(timestampText)) {
      throw new MockError(401, 'invalid_member_signature', '会员签名时间戳格式不正确');
    }
    const timestamp = Number(timestampText);
    if (!Number.isSafeInteger(timestamp) || Math.abs(Date.now() - timestamp) > MEMBER_TIMESTAMP_TOLERANCE_MS) {
      throw new MockError(401, 'stale_request_timestamp', '会员请求时间戳已过期或超出允许范围');
    }
    if (!REQUEST_ID_PATTERN.test(requestId)) {
      throw new MockError(401, 'invalid_member_signature', '会员请求标识格式不正确');
    }
    if (!/^[a-fA-F0-9]{64}$/.test(signature)) {
      throw new MockError(401, 'invalid_member_signature', '会员签名格式不正确');
    }

    const rawBody = await readRawBody(req, MAX_BODY_BYTES);
    const member = db
      .prepare('SELECT id, code, type, status, key, secret FROM members WHERE key = ?')
      .get(key);
    if (!member || member.code !== memberCode) {
      throw new MockError(403, 'member_key_mismatch', '会员 Key 与接口所属会员不匹配');
    }
    if (member.status !== 'active') {
      throw new MockError(403, 'member_disabled', '该会员已被禁用，无法调用广告平台接口');
    }
    if (member.type === 'ecommerce' && !['events', 'advertisers/bind', 'conversion'].includes(action)) {
      throw new MockError(403, 'member_key_mismatch', '该会员无权调用此接口');
    }
    if (member.type === 'media' && !['serve', 'report'].includes(action)) {
      throw new MockError(403, 'member_key_mismatch', '该会员无权调用此接口');
    }

    // 对原始请求字节做 SHA-256，十六进制小写摘要参与签名串。
    const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const canonical = ['POST', pathname, timestampText, requestId, bodyHash].join('\n');
    const expected = hmacSha256Hex(member.secret, canonical);
    if (!safeEqualHash(signature.toLowerCase(), expected)) {
      throw new MockError(401, 'invalid_member_signature', '会员请求签名校验失败');
    }

    const body = await parseJsonObject(rawBody);
    if (action === 'events') {
      const result = interests.ingestEvents(body.events);
      sendJson(res, 200, { ok: true, ...result });
      return;
    }
    if (action === 'advertisers/bind') {
      const advertiser = interests.bindAdvertiser(body);
      sendJson(res, 200, { ok: true, advertiser });
      return;
    }
    if (action === 'serve') {
      const served = delivery.serve(member, body);
      if (served.filled && typeof served.imageUrl === 'string' && served.imageUrl.startsWith('/')) {
        const host = headerText(req.headers.host) || '127.0.0.1:8090';
        // HTTPS 隧道下不能用 http 拼相对素材地址，否则浏览器会按混合内容拦截。
        served.imageUrl = `${publicAssetBase || `http://${host}`}${served.imageUrl}`;
        if (served.ad) served.ad.imageUrl = served.imageUrl;
      }
      sendJson(res, 200, served);
      return;
    }
    if (action === 'report') {
      const reported = delivery.report(member, body);
      sendJson(res, 200, reported);
      return;
    }
    if (action === 'conversion') {
      if (member.code !== 'tb') throw new MockError(403, 'member_key_mismatch', '仅橙淘电商会员可上报转化');
      sendJson(res, 200, delivery.reportConversion(member, body));
      return;
    }
    throw new MockError(404, 'not_found', '接口不存在');
  }

  async function handleBillingApi(req, res, query, pathname) {
    if (pathname === '/api/ad/admin/overview') {
      assertMethod(req, 'GET');
      requireRole(req, 'admin');
      sendJson(res, 200, delivery.adminOverview());
      return true;
    }
    if (pathname === '/api/ad/admin/analytics') {
      assertMethod(req, 'GET');
      requireRole(req, 'admin');
      sendJson(res, 200, delivery.adminAnalytics(query));
      return true;
    }
    if (pathname === '/api/ad/admin/ledger') {
      assertMethod(req, 'GET');
      requireRole(req, 'admin');
      sendJson(res, 200, delivery.listAdminLedger(query));
      return true;
    }
    if (pathname === '/api/ad/admin/settlements') {
      if (req.method === 'GET') {
        requireRole(req, 'admin');
        sendJson(res, 200, delivery.listAdminSettlements(query));
        return true;
      }
      if (req.method === 'POST') {
        const { row } = requireRole(req, 'admin');
        const body = await readJsonBody(req, { allowEmpty: true });
        sendJson(res, 201, delivery.createAdminSettlement(Number(row.admin_id), body));
        return true;
      }
      throw new MockError(405, 'method_not_allowed', '该接口仅支持 GET 或 POST', { Allow: 'GET, POST' });
    }
    let match = ADMIN_SETTLEMENT_SETTLE_PATTERN.exec(pathname);
    if (match) {
      assertMethod(req, 'POST');
      const { row } = requireRole(req, 'admin');
      sendJson(res, 200, delivery.settleAdminSettlement(Number(row.admin_id), match[1]));
      return true;
    }
    if (pathname === '/api/ad/advertiser/stats') {
      assertMethod(req, 'GET');
      const { user } = requireRole(req, 'advertiser');
      sendJson(res, 200, delivery.advertiserStats(user, query));
      return true;
    }
    if (pathname === '/api/ad/advertiser/ledger') {
      assertMethod(req, 'GET');
      const { user } = requireRole(req, 'advertiser');
      sendJson(res, 200, delivery.listAdvertiserLedger(user, query));
      return true;
    }
    match = ADVERTISER_AD_STATS_PATTERN.exec(pathname);
    if (match) {
      assertMethod(req, 'GET');
      const { user } = requireRole(req, 'advertiser');
      sendJson(res, 200, delivery.advertiserAdStats(user, match[1], query));
      return true;
    }
    if (pathname === '/api/ad/publisher/stats') {
      assertMethod(req, 'GET');
      const { user } = requireRole(req, 'publisher');
      sendJson(res, 200, delivery.publisherStats(user, query));
      return true;
    }
    if (pathname === '/api/ad/publisher/ledger') {
      assertMethod(req, 'GET');
      const { user } = requireRole(req, 'publisher');
      sendJson(res, 200, delivery.listPublisherLedger(user, query));
      return true;
    }
    if (pathname === '/api/ad/publisher/settlements') {
      assertMethod(req, 'GET');
      const { user } = requireRole(req, 'publisher');
      sendJson(res, 200, delivery.listPublisherSettlements(user, query));
      return true;
    }
    return false;
  }

  async function handleAdminInterests(req, res, url, pathname) {
    if (pathname === '/api/ad/admin/interests') {
      assertMethod(req, 'GET');
      requireRole(req, 'admin');
      const q = url.searchParams.get('q') || '';
      sendJson(res, 200, {
        ok: true,
        profiles: interests.listProfiles(q),
        q: q.trim(),
        generatedAt: new Date(Number(now ? now() : Date.now())).toISOString(),
      });
      return true;
    }

    const detailMatch = /^\/api\/ad\/admin\/interests\/([^/]+)$/.exec(pathname);
    if (detailMatch) {
      assertMethod(req, 'GET');
      requireRole(req, 'admin');
      const profile = interests.getProfile(detailMatch[1]);
      sendJson(res, 200, { ok: true, profile });
      return true;
    }

    const adjustMatch = /^\/api\/ad\/admin\/interests\/([^/]+)\/adjust$/.exec(pathname);
    if (adjustMatch) {
      assertMethod(req, 'POST');
      const { row } = requireRole(req, 'admin');
      const body = await readJsonBody(req, { limit: MAX_BODY_BYTES });
      const result = interests.adjustInterest(adjustMatch[1], body, Number(row.admin_id));
      sendJson(res, 200, { ok: true, result });
      return true;
    }

    const resetMatch = /^\/api\/ad\/admin\/interests\/([^/]+)\/reset$/.exec(pathname);
    if (resetMatch) {
      assertMethod(req, 'POST');
      const { row } = requireRole(req, 'admin');
      const body = await readJsonBody(req, { allowEmpty: true, limit: MAX_BODY_BYTES });
      const result = interests.resetInterests(
        resetMatch[1],
        Number(row.admin_id),
        body.note || '',
      );
      sendJson(res, 200, { ok: true, result });
      return true;
    }

    const tagMatch = /^\/api\/ad\/admin\/interests\/([^/]+)\/tags\/([^/]+)$/.exec(pathname);
    if (tagMatch) {
      assertMethod(req, 'DELETE');
      const { row } = requireRole(req, 'admin');
      const result = interests.removeInterest(
        tagMatch[1],
        tagMatch[2],
        Number(row.admin_id),
        url.searchParams.get('note') || '',
      );
      sendJson(res, 200, { ok: true, result });
      return true;
    }
    return false;
  }

  async function readJsonWithoutActionHint(req) {
    const raw = await readRawBody(req, MAX_UPLOAD_DATA_URL + 4096);
    let data;
    try {
      data = JSON.parse(raw.toString('utf8') || '{}');
    } catch {
      throw new MockError(400, 'invalid_request', '请求内容不是有效的 JSON');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new MockError(400, 'invalid_request', '请求内容格式不正确');
    }
    return data;
  }

  async function handleAdsApi(req, res, url, pathname) {
    const advertiserPath = pathname === '/api/ad/advertiser'
      || pathname.startsWith('/api/ad/advertiser/');
    const adminPath = pathname === '/api/ad/admin/ads' || pathname.startsWith('/api/ad/admin/ads/');
    const publisherPath = pathname === '/api/ad/publisher'
      || pathname.startsWith('/api/ad/publisher/');
    if (!advertiserPath && !adminPath && !publisherPath) return false;
    const query = Object.fromEntries(url.searchParams.entries());

    if (advertiserPath) {
      const { user } = requireRole(req, 'advertiser');
      if (pathname === '/api/ad/advertiser/dashboard') {
        assertMethod(req, 'GET');
        sendJson(res, 200, await ads.dashboardForAdvertiser(user));
        return true;
      }
      if (pathname === '/api/ad/advertiser/products') {
        assertMethod(req, 'GET');
        sendJson(res, 200, await ads.listAdvertiserProducts(user));
        return true;
      }
      if (pathname === '/api/ad/advertiser/ads') {
        if (req.method === 'GET') {
          sendJson(res, 200, ads.listAdvertiserAds(user, query));
          return true;
        }
        if (req.method === 'POST') {
          const body = await readJsonBody(req, { limit: MAX_UPLOAD_DATA_URL });
          sendJson(res, 201, await ads.createAdvertiserAd(user, body));
          return true;
        }
        throw new MockError(405, 'method_not_allowed', '该接口仅支持 GET 或 POST', { Allow: 'GET, POST' });
      }
      if (pathname === '/api/ad/advertiser/uploads') {
        assertMethod(req, 'POST');
        const body = await readJsonWithoutActionHint(req);
        sendJson(res, 201, ads.uploadCreative(user, body));
        return true;
      }
      let match = ADVERTISER_AD_ACTION_PATTERN.exec(pathname);
      if (match) {
        assertMethod(req, 'POST');
        const adId = match[1];
        const action = match[2];
        let payload;
        if (action === 'submit') payload = await ads.submitAdvertiserAd(user, adId);
        else if (action === 'pause') payload = ads.pauseAdvertiserAd(user, adId);
        else payload = ads.resumeAdvertiserAd(user, adId);
        sendJson(res, 200, payload);
        return true;
      }
      match = ADVERTISER_AD_PATTERN.exec(pathname);
      if (match) {
        const adId = match[1];
        if (req.method === 'GET') {
          sendJson(res, 200, ads.getAdvertiserAd(user, adId));
          return true;
        }
        if (req.method === 'PATCH') {
          const body = await readJsonBody(req, { limit: MAX_UPLOAD_DATA_URL });
          sendJson(res, 200, await ads.updateAdvertiserAd(user, adId, body));
          return true;
        }
        if (req.method === 'DELETE') {
          sendJson(res, 200, ads.deleteAdvertiserAd(user, adId));
          return true;
        }
        throw new MockError(405, 'method_not_allowed', '该接口仅支持 GET、PATCH 或 DELETE', { Allow: 'GET, PATCH, DELETE' });
      }
      throw new MockError(404, 'not_found', '接口不存在');
    }

    if (adminPath) {
      const { row: sessionRow } = requireRole(req, 'admin');
      const adminId = Number(sessionRow.admin_id);
      if (pathname === '/api/ad/admin/ads') {
        assertMethod(req, 'GET');
        sendJson(res, 200, ads.listAdminAds(query));
        return true;
      }
      let match = ADMIN_AD_ACTION_PATTERN.exec(pathname);
      if (match) {
        assertMethod(req, 'POST');
        const adId = match[1];
        const action = match[2];
        const body = await readJsonBody(req, { allowEmpty: true });
        if (action === 'approve') {
          sendJson(res, 200, ads.reviewAdminAd(adminId, adId, { action: 'approve', reason: body.reason }));
        } else if (action === 'reject') {
          sendJson(res, 200, ads.reviewAdminAd(adminId, adId, { action: 'reject', reason: body.reason }));
        } else {
          sendJson(res, 200, ads.takeDownAdminAd(adminId, adId, { reason: body.reason }));
        }
        return true;
      }
      match = ADMIN_AD_PATTERN.exec(pathname);
      if (match) {
        assertMethod(req, 'GET');
        sendJson(res, 200, ads.getAdminAd(match[1]));
        return true;
      }
      throw new MockError(404, 'not_found', '接口不存在');
    }

    const { user } = requireRole(req, 'publisher');
    if (pathname === '/api/ad/publisher/dashboard') {
      assertMethod(req, 'GET');
      sendJson(res, 200, ads.dashboardForPublisher(user));
      return true;
    }
    if (pathname === '/api/ad/publisher/slots') {
      if (req.method === 'GET') {
        sendJson(res, 200, ads.listPublisherSlots(user));
        return true;
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(res, 201, ads.createPublisherSlot(user, body));
        return true;
      }
      throw new MockError(405, 'method_not_allowed', '该接口仅支持 GET 或 POST', { Allow: 'GET, POST' });
    }
    const slotMatch = PUBLISHER_SLOT_PATTERN.exec(pathname);
    if (slotMatch) {
      assertMethod(req, 'PATCH');
      const body = await readJsonBody(req);
      sendJson(res, 200, ads.updatePublisherSlot(user, slotMatch[1], body));
      return true;
    }
    throw new MockError(404, 'not_found', '接口不存在');
  }

  async function handleApi(req, res, url, pathname) {
    try {
      if (pathname === '/api/ad/auth/options') {
        await handleOptions(req, res);
        return true;
      }
      if (pathname === '/api/ad/auth/login') {
        await handleLogin(req, res);
        return true;
      }
      if (pathname === '/api/ad/auth/me') {
        await handleMe(req, res);
        return true;
      }
      if (pathname === '/api/ad/auth/logout') {
        await handleLogout(req, res);
        return true;
      }
      if (pathname === '/api/ad/admin/members') {
        await handleListMembers(req, res);
        return true;
      }
      if (pathname.startsWith('/api/ad/admin/interests')) {
        const handled = await handleAdminInterests(req, res, url, pathname);
        if (handled) return true;
      }
      const query = Object.fromEntries(url.searchParams.entries());
      if (await handleBillingApi(req, res, query, pathname)) return true;
      if (await handleAdsApi(req, res, url, pathname)) return true;
      const patchMatch = MEMBER_PATCH_PATTERN.exec(pathname);
      if (patchMatch) {
        if (req.method !== 'PATCH') {
          throw new MockError(405, 'method_not_allowed', '该接口仅支持 PATCH', { Allow: 'PATCH' });
        }
        const memberId = Number(patchMatch[1]);
        const rawBody = await readRawBody(req, MAX_BODY_BYTES);
        await handlePatchMember(req, res, memberId, rawBody);
        return true;
      }
      const memberMatch = MEMBER_ROUTE_PATTERN.exec(pathname);
      if (memberMatch) {
        await handleMemberSkeleton(req, res, pathname, memberMatch[1], memberMatch[2]);
        return true;
      }
      throw new MockError(404, 'not_found', '接口不存在');
    } catch (error) {
      if (error instanceof MockError) {
        sendJson(
          res,
          error.status,
          { ok: false, error: error.code, message: error.message },
          error.headers,
        );
      } else {
        console.error('[ad-platform] 未处理异常:', error);
        if (!res.headersSent) {
          sendJson(res, 500, { ok: false, error: 'internal_error', message: '广告平台内部错误' });
        } else {
          res.end();
        }
      }
    }
    return true;
  }

  async function handlePage(req, res, method) {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(
        res,
        405,
        { ok: false, error: 'method_not_allowed', message: '该页面仅支持 GET 或 HEAD 请求' },
        { Allow: 'GET, HEAD' },
      );
      return;
    }
    let html;
    try {
      html = fs.readFileSync(path.join(adPublicDir, 'index.html'), 'utf8');
    } catch (error) {
      console.error('[ad-platform] 无法读取控制台页面:', error.message);
      sendHtml(res, 500, '<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><body>控制台页面未就绪</body></html>');
      return;
    }
    html = html.replace('__TB_APP_URL__', tbAppUrl
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;'));
    sendHtml(res, 200, html);
  }

  return {
    handleApi,
    handlePage,
    sessionCookieName: SESSION_COOKIE,
    publicDir: adPublicDir,
    uploadsDir: ads.uploadsDir,
  };
}

module.exports = {
  createAdPlatform,
  SESSION_COOKIE,
  DEFAULT_CONSOLE_SESSION_TTL_MS,
};
