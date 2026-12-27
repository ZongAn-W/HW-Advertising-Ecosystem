'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createApp } = require('../src/app');
const { createAdSupply } = require('../src/ad/ads');

const TB = 'http://tb.test';
const DAY = 24 * 60 * 60 * 1000;
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z0n8AAAAASUVORK5CYII=';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

function createPartnerFixture(state) {
  const shops = { 1: '阿泽数码铺', 2: '小鹿美妆生活馆', 3: '南南好物铺' };
  const baseProducts = {
    1: [
      { id: 1, title: '云感降噪无线蓝牙耳机', subtitle: '象牙白机身 · 拉链收纳盒随行', category: '数码家电', priceCents: 26900, originalPriceCents: 39900, imageUrl: `${TB}/images/products/headphones.jpg`, detailUrl: `${TB}/?product=1` },
      { id: 2, title: '奶油风圆帽机械键盘', subtitle: '奶白圆形键帽 · 紧凑桌面布局', category: '数码家电', priceCents: 18900, originalPriceCents: 24900, imageUrl: `${TB}/images/products/keyboard.jpg`, detailUrl: `${TB}/?product=2` },
    ],
    2: [
      { id: 8, title: '复古正红丝绒口红', subtitle: '正红色调 · 丝绒雾面质地', category: '美妆个护', priceCents: 6900, originalPriceCents: 10900, imageUrl: `${TB}/images/products/lipstick.jpg`, detailUrl: `${TB}/?product=8` },
    ],
    3: [
      { id: 10, title: '每日坚果果干分享装', subtitle: '酥脆坚果 · 酸甜果干 · 自然好滋味', category: '食品生鲜', priceCents: 6990, originalPriceCents: 9900, imageUrl: `${TB}/images/products/nuts.jpg`, detailUrl: `${TB}/?product=10` },
    ],
  };
  return async function fetchImpl(rawUrl) {
    const url = new URL(String(rawUrl));
    if (state.tbDown) throw new Error('connect ECONNREFUSED');
    if (url.pathname === '/api/ad/partner/products') {
      const merchantId = Number(url.searchParams.get('merchantId'));
      if (!shops[merchantId]) return jsonResponse({ ok: false, error: 'merchant_not_found' }, 404);
      let products = (baseProducts[merchantId] || []).filter((item) => !state.offShelf.has(item.id));
      if (state.tbRawShape) {
        products = products.map((item) => ({
          id: item.id,
          title: item.title,
          subtitle: item.subtitle,
          categoryName: item.category,
          priceCents: item.priceCents,
          originalPriceCents: item.originalPriceCents,
          image: item.imageUrl,
          detailUrl: item.detailUrl,
        }));
      }
      return jsonResponse({ ok: true, merchant: { id: merchantId, shopName: shops[merchantId] }, products });
    }
    if (url.pathname.startsWith('/images/products/')) {
      if (state.imageDown) return new Response('unavailable', { status: 503 });
      return new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });
    }
    return new Response('not found', { status: 404 });
  };
}

