const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDatabase, runInTransaction } = require('../src/db');
const { PERSONAS } = require('../src/ad/demo-seed');
const TARGET_TAG = Object.fromEntries(PERSONAS.map((persona) => [
  persona.name,
  Object.entries(persona.weights).sort((a, b) => b[1] - a[1])[0][0],
]));

test('真实演示种子：近两周投放、点击、预算与账本相互自洽，25 位社区用户各有主兴趣', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-rich-demo-'));
  let db;
  try {
    db = createDatabase(path.join(dir, 'wx.db'), {
      demoSeed: true,
      tbBaseUrl: 'http://127.0.0.1:3000',
      seedNowMs: Date.now(),
    });

    const one = (sql, ...params) => db.prepare(sql).get(...params);
    assert.equal(one('SELECT COUNT(*) AS c FROM wx_users').c, 31);
    assert.equal(one('SELECT COUNT(*) AS c FROM advertiser_accounts').c, 6);

    // 两位 E2E 用户保持空档案，避免演示前的数据影响精准匹配验收。
    for (const nickname of ['橙小友', '山茶同学']) {
      const user = one('SELECT openid FROM wx_users WHERE nickname = ?', nickname);
      assert.ok(user);
      assert.equal(one('SELECT COUNT(*) AS c FROM behavior_events WHERE ad_uid = ?', user.openid).c, 0);
    }

    // 25 位社区用户都有持续行为，且实际有效分的第一名与设定主方向一致。
    for (const persona of PERSONAS) {
      const user = one('SELECT id, nickname, unionid FROM wx_users WHERE nickname = ?', persona.name);
      assert.ok(user, `缺少种子用户 ${persona.name}`);
      const sample = one('SELECT ad_uid FROM behavior_events WHERE wx_user_id = ? LIMIT 1', user.id);
      assert.ok(sample, `${user.nickname} 应有行为事件`);
      const events = one('SELECT COUNT(*) AS c, COUNT(DISTINCT substr(occurred_at, 1, 10)) AS days FROM behavior_events WHERE wx_user_id = ?', user.id);
      assert.ok(events.c >= 12 && events.days >= 6, `${user.nickname} 的行为应跨多天`);
      const ranked = db.prepare('SELECT tag, score FROM user_interests WHERE ad_uid = ? ORDER BY score DESC').all(sample.ad_uid);
      assert.equal(ranked[0].tag, TARGET_TAG[user.nickname]);
    }
    assert.equal(one('SELECT COUNT(DISTINCT wx_user_id) AS c FROM behavior_events').c, PERSONAS.length);
    assert.equal(one('SELECT COUNT(DISTINCT ad_uid) AS c FROM user_interests').c, PERSONAS.length);

    // 广告结构完整：主推、历史结束/暂停/耗尽、待审、驳回都有真实对应的生命周期。
    const byStatus = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS c FROM ads GROUP BY status').all().map((r) => [r.status, r.c]));
    assert.deepEqual(byStatus, { active: 6, ended: 3, exhausted: 2, paused: 3, pending: 1, rejected: 1 });
    const ads = db.prepare('SELECT a.id, a.status, a.spent_li, a.budget_li, a.start_at, a.end_at, adv.status AS advertiser_status, m.status AS member_status FROM ads a JOIN advertiser_accounts adv ON adv.id = a.advertiser_id JOIN members m ON m.id = a.member_id ORDER BY a.id').all();
    for (const ad of ads) {
      assert.equal(ad.advertiser_status, 'active');
      assert.equal(ad.member_status, 'active');
      if (['pending', 'rejected'].includes(ad.status)) {
        assert.equal(ad.spent_li, 0);
      } else {
        assert.ok(ad.spent_li > 0, `广告 #${ad.id} 应有真实消耗`);
        assert.ok(ad.spent_li <= ad.budget_li);
      }
      if (ad.status === 'active') {
        assert.ok(ad.spent_li < ad.budget_li, '主推广告应保留预算并仍在投放');
        assert.equal(ad.budget_li % 10000, 0);
      }
      if (ad.status === 'exhausted') assert.equal(ad.spent_li, ad.budget_li);
    }

    // 六个主推广告主均有投放消耗，审核区同时有真实待审与驳回素材。
    const advertiserSpend = db.prepare('SELECT adv.id, SUM(a.spent_li) AS spent FROM advertiser_accounts adv JOIN ads a ON a.advertiser_id = adv.id GROUP BY adv.id').all();
    assert.equal(advertiserSpend.length, 6);
    assert.ok(advertiserSpend.every((row) => row.spent > 0));
    assert.equal(one("SELECT COUNT(*) AS c FROM ad_reviews WHERE action = 'approve'").c > 0, true);
    assert.equal(one("SELECT COUNT(*) AS c FROM ad_reviews WHERE action = 'reject'").c, 1);

    // 每个品类既被兴趣高分命中，也有自然兜底；一切请求记录与扣费均可追溯。
    const requestStats = one('SELECT COUNT(*) AS total, SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END) AS filled, SUM(logged_in) AS logged, SUM(is_fallback) AS fallback FROM ad_requests');
    assert.ok(requestStats.total > 7000 && requestStats.total < 9000);
    assert.ok(requestStats.filled > 7000 && requestStats.filled < requestStats.total);
    assert.ok(requestStats.logged > 6000);
    assert.ok(requestStats.fallback > 500 && requestStats.fallback < requestStats.filled);
    for (const category of Object.values(TARGET_TAG)) {
      const matched = one(`SELECT COUNT(*) AS c FROM ad_requests r JOIN ads a ON a.id = r.ad_id WHERE a.category = ? AND r.is_fallback = 0 AND r.match_score > 0`, category);
      assert.ok(matched.c > 0, `${category} 应有非兜底匹配请求`);
    }
    assert.ok(one("SELECT COUNT(*) AS c FROM ad_requests WHERE ad_id IS NULL AND created_at < (SELECT MIN(start_at) FROM ads WHERE status = 'active')").c > 0, '活动开始前应有真实未填充请求');
    assert.equal(one('SELECT COUNT(*) AS c FROM billing_ledger WHERE type NOT IN (?, ?)', 'impression', 'click').c, 0);
    assert.equal(one('SELECT COUNT(*) AS c FROM billing_ledger WHERE gross_li <> platform_fee_li + media_income_li OR media_income_li < 0').c, 0);
    const ledger = one('SELECT COUNT(*) AS c, SUM(gross_li) AS gross, SUM(platform_fee_li) AS fee, SUM(media_income_li) AS net FROM billing_ledger');
    const spent = one('SELECT SUM(spent_li) AS total FROM ads');
    assert.ok(ledger.c > 6000);
    assert.ok(ledger.gross > 100000 && ledger.fee > 10000 && ledger.net > 90000);
    assert.equal(ledger.gross, spent.total, '广告消耗总额必须等于账本广告主扣费合计');
    assert.equal(ledger.gross, ledger.fee + ledger.net);
    const settlementStats = one(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'settled' THEN 1 ELSE 0 END) AS settled,
              SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
              SUM(net_li) AS net
         FROM settlements`,
    );
    assert.equal(settlementStats.total, 2, '两期已结束账期应通过真实结算流程生成结算单');
    assert.equal(settlementStats.settled, 1);
    assert.equal(settlementStats.pending, 1);
    assert.equal(
      one("SELECT COUNT(*) AS c FROM billing_ledger WHERE settlement_id IS NOT NULL").c,
      one("SELECT SUM(impressions + clicks) AS c FROM settlements").c,
      '结算单绑定的流水笔数应与结算统计一致',
    );
    assert.equal(
      one("SELECT COALESCE(SUM(net_li), 0) AS n FROM settlements").n,
      one("SELECT COALESCE(SUM(media_income_li), 0) AS n FROM billing_ledger WHERE settlement_id IS NOT NULL").n,
      '结算净额应等于所绑定流水的媒体分成',
    );
    assert.ok(
      one('SELECT COUNT(*) AS c FROM billing_ledger WHERE settlement_id IS NULL').c > 0,
      '当日仍应有未结算流水，供管理员继续生成下一期结算单',
    );

    // 请求的匹配分、快照与时间顺序合理：越早的请求优先给到该时段正在投放的广告。
    const badRequests = one("SELECT COUNT(*) AS c FROM ad_requests r LEFT JOIN ads a ON a.id = r.ad_id WHERE r.ad_id IS NOT NULL AND (a.id IS NULL OR r.created_at < a.start_at OR r.created_at > a.end_at OR r.match_score < 0)").c;
    assert.equal(badRequests, 0);
    assert.ok(one('SELECT COUNT(*) AS c FROM ad_requests WHERE created_at < ?', new Date(Date.now() - 6 * 24 * 3600 * 1000).toISOString()).c > 0, '应保留近期统计窗口的数据');
    assert.ok(one('SELECT COUNT(*) AS c FROM billing_ledger WHERE created_at < ?', new Date(Date.now() - 6 * 24 * 3600 * 1000).toISOString()).c > 0, '账本应覆盖近7天周期');

    // 再次调用应幂等，不重复追加用户、广告或流水。
    const before = one('SELECT COUNT(*) AS c FROM billing_ledger').c;
    const { seedDemoMarketplace } = require('../src/ad/demo-seed');
    assert.equal(seedDemoMarketplace(db, { tbBaseUrl: 'http://127.0.0.1:3000', seedNowMs: Date.now() }), null);
    assert.equal(one('SELECT COUNT(*) AS c FROM billing_ledger').c, before);
  } finally {
    if (db) db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('嵌套事务：内层失败只回滚保存点，最外层失败整体回滚；成功时统一提交', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-tx-nested-'));
  const db = createDatabase(path.join(dir, 'wx.db'), { demoSeed: false });
  try {
    db.exec('CREATE TABLE tx_probe (id INTEGER PRIMARY KEY, label TEXT NOT NULL)');
    const insert = db.prepare('INSERT INTO tx_probe (label) VALUES (?)');
    const count = () => db.prepare('SELECT COUNT(*) AS c FROM tx_probe').get().c;

    runInTransaction(db, () => {
      insert.run('root');
      runInTransaction(db, () => { insert.run('inner-ok'); });
      assert.throws(() => runInTransaction(db, () => {
        insert.run('inner-rollback');
        throw new Error('inner failed');
      }), /inner failed/);
      assert.equal(count(), 2);
    });
    assert.deepEqual(db.prepare('SELECT label FROM tx_probe ORDER BY id').all().map((r) => r.label), ['root', 'inner-ok']);

    assert.throws(() => runInTransaction(db, () => {
      insert.run('outer-rollback');
      runInTransaction(db, () => { insert.run('child-of-rollback'); });
      throw new Error('outer failed');
    }), /outer failed/);
    assert.deepEqual(db.prepare('SELECT label FROM tx_probe ORDER BY id').all().map((r) => r.label), ['root', 'inner-ok']);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
