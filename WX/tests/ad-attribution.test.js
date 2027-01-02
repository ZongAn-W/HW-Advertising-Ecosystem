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

const MEMBER_SECRETS = {
  tb: 'tb-member-dev-secret-2026',
  dy: 'dy-member-dev-secret-2026',
};
const AD_UID = {
  orange: deriveAdUid('mock_unionid_orange_001', DEFAULT_AD_UID_SECRET),
  camellia: deriveAdUid('mock_unionid_camellia_002', DEFAULT_AD_UID_SECRET),
};
const BASE_CLOCK = Date.parse('2026-12-27T08:00:00.000Z');
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

async function setup(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-attribution-test-'));
  const state = { clock: options.clock || BASE_CLOCK };
  const app = createApp({
    dbPath: path.join(dir, 'wx.db'),
    uploadsDir: path.join(dir, 'uploads'),
    now: () => state.clock,
    seedNowMs: BASE_CLOCK,
    demoSeed: false,
    frequencyCap: 0,
    holdoutPercent: 0,
    ...options,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  return {
    baseUrl,
    app,
    db: app.db,
    state,
    async close() {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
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
  assert.equal(result.response.status, 200, result.text);
  return cookieFrom(result.response);
}

async function loginDemo(baseUrl, nickname) {
  const options = await api(baseUrl, '/api/ad/auth/options');
  const user = options.data.wechatUsers.find((item) => item.nickname === nickname);
  assert.ok(user, `演示用户 ${nickname} 应存在`);
  const result = await api(baseUrl, '/api/ad/auth/login', { method: 'POST', body: { mode: 'wechat', wxUserId: user.id } });
  assert.equal(result.response.status, 200, result.text);
  return { cookie: cookieFrom(result.response), user: result.data.user };
}

async function setInterest(baseUrl, cookie, adUid, tag, value) {
  const result = await api(baseUrl, `/api/ad/admin/interests/${adUid}/adjust`, {
    method: 'POST',
    cookie,
    body: { tag, mode: 'set', value, note: '归因专项测试准备兴趣' },
  });
  assert.equal(result.response.status, 200, result.text);
  return result.data;
}

async function signedMember(baseUrl, { code = 'dy', action, body = {} }) {
  const wireAction = action === 'impression' || action === 'click' ? 'report' : action;
  const wireBody = action === 'impression' || action === 'click' ? { ...body, type: action } : body;
  const pathname = `/api/ad/members/${code}/${wireAction}`;
  const rawBody = JSON.stringify(wireBody);
  const timestamp = String(Date.now());
  const requestId = crypto.randomBytes(8).toString('hex');
  const canonical = [
    'POST',
    pathname,
    timestamp,
    requestId,
    crypto.createHash('sha256').update(Buffer.from(rawBody, 'utf8')).digest('hex'),
  ].join('\n');
  const headers = {
    'Content-Type': 'application/json',
    'X-WX-Key': code,
    'X-WX-Timestamp': timestamp,
    'X-WX-Request-Id': requestId,
    'X-WX-Signature': hmacSha256Hex(MEMBER_SECRETS[code], canonical),
  };
  return api(baseUrl, pathname, { method: 'POST', headers, body: rawBody });
}

function bucketOf(salt, adUid) {
  const digest = crypto.createHash('sha256').update(`${salt}:${adUid}:user`).digest('hex');
  return parseInt(digest.slice(0, 8), 16) % 100;
}

test('成交归因全链路：点击凭证、参数/窗口校验、合并订单仅计广告商家、幂等与 ROAS 统计', async () => {
  const srv = await setup();
  try {
    const admin = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, admin, AD_UID.orange, '数码家电', 60);
    const serve = await signedMember(srv.baseUrl, {
      code: 'dy',
      action: 'serve',
      body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange },
    });
    assert.equal(serve.response.status, 200, serve.text);
    assert.equal(serve.data.filled, true);
    assert.equal(serve.data.adId, 1);
    assert.equal(serve.data.decisionReason, 'targeted');
    const requestId = serve.data.requestId;

    const impression = await signedMember(srv.baseUrl, { code: 'dy', action: 'impression', body: { requestId } });
    assert.equal(impression.response.status, 200, impression.text);
    assert.equal(impression.data.billable, true);
    const click = await signedMember(srv.baseUrl, { code: 'dy', action: 'click', body: { requestId } });
    assert.equal(click.response.status, 200, click.text);
    assert.equal(click.data.billable, true);
    assert.match(click.data.clickToken, /^[A-Za-z0-9_-]{16,128}$/);
    const redirect = new URL(click.data.redirectUrl);
    assert.equal(redirect.searchParams.get('wx_click'), click.data.clickToken);
    const token = click.data.clickToken;

    // 同一请求重复点击不生成第二个 token、不重复扣费。
    const clickAgain = await signedMember(srv.baseUrl, { code: 'dy', action: 'click', body: { requestId } });
    assert.equal(clickAgain.data.duplicate, true);
    assert.equal(new URL(clickAgain.data.redirectUrl).searchParams.get('wx_click'), token);
    assert.equal(clickAgain.data.grossLi, undefined);

    srv.state.clock = BASE_CLOCK + 2 * HOUR;
    const validBody = {
      clickToken: token,
      orderId: 'CT-ATTRIBUTION-0001',
      orderAmountLi: 538000,
      orderTotalLi: 615000,
      occurredAt: new Date(BASE_CLOCK + 90 * MINUTE).toISOString(),
      items: [
        { productId: 1, merchantId: 1, quantity: 2, amountLi: 538000, title: '云感降噪无线蓝牙耳机' },
        { productId: 8, merchantId: 2, quantity: 1, amountLi: 69000, title: '复古正红丝绒口红' },
      ],
    };

    const wrongMember = await signedMember(srv.baseUrl, { code: 'dy', action: 'conversion', body: validBody });
    assert.equal(wrongMember.response.status, 403, wrongMember.text);
    const badToken = await signedMember(srv.baseUrl, { code: 'tb', action: 'conversion', body: { ...validBody, clickToken: 'bad' } });
    assert.equal(badToken.response.status, 400, badToken.text);
    const forged = await signedMember(srv.baseUrl, { code: 'tb', action: 'conversion', body: { ...validBody, clickToken: 'A'.repeat(24) } });
    assert.equal(forged.response.status, 404, forged.text);
    const wrongMerchant = await signedMember(srv.baseUrl, {
      code: 'tb',
      action: 'conversion',
      body: { ...validBody, orderId: 'CT-ATTRIBUTION-BAD-MERCHANT', items: [{ productId: 2, merchantId: 2, quantity: 1, amountLi: 538000 }] },
    });
    assert.equal(wrongMerchant.response.status, 422, wrongMerchant.text);
    const wrongAmount = await signedMember(srv.baseUrl, {
      code: 'tb',
      action: 'conversion',
      body: { ...validBody, orderId: 'CT-ATTRIBUTION-BAD-AMOUNT', orderAmountLi: 538001 },
    });
    assert.equal(wrongAmount.response.status, 422, wrongAmount.text);
    const beforeClick = await signedMember(srv.baseUrl, {
      code: 'tb',
      action: 'conversion',
      body: { ...validBody, orderId: 'CT-ATTRIBUTION-EARLY', occurredAt: new Date(BASE_CLOCK - MINUTE).toISOString() },
    });
    assert.equal(beforeClick.response.status, 422, beforeClick.text);

    const converted = await signedMember(srv.baseUrl, { code: 'tb', action: 'conversion', body: validBody });
    assert.equal(converted.response.status, 200, converted.text);
    assert.equal(converted.data.ok, true);
    assert.equal(converted.data.duplicate, false);
    assert.equal(converted.data.conversion.adId, 1);
    assert.equal(converted.data.conversion.orderAmountLi, 538000);
    assert.equal(converted.data.conversion.orderTotalLi, 615000);
    assert.deepEqual(converted.data.conversion.items, [
      { productId: 1, merchantId: 1, quantity: 2, amountLi: 538000, title: '云感降噪无线蓝牙耳机' },
    ]);
    const conversionId = converted.data.conversion.id;

    const duplicate = await signedMember(srv.baseUrl, {
      code: 'tb',
      action: 'conversion',
      body: { ...validBody, orderAmountLi: 400000, orderTotalLi: 400000 },
    });
    assert.equal(duplicate.response.status, 200, duplicate.text);
    assert.equal(duplicate.data.duplicate, true);
    assert.equal(duplicate.data.conversion.id, conversionId);
    assert.equal(duplicate.data.conversion.orderAmountLi, 538000);
    assert.equal(Number(srv.db.prepare('SELECT COUNT(*) AS n FROM conversion_events').get().n), 1);

    const advertiser = await loginDemo(srv.baseUrl, '阿泽');
    const stats = await api(srv.baseUrl, '/api/ad/advertiser/stats?range=7d', { cookie: advertiser.cookie });
    assert.equal(stats.response.status, 200, stats.text);
    assert.equal(stats.data.stats.impressions, 1);
    assert.equal(stats.data.stats.clicks, 1);
    assert.equal(stats.data.stats.costLi, 525);
    assert.equal(stats.data.stats.conversions, 1);
    assert.equal(stats.data.stats.conversionRate, 100);
    assert.equal(stats.data.stats.attributedRevenueLi, 538000);
    assert.equal(stats.data.stats.attributedOrderPaidLi, 615000);
    assert.equal(stats.data.stats.roas, 1024.76);
    assert.equal(stats.data.stats.averageCpaLi, 525);
    const day = stats.data.series.find((item) => item.date === '2026-12-27');
    assert.equal(day.conversions, 1);
    assert.equal(day.attributedRevenueLi, 538000);
    const adStats = await api(srv.baseUrl, '/api/ad/advertiser/ads/1/stats?range=7d', { cookie: advertiser.cookie });
    assert.equal(adStats.response.status, 200, adStats.text);
    assert.equal(adStats.data.stats.conversions, 1);
    assert.equal(adStats.data.stats.attributedRevenueLi, 538000);
    assert.equal(adStats.data.stats.roas, 1024.76);

    const overview = await api(srv.baseUrl, '/api/ad/admin/overview', { cookie: admin });
    assert.equal(overview.response.status, 200, overview.text);
    assert.equal(overview.data.finance.conversions, 1);
    assert.equal(overview.data.finance.attributedRevenueLi, 538000);
    assert.equal(overview.data.finance.roas, 1024.76);
    const treatment = overview.data.insights.experiments.groups.find((item) => item.group === 'treatment');
    assert.equal(treatment.requests, 1);
    assert.equal(treatment.impressions, 1);
    assert.equal(treatment.clicks, 1);
    assert.equal(treatment.conversions, 1);
    assert.equal(treatment.attributedRevenueLi, 538000);
    assert.equal(treatment.revenuePerMilleLi, 538000000);
  } finally {
    await srv.close();
  }
});

test('归因窗口：超过窗口拒绝，窗口内的成交仍可入账', async () => {
  const srv = await setup({ attributionWindowMs: HOUR });
  try {
    const admin = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, admin, AD_UID.orange, '数码家电', 60);
    const serve = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    const requestId = serve.data.requestId;
    const click = await signedMember(srv.baseUrl, { code: 'dy', action: 'click', body: { requestId } });
    const token = click.data.clickToken;
    srv.state.clock = BASE_CLOCK + 2 * HOUR;
    const base = {
      clickToken: token,
      orderTotalLi: 269000,
      items: [{ productId: 1, merchantId: 1, quantity: 1, amountLi: 269000 }],
    };
    const expired = await signedMember(srv.baseUrl, {
      code: 'tb', action: 'conversion', body: { ...base, orderId: 'CT-EXPIRED-1', orderAmountLi: 269000, occurredAt: new Date(BASE_CLOCK + HOUR + 1).toISOString() },
    });
    assert.equal(expired.response.status, 422, expired.text);
    assert.equal(expired.data.error, 'conversion_window_expired');
    const inside = await signedMember(srv.baseUrl, {
      code: 'tb', action: 'conversion', body: { ...base, orderId: 'CT-INSIDE-1', orderAmountLi: 269000, occurredAt: new Date(BASE_CLOCK + HOUR).toISOString() },
    });
    assert.equal(inside.response.status, 200, inside.text);
    assert.equal(inside.data.conversion.orderAmountLi, 269000);
  } finally {
    await srv.close();
  }
});

test('投放频控：同用户同广告达上限后排除，跨窗口恢复', async () => {
  const srv = await setup({ frequencyCap: 1, frequencyWindowMs: HOUR });
  try {
    const admin = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, admin, AD_UID.orange, '数码家电', 60);
    const first = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    assert.equal(first.data.adId, 1);
    const second = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    assert.notEqual(second.data.adId, 1, '同用户同广告达到频控上限后不应继续投放广告 1');
    const decision1 = await api(srv.baseUrl, '/api/ad/admin/overview', { cookie: admin });
    assert.ok(decision1.data.insights.decisions.excluded.frequencyCap >= 1);
    assert.equal(decision1.data.insights.decisions.config.frequencyCap, 1);

    srv.state.clock = BASE_CLOCK + HOUR + 1000;
    const recovered = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    assert.equal(recovered.data.adId, 1, '离开频控窗口后应恢复投放');
  } finally {
    await srv.close();
  }
});