async function startServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-ads-test-'));
  const state = { clock: Date.now(), tbDown: false, imageDown: false, offShelf: new Set(), tbRawShape: false, tempDir };
  const fetchImpl = createPartnerFixture(state);
  const uploadsDir = path.join(tempDir, 'uploads');
  const app = createApp({
    dbPath: path.join(tempDir, 'wx-test.db'),
    uploadsDir,
    tbBaseUrl: TB,
    fetchImpl,
    now: () => state.clock,
    seedNowMs: state.clock,
    demoSeed: false,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  let closed = false;
  return {
    baseUrl, app, state, uploadsDir, fetchImpl,
    async close() {
      if (closed) return;
      closed = true;
      await app.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

async function api(baseUrl, pathname, { method = 'GET', body, cookie, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (cookie) finalHeaders.Cookie = cookie;
  let payload;
  if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    if (!Object.keys(finalHeaders).some((name) => name.toLowerCase() === 'content-type')) {
      finalHeaders['Content-Type'] = 'application/json';
    }
  }
  const response = await fetch(`${baseUrl}${pathname}`, { method, headers: finalHeaders, body: payload });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }
  return { response, data, text };
}

function cookieFrom(response) {
  const raw = response.headers.get('set-cookie');
  assert.ok(raw, '响应应设置 Cookie');
  return raw.split(';')[0];
}

async function loginAdmin(baseUrl) {
  const result = await api(baseUrl, '/api/ad/auth/login', {
    method: 'POST',
    body: { mode: 'admin', username: 'admin', password: 'admin123456' },
  });
  assert.equal(result.response.status, 200);
  return cookieFrom(result.response);
}

async function loginDemo(baseUrl, nickname) {
  const options = await api(baseUrl, '/api/ad/auth/options');
  const user = options.data.wechatUsers.find((item) => item.nickname === nickname);
  assert.ok(user, `演示用户 ${nickname} 应存在`);
  const result = await api(baseUrl, '/api/ad/auth/login', { method: 'POST', body: { mode: 'wechat', wxUserId: user.id } });
  assert.equal(result.response.status, 200);
  return { cookie: cookieFrom(result.response), user: result.data.user };
}

function draftBody(clock, overrides = {}) {
  return {
    productId: 1,
    title: '静音耳机新品推荐',
    copy: '轻巧随行，通勤路上也有自己的安静空间。',
    tags: ['数码家电', '蓝牙耳机', '降噪'],
    budgetLi: 100000,
    cpmLi: 20000,
    cpcLi: 0,
    startAt: new Date(clock - 60000).toISOString(),
    endAt: new Date(clock + 7 * DAY).toISOString(),
    ...overrides,
  };
}

async function createDraft(baseUrl, cookie, state, overrides = {}) {
  const result = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie, body: draftBody(state.clock, overrides) });
  assert.equal(result.response.status, 201, result.text);
  return result.data.ad;
}

async function submitDraft(baseUrl, cookie, id) {
  return api(baseUrl, `/api/ad/advertiser/ads/${id}/submit`, { method: 'POST', cookie });
}

test('角色隔离与演示数据：投放商仅见本店铺广告，管理员见全部待审/投放中，媒体只见自管广告位', async () => {
  const server = await startServer();
  try {
    const { baseUrl } = server;
    assert.equal((await api(baseUrl, '/api/ad/advertiser/dashboard')).response.status, 401);
    const aze = await loginDemo(baseUrl, '阿泽');
    const xiaolu = await loginDemo(baseUrl, '小鹿');
    const publisher = await loginDemo(baseUrl, '映刻运营');
    const admin = await loginAdmin(baseUrl);

    const dash = await api(baseUrl, '/api/ad/advertiser/dashboard', { cookie: aze.cookie });
    assert.equal(dash.response.status, 200);
    assert.equal(dash.data.shopName, '阿泽数码铺');
    assert.equal(dash.data.summary.totalAds, 1);
    assert.equal(dash.data.summary.activeAds, 1);
    assert.equal(dash.data.summary.pendingAds, 0);
    assert.equal(dash.data.recentAds.length, 1);
    assert.equal(dash.data.recentAds[0].shopName, '阿泽数码铺');

    const ownList = await api(baseUrl, '/api/ad/advertiser/ads?status=active', { cookie: aze.cookie });
    assert.equal(ownList.data.pagination.total, 1);
    assert.ok(ownList.data.ads.every((ad) => ad.tbMerchantId === 1 && ad.advertiserId === aze.user.advertiser.id));
    const xiaoluList = await api(baseUrl, '/api/ad/advertiser/ads', { cookie: xiaolu.cookie });
    assert.equal(xiaoluList.data.pagination.total, 1);
    assert.equal(xiaoluList.data.ads[0].tbProductId, 8);
    assert.equal((await api(baseUrl, '/api/ad/advertiser/ads?status=hacked', { cookie: aze.cookie })).response.status, 400);

    const adminList = await api(baseUrl, '/api/ad/admin/ads', { cookie: admin });
    assert.equal(adminList.response.status, 200);
    assert.equal(adminList.data.pagination.total, 3);
    assert.deepEqual(
      { active: adminList.data.counts.active, pending: adminList.data.counts.pending },
      { active: 2, pending: 1 },
    );
    assert.ok(adminList.data.ads[0].status === 'pending', '待审核广告排在列表最前');
    assert.equal(adminList.data.ads[0].imageUrl, `${TB}/images/products/nuts.jpg`);
    const pendingOnly = await api(baseUrl, '/api/ad/admin/ads?status=pending&pageSize=1', { cookie: admin });
    assert.equal(pendingOnly.data.ads.length, 1);
    assert.equal(pendingOnly.data.pagination.total, 1);

    const slots = await api(baseUrl, '/api/ad/publisher/slots', { cookie: publisher.cookie });
    assert.equal(slots.response.status, 200);
    assert.ok(slots.data.slots.length >= 3);
    assert.ok(slots.data.slots.every((slot) => slot.memberId === publisher.user.publisher.memberId));

    assert.equal((await api(baseUrl, '/api/ad/advertiser/dashboard', { cookie: admin })).response.status, 403);
    assert.equal((await api(baseUrl, '/api/ad/advertiser/ads', { cookie: publisher.cookie })).response.status, 403);
    assert.equal((await api(baseUrl, '/api/ad/admin/ads', { cookie: aze.cookie })).response.status, 403);
    assert.equal((await api(baseUrl, '/api/ad/publisher/slots', { cookie: admin })).response.status, 403);
    assert.equal((await api(baseUrl, '/api/ad/publisher/slots', { cookie: aze.cookie })).response.status, 403);
  } finally {
    await server.close();
  }
});

test('创建草稿：校验商品归属与字段，按会员店铺生成快照，不信任客户端状态/价格', async () => {
  const server = await startServer();
  try {
    const { baseUrl, state } = server;
    const aze = await loginDemo(baseUrl, '阿泽');
    const created = await createDraft(baseUrl, aze.cookie, state, {
      title: '  机械键盘上新  ',
      imageUrl: undefined,
    });
    assert.equal(created.status, 'draft');
    assert.equal(created.spentLi, 0);
    assert.equal(created.title, '机械键盘上新');
    assert.equal(created.tbMerchantId, 1);
    assert.equal(created.product.productId, 1);
    assert.equal(created.product.title, '云感降噪无线蓝牙耳机');
    assert.equal(created.product.priceCents, 26900);
    assert.deepEqual(created.tags, ['数码家电', '蓝牙耳机', '降噪']);
    assert.equal(created.imageUrl, `${TB}/images/products/headphones.jpg`);

    const keyboard = await createDraft(baseUrl, aze.cookie, state, { productId: 2, title: '', cpmLi: 0, cpcLi: 300, budgetLi: 10 });
    assert.equal(keyboard.status, 'draft');
    assert.equal(keyboard.product.productId, 2);
    assert.equal(keyboard.cpmLi, 0);
    assert.equal(keyboard.cpcLi, 300);
    assert.equal(keyboard.title, '');

    const foreign = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie: aze.cookie, body: draftBody(state.clock, { productId: 8 }) });
    assert.equal(foreign.response.status, 400);
    assert.equal(foreign.data.error, 'product_not_available');
    const missing = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie: aze.cookie, body: draftBody(state.clock, { productId: 999 }) });
    assert.equal(missing.data.error, 'product_not_available');

    for (const bad of [
      { budgetLi: -1 },
      { budgetLi: 12.5 },
      { cpmLi: 0, cpcLi: 0 },
      { cpmLi: -5 },
      { cpcLi: 1.2 },
      { title: '超'.repeat(61) },
      { tags: ['合法', 1] },
      { tags: Array.from({ length: 13 }, (_, i) => `标签${i}`) },
      { startAt: 'not-a-date' },
      { cpcLi: 10, status: 'active' },
      { cpcLi: 10, spentLi: 0 },
    ]) {
      const res = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie: aze.cookie, body: draftBody(state.clock, bad) });
      assert.equal(res.response.status, 400, `非法字段应被拒绝: ${JSON.stringify(bad)} → ${res.text}`);
      assert.equal(res.data.ok, false);
      assert.ok(res.data.error);
    }

    state.tbDown = true;
    const down = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie: aze.cookie, body: draftBody(state.clock) });
    assert.equal(down.response.status, 502);
    assert.equal(down.data.error, 'partner_unavailable');
    state.tbDown = false;

    state.imageDown = true;
    const noImage = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie: aze.cookie, body: draftBody(state.clock) });
    assert.equal(noImage.response.status, 400);
    assert.equal(noImage.data.error, 'invalid_field');
    state.imageDown = false;

    const rows = server.app.db.prepare('SELECT COUNT(*) AS total FROM ads WHERE advertiser_id = ?').get(aze.user.advertiser.id);
    assert.equal(Number(rows.total), 3, '种子 1 条 + 两条成功草稿；失败请求不应写入');
  } finally {
    await server.close();
  }
});

