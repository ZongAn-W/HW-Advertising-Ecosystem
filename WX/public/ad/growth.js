(function () {
  'use strict';

  // ---------------------------------------------------------------------
  // Growth analytics console
  // The module only renders read-only projections returned by
  // /api/ad/admin/analytics. It never computes or invents business metrics.
  // ---------------------------------------------------------------------
  const RANGE_META = {
    '7d': { label: '近 7 天', short: '7D' },
    '14d': { label: '近 14 天', short: '14D' },
    '30d': { label: '近 30 天', short: '30D' },
  };
  const CATEGORY_TONES = {
    '美妆个护': 'rose',
    '服饰鞋包': 'violet',
    '食品生鲜': 'green',
    '数码家电': 'sky',
    '家居生活': 'amber',
    '运动户外': 'teal',
  };
  const TREND_MODES = {
    revenue: {
      label: '收入',
      keys: ['attributedRevenueLi', 'attributedOrderPaidLi'],
      labels: ['归因成交额', '归因实付额'],
      tones: ['indigo', 'teal'],
      money: true,
      ariaLabel: '每日归因成交额与归因实付额趋势',
    },
    cost: {
      label: '成本',
      keys: ['costLi', 'platformFeeLi', 'mediaIncomeLi'],
      labels: ['广告消耗', '平台服务费', '媒体收入'],
      tones: ['indigo', 'amber', 'green'],
      money: true,
      ariaLabel: '每日广告消耗、平台服务费与媒体收入趋势',
    },
    traffic: {
      label: '流量',
      keys: ['requests', 'filledRequests', 'impressions'],
      labels: ['广告请求', '成功填充', '有效曝光'],
      tones: ['indigo', 'teal', 'sky'],
      money: false,
      ariaLabel: '每日广告请求、成功填充与有效曝光趋势',
    },
  };
  const AD_SORTS = {
    roas: { label: 'ROAS 从高到低', compare: (a, b) => Number(b.roas) - Number(a.roas) || Number(b.attributedRevenueLi) - Number(a.attributedRevenueLi) },
    revenue: { label: '归因成交额从高到低', compare: (a, b) => Number(b.attributedRevenueLi) - Number(a.attributedRevenueLi) || Number(b.roas) - Number(a.roas) },
    cost: { label: '广告消耗从高到低', compare: (a, b) => Number(b.costLi) - Number(a.costLi) || Number(b.attributedRevenueLi) - Number(a.attributedRevenueLi) },
    conversions: { label: '归因成交单数从高到低', compare: (a, b) => Number(b.conversions) - Number(a.conversions) || Number(b.roas) - Number(a.roas) },
  };
  const AD_STATUS = {
    active: { label: '投放中', tone: 'green' },
    paused: { label: '已暂停', tone: 'violet' },
    exhausted: { label: '预算耗尽', tone: 'amber' },
    ended: { label: '已结束', tone: 'slate' },
    pending: { label: '待审核', tone: 'amber' },
    rejected: { label: '已驳回', tone: 'red' },
    taken_down: { label: '已下架', tone: 'red' },
    draft: { label: '草稿', tone: 'slate' },
  };
  const EXPERIMENT_GROUPS = {
    treatment: { label: '精准投放组', tone: 'green', note: '登录用户 · 按有效兴趣参与匹配' },
    control: { label: '固定灰度对照组', tone: 'violet', note: '固定盐值分桶 · 独立观察基准' },
    guest: { label: '未登录访客', tone: 'slate', note: '匿名兜底流量 · 不计入实验分桶' },
  };
  const REC_TONES = {
    growth: { tone: 'green', label: '增长机会', icon: 'spark' },
    budget: { tone: 'amber', label: '预算配置', icon: 'layers' },
    efficiency: { tone: 'rose', label: '效率优化', icon: 'spark' },
    experiment: { tone: 'violet', label: '实验观察', icon: 'flask' },
    retention: { tone: 'sky', label: '触达健康', icon: 'shield' },
  };
  const AVATAR_TONES = ['rose', 'amber', 'teal', 'violet', 'sky', 'green'];
  const FUNNEL_TONES = ['indigo', 'sky', 'teal', 'amber', 'rose'];
  const ICON_ALIAS = { trend: 'spark', layers: 'grid', flask: 'shield', rocket: 'spark' };
  const ICON_ALLOWED = new Set([
    'grid', 'dashboard', 'users', 'megaphone', 'tags', 'wallet', 'receipt', 'chart',
    'plus', 'menu', 'shield', 'edit', 'refresh', 'info', 'clock', 'slots', 'store',
    'spark', 'arrowRight', 'external', 'eye', 'pointer', 'calendar', 'bank', 'check',
    'cart', 'chevron', 'error',
  ]);

  let deps = null;
  let payload = null;
  let requestSerial = 0;
  let tooltipEl = null;
  const view = { range: '14d', trend: 'revenue', segment: '', category: '', adSort: 'roas' };
  const kpiPreviousValues = new Map();
  let kpiAnimationFrame = 0;
  const KPI_ANIMATION_MS = 420;

  function esc(value) {
    return deps && typeof deps.esc === 'function' ? deps.esc(value) : String(value == null ? '' : value);
  }

  function ic(name, className) {
    const mapped = ICON_ALIAS[name] || name;
    const safe = ICON_ALLOWED.has(mapped) ? mapped : 'spark';
    return deps && typeof deps.icon === 'function' ? deps.icon(safe, className || '') : '';
  }

  function num(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function int(value) {
    const n = num(value);
    return deps && typeof deps.fmtInt === 'function' ? deps.fmtInt(Math.round(n)) : Math.round(n).toLocaleString('zh-CN');
  }

  function money(li) {
    const yuan = num(li) / 1000;
    return `¥${yuan.toLocaleString('zh-CN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
  }

  function ratio(value) {
    const n = Number(value);
    return Number.isFinite(n) ? `${n.toFixed(2)}x` : '—';
  }

  function percent(value) {
    const n = Number(value);
    return Number.isFinite(n) ? `${n.toFixed(2)}%` : '—';
  }

  function fixed(value, digits = 2) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(digits) : '—';
  }

  // FeelCurve · 数字滚动（animated-number）：KPI 变化时从旧值平滑数到新值。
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

  function formatKpiValue(format, value) {
    if (format === 'money') return money(value);
    if (format === 'roas') return ratio(value);
    if (format === 'intUnit') return `${int(Math.round(value))} 单`;
    return int(Math.round(value));
  }

  function animateKpiNumbers() {
    if (kpiAnimationFrame) {
      window.cancelAnimationFrame(kpiAnimationFrame);
      kpiAnimationFrame = 0;
    }
    const nodes = Array.from(document.querySelectorAll('.ga-kpi-value[data-kpi-key]'));
    if (!nodes.length) return;
    const items = nodes.map((node) => {
      const key = node.dataset.kpiKey;
      return {
        node,
        key,
        format: node.dataset.kpiFormat || 'int',
        from: kpiPreviousValues.has(key) ? num(kpiPreviousValues.get(key)) : 0,
        to: num(node.dataset.kpiTarget),
        done: false,
      };
    });
    for (const item of items) kpiPreviousValues.set(item.key, item.to);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const item of items) {
      if (item.from === item.to) {
        item.node.textContent = formatKpiValue(item.format, item.to);
        item.done = true;
      } else {
        item.node.textContent = formatKpiValue(item.format, item.from);
      }
    }
    let start = null;
    const frame = (now) => {
      if (start === null) start = now;
      const progress = Math.min(1, (now - start) / KPI_ANIMATION_MS);
      const eased = cubicBezierProgress(0.2, 0.8, 0.2, 1, progress);
      let active = false;
      for (const item of items) {
        if (item.done) continue;
        if (!item.node.isConnected) {
          item.done = true;
          continue;
        }
        const value =
          progress >= 1
            ? item.to
            : item.from + (item.to - item.from) * eased;
        item.node.textContent = formatKpiValue(item.format, value);
        if (progress >= 1) {
          item.done = true;
        } else {
          active = true;
        }
      }
      if (active) {
        kpiAnimationFrame = window.requestAnimationFrame(frame);
      } else {
        kpiAnimationFrame = 0;
      }
    };
    kpiAnimationFrame = window.requestAnimationFrame(frame);
  }

  function firstChar(value) {
    if (deps && typeof deps.firstChar === 'function') return deps.firstChar(value);
    return Array.from(String(value || '用'))[0] || '用';
  }

  function shortDate(iso) {
    const text = String(iso || '');
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(5, 10).replace('-', '.');
    const d = new Date(text);
    if (Number.isNaN(d.getTime())) return text || '—';
    return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  }

  function rangeText(range) {
    const r = range || {};
    return `${shortDate(r.from)} — ${shortDate(r.to)}`;
  }

  function categoryTone(category) {
    return CATEGORY_TONES[category] || 'indigo';
  }

  function hashString(value) {
    let hash = 0;
    for (const ch of String(value || '')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return hash;
  }

  function avatarTone(name) {
    return AVATAR_TONES[hashString(name) % AVATAR_TONES.length];
  }

  function firstSegment(data) {
    const segments = Array.isArray(data.audience && data.audience.segments) ? data.audience.segments : [];
    return segments.slice().sort((a, b) => num(b.attributedRevenueLi) - num(a.attributedRevenueLi) || num(b.roas) - num(a.roas))[0] || null;
  }

  function resolveSelections(data) {
    const segments = Array.isArray(data.audience && data.audience.segments) ? data.audience.segments : [];
    if (!segments.some((item) => item.tag === view.segment)) {
      const top = firstSegment(data);
      view.segment = top ? top.tag : '';
    }
    const categories = Array.isArray(data.lookalike && data.lookalike.byCategory) ? data.lookalike.byCategory : [];
    if (!categories.some((item) => item.category === view.category)) {
      view.category = categories.some((item) => item.category === view.segment) ? view.segment : (categories[0] ? categories[0].category : '');
    }
    if (!TREND_MODES[view.trend]) view.trend = 'revenue';
    if (!AD_SORTS[view.adSort]) view.adSort = 'roas';
  }

  // ---------------------------------------------------------------------
  // Shared tooltip for the new dashboard and existing SVG charts.
  // Inline style *attributes* are blocked by the page CSP, but CSSOM updates
  // on an external stylesheet element are allowed (verified in Edge).
  // ---------------------------------------------------------------------
  function ensureTooltip() {
    if (tooltipEl && tooltipEl.isConnected) return tooltipEl;
    tooltipEl = document.getElementById('gaTooltip');
    if (!tooltipEl) {
      tooltipEl = document.createElement('div');
      tooltipEl.id = 'gaTooltip';
      tooltipEl.className = 'ga-tooltip';
      tooltipEl.setAttribute('role', 'tooltip');
      tooltipEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }

  function hideTip() {
    if (!tooltipEl) return;
    tooltipEl.classList.remove('is-visible');
    tooltipEl.setAttribute('aria-hidden', 'true');
  }

  function showTip(text, x, y) {
    if (!text) return hideTip();
    const tip = ensureTooltip();
    tip.textContent = text;
    tip.classList.add('is-visible');
    tip.setAttribute('aria-hidden', 'false');
    tip.style.left = '0px';
    tip.style.top = '0px';
    const rect = tip.getBoundingClientRect();
    let left = x + 16;
    let top = y - rect.height - 14;
    if (left + rect.width > window.innerWidth - 12) left = x - rect.width - 16;
    if (left < 12) left = 12;
    if (top < 12) top = y + 20;
    if (top + rect.height > window.innerHeight - 12) top = window.innerHeight - rect.height - 12;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  // ---------------------------------------------------------------------
  // Page header and executive hero
  // ---------------------------------------------------------------------
  function rangeLinksHtml() {
    return Object.keys(RANGE_META).map((key) => {
      const active = key === view.range;
      return `<a class="ga-range-btn${active ? ' is-active' : ''}" href="/ad/admin/analytics?range=${key}" data-link role="tab" aria-selected="${active}">${esc(RANGE_META[key].label)}</a>`;
    }).join('');
  }

  function headerHtml() {
    return `<div class="ad-page-head ga-page-head">
        <div>
          <p class="ad-eyebrow">GROWTH INTELLIGENCE</p>
          <h1>经营增长分析</h1>
          <p>从一笔广告请求，到一次真实成交与下一次回访：用同一套业务口径看清投放、人群与增长质量。</p>
        </div>
        <div class="ga-head-actions">
          <div class="ga-range-tabs" role="tablist" aria-label="分析周期">${rangeLinksHtml()}</div>
          <button class="ad-btn ad-btn--ghost ad-btn--sm" type="button" data-action="refresh-page">${ic('refresh')} 刷新</button>
        </div>
      </div>`;
  }

  function generatedText() {
    const raw = payload && payload.generatedAt;
    if (!raw) return '—';
    try {
      return deps && typeof deps.formatTime === 'function' ? deps.formatTime(raw) : String(raw);
    } catch (_) {
      return String(raw);
    }
  }

  function heroHtml(data) {
    const stats = data.stats || {};
    const roas = Number(stats.roas);
    const holdout = num(data.experiments && data.experiments.config && data.experiments.config.holdoutPercent);
    return `<section class="ga-hero" aria-label="经营增长核心结论">
        <span class="ga-hero-orb ga-hero-orb--one" aria-hidden="true"></span>
        <span class="ga-hero-orb ga-hero-orb--two" aria-hidden="true"></span>
        <div class="ga-hero-copy">
          <span class="ga-hero-kicker">${ic('spark')} GROWTH PULSE · ${esc(RANGE_META[view.range] ? RANGE_META[view.range].label : '')}</span>
          <h2>让每一分预算，<br><em>有据可循</em>地增长。</h2>
          <p>归因成交额达到 <strong>${money(stats.attributedRevenueLi)}</strong>，每一元广告消耗对应 <strong>${ratio(stats.roas)}</strong> 归因成交。关注效率，也持续校准口径。</p>
          <div class="ga-hero-meta">
            <span>${ic('calendar')} ${esc(rangeText(data.range))}</span>
            <span>${ic('users')} 已触达 ${int(stats.reachedUsers)} 位用户</span>
            <span>${ic('shield')} 固定灰度 ${esc(String(holdout))}%</span>
          </div>
        </div>
        <div class="ga-hero-result">
          <span class="ga-hero-result-label">${ic('chart')} 核心增长效率</span>
          <div class="ga-hero-roas"><strong>${Number.isFinite(roas) ? roas.toFixed(2) : '—'}</strong><span>x</span></div>
          <div class="ga-hero-result-name">归因 ROAS</div>
          <div class="ga-hero-formula"><span>归因成交额</span><i>÷</i><span>广告消耗</span></div>
        </div>
      </section>`;
  }

  function kpiCardHtml(config) {
    return `<article class="ga-kpi-card ga-tone--${config.tone}" data-tip="${esc(config.help || config.label)}">
        <div class="ga-kpi-top">
          <span class="ga-kpi-icon">${ic(config.icon)}</span>
          <span class="ga-kpi-label">${esc(config.label)}</span>
        </div>
        <strong class="ga-kpi-value" data-kpi-key="${esc(config.key)}" data-kpi-format="${esc(config.format)}" data-kpi-target="${Number(config.raw) || 0}">${esc(config.value)}</strong>
        <p class="ga-kpi-sub">${esc(config.sub)}</p>
      </article>`;
  }

  function kpiGridHtml(stats) {
    const cards = [
      {
        icon: 'wallet', tone: 'indigo', label: '广告消耗', key: 'cost', format: 'money', raw: stats.costLi, value: money(stats.costLi),
        sub: `平台服务费 ${money(stats.platformFeeLi)} · 媒体分成 ${money(stats.mediaIncomeLi)}`,
        help: '广告消耗：周期内有效曝光与有效点击产生的广告主扣费总额，包含平台服务费与媒体收入。',
      },
      {
        icon: 'bank', tone: 'green', label: '归因成交额', key: 'revenue', format: 'money', raw: stats.attributedRevenueLi, value: money(stats.attributedRevenueLi),
        sub: `实付口径 ${money(stats.attributedOrderPaidLi)} · 归因订单 ${int(stats.conversions)} 单`,
        help: '归因成交额：有效广告点击归因窗口内订单金额；实付额为对应订单的已支付金额口径。',
      },
      {
        icon: 'spark', tone: 'violet', label: '归因 ROAS', key: 'roas', format: 'roas', raw: stats.roas, value: ratio(stats.roas),
        sub: `ROI ${fixed(stats.roiPercent, 1)}% · 未扣商品成本与履约费用`,
        help: 'ROAS = 归因成交额 ÷ 广告消耗。ROI =（归因成交额 − 消耗）÷ 消耗。两者不等同于净利润。',
      },
      {
        icon: 'cart', tone: 'rose', label: '归因转化订单', key: 'conversions', format: 'intUnit', raw: stats.conversions, value: `${int(stats.conversions)} 单`,
        sub: `转化率 ${percent(stats.cvr)} · 客单价 ${money(stats.aovLi)}`,
        help: '归因转化订单：归因窗口内由有效点击带来的成交订单数；客单价 = 归因成交额 ÷ 归因订单数。',
      },
      {
        icon: 'eye', tone: 'sky', label: '有效曝光', key: 'impressions', format: 'int', raw: stats.impressions, value: int(stats.impressions),
        sub: `有效点击 ${int(stats.clicks)} 次 · CTR ${percent(stats.ctr)} · RPM ${money(stats.rpmLi)}`,
        help: '有效曝光/点击均经过广告状态、去重、时效及预算校验后计费。RPM 表示每千次有效曝光的归因成交额。',
      },
      {
        icon: 'pointer', tone: 'amber', label: '获客成本 CPA', key: 'cpa', format: 'money', raw: stats.cpaLi, value: money(stats.cpaLi),
        sub: `平均 CPM ${money(stats.averageCpmLi)} · CPC ${money(stats.averageCpcLi)} · 触达 ${int(stats.reachedUsers)} 人`,
        help: 'CPA = 广告消耗 ÷ 归因转化订单数；平均 CPM = 消耗 ÷ 有效曝光 × 1000；平均 CPC = 消耗 ÷ 有效点击。',
      },
    ];
    return `<div class="ga-kpi-grid">${cards.map(kpiCardHtml).join('')}</div>`;
  }

  // ---------------------------------------------------------------------
  // Funnel and trend
  // ---------------------------------------------------------------------
  function funnelContentHtml(steps) {
    if (!Array.isArray(steps) || !steps.length) return emptyHtml('chart', '所选周期内暂无转化漏斗数据');
    const max = Math.max(1, ...steps.map((step) => num(step.count)));
    const rows = steps.map((step, index) => {
      const count = num(step.count);
      const width = count > 0 ? Math.max(3, (count / max) * 100) : 0;
      const previous = index > 0 ? num(steps[index - 1].count) : null;
      const lost = previous === null ? null : Math.max(0, previous - count);
      const tone = FUNNEL_TONES[index % FUNNEL_TONES.length];
      const tip = `${step.label}：${int(count)} 次；较上一步 ${percent(step.rateFromPrevious)}；占初始请求 ${percent(step.rateFromStart)}`;
      return `<div class="ga-funnel-row">
          <div class="ga-funnel-head">
            <span class="ga-funnel-label"><b>${String(index + 1).padStart(2, '0')}</b>${esc(step.label)}</span>
            <span class="ga-funnel-rate">${index === 0 ? '漏斗起点' : `${percent(step.rateFromPrevious)}<small>上一步转化</small>`}</span>
          </div>
          <div class="ga-funnel-track">
            <progress class="ga-funnel-progress ga-progress--${tone}" max="100" value="${width.toFixed(1)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${width.toFixed(1)}%</progress>
          </div>
          <div class="ga-funnel-meta"><strong>${int(count)}<small> 次</small></strong><span>${index === 0 ? '占初始请求 100.00%' : `占初始请求 ${percent(step.rateFromStart)}${lost !== null ? ` · 环节流失 ${int(lost)}` : ''}`}</span></div>
        </div>`;
    }).join('');
    const clicksIndex = steps.findIndex((step) => step.key === 'clicks');
    const last = steps[steps.length - 1] || {};
    let callout = '从广告请求到成交，每一步都经过独立校验与归因。';
    if (clicksIndex >= 0 && last.rateFromPrevious !== undefined) {
      callout = `每 100 次有效点击，带来约 ${fixed(last.rateFromPrevious, 2)} 笔归因成交；最终 ${percent(last.rateFromStart)} 的广告请求走到了成交。`;
    }
    return `<div class="ga-funnel">${rows}</div>
      <div class="ga-callout"><span class="ga-callout-icon">${ic('spark')}</span><div><strong>从点击到成交</strong><p>${esc(callout)}</p></div></div>`;
  }

  function trendContentHtml(data) {
    const mode = TREND_MODES[view.trend] || TREND_MODES.revenue;
    const tabs = Object.keys(TREND_MODES).map((key) => {
      const selected = key === view.trend;
      return `<button class="ga-tab${selected ? ' is-active' : ''}" type="button" role="tab" aria-selected="${selected}" data-ga-action="trend" data-value="${key}">${esc(TREND_MODES[key].label)}</button>`;
    }).join('');
    const chart = deps && typeof deps.areaChartHtml === 'function'
      ? deps.areaChartHtml(Array.isArray(data.daily) ? data.daily : [], {
          keys: mode.keys,
          labels: mode.labels,
          tones: mode.tones,
          formats: mode.money ? [money, money, money] : [int, int, int],
          money: Boolean(mode.money),
          ariaLabel: mode.ariaLabel,
          emptyText: '所选周期内暂无趋势数据',
        })
      : emptyHtml('chart', '趋势图组件暂不可用');
    return `<div class="ad-card-head ga-card-head">
        <div><p class="ad-eyebrow">DAILY TREND</p><h2>${esc(mode.label)}趋势</h2><p class="ad-card-sub">按自然日汇总，已剔除无效与重复上报事件 · 悬停数据点查看当日明细</p></div>
        <div class="ga-tab-group" role="tablist" aria-label="趋势指标">${tabs}</div>
      </div>
      ${chart}
      <div class="ga-chart-foot"><span>${ic('info')} 悬停任意数据点，查看当日明细</span><span>${int((data.daily || []).length)} 个自然日 · 数值单位：${mode.money ? '人民币元（保留三位小数）' : '次'}</span></div>`;
  }

  function emptyHtml(iconName, text) {
    return `<div class="ga-empty">${ic(iconName || 'chart')}<span>${esc(text)}</span></div>`;
  }

  function calloutHtml(iconName, title, text) {
    return `<div class="ga-callout"><span class="ga-callout-icon">${ic(iconName)}</span><div><strong>${esc(title)}</strong><p>${esc(text)}</p></div></div>`;
  }

  // ---------------------------------------------------------------------
  // Category matrix and advertiser value board
  // ---------------------------------------------------------------------
  function categoryMatrixHtml(items) {
    if (!Array.isArray(items) || !items.length) return emptyHtml('grid', '所选周期内暂无品类表现数据');
    const rows = items.slice().sort((a, b) => num(b.costLi) - num(a.costLi));
    const max = Math.max(1, ...rows.map((row) => num(row.costLi)));
    const body = rows.map((row) => {
      const tone = categoryTone(row.category);
      const width = Math.max(3, (num(row.costLi) / max) * 100);
      const tip = `${row.category}：消耗 ${money(row.costLi)}，归因成交 ${money(row.attributedRevenueLi)}，ROAS ${ratio(row.roas)}，CVR ${percent(row.cvr)}`;
      return `<div class="ga-category-row" data-tip="${esc(tip)}">
          <div class="ga-category-head">
            <span class="ga-category-name"><i class="ga-dot ga-dot--${tone}"></i>${esc(row.category)}<small>${int(row.ads)} 个计划</small></span>
            <strong>${money(row.costLi)}</strong>
          </div>
          <progress class="ga-bar ga-progress--${tone}" max="100" value="${width.toFixed(1)}" aria-label="${esc(row.category)} 消耗 ${money(row.costLi)}">${width.toFixed(1)}%</progress>
          <div class="ga-category-metrics">
            <span>成交额 <b>${money(row.attributedRevenueLi)}</b></span>
            <span>ROAS <b class="ga-positive">${ratio(row.roas)}</b></span>
            <span>CVR <b>${percent(row.cvr)}</b></span>
            <span>消耗占比 <b>${percent(num(row.costLi) === 0 ? 0 : (num(row.costLi) / Math.max(1, rows.reduce((sum, r) => sum + num(r.costLi), 0))) * 100)}</b></span>
          </div>
        </div>`;
    }).join('');
    return `<div class="ga-category-list">${body}</div>
      ${calloutHtml('info', '怎么看这张矩阵', '条长表示广告消耗；ROAS 为归因成交额相对消耗的倍数。高 ROAS 不等于高利润，建议结合预算规模与商品毛利综合决策。')}`;
  }

  function advertiserBoardHtml(items) {
    if (!Array.isArray(items) || !items.length) return emptyHtml('store', '所选周期内暂无广告主贡献数据');
    const rows = items.slice().sort((a, b) => num(b.attributedRevenueLi) - num(a.attributedRevenueLi));
    const max = Math.max(1, ...rows.map((row) => num(row.attributedRevenueLi)));
    const tones = ['amber', 'rose', 'green', 'indigo', 'sky', 'teal', 'violet'];
    const totalRev = rows.reduce((sum, row) => sum + num(row.attributedRevenueLi), 0);
    const body = rows.map((row, index) => {
      const width = Math.max(3, (num(row.attributedRevenueLi) / max) * 100);
      const tone = tones[index % tones.length];
      const tip = `${row.shopName}：归因成交 ${money(row.attributedRevenueLi)}，消耗 ${money(row.costLi)}，ROAS ${ratio(row.roas)}，转化率 ${percent(row.cvr)}`;
      return `<div class="ga-advertiser-row" data-tip="${esc(tip)}">
          <span class="ga-rank-badge ga-rank-badge--${tone}">${String(index + 1).padStart(2, '0')}</span>
          <div class="ga-advertiser-main">
            <div class="ga-advertiser-head"><strong>${esc(row.shopName)}</strong><span>${money(row.attributedRevenueLi)}</span></div>
            <progress class="ga-bar ga-progress--${tone}" max="100" value="${width.toFixed(1)}" aria-label="${esc(row.shopName)} 归因成交额 ${money(row.attributedRevenueLi)}">${width.toFixed(1)}%</progress>
            <div class="ga-advertiser-meta"><span>${int(row.ads)} 个计划 · 消耗 ${money(row.costLi)}</span><span>ROAS <b>${ratio(row.roas)}</b> · 成交占比 <b>${percent(totalRev > 0 ? (num(row.attributedRevenueLi) / totalRev) * 100 : 0)}</b></span></div>
          </div>
        </div>`;
    }).join('');
    return `<div class="ga-advertiser-list">${body}</div>`;
  }

  // ---------------------------------------------------------------------
  // Campaign-effect ranking
  // ---------------------------------------------------------------------
  function roasTier(value) {
    const n = num(value);
    if (n >= 15) return 'high';
    if (n >= 10) return 'good';
    if (n >= 5) return 'steady';
    return 'watch';
  }

  function adsContentHtml(data) {
    const items = Array.isArray(data.adsRanking) ? data.adsRanking : [];
    const sorter = AD_SORTS[view.adSort] || AD_SORTS.roas;
    const rows = items.slice().sort(sorter.compare);
    const selector = `<label class="ga-select-wrap"><span>排序方式</span><select class="ga-select" data-ga-select="ad-sort" aria-label="广告效果排序方式">${Object.keys(AD_SORTS).map((key) => `<option value="${key}"${key === view.adSort ? ' selected' : ''}>${esc(AD_SORTS[key].label)}</option>`).join('')}</select></label>`;
    const head = `<div class="ad-card-head ga-card-head">
        <div><p class="ad-eyebrow">CAMPAIGN VALUE</p><h2>广告效果排行</h2><p class="ad-card-sub">按所选周期归因结果汇总 · 共 ${int(items.length)} 条广告 · 点击表头右侧排序切换</p></div>
        ${selector}
      </div>`;
    if (!rows.length) return `${head}${emptyHtml('megaphone', '所选周期内暂无广告投放效果数据')}`;
    const totalCost = rows.reduce((sum, row) => sum + num(row.costLi), 0);
    const totalRev = rows.reduce((sum, row) => sum + num(row.attributedRevenueLi), 0);
    const body = rows.map((row, index) => {
      const tone = categoryTone(row.category);
      const status = AD_STATUS[row.status] || { label: row.status || '—', tone: 'slate' };
      return `<tr>
          <td>
            <div class="ga-ad-cell">
              <span class="ga-ad-rank">${String(index + 1).padStart(2, '0')}</span>
              <div class="ga-ad-info">
                <strong title="${esc(row.title)}">${esc(row.title)}</strong>
                <span><i class="ga-dot ga-dot--${tone}"></i>${esc(row.category)} · ${esc(row.shopName)} <em class="ga-status ga-status--${status.tone}">${esc(status.label)}</em></span>
              </div>
            </div>
          </td>
          <td><div class="ga-metric-cell"><strong>${int(row.impressions)}</strong><small>点击 ${int(row.clicks)} 次</small></div></td>
          <td>${percent(row.ctr)}</td>
          <td>${percent(row.cvr)}</td>
          <td><strong>${money(row.costLi)}</strong></td>
          <td><strong class="ga-positive">${money(row.attributedRevenueLi)}</strong></td>
          <td><span class="ga-roas-chip ga-roas-chip--${roasTier(row.roas)}" data-tip="${esc(`ROAS ${ratio(row.roas)}：每 1 元广告消耗带来 ${ratio(row.roas)} 归因成交额`)}">${ratio(row.roas)}</span></td>
          <td>${int(row.conversions)} 单</td>
        </tr>`;
    }).join('');
    return `${head}
      <div class="ga-table-wrap">
        <table class="ga-table" aria-label="广告效果排行">
          <thead><tr><th scope="col">广告计划</th><th scope="col">曝光 / 点击</th><th scope="col">点击率</th><th scope="col">转化率</th><th scope="col">消耗</th><th scope="col">归因成交额</th><th scope="col">ROAS</th><th scope="col">订单</th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="ga-table-foot"><span>${int(rows.length)} 条计划 · 期间消耗合计 ${money(totalCost)} · 归因成交额合计 ${money(totalRev)}</span><span>ROAS 标签颜色仅用于效率分层：≥15x 高效 / ≥10x 良好 / ≥5x 稳健</span></div>`;
  }

  // ---------------------------------------------------------------------
  // Audience assets and lookalike expansion
  // ---------------------------------------------------------------------
  function segmentDetailHtml(segment) {
    if (!segment) return emptyHtml('users', '暂无已画像用户');
    const tone = categoryTone(segment.tag);
    const members = Array.isArray(segment.members) ? segment.members : [];
    const memberHtml = members.length
      ? `<div class="ga-member-list">${members.map((member) => `<span class="ga-member-chip" data-tip="${esc(`${member.nickname} · ${member.adUid} · 最高有效兴趣分 ${fixed(member.topScore, 2)}`)}"><span class="ga-avatar ga-avatar--${avatarTone(member.nickname)}">${esc(firstChar(member.nickname))}</span><span class="ga-member-name"><strong>${esc(member.nickname)}</strong><small>Top ${fixed(member.topScore, 2)}</small></span></span>`).join('')}</div>`
      : '<p class="ga-muted-note">该分群暂无成员明细</p>';
    const metrics = [
      ['广告消耗', money(segment.costLi)],
      ['归因成交额', money(segment.attributedRevenueLi)],
      ['ROAS', ratio(segment.roas)],
      ['转化订单', `${int(segment.conversions)} 单`],
      ['CVR', percent(segment.cvr)],
      ['人均价值', money(segment.valuePerUserLi)],
    ];
    return `<div class="ga-segment-detail ga-tone--${tone}">
        <div class="ga-segment-detail-head">
          <div><span class="ga-category-tag"><i class="ga-dot ga-dot--${tone}"></i>${esc(segment.name)}</span><strong>${int(segment.users)} 位用户</strong></div>
          <span class="ga-segment-share">占全部用户 <b>${percent(segment.sharePercent)}</b></span>
        </div>
        <div class="ga-mini-grid">${metrics.map(([label, value]) => `<div class="ga-mini"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`).join('')}</div>
        <div class="ga-member-head"><span>成员画像 <small>共 ${int(members.length)} 人 · 平均最高兴趣分 ${fixed(segment.averageTopScore, 2)}</small></span><span>${int(segment.requests)} 次请求 · ${int(segment.clicks)} 次点击</span></div>
        ${memberHtml}
      </div>`;
  }

  function audienceContentHtml(data) {
    const audience = data.audience || {};
    const segments = Array.isArray(audience.segments) ? audience.segments : [];
    const head = `<div class="ad-card-head ga-card-head">
        <div><p class="ad-eyebrow">AUDIENCE ASSETS</p><h2>人群资产分层</h2><p class="ad-card-sub">以最高有效兴趣分归入主兴趣分群 · 点击分群查看画像与转化价值</p></div>
        <span class="ga-pill ga-pill--green">${int(audience.totalUsers)} 位触达用户</span>
      </div>`;
    if (!segments.length) return head + emptyHtml('users', '所选周期内暂无用户兴趣画像');
    const covered = num(audience.profiledUsers);
    const empty = num(audience.emptyProfiles);
    const coverage = deps.donutChartHtml([
      { label: '已有兴趣画像', value: covered, tone: 'indigo' },
      { label: '待丰富空档案', value: empty, tone: 'slate' },
    ], {
      format: (value) => `${int(value)} 人`,
      centerLabel: '画像覆盖率',
      centerValue: percent(audience.coveragePercent),
      ariaLabel: '用户兴趣画像覆盖率环形图',
      emptyText: '暂无画像覆盖数据',
    });
    const selected = segments.find((item) => item.tag === view.segment) || segments[0];
    const buttons = segments.map((segment) => {
      const active = selected && segment.tag === selected.tag;
      const tone = categoryTone(segment.tag);
      return `<button class="ga-segment-btn ga-tone--${tone}${active ? ' is-active' : ''}" type="button" role="tab" aria-selected="${active}" data-ga-action="segment" data-value="${esc(segment.tag)}">
          <span class="ga-segment-btn-top"><span><i class="ga-dot ga-dot--${tone}"></i>${esc(segment.tag)}</span><b>${int(segment.users)} 人</b></span>
          <span class="ga-segment-btn-sub">ROAS ${ratio(segment.roas)} · 成交 ${int(segment.conversions)} 单</span>
        </button>`;
    }).join('');
    return `${head}
      <div class="ga-audience-layout">
        <div class="ga-coverage-panel">
          <div class="ga-subtitle"><span>兴趣画像覆盖</span><small>总用户 ${int(audience.totalUsers)} 位</small></div>
          ${coverage}
          <div class="ga-coverage-note">${ic('info')} 仅统计已登录且可归属到平台匿名标识的用户；有效兴趣分随 7 天半衰期动态变化。</div>
        </div>
        <div class="ga-segments-panel">
          <div class="ga-subtitle"><span>按主兴趣分层</span><small>${int(segments.length)} 个分群 · 点击切换</small></div>
          <div class="ga-segment-grid" role="tablist" aria-label="用户主兴趣分群">${buttons}</div>
          <div id="gaSegmentDetail">${segmentDetailHtml(selected)}</div>
        </div>
      </div>`;
  }

  function lookalikeContentHtml(data) {
    const look = data.lookalike || {};
    const categories = Array.isArray(look.byCategory) ? look.byCategory : [];
    const head = `<div class="ad-card-head ga-card-head">
        <div><p class="ad-eyebrow">LOOKALIKE INSIGHT</p><h2>${esc(look.title || '兴趣相似人群扩展')}</h2><p class="ad-card-sub">基于有效兴趣结构寻找邻近人群 · 结果仅为候选洞察，不自动投放</p></div>
        <span class="ga-pill ga-pill--teal">${ic('users')} 兴趣亲和模型</span>
      </div>`;
    if (!categories.length) return head + emptyHtml('users', '暂无相似人群扩展结果');
    const selected = categories.find((item) => item.category === view.category) || categories[0];
    const tabs = categories.map((item) => {
      const active = selected && item.category === selected.category;
      const tone = categoryTone(item.category);
      return `<button class="ga-tab ga-tab--${tone}${active ? ' is-active' : ''}" type="button" role="tab" aria-selected="${active}" data-ga-action="category" data-value="${esc(item.category)}">${esc(item.category)}<small>${int(item.seedUsers)} 种子</small></button>`;
    }).join('');
    const candidates = Array.isArray(selected && selected.candidates) ? selected.candidates : [];
    const candidateHtml = candidates.length
      ? candidates.map((candidate) => {
          const similarity = Math.max(0, Math.min(100, num(candidate.similarityPercent)));
          const tone = categoryTone(selected.category);
          return `<article class="ga-candidate-card ga-tone--${tone}">
              <div class="ga-candidate-head">
                <span class="ga-avatar ga-avatar--${avatarTone(candidate.nickname)}">${esc(firstChar(candidate.nickname))}</span>
                <div class="ga-candidate-who"><strong>${esc(candidate.nickname)}</strong><small>主兴趣 ${esc(candidate.topTag)} · Top 分 ${fixed(candidate.topScore, 2)}</small></div>
                <div class="ga-similarity"><strong>${percent(similarity)}</strong><small>兴趣相似度</small></div>
              </div>
              <progress class="ga-bar ga-bar--thin ga-progress--${tone}" max="100" value="${Math.max(1, similarity).toFixed(2)}" aria-label="${esc(candidate.nickname)} 与 ${esc(selected.category)} 兴趣相似度 ${percent(similarity)}">${similarity.toFixed(2)}%</progress>
              <p class="ga-candidate-reason">${ic('info')} ${esc(candidate.reason)}</p>
              <div class="ga-candidate-foot"><span>非种子用户 · 已自动排除</span><span class="ga-pill ga-pill--soft">扩展候选</span></div>
            </article>`;
        }).join('')
      : emptyHtml('users', '该品类暂无符合条件的扩展候选');
    return `${head}
      <div class="ga-lookalike-note">${ic('info')}<span>${esc(look.explanation || '基于用户有效兴趣结构计算相似度，仅作为人群拓展候选。')}</span></div>
      <div class="ga-lookalike-tabs" role="tablist" aria-label="相似扩展品类">${tabs}</div>
      <div class="ga-lookalike-scope">
        <span class="ga-scope-chip"><i class="ga-dot ga-dot--${categoryTone(selected.category)}"></i><small>种子用户</small><strong>${int(selected.seedUsers)} 人</strong></span>
        <span class="ga-scope-arrow">${ic('arrowRight')}</span>
        <span class="ga-scope-chip"><i class="ga-dot ga-dot--${categoryTone(selected.category)}"></i><small>扩展候选</small><strong>${int(selected.expandedCount)} 人</strong></span>
        <span class="ga-scope-caption">按「该品类有效兴趣分 ÷ 全部有效兴趣分」从高到低扩展</span>
      </div>
      <div class="ga-candidate-list">${candidateHtml}</div>`;
  }

  // ---------------------------------------------------------------------
  // Retention, experiments, traffic decisions
  // ---------------------------------------------------------------------
  function heatClass(rate) {
    const n = num(rate);
    if (n >= 90) return 'is-high';
    if (n >= 80) return 'is-mid';
    return 'is-low';
  }

  function retentionContentHtml(data) {
    const retention = data.retention || {};
    const cohorts = Array.isArray(retention.cohorts) ? retention.cohorts : [];
    const offsets = Array.isArray(retention.offsets) && retention.offsets.length ? retention.offsets : [1, 3, 7];
    const averages = retention.averages || {};
    const head = `<div class="ad-card-head ga-card-head">
        <div><p class="ad-eyebrow">COHORT RETENTION</p><h2>留存队列</h2><p class="ad-card-sub">${esc(retention.definition || '按行为活跃自然日建立队列，观察后续复访率。')}</p></div>
        <span class="ga-pill ga-pill--amber">${ic('calendar')} ${int(cohorts.length)} 个日队列</span>
      </div>`;
    if (!cohorts.length) return head + emptyHtml('calendar', '所选周期内暂无足够留存队列');
    const avgCards = offsets.map((offset, index) => {
      const avg = averages[`d${offset}`] || {};
      const tone = ['indigo', 'teal', 'amber'][index % 3];
      return `<div class="ga-retention-avg ga-retention-avg--${tone}">
          <div class="ga-retention-avg-head"><span>D${offset} 留存率</span><i class="ga-retention-dot"></i></div>
          <strong>${percent(avg.rate)}</strong>
          <p>复访 ${int(avg.retainedUsers)} / 可观察 ${int(avg.eligibleUsers)} · ${int(avg.eligibleCohorts)} 个有效队列</p>
        </div>`;
    }).join('');
    // Newest cohort first makes the "未到期" cells easy to understand.
    const ordered = cohorts.slice().reverse();
    const body = ordered.map((cohort) => {
      const total = num(cohort.activeUsers);
      const cells = offsets.map((offset) => {
        const eligible = Boolean(cohort[`eligibleD${offset}`]);
        const rate = cohort[`d${offset}Rate`];
        const retained = cohort[`d${offset}`];
        if (!eligible) return '<td><span class="ga-heat is-na">未到期</span></td>';
        const tip = `${cohort.date} 队列 · D${offset} 留存：${int(retained)} / ${int(total)} 人复访，${percent(rate)}`;
        return `<td><span class="ga-heat ${heatClass(rate)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${percent(rate)}</span></td>`;
      }).join('');
      return `<tr><th scope="row">${esc(shortDate(cohort.date))}</th><td>${int(total)}</td>${cells}</tr>`;
    }).join('');
    const columns = offsets.map((offset) => `<th scope="col">D${offset} 留存</th>`).join('');
    return `${head}
      <div class="ga-retention-avgs">${avgCards}</div>
      <div class="ga-retention-wrap">
        <table class="ga-retention-table" aria-label="按日队列留存率">
          <thead><tr><th scope="col">活跃队列</th><th scope="col">活跃用户</th>${columns}</tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="ga-retention-legend"><span>颜色越深代表留存越高</span><span><i class="ga-heat-key is-high"></i>高 ≥90%</span><span><i class="ga-heat-key is-mid"></i>中 80–90%</span><span><i class="ga-heat-key is-low"></i>待关注 &lt;80%</span><span><i class="ga-heat-key is-na"></i>未到期</span></div>`;
  }

  function liftText(value) {
    if (value === null || value === undefined) return '待积累';
    const n = Number(value);
    if (!Number.isFinite(n)) return '待积累';
    return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
  }

  function experimentsContentHtml(data) {
    const exp = data.experiments || {};
    const groups = Array.isArray(exp.groups) ? exp.groups : [];
    const config = exp.config || {};
    const totalRequests = groups.reduce((sum, group) => sum + num(group.requests), 0);
    const order = ['treatment', 'control', 'guest'];
    const sorted = groups.slice().sort((a, b) => {
      const ai = order.indexOf(a.group);
      const bi = order.indexOf(b.group);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });
    const cards = sorted.map((group) => {
      const meta = EXPERIMENT_GROUPS[group.group] || { label: group.group || '其他流量', tone: 'slate', note: '未分类流量' };
      const share = totalRequests > 0 ? (num(group.requests) / totalRequests) * 100 : 0;
      return `<article class="ga-exp-card ga-exp-card--${meta.tone}">
          <div class="ga-exp-card-head">
            <span class="ga-exp-card-title"><i class="ga-exp-dot"></i><strong>${esc(meta.label)}</strong></span>
            <span class="ga-exp-share">${percent(share)}</span>
          </div>
          <p class="ga-exp-note">${esc(meta.note)}</p>
          <div class="ga-exp-main">
            <div><small>转化率</small><strong>${percent(group.conversionRate)}</strong></div>
            <div><small>千次曝光营收</small><strong>${money(group.revenuePerMilleLi)}</strong></div>
          </div>
          <div class="ga-exp-foot"><span>请求 ${int(group.requests)}</span><span>填充 ${percent(group.fillRate)}</span><span>点击率 ${percent(group.ctr)}</span><span>成交 ${int(group.conversions)} 单</span></div>
        </article>`;
    }).join('');
    const lift = exp.lift || {};
    const cvrLift = lift.conversionRatePercent;
    const revLift = lift.revenuePerMillePercent;
    const cvrReady = cvrLift !== null && cvrLift !== undefined && Number.isFinite(Number(cvrLift));
    const revReady = revLift !== null && revLift !== undefined && Number.isFinite(Number(revLift));
    return `<div class="ad-card-head ga-card-head">
        <div><p class="ad-eyebrow">HOLDOUT EXPERIMENT</p><h2>固定灰度实验</h2><p class="ad-card-sub">登录用户按固定盐值稳定分桶 · 对照组保留观察基准，不与未登录访客混算</p></div>
        <span class="ga-pill ga-pill--violet">${ic('shield')} 灰度 ${esc(String(num(config.holdoutPercent)))}%</span>
      </div>
      <div class="ga-exp-list">${cards || emptyHtml('users', '暂无实验分组数据')}</div>
      <div class="ga-lift-grid">
        <div class="ga-lift-item">
          <small>转化率相对提升</small>
          <strong class="${cvrReady ? (num(cvrLift) >= 0 ? 'ga-positive' : 'ga-negative') : 'is-pending'}">${esc(liftText(cvrLift))}</strong>
          <span>${cvrReady ? '精准投放组相对固定灰度对照组' : '对照组尚无成交样本，暂不计算提升幅度'}</span>
        </div>
        <div class="ga-lift-item">
          <small>千次曝光营收相对提升</small>
          <strong class="${revReady ? (num(revLift) >= 0 ? 'ga-positive' : 'ga-negative') : 'is-pending'}">${esc(liftText(revLift))}</strong>
          <span>${revReady ? '精准投放组相对固定灰度对照组' : '对照组尚无营收样本，暂不计算提升幅度'}</span>
        </div>
      </div>
      ${calloutHtml('info', '实验解读', '当前仅作运营观察，不构成统计显著性结论；请继续积累对照组样本，避免用短期波动扩大结论。')}
      <div class="ga-exp-config">实验盐 <code>${esc(String(config.saltVersion || '—'))}</code> · 未登录访客不参与实验分桶</div>`;
  }

  function decisionsContentHtml(data) {
    const decisions = data.decisions || {};
    const reasons = decisions.reasons || {};
    const excluded = decisions.excluded || {};
    const config = decisions.config || {};
    const items = [
      { label: '兴趣精准匹配', value: num(reasons.targeted), tone: 'indigo' },
      { label: '无兴趣 · 兜底填充', value: num(reasons.fallback_no_interest), tone: 'teal' },
      { label: '固定灰度对照分桶', value: num(reasons.control_holdout), tone: 'violet' },
      { label: '无可用广告', value: num(reasons.no_eligible_ad), tone: 'slate' },
    ].filter((item) => item.value > 0);
    const total = items.reduce((sum, item) => sum + item.value, 0);
    const chart = deps.donutChartHtml(items, {
      format: (value) => `${int(value)} 次`,
      centerLabel: '请求总决策',
      centerValue: `${int(total)} 次`,
      ariaLabel: '广告请求流量决策构成环形图',
      emptyText: '暂无流量决策数据',
    });
    return `<div class="ad-card-head ga-card-head">
        <div><p class="ad-eyebrow">TRAFFIC DECISIONS</p><h2>流量决策构成</h2><p class="ad-card-sub">每次广告请求的填充结果追踪 · 兜底不是失败，而是可解释的流量分配</p></div></div>
      ${chart}
      <div class="ga-decision-policy">
        <span>${ic('shield')} 频控 ${int(config.frequencyCap)} 次 / ${int(config.frequencyWindowHours)}h</span>
        <span>${ic('clock')} 归因窗口 ${int(config.attributionWindowDays)} 天</span>
      </div>
      <div class="ga-decision-excluded">本周期去重/频控未计费：频控拦截 ${int(excluded.frequencyCap)} · 同会话同计划 ${int(excluded.sessionSameAd)} · 同会话同广告主 ${int(excluded.sessionSameAdvertiser)}</div>`;
  }

  // ---------------------------------------------------------------------
  // Recommendation cards and methodology
  // ---------------------------------------------------------------------
  function recommendationsHtml(recommendations) {
    const list = Array.isArray(recommendations) ? recommendations : [];
    const cards = list.map((rec) => {
      const meta = REC_TONES[rec.tone] || { tone: 'indigo', label: '运营建议', icon: 'spark' };
      const high = rec.priority === '高';
      return `<article class="ga-rec-card ga-tone--${meta.tone}">
          <div class="ga-rec-top">
            <span class="ga-rec-icon">${ic(rec.icon || meta.icon)}</span>
            <span class="ga-rec-kind">${esc(meta.label)}</span>
            <span class="ga-priority ${high ? 'ga-priority--high' : 'ga-priority--mid'}">${esc(rec.priority || '中')}优先级</span>
          </div>
          <h3>${esc(rec.title)}</h3>
          <div class="ga-rec-metric"><small>关键指标</small><strong>${esc(rec.metric)}</strong></div>
          <div class="ga-rec-block"><span>数据依据</span><p>${esc(rec.evidence)}</p></div>
          <div class="ga-rec-block ga-rec-action"><span>建议动作</span><p>${esc(rec.action)}</p></div>
        </article>`;
    }).join('');
    return `<div class="ga-section-head"><div><p class="ad-eyebrow">NEXT BEST ACTIONS</p><h2>下一步增长行动</h2><p>依据当前周期的真实表现生成策略建议，按优先级排列；请结合商品毛利、库存与业务目标判断。</p></div><span class="ga-pill ga-pill--soft">仅作运营参考 · 不自动执行</span></div>
      <div class="ga-rec-grid ad-stagger-list">${cards || emptyHtml('spark', '暂无本期运营建议')}</div>`;
  }

  function glossaryHtml(data) {
    const retention = data.retention || {};
    const decisions = data.decisions || {};
    const cfg = decisions.config || {};
    const expCfg = data.experiments && data.experiments.config ? data.experiments.config : {};
    const attributionDays = num(cfg.attributionWindowDays, 7);
    const entries = [
      ['归因成交额 / 实付额', `归因成交额统计有效广告点击归因窗口（${attributionDays} 天）内产生的订单金额，实付额为其中已支付口径；与财务收入、净利润不同。`],
      ['广告消耗与分成', '广告消耗为周期内有效曝光 CPM 与有效点击 CPC 扣费合计，包含平台服务费；平台服务费与媒体收入之和等于广告消耗。'],
      ['ROAS / ROI', 'ROAS = 归因成交额 ÷ 广告消耗；ROI =（归因成交额 − 广告消耗）÷ 广告消耗 × 100%。两者均未扣除商品成本、履约费用等，不代表净利润。'],
      ['CPM / CPC / CPA', '平均 CPM = 消耗 ÷ 有效曝光 × 1000；平均 CPC = 消耗 ÷ 有效点击；CPA = 消耗 ÷ 归因成交订单数；RPM = 归因成交额 ÷ 有效曝光 × 1000。'],
      ['点击率 / 转化率', 'CTR = 有效点击 ÷ 有效曝光；转化率 = 归因成交订单数 ÷ 有效点击。无效或重复事件已在计费前剔除。'],
      ['留存口径', retention.definition || '以每个自然日行为活跃用户为队列，观察 D1 / D3 / D7 是否复访；未到观察日的队列不参与均值。'],
      ['相似扩展与策略建议', '人群分层与相似度仅基于平台内有效兴趣分，不读取外部身份数据；建议由当前周期指标按规则生成，不应视为效果保证或自动投放指令。'],
      ['固定灰度实验', `登录用户按盐值 ${expCfg.saltVersion || '固定盐'} 和实验灰度 ${num(expCfg.holdoutPercent)}% 稳定分桶；未登录访客不计入实验。当前 lift 无显著性或因果结论，样本不足时显示“待积累”。`],
    ];
    const content = entries.map(([title, text]) => `<div class="ga-glossary-item"><strong>${esc(title)}</strong><p>${esc(text)}</p></div>`).join('');
    return `<details class="ad-card ga-glossary">
        <summary><span class="ga-glossary-title">${ic('info')} 指标口径与实验说明</span><span class="ga-glossary-hint">展开查看 <span class="ga-glossary-chev">${ic('chevron')}</span></span></summary>
        <div class="ga-glossary-grid">${content}</div>
      </details>`;
  }

  // ---------------------------------------------------------------------
  // Page composition
  // ---------------------------------------------------------------------
  function pageHtml(data) {
    return `<div class="ga-page">
        ${headerHtml()}
        ${heroHtml(data)}
        ${kpiGridHtml(data.stats || {})}
        <div class="ga-grid ga-grid--hero">
          <section class="ad-card ga-card ga-funnel-card">
            <div class="ad-card-head ga-card-head"><div><p class="ad-eyebrow">CONVERSION FUNNEL</p><h2>全链路转化漏斗</h2><p class="ad-card-sub">请求 → 填充 → 有效曝光 → 有效点击 → 归因成交 · 悬停进度条查看转化明细</p></div><span class="ga-pill ga-pill--indigo">${ic('chart')} 同周期累计</span></div>
            ${funnelContentHtml(data.funnel)}
          </section>
          <section class="ad-card ga-card ga-trend-card" id="gaTrendPanel">${trendContentHtml(data)}</section>
        </div>
        <div class="ga-grid">
          <section class="ad-card ga-card ga-category-card">
            <div class="ad-card-head ga-card-head"><div><p class="ad-eyebrow">CATEGORY GROWTH</p><h2>品类增长矩阵</h2><p class="ad-card-sub">按消耗规模排序 · 对照成交额、ROAS 与转化率找到下一条增长曲线</p></div><span class="ga-pill ga-pill--indigo">${int((data.byCategory || []).length)} 个品类</span></div>
            ${categoryMatrixHtml(data.byCategory)}
          </section>
          <section class="ad-card ga-card ga-advertiser-card">
            <div class="ad-card-head ga-card-head"><div><p class="ad-eyebrow">ADVERTISER VALUE</p><h2>广告主价值榜</h2><p class="ad-card-sub">按周期归因成交额排序 · 观察预算贡献与回报效率</p></div><span class="ga-pill ga-pill--amber">${ic('store')} ${int((data.advertisers || []).length)} 家店铺</span></div>
            ${advertiserBoardHtml(data.advertisers)}
          </section>
        </div>
        <section class="ad-card ga-card ga-ads-card" id="gaAdsPanel">${adsContentHtml(data)}</section>
        <div class="ga-grid">
          <section class="ad-card ga-card ga-audience-card" id="gaAudiencePanel">${audienceContentHtml(data)}</section>
          <section class="ad-card ga-card ga-lookalike-card" id="gaLookalikePanel">${lookalikeContentHtml(data)}</section>
        </div>
        <div class="ga-grid ga-grid--bottom">
          <section class="ad-card ga-card ga-retention-card">${retentionContentHtml(data)}</section>
          <div class="ga-stack">
            <section class="ad-card ga-card ga-experiment-card">${experimentsContentHtml(data)}</section>
            <section class="ad-card ga-card ga-decisions-card">${decisionsContentHtml(data)}</section>
          </div>
        </div>
        <section class="ga-recommendations">${recommendationsHtml(data.recommendations)}</section>
        <div class="ga-page-foot"><span>${ic('clock')} 数据更新于 ${esc(generatedText())} · 周期 ${esc(rangeText(data.range))}</span><span>数据范围：WX 广告平台独立数据库 · 只读分析视图</span></div>
        ${glossaryHtml(data)}
      </div>`;
  }

  function errorPageHtml(requestedRange, res) {
    const message = (res && ((res.data && res.data.message) || res.message)) || '经营分析数据加载失败，请稍后重试。';
    return `${headerHtml()}
      <div class="ad-card ga-error" role="alert">${ic('error')}<div><h2>暂时无法载入经营分析</h2><p>${esc(message)}</p><button class="ad-btn ad-btn--primary" type="button" data-action="refresh-page">${ic('refresh')} 重新加载</button></div></div>`;
  }

  // ---------------------------------------------------------------------
  // Local interactions (no extra API calls: view projections are local)
  // ---------------------------------------------------------------------
  function replacePanel(id, html) {
    const host = document.getElementById(id);
    if (host) host.innerHTML = html;
  }

  document.addEventListener('click', (event) => {
    if (!payload || !deps || !(event.target instanceof Element)) return;
    const actionEl = event.target.closest('[data-ga-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.gaAction;
    if (action === 'trend') {
      const next = actionEl.dataset.value;
      if (!TREND_MODES[next] || next === view.trend) return;
      view.trend = next;
      replacePanel('gaTrendPanel', trendContentHtml(payload));
      return;
    }
    if (action === 'segment') {
      const next = actionEl.dataset.value;
      const exists = payload.audience && Array.isArray(payload.audience.segments) && payload.audience.segments.some((item) => item.tag === next);
      if (!exists || next === view.segment) return;
      view.segment = next;
      replacePanel('gaAudiencePanel', audienceContentHtml(payload));
      return;
    }
    if (action === 'category') {
      const next = actionEl.dataset.value;
      const exists = payload.lookalike && Array.isArray(payload.lookalike.byCategory) && payload.lookalike.byCategory.some((item) => item.category === next);
      if (!exists || next === view.category) return;
      view.category = next;
      replacePanel('gaLookalikePanel', lookalikeContentHtml(payload));
    }
  });

  document.addEventListener('change', (event) => {
    if (!payload || !deps || !(event.target instanceof Element)) return;
    const select = event.target.closest('select[data-ga-select="ad-sort"]');
    if (!select) return;
    const next = select.value;
    if (!AD_SORTS[next]) return;
    view.adSort = next;
    replacePanel('gaAdsPanel', adsContentHtml(payload));
    const panel = document.getElementById('gaAdsPanel');
    const restored = panel ? panel.querySelector('select[data-ga-select="ad-sort"]') : null;
    if (restored) restored.focus({ preventScroll: true });
  });

  document.addEventListener('pointermove', (event) => {
    if (!(event.target instanceof Element)) return hideTip();
    const target = event.target.closest('[data-tip]');
    if (!target) return hideTip();
    showTip(target.getAttribute('data-tip'), event.clientX, event.clientY);
  }, { passive: true });

  document.addEventListener('pointerdown', hideTip, { passive: true });
  document.addEventListener('focusin', (event) => {
    if (!(event.target instanceof Element)) return;
    const target = event.target.closest('[data-tip]');
    if (!target) return;
    const rect = target.getBoundingClientRect();
    showTip(target.getAttribute('data-tip'), rect.left + rect.width / 2, rect.top + 12);
  });
  document.addEventListener('focusout', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-tip]')) hideTip();
  });
  window.addEventListener('scroll', hideTip, true);
  window.addEventListener('resize', hideTip);

  async function render(seq, ctx) {
    deps = ctx || {};
    const serial = ++requestSerial;
    payload = null;
    hideTip();
    const params = new URLSearchParams(window.location.search);
    // The URL is the source of truth for history navigation: a missing or
    // unsupported range falls back to the default rather than a previous tab.
    const requested = RANGE_META[params.get('range') || ''] ? params.get('range') : '14d';
    // Keep the range tabs in sync even when the request fails or is aborted.
    view.range = requested;
    let res;
    try {
      res = await deps.api(`/api/ad/admin/analytics?range=${encodeURIComponent(requested)}`);
    } catch (error) {
      res = { ok: false, status: 0, data: { message: '网络异常，无法获取经营分析数据。' } };
    }
    if (res.status === 401 || res.status === 403) return deps.sessionLost();
    if (serial !== requestSerial) return null;
    if (!res.ok || !res.data || res.data.ok !== true) return errorPageHtml(requested, res);
    payload = res.data;
    view.range = payload.range && RANGE_META[payload.range.range] ? payload.range.range : requested;
    resolveSelections(payload);
    const html = pageHtml(payload);
    window.requestAnimationFrame(animateKpiNumbers);
    return html;
  }

  window.WXGrowth = { render };
})();
