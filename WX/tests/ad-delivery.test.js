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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-delivery-test-'));
  const state = { clock: options.clock || BASE_CLOCK };
  const app = createApp({
    dbPath: path.join(dir, 'wx.db'),
    uploadsDir: path.join(dir, 'uploads'),
    now: () => state.clock,
    seedNowMs: BASE_CLOCK,
    demoSeed: false,
    frequencyCap: 0, // 旧用例验证计费边界；频控由本阶段新增专项用例覆盖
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
    body: { tag, mode: 'set', value, note: '联调准备兴趣' },
  });
  assert.equal(result.response.status, 200, result.text);
  return result.data;
}

async function signedMember(baseUrl, { code = 'dy', action, body = {} }) {
  const pathname = `/api/ad/members/${code}/${action}`;
  const rawBody = JSON.stringify(body);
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

test('精准投放：按有效兴趣分匹配、无兴趣兜底、未知用户与无效广告位不填充', async () => {
  const srv = await setup();
  try {
    const cookie = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, cookie, AD_UID.orange, '数码家电', 50);
    await setInterest(srv.baseUrl, cookie, AD_UID.camellia, '美妆个护', 80);

    const orange = await signedMember(srv.baseUrl, {
      action: 'serve',
      body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange, context: 'home-feed' },
    });
    assert.equal(orange.response.status, 200, orange.text);
    assert.equal(orange.data.filled, true);
    assert.equal(orange.data.adId, 1);
    assert.equal(orange.data.isFallback, false);
    assert.equal(orange.data.matchScore, 50);
    assert.equal(orange.data.title, '把世界调成静音，只留下好声音');
    assert.equal(orange.data.ctaLabel, '去看看');
    assert.equal(orange.data.slotCode, 'dy_feed_card');
    assert.ok(orange.data.requestId);
    assert.equal(orange.data.expiresAt, new Date(srv.state.clock + 120 * MINUTE).toISOString());

    const camellia = await signedMember(srv.baseUrl, {
      action: 'serve',
      body: { slotCode: 'dy_discover_card', adUid: AD_UID.camellia },
    });
    assert.equal(camellia.response.status, 200, camellia.text);
    assert.equal(camellia.data.filled, true);
    assert.equal(camellia.data.adId, 2);
    assert.equal(camellia.data.isFallback, false);
    assert.equal(camellia.data.matchScore, 80);

    const anonymous = await signedMember(srv.baseUrl, {
      action: 'serve',
      body: { slotCode: 'dy_home_banner', adUid: null },
    });
    assert.equal(anonymous.response.status, 200, anonymous.text);
    assert.equal(anonymous.data.filled, true);
    assert.equal(anonymous.data.isFallback, true);
    assert.equal(anonymous.data.matchScore, 0);
    assert.equal(anonymous.data.adId, 1, '兜底按 CPM + 10 × CPC 预估值取最高');

    const unknown = await signedMember(srv.baseUrl, {
      action: 'serve',
      body: { slotCode: 'dy_feed_card', adUid: 'u_000000000000000000000000' },
    });
    assert.equal(unknown.response.status, 200, unknown.text);
    assert.equal(unknown.data.filled, true);
    assert.equal(unknown.data.isFallback, true);
    assert.equal(unknown.data.matchScore, 0);

    const missingSlot = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'no_such_slot', adUid: AD_UID.orange } });
    assert.equal(missingSlot.response.status, 200);
    assert.deepEqual(
      { ok: missingSlot.data.ok, filled: missingSlot.data.filled, reason: missingSlot.data.reason },
      { ok: true, filled: false, reason: 'slot_not_found' },
    );
    assert.equal(missingSlot.data.requestId, undefined, '未匹配到广告位不下发可计费凭证');

    const requests = srv.db.prepare('SELECT id, slot_id, ad_id, ad_uid, logged_in, tags_snapshot_json, match_score, is_fallback FROM ad_requests ORDER BY rowid').all();
    assert.equal(requests.length, 4, '槽位不存在不写 ad_requests，其余三次填充 + 空广告位');
    // 上面实际是 4 次有效广告位请求（橙小友、山茶、匿名、未知）各写一条。
    assert.equal(requests[0].ad_id, 1);
    assert.deepEqual(JSON.parse(requests[0].tags_snapshot_json), { 数码家电: 50 });
    assert.equal(requests[1].ad_id, 2);
    assert.deepEqual(JSON.parse(requests[1].tags_snapshot_json), { 美妆个护: 80 });
    assert.equal(requests[2].logged_in, 0);
    assert.equal(requests[2].is_fallback, 1);
    assert.equal(requests[3].logged_in, 0);
    assert.equal(requests[3].is_fallback, 1);
  } finally {
    await srv.close();
  }
});

