'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { createApp } = require('../src/app');
const { deriveAdUid, hmacSha256Hex } = require('../src/security');
const { DEFAULT_AD_UID_SECRET } = require('../src/ad/config');
const { effectiveScore } = require('../src/ad/interests');

const MEMBER_SECRETS = {
  tb: 'tb-member-dev-secret-2026',
  dy: 'dy-member-dev-secret-2026',
};
const AD_UID = {
  orange: deriveAdUid('mock_unionid_orange_001', DEFAULT_AD_UID_SECRET),
  camellia: deriveAdUid('mock_unionid_camellia_002', DEFAULT_AD_UID_SECRET),
  aze: deriveAdUid('mock_unionid_aze_003', DEFAULT_AD_UID_SECRET),
};

async function startServer(options = {}) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-interest-test-'));
  const app = createApp({ dbPath: path.join(tempDir, 'wx-test.db'), demoSeed: false, ...options });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  let closed = false;
  return {
    baseUrl,
    app,
    dbPath: path.join(tempDir, 'wx-test.db'),
    async close() {
      if (closed) return;
      closed = true;
      await app.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

async function api(baseUrl, pathname, { method = 'GET', body, headers = {}, cookie } = {}) {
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
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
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

async function sendSigned(baseUrl, { code = 'tb', action, body = {}, requestId = crypto.randomBytes(8).toString('hex') }) {
  const pathname = `/api/ad/members/${code}/${action}`;
  const rawBody = JSON.stringify(body);
  const timestamp = String(Date.now());
  const canonical = [
    'POST',
    pathname,
    timestamp,
    requestId,
    crypto.createHash('sha256').update(Buffer.from(rawBody, 'utf8')).digest('hex'),
  ].join('\n');
  return api(baseUrl, pathname, {
    method: 'POST',
    body: rawBody,
    headers: {
      'Content-Type': 'application/json',
      'X-WX-Key': code,
      'X-WX-Timestamp': timestamp,
      'X-WX-Request-Id': requestId,
      'X-WX-Signature': hmacSha256Hex(MEMBER_SECRETS[code], canonical),
    },
  });
}

function event(overrides) {
  return {
    eventId: `evt_${crypto.randomBytes(8).toString('hex')}`,
    adUid: AD_UID.orange,
    type: 'view',
    productId: 1,
    category: '数码家电',
    title: '测试商品',
    query: '',
    occurredAt: new Date().toISOString(),
    ...overrides,
  };
}

test('行为事件权重累加、eventId 幂等去重、无分类只存档与非法事件拒收', async () => {
  let now = Date.now();
  const srv = await startServer({ now: () => now });
  try {
    const events = [
      event({ type: 'view' }),
      event({ type: 'search' }),
      event({ type: 'cart' }),
      event({ type: 'order', orderId: 'CT202612270001' }),
      event({ type: 'view', productId: null, category: '', title: '' }),
      event({ type: 'view', adUid: 'u_000000000000000000000000' }),
      event({ type: 'share' }),
      event({ malformed: true }),
    ];
    const first = await sendSigned(srv.baseUrl, { action: 'events', body: { events } });
    assert.equal(first.response.status, 200);
    assert.equal(first.data.accepted, 5);
    assert.equal(first.data.duplicates, 0);
    assert.deepEqual(
      first.data.rejected.map((item) => item.reason),
      ['unknown_ad_uid', 'invalid_type', 'unknown_field'],
    );

    const again = await sendSigned(srv.baseUrl, { action: 'events', body: { events } });
    assert.equal(again.response.status, 200);
    assert.equal(again.data.accepted, 0);
    assert.equal(again.data.duplicates, 5);

    const cookie = await loginAdmin(srv.baseUrl);
    const detail = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}`, { cookie });
    assert.equal(detail.response.status, 200);
    const { profile } = detail.data;
    assert.equal(profile.user.nickname, '橙小友');
    assert.equal(profile.interests.length, 1);
    assert.equal(profile.interests[0].tag, '数码家电');
    assert.equal(profile.interests[0].score, 13);
    assert.equal(profile.events.length, 5);
    assert.equal(profile.logs.length, 4);
    assert.ok(profile.logs.every((log) => log.action === 'event' && log.adminId === null));
    assert.equal(profile.summary.tagCount, 1);
    assert.equal(profile.summary.topTag, '数码家电');

    const db = srv.app.db;
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS total FROM behavior_events').get().total), 5);
    assert.equal(
      Number(db.prepare('SELECT COUNT(*) AS total FROM behavior_events WHERE category = ?').get('').total),
      1,
    );
  } finally {
    await srv.close();
  }
});

test('兴趣分按 7 天半衰期衰减，有效分是累加、设分与增减的基准', async () => {
  const t0 = Date.parse('2026-12-01T00:00:00.000Z');
  let now = t0;
  assert.equal(effectiveScore(10, new Date(t0).toISOString(), t0 + 7 * 86400000), 5);
  assert.equal(effectiveScore(10, new Date(t0).toISOString(), t0 + 14 * 86400000), 2.5);
  assert.equal(effectiveScore(10, new Date(t0).toISOString(), t0 - 86400000), 10);

  const srv = await startServer({ now: () => now });
  try {
    const digitalView = event({ type: 'view', category: '数码家电', occurredAt: new Date(t0).toISOString() });
    const fashionSearch = event({ type: 'search', category: '服饰鞋包', occurredAt: new Date(t0).toISOString() });
    const ingest = await sendSigned(srv.baseUrl, { action: 'events', body: { events: [digitalView, fashionSearch] } });
    assert.equal(ingest.data.accepted, 2);

    const cookie = await loginAdmin(srv.baseUrl);
    now = t0 + 7 * 86400000;
    const decayed = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}`, { cookie });
    const digital = decayed.data.profile.interests.find((item) => item.tag === '数码家电');
    const fashion = decayed.data.profile.interests.find((item) => item.tag === '服饰鞋包');
    assert.equal(digital.score, 0.5);
    assert.equal(digital.storedScore, 1);
    assert.equal(fashion.score, 1);

    const set = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}/adjust`, {
      method: 'POST',
      cookie,
      body: { tag: '数码家电', mode: 'set', value: 50, note: '人工校正' },
    });
    assert.equal(set.response.status, 200);
    assert.equal(set.data.result.oldScore, 0.5);
    assert.equal(set.data.result.newScore, 50);

    const delta = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}/adjust`, {
      method: 'POST',
      cookie,
      body: { tag: '服饰鞋包', mode: 'delta', value: -0.25, note: '降低噪声' },
    });
    assert.equal(delta.response.status, 200);
    assert.equal(delta.data.result.oldScore, 1);
    assert.equal(delta.data.result.newScore, 0.75);

    const newTag = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}/adjust`, {
      method: 'POST',
      cookie,
      body: { tag: '宠物', mode: 'set', value: 8 },
    });
    assert.equal(newTag.response.status, 200);
    assert.equal(newTag.data.result.oldScore, 0);

    for (const invalid of [
      { tag: '', mode: 'set', value: 1 },
      { tag: '数码家电', mode: 'increase', value: 1 },
      { tag: '数码家电', mode: 'set', value: -1 },
      { tag: '数码家电', mode: 'set', value: 1001 },
      { tag: '数码家电', mode: 'delta', value: 1001 },
      { tag: '数码家电', mode: 'set', value: '10' },
      { tag: '数码家电', mode: 'set', value: 10, note: 'x'.repeat(201) },
    ]) {
      const bad = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}/adjust`, {
        method: 'POST',
        cookie,
        body: invalid,
      });
      assert.equal(bad.response.status, 400, JSON.stringify(invalid));
    }

    const unknownUser = await api(srv.baseUrl, '/api/ad/admin/interests/u_000000000000000000000000/adjust', {
      method: 'POST',
      cookie,
      body: { tag: '数码家电', mode: 'set', value: 1 },
    });
    assert.equal(unknownUser.response.status, 404);
    assert.equal(unknownUser.data.error, 'interest_profile_not_found');
  } finally {
    await srv.close();
  }
});

