'use strict';

const crypto = require('node:crypto');
const { MockError } = require('../http-utils');
const { runInTransaction } = require('../db');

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
}) {
  const getNow = typeof now === 'function' ? now : () => Date.now();
  const requestTtl = Number.isFinite(requestTtlMs) && requestTtlMs > 0 ? requestTtlMs : 120 * 60 * 1000;
  const impressionWindow =
    Number.isFinite(impressionWindowMs) && impressionWindowMs > 0 ? impressionWindowMs : 30 * 60 * 1000;
  const commissionBps = Number.isInteger(feeBps) && feeBps >= 0 && feeBps <= 10000 ? feeBps : 1000;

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

  function chooseCandidate(candidates, interestMap) {
    if (!candidates.length) return null;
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

  function safeRedirectUrl(adRowOrSnapshot) {
    const snapshot =
      adRowOrSnapshot && typeof adRowOrSnapshot.product_snapshot_json === 'string'
        ? safeParse(adRowOrSnapshot.product_snapshot_json, {})
        : adRowOrSnapshot || {};
    const url = typeof snapshot.url === 'string' ? snapshot.url.trim() : '';
    return /^https?:\/\//i.test(url) ? url : null;
  }

  /* ------------------------------ 请求与匹配 ------------------------------ */

  function serve(member, body = {}) {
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
    const adUid = typeof body.adUid === 'string' && body.adUid.trim() ? body.adUid.trim() : null;
    const context = typeof body.context === 'string' ? body.context.trim() : '';
    const ms = nowMs();
    const stamp = iso(ms);

    const slot = db
      .prepare('SELECT id, member_id, code, status FROM ad_slots WHERE member_id = ? AND code = ?')
      .get(member.id, slotCode);
    const interestData = loadEffectiveInterests(adUid);
    const snapshotJson = JSON.stringify(interestData.map);

    if (!slot) {
      return { ok: true, filled: false, reason: 'slot_not_found', slotCode, context };
    }
    if (slot.status !== 'active') {
      db.prepare(
        `INSERT INTO ad_requests
          (id, member_id, slot_id, ad_id, ad_uid, logged_in, tags_snapshot_json, match_score, is_fallback, created_at, expires_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 0, 0, ?, ?)`,
      ).run(crypto.randomUUID(), member.id, slot.id, adUid, interestData.loggedIn ? 1 : 0, snapshotJson, stamp, iso(ms + requestTtl));
      return { ok: true, filled: false, reason: 'slot_inactive', slotCode, context };
    }

    const candidates = ads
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
    const chosen = chooseCandidate(candidates, interestData.map);
    const requestId = crypto.randomUUID();
    const expiresAt = iso(ms + requestTtl);

    db.prepare(
      `INSERT INTO ad_requests
        (id, member_id, slot_id, ad_id, ad_uid, logged_in, tags_snapshot_json, match_score, is_fallback, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      requestId,
      member.id,
      slot.id,
      chosen ? chosen.ad.id : null,
      adUid,
      interestData.loggedIn ? 1 : 0,
      snapshotJson,
      chosen ? chosen.matchScore : 0,
      chosen && chosen.isFallback ? 1 : 0,
      stamp,
      expiresAt,
    );

    if (!chosen) {
      return { ok: true, filled: false, reason: 'no_eligible_ad', slotCode, context };
    }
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
    if (existing.type === 'click') payload.redirectUrl = redirectUrl;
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
      const eventInfo = db
        .prepare(
          `INSERT INTO ad_events
            (request_id, type, ad_id, slot_id, member_id, ad_uid, billable, unbillable_reason, occurred_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      }
      if (type === 'click') payload.redirectUrl = redirectUrl;
      return payload;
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

  function buildSeries(fromIso, toIso, impressionRows, clickRows, costRows, requestRows, filledRows) {
    const map = new Map();
    for (const key of dayKeys(fromIso, toIso)) {
      map.set(key, {
        date: key, impressions: 0, clicks: 0, costLi: 0,
        requests: 0, filledRequests: 0,
      });
    }
    const ensure = (day) => {
      if (!map.has(day)) {
        if (map.size >= MAX_RANGE_DAYS + 2) return null;
        map.set(day, { date: day, impressions: 0, clicks: 0, costLi: 0, requests: 0, filledRequests: 0 });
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
    const stats = {
      range: range.range,
      from: range.from,
      to: range.to,
      impressions,
      clicks,
      ctr: impressions > 0 ? round2((clicks / impressions) * 100) : 0,
      costLi: Number(totals.cost),
      averageCpmLi: impressions > 0 ? Math.round((Number(totals.cost) * 1000) / impressions) : 0,
      averageCpcLi: clicks > 0 ? Math.round(Number(totals.cost) / clicks) : 0,
    };
    return { range, whose, args, stats };
  }

  function advertiserStats(user, query = {}) {
    const { range, whose, args, stats } = computeAdvertiserStats(user, null, query);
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
      series: buildSeries(range.from, range.to, impRows, clickRows, costRows),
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
    const { range, whose, args, stats } = computeAdvertiserStats(user, numericAdId, query);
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
    return {
      ok: true,
      ad: adPayload.ad || adPayload,
      stats: {
        ...stats,
        budgetLi: Number(adPayload.ad ? adPayload.ad.budgetLi : adPayload.budgetLi || 0),
        spentLi: Number(adPayload.ad ? adPayload.ad.spentLi : adPayload.spentLi || 0),
      },
      series: buildSeries(range.from, range.to, impRows, clickRows, costRows),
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

  /* ------------------------------ 管理员总览 ------------------------------ */

  function buildAdminInsights(stamp, todayStart) {
    const rangeDays = 14;
    const todayStartMs = Date.parse(todayStart);
    const fromIso = iso(todayStartMs - (rangeDays - 1) * DAY_MS);
    const daily = dayKeys(fromIso, stamp).map((day) => ({
      date: day, requests: 0, filledRequests: 0, impressions: 0, clicks: 0,
      grossLi: 0, platformFeeLi: 0, mediaIncomeLi: 0,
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
      }));

    return { rangeDays, from: fromIso, to: stamp, daily, byCategory };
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
    listAdminLedger,
    listAdvertiserLedger,
    listPublisherLedger,
    advertiserStats,
    advertiserAdStats,
    publisherStats,
    adminOverview,
    listAdminSettlements,
    listPublisherSettlements,
    createAdminSettlement,
    settleAdminSettlement,
    settings: {
      requestTtlMs: requestTtl,
      impressionWindowMs: impressionWindow,
      feeBps: commissionBps,
    },
  };
}

module.exports = { createDeliveryService };