test('曝光与点击：幂等去重、CPM/CPC 扣费、平台费与媒体收入拆分、预算约束', async () => {
  const srv = await setup();
  try {
    const admin = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, admin, AD_UID.orange, '数码家电', 50);
    const served = await signedMember(srv.baseUrl, {
      action: 'serve',
      body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange },
    });
    const { requestId } = served.data;

    const mismatch = await signedMember(srv.baseUrl, { action: 'report', body: { requestId, type: 'impression', adUid: AD_UID.camellia } });
    assert.equal(mismatch.response.status, 403);
    assert.equal(mismatch.data.error, 'ad_uid_mismatch');

    const impression = await signedMember(srv.baseUrl, { action: 'report', body: { requestId, type: 'impression', adUid: AD_UID.orange } });
    assert.equal(impression.response.status, 200, impression.text);
    assert.deepEqual(
      { duplicate: impression.data.duplicate, billable: impression.data.billable, gross: impression.data.grossLi, fee: impression.data.feeLi, media: impression.data.mediaIncomeLi },
      { duplicate: false, billable: true, gross: 25, fee: 3, media: 22 },
    );
    const impressionAgain = await signedMember(srv.baseUrl, { action: 'report', body: { requestId, type: 'impression' } });
    assert.equal(impressionAgain.response.status, 200);
    assert.equal(impressionAgain.data.duplicate, true);
    assert.equal(impressionAgain.data.grossLi, undefined, '重复上报不回写金额、不二次扣费');

    srv.state.clock += 10 * MINUTE;
    const click = await signedMember(srv.baseUrl, { action: 'report', body: { requestId, type: 'click', adUid: AD_UID.orange } });
    assert.equal(click.response.status, 200, click.text);
    assert.equal(click.data.duplicate, false);
    assert.equal(click.data.billable, true);
    assert.equal(click.data.grossLi, 500);
    assert.equal(click.data.feeLi, 50);
    assert.equal(click.data.mediaIncomeLi, 450);
    const attributedUrl = new URL(click.data.redirectUrl);
    assert.equal(attributedUrl.origin, 'http://127.0.0.1:3000');
    assert.equal(attributedUrl.searchParams.get('product'), '1');
    assert.match(attributedUrl.searchParams.get('wx_click') || '', /^[A-Za-z0-9_-]{24,}$/);
    const clickAgain = await signedMember(srv.baseUrl, { action: 'report', body: { requestId, type: 'click', adUid: AD_UID.orange } });
    assert.equal(clickAgain.data.duplicate, true);
    assert.equal(clickAgain.data.redirectUrl, click.data.redirectUrl, '重复点击返回同一归因凭证');

    const ad = srv.db.prepare('SELECT spent_li, budget_li, status FROM ads WHERE id = 1').get();
    assert.deepEqual({ ...ad }, { spent_li: 525, budget_li: 500000, status: 'active' });
    const ledger = srv.db.prepare('SELECT type, gross_li, platform_fee_li, media_income_li, settlement_id FROM billing_ledger ORDER BY id').all();
    assert.equal(ledger.length, 2);
    assert.deepEqual({ ...ledger[0] }, { type: 'impression', gross_li: 25, platform_fee_li: 3, media_income_li: 22, settlement_id: null });
    assert.deepEqual({ ...ledger[1] }, { type: 'click', gross_li: 500, platform_fee_li: 50, media_income_li: 450, settlement_id: null });
    const events = srv.db.prepare('SELECT type, billable, unbillable_reason FROM ad_events ORDER BY id').all();
    assert.deepEqual(events.map((row) => ({ ...row })), [
      { type: 'impression', billable: 1, unbillable_reason: '' },
      { type: 'click', billable: 1, unbillable_reason: '' },
    ]);

    // 预算不足：新请求的曝光仍会被记录，但不扣费、不写账本、不改 spent。
    srv.db.prepare('UPDATE ads SET spent_li = budget_li - 10 WHERE id = 1').run();
    const low = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    assert.equal(low.data.adId, 1);
    const lowImp = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: low.data.requestId, type: 'impression' } });
    assert.equal(lowImp.response.status, 200, lowImp.text);
    assert.equal(lowImp.data.billable, false);
    assert.equal(lowImp.data.unbillableReason, 'insufficient_budget');
    assert.equal(lowImp.data.grossLi, undefined);
    assert.equal(Number(srv.db.prepare('SELECT spent_li FROM ads WHERE id = 1').get().spent_li), 499990);
    assert.equal(Number(srv.db.prepare('SELECT COUNT(*) AS total FROM billing_ledger').get().total), 2);

    // 预算刚好用尽：有效扣费后置为 exhausted。
    srv.db.prepare('UPDATE ads SET spent_li = budget_li - 25 WHERE id = 1').run();
    const last = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    const lastImp = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: last.data.requestId, type: 'impression' } });
    assert.equal(lastImp.data.billable, true);
    const exhausted = srv.db.prepare('SELECT spent_li, budget_li, status FROM ads WHERE id = 1').get();
    assert.deepEqual({ ...exhausted }, { spent_li: 500000, budget_li: 500000, status: 'exhausted' });
    const afterExhausted = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    assert.equal(afterExhausted.data.filled, true);
    assert.equal(afterExhausted.data.adId, 2, '橙淘当前只有广告 2 仍可投，即使不是最相关也应兜底');
    assert.equal(afterExhausted.data.isFallback, true);
  } finally {
    await srv.close();
  }
});