test('管理端删除标签、重置档案均写审计日志；列表支持搜索并按最近活跃排序', async () => {
  const srv = await startServer();
  try {
    const batch = [
      event({ adUid: AD_UID.camellia, type: 'search', category: '美妆个护' }),
      event({ adUid: AD_UID.camellia, type: 'view', category: '美妆个护' }),
      event({ adUid: AD_UID.orange, type: 'cart', category: '数码家电' }),
      event({ adUid: AD_UID.orange, type: 'order', category: '数码家电' }),
    ];
    assert.equal((await sendSigned(srv.baseUrl, { action: 'events', body: { events: batch } })).data.accepted, 4);

    const cookie = await loginAdmin(srv.baseUrl);
    const list = await api(srv.baseUrl, '/api/ad/admin/interests', { cookie });
    assert.equal(list.response.status, 200);
    assert.equal(list.data.profiles.length, 6);
    assert.ok(list.data.profiles.every((item) => /^u_[a-f0-9]{24}$/.test(item.adUid)));
    assert.equal(list.data.profiles[0].nickname, '橙小友');

    const searched = await api(srv.baseUrl, '/api/ad/admin/interests?q=山茶', { cookie });
    assert.deepEqual(searched.data.profiles.map((item) => item.nickname), ['山茶同学']);
    const byAdUid = await api(srv.baseUrl, `/api/ad/admin/interests?q=${AD_UID.orange.slice(0, 10)}`, { cookie });
    assert.deepEqual(byAdUid.data.profiles.map((item) => item.nickname), ['橙小友']);

    const camellia = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.camellia}`, { cookie });
    assert.equal(camellia.data.profile.interests[0].score, 3);
    const tag = camellia.data.profile.interests[0].tag;
    const remove = await api(
      srv.baseUrl,
      `/api/ad/admin/interests/${AD_UID.camellia}/tags/${encodeURIComponent(tag)}?note=${encodeURIComponent('误触标签')}`,
      { method: 'DELETE', cookie },
    );
    assert.equal(remove.response.status, 200);
    assert.equal(remove.data.result.removed, 1);
    assert.equal(remove.data.result.oldScore, 3);

    const removeAgain = await api(
      srv.baseUrl,
      `/api/ad/admin/interests/${AD_UID.camellia}/tags/${encodeURIComponent(tag)}`,
      { method: 'DELETE', cookie },
    );
    assert.equal(removeAgain.response.status, 404);
    assert.equal(removeAgain.data.error, 'interest_not_found');

    await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}/adjust`, {
      method: 'POST',
      cookie,
      body: { tag: '运动户外', mode: 'set', value: 6 },
    });
    const reset = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}/reset`, {
      method: 'POST',
      cookie,
      body: { note: '用户注销演示' },
    });
    assert.equal(reset.response.status, 200);
    assert.equal(reset.data.result.removedTags, 2);

    const after = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.orange}`, { cookie });
    assert.equal(after.data.profile.interests.length, 0);
    assert.equal(after.data.profile.logs[0].action, 'reset');
    assert.ok(after.data.profile.logs[0].adminName);
    assert.equal(after.data.profile.logs[0].note, '用户注销演示');
    assert.equal(after.data.profile.events.length, 2, '重置兴趣不删除原始行为');
    const actions = after.data.profile.logs.map((log) => log.action);
    assert.ok(actions.includes('manual_set'));
    assert.ok(actions.includes('event'));
    assert.ok(actions.includes('reset'));
    assert.ok(after.data.profile.logs.filter((log) => log.action !== 'event').every((log) => log.adminId !== null));
    assert.ok(after.data.profile.logs.filter((log) => log.action === 'event').every((log) => log.adminId === null));

    const camelliaAfter = await api(srv.baseUrl, `/api/ad/admin/interests/${AD_UID.camellia}`, { cookie });
    assert.deepEqual(
      camelliaAfter.data.profile.logs.map((log) => log.action),
      ['remove', 'event', 'event'],
    );
    assert.equal(camelliaAfter.data.profile.logs[0].note, '误触标签');

    assert.equal((await api(srv.baseUrl, '/api/ad/admin/interests')).response.status, 401);
    const advertiser = await api(srv.baseUrl, '/api/ad/auth/login', {
      method: 'POST',
      body: { mode: 'wechat', wxUserId: 4 },
    });
    const advertiserCookie = cookieFrom(advertiser.response);
    for (const [method, pathname, body] of [
      ['GET', '/api/ad/admin/interests'],
      ['GET', `/api/ad/admin/interests/${AD_UID.orange}`],
      ['POST', `/api/ad/admin/interests/${AD_UID.orange}/adjust`, { tag: 'x', mode: 'set', value: 1 }],
      ['POST', `/api/ad/admin/interests/${AD_UID.orange}/reset`, {}],
      ['DELETE', `/api/ad/admin/interests/${AD_UID.orange}/tags/x`],
    ]) {
      const denied = await api(srv.baseUrl, pathname, { method, body, cookie: advertiserCookie });
      assert.equal(denied.response.status, 403, `${method} ${pathname}`);
      assert.equal(denied.data.error, 'forbidden');
    }
  } finally {
    await srv.close();
  }
});