test('会话频次：同会话不重复同广告，排除计数进入决策分析', async () => {
  const srv = await setup();
  try {
    const admin = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, admin, AD_UID.camellia, '美妆个护', 80);
    const sessionId = 'session-frequency-dedupe-01';
    const before = await api(srv.baseUrl, '/api/ad/admin/overview', { cookie: admin });
    const s1 = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.camellia, sessionId } });
    assert.equal(s1.data.filled, true);
    assert.equal(s1.data.adId, 2);
    const s2 = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_home_banner', adUid: AD_UID.camellia, sessionId } });
    assert.equal(s2.data.filled, true);
    assert.notEqual(s2.data.adId, 2, '同会话不应再次展示同一广告');
    const after = await api(srv.baseUrl, '/api/ad/admin/overview', { cookie: admin });
    const beforeExcluded = before.data.insights.decisions.excluded;
    const afterExcluded = after.data.insights.decisions.excluded;
    assert.ok(afterExcluded.sessionSameAd >= beforeExcluded.sessionSameAd + 1);
    assert.ok(afterExcluded.sessionSameAdvertiser >= beforeExcluded.sessionSameAdvertiser);
    assert.equal(after.data.insights.decisions.config.frequencyWindowHours, 24);
  } finally {
    await srv.close();
  }
});