test('事件时效：曝光超过 30 分钟不计费，点击超过请求有效期记过期事件但仍返回落地页', async () => {
  const srv = await setup();
  try {
    const first = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card' } });
    srv.state.clock += 31 * MINUTE;
    const lateImpression = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: first.data.requestId, type: 'impression' } });
    assert.deepEqual({ ok: lateImpression.data.ok, reason: lateImpression.data.reason }, { ok: false, reason: 'expired' });
    assert.equal(Number(srv.db.prepare('SELECT COUNT(*) AS total FROM ad_events').get().total), 0);
    assert.equal(Number(srv.db.prepare('SELECT COUNT(*) AS total FROM billing_ledger').get().total), 0);

    // 31 分钟仍在 120 分钟请求有效期内，点击可计费。
    const withinClick = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: first.data.requestId, type: 'click' } });
    assert.equal(withinClick.data.billable, true);
    assert.ok(withinClick.data.redirectUrl);

    const second = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card' } });
    srv.state.clock += 121 * MINUTE;
    const lateClick = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: second.data.requestId, type: 'click' } });
    assert.equal(lateClick.response.status, 200, lateClick.text);
    assert.equal(lateClick.data.billable, false);
    assert.equal(lateClick.data.unbillableReason, 'expired');
    assert.ok(lateClick.data.redirectUrl, '过期点击仍应可跳转');
    const lateClickAgain = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: second.data.requestId, type: 'click' } });
    assert.equal(lateClickAgain.data.duplicate, true);
    assert.equal(lateClickAgain.data.billable, false);
    const events = srv.db.prepare('SELECT request_id, type, billable, unbillable_reason FROM ad_events ORDER BY id').all();
    assert.equal(events.length, 2);
    assert.equal(events[0].billable, 1);
    assert.equal(events[1].billable, 0);
    assert.equal(events[1].unbillable_reason, 'expired');
  } finally {
    await srv.close();
  }
});

