(function () {
  'use strict';

  const app = document.getElementById('adApp');
  const tbAppUrl = ((app && app.getAttribute('data-tb-app-url')) || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const ICONS = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    megaphone: '<path d="m3 11 18-5v12L3 14v-3Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    tags: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z"/><circle cx="7" cy="7" r="1.5"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    wallet: '<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>',
    receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1-2-1Z"/><path d="M8 7h8M8 11h8M8 15h5"/>',
    chart: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>',
    shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    wechat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z"/><circle cx="8.5" cy="11.5" r=".8" fill="currentColor"/><circle cx="15.5" cy="11.5" r=".8" fill="currentColor"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0M12 2v10"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.2"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    slots: '<rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01"/>',
    store: '<path d="m3 9 1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>',
    spark: '<path d="m12 3 1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2L12 3Z"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6M10 14 21 3"/>',
    cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    pointer: '<path d="m9 9 5 12 1.8-4.2L20 15 9 9Z"/><path d="M4 4l2 2M8 2v3M2 8h3"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    bank: '<path d="m3 10 9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18"/>',
  };

  const ROLE_LABEL = {
    admin: '系统管理员',
    advertiser: '广告投放商',
    publisher: '广告位提供者',
  };

  const ROLE_AVATAR_CLASS = {
    admin: 'wx-avatar--indigo',
    advertiser: 'wx-avatar--amber',
    publisher: 'wx-avatar--violet',
  };

  const ROLE_HOME = {
    admin: '/ad/admin',
    advertiser: '/ad/advertiser',
    publisher: '/ad/publisher',
  };

  const state = {
    me: null,
    options: null,
    optionsLoading: false,
    optionsError: '',
    loginTab: 'admin',
    loginBusy: false,
    loginError: '',
    loginUsername: '',
    logoutBusy: false,
    members: [],
    memberBusy: null,
    interestQuery: '',
    interestProfiles: [],
    interestAdUid: null,
    interestDetail: null,
    adminAds: [],
    publisherSlots: [],
    adSaving: false,
    adActionBusy: null,
    billingMembers: [],
    adminSettlements: [],
    navOpen: false,
    renderSeq: 0,
  };

  function icon(name, className) {
    return `<svg class="ad-icon${className ? ` ${className}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function firstChar(value) {
    const chars = Array.from(String(value || '?'));
    return chars[0] || '?';
  }

  function formatTime(iso) {
    if (iso == null || iso === '') return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(date);
    } catch (error) {
      return date.toLocaleString();
    }
  }

  function formatScore(value) {
    const score = Number(value);
    return Number.isFinite(score) ? score.toFixed(2) : '—';
  }

  function currentPath() {
    const pathname = window.location.pathname.replace(/\/+$/, '');
    return pathname || '/ad';
  }

  function homeForRole(role) {
    return ROLE_HOME[role] || '/ad/login';
  }

  function homeFor(user) {
    if (!user || !Array.isArray(user.roles)) return '/ad/login';
    for (const role of ['admin', 'advertiser', 'publisher']) {
      if (user.roles.includes(role)) return ROLE_HOME[role];
    }
    return '/ad/login';
  }

  async function api(path, options) {
    const method = (options && options.method) || 'GET';
    const fetchOptions = { method, headers: {} };
    if (options && options.body !== undefined) {
      fetchOptions.headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(options.body);
    }
    let response;
    try {
      response = await fetch(path, fetchOptions);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        data: { ok: false, error: 'network_error', message: '无法连接 WX 服务，请确认服务已启动后重试' },
      };
    }
    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = { ok: false, error: 'invalid_response', message: '服务返回了无法识别的内容' };
    }
    return { ok: response.ok, status: response.status, data: data || {} };
  }

  function showToast(message, tone) {
    const host = document.getElementById('adToasts');
    if (!host) return;
    const toast = document.createElement('div');
    toast.className = `ad-toast ad-toast--${tone === 'error' ? 'error' : tone === 'info' ? 'info' : 'success'}`;
    toast.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    toast.innerHTML = `${icon(tone === 'error' ? 'error' : tone === 'info' ? 'info' : 'check')}<span>${esc(message)}</span>`;
    while (host.children.length >= 3) host.firstElementChild.remove();
    host.appendChild(toast);
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 260);
    }, 3200);
  }

  function clearToasts() {
    const host = document.getElementById('adToasts');
    if (host) host.innerHTML = '';
  }

  // ---------------------------------------------------------------------
  // Login
  // ---------------------------------------------------------------------
  function loginVisualHtml() {
    return `<section class="ad-login-visual" aria-label="产品介绍">
      <div class="ad-login-orb ad-login-orb--one" aria-hidden="true"></div>
      <div class="ad-login-orb ad-login-orb--two" aria-hidden="true"></div>
      <div class="ad-login-brand"><span class="ad-logo-mark">WX</span><span><strong>WX 广告投送</strong><small>AD PLATFORM</small></span></div>
      <div class="ad-login-pitch">
        <p class="ad-eyebrow ad-eyebrow--light">兴趣驱动 · 精准触达</p>
        <h1>让每一次浏览，<br><span>都遇见相关的广告。</span></h1>
        <p class="ad-login-lead">从橙淘的一次商品浏览，到映刻信息流里的一张卡片，WX 广告投送平台连接投放商、平台与媒体，让好商品被对的人看见。</p>
        <div class="ad-flow">
          <div class="ad-flow-step"><span class="ad-flow-num">01</span><div><strong>浏览行为上报</strong><small>橙淘实时同步用户兴趣信号</small></div></div>
          <div class="ad-flow-line" aria-hidden="true"></div>
          <div class="ad-flow-step"><span class="ad-flow-num">02</span><div><strong>平台兴趣匹配</strong><small>WX 根据 ad_uid 匹配相关广告</small></div></div>
          <div class="ad-flow-line" aria-hidden="true"></div>
          <div class="ad-flow-step"><span class="ad-flow-num">03</span><div><strong>媒体精准展示</strong><small>映刻带用户标识请求并回传数据</small></div></div>
        </div>
      </div>
      <div class="ad-login-visual-foot"><span class="ad-dot"></span> 电商 · 广告平台 · 媒体，各自独立建站、独立数据库</div>
    </section>`;
  }

  function loginErrorHtml() {
    if (!state.loginError) return '';
    return `<div class="ad-alert ad-alert--error ad-login-alert" role="alert">${icon('error')}<span>${esc(state.loginError)}</span></div>`;
  }

  function adminFormHtml() {
    const disabled = state.loginBusy ? ' disabled' : '';
    return `<form class="ad-form" data-form="admin-login" novalidate>
        <label class="ad-field">
          <span>管理员账号</span>
          <div class="ad-input-wrap">${icon('user')}<input id="loginUsername" name="username" type="text" autocomplete="username" placeholder="请输入管理员账号" value="${esc(state.loginUsername)}" maxlength="64"${disabled} required></div>
        </label>
        <label class="ad-field">
          <span>登录密码</span>
          <div class="ad-input-wrap">${icon('lock')}<input id="loginPassword" name="password" type="password" autocomplete="current-password" placeholder="请输入登录密码" maxlength="128"${disabled} required></div>
        </label>
        <button class="ad-btn ad-btn--primary ad-btn--block ad-btn--lg" type="submit"${disabled}>${state.loginBusy ? '<span class="ad-btn-spinner" aria-hidden="true"></span> 登录中…' : `${icon('shield')} 登录控制台`}</button>
      </form>
      <div class="ad-demo-tip ad-demo-tip--action">
        <span class="ad-demo-dot"></span>
        <span>本地演示账号：<code>admin</code> / <code>admin123456</code></span>
        <button class="ad-btn ad-btn--ghost ad-btn--sm ad-demo-login-btn" type="button" data-action="demo-admin-login"${disabled}>${state.loginBusy ? '登录中…' : `${icon('arrowRight')} 一键登录`}</button>
      </div>`;
  }

  function wxUserSubtitle(user) {
    const roles = Array.isArray(user.roles) ? user.roles : [];
    const parts = [];
    if (roles.includes('advertiser') && user.advertiser) parts.push(`${user.advertiser.shopName} · 广告投放商`);
    if (roles.includes('publisher') && user.publisher) parts.push(`${user.publisher.memberName} · 广告位提供者`);
    return parts.join(' ｜ ');
  }

  function consoleWechatUsers() {
    if (!Array.isArray(state.options)) return [];
    return state.options.filter((user) => Array.isArray(user.roles) && user.roles.length > 0);
  }

  function wechatListHtml() {
    if (state.optionsError) {
      return `<div class="ad-alert ad-alert--error ad-login-alert" role="alert">${icon('error')}<span>${esc(state.optionsError)}</span></div>
        <button class="ad-btn ad-btn--ghost ad-btn--block" type="button" data-action="retry-login-options">${icon('refresh')} 重新加载微信用户</button>`;
    }
    if (!state.options) {
      return `<div class="ad-wx-skeleton" aria-label="正在加载微信用户"><span></span><span></span><span></span><p>正在加载微信用户…</p></div>`;
    }
    const users = consoleWechatUsers();
    if (users.length === 0) {
      return `<div class="ad-wx-hint">${icon('info')}<span>暂无可登录控制台的投放商或媒体方账号，请使用管理员登录。</span></div>`;
    }
    const items = users.map((user) => {
      const roles = Array.isArray(user.roles) ? user.roles : [];
      const tags = [];
      if (roles.includes('advertiser')) tags.push('<span class="ad-tag ad-tag--amber">投放商</span>');
      if (roles.includes('publisher')) tags.push('<span class="ad-tag ad-tag--violet">媒体方</span>');
      return `<button type="button" class="ad-wx-item" data-action="wx-login" data-id="${user.id}"${state.loginBusy ? ' disabled' : ''}>
          <span class="ad-avatar wx-avatar ${esc(user.avatarClass)}">${esc(firstChar(user.nickname))}</span>
          <span class="ad-wx-info"><strong>${esc(user.nickname)}</strong><small>${esc(wxUserSubtitle(user))}</small></span>
          <span class="ad-wx-tags">${tags.join('')}</span>
        </button>`;
    }).join('');
    return `<div class="ad-wx-hint">${icon('info')}<span>${state.loginBusy ? '正在验证并登录，请稍候…' : '模拟微信用户登录：仅展示已绑定投放商或广告位提供者角色的账号。'}</span></div>
      <div class="ad-wx-list">${items}</div>`;
  }

  function loginCardHtml() {
    const isAdmin = state.loginTab === 'admin';
    return `<div class="ad-login-head">
        <span class="ad-mini-badge">${icon('shield')} 统一身份入口</span>
        <h2>登录控制台</h2>
        <p>选择你的身份，进入 WX 广告投送平台。</p>
      </div>
      <div class="ad-login-tabs" role="tablist" aria-label="登录方式">
        <button type="button" role="tab" aria-selected="${isAdmin}" class="ad-login-tab${isAdmin ? ' is-active' : ''}" data-action="switch-login-tab" data-tab="admin">${icon('shield')} 管理员登录</button>
        <button type="button" role="tab" aria-selected="${!isAdmin}" class="ad-login-tab${!isAdmin ? ' is-active' : ''}" data-action="switch-login-tab" data-tab="wechat">${icon('wechat')} 微信用户登录</button>
      </div>
      ${loginErrorHtml()}
      ${isAdmin ? adminFormHtml() : wechatListHtml()}`;
  }

  function loginHtml() {
    return `<div class="ad-login">
      ${loginVisualHtml()}
      <section class="ad-login-panel">
        <div class="ad-login-card" id="loginCard">${loginCardHtml()}</div>
        <p class="ad-login-foot">WX Mock Platform · 仅用于课程演示与本地联调</p>
      </section>
    </div>`;
  }

  function renderLoginCard() {
    const card = document.getElementById('loginCard');
    if (!card) return;
    card.innerHTML = loginCardHtml();
  }

  async function loadOptions() {
    if (state.optionsLoading) return;
    state.optionsLoading = true;
    state.optionsError = '';
    renderLoginCard();
    const res = await api('/api/ad/auth/options');
    state.optionsLoading = false;
    if (res.ok && res.data && Array.isArray(res.data.wechatUsers)) {
      state.options = res.data.wechatUsers.filter(
        (user) => Array.isArray(user.roles) && user.roles.length > 0,
      );
      state.optionsError = '';
    } else {
      state.options = null;
      state.optionsError = (res.data && res.data.message) || '加载微信用户失败，请稍后重试';
    }
    renderLoginCard();
  }

  async function doLogin(payload) {
    if (state.loginBusy) return;
    state.loginBusy = true;
    state.loginError = '';
    renderLoginCard();
    const res = await api('/api/ad/auth/login', { method: 'POST', body: payload });
    state.loginBusy = false;
    if (res.ok && res.data && res.data.user) {
      clearToasts();
      state.me = res.data.user;
      state.loginError = '';
      state.loginUsername = '';
      state.logoutBusy = false;
      history.pushState(null, '', homeFor(state.me));
      renderRoute();
      return;
    }
    state.loginError = (res.data && res.data.message) || '登录失败，请稍后重试';
    renderLoginCard();
  }

  async function handleAdminSubmit(form) {
    if (state.loginBusy) return;
    const username = String(form.elements.username.value || '').trim();
    const password = String(form.elements.password.value || '');
    state.loginUsername = username;
    if (!username || !password) {
      state.loginError = '请输入管理员账号和密码';
      renderLoginCard();
      return;
    }
    await doLogin({ mode: 'admin', username, password });
  }

  // ---------------------------------------------------------------------
  // Routes and pages
  // ---------------------------------------------------------------------
  const ROUTES = {
    '/ad/admin': { role: 'admin', group: '总览', title: '平台总览', icon: 'dashboard', render: renderAdminOverview },
    '/ad/admin/analytics': { role: 'admin', group: '经营增长', title: '经营增长分析', icon: 'chart', render: renderAdminGrowth },
    '/ad/admin/members': { role: 'admin', group: '平台运营', title: '会员管理', icon: 'users', render: renderAdminMembers },
    '/ad/admin/ads': { role: 'admin', group: '平台运营', title: '广告审核', icon: 'megaphone', render: renderAdminAds },
    '/ad/admin/interests': { role: 'admin', group: '平台运营', title: '兴趣档案', icon: 'tags', render: renderAdminInterests },
    '/ad/admin/ledger': { role: 'admin', group: '财务结算', title: '数据与账本', icon: 'wallet', render: renderAdminLedger },
    '/ad/admin/settlements': { role: 'admin', group: '财务结算', title: '结算单', icon: 'receipt', render: renderAdminSettlements },

    '/ad/advertiser': { role: 'advertiser', group: '概览', title: '投放工作台', icon: 'dashboard', render: renderAdvertiserHome },
    '/ad/advertiser/ads': { role: 'advertiser', group: '投放管理', title: '我的广告', icon: 'megaphone', render: renderAdvertiserAds },
    '/ad/advertiser/new': { role: 'advertiser', group: '投放管理', title: '创建广告', icon: 'plus', render: renderAdvertiserEditor },
    '/ad/advertiser/stats': { role: 'advertiser', group: '数据与账单', title: '投放数据', icon: 'chart', render: renderAdvertiserStats },
    '/ad/advertiser/ledger': { role: 'advertiser', group: '数据与账单', title: '扣费流水', icon: 'receipt', render: renderAdvertiserLedger },

    '/ad/publisher': { role: 'publisher', group: '概览', title: '媒体工作台', icon: 'dashboard', render: renderPublisherHome },
    '/ad/publisher/slots': { role: 'publisher', group: '媒体运营', title: '广告位管理', icon: 'slots', render: renderPublisherSlots },
    '/ad/publisher/stats': { role: 'publisher', group: '媒体运营', title: '数据统计', icon: 'chart', render: renderPublisherStats },
    '/ad/publisher/ledger': { role: 'publisher', group: '财务结算', title: '收益流水', icon: 'wallet', render: renderPublisherLedger },
    '/ad/publisher/settlements': { role: 'publisher', group: '财务结算', title: '结算单', icon: 'receipt', render: renderPublisherSettlements },
  };

  function placeholderPage(config) {
    return async function renderPlaceholder() {
      return `<div class="ad-page-head">
          <div><p class="ad-eyebrow">STAGE 0${config.stage} · COMING SOON</p><h1>${esc(config.title)}</h1><p>${esc(config.desc)}</p></div>
          <span class="ad-status-pill ad-status-pill--pending">${icon('clock')} 阶段 ${config.stage} 上线</span>
        </div>
        <section class="ad-card ad-placeholder-card">
          <div class="ad-placeholder-icon">${icon(config.iconName || 'spark')}</div>
          <h2>${esc(config.title)}正在按计划建设</h2>
          <p>当前版本先完成了统一身份与角色底座。这个模块将在后续阶段接入真实业务数据与操作流程，下面是将要提供的能力：</p>
          <ul class="ad-placeholder-list">${config.points.map((point) => `<li>${icon('check')}<span>${esc(point)}</span></li>`).join('')}</ul>
          <a class="ad-btn ad-btn--ghost" href="${homeForRole(config.role)}" data-link>${icon('arrowLeft')} 返回工作台</a>
        </section>`;
    };
  }

  function pageErrorHtml(message) {
    return `<div class="ad-card ad-error-card" role="alert">
        <div class="ad-placeholder-icon ad-placeholder-icon--error">${icon('error')}</div>
        <h2>页面加载失败</h2>
        <p>${esc(message || '发生了意外错误，请稍后重试。')}</p>
        <button class="ad-btn ad-btn--primary" type="button" data-action="refresh-page">${icon('refresh')} 重新加载</button>
      </div>`;
  }

  async function renderAdminGrowth(seq) {
    const growth = window.WXGrowth;
    if (!growth || typeof growth.render !== 'function') {
      return pageErrorHtml('经营增长分析模块未能加载，请刷新页面后重试。');
    }
    return growth.render(seq, {
      api,
      areaChartHtml,
      donutChartHtml,
      esc,
      firstChar,
      fmtInt,
      formatTime,
      icon,
      sessionLost,
    });
  }

  async function renderAdminOverview() {
    const res = await api('/api/ad/admin/overview');
    if (res.status === 401 || res.status === 403) return sessionLost();
    const ov = res.ok && res.data && res.data.finance ? res.data : null;
    const fin = ov ? ov.finance : {};
    const ev = ov ? ov.events : {};
    const req = ov ? ov.requests : {};
    const counts = ov && ov.ads ? ov.ads.counts : {};
    const pendingQueue = ov && ov.ads && Array.isArray(ov.ads.pendingQueue) ? ov.ads.pendingQueue : [];
    const pendingQueueHtml = pendingQueue.length
      ? `<div class="ad-queue-list ad-stagger-list">${pendingQueue.map((ad) => `<a class="ad-queue-item" href="/ad/admin/ads?status=pending" data-link><span><strong>${esc(ad.title || '未命名广告')}</strong><small>${esc(ad.shopName || '—')} · 预算 ${formatYuan(ad.budgetLi)} · CPM ${formatYuan(ad.cpmLi)} / CPC ${formatYuan(ad.cpcLi)}</small></span>${icon('arrowRight')}</a>`).join('')}</div>`
      : `<div class="ad-empty-state ad-empty-state--compact">${icon('shield')}<h3>待审核队列已清空</h3><p>投放商提交新的广告素材后会出现在这里。</p></div>`;
    const insights = ov && ov.insights ? ov.insights : {};
    const daily = Array.isArray(insights.daily) ? insights.daily : [];
    const categories = Array.isArray(insights.byCategory) ? insights.byCategory : [];
    const categoryPalette = ['indigo', 'violet', 'teal', 'amber', 'green', 'sky'];
    const categoryItems = categories.map((item, index) => ({
      label: item.category || '其他', value: item.grossLi, tone: categoryPalette[index % categoryPalette.length],
    }));
    const pendingReserved = ov ? Math.min(Number(fin.unsettledLi) || 0, Math.max(0, Number(fin.pendingSettlementLi) || 0)) : 0;
    const financeMixItems = ov ? [
      { label: '平台服务费', value: fin.platformFeeLi, tone: 'amber' },
      { label: '已核销媒体收益', value: fin.settledLi, tone: 'green' },
      { label: '待核销结算单', value: pendingReserved, tone: 'violet' },
      { label: '未结算媒体收益', value: Math.max(0, (Number(fin.unsettledLi) || 0) - pendingReserved), tone: 'teal' },
    ] : [];
    const statusTones = {
      active: 'green', pending: 'amber', paused: 'violet', exhausted: 'rose',
      ended: 'indigo', rejected: 'red', taken_down: 'slate', draft: 'sky',
    };
    const statusOrder = ['active', 'pending', 'paused', 'exhausted', 'ended', 'rejected', 'taken_down', 'draft'];
    const statusItems = ov ? statusOrder.map((key) => ({
      label: adStatusMeta(key).label, value: Number(counts[key] || 0), tone: statusTones[key] || 'indigo',
    })).filter((item) => item.value > 0) : [];
    const adminChartsHtml = ov ? `
      <div class="ad-dashboard-grid">
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">TRAFFIC PULSE</p><h2>近 14 日请求与填充趋势</h2><p class="ad-card-sub">每日媒体请求次数与成功获得广告的填充次数 · 悬停数据点查看当日明细</p></div><span class="ad-status-pill ad-status-pill--active">${icon('chart')} 近 14 天</span></div>
          ${areaChartHtml(daily, { keys: ['requests', 'filledRequests'], labels: ['广告请求', '成功填充'], tones: ['indigo', 'teal'], ariaLabel: '平台近 14 日广告请求与填充趋势图' })}
        </section>
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">REVENUE MIX</p><h2>收入结算构成</h2><p class="ad-card-sub">按资金状态拆解广告主总消耗的流向</p></div></div>
          ${donutChartHtml(financeMixItems, { format: formatBillYuan, centerLabel: '广告主总消耗', centerValue: formatBillYuan(fin.grossLi), ariaLabel: '平台收入与结算构成环形图', emptyText: '暂无收入构成数据' })}
        </section>
      </div>
      <div class="ad-dashboard-grid">
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">DAILY SETTLEMENT FLOW</p><h2>每日消耗与分成结构</h2><p class="ad-card-sub">堆叠柱高为当日广告主总扣费，色块展示平台服务费与媒体分成</p></div><span class="ad-status-pill ad-status-pill--active">${icon('wallet')} 收入分配</span></div>
          ${stackedBarChartHtml(daily, { keys: ['platformFeeLi', 'mediaIncomeLi'], labels: ['平台服务费', '媒体分成'], tones: ['amber', 'green'], formats: [formatBillYuan, formatBillYuan], money: true, ariaLabel: '每日广告消耗平台服务费与媒体分成堆叠柱状图' })}
        </section>
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">CATEGORY RANKING</p><h2>品类消耗排行</h2><p class="ad-card-sub">按累计广告主扣费排序 · 右侧为占全部品类消耗的比例</p></div></div>
          ${rankBarsHtml(categoryItems, { maxItems: 6, format: formatBillYuan, ariaLabel: '各品类广告消耗排行条形图', emptyText: '暂无品类消耗数据' })}
        </section>
      </div>` : '';
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">PLATFORM OVERVIEW</p><h1>平台总览</h1><p>欢迎回来，${esc(state.me.displayName)}。投放、上报、计费与结算已经连成闭环，现在进一步用经营增长分析看清每一分预算的回报。</p></div>
        <div class="ad-head-actions"><a class="ad-btn ad-btn--primary ad-btn--sm" href="/ad/admin/analytics" data-link>${icon('chart')} 经营增长分析</a><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/admin/ledger" data-link>${icon('wallet')} 数据与账本</a><span class="ad-status-pill ad-status-pill--active">${icon('spark')} 阶段 5 已就绪</span></div>
      </div>
      ${!ov ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>平台总览加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>` : ''}
      <div class="ad-stat-grid ad-stat-grid--4">
        ${kpiCardHtml('wallet', 'indigo', '累计投放消耗', ov ? formatBillYuan(fin.grossLi) : '—', `今日 ${ov ? formatBillYuan(fin.todayGrossLi) : '—'} · 平台服务费 ${ov ? formatBillYuan(fin.platformFeeLi) : '—'}`, true)}
        ${kpiCardHtml('eye', 'violet', '有效曝光', ov ? fmtInt(ev.impressions) : '—', `今日 ${ov ? fmtInt(ev.todayImpressions) : '—'} 次 · 点击率 ${ov ? fmtPct(ev.ctr) : '—'}`)}
        ${kpiCardHtml('pointer', 'amber', '有效点击', ov ? fmtInt(ev.clicks) : '—', `今日 ${ov ? fmtInt(ev.todayClicks) : '—'} 次 · 每次点击独立计费`)}
        ${kpiCardHtml('bank', 'green', '媒体未结收益', ov ? formatBillYuan(fin.unsettledLi) : '—', `已结算 ${ov ? formatBillYuan(fin.settledLi) : '—'} · 待确认结算单 ${ov ? formatBillYuan(fin.pendingSettlementLi) : '—'}`, true)}
      </div>
      ${adminChartsHtml}
      <div class="ad-grid-2">
        <section class="ad-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">PLATFORM PULSE</p><h2>平台运营指标</h2><p class="ad-card-sub">广告请求、填充与财务健康度实时汇总</p></div><span class="ad-status-pill ad-status-pill--active"><span class="ad-status-dot"></span>实时</span></div>
          <div class="ad-finance-list">
            <div class="ad-finance-row"><span>累计广告请求</span><strong>${ov ? fmtInt(req.total) : '—'} <small>次</small></strong></div>
            <div class="ad-finance-row"><span>请求填充率</span><strong>${ov ? fmtPct(req.fillRate) : '—'} <small>已填充 ${ov ? fmtInt(req.filled) : '—'}</small></strong></div>
            <div class="ad-finance-row"><span>今日请求 / 填充</span><strong>${ov ? fmtInt(req.today) : '—'} <small>/ ${ov ? fmtInt(req.todayFilled) : '—'}</small></strong></div>
            <div class="ad-finance-row"><span>累计平台服务费</span><strong class="ad-money--income">${ov ? formatBillYuan(fin.platformFeeLi) : '—'}</strong></div>
            <div class="ad-finance-row"><span>累计媒体分成</span><strong class="ad-money--income">${ov ? formatBillYuan(fin.mediaIncomeLi) : '—'}</strong></div>
            <div class="ad-finance-row"><span>投放中广告 / 全部广告</span><strong>${ov ? `${fmtInt(counts.active || 0)} / ${fmtInt(ov.ads.total)}` : '—'}</strong></div>
            <div class="ad-finance-row"><span>平台会员 / 结算单</span><strong>${ov ? `${fmtInt(ov.members.active)} 启用 · ${fmtInt(ov.counts.settlements)} 张` : '—'}</strong></div>
          </div>
        </section>
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">CAMPAIGN STATUS</p><h2>广告计划状态分布</h2><p class="ad-card-sub">当前全部广告计划的状态构成 · 共 ${ov ? fmtInt(ov.ads.total) : '—'} 条</p></div><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/admin/ads" data-link>全部广告 ${icon('arrowRight')}</a></div>
          ${donutChartHtml(statusItems, { centerLabel: '全部计划', centerValue: `${ov ? fmtInt(ov.ads.total) : '—'} 条`, ariaLabel: '广告计划状态分布环形图', emptyText: '暂无广告计划数据' })}
        </section>
      </div>
      <div class="ad-grid-2">
        <section class="ad-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">REVIEW QUEUE</p><h2>待审核队列</h2><p class="ad-card-sub">按提交时间排序 · 共 ${ov ? fmtInt(counts.pending || 0) : '—'} 条待处理</p></div><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/admin/ads?status=pending" data-link>进入审核 ${icon('arrowRight')}</a></div>
          ${pendingQueueHtml}
        </section>
        <section class="ad-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">ROADMAP</p><h2>阶段路线图</h2></div></div>
          <div class="ad-roadmap">
            <div class="ad-roadmap-item"><span class="ad-stage-dot ad-stage-dot--active"></span><div><strong>阶段 1 · 身份与会员底座</strong><small>OAuth 扩展 · 会员验签 · 三角色控制台</small></div><span class="ad-status-pill ad-status-pill--active">已就绪</span></div>
            <div class="ad-roadmap-item"><span class="ad-stage-dot ad-stage-dot--active"></span><div><strong>阶段 2 · 行为与兴趣档案</strong><small>行为 Outbox · 半衰期兴趣分 · 审计日志</small></div><span class="ad-status-pill ad-status-pill--active">已就绪</span></div>
            <div class="ad-roadmap-item"><span class="ad-stage-dot ad-stage-dot--active"></span><div><strong>阶段 3 · 广告审核与精准投送</strong><small>素材审核 · 广告位管理 · 实时匹配与回传</small></div><span class="ad-status-pill ad-status-pill--active">已就绪</span></div>
            <div class="ad-roadmap-item"><span class="ad-stage-dot ad-stage-dot--active"></span><div><strong>阶段 4 · 计费与财务</strong><small>实时投送 · 幂等计费 · 四维账本 · 周期结算</small></div><span class="ad-status-pill ad-status-pill--active">已就绪</span></div>
            <div class="ad-roadmap-item"><span class="ad-stage-dot ad-stage-dot--active"></span><div><strong>阶段 5 · 经营增长数据中台</strong><small>转化漏斗 · 人群资产 · 留存与灰度实验 · 增长策略建议</small></div><span class="ad-status-pill ad-status-pill--active">已就绪</span></div>
          </div>
        </section>
      </div>`;
  }

  function memberTypeMeta(type) {
    if (type === 'ecommerce') return { label: '电商会员', icon: 'cart' };
    return { label: '媒体会员', icon: 'megaphone' };
  }

  function memberRowHtml(member) {
    const meta = memberTypeMeta(member.type);
    const active = member.status === 'active';
    return `<tr>
        <td><div class="ad-member-cell"><span class="ad-member-logo ad-member-logo--${esc(member.type)}">${esc(firstChar(member.name))}</span><div><strong>${esc(member.name)}</strong><small>编码 ${esc(member.code)} · ID ${esc(member.id)}</small></div></div></td>
        <td><span class="ad-type-badge ad-type-badge--${esc(member.type)}">${icon(meta.icon)} ${meta.label}</span></td>
        <td>${member.contactName ? esc(member.contactName) : '<span class="ad-cell-empty">未填写</span>'}</td>
        <td><code class="ad-key">${esc(member.key)}</code></td>
        <td><span class="ad-status-pill ad-status-pill--${active ? 'active' : 'disabled'}"><span class="ad-status-dot"></span>${active ? '启用中' : '已禁用'}</span></td>
        <td class="ad-cell-muted">${esc(formatTime(member.updatedAt))}</td>
        <td class="ad-td-actions">
          <button class="ad-btn ad-btn--ghost ad-btn--xs" type="button" data-action="edit-member" data-id="${esc(member.id)}">${icon('edit')} 编辑</button>
          <button class="ad-btn ad-btn--xs ${active ? 'ad-btn--danger-ghost' : 'ad-btn--success-ghost'}" type="button" data-action="toggle-member" data-id="${esc(member.id)}"${state.memberBusy === member.id ? ' disabled' : ''}>${icon('power')} ${state.memberBusy === member.id ? '处理中…' : active ? '禁用' : '启用'}</button>
        </td>
      </tr>`;
  }

  async function renderAdminMembers() {
    const res = await api('/api/ad/admin/members');
    if (res.status === 401 || res.status === 403) return sessionLost();
    const head = `<div class="ad-page-head">
        <div><p class="ad-eyebrow">PLATFORM MEMBERS</p><h1>会员管理</h1><p>管理接入 WX 广告投送平台的站点会员。会员是平台的独立组织，各自拥有独立站点与数据库。</p></div>
        <button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-members">${icon('refresh')} 刷新列表</button>
      </div>`;
    if (!res.ok || !res.data || !Array.isArray(res.data.members)) {
      return `${head}<div class="ad-alert ad-alert--error">${icon('error')}<span>会员列表加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>`;
    }
    state.members = res.data.members;
    const ecommerceCount = state.members.filter((member) => member.type === 'ecommerce').length;
    const mediaCount = state.members.filter((member) => member.type === 'media').length;
    const activeCount = state.members.filter((member) => member.status === 'active').length;
    const rows = state.members.length > 0
      ? state.members.map(memberRowHtml).join('')
      : `<tr><td colspan="7"><div class="ad-table-empty">${icon('users')}<p>暂未配置平台会员</p></div></td></tr>`;
    return `${head}
      <div class="ad-mini-stats">
        <span class="ad-mini-stat"><i class="ad-mini-dot ad-mini-dot--indigo"></i>电商会员 <strong>${ecommerceCount}</strong></span>
        <span class="ad-mini-stat"><i class="ad-mini-dot ad-mini-dot--violet"></i>媒体会员 <strong>${mediaCount}</strong></span>
        <span class="ad-mini-stat"><i class="ad-mini-dot ad-mini-dot--green"></i>启用中 <strong>${activeCount}</strong></span>
      </div>
      <div class="ad-card ad-table-card">
        <div class="ad-card-head"><div><h2>全部会员</h2><p class="ad-card-sub">共 ${state.members.length} 个会员 · 数据来自广告平台独立数据库</p></div><span class="ad-status-pill ad-status-pill--active">${icon('shield')} 管理员视图</span></div>
        <div class="ad-table-wrap">
          <table class="ad-table">
            <thead><tr><th>会员</th><th>类型</th><th>联系人</th><th>接入 Key</th><th>状态</th><th>更新时间</th><th class="ad-th-actions">操作</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
      <div class="ad-alert ad-alert--info">${icon('info')}<span>接入 Secret 只在服务端用于校验会员请求签名，不会通过控制台或接口返回。禁用会员后，其后续会员接口调用会立即返回 <code>403 member_disabled</code>；重新启用后自动恢复。</span></div>`;
  }

  const INTEREST_EVENT_LABEL = {
    view: '浏览',
    search: '搜索',
    cart: '加购',
    order: '下单',
  };

  function eventDetailText(ev) {
    if (ev.type === 'search' && ev.query) {
      return `搜索「${ev.query}」${ev.title ? ` · ${ev.title}` : ''}`;
    }
    return ev.title || ev.query || '—';
  }

  function interestProfileListHtml() {
    if (state.interestProfiles.length === 0) {
      return `<div class="ad-table-empty">${icon('users')}<p>${state.interestQuery ? '没有匹配的用户档案，换个关键词试试' : '暂无可展示的微信用户'}</p></div>`;
    }
    return state.interestProfiles
      .map((p) => {
        const active = p.adUid === state.interestAdUid;
        return `<button type="button" class="ad-profile-item${active ? ' is-active' : ''}" data-action="select-interest" data-ad-uid="${esc(p.adUid)}"${active ? ' aria-current="true"' : ''}>
            <span class="ad-profile-avatar">${esc(firstChar(p.nickname))}</span>
            <span class="ad-profile-main">
              <span class="ad-profile-name">${esc(p.nickname)}</span>
              <code class="ad-profile-uid">${esc(p.adUid)}</code>
              <span class="ad-profile-meta">${esc(p.tagCount)} 个标签 · ${p.recentEventAt ? `最近活跃 ${esc(formatTime(p.recentEventAt))}` : '暂无行为'}</span>
            </span>
            <span class="ad-profile-top${p.topTag ? '' : ' ad-profile-top--empty'}">${p.topTag ? `<strong>${esc(p.topTag)}</strong><small>${esc(formatScore(p.topScore))} 分</small>` : '暂无信号'}</span>
          </button>`;
      })
      .join('');
  }

  function interestDetailHtml(profile) {
    if (!profile) {
      return `<section class="ad-card ad-interest-empty">
          <div class="ad-placeholder-icon">${icon('tags')}</div>
          <h2>选择一个用户档案</h2>
          <p>在左侧选择微信用户，查看其兴趣标签、原始行为事件与人工调整记录。</p>
        </section>`;
    }
    const user = profile.user;
    const summary = profile.summary;
    const interests = profile.interests || [];
    const events = profile.events || [];
    const logs = profile.logs || [];
    const tagRows = interests.length
      ? interests
          .map(
            (item) => `<div class="ad-interest-tag-row">
                <div class="ad-interest-tag-main">
                  <div><strong>${esc(item.tag)}</strong><small>更新于 ${esc(formatTime(item.updatedAt))}</small></div>
                  <div class="ad-interest-score"><b>${esc(formatScore(item.score))}</b><span>有效分 / 1000</span></div>
                </div>
                <progress class="ad-interest-progress" max="1000" value="${esc(Math.max(0, Math.min(1000, Number(item.score) || 0)))}" aria-label="${esc(item.tag)} 兴趣分 ${esc(formatScore(item.score))}"></progress>
                <div class="ad-interest-tag-actions">
                  <button class="ad-btn ad-btn--ghost ad-btn--xs" type="button" data-action="edit-interest-tag" data-tag="${esc(item.tag)}">${icon('edit')} 调整</button>
                  <button class="ad-btn ad-btn--danger-ghost ad-btn--xs" type="button" data-action="remove-interest-tag" data-tag="${esc(item.tag)}">${icon('trash')} 移除</button>
                </div>
              </div>`,
          )
          .join('')
      : `<div class="ad-table-empty ad-table-empty--compact">${icon('tags')}<p>暂无兴趣标签。可点击“新增 / 校准标签”手动初始化，或等待橙淘行为上报后自动计算。</p></div>`;

    const eventRows = events.length
      ? events
          .map((ev) => `<tr>
              <td class="ad-cell-muted ad-nowrap">${esc(formatTime(ev.occurredAt))}</td>
              <td><span class="ad-event-badge ad-event-badge--${esc(ev.type)}">${esc(INTEREST_EVENT_LABEL[ev.type] || ev.type)}</span></td>
              <td>${ev.productId != null ? `#${esc(ev.productId)}` : '<span class="ad-cell-empty">—</span>'}</td>
              <td>${ev.category ? `<span class="ad-tag-chip">${esc(ev.category)}</span>` : '<span class="ad-cell-empty">未分类 · 仅存档</span>'}</td>
              <td>${esc(eventDetailText(ev))}</td>
            </tr>`)
          .join('')
      : `<tr><td colspan="5"><div class="ad-table-empty ad-table-empty--compact"><p>该用户还没有行为事件</p></div></td></tr>`;

    const logRows = logs.length
      ? logs
          .map((log) => {
            const deltaText = log.action === 'event'
              ? `+${log.delta}`
              : `${log.delta > 0 ? '+' : ''}${log.delta}`;
            return `<tr>
                <td class="ad-cell-muted ad-nowrap">${esc(formatTime(log.createdAt))}</td>
                <td><span class="ad-log-action ad-log-action--${esc(log.action)}">${esc(log.actionLabel)}</span></td>
                <td><strong>${esc(log.tag)}</strong></td>
                <td class="ad-nowrap"><span class="ad-log-scores">${esc(formatScore(log.oldScore))} → <b>${esc(formatScore(log.newScore))}</b></span><small class="ad-log-delta">${esc(deltaText)}</small></td>
                <td>${log.adminName ? esc(log.adminName) : '<span class="ad-cell-empty">系统 · 行为上报</span>'}</td>
                <td>${log.note ? esc(log.note) : '<span class="ad-cell-empty">—</span>'}</td>
              </tr>`;
          })
          .join('')
      : `<tr><td colspan="6"><div class="ad-table-empty ad-table-empty--compact"><p>暂无调整记录</p></div></td></tr>`;

    return `<section class="ad-card ad-interest-head-card">
        <div class="ad-interest-user">
          <span class="ad-profile-avatar ad-profile-avatar--lg">${esc(firstChar(user.nickname))}</span>
          <div class="ad-interest-user-info">
            <div class="ad-interest-name-row"><h2>${esc(user.nickname)}</h2><span class="ad-type-badge ad-type-badge--ecommerce">${icon('wechat')} 微信用户 · 匿名档案</span></div>
            <code class="ad-interest-uid">${esc(user.adUid)}</code>
            <p>广告平台仅使用该匿名标识关联行为与兴趣，不向媒体站点暴露用户原始 unionid。</p>
          </div>
        </div>
        <div class="ad-interest-summary">
          <div><small>兴趣标签</small><strong>${esc(summary.tagCount)}</strong></div>
          <div><small>最高兴趣</small><strong class="ad-interest-summary-tag">${esc(summary.topTag || '—')}</strong></div>
          <div><small>最高有效分</small><strong>${esc(formatScore(summary.topScore))}</strong></div>
          <div><small>最近行为</small><strong class="ad-interest-summary-time">${esc(summary.recentEventAt ? formatTime(summary.recentEventAt) : '暂无行为')}</strong></div>
        </div>
        <div class="ad-interest-head-actions">
          <button class="ad-btn ad-btn--primary ad-btn--sm" type="button" data-action="new-interest-tag">${icon('plus')} 新增 / 校准标签</button>
          <button class="ad-btn ad-btn--danger-ghost ad-btn--sm" type="button" data-action="reset-interests"${interests.length === 0 ? ' disabled' : ''}>${icon('refresh')} 重置档案</button>
        </div>
      </section>
      <section class="ad-card">
        <div class="ad-card-head">
          <div><p class="ad-eyebrow">INTEREST TAGS</p><h2>兴趣标签与有效分</h2><p class="ad-card-sub">有效分 = 存储分 × 0.5 ^（经过天数 / 7），界面展示保留两位小数。</p></div>
          <span class="ad-status-pill">${icon('clock')} 7 天半衰期</span>
        </div>
        <div class="ad-interest-tag-list">${tagRows}</div>
      </section>
      <div class="ad-interest-two-col">
        <section class="ad-card ad-table-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">RAW EVENTS</p><h2>行为事件</h2><p class="ad-card-sub">最近 ${events.length} 条已接收事件 · 无分类事件只存档</p></div></div>
          <div class="ad-table-wrap ad-table-scroll">
            <table class="ad-table ad-table--dense">
              <thead><tr><th>发生时间</th><th>行为</th><th>商品</th><th>分类</th><th>内容</th></tr></thead>
              <tbody>${eventRows}</tbody>
            </table>
          </div>
        </section>
        <section class="ad-card ad-table-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">AUDIT LOGS</p><h2>调整日志</h2><p class="ad-card-sub">最近 ${logs.length} 条 · 行为累加与人工操作全程留痕</p></div></div>
          <div class="ad-table-wrap ad-table-scroll">
            <table class="ad-table ad-table--dense">
              <thead><tr><th>时间</th><th>动作</th><th>标签</th><th>分数变化</th><th>操作人</th><th>备注</th></tr></thead>
              <tbody>${logRows}</tbody>
            </table>
          </div>
        </section>
      </div>`;
  }

  async function renderAdminInterests(seq) {
    const q = state.interestQuery || '';
    const res = await api(`/api/ad/admin/interests${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    if (res.status === 401 || res.status === 403) return sessionLost();
    if (seq !== state.renderSeq) return null;
    const head = `<div class="ad-page-head ad-interest-page-head">
        <div><p class="ad-eyebrow">PLATFORM INTERESTS</p><h1>兴趣档案</h1><p>查看并校准由橙淘行为实时计算出的用户兴趣分。每次人工操作都会记录操作人、原因与前后分值。</p></div>
        <form class="ad-interest-search" data-form="interest-search" role="search">
          <input id="interestSearch" name="q" type="search" maxlength="80" value="${esc(q)}" placeholder="搜索昵称或 ad_uid" aria-label="搜索用户兴趣档案" autocomplete="off">
          <button class="ad-btn ad-btn--primary ad-btn--sm" type="submit">${icon('search')} 搜索</button>
          ${q ? `<button class="ad-btn ad-btn--ghost ad-btn--sm" type="button" data-action="clear-interest-search">清空</button>` : ''}
        </form>
      </div>`;
    if (!res.ok || !res.data || !Array.isArray(res.data.profiles)) {
      state.interestProfiles = [];
      state.interestDetail = null;
      return `${head}<div class="ad-alert ad-alert--error">${icon('error')}<span>兴趣档案加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>`;
    }
    state.interestProfiles = res.data.profiles;
    const hasSelected = state.interestProfiles.some((p) => p.adUid === state.interestAdUid);
    if (!hasSelected) {
      state.interestAdUid = state.interestProfiles[0] ? state.interestProfiles[0].adUid : null;
    }
    state.interestDetail = null;
    let detailError = '';
    if (state.interestAdUid) {
      const detailRes = await api(`/api/ad/admin/interests/${encodeURIComponent(state.interestAdUid)}`);
      if (detailRes.status === 401 || detailRes.status === 403) return sessionLost();
      if (seq !== state.renderSeq) return null;
      if (detailRes.ok && detailRes.data && detailRes.data.profile) {
        state.interestDetail = detailRes.data.profile;
      } else {
        detailError = (detailRes.data && detailRes.data.message) || '兴趣档案详情加载失败';
      }
    }
    return `${head}
      <div class="ad-interest-layout">
        <aside class="ad-card ad-profile-pane" aria-label="用户档案列表">
          <div class="ad-card-head"><div><h2>用户档案</h2><p class="ad-card-sub">${q ? `“${esc(q)}” 匹配 ${state.interestProfiles.length} 个用户` : `共 ${state.interestProfiles.length} 个微信用户`}</p></div><span class="ad-status-pill ad-status-pill--active">${icon('tags')} 管理员视图</span></div>
          <div class="ad-profile-list">${interestProfileListHtml()}</div>
          <div class="ad-profile-legend"><span>行为权重</span><b>浏览 +1</b><b>搜索 +2</b><b>加购 +4</b><b>下单 +6</b></div>
        </aside>
        <div class="ad-interest-detail">
          ${detailError ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>${esc(detailError)}</span></div>` : ''}
          ${interestDetailHtml(state.interestDetail)}
        </div>
      </div>`;
  }

  function ensureInterestModalHost() {
    let host = document.getElementById('adModalHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'adModalHost';
      document.body.appendChild(host);
    }
    return host;
  }

  function openInterestAdjustModal(tagName) {
    const profile = state.interestDetail;
    if (!profile) {
      showToast('请先选择一个用户档案', 'error');
      return;
    }
    const existing = tagName ? (profile.interests || []).find((item) => item.tag === tagName) : null;
    const host = ensureInterestModalHost();
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal ad-modal--narrow" role="dialog" aria-modal="true" aria-labelledby="interestModalTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">CALIBRATE INTEREST</p><h2 id="interestModalTitle">${existing ? `调整兴趣 · ${esc(existing.tag)}` : '新增 / 校准兴趣标签'}</h2><p class="ad-card-sub">用户：${esc(profile.user.nickname)} · ${esc(profile.user.adUid)}</p></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭兴趣调整窗口">${icon('x')}</button>
          </div>
          <form class="ad-form" data-form="interest-adjust" novalidate>
            <label class="ad-field"><span>兴趣标签 <em>必填</em></span><input name="tag" type="text" maxlength="40" value="${esc(existing ? existing.tag : '')}" placeholder="例如：数码家电" autocomplete="off"${existing ? ' readonly' : ''} required></label>
            ${existing ? `<div class="ad-interest-current"><span>当前有效分</span><strong>${esc(formatScore(existing.score))}</strong><small>存储分 ${esc(formatScore(existing.storedScore))} · 更新于 ${esc(formatTime(existing.updatedAt))}</small></div>` : `<p class="ad-form-hint">新标签的当前有效分按 0 计算；标签区分大小写与空格，最多 40 个字符。</p>`}
            <fieldset class="ad-fieldset">
              <legend>调整方式</legend>
              <div class="ad-mode-row">
                <label class="ad-mode-option"><input type="radio" name="mode" value="delta"${existing ? ' checked' : ''}><span><strong>增减</strong><small>在当前有效分上加上正负值</small></span></label>
                <label class="ad-mode-option"><input type="radio" name="mode" value="set"${existing ? '' : ' checked'}><span><strong>设为</strong><small>直接把标签重设为指定分数</small></span></label>
              </div>
            </fieldset>
            <label class="ad-field"><span>分值 / 增减量 <em>必填</em></span><input name="value" type="number" step="0.01" min="-1000" max="1000" inputmode="decimal" placeholder="${existing ? '例如 5 或 -2.5' : '例如 20'}" autocomplete="off" required></label>
            <p class="ad-form-hint">结果会自动限制在 0–1000 之间并保留两位小数；增减以当前衰减后的有效分为基准。</p>
            <label class="ad-field"><span>调整原因 <small>选填，最多 200 字</small></span><textarea name="note" rows="3" maxlength="200" placeholder="记录人工校准的原因，便于后续审计追溯"></textarea></label>
            <p class="ad-form-error" id="interestModalError" role="alert" hidden></p>
            <div class="ad-modal-actions">
              <button type="button" class="ad-btn ad-btn--ghost" data-action="close-modal">取消</button>
              <button type="submit" class="ad-btn ad-btn--primary">${icon('check')} 保存调整</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
    const input = host.querySelector(existing ? 'input[name="value"]' : 'input[name="tag"]');
    if (input) input.focus();
  }

  async function saveInterestAdjust(form) {
    const profile = state.interestDetail;
    const errorEl = document.getElementById('interestModalError');
    const submit = form.querySelector('button[type="submit"]');
    const fail = (message) => {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    };
    if (submit && submit.disabled) return;
    if (!profile) return fail('用户档案已失效，请关闭窗口后刷新');
    const tag = String(form.elements.tag.value || '').trim();
    const mode = form.elements.mode.value;
    const rawValue = String(form.elements.value.value || '').trim();
    const value = Number(rawValue);
    const note = String(form.elements.note.value || '').trim();
    if (!tag) return fail('请填写兴趣标签');
    if (tag.length > 40) return fail('兴趣标签不能超过 40 个字符');
    if (mode !== 'set' && mode !== 'delta') return fail('请选择调整方式');
    if (!rawValue || !Number.isFinite(value)) return fail('请输入有效的分值');
    if (mode === 'set' && (value < 0 || value > 1000)) return fail('设定分值必须在 0–1000 之间');
    if (mode === 'delta' && (value < -1000 || value > 1000)) return fail('增减量必须在 -1000 到 1000 之间');
    if (note.length > 200) return fail('调整原因不能超过 200 个字符');
    const originalHtml = submit ? submit.innerHTML : '';
    if (submit) {
      submit.disabled = true;
      submit.textContent = '保存中…';
    }
    if (errorEl) errorEl.hidden = true;
    const res = await api(`/api/ad/admin/interests/${encodeURIComponent(profile.user.adUid)}/adjust`, {
      method: 'POST',
      body: { tag, mode, value, note },
    });
    if (res.status === 401 || res.status === 403) {
      closeModal();
      sessionLost();
      return;
    }
    if (!res.ok) {
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = originalHtml;
      }
      fail((res.data && res.data.message) || '调整失败，请稍后重试');
      return;
    }
    const result = res.data.result || {};
    closeModal();
    showToast(`已调整「${tag}」：${formatScore(result.oldScore)} → ${formatScore(result.newScore)} 分`, 'success');
    renderRoute();
  }

  function openInterestRemoveModal(tagName) {
    const profile = state.interestDetail;
    const item = profile && (profile.interests || []).find((interest) => interest.tag === tagName);
    if (!profile || !item) {
      showToast('未找到该兴趣标签，请刷新后重试', 'error');
      return;
    }
    const host = ensureInterestModalHost();
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal ad-modal--narrow" role="dialog" aria-modal="true" aria-labelledby="interestRemoveTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">REMOVE INTEREST</p><h2 id="interestRemoveTitle">移除标签 · ${esc(item.tag)}</h2></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭移除窗口">${icon('x')}</button>
          </div>
          <form class="ad-form" data-form="interest-remove" data-tag="${esc(item.tag)}" novalidate>
            <div class="ad-danger-note">${icon('info')}<div><strong>将删除「${esc(item.tag)}」标签（当前有效分 ${esc(formatScore(item.score))}）</strong><p>只影响该用户的兴趣标签，不会删除原始行为事件。后续新的行为仍可重新生成该标签，被移除的分数不会自动恢复。</p></div></div>
            <label class="ad-field"><span>移除原因 <small>选填，最多 200 字</small></span><textarea name="note" rows="3" maxlength="200" placeholder="例如：误触产生的噪声标签"></textarea></label>
            <p class="ad-form-error" id="interestModalError" role="alert" hidden></p>
            <div class="ad-modal-actions">
              <button type="button" class="ad-btn ad-btn--ghost" data-action="close-modal">取消</button>
              <button type="submit" class="ad-btn ad-btn--danger">${icon('trash')} 确认移除</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
    const input = host.querySelector('textarea[name="note"]');
    if (input) input.focus();
  }

  function openInterestResetModal() {
    const profile = state.interestDetail;
    if (!profile) {
      showToast('请先选择一个用户档案', 'error');
      return;
    }
    if (!profile.interests || profile.interests.length === 0) {
      showToast('该用户当前没有需要重置的兴趣标签', 'info');
      return;
    }
    const host = ensureInterestModalHost();
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal ad-modal--narrow" role="dialog" aria-modal="true" aria-labelledby="interestResetTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">RESET INTERESTS</p><h2 id="interestResetTitle">重置兴趣档案</h2></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭重置窗口">${icon('x')}</button>
          </div>
          <form class="ad-form" data-form="interest-reset" novalidate>
            <div class="ad-danger-note">${icon('error')}<div><strong>将清空 ${esc(profile.user.nickname)} 的 ${esc(profile.interests.length)} 个兴趣标签</strong><p>原始行为事件与历史调整日志会保留；重置后每个被清除的标签都会各写一条审计记录，且不会自动恢复旧分数。</p></div></div>
            <label class="ad-field"><span>重置原因 <small>选填，最多 200 字</small></span><textarea name="note" rows="3" maxlength="200" placeholder="记录本次档案重置的原因"></textarea></label>
            <p class="ad-form-error" id="interestModalError" role="alert" hidden></p>
            <div class="ad-modal-actions">
              <button type="button" class="ad-btn ad-btn--ghost" data-action="close-modal">取消</button>
              <button type="submit" class="ad-btn ad-btn--danger">${icon('refresh')} 确认重置档案</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
    const input = host.querySelector('textarea[name="note"]');
    if (input) input.focus();
  }

  async function saveInterestRemove(form) {
    const profile = state.interestDetail;
    const errorEl = document.getElementById('interestModalError');
    const submit = form.querySelector('button[type="submit"]');
    const fail = (message) => {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    };
    if (submit && submit.disabled) return;
    if (!profile) return fail('用户档案已失效，请关闭窗口后刷新');
    const tag = form.dataset.tag || '';
    const note = String(form.elements.note.value || '').trim();
    if (!tag) return fail('缺少兴趣标签');
    if (note.length > 200) return fail('移除原因不能超过 200 个字符');
    const originalHtml = submit ? submit.innerHTML : '';
    if (submit) {
      submit.disabled = true;
      submit.textContent = '移除中…';
    }
    if (errorEl) errorEl.hidden = true;
    const query = note ? `?note=${encodeURIComponent(note)}` : '';
    const res = await api(
      `/api/ad/admin/interests/${encodeURIComponent(profile.user.adUid)}/tags/${encodeURIComponent(tag)}${query}`,
      { method: 'DELETE' },
    );
    if (res.status === 401 || res.status === 403) {
      closeModal();
      sessionLost();
      return;
    }
    if (!res.ok) {
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = originalHtml;
      }
      fail((res.data && res.data.message) || '移除失败，请稍后重试');
      return;
    }
    closeModal();
    showToast(`已移除兴趣标签「${tag}」`, 'success');
    renderRoute();
  }

  async function saveInterestReset(form) {
    const profile = state.interestDetail;
    const errorEl = document.getElementById('interestModalError');
    const submit = form.querySelector('button[type="submit"]');
    const fail = (message) => {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    };
    if (submit && submit.disabled) return;
    if (!profile) return fail('用户档案已失效，请关闭窗口后刷新');
    const note = String(form.elements.note.value || '').trim();
    if (note.length > 200) return fail('重置原因不能超过 200 个字符');
    const originalHtml = submit ? submit.innerHTML : '';
    if (submit) {
      submit.disabled = true;
      submit.textContent = '重置中…';
    }
    if (errorEl) errorEl.hidden = true;
    const res = await api(`/api/ad/admin/interests/${encodeURIComponent(profile.user.adUid)}/reset`, {
      method: 'POST',
      body: { note },
    });
    if (res.status === 401 || res.status === 403) {
      closeModal();
      sessionLost();
      return;
    }
    if (!res.ok) {
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = originalHtml;
      }
      fail((res.data && res.data.message) || '重置失败，请稍后重试');
      return;
    }
    const result = res.data.result || {};
    closeModal();
    showToast(`已重置兴趣档案，清除 ${result.removedTags || 0} 个标签`, 'success');
    renderRoute();
  }

  function adminAdActionsHtml(ad) {
    const id = esc(ad.id);
    let html = `<button class="ad-btn ad-btn--ghost ad-btn--xs" type="button" data-action="ad-detail" data-scope="admin" data-id="${id}">${icon('search')} 详情</button>`;
    if (ad.status === 'pending') {
      html += `<button class="ad-btn ad-btn--success-ghost ad-btn--xs" type="button" data-action="ad-review" data-id="${id}" data-verdict="approve">${icon('check')} 通过</button>`;
      html += `<button class="ad-btn ad-btn--danger-ghost ad-btn--xs" type="button" data-action="ad-review" data-id="${id}" data-verdict="reject">${icon('x')} 驳回</button>`;
    } else if (ad.status === 'active') {
      html += `<button class="ad-btn ad-btn--danger-ghost ad-btn--xs" type="button" data-action="ad-review" data-id="${id}" data-verdict="take-down">${icon('shield')} 下架</button>`;
    }
    return `<div class="ad-plan-actions">${html}</div>`;
  }

  async function renderAdminAds() {
    const filter = queryParam('status');
    const query = new URLSearchParams({ pageSize: '50' });
    if (filter) query.set('status', filter);
    const res = await api(`/api/ad/admin/ads?${query.toString()}`);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const head = `<div class="ad-page-head">
        <div><p class="ad-eyebrow">AD REVIEW CENTER</p><h1>广告审核</h1><p>审核电商会员提交的广告素材、预算与出价；通过后广告进入投放池，违规或异常广告可随时下架并记录原因。</p></div>
        <button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新列表</button>
      </div>`;
    if (!res.ok || !res.data || !Array.isArray(res.data.ads)) {
      return `${head}<div class="ad-alert ad-alert--error">${icon('error')}<span>广告列表加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>`;
    }
    state.adminAds = res.data.ads;
    const counts = res.data.counts || {};
    const total = Object.keys(AD_STATUS_META).reduce((sum, key) => sum + Number(counts[key] || 0), 0);
    return `${head}
      <div class="ad-alert ad-alert--info">${icon('info')}<span>待审核 <strong>${Number(counts.pending || 0)}</strong> 条 · 投放中 <strong>${Number(counts.active || 0)}</strong> 条。审核结果与原因会写入不可变审核记录，供投放商与管理员追溯。</span></div>
      ${adTabsHtml('/ad/admin/ads', filter, counts, total)}
      ${state.adminAds.length ? `<div class="ad-plan-list ad-plan-list--admin">${state.adminAds.map((ad) => adPlanCardHtml(ad, { showOwner: true, actions: adminAdActionsHtml(ad) })).join('')}</div>` : `<div class="ad-card ad-empty-state">${icon('shield')}<h3>${filter ? '该状态下暂无广告' : '暂无待处理广告'}</h3><p>${filter ? '切换其他状态筛选查看广告。' : '投放商提交广告后会出现在这里。'}</p></div>`}`;
  }

  function openAdReviewModal(id, verdict) {
    const ad = state.adminAds.find((item) => Number(item.id) === Number(id));
    if (!ad) {
      showToast('未找到该广告，请刷新列表后重试', 'error');
      return;
    }
    const configs = {
      approve: { eyebrow: 'APPROVE AD', title: '通过广告审核', button: '确认通过', tone: 'primary', placeholder: '可填写审核备注（选填）', required: false, note: '通过后广告立即进入投放池；若已到开始时间且有预算，将在媒体请求时参与匹配。' },
      reject: { eyebrow: 'REJECT AD', title: '驳回广告', button: '确认驳回', tone: 'danger', placeholder: '请填写驳回原因，例如：素材文案夸大功效、图片与商品不符…', required: true, note: '驳回后投放商需要修改素材并重新提交审核，驳回原因会展示给投放商。' },
      'take-down': { eyebrow: 'TAKE DOWN AD', title: '下架投放中的广告', button: '确认下架', tone: 'danger', placeholder: '请填写下架原因，例如：素材违规、商品下架或用户投诉…', required: true, note: '下架后广告立即退出投放池，不可恢复为投放中；处置原因会写入审核记录。' },
    };
    const cfg = configs[verdict];
    if (!cfg) return;
    const host = ensureModalHost();
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal" role="dialog" aria-modal="true" aria-labelledby="adReviewTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">${cfg.eyebrow}</p><h2 id="adReviewTitle">${cfg.title} · ${esc(ad.title || '未命名广告')}</h2><p class="ad-card-sub">${esc(ad.shopName || '—')} / ${esc(ad.memberName || '')} · 广告 ID #${esc(ad.id)}</p></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭审核窗口">${icon('x')}</button>
          </div>
          <div class="ad-review-brief">
            <div class="ad-review-thumb">${ad.imageUrl ? `<img src="${esc(ad.imageUrl)}" alt="${esc(ad.title || '广告素材')}">` : icon('megaphone')}</div>
            <div><strong>${esc(ad.title || '未命名广告')}</strong><p>${esc(ad.copy || '未填写广告文案')}</p><small>总预算 ${formatYuan(ad.budgetLi)} · CPM ${formatYuan(ad.cpmLi)} · CPC ${formatYuan(ad.cpcLi)} · ${esc(formatTime(ad.startAt))} 至 ${esc(formatTime(ad.endAt))}</small></div>
          </div>
          <form class="ad-form" data-form="ad-review" data-id="${esc(ad.id)}" data-verdict="${esc(verdict)}" novalidate>
            <label class="ad-field"><span>${verdict === 'approve' ? '审核备注' : '原因'} ${cfg.required ? '<em>*</em>' : ''}</span><textarea name="reason" rows="4" maxlength="300" placeholder="${esc(cfg.placeholder)}"></textarea></label>
            ${formErrorHtml()}
            <div class="ad-alert ad-alert--info">${icon('info')}<span>${cfg.note}</span></div>
            <div class="ad-modal-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="close-modal">取消</button><button class="ad-btn ${cfg.tone === 'danger' ? 'ad-btn--danger-solid' : 'ad-btn--primary'}" type="submit">${icon(cfg.tone === 'danger' ? 'shield' : 'check')} ${cfg.button}</button></div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
  }

  async function saveAdReview(form) {
    const id = Number(form.dataset.id || 0);
    const verdict = form.dataset.verdict || '';
    const reason = String(form.elements.reason.value || '').trim();
    if (!id || !['approve', 'reject', 'take-down'].includes(verdict)) return setFormError(form, '审核参数无效，请刷新后重试');
    if (reason.length > 300) return setFormError(form, '原因最多 300 个字符');
    if (verdict !== 'approve' && !reason) return setFormError(form, verdict === 'reject' ? '驳回广告必须填写原因' : '下架广告必须填写原因');
    const button = form.querySelector('button[type="submit"]');
    if (button && button.disabled) return;
    if (button) button.disabled = true;
    setFormError(form, '');
    const res = await api(`/api/ad/admin/ads/${id}/${verdict}`, { method: 'POST', body: { reason } });
    if (button) button.disabled = false;
    if (res.status === 401 || res.status === 403) return sessionLost();
    if (!res.ok) return setFormError(form, (res.data && res.data.message) || '审核操作失败，请稍后重试');
    const messages = { approve: '审核通过，广告已进入投放池', reject: '广告已驳回，投放商可修改后重新提交', 'take-down': '广告已下架并退出投放池' };
    closeModal();
    showToast(messages[verdict], 'success');
    await renderRoute();
  }

  const AD_STATUS_META = {
    draft: { label: '草稿', tone: 'neutral', icon: 'edit' },
    pending: { label: '待审核', tone: 'pending', icon: 'clock' },
    active: { label: '投放中', tone: 'active', icon: 'spark' },
    rejected: { label: '已驳回', tone: 'danger', icon: 'error' },
    paused: { label: '已暂停', tone: 'neutral', icon: 'power' },
    exhausted: { label: '预算耗尽', tone: 'danger', icon: 'wallet' },
    ended: { label: '已结束', tone: 'neutral', icon: 'info' },
    taken_down: { label: '已下架', tone: 'danger', icon: 'shield' },
  };
  const AD_TABS = ['draft', 'pending', 'active', 'rejected', 'paused', 'exhausted', 'ended', 'taken_down'];

  function adStatusMeta(status) {
    return AD_STATUS_META[status] || { label: status || '未知', tone: 'neutral', icon: 'info' };
  }

  function adStatusPill(status) {
    const meta = adStatusMeta(status);
    return `<span class="ad-status-pill ad-status-pill--${meta.tone}">${icon(meta.icon)} ${esc(meta.label)}</span>`;
  }

  function yuanFromLi(li) {
    return (Number(li || 0) / 1000).toFixed(2);
  }

  function formatYuan(li) {
    return `¥${yuanFromLi(li)}`;
  }

  function formatBillYuan(li) {
    return `¥${(Number(li || 0) / 1000).toFixed(3)}`;
  }

  function formatPriceCents(cents) {
    return `¥${(Number(cents || 0) / 100).toFixed(2)}`;
  }

  function fmtInt(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n).toLocaleString('zh-CN') : '0';
  }

  function fmtPct(value) {
    const n = Number(value);
    return `${Number.isFinite(n) ? n.toFixed(2) : '0.00'}%`;
  }

  function fmtBps(bps) {
    const n = Number(bps);
    return `${Number.isFinite(n) ? (n / 100).toFixed(2) : '0.00'}%`;
  }

  function kpiCardHtml(iconName, tone, label, value, sub, isMoney) {
    return `<div class="ad-stat-card ad-kpi-card"><span class="ad-stat-icon ad-stat-icon--${tone}">${icon(iconName)}</span><div><small>${esc(label)}</small><strong class="${isMoney ? 'ad-stat-money' : ''}">${esc(value)}</strong><span>${esc(sub)}</span></div></div>`;
  }

  function ledgerTypeBadge(type) {
    const isClick = type === 'click';
    return `<span class="ad-event-badge ad-event-badge--${isClick ? 'click' : 'impression'}">${icon(isClick ? 'pointer' : 'eye')} ${isClick ? '点击' : '曝光'}</span>`;
  }

  function settlementStatusPill(status) {
    const settled = status === 'settled';
    return `<span class="ad-status-pill ad-status-pill--${settled ? 'active' : 'pending'}">${icon(settled ? 'check' : 'clock')} ${settled ? '已结算' : '待结算'}</span>`;
  }

  function chartTickLabel(value, money) {
    const n = Number(value || 0);
    if (money) {
      const yuan = n / 1000;
      let text;
      if (yuan >= 10000) text = `${(yuan / 10000).toFixed(yuan >= 100000 ? 0 : 1)}万`;
      else if (yuan >= 1000) text = `${(yuan / 1000).toFixed(yuan >= 10000 ? 0 : 1)}k`;
      else text = yuan.toFixed(3).replace(/\.?0+$/, '') || '0';
      return `¥${text}`;
    }
    let text;
    if (n >= 10000) text = `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万`;
    else if (n >= 1000) text = `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
    else text = `${Number.isInteger(n) ? n : Number(n.toFixed(2))}`;
    return text;
  }

  function niceChartMax(value) {
    const n = Number(value || 0);
    if (!(n > 0) || !Number.isFinite(n)) return 1;
    const exponent = Math.floor(Math.log10(n));
    const base = 10 ** exponent;
    const fraction = n / base;
    const factors = [1, 1.2, 1.6, 2, 2.4, 3.2, 4, 5, 6, 8, 10];
    const factor = factors.find((item) => fraction <= item + 1e-9) || 10;
    return factor * base;
  }

  function chartLegendHtml(labels, tones) {
    return `<div class="ad-chart-legend">${labels.map((label, index) => `<span><i class="ad-legend-dot ad-legend-dot--${tones[index] || 'indigo'}"></i>${esc(label)}</span>`).join('')}</div>`;
  }

  function smoothLinePath(points, minY, maxY) {
    if (!points.length) return '';
    if (points.length === 1) return `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    const clampY = (value) => Math.max(minY, Math.min(maxY, value));
    let d = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = clampY(p1.y + (p2.y - p0.y) / 6);
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = clampY(p2.y - (p3.y - p1.y) / 6);
      d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    return d;
  }

  function areaChartHtml(series, config = {}) {
    const keys = Array.isArray(config.keys) && config.keys.length ? config.keys : ['impressions'];
    const labels = Array.isArray(config.labels) ? config.labels : keys;
    const tones = Array.isArray(config.tones) ? config.tones : ['indigo', 'teal'];
    const formats = Array.isArray(config.formats) ? config.formats : [];
    if (!Array.isArray(series) || !series.length) {
      return `<div class="ad-chart-empty">${icon('chart')}<span>${esc(config.emptyText || '所选周期内暂无趋势数据')}</span></div>`;
    }
    const W = 760;
    const H = 260;
    const left = 62;
    const right = 18;
    const top = 18;
    const bottom = 36;
    const innerW = W - left - right;
    const innerH = H - top - bottom;
    const baseY = top + innerH;
    const count = series.length;
    let rawMax = 0;
    for (const point of series) {
      for (const key of keys) rawMax = Math.max(rawMax, Number(point[key] || 0));
    }
    const max = niceChartMax(rawMax);
    const xAt = (index) => (count === 1 ? left + innerW / 2 : left + (innerW * index) / (count - 1));
    const grid = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const y = top + innerH * (1 - ratio);
      return `<line class="ad-chart-gridline" x1="${left}" y1="${y.toFixed(1)}" x2="${W - right}" y2="${y.toFixed(1)}"></line><text class="ad-chart-ylabel" x="${left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(chartTickLabel(max * ratio, Boolean(config.money)))}</text>`;
    }).join('');
    const labelEvery = Math.max(1, Math.ceil(count / 8));
    const layers = keys.map((key, j) => {
      const tone = tones[j] || 'indigo';
      const format = typeof formats[j] === 'function' ? formats[j] : (config.money ? formatBillYuan : fmtInt);
      const points = series.map((point, index) => {
        const value = Math.max(0, Number(point[key] || 0));
        return {
          x: xAt(index), y: baseY - (value / max) * innerH, value,
          date: String(point.date || `第 ${index + 1} 天`),
        };
      });
      const line = smoothLinePath(points, top, baseY);
      let layer = '';
      if (count > 1) {
        layer += `<path class="ad-area-fill ad-area-fill--${tone}" d="${line} L${points[points.length - 1].x.toFixed(1)} ${baseY} L${points[0].x.toFixed(1)} ${baseY} Z"></path>`;
      }
      layer += `<path class="ad-area-line ad-area-line--${tone}" d="${line}"></path>`;
      layer += points.map((point) => {
        const day = /^\d{4}-\d{2}-\d{2}/.test(point.date) ? point.date.slice(5, 10) : point.date;
        const tip = `${labels[j] || key} · ${day}：${format(point.value)}`;
        const dot = count <= 16 ? `<circle class="ad-area-dot ad-area-dot--${tone}" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="3.2"></circle>` : '';
        return `${dot}<circle class="ad-area-hit" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="9" data-tip="${esc(tip)}"></circle>`;
      }).join('');
      return layer;
    }).join('');
    let xLabels = '';
    series.forEach((point, index) => {
      if (index % labelEvery === 0 || index === count - 1) {
        const date = String(point.date || `第 ${index + 1} 天`);
        const label = /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(5, 10) : date;
        xLabels += `<text class="ad-chart-xlabel" x="${xAt(index).toFixed(1)}" y="${H - 12}" text-anchor="middle">${esc(label)}</text>`;
      }
    });
    return `<div class="ad-chart-wrap">${chartLegendHtml(labels.map((label, j) => label || keys[j]), tones)}<svg class="ad-chart ad-area-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(config.ariaLabel || '趋势图')}" preserveAspectRatio="xMidYMid meet">${grid}${layers}${xLabels}</svg></div>`;
  }

  function stackedBarChartHtml(series, config = {}) {
    const keys = Array.isArray(config.keys) && config.keys.length ? config.keys : ['platformFeeLi', 'mediaIncomeLi'];
    const labels = Array.isArray(config.labels) ? config.labels : keys;
    const tones = Array.isArray(config.tones) ? config.tones : ['amber', 'green'];
    const formats = Array.isArray(config.formats) ? config.formats : [];
    if (!Array.isArray(series) || !series.length) {
      return `<div class="ad-chart-empty">${icon('chart')}<span>所选周期内暂无趋势数据</span></div>`;
    }
    const W = 760;
    const H = 260;
    const left = 62;
    const right = 18;
    const top = 18;
    const bottom = 36;
    const innerW = W - left - right;
    const innerH = H - top - bottom;
    const baseY = top + innerH;
    const count = series.length;
    let rawMax = 0;
    for (const point of series) {
      rawMax = Math.max(rawMax, keys.reduce((sum, key) => sum + Math.max(0, Number(point[key] || 0)), 0));
    }
    const max = niceChartMax(rawMax);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const y = top + innerH * (1 - ratio);
      return `<line class="ad-chart-gridline" x1="${left}" y1="${y.toFixed(1)}" x2="${W - right}" y2="${y.toFixed(1)}"></line><text class="ad-chart-ylabel" x="${left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(chartTickLabel(max * ratio, Boolean(config.money)))}</text>`;
    }).join('');
    const groupW = innerW / count;
    const barW = Math.max(8, Math.min(34, groupW * 0.46));
    const labelEvery = Math.max(1, Math.ceil(count / 8));
    let marks = '';
    let xLabels = '';
    series.forEach((point, index) => {
      const center = left + index * groupW + groupW / 2;
      const x = center - barW / 2;
      const date = String(point.date || `第 ${index + 1} 天`);
      const day = /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(5, 10) : date;
      const total = keys.reduce((sum, key) => sum + Math.max(0, Number(point[key] || 0)), 0);
      let cursor = baseY;
      keys.forEach((key, j) => {
        const value = Math.max(0, Number(point[key] || 0));
        if (!(value > 0)) return;
        const height = (value / max) * innerH;
        const y = cursor - height;
        const format = typeof formats[j] === 'function' ? formats[j] : (config.money ? formatBillYuan : fmtInt);
        const share = total > 0 ? `${((value / total) * 100).toFixed(1)}%` : '0%';
        marks += `<rect class="ad-stack-seg ad-stack-seg--${tones[j] || 'indigo'}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, height - 0.8).toFixed(1)}" rx="2.5" data-tip="${esc(`${labels[j] || key} · ${day}：${format(value)}（当日占比 ${share}）`)}"></rect>`;
        cursor = y;
      });
      if (index % labelEvery === 0 || index === count - 1) {
        xLabels += `<text class="ad-chart-xlabel" x="${center.toFixed(1)}" y="${H - 12}" text-anchor="middle">${esc(day)}</text>`;
      }
    });
    return `<div class="ad-chart-wrap">${chartLegendHtml(labels, tones)}<svg class="ad-chart ad-stack-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(config.ariaLabel || '堆叠柱状图')}" preserveAspectRatio="xMidYMid meet">${grid}${marks}${xLabels}</svg></div>`;
  }

  function donutChartHtml(items, config = {}) {
    const list = (Array.isArray(items) ? items : []).map((item, index) => ({
      label: String(item.label || '—'),
      value: Math.max(0, Number(item.value || 0)),
      tone: item.tone || ['indigo', 'green', 'amber', 'violet', 'teal'][index % 5],
    }));
    if (!list.length) {
      return `<div class="ad-chart-empty ad-chart-empty--compact">${icon('chart')}<span>${esc(config.emptyText || '暂无可展示的构成数据')}</span></div>`;
    }
    const total = list.reduce((sum, item) => sum + item.value, 0);
    const format = typeof config.format === 'function' ? config.format : fmtInt;
    const radius = 54;
    const circumference = 2 * Math.PI * radius;
    const positives = list.filter((item) => item.value > 0);
    let segments = '';
    if (total > 0) {
      let offset = 0;
      list.forEach((item) => {
        if (!(item.value > 0)) return;
        const fraction = item.value / total;
        const share = `${(fraction * 100).toFixed(1)}%`;
        const tip = `${item.label}：${format(item.value)}（${share}）`;
        if (positives.length === 1) {
          segments += `<circle class="ad-donut-ring ad-donut-seg--${item.tone}" cx="90" cy="90" r="${radius}" data-tip="${esc(tip)}"></circle>`;
        } else {
          const dash = fraction * circumference;
          segments += `<circle class="ad-donut-ring ad-donut-seg--${item.tone}" cx="90" cy="90" r="${radius}" stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" data-tip="${esc(tip)}"></circle>`;
        }
        offset += fraction * circumference;
      });
    }
    const centerValue = config.centerValue !== undefined ? config.centerValue : format(total);
    const legend = list.map((item) => {
      const share = total > 0 ? `${((item.value / total) * 100).toFixed(1)}%` : '0.0%';
      return `<div class="ad-donut-legend-row"><span class="ad-donut-name" data-tip="${esc(item.label)}：${esc(format(item.value))}，占 ${share}"><i class="ad-legend-dot ad-legend-dot--${item.tone}"></i><span>${esc(item.label)}</span></span><strong>${esc(format(item.value))}</strong><small>${share}</small></div>`;
    }).join('');
    return `<div class="ad-donut-layout"><div class="ad-donut" role="img" aria-label="${esc(config.ariaLabel || '构成占比图')}"><svg viewBox="0 0 180 180" aria-hidden="true"><circle class="ad-donut-ring ad-donut-base" cx="90" cy="90" r="${radius}"></circle>${segments}</svg><div class="ad-donut-center"><span>${esc(config.centerLabel || '合计')}</span><strong>${esc(centerValue)}</strong></div></div><div class="ad-donut-legend">${legend}</div></div>`;
  }

  function rankBarsHtml(items, config = {}) {
    const maxItems = Number(config.maxItems) > 0 ? Number(config.maxItems) : 6;
    const all = (Array.isArray(items) ? items : []).map((item) => ({
      label: String(item.label || '—'),
      value: Math.max(0, Number(item.value || 0)),
      tone: item.tone || '',
    })).filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
    if (!all.length) {
      return `<div class="ad-chart-empty ad-chart-empty--compact">${icon('chart')}<span>${esc(config.emptyText || '暂无排行数据')}</span></div>`;
    }
    const total = all.reduce((sum, item) => sum + item.value, 0);
    const max = Math.max(...all.map((item) => item.value), 1);
    const rows = all.slice(0, maxItems);
    const palette = Array.isArray(config.tones) && config.tones.length ? config.tones : ['indigo', 'violet', 'teal', 'amber', 'green', 'sky'];
    const format = typeof config.format === 'function' ? config.format : fmtInt;
    const body = rows.map((item, index) => {
      const share = total > 0 ? `${((item.value / total) * 100).toFixed(1)}%` : '0.0%';
      const width = Math.max(2.5, (item.value / max) * 100);
      const tone = item.tone || palette[index % palette.length];
      return `<div class="ad-rank-row" data-tip="${esc(item.label)}：${esc(format(item.value))}，占 ${share}"><span class="ad-rank-index">${String(index + 1).padStart(2, '0')}</span><div class="ad-rank-main"><div class="ad-rank-meta"><span class="ad-rank-name">${esc(item.label)}</span><strong>${esc(format(item.value))}</strong></div><div class="ad-rank-track"><progress class="ad-rank-progress ad-rank-progress--${tone}" max="100" value="${width.toFixed(1)}" aria-label="${esc(item.label)}：${esc(format(item.value))}，占 ${share}">${share}</progress></div></div><span class="ad-rank-share">${share}</span></div>`;
    }).join('');
    return `<div class="ad-rank-list" role="list" aria-label="${esc(config.ariaLabel || '排行条形图')}">${body}</div>`;
  }

  function trendChartHtml(series, config = {}) {
    const keys = Array.isArray(config.keys) && config.keys.length ? config.keys : ['impressions'];
    const labels = Array.isArray(config.labels) ? config.labels : keys;
    const tones = Array.isArray(config.tones) ? config.tones : ['indigo', 'amber'];
    const formats = Array.isArray(config.formats) ? config.formats : [];
    if (!Array.isArray(series) || !series.length) {
      return `<div class="ad-chart-empty">${icon('chart')}<span>所选周期内暂无趋势数据</span></div>`;
    }
    const W = 760;
    const H = 250;
    const left = 62;
    const right = 14;
    const top = 16;
    const bottom = 36;
    const innerW = W - left - right;
    const innerH = H - top - bottom;
    const baseY = top + innerH;
    const count = series.length;
    let max = 0;
    for (const point of series) {
      for (const key of keys) max = Math.max(max, Number(point[key] || 0));
    }
    max = niceChartMax(max);
    const groupW = innerW / count;
    const gap = 3;
    const bars = keys.length;
    const groupMax = Math.min(groupW * 0.56, bars === 1 ? 26 : 42);
    const barW = Math.max(2, Math.min(16, (groupMax - gap * (bars - 1)) / bars));
    const grid = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const y = top + innerH * (1 - ratio);
      return `<line class="ad-chart-gridline" x1="${left}" y1="${y.toFixed(1)}" x2="${W - right}" y2="${y.toFixed(1)}"></line><text class="ad-chart-ylabel" x="${left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(chartTickLabel(max * ratio, Boolean(config.money)))}</text>`;
    }).join('');
    const labelEvery = Math.max(1, Math.ceil(count / 8));
    let marks = '';
    let xLabels = '';
    series.forEach((point, index) => {
      const center = left + index * groupW + groupW / 2;
      const groupStart = center - (barW * bars + gap * (bars - 1)) / 2;
      const date = String(point.date || `第 ${index + 1} 天`);
      keys.forEach((key, j) => {
        const value = Math.max(0, Number(point[key] || 0));
        const height = Math.max(0, (value / max) * innerH);
        const x = groupStart + j * (barW + gap);
        const y = baseY - height;
        const format = typeof formats[j] === 'function' ? formats[j] : fmtInt;
        marks += `<rect class="ad-chart-bar ad-chart-bar--${tones[j] || 'indigo'}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${height.toFixed(1)}" rx="3" data-tip="${esc(`${labels[j] || key} · ${date}：${format(value)}`)}"></rect>`;
      });
      if (index % labelEvery === 0 || index === count - 1) {
        const label = /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(5, 10) : date;
        xLabels += `<text class="ad-chart-xlabel" x="${center.toFixed(1)}" y="${H - 12}" text-anchor="middle">${esc(label)}</text>`;
      }
    });
    const legend = `<div class="ad-chart-legend">${keys.map((key, j) => `<span><i class="ad-legend-dot ad-legend-dot--${tones[j] || 'indigo'}"></i>${esc(labels[j] || key)}</span>`).join('')}</div>`;
    return `<div class="ad-chart-wrap">${legend}<svg class="ad-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(config.ariaLabel || '趋势图')}" preserveAspectRatio="xMidYMid meet">${grid}${marks}${xLabels}</svg></div>`;
  }

  function billingTotalsHtml(items) {
    return `<div class="ad-total-strip">${items.map((item) => `<div class="ad-total-item"><span>${esc(item.label)}</span><strong class="${item.tone ? `ad-total-value--${item.tone}` : ''}">${esc(item.value)}</strong></div>`).join('')}</div>`;
  }

  function ledgerPagerHtml(base, params, pagination) {
    if (!pagination || !(Number(pagination.total) > 0)) return '';
    const pages = Math.max(1, Number(pagination.pages || 1));
    const current = Math.min(pages, Math.max(1, Number(pagination.page || 1)));
    const total = Number(pagination.total || 0);
    const build = (target) => {
      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(params || {})) {
        if (value !== '' && value !== null && value !== undefined) search.set(key, String(value));
      }
      search.set('page', String(target));
      search.set('pageSize', String(pagination.pageSize || 10));
      return `${base}?${search.toString()}`;
    };
    const buttons = [];
    buttons.push(current > 1 ? `<a class="ad-pager-btn" href="${esc(build(current - 1))}" data-link aria-label="上一页">${icon('arrowLeft')}</a>` : `<span class="ad-pager-btn is-disabled" aria-disabled="true">${icon('arrowLeft')}</span>`);
    const pagesToShow = new Set([1, pages]);
    for (let p = current - 1; p <= current + 1; p += 1) if (p >= 1 && p <= pages) pagesToShow.add(p);
    const ordered = Array.from(pagesToShow).sort((a, b) => a - b);
    let last = 0;
    for (const p of ordered) {
      if (p - last > 1) buttons.push('<span class="ad-pager-gap">…</span>');
      buttons.push(p === current ? `<span class="ad-pager-btn is-active" aria-current="page">${p}</span>` : `<a class="ad-pager-btn" href="${esc(build(p))}" data-link>${p}</a>`);
      last = p;
    }
    buttons.push(current < pages ? `<a class="ad-pager-btn" href="${esc(build(current + 1))}" data-link aria-label="下一页">${icon('arrowRight')}</a>` : `<span class="ad-pager-btn is-disabled" aria-disabled="true">${icon('arrowRight')}</span>`);
    return `<div class="ad-pager"><span class="ad-pager-info">第 ${current} / ${pages} 页 · 共 ${fmtInt(total)} 条</span><div class="ad-pager-nav">${buttons.join('')}</div></div>`;
  }

  function ledgerTableHtml(scope, rows) {
    if (!Array.isArray(rows) || !rows.length) {
      return `<div class="ad-table-empty">${icon('wallet')}<p>当前筛选条件下暂无账本流水</p></div>`;
    }
    const isAdmin = scope === 'admin';
    const isAdv = scope === 'advertiser';
    const settlementBase = isAdmin ? '/ad/admin/ledger' : '/ad/publisher/ledger';
    const head = `<tr><th>时间</th><th>事件</th><th>${isAdv ? '广告' : '广告 / 广告主'}</th><th>${isAdmin || isAdv ? '媒体 · 广告位' : '广告位'}</th><th>${isAdmin || isAdv ? '广告主扣费' : '媒体分成'}</th>${isAdmin ? '<th>平台服务费</th><th>媒体分成</th>' : ''}${isAdv ? '' : '<th>结算归属</th>'}</tr>`;
    const body = rows.map((row) => {
      const adCell = isAdv
        ? `<td><div class="ad-cell-stack"><strong>${esc(row.adTitle || '—')}</strong><small>流水 #${esc(row.id)}</small></div></td>`
        : `<td><div class="ad-cell-stack"><strong>${esc(row.adTitle || '—')}</strong><small>${esc(row.advertiserName || `广告主 #${row.advertiserId || '—'}`)}</small></div></td>`;
      const mediaCell = isAdv
        ? `<td><div class="ad-cell-stack"><strong>${esc(row.memberName || '—')}</strong><small>${esc(row.slotName || row.slotCode || '—')}</small></div></td>`
        : isAdmin
          ? `<td><div class="ad-cell-stack"><strong>${esc(row.memberName || '—')} <small>(${esc(row.memberCode || '—')})</small></strong><small>${esc(row.slotName || row.slotCode || '—')} · #${esc(row.slotId || '—')}</small></div></td>`
          : `<td><div class="ad-cell-stack"><strong>${esc(row.slotName || '—')}</strong><small>${esc(row.slotCode || '—')}</small></div></td>`;
      const settlementCell = isAdv ? '' : `<td>${row.settlementId ? `<a class="ad-settlement-link" href="${settlementBase}?settlementId=${esc(row.settlementId)}" data-link><strong>#${esc(row.settlementId)}</strong>${settlementStatusPill(row.settlementStatus)}</a>` : `<span class="ad-muted-text">未结算</span>`}</td>`;
      return `<tr>
        <td><div class="ad-cell-stack"><strong>${esc(formatTime(row.createdAt))}</strong><small>流水 #${esc(row.id)}</small></div></td>
        <td>${ledgerTypeBadge(row.type)}</td>
        ${adCell}
        ${mediaCell}
        <td><span class="ad-money">${formatBillYuan(isAdv ? row.grossLi : isAdmin ? row.grossLi : row.mediaIncomeLi)}</span></td>
        ${isAdmin ? `<td><span class="ad-money ad-money--fee">${formatBillYuan(row.platformFeeLi)}</span></td>` : ''}
        ${isAdmin ? `<td><span class="ad-money ad-money--income">${formatBillYuan(row.mediaIncomeLi)}</span></td>` : ''}
        ${settlementCell}
      </tr>`;
    }).join('');
    return `<div class="ad-table-wrap"><table class="ad-table ad-ledger-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
  }

  function queryParam(name) {
    return new URLSearchParams(window.location.search).get(name) || '';
  }

  function toLocalInput(iso) {
    const date = iso ? new Date(iso) : new Date();
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function ensureModalHost() {
    let host = document.getElementById('adModalHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'adModalHost';
      document.body.appendChild(host);
    }
    return host;
  }

  function formErrorHtml() {
    return '<p class="ad-form-error" data-role="form-error" hidden></p>';
  }

  function setFormError(scope, message) {
    const el = scope && scope.querySelector ? scope.querySelector('[data-role="form-error"]') : null;
    if (!el) {
      if (message) showToast(message, 'error');
      return;
    }
    el.textContent = message || '';
    el.hidden = !message;
  }

  function adTabsHtml(basePath, active, counts, total) {
    const tabs = [{ key: '', label: '全部', count: total }]
      .concat(AD_TABS.map((key) => ({ key, label: adStatusMeta(key).label, count: Number((counts && counts[key]) || 0) })));
    return `<div class="ad-filter-tabs" role="tablist">${tabs.map((tab) => `<a class="ad-filter-tab${tab.key === active ? ' is-active' : ''}" href="${basePath}${tab.key ? `?status=${tab.key}` : ''}" data-link role="tab" aria-selected="${tab.key === active}">${esc(tab.label)}<span>${tab.count}</span></a>`).join('')}</div>`;
  }

  function advPlanActionsHtml(ad) {
    const status = ad.status;
    const id = esc(ad.id);
    let html = `<button class="ad-btn ad-btn--ghost ad-btn--xs" type="button" data-action="ad-detail" data-scope="advertiser" data-id="${id}">${icon('search')} 详情</button>`;
    if (['draft', 'rejected', 'paused'].includes(status)) {
      html += `<a class="ad-btn ad-btn--ghost ad-btn--xs" href="/ad/advertiser/new?edit=${id}" data-link>${icon('edit')} ${status === 'draft' ? '编辑' : status === 'rejected' ? '编辑重提' : '编辑重审'}</a>`;
    }
    if (status === 'draft') {
      html += `<button class="ad-btn ad-btn--primary ad-btn--xs" type="button" data-action="ad-submit" data-id="${id}"${state.adActionBusy === `ad-${id}` ? ' disabled' : ''}>${icon('check')} 提交审核</button>`;
      html += `<button class="ad-btn ad-btn--danger-ghost ad-btn--xs" type="button" data-action="ad-delete" data-id="${id}"${state.adActionBusy === `ad-${id}` ? ' disabled' : ''}>${icon('trash')} 删除</button>`;
    } else if (status === 'active') {
      html += `<button class="ad-btn ad-btn--ghost ad-btn--xs" type="button" data-action="ad-pause" data-id="${id}"${state.adActionBusy === `ad-${id}` ? ' disabled' : ''}>${icon('power')} 暂停</button>`;
    } else if (status === 'paused') {
      html += `<button class="ad-btn ad-btn--success-ghost ad-btn--xs" type="button" data-action="ad-resume" data-id="${id}"${state.adActionBusy === `ad-${id}` ? ' disabled' : ''}>${icon('spark')} 恢复投放</button>`;
    }
    return `<div class="ad-plan-actions">${html}</div>`;
  }

  function adPlanCardHtml(ad, options = {}) {
    const budget = Number(ad.budgetLi || 0);
    const spent = Number(ad.spentLi || 0);
    const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
    const showOwner = Boolean(options.showOwner);
    const product = ad.product || {};
    const image = ad.imageUrl
      ? `<img src="${esc(ad.imageUrl)}" alt="${esc(ad.title || '广告素材')}" loading="lazy">`
      : `<span class="ad-plan-thumb-empty">${icon('megaphone')}</span>`;
    return `<article class="ad-plan-card" data-ad-id="${esc(ad.id)}">
        <div class="ad-plan-thumb">${image}</div>
        <div class="ad-plan-main">
          <div class="ad-plan-head">
            <div><h3>${esc(ad.title || '未命名广告')}</h3><p>${esc(ad.copy || '尚未填写广告文案')}</p></div>
            ${adStatusPill(ad.status)}
          </div>
          <div class="ad-plan-meta">
            ${showOwner ? `<span>${icon('store')} ${esc(ad.shopName || '—')} · ${esc(ad.memberName || '')}</span>` : `<span>${icon('tags')} ${esc(ad.category || product.category || '未分类')}</span>`}
            <span>${icon('clock')} ${esc(formatTime(ad.startAt))} 至 ${esc(formatTime(ad.endAt))}</span>
            <span>${icon('slots')} 广告 ID #${esc(ad.id)}</span>
          </div>
          <div class="ad-plan-budget">
            <div class="ad-plan-budget-head"><span>预算 ${formatYuan(budget)} · 已消耗 ${formatBillYuan(spent)}</span><strong>${pct}%</strong></div>
            <progress class="ad-plan-progress" max="100" value="${pct}" aria-label="预算消耗进度"></progress>
          </div>
          <div class="ad-plan-foot">
            <div class="ad-plan-prices"><span>CPM <strong>${formatYuan(ad.cpmLi)}</strong></span><span>CPC <strong>${formatYuan(ad.cpcLi)}</strong></span><span>商品价 <strong>${formatPriceCents(product.priceCents)}</strong></span></div>
            ${options.actions || ''}
          </div>
          ${ad.status === 'rejected' && ad.rejectReason ? `<div class="ad-plan-reject">${icon('error')} 驳回原因：${esc(ad.rejectReason)}</div>` : ''}
        </div>
      </article>`;
  }

  async function renderAdvertiserHome() {
    const me = state.me;
    const adv = me.advertiser || {};
    const res = await api('/api/ad/advertiser/dashboard');
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data ? res.data : null;
    const summary = data ? data.summary : {};
    const recent = data && Array.isArray(data.recentAds) ? data.recentAds : [];
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">ADVERTISER WORKSPACE</p><h1>你好，${esc(me.displayName)}</h1><p>欢迎回到广告投放商工作台。选商品、做素材、投审核，让你的好商品在映刻被对的人看见。</p></div>
        <div class="ad-head-actions"><a class="ad-btn ad-btn--ghost" href="/ad/advertiser/ads" data-link>${icon('megaphone')} 我的广告</a><a class="ad-btn ad-btn--primary" href="/ad/advertiser/new" data-link>${icon('plus')} 创建广告</a></div>
      </div>
      ${!data ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>投放数据加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>` : ''}
      <div class="ad-hero-panel ad-hero-panel--advertiser">
        <div><span class="ad-hero-tag">当前投放店铺</span><h2>${esc((data && data.shopName) || adv.shopName || '—')}</h2><p>所属会员：${esc(adv.memberName || '橙淘')}（${esc(adv.memberCode || 'tb')}） · 橙淘商户 ID：${esc(adv.tbMerchantId != null ? adv.tbMerchantId : '—')}</p></div>
        <div class="ad-hero-icon">${icon('store')}</div>
      </div>
      <div class="ad-stat-grid ad-stat-grid--4">
        <div class="ad-stat-card"><span class="ad-stat-icon ad-stat-icon--green">${icon('spark')}</span><div><small>投放中</small><strong>${data ? summary.activeAds : '—'}</strong><span>审核通过并正在投放</span></div></div>
        <div class="ad-stat-card"><span class="ad-stat-icon ad-stat-icon--amber">${icon('clock')}</span><div><small>待审核</small><strong>${data ? summary.pendingAds : '—'}</strong><span>等待平台管理员审核</span></div></div>
        <div class="ad-stat-card"><span class="ad-stat-icon ad-stat-icon--indigo">${icon('edit')}</span><div><small>草稿 / 已驳回</small><strong>${data ? `${summary.draftAds} / ${summary.rejectedAds}` : '—'}</strong><span>完善素材后可重新提交</span></div></div>
        <div class="ad-stat-card"><span class="ad-stat-icon ad-stat-icon--violet">${icon('wallet')}</span><div><small>预算 / 已消耗</small><strong class="ad-stat-money">${data ? formatYuan(summary.totalBudgetLi) : '—'}</strong><span>累计消耗 ${data ? formatBillYuan(summary.totalSpentLi) : '—'}</span></div></div>
      </div>
      <section class="ad-card ad-recent-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">RECENT CAMPAIGNS</p><h2>最近广告</h2><p class="ad-card-sub">按最近更新时间展示前 5 条广告计划</p></div><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/advertiser/ads" data-link>查看全部 ${icon('arrowRight')}</a></div>
        ${recent.length ? `<div class="ad-plan-list">${recent.map((ad) => adPlanCardHtml(ad, { actions: advPlanActionsHtml(ad) })).join('')}</div>` : `<div class="ad-empty-state">${icon('megaphone')}<h3>还没有广告计划</h3><p>从店铺商品出发，创建第一条广告并提交平台审核。</p><a class="ad-btn ad-btn--primary" href="/ad/advertiser/new" data-link>${icon('plus')} 创建第一条广告</a></div>`}
      </section>`;
  }

  async function renderAdvertiserAds() {
    const filter = queryParam('status');
    const query = new URLSearchParams({ pageSize: '50' });
    if (filter) query.set('status', filter);
    const res = await api(`/api/ad/advertiser/ads?${query.toString()}`);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const head = `<div class="ad-page-head">
        <div><p class="ad-eyebrow">MY ADS</p><h1>我的广告</h1><p>管理你的草稿、审核进度与投放状态。待审核和投放中的广告已锁定素材，需暂停后再编辑。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><a class="ad-btn ad-btn--primary" href="/ad/advertiser/new" data-link>${icon('plus')} 创建广告</a></div>
      </div>`;
    if (!res.ok || !res.data || !Array.isArray(res.data.ads)) {
      return `${head}<div class="ad-alert ad-alert--error">${icon('error')}<span>广告列表加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>`;
    }
    const ads = res.data.ads;
    const counts = res.data.counts || {};
    const total = Object.keys(AD_STATUS_META).reduce((sum, key) => sum + Number(counts[key] || 0), 0);
    return `${head}${adTabsHtml('/ad/advertiser/ads', filter, counts, total)}
      ${ads.length ? `<div class="ad-plan-list">${ads.map((ad) => adPlanCardHtml(ad, { actions: advPlanActionsHtml(ad) })).join('')}</div>` : `<div class="ad-card ad-empty-state">${icon('megaphone')}<h3>${filter ? '该状态下暂无广告' : '还没有广告计划'}</h3><p>${filter ? '切换其他状态查看，或创建一条新的广告计划。' : '从店铺商品出发，创建第一条广告并提交审核。'}</p><a class="ad-btn ad-btn--primary" href="/ad/advertiser/new" data-link>${icon('plus')} 创建广告</a></div>`}`;
  }

  function adEditorPreviewHtml(imageUrl, title) {
    return imageUrl
      ? `<img id="adEditorPreviewImg" src="${esc(imageUrl)}" alt="${esc(title || '广告创意预览')}"><span class="ad-editor-preview-tag">${icon('spark')} 创意预览</span>`
      : `<div class="ad-editor-preview-empty">${icon('megaphone')}<span>上传或选择商品后将在此预览创意</span></div>`;
  }

  function renderAdEditorPreview(form) {
    const box = document.getElementById('adEditorPreview');
    if (!box) return;
    const hidden = form.elements.imageUrl;
    box.innerHTML = adEditorPreviewHtml(hidden ? hidden.value.trim() : '', form.elements.title ? form.elements.title.value : '');
  }

  async function renderAdvertiserEditor() {
    const editId = Number(queryParam('edit') || 0);
    let ad = null;
    if (editId) {
      const adRes = await api(`/api/ad/advertiser/ads/${editId}`);
      if (adRes.status === 401 || adRes.status === 403) return sessionLost();
      if (!adRes.ok || !adRes.data || !adRes.data.ad) {
        return `<div class="ad-page-head"><div><p class="ad-eyebrow">EDIT CAMPAIGN</p><h1>编辑广告</h1><p>广告素材与投放设置</p></div></div><div class="ad-alert ad-alert--error">${icon('error')}<span>广告加载失败：${esc((adRes.data && adRes.data.message) || '广告不存在或无权访问')}</span></div><a class="ad-btn ad-btn--ghost" href="/ad/advertiser/ads" data-link>${icon('arrowLeft')} 返回我的广告</a>`;
      }
      ad = adRes.data.ad;
      if (!['draft', 'rejected', 'paused'].includes(ad.status)) {
        return `<div class="ad-page-head"><div><p class="ad-eyebrow">EDIT CAMPAIGN</p><h1>编辑广告</h1><p>当前状态不可编辑</p></div></div><div class="ad-alert ad-alert--info">${icon('info')}<span>广告「${esc(ad.title || '未命名广告')}」当前为「${esc(adStatusMeta(ad.status).label)}」，只有草稿、已驳回或已暂停的广告可以编辑。</span></div><a class="ad-btn ad-btn--ghost" href="/ad/advertiser/ads" data-link>${icon('arrowLeft')} 返回我的广告</a>`;
      }
    }
    const prodRes = await api('/api/ad/advertiser/products');
    if (prodRes.status === 401 || prodRes.status === 403) return sessionLost();
    const head = `<div class="ad-page-head">
        <div><p class="ad-eyebrow">${ad ? 'EDIT CAMPAIGN' : 'NEW CAMPAIGN'}</p><h1>${ad ? '编辑广告' : '创建广告'}</h1><p>从橙淘店铺选择商品，撰写素材文案并设置预算、出价与投放周期。</p></div>
        <a class="ad-btn ad-btn--ghost" href="/ad/advertiser/ads" data-link>${icon('arrowLeft')} 返回我的广告</a>
      </div>`;
    if (!prodRes.ok || !prodRes.data || !Array.isArray(prodRes.data.products)) {
      return `${head}<div class="ad-alert ad-alert--error">${icon('error')}<span>商品列表加载失败：${esc((prodRes.data && prodRes.data.message) || '橙淘商品服务暂时不可用')}</span></div>`;
    }
    const products = prodRes.data.products.slice();
    if (ad && ad.product && !products.some((item) => Number(item.id) === Number(ad.productId))) {
      products.push({ ...ad.product, id: ad.productId, unavailable: true });
    }
    if (!products.length) {
      return `${head}<div class="ad-card ad-empty-state">${icon('store')}<h3>店铺暂无在售商品</h3><p>请先在橙淘商家中心上架商品，再回来创建广告。</p><a class="ad-btn ad-btn--ghost" href="${esc(tbAppUrl)}/merchant" target="_blank" rel="noopener">前往橙淘商家中心 ${icon('external')}</a></div>`;
    }
    const selectedId = ad ? Number(ad.productId) : Number(products[0].id);
    const selectedProduct = products.find((item) => Number(item.id) === selectedId) || products[0];
    const now = Date.now();
    const startVal = toLocalInput(ad ? ad.startAt : new Date(now).toISOString());
    const endVal = toLocalInput(ad ? ad.endAt : new Date(now + 7 * 24 * 3600 * 1000).toISOString());
    const imageUrl = ad ? ad.imageUrl : (selectedProduct.imageUrl || '');
    const optionsHtml = products.map((item) => {
      const selected = Number(item.id) === Number(selectedProduct.id) ? ' selected' : '';
      return `<option value="${esc(item.id)}" data-image="${esc(item.imageUrl || '')}" data-title="${esc(item.title)}" data-category="${esc(item.category)}"${selected}>${esc(item.title)} · ${formatPriceCents(item.priceCents)}${item.unavailable ? '（已下架）' : ''}</option>`;
    }).join('');
    return `${head}
      <form class="ad-form ad-editor-form" data-form="ad-editor" data-id="${ad ? esc(ad.id) : ''}" novalidate>
        <div class="ad-editor-layout">
          <div class="ad-editor-main">
            <section class="ad-card ad-editor-card">
              <div class="ad-card-head"><div><p class="ad-eyebrow">01 · PRODUCT &amp; CREATIVE</p><h2>选择商品与创意素材</h2></div><span class="ad-status-pill ad-status-pill--active">${icon('shield')} 商品快照以提交时为准</span></div>
              <div class="ad-editor-grid">
                <label class="ad-field ad-field--wide"><span>投放商品 <em>*</em></span><select name="productId" required>${optionsHtml}</select><small class="ad-field-hint">仅展示当前橙淘店铺的在售商品；价格、图片与分类会在提交时从橙淘刷新快照。</small></label>
                <label class="ad-field ad-field--wide"><span>广告标题 <em>*</em></span><input type="text" name="title" maxlength="60" value="${esc(ad ? ad.title : (selectedProduct.title || ''))}" placeholder="一句话说明商品卖点" autocomplete="off"><small class="ad-field-hint">最多 60 个字符，提交审核时必填。</small></label>
                <label class="ad-field ad-field--wide"><span>广告文案 <em>*</em></span><textarea name="copy" rows="3" maxlength="200" placeholder="告诉用户为什么值得点击，最多 200 字">${esc(ad ? ad.copy : '')}</textarea><small class="ad-field-hint">建议突出使用场景与核心卖点，最多 200 个字符。</small></label>
                <label class="ad-field"><span>行动按钮文案</span><input type="text" name="ctaLabel" maxlength="12" value="${esc(ad ? ad.ctaLabel : '去看看')}" placeholder="去看看" autocomplete="off"><small class="ad-field-hint">最多 12 个字符，例如：去看看、立即选购。</small></label>
                <label class="ad-field"><span>标签</span><input type="text" name="tags" value="${esc(ad ? (ad.tags || []).join('，') : (selectedProduct.category || ''))}" placeholder="用逗号分隔，如：数码家电，降噪"><small class="ad-field-hint">最多 8 个，逗号分隔；首个标签自动归类为商品分类。</small></label>
                <div class="ad-field ad-field--wide"><span>创意图片</span>
                  <div class="ad-upload-row">
                    <label class="ad-btn ad-btn--ghost ad-btn--sm ad-upload-btn">${icon('plus')} 上传图片<input type="file" name="imageFile" accept="image/png,image/jpeg,image/webp" data-role="ad-image-file" hidden></label>
                    <button class="ad-btn ad-btn--ghost ad-btn--sm" type="button" data-action="ad-use-product-image">${icon('refresh')} 使用商品主图</button>
                    <span class="ad-upload-hint" id="adUploadHint">支持 PNG / JPG / WebP，≤ 2MB；不上传则默认使用商品主图。</span>
                  </div>
                  <input type="hidden" name="imageUrl" value="${esc(imageUrl)}">
                </div>
              </div>
            </section>
            <section class="ad-card ad-editor-card">
              <div class="ad-card-head"><div><p class="ad-eyebrow">02 · BUDGET &amp; BIDDING</p><h2>预算、出价与投放周期</h2></div></div>
              <div class="ad-editor-grid ad-editor-grid--3">
                <label class="ad-field"><span>总预算（元） <em>*</em></span><input type="number" name="budgetYuan" min="0" step="0.01" value="${esc(ad ? yuanFromLi(ad.budgetLi) : '100.00')}" required autocomplete="off"><small class="ad-field-hint">提交审核时需大于 0，且至少覆盖一个计费单位。</small></label>
                <label class="ad-field"><span>千次曝光出价 CPM（元）</span><input type="number" name="cpmYuan" min="0" step="0.01" value="${esc(ad ? yuanFromLi(ad.cpmLi) : '20.00')}" autocomplete="off"><small class="ad-field-hint">可填 0 关闭曝光计费；与 CPC 至少填一个。</small></label>
                <label class="ad-field"><span>单次点击出价 CPC（元）</span><input type="number" name="cpcYuan" min="0" step="0.01" value="${esc(ad ? yuanFromLi(ad.cpcLi) : '0.50')}" autocomplete="off"><small class="ad-field-hint">可填 0 关闭点击计费；与 CPM 至少填一个。</small></label>
                <label class="ad-field"><span>开始时间 <em>*</em></span><input type="datetime-local" name="startAt" value="${esc(startVal)}" required></label>
                <label class="ad-field"><span>结束时间 <em>*</em></span><input type="datetime-local" name="endAt" value="${esc(endVal)}" required><small class="ad-field-hint">结束时间必须晚于开始时间和当前时间。</small></label>
              </div>
            </section>
            ${formErrorHtml()}
            <div class="ad-editor-actions">
              <a class="ad-btn ad-btn--ghost" href="/ad/advertiser/ads" data-link>取消</a>
              <button class="ad-btn ad-btn--ghost" type="submit" data-intent="draft">${icon('edit')} 保存草稿</button>
              <button class="ad-btn ad-btn--primary" type="submit" data-intent="submit">${icon('check')} 保存并提交审核</button>
            </div>
            <div class="ad-alert ad-alert--info">${icon('info')}<span>${ad && ad.status === 'paused' ? '编辑已暂停的广告后，会回到草稿箱并需要重新提交审核；原暂停投放将结束。' : '保存草稿后可稍后继续编辑；提交审核后素材与预算会被锁定，管理员通过后开始投放。'}</span></div>
          </div>
          <aside class="ad-editor-side">
            <section class="ad-card ad-editor-preview-card">
              <div class="ad-card-head"><div><p class="ad-eyebrow">LIVE PREVIEW</p><h2>创意预览</h2></div></div>
              <div class="ad-editor-preview" id="adEditorPreview">${adEditorPreviewHtml(imageUrl, ad ? ad.title : selectedProduct.title)}</div>
              <div class="ad-editor-tips">
                <h3>审核检查清单</h3>
                <ul class="ad-check-list">
                  <li>${icon('check')}<span>文案真实、清晰，不夸大商品功效</span></li>
                  <li>${icon('check')}<span>图片与商品一致，不包含违规引流信息</span></li>
                  <li>${icon('check')}<span>预算、出价与投放周期设置合理</span></li>
                  <li>${icon('check')}<span>标签与商品分类、目标兴趣相关</span></li>
                </ul>
              </div>
            </section>
          </aside>
        </div>
      </form>`;
  }

  async function handleAdImageFile(input) {
    const form = input.closest('form');
    const file = input.files && input.files[0];
    if (!form || !file) return;
    const hint = document.getElementById('adUploadHint');
    const fail = (message) => {
      showToast(message, 'error');
      if (hint) hint.textContent = '支持 PNG / JPG / WebP，≤ 2MB';
      input.value = '';
    };
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return fail('仅支持 PNG、JPG、WebP 图片');
    if (file.size > 2 * 1024 * 1024) return fail('图片不能超过 2MB，请压缩后重试');
    if (hint) hint.textContent = '正在上传图片…';
    let dataUrl;
    try {
      dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_failed'));
        reader.readAsDataURL(file);
      });
    } catch (error) {
      return fail('读取图片失败，请重试');
    }
    const res = await api('/api/ad/advertiser/uploads', { method: 'POST', body: { dataUrl } });
    if (res.status === 401 || res.status === 403) {
      sessionLost();
      return;
    }
    if (!res.ok || !res.data || !res.data.upload) {
      return fail((res.data && res.data.message) || '图片上传失败，请稍后重试');
    }
    form.elements.imageUrl.value = res.data.upload.url;
    renderAdEditorPreview(form);
    if (hint) hint.textContent = `已上传 ${res.data.upload.fileName}（${Math.max(1, Math.round(res.data.upload.bytes / 1024))} KB）`;
    input.value = '';
    showToast('图片上传成功，已应用为广告创意', 'success');
  }

  async function saveAdEditor(form, submitter) {
    if (state.adSaving) return;
    const intent = submitter && submitter.dataset.intent === 'submit' ? 'submit' : 'draft';
    const fd = new FormData(form);
    const numberValue = (key) => {
      const raw = String(fd.get(key) || '').trim();
      return raw === '' ? NaN : Number(raw);
    };
    const productId = Number(fd.get('productId'));
    const budgetYuan = numberValue('budgetYuan');
    const cpmYuan = numberValue('cpmYuan');
    const cpcYuan = numberValue('cpcYuan');
    if (!Number.isInteger(productId) || productId <= 0) return setFormError(form, '请选择投放商品');
    if (!Number.isFinite(budgetYuan) || budgetYuan < 0) return setFormError(form, '总预算需为不小于 0 的数字');
    if (!Number.isFinite(cpmYuan) || cpmYuan < 0) return setFormError(form, 'CPM 出价需为不小于 0 的数字');
    if (!Number.isFinite(cpcYuan) || cpcYuan < 0) return setFormError(form, 'CPC 出价需为不小于 0 的数字');
    if (cpmYuan <= 0 && cpcYuan <= 0) return setFormError(form, 'CPM 与 CPC 出价至少填写一个大于 0 的数值');
    const startRaw = String(fd.get('startAt') || '');
    const endRaw = String(fd.get('endAt') || '');
    const startDate = new Date(startRaw);
    const endDate = new Date(endRaw);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return setFormError(form, '请填写有效的开始时间和结束时间');
    const tags = String(fd.get('tags') || '').split(/[,，、\s]+/).map((item) => item.trim()).filter(Boolean);
    const payload = {
      productId,
      title: String(fd.get('title') || '').trim(),
      copy: String(fd.get('copy') || '').trim(),
      imageUrl: String(fd.get('imageUrl') || '').trim(),
      ctaLabel: String(fd.get('ctaLabel') || '').trim(),
      tags,
      budgetLi: Math.round(budgetYuan * 1000),
      cpmLi: Math.round(cpmYuan * 1000),
      cpcLi: Math.round(cpcYuan * 1000),
      startAt: startDate.toISOString(),
      endAt: endDate.toISOString(),
    };
    setFormError(form, '');
    state.adSaving = true;
    const buttons = Array.from(form.querySelectorAll('button[type="submit"]'));
    buttons.forEach((button) => { button.disabled = true; });
    if (submitter) submitter.innerHTML = `${icon('clock')} ${intent === 'submit' ? '保存并提交中…' : '保存中…'}`;
    const editId = Number(form.dataset.id || 0);
    let res;
    try {
      res = editId
        ? await api(`/api/ad/advertiser/ads/${editId}`, { method: 'PATCH', body: payload })
        : await api('/api/ad/advertiser/ads', { method: 'POST', body: payload });
    } finally {
      state.adSaving = false;
    }
    if (res.status === 401 || res.status === 403) return sessionLost();
    if (!res.ok || !res.data || !res.data.ad) {
      buttons.forEach((button) => { button.disabled = false; });
      if (submitter) submitter.innerHTML = `${icon(intent === 'submit' ? 'check' : 'edit')} ${intent === 'submit' ? '保存并提交审核' : '保存草稿'}`;
      return setFormError(form, (res.data && res.data.message) || '保存失败，请稍后重试');
    }
    let ad = res.data.ad;
    if (intent === 'submit') {
      const submit = await api(`/api/ad/advertiser/ads/${ad.id}/submit`, { method: 'POST' });
      if (submit.status === 401 || submit.status === 403) return sessionLost();
      if (!submit.ok || !submit.data || !submit.data.ad) {
        showToast(`草稿已保存，但提交审核失败：${(submit.data && submit.data.message) || '请检查素材与预算'}`, 'error');
        history.replaceState(null, '', `/ad/advertiser/new?edit=${ad.id}`);
        await renderRoute();
        return;
      }
      showToast('广告已保存并提交审核，请等待平台管理员处理', 'success');
      navigate(`/ad/advertiser/ads?status=pending`);
      return;
    }
    showToast(editId ? '广告草稿已更新' : '广告草稿已保存', 'success');
    navigate('/ad/advertiser/ads');
  }

  function adDetailModalHtml(ad, reviews) {
    const meta = adStatusMeta(ad.status);
    const product = ad.product || {};
    const list = Array.isArray(reviews) ? reviews : [];
    return `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal ad-modal--wide" role="dialog" aria-modal="true" aria-labelledby="adDetailTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">CAMPAIGN DETAIL</p><h2 id="adDetailTitle">${esc(ad.title || '未命名广告')}</h2><p class="ad-card-sub">广告 ID #${esc(ad.id)} · ${esc(ad.memberName || '')}${ad.shopName ? ` / ${esc(ad.shopName)}` : ''}</p></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭详情">${icon('x')}</button>
          </div>
          <div class="ad-detail-top">
            <div class="ad-detail-creative">${ad.imageUrl ? `<img src="${esc(ad.imageUrl)}" alt="${esc(ad.title || '广告创意')}">` : icon('megaphone')}</div>
            <div class="ad-detail-main">
              <div class="ad-detail-status">${adStatusPill(ad.status)}${ad.category ? `<span class="ad-detail-cat">${icon('tags')} ${esc(ad.category)}</span>` : ''}</div>
              <p class="ad-detail-copy">${esc(ad.copy || '未填写广告文案')}</p>
              <div class="ad-detail-tags">${(ad.tags || []).map((tag) => `<span>#${esc(tag)}</span>`).join('')}</div>
              <div class="ad-detail-cta">行动按钮：<strong>${esc(ad.ctaLabel || '去看看')}</strong></div>
            </div>
          </div>
          ${ad.rejectReason ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>${ad.status === 'rejected' ? '驳回原因' : '处理原因'}：${esc(ad.rejectReason)}</span></div>` : ''}
          <div class="ad-readonly-grid ad-detail-grid">
            <div><small>投放预算</small><strong>${formatYuan(ad.budgetLi)}</strong></div>
            <div><small>已消耗 / 剩余</small><strong>${formatBillYuan(ad.spentLi)} / ${formatBillYuan(ad.remainingLi)}</strong></div>
            <div><small>CPM 千次曝光</small><strong>${formatYuan(ad.cpmLi)}</strong></div>
            <div><small>CPC 单次点击</small><strong>${formatYuan(ad.cpcLi)}</strong></div>
            <div><small>投放开始</small><strong>${esc(formatTime(ad.startAt))}</strong></div>
            <div><small>投放结束</small><strong>${esc(formatTime(ad.endAt))}</strong></div>
            <div><small>提交审核时间</small><strong>${esc(formatTime(ad.submittedAt))}</strong></div>
            <div><small>最近更新时间</small><strong>${esc(formatTime(ad.updatedAt))}</strong></div>
          </div>
          ${product.title ? `<div class="ad-detail-product"><span class="ad-detail-product-tag">商品快照</span><div><strong>${esc(product.title)}</strong><small>商品 ID #${esc(product.productId)} · 分类 ${esc(product.category || '—')} · 价格 ${formatPriceCents(product.priceCents)}${product.url ? ` · <a href="${esc(product.url)}" target="_blank" rel="noopener">查看商品 ${icon('external')}</a>` : ''}</small></div></div>` : ''}
          ${list.length ? `<div class="ad-review-history"><h3>${icon('shield')} 审核记录</h3>${list.map((item) => `<div class="ad-review-item"><span class="ad-review-dot ad-review-dot--${esc(item.action)}"></span><div><strong>${esc(({ approve: '审核通过', reject: '驳回广告', take_down: '下架广告' })[item.action] || item.action)}</strong><small>${esc(item.adminName || '平台管理员')} · ${esc(formatTime(item.createdAt))}</small>${item.reason ? `<p>${esc(item.reason)}</p>` : ''}</div></div>`).join('')}</div>` : ''}
          <div class="ad-modal-actions"><button class="ad-btn ad-btn--primary" type="button" data-action="close-modal">${icon('check')} 知道了</button></div>
        </div>
      </div>`;
  }

  async function openAdDetailModal(id, scope) {
    const base = scope === 'admin' ? '/api/ad/admin/ads/' : '/api/ad/advertiser/ads/';
    const res = await api(`${base}${encodeURIComponent(id)}`);
    if (res.status === 401 || res.status === 403) return sessionLost();
    if (!res.ok || !res.data || !res.data.ad) {
      showToast((res.data && res.data.message) || '广告详情加载失败', 'error');
      return;
    }
    const host = ensureModalHost();
    host.innerHTML = adDetailModalHtml(res.data.ad, res.data.reviews || []);
    document.body.classList.add('ad-modal-open');
  }

  async function handleAdAction(action, id, button) {
    if (state.adActionBusy) return;
    const configs = {
      'ad-submit': { method: 'POST', path: (adId) => `/api/ad/advertiser/ads/${adId}/submit`, ok: '广告已提交审核，等待平台管理员处理', busy: '提交中…' },
      'ad-pause': { method: 'POST', path: (adId) => `/api/ad/advertiser/ads/${adId}/pause`, ok: '广告已暂停投放', busy: '暂停中…' },
      'ad-resume': { method: 'POST', path: (adId) => `/api/ad/advertiser/ads/${adId}/resume`, ok: '广告已恢复投放', busy: '恢复中…' },
      'ad-delete': { method: 'DELETE', path: (adId) => `/api/ad/advertiser/ads/${adId}`, ok: '草稿已删除', busy: '删除中…' },
    };
    const cfg = configs[action];
    if (!cfg) return;
    if (action === 'ad-delete' && !window.confirm('确定删除这条广告草稿吗？删除后无法恢复。')) return;
    state.adActionBusy = `ad-${id}`;
    if (button) {
      button.disabled = true;
      button.dataset.originalHtml = button.innerHTML;
      button.textContent = cfg.busy;
    }
    const res = await api(cfg.path(encodeURIComponent(id)), { method: cfg.method });
    state.adActionBusy = null;
    if (res.status === 401 || res.status === 403) return sessionLost();
    if (!res.ok) {
      if (button) {
        button.disabled = false;
        if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
      }
      showToast((res.data && res.data.message) || '操作失败，请稍后重试', 'error');
      return;
    }
    showToast(cfg.ok, 'success');
    await renderRoute();
  }

  /* ------------------------- 阶段 4：平台账务与结算 ------------------------- */

  async function renderAdminLedger() {
    const page = Math.max(1, Number.parseInt(queryParam('page'), 10) || 1);
    const filters = {
      member: queryParam('member').trim(),
      advertiser: queryParam('advertiser').trim(),
      settlementId: /^\d+$/.test(queryParam('settlementId')) ? queryParam('settlementId') : '',
      from: queryParam('from').slice(0, 10),
      to: queryParam('to').slice(0, 10),
    };
    const query = new URLSearchParams({ page: String(page), pageSize: '10' });
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    const res = await api(`/api/ad/admin/ledger?${query.toString()}`);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data ? res.data : null;
    const rows = data && Array.isArray(data.ledger) ? data.ledger : [];
    const totals = data && data.totals ? data.totals : {};
    const pagination = data && data.pagination ? data.pagination : null;
    const settlementNotice = filters.settlementId
      ? `<div class="ad-alert ad-alert--info">${icon('info')}<span>当前仅展示结算单 <strong>#${esc(filters.settlementId)}</strong> 关联的收益流水。<a class="ad-inline-link" href="/ad/admin/ledger" data-link>清除筛选</a></span></div>`
      : '';
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">PLATFORM LEDGER</p><h1>数据与账本</h1><p>每一次可计费曝光与点击都会生成一笔四维流水，记录广告主扣费、平台服务费、媒体分成与结算归属，全链路可追溯。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button></div>
      </div>
      ${!data ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>账本数据加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>` : ''}
      <form class="ad-billing-toolbar" data-form="billing-filter" data-base="/ad/admin/ledger">
        <label class="ad-field"><span>开始日期</span><input type="date" name="from" value="${esc(filters.from)}"></label>
        <label class="ad-field"><span>结束日期</span><input type="date" name="to" value="${esc(filters.to)}"></label>
        <label class="ad-field"><span>媒体会员</span><input type="text" name="member" value="${esc(filters.member)}" placeholder="编码 / 名称 / ID" autocomplete="off"></label>
        <label class="ad-field"><span>广告主</span><input type="text" name="advertiser" value="${esc(filters.advertiser)}" placeholder="店铺名称 / ID" autocomplete="off"></label>
        ${filters.settlementId ? `<input type="hidden" name="settlementId" value="${esc(filters.settlementId)}">` : ''}
        <div class="ad-toolbar-actions"><button class="ad-btn ad-btn--primary ad-btn--sm" type="submit">${icon('search')} 筛选</button><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/admin/ledger" data-link>重置</a></div>
      </form>
      ${settlementNotice}
      ${data ? billingTotalsHtml([
        { label: '流水笔数', value: `${fmtInt(totals.count)} 笔` },
        { label: '广告主总扣费', value: formatBillYuan(totals.grossLi) },
        { label: '平台服务费', value: formatBillYuan(totals.platformFeeLi), tone: 'fee' },
        { label: '媒体分成收入', value: formatBillYuan(totals.mediaIncomeLi), tone: 'income' },
      ]) : ''}
      <div class="ad-card ad-table-card ad-ledger-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">BILLING LEDGER</p><h2>账本流水</h2><p class="ad-card-sub">金额单位：元（保留三位小数，精确到厘），按流水生成时间倒序展示</p></div><span class="ad-status-pill ad-status-pill--active"><span class="ad-status-dot"></span>实时入账</span></div>
        ${ledgerTableHtml('admin', rows)}
        ${ledgerPagerHtml('/ad/admin/ledger', { member: filters.member, advertiser: filters.advertiser, settlementId: filters.settlementId, from: filters.from, to: filters.to }, pagination)}
      </div>`;
  }

  function settlementFilterTabsHtml(base, active) {
    const tabs = [{ key: '', label: '全部' }, { key: 'pending', label: '待结算' }, { key: 'settled', label: '已结算' }];
    return `<div class="ad-filter-tabs" role="tablist">${tabs.map((tab) => `<a class="ad-filter-tab${tab.key === active ? ' is-active' : ''}" href="${base}${tab.key ? `?status=${tab.key}` : ''}" data-link role="tab" aria-selected="${tab.key === active}">${esc(tab.label)}</a>`).join('')}</div>`;
  }

  async function renderAdminSettlements() {
    const rawStatus = queryParam('status');
    const active = ['pending', 'settled'].includes(rawStatus) ? rawStatus : '';
    const [res, membersRes] = await Promise.all([
      api(`/api/ad/admin/settlements${active ? `?status=${active}` : ''}`),
      api('/api/ad/admin/members'),
    ]);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data ? res.data : null;
    const settlements = data && Array.isArray(data.settlements) ? data.settlements : [];
    const summary = data && data.summary ? data.summary : {};
    state.adminSettlements = settlements;
    state.billingMembers = membersRes.ok && membersRes.data && Array.isArray(membersRes.data.members)
      ? membersRes.data.members.filter((member) => member.type === 'media') : [];
    const rowsHtml = settlements.length
      ? `<div class="ad-table-wrap"><table class="ad-table ad-ledger-table ad-settlement-table"><thead><tr><th>结算单</th><th>媒体会员</th><th>结算周期</th><th>曝光 / 点击</th><th>广告主扣费</th><th>平台服务费</th><th>净结算额</th><th>状态 / 确认信息</th><th>操作</th></tr></thead><tbody>${settlements.map((item) => {
        const pending = item.status === 'pending';
        return `<tr data-settlement-id="${esc(item.id)}">
          <td><div class="ad-cell-stack"><strong>#${esc(item.id)}</strong><small>生成 ${esc(formatTime(item.createdAt))}</small></div></td>
          <td><div class="ad-cell-stack"><strong>${esc(item.memberName || '—')}</strong><small>${esc(item.memberCode || '')}${item.createdByName ? ` · 操作人 ${esc(item.createdByName)}` : ''}</small></div></td>
          <td><div class="ad-cell-stack"><strong>${esc(formatTime(item.periodStart))}</strong><small>至 ${esc(formatTime(item.periodEnd))}</small></div></td>
          <td><div class="ad-cell-stack"><strong>${fmtInt(item.impressions)} 次曝光</strong><small>${fmtInt(item.clicks)} 次点击</small></div></td>
          <td><span class="ad-money">${formatBillYuan(item.grossLi)}</span></td>
          <td><span class="ad-money ad-money--fee">${formatBillYuan(item.feeLi)}</span></td>
          <td><strong class="ad-money ad-money--income">${formatBillYuan(item.netLi)}</strong></td>
          <td><div class="ad-cell-stack">${settlementStatusPill(item.status)}<small>${pending ? '等待管理员确认核销' : `${esc(formatTime(item.settledAt))}${item.settledByName ? ` · ${esc(item.settledByName)}` : ''}`}</small></div></td>
          <td><div class="ad-table-actions"><a class="ad-btn ad-btn--ghost ad-btn--xs" href="/ad/admin/ledger?settlementId=${esc(item.id)}" data-link>${icon('wallet')} 查看流水</a>${pending ? `<button class="ad-btn ad-btn--success-ghost ad-btn--xs" type="button" data-action="settlement-settle" data-id="${esc(item.id)}">${icon('check')} 确认结算</button>` : ''}</div></td>
        </tr>`;
      }).join('')}</tbody></table></div>`
      : `<div class="ad-table-empty">${icon('receipt')}<p>${active ? '该状态下暂无结算单' : '还没有结算单，点击右上角“生成结算单”开始周期结算'}</p></div>`;
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">SETTLEMENT CENTER</p><h1>结算单</h1><p>按媒体会员与账期汇总未结算的收益流水；生成结算单后对应流水即被锁定归属，确认核销后完成结算。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><button class="ad-btn ad-btn--primary" type="button" data-action="settlement-new"${state.billingMembers.length ? '' : ' disabled'}>${icon('plus')} 生成结算单</button></div>
      </div>
      <div class="ad-stat-grid">
        ${kpiCardHtml('clock', 'amber', '待结算净额', formatBillYuan(summary.pendingNetLi), '已生成待结算单，等待确认核销', true)}
        ${kpiCardHtml('check', 'green', '已结算净额', formatBillYuan(summary.settledNetLi), '已确认完成核销的媒体收益', true)}
        ${kpiCardHtml('receipt', 'indigo', '结算单总数', `${fmtInt(summary.total)} 张`, '按当前筛选状态统计 · 每张结算单可追溯关联流水')}
      </div>
      ${!data ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>结算数据加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>` : ''}
      ${settlementFilterTabsHtml('/ad/admin/settlements', active)}
      <div class="ad-card ad-table-card ad-ledger-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">SETTLEMENT BILLS</p><h2>结算单列表</h2><p class="ad-card-sub">结算净额 = 媒体分成收入；每笔流水只能归属一张有效结算单</p></div><span class="ad-status-pill ad-status-pill--active">${icon('shield')} 核销不可逆</span></div>
        ${rowsHtml}
      </div>
      <div class="ad-alert ad-alert--info">${icon('info')}<span>账期区间为左闭右开，仅归集已产生且尚未绑定结算单的媒体收益流水。确认结算前请通过“查看流水”核对明细；已确认的结算单不可撤销或重复结算。</span></div>`;
  }

  function openSettlementModal() {
    if (!Array.isArray(state.billingMembers) || !state.billingMembers.length) {
      showToast('暂无可用的媒体会员，请刷新后重试', 'error');
      return;
    }
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - 3);
    start.setHours(0, 0, 0, 0);
    const defaultEndRaw = toLocalInput(end.toISOString());
    const host = ensureModalHost();
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal" role="dialog" aria-modal="true" aria-labelledby="settlementModalTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">CREATE SETTLEMENT</p><h2 id="settlementModalTitle">生成周期结算单</h2></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭结算单窗口">${icon('x')}</button>
          </div>
          <form class="ad-form" data-form="settlement-create" data-default-to="${esc(defaultEndRaw)}" novalidate>
            <div class="ad-editor-grid">
              <label class="ad-field ad-field--wide"><span>媒体会员 <em>*</em></span><select name="memberId" required>${state.billingMembers.map((member) => `<option value="${esc(member.id)}">${esc(member.name)}（${esc(member.code)}）· 媒体会员</option>`).join('')}</select><small class="ad-field-hint">仅归集所选媒体会员名下未结算的收益流水</small></label>
              <label class="ad-field"><span>账期开始 <em>*</em></span><input type="datetime-local" name="from" value="${esc(toLocalInput(start.toISOString()))}" required></label>
              <label class="ad-field"><span>账期结束 <em>*</em></span><input type="datetime-local" name="to" value="${esc(defaultEndRaw)}" required max="${esc(defaultEndRaw)}"></label>
            </div>
            <div class="ad-alert ad-alert--info">${icon('info')}<span>期间内满足 <code>开始 ≤ 入账时间 &lt; 结束</code> 且尚未归属结算单的媒体收益流水会被绑定到新结算单，账期结束时间不能晚于当前时间。</span></div>
            ${formErrorHtml()}
            <div class="ad-modal-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="close-modal">取消</button><button class="ad-btn ad-btn--primary" type="submit">${icon('check')} 生成结算单</button></div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
  }

  async function saveSettlementCreate(form) {
    const memberId = Number(form.elements.memberId.value || 0);
    const fromRaw = String(form.elements.from.value || '');
    const toRaw = String(form.elements.to.value || '');
    if (!memberId) return setFormError(form, '请选择需要结算的媒体会员');
    if (!fromRaw || !toRaw) return setFormError(form, '请选择完整的账期开始与结束时间');
    const fromDate = new Date(fromRaw);
    const toDate = new Date(toRaw);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return setFormError(form, '账期时间格式不正确');
    const now = new Date();
    if (fromDate.getTime() >= toDate.getTime()) return setFormError(form, '账期开始时间必须早于结束时间');
    if (toDate.getTime() > now.getTime() + 60 * 1000) return setFormError(form, '账期结束时间不能晚于当前时间');
    // 日期时间输入框只精确到分钟。保留默认结束时间（当前分钟）时，
    // 以实际提交时刻为右开边界，避免同一分钟内产生的流水被 :00 秒截断，
    // 也避免在分钟边界打开弹窗、下一分钟才提交时漏账。手动选择的账期仍按所选时刻精确右开。
    const effectiveTo = toRaw === String(form.dataset.defaultTo || '') ? now : toDate;
    const button = form.querySelector('button[type="submit"]');
    if (button && button.disabled) return;
    if (button) button.disabled = true;
    setFormError(form, '');
    const res = await api('/api/ad/admin/settlements', { method: 'POST', body: { memberId, from: fromDate.toISOString(), to: effectiveTo.toISOString() } });
    if (button) button.disabled = false;
    if (res.status === 401 || res.status === 403) {
      closeModal();
      return sessionLost();
    }
    if (!res.ok) return setFormError(form, (res.data && res.data.message) || '生成结算单失败，请稍后重试');
    const created = res.data && res.data.settlement ? res.data.settlement : {};
    closeModal();
    showToast(`结算单 #${created.id || ''} 已生成，绑定 ${fmtInt(res.data && res.data.ledgerCount)} 条流水`, 'success');
    await renderRoute();
  }

  function openSettleConfirmModal(id) {
    const item = (state.adminSettlements || []).find((entry) => Number(entry.id) === Number(id));
    if (!item) {
      showToast('未找到该结算单，请刷新列表', 'error');
      return;
    }
    if (item.status !== 'pending') {
      showToast('该结算单已结算，无需重复确认', 'info');
      return;
    }
    const host = ensureModalHost();
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal ad-modal--sm" role="dialog" aria-modal="true" aria-labelledby="settleConfirmTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">SETTLE BILL</p><h2 id="settleConfirmTitle">确认结算 · #${esc(item.id)}</h2></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭确认窗口">${icon('x')}</button>
          </div>
          <div class="ad-settlement-brief">
            <div><small>媒体会员</small><strong>${esc(item.memberName || '—')}</strong><span>${esc(item.memberCode || '')}</span></div>
            <div><small>结算周期</small><strong>${esc(formatTime(item.periodStart))}</strong><span>至 ${esc(formatTime(item.periodEnd))}</span></div>
            <div><small>归集流水</small><strong>${fmtInt(item.impressions)} 曝光 · ${fmtInt(item.clicks)} 点击</strong><span>广告主扣费 ${formatBillYuan(item.grossLi)} · 服务费 ${formatBillYuan(item.feeLi)}</span></div>
            <div class="ad-settlement-brief-net"><small>本次净结算额</small><strong>${formatBillYuan(item.netLi)}</strong><span>确认后完成核销，状态变更为“已结算”</span></div>
          </div>
          <div class="ad-alert ad-alert--warn">${icon('info')}<span>确认结算后该结算单不可撤销，也不能再次确认。请先核对关联流水明细。</span></div>
          <form data-form="settlement-settle" data-id="${esc(item.id)}">
            ${formErrorHtml()}
            <div class="ad-modal-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="close-modal">取消</button><button class="ad-btn ad-btn--primary" type="submit">${icon('check')} 确认结算 ${formatBillYuan(item.netLi)}</button></div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
  }

  async function saveSettlementSettle(form) {
    const id = Number(form.dataset.id || 0);
    if (!id) return setFormError(form, '结算单参数无效');
    const button = form.querySelector('button[type="submit"]');
    if (button && button.disabled) return;
    if (button) button.disabled = true;
    setFormError(form, '');
    const res = await api(`/api/ad/admin/settlements/${id}/settle`, { method: 'POST' });
    if (button) button.disabled = false;
    if (res.status === 401 || res.status === 403) {
      closeModal();
      return sessionLost();
    }
    if (!res.ok) return setFormError(form, (res.data && res.data.message) || '确认结算失败，请稍后重试');
    closeModal();
    showToast(`结算单 #${id} 已确认结算`, 'success');
    await renderRoute();
  }

  /* ------------------------- 阶段 4：广告主数据与流水 ------------------------- */

  function rangeTabsHtml(base, active, adId) {
    const tabs = [{ key: '7d', label: '近 7 天' }, { key: '30d', label: '近 30 天' }];
    return `<div class="ad-filter-tabs" role="tablist">${tabs.map((tab) => `<a class="ad-filter-tab${tab.key === active ? ' is-active' : ''}" href="${base}?range=${tab.key}${adId ? `&adId=${encodeURIComponent(adId)}` : ''}" data-link role="tab" aria-selected="${tab.key === active}">${esc(tab.label)}</a>`).join('')}</div>`;
  }

  async function renderAdvertiserStats() {
    const rawRange = queryParam('range');
    const range = ['7d', '30d'].includes(rawRange) ? rawRange : '7d';
    const adId = /^\d+$/.test(queryParam('adId')) ? queryParam('adId') : '';
    const statsUrl = adId ? `/api/ad/advertiser/ads/${adId}/stats?range=${range}` : `/api/ad/advertiser/stats?range=${range}`;
    const [res, adsRes] = await Promise.all([api(statsUrl), api('/api/ad/advertiser/ads?pageSize=100')]);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data && res.data.stats ? res.data : null;
    const stats = data ? data.stats : {};
    const series = data && Array.isArray(data.series) ? data.series : [];
    const topAds = data && Array.isArray(data.topAds) ? data.topAds : [];
    const ads = adsRes.ok && adsRes.data && Array.isArray(adsRes.data.ads) ? adsRes.data.ads : [];
    const selectedAd = adId && data && data.ad ? data.ad : null;
    const budget = Number(stats.budgetLi !== undefined ? stats.budgetLi : stats.totalBudgetLi || 0);
    const spent = Number(stats.spentLi !== undefined ? stats.spentLi : stats.totalSpentLi || 0);
    const budgetPct = budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;
    const head = `<div class="ad-page-head">
        <div><p class="ad-eyebrow">CAMPAIGN ANALYTICS</p><h1>投放数据</h1><p>查看广告的有效曝光、有效点击与真实消耗。所有指标均来自平台计费账本，站内下单不计入广告消耗。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><a class="ad-btn ad-btn--ghost" href="/ad/advertiser/ledger" data-link>${icon('wallet')} 扣费流水</a></div>
      </div>`;
    const toolbar = `<div class="ad-billing-toolbar ad-billing-toolbar--stats">
        <div class="ad-toolbar-block"><span class="ad-toolbar-label">统计周期</span>${rangeTabsHtml('/ad/advertiser/stats', range, adId)}</div>
        <form class="ad-toolbar-inline" data-form="stats-filter" data-base="/ad/advertiser/stats">
          <input type="hidden" name="range" value="${esc(range)}">
          <label class="ad-field"><span>筛选广告</span><select name="adId"><option value="">全部广告</option>${ads.map((ad) => `<option value="${esc(ad.id)}"${String(ad.id) === adId ? ' selected' : ''}>#${esc(ad.id)} · ${esc(ad.title || '未命名广告')}</option>`).join('')}</select></label>
          <button class="ad-btn ad-btn--primary ad-btn--sm" type="submit">${icon('search')} 应用</button>
          ${adId ? `<a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/advertiser/stats?range=${range}" data-link>清除单广告筛选</a>` : ''}
        </form>
      </div>`;
    if (!data) {
      return `${head}${toolbar}<div class="ad-alert ad-alert--error">${icon('error')}<span>投放数据加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>`;
    }
    const scopeNotice = adId
      ? `<div class="ad-alert ad-alert--info">${icon('megaphone')}<span>当前正在查看单条广告 <strong>#${esc(adId)} · ${esc((selectedAd && selectedAd.title) || '未找到该广告')}</strong> 的效果数据。<a class="ad-inline-link" href="/ad/advertiser/stats?range=${range}" data-link>返回全部广告汇总</a></span></div>`
      : '';
    const topRows = topAds.map((ad) => {
      const ctr = Number(ad.impressions) > 0 ? (Number(ad.clicks) / Number(ad.impressions)) * 100 : 0;
      return `<tr>
        <td><div class="ad-cell-stack"><strong>${esc(ad.title || '未命名广告')}</strong><small>广告 ID #${esc(ad.adId)}</small></div></td>
        <td>${adStatusPill(ad.status)}</td>
        <td><strong class="ad-num">${fmtInt(ad.impressions)}</strong></td>
        <td><strong class="ad-num">${fmtInt(ad.clicks)}</strong></td>
        <td><span class="ad-num">${fmtPct(ctr)}</span></td>
        <td><strong class="ad-money">${formatBillYuan(ad.costLi)}</strong></td>
        <td><a class="ad-btn ad-btn--ghost ad-btn--xs" href="/ad/advertiser/stats?range=${range}&adId=${esc(ad.adId)}" data-link>${icon('chart')} 查看趋势</a></td>
      </tr>`;
    }).join('');
    return `${head}${toolbar}${scopeNotice}
      <div class="ad-stat-grid ad-stat-grid--4">
        ${kpiCardHtml('eye', 'violet', '有效曝光', fmtInt(stats.impressions), '广告展示并成功计费的去重曝光')}
        ${kpiCardHtml('pointer', 'amber', '有效点击', fmtInt(stats.clicks), `点击率（CTR）${fmtPct(stats.ctr)}`)}
        ${kpiCardHtml('wallet', 'indigo', '投放消耗', formatBillYuan(stats.costLi), `平均 CPM ${formatYuan(stats.averageCpmLi)} · 平均 CPC ${formatYuan(stats.averageCpcLi)}`, true)}
        ${kpiCardHtml('chart', 'green', '预算使用率', `${budgetPct.toFixed(2)}%`, `已消耗 ${formatBillYuan(spent)} / 总预算 ${formatYuan(budget)}`)}
      </div>
      <div class="ad-analytics-grid">
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">DAILY TREND</p><h2>曝光与点击趋势</h2><p class="ad-card-sub">${range === '30d' ? '近 30 天' : '近 7 天'}每日有效事件量 · 悬停柱条查看当日明细</p></div><span class="ad-status-pill ad-status-pill--active">${icon('chart')} 每日</span></div>
          ${trendChartHtml(series, { keys: ['impressions', 'clicks'], labels: ['有效曝光', '有效点击'], tones: ['indigo', 'amber'], ariaLabel: '每日有效曝光与有效点击趋势' })}
        </section>
        <section class="ad-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">BUDGET HEALTH</p><h2>消耗与预算</h2><p class="ad-card-sub">${adId ? '当前单条广告的预算结构' : '当前账号全部广告的预算汇总'}</p></div></div>
          <div class="ad-budget-block">
            <div class="ad-progress-head"><span>预算使用率</span><strong>${budgetPct.toFixed(2)}%</strong></div>
            <progress class="ad-progress" max="100" value="${budgetPct.toFixed(2)}" aria-label="预算使用率"></progress>
            <p class="ad-muted-text">剩余可用预算 ${formatBillYuan(Math.max(0, budget - spent))} · 当可用余额不足以覆盖下一次计费价格时，广告将自动进入“预算耗尽”。</p>
          </div>
          <div class="ad-finance-list">
            <div class="ad-finance-row"><span>总预算</span><strong>${formatYuan(budget)}</strong></div>
            <div class="ad-finance-row"><span>已消耗</span><strong class="ad-money--fee">${formatBillYuan(spent)}</strong></div>
            <div class="ad-finance-row"><span>剩余预算</span><strong class="ad-money--income">${formatBillYuan(Math.max(0, budget - spent))}</strong></div>
            <div class="ad-finance-row"><span>平均千次曝光成本</span><strong>${formatYuan(stats.averageCpmLi)}</strong></div>
            <div class="ad-finance-row"><span>平均单次点击成本</span><strong>${formatYuan(stats.averageCpcLi)}</strong></div>
          </div>
        </section>
      </div>
      <div class="ad-analytics-grid">
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">SPEND TREND</p><h2>每日投放消耗趋势</h2><p class="ad-card-sub">按扣费入账日汇总的广告主实际消耗（含平台服务费）· 悬停数据点查看当日金额</p></div><span class="ad-status-pill ad-status-pill--active">${icon('wallet')} ${range === '30d' ? '近 30 天' : '近 7 天'}</span></div>
          ${areaChartHtml(series, { keys: ['costLi'], labels: ['投放消耗'], tones: ['indigo'], formats: [formatBillYuan], money: true, ariaLabel: '广告主每日投放消耗趋势图', emptyText: '所选周期内暂无消耗趋势数据' })}
        </section>
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">SPEND SHARE</p><h2>广告计划消耗排行</h2><p class="ad-card-sub">所选周期内消耗最高的 ${Math.max(1, Math.min(topAds.length, 6))} 条计划 · 右侧为占上榜计划合计消耗的比例</p></div></div>
          ${rankBarsHtml(topAds.map((ad, index) => ({
            label: ad.title || `广告 #${ad.adId}`,
            value: ad.costLi,
            tone: ['indigo', 'violet', 'teal', 'amber', 'green', 'sky'][index % 6],
          })), { maxItems: 6, format: formatBillYuan, ariaLabel: '广告计划消耗排行条形图', emptyText: '所选周期内暂无产生消耗的广告计划' })}
        </section>
      </div>
      ${!adId ? `<section class="ad-card ad-table-card ad-ledger-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">TOP CAMPAIGNS</p><h2>广告效果明细</h2><p class="ad-card-sub">按所选周期内的有效曝光降序排列 · 共 ${fmtInt(stats.totalAds)} 条广告，其中投放中 ${fmtInt(stats.activeAds)} 条</p></div></div>
        ${topAds.length ? `<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>广告</th><th>状态</th><th>有效曝光</th><th>有效点击</th><th>点击率</th><th>消耗</th><th>操作</th></tr></thead><tbody>${topRows}</tbody></table></div>` : `<div class="ad-table-empty">${icon('chart')}<p>所选周期内还没有广告产生有效曝光，可先前往“我的广告”创建并上线广告计划。</p></div>`}
      </section>` : ''}`;
  }

  async function renderAdvertiserLedger() {
    const page = Math.max(1, Number.parseInt(queryParam('page'), 10) || 1);
    const filters = { from: queryParam('from').slice(0, 10), to: queryParam('to').slice(0, 10), adId: /^\d+$/.test(queryParam('adId')) ? queryParam('adId') : '' };
    const query = new URLSearchParams({ page: String(page), pageSize: '10' });
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    const [res, adsRes] = await Promise.all([api(`/api/ad/advertiser/ledger?${query.toString()}`), api('/api/ad/advertiser/ads?pageSize=100')]);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data ? res.data : null;
    const rows = data && Array.isArray(data.ledger) ? data.ledger : [];
    const totals = data && data.totals ? data.totals : {};
    const pagination = data && data.pagination ? data.pagination : null;
    const ads = adsRes.ok && adsRes.data && Array.isArray(adsRes.data.ads) ? adsRes.data.ads : [];
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">ADVERTISER LEDGER</p><h1>扣费流水</h1><p>每笔广告消耗都对应一次有效的曝光或点击，并同步记录平台服务费与媒体分成。可按时间与广告筛选对账。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><a class="ad-btn ad-btn--ghost" href="/ad/advertiser/stats" data-link>${icon('chart')} 投放数据</a></div>
      </div>
      ${!data ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>扣费流水加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>` : ''}
      <form class="ad-billing-toolbar" data-form="billing-filter" data-base="/ad/advertiser/ledger">
        <label class="ad-field"><span>开始日期</span><input type="date" name="from" value="${esc(filters.from)}"></label>
        <label class="ad-field"><span>结束日期</span><input type="date" name="to" value="${esc(filters.to)}"></label>
        <label class="ad-field ad-field--grow"><span>广告计划</span><select name="adId"><option value="">全部广告</option>${ads.map((ad) => `<option value="${esc(ad.id)}"${String(ad.id) === filters.adId ? ' selected' : ''}>#${esc(ad.id)} · ${esc(ad.title || '未命名广告')}</option>`).join('')}</select></label>
        <div class="ad-toolbar-actions"><button class="ad-btn ad-btn--primary ad-btn--sm" type="submit">${icon('search')} 筛选</button><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/advertiser/ledger" data-link>重置</a></div>
      </form>
      ${data ? billingTotalsHtml([
        { label: '流水笔数', value: `${fmtInt(totals.count)} 笔` },
        { label: '累计消耗（广告主扣费）', value: formatBillYuan(totals.grossLi) },
        { label: '其中平台服务费', value: formatBillYuan(totals.platformFeeLi), tone: 'fee' },
      ]) : ''}
      <div class="ad-card ad-table-card ad-ledger-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">CHARGE DETAILS</p><h2>消耗明细</h2><p class="ad-card-sub">仅展示已成功扣费的有效事件，按入账时间倒序</p></div><span class="ad-status-pill ad-status-pill--active"><span class="ad-status-dot"></span>账实一致</span></div>
        ${ledgerTableHtml('advertiser', rows)}
        ${ledgerPagerHtml('/ad/advertiser/ledger', filters, pagination)}
      </div>
      <div class="ad-alert ad-alert--info">${icon('info')}<span>计费规则：曝光按 CPM ÷ 1000 四舍五入到厘，点击按 CPC 单次计费。预算不足时不会产生新扣费，重复上报同一事件也不会重复扣款。</span></div>`;
  }

  /* ------------------------- 阶段 4：媒体数据、收益与结算 ------------------------- */

  async function renderPublisherStats() {
    const rawRange = queryParam('range');
    const range = ['7d', '30d'].includes(rawRange) ? rawRange : '7d';
    const slotId = /^\d+$/.test(queryParam('slotId')) ? queryParam('slotId') : '';
    const [res, slotsRes] = await Promise.all([
      api(`/api/ad/publisher/stats?range=${range}${slotId ? `&slotId=${slotId}` : ''}`),
      api('/api/ad/publisher/slots'),
    ]);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data && res.data.stats ? res.data : null;
    const stats = data ? data.stats : {};
    const series = data && Array.isArray(data.series) ? data.series : [];
    const slotRows = data && Array.isArray(data.slots) ? data.slots : [];
    const allSlots = slotsRes.ok && slotsRes.data && Array.isArray(slotsRes.data.slots) ? slotsRes.data.slots : [];
    const selectedSlot = slotId ? allSlots.find((slot) => String(slot.id) === slotId) : null;
    const head = `<div class="ad-page-head">
        <div><p class="ad-eyebrow">PUBLISHER ANALYTICS</p><h1>数据统计</h1><p>了解映刻站点带来的广告请求、填充质量与媒体收益。只有通过校验的有效曝光和有效点击才会进入结算。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><a class="ad-btn ad-btn--ghost" href="/ad/publisher/ledger" data-link>${icon('wallet')} 收益流水</a></div>
      </div>`;
    const toolbar = `<div class="ad-billing-toolbar ad-billing-toolbar--stats">
        <div class="ad-toolbar-block"><span class="ad-toolbar-label">统计周期</span>${rangeTabsHtml('/ad/publisher/stats', range, '')}</div>
        <form class="ad-toolbar-inline" data-form="stats-filter" data-base="/ad/publisher/stats">
          <input type="hidden" name="range" value="${esc(range)}">
          <label class="ad-field"><span>筛选广告位</span><select name="slotId"><option value="">全部广告位</option>${allSlots.map((slot) => `<option value="${esc(slot.id)}"${String(slot.id) === slotId ? ' selected' : ''}>${esc(slot.name)}（${esc(slot.code)}）</option>`).join('')}</select></label>
          <button class="ad-btn ad-btn--primary ad-btn--sm" type="submit">${icon('search')} 应用</button>
          ${slotId ? `<a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/publisher/stats?range=${range}" data-link>清除广告位筛选</a>` : ''}
        </form>
      </div>`;
    if (!data) {
      return `${head}${toolbar}<div class="ad-alert ad-alert--error">${icon('error')}<span>媒体数据加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>`;
    }
    const scopeNotice = slotId
      ? `<div class="ad-alert ad-alert--info">${icon('slots')}<span>当前仅统计广告位 <strong>${esc(selectedSlot ? `${selectedSlot.name}（${selectedSlot.code}）` : `#${slotId}`)}</strong> 的请求与收益。<a class="ad-inline-link" href="/ad/publisher/stats?range=${range}" data-link>查看全部广告位</a></span></div>`
      : '';
    const slotTableRows = slotRows.map((slot) => `<tr>
        <td><div class="ad-cell-stack"><strong>${esc(slot.name || '—')}</strong><small><code>${esc(slot.code || '')}</code> · ${slot.status === 'active' ? '启用中' : '已停用'}</small></div></td>
        <td><strong class="ad-num">${fmtInt(slot.requests)}</strong></td>
        <td><span class="ad-num">${fmtPct(slot.fillRate)}</span></td>
        <td><strong class="ad-num">${fmtInt(slot.impressions)}</strong></td>
        <td><strong class="ad-num">${fmtInt(slot.clicks)}</strong></td>
        <td><strong class="ad-money ad-money--income">${formatBillYuan(slot.incomeLi)}</strong></td>
        <td><a class="ad-btn ad-btn--ghost ad-btn--xs" href="/ad/publisher/stats?range=${range}&slotId=${esc(slot.slotId)}" data-link>${icon('chart')} 查看该位</a></td>
      </tr>`).join('');
    return `${head}${toolbar}${scopeNotice}
      <div class="ad-stat-grid ad-stat-grid--4">
        ${kpiCardHtml('megaphone', 'indigo', '广告请求', fmtInt(stats.requests), `已填充 ${fmtInt(stats.filledRequests)} 次 · 填充率 ${fmtPct(stats.fillRate)}`)}
        ${kpiCardHtml('eye', 'violet', '有效曝光', fmtInt(stats.impressions), `广告主总扣费 ${formatBillYuan(stats.grossLi)}`)}
        ${kpiCardHtml('pointer', 'amber', '有效点击', fmtInt(stats.clicks), `点击率（CTR）${fmtPct(stats.ctr)}`)}
        ${kpiCardHtml('bank', 'green', '媒体收益', formatBillYuan(stats.mediaIncomeLi), `已结算 ${formatBillYuan(stats.settledIncomeLi)} · 未结算 ${formatBillYuan(stats.unsettledIncomeLi)}`, true)}
      </div>
      <div class="ad-analytics-grid">
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">REQUEST FLOW</p><h2>请求与填充趋势</h2><p class="ad-card-sub">${range === '30d' ? '近 30 天' : '近 7 天'}每日广告请求与成功填充次数 · 两条曲线之间的差距反映未填充请求</p></div><span class="ad-status-pill ad-status-pill--active">${icon('chart')} 近 ${range === '30d' ? '30' : '7'} 天</span></div>
          ${areaChartHtml(series, { keys: ['requests', 'filledRequests'], labels: ['广告请求', '成功填充'], tones: ['indigo', 'teal'], ariaLabel: '媒体每日广告请求与成功填充趋势图', emptyText: '所选周期内暂无请求趋势数据' })}
        </section>
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">REVENUE MIX</p><h2>媒体收益构成</h2><p class="ad-card-sub">广告主总扣费在平台服务费、已结算与未结算收益之间的分布</p></div></div>
          ${donutChartHtml([
            { label: '平台服务费', value: stats.platformFeeLi, tone: 'amber' },
            { label: '已结算媒体收益', value: stats.settledIncomeLi, tone: 'green' },
            { label: '未结算媒体收益', value: stats.unsettledIncomeLi, tone: 'violet' },
          ], { format: formatBillYuan, centerLabel: '广告主总扣费', centerValue: formatBillYuan(stats.grossLi), ariaLabel: '媒体收益构成环形图', emptyText: '所选周期内暂无收益构成数据' })}
        </section>
      </div>
      <div class="ad-analytics-grid">
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">TRAFFIC TREND</p><h2>曝光与点击趋势</h2><p class="ad-card-sub">${range === '30d' ? '近 30 天' : '近 7 天'}每日有效事件量 · 悬停柱条查看当日明细</p></div><span class="ad-status-pill ad-status-pill--active">${icon('chart')} 每日</span></div>
          ${trendChartHtml(series, { keys: ['impressions', 'clicks'], labels: ['有效曝光', '有效点击'], tones: ['indigo', 'amber'], ariaLabel: '媒体每日有效曝光与有效点击趋势' })}
        </section>
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">REVENUE TREND</p><h2>每日媒体收益</h2><p class="ad-card-sub">按计费流水归属日汇总的媒体分成收入（元）· 悬停数据点查看当日金额</p></div><span class="ad-status-pill ad-status-pill--active">${icon('bank')} 分成收入</span></div>
          ${areaChartHtml(series, { keys: ['costLi'], labels: ['媒体收益'], tones: ['green'], formats: [formatBillYuan], money: true, ariaLabel: '媒体每日收益面积趋势图', emptyText: '所选周期内暂无收益趋势数据' })}
        </section>
      </div>
      <div class="ad-grid-2 ad-rank-grid">
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">REVENUE CONTRIBUTION</p><h2>广告位收益贡献</h2><p class="ad-card-sub">按所选周期媒体分成收入排序 · 横条相对榜首归一，右侧为占各广告位收益合计的比例</p></div></div>
          ${rankBarsHtml(slotRows.map((slot, index) => ({
            label: slot.name || slot.code || '广告位', value: slot.incomeLi,
            tone: ['green', 'teal', 'indigo', 'violet', 'amber', 'sky'][index % 6],
          })), { maxItems: 8, format: formatBillYuan, ariaLabel: '各广告位媒体收益贡献排行条形图', emptyText: '所选范围内暂无广告位收益数据' })}
        </section>
        <section class="ad-card ad-analytics-card">
          <div class="ad-card-head"><div><p class="ad-eyebrow">TRAFFIC CONTRIBUTION</p><h2>广告位请求贡献</h2><p class="ad-card-sub">按所选周期广告请求次数排序 · 右侧为占各广告位请求合计的比例</p></div></div>
          ${rankBarsHtml(slotRows.map((slot, index) => ({
            label: slot.name || slot.code || '广告位', value: slot.requests,
            tone: ['indigo', 'violet', 'teal', 'amber', 'green', 'sky'][index % 6],
          })), { maxItems: 8, format: fmtInt, tones: ['indigo', 'violet', 'teal', 'amber', 'green', 'sky'], ariaLabel: '各广告位请求量排行条形图', emptyText: '所选范围内暂无广告位请求数据' })}
        </section>
      </div>
      <section class="ad-card ad-table-card ad-ledger-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">SLOT PERFORMANCE</p><h2>广告位表现</h2><p class="ad-card-sub">按广告位拆分请求、填充与有效计费结果 · 平台服务费率 ${fmtBps(stats.feeBps !== undefined ? stats.feeBps : 1000)}</p></div></div>
        ${slotRows.length ? `<div class="ad-table-wrap"><table class="ad-table"><thead><tr><th>广告位</th><th>广告请求</th><th>填充率</th><th>有效曝光</th><th>有效点击</th><th>媒体收益</th><th>操作</th></tr></thead><tbody>${slotTableRows}</tbody></table></div>` : `<div class="ad-table-empty">${icon('slots')}<p>所选范围内暂无广告位统计数据</p></div>`}
      </section>`;
  }

  async function renderPublisherLedger() {
    const page = Math.max(1, Number.parseInt(queryParam('page'), 10) || 1);
    const filters = {
      slotId: /^\d+$/.test(queryParam('slotId')) ? queryParam('slotId') : '',
      settlementId: /^\d+$/.test(queryParam('settlementId')) ? queryParam('settlementId') : '',
      from: queryParam('from').slice(0, 10),
      to: queryParam('to').slice(0, 10),
    };
    const query = new URLSearchParams({ page: String(page), pageSize: '10' });
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    const [res, slotsRes] = await Promise.all([api(`/api/ad/publisher/ledger?${query.toString()}`), api('/api/ad/publisher/slots')]);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data ? res.data : null;
    const rows = data && Array.isArray(data.ledger) ? data.ledger : [];
    const totals = data && data.totals ? data.totals : {};
    const pagination = data && data.pagination ? data.pagination : null;
    const slots = slotsRes.ok && slotsRes.data && Array.isArray(slotsRes.data.slots) ? slotsRes.data.slots : [];
    const settlementNotice = filters.settlementId
      ? `<div class="ad-alert ad-alert--info">${icon('info')}<span>当前仅展示结算单 <strong>#${esc(filters.settlementId)}</strong> 关联的收益流水。<a class="ad-inline-link" href="/ad/publisher/ledger" data-link>清除筛选</a></span></div>`
      : '';
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">PUBLISHER LEDGER</p><h1>收益流水</h1><p>每笔媒体收益都来自一次通过校验的有效曝光或有效点击，与广告主扣费和平台服务费一一对应。已绑定结算单的流水会被锁定归属。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><a class="ad-btn ad-btn--ghost" href="/ad/publisher/settlements" data-link>${icon('receipt')} 结算单</a></div>
      </div>
      ${!data ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>收益流水加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>` : ''}
      <form class="ad-billing-toolbar" data-form="billing-filter" data-base="/ad/publisher/ledger">
        <label class="ad-field"><span>开始日期</span><input type="date" name="from" value="${esc(filters.from)}"></label>
        <label class="ad-field"><span>结束日期</span><input type="date" name="to" value="${esc(filters.to)}"></label>
        <label class="ad-field ad-field--grow"><span>广告位</span><select name="slotId"><option value="">全部广告位</option>${slots.map((slot) => `<option value="${esc(slot.id)}"${String(slot.id) === filters.slotId ? ' selected' : ''}>${esc(slot.name)}（${esc(slot.code)}）</option>`).join('')}</select></label>
        ${filters.settlementId ? `<input type="hidden" name="settlementId" value="${esc(filters.settlementId)}">` : ''}
        <div class="ad-toolbar-actions"><button class="ad-btn ad-btn--primary ad-btn--sm" type="submit">${icon('search')} 筛选</button><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/publisher/ledger" data-link>重置</a></div>
      </form>
      ${settlementNotice}
      ${data ? billingTotalsHtml([
        { label: '流水笔数', value: `${fmtInt(totals.count)} 笔` },
        { label: '广告主总扣费', value: formatBillYuan(totals.grossLi) },
        { label: '平台服务费', value: formatBillYuan(totals.platformFeeLi), tone: 'fee' },
        { label: '媒体分成收入', value: formatBillYuan(totals.mediaIncomeLi), tone: 'income' },
      ]) : ''}
      <div class="ad-card ad-table-card ad-ledger-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">INCOME DETAILS</p><h2>收益明细</h2><p class="ad-card-sub">媒体分成收入 = 广告主扣费 − 平台服务费，按入账时间倒序</p></div><span class="ad-status-pill ad-status-pill--active"><span class="ad-status-dot"></span>实时入账</span></div>
        ${ledgerTableHtml('publisher', rows)}
        ${ledgerPagerHtml('/ad/publisher/ledger', filters, pagination)}
      </div>
      <div class="ad-alert ad-alert--info">${icon('info')}<span>未结算流水可按周期归集生成结算单；结算单确认核销后，对应流水状态变为“已结算”，并可在“结算单”页面查看关联明细。</span></div>`;
  }

  async function renderPublisherSettlements() {
    const rawStatus = queryParam('status');
    const active = ['pending', 'settled'].includes(rawStatus) ? rawStatus : '';
    const res = await api(`/api/ad/publisher/settlements${active ? `?status=${active}` : ''}`);
    if (res.status === 401 || res.status === 403) return sessionLost();
    const data = res.ok && res.data ? res.data : null;
    const settlements = data && Array.isArray(data.settlements) ? data.settlements : [];
    const summary = data && data.summary ? data.summary : {};
    const rowsHtml = settlements.length
      ? `<div class="ad-table-wrap"><table class="ad-table ad-ledger-table ad-settlement-table"><thead><tr><th>结算单</th><th>结算周期</th><th>曝光 / 点击</th><th>广告主扣费</th><th>平台服务费</th><th>净结算额</th><th>状态 / 确认信息</th><th>操作</th></tr></thead><tbody>${settlements.map((item) => {
        const pending = item.status === 'pending';
        return `<tr data-settlement-id="${esc(item.id)}">
          <td><div class="ad-cell-stack"><strong>#${esc(item.id)}</strong><small>生成 ${esc(formatTime(item.createdAt))}</small></div></td>
          <td><div class="ad-cell-stack"><strong>${esc(formatTime(item.periodStart))}</strong><small>至 ${esc(formatTime(item.periodEnd))}</small></div></td>
          <td><div class="ad-cell-stack"><strong>${fmtInt(item.impressions)} 次曝光</strong><small>${fmtInt(item.clicks)} 次点击</small></div></td>
          <td><span class="ad-money">${formatBillYuan(item.grossLi)}</span></td>
          <td><span class="ad-money ad-money--fee">${formatBillYuan(item.feeLi)}</span></td>
          <td><strong class="ad-money ad-money--income">${formatBillYuan(item.netLi)}</strong></td>
          <td><div class="ad-cell-stack">${settlementStatusPill(item.status)}<small>${pending ? '平台管理员确认后完成核销' : `确认于 ${esc(formatTime(item.settledAt))}`}</small></div></td>
          <td><div class="ad-table-actions"><a class="ad-btn ad-btn--ghost ad-btn--xs" href="/ad/publisher/ledger?settlementId=${esc(item.id)}" data-link>${icon('wallet')} 查看关联流水</a></div></td>
        </tr>`;
      }).join('')}</tbody></table></div>`
      : `<div class="ad-table-empty">${icon('receipt')}<p>${active ? '该状态下暂无结算单' : '平台管理员还未生成结算单，待产生媒体收益后可按周期结算'}</p></div>`;
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">PUBLISHER SETTLEMENTS</p><h1>结算单</h1><p>查看映刻作为媒体会员的周期结算单。结算单由平台管理员生成并核销，确认后净结算额会从“待结算”转入“已结算”。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><a class="ad-btn ad-btn--ghost" href="/ad/publisher/ledger" data-link>${icon('wallet')} 收益流水</a></div>
      </div>
      ${!data ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>结算单加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>` : ''}
      <div class="ad-stat-grid">
        ${kpiCardHtml('clock', 'amber', '待结算净额', formatBillYuan(summary.pendingNetLi), '已计入待核销结算单，等待平台确认', true)}
        ${kpiCardHtml('check', 'green', '已结算净额', formatBillYuan(summary.settledNetLi), '平台已确认核销的媒体净收入', true)}
        ${kpiCardHtml('receipt', 'indigo', '当前列表结算单', `${fmtInt(settlements.length)} 张`, '仅展示映刻（dy）名下的结算单')}
      </div>
      ${settlementFilterTabsHtml('/ad/publisher/settlements', active)}
      <div class="ad-card ad-table-card ad-ledger-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">SETTLEMENT BILLS</p><h2>映刻结算单列表</h2><p class="ad-card-sub">净结算额 = 广告主扣费 − 平台服务费；点击“查看关联流水”可逐笔核对</p></div><span class="ad-status-pill ad-status-pill--pending">${icon('clock')} 核销由平台完成</span></div>
        ${rowsHtml}
      </div>
      <div class="ad-alert ad-alert--info">${icon('info')}<span>“待结算”表示结算单已生成并锁定对应流水，仍可点击“查看关联流水”核对明细；“已结算”表示平台已完成核销，金额与流水状态不再变化。</span></div>`;
  }

  async function renderPublisherHome() {
    const me = state.me;
    const pub = me.publisher || {};
    const [dashRes, slotsRes] = await Promise.all([
      api('/api/ad/publisher/dashboard'),
      api('/api/ad/publisher/slots'),
    ]);
    if (dashRes.status === 401 || dashRes.status === 403) return sessionLost();
    const dash = dashRes.ok && dashRes.data ? dashRes.data : null;
    const counts = dash && dash.slots ? dash.slots : {};
    const slots = slotsRes.ok && slotsRes.data && Array.isArray(slotsRes.data.slots) ? slotsRes.data.slots : [];
    state.publisherSlots = slots;
    return `<div class="ad-page-head">
        <div><p class="ad-eyebrow">PUBLISHER WORKSPACE</p><h1>你好，${esc(me.displayName)}</h1><p>欢迎回到广告位提供者工作台。维护映刻站内广告位，向 WX 广告平台请求匹配广告并回传投放数据。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><a class="ad-btn ad-btn--primary" href="/ad/publisher/slots" data-link>${icon('slots')} 管理广告位</a></div>
      </div>
      ${!dash ? `<div class="ad-alert ad-alert--error">${icon('error')}<span>工作台数据加载失败：${esc((dashRes.data && dashRes.data.message) || '请稍后重试')}</span></div>` : ''}
      <div class="ad-hero-panel ad-hero-panel--publisher">
        <div><span class="ad-hero-tag">当前媒体</span><h2>${esc((dash && dash.displayName) || pub.memberName || '映刻')}</h2><p>所属会员：${esc(pub.memberName || '映刻')}（${esc(pub.memberCode || 'dy')}） · 运营身份：${esc(pub.displayName || me.displayName)}</p></div>
        <div class="ad-hero-icon">${icon('megaphone')}</div>
      </div>
      <div class="ad-stat-grid">
        <div class="ad-stat-card"><span class="ad-stat-icon ad-stat-icon--indigo">${icon('slots')}</span><div><small>广告位总数</small><strong>${dash ? Number(counts.total || 0) : '—'}</strong><span>映刻独立维护的广告库存</span></div></div>
        <div class="ad-stat-card"><span class="ad-stat-icon ad-stat-icon--green">${icon('check')}</span><div><small>启用中</small><strong>${dash ? Number(counts.active || 0) : '—'}</strong><span>可参与媒体广告请求</span></div></div>
        <div class="ad-stat-card"><span class="ad-stat-icon ad-stat-icon--amber">${icon('power')}</span><div><small>已停用</small><strong>${dash ? Number(counts.disabled || 0) : '—'}</strong><span>停用后不对外提供展示</span></div></div>
      </div>
      <div class="ad-card">
        <div class="ad-card-head"><div><p class="ad-eyebrow">AD SLOTS</p><h2>我的广告位</h2><p class="ad-card-sub">广告位编码创建后不可修改，可维护名称、描述、推荐尺寸与启停状态</p></div><a class="ad-btn ad-btn--ghost ad-btn--sm" href="/ad/publisher/slots" data-link>全部广告位 ${icon('arrowRight')}</a></div>
        ${slots.length ? `<div class="ad-slot-grid">${slots.slice(0, 6).map((slot) => `<div class="ad-slot-card"><div class="ad-slot-card-head"><code>${esc(slot.code)}</code><span class="ad-status-pill ad-status-pill--${slot.status === 'active' ? 'active' : 'disabled'}">${slot.status === 'active' ? '启用中' : '已停用'}</span></div><h3>${esc(slot.name)}</h3><p>${esc(slot.description || '暂无描述')}</p><small>${icon('slots')} 推荐尺寸：${esc(slot.recommendedSize || '未设置')}</small></div>`).join('')}</div>` : `<div class="ad-empty-state">${icon('slots')}<h3>还没有广告位</h3><p>创建映刻站内第一个广告位，例如视频信息流卡片或首页横幅。</p><a class="ad-btn ad-btn--primary" href="/ad/publisher/slots" data-link>${icon('plus')} 去创建广告位</a></div>`}
      </div>
      <div class="ad-alert ad-alert--info">${icon('info')}<span>阶段 4 已接入计费与结算：映刻请求广告、上报曝光点击数据后，平台会自动完成兴趣匹配、防重计费与四维入账。前往 <a class="ad-inline-link" href="/ad/publisher/stats" data-link>数据统计</a> 或 <a class="ad-inline-link" href="/ad/publisher/ledger" data-link>收益流水</a> 查看经营结果。</span></div>`;
  }

  function slotCardHtml(slot) {
    const active = slot.status === 'active';
    return `<article class="ad-slot-card ad-slot-card--manage">
        <div class="ad-slot-card-head"><code>${esc(slot.code)}</code><span class="ad-status-pill ad-status-pill--${active ? 'active' : 'disabled'}">${active ? '启用中' : '已停用'}</span></div>
        <h3>${esc(slot.name)}</h3>
        <p>${esc(slot.description || '暂无广告位描述')}</p>
        <div class="ad-slot-meta"><span>${icon('slots')} 推荐尺寸：${esc(slot.recommendedSize || '未设置')}</span><span>${icon('clock')} 更新于 ${esc(formatTime(slot.updatedAt))}</span></div>
        <div class="ad-plan-actions">
          <button class="ad-btn ad-btn--ghost ad-btn--xs" type="button" data-action="slot-edit" data-id="${esc(slot.id)}">${icon('edit')} 编辑</button>
          <button class="ad-btn ad-btn--xs ${active ? 'ad-btn--danger-ghost' : 'ad-btn--success-ghost'}" type="button" data-action="slot-toggle" data-id="${esc(slot.id)}">${icon('power')} ${active ? '停用' : '启用'}</button>
        </div>
      </article>`;
  }

  async function renderPublisherSlots() {
    const res = await api('/api/ad/publisher/slots');
    if (res.status === 401 || res.status === 403) return sessionLost();
    const head = `<div class="ad-page-head">
        <div><p class="ad-eyebrow">AD SLOTS</p><h1>广告位管理</h1><p>维护映刻站内可用的广告位。编码全局唯一且创建后不可修改，停用后广告位不再参与投放请求。</p></div>
        <div class="ad-head-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="refresh-page">${icon('refresh')} 刷新</button><button class="ad-btn ad-btn--primary" type="button" data-action="slot-new">${icon('plus')} 新增广告位</button></div>
      </div>`;
    if (!res.ok || !res.data || !Array.isArray(res.data.slots)) {
      return `${head}<div class="ad-alert ad-alert--error">${icon('error')}<span>广告位加载失败：${esc((res.data && res.data.message) || '请稍后重试')}</span></div>`;
    }
    state.publisherSlots = res.data.slots;
    const slots = state.publisherSlots;
    const active = slots.filter((slot) => slot.status === 'active').length;
    return `${head}
      <div class="ad-mini-stats">
        <span class="ad-mini-stat"><i class="ad-mini-dot ad-mini-dot--indigo"></i>广告位总数 <strong>${slots.length}</strong></span>
        <span class="ad-mini-stat"><i class="ad-mini-dot ad-mini-dot--green"></i>启用中 <strong>${active}</strong></span>
        <span class="ad-mini-stat"><i class="ad-mini-dot ad-mini-dot--amber"></i>已停用 <strong>${slots.length - active}</strong></span>
      </div>
      ${slots.length ? `<div class="ad-slot-grid ad-slot-grid--manage">${slots.map(slotCardHtml).join('')}</div>` : `<div class="ad-card ad-empty-state">${icon('slots')}<h3>还没有广告位</h3><p>创建映刻站内第一个广告位，例如视频信息流卡片、首页横幅或发现页卡片。</p><button class="ad-btn ad-btn--primary" type="button" data-action="slot-new">${icon('plus')} 新增第一个广告位</button></div>`}
      <div class="ad-alert ad-alert--info">${icon('info')}<span>推荐编码：<code>video_feed_card</code> 视频信息流卡片、<code>home_banner</code> 首页横幅、<code>discover_feed_card</code> 发现页卡片。编码需以小写字母开头，仅包含小写字母、数字、下划线。</span></div>`;
  }

  function openSlotModal(id) {
    const slot = id ? state.publisherSlots.find((item) => Number(item.id) === Number(id)) : null;
    if (id && !slot) {
      showToast('未找到该广告位，请刷新列表', 'error');
      return;
    }
    const editing = Boolean(slot);
    const host = ensureModalHost();
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal" role="dialog" aria-modal="true" aria-labelledby="slotModalTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">${editing ? 'EDIT AD SLOT' : 'NEW AD SLOT'}</p><h2 id="slotModalTitle">${editing ? `编辑广告位 · ${esc(slot.name)}` : '新增广告位'}</h2></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭广告位窗口">${icon('x')}</button>
          </div>
          <form class="ad-form" data-form="slot-edit" data-id="${editing ? esc(slot.id) : ''}" novalidate>
            <div class="ad-editor-grid">
              <label class="ad-field ad-field--wide"><span>广告位编码 <em>*</em></span><input type="text" name="code" maxlength="40" value="${esc(slot ? slot.code : '')}" placeholder="例如：video_feed_card"${editing ? ' readonly' : ''} autocomplete="off"><small class="ad-field-hint">${editing ? '编码创建后不可修改' : '3~40 位小写字母、数字或下划线，以小写字母开头，创建后不可修改'}</small></label>
              <label class="ad-field ad-field--wide"><span>广告位名称 <em>*</em></span><input type="text" name="name" maxlength="40" value="${esc(slot ? slot.name : '')}" placeholder="例如：视频信息流卡片" autocomplete="off"></label>
              <label class="ad-field ad-field--wide"><span>广告位描述</span><textarea name="description" rows="3" maxlength="200" placeholder="说明广告位所在的页面位置与展示场景">${esc(slot ? slot.description : '')}</textarea></label>
              <label class="ad-field ad-field--wide"><span>推荐尺寸</span><input type="text" name="recommendedSize" maxlength="40" value="${esc(slot ? slot.recommendedSize : '')}" placeholder="例如：16:9 · 720×405" autocomplete="off"></label>
            </div>
            ${formErrorHtml()}
            <div class="ad-modal-actions"><button class="ad-btn ad-btn--ghost" type="button" data-action="close-modal">取消</button><button class="ad-btn ad-btn--primary" type="submit">${icon('check')} ${editing ? '保存修改' : '创建广告位'}</button></div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
  }

  async function saveSlot(form) {
    const id = Number(form.dataset.id || 0);
    const code = String(form.elements.code.value || '').trim();
    const name = String(form.elements.name.value || '').trim();
    const description = String(form.elements.description.value || '').trim();
    const recommendedSize = String(form.elements.recommendedSize.value || '').trim();
    if (!id && !/^[a-z][a-z0-9_]{2,39}$/.test(code)) return setFormError(form, '广告位编码需为 3~40 位小写字母、数字或下划线，且以小写字母开头');
    if (!name) return setFormError(form, '请填写广告位名称');
    const button = form.querySelector('button[type="submit"]');
    if (button && button.disabled) return;
    if (button) button.disabled = true;
    setFormError(form, '');
    const body = id ? { name, description, recommendedSize } : { code, name, description, recommendedSize };
    const res = await api(id ? `/api/ad/publisher/slots/${id}` : '/api/ad/publisher/slots', { method: id ? 'PATCH' : 'POST', body });
    if (button) button.disabled = false;
    if (res.status === 401 || res.status === 403) return sessionLost();
    if (!res.ok) return setFormError(form, (res.data && res.data.message) || '保存广告位失败，请稍后重试');
    closeModal();
    showToast(id ? '广告位已更新' : '广告位创建成功', 'success');
    await renderRoute();
  }

  async function togglePublisherSlot(id, button) {
    const slot = state.publisherSlots.find((item) => Number(item.id) === Number(id));
    if (!slot) {
      showToast('未找到该广告位，请刷新列表', 'error');
      return;
    }
    const nextStatus = slot.status === 'active' ? 'disabled' : 'active';
    if (button) button.disabled = true;
    const res = await api(`/api/ad/publisher/slots/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status: nextStatus } });
    if (button) button.disabled = false;
    if (res.status === 401 || res.status === 403) return sessionLost();
    if (!res.ok) {
      showToast((res.data && res.data.message) || '更新广告位状态失败', 'error');
      return;
    }
    showToast(nextStatus === 'active' ? `广告位「${slot.name}」已启用` : `广告位「${slot.name}」已停用`, 'success');
    await renderRoute();
  }

  function navHtml(role, activePath) {
    const groups = [];
    for (const [path, route] of Object.entries(ROUTES)) {
      if (route.role !== role) continue;
      let group = groups.find((item) => item.name === route.group);
      if (!group) {
        group = { name: route.group, items: [] };
        groups.push(group);
      }
      group.items.push({ path, ...route });
    }
    return groups.map((group) => `<div class="ad-nav-group">
        <p class="ad-nav-title">${esc(group.name)}</p>
        ${group.items.map((item) => `<a class="ad-nav-link${item.path === activePath ? ' is-active' : ''}" href="${item.path}" data-link${item.path === activePath ? ' aria-current="page"' : ''}>${icon(item.icon)}<span>${esc(item.title)}</span>${item.path === activePath ? '<span class="ad-nav-active-dot"></span>' : ''}</a>`).join('')}
      </div>`).join('');
  }

  function roleSwitchHtml(user, currentRole) {
    const roles = Array.isArray(user.roles) ? user.roles : [];
    const otherRoles = roles.filter((role) => role !== currentRole);
    if (otherRoles.length === 0) return '';
    return `<div class="ad-role-switch"><span>切换身份</span>${otherRoles.map((role) => `<a href="${homeForRole(role)}" data-link>${esc(ROLE_LABEL[role] || role)}</a>`).join('')}</div>`;
  }

  function shellHtml(route, contentHtml) {
    const me = state.me;
    let avatarClass;
    let avatarText;
    if (me.kind === 'admin') {
      avatarClass = ROLE_AVATAR_CLASS.admin;
      avatarText = firstChar(me.displayName || '管');
    } else if (me.wechat) {
      avatarClass = me.wechat.avatarClass || 'wx-avatar--green';
      avatarText = firstChar(me.wechat.nickname || me.displayName);
    } else {
      avatarClass = 'wx-avatar--green';
      avatarText = firstChar(me.displayName);
    }
    return `<div class="ad-shell${state.navOpen ? ' is-nav-open' : ''}">
      <aside class="ad-sidebar" id="adSidebar" aria-label="控制台导航">
        <a class="ad-side-brand" href="${homeForRole(route.role)}" data-link><span class="ad-logo-mark">WX</span><span><strong>广告投送</strong><small>AD PLATFORM</small></span></a>
        <div class="ad-role-card">
          <span class="ad-avatar wx-avatar ${esc(avatarClass)}">${esc(avatarText)}</span>
          <div class="ad-role-info"><strong>${esc(me.displayName)}</strong><span>${esc(ROLE_LABEL[route.role])}</span></div>
        </div>
        ${roleSwitchHtml(me, route.role)}
        <nav class="ad-nav" aria-label="功能菜单">${navHtml(route.role, currentPath())}</nav>
        <div class="ad-side-foot"><span class="ad-dot"></span> WX Mock Platform<br><small>独立站点 · 本地演示环境</small></div>
      </aside>
      <div class="ad-main">
        <header class="ad-topbar">
          <button class="ad-menu-btn" type="button" data-action="toggle-menu" aria-label="展开或收起导航" aria-controls="adSidebar" aria-expanded="${state.navOpen}">${icon('menu')}</button>
          <div class="ad-crumb"><span>${esc(route.group)}</span>${icon('chevron')}<strong>${esc(route.title)}</strong></div>
          <div class="ad-topbar-right">
            <a class="ad-top-link" href="/" target="_blank" rel="noopener">开放平台首页 ${icon('external')}</a>
            <span class="ad-top-user">${esc(me.displayName)}</span>
            <button class="ad-btn ad-btn--ghost ad-btn--sm" type="button" data-action="logout"${state.logoutBusy ? ' disabled' : ''}>${icon('logout')} 退出</button>
          </div>
        </header>
        <main class="ad-content" id="adContent" tabindex="-1">${contentHtml}</main>
      </div>
      <button class="ad-overlay" type="button" data-action="toggle-menu" aria-label="关闭导航" tabindex="-1"></button>
    </div>`;
  }

  function sessionLost() {
    state.me = null;
    state.options = null;
    state.optionsLoading = false;
    state.optionsError = '';
    state.loginError = '';
    if (currentPath() !== '/ad/login') history.replaceState(null, '', '/ad/login');
    renderRoute();
    return null;
  }

  async function renderRoute() {
    const seq = ++state.renderSeq;
    const path = currentPath();

    if (path === '/ad/login') {
      if (state.me) {
        history.replaceState(null, '', homeFor(state.me));
        return renderRoute();
      }
      app.innerHTML = loginHtml();
      app.dataset.state = 'login';
      document.title = '登录 · WX 广告投送';
      if (!state.options && !state.optionsLoading && !state.optionsError) loadOptions();
      return;
    }

    if (!state.me) {
      history.replaceState(null, '', '/ad/login');
      return renderRoute();
    }

    if (path === '/ad') {
      history.replaceState(null, '', homeFor(state.me));
      return renderRoute();
    }

    const route = ROUTES[path];
    if (!route || !Array.isArray(state.me.roles) || !state.me.roles.includes(route.role)) {
      history.replaceState(null, '', homeFor(state.me));
      return renderRoute();
    }

    let contentHtml;
    try {
      contentHtml = await route.render(seq);
    } catch (error) {
      console.error('[ad-console] 页面渲染失败:', error);
      contentHtml = pageErrorHtml('页面渲染时发生异常，请重新加载。');
    }
    if (seq !== state.renderSeq || contentHtml === null || contentHtml === undefined) return;

    app.innerHTML = shellHtml(route, contentHtml);
    app.dataset.state = 'shell';
    document.title = `${route.title} · WX 广告投送`;
    window.scrollTo(0, 0);
  }

  function navigate(path) {
    if (state.navOpen) setNavOpen(false);
    let target;
    try {
      target = new URL(path, window.location.origin);
    } catch (error) {
      return;
    }
    if (target.pathname === window.location.pathname && target.search === window.location.search) {
      renderRoute();
      return;
    }
    history.pushState(null, '', path);
    renderRoute();
  }

  function setNavOpen(open) {
    state.navOpen = Boolean(open);
    const shell = document.querySelector('.ad-shell');
    if (shell) shell.classList.toggle('is-nav-open', state.navOpen);
    const menuBtn = document.querySelector('.ad-menu-btn');
    if (menuBtn) menuBtn.setAttribute('aria-expanded', String(state.navOpen));
  }

  // ---------------------------------------------------------------------
  // Member actions and modal
  // ---------------------------------------------------------------------
  function closeModal() {
    const host = document.getElementById('adModalHost');
    if (host) host.innerHTML = '';
    document.body.classList.remove('ad-modal-open');
  }

  function openMemberModal(id) {
    const member = state.members.find((item) => Number(item.id) === Number(id));
    if (!member) {
      showToast('未找到该会员，请刷新列表', 'error');
      return;
    }
    const meta = memberTypeMeta(member.type);
    let host = document.getElementById('adModalHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'adModalHost';
      document.body.appendChild(host);
    }
    host.innerHTML = `<div class="ad-modal-backdrop" data-action="close-modal">
        <div class="ad-modal" role="dialog" aria-modal="true" aria-labelledby="memberModalTitle">
          <div class="ad-modal-head">
            <div><p class="ad-eyebrow">EDIT MEMBER</p><h2 id="memberModalTitle">编辑会员 · ${esc(member.name)}</h2></div>
            <button type="button" class="ad-icon-btn" data-action="close-modal" aria-label="关闭编辑窗口">${icon('x')}</button>
          </div>
          <form class="ad-form" data-form="member-edit" data-id="${esc(member.id)}" novalidate>
            <div class="ad-readonly-grid">
              <div><small>会员编码</small><code>${esc(member.code)}</code></div>
              <div><small>会员类型</small><span class="ad-type-badge ad-type-badge--${esc(member.type)}">${icon(meta.icon)} ${meta.label}</span></div>
              <div><small>接入 Key（只读）</small><code>${esc(member.key)}</code></div>
            </div>
            <label class="ad-field"><span>会员名称 <em>必填</em></span><input id="editMemberName" name="name" type="text" maxlength="40" value="${esc(member.name)}" autocomplete="off" required></label>
            <label class="ad-field"><span>联系人</span><input id="editMemberContact" name="contactName" type="text" maxlength="40" value="${esc(member.contactName || '')}" placeholder="例如：平台运营负责人" autocomplete="off"></label>
            <fieldset class="ad-fieldset">
              <legend>会员状态</legend>
              <div class="ad-radio-row">
                <label class="ad-radio"><input type="radio" name="status" value="active"${member.status === 'active' ? ' checked' : ''}><span><strong>启用中</strong><small>允许会员正常调用已授权接口</small></span></label>
                <label class="ad-radio"><input type="radio" name="status" value="disabled"${member.status === 'disabled' ? ' checked' : ''}><span><strong>已禁用</strong><small>立即拒绝该会员的所有会员接口调用</small></span></label>
              </div>
            </fieldset>
            <p class="ad-form-error" id="memberModalError" role="alert" hidden></p>
            <div class="ad-modal-actions">
              <button type="button" class="ad-btn ad-btn--ghost" data-action="close-modal">取消</button>
              <button type="submit" class="ad-btn ad-btn--primary">${icon('check')} 保存修改</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('ad-modal-open');
    const input = document.getElementById('editMemberName');
    if (input) {
      input.focus();
      input.select();
    }
  }

  async function saveMember(form) {
    const errorEl = document.getElementById('memberModalError');
    const submit = form.querySelector('button[type="submit"]');
    const fail = (message) => {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    };
    if (submit && submit.disabled) return;
    const id = Number(form.dataset.id);
    const name = String(form.elements.name.value || '').trim();
    const contactName = String(form.elements.contactName.value || '').trim();
    const status = form.elements.status.value;
    if (!name) return fail('请填写会员名称');
    if (name.length > 40) return fail('会员名称不能超过 40 个字符');
    if (contactName.length > 40) return fail('联系人不能超过 40 个字符');
    if (status !== 'active' && status !== 'disabled') return fail('请选择有效的会员状态');
    const originalHtml = submit ? submit.innerHTML : '';
    if (submit) {
      submit.disabled = true;
      submit.textContent = '保存中…';
    }
    if (errorEl) errorEl.hidden = true;
    const res = await api(`/api/ad/admin/members/${id}`, { method: 'PATCH', body: { name, contactName, status } });
    if (res.status === 401 || res.status === 403) {
      closeModal();
      sessionLost();
      return;
    }
    if (!res.ok) {
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = originalHtml;
      }
      fail((res.data && res.data.message) || '保存失败，请稍后重试');
      return;
    }
    const updated = res.data.member;
    const index = state.members.findIndex((item) => Number(item.id) === id);
    if (index >= 0) state.members[index] = updated;
    closeModal();
    showToast(`会员「${updated.name}」已更新`, 'success');
    renderRoute();
  }

  async function toggleMember(id, button) {
    if (state.memberBusy !== null) return;
    const member = state.members.find((item) => Number(item.id) === Number(id));
    if (!member) return;
    const nextStatus = member.status === 'active' ? 'disabled' : 'active';
    state.memberBusy = Number(id);
    if (button) {
      button.disabled = true;
      button.textContent = '处理中…';
    }
    const res = await api(`/api/ad/admin/members/${id}`, { method: 'PATCH', body: { status: nextStatus } });
    state.memberBusy = null;
    if (res.status === 401 || res.status === 403) {
      sessionLost();
      return;
    }
    if (!res.ok) {
      showToast((res.data && res.data.message) || '操作失败，请稍后重试', 'error');
      renderRoute();
      return;
    }
    const updated = res.data.member;
    const index = state.members.findIndex((item) => Number(item.id) === Number(id));
    if (index >= 0) state.members[index] = updated;
    showToast(updated.status === 'active' ? `已启用会员「${updated.name}」` : `已禁用会员「${updated.name}」，其会员接口调用将被拒绝`, 'success');
    renderRoute();
  }

  async function doLogout() {
    if (state.logoutBusy) return;
    state.logoutBusy = true;
    await api('/api/ad/auth/logout', { method: 'POST' });
    state.logoutBusy = false;
    sessionLost();
    clearToasts();
    showToast('已安全退出控制台', 'info');
  }

  // ---------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------
  document.addEventListener('click', async (event) => {
    const link = event.target.closest('a[data-link]');
    if (link) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      const href = link.getAttribute('href');
      if (href) navigate(href);
      return;
    }
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    if (actionEl.classList.contains('ad-modal-backdrop') && event.target !== actionEl) return;
    const action = actionEl.dataset.action;

    if (action === 'switch-login-tab') {
      if (state.loginBusy) return;
      const tab = actionEl.dataset.tab;
      if (tab !== 'admin' && tab !== 'wechat') return;
      state.loginTab = tab;
      state.loginError = '';
      renderLoginCard();
      return;
    }
    if (action === 'demo-admin-login') {
      if (state.loginBusy) return;
      state.loginUsername = 'admin';
      await doLogin({ mode: 'admin', username: 'admin', password: 'admin123456' });
      return;
    }
    if (action === 'wx-login') {
      if (state.loginBusy || actionEl.disabled) return;
      await doLogin({ mode: 'wechat', wxUserId: Number(actionEl.dataset.id) });
      return;
    }
    if (action === 'retry-login-options') {
      if (state.optionsLoading) return;
      state.options = null;
      state.optionsError = '';
      loadOptions();
      return;
    }
    if (action === 'logout') {
      await doLogout();
      return;
    }
    if (action === 'toggle-menu') {
      setNavOpen(!state.navOpen);
      return;
    }
    if (action === 'close-modal') {
      closeModal();
      return;
    }
    if (action === 'edit-member') {
      openMemberModal(actionEl.dataset.id);
      return;
    }
    if (action === 'toggle-member') {
      await toggleMember(actionEl.dataset.id, actionEl);
      return;
    }
    if (action === 'select-interest') {
      const adUid = actionEl.dataset.adUid;
      if (!adUid || adUid === state.interestAdUid) return;
      state.interestAdUid = adUid;
      await renderRoute();
      return;
    }
    if (action === 'clear-interest-search') {
      state.interestQuery = '';
      state.interestAdUid = null;
      await renderRoute();
      return;
    }
    if (action === 'new-interest-tag') {
      openInterestAdjustModal(null);
      return;
    }
    if (action === 'edit-interest-tag') {
      openInterestAdjustModal(actionEl.dataset.tag || '');
      return;
    }
    if (action === 'remove-interest-tag') {
      openInterestRemoveModal(actionEl.dataset.tag || '');
      return;
    }
    if (action === 'reset-interests') {
      openInterestResetModal();
      return;
    }
    if (action === 'ad-detail') {
      await openAdDetailModal(actionEl.dataset.id, actionEl.dataset.scope || 'advertiser');
      return;
    }
    if (action === 'ad-submit' || action === 'ad-pause' || action === 'ad-resume' || action === 'ad-delete') {
      await handleAdAction(action, actionEl.dataset.id, actionEl);
      return;
    }
    if (action === 'ad-review') {
      openAdReviewModal(actionEl.dataset.id, actionEl.dataset.verdict || '');
      return;
    }
    if (action === 'ad-use-product-image') {
      const form = actionEl.closest('form');
      if (!form) return;
      const select = form.elements.productId;
      const option = select && select.options[select.selectedIndex];
      if (!option) return;
      form.elements.imageUrl.value = option.dataset.image || '';
      renderAdEditorPreview(form);
      const hint = document.getElementById('adUploadHint');
      if (hint) hint.textContent = '已恢复为当前商品主图；支持 PNG / JPG / WebP，≤ 2MB';
      showToast('已使用商品主图', 'success');
      return;
    }
    if (action === 'slot-new') {
      openSlotModal(null);
      return;
    }
    if (action === 'slot-edit') {
      openSlotModal(actionEl.dataset.id);
      return;
    }
    if (action === 'slot-toggle') {
      await togglePublisherSlot(actionEl.dataset.id, actionEl);
      return;
    }
    if (action === 'settlement-new') {
      openSettlementModal();
      return;
    }
    if (action === 'settlement-settle') {
      openSettleConfirmModal(actionEl.dataset.id);
      return;
    }
    if (action === 'refresh-members' || action === 'refresh-page') {
      renderRoute();
    }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    if (form.dataset.form === 'admin-login') {
      await handleAdminSubmit(form);
      return;
    }
    if (form.dataset.form === 'member-edit') {
      await saveMember(form);
      return;
    }
    if (form.dataset.form === 'interest-search') {
      state.interestQuery = String(form.elements.q.value || '').trim();
      state.interestAdUid = null;
      await renderRoute();
      return;
    }
    if (form.dataset.form === 'interest-adjust') {
      await saveInterestAdjust(form);
      return;
    }
    if (form.dataset.form === 'interest-remove') {
      await saveInterestRemove(form);
      return;
    }
    if (form.dataset.form === 'interest-reset') {
      await saveInterestReset(form);
      return;
    }
    if (form.dataset.form === 'ad-editor') {
      await saveAdEditor(form, event.submitter || null);
      return;
    }
    if (form.dataset.form === 'ad-review') {
      await saveAdReview(form);
      return;
    }
    if (form.dataset.form === 'slot-edit') {
      await saveSlot(form);
      return;
    }
    if (form.dataset.form === 'settlement-create') {
      await saveSettlementCreate(form);
      return;
    }
    if (form.dataset.form === 'settlement-settle') {
      await saveSettlementSettle(form);
      return;
    }
    if (form.dataset.form === 'billing-filter') {
      const params = new URLSearchParams();
      const data = new FormData(form);
      for (const [key, value] of data.entries()) {
        const text = String(value || '').trim();
        if (text) params.set(key, text);
      }
      params.set('page', '1');
      params.set('pageSize', '10');
      const base = form.dataset.base || currentPath();
      navigate(`${base}?${params.toString()}`);
      return;
    }
    if (form.dataset.form === 'stats-filter') {
      const params = new URLSearchParams();
      const data = new FormData(form);
      for (const [key, value] of data.entries()) {
        const text = String(value || '').trim();
        if (text) params.set(key, text);
      }
      const base = form.dataset.base || currentPath();
      navigate(params.toString() ? `${base}?${params.toString()}` : base);
    }
  });

  document.addEventListener('change', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.matches('input[data-role="ad-image-file"]')) {
      await handleAdImageFile(target);
      return;
    }
    if (target.matches('form[data-form="ad-editor"] select[name="productId"]')) {
      const form = target.closest('form');
      if (!form) return;
      const option = target.options[target.selectedIndex];
      const hidden = form.elements.imageUrl;
      if (option && hidden && !hidden.value.startsWith('/uploads/ads/')) {
        hidden.value = option.dataset.image || '';
      }
      renderAdEditorPreview(form);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (document.getElementById('adModalHost')) {
        closeModal();
      } else if (state.navOpen) {
        setNavOpen(false);
      }
    }
  });

  window.addEventListener('popstate', () => {
    state.navOpen = false;
    renderRoute();
  });

  async function init() {
    const res = await api('/api/ad/auth/me');
    if (res.ok && res.data && res.data.user) {
      state.me = res.data.user;
    } else {
      state.me = null;
    }
    if (state.me && currentPath() === '/ad/login') {
      history.replaceState(null, '', homeFor(state.me));
    }
    await renderRoute();
  }

  init();
})();
