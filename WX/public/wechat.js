(function () {
  'use strict';

  const bootElement = document.getElementById('wxBoot');
  if (!bootElement) return;
  let boot;
  try {
    boot = JSON.parse(bootElement.textContent || '{}');
  } catch {
    return;
  }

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

  function icon(name) {
    return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const $ = (id) => document.getElementById(id);
  const card = $('wxAuthCard');
  const phoneBody = $('wxPhoneBody');
  const qrFrame = $('wxQrFrame');
  const statusBox = $('wxStatus');
  const statusIcon = $('wxStatusIcon');
  const statusTitle = $('wxStatusTitle');
  const statusHint = $('wxStatusHint');
  const countdown = $('wxCountdown');
  const refreshButton = $('wxRefreshBtn');
  const toast = $('wxToast');
  if (!card || !phoneBody || !qrFrame || !statusBox || !countdown || !refreshButton) return;

  const state = {
    txId: String(boot.txId || ''),
    status: 'pending',
    expiresAtMs: Number(boot.expiresAtMs) || Date.now(),
    clientName: String(boot.clientName || '应用'),
    profiles: Array.isArray(boot.profiles) ? boot.profiles : [],
    profile: null,
    busyAction: null,
    error: '',
  };
  let toastTimer = null;
  let tickTimer = null;
  let initialQrMarkup = qrFrame.innerHTML;

  const STATUS_META = {
    pending: {
      cls: '',
      icon: 'qrCode',
      title: '等待扫码',
      hint: '选择一个演示微信账号，点击「模拟扫码」。',
    },
    scanned: {
      cls: 'wx-status--scanned',
      icon: 'check',
      title: '已扫码，等待确认',
      hint: '请在模拟手机上点击「确认登录」。',
    },
    confirming: {
      cls: 'wx-status--confirming',
      spinner: true,
      title: '正在确认授权',
      hint: '授权码即将签发，请稍候…',
    },
    authorizing: {
      cls: 'wx-status--confirming',
      icon: 'check',
      title: '已确认，正在跳转',
      hint: '即将携带一次性授权码回到应用。',
    },
    expired: {
      cls: 'wx-status--expired',
      icon: 'clock',
      title: '二维码已过期',
      hint: '请点击「刷新二维码」重新获取。',
    },
    denied: {
      cls: 'wx-status--cancelled',
      icon: 'close',
      title: '已取消授权',
      hint: '正在返回应用，本次不会登录。',
    },
  };

  function formatRemaining(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
    return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function avatarMarkup(profile) {
    const first = Array.from(String(profile.nickname || '微').trim())[0] || '微';
    const cls = /^wx-avatar--[a-z]+$/.test(profile.avatarClass || '') ? profile.avatarClass : 'wx-avatar--green';
    return `<span class="wx-avatar ${cls}">${escapeHtml(first)}</span>`;
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
      toast.hidden = true;
    }, 2600);
  }

  function renderQr() {
    if (state.status === 'expired') {
      qrFrame.classList.add('is-empty');
      qrFrame.innerHTML = `<div class="wx-empty-icon">${icon('clock')}</div><span>本次授权二维码已过期<br>请刷新后重新扫码</span>`;
      return;
    }
    if (qrFrame.classList.contains('is-empty')) {
      qrFrame.classList.remove('is-empty');
      qrFrame.innerHTML = initialQrMarkup;
    }
    const scanned = state.status === 'scanned' || state.status === 'confirming' || state.status === 'authorizing';
    qrFrame.classList.toggle('is-scanned', scanned);
    const beam = $('wxScanBeam');
    const stamp = $('wxQrStamp');
    if (beam) beam.hidden = scanned;
    if (stamp) stamp.hidden = !scanned;
    if (stamp && state.status === 'authorizing') {
      stamp.innerHTML = `${icon('check')}已确认`;
    }
  }

  function renderStatus() {
    const meta = STATUS_META[state.status] || STATUS_META.pending;
    statusBox.className = `wx-status ${meta.cls}`.trim();
    if (statusIcon) {
      statusIcon.innerHTML = meta.spinner ? '<span class="wx-spinner wx-spinner--green"></span>' : icon(meta.icon || 'info');
    }
    if (statusTitle) statusTitle.textContent = meta.title;
    if (statusHint) statusHint.textContent = meta.hint;
    if (refreshButton) refreshButton.disabled = state.busyAction !== null;
  }

  function renderPhone() {
    const busy = state.busyAction !== null;
    const clientName = escapeHtml(state.clientName);

    if (state.status === 'pending') {
      if (state.profiles.length === 0) {
        phoneBody.innerHTML = `<div class="wx-phone-wait"><span class="wx-wait-illustration is-orange">${icon('error')}</span><strong>暂无演示微信账号</strong><span>请检查 WX 模拟服务数据库后重试。</span></div>`;
        return;
      }
      const options = state.profiles
        .map(
          (profile) => `<button type="button" class="wx-account-option" data-wx-scan="${Number(profile.id)}">
            ${avatarMarkup(profile)}
            <span class="wx-account-copy"><strong>${escapeHtml(profile.nickname)}</strong><small>模拟微信用户 · 扫码后由你确认授权</small></span>
            <span class="wx-scan-cta">${icon('scan')}模拟扫码</span>
          </button>`,
        )
        .join('');
      phoneBody.innerHTML = `<div class="wx-pick-head"><strong>选择演示微信账号</strong><span>点击「模拟扫码」，即代表用该账号扫描了左侧二维码。</span></div>
        <div class="wx-account-list">${options}</div>
        <p class="wx-pick-tip">${icon('info')}<span>纯本地模拟流程：不连接真实微信。首次授权时，应用会用 openid 创建或绑定本地账号。</span></p>`;
      return;
    }

    if (state.status === 'scanned' || state.status === 'confirming' || state.status === 'authorizing') {
      const profile = state.profile || state.profiles[0] || { nickname: '微信用户', avatarClass: 'wx-avatar--green' };
      const confirming = state.status === 'confirming';
      const authorizing = state.status === 'authorizing';
      const denying = state.busyAction === 'deny';
      const disabled = busy || authorizing ? ' disabled' : '';
      let approveLabel = `确认登录 ${clientName}`;
      if (confirming) approveLabel = '<span class="wx-spinner wx-spinner--dark"></span>正在确认授权…';
      else if (authorizing) approveLabel = `${icon('check')}授权成功，正在跳转…`;
      const denyLabel = denying ? '正在取消…' : '取消登录';
      const errorMarkup = state.error
        ? `<div class="wx-inline-error" role="alert">${icon('error')}<span>${escapeHtml(state.error)}</span></div>`
        : '';
      phoneBody.innerHTML = `<div class="wx-authorized">
          <div class="wx-phone-account">
            ${avatarMarkup(profile)}
            <span class="wx-phone-account-copy"><strong>${escapeHtml(profile.nickname)}</strong><span>模拟微信账号 · 已扫码</span></span>
            <span class="wx-check">${icon('check')}</span>
          </div>
          <div class="wx-permission">
            <span class="wx-permission-icon">${icon('wechat')}</span>
            <div><strong>「${clientName}」申请登录</strong><p>获取你的模拟微信昵称，并为你创建或登录对应的应用账号。</p></div>
          </div>
          ${errorMarkup}
          <div class="wx-phone-actions">
            <button type="button" class="wx-btn wx-btn--green" data-wx-action="approve"${disabled}>${approveLabel}</button>
            <button type="button" class="wx-btn wx-btn--ghost" data-wx-action="deny"${disabled}>${denyLabel}</button>
          </div>
          <p class="wx-deny-note">${icon('lock')}仅模拟授权，不会读取真实微信资料</p>
        </div>`;
      return;
    }

    if (state.status === 'expired') {
      const note = state.error
        ? `<div class="wx-inline-error" role="alert">${icon('error')}<span>${escapeHtml(state.error)}</span></div>`
        : '';
      phoneBody.innerHTML = `<div class="wx-phone-wait">
          <span class="wx-wait-illustration is-orange">${icon('clock')}</span>
          <strong>二维码已过期</strong>
          <span>为了账号安全，本次授权请求已失效。请刷新二维码后重新扫码。</span>
          ${note}
          <button type="button" class="wx-btn wx-btn--green wx-refresh-btn" data-wx-action="refresh">${icon('refresh')}刷新二维码</button>
        </div>`;
      return;
    }

    if (state.status === 'denied') {
      phoneBody.innerHTML = `<div class="wx-phone-wait"><span class="wx-wait-illustration is-grey">${icon('close')}</span><strong>本次授权已取消</strong><span>没有登录任何账号，正在返回应用。</span></div>`;
    }
  }

  function renderAll() {
    renderQr();
    renderStatus();
    renderPhone();
    const remaining = state.expiresAtMs - Date.now();
    countdown.textContent = formatRemaining(remaining);
    card.setAttribute('aria-busy', state.busyAction === null ? 'false' : 'true');
  }

  async function postJson(path, body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body || {}),
        signal: controller.signal,
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      return { ok: response.ok, status: response.status, data: data || {} };
    } finally {
      clearTimeout(timeout);
    }
  }

  function expireIfNeeded() {
    if (state.status !== 'pending' && state.status !== 'scanned') return false;
    if (Date.now() < state.expiresAtMs) return false;
    if (state.busyAction !== null) return false;
    state.status = 'expired';
    state.error = '';
    renderAll();
    return true;
  }

  function tick() {
    const remaining = state.expiresAtMs - Date.now();
    countdown.textContent = formatRemaining(remaining);
    if (remaining <= 0) expireIfNeeded();
  }

  function refresh() {
    if (state.busyAction !== null) return;
    window.location.reload();
  }

  async function scan(wxUserId) {
    if (state.status !== 'pending' || state.busyAction !== null) return;
    if (expireIfNeeded()) return;
    state.busyAction = 'scan';
    state.error = '';
    try {
      const result = await postJson(`/api/oauth/authorize/${encodeURIComponent(state.txId)}/scan`, {
        wxUserId,
      });
      if (result.ok && result.data.status === 'scanned') {
        state.profile = result.data.profile || state.profiles.find((item) => Number(item.id) === wxUserId) || null;
        state.status = 'scanned';
        state.busyAction = null;
        state.error = '';
        renderAll();
        const approveButton = phoneBody.querySelector('[data-wx-action="approve"]');
        if (approveButton) approveButton.focus({ preventScroll: true });
        return;
      }
      state.busyAction = null;
      if (result.status === 410) {
        state.status = 'expired';
        state.error = '';
        renderAll();
        return;
      }
      showToast(result.data.message || '模拟扫码失败，请重试');
    } catch {
      state.busyAction = null;
      showToast('无法连接 WX 模拟服务，请确认服务正在运行后重试');
    }
  }

  async function approve() {
    if (state.status !== 'scanned' || state.busyAction !== null) return;
    if (expireIfNeeded()) return;
    state.busyAction = 'approve';
    state.status = 'confirming';
    state.error = '';
    renderAll();
    try {
      const result = await postJson(`/api/oauth/authorize/${encodeURIComponent(state.txId)}/approve`, {});
      if (result.ok && result.data.redirectUrl) {
        state.status = 'authorizing';
        state.busyAction = null;
        state.error = '';
        renderAll();
        window.location.assign(result.data.redirectUrl);
        return;
      }
      state.busyAction = null;
      if (result.status === 410 || result.data.error === 'transaction_closed' || result.data.error === 'scan_required') {
        state.status = 'expired';
        state.error = result.data.error === 'transaction_closed' ? '' : result.data.message || '';
        renderAll();
        return;
      }
      state.status = 'scanned';
      state.error = result.data.message || '确认授权失败，请重试';
      renderAll();
    } catch {
      state.status = 'scanned';
      state.busyAction = null;
      state.error = '无法连接 WX 模拟服务，请确认服务正在运行后重试';
      renderAll();
    }
  }

  async function deny() {
    if (state.status !== 'scanned' || state.busyAction !== null) return;
    if (expireIfNeeded()) return;
    state.busyAction = 'deny';
    state.error = '';
    renderAll();
    try {
      const result = await postJson(`/api/oauth/authorize/${encodeURIComponent(state.txId)}/deny`, {});
      if (result.ok && result.data.redirectUrl) {
        state.status = 'denied';
        state.busyAction = null;
        renderAll();
        window.location.assign(result.data.redirectUrl);
        return;
      }
      state.busyAction = null;
      if (result.status === 410) {
        state.status = 'expired';
        state.error = '';
        renderAll();
        return;
      }
      state.status = 'scanned';
      state.error = result.data.message || '取消授权失败，请重试';
      renderAll();
    } catch {
      state.status = 'scanned';
      state.busyAction = null;
      state.error = '无法连接 WX 模拟服务，请确认服务正在运行后重试';
      renderAll();
    }
  }

  phoneBody.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const scanValue = button.getAttribute('data-wx-scan');
    if (scanValue) {
      scan(Number(scanValue));
      return;
    }
    const action = button.getAttribute('data-wx-action');
    if (action === 'approve') approve();
    else if (action === 'deny') deny();
    else if (action === 'refresh') refresh();
  });

  refreshButton.addEventListener('click', refresh);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.busyAction === null) refresh();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) window.location.reload();
  });

  if (Date.now() >= state.expiresAtMs) state.status = 'expired';
  renderAll();
  tickTimer = setInterval(tick, 250);
  window.addEventListener('pagehide', () => clearInterval(tickTimer), { once: true });
})();
