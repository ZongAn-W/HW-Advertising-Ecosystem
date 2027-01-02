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

const TB_SECRET = 'tb-member-dev-secret-2026';
const TB_ORANGE_AD_UID = deriveAdUid('mock_unionid_orange_001', DEFAULT_AD_UID_SECRET);

function closeTo(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message || '数值'}偏差过大：实际 ${actual}，预期 ${expected}±${tolerance}`);
}

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-analytics-test-'));
  const app = createApp({
    dbPath: path.join(dir, 'wx.db'),
    uploadsDir: path.join(dir, 'uploads'),
    holdoutPercent: 10, // 与 server.js 默认生产配置一致；种子实验也使用 10% 灰度
  });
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

async function api(baseUrl, pathname, { method = 'GET', body, rawBody, cookie, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (cookie) finalHeaders.Cookie = cookie;
  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
    finalHeaders['Content-Type'] = 'application/json';
  } else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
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
  return cookieFrom(result.response);
}

async function sendTbEvents(baseUrl, events) {
  const pathname = '/api/ad/members/tb/events';
  const rawBody = JSON.stringify({ events });
  const timestamp = String(Date.now());
  const requestId = crypto.randomBytes(8).toString('hex');
  const canonical = [
    'POST',
    pathname,
    timestamp,
    requestId,
    crypto.createHash('sha256').update(Buffer.from(rawBody, 'utf8')).digest('hex'),
  ].join('\n');
  return api(baseUrl, pathname, {
    method: 'POST',
    rawBody,
    headers: {
      'X-WX-Key': 'tb',
      'X-WX-Timestamp': timestamp,
      'X-WX-Request-Id': requestId,
      'X-WX-Signature': hmacSha256Hex(TB_SECRET, canonical),
    },
  });
}

test('增长数据中台：权限、全链路汇总守恒、人群洞察与实时行为口径', async (t) => {
  const srv = await setup();
  try {
    /* ---------- 权限与参数边界 ---------- */
    await t.test('未登录 401、普通用户 403、非法区间 400，管理员只读且重复查询不产生写放大', async () => {
      const denied = await api(srv.baseUrl, '/api/ad/admin/analytics?range=14d');
      assert.equal(denied.response.status, 401);
      assert.equal(denied.data.ok, false);

      const userCookie = await loginDemo(srv.baseUrl, '阿泽');
      const forbidden = await api(srv.baseUrl, '/api/ad/admin/analytics?range=14d', { cookie: userCookie });
      assert.equal(forbidden.response.status, 403);

      const cookie = await loginAdmin(srv.baseUrl);
      const invalid = await api(srv.baseUrl, '/api/ad/admin/analytics?range=0d', { cookie });
      assert.equal(invalid.response.status, 400);
      assert.equal(invalid.data.error, 'invalid_request');

      const counts = () => Object.fromEntries(['ad_requests', 'ad_events', 'billing_ledger', 'conversion_events', 'behavior_events', 'settlements']
        .map((table) => [table, srv.app.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c]));
      const before = counts();
      const first = await api(srv.baseUrl, '/api/ad/admin/analytics?range=14d', { cookie });
      const second = await api(srv.baseUrl, '/api/ad/admin/analytics?range=30d', { cookie });
      assert.equal(first.response.status, 200, first.text);
      assert.equal(second.response.status, 200, second.text);
      assert.deepEqual(counts(), before, '分析接口只读，不得新增广告事件或账本');
      assert.equal(first.data.ok, true);
      assert.ok(!Number.isNaN(Date.parse(first.data.generatedAt)));
    });

    /* ---------- 经营总览、日序列、漏斗 ---------- */
    let analytics;
    await t.test('14 日经营总览：真实种子含六类消耗与归因成交，日序列/漏斗与汇总逐项守恒', async () => {
      const cookie = await loginAdmin(srv.baseUrl);
      const result = await api(srv.baseUrl, '/api/ad/admin/analytics?range=14d', { cookie });
      assert.equal(result.response.status, 200, result.text);
      analytics = result.data;
      const { stats: s, daily, funnel } = analytics;

      assert.equal(analytics.range.range, '14d');
      assert.equal(analytics.range.days, 14);
      assert.equal(daily.length, 14);
      assert.ok(s.requests > 5000, `期望真实多日请求量，实际 ${s.requests}`);
      assert.ok(s.filledRequests <= s.requests);
      assert.ok(s.impressions <= s.filledRequests);
      assert.ok(s.clicks <= s.impressions);
      assert.ok(s.conversions > 0 && s.conversions <= s.clicks);
      assert.ok(s.costLi > 0 && s.attributedRevenueLi > 0);
      assert.ok(analytics.byCategory.length === 6, '应覆盖六个商品品类');
      for (const key of ['platformFeeLi', 'mediaIncomeLi', 'attributedOrderPaidLi', 'reachedUsers']) {
        assert.ok(Number.isFinite(s[key]), `stats.${key} 应为数值`);
      }
      assert.equal(s.platformFeeLi + s.mediaIncomeLi, s.costLi, '广告主扣费 = 平台服务费 + 媒体分成');
      assert.equal(s.attributedOrderPaidLi <= s.attributedRevenueLi, true);

      for (const key of ['requests', 'filledRequests', 'impressions', 'clicks', 'costLi', 'platformFeeLi', 'mediaIncomeLi', 'conversions', 'attributedRevenueLi', 'attributedOrderPaidLi']) {
        assert.equal(daily.reduce((sum, point) => sum + point[key], 0), s[key], `每日 ${key} 求和应等于总览`);
      }
      assert.deepEqual(daily.map((point) => point.date), [...daily.map((point) => point.date)].sort());
      for (const point of daily) {
        assert.ok(point.filledRequests <= point.requests && point.impressions <= point.filledRequests);
        assert.equal(point.platformFeeLi + point.mediaIncomeLi, point.costLi);
        closeTo(point.fillRate, point.requests ? point.filledRequests / point.requests * 100 : 0, 0.01);
        closeTo(point.ctr, point.impressions ? point.clicks / point.impressions * 100 : 0, 0.01);
        closeTo(point.cvr, point.clicks ? point.conversions / point.clicks * 100 : 0, 0.01);
        closeTo(point.roas, point.costLi ? point.attributedRevenueLi / point.costLi : 0, 0.01);
      }
      assert.equal(funnel.length, 5);
      assert.equal(funnel[0].count, s.requests);
      assert.equal(funnel[1].count, s.filledRequests);
      assert.equal(funnel[2].count, s.impressions);
      assert.equal(funnel[3].count, s.clicks);
      assert.equal(funnel[4].count, s.conversions);
      for (let index = 1; index < funnel.length; index += 1) {
        assert.ok(funnel[index].count <= funnel[index - 1].count, '漏斗逐级不得放大');
      }
      closeTo(s.fillRate, s.filledRequests / s.requests * 100, 0.01);
      closeTo(s.ctr, s.clicks / s.impressions * 100, 0.01);
      closeTo(s.cvr, s.conversions / s.clicks * 100, 0.01);
      closeTo(s.roas, s.attributedRevenueLi / s.costLi, 0.01);
      closeTo(s.cpaLi, s.costLi / s.conversions, 1);
      closeTo(s.aovLi, s.attributedRevenueLi / s.conversions, 1);
      closeTo(s.rpmLi, s.attributedRevenueLi / s.impressions * 1000, 1, 'RPM 按每千次有效曝光归因成交额计算');
      closeTo(s.averageCpmLi, s.costLi / s.impressions * 1000, 1);
      closeTo(s.averageCpcLi, s.costLi / s.clicks, 1);
    });

    await t.test('品类、六个广告主、广告排行与推荐：金额从账本/归因聚合，推荐有证据且不伪造实验显著性', async () => {
      const { stats: s, byCategory, advertisers, adsRanking, recommendations, decisions, experiments } = analytics;
      assert.equal(byCategory.length, 6);
      assert.equal(advertisers.length, 6);
      assert.ok(adsRanking.length >= 12);

      for (const group of [byCategory, advertisers, adsRanking]) {
        if (group === byCategory) assert.equal(group.reduce((sum, row) => sum + row.costLi, 0), s.costLi);
        if (group === advertisers) assert.equal(group.reduce((sum, row) => sum + row.costLi, 0), s.costLi);
        if (group === adsRanking) assert.equal(group.reduce((sum, row) => sum + row.costLi, 0), s.costLi);
        assert.equal(group.reduce((sum, row) => sum + row.attributedRevenueLi, 0), s.attributedRevenueLi);
        assert.equal(group.reduce((sum, row) => sum + row.conversions, 0), s.conversions);
      }
      for (const row of byCategory) {
        assert.ok(row.costLi > 0, `${row.tag} 应有真实消耗`);
        assert.ok(row.attributedRevenueLi > 0 || row.conversions === 0);
      }
      for (const row of advertisers) {
        assert.ok(row.costLi > 0, `${row.shopName} 应有真实消耗`);
        closeTo(row.roas, row.attributedRevenueLi / row.costLi, 0.01);
      }
      for (const row of adsRanking) {
        assert.ok(['active', 'paused', 'ended', 'exhausted', 'rejected', 'pending_review', 'taken_down', 'draft'].includes(row.status));
        assert.ok(row.title && row.shopName && row.costLi > 0);
      }
      assert.ok(adsRanking.some((row) => row.status === 'paused' || row.status === 'ended' || row.status === 'exhausted'));
      assert.ok(adsRanking.some((row) => row.status === 'active'));

      assert.equal(recommendations.length, 5);
      assert.equal(new Set(recommendations.map((item) => item.id)).size, 5);
      for (const rec of recommendations) {
        for (const key of ['id', 'priority', 'title', 'evidence', 'action', 'metric']) assert.ok(rec[key], `推荐缺少 ${key}`);
      }
      assert.ok(recommendations.some((item) => /ROAS/.test(item.evidence)));
      assert.equal(decisions.reasons.targeted + decisions.reasons.fallback_no_interest + decisions.reasons.control_holdout + decisions.reasons.no_eligible_ad, s.requests);
      assert.equal(experiments.groups.length, 3);
      assert.equal(experiments.groups.reduce((sum, group) => sum + group.requests, 0), s.requests);
      assert.equal(experiments.groups.reduce((sum, group) => sum + group.impressions, 0), s.impressions);
      for (const group of experiments.groups) {
        closeTo(group.fillRate, group.filledRequests / group.requests * 100, 0.01);
        closeTo(group.ctr, group.clicks / group.impressions * 100, 0.01);
      }
      const control = experiments.groups.find((group) => group.group === 'control');
      const treatment = experiments.groups.find((group) => group.group === 'treatment');
      assert.ok(control && treatment);
      if (control.conversions === 0 || control.impressions === 0) {
        assert.equal(experiments.lift.conversionRatePercent, null, '对照无转化时不得伪造显著性');
      }
      assert.equal(experiments.config.holdoutPercent, 10);
    });

    /* ---------- 人群、相似、留存 ---------- */
    await t.test('人群资产：31 个身份、25 位可画像、六类分群；相似扩展不含种子且可解释', async () => {
      const { audience, lookalike } = analytics;
      assert.equal(audience.totalUsers, 31);
      assert.equal(audience.profiledUsers, 25);
      assert.equal(audience.emptyProfiles, 6, '原始演示用户无画像，保持初始空档案');
      closeTo(audience.coveragePercent, 25 / 31 * 100, 0.01);
      assert.equal(audience.segments.length, 6);
      assert.equal(audience.segments.reduce((sum, segment) => sum + segment.users, 0), 25);
      // 分群只看已登录用户；少量匿名/游客归因成交可存在，因此分群合计不得超过全站。
      assert.ok(audience.segments.reduce((sum, segment) => sum + segment.conversions, 0) <= analytics.stats.conversions);
      assert.ok(audience.segments.reduce((sum, segment) => sum + segment.attributedRevenueLi, 0) <= analytics.stats.attributedRevenueLi);
      for (const segment of audience.segments) {
        assert.ok(segment.users >= 1 && segment.members.length === segment.users);
        assert.ok(segment.costLi > 0);
        assert.ok(segment.averageTopScore > 0);
        for (const member of segment.members) {
          assert.ok(member.adUid && member.nickname && member.topScore > 0);
        }
      }

      assert.equal(lookalike.method, 'interest_affinity');
      assert.ok(lookalike.title && lookalike.explanation.includes('有效兴趣分'));
      assert.equal(lookalike.byCategory.length, 6);
      const segmentByTag = new Map(audience.segments.map((segment) => [segment.tag, segment]));
      for (const item of lookalike.byCategory) {
        const segment = segmentByTag.get(item.category);
        assert.ok(segment, `应有 ${item.category} 对应主兴趣分群`);
        assert.equal(item.seedUsers, segment.users);
        assert.equal(item.candidates.length, item.expandedCount);
        assert.ok(item.expandedCount >= 1 && item.expandedCount <= 3);
        const seedIds = new Set(segment.members.map((member) => member.adUid));
        let lastSimilarity = Infinity;
        for (const candidate of item.candidates) {
          assert.ok(!seedIds.has(candidate.adUid), '种子用户不得被当作扩展候选');
          assert.ok(candidate.similarityPercent > 0 && candidate.similarityPercent <= 100);
          assert.ok(candidate.similarityPercent <= lastSimilarity, '扩展候选应按相似度降序');
          lastSimilarity = candidate.similarityPercent;
          assert.ok(candidate.reason.includes(item.category) && candidate.reason.includes('有效兴趣占比'));
        }
      }
    });

    await t.test('行为活跃：按匿名用户+自然日去重，D1/D3/D7 队列与均值满足分母约束', async () => {
      const { retention, stats: s } = analytics;
      assert.equal(retention.metric, 'behavior_active_users');
      assert.deepEqual([...retention.offsets], [1, 3, 7]);
      assert.equal(retention.cohorts.length, 14);
      for (const cohort of retention.cohorts) {
        assert.match(cohort.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(cohort.activeUsers >= 0);
        for (const metric of ['d1', 'd3', 'd7']) {
          const offset = metric.slice(1);
          const eligible = cohort[`eligible${metric.toUpperCase()}`];
          const retained = cohort[metric];
          const rate = cohort[`${metric}Rate`];
          if (!eligible) {
            assert.ok(retained === null || retained === undefined, '未到达观察日不得给出留存数');
            continue;
          }
          assert.ok(retained >= 0 && retained <= cohort.activeUsers);
          closeTo(rate, retained / cohort.activeUsers * 100, 0.01);
        }
      }
      for (const metric of ['d1', 'd3', 'd7']) {
        const average = retention.averages[metric];
        assert.ok(average.eligibleUsers >= average.retainedUsers && average.eligibleUsers > 0);
        assert.ok(average.eligibleCohorts > 0);
        closeTo(average.rate, average.retainedUsers / average.eligibleUsers * 100, 0.01);
      }
      assert.equal(s.reachedUsers <= analytics.audience.totalUsers, true);
    });

    /* ---------- 时间窗口与实时增量 ---------- */
    await t.test('时间窗口：30 日包含 14 日；实时行为/归因变化立即进入分析且不破坏汇总', async () => {
      const cookie = await loginAdmin(srv.baseUrl);
      const fourteen = analytics;
      const thirty = (await api(srv.baseUrl, '/api/ad/admin/analytics?range=30d', { cookie })).data;
      assert.equal(thirty.range.days, 30);
      assert.ok(thirty.stats.requests >= fourteen.stats.requests);
      assert.ok(thirty.stats.costLi >= fourteen.stats.costLi);

      // 已登录的原始空档案用户产生一笔新的真实浏览行为：档案与当日留存 cohort 立即更新。
      const before = (await api(srv.baseUrl, '/api/ad/admin/analytics?range=14d', { cookie })).data;
      const reported = await sendTbEvents(srv.baseUrl, [{
        eventId: `analytics-test-${Date.now()}`,
        adUid: TB_ORANGE_AD_UID,
        type: 'view',
        productId: 1,
        category: '数码家电',
        occurredAt: new Date().toISOString(),
      }]);
      assert.equal(reported.response.status, 200, reported.text);
      assert.equal(reported.data.ok, true);
      assert.equal(reported.data.accepted, 1, reported.text);
      const afterBehavior = (await api(srv.baseUrl, '/api/ad/admin/analytics?range=14d', { cookie })).data;
      assert.equal(afterBehavior.audience.profiledUsers, before.audience.profiledUsers + 1);
      assert.ok(afterBehavior.audience.segments.some((segment) => segment.members.some((member) => member.nickname === '橙小友')));
      const lastCohort = afterBehavior.retention.cohorts.at(-1);
      const beforeLastCohort = before.retention.cohorts.at(-1);
      assert.equal(lastCohort.activeUsers, beforeLastCohort.activeUsers + 1);

      // CSP 仍锁定为同源脚本/连接，分析依赖既有广告事件与账本，不放开第三方脚本。
      const page = await api(srv.baseUrl, '/ad');
      assert.equal(page.response.status, 200);
      assert.match(page.response.headers.get('content-security-policy') || '', /connect-src 'self'/);
      assert.equal(thirty.stats.platformFeeLi + thirty.stats.mediaIncomeLi, thirty.stats.costLi);
    });
  } finally {
    await srv.close();
  }
});