test('广告状态变化：已下架/暂停后上报记 ad_unavailable，不扣费；点击仍返落地页', async () => {
  const srv = await setup();
  try {
    const admin = await loginAdmin(srv.baseUrl);
    await setInterest(srv.baseUrl, admin, AD_UID.orange, '数码家电', 50);
    const served = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    assert.equal(served.data.filled, true);
    const takenDown = await api(srv.baseUrl, '/api/ad/admin/ads/1/take-down', { method: 'POST', cookie: admin, body: { reason: '内容巡检下架' } });
    assert.equal(takenDown.response.status, 200, takenDown.text);
    const imp = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: served.data.requestId, type: 'impression' } });
    assert.equal(imp.data.billable, false);
    assert.equal(imp.data.unbillableReason, 'ad_unavailable');
    const click = await signedMember(srv.baseUrl, { action: 'report', body: { requestId: served.data.requestId, type: 'click' } });
    assert.equal(click.data.billable, false);
    assert.equal(click.data.unbillableReason, 'ad_unavailable');
    assert.ok(click.data.redirectUrl);
    assert.equal(Number(srv.db.prepare('SELECT spent_li FROM ads WHERE id = 1').get().spent_li), 0);
    assert.equal(Number(srv.db.prepare('SELECT COUNT(*) AS total FROM billing_ledger').get().total), 0);
    const after = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    assert.equal(after.data.adId, 2, '已下架广告不再进入候选，剩余可投广告兜底');
    assert.equal(after.data.isFallback, true);
  } finally {
    await srv.close();
  }
});