test('素材上传：仅接受真实 PNG/JPG/WebP、≤2MB，随机文件名与可访问 URL 不复用客户端名称', async () => {
  const server = await startServer();
  try {
    const { baseUrl, state, uploadsDir } = server;
    const aze = await loginDemo(baseUrl, '阿泽');
    const upload = (dataUrl) => api(baseUrl, '/api/ad/advertiser/uploads', { method: 'POST', cookie: aze.cookie, body: { dataUrl } });
    assert.equal((await upload('data:text/plain;base64,SGVsbG8=')).response.status, 415);
    assert.equal((await upload('data:image/svg+xml;base64,PHN2Zy8+')).response.status, 415);
    assert.equal((await upload('data:image/png;base64,' + Buffer.from('not a png').toString('base64'))).data.error, 'unsupported_media_type');
    assert.equal((await upload(`data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 100, 0).toString('base64')}`)).data.error, 'invalid_field');
    const tooLarge = await upload(`data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 60000, 0).toString('base64')}`);
    assert.equal(tooLarge.response.status, 413);

    const ok = await upload(`data:image/png;base64,${PNG_BASE64}`);
    assert.equal(ok.response.status, 201, ok.text);
    assert.match(ok.data.upload.url, /^\/uploads\/ads\/[a-f0-9]{32}\.png$/);
    assert.equal(ok.data.upload.mime, 'image/png');
    assert.equal(ok.data.upload.bytes, PNG_BYTES.length);
    assert.ok(fs.existsSync(path.join(uploadsDir, ok.data.upload.fileName)));

    const fetched = await fetch(`${baseUrl}${ok.data.upload.url}`);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.headers.get('content-type'), 'image/png');
    assert.equal(fetched.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await fetched.arrayBuffer()), PNG_BYTES);
    assert.equal((await fetch(`${baseUrl}${ok.data.upload.url}`, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(`${baseUrl}/uploads/ads/not-a-file.png`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/uploads/ads/..%2fwx-test.db`)).status, 404);

    const draft = await createDraft(baseUrl, aze.cookie, state, { imageUrl: ok.data.upload.url });
    assert.equal(draft.imageUrl, ok.data.upload.url);
    const submitted = await submitDraft(baseUrl, aze.cookie, draft.id);
    assert.equal(submitted.response.status, 200, submitted.text);
    assert.equal(submitted.data.ad.imageUrl, ok.data.upload.url);
    assert.equal(submitted.data.replacedImageWithProductImage, false, '自定义上传图片提交后不被商品默图覆盖');

    fs.rmSync(path.join(uploadsDir, ok.data.upload.fileName));
    const missingDraft = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie: aze.cookie, body: draftBody(state.clock, { imageUrl: ok.data.upload.url }) });
    assert.equal(missingDraft.response.status, 400);
    const external = await api(baseUrl, '/api/ad/advertiser/ads', { method: 'POST', cookie: aze.cookie, body: draftBody(state.clock, { imageUrl: 'https://evil.example/a.png' }) });
    assert.equal(external.response.status, 400);
  } finally {
    await server.close();
  }
});

test('提交审核：校验文案/预算/时间/在售商品，刷新快照后进入 pending 并锁定编辑与删除', async () => {
  const server = await startServer();
  try {
    const { baseUrl, state } = server;
    const aze = await loginDemo(baseUrl, '阿泽');
    const xiaolu = await loginDemo(baseUrl, '小鹿');

    const cases = [
      [{ title: '' }, /标题|title/],
      [{ copy: '   ' }, /文案|copy/],
      [{ budgetLi: 10 }, /计费单位/],
      [{ startAt: new Date(state.clock + 2 * DAY).toISOString(), endAt: new Date(state.clock + DAY).toISOString() }, /结束时间/],
      [{ startAt: new Date(state.clock - 3 * DAY).toISOString(), endAt: new Date(state.clock - DAY).toISOString() }, /结束时间/],
    ];
    for (const [overrides, pattern] of cases) {
      const draft = await createDraft(baseUrl, aze.cookie, state, overrides);
      const res = await submitDraft(baseUrl, aze.cookie, draft.id);
      assert.equal(res.response.status, 400, `${JSON.stringify(overrides)} → ${res.text}`);
      assert.equal(res.data.error, 'invalid_field');
      assert.match(res.data.message, pattern);
      const detail = await api(baseUrl, `/api/ad/advertiser/ads/${draft.id}`, { cookie: aze.cookie });
      assert.equal(detail.data.ad.status, 'draft');
    }

    const offline = await createDraft(baseUrl, aze.cookie, state);
    state.offShelf.add(1);
    const unavailable = await submitDraft(baseUrl, aze.cookie, offline.id);
    assert.equal(unavailable.response.status, 409);
    assert.equal(unavailable.data.error, 'product_unavailable');
    state.offShelf.clear();

    const good = await createDraft(baseUrl, aze.cookie, state, { productId: 1, title: ' 发布标题 ', copy: ' 发布文案 ', tags: ['数码家电', '自定义'] });
    const submitted = await submitDraft(baseUrl, aze.cookie, good.id);
    assert.equal(submitted.response.status, 200, submitted.text);
    assert.equal(submitted.data.ad.status, 'pending');
    assert.equal(submitted.data.ad.title, '发布标题');
    assert.equal(submitted.data.ad.submittedAt, new Date(state.clock).toISOString());
    assert.equal(submitted.data.ad.rejectReason, '');
    assert.ok(submitted.data.ad.product && submitted.data.ad.product.productId === 1);

    const edit = await api(baseUrl, `/api/ad/advertiser/ads/${good.id}`, { method: 'PATCH', cookie: aze.cookie, body: { title: '待审核不能改' } });
    assert.equal(edit.response.status, 409);
    assert.equal(edit.data.error, 'ad_not_editable');
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${good.id}`, { method: 'DELETE', cookie: aze.cookie })).data.error, 'ad_not_deletable');
    assert.equal((await submitDraft(baseUrl, aze.cookie, good.id)).data.error, 'ad_not_submittable');
    const pausePending = await api(baseUrl, `/api/ad/advertiser/ads/${good.id}/pause`, { method: 'POST', cookie: aze.cookie });
    assert.equal(pausePending.data.error, 'ad_not_active');

    const foreignGet = await api(baseUrl, `/api/ad/advertiser/ads/${good.id}`, { cookie: xiaolu.cookie });
    assert.equal(foreignGet.response.status, 404);
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${good.id}`, { method: 'PATCH', cookie: xiaolu.cookie, body: { title: '越权' } })).response.status, 404);
    assert.equal((await submitDraft(baseUrl, xiaolu.cookie, good.id)).response.status, 404);
    const still = await api(baseUrl, `/api/ad/advertiser/ads/${good.id}`, { cookie: aze.cookie });
    assert.equal(still.data.ad.title, '发布标题');
    assert.equal(still.data.ad.status, 'pending');
  } finally {
    await server.close();
  }
});

test('管理员审核：驳回必填原因、记录审计快照，驳回后投放商可编辑重提；非待审不可重复审核', async () => {
  const server = await startServer();
  try {
    const { baseUrl, state } = server;
    const aze = await loginDemo(baseUrl, '阿泽');
    const admin = await loginAdmin(baseUrl);
    const first = await createDraft(baseUrl, aze.cookie, state, { title: '第一次提交', tags: ['数码家电', '蓝牙耳机'] });
    assert.equal((await submitDraft(baseUrl, aze.cookie, first.id)).response.status, 200);

    const noReason = await api(baseUrl, `/api/ad/admin/ads/${first.id}/reject`, { method: 'POST', cookie: admin, body: { reason: '   ' } });
    assert.equal(noReason.response.status, 400);
    assert.equal(noReason.data.error, 'invalid_field');
    const rejected = await api(baseUrl, `/api/ad/admin/ads/${first.id}/reject`, { method: 'POST', cookie: admin, body: { reason: '  主图文案与落地商品不一致  ' } });
    assert.equal(rejected.response.status, 200, rejected.text);
    assert.equal(rejected.data.ad.status, 'rejected');
    assert.equal(rejected.data.ad.rejectReason, '主图文案与落地商品不一致');
    assert.equal(rejected.data.ad.reviewedAt, new Date(state.clock).toISOString());

    const rejectedDetail = await api(baseUrl, `/api/ad/admin/ads/${first.id}`, { cookie: admin });
    assert.equal(rejectedDetail.data.reviews.length, 1);
    assert.equal(rejectedDetail.data.reviews[0].action, 'reject');
    assert.equal(rejectedDetail.data.reviews[0].reason, '主图文案与落地商品不一致');
    assert.equal(rejectedDetail.data.reviews[0].adminName, '平台管理员');
    assert.equal(rejectedDetail.data.reviews[0].snapshot.status, 'pending');
    assert.equal(rejectedDetail.data.reviews[0].snapshot.title, '第一次提交');
    assert.equal(rejectedDetail.data.reviews[0].snapshot.budgetLi, 100000);

    assert.equal((await api(baseUrl, `/api/ad/admin/ads/${first.id}/approve`, { method: 'POST', cookie: admin, body: {} })).data.error, 'ad_not_pending');
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${first.id}/resume`, { method: 'POST', cookie: aze.cookie })).data.error, 'ad_not_paused');

    const asOwner = await api(baseUrl, `/api/ad/advertiser/ads/${first.id}`, { cookie: aze.cookie });
    assert.equal(asOwner.data.ad.status, 'rejected');
    assert.equal(asOwner.data.ad.rejectReason, '主图文案与落地商品不一致');

    const edited = await api(baseUrl, `/api/ad/advertiser/ads/${first.id}`, {
      method: 'PATCH', cookie: aze.cookie,
      body: { title: '更正后的耳机推荐', copy: '轻巧随行与降噪卖点已重新核对。', budgetLi: 120000, startAt: new Date(state.clock).toISOString(), endAt: new Date(state.clock + 10 * DAY).toISOString() },
    });
    assert.equal(edited.response.status, 200, edited.text);
    assert.equal(edited.data.ad.status, 'draft');
    assert.equal(edited.data.ad.title, '更正后的耳机推荐');
    assert.equal(edited.data.ad.budgetLi, 120000);
    assert.equal(edited.data.ad.rejectReason, '');
    assert.equal(edited.data.ad.submittedAt, null);
    assert.equal(edited.data.ad.spentLi, 0);
    assert.deepEqual(edited.data.ad.tags, ['数码家电', '蓝牙耳机']);

    const resubmitted = await submitDraft(baseUrl, aze.cookie, first.id);
    assert.equal(resubmitted.response.status, 200, resubmitted.text);
    assert.equal(resubmitted.data.ad.status, 'pending');
    const approved = await api(baseUrl, `/api/ad/admin/ads/${first.id}/approve`, { method: 'POST', cookie: admin, body: {} });
    assert.equal(approved.response.status, 200, approved.text);
    assert.equal(approved.data.ad.status, 'active');
    assert.equal(approved.data.ad.reviewedBy, 1);
    assert.equal(approved.data.ad.rejectReason, '');
    const detail = await api(baseUrl, `/api/ad/admin/ads/${first.id}`, { cookie: admin });
    assert.deepEqual(detail.data.reviews.map((row) => row.action), ['approve', 'reject']);

    const seedPending = (await api(baseUrl, '/api/ad/admin/ads?status=pending', { cookie: admin })).data.ads[0];
    assert.ok(seedPending);
    const seedApproved = await api(baseUrl, `/api/ad/admin/ads/${seedPending.id}/approve`, { method: 'POST', cookie: admin, body: { reason: '演示素材完整' } });
    assert.equal(seedApproved.response.status, 200);
    assert.equal(seedApproved.data.ad.status, 'active');
  } finally {
    await server.close();
  }
});