test('广告主绑定接口幂等更新、映射冲突可识别且需要签名密钥', async () => {
  const srv = await startServer();
  try {
    const first = await sendSigned(srv.baseUrl, {
      action: 'advertisers/bind',
      body: { unionId: 'mock_unionid_yingke_ops_006', merchantId: 99, shopName: '映刻测试店' },
    });
    assert.equal(first.response.status, 200);
    assert.equal(first.data.advertiser.status, 'active');
    assert.equal(first.data.advertiser.memberCode, 'tb');
    assert.equal(first.data.advertiser.tbMerchantId, 99);
    assert.equal(first.data.advertiser.wxUserId, 6);

    const renamed = await sendSigned(srv.baseUrl, {
      action: 'advertisers/bind',
      body: { unionId: 'mock_unionid_yingke_ops_006', merchantId: 99, shopName: '映刻测试店（更名）' },
    });
    assert.equal(renamed.response.status, 200);
    assert.equal(renamed.data.advertiser.id, first.data.advertiser.id);
    assert.equal(renamed.data.advertiser.shopName, '映刻测试店（更名）');
    assert.equal(
      Number(srv.app.db.prepare('SELECT COUNT(*) AS total FROM advertiser_accounts WHERE tb_merchant_id = 99').get().total),
      1,
    );

    const wxConflict = await sendSigned(srv.baseUrl, {
      action: 'advertisers/bind',
      body: { unionId: 'mock_unionid_yingke_ops_006', merchantId: 100, shopName: '别的店' },
    });
    assert.equal(wxConflict.response.status, 409);
    assert.equal(wxConflict.data.error, 'merchant_binding_conflict');

    const merchantConflict = await sendSigned(srv.baseUrl, {
      action: 'advertisers/bind',
      body: { unionId: 'mock_unionid_orange_001', merchantId: 99, shopName: '抢占商家' },
    });
    assert.equal(merchantConflict.response.status, 409);
    assert.equal(merchantConflict.data.error, 'merchant_binding_conflict');

    for (const payload of [
      {},
      { unionId: 'bad union id', merchantId: 1, shopName: 'x' },
      { unionId: 'mock_unionid_orange_001', merchantId: 0, shopName: 'x' },
      { unionId: 'mock_unionid_orange_001', merchantId: 101, shopName: '' },
      { unionId: 'mock_unionid_orange_001', merchantId: 101, shopName: 'x'.repeat(61) },
    ]) {
      const bad = await sendSigned(srv.baseUrl, { action: 'advertisers/bind', body: payload });
      assert.equal(bad.response.status, 400, JSON.stringify(payload));
    }

    const missingUser = await sendSigned(srv.baseUrl, {
      action: 'advertisers/bind',
      body: { unionId: 'mock_unionid_unknown_999', merchantId: 101, shopName: '无主店' },
    });
    assert.equal(missingUser.response.status, 404);
    assert.equal(missingUser.data.error, 'wx_user_not_found');

    const unsigned = await api(srv.baseUrl, '/api/ad/members/tb/advertisers/bind', {
      method: 'POST',
      body: { unionId: 'mock_unionid_orange_001', merchantId: 101, shopName: '无签名店' },
    });
    assert.equal(unsigned.response.status, 401);
    assert.equal(unsigned.data.error, 'invalid_member_signature');
  } finally {
    await srv.close();
  }
});
