'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createApp } = require('../src/app');

const CLIENT_ID = 'chengtao-demo-app';
const CLIENT_SECRET = 'chengtao-demo-secret-2026';
const REDIRECT_URI = 'http://127.0.0.1:8080/api/auth/wechat/callback';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startServer(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-oauth-test-'));
  const app = createApp({ dbPath: path.join(dir, 'wx-test.db'), demoSeed: false, ...options });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  return {
    baseUrl,
    app,
    async close() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function authorizeUrl(baseUrl, overrides = {}) {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'snsapi_login',
    state: 'state-test-123456',
    ...overrides,
  });
  return `${baseUrl}/oauth/authorize?${params.toString()}`;
}

async function begin(baseUrl, overrides = {}) {
  const response = await fetch(authorizeUrl(baseUrl, overrides));
  const html = await response.text();
  return { response, html };
}

function parseBoot(html) {
  const match = html.match(/<script type="application\/json" id="wxBoot">([\s\S]*?)<\/script>/);
  assert.ok(match, 'authorize page should embed wxBoot JSON');
  return JSON.parse(match[1]);
}

async function postJson(baseUrl, pathname, body) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

async function exchangeToken(baseUrl, fields = {}) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    ...fields,
  });
  const response = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

async function authorizeToCode(baseUrl, wxUserId = 1, state = 'state-flow-001') {
  const page = await begin(baseUrl, { state });
  assert.equal(page.response.status, 200);
  const boot = parseBoot(page.html);

  const scan = await postJson(baseUrl, `/api/oauth/authorize/${boot.txId}/scan`, { wxUserId });
  assert.equal(scan.response.status, 200);
  assert.equal(scan.data.status, 'scanned');

  const approval = await postJson(baseUrl, `/api/oauth/authorize/${boot.txId}/approve`, {});
  assert.equal(approval.response.status, 200);
  assert.equal(approval.data.status, 'authorized');
  const redirect = new URL(approval.data.redirectUrl);
  return {
    txId: boot.txId,
    approval,
    redirect,
    code: redirect.searchParams.get('code'),
    state: redirect.searchParams.get('state'),
  };
}

test('授权页、静态资源与安全响应头', async () => {
  const srv = await startServer();
  try {
    const health = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).service, 'wx-mock-oauth');

    const landing = await fetch(`${srv.baseUrl}/`);
    assert.equal(landing.status, 200);
    assert.match(landing.headers.get('content-type'), /text\/html/);
    const landingHtml = await landing.text();
    assert.match(landingHtml, /模拟微信开放平台/);
    assert.match(landingHtml, /前往橙淘，发起微信登录/);
    assert.match(landingHtml, /href="http:\/\/127\.0\.0\.1:8080"/);
    assert.doesNotMatch(landingHtml, /onclick=/);

    const { response, html } = await begin(srv.baseUrl);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/html/);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(response.headers.get('content-security-policy'), /style-src 'self'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.match(html, /微信授权登录/);
    assert.match(html, /橙淘/);
    assert.match(html, /非真实微信授权/);
    assert.match(html, /id="wxAuthCard"/);
    assert.doesNotMatch(html, /onclick=/);

    const boot = parseBoot(html);
    assert.match(boot.txId, /^[a-f0-9]{36}$/);
    assert.equal(boot.clientName, '橙淘');
    assert.equal(boot.profiles.length, 6);
    assert.deepEqual(boot.profiles.map((item) => item.nickname), [
      '橙小友',
      '山茶同学',
      '阿泽',
      '小鹿',
      '南南',
      '映刻运营',
    ]);
    assert.ok(boot.expiresAtMs > Date.now());
    assert.equal(boot.profiles.some((item) => 'openid' in item), false);

    const css = await fetch(`${srv.baseUrl}/assets/wechat.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.match(await css.text(), /\.wx-account-option/);

    const js = await fetch(`${srv.baseUrl}/assets/wechat.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    assert.match(await js.text(), /\/api\/oauth\/authorize\//);

    const icon = await fetch(`${srv.baseUrl}/favicon.svg`);
    assert.equal(icon.status, 200);
    assert.match(icon.headers.get('content-type'), /image\/svg\+xml/);
  } finally {
    await srv.close();
  }
});