test('投放生命周期：暂停/恢复/编辑重审/下架，预算耗尽或到期自动收口且不再具备匹配资格', async () => {
  const server = await startServer();
  try {
    const { baseUrl, state, app, uploadsDir } = server;
    const aze = await loginDemo(baseUrl, '阿泽');
    const admin = await loginAdmin(baseUrl);
    const supply = createAdSupply({ db: app.db, uploadsDir, tbBaseUrl: TB, fetchImpl: server.fetchImpl, now: () => state.clock });
    const eligibleIds = () => supply.getEligibleAds(state.clock).map((ad) => ad.id);

    assert.ok(eligibleIds().includes(1));
    assert.ok(!eligibleIds().includes(3), '待审核种子广告不可匹配');

    const ad = await createDraft(baseUrl, aze.cookie, state);
    assert.equal((await submitDraft(baseUrl, aze.cookie, ad.id)).response.status, 200);
    assert.equal((await api(baseUrl, `/api/ad/admin/ads/${ad.id}/approve`, { method: 'POST', cookie: admin, body: {} })).response.status, 200);
    assert.ok(eligibleIds().includes(ad.id));

    const pause = await api(baseUrl, `/api/ad/advertiser/ads/${ad.id}/pause`, { method: 'POST', cookie: aze.cookie });
    assert.equal(pause.data.ad.status, 'paused');
    assert.ok(!eligibleIds().includes(ad.id));
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${ad.id}/pause`, { method: 'POST', cookie: aze.cookie })).data.error, 'ad_not_active');
    const resume = await api(baseUrl, `/api/ad/advertiser/ads/${ad.id}/resume`, { method: 'POST', cookie: aze.cookie });
    assert.equal(resume.response.status, 200);
    assert.equal(resume.data.ad.status, 'active');
    assert.ok(eligibleIds().includes(ad.id));

    const pausedAgain = await api(baseUrl, `/api/ad/advertiser/ads/${ad.id}/pause`, { method: 'POST', cookie: aze.cookie });
    assert.equal(pausedAgain.data.ad.status, 'paused');
    const budgetEdit = await api(baseUrl, `/api/ad/advertiser/ads/${ad.id}`, { method: 'PATCH', cookie: aze.cookie, body: { budgetLi: 150000, title: '追加预算后的新文案' } });
    assert.equal(budgetEdit.data.ad.status, 'draft', '已暂停广告修改预算/素材后需重新送审');
    const resubmitted = await submitDraft(baseUrl, aze.cookie, ad.id);
    assert.equal(resubmitted.data.ad.status, 'pending');
    assert.equal((await api(baseUrl, `/api/ad/admin/ads/${ad.id}/take-down`, { method: 'POST', cookie: admin, body: { reason: '暂不满足下架条件' } })).data.error, 'ad_not_take_downable');
    assert.equal((await api(baseUrl, `/api/ad/admin/ads/${ad.id}/approve`, { method: 'POST', cookie: admin, body: {} })).data.ad.status, 'active');

    const noReason = await api(baseUrl, `/api/ad/admin/ads/${ad.id}/take-down`, { method: 'POST', cookie: admin, body: {} });
    assert.equal(noReason.response.status, 400);
    const taken = await api(baseUrl, `/api/ad/admin/ads/${ad.id}/take-down`, { method: 'POST', cookie: admin, body: { reason: '素材授权文件已过期' } });
    assert.equal(taken.response.status, 200);
    assert.equal(taken.data.ad.status, 'taken_down');
    assert.ok(!eligibleIds().includes(ad.id));
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${ad.id}/resume`, { method: 'POST', cookie: aze.cookie })).data.error, 'ad_not_paused');
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${ad.id}/pause`, { method: 'POST', cookie: aze.cookie })).data.error, 'ad_not_active');
    const takenDetail = await api(baseUrl, `/api/ad/admin/ads/${ad.id}`, { cookie: admin });
    assert.equal(takenDetail.data.reviews[0].action, 'take_down');
    assert.equal(takenDetail.data.reviews[0].reason, '素材授权文件已过期');

    const exhaustedAd = await createDraft(baseUrl, aze.cookie, state);
    assert.equal((await submitDraft(baseUrl, aze.cookie, exhaustedAd.id)).response.status, 200);
    assert.equal((await api(baseUrl, `/api/ad/admin/ads/${exhaustedAd.id}/approve`, { method: 'POST', cookie: admin, body: {} })).response.status, 200);
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${exhaustedAd.id}/pause`, { method: 'POST', cookie: aze.cookie })).response.status, 200);
    app.db.prepare('UPDATE ads SET spent_li = budget_li WHERE id = ?').run(exhaustedAd.id);
    const noMoney = await api(baseUrl, `/api/ad/advertiser/ads/${exhaustedAd.id}/resume`, { method: 'POST', cookie: aze.cookie });
    assert.equal(noMoney.response.status, 409);
    assert.equal(noMoney.data.error, 'ad_exhausted');
    assert.equal(app.db.prepare('SELECT status FROM ads WHERE id = ?').get(exhaustedAd.id).status, 'exhausted');

    const endedAd = await createDraft(baseUrl, aze.cookie, state);
    assert.equal((await submitDraft(baseUrl, aze.cookie, endedAd.id)).response.status, 200);
    assert.equal((await api(baseUrl, `/api/ad/admin/ads/${endedAd.id}/approve`, { method: 'POST', cookie: admin, body: {} })).response.status, 200);
    assert.equal((await api(baseUrl, `/api/ad/advertiser/ads/${endedAd.id}/pause`, { method: 'POST', cookie: aze.cookie })).response.status, 200);
    app.db.prepare('UPDATE ads SET end_at = ? WHERE id = ?').run(new Date(state.clock - 60000).toISOString(), endedAd.id);
    const expired = await api(baseUrl, `/api/ad/advertiser/ads/${endedAd.id}/resume`, { method: 'POST', cookie: aze.cookie });
    assert.equal(expired.response.status, 409);
    assert.equal(expired.data.error, 'ad_ended');
    assert.equal(app.db.prepare('SELECT status FROM ads WHERE id = ?').get(endedAd.id).status, 'ended');

    app.db.prepare('UPDATE ads SET spent_li = budget_li WHERE id = 1').run();
    assert.ok(!eligibleIds().includes(1));
    const listAfterSpend = await api(baseUrl, '/api/ad/advertiser/ads?status=exhausted', { cookie: aze.cookie });
    assert.ok(listAfterSpend.data.ads.some((item) => item.id === 1), '预算耗尽在读取列表时自动落为 exhausted');
  } finally {
    await server.close();
  }
});

