import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Megaphone, X } from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../context/AppContext.jsx';

const REQUEST_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

// 登录回跳后应用会清理地址栏查询参数并立即重挂载页面。复用极短时间内的同一次
// 广告请求（同一身份、同一广告位、同一内容），避免为同一次展示重复占用广告请求
// 与生成多个 requestId；不同用户 / 不同视频 / 过期后仍各自独立请求。
const SERVED_CACHE_TTL_MS = 800;
const servedCache = new Map();

function requestServedAd(slotCode, cacheKey) {
  const key = `${slotCode}|${cacheKey}`;
  const existing = servedCache.get(key);
  if (existing && (existing.pending || Date.now() - existing.settledAt < SERVED_CACHE_TTL_MS)) {
    return existing.promise;
  }
  const entry = { pending: true, settledAt: 0, promise: null };
  entry.promise = api.ads.serve(slotCode).then(
    (data) => {
      entry.pending = false;
      entry.settledAt = Date.now();
      return data;
    },
    (error) => {
      if (servedCache.get(key) === entry) servedCache.delete(key);
      throw error;
    }
  );
  servedCache.set(key, entry);
  return entry.promise;
}

function normalizeAd(data) {
  if (!data || data.filled !== true) return null;
  const requestId = typeof data.requestId === 'string' ? data.requestId : '';
  if (!REQUEST_ID_RE.test(requestId)) return null;
  const nested = data.ad && typeof data.ad === 'object' ? data.ad : {};
  const title = String(data.title || nested.title || '').trim();
  const copy = String(data.copy || nested.copy || '').trim();
  const imageUrl = String(data.imageUrl || nested.imageUrl || '').trim();
  if (!title || !copy) return null;
  if (imageUrl && !/^(https?:\/\/|\/(?!\/))/i.test(imageUrl)) return null;
  return {
    requestId,
    title,
    copy,
    imageUrl,
    ctaLabel: String(data.ctaLabel || nested.ctaLabel || '去看看').trim().slice(0, 16) || '去看看',
    sponsorName: String(data.sponsorName || nested.sponsorName || '').trim(),
    category: String(nested.category || data.category || '').trim(),
    tags: Array.isArray(nested.tags) ? nested.tags.filter((tag) => typeof tag === 'string').slice(0, 8) : [],
  };
}

/**
 * 映刻媒体端广告位。
 * 请求/曝光/点击全部经由映刻自己的 /api/ads/* 代理，浏览器不接触 WX 会员密钥。
 * WX 不可用、无填充或接口异常时保持安静，不打断映刻正常内容体验。
 */