test('授权页参数校验严格：client、回调白名单、response_type、state、scope', async () => {
  const srv = await startServer();
  try {
    const cases = [
      [{ client_id: 'unknown-app' }, 400, /应用未登记/],
      [{ redirect_uri: 'http://127.0.0.1:8080/api/auth/wechat/callback/extra' }, 400, /回调地址无效/],
      [{ redirect_uri: 'http://127.0.0.1:8080.evil.example/callback' }, 400, /回调地址无效/],
      [{ response_type: 'token' }, 400, /授权类型不支持/],
      [{ state: '' }, 400, /缺少有效 state/],
      [{ state: 'bad state\nline' }, 400, /缺少有效 state/],
      [{ scope: 'login<script>' }, 400, /授权范围无效/],
    ];
    for (const [overrides, status, pattern] of cases) {
      const { response, html } = await begin(srv.baseUrl, overrides);
      assert.equal(response.status, status, JSON.stringify(overrides));
      assert.equal(response.headers.get('location'), null);
      assert.match(html, /OAUTH REQUEST ERROR/);
      assert.match(html, pattern);
    }

    const unknown = await fetch(`${srv.baseUrl}/api/oauth/authorize/${'a'.repeat(36)}`);
    assert.equal(unknown.status, 404);
    assert.equal((await unknown.json()).error, 'transaction_not_found');
  } finally {
    await srv.close();
  }
});