test('A/B 实验：同一登录用户稳定分桶，对照组走通用兜底，管理员报表按组统计曝光、点击、成交与提升', async () => {
  let salt = null;
  for (let i = 0; i < 1000; i += 1) {
    const candidate = `attribution-test-salt-${i}`;
    if (bucketOf(candidate, AD_UID.orange) >= 50 && bucketOf(candidate, AD_UID.camellia) < 50) {
      salt = candidate;
      break;
    }
  }
  assert.ok(salt, '应能找到一个使两位用户落入不同实验组的盐');
  const srv = await setup({ holdoutPercent: 50, holdoutSalt: salt });
  try {
    const admin = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, admin, AD_UID.orange, '数码家电', 60);
    await setInterest(srv.baseUrl, admin, AD_UID.camellia, '美妆个护', 80);

    const t1 = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    const t2 = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_home_banner', adUid: AD_UID.orange } });
    assert.equal(t1.data.decisionReason, 'targeted');
    assert.equal(t1.data.adId, 1);
    assert.equal(t1.data.experimentGroup, 'treatment');
    assert.equal(t2.data.decisionReason, 'targeted', '同一用户再次请求仍应留在实验组');
    assert.equal(t2.data.experimentGroup, 'treatment');

    // 对照组不参与个性化定向，只获得通用兜底。
    const c1 = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.camellia } });
    assert.equal(c1.data.decisionReason, 'control_holdout');
    assert.equal(c1.data.isFallback, true);
    assert.equal(c1.data.matchScore, 0);
    assert.equal(c1.data.experimentGroup, 'control');
    const c2 = await signedMember(srv.baseUrl, { code: 'dy', action: 'serve', body: { slotCode: 'dy_home_banner', adUid: AD_UID.camellia } });
    assert.equal(c2.data.experimentGroup, 'control');

    await signedMember(srv.baseUrl, { code: 'dy', action: 'impression', body: { requestId: t1.data.requestId } });
    const tClick = await signedMember(srv.baseUrl, { code: 'dy', action: 'click', body: { requestId: t1.data.requestId } });
    await signedMember(srv.baseUrl, { code: 'dy', action: 'impression', body: { requestId: t2.data.requestId } });
    await signedMember(srv.baseUrl, { code: 'dy', action: 'impression', body: { requestId: c1.data.requestId } });
    const cClick = await signedMember(srv.baseUrl, { code: 'dy', action: 'click', body: { requestId: c1.data.requestId } });
    assert.equal(tClick.data.billable, true);
    assert.equal(cClick.data.billable, true);

    srv.state.clock = BASE_CLOCK + 30 * MINUTE;
    const converted = await signedMember(srv.baseUrl, {
      code: 'tb',
      action: 'conversion',
      body: {
        clickToken: tClick.data.clickToken,
        orderId: 'CT-AB-TREATMENT-1',
        orderAmountLi: 269000,
        orderTotalLi: 269000,
        items: [{ productId: 1, merchantId: 1, quantity: 1, amountLi: 269000 }],
      },
    });
    assert.equal(converted.response.status, 200, converted.text);

    const overview = await api(srv.baseUrl, '/api/ad/admin/overview', { cookie: admin });
    assert.equal(overview.response.status, 200, overview.text);
    const exp = overview.data.insights.experiments;
    assert.equal(exp.config.holdoutPercent, 50);
    assert.equal(exp.config.saltVersion, salt);
    const treatment = exp.groups.find((item) => item.group === 'treatment');
    const control = exp.groups.find((item) => item.group === 'control');
    assert.equal(treatment.requests, 2);
    assert.equal(treatment.filledRequests, 2);
    assert.equal(treatment.impressions, 2);
    assert.equal(treatment.clicks, 1);
    assert.equal(treatment.ctr, 50);
    assert.equal(treatment.conversions, 1);
    assert.equal(treatment.conversionRate, 100);
    assert.equal(treatment.attributedRevenueLi, 269000);
    assert.equal(treatment.revenuePerMilleLi, 134500000);
    assert.equal(control.requests, 2);
    assert.equal(control.filledRequests, 2);
    assert.equal(control.impressions, 1);
    assert.equal(control.clicks, 1);
    assert.equal(control.conversions, 0);
    assert.equal(control.attributedRevenueLi, 0);
    assert.equal(exp.lift.revenuePerMillePercent, null);
    assert.equal(overview.data.insights.decisions.reasons.targeted, 2);
    assert.equal(overview.data.insights.decisions.reasons.control_holdout, 2);
  } finally {
    await srv.close();
  }
});