export default function AdSlot({ slotCode, variant = 'feed', placementKey = '' }) {
  const { user, authReady } = useApp();
  const [ad, setAd] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const cardRef = useRef(null);
  const mountedRef = useRef(true);
  const impressionReportedRef = useRef(false);
  const impressionInFlightRef = useRef(false);
  const impressionRetryRef = useRef(null);
  const adRef = useRef(null);
  adRef.current = dismissed ? null : ad;

  useEffect(() => {
    let active = true;
    setAd(null);
    setDismissed(false);
    setImageFailed(false);
    impressionReportedRef.current = false;
    impressionInFlightRef.current = false;
    window.clearTimeout(impressionRetryRef.current);

    // 先等待会话恢复完成：直接带回跳参数时，浏览器 Cookie 已能通过后端鉴权，
    // 而 React 的 user 仍可能在首帧为 null。若此时按“游客”先请求一次，随后
    // user 恢复又请求一次，就会把同一次页面访问误算成两次广告请求。
    if (!authReady) {
      return () => {
        active = false;
      };
    }
    const identity = user?.id == null ? 'guest' : `user:${user.id}`;
    requestServedAd(slotCode, `${identity}|${placementKey}`)
      .then((data) => {
        if (!active) return;
        setAd(normalizeAd(data));
      })
      .catch((error) => {
        if (!active) return;
        setAd(null);
      });
    return () => {
      active = false;
    };
  }, [slotCode, user?.id, placementKey, authReady]);

  useEffect(
    () => () => {
      mountedRef.current = false;
      window.clearTimeout(impressionRetryRef.current);
    },
    []
  );

  const reportImpression = useCallback(async () => {
    const current = adRef.current;
    if (!current || impressionReportedRef.current || impressionInFlightRef.current) return;
    impressionInFlightRef.current = true;
    try {
      const result = await api.ads.impression(current.requestId, { keepalive: true });
      if (result?.ok || result?.duplicate) impressionReportedRef.current = true;
    } catch {
      // 网络短暂波动时允许在用户仍停留于广告位的情况下重试一次。
      window.clearTimeout(impressionRetryRef.current);
      if (mountedRef.current) {
        impressionRetryRef.current = window.setTimeout(() => {
          if (adRef.current?.requestId === current.requestId && !impressionReportedRef.current) {
            void reportImpression();
          }
        }, 2200);
      }
    } finally {
      impressionInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!ad || dismissed) return undefined;
    const node = cardRef.current;
    if (!node) return undefined;

    let timer = null;
    let disposed = false;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!disposed) void reportImpression();
      }, 650);
    };
    const cancel = () => window.clearTimeout(timer);

    if (typeof IntersectionObserver === 'undefined') {
      schedule();
      return () => {
        disposed = true;
        cancel();
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry?.isIntersecting && entry.intersectionRatio >= 0.5) schedule();
        else cancel();
      },
      { threshold: [0, 0.35, 0.5, 0.75] }
    );
    observer.observe(node);
    return () => {
      disposed = true;
      cancel();
      observer.disconnect();
    };
  }, [ad, dismissed, reportImpression]);

  if (!ad || dismissed) return null;

  const returnTo = `${window.location.pathname}${window.location.search}`;
  const clickHref = api.ads.clickUrl(ad.requestId, returnTo);
  const handleClick = () => {
    if (!impressionReportedRef.current) void reportImpression();
  };
  const dismiss = (event) => {
    event.preventDefault();
    event.stopPropagation();
    window.clearTimeout(impressionRetryRef.current);
    setDismissed(true);
  };
  const hasImage = Boolean(ad.imageUrl) && !imageFailed;
  const media = hasImage ? (
    <img src={ad.imageUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} />
  ) : (
    <span className="ad-media-placeholder" aria-hidden="true">
      <Megaphone size={24} />
    </span>
  );
  const dataProps = { 'data-ad-slot': slotCode, 'data-ad-request': ad.requestId };

  if (variant === 'discover') {
    return (
      <article ref={cardRef} className="ad-slot ad-slot-discover" {...dataProps} aria-label="赞助推荐广告">
        <a className="ad-discover-link" href={clickHref} onClick={handleClick} aria-label={`赞助推荐：${ad.title}，点击查看`}>
          <div className="ad-discover-cover">
            {media}
            <span className="ad-discover-shade" aria-hidden="true" />
            <span className="ad-label ad-label-on-image"><Megaphone size={11} />赞助推荐</span>
            <span className="ad-discover-cta">{ad.ctaLabel}<ArrowUpRight size={14} /></span>
          </div>
          <div className="ad-discover-info">
            <strong className="ad-discover-title" title={ad.title}>{ad.title}</strong>
            <p className="ad-discover-copy">{ad.copy}</p>
            <div className="ad-discover-meta">
              <span className="ad-discover-sponsor">{ad.sponsorName || '映刻精选推广'}</span>
              {ad.category && <span className="ad-discover-cat">{ad.category}</span>}
            </div>
          </div>
        </a>
        <button type="button" className="ad-dismiss ad-dismiss-discover" onClick={dismiss} aria-label="关闭此广告" title="关闭广告">
          <X size={14} />
        </button>
      </article>
    );
  }

  if (variant === 'banner') {
    return (
      <aside ref={cardRef} className="ad-slot ad-slot-banner" {...dataProps} aria-label="首页横幅广告">
        <a className="ad-banner-link" href={clickHref} onClick={handleClick} aria-label={`广告：${ad.title}，点击查看`}>
          <span className="ad-banner-cover">{media}</span>
          <span className="ad-banner-body">
            <span className="ad-banner-eyebrow">
              <span className="ad-label"><Megaphone size={11} />广告</span>
              <span className="ad-banner-sponsor">{ad.sponsorName || '映刻精选推广'}</span>
              {ad.category && <span className="ad-banner-cat">{ad.category}</span>}
            </span>
            <span className="ad-banner-line">
              <strong className="ad-banner-title">{ad.title}</strong>
              <span className="ad-banner-copy">{ad.copy}</span>
            </span>
          </span>
          <span className="ad-banner-cta">{ad.ctaLabel}<ArrowUpRight size={14} /></span>
        </a>
        <button type="button" className="ad-dismiss ad-dismiss-banner" onClick={dismiss} aria-label="关闭此广告" title="关闭广告">
          <X size={14} />
        </button>
      </aside>
    );
  }

  return (
    <aside ref={cardRef} className="ad-slot ad-slot-feed" {...dataProps} aria-label="信息流广告">
      <a className="ad-feed-link" href={clickHref} onClick={handleClick} aria-label={`广告：${ad.title}，点击查看`}>
        <span className="ad-feed-cover">{media}</span>
        <span className="ad-feed-body">
          <span className="ad-feed-eyebrow">
            <span className="ad-label"><Megaphone size={11} />赞助内容</span>
            <span className="ad-feed-sponsor">{ad.sponsorName || '映刻精选推广'}</span>
          </span>
          <strong className="ad-feed-title">{ad.title}</strong>
          <span className="ad-feed-copy">{ad.copy}</span>
          <span className="ad-feed-foot">
            {ad.category && <span className="ad-feed-cat">{ad.category}</span>}
            <span className="ad-feed-cta">{ad.ctaLabel}<ArrowUpRight size={12} /></span>
          </span>
        </span>
      </a>
      <button type="button" className="ad-dismiss ad-dismiss-feed" onClick={dismiss} aria-label="关闭此广告" title="关闭广告">
        <X size={13} />
      </button>
    </aside>
  );
}