test('广告位管理：编码唯一且不可修改，仅能改名/描述/尺寸/启停，跨角色拒绝', async () => {
  const server = await startServer();
  try {
    const { baseUrl } = server;
    const publisher = await loginDemo(baseUrl, '映刻运营');
    const aze = await loginDemo(baseUrl, '阿泽');
    const admin = await loginAdmin(baseUrl);
    const dashboard = await api(baseUrl, '/api/ad/publisher/dashboard', { cookie: publisher.cookie });
    assert.equal(dashboard.response.status, 200);
    assert.deepEqual({ active: dashboard.data.slots.active, disabled: dashboard.data.slots.disabled }, { active: dashboard.data.slots.total, disabled: 0 });

    const created = await api(baseUrl, '/api/ad/publisher/slots', {
      method: 'POST', cookie: publisher.cookie,
      body: { code: 'dy_article_banner', name: '资讯页横幅', description: '图文流详情页顶部', recommendedSize: '960x240' },
    });
    assert.equal(created.response.status, 201, created.text);
    assert.equal(created.data.slot.status, 'active');
    assert.equal(created.data.slot.memberId, publisher.user.publisher.memberId);
    assert.equal(created.data.slot.code, 'dy_article_banner');

    const duplicate = await api(baseUrl, '/api/ad/publisher/slots', { method: 'POST', cookie: publisher.cookie, body: { code: 'dy_feed_card', name: '重复编码' } });
    assert.equal(duplicate.response.status, 409);
    assert.equal(duplicate.data.error, 'slot_code_exists');
    for (const bad of [{ code: 'Bad Code', name: 'x' }, { code: 'ab', name: 'x' }, { code: 'ok_code', name: '' }, { code: 'ok_code', name: 'x', memberId: 1 }]) {
      const res = await api(baseUrl, '/api/ad/publisher/slots', { method: 'POST', cookie: publisher.cookie, body: bad });
      assert.equal(res.response.status, 400, JSON.stringify(bad));
    }

    const id = created.data.slot.id;
    const immutable = await api(baseUrl, `/api/ad/publisher/slots/${id}`, { method: 'PATCH', cookie: publisher.cookie, body: { code: 'changed_code', name: '改名' } });
    assert.equal(immutable.response.status, 400);
    assert.equal(immutable.data.error, 'invalid_field');
    const empty = await api(baseUrl, `/api/ad/publisher/slots/${id}`, { method: 'PATCH', cookie: publisher.cookie, body: {} });
    assert.equal(empty.response.status, 400);
    const patched = await api(baseUrl, `/api/ad/publisher/slots/${id}`, {
      method: 'PATCH', cookie: publisher.cookie,
      body: { name: '资讯页顶部横幅', description: '睡前资讯流', recommendedSize: '1200x300', status: 'disabled' },
    });
    assert.equal(patched.response.status, 200);
    assert.equal(patched.data.slot.status, 'disabled');
    assert.equal(patched.data.slot.name, '资讯页顶部横幅');
    assert.equal(patched.data.slot.code, 'dy_article_banner');
    const afterDash = await api(baseUrl, '/api/ad/publisher/dashboard', { cookie: publisher.cookie });
    assert.equal(afterDash.data.slots.disabled, 1);

    assert.equal((await api(baseUrl, `/api/ad/publisher/slots/${id}`, { method: 'PATCH', cookie: publisher.cookie, body: { status: 'invalid' } })).response.status, 400);
    assert.equal((await api(baseUrl, `/api/ad/publisher/slots/${id}`, { method: 'PATCH', cookie: publisher.cookie, body: { name: 'x' } })).response.status, 200);
    const listed = await api(baseUrl, '/api/ad/publisher/slots', { cookie: publisher.cookie });
    assert.ok(listed.data.slots.some((slot) => slot.id === id && slot.status === 'disabled'));
    assert.equal((await api(baseUrl, '/api/ad/publisher/slots/99999', { method: 'PATCH', cookie: publisher.cookie, body: { name: '不存在' } })).response.status, 404);
    assert.equal((await api(baseUrl, `/api/ad/publisher/slots/${id}`, { method: 'PATCH', cookie: aze.cookie, body: { name: '越权' } })).response.status, 403);
    assert.equal((await api(baseUrl, '/api/ad/publisher/slots', { method: 'POST', cookie: admin, body: { code: 'admin_slot', name: '越权' } })).response.status, 403);
  } finally {
    await server.close();
  }
});

