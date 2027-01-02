(function () {
  'use strict';

  // ------------------------------------------------------------------------
  // Constants
  // ------------------------------------------------------------------------
  const PAGE_SIZE = 8;
  const PHONE_RE = /^1[3-9]\d{9}$/;
  const WECHAT_PENDING_KEY = 'chengtao_wechat_pending_cart';
  const WECHAT_RETURN_PATHS = new Set(['/', '/cart', '/orders', '/merchant']);
  const PRESET_PRODUCT_IMAGES = [
    ['headphones', '耳机', '/images/products/headphones.jpg'],
    ['speaker', '音箱', '/images/products/speaker.jpg'],
    ['keyboard', '键盘', '/images/products/keyboard.jpg'],
    ['sneakers', '运动鞋', '/images/products/sneakers.jpg'],
    ['bottle', '水壶', '/images/products/bottle.jpg'],
    ['yoga', '瑜伽垫', '/images/products/yoga.jpg'],
    ['hoodie', '卫衣', '/images/products/hoodie.jpg'],
    ['tote', '托特包', '/images/products/tote.jpg'],
    ['cleanser', '洁面', '/images/products/cleanser.jpg'],
    ['lipstick', '口红', '/images/products/lipstick.jpg'],
    ['perfume', '香水', '/images/products/perfume.jpg'],
    ['nuts', '坚果', '/images/products/nuts.jpg'],
    ['coffee', '咖啡', '/images/products/coffee.jpg'],
    ['orange', '鲜橙', '/images/products/orange.jpg'],
    ['lamp', '台灯', '/images/products/lamp.jpg'],
    ['mug', '马克杯', '/images/products/mug.jpg'],
  ];

  const SORT_OPTIONS = [
    { value: 'default', label: '综合推荐' },
    { value: 'sales', label: '销量优先' },
    { value: 'price_asc', label: '价格从低到高' },
    { value: 'price_desc', label: '价格从高到低' },
    { value: 'rating', label: '好评优先' },
  ];

  const CATEGORY_THEME = {
    digital: { bg: '#e9f1ff', color: '#3473df', icon: 'monitor' },
    fashion: { bg: '#fff0e5', color: '#d86c32', icon: 'shirt' },
    beauty: { bg: '#ffe9f2', color: '#cf4b86', icon: 'sparkles' },
    food: { bg: '#edf6e7', color: '#4b9450', icon: 'apple' },
    home: { bg: '#fff4dd', color: '#bc8020', icon: 'home' },
    sport: { bg: '#e5f6f2', color: '#248a82', icon: 'dumbbell' },
  };

  const ICONS = {
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    logout:
      '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5"/><path d="M15 8l4 4-4 4"/><path d="M19 12H9"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.3-3.3"/>',
    cart:
      '<path d="M3 4h2.2l2.3 10.1a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 1.9-1.4L20.8 8H6.2"/><circle cx="9.8" cy="20" r="1.3"/><circle cx="17.2" cy="20" r="1.3"/>',
    receipt:
      '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    monitor:
      '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    shirt:
      '<path d="M8 4 3.5 6.5 6 11l2-1v10h8V10l2 1 2.5-4.5L16 4a4 4 0 0 1-8 0Z"/>',
    sparkles:
      '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>',
    apple:
      '<path d="M12 8c-1.5-2-4-3-7-2 0 6 2.5 10 7 10s7-4 7-10c-3-1-5.5 0-7 2Z"/><path d="M12 8c0-3 1.5-5 4-6"/>',
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/>',
    dumbbell: '<path d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12"/>',
    grid:
      '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
    chevronRight: '<path d="m9 5 7 7-7 7"/>',
    chevronLeft: '<path d="m15 5-7 7 7 7"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    truck:
      '<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    shield:
      '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
    refresh:
      '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>',
    flame:
      '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 1.5.8 2.5 2 3 0-3 .5-5.8 1-8.5Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    trash:
      '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    lock:
      '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    eye:
      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff:
      '<path d="m3 3 18 18"/><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.2 6.2C3.6 7.9 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    package:
      '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    heart:
      '<path d="M20.8 5.8a5.2 5.2 0 0 0-7.4 0L12 7.2l-1.4-1.4a5.2 5.2 0 0 0-7.4 7.4L12 22l8.8-8.8a5.2 5.2 0 0 0 0-7.4Z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.2"/>',
    error:
      '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.2"/>',
    leaf:
      '<path d="M5 19C5 10 11 5 20 5c0 9-5 15-14 14Z"/><path d="M5 19c3-5 7-8 11-10"/>',
    wechat:
      '<path fill="currentColor" stroke="none" d="M9.4 4.2C5.5 4.2 2.3 6.9 2.3 10.2c0 1.9 1.1 3.6 2.8 4.7l-.7 2.2 2.5-1.3c.8.2 1.6.4 2.5.4h.5a5.4 5.4 0 0 1-.2-1.4c0-3.2 3-5.7 6.8-5.7h.7c-.7-2.7-3.6-4.9-7.8-4.9Z"/><circle cx="6.8" cy="9" r="0.9" fill="#fff" stroke="none"/><circle cx="11.6" cy="9" r="0.9" fill="#fff" stroke="none"/><path fill="currentColor" stroke="none" d="M22 14.5c0-2.8-2.7-5-6.1-5s-6.1 2.2-6.1 5 2.7 5 6.1 5c.8 0 1.5-.1 2.2-.3l2.1 1.1-.6-1.9c1.5-.9 2.4-2.3 2.4-3.9Z"/><circle cx="13.9" cy="13.7" r="0.8" fill="#fff" stroke="none"/><circle cx="18" cy="13.7" r="0.8" fill="#fff" stroke="none"/>',
    qrCode:
      '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2M14 19h2M19 19h2v2h-2z"/>',
    phone:
      '<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10 5.5h4M11 18.5h2"/>',
    scan:
      '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    store:
      '<path d="M4 10v10h16V10"/><path d="M3 10l2-6h14l2 6"/><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M10 20v-5h4v5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
    image:
      '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/>',
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const modalRoot = $('#modalRoot');
  const modalShell = $('#modalShell');
  const modalContent = $('#modalContent');

  // ------------------------------------------------------------------------
  // State
  // ------------------------------------------------------------------------
  const state = {
    user: null,
    cartCount: 0,
    categories: [],
    route: normalizePath(window.location.pathname),
    q: '',
    category: '',
    sort: 'default',
    minPrice: '',
    maxPrice: '',
    page: 1,
    products: [],
    total: 0,
    totalPages: 1,
    productsRequestId: 0,
    cart: null,
    cartStatus: 'idle',
    cartError: '',
    cartRequestId: 0,
    orders: null,
    ordersStatus: 'idle',
    ordersError: '',
    ordersRequestId: 0,
    modalReturnFocus: null,
    authBusy: false,
    authRedirect: null,
    detail: null,
    detailRequestId: 0,
    addBusy: false,
    cartBusy: false,
    logoutBusy: false,
    checkoutBusy: false,
    lastOrderNo: null,
    cartDirty: false,
    cartMotionFrom: null,
    pendingCart: null,
    wechatRedirecting: false,
    merchant: undefined,
    merchantStatus: 'idle',
    merchantError: '',
    merchantRequestId: 0,
    merchantTab: 'products',
    merchantProducts: [],
    merchantOrders: [],
    merchantBusy: false,
    productEditing: null,
    productImageUrl: '',
    productUploading: false,
    productSaving: false,
  };

  // ------------------------------------------------------------------------
  // Small helpers
  // ------------------------------------------------------------------------
  function normalizePath(pathname) {
    return pathname === '/cart' || pathname === '/orders' || pathname === '/merchant'
      ? pathname
      : '/';
  }

  function icon(name, extraClass = '') {
    return `<svg class="icon ${extraClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeColor(value) {
    return /^#[0-9a-fA-F]{3,8}$/.test(String(value || '')) ? value : '#ff5a1f';
  }

  function badgeTone(text) {
    let hash = 0;
    for (const char of String(text || '')) {
      hash = (hash * 31 + char.codePointAt(0)) % 997;
    }
    return hash % 5;
  }

  function splitMoney(cents) {
    const n = Math.max(0, Math.round(Number(cents) || 0));
    return {
      int: Math.floor(n / 100).toLocaleString('en-US'),
      dec: String(n % 100).padStart(2, '0'),
    };
  }

  function priceHtml(cents, extraClass = '') {
    const m = splitMoney(cents);
    return `<span class="price ${extraClass}"><span class="price-symbol">¥</span><span class="price-int">${m.int}</span><span class="price-dec">.${m.dec}</span></span>`;
  }

  function yuan(cents) {
    const m = splitMoney(cents);
    return `¥${m.int}.${m.dec}`;
  }

  function plainYuan(cents) {
    const m = splitMoney(cents);
    return `${m.int}.${m.dec}`;
  }

  // FeelCurve · 数字滚动（animated-number）：金额变化时 420ms 从旧值补间到新值。
  function cubicBezierProgress(x1, y1, x2, y2, x) {
    const curve = (t, p1, p2) =>
      3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
    const targetX = Math.max(0, Math.min(1, x));
    let t = targetX;
    for (let i = 0; i < 6; i += 1) {
      const distance = curve(t, x1, x2) - targetX;
      if (Math.abs(distance) < 1e-6) break;
      const slope =
        3 * (1 - t) * (1 - t) * x1 +
        6 * (1 - t) * t * (x2 - x1) +
        3 * t * t * (1 - x2);
      if (Math.abs(slope) < 1e-6) break;
      t = Math.max(0, Math.min(1, t - distance / slope));
    }
    return curve(t, y1, y2);
  }

  function formatAnimatedMoney(cents, mode) {
    const m = splitMoney(cents);
    return mode === 'plain' ? `${m.int}.${m.dec}` : `¥${m.int}.${m.dec}`;
  }

  function moneyMotionAttrs(mode, fromCents, toCents) {
    if (fromCents === undefined || fromCents === null) return '';
    const from = Math.max(0, Math.round(Number(fromCents) || 0));
    const to = Math.max(0, Math.round(Number(toCents) || 0));
    if (from === to) return '';
    return ` data-money-from="${from}" data-money-to="${to}" data-money-mode="${mode}"`;
  }

  function animateCartMoney(root) {
    const motion = state.cartMotionFrom;
    state.cartMotionFrom = null;
    if (!motion || !root) return;
    const nodes = Array.from(
      root.querySelectorAll('[data-money-from][data-money-to]'),
    );
    if (!nodes.length) return;
    const items = nodes
      .map((node) => ({
        node,
        min: Number(node.dataset.moneyFrom) || 0,
        max: Number(node.dataset.moneyTo) || 0,
        mode: node.dataset.moneyMode === 'plain' ? 'plain' : 'yuan',
        start: null,
        done: false,
      }))
      .filter((item) => item.min !== item.max);
    if (!items.length) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const item of items) {
      item.node.textContent = formatAnimatedMoney(item.min, item.mode);
    }
    const duration = 420;
    const frame = (now) => {
      let active = false;
      for (const item of items) {
        if (item.done) continue;
        if (!item.node.isConnected) {
          item.done = true;
          continue;
        }
        if (item.start === null) item.start = now;
        const progress = Math.min(1, (now - item.start) / duration);
        const eased = cubicBezierProgress(0.2, 0.8, 0.2, 1, progress);
        const value =
          progress >= 1
            ? item.max
            : Math.round(item.min + (item.max - item.min) * eased);
        item.node.textContent = formatAnimatedMoney(value, item.mode);
        if (progress >= 1) {
          item.done = true;
        } else {
          active = true;
        }
      }
      if (active) window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
  }

  function compactNumber(value) {
    const n = Number(value) || 0;
    if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
    return n.toLocaleString('zh-CN');
  }

  function formatDateTime(value) {
    if (!value) return '';
    const text = String(value).trim();
    const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(text);
    const date = new Date(
      hasZone ? text : `${text.replace(' ', 'T')}Z`,
    );
    if (Number.isNaN(date.getTime())) return text;
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function prefersReducedMotion() {
    return (
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function scrollToTop() {
    const html = document.documentElement;
    const previous = html.style.scrollBehavior;
    html.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
    html.style.scrollBehavior = previous;
  }

  function scrollToProducts() {
    const section = $('#productsSection');
    if (!section) return;
    const header = $('.site-header');
    const offset = (header ? header.offsetHeight : 118) + 16;
    const top = Math.max(
      0,
      section.getBoundingClientRect().top + window.scrollY - offset,
    );
    window.scrollTo({
      top,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  async function api(path, options = {}) {
    const method = options.method || 'GET';
    const init = {
      method,
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    };
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    let response;
    try {
      response = await fetch(path, init);
    } catch {
      return {
        ok: false,
        status: 0,
        data: { error: '无法连接服务器，请确认服务已启动后重试。' },
      };
    }
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: '服务器返回了无法解析的数据。' };
      }
    }
    return { ok: response.ok, status: response.status, data };
  }

  function showToast(message, type = 'info') {
    const root = $('#toastRoot');
    if (!root) return;
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const iconName =
      type === 'success' ? 'check' : type === 'error' ? 'error' : 'info';
    toast.innerHTML = `${icon(iconName)}<span>${escapeHtml(message)}</span>`;
    root.appendChild(toast);
    while (root.children.length > 4) root.firstElementChild.remove();
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 260);
    }, 3000);
  }

  function handleUnexpectedError(error) {
    console.error(error);
    showToast('操作失败，请稍后重试。', 'error');
  }

  // ------------------------------------------------------------------------
  // Header
  // ------------------------------------------------------------------------
  function updateHeaderUser() {
    const area = $('#userArea');
    if (!area) return;
    if (!state.user) {
      area.innerHTML = `<button class="login-entry" type="button" data-action="open-login" aria-label="微信登录">
        <span class="avatar">${icon('user')}</span>
        <span class="login-copy"><small>欢迎来到橙淘</small><strong>微信登录</strong></span>
      </button>`;
      return;
    }
    const displayName = String(
      state.user.displayName || state.user.username || '用户',
    );
    const isWechat = state.user.loginProvider === 'wechat';
    const initial = Array.from(displayName.trim())[0] || '淘';
    const title = isWechat
      ? `已通过模拟微信登录：${escapeHtml(displayName)}`
      : `已登录：${escapeHtml(displayName)}`;
    area.innerHTML = `<div class="user-chip ${isWechat ? 'is-wechat' : ''}" title="${title}">
      <span class="avatar" style="background:${safeColor(state.user.avatarColor)}">${escapeHtml(initial.toUpperCase())}</span>
      ${isWechat ? `<span class="provider-tag" aria-label="模拟微信登录">${icon('wechat')}<span>微信</span></span>` : ''}
      <span class="user-name">${escapeHtml(displayName)}</span>
      <button class="logout-btn" type="button" data-action="logout" aria-label="退出登录" title="退出登录">${icon('logout')}</button>
    </div>`;
  }

  function updateCartBadge() {
    const badge = $('#cartBadge');
    if (!badge) return;
    const count = state.cart
      ? Number(state.cart.summary.totalQuantity) || 0
      : Number(state.cartCount) || 0;
    if (count > 0) {
      badge.hidden = false;
      badge.textContent = count > 99 ? '99+' : String(count);
    } else {
      badge.hidden = true;
      badge.textContent = '0';
    }
  }

  function categoryTheme(category) {
    return (
      CATEGORY_THEME[category?.slug] || {
        bg: '#fff0e8',
        color: '#d9410f',
        icon: 'package',
      }
    );
  }

  function renderCategoryNav() {
    const nav = $('#categoryNav');
    if (!nav) return;
    const isHome = state.route === '/';
    const all = `<button class="cat-pill ${isHome && state.category === '' ? 'is-active' : ''}" type="button" data-action="select-category" data-slug="">${icon('grid')}<span>全部商品</span></button>`;
    const rest = state.categories
      .map((category) => {
        const theme = categoryTheme(category);
        const active = isHome && state.category === category.slug;
        return `<button class="cat-pill ${active ? 'is-active' : ''}" type="button" data-action="select-category" data-slug="${escapeHtml(category.slug)}">${icon(theme.icon)}<span>${escapeHtml(category.name)}</span></button>`;
      })
      .join('');
    nav.innerHTML = all + rest;
  }

  function setActiveNav() {
    const ordersLink = $('#ordersLink');
    const cartButton = $('#cartButton');
    const merchantLink = $('#merchantLink');
    ordersLink?.classList.toggle('is-active', state.route === '/orders');
    cartButton?.classList.toggle('is-active', state.route === '/cart');
    merchantLink?.classList.toggle('is-active', state.route === '/merchant');
  }

  function syncSearchInput() {
    const input = $('#searchInput');
    if (input && input.value !== state.q) input.value = state.q;
  }

  function resetCatalogFilters() {
    state.q = '';
    state.category = '';
    state.minPrice = '';
    state.maxPrice = '';
    state.sort = 'default';
    state.page = 1;
    syncSearchInput();
  }

  // ------------------------------------------------------------------------
  // Modal shell
  // ------------------------------------------------------------------------
  function showModalLayer(narrow) {
    modalShell.classList.toggle('is-narrow', Boolean(narrow));
    modalRoot.hidden = false;
    document.body.classList.add('modal-open');
  }

  function rememberFocus() {
    if (!state.modalReturnFocus) {
      state.modalReturnFocus =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
  }

  function closeModal() {
    if (state.wechatRedirecting) return;
    state.pendingCart = null;
    if (modalRoot.hidden && !state.modalReturnFocus) {
      state.modalReturnFocus = null;
      return;
    }
    modalRoot.hidden = true;
    document.body.classList.remove('modal-open');
    modalContent.innerHTML = '';
    modalShell.classList.remove('is-narrow');
    modalShell.scrollTop = 0;
    state.modalReturnFocus = null;
    state.authBusy = false;
    state.checkoutBusy = false;
    state.detail = null;
    state.authRedirect = null;
    state.productEditing = null;
    state.productImageUrl = '';
    state.productUploading = false;
    state.productSaving = false;
    productUploadToken += 1;
    state.detailRequestId += 1;
    if (state.route === '/cart' && state.cartDirty) {
      state.cartDirty = false;
      if (state.user) renderCartPage();
    }
  }

  // ------------------------------------------------------------------------
  // Auth modal
  // ------------------------------------------------------------------------
  function openAuthModal(options = {}) {
    if (state.wechatRedirecting) return;
    state.modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const redirect = options.redirect || (state.route === '/' ? null : state.route);
    state.authRedirect = redirect;
    state.authBusy = false;
    renderAuthModal();
    showModalLayer(true);
    modalShell.scrollTop = 0;
    $('#wechatLoginBtn')?.focus({ preventScroll: true });
  }

  function renderAuthModal() {
    modalContent.innerHTML = `<div class="auth-modal wx-auth-modal">
      <div class="wx-auth-hero">
        <span class="wx-auth-logo">${icon('wechat')}</span>
        <span class="eyebrow">WECHAT · ONE IDENTITY</span>
        <h2 id="modalTitle">微信授权登录橙淘</h2>
        <p>无需注册、无需密码。通过 WX 模拟微信开放平台完成授权后，即可同步购物车、查看订单，并在 WX 广告平台获得与你的浏览兴趣相匹配的推荐。</p>
      </div>
      <div class="wx-auth-points">
        <div>${icon('shield')}<span><strong>一个微信身份</strong><small>WX 统一发放 unionid / ad_uid，橙淘不存储你的密码。</small></span></div>
        <div>${icon('cart')}<span><strong>购物车与订单跟随账号</strong><small>换设备后重新用微信登录，数据仍然在。</small></span></div>
        <div>${icon('sparkles')}<span><strong>兴趣驱动更懂你</strong><small>仅同步匿名广告标识和浏览行为，不暴露原始 unionid。</small></span></div>
      </div>
      <p class="form-error" id="authError" role="alert" hidden></p>
      <button class="wechat-login-btn" id="wechatLoginBtn" type="button" data-action="wechat-login">
        <span class="wechat-login-icon">${icon('wechat')}</span>
        <span class="wechat-login-copy">
          <strong>使用微信登录</strong>
          <small>跳转至 WX 模拟微信服务完成授权</small>
        </span>
        ${icon('chevronRight', 'wx-arrow')}
      </button>
      <p class="auth-footnote">${icon('info')} 当前为本地课程演示环境，WX 模拟开放平台与橙淘各自独立运行。</p>
    </div>`;
  }

  function resetMerchantState() {
    state.merchant = undefined;
    state.merchantStatus = 'idle';
    state.merchantError = '';
    state.merchantRequestId += 1;
    state.merchantTab = 'products';
    state.merchantProducts = [];
    state.merchantOrders = [];
    state.merchantBusy = false;
    state.productEditing = null;
    state.productImageUrl = '';
    state.productUploading = false;
    state.productSaving = false;
  }

  function applyLogin(user, cartCount) {
    state.user = user;
    state.cartCount = Number(cartCount) || 0;
    state.cart = null;
    state.cartStatus = 'idle';
    state.cartError = '';
    state.orders = null;
    state.ordersStatus = 'idle';
    state.ordersError = '';
    state.lastOrderNo = null;
    state.cartDirty = false;
    resetMerchantState();
    updateHeaderUser();
    updateCartBadge();
  }

  async function handleLogout() {
    if (state.logoutBusy) return;
    state.logoutBusy = true;
    const result = await api('/api/auth/logout', { method: 'POST', body: {} });
    state.logoutBusy = false;
    if (!result.ok && result.status !== 401) {
      showToast(result.data?.error || '退出登录失败，请稍后重试。', 'error');
      return;
    }
    state.user = null;
    state.cartCount = 0;
    state.cart = null;
    state.cartStatus = 'idle';
    state.orders = null;
    state.ordersStatus = 'idle';
    state.lastOrderNo = null;
    state.cartDirty = false;
    state.ordersRequestId += 1;
    state.cartRequestId += 1;
    state.wechatRedirecting = false;
    resetMerchantState();
    clearWechatPendingCart();
    resetCatalogFilters();
    closeModal();
    updateHeaderUser();
    updateCartBadge();
    showToast('已退出登录，期待下次再见。', 'info');
    if (state.route !== '/') {
      await navigate('/', { replace: true });
    } else {
      renderCategoryNav();
      await loadProducts();
    }
  }

  function handleSessionExpired() {
    state.user = null;
    state.cartCount = 0;
    state.cart = null;
    state.cartStatus = 'idle';
    state.orders = null;
    state.ordersStatus = 'idle';
    state.lastOrderNo = null;
    state.cartDirty = false;
    state.ordersRequestId += 1;
    state.cartRequestId += 1;
    resetMerchantState();
    closeModal();
    updateHeaderUser();
    updateCartBadge();
    showToast('登录状态已失效，请重新登录。', 'error');
    renderRoute().catch(handleUnexpectedError);
  }

  // ------------------------------------------------------------------------
  // WeChat OAuth login (redirects to the WX mock WeChat server)
  // ------------------------------------------------------------------------
  function wechatReturnPath() {
    const path = normalizePath(window.location.pathname);
    return WECHAT_RETURN_PATHS.has(path) ? path : '/';
  }

  function clearWechatPendingCart() {
    try {
      window.sessionStorage.removeItem(WECHAT_PENDING_KEY);
    } catch {
      // Storage can be unavailable in private mode; login itself still works.
    }
  }

  function saveWechatPendingCart() {
    try {
      if (state.pendingCart) {
        window.sessionStorage.setItem(
          WECHAT_PENDING_KEY,
          JSON.stringify(state.pendingCart),
        );
      } else {
        window.sessionStorage.removeItem(WECHAT_PENDING_KEY);
      }
    } catch {
      // Ignore storage failures; the OAuth redirect does not depend on it.
    }
  }

  function takeWechatPendingCart() {
    try {
      const raw = window.sessionStorage.getItem(WECHAT_PENDING_KEY);
      window.sessionStorage.removeItem(WECHAT_PENDING_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const productId = Number(parsed?.productId);
      const quantity = Number(parsed?.quantity);
      if (!Number.isInteger(productId) || productId <= 0) return null;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return null;
      return {
        productId,
        quantity,
        mode: parsed.mode === 'buy' ? 'buy' : 'add',
      };
    } catch {
      return null;
    }
  }

  function wechatReturnErrorText(reason) {
    const messages = {
      state: '微信登录请求已失效，请重新发起授权。',
      denied: '你已拒绝授权，未登录橙淘账号。',
      invalid_code: '微信授权码无效或已过期，请重试。',
      token: '模拟微信服务校验授权失败，请稍后重试。',
      profile: '获取模拟微信资料失败，请稍后重试。',
      unavailable: '模拟微信服务暂时不可用，请确认 WX 服务已启动后重试。',
    };
    return messages[reason] || '微信登录未完成，请稍后重试。';
  }

  async function startWechatLogin(button) {
    if (state.wechatRedirecting) return;
    state.wechatRedirecting = true;
    state.authBusy = true;
    const original = button ? button.innerHTML : '';
    if (button) {
      button.disabled = true;
      button.classList.add('is-loading');
      button.innerHTML = `<span class="wechat-login-icon">${icon('wechat')}</span>
        <span class="wechat-login-copy">
          <strong>正在前往模拟微信授权…</strong>
          <small>即将跳转至 WX 模拟微信服务</small>
        </span>
        <span class="wx-loading-spinner" aria-hidden="true"></span>`;
    }
    const returnTo = wechatReturnPath();
    saveWechatPendingCart();
    const result = await api('/api/auth/wechat/authorize', {
      method: 'POST',
      body: { returnTo },
    });
    if (!result.ok || !result.data?.authorizeUrl) {
      state.wechatRedirecting = false;
      state.authBusy = false;
      if (button && document.contains(button)) {
        button.disabled = false;
        button.classList.remove('is-loading');
        button.innerHTML = original;
        button.focus({ preventScroll: true });
      }
      showToast(
        result.data?.error || '暂时无法发起微信登录，请稍后重试。',
        'error',
      );
      return;
    }
    window.location.assign(result.data.authorizeUrl);
  }

  function stripWechatQueryParams(params) {
    params.delete('wechat');
    params.delete('new');
    params.delete('reason');
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    try {
      window.history.replaceState({}, '', nextUrl);
    } catch {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }

  async function handleWechatReturn() {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('wechat');
    if (!outcome) return;
    const isNewUser = params.get('new') === '1';
    const reason = params.get('reason') || '';
    stripWechatQueryParams(params);
    if (outcome === 'cancelled') {
      clearWechatPendingCart();
      showToast('已取消微信授权，未登录任何账号。', 'info');
      return;
    }
    if (outcome !== 'login') {
      clearWechatPendingCart();
      showToast(wechatReturnErrorText(reason), 'error');
      return;
    }
    if (!state.user) {
      clearWechatPendingCart();
      showToast('微信登录未完成，请重新发起授权。', 'error');
      return;
    }
    const pending = takeWechatPendingCart();
    const displayName =
      state.user.displayName || state.user.username || '微信用户';
    if (isNewUser) {
      showToast(`微信登录成功，已为你创建橙淘账号「${displayName}」。`, 'success');
    } else {
      showToast(`微信登录成功，欢迎回来，${displayName}！`, 'success');
    }
    if (pending) await resumePendingCart(pending);
  }

  // ------------------------------------------------------------------------
  // Home / catalog
  // ------------------------------------------------------------------------
  function totalSeedProducts() {
    return state.categories.reduce(
      (sum, category) => sum + (Number(category.productCount) || 0),
      0,
    );
  }

  function heroMarkup() {
    const total = totalSeedProducts();
    return `<section class="hero" aria-labelledby="heroTitle">
      <div class="hero-copy">
        <span class="hero-eyebrow">橙淘好物季 · 精选 ${total} 件日常好物</span>
        <h1 id="heroTitle">把喜欢的生活，<br /><em>装进购物车。</em></h1>
        <p class="hero-lead">从数码到居家，从穿搭到美食。橙淘认真挑选每一件日常好物，让小小的幸福触手可及。</p>
        <div class="hero-actions">
          <button class="btn btn-primary btn-lg" type="button" data-action="scroll-products">开始逛逛 ${icon('arrowRight')}</button>
          <button class="btn btn-ghost btn-lg" type="button" data-action="select-category" data-slug="digital">探索数码 ${icon('arrowUpRight')}</button>
        </div>
        <div class="hot-keywords" aria-label="热门搜索">
          <span class="hot-label">大家都在搜</span>
          <button type="button" data-action="quick-search" data-q="降噪耳机">降噪耳机</button>
          <button type="button" data-action="quick-search" data-q="机械键盘">机械键盘</button>
          <button type="button" data-action="quick-search" data-q="手冲咖啡">手冲咖啡</button>
          <button type="button" data-action="quick-search" data-q="床头台灯">床头台灯</button>
        </div>
        <div class="hero-perks">
          <div class="hero-perk">
            <span class="perk-icon">${icon('truck')}</span>
            <div><strong>满 99 元包邮</strong><small>好物轻松到家</small></div>
          </div>
          <div class="hero-perk">
            <span class="perk-icon">${icon('shield')}</span>
            <div><strong>正品保障</strong><small>严选品质好物</small></div>
          </div>
          <div class="hero-perk">
            <span class="perk-icon">${icon('refresh')}</span>
            <div><strong>7 天无理由</strong><small>放心选购</small></div>
          </div>
        </div>
      </div>
      <div class="hero-art">
        <img src="/images/hero.svg" alt="橙淘购物袋与耳机的主题插画" width="620" height="520" fetchpriority="high" />
        <div class="hero-float hero-float--one">
          <span class="float-icon">${icon('flame')}</span>
          <div>本周人气<small>降噪耳机 · 4.9 分</small></div>
        </div>
        <div class="hero-float hero-float--two">
          <span class="float-icon">${icon('package')}</span>
          <div>满 ¥99 包邮<small>结算自动计算运费</small></div>
        </div>
      </div>
    </section>`;
  }

  function categoryCardsMarkup() {
    return state.categories
      .map((category) => {
        const theme = categoryTheme(category);
        return `<button class="category-card" type="button" data-action="select-category" data-slug="${escapeHtml(category.slug)}" style="--cat-bg:${theme.bg};--cat-color:${theme.color}" aria-label="浏览${escapeHtml(category.name)}分类">
          <span class="category-icon">${icon(theme.icon)}</span>
          <h3>${escapeHtml(category.name)}</h3>
          <p>${escapeHtml(category.description || '')}</p>
          <span class="category-count">${Number(category.productCount) || 0} 件好物</span>
          <span class="category-arrow">${icon('arrowUpRight')}</span>
        </button>`;
      })
      .join('');
  }

  function renderHomeShell() {
    $('#app').innerHTML = `<div class="container">
      ${heroMarkup()}
      <section class="section" aria-labelledby="categoryTitle">
        <div class="section-head">
          <div>
            <span class="eyebrow">SHOP BY CATEGORY</span>
            <h2 id="categoryTitle">按分类逛逛</h2>
            <p>六个生活场景，把认真挑选的好物分门别类送到你面前。</p>
          </div>
        </div>
        <div class="category-grid">${categoryCardsMarkup()}</div>
      </section>
      <section class="section products-section" id="productsSection" aria-labelledby="productsTitle"></section>
    </div>`;
  }

  function currentCategory() {
    return (
      state.categories.find((category) => category.slug === state.category) ||
      null
    );
  }

  function catalogHeading() {
    const category = currentCategory();
    if (state.q) {
      return {
        eyebrow: 'SEARCH RESULTS',
        title: category
          ? `在${category.name}中搜索 “${state.q}”`
          : `搜索 “${state.q}”`,
        subtitle: '为你找到了相关好物，换个关键词也许会有新发现。',
      };
    }
    if (category) {
      return {
        eyebrow: String(category.slug || '').toUpperCase(),
        title: `${category.name}精选`,
        subtitle:
          category.description || '认真挑选的好物，给生活多一种可能。',
      };
    }
    return {
      eyebrow: 'CURATED FOR YOU',
      title: '今日精选好物',
      subtitle: '认真挑选的日常好物，总有一件让你心动。',
    };
  }

  function filterChipsMarkup() {
    const chips = [];
    if (state.q) {
      chips.push(`<span class="filter-chip">搜索：${escapeHtml(state.q)}<button type="button" data-action="clear-search" aria-label="清除搜索词">${icon('close')}</button></span>`);
    }
    const category = currentCategory();
    if (category) {
      chips.push(`<span class="filter-chip">分类：${escapeHtml(category.name)}<button type="button" data-action="clear-category" aria-label="清除分类筛选">${icon('close')}</button></span>`);
    }
    if (state.minPrice !== '' || state.maxPrice !== '') {
      let label;
      if (state.minPrice !== '' && state.maxPrice !== '') {
        label = `价格：¥${state.minPrice} - ¥${state.maxPrice}`;
      } else if (state.minPrice !== '') {
        label = `价格：≥ ¥${state.minPrice}`;
      } else {
        label = `价格：≤ ¥${state.maxPrice}`;
      }
      chips.push(`<span class="filter-chip">${escapeHtml(label)}<button type="button" data-action="clear-price" aria-label="清除价格筛选">${icon('close')}</button></span>`);
    }
    return chips.join('');
  }

  function skeletonGridMarkup(count = PAGE_SIZE) {
    return Array.from({ length: count }, () => `<div class="skeleton-card" aria-hidden="true">
      <div class="sk sk-media"></div>
      <div class="sk-body">
        <div class="sk sk-line sk-line--short"></div>
        <div class="sk sk-line sk-line--title"></div>
        <div class="sk sk-line sk-line--mid"></div>
        <div class="sk sk-line"></div>
        <div class="sk sk-button"></div>
      </div>
    </div>`).join('');
  }

  function productCardMarkup(product) {
    const out = Number(product.stock) <= 0;
    const badge = product.badge
      ? `<span class="badge badge--${badgeTone(product.badge)}">${escapeHtml(product.badge)}</span>`
      : '';
    const original =
      Number(product.originalPriceCents) > Number(product.priceCents)
        ? `<span class="price-original">${yuan(product.originalPriceCents)}</span>`
        : '';
    return `<article class="product-card">
      <div class="product-media">
        <button class="product-media-btn" type="button" data-action="open-product" data-id="${product.id}" aria-label="查看 ${escapeHtml(product.title)} 详情">
          <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.title)}" width="400" height="300" loading="lazy" />
        </button>
        ${badge}
      </div>
      <div class="product-body">
        <div class="product-meta">
          <span class="category-tag">${escapeHtml(product.categoryName || '')}</span>
          <span class="rating">${Number(product.rating || 0).toFixed(1)} <small>(${Number(product.reviewCount) || 0} 条评价)</small></span>
        </div>
        <h3 class="product-title"><button type="button" data-action="open-product" data-id="${product.id}">${escapeHtml(product.title)}</button></h3>
        <p class="product-subtitle">${escapeHtml(product.subtitle || '')}</p>
        <div class="product-foot">
          <span class="price-wrap">${priceHtml(product.priceCents)}${original}</span>
          <span class="sales">已售 ${compactNumber(product.sales)}</span>
        </div>
        <div class="product-actions">
          <button class="btn btn-cart btn-block" type="button" data-action="add-to-cart" data-id="${product.id}" ${out ? 'disabled' : ''}>
            ${icon('cart')} ${out ? '已售罄' : '加入购物车'}
          </button>
        </div>
      </div>
    </article>`;
  }

  function pageItems(current, total) {
    if (total <= 7) {
      return Array.from({ length: total }, (_, index) => index + 1);
    }
    const pages = new Set([1, total, current, current - 1, current + 1]);
    if (current <= 3) [2, 3, 4].forEach((n) => pages.add(n));
    if (current >= total - 2) [total - 1, total - 2, total - 3].forEach((n) => pages.add(n));
    const sorted = [...pages]
      .filter((n) => n >= 1 && n <= total)
      .sort((a, b) => a - b);
    const result = [];
    let previous = 0;
    for (const n of sorted) {
      if (n - previous > 1) result.push('ellipsis');
      result.push(n);
      previous = n;
    }
    return result;
  }

  function paginationMarkup() {
    if (state.totalPages <= 1) return '';
    const items = pageItems(state.page, state.totalPages);
    const prev = `<button class="page-btn page-prev" type="button" data-action="go-page" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''} aria-label="上一页">${icon('chevronLeft')}<span>上一页</span></button>`;
    const next = `<button class="page-btn page-next" type="button" data-action="go-page" data-page="${state.page + 1}" ${state.page >= state.totalPages ? 'disabled' : ''} aria-label="下一页"><span>下一页</span>${icon('chevronRight')}</button>`;
    const numbers = items
      .map((item) =>
        item === 'ellipsis'
          ? '<span class="page-ellipsis" aria-hidden="true">…</span>'
          : `<button class="page-btn ${item === state.page ? 'is-active' : ''}" type="button" data-action="go-page" data-page="${item}" aria-label="第 ${item} 页" ${item === state.page ? 'aria-current="page"' : ''}>${item}</button>`,
      )
      .join('');
    return `<nav class="pagination" aria-label="商品分页">${prev}${numbers}${next}</nav>`;
  }

  function catalogMarkup({ loading = false, error = '' } = {}) {
    const heading = catalogHeading();
    const sortOptions = SORT_OPTIONS.map(
      (option) =>
        `<option value="${option.value}" ${state.sort === option.value ? 'selected' : ''}>${option.label}</option>`,
    ).join('');
    const chips = filterChipsMarkup();
    let info;
    if (loading) {
      info = `<span class="result-label">正在加载好物…</span>${chips}`;
    } else if (error) {
      info = `<span class="result-label">加载遇到了一点问题</span>${chips}`;
    } else if (state.total > 0) {
      info = `<span class="result-label">共找到 <strong>${state.total}</strong> 件好物</span>${chips}`;
    } else {
      info = `<span class="result-label">没有找到相关好物</span>${chips}`;
    }
    let grid;
    if (loading) {
      grid = `<div class="product-grid" aria-busy="true">${skeletonGridMarkup(PAGE_SIZE)}</div>`;
    } else if (error) {
      grid = `<div class="empty-state">
        <div class="empty-icon">${icon('error')}</div>
        <h3>好物暂时没有加载出来</h3>
        <p>${escapeHtml(error)}</p>
        <div class="empty-actions"><button class="btn btn-primary" type="button" data-action="retry-products">重新加载</button></div>
      </div>`;
    } else if (state.products.length === 0) {
      const hasFilters =
        Boolean(state.q) ||
        Boolean(state.category) ||
        state.minPrice !== '' ||
        state.maxPrice !== '';
      const title = state.q ? '没有找到相关好物' : '这个条件下暂时没有好物';
      const text = state.q
        ? `没有找到与 “${state.q}” 匹配的商品，换个关键词试试吧。`
        : '可以试试调整分类或价格区间，或清空筛选查看全部商品。';
      grid = `<div class="empty-state">
        <div class="empty-icon">${icon(state.q ? 'search' : 'package')}</div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(text)}</p>
        <div class="empty-actions">
          ${hasFilters ? '<button class="btn btn-primary" type="button" data-action="clear-all-filters">清空筛选</button>' : '<button class="btn btn-primary" type="button" data-action="retry-products">重新加载</button>'}
        </div>
      </div>`;
    } else {
      grid = `<div class="product-grid">${state.products.map(productCardMarkup).join('')}</div>`;
    }
    return `<div class="section-head">
        <div>
          <span class="eyebrow">${escapeHtml(heading.eyebrow)}</span>
          <h2 id="productsTitle">${escapeHtml(heading.title)}</h2>
          <p>${escapeHtml(heading.subtitle)}</p>
        </div>
      </div>
      <div class="catalog-toolbar">
        <div class="catalog-info">${info}</div>
        <div class="catalog-controls">
          <form class="price-filter-form" id="priceFilterForm" novalidate aria-label="价格区间筛选">
            <span class="price-filter-label">价格</span>
            <label class="price-input">
              <span>¥</span>
              <input name="minPrice" type="number" inputmode="decimal" min="0" step="0.01" placeholder="最低价" value="${escapeHtml(state.minPrice)}" aria-label="最低价（元）" />
            </label>
            <span class="price-filter-sep">—</span>
            <label class="price-input">
              <span>¥</span>
              <input name="maxPrice" type="number" inputmode="decimal" min="0" step="0.01" placeholder="最高价" value="${escapeHtml(state.maxPrice)}" aria-label="最高价（元）" />
            </label>
            <button class="btn btn-soft btn-sm" type="submit">筛选</button>
          </form>
          <label class="sort-select" for="sortSelect">
            <span>排序</span>
            <select id="sortSelect" name="sort">${sortOptions}</select>
            <span class="select-chevron">${icon('chevronDown')}</span>
          </label>
        </div>
      </div>
      ${grid}
      ${!loading && !error ? paginationMarkup() : ''}`;
  }

  async function loadProducts({ scroll = false } = {}) {
    if (state.route !== '/') return;
    const section = $('#productsSection');
    if (!section) return;
    const requestId = ++state.productsRequestId;
    section.innerHTML = catalogMarkup({ loading: true });
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category) params.set('category', state.category);
    if (state.sort && state.sort !== 'default') params.set('sort', state.sort);
    if (state.minPrice !== '') params.set('minPrice', state.minPrice);
    if (state.maxPrice !== '') params.set('maxPrice', state.maxPrice);
    params.set('page', String(state.page));
    params.set('pageSize', String(PAGE_SIZE));
    const result = await api(`/api/products?${params.toString()}`);
    if (requestId !== state.productsRequestId || state.route !== '/') return;
    const currentSection = $('#productsSection');
    if (!currentSection) return;
    if (!result.ok) {
      currentSection.innerHTML = catalogMarkup({
        error: result.data?.error || '请稍后重试。',
      });
      return;
    }
    state.products = Array.isArray(result.data.items) ? result.data.items : [];
    state.total = Number(result.data.total) || 0;
    state.page = Number(result.data.page) || 1;
    state.totalPages = Number(result.data.totalPages) || 1;
    currentSection.innerHTML = catalogMarkup();
    if (scroll) scrollToProducts();
  }

  function selectCategory(slug) {
    return (async () => {
      state.category = slug || '';
      state.q = '';
      state.minPrice = '';
      state.maxPrice = '';
      state.page = 1;
      syncSearchInput();
      if (state.route !== '/') {
        await navigate('/');
      } else {
        renderCategoryNav();
        await loadProducts({ scroll: true });
      }
    })();
  }

  async function runSearch(query) {
    const keyword = String(query ?? '').trim().slice(0, 60);
    state.q = keyword;
    state.category = '';
    state.minPrice = '';
    state.maxPrice = '';
    state.page = 1;
    syncSearchInput();
    if (state.route !== '/') {
      await navigate('/');
    } else {
      renderCategoryNav();
      await loadProducts({ scroll: true });
    }
  }

  async function goHome() {
    resetCatalogFilters();
    if (state.route !== '/') {
      await navigate('/');
    } else {
      closeModal();
      renderCategoryNav();
      renderHomeShell();
      await loadProducts();
      scrollToTop();
    }
  }

  async function shopNow() {
    resetCatalogFilters();
    if (state.route !== '/') {
      await navigate('/');
    } else {
      closeModal();
      renderCategoryNav();
      renderHomeShell();
      await loadProducts();
    }
    scrollToProducts();
  }

  async function handlePriceFilterSubmit(form) {
    const minRaw = String(form.elements.namedItem('minPrice').value || '').trim();
    const maxRaw = String(form.elements.namedItem('maxPrice').value || '').trim();
    const pricePattern = /^\d+(\.\d{1,4})?$/;
    const check = (raw) => {
      if (raw === '') return true;
      if (!pricePattern.test(raw)) return false;
      return Number.isFinite(Number(raw)) && Number(raw) <= 9999999;
    };
    if (!check(minRaw) || !check(maxRaw)) {
      showToast('请输入有效的价格（非负数，最多 4 位小数）。', 'error');
      return;
    }
    const min = minRaw === '' ? null : Number(minRaw);
    const max = maxRaw === '' ? null : Number(maxRaw);
    if (min !== null && max !== null && min > max) {
      showToast('最低价不能高于最高价，请重新填写。', 'error');
      return;
    }
    state.minPrice = minRaw;
    state.maxPrice = maxRaw;
    state.page = 1;
    await loadProducts({ scroll: true });
  }

  // ------------------------------------------------------------------------
  // Product detail modal
  // ------------------------------------------------------------------------
  async function openProductModal(productId) {
    if (!Number.isInteger(productId) || productId <= 0) return;
    state.modalReturnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    state.detail = null;
    const token = ++state.detailRequestId;
    modalContent.innerHTML = `<div class="modal-loading"><div class="boot-spinner"></div><span>正在加载商品信息…</span><h2 id="modalTitle" class="sr-only">商品详情</h2></div>`;
    showModalLayer(false);
    modalShell.scrollTop = 0;
    $('#modalClose')?.focus({ preventScroll: true });
    const result = await api(`/api/products/${productId}`);
    if (token !== state.detailRequestId || modalRoot.hidden) return;
    if (!result.ok) {
      modalContent.innerHTML = `<div class="empty-state empty-state--compact">
        <h2 id="modalTitle" class="sr-only">商品详情</h2>
        <div class="empty-icon">${icon('package')}</div>
        <h3>这件好物走丢了</h3>
        <p>${escapeHtml(result.data?.error || '暂时无法加载该商品，请稍后重试。')}</p>
        <div class="empty-actions"><button class="btn btn-primary" type="button" data-action="close-modal">知道了</button></div>
      </div>`;
      return;
    }
    state.detail = { product: result.data.product, qty: 1 };
    renderDetailModal();
    $('#modalClose')?.focus({ preventScroll: true });
  }

  function renderDetailModal() {
    if (!state.detail) return;
    const { product, qty } = state.detail;
    const out = Number(product.stock) <= 0;
    const maxQty = Math.max(0, Math.min(Number(product.stock) || 0, 99));
    const saved =
      Number(product.originalPriceCents) - Number(product.priceCents) > 0
        ? Number(product.originalPriceCents) - Number(product.priceCents)
        : 0;
    const badge = product.badge
      ? `<span class="badge badge--${badgeTone(product.badge)}">${escapeHtml(product.badge)}</span>`
      : '';
    modalContent.innerHTML = `<div class="detail-grid">
      <div class="detail-media">
        <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.title)}" width="400" height="300" />
        ${badge}
      </div>
      <div class="detail-info">
        <span class="detail-cat">${escapeHtml(product.categoryName || '精选好物')}</span>
        <h2 id="modalTitle">${escapeHtml(product.title)}</h2>
        <p class="detail-subtitle">${escapeHtml(product.subtitle || '')}</p>
        <div class="detail-stats">
          <span class="rating">${Number(product.rating || 0).toFixed(1)} <small>${Number(product.reviewCount) || 0} 条评价</small></span>
          <span>已售 ${compactNumber(product.sales)} 件</span>
          <span>库存 ${out ? '0' : Number(product.stock)} 件</span>
        </div>
        <p class="detail-desc">${escapeHtml(product.description || product.subtitle || '')}</p>
        <div class="detail-price-box">
          ${priceHtml(product.priceCents)}
          ${Number(product.originalPriceCents) > Number(product.priceCents) ? `<span class="price-original">${yuan(product.originalPriceCents)}</span>` : ''}
          ${saved > 0 ? `<span class="detail-save">立省 ${yuan(saved)}</span>` : ''}
        </div>
        <div class="detail-ship">${icon('truck')}<span>满 ¥99 包邮，未满 ¥99 仅需 ¥8 运费，结算时自动计算。</span></div>
        <div class="detail-qty-row">
          <span>购买数量</span>
          <div class="qty-stepper" role="group" aria-label="购买数量">
            <button type="button" data-action="detail-decrease" aria-label="减少数量" ${out || qty <= 1 ? 'disabled' : ''}>${icon('minus')}</button>
            <span id="detailQty" aria-live="polite">${out ? 0 : qty}</span>
            <button type="button" data-action="detail-increase" aria-label="增加数量" ${out || qty >= maxQty ? 'disabled' : ''}>${icon('plus')}</button>
          </div>
          <span class="stock-hint">${out ? '已售罄' : `最多可购 ${maxQty} 件`}</span>
        </div>
        <div class="detail-buttons">
          <button class="btn btn-primary btn-lg" type="button" data-action="add-to-cart" data-id="${product.id}" ${out ? 'disabled' : ''}>${icon('cart')} 加入购物车</button>
          <button class="btn btn-dark btn-lg" type="button" data-action="buy-now" data-id="${product.id}" ${out ? 'disabled' : ''}>立即购买</button>
        </div>
        <div class="detail-policy">
          <span>${icon('shield')} 正品保障</span>
          <span>${icon('refresh')} 7 天无理由退货</span>
          <span>${icon('truck')} 满 ¥99 包邮</span>
        </div>
      </div>
    </div>`;
  }

  function changeDetailQty(delta) {
    if (!state.detail) return;
    const maxQty = Math.max(
      0,
      Math.min(Number(state.detail.product.stock) || 0, 99),
    );
    const next = Math.min(maxQty, Math.max(1, state.detail.qty + delta));
    state.detail.qty = next;
    const display = $('#detailQty');
    if (display) display.textContent = String(next);
    const minus = document.querySelector('[data-action="detail-decrease"]');
    const plus = document.querySelector('[data-action="detail-increase"]');
    if (minus) minus.disabled = next <= 1;
    if (plus) plus.disabled = next >= maxQty;
  }

  // ------------------------------------------------------------------------
  // Cart requests / actions
  // ------------------------------------------------------------------------
  function setCart(cart) {
    const previous = state.cart;
    state.cartMotionFrom =
      previous && previous.summary && cart && cart.summary
        ? {
            subtotalCents: Number(previous.summary.subtotalCents) || 0,
            totalCents: Number(previous.summary.totalCents) || 0,
            lines: Object.fromEntries(
              (previous.items || []).map((item) => [
                Number(item.id),
                Number(item.lineTotalCents) || 0,
              ]),
            ),
          }
        : null;
    state.cart = cart;
    state.cartCount = Number(cart?.summary?.totalQuantity) || 0;
    state.cartDirty = false;
    updateCartBadge();
  }

  async function addToCartRequest(productId, quantity, button) {
    if (state.addBusy) return false;
    state.addBusy = true;
    let original = '';
    if (button && document.contains(button)) {
      original = button.innerHTML;
      button.disabled = true;
      button.textContent = '加入中…';
    }
    const result = await api('/api/cart/items', {
      method: 'POST',
      body: { productId, quantity },
    });
    state.addBusy = false;
    if (button && document.contains(button)) {
      button.disabled = false;
      button.innerHTML = original;
    }
    if (!result.ok) {
      if (result.status === 401) {
        handleSessionExpired();
      } else {
        showToast(result.data?.error || '加入购物车失败，请稍后重试。', 'error');
      }
      return false;
    }
    setCart(result.data.cart);
    return true;
  }

  async function resumePendingCart(pendingCart) {
    if (!state.user || !pendingCart) return;
    const ok = await addToCartRequest(pendingCart.productId, pendingCart.quantity);
    if (!ok) return;
    if (pendingCart.mode === 'buy') {
      showToast('已加入购物车，去结算吧。', 'success');
      await navigate('/cart');
      return;
    }
    showToast('已加入购物车，可以继续逛逛或去结算。', 'success');
    if (state.route === '/cart') renderCartPage();
  }

  async function handleAddToCart(productId, quantity, button) {
    if (!state.user) {
      state.pendingCart = { productId, quantity, mode: 'add' };
      showToast('请先登录后再加入购物车。', 'info');
      openAuthModal({ redirect: state.route === '/' ? null : state.route });
      return;
    }
    const fromDetail = Boolean(state.detail && modalRoot.hidden === false);
    const ok = await addToCartRequest(productId, quantity, button);
    if (!ok) return;
    showToast('已加入购物车，可以继续逛逛或去结算。', 'success');
    if (fromDetail) closeModal();
    if (state.route === '/cart' && state.user) renderCartPage();
  }

  async function handleBuyNow(productId, quantity, button) {
    if (!state.user) {
      state.pendingCart = { productId, quantity, mode: 'buy' };
      showToast('请先登录后再选购商品。', 'info');
      openAuthModal({ redirect: state.route === '/' ? null : state.route });
      return;
    }
    const ok = await addToCartRequest(productId, quantity, button);
    if (!ok) return;
    closeModal();
    showToast('已加入购物车，去结算吧。', 'success');
    await navigate('/cart');
  }

  async function loadCartPage() {
    if (state.route !== '/cart') return;
    if (!state.user) {
      state.cartStatus = 'idle';
      renderCartPage();
      return;
    }
    const requestId = ++state.cartRequestId;
    state.cartStatus = 'loading';
    state.cartError = '';
    renderCartPage();
    const result = await api('/api/cart');
    if (requestId !== state.cartRequestId || state.route !== '/cart') return;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok) {
      state.cartStatus = 'error';
      state.cartError = result.data?.error || '请稍后重试。';
      renderCartPage();
      return;
    }
    setCart(result.data.cart);
    state.cartStatus = 'ready';
    renderCartPage();
  }

  async function mutateCart(method, path, body, successMessage = '') {
    if (state.cartBusy) return false;
    state.cartBusy = true;
    const result = await api(path, { method, body });
    state.cartBusy = false;
    if (!result.ok) {
      if (result.status === 401) {
        handleSessionExpired();
        return false;
      }
      showToast(result.data?.error || '操作失败，请稍后重试。', 'error');
      const sync = await api('/api/cart');
      if (sync.ok && state.route === '/cart') {
        setCart(sync.data.cart);
        renderCartPage();
      }
      return false;
    }
    setCart(result.data.cart);
    if (state.route === '/cart') renderCartPage();
    if (successMessage) showToast(successMessage, 'success');
    return true;
  }

  async function changeCartQuantity(itemId, delta) {
    if (state.cartBusy || !state.cart) return;
    const item = state.cart.items.find((entry) => entry.id === itemId);
    if (!item) return;
    const maxQty = Math.max(0, Math.min(Number(item.stock) || 0, 99));
    const next = item.quantity + delta;
    if (next < 1 || next > maxQty) {
      if (next > maxQty && maxQty > 0) {
        showToast(`该商品最多可购买 ${maxQty} 件。`, 'info');
      }
      return;
    }
    await mutateCart('PATCH', `/api/cart/items/${itemId}`, { quantity: next });
  }

  async function removeCartItem(itemId) {
    if (state.cartBusy) return;
    await mutateCart('DELETE', `/api/cart/items/${itemId}`, undefined, '已从购物车移除。');
  }

  async function handleCartSelectChange(target) {
    if (state.cartBusy) {
      target.checked = !target.checked;
      return;
    }
    const itemId = Number(target.dataset.itemId);
    const ok = await mutateCart('PATCH', `/api/cart/items/${itemId}`, {
      selected: target.checked,
    });
    if (!ok && document.contains(target)) target.checked = !target.checked;
  }

  async function handleSelectAllChange(target) {
    if (state.cartBusy) {
      target.checked = !target.checked;
      return;
    }
    const ok = await mutateCart('PATCH', '/api/cart/select-all', {
      selected: target.checked,
    });
    if (!ok && document.contains(target)) target.checked = !target.checked;
  }

  // ------------------------------------------------------------------------
  // Cart page
  // ------------------------------------------------------------------------
  function breadcrumbMarkup(current) {
    return `<nav class="breadcrumb" aria-label="面包屑导航">
      <button type="button" data-action="nav-home">首页</button>
      ${icon('chevronRight')}
      <span class="current">${escapeHtml(current)}</span>
    </nav>`;
  }

  function authGateMarkup(type) {
    const gate = {
      cart: {
        icon: 'cart',
        title: '登录后查看购物车',
        text: '登录橙淘账号，把喜欢的好物装进购物车，随时回来继续挑选。',
      },
      orders: {
        icon: 'receipt',
        title: '登录后查看订单',
        text: '登录后可以查看订单记录、收货信息，以及每笔订单的金额明细。',
      },
      merchant: {
        icon: 'store',
        title: '登录后管理店铺',
        text: '使用微信登录橙淘，即可开通店铺、管理商品、查看订单，并接入 WX 广告投放。',
      },
    }[type] || {
      icon: 'shield',
      title: '请先登录',
      text: '使用微信登录后即可继续。',
    };
    return `<div class="auth-gate">
      <div class="gate-icon">${icon(gate.icon)}</div>
      <h2>${gate.title}</h2>
      <p>${gate.text}</p>
      <div class="gate-actions">
        <button class="btn btn-primary btn-lg" type="button" data-action="open-login" data-redirect="${escapeHtml(state.route)}">${icon('wechat')} 微信登录</button>
        <button class="btn btn-ghost btn-lg" type="button" data-action="shop-now">先去逛逛</button>
      </div>
    </div>`;
  }

  function cartPageHeadMarkup(count) {
    return `<div class="page-heading">
      <div>
        <h1>我的购物车</h1>
        <p>${count > 0 ? `购物车里已有 ${count} 种好物，慢慢挑选，喜欢就带回家。` : '挑好物，慢慢选，把喜欢的都装进购物车。'}</p>
      </div>
      <button class="btn btn-ghost" type="button" data-action="shop-now">继续逛逛 ${icon('arrowRight')}</button>
    </div>`;
  }

  function cartItemMarkup(item) {
    const out = Number(item.stock) <= 0;
    const maxQty = Math.max(0, Math.min(Number(item.stock) || 0, 99));
    const checked = Boolean(item.selected) && !out;
    const previousLine = state.cartMotionFrom?.lines
      ? state.cartMotionFrom.lines[Number(item.id)]
      : undefined;
    let warning = '';
    if (out) warning = '已售罄，请移除后结算';
    else if (item.quantity > item.stock) warning = `库存不足，仅剩 ${item.stock} 件`;
    else if (item.stock <= 5) warning = `仅剩 ${item.stock} 件`;
    return `<li class="cart-item ${out ? 'is-out' : ''}">
      <label class="check-control">
        <input type="checkbox" data-cart-select="1" data-item-id="${item.id}" aria-label="选择 ${escapeHtml(item.title)}" ${checked ? 'checked' : ''} ${out ? 'disabled' : ''} />
        <span class="check-box">${icon('check')}</span>
      </label>
      <button class="cart-thumb" type="button" data-action="open-product" data-id="${item.productId}" aria-label="查看 ${escapeHtml(item.title)} 详情">
        <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" width="400" height="300" loading="lazy" />
      </button>
      <div class="cart-item-main">
        <span class="cart-item-cat">${escapeHtml(item.categoryName || '精选好物')}</span>
        <h3 class="cart-item-title"><button type="button" data-action="open-product" data-id="${item.productId}">${escapeHtml(item.title)}</button></h3>
        <p class="cart-item-sub">${escapeHtml(item.subtitle || '')}</p>
        ${warning ? `<span class="stock-warning">${escapeHtml(warning)}</span>` : ''}
        <div class="cart-item-bottom">
          <span class="cart-unit-price">单价 ${yuan(item.priceCents)}</span>
          <div class="qty-stepper" role="group" aria-label="${escapeHtml(item.title)} 数量">
            <button type="button" data-action="cart-decrease" data-item-id="${item.id}" aria-label="减少数量" ${out || item.quantity <= 1 ? 'disabled' : ''}>${icon('minus')}</button>
            <span aria-live="polite">${item.quantity}</span>
            <button type="button" data-action="cart-increase" data-item-id="${item.id}" aria-label="增加数量" ${out || item.quantity >= maxQty ? 'disabled' : ''}>${icon('plus')}</button>
          </div>
          <button class="icon-btn" type="button" data-action="cart-remove" data-item-id="${item.id}" aria-label="移除 ${escapeHtml(item.title)}" title="移除商品">${icon('trash')}</button>
          <strong class="cart-line-total"${moneyMotionAttrs('yuan', previousLine, item.lineTotalCents)}>${yuan(item.lineTotalCents)}</strong>
        </div>
      </div>
    </li>`;
  }

  function cartSummaryMarkup(cart) {
    const s = cart.summary;
    const previous = state.cartMotionFrom || {};
    const hasSelection = s.selectedCount > 0 && s.subtotalCents > 0;
    let shippingBlock = '';
    if (hasSelection && s.shippingCents === 0) {
      shippingBlock = `<div class="shipping-reached">${icon('check')} 已享受满 ¥99 包邮</div>`;
    } else if (hasSelection && s.amountToFreeShippingCents > 0) {
      const percent = Math.max(
        0,
        Math.min(100, Math.round((s.subtotalCents / 9900) * 100)),
      );
      shippingBlock = `<div class="shipping-progress">
        <p>再买 <strong>${yuan(s.amountToFreeShippingCents)}</strong> 即可包邮</p>
        <div class="progress-track" role="progressbar" aria-label="包邮进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
      </div>`;
    }
    const shippingText =
      s.subtotalCents === 0
        ? yuan(0)
        : s.shippingCents === 0
          ? '免运费'
          : yuan(s.shippingCents);
    const m = splitMoney(s.totalCents);
    return `<aside class="cart-summary" aria-label="订单小计">
      <h2>订单小计</h2>
      <div class="summary-rows">
        <div class="summary-row"><span>已选商品</span><strong>${s.selectedCount} 种 · 共 ${s.selectedQuantity} 件</strong></div>
        <div class="summary-row"><span>商品小计</span><strong${moneyMotionAttrs('yuan', previous.subtotalCents, s.subtotalCents)}>${yuan(s.subtotalCents)}</strong></div>
        <div class="summary-row"><span>运费</span><strong class="${s.subtotalCents > 0 && s.shippingCents === 0 ? 'is-free' : ''}">${escapeHtml(shippingText)}</strong></div>
      </div>
      ${shippingBlock}
      <div class="summary-total">
        <span>合计</span>
        <strong><span class="price-symbol">¥</span><span class="summary-total-amount"${moneyMotionAttrs('plain', previous.totalCents, s.totalCents)}>${m.int}.${m.dec}</span></strong>
      </div>
      <button class="btn btn-primary btn-block btn-lg" type="button" data-action="checkout" ${hasSelection ? '' : 'disabled'}>去结算（${s.selectedQuantity}）</button>
      <button class="btn btn-text btn-block" type="button" data-action="shop-now">继续逛逛</button>
      <p class="summary-note">${hasSelection ? '点击去结算，填写收货信息后即可生成订单。' : '请勾选要结算的商品。'}</p>
    </aside>`;
  }

  function renderCartPage() {
    const app = $('#app');
    if (!app) return;
    if (!state.user) {
      app.innerHTML = `<div class="container page-shell">${breadcrumbMarkup('购物车')}<div class="page-heading"><div><h1>我的购物车</h1><p>登录后同步你的购物车，随时继续挑选喜欢的好物。</p></div></div>${authGateMarkup('cart')}</div>`;
      return;
    }
    const count = state.cart?.items?.length || 0;
    const prefix = `<div class="container page-shell">${breadcrumbMarkup('购物车')}${cartPageHeadMarkup(count)}`;
    if (state.cartStatus === 'loading' && !state.cart) {
      app.innerHTML = `${prefix}<div class="loading-card"><div class="boot-spinner"></div><span>正在加载购物车…</span></div></div>`;
      return;
    }
    if (state.cartStatus === 'error' && !state.cart) {
      app.innerHTML = `${prefix}<div class="empty-state"><div class="empty-icon">${icon('error')}</div><h3>购物车暂时没有加载出来</h3><p>${escapeHtml(state.cartError || '请稍后重试。')}</p><div class="empty-actions"><button class="btn btn-primary" type="button" data-action="retry-cart">重新加载</button><button class="btn btn-ghost" type="button" data-action="nav-home">返回首页</button></div></div></div>`;
      return;
    }
    const cart = state.cart;
    if (!cart || cart.items.length === 0) {
      app.innerHTML = `${prefix}<div class="empty-state">
        <div class="empty-icon">${icon('cart')}</div>
        <h3>购物车还是空的</h3>
        <p>去挑几件喜欢的好物，装进你的购物车吧。满 ¥99 还能享受包邮。</p>
        <div class="empty-actions">
          <button class="btn btn-primary btn-lg" type="button" data-action="shop-now">去逛逛 ${icon('arrowRight')}</button>
        </div>
      </div></div>`;
      return;
    }
    app.innerHTML = `${prefix}
      <div class="cart-layout">
        <div class="cart-main">
          <div class="cart-panel">
            <div class="cart-panel-head">
              <label class="check-control">
                <input type="checkbox" id="selectAllCart" aria-label="全选购物车商品" />
                <span class="check-box">${icon('check')}</span>
                <span>全选</span>
              </label>
              <span class="cart-count-label">共 ${cart.items.length} 种商品 · 满 ¥99 包邮</span>
            </div>
            <ul class="cart-list">${cart.items.map(cartItemMarkup).join('')}</ul>
          </div>
          <div class="cart-assurance">
            <span>${icon('truck')} 满 ¥99 包邮</span>
            <span>${icon('shield')} 正品保障</span>
            <span>${icon('refresh')} 7 天无理由退货</span>
            <span>${icon('heart')} 认真挑选每一件日常好物</span>
          </div>
        </div>
        ${cartSummaryMarkup(cart)}
      </div>
    </div>`;
    const available = cart.items.filter((item) => Number(item.stock) > 0);
    const selectedAvailable = available.filter((item) => item.selected);
    const selectAll = $('#selectAllCart');
    if (selectAll) {
      selectAll.checked =
        available.length > 0 && selectedAvailable.length === available.length;
      selectAll.indeterminate =
        selectedAvailable.length > 0 &&
        selectedAvailable.length < available.length;
      selectAll.disabled = available.length === 0;
    }
    animateCartMoney(app);
  }

  // ------------------------------------------------------------------------
  // Checkout modal
  // ------------------------------------------------------------------------
  function openCheckoutModal() {
    if (!state.user || !state.cart) return;
    if (Number(state.cart.summary.selectedCount) <= 0) {
      showToast('请先勾选要结算的商品。', 'info');
      return;
    }
    state.modalReturnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    state.checkoutBusy = false;
    renderCheckoutModal();
    showModalLayer(false);
    modalShell.scrollTop = 0;
    $('#checkoutName')?.focus({ preventScroll: true });
  }

  function renderCheckoutModal() {
    const cart = state.cart;
    if (!cart) return;
    const selected = cart.items.filter(
      (item) => item.selected && Number(item.stock) > 0,
    );
    const s = cart.summary;
    const itemsMarkup = selected
      .map(
        (item) => `<li class="checkout-item">
          <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" width="400" height="300" />
          <div><div class="ci-title">${escapeHtml(item.title)}</div><div class="ci-qty">${yuan(item.priceCents)} × ${item.quantity}</div></div>
          <strong>${yuan(item.lineTotalCents)}</strong>
        </li>`,
      )
      .join('');
    const shippingText = s.shippingCents === 0 ? '免运费' : yuan(s.shippingCents);
    modalContent.innerHTML = `<div class="checkout-modal">
      <div class="modal-heading">
        <span class="eyebrow">CHECKOUT</span>
        <h2 id="modalTitle">确认订单信息</h2>
        <p>填写收货信息并核对订单明细，提交后即可生成订单。</p>
      </div>
      <div class="checkout-layout">
        <form id="checkoutForm" class="checkout-form" novalidate autocomplete="on">
          <div class="form-row">
            <label class="form-field" for="checkoutName">
              <span>收货人 <span class="required">*</span></span>
              <input id="checkoutName" name="receiverName" type="text" maxlength="20" autocomplete="name" placeholder="请输入收货人姓名" required />
            </label>
            <label class="form-field" for="checkoutPhone">
              <span>手机号码 <span class="required">*</span></span>
              <input id="checkoutPhone" name="phone" type="tel" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="11 位手机号码" required />
            </label>
          </div>
          <label class="form-field" for="checkoutAddress">
            <span>收货地址 <span class="required">*</span></span>
            <textarea id="checkoutAddress" name="address" rows="3" maxlength="120" autocomplete="street-address" placeholder="省 / 市 / 区 / 街道及门牌号" required></textarea>
            <small class="field-hint">请填写 5-120 个字符的详细地址</small>
          </label>
          <p class="form-error" id="checkoutError" role="alert" hidden></p>
          <button class="btn btn-primary btn-block btn-lg checkout-submit" id="checkoutSubmit" type="submit">
            <span class="checkout-submit__label">提交订单 · ${yuan(s.totalCents)}</span>
            <span class="checkout-submit__loader" aria-hidden="true"><svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="10.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>
            <svg class="checkout-submit__mark checkout-submit__mark--success" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path pathLength="1" d="m5 12.5 4.2 4.2L19 6.8"/></svg>
            <svg class="checkout-submit__mark checkout-submit__mark--error" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path pathLength="1" d="m6 6 12 12M18 6 6 18"/></svg>
            <span class="checkout-submit__status" role="status" aria-live="polite"></span>
          </button>
          <p class="form-note">${icon('lock')}<span>本站为课程演示项目，不会产生真实支付与配送，请放心填写。</span></p>
        </form>
        <aside class="checkout-summary" aria-label="订单明细">
          <h3>订单明细 <small>共 ${s.selectedCount} 种 · ${s.selectedQuantity} 件</small></h3>
          <ul class="checkout-items">${itemsMarkup}</ul>
          <div class="summary-rows">
            <div class="summary-row"><span>商品小计</span><strong>${yuan(s.subtotalCents)}</strong></div>
            <div class="summary-row"><span>运费</span><strong class="${s.shippingCents === 0 ? 'is-free' : ''}">${escapeHtml(shippingText)}</strong></div>
          </div>
          <div class="summary-total"><span>合计</span><strong>${yuan(s.totalCents)}</strong></div>
        </aside>
      </div>
    </div>`;
  }

  // FeelCurve · 提交按钮三段变形（submit-button）：真实请求决定成功或失败分支。
  function setCheckoutButtonPhase(button, phase) {
    if (!button) return;
    button.classList.toggle('is-loading', phase === 'loading');
    button.classList.toggle('is-success', phase === 'success');
    button.classList.toggle('is-error', phase === 'error');
    button.setAttribute('aria-busy', phase === 'loading' ? 'true' : 'false');
    const status = button.querySelector('.checkout-submit__status');
    if (status) {
      status.textContent =
        phase === 'loading'
          ? '正在提交订单'
          : phase === 'success'
            ? '下单成功'
            : phase === 'error'
              ? '提交失败，请重试'
              : '';
    }
    if (phase === 'error') {
      window.setTimeout(() => {
        if (button.isConnected && !state.checkoutBusy) {
          button.classList.remove('is-error', 'is-loading');
          button.setAttribute('aria-busy', 'false');
          if (status) status.textContent = '';
        }
      }, 900);
    }
  }

  async function handleCheckoutSubmit(form) {
    if (state.checkoutBusy) return;
    const nameInput = form.elements.namedItem('receiverName');
    const phoneInput = form.elements.namedItem('phone');
    const addressInput = form.elements.namedItem('address');
    const receiverName = nameInput.value.trim();
    const phone = phoneInput.value.replace(/\s+/g, '');
    const address = addressInput.value.trim();
    const errorEl = $('#checkoutError');
    const submit = $('#checkoutSubmit');
    const showError = (message, focusEl) => {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
      if (focusEl && typeof focusEl.focus === 'function') {
        focusEl.focus({ preventScroll: true });
      }
    };
    if (errorEl) errorEl.hidden = true;
    if (receiverName.length < 2 || receiverName.length > 20) {
      showError('收货人姓名需为 2-20 个字符。', nameInput);
      return;
    }
    if (!PHONE_RE.test(phone)) {
      showError('请输入正确的 11 位手机号码。', phoneInput);
      return;
    }
    if (address.length < 5 || address.length > 120) {
      showError('收货地址需为 5-120 个字符，请填写完整。', addressInput);
      return;
    }
    state.checkoutBusy = true;
    const startedAt = Date.now();
    setCheckoutButtonPhase(submit, 'loading');
    const result = await api('/api/orders', {
      method: 'POST',
      body: { receiverName, phone, address },
    });
    if (!result.ok) {
      state.checkoutBusy = false;
      setCheckoutButtonPhase(submit, 'error');
      if (result.status === 401) {
        handleSessionExpired();
        return;
      }
      if (result.status === 409 || result.status === 400) {
        const latest = await api('/api/cart');
        if (latest.ok) {
          state.cart = latest.data.cart;
          state.cartCount =
            Number(latest.data.cart.summary.totalQuantity) || 0;
          state.cartDirty = true;
          updateCartBadge();
        }
      }
      showError(result.data?.error || '提交订单失败，请稍后重试。', null);
      return;
    }
    setCart(result.data.cart);
    state.orders = null;
    state.ordersStatus = 'idle';
    state.lastOrderNo = result.data.order.orderNo;
    state.cartDirty = false;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const minimumLoading = reducedMotion ? 0 : 520;
    const remainingLoading = Math.max(0, minimumLoading - (Date.now() - startedAt));
    if (remainingLoading > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, remainingLoading));
    }
    if (submit && submit.isConnected) setCheckoutButtonPhase(submit, 'success');
    await new Promise((resolve) =>
      window.setTimeout(resolve, reducedMotion ? 240 : 680),
    );
    state.checkoutBusy = false;
    closeModal();
    showToast('下单成功，订单已创建！', 'success');
    await navigate('/orders');
  }

  // ------------------------------------------------------------------------
  // Orders page
  // ------------------------------------------------------------------------
  async function loadOrdersPage() {
    if (state.route !== '/orders') return;
    if (!state.user) {
      state.ordersStatus = 'idle';
      renderOrdersPage();
      return;
    }
    const requestId = ++state.ordersRequestId;
    state.ordersStatus = 'loading';
    state.ordersError = '';
    renderOrdersPage();
    const result = await api('/api/orders');
    if (requestId !== state.ordersRequestId || state.route !== '/orders') return;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok) {
      state.ordersStatus = 'error';
      state.ordersError = result.data?.error || '请稍后重试。';
      renderOrdersPage();
      return;
    }
    state.orders = Array.isArray(result.data.orders) ? result.data.orders : [];
    state.ordersStatus = 'ready';
    renderOrdersPage();
  }

  function orderCardMarkup(order) {
    const totalQuantity = order.items.reduce(
      (sum, item) => sum + (Number(item.quantity) || 0),
      0,
    );
    const items = order.items
      .map(
        (item) => `<li class="order-item">
          <img src="${escapeHtml(item.image || '')}" alt="${escapeHtml(item.title)}" width="400" height="300" loading="lazy" />
          <div><p class="order-item-title">${escapeHtml(item.title)}</p><span class="order-item-meta">${yuan(item.unitPriceCents)} × ${item.quantity}</span></div>
          <span class="order-item-price">${yuan(item.subtotalCents)}</span>
        </li>`,
      )
      .join('');
    const shippingText =
      Number(order.shippingCents) === 0
        ? '免运费'
        : `含运费 ${yuan(order.shippingCents)}`;
    return `<article class="order-card" aria-label="订单 ${escapeHtml(order.orderNo)}">
      <header class="order-head">
        <div>
          <span class="order-no">订单号：${escapeHtml(order.orderNo)}</span>
          <time datetime="${escapeHtml(order.createdAt || '')}">${escapeHtml(formatDateTime(order.createdAt))}</time>
        </div>
        <span class="status-pill status-${escapeHtml(order.status || 'pending')}">${escapeHtml(order.statusLabel || '待发货')}</span>
      </header>
      <div class="order-body">
        <ul class="order-items">${items}</ul>
        <div class="order-side">
          <div class="order-receiver">
            <span>收货信息</span>
            <strong>${escapeHtml(order.receiverName)}</strong>
            <p>${escapeHtml(order.receiverPhone)}</p>
            <p>${escapeHtml(order.receiverAddress)}</p>
          </div>
          <div class="order-total">
            <span>共 ${totalQuantity} 件 · ${escapeHtml(shippingText)}</span>
            <strong>合计 ${yuan(order.totalCents)}</strong>
          </div>
        </div>
      </div>
    </article>`;
  }

  function renderOrdersPage() {
    const app = $('#app');
    if (!app) return;
    if (!state.user) {
      app.innerHTML = `<div class="container page-shell">${breadcrumbMarkup('我的订单')}<div class="page-heading"><div><h1>我的订单</h1><p>登录后查看订单记录与收货信息。</p></div></div>${authGateMarkup('orders')}</div>`;
      return;
    }
    const count = state.orders?.length || 0;
    const prefix = `<div class="container page-shell">${breadcrumbMarkup('我的订单')}
      <div class="page-heading">
        <div>
          <h1>我的订单</h1>
          <p>${count > 0 ? `这里记录了你的 ${count} 笔订单，感谢每一次认真挑选。` : '在这里查看你的订单记录与收货信息。'}</p>
        </div>
        <button class="btn btn-ghost" type="button" data-action="shop-now">继续逛逛 ${icon('arrowRight')}</button>
      </div>`;
    if (state.ordersStatus === 'loading') {
      app.innerHTML = `${prefix}<div class="loading-card"><div class="boot-spinner"></div><span>正在加载订单…</span></div></div>`;
      return;
    }
    if (state.ordersStatus === 'error') {
      app.innerHTML = `${prefix}<div class="empty-state"><div class="empty-icon">${icon('error')}</div><h3>订单暂时没有加载出来</h3><p>${escapeHtml(state.ordersError || '请稍后重试。')}</p><div class="empty-actions"><button class="btn btn-primary" type="button" data-action="retry-orders">重新加载</button></div></div></div>`;
      return;
    }
    const orders = state.orders || [];
    if (orders.length === 0) {
      app.innerHTML = `${prefix}<div class="empty-state">
        <div class="empty-icon">${icon('receipt')}</div>
        <h3>还没有订单</h3>
        <p>挑几件喜欢的好物，结算后就能在这里看到订单啦。</p>
        <div class="empty-actions">
          <button class="btn btn-primary btn-lg" type="button" data-action="shop-now">去挑好物 ${icon('arrowRight')}</button>
          <button class="btn btn-ghost btn-lg" type="button" data-action="nav-cart">查看购物车</button>
        </div>
      </div></div>`;
      return;
    }
    const showSuccess =
      Boolean(state.lastOrderNo) &&
      orders.some((order) => order.orderNo === state.lastOrderNo);
    const successBanner = showSuccess
      ? `<div class="order-success" role="status">
          <span class="success-icon">${icon('check')}</span>
          <div><strong>下单成功！订单 ${escapeHtml(state.lastOrderNo)} 已创建</strong><p>我们已收到你的订单，会尽快为你安排发货。感谢你的认真挑选。</p></div>
        </div>`
      : '';
    app.innerHTML = `${prefix}
      ${successBanner}
      <div class="orders-list">${orders.map(orderCardMarkup).join('')}</div>
    </div>`;
  }

  // ------------------------------------------------------------------------
  // Merchant center (/merchant)
  // ------------------------------------------------------------------------
  let productUploadToken = 0;

  function merchantBindView(merchant) {
    if (merchant.bindStatus === 'bound') {
      return {
        tone: 'bound',
        label: '广告投放商已绑定',
        note: '店铺已通过橙淘会员身份接入 WX 广告平台，可以在投放商工作台查看投放资格。',
        action: '',
      };
    }
    if (merchant.bindStatus === 'failed') {
      return {
        tone: 'failed',
        label: '投放商绑定失败',
        note: merchant.bindError || '暂时无法连接 WX 广告平台，请确认 WX 服务已启动后重试。',
        action: `<button class="btn btn-primary btn-sm" type="button" data-action="merchant-bind-retry">${icon('refresh')} 重试绑定</button>`,
      };
    }
    return {
      tone: 'pending',
      label: '正在开通投放商身份',
      note: '广告平台正在为你的店铺创建投放商账号，通常只需几秒。可以点击右侧按钮刷新绑定状态。',
      action: `<button class="btn btn-soft btn-sm" type="button" data-action="merchant-refresh">${icon('refresh')} 刷新状态</button>`,
    };
  }

  function merchantHeroMarkup(merchant) {
    const bind = merchantBindView(merchant);
    return `<section class="merchant-hero">
      <div class="merchant-hero-main">
        <span class="merchant-hero-kicker">${icon('store')} 我的橙淘店铺</span>
        <h2>${escapeHtml(merchant.shopName)}</h2>
        <p>${escapeHtml(merchant.description || '这家店主还没有填写简介，去「店铺设置」补充一句介绍吧。')}</p>
        <div class="merchant-hero-meta">
          <span>店铺 ID · ${Number(merchant.id)}</span>
          <span>开通于 ${escapeHtml(formatDateTime(merchant.createdAt))}</span>
          <span class="merchant-state ${merchant.status === 'active' ? 'is-on' : 'is-off'}">${merchant.status === 'active' ? '营业中' : '已停用'}</span>
        </div>
      </div>
      <div class="merchant-bind-card merchant-bind--${bind.tone}">
        <div class="merchant-bind-head">
          <span class="merchant-bind-icon">${icon(bind.tone === 'bound' ? 'shield' : bind.tone === 'failed' ? 'error' : 'clock')}</span>
          <div>
            <small>WX 广告投放商身份</small>
            <strong>${bind.label}</strong>
          </div>
        </div>
        <p>${escapeHtml(bind.note)}</p>
        <div class="merchant-bind-actions">
          ${bind.action}
          ${bind.tone === 'bound' ? `<button class="btn btn-soft btn-sm" type="button" data-action="merchant-refresh">${icon('refresh')} 刷新状态</button>` : ''}
        </div>
      </div>
    </section>`;
  }

  function merchantOnboardingMarkup() {
    return `<section class="merchant-onboarding">
      <div class="merchant-onboarding-art">${icon('store')}</div>
      <span class="eyebrow">OPEN YOUR STORE</span>
      <h2>还没有自己的店铺？现在开通吧</h2>
      <p>橙淘的每个微信账号都可以开通一间店铺。开店后即可上架商品、接收订单，并自动成为 WX 广告平台的广告投放商会员。</p>
      <div class="merchant-onboarding-steps">
        <div><span>01</span><strong>填写店铺资料</strong><small>给店铺起个名字，写一句简介。</small></div>
        <div><span>02</span><strong>自动绑定投放商</strong><small>橙淘通过平台间接口为店铺开通广告投放身份。</small></div>
        <div><span>03</span><strong>上架商品开始经营</strong><small>管理商品、库存与状态，查看本店订单。</small></div>
      </div>
      <button class="btn btn-primary btn-lg" id="merchantOpenBtn" type="button" data-action="merchant-open">${icon('store')} 开通我的店铺</button>
    </section>`;
  }

  function merchantProductTabMarkup() {
    const products = state.merchantProducts || [];
    const onCount = products.filter((product) => product.status === 'on').length;
    const prefix = `<div class="merchant-tab-head">
      <div>
        <h2>商品管理</h2>
        <p>共 ${products.length} 件商品，其中 ${onCount} 件在售。下架商品不会出现在商城，也不会被加入购物车。</p>
      </div>
      <button class="btn btn-primary" id="merchantNewProductBtn" type="button" data-action="merchant-new-product">${icon('plus')} 新增商品</button>
    </div>`;
    if (!products.length) {
      return `${prefix}<div class="merchant-empty">
        <div class="merchant-empty-icon">${icon('package')}</div>
        <h3>店铺里还没有商品</h3>
        <p>创建第一件商品，填写标题、价格、库存和图片后就会出现在橙淘商城。</p>
        <button class="btn btn-primary" type="button" data-action="merchant-new-product">${icon('plus')} 新增第一件商品</button>
      </div>`;
    }
    return `${prefix}<div class="merchant-product-list">${products
      .map((product) => {
        const on = product.status === 'on';
        return `<article class="merchant-product-card" data-product-id="${product.id}">
          <div class="merchant-product-thumb"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.title)}" width="120" height="90" loading="lazy" /></div>
          <div class="merchant-product-info">
            <div class="merchant-product-title-row">
              <h3>${escapeHtml(product.title)}</h3>
              <span class="merchant-status ${on ? 'is-on' : 'is-off'}"><i></i>${on ? '在售' : '已下架'}</span>
            </div>
            <p>${escapeHtml(product.subtitle || product.categoryName || '')}</p>
            <div class="merchant-product-meta">
              <span class="merchant-price">${yuan(product.priceCents)}</span>
              ${product.originalPriceCents ? `<del>${yuan(product.originalPriceCents)}</del>` : ''}
              <span>库存 ${Number(product.stock)}</span>
              <span>已售 ${Number(product.sales)}</span>
              <span>${escapeHtml(product.categoryName || '')}</span>
            </div>
          </div>
          <div class="merchant-product-actions">
            <button class="btn btn-ghost btn-sm" type="button" data-action="merchant-edit-product" data-id="${product.id}">${icon('edit')} 编辑</button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="merchant-toggle-product" data-id="${product.id}" data-status="${on ? 'off' : 'on'}">${on ? '下架' : '重新上架'}</button>
            <button class="btn btn-danger-ghost btn-sm" type="button" data-action="merchant-delete-product" data-id="${product.id}">${icon('trash')} 删除</button>
          </div>
        </article>`;
      })
      .join('')}</div>`;
  }

  function merchantOrderTabMarkup() {
    const orders = state.merchantOrders || [];
    const prefix = `<div class="merchant-tab-head">
      <div>
        <h2>店铺订单</h2>
        <p>共 ${orders.length} 笔包含本店商品的订单。这里只展示属于你的商品明细与小计。</p>
      </div>
      <button class="btn btn-ghost btn-sm" type="button" data-action="merchant-refresh">${icon('refresh')} 刷新订单</button>
    </div>`;
    if (!orders.length) {
      return `${prefix}<div class="merchant-empty">
        <div class="merchant-empty-icon">${icon('receipt')}</div>
        <h3>还没有收到订单</h3>
        <p>当消费者在橙淘购买了你店铺的商品并提交订单后，会在这里看到待发货记录。</p>
      </div>`;
    }
    return `${prefix}<div class="merchant-order-list">${orders
      .map(
        (order) => `<article class="merchant-order-card">
          <header class="merchant-order-head">
            <div><strong>订单 ${escapeHtml(order.orderNo)}</strong><span>${escapeHtml(formatDateTime(order.createdAt))}</span></div>
            <span class="merchant-order-status">${escapeHtml(order.statusLabel || order.status)}</span>
          </header>
          <div class="merchant-order-items">${(order.items || [])
            .map(
              (item) => `<div class="merchant-order-item">
                <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" width="56" height="42" loading="lazy" />
                <div><strong>${escapeHtml(item.title)}</strong><small>${yuan(item.unitPriceCents)} × ${Number(item.quantity)}</small></div>
                <span>${yuan(item.subtotalCents)}</span>
              </div>`,
            )
            .join('')}</div>
          <footer class="merchant-order-foot">
            <div class="merchant-order-receiver"><span>收货信息</span><strong>${escapeHtml(order.receiverName)} · ${escapeHtml(order.receiverPhone)}</strong><small>${escapeHtml(order.receiverAddress)}</small></div>
            <div class="merchant-order-total"><span>共 ${Number(order.itemCount)} 件商品</span><strong>本店小计 ${yuan(order.subtotalCents)}</strong></div>
          </footer>
        </article>`,
      )
      .join('')}</div>`;
  }

  function merchantShopTabMarkup(merchant) {
    return `<div class="merchant-tab-head">
      <div>
        <h2>店铺设置</h2>
        <p>修改店铺名称会触发广告平台会员资料同步，并重新确认投放商绑定。</p>
      </div>
    </div>
    <form id="merchantProfileForm" class="merchant-profile-form" novalidate>
      <p class="form-error" id="merchantProfileError" role="alert" hidden></p>
      <div class="form-group">
        <label for="merchantShopName">店铺名称 <em>*</em></label>
        <input id="merchantShopName" name="shopName" type="text" maxlength="60" autocomplete="organization" value="${escapeHtml(merchant.shopName)}" required />
        <small class="field-hint">1-60 个字符，会展示在商品卡片与商城详情中。</small>
      </div>
      <div class="form-group">
        <label for="merchantShopDescription">店铺简介</label>
        <textarea id="merchantShopDescription" name="description" rows="5" maxlength="500" placeholder="向顾客介绍你的店铺与主营商品">${escapeHtml(merchant.description || '')}</textarea>
        <small class="field-hint">最多 500 个字符，可以留空。</small>
      </div>
      <div class="merchant-profile-facts">
        <div><span>店铺 ID</span><strong>${Number(merchant.id)}</strong></div>
        <div><span>商品数量</span><strong>${(state.merchantProducts || []).length} 件</strong></div>
        <div><span>投放商绑定</span><strong>${merchant.bindStatus === 'bound' ? '已绑定' : merchant.bindStatus === 'failed' ? '绑定失败' : '绑定中'}</strong></div>
      </div>
      <div class="merchant-form-actions">
        <button class="btn btn-primary" id="merchantProfileSubmitBtn" type="submit">${icon('check')} 保存店铺资料</button>
      </div>
    </form>`;
  }

  function renderMerchantPage() {
    const app = $('#app');
    if (!app) return;
    const heading = `<div class="page-heading merchant-page-heading">
      <div>
        <span class="eyebrow">MERCHANT CENTER · 橙淘商家中心</span>
        <h1>商家中心</h1>
        <p>管理店铺、商品与订单，并通过 WX 广告平台触达更多潜在顾客。</p>
      </div>
    </div>`;
    const prefix = `<div class="container page-shell merchant-page">${breadcrumbMarkup('商家中心')}${heading}`;
    if (!state.user) {
      app.innerHTML = `${prefix}${authGateMarkup('merchant')}</div>`;
      return;
    }
    if (state.merchantStatus === 'loading' && state.merchant === undefined) {
      app.innerHTML = `${prefix}<div class="loading-card"><div class="boot-spinner"></div><span>正在加载商家中心…</span></div></div>`;
      return;
    }
    if (state.merchantStatus === 'error') {
      app.innerHTML = `${prefix}<div class="empty-state">
        <div class="empty-icon">${icon('error')}</div>
        <h3>商家中心暂时没有加载出来</h3>
        <p>${escapeHtml(state.merchantError || '请稍后重试。')}</p>
        <div class="empty-actions"><button class="btn btn-primary" type="button" data-action="retry-merchant">${icon('refresh')} 重新加载</button></div>
      </div></div>`;
      return;
    }
    const merchant = state.merchant;
    if (!merchant) {
      app.innerHTML = `${prefix}${merchantOnboardingMarkup()}</div>`;
      return;
    }
    const tab = state.merchantTab;
    let tabContent = '';
    if (tab === 'orders') tabContent = merchantOrderTabMarkup();
    else if (tab === 'shop') tabContent = merchantShopTabMarkup(merchant);
    else tabContent = merchantProductTabMarkup();
    app.innerHTML = `${prefix}${merchantHeroMarkup(merchant)}
      <div class="merchant-workspace">
        <nav class="merchant-tabs" aria-label="商家中心导航" role="tablist">
          <button class="merchant-tab ${tab === 'products' ? 'is-active' : ''}" type="button" role="tab" aria-selected="${tab === 'products'}" data-action="merchant-tab" data-tab="products">${icon('package')} 商品管理 <span>${(state.merchantProducts || []).length}</span></button>
          <button class="merchant-tab ${tab === 'orders' ? 'is-active' : ''}" type="button" role="tab" aria-selected="${tab === 'orders'}" data-action="merchant-tab" data-tab="orders">${icon('receipt')} 店铺订单 <span>${(state.merchantOrders || []).length}</span></button>
          <button class="merchant-tab ${tab === 'shop' ? 'is-active' : ''}" type="button" role="tab" aria-selected="${tab === 'shop'}" data-action="merchant-tab" data-tab="shop">${icon('store')} 店铺设置</button>
        </nav>
        <section class="merchant-panel">${tabContent}</section>
      </div>
    </div>`;
  }

  async function loadMerchantPage() {
    if (state.route !== '/merchant') return;
    if (!state.user) {
      resetMerchantState();
      renderMerchantPage();
      return;
    }
    const requestId = ++state.merchantRequestId;
    const showSkeleton = state.merchant === undefined;
    state.merchantStatus = 'loading';
    state.merchantError = '';
    if (showSkeleton) renderMerchantPage();
    const meResult = await api('/api/merchant/me');
    if (requestId !== state.merchantRequestId || state.route !== '/merchant') return;
    if (meResult.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!meResult.ok) {
      state.merchantStatus = 'error';
      state.merchantError = meResult.data?.error || '请稍后重试。';
      renderMerchantPage();
      return;
    }
    const merchant = meResult.data?.merchant || null;
    state.merchant = merchant;
    if (!merchant) {
      state.merchantProducts = [];
      state.merchantOrders = [];
      state.merchantStatus = 'ready';
      renderMerchantPage();
      return;
    }
    const [productsResult, ordersResult] = await Promise.all([
      api('/api/merchant/products'),
      api('/api/merchant/orders'),
    ]);
    if (requestId !== state.merchantRequestId || state.route !== '/merchant') return;
    if (productsResult.status === 401 || ordersResult.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!productsResult.ok || !ordersResult.ok) {
      state.merchantStatus = 'error';
      state.merchantError =
        productsResult.data?.error || ordersResult.data?.error || '店铺数据加载失败，请稍后重试。';
      renderMerchantPage();
      return;
    }
    state.merchantProducts = Array.isArray(productsResult.data?.products)
      ? productsResult.data.products
      : [];
    state.merchantOrders = Array.isArray(ordersResult.data?.orders)
      ? ordersResult.data.orders
      : [];
    state.merchantStatus = 'ready';
    renderMerchantPage();
  }

  function openMerchantOpenModal() {
    if (state.merchantBusy) return;
    state.modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    state.productEditing = null;
    modalContent.innerHTML = `<div class="merchant-modal">
      <div class="merchant-modal-head">
        <span class="eyebrow">OPEN A STORE</span>
        <h2 id="modalTitle">开通我的橙淘店铺</h2>
        <p>填写店铺资料后，橙淘会立即为你创建店铺，并通过 WX 广告平台会员接口自动开通投放商身份。</p>
      </div>
      <form id="merchantOpenForm" class="merchant-form" novalidate>
        <p class="form-error" id="merchantOpenError" role="alert" hidden></p>
        <div class="form-group">
          <label for="merchantOpenShopName">店铺名称 <em>*</em></label>
          <input id="merchantOpenShopName" name="shopName" type="text" maxlength="60" placeholder="例如：阿泽数码铺" autocomplete="organization" required />
          <small class="field-hint">1-60 个字符。</small>
        </div>
        <div class="form-group">
          <label for="merchantOpenDescription">店铺简介</label>
          <textarea id="merchantOpenDescription" name="description" rows="4" maxlength="500" placeholder="简单介绍你的店铺与主营商品（可选）"></textarea>
        </div>
        <div class="merchant-form-actions">
          <button class="btn btn-ghost" type="button" data-action="close-modal">取消</button>
          <button class="btn btn-primary" id="merchantOpenSubmitBtn" type="submit">${icon('store')} 创建店铺并开通投放商</button>
        </div>
      </form>
    </div>`;
    showModalLayer(true);
    modalShell.scrollTop = 0;
    $('#merchantOpenShopName')?.focus({ preventScroll: true });
  }

  async function handleMerchantOpenSubmit(form) {
    if (state.merchantBusy) return;
    const errorEl = $('#merchantOpenError');
    const submit = $('#merchantOpenSubmitBtn');
    const showError = (message) => {
      if (!errorEl) return;
      errorEl.textContent = message;
      errorEl.hidden = false;
    };
    const shopName = String(form.elements.namedItem('shopName')?.value || '').trim();
    const description = String(form.elements.namedItem('description')?.value || '').trim();
    if (!shopName) return showError('请输入店铺名称。');
    if (shopName.length > 60) return showError('店铺名称不能超过 60 个字符。');
    if (description.length > 500) return showError('店铺简介不能超过 500 个字符。');
    state.merchantBusy = true;
    if (submit) {
      submit.disabled = true;
      submit.textContent = '正在创建店铺…';
    }
    const result = await api('/api/merchant/open', {
      method: 'POST',
      body: { shopName, description },
    });
    state.merchantBusy = false;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok) {
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = `${icon('store')} 创建店铺并开通投放商`;
      }
      showError(result.data?.error || '店铺开通失败，请稍后重试。');
      return;
    }
    state.merchant = result.data?.merchant || state.merchant;
    state.merchantProducts = [];
    state.merchantOrders = [];
    state.merchantTab = 'products';
    closeModal();
    showToast('店铺创建成功，正在为你开通广告投放商身份。', 'success');
    await loadMerchantPage();
  }

  function productImagePreviewMarkup() {
    const preset = PRESET_PRODUCT_IMAGES.find((item) => item[2] === state.productImageUrl);
    const label = preset ? `${preset[1]} · 预置图片` : state.productImageUrl ? '已上传图片' : '尚未选择图片';
    return `<div class="product-image-preview-frame"><img src="${escapeHtml(state.productImageUrl || PRESET_PRODUCT_IMAGES[0][2])}" alt="商品图片预览" width="240" height="180" /></div>
      <span class="product-image-preview-label">${escapeHtml(label)}</span>`;
  }

  function updateProductImagePreview() {
    const preview = $('#productImagePreview');
    if (preview) preview.innerHTML = productImagePreviewMarkup();
    document.querySelectorAll('[data-action="merchant-pick-image"]').forEach((button) => {
      button.classList.toggle('is-selected', button.dataset.url === state.productImageUrl);
    });
  }

  function updateProductFormBusyUI() {
    const submit = $('#productSubmitBtn');
    if (submit) {
      const editing = Boolean(state.productEditing);
      submit.disabled = state.productSaving || state.productUploading;
      submit.innerHTML = state.productSaving
        ? `${icon('refresh')} 正在保存…`
        : state.productUploading
          ? `${icon('upload')} 图片上传中…`
          : editing
            ? `${icon('check')} 保存修改`
            : `${icon('plus')} 创建商品`;
    }
    const status = $('#productUploadStatus');
    if (status) {
      status.textContent = state.productUploading
        ? '图片上传中，请稍候…'
        : '支持 JPG / PNG / WebP / SVG，文件不超过 2MB';
      status.classList.toggle('is-uploading', state.productUploading);
    }
    const fileInput = $('#productImageFile');
    if (fileInput) fileInput.disabled = state.productUploading || state.productSaving;
    const uploadLabel = $('#productUploadLabel');
    if (uploadLabel) uploadLabel.classList.toggle('is-disabled', state.productUploading || state.productSaving);
  }

  function renderProductFormModal() {
    const product = state.productEditing;
    const editing = Boolean(product);
    const categories = state.categories || [];
    const options = categories
      .map((category) => {
        const selected = editing
          ? Number(product.categoryId) === Number(category.id)
          : category === categories[0];
        return `<option value="${category.id}" ${selected ? 'selected' : ''}>${escapeHtml(category.name)}</option>`;
      })
      .join('');
    const presetGallery = PRESET_PRODUCT_IMAGES.map((item) => {
      const [key, label, url] = item;
      return `<button class="product-preset ${url === state.productImageUrl ? 'is-selected' : ''}" type="button" data-action="merchant-pick-image" data-url="${url}" title="${label}" aria-label="使用预置图片：${label}">
        <img src="${url}" alt="${label}" width="56" height="42" loading="lazy" /><span>${label}</span>
      </button>`;
    }).join('');
    modalContent.innerHTML = `<div class="merchant-modal merchant-product-modal">
      <div class="merchant-modal-head">
        <span class="eyebrow">${editing ? 'EDIT PRODUCT' : 'NEW PRODUCT'}</span>
        <h2 id="modalTitle">${editing ? '编辑商品' : '新增商品'}</h2>
        <p>${editing ? `正在编辑「${escapeHtml(product.title)}」，保存后商城会立即同步最新信息。` : '完善商品信息，创建后会立即出现在橙淘商城（状态为在售时）。'}</p>
      </div>
      <form id="productForm" class="merchant-form" novalidate>
        <p class="form-error" id="productFormError" role="alert" hidden></p>
        <div class="merchant-form-grid">
          <div class="form-group span-2">
            <label for="productTitle">商品标题 <em>*</em></label>
            <input id="productTitle" name="title" type="text" maxlength="80" value="${escapeHtml(product?.title || '')}" placeholder="例如：降噪蓝牙耳机 Pro" required />
          </div>
          <div class="form-group span-2">
            <label for="productSubtitle">商品副标题</label>
            <input id="productSubtitle" name="subtitle" type="text" maxlength="120" value="${escapeHtml(product?.subtitle || '')}" placeholder="一句话卖点（可选）" />
          </div>
          <div class="form-group">
            <label for="productCategory">商品分类 <em>*</em></label>
            <select id="productCategory" name="categoryId" required>${options || '<option value="">暂无分类</option>'}</select>
          </div>
          <div class="form-group">
            <label for="productStatus">销售状态</label>
            <select id="productStatus" name="status">
              <option value="on" ${(product?.status || 'on') === 'on' ? 'selected' : ''}>在售（商城可见）</option>
              <option value="off" ${product?.status === 'off' ? 'selected' : ''}>下架（仅商家可见）</option>
            </select>
          </div>
          <div class="form-group">
            <label for="productPrice">售价（元） <em>*</em></label>
            <input id="productPrice" name="price" type="text" inputmode="decimal" value="${editing ? plainYuan(product.priceCents) : ''}" placeholder="例如 199.00" required />
          </div>
          <div class="form-group">
            <label for="productOriginalPrice">原价（元）</label>
            <input id="productOriginalPrice" name="originalPrice" type="text" inputmode="decimal" value="${editing && product.originalPriceCents ? plainYuan(product.originalPriceCents) : ''}" placeholder="划线价，可留空" />
          </div>
          <div class="form-group">
            <label for="productStock">库存数量 <em>*</em></label>
            <input id="productStock" name="stock" type="number" min="0" max="99999" step="1" value="${editing ? Number(product.stock) : 10}" required />
          </div>
          <div class="form-group">
            <label for="productBadge">商品标签</label>
            <input id="productBadge" name="badge" type="text" maxlength="12" value="${escapeHtml(product?.badge || '')}" placeholder="例如：新品 / 热卖（最多 12 字）" />
          </div>
          <div class="form-group span-2">
            <label for="productKeywords">搜索关键词</label>
            <input id="productKeywords" name="keywords" type="text" maxlength="200" value="${escapeHtml(product?.keywords || '')}" placeholder="用逗号分隔，用于商城搜索（可选）" />
          </div>
          <div class="form-group span-2">
            <label for="productDescription">商品描述</label>
            <textarea id="productDescription" name="description" rows="4" maxlength="2000" placeholder="详细描述商品的规格、材质、适用场景等（可选）">${escapeHtml(product?.description || '')}</textarea>
          </div>
        </div>
        <div class="product-image-field">
          <div class="product-image-preview" id="productImagePreview">${productImagePreviewMarkup()}</div>
          <div class="product-image-picker">
            <div class="product-image-picker-head">
              <div><strong>商品图片 <em>*</em></strong><small>选择一个预置图片，或上传你自己的图片。</small></div>
              <div class="product-upload-row">
                <label class="btn btn-soft btn-sm merchant-upload-btn" id="productUploadLabel" for="productImageFile">${icon('upload')} 上传图片</label>
                <input class="merchant-file-input" id="productImageFile" type="file" accept="image/jpeg,image/png,image/webp,image/svg+xml" />
              </div>
            </div>
            <p class="product-upload-status" id="productUploadStatus">支持 JPG / PNG / WebP / SVG，文件不超过 2MB</p>
            <div class="product-preset-grid" aria-label="预置商品图片">${presetGallery}</div>
          </div>
        </div>
        <div class="merchant-form-actions">
          <button class="btn btn-ghost" type="button" data-action="close-modal">取消</button>
          <button class="btn btn-primary" id="productSubmitBtn" type="submit">${editing ? `${icon('check')} 保存修改` : `${icon('plus')} 创建商品`}</button>
        </div>
      </form>
    </div>`;
    showModalLayer(false);
    modalShell.scrollTop = 0;
    $('#productTitle')?.focus({ preventScroll: true });
    updateProductFormBusyUI();
  }

  function openProductForm(product = null) {
    if (state.merchantBusy) return;
    state.modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    state.productEditing = product;
    state.productImageUrl = product?.image || PRESET_PRODUCT_IMAGES[0][2];
    state.productUploading = false;
    state.productSaving = false;
    renderProductFormModal();
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(file);
    });
  }

  async function handleProductImageUpload(file) {
    if (!file || state.productUploading || state.productSaving) return;
    const errorEl = $('#productFormError');
    const showError = (message) => {
      if (!errorEl) return;
      errorEl.textContent = message;
      errorEl.hidden = false;
    };
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];
    if (!allowedTypes.includes(String(file.type || '').toLowerCase())) {
      return showError('只支持上传 JPG、PNG、WebP 或 SVG 图片。');
    }
    if (file.size > 2 * 1024 * 1024) {
      return showError('图片大小不能超过 2MB，请压缩后重试。');
    }
    const token = ++productUploadToken;
    state.productUploading = true;
    if (errorEl) errorEl.hidden = true;
    updateProductFormBusyUI();
    let dataUrl;
    try {
      dataUrl = await readFileAsDataUrl(file);
    } catch {
      if (token !== productUploadToken) return;
      state.productUploading = false;
      updateProductFormBusyUI();
      return showError('无法读取这个图片文件，请重新选择。');
    }
    const result = await api('/api/merchant/upload', {
      method: 'POST',
      body: { mimeType: file.type, dataBase64: dataUrl },
    });
    if (token !== productUploadToken || !$('#productForm')) return;
    state.productUploading = false;
    updateProductFormBusyUI();
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok || !result.data?.url) {
      return showError(result.data?.error || '图片上传失败，请稍后重试。');
    }
    state.productImageUrl = result.data.url;
    updateProductImagePreview();
    showToast('图片上传成功。', 'success');
  }

  function parsePriceToCents(raw) {
    const text = String(raw || '').trim();
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
    const value = Number(text);
    if (!Number.isFinite(value) || value <= 0) return null;
    const cents = Math.round(value * 100);
    if (cents < 1 || cents > 99999999) return null;
    return cents;
  }

  async function handleProductFormSubmit(form) {
    if (state.productSaving || state.productUploading) return;
    const errorEl = $('#productFormError');
    const showError = (message) => {
      if (!errorEl) return;
      errorEl.textContent = message;
      errorEl.hidden = false;
      errorEl.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    };
    const value = (name) => String(form.elements.namedItem(name)?.value || '').trim();
    const title = value('title');
    const subtitle = value('subtitle');
    const description = value('description');
    const badge = value('badge');
    const keywords = value('keywords');
    const categoryId = Number(value('categoryId'));
    const status = value('status') === 'off' ? 'off' : 'on';
    const priceCents = parsePriceToCents(value('price'));
    const originalRaw = value('originalPrice');
    const originalPriceCents = originalRaw === '' ? null : parsePriceToCents(originalRaw);
    const stockRaw = value('stock');
    const stock = /^\d+$/.test(stockRaw) ? Number(stockRaw) : NaN;
    if (!title) return showError('请输入商品标题。');
    if (title.length > 80) return showError('商品标题不能超过 80 个字符。');
    if (subtitle.length > 120) return showError('商品副标题不能超过 120 个字符。');
    if (!Number.isInteger(categoryId) || categoryId < 1) return showError('请选择商品分类。');
    if (priceCents === null) return showError('售价格式不正确，请输入大于 0 且最多两位小数的金额。');
    if (originalRaw !== '' && originalPriceCents === null) return showError('原价格式不正确，请输入大于 0 且最多两位小数的金额，或留空。');
    if (!Number.isInteger(stock) || stock < 0 || stock > 99999) return showError('库存数量需为 0-99999 的整数。');
    if (badge.length > 12) return showError('商品标签不能超过 12 个字符。');
    if (keywords.length > 200) return showError('搜索关键词不能超过 200 个字符。');
    if (description.length > 2000) return showError('商品描述不能超过 2000 个字符。');
    if (!state.productImageUrl) return showError('请选择或上传商品图片。');
    if (errorEl) errorEl.hidden = true;
    const editing = state.productEditing;
    const payload = {
      title,
      subtitle,
      description,
      categoryId,
      priceCents,
      originalPriceCents,
      stock,
      badge,
      keywords,
      image: state.productImageUrl,
      status,
    };
    state.productSaving = true;
    updateProductFormBusyUI();
    const result = await api(editing ? `/api/merchant/products/${editing.id}` : '/api/merchant/products', {
      method: editing ? 'PUT' : 'POST',
      body: payload,
    });
    state.productSaving = false;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok) {
      updateProductFormBusyUI();
      return showError(result.data?.error || '商品保存失败，请稍后重试。');
    }
    closeModal();
    state.merchantTab = 'products';
    showToast(editing ? `商品「${title}」已更新。` : `商品「${title}」已创建。`, 'success');
    await loadMerchantPage();
  }

  async function handleMerchantProfileSubmit(form) {
    if (state.merchantBusy) return;
    const errorEl = $('#merchantProfileError');
    const submit = $('#merchantProfileSubmitBtn');
    const showError = (message) => {
      if (!errorEl) return;
      errorEl.textContent = message;
      errorEl.hidden = false;
    };
    const shopName = String(form.elements.namedItem('shopName')?.value || '').trim();
    const description = String(form.elements.namedItem('description')?.value || '').trim();
    if (!shopName) return showError('请输入店铺名称。');
    if (shopName.length > 60) return showError('店铺名称不能超过 60 个字符。');
    if (description.length > 500) return showError('店铺简介不能超过 500 个字符。');
    if (errorEl) errorEl.hidden = true;
    state.merchantBusy = true;
    if (submit) {
      submit.disabled = true;
      submit.textContent = '正在保存…';
    }
    const result = await api('/api/merchant/me', {
      method: 'PATCH',
      body: { shopName, description },
    });
    state.merchantBusy = false;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok) {
      if (submit) {
        submit.disabled = false;
        submit.innerHTML = `${icon('check')} 保存店铺资料`;
      }
      showError(result.data?.error || '店铺资料保存失败，请稍后重试。');
      return;
    }
    const nameChanged = state.merchant && result.data?.merchant && state.merchant.shopName !== result.data.merchant.shopName;
    state.merchant = result.data?.merchant || state.merchant;
    showToast(nameChanged ? '店铺资料已保存，正在同步广告平台会员信息。' : '店铺资料已保存。', 'success');
    await loadMerchantPage();
  }

  async function handleProductToggle(productId) {
    if (state.merchantBusy) return;
    const product = (state.merchantProducts || []).find((item) => Number(item.id) === productId);
    if (!product) return;
    const nextStatus = product.status === 'on' ? 'off' : 'on';
    state.merchantBusy = true;
    const result = await api(`/api/merchant/products/${productId}/status`, {
      method: 'PATCH',
      body: { status: nextStatus },
    });
    state.merchantBusy = false;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok) {
      showToast(result.data?.error || '商品状态更新失败，请稍后重试。', 'error');
      return;
    }
    if (result.data?.product) {
      state.merchantProducts = state.merchantProducts.map((item) =>
        Number(item.id) === productId ? result.data.product : item,
      );
    }
    showToast(nextStatus === 'off' ? `「${product.title}」已下架。` : `「${product.title}」已重新上架。`, 'success');
    renderMerchantPage();
  }

  async function handleProductDelete(productId) {
    if (state.merchantBusy) return;
    const product = (state.merchantProducts || []).find((item) => Number(item.id) === productId);
    if (!product) return;
    const confirmed = window.confirm(`确定删除商品「${product.title}」吗？删除后无法恢复，已有订单的商品只能下架不能删除。`);
    if (!confirmed) return;
    state.merchantBusy = true;
    const result = await api(`/api/merchant/products/${productId}`, { method: 'DELETE' });
    state.merchantBusy = false;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (result.status === 409) {
      showToast(result.data?.error || '该商品已有订单记录，只能下架不能删除。', 'error');
      return;
    }
    if (!result.ok) {
      showToast(result.data?.error || '商品删除失败，请稍后重试。', 'error');
      return;
    }
    state.merchantProducts = state.merchantProducts.filter((item) => Number(item.id) !== productId);
    showToast(`商品「${product.title}」已删除。`, 'success');
    renderMerchantPage();
  }

  async function handleMerchantRefresh() {
    if (state.merchantBusy) return;
    await loadMerchantPage();
    if (state.route === '/merchant' && state.merchantStatus === 'ready') {
      showToast('店铺状态已刷新。', 'info');
    }
  }

  async function handleMerchantBindRetry() {
    if (state.merchantBusy) return;
    state.merchantBusy = true;
    const result = await api('/api/merchant/bind-advertiser/retry', { method: 'POST', body: {} });
    state.merchantBusy = false;
    if (result.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!result.ok) {
      showToast(result.data?.error || '重新绑定失败，请稍后重试。', 'error');
      return;
    }
    if (result.data?.merchant) state.merchant = result.data.merchant;
    showToast('已重新发起投放商绑定，请稍候刷新状态。', 'info');
    await loadMerchantPage();
  }

  async function openProductFromQuery() {
    if (state.route !== '/') return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('product')) return;
    const productId = Number(params.get('product'));
    params.delete('product');
    const query = params.toString();
    window.history.replaceState({}, '', `/${query ? `?${query}` : ''}${window.location.hash}`);
    if (!Number.isInteger(productId) || productId <= 0) return;
    await openProductModal(productId);
  }

  // ------------------------------------------------------------------------
  // Routing
  // ------------------------------------------------------------------------
  async function renderRoute() {
    const path = normalizePath(window.location.pathname);
    state.route = path;
    updateHeaderUser();
    renderCategoryNav();
    setActiveNav();
    syncSearchInput();
    if (path === '/') {
      renderHomeShell();
      await loadProducts();
    } else if (path === '/cart') {
      await loadCartPage();
    } else if (path === '/merchant') {
      await loadMerchantPage();
    } else {
      await loadOrdersPage();
    }
  }

  async function navigate(path, { replace = false } = {}) {
    closeModal();
    if (path !== '/orders') state.lastOrderNo = null;
    if (window.location.pathname + window.location.search !== path) {
      if (replace) window.history.replaceState({}, '', path);
      else window.history.pushState({}, '', path);
    }
    await renderRoute();
    scrollToTop();
    if (path === '/' && window.location.search === '') {
      await openProductFromQuery();
    }
  }

  // ------------------------------------------------------------------------
  // Global event handlers
  // ------------------------------------------------------------------------
  async function handleAction(action, target) {
    switch (action) {
      case 'nav-home':
        await goHome();
        break;
      case 'nav-cart':
        await navigate('/cart');
        break;
      case 'nav-orders':
        await navigate('/orders');
        break;
      case 'nav-merchant':
        await navigate('/merchant');
        break;
      case 'shop-now':
        await shopNow();
        break;
      case 'scroll-products':
        scrollToProducts();
        break;
      case 'open-login':
        openAuthModal({ redirect: target.dataset.redirect || null });
        break;
      case 'logout':
        await handleLogout();
        break;
      case 'open-product':
        await openProductModal(Number(target.dataset.id));
        break;
      case 'add-to-cart': {
        const productId = Number(target.dataset.id);
        const quantity =
          !modalRoot.hidden &&
          state.detail &&
          Number(state.detail.product.id) === productId
            ? state.detail.qty
            : 1;
        await handleAddToCart(productId, quantity, target);
        break;
      }
      case 'buy-now':
        await handleBuyNow(
          Number(target.dataset.id),
          state.detail?.qty || 1,
          target,
        );
        break;
      case 'select-category':
        await selectCategory(target.dataset.slug || '');
        break;
      case 'quick-search':
        await runSearch(target.dataset.q || '');
        break;
      case 'clear-search':
        state.q = '';
        state.page = 1;
        syncSearchInput();
        await loadProducts();
        break;
      case 'clear-category':
        state.category = '';
        state.page = 1;
        renderCategoryNav();
        await loadProducts();
        break;
      case 'clear-price':
        state.minPrice = '';
        state.maxPrice = '';
        state.page = 1;
        await loadProducts();
        break;
      case 'clear-all-filters':
        state.q = '';
        state.category = '';
        state.minPrice = '';
        state.maxPrice = '';
        state.sort = 'default';
        state.page = 1;
        syncSearchInput();
        renderCategoryNav();
        await loadProducts({ scroll: true });
        break;
      case 'go-page': {
        const page = Number(target.dataset.page);
        if (
          Number.isInteger(page) &&
          page >= 1 &&
          page <= state.totalPages &&
          page !== state.page
        ) {
          state.page = page;
          await loadProducts({ scroll: true });
        }
        break;
      }
      case 'retry-products':
        await loadProducts();
        break;
      case 'retry-cart':
        await loadCartPage();
        break;
      case 'retry-orders':
        await loadOrdersPage();
        break;
      case 'retry-merchant':
        await loadMerchantPage();
        break;
      case 'merchant-open':
        openMerchantOpenModal();
        break;
      case 'merchant-tab': {
        const nextTab = ['products', 'orders', 'shop'].includes(target.dataset.tab)
          ? target.dataset.tab
          : 'products';
        state.merchantTab = nextTab;
        renderMerchantPage();
        break;
      }
      case 'merchant-refresh':
        await handleMerchantRefresh();
        break;
      case 'merchant-bind-retry':
        await handleMerchantBindRetry();
        break;
      case 'merchant-new-product':
        openProductForm(null);
        break;
      case 'merchant-edit-product': {
        const product = (state.merchantProducts || []).find(
          (item) => Number(item.id) === Number(target.dataset.id),
        );
        if (product) openProductForm(product);
        break;
      }
      case 'merchant-pick-image':
        if (target.dataset.url) {
          state.productImageUrl = target.dataset.url;
          updateProductImagePreview();
          const error = $('#productFormError');
          if (error) error.hidden = true;
        }
        break;
      case 'merchant-toggle-product':
        await handleProductToggle(Number(target.dataset.id));
        break;
      case 'merchant-delete-product':
        await handleProductDelete(Number(target.dataset.id));
        break;
      case 'detail-decrease':
        changeDetailQty(-1);
        break;
      case 'detail-increase':
        changeDetailQty(1);
        break;
      case 'cart-decrease':
        await changeCartQuantity(Number(target.dataset.itemId), -1);
        break;
      case 'cart-increase':
        await changeCartQuantity(Number(target.dataset.itemId), 1);
        break;
      case 'cart-remove':
        await removeCartItem(Number(target.dataset.itemId));
        break;
      case 'checkout':
        openCheckoutModal();
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'wechat-login':
        await startWechatLogin(target);
        break;
      case 'reload-page':
        window.location.reload();
        break;
      default:
        break;
    }
  }

  function onClick(event) {
    if (event.target === modalRoot) {
      closeModal();
      return;
    }
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    if (
      action === 'nav-home' ||
      action === 'nav-cart' ||
      action === 'nav-orders' ||
      action === 'nav-merchant'
    ) {
      event.preventDefault();
    }
    if (target.disabled) return;
    handleAction(action, target).catch(handleUnexpectedError);
  }

  function onSubmit(event) {
    const form = event.target;
    const handledForms = [
      'searchForm',
      'priceFilterForm',
      'checkoutForm',
      'merchantOpenForm',
      'productForm',
      'merchantProfileForm',
    ];
    if (!handledForms.includes(form.id)) {
      return;
    }
    event.preventDefault();
    if (form.id === 'searchForm') {
      runSearch($('#searchInput').value).catch(handleUnexpectedError);
    } else if (form.id === 'priceFilterForm') {
      handlePriceFilterSubmit(form).catch(handleUnexpectedError);
    } else if (form.id === 'checkoutForm') {
      handleCheckoutSubmit(form).catch(handleUnexpectedError);
    } else if (form.id === 'merchantOpenForm') {
      handleMerchantOpenSubmit(form).catch(handleUnexpectedError);
    } else if (form.id === 'productForm') {
      handleProductFormSubmit(form).catch(handleUnexpectedError);
    } else if (form.id === 'merchantProfileForm') {
      handleMerchantProfileSubmit(form).catch(handleUnexpectedError);
    }
  }

  function onChange(event) {
    const target = event.target;
    if (target.id === 'sortSelect') {
      state.sort = target.value;
      state.page = 1;
      loadProducts().catch(handleUnexpectedError);
      return;
    }
    if (target.id === 'selectAllCart') {
      handleSelectAllChange(target).catch(handleUnexpectedError);
      return;
    }
    if (target.matches('input[data-cart-select]')) {
      handleCartSelectChange(target).catch(handleUnexpectedError);
      return;
    }
    if (target.id === 'productImageFile') {
      const file = target.files && target.files[0];
      target.value = '';
      if (file) handleProductImageUpload(file).catch(handleUnexpectedError);
    }
  }

  function onInput(event) {
    const target = event.target;
    if (target.id === 'searchInput' && target.value === '' && state.q) {
      state.q = '';
      state.page = 1;
      if (state.route === '/') loadProducts().catch(handleUnexpectedError);
    }
    if (target.closest('#checkoutForm')) {
      const error = $('#checkoutError');
      if (error) error.hidden = true;
    }
    if (target.closest('#productForm')) {
      const error = $('#productFormError');
      if (error) error.hidden = true;
    }
    if (target.closest('#merchantProfileForm')) {
      const error = $('#merchantProfileError');
      if (error) error.hidden = true;
    }
    if (target.closest('#merchantOpenForm')) {
      const error = $('#merchantOpenError');
      if (error) error.hidden = true;
    }
  }

  function onKeyDown(event) {
    if (modalRoot.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      modalShell.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !modalShell.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !modalShell.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function bindEvents() {
    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', () => {
      closeModal();
      renderRoute().catch(handleUnexpectedError);
      scrollToTop();
    });
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      state.wechatRedirecting = false;
      state.authBusy = false;
      closeModal();
      renderRoute().catch(handleUnexpectedError);
    });
  }

  // ------------------------------------------------------------------------
  // Boot
  // ------------------------------------------------------------------------
  async function init() {
    const year = $('#year');
    if (year) year.textContent = String(new Date().getFullYear());
    bindEvents();
    const [meResult, categoriesResult] = await Promise.all([
      api('/api/auth/me'),
      api('/api/categories'),
    ]);
    if (meResult.ok && meResult.data?.user) {
      state.user = meResult.data.user;
      state.cartCount = Number(meResult.data.cartCount) || 0;
    }
    if (categoriesResult.ok && Array.isArray(categoriesResult.data?.categories)) {
      state.categories = categoriesResult.data.categories;
    } else {
      state.categories = [];
      showToast('分类加载失败，请刷新页面重试。', 'error');
    }
    updateHeaderUser();
    updateCartBadge();
    await renderRoute();
    await handleWechatReturn();
    await openProductFromQuery();
  }

  init().catch((error) => {
    console.error(error);
    const app = $('#app');
    if (app) {
      app.innerHTML = `<div class="container boot-loading">
        <p>页面初始化遇到了一点问题，请刷新重试。</p>
        <button class="btn btn-primary" type="button" data-action="reload-page">刷新页面</button>
      </div>`;
    }
  });
})();
