'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {
  createDatabase,
  runInTransaction,
  DEFAULT_CLIENTS,
} = require('./db');
const {
  randomToken,
  sha256,
  safeEqualHash,
  deriveAdUid,
} = require('./security');
const {
  MockError,
  positiveNumber,
  sendJson,
  sendHtml,
  sendRedirect,
  readJsonBody,
  readFormBody,
} = require('./http-utils');
const {
  DEFAULT_AD_UID_SECRET,
  normalizeMembers,
} = require('./ad/config');
const { createAdPlatform } = require('./ad/platform');
const { UPLOAD_NAME_RE, mimeForUpload } = require('./ad/ads');
const {
  renderLandingPage,
  renderAuthorizePage,
  renderErrorPage,
  avatarClassFor,
} = require('./oauth-page');

const DEFAULT_AUTHORIZE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_CODE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STATE_PATTERN = /^[\x21-\x7e]{1,512}$/;
const SCOPE_PATTERN = /^[A-Za-z0-9_:.\- ]{1,128}$/;

const STATIC_FILES = {
  '/assets/wechat.css': { file: 'wechat.css', type: 'text/css; charset=utf-8' },
  '/assets/wechat.js': { file: 'wechat.js', type: 'text/javascript; charset=utf-8' },
  '/assets/ad.css': { file: 'ad/ad.css', type: 'text/css; charset=utf-8' },
  '/assets/ad.js': { file: 'ad/ad.js', type: 'text/javascript; charset=utf-8' },
  '/assets/growth.css': { file: 'ad/growth.css', type: 'text/css; charset=utf-8' },
  '/assets/growth.js': { file: 'ad/growth.js', type: 'text/javascript; charset=utf-8' },
  '/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml; charset=utf-8' },
};