test('完整授权码流程：扫码、确认、换取令牌、读取用户信息', async () => {
  const srv = await startServer();
  try {
    const page = await begin(srv.baseUrl, { state: 'state-full-flow' });
    const boot = parseBoot(page.html);
    const txPath = `/api/oauth/authorize/${boot.txId}`;

    const initial = await (await fetch(`${srv.baseUrl}${txPath}`)).json();
    assert.equal(initial.transaction.status, 'pending');
    assert.equal(initial.transaction.scannedAt, null);

    const tooEarly = await postJson(srv.baseUrl, `${txPath}/approve`, {});
    assert.equal(tooEarly.response.status, 409);
    assert.equal(tooEarly.data.error, 'scan_required');

    const missingUser = await postJson(srv.baseUrl, `${txPath}/scan`, { wxUserId: 999 });
    assert.equal(missingUser.response.status, 404);
    assert.equal(missingUser.data.error, 'wx_user_not_found');

    const badUser = await postJson(srv.baseUrl, `${txPath}/scan`, { wxUserId: 'abc' });
    assert.equal(badUser.response.status, 400);
    assert.equal(badUser.data.error, 'invalid_request');

    const scan = await postJson(srv.baseUrl, `${txPath}/scan`, { wxUserId: 1 });
    assert.equal(scan.response.status, 200);
    assert.equal(scan.data.status, 'scanned');
    assert.equal(scan.data.profile.nickname, '橙小友');

    const takeover = await postJson(srv.baseUrl, `${txPath}/scan`, { wxUserId: 2 });
    assert.equal(takeover.response.status, 409);
    assert.equal(takeover.data.error, 'transaction_already_scanned');

    const sameScan = await postJson(srv.baseUrl, `${txPath}/scan`, { wxUserId: 1 });
    assert.equal(sameScan.response.status, 200);
    assert.equal(sameScan.data.status, 'scanned');

    const scannedState = await (await fetch(`${srv.baseUrl}${txPath}`)).json();
    assert.equal(scannedState.transaction.status, 'scanned');
    assert.ok(scannedState.transaction.scannedAt);
    assert.equal(scannedState.profile.nickname, '橙小友');

    const approval = await postJson(srv.baseUrl, `${txPath}/approve`, {});
    assert.equal(approval.response.status, 200);
    assert.equal(approval.data.status, 'authorized');
    const redirect = new URL(approval.data.redirectUrl);
    assert.equal(`${redirect.origin}${redirect.pathname}`, REDIRECT_URI);
    assert.equal(redirect.searchParams.get('state'), 'state-full-flow');
    const code = redirect.searchParams.get('code');
    assert.match(code, /^[a-f0-9]{48}$/);
    assert.equal(approval.data.redirectUrl.includes(CLIENT_SECRET), false);

    const afterApprove = await postJson(srv.baseUrl, `${txPath}/approve`, {});
    assert.equal(afterApprove.response.status, 409);
    assert.equal(afterApprove.data.error, 'transaction_closed');
    const lateDeny = await postJson(srv.baseUrl, `${txPath}/deny`, {});
    assert.equal(lateDeny.response.status, 409);
    assert.equal(lateDeny.data.error, 'transaction_closed');

    const badSecret = await exchangeToken(srv.baseUrl, {
      code,
      redirect_uri: REDIRECT_URI,
      client_secret: 'wrong-secret',
    });
    assert.equal(badSecret.response.status, 401);
    assert.equal(badSecret.data.error, 'invalid_client');

    const badRedirect = await exchangeToken(srv.baseUrl, {
      code,
      redirect_uri: 'http://127.0.0.1:8080/other',
    });
    assert.equal(badRedirect.response.status, 400);
    assert.equal(badRedirect.data.error, 'invalid_grant');

    const tokenResult = await exchangeToken(srv.baseUrl, { code, redirect_uri: REDIRECT_URI });
    assert.equal(tokenResult.response.status, 200);
    assert.equal(tokenResult.response.headers.get('cache-control'), 'no-store');
    assert.equal(tokenResult.data.token_type, 'Bearer');
    assert.equal(tokenResult.data.expires_in, 7200);
    assert.equal(tokenResult.data.openid, 'mock_openid_orange_001');
    assert.equal(tokenResult.data.unionid, 'mock_unionid_orange_001');
    assert.match(tokenResult.data.access_token, /^[a-f0-9]{64}$/);
    assert.equal('client_secret' in tokenResult.data, false);

    const replayCode = await exchangeToken(srv.baseUrl, { code, redirect_uri: REDIRECT_URI });
    assert.equal(replayCode.response.status, 400);
    assert.equal(replayCode.data.error, 'invalid_grant');

    const missingBearer = await fetch(`${srv.baseUrl}/oauth/userinfo`);
    assert.equal(missingBearer.status, 401);
    assert.match(missingBearer.headers.get('www-authenticate'), /Bearer/);
    assert.equal((await missingBearer.json()).error, 'invalid_token');

    const badBearer = await fetch(`${srv.baseUrl}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
    });
    assert.equal(badBearer.status, 401);

    const userinfo = await fetch(`${srv.baseUrl}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${tokenResult.data.access_token}` },
    });
    assert.equal(userinfo.status, 200);
    const profile = await userinfo.json();
    assert.equal(profile.openid, 'mock_openid_orange_001');
    assert.equal(profile.unionid, 'mock_unionid_orange_001');
    assert.equal(profile.nickname, '橙小友');
    assert.equal(profile.avatarColor, '#07c160');
    assert.equal(profile.clientId, CLIENT_ID);
    assert.equal(profile.scope, 'snsapi_login');
    assert.match(profile.ad_uid, /^u_[a-f0-9]{24}$/);
    assert.equal('id' in profile, false);
  } finally {
    await srv.close();
  }
});

test('取消授权：不签发 code，回到应用携带 error 与原始 state', async () => {
  const srv = await startServer();
  try {
    const page = await begin(srv.baseUrl, { state: 'state-deny-001' });
    const boot = parseBoot(page.html);
    const txPath = `/api/oauth/authorize/${boot.txId}`;

    const scan = await postJson(srv.baseUrl, `${txPath}/scan`, { wxUserId: 2 });
    assert.equal(scan.response.status, 200);
    assert.equal(scan.data.profile.nickname, '山茶同学');

    const denial = await postJson(srv.baseUrl, `${txPath}/deny`, {});
    assert.equal(denial.response.status, 200);
    assert.equal(denial.data.status, 'denied');
    const redirect = new URL(denial.data.redirectUrl);
    assert.equal(`${redirect.origin}${redirect.pathname}`, REDIRECT_URI);
    assert.equal(redirect.searchParams.get('error'), 'access_denied');
    assert.equal(redirect.searchParams.get('state'), 'state-deny-001');
    assert.equal(redirect.searchParams.has('code'), false);

    const approveAfterDeny = await postJson(srv.baseUrl, `${txPath}/approve`, {});
    assert.equal(approveAfterDeny.response.status, 409);
    assert.equal(approveAfterDeny.data.error, 'transaction_closed');
    const denyAgain = await postJson(srv.baseUrl, `${txPath}/deny`, {});
    assert.equal(denyAgain.response.status, 200);
    assert.equal(denyAgain.data.status, 'denied');
    assert.equal(denyAgain.data.redirectUrl, denial.data.redirectUrl);
  } finally {
    await srv.close();
  }
});

test('二维码过期、授权码一次性且会过期、访问令牌会过期', async () => {
  const srv = await startServer({ authorizeTtlMs: 90, codeTtlMs: 100, tokenTtlMs: 110 });
  try {
    const expiredPage = await begin(srv.baseUrl, { state: 'state-expired' });
    const expiredBoot = parseBoot(expiredPage.html);
    await sleep(140);

    const lateScan = await postJson(srv.baseUrl, `/api/oauth/authorize/${expiredBoot.txId}/scan`, {
      wxUserId: 1,
    });
    assert.equal(lateScan.response.status, 410);
    assert.equal(lateScan.data.error, 'transaction_expired');
    const expiredState = await (await fetch(`${srv.baseUrl}/api/oauth/authorize/${expiredBoot.txId}`)).json();
    assert.equal(expiredState.transaction.status, 'expired');

    const { code } = await authorizeToCode(srv.baseUrl, 1, 'state-code-expiry');
    await sleep(140);
    const lateExchange = await exchangeToken(srv.baseUrl, { code, redirect_uri: REDIRECT_URI });
    assert.equal(lateExchange.response.status, 400);
    assert.equal(lateExchange.data.error, 'invalid_grant');

    const fresh = await authorizeToCode(srv.baseUrl, 2, 'state-token-expiry');
    const tokenResult = await exchangeToken(srv.baseUrl, { code: fresh.code, redirect_uri: REDIRECT_URI });
    assert.equal(tokenResult.response.status, 200);
    const live = await fetch(`${srv.baseUrl}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${tokenResult.data.access_token}` },
    });
    assert.equal(live.status, 200);
    await sleep(150);
    const expired = await fetch(`${srv.baseUrl}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${tokenResult.data.access_token}` },
    });
    assert.equal(expired.status, 401);
    assert.equal((await expired.json()).error, 'invalid_token');
  } finally {
    await srv.close();
  }
});

test('数据库只保存授权码与令牌哈希，不保存明文凭据', async () => {
  const srv = await startServer();
  try {
    const fresh = await authorizeToCode(srv.baseUrl, 1, 'state-hash-check');
    const tokenResult = await exchangeToken(srv.baseUrl, {
      code: fresh.code,
      redirect_uri: REDIRECT_URI,
    });
    assert.equal(tokenResult.response.status, 200);
    const accessToken = tokenResult.data.access_token;

    const codeRows = srv.app.db.prepare('SELECT code_hash FROM oauth_codes').all();
    const tokenRows = srv.app.db.prepare('SELECT token_hash FROM oauth_tokens').all();
    const clientRows = srv.app.db.prepare('SELECT client_secret_hash FROM oauth_clients').all();
    assert.equal(codeRows.length, 1);
    assert.equal(tokenRows.length, 1);
    assert.notEqual(codeRows[0].code_hash, fresh.code);
    assert.notEqual(tokenRows[0].token_hash, accessToken);
    assert.match(codeRows[0].code_hash, /^[a-f0-9]{64}$/);
    assert.match(tokenRows[0].token_hash, /^[a-f0-9]{64}$/);
    assert.notEqual(clientRows[0].client_secret_hash, CLIENT_SECRET);
  } finally {
    await srv.close();
  }
});

test('多个应用共用 WX：映刻使用独立客户端与回调白名单，授权码不能跨应用使用', async () => {
  const yingke = {
    clientId: 'yingke-demo-app',
    secret: 'yingke-demo-secret-2026',
    redirectUri: 'http://127.0.0.1:3001/api/auth/wechat/callback',
  };
  const srv = await startServer();
  try {
    const clients = srv.app.db
      .prepare('SELECT client_id, name FROM oauth_clients ORDER BY client_id')
      .all()
      .map((row) => ({ client_id: row.client_id, name: row.name }));
    assert.deepEqual(clients, [
      { client_id: 'chengtao-demo-app', name: '橙淘' },
      { client_id: 'yingke-demo-app', name: '映刻' },
    ]);

    const wrongCallback = await begin(srv.baseUrl, {
      client_id: yingke.clientId,
      redirect_uri: REDIRECT_URI,
      state: 'state-yingke-wrong-callback',
    });
    assert.equal(wrongCallback.response.status, 400);
    assert.match(wrongCallback.html, /回调地址无效/);

    const page = await begin(srv.baseUrl, {
      client_id: yingke.clientId,
      redirect_uri: yingke.redirectUri,
      state: 'state-yingke-flow',
    });
    assert.equal(page.response.status, 200);
    assert.match(page.html, /「映刻」申请使用你的微信账号登录/);
    const boot = parseBoot(page.html);
    assert.equal(boot.clientName, '映刻');
    const txPath = `/api/oauth/authorize/${boot.txId}`;
    assert.equal((await postJson(srv.baseUrl, `${txPath}/scan`, { wxUserId: 2 })).response.status, 200);
    const approval = await postJson(srv.baseUrl, `${txPath}/approve`, {});
    assert.equal(approval.response.status, 200);
    const redirect = new URL(approval.data.redirectUrl);
    assert.equal(`${redirect.origin}${redirect.pathname}`, yingke.redirectUri);
    assert.equal(redirect.searchParams.get('state'), 'state-yingke-flow');
    const code = redirect.searchParams.get('code');
    assert.match(code, /^[a-f0-9]{48}$/);

    const crossClient = await exchangeToken(srv.baseUrl, {
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code,
      redirect_uri: yingke.redirectUri,
    });
    assert.equal(crossClient.response.status, 400);
    assert.equal(crossClient.data.error, 'invalid_grant');

    const wrongSecret = await exchangeToken(srv.baseUrl, {
      client_id: yingke.clientId,
      client_secret: 'wrong-secret',
      code,
      redirect_uri: yingke.redirectUri,
    });
    assert.equal(wrongSecret.response.status, 401);
    assert.equal(wrongSecret.data.error, 'invalid_client');

    const tokenResult = await exchangeToken(srv.baseUrl, {
      client_id: yingke.clientId,
      client_secret: yingke.secret,
      code,
      redirect_uri: yingke.redirectUri,
    });
    assert.equal(tokenResult.response.status, 200);
    assert.equal(tokenResult.data.openid, 'mock_openid_camellia_002');
    const userinfo = await fetch(`${srv.baseUrl}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${tokenResult.data.access_token}` },
    });
    assert.equal(userinfo.status, 200);
    const profile = await userinfo.json();
    assert.equal(profile.nickname, '山茶同学');
    assert.equal(profile.clientId, yingke.clientId);
  } finally {
    await srv.close();
  }
});
