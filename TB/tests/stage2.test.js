'use strict';

/**
 * 阶段 2 验收测试：橙淘独立站点 + 独立 SQLite + 与 WX 广告平台的真实 HTTP 联调。
 * 每个用例使用临时数据库与临时 publicDir，不读写 TB/data 或 WX/data。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createApp } = require('../src/app');

const WX_ROOT = path.join(__dirname, '..', '..', 'WX');
const { createApp: createWechatApp } = require(path.join(WX_ROOT, 'src', 'app.js'));
const TEST_REDIRECT_URI = 'http://127.0.0.1:8080/api/auth/wechat/callback';
const SHOTS = path.join(__dirname, '..', 'public');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function listen(app) {
  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${app.server.address().port}`;
}

function createClient(baseUrl) {
  const jar = new Map();
  const header = () => Array.from(jar, ([name, value]) => `${name}=${value}`).join('; ');
  function absorb(headers) {
    const list = typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [headers.get('set-cookie')].filter(Boolean);
    for (const raw of list) {
      const pair = String(raw).split(';')[0].trim();
      const index = pair.indexOf('=');
      if (index <= 0) continue;
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value === '' || /max-age=0\b/i.test(raw) || /expires=thu, 01 jan 1970/i.test(raw)) jar.delete(name);
      else jar.set(name, value);
    }
  }
  async function request(method, urlPath, body, requestOptions = {}) {
    const headers = {};
    if (jar.size > 0) headers.Cookie = header();
    const init = { method, headers, ...requestOptions };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetch(baseUrl + urlPath, init);
    absorb(response.headers);
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data, headers: response.headers, response };
  }
  return {
    request,
    get: (urlPath, options) => request('GET', urlPath, undefined, options),
    post: (urlPath, body, options) => request('POST', urlPath, body, options),
    patch: (urlPath, body) => request('PATCH', urlPath, body),
    put: (urlPath, body) => request('PUT', urlPath, body),
    delete: (urlPath) => request('DELETE', urlPath),
    get cookie() { return header(); },
  };
}

async function startWechat(t, options = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chengtao-wx-test-'));
  const app = createWechatApp({ dbPath: path.join(tmpDir, 'wx.db'), publicDir: path.join(WX_ROOT, 'public'), demoSeed: false, ...options });
  const baseUrl = await listen(app);
  t.after(async () => {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  return { app, baseUrl };
}

async function withShop(t, wx, options = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chengtao-shop-test-'));
  const app = createApp({
    dbPath: path.join(tmpDir, 'shop.db'),
    demoSeed: false,
    publicDir: path.join(tmpDir, 'public'),
    wxBaseUrl: wx.baseUrl,
    wxRedirectUri: TEST_REDIRECT_URI,
    publicBaseUrl: 'http://127.0.0.1:8080',
    outboxTickMs: 40,
    ...options,
  });
  const baseUrl = await listen(app);
  t.after(async () => {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  return { app, baseUrl, tmpDir };
}

async function wxPost(baseUrl, urlPath, body) {
  const response = await fetch(baseUrl + urlPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return { status: response.status, data: await response.json() };
}

async function wxSignedPost(baseUrl, { code = 'dy', action, body = {} }) {
  const pathname = `/api/ad/members/${code}/${action}`;
  const rawBody = JSON.stringify(body);
  const timestamp = String(Date.now());
  const requestId = crypto.randomBytes(8).toString('hex');
  const secrets = { tb: 'tb-member-dev-secret-2026', dy: 'dy-member-dev-secret-2026' };
  const canonical = [
    'POST', pathname, timestamp, requestId,
    crypto.createHash('sha256').update(Buffer.from(rawBody, 'utf8')).digest('hex'),
  ].join('\n');
  const signature = crypto.createHmac('sha256', secrets[code]).update(canonical).digest('hex');
  const response = await fetch(baseUrl + pathname, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'X-WX-Key': code, 'X-WX-Timestamp': timestamp,
      'X-WX-Request-Id': requestId, 'X-WX-Signature': signature,
    },
    body: rawBody,
  });
  return { status: response.status, data: await response.json() };
}

async function login(client, wx, nickname, returnTo = '/') {
  const start = await client.post('/api/auth/wechat/authorize', { returnTo });
  assert.equal(start.status, 200, JSON.stringify(start.data));
  const authorizeUrl = new URL(start.data.authorizeUrl);
  assert.equal(authorizeUrl.origin, new URL(wx.baseUrl).origin);
  assert.equal(authorizeUrl.searchParams.get('client_id'), 'chengtao-demo-app');
  const state = authorizeUrl.searchParams.get('state');
  assert.match(state, /^[a-f0-9]{48}$/);
  assert.equal(client.cookie, `chengtao_wx_state=${state}`);
  const page = await fetch(authorizeUrl);
  assert.equal(page.status, 200);
  const boot = JSON.parse((await page.text()).match(/<script type="application\/json" id="wxBoot">([\s\S]*?)<\/script>/)[1]);
  const profile = boot.profiles.find((item) => item.nickname === nickname);
  assert.ok(profile, `应存在模拟微信用户 ${nickname}`);
  assert.equal((await wxPost(wx.baseUrl, `/api/oauth/authorize/${boot.txId}/scan`, { wxUserId: profile.id })).status, 200);
  const approved = await wxPost(wx.baseUrl, `/api/oauth/authorize/${boot.txId}/approve`, {});
  assert.equal(approved.status, 200);
  const redirectUrl = new URL(approved.data.redirectUrl);
  assert.equal(redirectUrl.searchParams.get('state'), state);
  const target = new URL(redirectUrl);
  const callback = await client.get(target.pathname + target.search, { redirect: 'manual' });
  assert.equal(callback.status, 302, JSON.stringify(callback.data));
  const locationUrl = new URL(callback.headers.get('location'), baseUrlOf(client));
  return { state, redirectUrl, callback, locationUrl, profile };
}

function baseUrlOf(client) {
  return client.baseUrl || 'http://shop.local';
}

function makeClient(baseUrl) {
  const client = createClient(baseUrl);
  client.baseUrl = baseUrl;
  return client;
}

async function waitFor(check, label, timeout = 6000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
      last = 'not yet';
    } catch (error) {
      last = error.message;
    }
    await sleep(50);
  }
  throw new Error(`waitFor timeout: ${label} (${last || 'no value'})`);
}

test('公开目录：6 个分类 / 16 件在售商品；搜索、筛选、排序、分页与参数校验', async (t) => {
  const wx = await startWechat(t);
  const { baseUrl, app } = await withShop(t, wx);
  const client = makeClient(baseUrl);

  assert.equal((await client.get('/api/health')).data.ok, true);
  const categories = await client.get('/api/categories');
  assert.equal(categories.status, 200);
  assert.equal(categories.data.categories.length, 6);
  assert.deepEqual(categories.data.categories.map((item) => item.name), ['数码家电', '服饰鞋包', '美妆个护', '食品生鲜', '家居生活', '运动户外']);
  assert.equal(categories.data.categories.reduce((sum, item) => sum + item.productCount, 0), 16);

  const first = await client.get('/api/products');
  assert.equal(first.status, 200);
  assert.equal(first.data.total, 16);
  assert.equal(first.data.items.length, 8);
  assert.equal(first.data.totalPages, 2);
  assert.equal(first.data.items[0].id, 10);
  assert.equal(first.data.items[0].priceCents, 6990);
  const second = await client.get('/api/products?page=2&pageSize=8');
  assert.equal(second.data.items.length, 8);
  assert.equal(second.data.page, 2);
  assert.equal(new Set([...first.data.items, ...second.data.items].map((item) => item.id)).size, 16);
  assert.equal((await client.get('/api/products?page=99&pageSize=8')).data.page, 2);

  const search = await client.get(`/api/products?q=${encodeURIComponent('降噪')}`);
  assert.ok(search.data.total >= 1);
  assert.ok(search.data.items.some((item) => item.title.includes('降噪')));
  const category = await client.get('/api/products?category=digital&sort=price_asc&pageSize=24');
  assert.ok(category.data.items.length >= 3);
  assert.ok(category.data.items.every((item) => item.categorySlug === 'digital' && item.status === 'on'));
  const prices = category.data.items.map((item) => item.priceCents);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  const ranged = await client.get('/api/products?minPrice=100&maxPrice=200&pageSize=24');
  assert.ok(ranged.data.items.length > 0);
  assert.ok(ranged.data.items.every((item) => item.priceCents >= 10000 && item.priceCents <= 20000));
  assert.equal((await client.get('/api/products?sort=bad')).status, 400);
  assert.equal((await client.get('/api/products?minPrice=500&maxPrice=100')).status, 400);
  assert.equal((await client.get(`/api/products?q=${'x'.repeat(61)}`)).status, 400);
  assert.equal((await client.get('/api/products?pageSize=25')).status, 400);
  assert.equal((await client.get('/api/products?category=no-such')).status, 400);

  const detail = await client.get('/api/products/10');
  assert.equal(detail.status, 200);
  assert.equal(detail.data.product.id, 10);
  assert.equal((await client.get('/api/products/99999')).status, 404);

  // 未登录浏览不产生广告事件。
  assert.equal(Number(app.db.prepare('SELECT COUNT(*) AS c FROM ad_outbox').get().c), 0);
});

test('微信 OAuth：state 双提交校验、自动建号、购物车跨登录延续、账号隔离与登出', async (t) => {
  const wx = await startWechat(t);
  const { baseUrl, app } = await withShop(t, wx);
  const client = makeClient(baseUrl);

  assert.deepEqual((await client.get('/api/auth/me')).data, { user: null, cartCount: 0 });
  assert.equal((await client.get('/api/cart')).status, 401);
  assert.equal((await client.get('/api/merchant/me')).status, 401);
  assert.equal((await client.post('/api/orders', {})).status, 401);
  const rejected = await client.post('/api/auth/wechat/authorize', { returnTo: 'https://evil.example/steal' });
  assert.equal(rejected.status, 400);
  assert.equal(rejected.data.code, 'WECHAT_RETURN_INVALID');
  assert.equal(client.cookie, '');

  const begin = await client.post('/api/auth/wechat/authorize', { returnTo: '/cart?from=nav' });
  assert.equal(begin.status, 200);
  const authorizeUrl = new URL(begin.data.authorizeUrl);
  const state = authorizeUrl.searchParams.get('state');
  const stateCookie = begin.headers.getSetCookie().find((item) => item.startsWith('chengtao_wx_state='));
  assert.match(stateCookie, /HttpOnly/);
  assert.match(stateCookie, /SameSite=Lax/);
  assert.match(stateCookie, /Path=\/api\/auth\/wechat/);
  assert.equal((await client.get('/api/auth/me')).data.user, null);

  const page = await fetch(authorizeUrl);
  const boot = JSON.parse((await page.text()).match(/<script type="application\/json" id="wxBoot">([\s\S]*?)<\/script>/)[1]);
  const orange = boot.profiles.find((item) => item.nickname === '橙小友');
  await wxPost(wx.baseUrl, `/api/oauth/authorize/${boot.txId}/scan`, { wxUserId: orange.id });
  const approved = await wxPost(wx.baseUrl, `/api/oauth/authorize/${boot.txId}/approve`, {});
  const redirectUrl = new URL(approved.data.redirectUrl);
  assert.equal(redirectUrl.searchParams.get('state'), state);
  const callback = await client.get(redirectUrl.pathname + redirectUrl.search, { redirect: 'manual' });
  assert.equal(callback.status, 302);
  const location = new URL(callback.headers.get('location'), baseUrl);
  assert.equal(location.pathname, '/cart');
  assert.equal(location.searchParams.get('wechat'), 'login');
  assert.equal(location.searchParams.get('new'), '1');
  assert.equal(location.searchParams.get('from'), null);
  assert.ok(callback.headers.getSetCookie().some((item) => /^chengtao_sid=[a-f0-9]{64};/.test(item)));
  assert.match(client.cookie, /^chengtao_sid=[a-f0-9]{64}$/);

  const me = await client.get('/api/auth/me');
  assert.equal(me.data.user.displayName, '橙小友');
  assert.equal(me.data.user.loginProvider, 'wechat');
  assert.equal(me.data.user.wechat.nickname, '橙小友');
  assert.equal(me.data.user.merchant, null);
  assert.match(me.data.user.adUid, /^u_[a-f0-9]{24}$/);
  const orangeId = me.data.user.id;
  const orangeUid = me.data.user.adUid;
  const stored = app.db.prepare('SELECT * FROM users WHERE id = ?').get(orangeId);
  assert.equal(stored.wx_unionid, 'mock_unionid_orange_001');
  assert.equal('password_hash' in stored, false);

  // 授权码/state 不可重放。
  const replay = await client.get(redirectUrl.pathname + redirectUrl.search, { redirect: 'manual' });
  assert.equal(replay.status, 302);
  assert.match(replay.headers.get('location'), /wechat=error/);

  // 未登录也可以浏览，登录后加购应把事件实时上报到 WX 的独立数据库。
  const add = await client.post('/api/cart/items', { productId: 10, quantity: 2 });
  assert.equal(add.status, 201);
  const added = add.data.cart.items.find((item) => item.productId === 10);
  assert.equal(added.quantity, 2);
  assert.equal(added.selected, true);
  const view = await client.get(`/api/products/10`);
  assert.equal(view.status, 200);
  await waitFor(() => wx.app.db.prepare("SELECT COUNT(*) AS c FROM behavior_events WHERE event_type='cart' AND ad_uid=?").get(orangeUid).c === 1, 'cart 事件送达 WX');
  await waitFor(() => wx.app.db.prepare("SELECT COUNT(*) AS c FROM behavior_events WHERE event_type='view' AND ad_uid=? AND product_id=10").get(orangeUid).c === 1, 'view 事件送达 WX');
  await waitFor(() => app.db.prepare("SELECT COUNT(*) AS c FROM ad_outbox WHERE kind='event' AND status='sent'").get().c >= 2, 'outbox sent');

  assert.equal((await client.post('/api/auth/logout', {})).status, 200);
  assert.equal((await client.get('/api/auth/me')).data.user, null);
  assert.equal((await client.get('/api/cart')).status, 401);

  // 同一 unionid 再登录：不新建账号，购物车保留。
  const again = await login(client, wx, '橙小友', '/cart');
  assert.notEqual(again.locationUrl.searchParams.get('new'), '1');
  const meAgain = await client.get('/api/auth/me');
  assert.equal(meAgain.data.user.id, orangeId);
  assert.equal(meAgain.data.user.adUid, orangeUid);
  assert.equal(meAgain.data.cartCount, 2);
  assert.equal(Number(app.db.prepare('SELECT COUNT(*) AS c FROM users').get().c), 1);

  // 不同微信用户：独立账号、独立 ad_uid、看不到上一个用户的购物车。
  const otherClient = makeClient(baseUrl);
  const other = await login(otherClient, wx, '山茶同学', '/');
  assert.equal(other.locationUrl.pathname, '/');
  const otherMe = await otherClient.get('/api/auth/me');
  assert.notEqual(otherMe.data.user.id, orangeId);
  assert.notEqual(otherMe.data.user.adUid, orangeUid);
  assert.equal(otherMe.data.cartCount, 0);
  assert.equal(otherMe.data.user.merchant, null, '尚未开店的微信用户没有商家身份');

  // 未授权 / 拒绝授权不会生成登录会话。
  const fresh = makeClient(baseUrl);
  const deniedBegin = await fresh.post('/api/auth/wechat/authorize', { returnTo: '/' });
  const deniedUrl = new URL(deniedBegin.data.authorizeUrl);
  await fetch(deniedUrl);
  const deniedBoot = JSON.parse((await (await fetch(deniedUrl)).text()).match(/<script type="application\/json" id="wxBoot">([\s\S]*?)<\/script>/)[1]);
  const denied = await wxPost(wx.baseUrl, `/api/oauth/authorize/${deniedBoot.txId}/deny`, {});
  const deniedRedirect = new URL(denied.data.redirectUrl);
  const deniedCallback = await fresh.get(deniedRedirect.pathname + deniedRedirect.search, { redirect: 'manual' });
  assert.match(new URL(deniedCallback.headers.get('location'), baseUrl).search, /wechat=cancel|wechat=denied/);
  assert.equal((await fresh.get('/api/auth/me')).data.user, null);
});

test('预置商家中心、开店自动绑定投放商、改名同步、绑定重试', async (t) => {
  const wx = await startWechat(t);
  const { baseUrl, app } = await withShop(t, wx);
  const aze = makeClient(baseUrl);
  await login(aze, wx, '阿泽', '/merchant');
  const me = await aze.get('/api/auth/me');
  assert.equal(me.data.user.displayName, '阿泽');
  assert.equal(me.data.user.merchant.id, 1);
  const merchant = await waitFor(() => {
    const m = aze.get('/api/merchant/me');
    return m;
  }, 'merchant me');
  const bound = await waitFor(async () => {
    const m = (await aze.get('/api/merchant/me')).data.merchant;
    return m.bindStatus === 'bound' ? m : null;
  }, '阿泽自动绑定');
  assert.equal(bound.shopName, '阿泽数码铺');
  assert.equal(bound.status, 'active');
  assert.equal(bound.bindStatus, 'bound');
  assert.equal(merchant.status, 200);
  const wxRow = wx.app.db.prepare('SELECT * FROM advertiser_accounts WHERE tb_merchant_id = 1').get();
  assert.equal(wxRow.shop_name, '阿泽数码铺');
  const tbMember = wx.app.db.prepare("SELECT id FROM members WHERE code = 'tb'").get();
  assert.equal(wxRow.member_id, tbMember.id);
  assert.equal(wxRow.status, 'active');
  const mine = await aze.get('/api/merchant/products');
  assert.equal(mine.data.products.length, 5);
  assert.ok(mine.data.products.every((item) => item.merchantId === 1));

  const partner = await aze.get('/api/ad/partner/products?merchantId=1');
  assert.equal(partner.status, 200);
  assert.equal(partner.data.ok, true);
  assert.equal(partner.data.merchant.shopName, '阿泽数码铺');
  assert.equal(partner.data.products.length, 5);
  assert.ok(partner.data.products.every((item) => item.detailUrl.startsWith('http://127.0.0.1:8080/?product=')));
  assert.equal((await aze.get('/api/ad/partner/products?merchantId=999')).status, 404);

  // 改名：本地立即改名，WX 最终同步（先显示 pending，提醒前端正在开通）。
  const originalRename = await aze.patch('/api/merchant/me', { shopName: '阿泽严选数码铺', description: '只卖认真挑过的数码好物' });
  assert.equal(originalRename.status, 200);
  assert.equal(originalRename.data.merchant.shopName, '阿泽严选数码铺');
  assert.equal((await aze.patch('/api/merchant/me', {})).status, 400);
  await waitFor(() => wx.app.db.prepare('SELECT shop_name FROM advertiser_accounts WHERE tb_merchant_id = 1').get().shop_name === '阿泽严选数码铺', '改名同步 WX');
  await waitFor(async () => (await aze.get('/api/merchant/me')).data.merchant.bindStatus === 'bound', '改名后重新 bound');

  // 新用户开店：先校验登录与名称，再自动向 WX 绑定投放商。
  const guest = makeClient(baseUrl);
  assert.equal((await guest.post('/api/merchant/open', { shopName: '山茶生活研究所' })).status, 401);
  await login(guest, wx, '山茶同学', '/merchant');
  assert.equal((await guest.get('/api/merchant/me')).data.merchant, null);
  assert.equal((await guest.post('/api/merchant/open', { shopName: '' })).status, 400);
  const opened = await guest.post('/api/merchant/open', { shopName: '山茶生活研究所', description: '把山野里的一点松弛感，做成日常可用的小物。' });
  assert.equal(opened.status, 201, JSON.stringify(opened.data));
  assert.equal(opened.data.merchant.id, 4);
  assert.equal(opened.data.merchant.bindStatus, 'pending');
  assert.equal((await guest.post('/api/merchant/open', { shopName: '再来一家' })).status, 409);
  const newBound = await waitFor(async () => {
    const m = (await guest.get('/api/merchant/me')).data.merchant;
    return m.bindStatus === 'bound' ? m : null;
  }, '山茶自动绑定');
  assert.equal(newBound.id, 4);
  assert.equal(newBound.shopName, '山茶生活研究所');
  const wxNew = wx.app.db.prepare('SELECT * FROM advertiser_accounts WHERE tb_merchant_id = 4').get();
  assert.equal(wxNew.shop_name, '山茶生活研究所');
  assert.equal(wxNew.wx_user_id, 2);
  assert.equal((await guest.get('/api/merchant/products')).data.products.length, 0);
  assert.equal((await guest.get('/api/merchant/orders')).data.orders.length, 0);

  // 已绑定后再调用 retry 不应重置绑定。
  const retry = await guest.post('/api/merchant/bind-advertiser/retry', {});
  assert.equal(retry.status, 200);
  assert.equal(retry.data.merchant.bindStatus, 'bound');
});

test('商家商品：新增/校验/上传、编辑/上下架、删除保护、归属隔离与商城同步', async (t) => {
  const wx = await startWechat(t);
  const { baseUrl, app, tmpDir } = await withShop(t, wx);
  const aze = makeClient(baseUrl);
  await login(aze, wx, '阿泽', '/merchant');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const upload = await aze.post('/api/merchant/upload', { mimeType: 'image/png', dataBase64: png.toString('base64') });
  assert.equal(upload.status, 201, JSON.stringify(upload.data));
  assert.match(upload.data.url, /^\/images\/uploads\/[a-f0-9]{24}\.png$/);
  assert.equal(upload.data.size, png.length);
  assert.ok(fs.existsSync(path.join(tmpDir, 'public', upload.data.url)));
  assert.equal((await fetch(baseUrl + upload.data.url)).status, 200);
  const svgBad = await aze.post('/api/merchant/upload', { mimeType: 'image/svg+xml', dataBase64: Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64') });
  assert.equal(svgBad.status, 400);
  assert.equal((await aze.post('/api/merchant/upload', { mimeType: 'image/png', dataBase64: Buffer.from('not-png').toString('base64') })).status, 400);
  assert.equal((await aze.post('/api/merchant/upload', { mimeType: 'text/html', dataBase64: png.toString('base64') })).status, 400);
  assert.equal((await aze.post('/api/merchant/upload', { mimeType: 'image/png', dataBase64: '' })).status, 400);

  const payload = { title: '阶段二联调测试商品', subtitle: '独立站点自建商品', description: '用于验证商品与广告平台选品接口。', categoryId: 1, priceCents: 16800, originalPriceCents: 19800, stock: 30, badge: '新品', keywords: '联调 测试', image: upload.data.url };
  assert.equal((await aze.post('/api/merchant/products', { ...payload, title: ' ' })).status, 400);
  assert.equal((await aze.post('/api/merchant/products', { ...payload, priceCents: 0 })).status, 400);
  assert.equal((await aze.post('/api/merchant/products', { ...payload, stock: 100000 })).status, 400);
  assert.equal((await aze.post('/api/merchant/products', { ...payload, image: 'javascript:alert(1)' })).status, 400);
  assert.equal((await aze.post('/api/merchant/products', { ...payload, categoryId: 999 })).status, 400);
  const created = await aze.post('/api/merchant/products', payload);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const id = created.data.product.id;
  assert.equal(id, 17, '16 件种子商品后新增的自增 ID');
  assert.equal(created.data.product.merchantId, 1);
  assert.equal(created.data.product.status, 'on');
  assert.equal(created.data.product.priceCents, 16800);

  // 公开检索按标题即可找到（独立站搜索）；partner 接口同步出现。
  const publicSearch = await aze.get(`/api/products?q=${encodeURIComponent('阶段二联调')}`);
  assert.equal(publicSearch.data.total, 1);
  assert.equal(publicSearch.data.items[0].id, id);
  const partner = await aze.get('/api/ad/partner/products?merchantId=1');
  assert.ok(partner.data.products.some((item) => item.id === id && item.priceCents === 16800 && item.image === upload.data.url));

  const updated = await aze.put(`/api/merchant/products/${id}`, { title: '阶段二联调测试商品（已编辑）', priceCents: 15800, stock: 28 });
  assert.equal(updated.status, 200, JSON.stringify(updated.data));
  assert.equal(updated.data.product.title, '阶段二联调测试商品（已编辑）');
  assert.equal(updated.data.product.priceCents, 15800);
  assert.equal(updated.data.product.stock, 28);
  assert.equal(updated.data.product.subtitle, payload.subtitle, '局部编辑不应覆盖未提交字段');
  assert.equal((await aze.put(`/api/merchant/products/${id}`, {})).status, 400);

  const off = await aze.patch(`/api/merchant/products/${id}/status`, { status: 'off' });
  assert.equal(off.status, 200);
  assert.equal(off.data.product.status, 'off');
  assert.equal((await aze.get(`/api/products/${id}`)).status, 404);
  assert.equal((await aze.get('/api/ad/partner/products?merchantId=1')).data.products.some((item) => item.id === id), false);
  assert.equal((await aze.get('/api/merchant/products')).data.products.length, 6);
  assert.equal((await aze.patch(`/api/merchant/products/${id}/status`, { status: 'bad' })).status, 400);
  assert.equal((await aze.patch('/api/merchant/products/99999/status', { status: 'on' })).status, 404);

  // 归属隔离：小鹿/山茶不能改阿泽的商品。
  const other = makeClient(baseUrl);
  await login(other, wx, '山茶同学', '/merchant');
  assert.equal((await other.put(`/api/merchant/products/${id}`, { title: '越权' })).status, 404);
  assert.equal((await other.patch(`/api/merchant/products/${id}/status`, { status: 'on' })).status, 404);
  assert.equal((await other.delete(`/api/merchant/products/${id}`)).status, 404);

  const on = await aze.patch(`/api/merchant/products/${id}/status`, { status: 'on' });
  assert.equal(on.data.product.status, 'on');
  // 无订单的新商品可删；删除后商城与 cart 均不再可见。
  await aze.post('/api/cart/items', { productId: id, quantity: 1 });
  const removed = await aze.delete(`/api/merchant/products/${id}`);
  assert.equal(removed.status, 200);
  assert.equal((await aze.get('/api/merchant/products')).data.products.length, 5);
  assert.equal((await aze.get('/api/cart')).data.cart.items.some((item) => item.productId === id), false);
  assert.equal((await aze.delete(`/api/merchant/products/${id}`)).status, 404);

  // 预置商品 10 已被阶段需求下单后会受保护；这里直接验证有 order_items 的写保护由后续订单用例覆盖。
  assert.ok(Number(app.db.prepare('SELECT COUNT(*) AS c FROM products').get().c) >= 16);
});

test('购物车与下单：金额/运费/库存/校验、按商家隔离订单、Outbox 同事务事件与发送', async (t) => {
  const wx = await startWechat(t);
  const { baseUrl, app } = await withShop(t, wx);
  const buyer = makeClient(baseUrl);
  await login(buyer, wx, '橙小友', '/cart');
  const me = await buyer.get('/api/auth/me');
  const adUid = me.data.user.adUid;

  // 空购物车不可下单；参数校验。商品 3 为阿泽数码铺（商家 1）的机械键盘，¥189.00。
  assert.equal((await buyer.post('/api/orders', { receiverName: '橙小友', phone: '13800138000', address: '浙江省杭州市西湖区文三路 1 号' })).status, 400);
  for (const bad of [
    { receiverName: '橙', phone: '13800138000', address: '浙江省杭州市西湖区文三路 1 号' },
    { receiverName: '橙小友', phone: '12345', address: '浙江省杭州市西湖区文三路 1 号' },
    { receiverName: '橙小友', phone: '13800138000', address: '短' },
  ]) assert.equal((await buyer.post('/api/orders', bad)).status, 400);

  assert.equal((await buyer.post('/api/cart/items', { productId: 3, quantity: 0 })).status, 400);
  assert.equal((await buyer.post('/api/cart/items', { productId: 99999 })).status, 404);
  assert.equal((await buyer.post('/api/cart/items', { productId: 3, quantity: 3 })).status, 201);
  assert.equal((await buyer.post('/api/cart/items', { productId: 3, quantity: 2 })).data.cart.items.find((item) => item.productId === 3).quantity, 5);
  // 商品 3 库存先记下，添加超库存会被拒绝。
  const stock3 = app.db.prepare('SELECT stock FROM products WHERE id = 3').get().stock;
  if (stock3 < 99) assert.equal((await buyer.post('/api/cart/items', { productId: 3, quantity: stock3 })).status, 409);
  assert.equal((await buyer.post('/api/cart/items', { productId: 8, quantity: 1 })).status, 201);

  const cart = (await buyer.get('/api/cart')).data.cart;
  const item3 = cart.items.find((item) => item.productId === 3);
  const item8 = cart.items.find((item) => item.productId === 8);
  // 只结算商品 3。小计 18900*2=37800 ≥ 9900，免运费；商品 8 属于其他商家，不应出现在本订单或阿泽订单视图。
  assert.equal((await buyer.patch(`/api/cart/items/${item8.id}`, { selected: false })).status, 200);
  const sel = (await buyer.patch('/api/cart/select-all', { selected: false })).data.cart;
  assert.equal(sel.items.every((item) => item.selected === false), true);
  assert.equal((await buyer.post('/api/orders', { receiverName: '橙小友', phone: '13800138000', address: '浙江省杭州市西湖区文三路 1 号' })).status, 400);
  await buyer.patch(`/api/cart/items/${item3.id}`, { selected: true });
  const selected = (await buyer.patch(`/api/cart/items/${item3.id}`, { quantity: 2 })).data.cart;
  assert.equal(selected.summary.subtotalCents, 37800);
  assert.equal(selected.summary.shippingCents, 0);
  assert.equal(selected.summary.totalCents, 37800);
  assert.equal(selected.summary.amountToFreeShippingCents, 0);

  const orderRes = await buyer.post('/api/orders', { receiverName: '橙小友', phone: '13800138000', address: '浙江省杭州市西湖区文三路 1 号' });
  assert.equal(orderRes.status, 201, JSON.stringify(orderRes.data));
  const order = orderRes.data.order;
  assert.match(order.orderNo, /^CT\d{18}$/);
  assert.equal(order.status, 'pending');
  assert.equal(order.statusLabel, '待发货');
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].productId, 3);
  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.items[0].unitPriceCents, 18900);
  assert.equal(order.items[0].subtotalCents, 37800);
  assert.equal(order.subtotalCents, 37800);
  assert.equal(order.shippingCents, 0);
  assert.equal(order.totalCents, 37800);
  assert.equal(order.receiverName, '橙小友');
  assert.equal(orderRes.data.cart.items.some((item) => item.productId === 3), false, '已结算商品从购物车移除');
  assert.equal(orderRes.data.cart.items.some((item) => item.productId === 8), true, '未结算商品保留在购物车');
  assert.equal(app.db.prepare('SELECT stock FROM products WHERE id = 3').get().stock, stock3 - 2);
  assert.equal(Number(app.db.prepare('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ?').get(order.id).c), 1);

  const orders = (await buyer.get('/api/orders')).data.orders;
  assert.equal(orders.length, 1);
  assert.equal(orders[0].id, order.id);
  assert.equal(orders[0].orderNo, order.orderNo);

  // 商家 1（阿泽）：只看到含本店商品的订单与本店行；不含其他商家行。
  const aze = makeClient(baseUrl);
  await login(aze, wx, '阿泽', '/merchant');
  await waitFor(async () => (await aze.get('/api/merchant/me')).data.merchant.bindStatus === 'bound', '阿泽绑定');
  const shopOrders = (await aze.get('/api/merchant/orders')).data.orders;
  const shopOrder = shopOrders.find((item) => item.orderNo === order.orderNo);
  assert.ok(shopOrder, '阿泽店铺订单应出现本店商品所在订单');
  assert.equal(shopOrder.items.length, 1);
  assert.equal(shopOrder.items[0].productId, 3);
  assert.equal(shopOrder.subtotalCents, 37800);
  assert.equal(shopOrder.itemCount, 2);
  assert.equal(shopOrder.receiverName, '橙小友');
  // 小鹿（预置商家 2）没有订单，不会看到商家 1 的订单。
  const xiaolu = makeClient(baseUrl);
  await login(xiaolu, wx, '小鹿', '/merchant');
  assert.deepEqual((await xiaolu.get('/api/merchant/orders')).data.orders, []);

  // Outbox：订单事件与订单同事务写入，订单按分类聚合（本单仅数码家电）。
  const orderEvents = app.db.prepare("SELECT * FROM ad_outbox WHERE kind='event' AND json_extract(payload_json,'$.type')='order' AND json_extract(payload_json,'$.orderId') = ?").all(order.orderNo);
  assert.equal(orderEvents.length, 1);
  assert.equal(JSON.parse(orderEvents[0].payload_json).category, '数码家电');
  await waitFor(() => app.db.prepare("SELECT COUNT(*) AS c FROM ad_outbox WHERE kind='event' AND json_extract(payload_json,'$.type')='order' AND json_extract(payload_json,'$.orderId')=? AND status='sent'").get(order.orderNo).c === 1, 'order 事件送达 WX');
  const wxOrderEvent = wx.app.db.prepare("SELECT * FROM behavior_events WHERE event_type='order' AND ad_uid=? AND title LIKE ? ORDER BY id DESC").get(adUid, `%${order.orderNo}%`);
  assert.ok(wxOrderEvent, 'WX behavior_events 收到 order');
  assert.equal(wxOrderEvent.category, '数码家电');
  assert.equal(wxOrderEvent.title, `订单 ${order.orderNo}`);

  // 有订单的商品只能下架不能删除；下架不影响历史订单快照。
  assert.equal((await aze.delete('/api/merchant/products/3')).status, 409);
  assert.equal((await aze.delete('/api/merchant/products/3')).data.code, 'PRODUCT_HAS_ORDERS');
  const archived = await aze.patch('/api/merchant/products/3/status', { status: 'off' });
  assert.equal(archived.status, 200);
  assert.equal((await buyer.get('/api/products/3')).status, 404);
  const still = (await buyer.get('/api/orders')).data.orders.find((item) => item.id === order.id);
  assert.equal(still.items[0].title, order.items[0].title);
  assert.equal(still.totalCents, 37800);
  // 已下单的商品 3 已移出购物车，下架后不能再加入购物车。
  assert.equal((await buyer.post('/api/cart/items', { productId: 3 })).status, 409);
  // 同一已下架购物车行（商品8属其他商家且仍保留）不受影响。
  assert.ok((await buyer.get('/api/cart')).data.cart.items.some((item) => item.productId === 8));
  assert.equal((await buyer.patch(`/api/cart/items/${item8.id}`, { quantity: 1 })).status, 200);

  // 未登录不能查看订单，其他用户看不到该订单。
  const anon = makeClient(baseUrl);
  assert.equal((await anon.get('/api/orders')).status, 401);
  const otherBuyer = makeClient(baseUrl);
  await login(otherBuyer, wx, '山茶同学', '/orders');
  assert.deepEqual((await otherBuyer.get('/api/orders')).data.orders, []);
});

test('前端静态服务：主页面与路由回退、脚本/CSS 可访问、未知 API 404', async (t) => {
  const wx = await startWechat(t);
  const { baseUrl } = await withShop(t, wx, { publicDir: SHOTS });
  const client = makeClient(baseUrl);
  assert.equal((await client.get('/api/nope')).status, 404);
  const page = await fetch(`${baseUrl}/`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<title>橙淘 · 让好物，刚刚好<\/title>|<title>.*橙淘.*<\/title>/);
  assert.match(html, /<script src="\/app\.js" defer><\/script>/);
  assert.match(html, /\/styles\.css/);
  for (const route of ['/merchant', '/cart', '/orders']) {
    const response = await fetch(baseUrl + route);
    assert.equal(response.status, 200, route);
    assert.match(await response.text(), /id="app"/);
  }
  const js = await fetch(`${baseUrl}/app.js`);
  assert.equal(js.status, 200);
  const source = await js.text();
  assert.ok(source.length > 10000);
  assert.match(source, /\/api\/auth\/wechat\/authorize/);
  assert.match(source, /\/api\/merchant\/orders/);
  assert.match(source, /\/api\/orders/);
  const css = await fetch(`${baseUrl}/styles.css`);
  assert.equal(css.status, 200);
  assert.ok((await css.text()).includes('.merchant-hero'));
  assert.equal((await fetch(`${baseUrl}/../server.js`)).status, 404);
});

test('Outbox 绑定：新商家通过真实 HTTP 自动绑定 WX 投放商，已绑定后 retry 幂等不重复请求', async (t) => {
  const wx = await startWechat(t);
  const { baseUrl, app } = await withShop(t, wx);
  const client = makeClient(baseUrl);
  await login(client, wx, '山茶同学', '/merchant');
  const opened = await client.post('/api/merchant/open', { shopName: '山茶生活研究所' });
  assert.equal(opened.status, 201);
  const bound = await waitFor(async () => {
    const m = (await client.get('/api/merchant/me')).data.merchant;
    return m.bindStatus === 'bound' ? m : null;
  }, '首轮绑定成功');
  assert.equal(bound.bindStatus, 'bound');
  const binds = app.db.prepare("SELECT * FROM ad_outbox WHERE kind='bind' ORDER BY id").all();
  assert.ok(binds.length >= 1);
  assert.ok(binds.every((row) => row.status === 'sent' && Number(row.attempts) === 1));
  // 再次手动 retry 不应产生新的绑定请求（已 bound 时幂等跳过）。
  const before = Number(app.db.prepare("SELECT COUNT(*) AS c FROM ad_outbox WHERE kind='bind'").get().c);
  await client.post('/api/merchant/bind-advertiser/retry', {});
  await sleep(150);
  const after = Number(app.db.prepare("SELECT COUNT(*) AS c FROM ad_outbox WHERE kind='bind'").get().c);
  assert.equal(after, before);
  assert.equal(wx.app.db.prepare('SELECT COUNT(*) AS c FROM advertiser_accounts WHERE tb_merchant_id = 4').get().c, 1);
});

test('阶段5成交归因：广告点击落地写入 HttpOnly Cookie，下单事务生成合并订单转化，异步签名回传 WX 并幂等入账', async (t) => {
  const wx = await startWechat(t, { holdoutPercent: 0, frequencyCap: 0 });
  const { baseUrl, app } = await withShop(t, wx, { outboxTickMs: 20, publicDir: SHOTS });
  const buyer = makeClient(baseUrl);
  await login(buyer, wx, '橙小友', '/');
  const me = await buyer.get('/api/auth/me');
  const adUid = me.data.user.adUid;
  assert.match(adUid, /^u_[a-f0-9]+$/);

  // 让用户的真实浏览行为到达 WX，平台据此把数码广告返回给映刻。
  const event = {
    eventId: `evt_${crypto.randomBytes(8).toString('hex')}`,
    adUid, type: 'view', productId: 3, category: '数码家电', title: '奶油风圆帽机械键盘', query: '',
    occurredAt: new Date().toISOString(),
  };
  const ingested = await wxSignedPost(wx.baseUrl, { code: 'tb', action: 'events', body: { events: [event] } });
  assert.equal(ingested.status, 200, JSON.stringify(ingested.data));
  const served = await wxSignedPost(wx.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid } });
  assert.equal(served.status, 200, JSON.stringify(served.data));
  assert.equal(served.data.filled, true);
  assert.equal(served.data.decisionReason, 'targeted');
  const requestId = served.data.requestId;
  const adRow = wx.app.db.prepare('SELECT id, tb_merchant_id FROM ads WHERE id = ?').get(served.data.adId);
  assert.equal(Number(adRow.tb_merchant_id), 1, '应命中阿泽数码铺的广告');
  assert.equal((await wxSignedPost(wx.baseUrl, { code: 'dy', action: 'report', body: { requestId, type: 'impression' } })).status, 200);
  const clicked = await wxSignedPost(wx.baseUrl, { code: 'dy', action: 'report', body: { requestId, type: 'click' } });
  assert.equal(clicked.status, 200, JSON.stringify(clicked.data));
  assert.equal(clicked.data.billable, true);
  const token = clicked.data.clickToken;
  assert.match(token, /^[A-Za-z0-9_-]{16,128}$/);
  const clickedUrl = new URL(clicked.data.redirectUrl);
  assert.equal(clickedUrl.pathname, '/');
  assert.equal(clickedUrl.searchParams.get('product'), '1');
  assert.equal(clickedUrl.searchParams.get('wx_click'), token);

  // 服务端落地页把点击凭证写入 HttpOnly Cookie；非法凭证不写入。
  const invalidVisitor = makeClient(baseUrl);
  const badLanding = await invalidVisitor.get('/?product=1&wx_click=bad-token');
  assert.equal(badLanding.status, 200);
  assert.equal(badLanding.headers.get('set-cookie'), null);
  const landing = await buyer.get(`${clickedUrl.pathname}${clickedUrl.search}`);
  assert.equal(landing.status, 200);
  const landingCookies = landing.headers.getSetCookie();
  const attributionCookie = landingCookies.find((raw) => raw.startsWith('chengtao_ad_click='));
  assert.ok(attributionCookie, '落地响应应写入归因 Cookie');
  assert.match(attributionCookie, /HttpOnly/i);
  assert.match(attributionCookie, /SameSite=Lax/i);
  assert.match(attributionCookie, /Max-Age=604800/);
  assert.match(attributionCookie, /Path=\//);
  assert.ok(buyer.cookie.includes(`chengtao_ad_click=${token}`));

  // 合并下单：商品 3×2（商家 1，¥378.00）+ 商品 8×1（商家 2，¥69.00）= ¥447.00，免运费。
  // 广告归因只计广告所属商家 1 的 ¥378.00；整体实付 ¥447.00 单独记录。
  assert.equal((await buyer.post('/api/cart/items', { productId: 3, quantity: 2 })).status, 201);
  assert.equal((await buyer.post('/api/cart/items', { productId: 8, quantity: 1 })).status, 201);
  const orderRes = await buyer.post('/api/orders', { receiverName: '橙小友', phone: '13800138000', address: '浙江省杭州市西湖区文三路 1 号' });
  assert.equal(orderRes.status, 201, JSON.stringify(orderRes.data));
  const order = orderRes.data.order;
  assert.equal(order.items.length, 2);
  assert.equal(order.subtotalCents, 44700);
  assert.equal(order.totalCents, 44700);
  assert.equal(order.adAttribution.tracked, true);
  assert.ok(['pending', 'failed', 'sent'].includes(order.adAttribution.status));
  assert.equal(JSON.stringify(order).includes(token), false, '订单接口不得泄露点击凭证明文');
  assert.equal(Object.hasOwn(order, 'ad_click_token'), false);
  assert.equal(app.db.prepare('SELECT ad_click_token FROM orders WHERE id = ?').get(order.id).ad_click_token, token);

  const queued = app.db.prepare('SELECT * FROM ad_conversion_outbox WHERE order_id = ?').get(order.id);
  assert.ok(queued, '订单事务应写入转化 Outbox');
  const payload = JSON.parse(queued.payload_json);
  assert.equal(payload.clickToken, token);
  assert.equal(payload.orderId, order.orderNo);
  assert.equal(payload.orderAmountLi, 378000);
  assert.equal(payload.orderTotalLi, 447000);
  assert.equal(payload.items.length, 2);
  assert.deepEqual(payload.items.find((item) => item.productId === 3), {
    productId: 3, merchantId: 1, quantity: 2, amountLi: 378000, title: order.items.find((item) => item.productId === 3).title,
  });
  assert.deepEqual(payload.items.find((item) => item.productId === 8), {
    productId: 8, merchantId: 2, quantity: 1, amountLi: 69000, title: order.items.find((item) => item.productId === 8).title,
  });

  await waitFor(() => app.db.prepare("SELECT status FROM ad_conversion_outbox WHERE order_id = ?").get(order.id)?.status === 'sent', '成交转化送达 WX');
  const wxConversion = wx.app.db.prepare('SELECT * FROM conversion_events WHERE order_id = ?').get(order.orderNo);
  assert.ok(wxConversion, 'WX 应收到转化事件');
  assert.equal(Number(wxConversion.ad_id), Number(served.data.adId));
  assert.equal(Number(wxConversion.order_amount_li), 378000);
  assert.equal(Number(wxConversion.order_total_li), 447000);
  const attributedItems = JSON.parse(wxConversion.items_json);
  assert.equal(attributedItems.length, 1, '仅广告所属商家的订单明细计入归因');
  assert.equal(attributedItems[0].productId, 3);
  assert.equal(attributedItems[0].merchantId, 1);
  assert.equal(attributedItems[0].amountLi, 378000);
  const sentRow = app.db.prepare('SELECT * FROM ad_conversion_outbox WHERE order_id = ?').get(order.id);
  assert.equal(sentRow.attempts, 1);
  assert.equal(Number(app.db.prepare('SELECT COUNT(*) AS c FROM ad_conversion_outbox').get().c), 1, '一单只生成一条转化记录');
  const refreshed = (await buyer.get('/api/orders')).data.orders.find((item) => item.id === order.id);
  assert.equal(refreshed.adAttribution.tracked, true);
  assert.equal(refreshed.adAttribution.status, 'sent');
  assert.equal(refreshed.adAttribution.attempts, 1);

  // 无广告点击 Cookie 的普通成交不入归因，也不创建转化 Outbox。
  const organic = makeClient(baseUrl);
  await login(organic, wx, '山茶同学', '/');
  assert.equal((await organic.post('/api/cart/items', { productId: 3, quantity: 1 })).status, 201);
  const organicRes = await organic.post('/api/orders', { receiverName: '山茶同学', phone: '13900139000', address: '浙江省杭州市西湖区文二路 2 号' });
  assert.equal(organicRes.status, 201, JSON.stringify(organicRes.data));
  assert.equal(organicRes.data.order.adAttribution, null);
  await sleep(160);
  assert.equal(Number(app.db.prepare('SELECT COUNT(*) AS c FROM ad_conversion_outbox').get().c), 1);
  assert.equal(Number(wx.app.db.prepare('SELECT COUNT(*) AS c FROM conversion_events').get().c), 1);
});
