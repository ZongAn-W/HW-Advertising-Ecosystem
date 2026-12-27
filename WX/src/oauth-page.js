'use strict';

const crypto = require('node:crypto');

const ICONS = {
  wechat:
    '<path fill="currentColor" stroke="none" d="M9.4 4.2C5.5 4.2 2.3 6.9 2.3 10.2c0 1.9 1.1 3.6 2.8 4.7l-.7 2.2 2.5-1.3c.8.2 1.6.4 2.5.4h.5a5.4 5.4 0 0 1-.2-1.4c0-3.2 3-5.7 6.8-5.7h.7c-.7-2.7-3.6-4.9-7.8-4.9Z"/><circle cx="6.8" cy="9" r="0.9" fill="#fff" stroke="none"/><circle cx="11.6" cy="9" r="0.9" fill="#fff" stroke="none"/><path fill="currentColor" stroke="none" d="M22 14.5c0-2.8-2.7-5-6.1-5s-6.1 2.2-6.1 5 2.7 5 6.1 5c.8 0 1.5-.1 2.2-.3l2.1 1.1-.6-1.9c1.5-.9 2.4-2.3 2.4-3.9Z"/><circle cx="13.9" cy="13.7" r="0.8" fill="#fff" stroke="none"/><circle cx="18" cy="13.7" r="0.8" fill="#fff" stroke="none"/>',
  shield:
    '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
  qrCode:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2M14 19h2M19 19h2v2h-2z"/>',
  scan:
    '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  refresh:
    '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  lock:
    '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.2"/>',
  error:
    '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.2"/>',
  phone:
    '<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10 5.5h4M11 18.5h2"/>',
};

const AVATAR_CLASSES = new Map([
  ['#07c160', 'wx-avatar--green'],
  ['#2f8fb3', 'wx-avatar--blue'],
  ['#8b6fe8', 'wx-avatar--violet'],
  ['#e59b2d', 'wx-avatar--amber'],
  ['#d85d8e', 'wx-avatar--rose'],
  ['#2f9e7a', 'wx-avatar--teal'],
]);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function avatarClassFor(color) {
  const normalized = String(color || '').toLowerCase();
  return AVATAR_CLASSES.get(normalized) || 'wx-avatar--green';
}

function finderCell(x, y, ox, oy) {
  const dx = x - ox;
  const dy = y - oy;
  if (dx < 0 || dy < 0 || dx > 6 || dy > 6) return null;
  if (dx === 0 || dx === 6 || dy === 0 || dy === 6) return true;
  return dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
}

// 生成仅用于界面演示的确定性二维码图案。它不可被真实微信扫描，真实操作由右侧模拟器完成。
function decorativeQrSvg(seed) {
  const size = 29;
  const digest = crypto.createHash('sha256').update(String(seed)).digest();
  let state = digest.readUInt32LE(0) || 0x9e3779b9;
  const parts = ['<rect width="29" height="29" rx="1.2" fill="#fff"/>'];
  let path = '';
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      let finder = finderCell(x, y, 0, 0);
      if (finder === null) finder = finderCell(x, y, size - 7, 0);
      if (finder === null) finder = finderCell(x, y, 0, size - 7);
      let dark;
      if (finder !== null) {
        dark = finder;
      } else if (
        (x < 8 && y < 8) ||
        (x >= size - 8 && y < 8) ||
        (x < 8 && y >= size - 8) ||
        (x >= 10 && x <= 18 && y >= 10 && y <= 18)
      ) {
        dark = false;
      } else {
        dark = (state & 0x80000000) !== 0;
      }
      if (dark) path += `M${x} ${y}h1v1h-1z`;
    }
  }
  parts.push(`<path d="${path}" fill="#173426"/>`);
  return `<svg class="wx-qr-svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true">${parts.join('')}</svg>`;
}

function safeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function shell(title, body) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/wechat.css">
</head>
<body class="wx-page">
${body}
</body>
</html>`;
}

function renderErrorPage({ title = '无法发起授权', message = '授权请求无效。', hint = '请返回应用后重新发起微信登录。' } = {}) {
  return shell(
    `${title} · 微信模拟开放平台`,
    `<header class="wx-topbar">
  <div class="wx-topbar-inner">
    <div class="wx-topbar-brand"><span class="wx-topbar-logo">${icon('wechat')}</span><span><strong>微信模拟开放平台</strong><small>WECHAT MOCK OPEN PLATFORM</small></span></div>
    <span class="wx-topbar-badge">本地教学演示 · 非腾讯官方服务</span>
  </div>