test('投放商选品接口：适配橙淘 partner 真实字段（categoryName / image），仅广告投放商可访问', async () => {
  const server = await startServer();
  try {
    const { baseUrl, state } = server;
    state.tbRawShape = true;
    const aze = await loginDemo(baseUrl, '阿泽');
    const admin = await loginAdmin(baseUrl);
    const publisher = await loginDemo(baseUrl, '映刻运营');

    const res = await api(baseUrl, '/api/ad/advertiser/products', { cookie: aze.cookie });
    assert.equal(res.response.status, 200, res.text);
    assert.equal(res.data.merchant.id, 1);
    assert.equal(res.data.merchant.shopName, '阿泽数码铺');
    assert.equal(res.data.products.length, 2);
    assert.equal(res.data.products[0].category, '数码家电');
    assert.equal(res.data.products[0].imageUrl, `${TB}/images/products/headphones.jpg`);
    assert.equal(res.data.products[0].detailUrl, `${TB}/?product=1`);
    assert.equal(res.data.products[0].categoryName, undefined, '对外返回统一规范字段');
    assert.equal(res.data.products[0].image, undefined, '对外返回统一规范字段');

    assert.equal((await api(baseUrl, '/api/ad/advertiser/products')).response.status, 401);
    assert.equal((await api(baseUrl, '/api/ad/advertiser/products', { cookie: admin })).response.status, 403);
    assert.equal((await api(baseUrl, '/api/ad/advertiser/products', { cookie: publisher.cookie })).response.status, 403);
  } finally {
    await server.close();
  }
});
