/**
 * 映刻 · WX 模拟微信开放平台 OAuth 2.0 客户端
 *
 * 仅使用服务端到服务端的接口：
 *   POST /oauth/token      用一次性授权码换取访问令牌
 *   GET  /oauth/userinfo   用访问令牌读取模拟微信用户资料
 *
 * 浏览器只负责被重定向到 WX 授权页并携带 code/state 回到映刻；
 * client_secret 与 access_token 不会离开映刻服务端。
 */

export const DEFAULT_WX_BASE_URL = 'http://127.0.0.1:8090';
export const DEFAULT_WX_CLIENT_ID = 'yingke-demo-app';
export const DEFAULT_WX_CLIENT_SECRET = 'yingke-demo-secret-2026';
export const DEFAULT_WX_REDIRECT_URI = 'http://127.0.0.1:3001/api/auth/wechat/callback';
export const WX_SCOPE = 'snsapi_login';

export class WechatOAuthError extends Error {
  constructor(code, message, status = null) {
    super(message);
    this.name = 'WechatOAuthError';
    this.code = code;
    this.status = status;
  }
}

export function normalizeWxBaseUrl(value) {
  let url;
  try {
    url = new URL(String(value || DEFAULT_WX_BASE_URL));
  } catch {
    throw new Error('WX_BASE_URL 不是有效的 URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('WX_BASE_URL 仅支持 http 或 https 协议');
  }
  return url.toString().replace(/\/+$/, '');
}

export function createWechatClient({
  baseUrl = process.env.WX_BASE_URL || DEFAULT_WX_BASE_URL,
  clientId = process.env.WX_CLIENT_ID || DEFAULT_WX_CLIENT_ID,
  clientSecret = process.env.WX_CLIENT_SECRET || DEFAULT_WX_CLIENT_SECRET,
  redirectUri = process.env.WX_REDIRECT_URI || DEFAULT_WX_REDIRECT_URI,
  fetchImpl = fetch,
  timeoutMs = 8000,
} = {}) {
  const normalizedBase = normalizeWxBaseUrl(baseUrl);
  if (typeof clientId !== 'string' || !clientId.trim()) throw new Error('WX_CLIENT_ID 不能为空');
  if (typeof clientSecret !== 'string' || !clientSecret) throw new Error('WX_CLIENT_SECRET 不能为空');
  if (typeof redirectUri !== 'string' || !redirectUri) throw new Error('WX_REDIRECT_URI 不能为空');

  async function wxRequest(pathname, options, kind) {
    let response;
    try {
      response = await fetchImpl(`${normalizedBase}${pathname}`, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error?.name === 'TimeoutError' ? '请求超时' : '无法连接';
      throw new WechatOAuthError('unavailable', `WX 模拟微信服务${reason}`, 503);
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const detail =
        (data && typeof data.error_description === 'string' && data.error_description) ||
        (data && typeof data.error === 'string' && data.error) ||
        `HTTP ${response.status}`;
      throw new WechatOAuthError(
        kind === 'token' ? 'token_failed' : 'profile_failed',
        kind === 'token' ? `微信授权码兑换失败：${detail}` : `读取微信用户资料失败：${detail}`,
        response.status
      );
    }
    if (!data || typeof data !== 'object') {
      throw new WechatOAuthError('bad_response', 'WX 模拟微信服务返回了无法识别的内容', 502);
    }
    return data;
  }

  function buildAuthorizeUrl({ state, redirect = redirectUri }) {
    if (typeof state !== 'string' || !state) throw new Error('buildAuthorizeUrl 需要 state');
    const url = new URL('/oauth/authorize', `${normalizedBase}/`);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirect);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', WX_SCOPE);
    url.searchParams.set('state', state);
    return url.toString();
  }

  async function exchangeCode(code, redirect = redirectUri) {
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirect,
    });
    const data = await wxRequest(
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      },
      'token'
    );
    if (typeof data.access_token !== 'string' || !data.access_token || typeof data.openid !== 'string' || !data.openid) {
      throw new WechatOAuthError('bad_response', 'WX 令牌响应缺少 access_token 或 openid', 502);
    }
    return {
      accessToken: data.access_token,
      openid: data.openid,
      unionid: typeof data.unionid === 'string' && data.unionid ? data.unionid : null,
      scope: typeof data.scope === 'string' ? data.scope : '',
      expiresIn: Number.isFinite(Number(data.expires_in)) ? Number(data.expires_in) : 0,
    };
  }

  async function fetchUserInfo(accessToken) {
    const data = await wxRequest(
      '/oauth/userinfo',
      {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
      },
      'profile'
    );
    if (typeof data.openid !== 'string' || !data.openid) {
      throw new WechatOAuthError('bad_response', 'WX 用户资料缺少 openid', 502);
    }
    const nickname =
      typeof data.nickname === 'string' && data.nickname.trim() ? data.nickname.trim().slice(0, 20) : '微信用户';
    const avatarColor =
      typeof data.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.avatarColor)
        ? data.avatarColor.toLowerCase()
        : '#07c160';
    return {
      openid: data.openid,
      unionid: typeof data.unionid === 'string' && data.unionid ? data.unionid : null,
      nickname,
      avatarColor,
      adUid:
        typeof data.ad_uid === 'string' && data.ad_uid.trim()
          ? data.ad_uid.trim().slice(0, 128)
          : null,
    };
  }

  async function checkHealth() {
    const data = await wxRequest('/api/health', { method: 'GET', headers: { Accept: 'application/json' } }, 'profile');
    if (data.service !== 'wx-mock-oauth') {
      throw new WechatOAuthError('bad_response', '目标服务不是 WX 模拟微信开放平台', 502);
    }
    return true;
  }

  return {
    baseUrl: normalizedBase,
    clientId,
    redirectUri,
    buildAuthorizeUrl,
    exchangeCode,
    fetchUserInfo,
    checkHealth,
  };
}
