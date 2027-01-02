'use strict';

const crypto = require('node:crypto');

const EVENT_PATH = '/api/ad/members/tb/events';
const BIND_PATH = '/api/ad/members/tb/advertisers/bind';
const CONVERSION_PATH = '/api/ad/members/tb/conversion';
const AD_UID_PATTERN = /^u_[a-f0-9]{24}$/;
const DEFAULT_RETRY_DELAYS_MS = Object.freeze([1000, 5000, 30000, 300000, 900000]);
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_ERROR_LENGTH = 500;

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function truncateError(value) {
  const text = typeof value === 'string' ? value : String(value && value.message ? value.message : value);
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_LENGTH);
}

/**
 * 与 WX 会员接口的签名算法（platform.js verifyMemberSignature）保持一致：
 *   HMAC-SHA256(secret, [METHOD, pathname, timestamp, requestId, sha256(rawBody)].join('\n'))
 */
function signMemberRequest({ method, pathname, timestamp, requestId, rawBody, secret }) {
  const canonical = [method.toUpperCase(), pathname, String(timestamp), requestId, sha256Hex(rawBody)].join('\n');
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

/**
 * 广告平台出站箱：tb 的商城业务（浏览/搜索/加购/下单/开店）只写本地 outbox，
 * 由这里异步、带签名、可重试地同步到 WX。WX 暂停或网络抖动不影响商城主流程。
 */
class AdOutbox {
  constructor(options = {}) {
    if (!options.db) throw new Error('AdOutbox 需要 db');
    this.db = options.db;
    this.wxBaseUrl = String(options.wxBaseUrl || 'http://127.0.0.1:8090').replace(/\/+$/, '');
    this.key = options.key || options.wxAdKey || 'tb';
    this.secret = options.secret || options.wxAdSecret || '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
    this.retryDelaysMs = Array.isArray(options.retryDelaysMs) && options.retryDelaysMs.length
      ? options.retryDelaysMs.map((value) => Math.max(0, Number(value) || 0))
      : DEFAULT_RETRY_DELAYS_MS;
    this.tickMs = Number(options.tickMs) > 0 ? Number(options.tickMs) : 1000;
    this.now = typeof options.now === 'function' ? options.now : () => Date.now();
    this.randomUUID = typeof options.randomUUID === 'function' ? options.randomUUID : () => crypto.randomUUID();
    this.autoStart = options.autoStart !== false;
    this.maxBatch = Number(options.maxBatch) > 0 ? Number(options.maxBatch) : 20;
    this.inFlight = null;
    this.closed = false;
    this.timer = null;
    if (this.autoStart) {
      this.timer = setInterval(() => { this.dispatchSoon(); }, this.tickMs);
      if (typeof this.timer.unref === 'function') this.timer.unref();
      this.dispatchSoon();
    }
  }

  nextBackoff(attempts) {
    const index = Math.max(0, Math.min(this.retryDelaysMs.length - 1, attempts - 1));
    return this.retryDelaysMs[index];
  }

  /**
   * 行为事件入队。未登录或无合法 ad_uid 的游客行为直接忽略（返回 null）。
   * 此方法同步写 SQLite，不发起任何网络请求，可在业务事务内调用。
   */
  enqueueEvent(input, { dispatch = true } = {}) {
    if (!input || typeof input !== 'object') return null;
    const adUid = input.adUid;
    if (typeof adUid !== 'string' || !AD_UID_PATTERN.test(adUid)) return null;
    const nowValue = this.now();
    const eventId = input.eventId || `evt_${this.randomUUID()}`;
    const event = {
      eventId,
      adUid,
      type: input.type,
      productId: input.productId === undefined || input.productId === null ? null : Number(input.productId),
      category: input.category || '',
      title: input.title || '',
      query: input.query || '',
      orderId: input.orderId === undefined || input.orderId === null ? null : String(input.orderId),
      occurredAt: input.occurredAt || new Date(nowValue).toISOString(),
    };
    const info = this.db.prepare(`
      INSERT OR IGNORE INTO ad_outbox (kind, dedupe_key, event_id, payload_json, status, attempts, next_retry_at, last_error, member_code, created_at, updated_at)
      VALUES ('event', ?, ?, ?, 'pending', 0, ?, NULL, 'tb', ?, ?)
    `).run(eventId, eventId, JSON.stringify(event), nowValue, nowValue, nowValue);
    if (info.changes > 0 && dispatch && this.autoStart) this.dispatchSoon();
    return eventId;
  }

  /**
   * 成交归因入队。payload 必须由 TB 服务端根据已创建订单生成，点击凭证只来自落地页写入的 HttpOnly Cookie。
   * 订单先本地提交，再由出站箱异步上报 WX；网络故障或 WX 暂不可用都不影响用户下单。
   */
  enqueueConversion(input, { dispatch = true } = {}) {
    if (!input || !Number.isSafeInteger(Number(input.orderId)) || !input.orderNo ||
        typeof input.clickToken !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(input.clickToken) ||
        !Array.isArray(input.items) || input.items.length === 0) {
      throw new Error('enqueueConversion 参数无效');
    }
    const nowValue = this.now();
    const payload = {
      clickToken: input.clickToken,
      orderId: input.orderNo,
      orderAmountLi: Number(input.orderAmountLi),
      orderTotalLi: Number(input.orderTotalLi),
      items: input.items,
      occurredAt: input.occurredAt || new Date(nowValue).toISOString(),
    };
    const info = this.db.prepare(`
      INSERT INTO ad_conversion_outbox
        (order_id, order_no, click_token, payload_json, status, attempts, next_retry_at, last_error, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'pending', 0, ?, NULL, ?, ?)
    `).run(Number(input.orderId), String(input.orderNo), input.clickToken, JSON.stringify(payload), nowValue, nowValue, nowValue);
    if (info.changes > 0 && dispatch && this.autoStart) this.dispatchSoon();
    return info.changes > 0 ? Number(info.lastInsertRowid) : null;
  }

  /**
   * 商家绑定广告投放商身份。dedupe_key 固定为 bind:<merchantId>：
   * - reset=false：已有 pending/failed/sent 记录时不重置退避，只更新 payload（重试由定时器接管）；
   * - reset=true：立即重新排队（开店、改名、手动重试）。
   */
  queueBind(merchant, { reset = false } = {}) {
    if (!merchant || !Number.isSafeInteger(Number(merchant.id))) throw new Error('queueBind 需要 merchant');
    const merchantId = Number(merchant.id);
    const key = `bind:${merchantId}`;
    const nowValue = this.now();
    const payload = {
      unionId: merchant.wx_unionid || merchant.wxUnionid,
      merchantId,
      shopName: merchant.shop_name || merchant.shopName,
    };
    const existing = this.db.prepare('SELECT id, status FROM ad_outbox WHERE dedupe_key = ?').get(key);
    if (existing && !reset) {
      return Number(existing.id);
    }
    if (existing) {
      this.db.prepare(`
        UPDATE ad_outbox
           SET payload_json = ?, status = 'pending', attempts = 0, next_retry_at = ?, last_error = NULL, updated_at = ?
         WHERE id = ?
      `).run(JSON.stringify(payload), nowValue, nowValue, existing.id);
    } else {
      this.db.prepare(`
        INSERT INTO ad_outbox (kind, dedupe_key, event_id, payload_json, status, attempts, next_retry_at, last_error, member_code, created_at, updated_at)
        VALUES ('bind', ?, NULL, ?, 'pending', 0, ?, NULL, 'tb', ?, ?)
      `).run(key, JSON.stringify(payload), nowValue, nowValue, nowValue);
    }
    this.db.prepare("UPDATE merchants SET bind_status = 'pending', bind_error = NULL WHERE id = ?").run(merchantId);
    if (this.autoStart) this.dispatchSoon();
    return existing ? Number(existing.id) : Number(this.db.prepare('SELECT id FROM ad_outbox WHERE dedupe_key = ?').get(key).id);
  }

  dueRows(nowValue) {
    const regular = this.db.prepare(`
      SELECT * FROM ad_outbox
       WHERE status IN ('pending', 'failed')
         AND (next_retry_at IS NULL OR next_retry_at <= ?)
       ORDER BY id ASC
       LIMIT ?
    `).all(nowValue, this.maxBatch).map((row) => ({ ...row, _source: 'ad_outbox' }));
    const conversions = this.db.prepare(`
      SELECT *, 'conversion' AS kind FROM ad_conversion_outbox
       WHERE status IN ('pending', 'failed')
         AND (next_retry_at IS NULL OR next_retry_at <= ?)
       ORDER BY id ASC
       LIMIT ?
    `).all(nowValue, this.maxBatch).map((row) => ({ ...row, _source: 'ad_conversion_outbox' }));
    return [...regular, ...conversions]
      .sort((a, b) => Number(a.next_retry_at || 0) - Number(b.next_retry_at || 0) || Number(a.id) - Number(b.id))
      .slice(0, this.maxBatch);
  }

  dispatchSoon() {
    if (this.closed) return this.inFlight || Promise.resolve();
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.runLoop()
      .catch(() => { /* runLoop 已逐条处理错误，这里仅兜底防止未处理拒绝 */ })
      .finally(() => { this.inFlight = null; });
    return this.inFlight;
  }

  async runLoop() {
    let processed = 0;
    while (!this.closed) {
      const nowValue = this.now();
      const rows = this.dueRows(nowValue);
      if (!rows.length) break;
      let progressed = false;
      for (const row of rows) {
        if (this.closed) break;
        const outcome = await this.processRow(row);
        processed += 1;
        if (outcome !== 'skipped') progressed = true;
      }
      if (!progressed) break;
      if (processed > 500) break;
    }
    return processed;
  }

  async processRow(row) {
    let payload;
    try {
      payload = JSON.parse(row.payload_json);
    } catch (error) {
      this.markDead(row, 'invalid_outbox_payload');
      return 'dead';
    }
    const isBind = row.kind === 'bind';
    const isConversion = row.kind === 'conversion';
    const pathname = isBind ? BIND_PATH : isConversion ? CONVERSION_PATH : EVENT_PATH;
    const method = 'POST';
    const rawBody = JSON.stringify(isBind || isConversion ? payload : { events: [payload] });
    const timestamp = String(this.now());
    const requestId = this.randomUUID();
    const headers = {
      'Content-Type': 'application/json',
      'X-WX-Key': this.key,
      'X-WX-Timestamp': timestamp,
      'X-WX-Request-Id': requestId,
      'X-WX-Signature': signMemberRequest({ method, pathname, timestamp, requestId, rawBody, secret: this.secret }),
    };
    let response = null;
    let data = null;
    try {
      response = await this.fetchImpl(`${this.wxBaseUrl}${pathname}`, {
        method,
        headers,
        body: rawBody,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const text = await response.text();
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    } catch (error) {
      this.markRetry(row, `WX 请求失败：${truncateError(error && error.cause ? error.cause : error)}`);
      return 'failed';
    }

    if (response.ok && data && data.ok === true) {
      if (!isBind) {
        const rejected = Array.isArray(data.rejected) ? data.rejected : [];
        if (rejected.length > 0) {
          const reason = rejected[0] && rejected[0].reason ? String(rejected[0].reason) : 'rejected';
          this.markDead(row, `WX 拒收：${reason}`);
          return 'dead';
        }
      }
      this.markSent(row, payload);
      return 'sent';
    }

    const code = data && (data.code || data.error) ? String(data.code || data.error) : `http_${response.status}`;
    const message = data && data.message ? String(data.message) : truncateError('');
    if (isConversion && response.status >= 400 && response.status < 500 && ![408, 425, 429].includes(response.status)) {
      this.markDead(row, `WX ${response.status} ${code}${message ? `：${message}` : ''}`);
      return 'dead';
    }
    this.markRetry(row, `WX ${response.status} ${code}${message ? `：${message}` : ''}`);
    return 'failed';
  }

  markSent(row, payload) {
    const nowValue = this.now();
    const nextAttempts = Number(row.attempts) + 1;
    const table = row._source === 'ad_conversion_outbox' ? 'ad_conversion_outbox' : 'ad_outbox';
    this.db.prepare(`
      UPDATE ${table} SET status = 'sent', attempts = ?, next_retry_at = NULL, last_error = NULL, updated_at = ? WHERE id = ?
    `).run(nextAttempts, nowValue, row.id);
    if (row.kind === 'bind' && payload && payload.merchantId) {
      this.db.prepare("UPDATE merchants SET bind_status = 'bound', bind_error = NULL, updated_at = ? WHERE id = ?")
        .run(new Date(nowValue).toISOString(), payload.merchantId);
    }
  }

  markDead(row, reason) {
    const nowValue = this.now();
    const nextAttempts = Number(row.attempts) + 1;
    const error = truncateError(reason);
    const table = row._source === 'ad_conversion_outbox' ? 'ad_conversion_outbox' : 'ad_outbox';
    this.db.prepare(`
      UPDATE ${table} SET status = 'dead', attempts = ?, next_retry_at = NULL, last_error = ?, updated_at = ? WHERE id = ?
    `).run(nextAttempts, error, nowValue, row.id);
    this.markBindFailure(row, error, nowValue);
  }

  markRetry(row, reason) {
    const nowValue = this.now();
    const nextAttempts = Number(row.attempts) + 1;
    const error = truncateError(reason);
    const nextRetryAt = nowValue + this.nextBackoff(nextAttempts);
    const table = row._source === 'ad_conversion_outbox' ? 'ad_conversion_outbox' : 'ad_outbox';
    this.db.prepare(`
      UPDATE ${table} SET status = 'failed', attempts = ?, next_retry_at = ?, last_error = ?, updated_at = ? WHERE id = ?
    `).run(nextAttempts, nextRetryAt, error, nowValue, row.id);
    this.markBindFailure(row, error, nowValue);
  }

  markBindFailure(row, error, nowValue) {
    if (row.kind !== 'bind') return;
    let merchantId = null;
    try { merchantId = JSON.parse(row.payload_json).merchantId; } catch (_) { /* ignore */ }
    if (!merchantId) return;
    this.db.prepare("UPDATE merchants SET bind_status = 'failed', bind_error = ?, updated_at = ? WHERE id = ?")
      .run(error, new Date(nowValue).toISOString(), merchantId);
  }

  async close() {
    this.closed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.inFlight) {
      try { await this.inFlight; } catch (_) { /* ignore */ }
    }
  }
}

module.exports = {
  AdOutbox,
  signMemberRequest,
  EVENT_PATH,
  BIND_PATH,
  CONVERSION_PATH,
  DEFAULT_RETRY_DELAYS_MS,
};