</header>
<main class="wx-stage wx-stage--center">
  <section class="wx-error-card" role="alert">
    <span class="wx-error-icon">${icon('error')}</span>
    <p class="wx-error-eyebrow">OAUTH REQUEST ERROR</p>
    <h1>${escapeHtml(title)}</h1>
    <p class="wx-error-message">${escapeHtml(message)}</p>
    <p class="wx-error-hint">${icon('info')}<span>${escapeHtml(hint)}</span></p>
  </section>
  <p class="wx-stage-foot">WX Mock OAuth 2.0 Server · 仅用于课程演示与本地联调</p>
</main>`,
  );
}

function renderLandingPage({ appUrl = 'http://127.0.0.1:8080' } = {}) {
  const safeAppUrl = /^https?:\/\//i.test(String(appUrl || '')) ? String(appUrl) : 'http://127.0.0.1:8080';
  return shell(
    '模拟微信开放平台 · WX Mock OAuth 2.0 Server',
    `<header class="wx-topbar">
  <div class="wx-topbar-inner">
    <div class="wx-topbar-brand"><span class="wx-topbar-logo">${icon('wechat')}</span><span><strong>微信模拟开放平台</strong><small>WECHAT MOCK OPEN PLATFORM</small></span></div>
    <span class="wx-topbar-badge">本地教学演示 · 非腾讯官方服务</span>
  </div>
</header>
<main class="wx-stage wx-stage--center">
  <section class="wx-error-card wx-landing-card" aria-labelledby="wxLandingTitle">
    <span class="wx-error-icon wx-landing-icon">${icon('wechat')}</span>
    <p class="wx-error-eyebrow">WX MOCK OPEN PLATFORM</p>
    <h1 id="wxLandingTitle">模拟微信开放平台</h1>
    <p class="wx-error-message">这里是运行在本地的模拟微信 OAuth 2.0 服务，用于演示「橙淘」的微信扫码授权登录。它完整走通授权码流程，不连接真实微信，也不会读取任何真实微信资料。</p>
    <div class="wx-landing-actions">
      <a class="wx-landing-btn wx-landing-btn--primary" href="${escapeHtml(safeAppUrl)}">前往橙淘，发起微信登录</a>
      <a class="wx-landing-btn" href="/ad/login">进入广告投送控制台</a>
      <a class="wx-landing-btn" href="/api/health" target="_blank" rel="noopener">查看服务状态</a>
    </div>
    <div class="wx-landing-steps" aria-label="使用方式">
      <div><b>01</b><span><strong>从橙淘发起</strong><small>在登录弹窗点击「微信登录」，WX 才会创建一次性授权请求。</small></span></div>
      <div><b>02</b><span><strong>选择演示账号</strong><small>橙小友、山茶同学、阿泽、小鹿、南南、映刻运营；扫码后可确认或取消本次授权。</small></span></div>
      <div><b>03</b><span><strong>自动创建或绑定</strong><small>橙淘服务端用 code 换取令牌与用户资料，再建立自己的登录会话。</small></span></div>
    </div>
    <p class="wx-error-hint">${icon('info')}<span>直接打开本页只用于查看服务说明。授权页地址为 <b>/oauth/authorize</b>，必须由橙淘携带 client_id、redirect_uri、state 等参数发起。广告投送控制台入口为 <b>/ad/login</b>。</span></p>
  </section>
  <p class="wx-stage-foot">WX Mock OAuth 2.0 Server · 仅用于课程演示与本地联调</p>
</main>`,
  );
}

function renderAuthorizePage({ transaction, clientName, profiles, codeTtlSeconds }) {
  const boot = {
    txId: transaction.txId,
    status: 'pending',
    expiresAtMs: transaction.expiresAtMs,
    clientName,
    scope: transaction.scope,
    profiles: profiles.map((profile) => ({
      id: Number(profile.id),
      nickname: profile.nickname,
      avatarClass: avatarClassFor(profile.avatar_color),
    })),
    codeTtlSeconds,
  };
  return shell(
    `微信授权登录 · ${clientName}`,
    `<a class="wx-skip" href="#wxPhoneBody">跳到模拟手机操作</a>