test('统计、媒体账本与管理员结算：区间上界不含、流水不可重复入账、确认后余额归零', async () => {
  const srv = await setup();
  try {
    let admin = await loginAdmin(srv.baseUrl);
    let advertiser = await loginDemo(srv.baseUrl, '阿泽');
    let publisher = await loginDemo(srv.baseUrl, '映刻运营');
    await setInterest(srv.baseUrl, admin, AD_UID.orange, '数码家电', 50);
    await setInterest(srv.baseUrl, admin, AD_UID.camellia, '美妆个护', 80);

    // t0：广告 1 的一次曝光 + 一次点击。
    const t0 = srv.state.clock;
    const first = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_feed_card', adUid: AD_UID.orange } });
    await signedMember(srv.baseUrl, { action: 'report', body: { requestId: first.data.requestId, type: 'impression' } });
    await signedMember(srv.baseUrl, { action: 'report', body: { requestId: first.data.requestId, type: 'click' } });

    // t1：广告 2 的一次曝光，恰好落在首张结算单的右边界上，不应被计入 [t0, t1)。
    const t1 = t0 + 24 * HOUR;
    srv.state.clock = t1;
    // 会话有效期远短于 24 小时，跨日后各角色重新登录。
    admin = await loginAdmin(srv.baseUrl);
    advertiser = await loginDemo(srv.baseUrl, '阿泽');
    publisher = await loginDemo(srv.baseUrl, '映刻运营');
    const second = await signedMember(srv.baseUrl, { action: 'serve', body: { slotCode: 'dy_discover_card', adUid: AD_UID.camellia } });
    assert.equal(second.data.adId, 2);
    await signedMember(srv.baseUrl, { action: 'report', body: { requestId: second.data.requestId, type: 'impression' } });

    const advStats = await api(srv.baseUrl, '/api/ad/advertiser/stats?range=7d', { cookie: advertiser.cookie });
    assert.equal(advStats.response.status, 200, advStats.text);
    assert.equal(advStats.data.stats.impressions, 1);
    assert.equal(advStats.data.stats.clicks, 1);
    assert.equal(advStats.data.stats.ctr, 100);
    assert.equal(advStats.data.stats.costLi, 525);
    assert.equal(advStats.data.stats.averageCpmLi, 525000);
    assert.equal(advStats.data.stats.averageCpcLi, 525);
    assert.equal(advStats.data.stats.totalSpentLi, 525);
    assert.equal(advStats.data.topAds[0].adId, 1);
    assert.equal(advStats.data.topAds[0].costLi, 525);
    assert.ok(advStats.data.series.length >= 2);
    const adStats = await api(srv.baseUrl, '/api/ad/advertiser/ads/1/stats?range=7d', { cookie: advertiser.cookie });
    assert.equal(adStats.response.status, 200, adStats.text);
    assert.equal(adStats.data.stats.costLi, 525);
    assert.equal(adStats.data.stats.budgetLi, 500000);
    const otherAd = await api(srv.baseUrl, '/api/ad/advertiser/ads/2/stats?range=7d', { cookie: advertiser.cookie });
    assert.equal(otherAd.response.status, 404, '阿泽不能查看其他店铺的广告统计');

    const advLedger = await api(srv.baseUrl, '/api/ad/advertiser/ledger?range=7d', { cookie: advertiser.cookie });
    assert.equal(advLedger.response.status, 200, advLedger.text);
    assert.equal(advLedger.data.totals.count, 2);
    assert.deepEqual(advLedger.data.totals, { count: 2, grossLi: 525, platformFeeLi: 53, mediaIncomeLi: 472 });
    assert.equal(advLedger.data.ledger.every((row) => row.memberCode === 'dy' && row.advertiserName === '阿泽数码铺'), true);

    const pubStats = await api(srv.baseUrl, '/api/ad/publisher/stats?range=7d', { cookie: publisher.cookie });
    assert.equal(pubStats.response.status, 200, pubStats.text);
    assert.equal(pubStats.data.stats.requests, 2);
    assert.equal(pubStats.data.stats.filledRequests, 2);
    assert.equal(pubStats.data.stats.impressions, 2);
    assert.equal(pubStats.data.stats.clicks, 1);
    assert.equal(pubStats.data.stats.grossLi, 547);
    assert.equal(pubStats.data.stats.platformFeeLi, 55);
    assert.equal(pubStats.data.stats.mediaIncomeLi, 492);
    assert.equal(pubStats.data.stats.settledIncomeLi, 0);
    assert.equal(pubStats.data.stats.unsettledIncomeLi, 492);
    const feedSlot = pubStats.data.slots.find((slot) => slot.code === 'dy_feed_card');
    assert.equal(feedSlot.requests, 1);
    assert.equal(feedSlot.impressions, 1);
    assert.equal(feedSlot.clicks, 1);
    assert.equal(feedSlot.incomeLi, 472);
    const pubLedger = await api(srv.baseUrl, '/api/ad/publisher/ledger?range=7d', { cookie: publisher.cookie });
    assert.equal(pubLedger.data.totals.count, 3);
    assert.equal(pubLedger.data.totals.mediaIncomeLi, 492);
    const filteredSlot = await api(srv.baseUrl, `/api/ad/publisher/ledger?slotId=${feedSlot.slotId}&range=7d`, { cookie: publisher.cookie });
    assert.equal(filteredSlot.data.totals.count, 2);

    const overviewBefore = await api(srv.baseUrl, '/api/ad/admin/overview', { cookie: admin });
    assert.equal(overviewBefore.response.status, 200, overviewBefore.text);
    assert.equal(overviewBefore.data.requests.total, 2);
    assert.equal(overviewBefore.data.requests.filled, 2);
    assert.equal(overviewBefore.data.events.impressions, 2);
    assert.equal(overviewBefore.data.events.clicks, 1);
    assert.equal(overviewBefore.data.finance.grossLi, 547);
    assert.equal(overviewBefore.data.finance.platformFeeLi, 55);
    assert.equal(overviewBefore.data.finance.mediaIncomeLi, 492);
    assert.equal(overviewBefore.data.finance.unsettledLi, 492);
    assert.equal(overviewBefore.data.finance.feeBps, 1000);

    // 管理员为映刻创建 t0~t1 周期结算单：只纳入 t0 的两条流水（曝光 25 + 点击 500）。
    const created = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST',
      cookie: admin,
      body: { memberCode: 'dy', from: new Date(t0).toISOString(), to: new Date(t1).toISOString() },
    });
    assert.equal(created.response.status, 201, created.text);
    assert.equal(created.data.ledgerCount, 2);
    assert.equal(created.data.settlement.memberCode, 'dy');
    assert.equal(created.data.settlement.memberName, '映刻');
    assert.equal(created.data.settlement.periodStart, new Date(t0).toISOString());
    assert.equal(created.data.settlement.periodEnd, new Date(t1).toISOString());
    assert.equal(created.data.settlement.impressions, 1);
    assert.equal(created.data.settlement.clicks, 1);
    assert.equal(created.data.settlement.grossLi, 525);
    assert.equal(created.data.settlement.feeLi, 53);
    assert.equal(created.data.settlement.netLi, 472);
    assert.equal(created.data.settlement.status, 'pending');
    assert.equal(created.data.settlement.createdByName, '平台管理员');
    const settlementId = created.data.settlement.id;

    const again = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST', cookie: admin, body: { memberCode: 'dy', from: new Date(t0).toISOString(), to: new Date(t1).toISOString() },
    });
    assert.equal(again.response.status, 409);
    assert.equal(again.data.error, 'no_unsettled_ledger');

    const pubPending = await api(srv.baseUrl, '/api/ad/publisher/settlements', { cookie: publisher.cookie });
    assert.equal(pubPending.data.settlements.length, 1);
    assert.deepEqual(pubPending.data.summary, { pendingNetLi: 472, settledNetLi: 0 });
    const pubStatsPending = await api(srv.baseUrl, '/api/ad/publisher/stats?range=7d', { cookie: publisher.cookie });
    assert.equal(pubStatsPending.data.stats.mediaIncomeLi, 492);
    assert.equal(pubStatsPending.data.stats.settledIncomeLi, 0);
    assert.equal(pubStatsPending.data.stats.unsettledIncomeLi, 492, '已入账但未确认的结算仍属于未结收益');
    const assigned = await api(srv.baseUrl, `/api/ad/admin/ledger?settlementId=${settlementId}`, { cookie: admin });
    assert.equal(assigned.data.totals.count, 2);
    assert.equal(assigned.data.ledger.every((row) => row.settlementId === settlementId && row.settlementStatus === 'pending'), true);

    const settled = await api(srv.baseUrl, `/api/ad/admin/settlements/${settlementId}/settle`, { method: 'POST', cookie: admin });
    assert.equal(settled.response.status, 200, settled.text);
    assert.equal(settled.data.settlement.status, 'settled');
    assert.equal(settled.data.settlement.settledByName, '平台管理员');
    assert.ok(settled.data.settlement.settledAt);
    const settleAgain = await api(srv.baseUrl, `/api/ad/admin/settlements/${settlementId}/settle`, { method: 'POST', cookie: admin });
    assert.equal(settleAgain.response.status, 409);
    assert.equal(settleAgain.data.error, 'settlement_already_settled');
    const pubSettled = await api(srv.baseUrl, '/api/ad/publisher/stats?range=7d', { cookie: publisher.cookie });
    assert.equal(pubSettled.data.stats.settledIncomeLi, 472);
    assert.equal(pubSettled.data.stats.unsettledIncomeLi, 20);
    const pubSettlements = await api(srv.baseUrl, '/api/ad/publisher/settlements', { cookie: publisher.cookie });
    assert.deepEqual(pubSettlements.data.summary, { pendingNetLi: 0, settledNetLi: 472 });
    const adminSettlements = await api(srv.baseUrl, '/api/ad/admin/settlements?member=dy&status=settled', { cookie: admin });
    assert.equal(adminSettlements.data.settlements.length, 1);
    assert.deepEqual(adminSettlements.data.summary, { total: 1, pendingNetLi: 0, settledNetLi: 472 });

    // t2：结算 t1 之后剩余的一条 20 分流水，全部结清后媒体未结收益归零。
    const t2 = t1 + HOUR;
    srv.state.clock = t2;
    const secondCreated = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST', cookie: admin, body: { memberId: 2, from: new Date(t1).toISOString(), to: new Date(t2).toISOString() },
    });
    assert.equal(secondCreated.response.status, 201, secondCreated.text);
    assert.equal(secondCreated.data.settlement.impressions, 1);
    assert.equal(secondCreated.data.settlement.clicks, 0);
    assert.equal(secondCreated.data.settlement.netLi, 20);
    const secondSettled = await api(srv.baseUrl, `/api/ad/admin/settlements/${secondCreated.data.settlement.id}/settle`, { method: 'POST', cookie: admin });
    assert.equal(secondSettled.data.settlement.status, 'settled');

    const pubFinal = await api(srv.baseUrl, '/api/ad/publisher/stats?range=7d', { cookie: publisher.cookie });
    assert.equal(pubFinal.data.stats.settledIncomeLi, 492);
    assert.equal(pubFinal.data.stats.unsettledIncomeLi, 0);
    const overviewAfter = await api(srv.baseUrl, '/api/ad/admin/overview', { cookie: admin });
    assert.equal(overviewAfter.data.finance.settledLi, 492);
    assert.equal(overviewAfter.data.finance.pendingSettlementLi, 0);
    assert.equal(overviewAfter.data.finance.unsettledLi, 0);
    assert.equal(overviewAfter.data.counts.settlements, 2);
    assert.equal(overviewAfter.data.counts.pendingSettlements, 0);

    // 全局账本不变量：∑流水 = ∑扣费；平台费 + 媒体收入 = 总流水；∑结算净额 = 已入结算的流水净额。
    const invariant = srv.db.prepare(
      `SELECT
         (SELECT COALESCE(SUM(gross_li), 0) FROM billing_ledger) AS ledger_gross,
         (SELECT COALESCE(SUM(gross_li), 0) FROM billing_ledger) AS spent_total,
         (SELECT COALESCE(SUM(platform_fee_li), 0) FROM billing_ledger) AS fee,
         (SELECT COALESCE(SUM(media_income_li), 0) FROM billing_ledger) AS media,
         (SELECT COALESCE(SUM(net_li), 0) FROM settlements) AS settled_net,
         (SELECT COALESCE(SUM(spent_li), 0) FROM ads) AS ads_spent`,
    ).get();
    assert.equal(invariant.ledger_gross, 547);
    assert.equal(invariant.ledger_gross, invariant.ads_spent);
    assert.equal(invariant.fee + invariant.media, invariant.ledger_gross);
    assert.equal(invariant.settled_net, invariant.media);
    assert.equal(Number(srv.db.prepare('SELECT COUNT(*) AS total FROM billing_ledger WHERE settlement_id IS NULL').get().total), 0);
  } finally {
    await srv.close();
  }
});

