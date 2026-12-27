'use strict';

/**
 * 阶段 3A：广告素材、商品快照与审核状态机。
 * 本模块只负责广告域，不处理媒体请求匹配与曝光计费（阶段 3B/4）。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MockError } = require('../http-utils');

const AD_STATUSES = ['draft', 'pending', 'active', 'rejected', 'paused', 'exhausted', 'ended', 'taken_down'];
const SLOT_STATUSES = ['active', 'disabled'];
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_DATA_URL = Math.ceil(MAX_UPLOAD_BYTES * 4 / 3) + 64 * 1024;
const UPLOAD_NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const UPLOAD_PATH_RE = /^\/uploads\/ads\/([a-f0-9]{32}\.(?:jpg|png|webp))$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const AD_SELECT = `
  SELECT a.*,
         adv.shop_name AS shop_name,
         adv.wx_user_id AS adv_wx_user_id,
         adv.status AS advertiser_status,
         m.code AS member_code,
         m.name AS member_name,
         m.status AS member_status,
         pa.display_name AS reviewer_name
    FROM ads a
    JOIN advertiser_accounts adv ON adv.id = a.advertiser_id
    JOIN members m ON m.id = a.member_id
    LEFT JOIN platform_admins pa ON pa.id = a.reviewed_by
`;

function badRequest(code, message) {
  return new MockError(400, code, message);
}

function httpError(status, code, message) {
  return new MockError(status, code, message);
}

function fieldError(field, message) {
  const error = badRequest('invalid_field', message);
  error.field = field;
  return error;
}

function safeParse(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function normalizeText(value, field, { max = 200, required = false, fallback = '' } = {}) {
  if (value === undefined || value === null) {
    if (required) throw fieldError(field, `${field} 不能为空`);
    return fallback;
  }
  if (typeof value !== 'string') throw fieldError(field, `${field} 必须是字符串`);
  const text = value.trim();
  if (required && !text) throw fieldError(field, `${field} 不能为空`);
  if (text.length > max) throw fieldError(field, `${field} 不能超过 ${max} 个字符`);
  return text || fallback;
}

function normalizeInteger(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw fieldError(field, `${field} 必须是整数`);
  }
  if (value < min || value > max) throw fieldError(field, `${field} 超出允许范围（${min}~${max}）`);
  return value;
}

function normalizeDate(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw fieldError(field, `${field} 必须是有效的时间`);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw fieldError(field, `${field} 必须是有效的时间`);
  return new Date(ms).toISOString();
}

function normalizePaging(value, fallback) {
  const page = Number.parseInt(value, 10);
  return Number.isFinite(page) && page > 0 ? page : fallback;
}

function parsePositiveId(value, code = 'not_found', message = '记录不存在') {
  const id = Number.parseInt(value, 10);
  if (!Number.isFinite(id) || id <= 0 || String(id) !== String(value)) throw httpError(404, code, message);
  return id;
}

function normalizeTags(value, category, { field = 'tags' } = {}) {
  if (!category) throw fieldError('category', '广告分类不能为空');
  if (value !== undefined && !Array.isArray(value)) throw fieldError(field, '兴趣标签必须是数组');
  const input = value === undefined ? [] : value;
  if (input.length > 12) throw fieldError(field, '自定义标签最多 10 个');
  const seen = new Set();
  const result = [category];
  seen.add(category);
  for (const raw of input) {
    if (typeof raw !== 'string') throw fieldError(field, '标签必须是字符串');
    const tag = raw.trim();
    if (!tag) continue;
    if (tag.length > 20) throw fieldError(field, '单个标签不能超过 20 个字符');
    if (seen.has(tag)) continue;
    if (result.length >= 12) throw fieldError(field, '标签总数（含分类）不能超过 12 个');
    seen.add(tag);
    result.push(tag);
  }
  return result;
}

function normalizeCta(value) {
  if (value === undefined || value === null) return '去看看';
  if (typeof value !== 'string') throw fieldError('ctaLabel', '按钮文案必须是字符串');
  const text = value.trim();
  if (!text) return '去看看';
  if (text.length > 12) throw fieldError('ctaLabel', '按钮文案不能超过 12 个字符');
  return text;
}

function assertUnknownFields(body, allowed) {
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length) throw badRequest('invalid_request', `不支持修改字段：${unknown.join('、')}`);
}

function assertAtLeastOneBid(cpmLi, cpcLi) {
  if (cpmLi <= 0 && cpcLi <= 0) throw fieldError('cpmLi', 'CPM 与 CPC 至少填写一个大于 0 的出价');
}

function isLocalUploadUrl(value) {
  return typeof value === 'string' && UPLOAD_PATH_RE.test(value);
}

function detectImage(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47
    && bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF'
    && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function mimeForUpload(fileName) {
  if (fileName.endsWith('.png')) return 'image/png';
  if (fileName.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function createAdSupply({ db, uploadsDir, tbBaseUrl = 'http://127.0.0.1:3000', fetchImpl = globalThis.fetch, now } = {}) {
  if (!db) throw new Error('createAdSupply 需要 db');
  const baseUrl = String(tbBaseUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const uploadDir = path.resolve(uploadsDir || path.join(__dirname, '..', '..', 'uploads', 'ads'));
  const getNow = () => new Date(typeof now === 'function' ? Number(now()) : Date.now());
  const iso = () => getNow().toISOString();

  function fetchJsonWithTimeout(url) {
    if (typeof fetchImpl !== 'function') return Promise.reject(new Error('fetch unavailable'));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    return Promise.resolve()
      .then(() => fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal }))
      .finally(() => clearTimeout(timer));
  }

  async function fetchPartnerProducts(merchantId) {
    const url = `${baseUrl}/api/ad/partner/products?merchantId=${encodeURIComponent(merchantId)}`;
    let res;
    try {
      res = await fetchJsonWithTimeout(url);
    } catch {
      throw httpError(502, 'partner_unavailable', '橙淘商品服务暂时不可用，请稍后重试');
    }
    let payload;
    try {
      payload = await res.json();
    } catch {
      throw httpError(502, 'partner_unavailable', '橙淘商品服务返回了无法解析的数据');
    }
    if (!res.ok || !payload || payload.ok !== true || !payload.merchant || !Array.isArray(payload.products)) {
      throw httpError(502, 'partner_unavailable', '橙淘商品服务暂时不可用，请稍后重试');
    }
    if (Number(payload.merchant.id) !== Number(merchantId)) {
      throw httpError(502, 'partner_unavailable', '橙淘商品服务返回的店铺信息不匹配');
    }
    const tbOrigin = new URL(baseUrl).origin;
    const products = payload.products.map((item) => {
      const id = Number(item && item.id);
      const category = typeof item.category === 'string' ? item.category : item.categoryName;
      const rawImage = item.imageUrl !== undefined ? item.imageUrl : item.image;
      if (!Number.isSafeInteger(id) || id <= 0 || typeof item.title !== 'string' || !item.title.trim()
        || typeof category !== 'string' || !category.trim()) {
        throw httpError(502, 'partner_unavailable', '橙淘商品数据格式异常');
      }
      let imageUrl = '';
      if (rawImage) {
        try {
          const parsed = new URL(String(rawImage), `${baseUrl}/`);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol');
          imageUrl = parsed.href;
        } catch {
          throw httpError(502, 'partner_unavailable', '橙淘商品图片地址异常');
        }
      }
      return {
        id,
        title: item.title.trim(),
        subtitle: String(item.subtitle || '').trim(),
        category: category.trim(),
        priceCents: Number.isFinite(Number(item.priceCents)) ? Math.max(0, Math.round(Number(item.priceCents))) : 0,
        originalPriceCents: Number.isFinite(Number(item.originalPriceCents)) ? Math.max(0, Math.round(Number(item.originalPriceCents))) : 0,
        imageUrl,
        detailUrl: typeof item.detailUrl === 'string' && item.detailUrl.trim()
          ? String(new URL(item.detailUrl, `${baseUrl}/`).href)
          : `${baseUrl}/?product=${id}`,
        tbOrigin,
      };
    });
    return {
      merchant: { id: Number(payload.merchant.id), shopName: String(payload.merchant.shopName || '').trim() },
      products: products.map(({ tbOrigin: _origin, ...product }) => product),
    };
  }

  function isAllowedImageUrl(value) {
    if (typeof value !== 'string') return false;
    const text = value.trim();
    if (isLocalUploadUrl(text)) return true;
    try {
      const parsed = new URL(text);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const tb = new URL(baseUrl);
      if (parsed.origin === tb.origin) return true;
      // 允许同一媒体主机的 localhost / 127.0.0.1 等价写法（仅限橙淘端口）。
      const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
      return parsed.protocol === tb.protocol && localHosts.has(parsed.hostname) && localHosts.has(tb.hostname)
        && parsed.port === tb.port;
    } catch {
      return false;
    }
  }

  function normalizeImageUrl(value, { required = false } = {}) {
    if (value === undefined || value === null || value === '') {
      if (required) throw fieldError('imageUrl', '请上传广告图片或使用商品主图');
      return '';
    }
    if (typeof value !== 'string') throw fieldError('imageUrl', '广告图片地址必须是字符串');
    const text = value.trim();
    if (!text) {
      if (required) throw fieldError('imageUrl', '请上传广告图片或使用商品主图');
      return '';
    }
    if (text.length > 600) throw fieldError('imageUrl', '广告图片地址过长');
    if (!isAllowedImageUrl(text)) throw fieldError('imageUrl', '仅支持使用橙淘商品主图或本平台上传的图片');
    return text;
  }

  async function assertImageReachable(imageUrl) {
    const match = UPLOAD_PATH_RE.exec(imageUrl);
    if (match) {
      const file = path.join(uploadDir, match[1]);
      let stat;
      try {
        stat = fs.statSync(file);
      } catch {
        stat = null;
      }
      if (!stat || !stat.isFile()) throw fieldError('imageUrl', '上传的广告图片已不存在，请重新上传');
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let res;
    try {
      res = await fetchImpl(imageUrl, { method: 'GET', signal: controller.signal });
    } catch {
      throw fieldError('imageUrl', '广告图片暂时无法加载，请改用上传图片或稍后重试');
    } finally {
      clearTimeout(timer);
    }
    if (!res || !res.ok || !String(res.headers.get('content-type') || '').toLowerCase().startsWith('image/')) {
      throw fieldError('imageUrl', '广告图片地址不可访问或不是有效图片');
    }
    try {
      if (res.body && typeof res.body.cancel === 'function') await res.body.cancel();
    } catch {
      // 只做可达性检查，取消读取失败不影响结果。
    }
  }

  function serializeAd(row) {
    if (!row) return null;
    const remaining = Math.max(0, Number(row.budget_li) - Number(row.spent_li));
    return {
      id: Number(row.id),
      memberId: Number(row.member_id),
      memberCode: row.member_code || '',
      memberName: row.member_name || '',
      memberStatus: row.member_status || '',
      advertiserId: Number(row.advertiser_id),
      advertiserWxUserId: Number(row.adv_wx_user_id || row.advertiser_wx_user_id),
      advertiserStatus: row.advertiser_status || '',
      shopName: row.shop_name || '',
      tbMerchantId: Number(row.tb_merchant_id),
      tbProductId: Number(row.tb_product_id),
      product: safeParse(row.product_snapshot_json, {}),
      category: row.category,
      title: row.title,
      copy: row.copy,
      imageUrl: row.image_url,
      ctaLabel: row.cta_label || '去看看',
      tags: safeParse(row.tags_json, []),
      budgetLi: Number(row.budget_li),
      spentLi: Number(row.spent_li),
      remainingLi: remaining,
      cpmLi: Number(row.cpm_li),
      cpcLi: Number(row.cpc_li),
      startAt: row.start_at,
      endAt: row.end_at,
      status: row.status,
      rejectReason: row.reject_reason || '',
      submittedAt: row.submitted_at || null,
      reviewedAt: row.reviewed_at || null,
      reviewedBy: row.reviewed_by == null ? null : Number(row.reviewed_by),
      reviewerName: row.reviewer_name || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getAdRow(id) {
    return db.prepare(`${AD_SELECT} WHERE a.id = ?`).get(Number(id));
  }

  function getOwnedAd(advertiserId, id) {
    const numericId = parsePositiveId(id, 'ad_not_found', '广告不存在或无权访问');
    const row = getAdRow(numericId);
    if (!row || Number(row.advertiser_id) !== Number(advertiserId)) {
      throw httpError(404, 'ad_not_found', '广告不存在或无权访问');
    }
    return row;
  }

  function syncLifecycle() {
    const stamp = iso();
    db.prepare(`UPDATE ads SET status = 'exhausted', updated_at = ?
      WHERE status = 'active' AND spent_li >= budget_li`).run(stamp);
    db.prepare(`UPDATE ads SET status = 'ended', updated_at = ?
      WHERE status = 'active' AND end_at < ?`).run(stamp, stamp);
  }

  function statusCounts(whereSql, params = []) {
    const counts = Object.fromEntries(AD_STATUSES.map((status) => [status, 0]));
    const rows = db.prepare(`SELECT status, COUNT(*) AS total FROM ads WHERE ${whereSql} GROUP BY status`).all(...params);
    for (const row of rows) counts[row.status] = Number(row.total);
    return counts;
  }

  function pagination(total, page, pageSize) {
    return { total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  function getAdvertiserContext(user) {
    if (!user || !user.advertiser) throw httpError(403, 'advertiser_required', '当前账号尚未开通广告投放商身份');
    const account = db.prepare('SELECT wx_user_id FROM advertiser_accounts WHERE id = ?').get(Number(user.advertiser.id));
    return {
      advertiserId: Number(user.advertiser.id),
      wxUserId: Number(account ? account.wx_user_id : 0),
      memberId: Number(user.advertiser.memberId),
      tbMerchantId: Number(user.advertiser.tbMerchantId),
      shopName: user.advertiser.shopName || '',
    };
  }

  function getPublisherContext(user) {
    if (!user || !user.publisher) throw httpError(403, 'publisher_required', '当前账号尚未开通广告位提供者身份');
    return { publisherId: Number(user.publisher.id), memberId: Number(user.publisher.memberId) };
  }

  async function listAdvertiserProducts(user) {
    const ctx = getAdvertiserContext(user);
    const partner = await fetchPartnerProducts(ctx.tbMerchantId);
    return { ok: true, merchant: partner.merchant, products: partner.products };
  }

  async function dashboardForAdvertiser(user) {
    const ctx = getAdvertiserContext(user);
    syncLifecycle();
    const counts = statusCounts('advertiser_id = ?', [ctx.advertiserId]);
    const sums = db.prepare(`SELECT COALESCE(SUM(budget_li), 0) AS budget, COALESCE(SUM(spent_li), 0) AS spent
      FROM ads WHERE advertiser_id = ?`).get(ctx.advertiserId);
    const stat = db.prepare(`SELECT
        COALESCE(SUM(CASE WHEN e.type = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
        COALESCE(SUM(CASE WHEN e.type = 'click' THEN 1 ELSE 0 END), 0) AS clicks
      FROM ad_events e JOIN ads a ON a.id = e.ad_id WHERE a.advertiser_id = ?`).get(ctx.advertiserId);
    const recent = db.prepare(`${AD_SELECT} WHERE a.advertiser_id = ? ORDER BY a.updated_at DESC, a.id DESC LIMIT 5`).all(ctx.advertiserId);
    return {
      ok: true,
      shopName: ctx.shopName,
      summary: {
        totalAds: Object.values(counts).reduce((sum, value) => sum + value, 0),
        activeAds: counts.active,
        pendingAds: counts.pending,
        draftAds: counts.draft,
        rejectedAds: counts.rejected,
        pausedAds: counts.paused,
        totalBudgetLi: Number(sums.budget),
        totalSpentLi: Number(sums.spent),
        impressions: Number(stat.impressions),
        clicks: Number(stat.clicks),
      },
      counts,
      recentAds: recent.map(serializeAd),
    };
  }

  function listAdvertiserAds(user, query = {}) {
    const ctx = getAdvertiserContext(user);
    syncLifecycle();
    const status = query.status ? String(query.status) : '';
    if (status && !AD_STATUSES.includes(status)) throw badRequest('invalid_status', '未知的广告状态');
    const page = normalizePaging(query.page, 1);
    const pageSize = Math.min(50, normalizePaging(query.pageSize, 20));
    const counts = statusCounts('advertiser_id = ?', [ctx.advertiserId]);
    const where = ['a.advertiser_id = ?'];
    const params = [ctx.advertiserId];
    if (status) {
      where.push('a.status = ?');
      params.push(status);
    }
    const whereSql = where.join(' AND ');
    const total = Number(db.prepare(`SELECT COUNT(*) AS total FROM ads a WHERE ${whereSql}`).get(...params).total);
    const rows = db.prepare(`${AD_SELECT} WHERE ${whereSql} ORDER BY a.updated_at DESC, a.id DESC LIMIT ? OFFSET ?`)
      .all(...params, pageSize, (page - 1) * pageSize);
    return { ok: true, ads: rows.map(serializeAd), counts, pagination: pagination(total, page, pageSize) };
  }

  function getAdvertiserAd(user, id) {
    const ctx = getAdvertiserContext(user);
    syncLifecycle();
    const row = getOwnedAd(ctx.advertiserId, id);
    const refreshed = getAdRow(row.id);
    return {
      ok: true,
      ad: serializeAd(refreshed),
      productServiceAvailable: true,
    };
  }

  function productSnapshotFrom(merchantId, product) {
    return {
      productId: product.id,
      merchantId,
      title: product.title,
      subtitle: product.subtitle,
      priceCents: product.priceCents,
      originalPriceCents: product.originalPriceCents,
      category: product.category,
      imageUrl: product.imageUrl,
      url: product.detailUrl,
    };
  }

  async function createAdvertiserAd(user, body) {
    const ctx = getAdvertiserContext(user);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_request', '请求体必须是 JSON 对象');
    assertUnknownFields(body, ['productId', 'tbProductId', 'title', 'copy', 'imageUrl', 'ctaLabel', 'tags',
      'budgetLi', 'cpmLi', 'cpcLi', 'startAt', 'endAt']);
    const rawProductId = body.productId !== undefined ? body.productId : body.tbProductId;
    if (rawProductId === undefined) throw fieldError('productId', '请选择要投放的橙淘商品');
    const productId = normalizeInteger(rawProductId, 'productId', { min: 1 });
    const { products } = await fetchPartnerProducts(ctx.tbMerchantId);
    const product = products.find((item) => item.id === productId);
    if (!product) throw httpError(400, 'product_not_available', '该商品不属于当前店铺或已下架，请刷新商品列表');

    const title = normalizeText(body.title, 'title', { max: 60, fallback: body.title === undefined ? product.title : '' });
    const copy = normalizeText(body.copy, 'copy', { max: 200 });
    const imageUrl = normalizeImageUrl(body.imageUrl !== undefined ? body.imageUrl : product.imageUrl);
    if (imageUrl) await assertImageReachable(imageUrl);
    const ctaLabel = normalizeCta(body.ctaLabel);
    const tags = normalizeTags(body.tags, product.category);
    const budgetLi = body.budgetLi === undefined ? 0 : normalizeInteger(body.budgetLi, 'budgetLi', { min: 0, max: 1e12 });
    const cpmProvided = body.cpmLi !== undefined;
    const cpcProvided = body.cpcLi !== undefined;
    const cpmLi = cpmProvided ? normalizeInteger(body.cpmLi, 'cpmLi', { min: 0, max: 1e9 })
      : (cpcProvided ? 0 : 20000);
    const cpcLi = cpcProvided ? normalizeInteger(body.cpcLi, 'cpcLi', { min: 0, max: 1e9 })
      : (cpmProvided ? 0 : 500);
    assertAtLeastOneBid(cpmLi, cpcLi);
    const nowMs = getNow().getTime();
    const startAt = body.startAt === undefined ? new Date(nowMs).toISOString() : normalizeDate(body.startAt, 'startAt');
    const endAt = body.endAt === undefined ? new Date(nowMs + 7 * DAY_MS).toISOString() : normalizeDate(body.endAt, 'endAt');
    const stamp = iso();
    const snapshot = productSnapshotFrom(ctx.tbMerchantId, product);
    const info = db.prepare(`INSERT INTO ads (
        member_id, advertiser_id, advertiser_wx_user_id, tb_merchant_id, tb_product_id,
        product_snapshot_json, category, title, copy, image_url, cta_label, tags_json,
        budget_li, spent_li, cpm_li, cpc_li, start_at, end_at, status, reject_reason,
        submitted_at, reviewed_at, reviewed_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'draft', '', NULL, NULL, NULL, ?, ?)`)
      .run(ctx.memberId, ctx.advertiserId, ctx.wxUserId, ctx.tbMerchantId, productId,
        JSON.stringify(snapshot), product.category, title, copy, imageUrl, ctaLabel, JSON.stringify(tags),
        budgetLi, cpmLi, cpcLi, startAt, endAt, stamp, stamp);
    return { ok: true, ad: serializeAd(getAdRow(Number(info.lastInsertRowid))) };
  }

  async function updateAdvertiserAd(user, id, body) {
    const ctx = getAdvertiserContext(user);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_request', '请求体必须是 JSON 对象');
    const allowed = ['productId', 'tbProductId', 'title', 'copy', 'imageUrl', 'ctaLabel', 'tags',
      'budgetLi', 'cpmLi', 'cpcLi', 'startAt', 'endAt'];
    assertUnknownFields(body, allowed);
    if (!Object.keys(body).some((key) => allowed.includes(key))) throw badRequest('invalid_request', '没有可更新的字段');
    syncLifecycle();
    const existing = getOwnedAd(ctx.advertiserId, id);
    if (!['draft', 'rejected', 'paused'].includes(existing.status)) {
      throw httpError(409, 'ad_not_editable', '当前状态的广告不可编辑');
    }
    const oldSnapshot = safeParse(existing.product_snapshot_json, {});
    const oldTags = safeParse(existing.tags_json, []);
    const rawProductId = body.productId !== undefined ? body.productId : body.tbProductId;
    let product = null;
    let productChanged = false;
    if (rawProductId !== undefined) {
      const productId = normalizeInteger(rawProductId, 'productId', { min: 1 });
      productChanged = productId !== Number(existing.tb_product_id);
      if (productChanged) {
        const { products } = await fetchPartnerProducts(ctx.tbMerchantId);
        product = products.find((item) => item.id === productId);
        if (!product) throw httpError(400, 'product_not_available', '该商品不属于当前店铺或已下架，请刷新商品列表');
      }
    }
    const category = product ? product.category : existing.category;
    const snapshot = product ? productSnapshotFrom(ctx.tbMerchantId, product) : oldSnapshot;
    const productId = product ? product.id : Number(existing.tb_product_id);
    const title = body.title !== undefined ? normalizeText(body.title, 'title', { max: 60 }) : existing.title;
    const copy = body.copy !== undefined ? normalizeText(body.copy, 'copy', { max: 200 }) : existing.copy;
    let imageUrl;
    if (body.imageUrl !== undefined) imageUrl = normalizeImageUrl(body.imageUrl);
    else if (product && (existing.image_url === oldSnapshot.imageUrl || existing.image_url === '')) imageUrl = product.imageUrl;
    else imageUrl = existing.image_url;
    if (imageUrl && imageUrl !== existing.image_url) await assertImageReachable(imageUrl);
    const ctaLabel = body.ctaLabel !== undefined ? normalizeCta(body.ctaLabel) : (existing.cta_label || '去看看');
    let tags = oldTags;
    if (body.tags !== undefined) tags = normalizeTags(body.tags, category);
    else if (product) tags = normalizeTags([category, ...oldTags.filter((tag) => tag !== existing.category)], category);
    else tags = normalizeTags(oldTags, existing.category);
    const budgetLi = body.budgetLi !== undefined ? normalizeInteger(body.budgetLi, 'budgetLi', { min: 0, max: 1e12 }) : Number(existing.budget_li);
    if (budgetLi < Number(existing.spent_li)) throw fieldError('budgetLi', '预算不能低于已消耗金额');
    const cpmLi = body.cpmLi !== undefined ? normalizeInteger(body.cpmLi, 'cpmLi', { min: 0, max: 1e9 }) : Number(existing.cpm_li);
    const cpcLi = body.cpcLi !== undefined ? normalizeInteger(body.cpcLi, 'cpcLi', { min: 0, max: 1e9 }) : Number(existing.cpc_li);
    assertAtLeastOneBid(cpmLi, cpcLi);
    const startAt = body.startAt !== undefined ? normalizeDate(body.startAt, 'startAt') : existing.start_at;
    const endAt = body.endAt !== undefined ? normalizeDate(body.endAt, 'endAt') : existing.end_at;
    const stamp = iso();
    db.prepare(`UPDATE ads SET tb_product_id = ?, product_snapshot_json = ?, category = ?, title = ?, copy = ?,
        image_url = ?, cta_label = ?, tags_json = ?, budget_li = ?, cpm_li = ?, cpc_li = ?, start_at = ?, end_at = ?,
        status = 'draft', reject_reason = '', submitted_at = NULL, reviewed_at = NULL, reviewed_by = NULL, updated_at = ?
      WHERE id = ? AND advertiser_id = ?`)
      .run(productId, JSON.stringify(snapshot), category, title, copy, imageUrl, ctaLabel, JSON.stringify(tags),
        budgetLi, cpmLi, cpcLi, startAt, endAt, stamp, existing.id, ctx.advertiserId);
    return { ok: true, ad: serializeAd(getAdRow(existing.id)) };
  }

  async function submitAdvertiserAd(user, id) {
    const ctx = getAdvertiserContext(user);
    syncLifecycle();
    const existing = getOwnedAd(ctx.advertiserId, id);
    if (existing.status !== 'draft') {
      throw httpError(409, 'ad_not_submittable', '只有草稿箱中的广告可以提交审核，驳回后请先修改');
    }
    const title = normalizeText(existing.title, 'title', { max: 60, required: true });
    const copy = normalizeText(existing.copy, 'copy', { max: 200, required: true });
    const ctaLabel = normalizeText(existing.cta_label, 'ctaLabel', { max: 12, required: true });
    const imageUrl = normalizeImageUrl(existing.image_url, { required: true });
    const budgetLi = normalizeInteger(Number(existing.budget_li), 'budgetLi', { min: 1, max: 1e12 });
    const cpmLi = normalizeInteger(Number(existing.cpm_li), 'cpmLi', { min: 0, max: 1e9 });
    const cpcLi = normalizeInteger(Number(existing.cpc_li), 'cpcLi', { min: 0, max: 1e9 });
    assertAtLeastOneBid(cpmLi, cpcLi);
    const minUnit = Math.max(Math.round(cpmLi / 1000), cpcLi);
    if (budgetLi < minUnit) throw fieldError('budgetLi', `预算至少需要覆盖一个计费单位（${minUnit} 厘）`);
    const startAt = normalizeDate(existing.start_at, 'startAt');
    const endAt = normalizeDate(existing.end_at, 'endAt');
    if (Date.parse(startAt) >= Date.parse(endAt)) throw fieldError('endAt', '结束时间必须晚于开始时间');
    if (Date.parse(endAt) <= getNow().getTime()) throw fieldError('endAt', '结束时间必须晚于当前时间');

    const { products } = await fetchPartnerProducts(ctx.tbMerchantId);
    const product = products.find((item) => item.id === Number(existing.tb_product_id));
    if (!product) throw httpError(409, 'product_unavailable', '投放商品已下架或不属于当前店铺，请更换商品后重试');
    await assertImageReachable(imageUrl);
    const oldSnapshot = safeParse(existing.product_snapshot_json, {});
    const oldTags = safeParse(existing.tags_json, []);
    const snapshot = productSnapshotFrom(ctx.tbMerchantId, product);
    const category = product.category;
    const tags = normalizeTags(oldTags.filter((tag) => tag !== existing.category || tag === category), category);
    const stamp = iso();
    db.prepare(`UPDATE ads SET product_snapshot_json = ?, category = ?, title = ?, copy = ?, image_url = ?, cta_label = ?,
        tags_json = ?, budget_li = ?, cpm_li = ?, cpc_li = ?, start_at = ?, end_at = ?, status = 'pending',
        reject_reason = '', submitted_at = ?, reviewed_at = NULL, reviewed_by = NULL, updated_at = ?
      WHERE id = ? AND advertiser_id = ? AND status = 'draft'`)
      .run(JSON.stringify(snapshot), category, title, copy, imageUrl, ctaLabel, JSON.stringify(tags),
        budgetLi, cpmLi, cpcLi, startAt, endAt, stamp, stamp, existing.id, ctx.advertiserId);
    const updated = getAdRow(existing.id);
    if (!updated || updated.status !== 'pending') throw httpError(409, 'ad_not_submittable', '广告状态已发生变化，请刷新后重试');
    return { ok: true, ad: serializeAd(updated), replacedImageWithProductImage: oldSnapshot.imageUrl !== snapshot.imageUrl && existing.image_url === oldSnapshot.imageUrl };
  }

  function pauseAdvertiserAd(user, id) {
    const ctx = getAdvertiserContext(user);
    syncLifecycle();
    const existing = getOwnedAd(ctx.advertiserId, id);
    if (existing.status !== 'active') throw httpError(409, 'ad_not_active', '只有投放中的广告可以暂停');
    const stamp = iso();
    const info = db.prepare(`UPDATE ads SET status = 'paused', updated_at = ? WHERE id = ? AND advertiser_id = ? AND status = 'active'`)
      .run(stamp, existing.id, ctx.advertiserId);
    if (!info.changes) throw httpError(409, 'ad_not_active', '广告状态已发生变化，请刷新后重试');
    return { ok: true, ad: serializeAd(getAdRow(existing.id)) };
  }

  function resumeAdvertiserAd(user, id) {
    const ctx = getAdvertiserContext(user);
    syncLifecycle();
    const existing = getOwnedAd(ctx.advertiserId, id);
    if (existing.status !== 'paused') throw httpError(409, 'ad_not_paused', '只有已暂停的广告可以恢复投放');
    const stamp = iso();
    if (existing.end_at <= stamp) {
      db.prepare(`UPDATE ads SET status = 'ended', updated_at = ? WHERE id = ? AND status = 'paused'`).run(stamp, existing.id);
      throw httpError(409, 'ad_ended', '广告投放期已结束，无法恢复，请复制为新广告');
    }
    if (Number(existing.spent_li) >= Number(existing.budget_li)) {
      db.prepare(`UPDATE ads SET status = 'exhausted', updated_at = ? WHERE id = ? AND status = 'paused'`).run(stamp, existing.id);
      throw httpError(409, 'ad_exhausted', '广告预算已耗尽，无法恢复，请追加预算后再试');
    }
    const info = db.prepare(`UPDATE ads SET status = 'active', updated_at = ? WHERE id = ? AND advertiser_id = ? AND status = 'paused'`)
      .run(stamp, existing.id, ctx.advertiserId);
    if (!info.changes) throw httpError(409, 'ad_not_paused', '广告状态已发生变化，请刷新后重试');
    return { ok: true, ad: serializeAd(getAdRow(existing.id)) };
  }

  function deleteAdvertiserAd(user, id) {
    const ctx = getAdvertiserContext(user);
    const existing = getOwnedAd(ctx.advertiserId, id);
    if (existing.status !== 'draft') throw httpError(409, 'ad_not_deletable', '仅草稿箱中的广告可以删除');
    db.prepare(`DELETE FROM ads WHERE id = ? AND advertiser_id = ? AND status = 'draft'`).run(existing.id, ctx.advertiserId);
    return { ok: true, deletedId: existing.id };
  }

  function uploadCreative(user, body) {
    getAdvertiserContext(user);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_request', '请求体必须是 JSON 对象');
    const raw = typeof body.dataUrl === 'string' ? body.dataUrl.trim() : '';
    const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(raw);
    if (!match) {
      throw new MockError(415, 'unsupported_media_type', '仅支持 PNG、JPG、WebP 图片（≤ 2MB），请以 base64 data URL 上传');
    }
    const base64 = match[2].replace(/[\r\n]/g, '');
    if (base64.length > MAX_UPLOAD_DATA_URL || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) {
      throw fieldError('dataUrl', '图片数据无效或超过 2MB 限制');
    }
    const bytes = Buffer.from(base64, 'base64');
    if (!bytes.length) throw fieldError('dataUrl', '图片内容为空');
    if (bytes.length > MAX_UPLOAD_BYTES) throw fieldError('dataUrl', '图片不能超过 2MB');
    const detected = detectImage(bytes);
    if (!detected) {
      throw new MockError(415, 'unsupported_media_type', '文件内容不是有效的 PNG、JPG 或 WebP 图片');
    }
    fs.mkdirSync(uploadDir, { recursive: true });
    const fileName = `${crypto.randomBytes(16).toString('hex')}.${detected.ext}`;
    fs.writeFileSync(path.join(uploadDir, fileName), bytes, { flag: 'wx' });
    return {
      ok: true,
      upload: { url: `/uploads/ads/${fileName}`, fileName, mime: detected.mime, bytes: bytes.length },
    };
  }

  /* ----------------------------- 管理端审核 ----------------------------- */

  function listAdminAds(query = {}) {
    syncLifecycle();
    const status = query.status ? String(query.status) : '';
    if (status && !AD_STATUSES.includes(status)) throw badRequest('invalid_status', '未知的广告状态');
    const page = normalizePaging(query.page, 1);
    const pageSize = Math.min(50, normalizePaging(query.pageSize, 20));
    const counts = statusCounts('1 = 1');
    const where = [];
    const params = [];
    if (status) {
      where.push('a.status = ?');
      params.push(status);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number(db.prepare(`SELECT COUNT(*) AS total FROM ads a ${whereSql}`).get(...params).total);
    const rows = db.prepare(`${AD_SELECT} ${whereSql} ORDER BY
        CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.updated_at DESC, a.id DESC LIMIT ? OFFSET ?`)
      .all(...params, pageSize, (page - 1) * pageSize);
    return { ok: true, ads: rows.map(serializeAd), counts, pagination: pagination(total, page, pageSize) };
  }

  function serializeReview(row) {
    return {
      id: Number(row.id),
      adId: Number(row.ad_id),
      adminId: row.admin_id == null ? null : Number(row.admin_id),
      adminName: row.admin_name || '',
      action: row.action,
      reason: row.reason || '',
      snapshot: safeParse(row.snapshot_json, {}),
      createdAt: row.created_at,
    };
  }

  function getAdminAd(id) {
    syncLifecycle();
    const numericId = parsePositiveId(id, 'ad_not_found', '广告不存在');
    const row = getAdRow(numericId);
    if (!row) throw httpError(404, 'ad_not_found', '广告不存在');
    const reviews = db.prepare(`SELECT r.*, pa.display_name AS admin_name FROM ad_reviews r
      LEFT JOIN platform_admins pa ON pa.id = r.admin_id WHERE r.ad_id = ? ORDER BY r.created_at DESC, r.id DESC`).all(numericId);
    return { ok: true, ad: serializeAd(row), reviews: reviews.map(serializeReview) };
  }

  function reviewSnapshot(row) {
    return {
      status: row.status,
      title: row.title,
      category: row.category,
      tags: safeParse(row.tags_json, []),
      budgetLi: Number(row.budget_li),
      spentLi: Number(row.spent_li),
      cpmLi: Number(row.cpm_li),
      cpcLi: Number(row.cpc_li),
      startAt: row.start_at,
      endAt: row.end_at,
      shopName: row.shop_name,
      product: safeParse(row.product_snapshot_json, {}),
    };
  }

  function reviewAdminAd(adminId, id, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_request', '请求体必须是 JSON 对象');
    assertUnknownFields(body, ['action', 'reason']);
    const action = body.action === 'approve' ? 'approve' : body.action === 'reject' ? 'reject' : null;
    if (!action) throw fieldError('action', '审核动作只能是 approve 或 reject');
    const reason = normalizeText(body.reason, 'reason', { max: 200 });
    if (action === 'reject' && !reason) throw fieldError('reason', '驳回广告时必须填写原因');
    const numericId = parsePositiveId(id, 'ad_not_found', '广告不存在');
    const row = getAdRow(numericId);
    if (!row) throw httpError(404, 'ad_not_found', '广告不存在');
    if (row.status !== 'pending') throw httpError(409, 'ad_not_pending', '该广告已不在待审核状态，请刷新列表');
    const stamp = iso();
    const nextStatus = action === 'approve' ? 'active' : 'rejected';
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`UPDATE ads SET status = ?, reject_reason = ?, reviewed_at = ?, reviewed_by = ?, updated_at = ?
        WHERE id = ? AND status = 'pending'`).run(nextStatus, action === 'reject' ? reason : '', stamp, adminId, stamp, numericId);
      if (!info.changes) throw httpError(409, 'ad_not_pending', '该广告已不在待审核状态，请刷新列表');
      db.prepare(`INSERT INTO ad_reviews (ad_id, admin_id, action, reason, snapshot_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(numericId, adminId, action, reason, JSON.stringify(reviewSnapshot(row)), stamp);
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* 事务可能已由 SQLite 自动回滚 */ }
      throw error;
    }
    return { ok: true, ad: serializeAd(getAdRow(numericId)), action };
  }

  function takeDownAdminAd(adminId, id, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_request', '请求体必须是 JSON 对象');
    assertUnknownFields(body, ['reason']);
    const reason = normalizeText(body.reason, 'reason', { max: 200, required: true });
    const numericId = parsePositiveId(id, 'ad_not_found', '广告不存在');
    syncLifecycle();
    const row = getAdRow(numericId);
    if (!row) throw httpError(404, 'ad_not_found', '广告不存在');
    if (!['active', 'paused'].includes(row.status)) {
      throw httpError(409, 'ad_not_take_downable', '仅已通过（投放中或已暂停）的广告可以下架');
    }
    const stamp = iso();
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare(`UPDATE ads SET status = 'taken_down', updated_at = ? WHERE id = ? AND status IN ('active', 'paused')`)
        .run(stamp, numericId);
      if (!info.changes) throw httpError(409, 'ad_not_take_downable', '广告状态已发生变化，请刷新后重试');
      db.prepare(`INSERT INTO ad_reviews (ad_id, admin_id, action, reason, snapshot_json, created_at) VALUES (?, ?, 'take_down', ?, ?, ?)`)
        .run(numericId, adminId, reason, JSON.stringify(reviewSnapshot(row)), stamp);
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* 事务可能已由 SQLite 自动回滚 */ }
      throw error;
    }
    return { ok: true, ad: serializeAd(getAdRow(numericId)), action: 'take_down' };
  }

  /** 阶段 3B 匹配入口：只返回此刻具备投放资格的广告。 */
  function getEligibleAds(atMs = getNow().getTime()) {
    const stamp = new Date(atMs).toISOString();
    const rows = db.prepare(`${AD_SELECT}
      WHERE a.status = 'active' AND a.start_at <= ? AND a.end_at >= ? AND a.spent_li < a.budget_li
        AND adv.status = 'active' AND m.status = 'active'
      ORDER BY a.id ASC`).all(stamp, stamp);
    return rows.map(serializeAd);
  }

  /* ----------------------------- 广告位管理 ----------------------------- */

  function serializeSlot(row) {
    return {
      id: Number(row.id),
      memberId: Number(row.member_id),
      code: row.code,
      name: row.name,
      description: row.description || '',
      recommendedSize: row.recommended_size || '',
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getOwnedSlot(memberId, id) {
    const numericId = parsePositiveId(id, 'slot_not_found', '广告位不存在或无权访问');
    const row = db.prepare('SELECT * FROM ad_slots WHERE id = ?').get(numericId);
    if (!row || Number(row.member_id) !== Number(memberId)) throw httpError(404, 'slot_not_found', '广告位不存在或无权访问');
    return row;
  }

  function listPublisherSlots(user) {
    const ctx = getPublisherContext(user);
    const rows = db.prepare('SELECT * FROM ad_slots WHERE member_id = ? ORDER BY id ASC').all(ctx.memberId);
    return { ok: true, slots: rows.map(serializeSlot) };
  }

  function dashboardForPublisher(user) {
    const ctx = getPublisherContext(user);
    const rows = db.prepare('SELECT status, COUNT(*) AS total FROM ad_slots WHERE member_id = ? GROUP BY status').all(ctx.memberId);
    const counts = { active: 0, disabled: 0 };
    for (const row of rows) counts[row.status] = Number(row.total);
    return {
      ok: true,
      displayName: user.publisher.displayName || '',
      slots: { total: counts.active + counts.disabled, active: counts.active, disabled: counts.disabled },
    };
  }

  function createPublisherSlot(user, body) {
    const ctx = getPublisherContext(user);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_request', '请求体必须是 JSON 对象');
    assertUnknownFields(body, ['code', 'name', 'description', 'recommendedSize']);
    const code = normalizeText(body.code, 'code', { max: 40, required: true });
    if (!/^[a-z][a-z0-9_]{2,39}$/.test(code)) throw fieldError('code', '广告位编码需为 3~40 位小写字母、数字或下划线，且以字母开头');
    const name = normalizeText(body.name, 'name', { max: 40, required: true });
    const description = normalizeText(body.description, 'description', { max: 200 });
    const recommendedSize = normalizeText(body.recommendedSize, 'recommendedSize', { max: 40 });
    if (db.prepare('SELECT id FROM ad_slots WHERE code = ?').get(code)) throw httpError(409, 'slot_code_exists', '广告位编码已存在，请更换');
    const stamp = iso();
    const info = db.prepare(`INSERT INTO ad_slots (member_id, code, name, description, recommended_size, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`).run(ctx.memberId, code, name, description, recommendedSize, stamp, stamp);
    return { ok: true, slot: serializeSlot(db.prepare('SELECT * FROM ad_slots WHERE id = ?').get(Number(info.lastInsertRowid))) };
  }

  function updatePublisherSlot(user, id, body) {
    const ctx = getPublisherContext(user);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('invalid_request', '请求体必须是 JSON 对象');
    assertUnknownFields(body, ['name', 'description', 'recommendedSize', 'status', 'code']);
    if (body.code !== undefined) throw fieldError('code', '广告位编码创建后不可修改');
    const allowed = ['name', 'description', 'recommendedSize', 'status'];
    if (!Object.keys(body).some((key) => allowed.includes(key))) throw badRequest('invalid_request', '没有可更新的字段');
    const existing = getOwnedSlot(ctx.memberId, id);
    const name = body.name !== undefined ? normalizeText(body.name, 'name', { max: 40, required: true }) : existing.name;
    const description = body.description !== undefined ? normalizeText(body.description, 'description', { max: 200 }) : existing.description;
    const recommendedSize = body.recommendedSize !== undefined ? normalizeText(body.recommendedSize, 'recommendedSize', { max: 40 }) : existing.recommended_size;
    let status = existing.status;
    if (body.status !== undefined) {
      if (!SLOT_STATUSES.includes(body.status)) throw fieldError('status', '广告位状态只能是 active 或 disabled');
      status = body.status;
    }
    const stamp = iso();
    db.prepare(`UPDATE ad_slots SET name = ?, description = ?, recommended_size = ?, status = ?, updated_at = ? WHERE id = ? AND member_id = ?`)
      .run(name, description, recommendedSize, status, stamp, existing.id, ctx.memberId);
    return { ok: true, slot: serializeSlot(db.prepare('SELECT * FROM ad_slots WHERE id = ?').get(existing.id)) };
  }

  return {
    uploadsDir: uploadDir,
    fetchPartnerProducts,
    dashboardForAdvertiser,
    listAdvertiserProducts,
    listAdvertiserAds,
    getAdvertiserAd,
    createAdvertiserAd,
    updateAdvertiserAd,
    submitAdvertiserAd,
    pauseAdvertiserAd,
    resumeAdvertiserAd,
    deleteAdvertiserAd,
    uploadCreative,
    listAdminAds,
    getAdminAd,
    reviewAdminAd,
    takeDownAdminAd,
    getEligibleAds,
    listPublisherSlots,
    dashboardForPublisher,
    createPublisherSlot,
    updatePublisherSlot,
  };
}

module.exports = {
  AD_STATUSES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_DATA_URL,
  UPLOAD_NAME_RE,
  UPLOAD_PATH_RE,
  mimeForUpload,
  createAdSupply,
};