<header class="wx-topbar">
  <div class="wx-topbar-inner">
    <div class="wx-topbar-brand"><span class="wx-topbar-logo">${icon('wechat')}</span><span><strong>微信模拟开放平台</strong><small>WECHAT MOCK OPEN PLATFORM</small></span></div>
    <span class="wx-topbar-badge">本地教学演示 · 非腾讯官方服务</span>
  </div>
</header>
<main class="wx-stage">
  <section class="wx-card" id="wxAuthCard" aria-labelledby="wxTitle">
    <div class="wx-head">
      <div class="wx-head-top">
        <p class="eyebrow">WECHAT OAUTH · 模拟授权</p>
        <span class="wx-demo-badge">${icon('shield')}非真实微信授权</span>
      </div>
      <h1 id="wxTitle">微信授权登录</h1>
      <p>「${escapeHtml(clientName)}」申请使用你的微信账号登录。本页面由本地 WX 模拟服务提供，完整演示 OAuth 2.0 授权码流程，不会连接真实微信。</p>
    </div>
    <div class="wx-login-grid">
      <section class="wx-qr-panel" aria-label="授权二维码">
        <div class="wx-qr-brand">
          <span class="wx-brand-logo">${icon('wechat')}</span>
          <div><strong>${escapeHtml(clientName)} · 微信授权</strong><small>使用模拟手机扫码并确认登录</small></div>
          <span class="wx-demo-pill">演示</span>
        </div>
        <div class="wx-qr-main">
          <div class="wx-qr-frame" id="wxQrFrame">
            <div class="wx-qr-code">
              ${decorativeQrSvg(transaction.txId)}
              <span class="wx-scan-beam" id="wxScanBeam"></span>
              <span class="wx-qr-logo">${icon('wechat')}</span>
              <div class="wx-qr-stamp" id="wxQrStamp" hidden>${icon('check')}已扫码</div>
            </div>
          </div>
          <div class="wx-qr-side">
            <div class="wx-status" id="wxStatus" role="status" aria-live="polite">
              <span class="wx-status-icon" id="wxStatusIcon">${icon('qrCode')}</span>
              <div><strong id="wxStatusTitle">等待扫码</strong><small id="wxStatusHint">请选择演示微信账号并点击「模拟扫码」。</small></div>
            </div>
            <div class="wx-qr-foot">
              <span class="wx-countdown">${icon('clock')}有效期 <b id="wxCountdown">05:00</b></span>
              <button type="button" class="wx-refresh-link" id="wxRefreshBtn">${icon('refresh')}刷新二维码</button>
            </div>
          </div>
        </div>
      </section>
      <section class="wx-phone-panel" aria-label="模拟手机微信">
        <div class="wx-phone-top">
          <span class="wx-phone-brand">${icon('wechat')}微信 · 模拟器</span>
          <span class="wx-phone-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        </div>
        <div class="wx-phone-body" id="wxPhoneBody" aria-live="polite"></div>
        <div class="wx-phone-bottom">${icon('lock')}纯本地模拟流程，不读取真实微信资料</div>
      </section>
    </div>
    <div class="wx-card-foot">
      <div class="wx-foot-note">${icon('shield')}<span>授权成功后，浏览器会携带一次性 <b>授权码 code</b> 与 <b>state</b> 跳回「${escapeHtml(clientName)}」，再由应用服务端完成令牌交换与登录。</span></div>
      <span class="wx-foot-caption">授权码 ${Math.max(1, Math.round(codeTtlSeconds / 60))} 分钟内有效 · 仅可使用一次 · 访问令牌由服务端保管</span>
    </div>
  </section>
  <p class="wx-stage-foot">WX Mock OAuth 2.0 Server · 仅用于课程演示与本地联调</p>
</main>
<div class="wx-toast" id="wxToast" role="status" aria-live="polite" hidden></div>
<script type="application/json" id="wxBoot">${safeJson(boot)}</script>
<script src="/assets/wechat.js" defer></script>`,
  );
}

module.exports = {
  renderLandingPage,
  renderAuthorizePage,
  renderErrorPage,
  avatarClassFor,
  escapeHtml,
  decorativeQrSvg,
};
