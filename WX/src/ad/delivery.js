'use strict';

const crypto = require('node:crypto');
const { MockError } = require('../http-utils');
const { runInTransaction } = require('../db');
const { effectiveScore } = require('./interests');

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 180;

function createDeliveryService({
  db,
  interests,
  ads,
  now,
  requestTtlMs,
  impressionWindowMs,
  feeBps,
  frequencyCap,
  frequencyWindowMs,
  holdoutPercent,
  attributionWindowMs,
  holdoutSalt,
}) {
  const getNow = typeof now === 'function' ? now : () => Date.now();
  const requestTtl = Number.isFinite(requestTtlMs) && requestTtlMs > 0 ? requestTtlMs : 120 * 60 * 1000;
  const impressionWindow =
    Number.isFinite(impressionWindowMs) && impressionWindowMs > 0 ? impressionWindowMs : 30 * 60 * 1000;
  const commissionBps = Number.isInteger(feeBps) && feeBps >= 0 && feeBps <= 10000 ? feeBps : 1000;
  const frequencyLimit = Number.isInteger(frequencyCap) && frequencyCap >= 0 ? frequencyCap : 2;
  const frequencyWindow = Number.isFinite(frequencyWindowMs) && frequencyWindowMs > 0 ? frequencyWindowMs : DAY_MS;
  const holdoutRatio = Number.isFinite(holdoutPercent) && holdoutPercent >= 0 && holdoutPercent <= 100 ? holdoutPercent : 0;
  const attributionWindow = Number.isFinite(attributionWindowMs) && attributionWindowMs > 0 ? attributionWindowMs : 7 * DAY_MS;
  const experimentSalt = typeof holdoutSalt === 'string' && holdoutSalt ? holdoutSalt : 'wx-ad-holdout-v1';

  function nowMs() {
    return Number(getNow());
  }

  function iso(ms) {
    return new Date(ms).toISOString();
  }

  function round2(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function safeParse(value, fallback) {
    try {
      const parsed = JSON.parse(value);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  function adEstimatedValue(ad) {
    return Number(ad.cpmLi) + 10 * Number(ad.cpcLi);
  }

  function loadEffectiveInterests(adUid) {
    if (typeof adUid !== 'string' || !adUid.trim()) return { loggedIn: false, map: {}, profile: null };
    try {
      const profile = interests.getProfile(adUid.trim());
      const map = {};
      for (const item of profile.interests || []) {
        if (item && item.tag && Number(item.score) > 0) map[item.tag] = Number(item.score);
      }
      return { loggedIn: true, map, profile };
    } catch (error) {
      if (error instanceof MockError && error.status === 404) return { loggedIn: false, map: {}, profile: null };
      throw error;
    }
  }

  function chooseCandidate(candidates, interestMap, personalized = true) {
    if (!candidates.length) return null;
    if (!personalized) {
      const generic = candidates
        .slice()
        .sort((a, b) => adEstimatedValue(b) - adEstimatedValue(a) || a.id - b.id)[0];
      return { ad: generic, matchScore: 0, isFallback: true };
    }
    const ranked = candidates
      .map((ad) => ({
        ad,
        relevance: (Array.isArray(ad.tags) ? ad.tags : []).reduce(
          (sum, tag) => sum + (Number(interestMap[tag]) || 0),
          0,
        ),
      }))
      .filter((item) => item.relevance > 0)
      .sort(
        (a, b) =>
          b.relevance - a.relevance ||
          adEstimatedValue(b.ad) - adEstimatedValue(a.ad) ||
          a.ad.id - b.ad.id,
      );
    if (ranked.length) {
      return { ad: ranked[0].ad, matchScore: round2(ranked[0].relevance), isFallback: false };
    }
    const fallback = candidates
      .slice()
      .sort((a, b) => adEstimatedValue(b) - adEstimatedValue(a) || a.id - b.id)[0];
    return { ad: fallback, matchScore: 0, isFallback: true };
  }

  function experimentGroupFor(adUid, loggedIn, exposureKey) {
    if (!loggedIn) return null;
    if (holdoutRatio <= 0) return 'treatment';
    // 真实请求按用户（或用户+会话）稳定分桶；演示回放按单次曝光分桶，让有限样本覆盖各兴趣组的实验/对照流量。
    const digest = crypto.createHash('sha256').update(`${experimentSalt}:${adUid}:${exposureKey || 'user'}`).digest('hex');
    const bucket = parseInt(digest.slice(0, 8), 16) % 100;
    return bucket < holdoutRatio ? 'control' : 'treatment';
  }

  function parseSessionId(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(raw)) {
      throw new MockError(400, 'invalid_request', 'sessionId 必须是 8-64 位字母、数字、下划线或短横线');
    }
    return raw;
  }

  function appendClickToken(url, token) {
    if (!url || !token) return url;
    try {
      const target = new URL(url);
      target.searchParams.set('wx_click', token);
      return target.toString();
    } catch {
      return url;
    }
  }

  function safeRedirectUrl(adRowOrSnapshot) {
    const snapshot =
      adRowOrSnapshot && typeof adRowOrSnapshot.product_snapshot_json === 'string'
        ? safeParse(adRowOrSnapshot.product_snapshot_json, {})
        : adRowOrSnapshot || {};
    const url = typeof snapshot.url === 'string' ? snapshot.url.trim() : '';
    return /^https?:\/\//i.test(url) ? url : null;
  }

  /* ------------------------------ 请求与匹配 ------------------------------ */

  function serve(member, body = {}, internal = {}) {
    if (!member || member.type !== 'media') {
      throw new MockError(403, 'member_key_mismatch', '该会员无权请求广告');
    }
    const slotCode = typeof body.slotCode === 'string' ? body.slotCode.trim() : '';
    if (!slotCode || slotCode.length > 64) {
      throw new MockError(400, 'invalid_request', 'slotCode 不能为空');
    }
    if (body.adUid !== undefined && body.adUid !== null && typeof body.adUid !== 'string') {
      throw new MockError(400, 'invalid_request', 'adUid 必须是字符串或 null');
    }
    if (body.context !== undefined && body.context !== null && (typeof body.context !== 'string' || body.context.length > 64)) {
      throw new MockError(400, 'invalid_request', 'context 必须是长度不超过 64 的字符串');
    }
    const sessionId = parseSessionId(body.sessionId);
    const simulated = Boolean(internal && internal.simulation === true);
    const adUid = typeof body.adUid === 'string' && body.adUid.trim() ? body.adUid.trim() : null;
    const context = typeof body.context === 'string' ? body.context.trim() : '';
    const ms = nowMs();
    const stamp = iso(ms);
    const requestId = crypto.randomUUID();
    const expiresAt = iso(ms + requestTtl);

    const slot = db
      .prepare('SELECT id, member_id, code, status FROM ad_slots WHERE member_id = ? AND code = ?')
      .get(member.id, slotCode);
    const interestData = loadEffectiveInterests(adUid);
    const snapshotJson = JSON.stringify(interestData.map);
    const experimentGroup = experimentGroupFor(adUid, interestData.loggedIn, sessionId || (simulated ? requestId : ''));
    const detail = {
      experimentGroup,
      holdoutPercent: holdoutRatio,
      excluded: { frequencyCap: 0, sessionSameAd: 0, sessionSameAdvertiser: 0 },
      candidates: 0,
      eligible: 0,
    };

    function recordRequest(adId, matchScore, isFallback, reason, detailValue = detail) {
      db.prepare(
        `INSERT INTO ad_requests
          (id, member_id, slot_id, ad_id, ad_uid, logged_in, tags_snapshot_json, match_score, is_fallback,
           session_id, experiment_group, decision_reason, decision_detail_json, simulated, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        requestId, member.id, slot.id, adId, adUid, interestData.loggedIn ? 1 : 0, snapshotJson,
        matchScore, isFallback ? 1 : 0, sessionId, experimentGroup, reason, JSON.stringify(detailValue),
        simulated ? 1 : 0, stamp, expiresAt,
      );
    }

    if (!slot) {
      return { ok: true, filled: false, reason: 'slot_not_found', slotCode, context };
    }
    if (slot.status !== 'active') {
      recordRequest(null, 0, false, 'slot_inactive');
      return { ok: true, filled: false, reason: 'slot_inactive', slotCode, context };
    }

    const eligible = ads
      .getEligibleAds(ms)
      .filter(
        (ad) =>
          ad.memberCode === 'tb' &&
          ad.status === 'active' &&
          Number(ad.remainingLi) > 0 &&
          typeof ad.title === 'string' &&
          ad.title.trim() &&
          typeof ad.copy === 'string' &&
          ad.copy.trim() &&
          typeof ad.imageUrl === 'string' &&
          ad.imageUrl.trim() &&
          Array.isArray(ad.tags) &&
          ad.tags.length > 0,
      );
    detail.candidates = eligible.length;
    detail.eligible = eligible.length;
    let candidates = eligible.slice();
    if (!simulated && candidates.length) {
      const since = iso(ms - frequencyWindow);
      if (adUid && frequencyLimit > 0) {
        const seen = new Map(
          db.prepare(
            `SELECT ad_id, COUNT(*) AS total FROM ad_requests
              WHERE ad_uid = ? AND simulated = 0 AND ad_id IS NOT NULL AND created_at >= ? AND created_at <= ?
              GROUP BY ad_id`,
          ).all(adUid, since, stamp).map((row) => [Number(row.ad_id), Number(row.total)]),
        );
        candidates = candidates.filter((ad) => {
          if ((seen.get(Number(ad.id)) || 0) >= frequencyLimit) {
            detail.excluded.frequencyCap += 1;
            return false;
          }
          return true;
        });
      }
      if (sessionId) {
        const sessionRows = db.prepare(
          `SELECT DISTINCT r.ad_id, a.advertiser_id
             FROM ad_requests r JOIN ads a ON a.id = r.ad_id
            WHERE r.session_id = ? AND r.simulated = 0 AND r.ad_id IS NOT NULL
              AND r.created_at >= ? AND r.created_at <= ?`,
        ).all(sessionId, since, stamp);
        const seenAds = new Set(sessionRows.map((row) => Number(row.ad_id)));
        const seenAdvertisers = new Set(sessionRows.map((row) => Number(row.advertiser_id)));
        candidates = candidates.filter((ad) => {
          if (seenAds.has(Number(ad.id))) {
            detail.excluded.sessionSameAd += 1;
            return false;
          }
          if (seenAdvertisers.has(Number(ad.advertiserId))) {
            detail.excluded.sessionSameAdvertiser += 1;
            return false;
          }
          return true;
        });
      }
    }
    detail.eligible = candidates.length;

    const chosen = chooseCandidate(candidates, interestData.map, experimentGroup !== 'control');
    let decisionReason;
    if (!chosen) {
      if (!eligible.length) decisionReason = 'no_eligible_ad';
      else if (detail.excluded.frequencyCap > 0) decisionReason = 'frequency_cap';
      else if (detail.excluded.sessionSameAd > 0) decisionReason = 'session_ad_limit';
      else if (detail.excluded.sessionSameAdvertiser > 0) decisionReason = 'session_advertiser_limit';
      else decisionReason = 'no_eligible_ad';
      recordRequest(null, 0, false, decisionReason);
      return { ok: true, filled: false, reason: decisionReason, slotCode, context };
    }
    if (experimentGroup === 'control') decisionReason = 'control_holdout';
    else if (chosen.isFallback) decisionReason = 'fallback_no_interest';
    else decisionReason = 'targeted';
    recordRequest(chosen.ad.id, chosen.matchScore, chosen.isFallback, decisionReason);
    const ad = chosen.ad;
    return {
      ok: true,
      filled: true,
      requestId,
      adId: ad.id,
      title: ad.title,
      copy: ad.copy,
      imageUrl: ad.imageUrl,
      ctaLabel: ad.ctaLabel || '去看看',
      sponsorName: ad.shopName || '',
      matchScore: chosen.matchScore,
      isFallback: chosen.isFallback,
      decisionReason,
      experimentGroup,
      expiresAt,
      slotCode: slot.code,
      context,
      ad: {
        id: ad.id,
        title: ad.title,
        copy: ad.copy,
        imageUrl: ad.imageUrl,
        ctaLabel: ad.ctaLabel || '去看看',
        sponsorName: ad.shopName || '',
        category: ad.category,
        tags: ad.tags,
      },
    };
  }

  /* ------------------------------ 曝光与点击 ------------------------------ */

  function duplicateResult(existing, requestRow, redirectUrl) {
    const payload = {
      ok: true,
      duplicate: true,
      type: existing.type,
      billable: Boolean(existing.billable),
      unbillableReason: existing.unbillable_reason || null,
    };
    if (existing.type === 'click') payload.redirectUrl = appendClickToken(redirectUrl, existing.click_token);
    return payload;
  }

  function report(member, body = {}) {
    if (!member || member.type !== 'media') {
      throw new MockError(403, 'member_key_mismatch', '该会员无权上报广告事件');
    }
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    if (!requestId || requestId.length > 128) throw new MockError(400, 'invalid_request', 'requestId 不能为空');
    if (body.type !== 'impression' && body.type !== 'click') {
      throw new MockError(400, 'invalid_request', 'type 只能是 impression 或 click');
    }
    if (body.adUid !== undefined && body.adUid !== null && typeof body.adUid !== 'string') {
      throw new MockError(400, 'invalid_request', 'adUid 必须是字符串或 null');
    }
    const type = body.type;
    const requestRow = db.prepare('SELECT * FROM ad_requests WHERE id = ?').get(requestId);
    if (!requestRow || Number(requestRow.member_id) !== Number(member.id)) {
      throw new MockError(404, 'request_not_found', '广告请求凭证不存在或不属于当前媒体');
    }
    if (body.adUid !== undefined && body.adUid !== null) {
      if (String(body.adUid).trim() !== String(requestRow.ad_uid || '')) {
        throw new MockError(403, 'ad_uid_mismatch', '上报用户与广告请求凭证不匹配');
      }
    }

    const adRow = requestRow.ad_id
      ? db
          .prepare(
            `SELECT a.*, adv.status AS advertiser_status, adv.member_id AS advertiser_member_id,
                    m.status AS member_status, m.code AS member_code
               FROM ads a
               JOIN advertiser_accounts adv ON adv.id = a.advertiser_id
               JOIN members m ON m.id = adv.member_id
              WHERE a.id = ?`,
          )
          .get(requestRow.ad_id)
      : null;
    const redirectUrl = adRow ? safeRedirectUrl(adRow) : null;

    const existing = db
      .prepare('SELECT * FROM ad_events WHERE request_id = ? AND type = ?')
      .get(requestId, type);
    if (existing) return duplicateResult(existing, requestRow, redirectUrl);
    if (!adRow) {
      throw new MockError(409, 'request_unfilled', '该广告请求未填充广告，无法上报事件');
    }

    const ms = nowMs();
    const stamp = iso(ms);
    const createdMs = Date.parse(requestRow.created_at);
    const expiresMs = Date.parse(requestRow.expires_at);
    const deadline = type === 'impression' ? createdMs + impressionWindow : expiresMs;

    if (ms > deadline) {
      if (type === 'click') {
        return runInTransaction(db, () => {
          const raced = db
            .prepare('SELECT * FROM ad_events WHERE request_id = ? AND type = ?')
            .get(requestId, type);
          if (raced) return duplicateResult(raced, requestRow, redirectUrl);
          db.prepare(
            `INSERT INTO ad_events
              (request_id, type, ad_id, slot_id, member_id, ad_uid, billable, unbillable_reason, occurred_at, created_at)
             VALUES (?, 'click', ?, ?, ?, ?, 0, 'expired', ?, ?)`,
          ).run(requestId, requestRow.ad_id, requestRow.slot_id, requestRow.member_id, requestRow.ad_uid, stamp, stamp);
          return { ok: true, duplicate: false, type: 'click', billable: false, unbillableReason: 'expired', redirectUrl };
        });
      }
      return { ok: false, reason: 'expired', duplicate: false };
    }

    return runInTransaction(db, () => {
      const raced = db
        .prepare('SELECT * FROM ad_events WHERE request_id = ? AND type = ?')
        .get(requestId, type);
      if (raced) return duplicateResult(raced, requestRow, redirectUrl);

      let unbillableReason = null;
      let grossLi = 0;
      let feeLi = 0;
      let mediaIncomeLi = 0;
      const activeStatus = adRow.status === 'active';
      const scheduleOk = adRow.start_at <= stamp && adRow.end_at >= stamp;
      const partnersOk = adRow.advertiser_status === 'active' && adRow.member_status === 'active' && adRow.member_code === 'tb';
      if (!activeStatus || !scheduleOk || !partnersOk) {
        unbillableReason = 'ad_unavailable';
      } else {
        const unitPrice = type === 'impression' ? Number(adRow.cpm_li) : Number(adRow.cpc_li);
        grossLi = type === 'impression' ? Math.round(unitPrice / 1000) : Math.round(unitPrice);
        if (!(unitPrice > 0) || !(grossLi > 0)) {
          unbillableReason = 'zero_rate';
          grossLi = 0;
        } else {
          const spentBefore = Number(adRow.spent_li);
          const budget = Number(adRow.budget_li);
          if (spentBefore + grossLi > budget) {
            unbillableReason = 'insufficient_budget';
            grossLi = 0;
          } else {
            feeLi = Math.round((grossLi * commissionBps) / 10000);
            mediaIncomeLi = grossLi - feeLi;
            const spentAfter = spentBefore + grossLi;
            const nextStatus = spentAfter >= budget ? 'exhausted' : 'active';
            db.prepare('UPDATE ads SET spent_li = ?, status = ?, updated_at = ? WHERE id = ?').run(
              spentAfter,
              nextStatus,
              stamp,
              adRow.id,
            );
          }
        }
      }

      const billable = unbillableReason === null;
      const clickToken = billable && type === 'click' ? crypto.randomBytes(18).toString('base64url') : null;
      const eventInfo = db
        .prepare(
          `INSERT INTO ad_events
            (request_id, type, ad_id, slot_id, member_id, ad_uid, billable, unbillable_reason, click_token, occurred_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          requestId,
          type,
          requestRow.ad_id,
          requestRow.slot_id,
          requestRow.member_id,
          requestRow.ad_uid,
          billable ? 1 : 0,
          unbillableReason || '',
          clickToken,
          stamp,
          stamp,
        );
      if (billable) {
        db.prepare(
          `INSERT INTO billing_ledger
            (ad_event_id, ad_id, advertiser_id, slot_id, member_id, type, gross_li, platform_fee_li, media_income_li, settlement_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        ).run(
          Number(eventInfo.lastInsertRowid),
          requestRow.ad_id,
          adRow.advertiser_id,
          requestRow.slot_id,
          requestRow.member_id,
          type,
          grossLi,
          feeLi,
          mediaIncomeLi,
          stamp,
        );
      }

      const payload = {
        ok: true,
        duplicate: false,
        type,
        billable,
        unbillableReason,
      };
      if (billable) {
        payload.grossLi = grossLi;
        payload.feeLi = feeLi;
        payload.mediaIncomeLi = mediaIncomeLi;
        if (type === 'click') payload.clickToken = clickToken;
      }
      if (type === 'click') payload.redirectUrl = appendClickToken(redirectUrl, clickToken);
      return payload;
    });
  }

  function normalizeConversionItems(raw, merchantId) {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
      throw new MockError(400, 'invalid_conversion_items', 'items 必须是 1-50 条归因商品明细');
    }
    let sumLi = 0;
    const items = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new MockError(400, 'invalid_conversion_items', '归因商品明细格式无效');
      }
      const productId = Number(item.productId);
      const itemMerchantId = Number(item.merchantId);
      const quantity = Number(item.quantity);
      const amountLi = Number(item.amountLi);
      if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(itemMerchantId) || itemMerchantId <= 0 ||
          !Number.isInteger(quantity) || quantity <= 0 || quantity > 999 ||
          !Number.isInteger(amountLi) || amountLi <= 0) {
        throw new MockError(400, 'invalid_conversion_items', '归因商品明细的商家、数量或金额无效');
      }
      // 一笔合并订单可能包含多个商家的商品；只把被点击广告所属商家的明细计入转化。
      if (itemMerchantId !== merchantId) continue;
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '';
      sumLi += amountLi;
      items.push({ productId, merchantId: itemMerchantId, quantity, amountLi, ...(title ? { title } : {}) });
    }
    if (items.length === 0) {
      throw new MockError(422, 'conversion_item_mismatch', '订单中没有属于该广告电商商家的商品');
    }
    return { items, sumLi };
  }

  function serializeConversion(row) {
    return {
      id: Number(row.id),
      clickEventId: Number(row.click_event_id),
      clickToken: row.click_token,
      adId: Number(row.ad_id),
      advertiserId: Number(row.advertiser_id),
      orderId: row.order_id,
      orderAmountLi: Number(row.order_amount_li),
      orderTotalLi: Number(row.order_total_li),
      items: safeParse(row.items_json, []),
      occurredAt: row.occurred_at,
      createdAt: row.created_at,
    };
  }

  /**
   * 电商会员用点击落地时携带的一次性 wx_click 凭证回报成交。
   * 平台不信任前端金额/商品归属：明细必须由 TB 服务端根据订单生成，这里再做商家一致性与窗口校验。
   */
  function reportConversion(member, body = {}) {
    if (!member || member.code !== 'tb' || member.type !== 'ecommerce') {
      throw new MockError(403, 'member_key_mismatch', '仅橙淘电商会员可上报转化');
    }
    const clickToken = typeof body.clickToken === 'string' ? body.clickToken.trim() : '';
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(clickToken)) {
      throw new MockError(400, 'invalid_click_token', 'clickToken 缺失或格式无效');
    }
    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    if (!orderId || orderId.length > 64) throw new MockError(400, 'invalid_request', 'orderId 不能为空且不能超过 64 字符');
    const orderAmountLi = Number(body.orderAmountLi);
    const orderTotalLi = Number(body.orderTotalLi);
    if (!Number.isInteger(orderAmountLi) || orderAmountLi <= 0 ||
        !Number.isInteger(orderTotalLi) || orderTotalLi < 0) {
      throw new MockError(400, 'invalid_request', '订单金额必须为合法的非负整数厘');
    }
    const nowValue = nowMs();
    const stamp = iso(nowValue);
    let occurredMs = nowValue;
    if (body.occurredAt !== undefined && body.occurredAt !== null && body.occurredAt !== '') {
      if (typeof body.occurredAt !== 'string') throw new MockError(400, 'invalid_request', 'occurredAt 必须是 ISO 时间');
      occurredMs = Date.parse(body.occurredAt);
      if (!Number.isFinite(occurredMs)) throw new MockError(400, 'invalid_request', 'occurredAt 不是合法时间');
      if (occurredMs > nowValue + 5 * 60 * 1000) throw new MockError(400, 'invalid_conversion_time', '成交时间不能晚于当前时间');
    }

    return runInTransaction(db, () => {
      const existing = db.prepare('SELECT * FROM conversion_events WHERE order_id = ?').get(orderId);
      if (existing) {
        return { ok: true, duplicate: true, conversion: serializeConversion(existing) };
      }
      const click = db.prepare('SELECT * FROM ad_events WHERE click_token = ?').get(clickToken);
      if (!click) throw new MockError(404, 'click_not_found', '归因点击凭证不存在');
      if (click.type !== 'click') throw new MockError(404, 'click_not_found', '归因点击凭证不存在');
      if (!click.billable) throw new MockError(422, 'click_not_billable', '该点击未有效计费，不参与成交归因');
      const clickMs = Date.parse(click.occurred_at);
      if (occurredMs < clickMs) throw new MockError(422, 'conversion_before_click', '成交时间早于广告点击时间');
      if (occurredMs - clickMs > attributionWindow) {
        throw new MockError(422, 'conversion_window_expired', '成交时间超出归因窗口');
      }
      const ad = db.prepare('SELECT id, advertiser_id, tb_merchant_id FROM ads WHERE id = ?').get(click.ad_id);
      if (!ad) throw new MockError(404, 'ad_not_found', '归因点击对应广告不存在');
      const merchantId = Number(ad.tb_merchant_id);
      const normalized = normalizeConversionItems(body.items, merchantId);
      if (normalized.sumLi !== orderAmountLi) {
        throw new MockError(422, 'conversion_amount_mismatch', '归因金额必须等于归因商品明细金额之和');
      }
      const info = db.prepare(
        `INSERT INTO conversion_events
          (click_event_id, click_token, ad_id, advertiser_id, order_id, order_amount_li, order_total_li, items_json, occurred_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(click.id, clickToken, ad.id, ad.advertiser_id, orderId, orderAmountLi, orderTotalLi, JSON.stringify(normalized.items), iso(occurredMs), stamp);
      const row = db.prepare('SELECT * FROM conversion_events WHERE id = ?').get(Number(info.lastInsertRowid));
      return { ok: true, duplicate: false, conversion: serializeConversion(row) };
    });
  }

  /* ------------------------------ 日期/分页/序列化 ------------------------------ */

  function parseBoundary(raw, isEnd) {
    if (raw === undefined || raw === null || raw === '') return null;
    let text = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      text += isEnd ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    }
    const ms = Date.parse(text);
    if (!Number.isFinite(ms)) throw new MockError(400, 'invalid_request', '时间范围格式不正确');
    return { iso: iso(ms), ms };
  }

  function resolveRange(query = {}) {
    const now = nowMs();
    if (query.from !== undefined && query.from !== '' || query.to !== undefined && query.to !== '') {
      const from = parseBoundary(query.from, false);
      const to = parseBoundary(query.to, true);
      const fromMs = from ? from.ms : now - 7 * DAY_MS;
      const toMs = to ? to.ms : now;
      if (fromMs > toMs) throw new MockError(400, 'invalid_request', '开始时间不能晚于结束时间');
      if (toMs - fromMs > MAX_RANGE_DAYS * DAY_MS) throw new MockError(400, 'invalid_request', `统计区间不能超过 ${MAX_RANGE_DAYS} 天`);
      return { from: iso(fromMs), to: iso(toMs), fromMs, toMs, range: 'custom' };
    }
    const range = typeof query.range === 'string' && query.range ? query.range : '7d';
    const match = /^(\d{1,3})d$/.exec(range);
    const days = match ? Number(match[1]) : 7;
    if (!match || days < 1 || days > MAX_RANGE_DAYS) throw new MockError(400, 'invalid_request', 'range 参数应为 1d~180d');
    const end = new Date(now);
    const startDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) - (days - 1) * DAY_MS;
    return { from: iso(startDay), to: iso(now), fromMs: startDay, toMs: now, range };
  }

  function normalizePaging(query = {}) {
    let page = Number.parseInt(query.page, 10);
    let pageSize = Number.parseInt(query.pageSize, 10);
    if (!Number.isFinite(page) || page < 1) page = 1;
    if (!Number.isFinite(pageSize) || pageSize < 1) pageSize = 10;
    if (pageSize > 100) pageSize = 100;
    return { page, pageSize, offset: (page - 1) * pageSize };
  }

  function serializeLedger(row) {
    return {
      id: Number(row.id),
      adEventId: Number(row.ad_event_id),
      adId: Number(row.ad_id),
      adTitle: row.ad_title || '',
      advertiserId: Number(row.advertiser_id),
      advertiserName: row.shop_name || '',
      slotId: Number(row.slot_id),
      slotCode: row.slot_code || '',
      slotName: row.slot_name || '',
      memberId: Number(row.member_id),
      memberCode: row.member_code || '',
      memberName: row.member_name || '',
      type: row.type,
      grossLi: Number(row.gross_li),
      platformFeeLi: Number(row.platform_fee_li),
      mediaIncomeLi: Number(row.media_income_li),
      settlementId: row.settlement_id === null ? null : Number(row.settlement_id),
      settlementStatus: row.settlement_status || null,
      createdAt: row.created_at,
    };
  }

  const LEDGER_SELECT = `
    SELECT l.*, a.title AS ad_title, adv.shop_name AS shop_name,
           s.code AS slot_code, s.name AS slot_name,
           mem.code AS member_code, mem.name AS member_name,
           st.status AS settlement_status
      FROM billing_ledger l
      LEFT JOIN ads a ON a.id = l.ad_id
      LEFT JOIN advertiser_accounts adv ON adv.id = l.advertiser_id
      LEFT JOIN ad_slots s ON s.id = l.slot_id
      LEFT JOIN members mem ON mem.id = l.member_id
      LEFT JOIN settlements st ON st.id = l.settlement_id
  `;

  function queryLedger({ where = [], params = [], query = {} }) {
    const paging = normalizePaging(query);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(l.gross_li), 0) AS gross,
                COALESCE(SUM(l.platform_fee_li), 0) AS fee,
                COALESCE(SUM(l.media_income_li), 0) AS media
           FROM billing_ledger l ${whereSql}`,
      )
      .get(...params);
    const rows = db
      .prepare(`${LEDGER_SELECT} ${whereSql} ORDER BY l.id DESC LIMIT ? OFFSET ?`)
      .all(...params, paging.pageSize, paging.offset);
    const total = Number(totals.count);
    return {
      ok: true,
      ledger: rows.map(serializeLedger),
      totals: {
        count: total,
        grossLi: Number(totals.gross),
        platformFeeLi: Number(totals.fee),
        mediaIncomeLi: Number(totals.media),
      },
      pagination: {
        page: paging.page,
        pageSize: paging.pageSize,
        total,
        pages: Math.max(1, Math.ceil(total / paging.pageSize)),
      },
    };
  }

  function pushDateFilters(where, params, query, column) {
    const from = parseBoundary(query.from, false);
    const to = parseBoundary(query.to, true);
    if (from) {
      where.push(`${column} >= ?`);
      params.push(from.iso);
    }
    if (to) {
      where.push(`${column} <= ?`);
      params.push(to.iso);
    }
  }

  function listAdminLedger(query = {}) {
    const where = [];
    const params = [];
    if (query.member !== undefined && query.member !== '') {
      const value = String(query.member).trim();
      if (/^\d+$/.test(value)) {
        where.push('l.member_id = ?');
        params.push(Number(value));
      } else {
        where.push('(mem.code = ? OR mem.name = ?)');
        params.push(value, value);
      }
    }
    if (query.advertiser !== undefined && query.advertiser !== '') {
      const value = String(query.advertiser).trim();
      if (/^\d+$/.test(value)) {
        where.push('l.advertiser_id = ?');
        params.push(Number(value));
      } else {
        where.push('(adv.shop_name LIKE ? OR adv.id = ?)');
        params.push(`%${value}%`, Number(value) || -1);
      }
    }
    if (query.settlementId !== undefined && query.settlementId !== '') {
      const sid = Number(query.settlementId);
      if (!Number.isInteger(sid) || sid <= 0) throw new MockError(400, 'invalid_request', 'settlementId 无效');
      where.push('l.settlement_id = ?');
      params.push(sid);
    }
    pushDateFilters(where, params, query, 'l.created_at');
    return queryLedger({ where, params, query });
  }

  function listAdvertiserLedger(user, query = {}) {
    const advertiserId = Number(user && user.advertiser && user.advertiser.id);
    if (!advertiserId) throw new MockError(403, 'advertiser_required', '当前账号尚未开通广告投放商身份');
    const where = ['l.advertiser_id = ?'];
    const params = [advertiserId];
    if (query.adId !== undefined && query.adId !== '') {
      const adId = Number(query.adId);
      if (!Number.isInteger(adId) || adId <= 0) throw new MockError(400, 'invalid_request', 'adId 无效');
      where.push('l.ad_id = ?');
      params.push(adId);
    }
    pushDateFilters(where, params, query, 'l.created_at');
    return queryLedger({ where, params, query });
  }

  function listPublisherLedger(user, query = {}) {
    const memberId = Number(user && user.publisher && user.publisher.memberId);
    if (!memberId) throw new MockError(403, 'publisher_required', '当前账号尚未开通广告位提供者身份');
    const where = ['l.member_id = ?'];
    const params = [memberId];
    if (query.slotId !== undefined && query.slotId !== '') {
      const slotId = Number(query.slotId);
      if (!Number.isInteger(slotId) || slotId <= 0) throw new MockError(400, 'invalid_request', 'slotId 无效');
      const slot = db.prepare('SELECT id FROM ad_slots WHERE id = ? AND member_id = ?').get(slotId, memberId);
      if (!slot) throw new MockError(404, 'slot_not_found', '广告位不存在或无权访问');
      where.push('l.slot_id = ?');
      params.push(slotId);
    }
    if (query.settlementId !== undefined && query.settlementId !== '') {
      const sid = Number(query.settlementId);
      if (!Number.isInteger(sid) || sid <= 0) throw new MockError(400, 'invalid_request', 'settlementId 无效');
      const own = db.prepare('SELECT id FROM settlements WHERE id = ? AND member_id = ?').get(sid, memberId);
      if (!own) throw new MockError(404, 'settlement_not_found', '结算单不存在或无权访问');
      where.push('l.settlement_id = ?');
      params.push(sid);
    }
    pushDateFilters(where, params, query, 'l.created_at');
    return queryLedger({ where, params, query });
  }

  /* ------------------------------ 统计聚合 ------------------------------ */

  function dayKeys(fromIso, toIso) {
    const start = Date.parse(fromIso);
    const end = Date.parse(toIso);
    const keys = [];
    for (let cursor = Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth(), new Date(start).getUTCDate());
      cursor <= end && keys.length < MAX_RANGE_DAYS + 2;
      cursor += DAY_MS) {
      keys.push(iso(cursor).slice(0, 10));
    }
    return keys;
  }

  function buildSeries(fromIso, toIso, impressionRows, clickRows, costRows, requestRows, filledRows, conversionRows) {
    const map = new Map();
    for (const key of dayKeys(fromIso, toIso)) {
      map.set(key, {
        date: key, impressions: 0, clicks: 0, costLi: 0,
        requests: 0, filledRequests: 0, conversions: 0, attributedRevenueLi: 0,
      });
    }
    const ensure = (day) => {
      if (!map.has(day)) {
        if (map.size >= MAX_RANGE_DAYS + 2) return null;
        map.set(day, { date: day, impressions: 0, clicks: 0, costLi: 0, requests: 0, filledRequests: 0, conversions: 0, attributedRevenueLi: 0 });
      }
      return map.get(day);
    };
    for (const row of impressionRows || []) {
      const item = ensure(row.day);
      if (item) item.impressions = Number(row.total);
    }
    for (const row of clickRows || []) {
      const item = ensure(row.day);
      if (item) item.clicks = Number(row.total);
    }
    for (const row of costRows || []) {
      const item = ensure(row.day);
      if (item) item.costLi = Number(row.total);
    }
    for (const row of requestRows || []) {
      const item = ensure(row.day);
      if (item) item.requests = Number(row.total);
    }
    for (const row of filledRows || []) {
      const item = ensure(row.day);
      if (item) item.filledRequests = Number(row.total);
    }
    for (const row of conversionRows || []) {
      const item = ensure(row.day);
      if (item) {
        item.conversions = Number(row.total);
        item.attributedRevenueLi = Number(row.revenue || 0);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  function advertiserWhere(user, adId, query) {
    const advertiserId = Number(user && user.advertiser && user.advertiser.id);
    if (!advertiserId) throw new MockError(403, 'advertiser_required', '当前账号尚未开通广告投放商身份');
    const whose = adId ? 'l.ad_id = ?' : 'l.advertiser_id = ?';
    const args = adId ? [adId] : [advertiserId];
    return { whose, args };
  }

  function computeAdvertiserStats(user, adId, query) {
    const range = resolveRange(query);
    const { whose, args } = advertiserWhere(user, adId, query);
    const totals = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN l.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN l.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(l.gross_li), 0) AS cost
           FROM billing_ledger l
          WHERE ${whose} AND l.created_at >= ? AND l.created_at <= ?`,
      )
      .get(...args, range.from, range.to);
    const impressions = Number(totals.impressions);
    const clicks = Number(totals.clicks);
    const costLi = Number(totals.cost);
    const convWhere = adId ? 'c.ad_id = ?' : 'c.advertiser_id = ?';
    const convArgs = adId ? [adId] : [Number(user.advertiser.id)];
    const convTotals = db
      .prepare(
        `SELECT COUNT(*) AS conversions, COALESCE(SUM(c.order_amount_li), 0) AS revenue,
                COALESCE(SUM(c.order_total_li), 0) AS paid
           FROM conversion_events c
          WHERE ${convWhere} AND c.occurred_at >= ? AND c.occurred_at <= ?`,
      )
      .get(...convArgs, range.from, range.to);
    const conversions = Number(convTotals.conversions);
    const attributedRevenueLi = Number(convTotals.revenue);
    const stats = {
      range: range.range,
      from: range.from,
      to: range.to,
      impressions,
      clicks,
      ctr: impressions > 0 ? round2((clicks / impressions) * 100) : 0,
      costLi,
      averageCpmLi: impressions > 0 ? Math.round((Number(totals.cost) * 1000) / impressions) : 0,
      averageCpcLi: clicks > 0 ? Math.round(Number(totals.cost) / clicks) : 0,
      conversions,
      conversionRate: clicks > 0 ? round2((conversions / clicks) * 100) : 0,
      attributedRevenueLi,
      attributedOrderPaidLi: Number(convTotals.paid),
      roas: costLi > 0 ? round2(attributedRevenueLi / costLi) : 0,
      averageCpaLi: conversions > 0 ? Math.round(costLi / conversions) : 0,
    };
    return { range, whose, args, convWhere, convArgs, stats };
  }

  function advertiserStats(user, query = {}) {
    const { range, whose, args, convWhere, convArgs, stats } = computeAdvertiserStats(user, null, query);
    const advertiserId = Number(user.advertiser.id);
    const adSums = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active,
                COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending,
                COALESCE(SUM(budget_li), 0) AS budget, COALESCE(SUM(spent_li), 0) AS spent
           FROM ads WHERE advertiser_id = ?`,
      )
      .get(advertiserId);
    const impRows = db
      .prepare(
        `SELECT substr(l.created_at, 1, 10) AS day, COUNT(*) AS total
           FROM billing_ledger l WHERE ${whose} AND l.type = 'impression' AND l.created_at >= ? AND l.created_at <= ?
          GROUP BY day`,
      )
      .all(...args, range.from, range.to);
    const clickRows = db
      .prepare(
        `SELECT substr(l.created_at, 1, 10) AS day, COUNT(*) AS total
           FROM billing_ledger l WHERE ${whose} AND l.type = 'click' AND l.created_at >= ? AND l.created_at <= ?
          GROUP BY day`,
      )
      .all(...args, range.from, range.to);
    const costRows = db
      .prepare(
        `SELECT substr(l.created_at, 1, 10) AS day, COALESCE(SUM(l.gross_li), 0) AS total
           FROM billing_ledger l WHERE ${whose} AND l.created_at >= ? AND l.created_at <= ?
          GROUP BY day`,
      )
      .all(...args, range.from, range.to);
    const topAds = db
      .prepare(
        `SELECT l.ad_id AS adId, a.title AS title, a.status AS status,
                COALESCE(SUM(CASE WHEN l.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN l.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(l.gross_li), 0) AS costLi
           FROM billing_ledger l JOIN ads a ON a.id = l.ad_id
          WHERE ${whose} AND l.created_at >= ? AND l.created_at <= ?
          GROUP BY l.ad_id ORDER BY costLi DESC, impressions DESC LIMIT 6`,
      )
      .all(...args, range.from, range.to)
      .map((row) => ({
        adId: Number(row.adId), title: row.title, status: row.status,
        impressions: Number(row.impressions), clicks: Number(row.clicks), costLi: Number(row.costLi),
      }));
    const convRows = db
      .prepare(
        `SELECT substr(c.occurred_at, 1, 10) AS day, COUNT(*) AS total,
                COALESCE(SUM(c.order_amount_li), 0) AS revenue
           FROM conversion_events c
          WHERE ${convWhere} AND c.occurred_at >= ? AND c.occurred_at <= ?
          GROUP BY day`,
      )
      .all(...convArgs, range.from, range.to);
    const convByAd = new Map(
      db.prepare(
        `SELECT c.ad_id AS adId, COUNT(*) AS conversions, COALESCE(SUM(c.order_amount_li), 0) AS revenue
           FROM conversion_events c
          WHERE ${convWhere} AND c.occurred_at >= ? AND c.occurred_at <= ?
          GROUP BY c.ad_id`,
      ).all(...convArgs, range.from, range.to).map((row) => [Number(row.adId), row]),
    );
    for (const item of topAds) {
      const conv = convByAd.get(item.adId);
      item.conversions = Number(conv ? conv.conversions : 0);
      item.attributedRevenueLi = Number(conv ? conv.revenue : 0);
      item.roas = item.costLi > 0 ? round2(item.attributedRevenueLi / item.costLi) : 0;
    }
    return {
      ok: true,
      stats: {
        ...stats,
        totalAds: Number(adSums.total),
        activeAds: Number(adSums.active),
        pendingAds: Number(adSums.pending),
        totalBudgetLi: Number(adSums.budget),
        totalSpentLi: Number(adSums.spent),
      },
      series: buildSeries(range.from, range.to, impRows, clickRows, costRows, null, null, convRows),
      topAds,
    };
  }

  function advertiserAdStats(user, adId, query = {}) {
    let adPayload;
    try {
      adPayload = ads.getAdvertiserAd(user, adId);
    } catch (error) {
      if (error instanceof MockError && error.status === 404) throw error;
      throw error;
    }
    const numericAdId = Number(adId);
    const { range, whose, args, convWhere, convArgs, stats } = computeAdvertiserStats(user, numericAdId, query);
    const impRows = db
      .prepare(
        `SELECT substr(l.created_at, 1, 10) AS day, COUNT(*) AS total
           FROM billing_ledger l WHERE ${whose} AND l.type = 'impression' AND l.created_at >= ? AND l.created_at <= ?
          GROUP BY day`,
      )
      .all(...args, range.from, range.to);
    const clickRows = db
      .prepare(
        `SELECT substr(l.created_at, 1, 10) AS day, COUNT(*) AS total
           FROM billing_ledger l WHERE ${whose} AND l.type = 'click' AND l.created_at >= ? AND l.created_at <= ?
          GROUP BY day`,
      )
      .all(...args, range.from, range.to);
    const costRows = db
      .prepare(
        `SELECT substr(l.created_at, 1, 10) AS day, COALESCE(SUM(l.gross_li), 0) AS total
           FROM billing_ledger l WHERE ${whose} AND l.created_at >= ? AND l.created_at <= ?
          GROUP BY day`,
      )
      .all(...args, range.from, range.to);
    const convRows = db
      .prepare(
        `SELECT substr(c.occurred_at, 1, 10) AS day, COUNT(*) AS total,
                COALESCE(SUM(c.order_amount_li), 0) AS revenue
           FROM conversion_events c
          WHERE ${convWhere} AND c.occurred_at >= ? AND c.occurred_at <= ?
          GROUP BY day`,
      )
      .all(...convArgs, range.from, range.to);
    return {
      ok: true,
      ad: adPayload.ad || adPayload,
      stats: {
        ...stats,
        budgetLi: Number(adPayload.ad ? adPayload.ad.budgetLi : adPayload.budgetLi || 0),
        spentLi: Number(adPayload.ad ? adPayload.ad.spentLi : adPayload.spentLi || 0),
      },
      series: buildSeries(range.from, range.to, impRows, clickRows, costRows, null, null, convRows),
    };
  }

  function publisherStats(user, query = {}) {
    const memberId = Number(user && user.publisher && user.publisher.memberId);
    if (!memberId) throw new MockError(403, 'publisher_required', '当前账号尚未开通广告位提供者身份');
    const range = resolveRange(query);
    let slotId = null;
    if (query.slotId !== undefined && query.slotId !== '') {
      slotId = Number(query.slotId);
      if (!Number.isInteger(slotId) || slotId <= 0) throw new MockError(400, 'invalid_request', 'slotId 无效');
      const slot = db.prepare('SELECT id FROM ad_slots WHERE id = ? AND member_id = ?').get(slotId, memberId);
      if (!slot) throw new MockError(404, 'slot_not_found', '广告位不存在或无权访问');
    }
    const requestWhere = ['member_id = ?', 'created_at >= ?', 'created_at <= ?'];
    const requestParams = [memberId, range.from, range.to];
    if (slotId) {
      requestWhere.push('slot_id = ?');
      requestParams.push(slotId);
    }
    const req = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filled
           FROM ad_requests WHERE ${requestWhere.join(' AND ')}`,
      )
      .get(...requestParams);
    const ledgerWhere = ['member_id = ?', 'created_at >= ?', 'created_at <= ?'];
    const ledgerParams = [memberId, range.from, range.to];
    if (slotId) {
      ledgerWhere.push('slot_id = ?');
      ledgerParams.push(slotId);
    }
    const money = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(gross_li), 0) AS gross,
                COALESCE(SUM(platform_fee_li), 0) AS fee,
                COALESCE(SUM(media_income_li), 0) AS media,
                COALESCE(SUM(CASE WHEN settlement_id IS NOT NULL THEN media_income_li ELSE 0 END), 0) AS assigned
           FROM billing_ledger WHERE ${ledgerWhere.join(' AND ')}`,
      )
      .get(...ledgerParams);
    const settledRow = db
      .prepare(
        `SELECT COALESCE(SUM(l.media_income_li), 0) AS settled
           FROM billing_ledger l JOIN settlements s ON s.id = l.settlement_id
          WHERE ${ledgerWhere.map((item) => item.replace(/^(\w+)/, 'l.$1')).join(' AND ')} AND s.status = 'settled'`,
      )
      .get(...ledgerParams);
    const requests = Number(req.total);
    const filled = Number(req.filled);
    const impressions = Number(money.impressions);
    const clicks = Number(money.clicks);
    const totalIncome = Number(money.media);
    const settledIncome = Number(settledRow.settled);
    const stats = {
      range: range.range, from: range.from, to: range.to,
      requests, filledRequests: filled, fillRate: requests > 0 ? round2((filled / requests) * 100) : 0,
      impressions, clicks, ctr: impressions > 0 ? round2((clicks / impressions) * 100) : 0,
      grossLi: Number(money.gross), platformFeeLi: Number(money.fee), mediaIncomeLi: totalIncome,
      settledIncomeLi: settledIncome, unsettledIncomeLi: totalIncome - settledIncome,
    };

    const reqRows = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
           FROM ad_requests WHERE ${requestWhere.join(' AND ')} GROUP BY day`,
      )
      .all(...requestParams);
    const filledRows = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
           FROM ad_requests WHERE ${requestWhere.join(' AND ')} AND ad_id IS NOT NULL GROUP BY day`,
      )
      .all(...requestParams);
    const impRows = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
           FROM billing_ledger WHERE ${ledgerWhere.join(' AND ')} AND type = 'impression' GROUP BY day`,
      )
      .all(...ledgerParams);
    const clickRows = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
           FROM billing_ledger WHERE ${ledgerWhere.join(' AND ')} AND type = 'click' GROUP BY day`,
      )
      .all(...ledgerParams);
    const costRows = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COALESCE(SUM(media_income_li), 0) AS total
           FROM billing_ledger WHERE ${ledgerWhere.join(' AND ')} GROUP BY day`,
      )
      .all(...ledgerParams);
    const requestSlotRows = db
      .prepare(
        `SELECT s.id AS slotId, s.code AS code, s.name AS name, s.status AS status,
                COUNT(r.id) AS requests,
                COALESCE(SUM(CASE WHEN r.ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filled
           FROM ad_slots s
           LEFT JOIN ad_requests r ON r.slot_id = s.id AND r.member_id = s.member_id
                AND r.created_at >= ? AND r.created_at <= ?
          WHERE s.member_id = ? ${slotId ? 'AND s.id = ?' : ''}
          GROUP BY s.id ORDER BY s.id ASC`,
      )
      .all(range.from, range.to, memberId, ...(slotId ? [slotId] : []));
    const slotLedgerRows = db
      .prepare(
        `SELECT slot_id AS slotId,
                COALESCE(SUM(CASE WHEN type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(gross_li), 0) AS gross,
                COALESCE(SUM(platform_fee_li), 0) AS fee,
                COALESCE(SUM(media_income_li), 0) AS income
           FROM billing_ledger WHERE ${ledgerWhere.join(' AND ')} GROUP BY slot_id`,
      )
      .all(...ledgerParams);
    const slotMoney = new Map(slotLedgerRows.map((row) => [Number(row.slotId), row]));
    const slots = requestSlotRows.map((row) => {
      const extra = slotMoney.get(Number(row.slotId)) || {};
      const reqCount = Number(row.requests);
      const filledCount = Number(row.filled);
      return {
        slotId: Number(row.slotId), code: row.code, name: row.name, status: row.status,
        requests: reqCount, filledRequests: filledCount,
        fillRate: reqCount > 0 ? round2((filledCount / reqCount) * 100) : 0,
        impressions: Number(extra.impressions || 0), clicks: Number(extra.clicks || 0),
        grossLi: Number(extra.gross || 0), platformFeeLi: Number(extra.fee || 0), incomeLi: Number(extra.income || 0),
      };
    });
    return {
      ok: true,
      stats,
      series: buildSeries(range.from, range.to, impRows, clickRows, costRows, reqRows, filledRows),
      slots,
    };
  }

  /* ------------------------------ 增长数据中台 ------------------------------ */

  /**
   * 管理员的经营分析汇总。所有数字都从请求、事件、账本、归因与行为明细实时聚合；
   * 人群标签使用当前有效兴趣分（与线上兴趣衰减规则一致），相似人群仅按兴趣相似度扩展。
   */
  function adminAnalytics(query = {}) {
    const requestedRange = typeof query.range === 'string' && query.range ? query.range : '14d';
    const range = resolveRange({ range: requestedRange });
    const { from, to } = range;
    const reportNow = nowMs();
    const generatedAt = iso(reportNow);
    const overviewInsights = adminOverview().insights;
    const percent = (numerator, denominator) => (denominator > 0 ? round2((numerator / denominator) * 100) : 0);
    const yuanText = (li) => `¥${(Number(li || 0) / 1000).toFixed(3)}`;

    /* ----- 1. 每日经营序列 ----- */
    const days = dayKeys(from, to);
    const dailyMap = new Map(days.map((day) => [day, {
      date: day, requests: 0, filledRequests: 0, impressions: 0, clicks: 0,
      costLi: 0, platformFeeLi: 0, mediaIncomeLi: 0, conversions: 0,
      attributedRevenueLi: 0, attributedOrderPaidLi: 0,
    }]));
    for (const row of db.prepare(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS requests,
              COALESCE(SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filledRequests
         FROM ad_requests WHERE created_at >= ? AND created_at <= ? GROUP BY day`,
    ).all(from, to)) {
      const point = dailyMap.get(row.day);
      if (point) {
        point.requests = Number(row.requests);
        point.filledRequests = Number(row.filledRequests);
      }
    }
    for (const row of db.prepare(
      `SELECT substr(created_at, 1, 10) AS day,
              COALESCE(SUM(CASE WHEN type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
              COALESCE(SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
              COALESCE(SUM(gross_li), 0) AS costLi,
              COALESCE(SUM(platform_fee_li), 0) AS platformFeeLi,
              COALESCE(SUM(media_income_li), 0) AS mediaIncomeLi
         FROM billing_ledger WHERE created_at >= ? AND created_at <= ? GROUP BY day`,
    ).all(from, to)) {
      const point = dailyMap.get(row.day);
      if (point) {
        point.impressions = Number(row.impressions);
        point.clicks = Number(row.clicks);
        point.costLi = Number(row.costLi);
        point.platformFeeLi = Number(row.platformFeeLi);
        point.mediaIncomeLi = Number(row.mediaIncomeLi);
      }
    }
    for (const row of db.prepare(
      `SELECT substr(occurred_at, 1, 10) AS day, COUNT(*) AS conversions,
              COALESCE(SUM(order_amount_li), 0) AS attributedRevenueLi,
              COALESCE(SUM(order_total_li), 0) AS attributedOrderPaidLi
         FROM conversion_events WHERE occurred_at >= ? AND occurred_at <= ? GROUP BY day`,
    ).all(from, to)) {
      const point = dailyMap.get(row.day);
      if (point) {
        point.conversions = Number(row.conversions);
        point.attributedRevenueLi = Number(row.attributedRevenueLi);
        point.attributedOrderPaidLi = Number(row.attributedOrderPaidLi);
      }
    }
    const daily = Array.from(dailyMap.values()).map((point) => ({
      ...point,
      fillRate: percent(point.filledRequests, point.requests),
      ctr: percent(point.clicks, point.impressions),
      cvr: percent(point.conversions, point.clicks),
      roas: point.costLi > 0 ? round2(point.attributedRevenueLi / point.costLi) : 0,
    }));
    const totals = daily.reduce((sum, point) => {
      for (const key of [
        'requests', 'filledRequests', 'impressions', 'clicks', 'costLi',
        'platformFeeLi', 'mediaIncomeLi', 'conversions', 'attributedRevenueLi',
        'attributedOrderPaidLi',
      ]) sum[key] += point[key];
      return sum;
    }, {
      requests: 0, filledRequests: 0, impressions: 0, clicks: 0, costLi: 0,
      platformFeeLi: 0, mediaIncomeLi: 0, conversions: 0, attributedRevenueLi: 0,
      attributedOrderPaidLi: 0,
    });
    const reach = db.prepare(
      `SELECT COUNT(DISTINCT CASE WHEN ad_uid IS NOT NULL THEN ad_uid END) AS reachedUsers
         FROM ad_requests WHERE created_at >= ? AND created_at <= ?`,
    ).get(from, to);
    const stats = {
      ...totals,
      fillRate: percent(totals.filledRequests, totals.requests),
      ctr: percent(totals.clicks, totals.impressions),
      cvr: percent(totals.conversions, totals.clicks),
      roas: totals.costLi > 0 ? round2(totals.attributedRevenueLi / totals.costLi) : 0,
      roiPercent: totals.costLi > 0 ? round2(((totals.attributedRevenueLi - totals.costLi) / totals.costLi) * 100) : 0,
      cpaLi: totals.conversions > 0 ? Math.round(totals.costLi / totals.conversions) : 0,
      aovLi: totals.conversions > 0 ? Math.round(totals.attributedRevenueLi / totals.conversions) : 0,
      rpmLi: totals.impressions > 0 ? Math.round((totals.attributedRevenueLi * 1000) / totals.impressions) : 0,
      averageCpmLi: totals.impressions > 0 ? Math.round((totals.costLi * 1000) / totals.impressions) : 0,
      averageCpcLi: totals.clicks > 0 ? Math.round(totals.costLi / totals.clicks) : 0,
      reachedUsers: Number(reach.reachedUsers || 0),
    };

    /* ----- 2. 转化漏斗与品类经营效率 ----- */
    const funnel = [
      { key: 'requests', label: '广告请求', count: totals.requests },
      { key: 'filled', label: '成功填充', count: totals.filledRequests },
      { key: 'impressions', label: '有效曝光', count: totals.impressions },
      { key: 'clicks', label: '有效点击', count: totals.clicks },
      { key: 'conversions', label: '归因成交', count: totals.conversions },
    ].map((stage, index, list) => ({
      ...stage,
      rateFromPrevious: index === 0 ? 100 : percent(stage.count, list[index - 1].count),
      rateFromStart: percent(stage.count, list[0].count),
    }));
    const byCategory = db.prepare(
      `SELECT COALESCE(NULLIF(a.category, ''), '其他') AS category,
              COUNT(DISTINCT l.ad_id) AS ads,
              COALESCE(SUM(CASE WHEN l.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
              COALESCE(SUM(CASE WHEN l.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
              COALESCE(SUM(l.gross_li), 0) AS costLi,
              COALESCE(SUM(l.media_income_li), 0) AS mediaIncomeLi
         FROM billing_ledger l JOIN ads a ON a.id = l.ad_id
        WHERE l.created_at >= ? AND l.created_at <= ?
        GROUP BY category ORDER BY costLi DESC, impressions DESC`,
    ).all(from, to).map((row) => ({
      category: row.category, ads: Number(row.ads), impressions: Number(row.impressions),
      clicks: Number(row.clicks), costLi: Number(row.costLi), mediaIncomeLi: Number(row.mediaIncomeLi),
      conversions: 0, attributedRevenueLi: 0,
    }));
    const categoryIndex = new Map(byCategory.map((item) => [item.category, item]));
    for (const row of db.prepare(
      `SELECT COALESCE(NULLIF(a.category, ''), '其他') AS category, COUNT(*) AS conversions,
              COALESCE(SUM(c.order_amount_li), 0) AS attributedRevenueLi
         FROM conversion_events c JOIN ads a ON a.id = c.ad_id
        WHERE c.occurred_at >= ? AND c.occurred_at <= ? GROUP BY category`,
    ).all(from, to)) {
      const item = categoryIndex.get(row.category);
      if (item) {
        item.conversions = Number(row.conversions);
        item.attributedRevenueLi = Number(row.attributedRevenueLi);
      }
    }
    for (const item of byCategory) {
      item.ctr = percent(item.clicks, item.impressions);
      item.cvr = percent(item.conversions, item.clicks);
      item.ctrFromStart = percent(item.clicks, totals.impressions);
      item.cvrFromClick = item.cvr;
      item.roas = item.costLi > 0 ? round2(item.attributedRevenueLi / item.costLi) : 0;
      item.cpaLi = item.conversions > 0 ? Math.round(item.costLi / item.conversions) : 0;
    }

    const advertisers = db.prepare(
      `SELECT adv.id AS advertiserId, adv.shop_name AS shopName,
              COUNT(DISTINCT l.ad_id) AS ads,
              COALESCE(SUM(CASE WHEN l.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
              COALESCE(SUM(CASE WHEN l.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
              COALESCE(SUM(l.gross_li), 0) AS costLi
         FROM billing_ledger l JOIN advertiser_accounts adv ON adv.id = l.advertiser_id
        WHERE l.created_at >= ? AND l.created_at <= ? GROUP BY adv.id`,
    ).all(from, to).map((row) => ({
      advertiserId: Number(row.advertiserId), shopName: row.shopName, ads: Number(row.ads),
      impressions: Number(row.impressions), clicks: Number(row.clicks), costLi: Number(row.costLi),
      conversions: 0, attributedRevenueLi: 0,
    }));
    const advertiserIndex = new Map(advertisers.map((item) => [item.advertiserId, item]));
    for (const row of db.prepare(
      `SELECT advertiser_id AS advertiserId, COUNT(*) AS conversions,
              COALESCE(SUM(order_amount_li), 0) AS attributedRevenueLi
         FROM conversion_events WHERE occurred_at >= ? AND occurred_at <= ? GROUP BY advertiser_id`,
    ).all(from, to)) {
      const item = advertiserIndex.get(Number(row.advertiserId));
      if (item) {
        item.conversions = Number(row.conversions);
        item.attributedRevenueLi = Number(row.attributedRevenueLi);
      }
    }
    for (const item of advertisers) {
      item.ctr = percent(item.clicks, item.impressions);
      item.cvr = percent(item.conversions, item.clicks);
      item.roas = item.costLi > 0 ? round2(item.attributedRevenueLi / item.costLi) : 0;
    }
    advertisers.sort((a, b) => b.attributedRevenueLi - a.attributedRevenueLi || b.costLi - a.costLi);

    const adsRanking = db.prepare(
      `SELECT a.id AS adId, a.title, a.status, a.category, adv.shop_name AS shopName,
              COALESCE(SUM(CASE WHEN l.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
              COALESCE(SUM(CASE WHEN l.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
              COALESCE(SUM(l.gross_li), 0) AS costLi
         FROM billing_ledger l JOIN ads a ON a.id = l.ad_id
         JOIN advertiser_accounts adv ON adv.id = l.advertiser_id
        WHERE l.created_at >= ? AND l.created_at <= ? GROUP BY a.id`,
    ).all(from, to).map((row) => ({
      adId: Number(row.adId), title: row.title, status: row.status, category: row.category,
      shopName: row.shopName, impressions: Number(row.impressions), clicks: Number(row.clicks),
      costLi: Number(row.costLi), conversions: 0, attributedRevenueLi: 0,
    }));
    const adIndex = new Map(adsRanking.map((item) => [item.adId, item]));
    for (const row of db.prepare(
      `SELECT ad_id AS adId, COUNT(*) AS conversions,
              COALESCE(SUM(order_amount_li), 0) AS attributedRevenueLi
         FROM conversion_events WHERE occurred_at >= ? AND occurred_at <= ? GROUP BY ad_id`,
    ).all(from, to)) {
      const item = adIndex.get(Number(row.adId));
      if (item) {
        item.conversions = Number(row.conversions);
        item.attributedRevenueLi = Number(row.attributedRevenueLi);
      }
    }
    for (const item of adsRanking) {
      item.ctr = percent(item.clicks, item.impressions);
      item.cvr = percent(item.conversions, item.clicks);
      item.roas = item.costLi > 0 ? round2(item.attributedRevenueLi / item.costLi) : 0;
    }
    adsRanking.sort((a, b) => b.attributedRevenueLi - a.attributedRevenueLi || b.roas - a.roas);

    /* ----- 3. 人群画像、人群包表现与相似人群扩展 ----- */
    const profiles = interests.listProfiles('');
    const profileByUid = new Map(profiles.map((profile) => [profile.adUid, profile]));
    const interestMatrix = new Map();
    for (const row of db.prepare('SELECT ad_uid, tag, score, updated_at FROM user_interests').all()) {
      const current = Number(effectiveScore(row.score, row.updated_at, reportNow)) || 0;
      if (current <= 0) continue;
      if (!interestMatrix.has(row.ad_uid)) interestMatrix.set(row.ad_uid, new Map());
      interestMatrix.get(row.ad_uid).set(row.tag, current);
    }
    const userPerformance = new Map();
    const performanceOf = (adUid) => {
      if (!userPerformance.has(adUid)) {
        userPerformance.set(adUid, {
          requests: 0, filledRequests: 0, impressions: 0, clicks: 0,
          conversions: 0, costLi: 0, attributedRevenueLi: 0,
        });
      }
      return userPerformance.get(adUid);
    };
    for (const row of db.prepare(
      `SELECT r.ad_uid AS adUid, COUNT(DISTINCT r.id) AS requests,
              COUNT(DISTINCT CASE WHEN r.ad_id IS NOT NULL THEN r.id END) AS filledRequests,
              COUNT(DISTINCT CASE WHEN e.type = 'impression' AND e.billable = 1 THEN e.id END) AS impressions,
              COUNT(DISTINCT CASE WHEN e.type = 'click' AND e.billable = 1 THEN e.id END) AS clicks
         FROM ad_requests r LEFT JOIN ad_events e ON e.request_id = r.id
        WHERE r.created_at >= ? AND r.created_at <= ? AND r.ad_uid IS NOT NULL
        GROUP BY r.ad_uid`,
    ).all(from, to)) {
      const item = performanceOf(row.adUid);
      item.requests = Number(row.requests);
      item.filledRequests = Number(row.filledRequests);
      item.impressions = Number(row.impressions);
      item.clicks = Number(row.clicks);
    }
    for (const row of db.prepare(
      `SELECT r.ad_uid AS adUid, COALESCE(SUM(l.gross_li), 0) AS costLi
         FROM billing_ledger l JOIN ad_events e ON e.id = l.ad_event_id
         JOIN ad_requests r ON r.id = e.request_id
        WHERE l.created_at >= ? AND l.created_at <= ? AND r.ad_uid IS NOT NULL GROUP BY r.ad_uid`,
    ).all(from, to)) {
      performanceOf(row.adUid).costLi = Number(row.costLi);
    }
    for (const row of db.prepare(
      `SELECT r.ad_uid AS adUid, COUNT(*) AS conversions,
              COALESCE(SUM(c.order_amount_li), 0) AS attributedRevenueLi
         FROM conversion_events c JOIN ad_events ce ON ce.id = c.click_event_id
         JOIN ad_requests r ON r.id = ce.request_id
        WHERE c.occurred_at >= ? AND c.occurred_at <= ? AND r.ad_uid IS NOT NULL GROUP BY r.ad_uid`,
    ).all(from, to)) {
      const item = performanceOf(row.adUid);
      item.conversions = Number(row.conversions);
      item.attributedRevenueLi = Number(row.attributedRevenueLi);
    }
    const profiledUsers = profiles.filter((profile) => profile.tagCount > 0 && profile.topTag && profile.topScore > 0);
    const emptyProfiles = profiles.length - profiledUsers.length;
    const byTopTag = new Map();
    for (const profile of profiledUsers) {
      if (!byTopTag.has(profile.topTag)) byTopTag.set(profile.topTag, []);
      byTopTag.get(profile.topTag).push(profile);
    }
    const categoryOrder = ['美妆个护', '数码家电', '服饰鞋包', '食品生鲜', '家居生活', '运动户外'];
    const rawSegments = Array.from(byTopTag.entries()).map(([tag, members]) => {
      const perf = members.reduce((sum, member) => {
        const item = performanceOf(member.adUid);
        for (const key of Object.keys(sum)) sum[key] += item[key];
        return sum;
      }, { requests: 0, filledRequests: 0, impressions: 0, clicks: 0, conversions: 0, costLi: 0, attributedRevenueLi: 0 });
      const averageTopScore = members.reduce((sum, member) => sum + Number(member.topScore), 0) / members.length;
      return {
        tag, name: tag, users: members.length,
        sharePercent: round2((members.length / Math.max(1, profiledUsers.length)) * 100),
        averageTopScore: round2(averageTopScore),
        ...perf,
        ctr: percent(perf.clicks, perf.impressions),
        cvr: percent(perf.conversions, perf.clicks),
        roas: perf.costLi > 0 ? round2(perf.attributedRevenueLi / perf.costLi) : 0,
        cpaLi: perf.conversions > 0 ? Math.round(perf.costLi / perf.conversions) : 0,
        valuePerUserLi: Math.round(perf.attributedRevenueLi / Math.max(1, members.length)),
        members: members.map((member) => ({
          adUid: member.adUid, nickname: member.nickname, avatarColor: member.avatarColor,
          topScore: round2(member.topScore),
        })),
      };
    });
    const segments = rawSegments.sort((a, b) => {
      const rank = (tag) => (categoryOrder.includes(tag) ? categoryOrder.indexOf(tag) : 99);
      return rank(a.tag) - rank(b.tag) || b.users - a.users;
    });

    const lookalike = {
      method: 'interest_affinity',
      title: '兴趣相似人群扩展',
      explanation: '以主兴趣落在该品类的高意愿用户为种子，对非种子用户按“该品类有效兴趣分 / 全部有效兴趣分”计算相似度，从高到低扩展；相似度越高，越适合作为下一轮触达候选。',
      byCategory: segments.map((segment) => {
        const candidates = [];
        for (const profile of profiledUsers) {
          if (profile.topTag === segment.tag) continue;
          const matrix = interestMatrix.get(profile.adUid);
          if (!matrix) continue;
          let total = 0;
          for (const value of matrix.values()) total += value;
          const affinity = total > 0 ? (matrix.get(segment.tag) || 0) / total : 0;
          if (affinity > 0.02) {
            candidates.push({
              adUid: profile.adUid, nickname: profile.nickname, avatarColor: profile.avatarColor,
              topTag: profile.topTag, topScore: round2(profile.topScore),
              similarityPercent: round2(affinity * 100),
              reason: `主兴趣为${profile.topTag}，同时对${segment.tag}有${round2(affinity * 100)}%的有效兴趣占比`,
            });
          }
        }
        candidates.sort((a, b) => b.similarityPercent - a.similarityPercent || b.topScore - a.topScore);
        const expandedUsers = candidates.slice(0, Math.max(3, Math.ceil(segment.users * 0.6)));
        return {
          category: segment.tag, seedUsers: segment.users, expandedCount: expandedUsers.length,
          candidates: expandedUsers,
        };
      }),
    };
    const audience = {
      totalUsers: profiles.length,
      profiledUsers: profiledUsers.length,
      emptyProfiles,
      coveragePercent: percent(profiledUsers.length, profiles.length),
      segments,
    };

    /* ----- 4. 活跃用户回访留存队列（行为活跃口径，D1 / D3 / D7） ----- */
    const activeByDay = new Map();
    for (const row of db.prepare(
      `SELECT ad_uid AS adUid, substr(occurred_at, 1, 10) AS day
         FROM behavior_events WHERE ad_uid IS NOT NULL GROUP BY ad_uid, day`,
    ).all()) {
      if (!activeByDay.has(row.day)) activeByDay.set(row.day, new Set());
      activeByDay.get(row.day).add(row.adUid);
    }
    const todayKey = generatedAt.slice(0, 10);
    const offsets = [1, 3, 7];
    const cohorts = days.map((day) => {
      const cohort = activeByDay.get(day) || new Set();
      const item = { date: day, activeUsers: cohort.size };
      for (const offset of offsets) {
        const targetDate = iso(Date.parse(`${day}T00:00:00.000Z`) + offset * DAY_MS).slice(0, 10);
        const eligible = targetDate <= todayKey;
        const retainedSet = activeByDay.get(targetDate) || new Set();
        let retained = 0;
        for (const adUid of cohort) if (retainedSet.has(adUid)) retained += 1;
        item[`eligibleD${offset}`] = eligible;
        item[`d${offset}`] = eligible ? retained : null;
        item[`d${offset}Rate`] = eligible && cohort.size > 0 ? round2((retained / cohort.size) * 100) : null;
      }
      return item;
    });
    const retentionAverages = {};
    for (const offset of offsets) {
      let eligibleUsers = 0;
      let retainedUsers = 0;
      let eligibleCohorts = 0;
      for (const cohort of cohorts) {
        if (!cohort[`eligibleD${offset}`] || cohort.activeUsers === 0) continue;
        eligibleCohorts += 1;
        eligibleUsers += cohort.activeUsers;
        retainedUsers += Number(cohort[`d${offset}`] || 0);
      }
      retentionAverages[`d${offset}`] = {
        retainedUsers, eligibleUsers, eligibleCohorts,
        rate: eligibleUsers > 0 ? round2((retainedUsers / eligibleUsers) * 100) : null,
      };
    }
    const retention = {
      metric: 'behavior_active_users',
      definition: '以近 14 天每个自然日的橙淘行为活跃用户为队列（浏览、搜索、加购或下单），分别观察第 1 / 3 / 7 个自然日是否再次活跃；未到达观察日的队列不参与均值。',
      offsets,
      cohorts,
      averages: retentionAverages,
    };

    /* ----- 5. 由真实指标触发的经营建议 ----- */
    const recommendations = [];
    const starredSegments = segments.filter((item) => item.conversions > 0 && item.costLi > 0)
      .slice().sort((a, b) => b.attributedRevenueLi - a.attributedRevenueLi || b.roas - a.roas);
    const bestSegment = starredSegments[0];
    if (bestSegment) {
      recommendations.push({
        id: 'scale-best-segment', tone: 'growth', priority: '高', icon: 'trend',
        title: `加码「${bestSegment.name}」高价值人群`,
        evidence: `${bestSegment.users} 位主兴趣用户贡献 ${yuanText(bestSegment.attributedRevenueLi)} 归因成交、${bestSegment.conversions} 笔转化，ROAS ${bestSegment.roas.toFixed(2)}x、转化率 ${bestSegment.cvr.toFixed(2)}%。`,
        action: `为「${bestSegment.name}」主推计划保留核心预算，并叠加其相似人群扩展包做渐进放量；对新扩展用户先以 10%~15% 预算小流量测试。`,
        metric: `ROAS ${bestSegment.roas.toFixed(2)}x`,
      });
    }
    const topCategory = byCategory.filter((item) => item.conversions > 0 && item.costLi > 0)
      .slice().sort((a, b) => b.roas - a.roas)[0];
    if (topCategory) {
      recommendations.push({
        id: 'rebalance-category', tone: 'budget', priority: '高', icon: 'layers',
        title: `预算向「${topCategory.category}」倾斜`,
        evidence: `该品类消耗 ${yuanText(topCategory.costLi)}，带来 ${yuanText(topCategory.attributedRevenueLi)} 归因成交，ROAS ${topCategory.roas.toFixed(2)}x，为全站效率最高的品类。`,
        action: '将低转化品类 10% 左右的尾部预算迁移至该品类，同时保留品牌型广告的基础曝光，避免过度集中。',
        metric: `ROAS ${topCategory.roas.toFixed(2)}x`,
      });
    }
    const activeAds = adsRanking.filter((item) => item.status === 'active' && item.costLi > 0);
    const weakestAd = activeAds.slice().sort((a, b) => a.roas - b.roas || b.costLi - a.costLi)[0];
    if (weakestAd) {
      recommendations.push({
        id: 'refresh-low-roas-ad', tone: 'efficiency', priority: '中', icon: 'spark',
        title: `优化低效素材：${weakestAd.title}`,
        evidence: `该在投计划消耗 ${yuanText(weakestAd.costLi)}，归因成交 ${yuanText(weakestAd.attributedRevenueLi)}，ROAS ${weakestAd.roas.toFixed(2)}x，点击率 ${weakestAd.ctr.toFixed(2)}%。`,
        action: '对首图、前 3 秒卖点和行动按钮做单变量 A/B 测试；若连续一个观察周期仍低于组合均值，则下调出价或暂停低效素材。',
        metric: `ROAS ${weakestAd.roas.toFixed(2)}x`,
      });
    }
    const experiments = overviewInsights.experiments;
    const conversionLift = experiments.lift.conversionRatePercent;
    recommendations.push({
      id: 'keep-experiment-learning', tone: 'experiment', priority: '中', icon: 'flask',
      title: conversionLift !== null && conversionLift !== undefined
        ? `保留个性化实验组，并继续积累对照样本`
        : '继续运行对照组，暂不扩大实验结论',
      evidence: conversionLift !== null && conversionLift !== undefined
        ? `近 14 日实验组点击转化率较对照组 ${conversionLift >= 0 ? '高' : '低'} ${Math.abs(conversionLift).toFixed(2)}%，千人成交额变化 ${experiments.lift.revenuePerMillePercent === null ? '样本不足' : `${experiments.lift.revenuePerMillePercent >= 0 ? '+' : ''}${experiments.lift.revenuePerMillePercent.toFixed(2)}%`}。`
        : '当前对照组或实验组的点击样本不足，Lift 暂不可计算。',
      action: `保持 ${experiments.config.holdoutPercent}% 对照流量与固定分桶盐值，发布新素材时优先复用实验框架；当样本量充足后再决定是否调整灰度比例。`,
      metric: conversionLift === null || conversionLift === undefined ? '观察中' : `CVR Lift ${conversionLift >= 0 ? '+' : ''}${conversionLift.toFixed(2)}%`,
    });
    const excludedFrequency = Number(overviewInsights.decisions.excluded.frequencyCap || 0);
    recommendations.push({
      id: 'manage-frequency', tone: 'retention', priority: '中', icon: 'shield',
      title: '用频控与相似扩展平衡触达和疲劳',
      evidence: `近 14 日累计排除 ${excludedFrequency} 次超频候选曝光；当前频控上限 ${overviewInsights.decisions.config.frequencyCap} 次 / ${overviewInsights.decisions.config.frequencyWindowHours} 小时。`,
      action: '保持频控上限，对已多次曝光但未点击的人群暂停重复触达，预算转向同品类的相似人群与高意向种子人群。',
      metric: `${overviewInsights.decisions.config.frequencyCap} 次 / ${overviewInsights.decisions.config.frequencyWindowHours}h`,
    });

    return {
      ok: true,
      generatedAt,
      range: { range: range.range, from, to, days: days.length },
      stats,
      funnel,
      daily,
      byCategory,
      advertisers,
      adsRanking,
      audience,
      lookalike,
      retention,
      experiments,
      decisions: overviewInsights.decisions,
      recommendations,
      experimentRange: { from: overviewInsights.from, to: overviewInsights.to, days: overviewInsights.rangeDays },
    };
  }

  /* ------------------------------ 管理员总览 ------------------------------ */

  function buildAdminInsights(stamp, todayStart) {
    const rangeDays = 14;
    const todayStartMs = Date.parse(todayStart);
    const fromIso = iso(todayStartMs - (rangeDays - 1) * DAY_MS);
    const daily = dayKeys(fromIso, stamp).map((day) => ({
      date: day, requests: 0, filledRequests: 0, impressions: 0, clicks: 0,
      grossLi: 0, platformFeeLi: 0, mediaIncomeLi: 0, conversions: 0, attributedRevenueLi: 0,
    }));
    const byDay = new Map(daily.map((point) => [point.date, point]));

    const requestRows = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS requests,
                COALESCE(SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filledRequests
           FROM ad_requests WHERE created_at >= ? AND created_at <= ? GROUP BY day`,
      )
      .all(fromIso, stamp);
    for (const row of requestRows) {
      const point = byDay.get(row.day);
      if (!point) continue;
      point.requests = Number(row.requests);
      point.filledRequests = Number(row.filledRequests);
    }

    const ledgerRows = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day,
                COALESCE(SUM(CASE WHEN type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(gross_li), 0) AS grossLi,
                COALESCE(SUM(platform_fee_li), 0) AS platformFeeLi,
                COALESCE(SUM(media_income_li), 0) AS mediaIncomeLi
           FROM billing_ledger WHERE created_at >= ? AND created_at <= ? GROUP BY day`,
      )
      .all(fromIso, stamp);
    for (const row of ledgerRows) {
      const point = byDay.get(row.day);
      if (!point) continue;
      point.impressions = Number(row.impressions);
      point.clicks = Number(row.clicks);
      point.grossLi = Number(row.grossLi);
      point.platformFeeLi = Number(row.platformFeeLi);
      point.mediaIncomeLi = Number(row.mediaIncomeLi);
    }
    const conversionRows = db
      .prepare(
        `SELECT substr(occurred_at, 1, 10) AS day, COUNT(*) AS conversions,
                COALESCE(SUM(order_amount_li), 0) AS revenue
           FROM conversion_events WHERE occurred_at >= ? AND occurred_at <= ? GROUP BY day`,
      )
      .all(fromIso, stamp);
    for (const row of conversionRows) {
      const point = byDay.get(row.day);
      if (!point) continue;
      point.conversions = Number(row.conversions);
      point.attributedRevenueLi = Number(row.revenue);
    }

    const byCategory = db
      .prepare(
        `SELECT COALESCE(NULLIF(a.category, ''), '其他') AS category,
                COUNT(DISTINCT l.ad_id) AS ads,
                COALESCE(SUM(CASE WHEN l.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN l.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(l.gross_li), 0) AS grossLi,
                COALESCE(SUM(l.media_income_li), 0) AS mediaIncomeLi
            FROM billing_ledger l JOIN ads a ON a.id = l.ad_id
           WHERE l.created_at >= ? AND l.created_at <= ?
          GROUP BY category ORDER BY grossLi DESC, impressions DESC`,
      )
      .all(fromIso, stamp)
      .map((row) => ({
        category: row.category, ads: Number(row.ads), impressions: Number(row.impressions),
        clicks: Number(row.clicks), grossLi: Number(row.grossLi), mediaIncomeLi: Number(row.mediaIncomeLi),
        conversions: 0, attributedRevenueLi: 0,
      }));
    const convByCategory = new Map(
      db.prepare(
        `SELECT COALESCE(NULLIF(a.category, ''), '其他') AS category, COUNT(*) AS conversions,
                COALESCE(SUM(c.order_amount_li), 0) AS revenue
           FROM conversion_events c JOIN ads a ON a.id = c.ad_id
          WHERE c.occurred_at >= ? AND c.occurred_at <= ? GROUP BY category`,
      ).all(fromIso, stamp).map((row) => [row.category, row]),
    );
    for (const item of byCategory) {
      const conv = convByCategory.get(item.category);
      item.conversions = Number(conv ? conv.conversions : 0);
      item.attributedRevenueLi = Number(conv ? conv.revenue : 0);
    }

    function experimentReport() {
      const blank = (group) => ({
        group, requests: 0, filledRequests: 0, fillRate: 0, impressions: 0, clicks: 0,
        ctr: 0, conversions: 0, conversionRate: 0, attributedRevenueLi: 0, revenuePerMilleLi: 0,
      });
      const groups = { treatment: blank('treatment'), control: blank('control'), guest: blank('guest') };
      const keyOf = (value) => (value === null || value === undefined || value === '' ? 'guest' : value);
      const reqRows = db.prepare(
        `SELECT COALESCE(experiment_group, 'guest') AS grp, COUNT(*) AS requests,
                COALESCE(SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filled
           FROM ad_requests WHERE created_at >= ? AND created_at <= ? GROUP BY grp`,
      ).all(fromIso, stamp);
      for (const row of reqRows) {
        const item = groups[keyOf(row.grp)];
        if (!item) continue;
        item.requests = Number(row.requests);
        item.filledRequests = Number(row.filled);
        item.fillRate = item.requests > 0 ? round2((item.filledRequests / item.requests) * 100) : 0;
      }
      const eventRows = db.prepare(
        `SELECT COALESCE(r.experiment_group, 'guest') AS grp,
                COALESCE(SUM(CASE WHEN e.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN e.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks
           FROM ad_events e JOIN ad_requests r ON r.id = e.request_id
          WHERE e.billable = 1 AND e.created_at >= ? AND e.created_at <= ? GROUP BY grp`,
      ).all(fromIso, stamp);
      for (const row of eventRows) {
        const item = groups[keyOf(row.grp)];
        if (!item) continue;
        item.impressions = Number(row.impressions);
        item.clicks = Number(row.clicks);
        item.ctr = item.impressions > 0 ? round2((item.clicks / item.impressions) * 100) : 0;
      }
      const convRows = db.prepare(
        `SELECT COALESCE(r.experiment_group, 'guest') AS grp, COUNT(*) AS conversions,
                COALESCE(SUM(c.order_amount_li), 0) AS revenue
           FROM conversion_events c
           JOIN ad_events ce ON ce.id = c.click_event_id
           JOIN ad_requests r ON r.id = ce.request_id
          WHERE c.occurred_at >= ? AND c.occurred_at <= ? GROUP BY grp`,
      ).all(fromIso, stamp);
      for (const row of convRows) {
        const item = groups[keyOf(row.grp)];
        if (!item) continue;
        item.conversions = Number(row.conversions);
        item.attributedRevenueLi = Number(row.revenue);
      }
      for (const item of Object.values(groups)) {
        item.conversionRate = item.clicks > 0 ? round2((item.conversions / item.clicks) * 100) : 0;
        item.revenuePerMilleLi = item.impressions > 0 ? Math.round((item.attributedRevenueLi * 1000) / item.impressions) : 0;
      }
      const treatment = groups.treatment;
      const control = groups.control;
      const lift = (a, b) => (b > 0 ? round2(((a - b) / b) * 100) : null);
      return {
        groups: [treatment, control, groups.guest],
        lift: {
          conversionRatePercent: lift(treatment.conversionRate, control.conversionRate),
          revenuePerMillePercent: lift(treatment.revenuePerMilleLi, control.revenuePerMilleLi),
        },
        config: { holdoutPercent: holdoutRatio, saltVersion: experimentSalt },
      };
    }

    function decisionReport() {
      const reasons = {};
      const excluded = { frequencyCap: 0, sessionSameAd: 0, sessionSameAdvertiser: 0 };
      const rows = db.prepare(
        `SELECT decision_reason AS reason, decision_detail_json AS detail FROM ad_requests
          WHERE created_at >= ? AND created_at <= ?`,
      ).all(fromIso, stamp);
      for (const row of rows) {
        const key = row.reason || 'filled';
        reasons[key] = (reasons[key] || 0) + 1;
        const detail = safeParse(row.detail, {});
        if (detail && detail.excluded && typeof detail.excluded === 'object') {
          excluded.frequencyCap += Number(detail.excluded.frequencyCap) || 0;
          excluded.sessionSameAd += Number(detail.excluded.sessionSameAd) || 0;
          excluded.sessionSameAdvertiser += Number(detail.excluded.sessionSameAdvertiser) || 0;
        }
      }
      return {
        reasons,
        excluded,
        config: {
          frequencyCap: frequencyLimit,
          frequencyWindowHours: Math.round((frequencyWindow / (60 * 60 * 1000)) * 100) / 100,
          attributionWindowDays: Math.round((attributionWindow / DAY_MS) * 100) / 100,
        },
      };
    }

    const experiments = experimentReport();
    const decisions = decisionReport();
    return { rangeDays, from: fromIso, to: stamp, daily, byCategory, experiments, decisions };
  }

  function adminOverview() {
    const ms = nowMs();
    const stamp = iso(ms);
    const todayStart = iso(Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate()));
    const members = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active,
                COALESCE(SUM(CASE WHEN type = 'ecommerce' THEN 1 ELSE 0 END), 0) AS ecommerce,
                COALESCE(SUM(CASE WHEN type = 'media' THEN 1 ELSE 0 END), 0) AS media
           FROM members`,
      )
      .get();
    const statusRows = db.prepare('SELECT status, COUNT(*) AS total FROM ads GROUP BY status').all();
    const adCounts = {
      draft: 0, pending: 0, active: 0, rejected: 0, paused: 0, exhausted: 0, ended: 0, taken_down: 0,
    };
    for (const row of statusRows) adCounts[row.status] = Number(row.total);
    const adStatuses = ['active', 'pending', 'rejected', 'paused', 'exhausted', 'ended', 'taken_down', 'draft'];
    const pendingAds = db
      .prepare(
        `SELECT a.id, a.title, a.status, a.budget_li, a.cpm_li, a.cpc_li, a.updated_at, adv.shop_name
           FROM ads a JOIN advertiser_accounts adv ON adv.id = a.advertiser_id
          WHERE a.status = 'pending' ORDER BY a.submitted_at ASC, a.id ASC LIMIT 5`,
      )
      .all()
      .map((row) => ({
        id: Number(row.id), title: row.title, status: row.status, shopName: row.shop_name,
        budgetLi: Number(row.budget_li), cpmLi: Number(row.cpm_li), cpcLi: Number(row.cpc_li), updatedAt: row.updated_at,
      }));
    const requests = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filled
           FROM ad_requests`,
      )
      .get();
    const todayReq = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN ad_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS filled
           FROM ad_requests WHERE created_at >= ?`,
      )
      .get(todayStart);
    const money = db
      .prepare(
        `SELECT COUNT(*) AS ledgerCount,
                COALESCE(SUM(gross_li), 0) AS gross, COALESCE(SUM(platform_fee_li), 0) AS fee,
                COALESCE(SUM(media_income_li), 0) AS media,
                COALESCE(SUM(CASE WHEN type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END), 0) AS clicks
           FROM billing_ledger`,
      )
      .get();
    const todayMoney = db
      .prepare(
        `SELECT COALESCE(SUM(gross_li), 0) AS gross, COALESCE(SUM(platform_fee_li), 0) AS fee,
                COALESCE(SUM(media_income_li), 0) AS media,
                COALESCE(SUM(CASE WHEN type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END), 0) AS clicks
           FROM billing_ledger WHERE created_at >= ?`,
      )
      .get(todayStart);
    const conversionTotals = db
      .prepare('SELECT COUNT(*) AS total, COALESCE(SUM(order_amount_li), 0) AS revenue FROM conversion_events')
      .get();
    const settlement = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN status = 'pending' THEN net_li ELSE 0 END), 0) AS pending,
                COALESCE(SUM(CASE WHEN status = 'settled' THEN net_li ELSE 0 END), 0) AS settled
           FROM settlements`,
      )
      .get();
    const counts = db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM advertiser_accounts) AS advertisers,
                (SELECT COUNT(*) FROM publisher_accounts) AS publishers,
                (SELECT COUNT(*) FROM wx_users) AS wxUsers,
                (SELECT COUNT(*) FROM settlements) AS settlements,
                (SELECT COUNT(*) FROM settlements WHERE status = 'pending') AS pendingSettlements`,
      )
      .get();
    const totalRequests = Number(requests.total);
    const filledRequests = Number(requests.filled);
    const impressions = Number(money.impressions);
    const clicks = Number(money.clicks);
    const grossLi = Number(money.gross);
    const feeLi = Number(money.fee);
    const mediaIncomeLi = Number(money.media);
    const settledLi = Number(settlement.settled);
    return {
      ok: true,
      generatedAt: stamp,
      members: {
        total: Number(members.total), active: Number(members.active),
        ecommerce: Number(members.ecommerce), media: Number(members.media),
      },
      ads: { total: Object.values(adCounts).reduce((sum, value) => sum + value, 0), counts: adCounts, pendingQueue: pendingAds },
      requests: {
        total: totalRequests, filled: filledRequests,
        fillRate: totalRequests > 0 ? round2((filledRequests / totalRequests) * 100) : 0,
        today: Number(todayReq.total),
        todayFilled: Number(todayReq.filled),
      },
      events: {
        impressions, clicks,
        ctr: impressions > 0 ? round2((clicks / impressions) * 100) : 0,
        todayImpressions: Number(todayMoney.impressions),
        todayClicks: Number(todayMoney.clicks),
      },
      finance: {
        grossLi, platformFeeLi: feeLi, mediaIncomeLi,
        settledLi, pendingSettlementLi: Number(settlement.pending),
        unsettledLi: mediaIncomeLi - settledLi,
        todayGrossLi: Number(todayMoney.gross),
        ledgerCount: Number(money.ledgerCount),
        feeBps: commissionBps,
        conversions: Number(conversionTotals.total),
        attributedRevenueLi: Number(conversionTotals.revenue),
        roas: grossLi > 0 ? round2(Number(conversionTotals.revenue) / grossLi) : 0,
      },
      counts: {
        advertisers: Number(counts.advertisers), publishers: Number(counts.publishers),
        wxUsers: Number(counts.wxUsers), settlements: Number(counts.settlements),
        pendingSettlements: Number(counts.pendingSettlements),
      },
      insights: buildAdminInsights(stamp, todayStart),
    };
  }

  /* ------------------------------ 结算 ------------------------------ */

  function serializeSettlement(row) {
    return {
      id: Number(row.id),
      memberId: Number(row.member_id),
      memberCode: row.member_code || '',
      memberName: row.member_name || '',
      periodStart: row.period_start,
      periodEnd: row.period_end,
      impressions: Number(row.impressions),
      clicks: Number(row.clicks),
      grossLi: Number(row.gross_li),
      feeLi: Number(row.fee_li),
      netLi: Number(row.net_li),
      status: row.status,
      createdBy: row.created_by === null ? null : Number(row.created_by),
      createdByName: row.created_by_name || '',
      createdAt: row.created_at,
      settledAt: row.settled_at || null,
      settledBy: row.settled_by === null ? null : Number(row.settled_by),
      settledByName: row.settled_by_name || '',
    };
  }

  const SETTLEMENT_SELECT = `
    SELECT st.*, m.code AS member_code, m.name AS member_name,
           ca.display_name AS created_by_name, sa.display_name AS settled_by_name
      FROM settlements st
      JOIN members m ON m.id = st.member_id
      LEFT JOIN platform_admins ca ON ca.id = st.created_by
      LEFT JOIN platform_admins sa ON sa.id = st.settled_by
  `;

  function getSettlementRow(id) {
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) throw new MockError(404, 'settlement_not_found', '结算单不存在');
    return db.prepare(`${SETTLEMENT_SELECT} WHERE st.id = ?`).get(numericId);
  }

  function listAdminSettlements(query = {}) {
    const where = [];
    const params = [];
    if (query.member !== undefined && query.member !== '') {
      const value = String(query.member).trim();
      if (/^\d+$/.test(value)) {
        where.push('st.member_id = ?');
        params.push(Number(value));
      } else {
        where.push('(m.code = ? OR m.name = ?)');
        params.push(value, value);
      }
    }
    if (query.status !== undefined && query.status !== '') {
      if (!['pending', 'settled'].includes(query.status)) throw new MockError(400, 'invalid_request', '结算状态无效');
      where.push('st.status = ?');
      params.push(query.status);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db.prepare(`${SETTLEMENT_SELECT} ${whereSql} ORDER BY st.id DESC LIMIT 200`).all(...params);
    const totals = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN st.status = 'pending' THEN st.net_li ELSE 0 END), 0) AS pending,
                COALESCE(SUM(CASE WHEN st.status = 'settled' THEN st.net_li ELSE 0 END), 0) AS settled,
                COUNT(*) AS total
           FROM settlements st JOIN members m ON m.id = st.member_id ${whereSql}`,
      )
      .get(...params);
    return {
      ok: true,
      settlements: rows.map(serializeSettlement),
      summary: {
        total: Number(totals.total),
        pendingNetLi: Number(totals.pending),
        settledNetLi: Number(totals.settled),
      },
    };
  }

  function listPublisherSettlements(user, query = {}) {
    const memberId = Number(user && user.publisher && user.publisher.memberId);
    if (!memberId) throw new MockError(403, 'publisher_required', '当前账号尚未开通广告位提供者身份');
    const where = ['st.member_id = ?'];
    const params = [memberId];
    if (query.status !== undefined && query.status !== '') {
      if (!['pending', 'settled'].includes(query.status)) throw new MockError(400, 'invalid_request', '结算状态无效');
      where.push('st.status = ?');
      params.push(query.status);
    }
    const rows = db
      .prepare(`${SETTLEMENT_SELECT} WHERE ${where.join(' AND ')} ORDER BY st.id DESC LIMIT 200`)
      .all(...params);
    const totals = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN status = 'pending' THEN net_li ELSE 0 END), 0) AS pending,
                COALESCE(SUM(CASE WHEN status = 'settled' THEN net_li ELSE 0 END), 0) AS settled
           FROM settlements WHERE member_id = ?`,
      )
      .get(memberId);
    return {
      ok: true,
      settlements: rows.map(serializeSettlement),
      summary: { pendingNetLi: Number(totals.pending), settledNetLi: Number(totals.settled) },
    };
  }

  function createAdminSettlement(adminId, body = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new MockError(400, 'invalid_request', '请求体必须是 JSON 对象');
    let member = null;
    if (body.memberId !== undefined) {
      const memberId = Number(body.memberId);
      if (!Number.isInteger(memberId) || memberId <= 0) throw new MockError(400, 'invalid_request', 'memberId 无效');
      member = db.prepare('SELECT id, code, name, type, status FROM members WHERE id = ?').get(memberId);
    } else if (typeof body.memberCode === 'string' && body.memberCode.trim()) {
      member = db.prepare('SELECT id, code, name, type, status FROM members WHERE code = ?').get(body.memberCode.trim());
    }
    if (!member || member.type !== 'media') throw new MockError(404, 'media_member_not_found', '未找到指定媒体会员');
    const start = parseBoundary(body.from !== undefined ? body.from : body.periodStart, false);
    const end = parseBoundary(body.to !== undefined ? body.to : body.periodEnd, true);
    if (!start || !end) throw new MockError(400, 'invalid_request', '必须提供结算周期开始和结束时间');
    if (start.ms >= end.ms) throw new MockError(400, 'invalid_period', '结算周期开始时间必须早于结束时间');
    const current = nowMs();
    if (end.ms > current) throw new MockError(400, 'period_not_ended', '只能结算已经结束的时间周期');
    const stamp = iso(current);
    return runInTransaction(db, () => {
      const rows = db
        .prepare(
          `SELECT id, type, gross_li, platform_fee_li, media_income_li
             FROM billing_ledger
            WHERE member_id = ? AND settlement_id IS NULL AND created_at >= ? AND created_at < ?
            ORDER BY id ASC`,
        )
        .all(member.id, start.iso, end.iso);
      if (!rows.length) throw new MockError(409, 'no_unsettled_ledger', '该周期内没有可结算的媒体收益流水');
      let impressions = 0;
      let clicks = 0;
      let gross = 0;
      let fee = 0;
      let net = 0;
      for (const row of rows) {
        if (row.type === 'impression') impressions += 1;
        else clicks += 1;
        gross += Number(row.gross_li);
        fee += Number(row.platform_fee_li);
        net += Number(row.media_income_li);
      }
      if (net <= 0) throw new MockError(409, 'nothing_to_settle', '该周期可结算媒体收益为 0');
      const info = db
        .prepare(
          `INSERT INTO settlements
            (member_id, period_start, period_end, impressions, clicks, gross_li, fee_li, net_li, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(member.id, start.iso, end.iso, impressions, clicks, gross, fee, net, adminId, stamp);
      const settlementId = Number(info.lastInsertRowid);
      const update = db.prepare('UPDATE billing_ledger SET settlement_id = ? WHERE id = ? AND settlement_id IS NULL');
      const bound = rows.map((row) => update.run(settlementId, row.id));
      if (bound.some((result) => Number(result.changes) !== 1)) {
        throw new MockError(409, 'settlement_conflict', '流水状态发生变化，请重试');
      }
      return { ok: true, settlement: serializeSettlement(getSettlementRow(settlementId)), ledgerCount: rows.length };
    });
  }

  function settleAdminSettlement(adminId, id) {
    const stamp = iso(nowMs());
    return runInTransaction(db, () => {
      const existing = getSettlementRow(id);
      if (!existing) throw new MockError(404, 'settlement_not_found', '结算单不存在');
      if (existing.status === 'settled') throw new MockError(409, 'settlement_already_settled', '该结算单已确认结算');
      const info = db
        .prepare(`UPDATE settlements SET status = 'settled', settled_at = ?, settled_by = ? WHERE id = ? AND status = 'pending'`)
        .run(stamp, adminId, existing.id);
      if (Number(info.changes) !== 1) throw new MockError(409, 'settlement_conflict', '结算单状态已变化，请刷新后重试');
      return { ok: true, settlement: serializeSettlement(getSettlementRow(existing.id)) };
    });
  }

  return {
    serve,
    report,
    reportConversion,
    listAdminLedger,
    listAdvertiserLedger,
    listPublisherLedger,
    advertiserStats,
    advertiserAdStats,
    publisherStats,
    adminAnalytics,
    adminOverview,
    listAdminSettlements,
    listPublisherSettlements,
    createAdminSettlement,
    settleAdminSettlement,
    settings: {
      requestTtlMs: requestTtl,
      impressionWindowMs: impressionWindow,
      feeBps: commissionBps,
      frequencyCap: frequencyLimit,
      frequencyWindowMs: frequencyWindow,
      holdoutPercent: holdoutRatio,
      attributionWindowMs: attributionWindow,
    },
  };
}

module.exports = { createDeliveryService };