function createApp(options = {}) {
  const dbPath = options.dbPath || path.join(__dirname, '..', 'data', 'wx.db');
  const publicDir = path.resolve(options.publicDir || path.join(__dirname, '..', 'public'));
  const members = normalizeMembers(options.members || undefined);
  const tbBaseUrl = String(options.tbBaseUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const publicBaseUrl = String(options.publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (publicBaseUrl) {
    let parsedPublicBase;
    try {
      parsedPublicBase = new URL(publicBaseUrl);
    } catch {
      throw new Error('PUBLIC_BASE_URL 不是有效的 URL');
    }
    if (parsedPublicBase.protocol !== 'http:' && parsedPublicBase.protocol !== 'https:') {
      throw new Error('PUBLIC_BASE_URL 仅支持 http 或 https 协议');
    }
  }
  const uploadsDir = path.resolve(options.uploadsDir || path.join(__dirname, '..', 'uploads', 'ads'));
  const db = createDatabase(dbPath, {
    seed: options.seed !== false,
    clients: options.clients || DEFAULT_CLIENTS,
    members,
    adminUsername: options.adminUsername,
    adminPassword: options.adminPassword,
    seedNowMs: options.seedNowMs,
    demoSeed: options.demoSeed,
    adUidSecret: options.adUidSecret,
    tbBaseUrl: options.tbBaseUrl || options.demoAppUrl || tbBaseUrl,
  });
  const adUidSecret = options.adUidSecret || DEFAULT_AD_UID_SECRET;
  const adPlatform = createAdPlatform({
    db,
    publicDir: path.join(publicDir, 'ad'),
    sessionTtlMs: options.consoleSessionTtlMs,
    adUidSecret,
    now: options.now,
    tbBaseUrl,
    publicBaseUrl,
    uploadsDir,
    fetchImpl: options.fetchImpl,
    requestTtlMs: options.requestTtlMs,
    impressionWindowMs: options.impressionWindowMs,
    feeBps: options.feeBps,
    frequencyCap: options.frequencyCap,
    frequencyWindowMs: options.frequencyWindowMs,
    holdoutPercent: options.holdoutPercent,
    attributionWindowMs: options.attributionWindowMs,
    holdoutSalt: options.holdoutSalt,
  });
  const authorizeTtlMs = positiveNumber(options.authorizeTtlMs, DEFAULT_AUTHORIZE_TTL_MS);
  const codeTtlMs = positiveNumber(options.codeTtlMs, DEFAULT_CODE_TTL_MS);
  const tokenTtlMs = positiveNumber(options.tokenTtlMs, DEFAULT_TOKEN_TTL_MS);
  const demoAppUrl = options.demoAppUrl || 'http://127.0.0.1:8080';

  function expireStaleTransactions(nowMs = Date.now()) {
    db.prepare(
      `UPDATE oauth_transactions SET status = 'expired'
       WHERE status IN ('pending', 'scanned') AND expires_at <= ?`,
    ).run(new Date(nowMs).toISOString());
  }

  function cleanupExpired(nowMs = Date.now()) {
    const nowIso = new Date(nowMs).toISOString();
    db.prepare('DELETE FROM oauth_tokens WHERE expires_at <= ?').run(nowIso);
    db.prepare('DELETE FROM oauth_codes WHERE expires_at <= ?').run(nowIso);
    expireStaleTransactions(nowMs);
    db.prepare('DELETE FROM oauth_transactions WHERE expires_at < ?').run(
      new Date(nowMs - 7 * DAY_MS).toISOString(),
    );
  }

  function getClient(clientId) {
    if (typeof clientId !== 'string' || !clientId || clientId.length > 128) return null;
    const row = db
      .prepare(
        `SELECT client_id, name, client_secret_hash, redirect_uris
         FROM oauth_clients WHERE client_id = ?`,
      )
      .get(clientId);
    if (!row) return null;
    let redirectUris = [];
    try {
      const parsed = JSON.parse(row.redirect_uris);
      if (Array.isArray(parsed)) redirectUris = parsed.filter((item) => typeof item === 'string');
    } catch {
      redirectUris = [];
    }
    return {
      clientId: row.client_id,
      name: row.name,
      secretHash: row.client_secret_hash,
      redirectUris,
    };
  }

  function publicProfile(row) {
    return {
      id: Number(row.id),
      nickname: row.nickname,
      avatarColor: row.avatar_color,
      avatarClass: avatarClassFor(row.avatar_color),
    };
  }

  function loadTransaction(txId) {
    if (!/^[a-f0-9]{36}$/.test(String(txId || ''))) {
      throw new MockError(404, 'transaction_not_found', '授权请求不存在');
    }
    expireStaleTransactions();
    const row = db.prepare('SELECT * FROM oauth_transactions WHERE tx_id = ?').get(txId);
    if (!row) throw new MockError(404, 'transaction_not_found', '授权请求不存在');
    return row;
  }

  function profileFromTransaction(tx) {
    if (!tx.wx_user_id) return null;
    const row = db
      .prepare('SELECT id, nickname, avatar_color FROM wx_users WHERE id = ?')
      .get(tx.wx_user_id);
    return row ? publicProfile(row) : null;
  }

  function serializeTransaction(tx) {
    return {
      txId: tx.tx_id,
      status: tx.status,
      clientId: tx.client_id,
      scope: tx.scope,
      createdAt: tx.created_at,
      expiresAt: tx.expires_at,
      scannedAt: tx.scanned_at || null,
      decidedAt: tx.decided_at || null,
    };
  }

  function redirectWithCode(tx, code) {
    const target = new URL(tx.redirect_uri);
    target.searchParams.set('code', code);
    target.searchParams.set('state', tx.state);
    return target.toString();
  }

  function redirectWithDenial(tx) {
    const target = new URL(tx.redirect_uri);
    target.searchParams.set('error', 'access_denied');
    target.searchParams.set('state', tx.state);
    return target.toString();
  }

  function handleAuthorizePage(res, url) {
    const clientId = url.searchParams.get('client_id');
    const redirectUri = url.searchParams.get('redirect_uri');
    const responseType = url.searchParams.get('response_type');
    const state = url.searchParams.get('state');
    const rawScope = url.searchParams.get('scope');

    const client = getClient(clientId);
    if (!client) {
      return sendHtml(
        res,
        400,
        renderErrorPage({
          title: '应用未登记',
          message: 'client_id 未在 WX 模拟开放平台登记，无法发起授权。',
        }),
      );
    }
    if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
      return sendHtml(
        res,
        400,
        renderErrorPage({
          title: '回调地址无效',
          message: 'redirect_uri 与登记的回调白名单不完全一致，授权请求已被拒绝。',
        }),
      );
    }
    if (responseType !== 'code') {
      return sendHtml(
        res,
        400,
        renderErrorPage({
          title: '授权类型不支持',
          message: 'response_type 必须为 code（授权码模式）。',
        }),
      );
    }
    if (!state || !STATE_PATTERN.test(state)) {
      return sendHtml(
        res,
        400,
        renderErrorPage({
          title: '缺少有效 state',
          message: '授权请求必须携带用于防止 CSRF 的 state 参数。',
        }),
      );
    }
    const scope = rawScope === null || rawScope === '' ? 'snsapi_login' : rawScope;
    if (!SCOPE_PATTERN.test(scope)) {
      return sendHtml(
        res,
        400,
        renderErrorPage({
          title: '授权范围无效',
          message: 'scope 参数格式不正确。',
        }),
      );
    }

    const nowMs = Date.now();
    cleanupExpired(nowMs);
    const txId = randomToken(18);
    const expiresAtMs = nowMs + authorizeTtlMs;
    db.prepare(
      `INSERT INTO oauth_transactions
        (tx_id, client_id, redirect_uri, scope, state, status, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).run(
      txId,
      client.clientId,
      redirectUri,
      scope,
      state,
      new Date(nowMs).toISOString(),
      new Date(expiresAtMs).toISOString(),
    );
    const profiles = db
      .prepare('SELECT id, nickname, avatar_color FROM wx_users ORDER BY id ASC LIMIT 20')
      .all();
    return sendHtml(
      res,
      200,
      renderAuthorizePage({
        transaction: { txId, scope, expiresAtMs },
        clientName: client.name,
        profiles,
        codeTtlSeconds: Math.round(codeTtlMs / 1000),
      }),
    );
  }

  function handleTransactionStatus(res, txId) {
    const tx = loadTransaction(txId);
    sendJson(res, 200, {
      ok: true,
      transaction: serializeTransaction(tx),
      profile: profileFromTransaction(tx),
    });
  }

  async function handleTransactionScan(req, res, txId) {
    const tx = loadTransaction(txId);
    if (tx.status === 'expired') {
      throw new MockError(410, 'transaction_expired', '二维码已过期，请刷新后重试');
    }
    const body = await readJsonBody(req);
    const wxUserId = Number(body.wxUserId);
    if (!Number.isInteger(wxUserId) || wxUserId < 1) {
      throw new MockError(400, 'invalid_request', '请选择一个有效的模拟微信账号');
    }

    if (tx.status === 'scanned') {
      if (Number(tx.wx_user_id) === wxUserId) {
        return sendJson(res, 200, {
          ok: true,
          status: 'scanned',
          profile: profileFromTransaction(tx),
          expiresAt: tx.expires_at,
        });
      }
      throw new MockError(409, 'transaction_already_scanned', '该二维码已被其他微信账号扫描');
    }
    if (tx.status !== 'pending') {
      throw new MockError(409, 'transaction_closed', '本次授权已结束，请刷新二维码后重试');
    }

    const user = db
      .prepare('SELECT id, nickname, avatar_color FROM wx_users WHERE id = ?')
      .get(wxUserId);
    if (!user) throw new MockError(404, 'wx_user_not_found', '模拟微信账号不存在');

    const result = db
      .prepare(
        `UPDATE oauth_transactions
         SET status = 'scanned', wx_user_id = ?, scanned_at = ?
         WHERE tx_id = ? AND status = 'pending'`,
      )
      .run(wxUserId, new Date().toISOString(), txId);
    if (result.changes !== 1) {
      throw new MockError(409, 'transaction_closed', '本次授权状态已变化，请刷新二维码后重试');
    }
    sendJson(res, 200, {
      ok: true,
      status: 'scanned',
      profile: publicProfile(user),
      expiresAt: tx.expires_at,
    });
  }

  function handleTransactionApprove(res, txId) {
    const tx = loadTransaction(txId);
    if (tx.status === 'expired') {
      throw new MockError(410, 'transaction_expired', '二维码已过期，请刷新后重试');
    }
    if (tx.status === 'pending') {
      throw new MockError(409, 'scan_required', '请先在模拟手机上扫码');
    }
    if (tx.status !== 'scanned') {
      throw new MockError(409, 'transaction_closed', '本次授权已结束，请刷新二维码后重试');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const code = randomToken(24);
    const codeHash = sha256(code);
    runInTransaction(db, () => {
      const updated = db
        .prepare(
          `UPDATE oauth_transactions SET status = 'authorized', decided_at = ?
           WHERE tx_id = ? AND status = 'scanned'`,
        )
        .run(nowIso, txId);
      if (updated.changes !== 1) {
        throw new MockError(409, 'transaction_closed', '本次授权状态已变化，请刷新二维码后重试');
      }
      db.prepare(
        `INSERT INTO oauth_codes
          (code_hash, client_id, redirect_uri, wx_user_id, scope, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        codeHash,
        tx.client_id,
        tx.redirect_uri,
        tx.wx_user_id,
        tx.scope,
        nowIso,
        new Date(nowMs + codeTtlMs).toISOString(),
      );
    });
    sendJson(res, 200, {
      ok: true,
      status: 'authorized',
      redirectUrl: redirectWithCode(tx, code),
    });
  }

  function handleTransactionDeny(res, txId) {
    const tx = loadTransaction(txId);
    if (tx.status === 'expired') {
      throw new MockError(410, 'transaction_expired', '二维码已过期，请刷新后重试');
    }
    if (tx.status === 'authorized') {
      throw new MockError(409, 'transaction_closed', '授权已完成，无法取消');
    }
    if (tx.status === 'pending' || tx.status === 'scanned') {
      const updated = db
        .prepare(
          `UPDATE oauth_transactions SET status = 'denied', decided_at = ?
           WHERE tx_id = ? AND status IN ('pending', 'scanned')`,
        )
        .run(new Date().toISOString(), txId);
      if (updated.changes !== 1) {
        throw new MockError(409, 'transaction_closed', '本次授权状态已变化，请刷新二维码后重试');
      }
    } else if (tx.status !== 'denied') {
      throw new MockError(409, 'transaction_closed', '本次授权已结束，请刷新二维码后重试');
    }
    sendJson(res, 200, {
      ok: true,
      status: 'denied',
      redirectUrl: redirectWithDenial(tx),
    });
  }

  async function handleTokenRequest(req, res) {
    const params = await readFormBody(req);
    const grantType = params.get('grant_type');
    if (!grantType) throw new MockError(400, 'invalid_request', '缺少 grant_type');
    if (grantType !== 'authorization_code') {
      throw new MockError(400, 'unsupported_grant_type', '仅支持 authorization_code 授权码模式');
    }

    const clientId = params.get('client_id');
    const clientSecret = params.get('client_secret');
    const client = getClient(clientId);
    const presentedHash = sha256(typeof clientSecret === 'string' ? clientSecret : '');
    const secretValid =
      client !== null &&
      typeof clientSecret === 'string' &&
      safeEqualHash(presentedHash, client.secretHash);
    if (!secretValid) {
      throw new MockError(401, 'invalid_client', '客户端认证失败', {
        'WWW-Authenticate': 'Basic realm="wx-mock"',
      });
    }

    const code = params.get('code');
    const redirectUri = params.get('redirect_uri');
    if (!code || !redirectUri) {
      throw new MockError(400, 'invalid_request', '缺少 code 或 redirect_uri');
    }
    const codeHash = sha256(code);
    const issued = runInTransaction(db, () => {
      const row = db
        .prepare(
          `SELECT c.code_hash, c.client_id, c.redirect_uri, c.wx_user_id, c.scope,
                  c.expires_at, c.used_at, u.openid, u.unionid
           FROM oauth_codes c JOIN wx_users u ON u.id = c.wx_user_id
           WHERE c.code_hash = ?`,
        )
        .get(codeHash);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (
        !row ||
        row.used_at ||
        row.expires_at <= nowIso ||
        row.client_id !== client.clientId ||
        row.redirect_uri !== redirectUri
      ) {
        throw new MockError(400, 'invalid_grant', '授权码无效、已过期或已使用');
      }
      const marked = db
        .prepare('UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL')
        .run(nowIso, codeHash);
      if (marked.changes !== 1) {
        throw new MockError(400, 'invalid_grant', '授权码无效、已过期或已使用');
      }
      const accessToken = randomToken(32);
      db.prepare(
        `INSERT INTO oauth_tokens
          (token_hash, client_id, wx_user_id, scope, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        sha256(accessToken),
        client.clientId,
        row.wx_user_id,
        row.scope,
        nowIso,
        new Date(nowMs + tokenTtlMs).toISOString(),
      );
      return { accessToken, row, nowMs };
    });
    cleanupExpired(issued.nowMs);
    sendJson(res, 200, {
      access_token: issued.accessToken,
      token_type: 'Bearer',
      expires_in: Math.max(1, Math.floor(tokenTtlMs / 1000)),
      scope: issued.row.scope,
      openid: issued.row.openid,
      ...(issued.row.unionid ? { unionid: issued.row.unionid } : {}),
    });
  }

  function handleUserinfo(req, res) {
    const header = String(req.headers.authorization || '');
    const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(header);
    if (!match) {
      throw new MockError(401, 'invalid_token', '缺少或无效的访问令牌', {
        'WWW-Authenticate': 'Bearer error="invalid_token"',
      });
    }
    const tokenHash = sha256(match[1]);
    const row = db
      .prepare(
        `SELECT t.client_id, t.scope, t.expires_at, u.openid, u.unionid, u.nickname, u.avatar_color
         FROM oauth_tokens t JOIN wx_users u ON u.id = t.wx_user_id
         WHERE t.token_hash = ?`,
      )
      .get(tokenHash);
    const nowIso = new Date().toISOString();
    if (!row || row.expires_at <= nowIso) {
      if (row) db.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').run(tokenHash);
      throw new MockError(401, 'invalid_token', '访问令牌无效或已过期', {
        'WWW-Authenticate': 'Bearer error="invalid_token"',
      });
    }
    sendJson(res, 200, {
      openid: row.openid,
      unionid: row.unionid || null,
      nickname: row.nickname,
      avatarColor: row.avatar_color,
      clientId: row.client_id,
      scope: row.scope,
      ad_uid: deriveAdUid(row.unionid, adUidSecret),
    });
  }

  function serveStatic(req, res, pathname) {
    const entry = STATIC_FILES[pathname];
    if (!entry) return false;
    const filePath = path.resolve(publicDir, entry.file);
    if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) return false;
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return false;
    }
    if (!stat.isFile()) return false;
    const data = fs.readFileSync(filePath);
    res.statusCode = 200;
    res.setHeader('Content-Type', entry.type);
    res.setHeader('Content-Length', data.length);
    res.setHeader('Cache-Control', 'no-cache');
    res.end(req.method === 'HEAD' ? undefined : data);
    return true;
  }

  async function handleRequest(req, res, url, pathname) {
    const method = req.method || 'GET';

    if (pathname === '/' && (method === 'GET' || method === 'HEAD')) {
      return sendHtml(res, 200, renderLandingPage({ appUrl: demoAppUrl }));
    }

    if (pathname === '/api/health' && method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        service: 'wx-mock-oauth',
        adPlatform: 'ready',
        time: new Date().toISOString(),
      });
    }

    if (pathname.startsWith('/uploads/ads/')) {
      if (method !== 'GET' && method !== 'HEAD') {
        throw new MockError(405, 'method_not_allowed', '请求方法不支持', { Allow: 'GET, HEAD' });
      }
      const fileName = pathname.slice('/uploads/ads/'.length);
      if (!UPLOAD_NAME_RE.test(fileName)) throw new MockError(404, 'not_found', '图片不存在');
      const filePath = path.join(adPlatform.uploadsDir, fileName);
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        stat = null;
      }
      if (!stat || !stat.isFile()) throw new MockError(404, 'not_found', '图片不存在');
      const data = fs.readFileSync(filePath);
      res.statusCode = 200;
      res.setHeader('Content-Type', mimeForUpload(fileName));
      res.setHeader('Content-Length', data.length);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(method === 'HEAD' ? undefined : data);
      return;
    }

    if (pathname === '/ad' || pathname.startsWith('/ad/')) {
      if (method !== 'GET' && method !== 'HEAD') {
        throw new MockError(405, 'method_not_allowed', '请求方法不支持', { Allow: 'GET, HEAD' });
      }
      await adPlatform.handlePage(req, res, method);
      return;
    }

    if (pathname === '/api/ad' || pathname.startsWith('/api/ad/')) {
      await adPlatform.handleApi(req, res, url, pathname);
      return;
    }

    if (pathname === '/oauth/authorize' && method === 'GET') {
      return handleAuthorizePage(res, url);
    }

    if (pathname === '/oauth/token') {
      if (method !== 'POST') {
        throw new MockError(405, 'invalid_request', '请求方法不支持', { Allow: 'POST' });
      }
      return handleTokenRequest(req, res);
    }

    if (pathname === '/oauth/userinfo') {
      if (method !== 'GET') {
        throw new MockError(405, 'invalid_request', '请求方法不支持', { Allow: 'GET' });
      }
      return handleUserinfo(req, res);
    }

    const statusMatch = pathname.match(/^\/api\/oauth\/authorize\/([^/]+)$/);
    if (statusMatch) {
      if (method !== 'GET') {
        throw new MockError(405, 'invalid_request', '请求方法不支持', { Allow: 'GET' });
      }
      return handleTransactionStatus(res, statusMatch[1]);
    }

    const actionMatch = pathname.match(/^\/api\/oauth\/authorize\/([^/]+)\/(scan|approve|deny)$/);
    if (actionMatch) {
      if (method !== 'POST') {
        throw new MockError(405, 'invalid_request', '请求方法不支持', { Allow: 'POST' });
      }
      const [, txId, action] = actionMatch;
      if (action === 'scan') return handleTransactionScan(req, res, txId);
      if (action === 'approve') return handleTransactionApprove(res, txId);
      return handleTransactionDeny(res, txId);
    }

    if (pathname.startsWith('/api/') || pathname.startsWith('/oauth/')) {
      throw new MockError(404, 'not_found', '接口不存在');
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      throw new MockError(405, 'method_not_allowed', '请求方法不支持');
    }
    if (serveStatic(req, res, pathname)) return;
    throw new MockError(404, 'not_found', '页面不存在');
  }

  function handleError(error, req, res, pathname) {
    if (res.headersSent) {
      res.end();
      return;
    }
    const isMockError = error instanceof MockError;
    if (!isMockError) console.error('[wx-mock] 未处理的错误:', error);
    const status = isMockError ? error.status : 500;
    const code = isMockError ? error.code : 'server_error';
    const message = isMockError ? error.message : '模拟微信服务暂时不可用，请稍后再试';
    const headers = isMockError ? error.headers || {} : {};
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);

    if (pathname.startsWith('/api/')) {
      sendJson(res, status, { error: code, message }, headers);
      return;
    }
    if (pathname === '/oauth/token' || pathname === '/oauth/userinfo') {
      sendJson(res, status, { error: code, error_description: message }, headers);
      return;
    }
    sendHtml(
      res,
      status,
      renderErrorPage({
        title: status === 404 ? '页面不存在' : status === 405 ? '请求方式不支持' : '授权服务出错',
        message,
        hint: '请返回应用后重试，或检查 WX 模拟服务是否正常运行。',
      }),
      headers,
    );
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    let tbImageOrigin = '';
    try {
      tbImageOrigin = new URL(tbBaseUrl).origin;
    } catch {
      tbImageOrigin = '';
    }
    // 公网经 Cloudflare 代理时，代理会注入同账号的 Web Analytics beacon；仅在公网模式放行该脚本。
    const cfBeaconScript = publicBaseUrl ? ' https://static.cloudflareinsights.com' : '';
    const cfBeaconConnect = publicBaseUrl ? ' https://cloudflareinsights.com' : '';
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; img-src 'self' data:${tbImageOrigin ? ` ${tbImageOrigin}` : ''}; style-src 'self'; script-src 'self'${cfBeaconScript}; connect-src 'self'${cfBeaconConnect}; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`,
    );

    let pathname = '/';
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        throw new MockError(400, 'invalid_request', '请求路径无效');
      }
      await handleRequest(req, res, url, pathname);
    } catch (error) {
      handleError(error, req, res, pathname);
    }
  });

  let closed = false;
  function close() {
    return new Promise((resolve) => {
      const finish = () => {
        if (closed) return;
        closed = true;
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
      server.close(finish);
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    });
  }

  return { server, db, close, uploadsDir: adPlatform.uploadsDir };
}

module.exports = { createApp };