test('投放与结算权限、参数校验：角色隔离、非法周期、超额分页与未结算说明', async () => {
  const srv = await setup();
  try {
    const admin = await loginAdmin(srv.baseUrl);
    const advertiser = await loginDemo(srv.baseUrl, '阿泽');
    const publisher = await loginDemo(srv.baseUrl, '映刻运营');
    for (const [pathname, cookie] of [
      ['/api/ad/admin/overview', advertiser.cookie],
      ['/api/ad/admin/ledger', publisher.cookie],
      ['/api/ad/admin/settlements', advertiser.cookie],
      ['/api/ad/advertiser/stats', publisher.cookie],
      ['/api/ad/publisher/stats', advertiser.cookie],
      ['/api/ad/publisher/ledger', advertiser.cookie],
      ['/api/ad/publisher/settlements', advertiser.cookie],
    ]) {
      const denied = await api(srv.baseUrl, pathname, { cookie });
      assert.equal(denied.response.status, 403, pathname);
    }
    const anon = await api(srv.baseUrl, '/api/ad/admin/overview');
    assert.equal(anon.response.status, 401);

    const futureEnd = new Date(srv.state.clock + HOUR).toISOString();
    const future = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST', cookie: admin, body: { memberCode: 'dy', from: new Date(srv.state.clock - HOUR).toISOString(), to: futureEnd },
    });
    assert.equal(future.response.status, 400);
    assert.equal(future.data.error, 'period_not_ended');
    const reversed = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST', cookie: admin, body: { memberCode: 'dy', from: futureEnd, to: new Date(srv.state.clock - HOUR).toISOString() },
    });
    assert.equal(reversed.response.status, 400);
    assert.equal(reversed.data.error, 'invalid_period');
    const nonMedia = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST', cookie: admin, body: { memberCode: 'tb', from: new Date(srv.state.clock - HOUR).toISOString(), to: new Date(srv.state.clock).toISOString() },
    });
    assert.equal(nonMedia.response.status, 404);
    assert.equal(nonMedia.data.error, 'media_member_not_found');
    const empty = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST', cookie: admin, body: { memberCode: 'dy', from: new Date(srv.state.clock - HOUR).toISOString(), to: new Date(srv.state.clock).toISOString() },
    });
    assert.equal(empty.response.status, 409);
    assert.equal(empty.data.error, 'no_unsettled_ledger');
    const missing = await api(srv.baseUrl, '/api/ad/admin/settlements/999/settle', { method: 'POST', cookie: admin });
    assert.equal(missing.response.status, 404);
    assert.equal(missing.data.error, 'settlement_not_found');
    const publisherCreate = await api(srv.baseUrl, '/api/ad/admin/settlements', {
      method: 'POST', cookie: publisher.cookie, body: { memberCode: 'dy' },
    });
    assert.equal(publisherCreate.response.status, 403);

    const badRange = await api(srv.baseUrl, '/api/ad/advertiser/stats?range=999d', { cookie: advertiser.cookie });
    assert.equal(badRange.response.status, 400);
    assert.equal(badRange.data.error, 'invalid_request');
    const badDate = await api(srv.baseUrl, '/api/ad/publisher/ledger?from=not-a-date', { cookie: publisher.cookie });
    assert.equal(badDate.response.status, 400);
    const missingSlot = await api(srv.baseUrl, '/api/ad/publisher/ledger?slotId=999', { cookie: publisher.cookie });
    assert.equal(missingSlot.response.status, 404);
    assert.equal(missingSlot.data.error, 'slot_not_found');
    const invalidSettlementStatus = await api(srv.baseUrl, '/api/ad/admin/settlements?status=bogus', { cookie: admin });
    assert.equal(invalidSettlementStatus.response.status, 400);
    const invalidMember = await api(srv.baseUrl, '/api/ad/members/tb/serve', { method: 'POST' });
    assert.ok([401, 404].includes(invalidMember.response.status));
    const nonObject = await signedMember(srv.baseUrl, { action: 'serve', body: [] });
    assert.equal(nonObject.response.status, 400);
    assert.equal(nonObject.data.error, 'invalid_request');
  } finally {
    await srv.close();
  }
});
