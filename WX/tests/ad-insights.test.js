'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createApp } = require('../src/app');

test('管理员总览洞察：14 日流量与分账趋势、品类消耗均与真实流水一致', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-insights-test-'));
  const app = createApp({
    dbPath: path.join(dir, 'wx.db'),
    uploadsDir: path.join(dir, 'uploads'),
    tbBaseUrl: 'http://127.0.0.1:3000',
    demoSeed: true,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const login = await fetch(`${baseUrl}/api/ad/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'admin', username: 'admin', password: 'admin123456' }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${baseUrl}/api/ad/admin/overview`, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    const overview = await response.json();
    const insights = overview.insights;
    assert.ok(insights, '总览应返回 insights');
    assert.equal(insights.rangeDays, 14);
    assert.equal(insights.daily.length, 14);
    assert.equal(insights.from, new Date(Date.parse(overview.generatedAt) - 13 * 24 * 3600 * 1000).toISOString().slice(0, 10) + 'T00:00:00.000Z');

    let requests = 0;
    let filled = 0;
    let impressions = 0;
    let clicks = 0;
    let gross = 0;
    let fee = 0;
    let media = 0;
    insights.daily.forEach((point, index) => {
      assert.match(point.date, /^\d{4}-\d{2}-\d{2}$/);
      if (index > 0) assert.ok(point.date > insights.daily[index - 1].date);
      for (const key of ['requests', 'filledRequests', 'impressions', 'clicks', 'grossLi', 'platformFeeLi', 'mediaIncomeLi']) {
        assert.ok(Number.isInteger(point[key]) && point[key] >= 0, `${key} 应为非负整数`);
      }
      assert.ok(point.filledRequests <= point.requests);
      assert.equal(point.grossLi, point.platformFeeLi + point.mediaIncomeLi);
      requests += point.requests;
      filled += point.filledRequests;
      impressions += point.impressions;
      clicks += point.clicks;
      gross += point.grossLi;
      fee += point.platformFeeLi;
      media += point.mediaIncomeLi;
    });
    assert.ok(insights.daily.some((point) => point.requests > 0 && point.filledRequests > 0));
    // 总览卡片是全量口径；14 日趋势必须只汇总同一时间窗口内的真实数据。
    const windowRequests = app.db
      .prepare(
        `SELECT COUNT(*) AS requests, COALESCE(SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filled
           FROM ad_requests WHERE created_at >= ? AND created_at <= ?`,
      )
      .get(insights.from, insights.to);
    assert.equal(requests, Number(windowRequests.requests));
    assert.equal(filled, Number(windowRequests.filled));
    assert.ok(requests <= overview.requests.total, '窗口请求不能超过全量请求');
    const windowLedger = app.db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(gross_li), 0) AS gross, COALESCE(SUM(platform_fee_li), 0) AS fee,
                COALESCE(SUM(media_income_li), 0) AS media
           FROM billing_ledger WHERE created_at >= ? AND created_at <= ?`,
      )
      .get(insights.from, insights.to);
    assert.equal(impressions, Number(windowLedger.impressions));
    assert.equal(clicks, Number(windowLedger.clicks));
    assert.equal(gross, Number(windowLedger.gross));
    assert.equal(fee, Number(windowLedger.fee));
    assert.equal(media, Number(windowLedger.media));
    assert.equal(gross, fee + media);
    const finance = overview.finance;
    assert.ok(finance.settledLi > 0 && finance.pendingSettlementLi > 0, '演示数据应同时包含已结算与待核销账单');
    assert.ok(finance.unsettledLi > finance.pendingSettlementLi, '媒体未结收益应高于待核销金额，保留当日未结算流水');
    assert.equal(finance.grossLi, finance.platformFeeLi + finance.settledLi + finance.unsettledLi);

    assert.equal(insights.byCategory.length, 6);
    let categoryGross = 0;
    insights.byCategory.forEach((item, index) => {
      assert.ok(item.category && item.grossLi > 0 && item.impressions > 0 && item.ads >= 1);
      assert.ok(item.grossLi >= item.mediaIncomeLi && item.mediaIncomeLi > 0);
      if (index > 0) assert.ok(item.grossLi <= insights.byCategory[index - 1].grossLi, '品类应按消耗降序');
      categoryGross += item.grossLi;
    });
    assert.equal(categoryGross, gross, '同窗口各品类消耗之和应等于每日总扣费');
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
