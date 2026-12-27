/**
 * 映刻 · WX 广告平台会员客户端
 *
 * 映刻只保存自己的媒体会员凭据，服务端直接按广告平台会员协议签名调用：
 *   POST /api/ad/members/:key/serve
 *   POST /api/ad/members/:key/report
 *
 * 广告平台的密钥、投放数据、用户兴趣档案都不进入映刻数据库；
 * 映刻只代浏览器转发当前登录用户的匿名 ad_uid（游客不带），并透传一次性的请求凭证。
 */
import { createHash, createHmac, randomUUID } from 'node:crypto';

export const DEFAULT_AD_MEMBER_BASE_URL = 'http://127.0.0.1:8090';
export const DEFAULT_AD_MEMBER_KEY = 'dy';
export const DEFAULT_AD_MEMBER_SECRET = 'dy-member-dev-secret-2026';
export const DEFAULT_AD_REQUEST_TIMEOUT_MS = 4000;

const MEMBER_KEY_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const ACTIONS = new Set(['serve', 'report']);

export class AdMemberError extends Error {
  constructor(code, message, status = null) {
    super(message);
    this.name = 'AdMemberError';
    this.code = code;
    this.status = status;
    this.degraded = true;
  }
}

export function normalizeAdBaseUrl(value) {
  let url;
  try {
    url = new URL(String(value || DEFAULT_AD_MEMBER_BASE_URL));
  } catch {
    throw new Error('AD_MEMBER_BASE_URL 不是有效的 URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('AD_MEMBER_BASE_URL 仅支持 http 或 https 协议');
  }
  return url.toString().replace(/\/+$/, '');
}

/** 与广告平台会员验签规则保持一致：对原始请求字节做摘要并参与 HMAC-SHA256。 */
export function signAdMemberRequest({ secret, pathname, timestamp, requestId, rawBody }) {
  if (typeof secret !== 'string' || !secret) throw new Error('signAdMemberRequest 需要 secret');
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || /[\r\n]/.test(pathname)) {
    throw new Error('pathname 必须是以 / 开头的单行路径');
  }
  const timestampText = String(timestamp);
  if (!/^\d{10,16}$/.test(timestampText)) throw new Error('timestamp 格式不正确');
  if (typeof requestId !== 'string' || !REQUEST_ID_RE.test(requestId)) throw new Error('requestId 格式不正确');
  const bodyHash = createHash('sha256').update(rawBody).digest('hex');
  const canonical = ['POST', pathname, timestampText, requestId, bodyHash].join('\n');
  return createHmac('sha256', secret).update(canonical).digest('hex');
}

export function createAdMemberClient({
  baseUrl = process.env.AD_MEMBER_BASE_URL || DEFAULT_AD_MEMBER_BASE_URL,
  key = process.env.AD_MEMBER_KEY || DEFAULT_AD_MEMBER_KEY,
  secret = process.env.AD_MEMBER_SECRET || DEFAULT_AD_MEMBER_SECRET,
  timeoutMs = Number(process.env.AD_REQUEST_TIMEOUT_MS || DEFAULT_AD_REQUEST_TIMEOUT_MS),
  fetchImpl = fetch,
  now = () => Date.now(),
  requestIdFactory = () => randomUUID(),
} = {}) {
  const normalizedBase = normalizeAdBaseUrl(baseUrl);
  if (typeof key !== 'string' || !MEMBER_KEY_RE.test(key)) throw new Error('AD_MEMBER_KEY 格式不正确');
  if (typeof secret !== 'string' || secret.length < 16) throw new Error('AD_MEMBER_SECRET 长度不足');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('AD_REQUEST_TIMEOUT_MS 必须是正数');

  async function call(action, payload) {
    if (!ACTIONS.has(action)) throw new Error(`不支持的广告平台动作：${action}`);
    const pathname = `/api/ad/members/${encodeURIComponent(key)}/${action}`;
    const rawBody = JSON.stringify(payload ?? {});
    const timestamp = String(now());
    const requestId = requestIdFactory();
    const signature = signAdMemberRequest({ secret, pathname, timestamp, requestId, rawBody });

    let response;
    try {
      response = await fetchImpl(`${normalizedBase}${pathname}`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-WX-Key': key,
          'X-WX-Timestamp': timestamp,
          'X-WX-Request-Id': requestId,
          'X-WX-Signature': signature,
        },
        body: rawBody,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error?.name === 'TimeoutError' ? '请求超时' : '无法连接';
      throw new AdMemberError('platform_unavailable', `WX 广告平台${reason}`);
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const code = data && typeof data.error === 'string' && data.error ? data.error : 'platform_error';
      const message =
        data && typeof data.message === 'string' && data.message ? data.message : `WX 广告平台返回 HTTP ${response.status}`;
      throw new AdMemberError(code, message, response.status);
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new AdMemberError('bad_response', 'WX 广告平台返回了无法识别的内容', response.status);
    }
    return data;
  }

  function serve({ slotCode, adUid = null, context = '' } = {}) {
    if (typeof slotCode !== 'string' || !slotCode.trim()) {
      return Promise.reject(new AdMemberError('invalid_request', 'slotCode 不能为空'));
    }
    const payload = { slotCode: slotCode.trim() };
    // 游客不传 adUid，平台按匿名请求兜底；登录用户只传平台签发的匿名标识，不传 unionid/openid。
    if (typeof adUid === 'string' && adUid.trim()) payload.adUid = adUid.trim();
    if (typeof context === 'string' && context.trim()) payload.context = context.trim().slice(0, 64);
    return call('serve', payload);
  }

  function report({ requestId, type, adUid = null } = {}) {
    if (typeof requestId !== 'string' || !requestId.trim()) {
      return Promise.reject(new AdMemberError('invalid_request', 'requestId 不能为空'));
    }
    if (type !== 'impression' && type !== 'click') {
      return Promise.reject(new AdMemberError('invalid_request', '上报类型无效'));
    }
    const payload = { requestId: requestId.trim(), type };
    if (typeof adUid === 'string' && adUid.trim()) payload.adUid = adUid.trim();
    return call('report', payload);
  }

  return { baseUrl: normalizedBase, key, serve, report };
}
