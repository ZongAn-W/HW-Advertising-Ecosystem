import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Heart,
  LoaderCircle,
  LogIn,
  MapPin,
  MessageCircle,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Star,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../context/AppContext.jsx';
import Avatar from '../components/Avatar.jsx';
import AdSlot from '../components/AdSlot.jsx';
import CommentsDrawer from '../components/CommentsDrawer.jsx';
import { formatCount, relativeTime } from '../utils.js';

const PAGE_SIZE = 8;
const SOUND_KEY = 'yingke_sound_on';

function readSoundPreference() {
  try {
    return window.sessionStorage.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}

function saveSoundPreference(value) {
  try {
    window.sessionStorage.setItem(SOUND_KEY, value ? '1' : '0');
  } catch {
    // 隐私模式下忽略存储异常
  }
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) throw new Error('copy failed');
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// FeelCurve · 点赞粒子爆发（like-burst）：16 颗粒子，长短轨迹交错。
const LIKE_PARTICLES = Array.from({ length: 16 }, (_, index) => {
  const angle = (Math.PI * 2 * index) / 16 - Math.PI / 2;
  const distance = index % 2 === 0 ? 92 : 92 * 0.76;
  const colors = ['#ff4d6d', '#ffd166', '#7df9ff', '#ffffff', '#ff8a5b', '#ff5fa2'];
  return {
    dx: Math.cos(angle) * distance,
    dy: Math.sin(angle) * distance,
    color: colors[index % colors.length],
    size: index % 2 === 0 ? 5.5 : 4,
  };
});

export default function FeedPage() {
  const { user, openAuth, notify } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const tab = location.pathname === '/following' ? 'following' : 'recommend';

  const [items, setItems] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');

  const [soundOn, setSoundOn] = useState(readSoundPreference);
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [mediaError, setMediaError] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [heartBursts, setHeartBursts] = useState([]);
  const [likeBump, setLikeBump] = useState(false);
  const [likeBurstId, setLikeBurstId] = useState(0);
  const [likeBurstActive, setLikeBurstActive] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const videoRef = useRef(null);
  const stageRef = useRef(null);
  const requestSeq = useRef(0);
  const pageRef = useRef(0);
  const activeIdRef = useRef(null);
  const loadingMoreRef = useRef(false);
  const focusRef = useRef(new URLSearchParams(window.location.search).get('v'));
  const viewedRef = useRef(new Set());
  const wheelLockRef = useRef(0);
  const touchStartRef = useRef(null);
  const clickTimerRef = useRef(null);
  const likeBusyRef = useRef(false);
  const favoriteBusyRef = useRef(false);
  const followBusyRef = useRef(false);
  const burstSeq = useRef(0);
  const soundOnRef = useRef(soundOn);

  soundOnRef.current = soundOn;
  activeIdRef.current = activeId;

  useEffect(() => {
    if (!likeBurstActive) return undefined;
    const timer = window.setTimeout(() => setLikeBurstActive(false), 660);
    return () => window.clearTimeout(timer);
  }, [likeBurstActive, likeBurstId]);

  useEffect(() => {
    setLikeBurstActive(false);
  }, [activeId]);

  const activeIndex = items.findIndex((item) => item.id === activeId);
  const active = activeIndex >= 0 ? items[activeIndex] : null;

  const patchItem = useCallback((id, patch) => {
    setItems((previous) => previous.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const loadFirstPage = useCallback(
    async (focusId) => {
      const seq = ++requestSeq.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setHasMore(false);
      setError('');

      if (tab === 'following' && !user) {
        pageRef.current = 0;
        setItems([]);
        setActiveId(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        let focusVideo = null;
        if (focusId) {
          try {
            const detail = await api.videos.get(focusId);
            focusVideo = detail?.video || null;
          } catch {
            focusVideo = null;
          }
        }
        const data = await api.videos.list({ tab, page: 1, limit: PAGE_SIZE });
        if (seq !== requestSeq.current) return;
        let list = Array.isArray(data?.items) ? data.items : [];
        if (focusVideo) {
          list = [focusVideo, ...list.filter((item) => item.id !== focusVideo.id)];
        }
        pageRef.current = 1;
        setItems(list);
        setHasMore(Boolean(data?.hasMore));
        const remembered = activeIdRef.current;
        const preferred = focusVideo
          ? focusVideo.id
          : remembered && list.some((item) => item.id === remembered)
            ? remembered
            : list[0]?.id ?? null;
        if (preferred !== activeIdRef.current) activeIdRef.current = preferred;
        setActiveId(preferred);
      } catch (requestError) {
        if (seq !== requestSeq.current) return;
        setItems([]);
        setActiveId(null);
        setError(requestError.message || '视频加载失败，请稍后再试');
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [tab, user]
  );

  useEffect(() => {
    setCommentsOpen(false);
    setHeartBursts([]);
    const pendingFocus = focusRef.current;
    focusRef.current = null;
    loadFirstPage(pendingFocus);
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || loading || !hasMore || tab === 'following') return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const nextPage = pageRef.current + 1;
    try {
      const data = await api.videos.list({ tab, page: nextPage, limit: PAGE_SIZE });
      const fresh = Array.isArray(data?.items) ? data.items : [];
      pageRef.current = nextPage;
      setItems((previous) => {
        const existing = new Set(previous.map((item) => item.id));
        return [...previous, ...fresh.filter((item) => !existing.has(item.id))];
      });
      setHasMore(Boolean(data?.hasMore));
    } catch (requestError) {
      notify(requestError.message || '加载更多失败', 'error');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, loading, notify, tab]);

  useEffect(() => {
    if (!active || loading || !hasMore) return;
    if (activeIndex >= items.length - 2) loadMore();
  }, [active, activeIndex, items.length, hasMore, loading, loadMore]);

  // 切换视频时：重置状态 + 自动播放（若浏览器拦截有声自动播放，则回退为静音播放）
  useEffect(() => {
    if (!active?.id) return undefined;
    let cancelled = false;
    setPaused(false);
    setWaiting(true);
    setMediaError(false);
    setProgress(0);
    setDuration(active.duration || 0);
    setHeartBursts([]);

    const video = videoRef.current;
    if (!video) return undefined;
    video.muted = !soundOnRef.current;

    const attempt = () => {
      if (cancelled || videoRef.current !== video) return;
      const promise = video.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          if (cancelled || videoRef.current !== video) return;
          if (!video.muted) {
            video.muted = true;
            soundOnRef.current = false;
            setSoundOn(false);
            saveSoundPreference(false);
            const retry = video.play();
            if (retry && typeof retry.catch === 'function') {
              retry.catch(() => {
                if (!cancelled) setPaused(true);
              });
            }
          } else {
            setPaused(true);
          }
        });
      }
    };
    const timer = window.setTimeout(attempt, 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active?.id]);

  // 记录观看量（同一次进入页面内每个视频只计一次）
  useEffect(() => {
    if (!active?.id) return;
    const id = active.id;
    if (viewedRef.current.has(id)) return;
    viewedRef.current.add(id);
    api.videos
      .view(id)
      .then((data) => {
        if (typeof data?.viewsCount === 'number') patchItem(id, { viewsCount: data.viewsCount });
      })
      .catch(() => {
        viewedRef.current.delete(id);
      });
  }, [active?.id, patchItem]);

  // 同步地址栏 ?v=，方便复制分享
  useEffect(() => {
    if (!active?.id) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('v') !== String(active.id)) {
        url.searchParams.set('v', String(active.id));
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
      }
    } catch {
      // 忽略 history 异常
    }
  }, [active?.id, tab]);

  // 离开页面时清理双击计时器
  useEffect(
    () => () => {
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    },
    []
  );

  const persistSound = (value) => {
    saveSoundPreference(value);
  };

  const enableSound = () => {
    // ref 同步更新：避免 240ms 延迟的单击回调读到旧值
    soundOnRef.current = true;
    setSoundOn(true);
    persistSound(true);
    const video = videoRef.current;
    if (video) {
      video.muted = false;
      if (video.paused) {
        video.play().catch(() => {
          video.muted = true;
          soundOnRef.current = false;
          setSoundOn(false);
          persistSound(false);
          setPaused(true);
        });
      }
    }
  };

  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (mediaError) {
      setMediaError(false);
      setWaiting(true);
      video.load();
      video.play().catch(() => setPaused(true));
      return;
    }
    if (!soundOnRef.current) {
      enableSound();
      return;
    }
    if (video.paused) {
      video.play().catch(() => setPaused(true));
    } else {
      video.pause();
    }
  };

  const toggleMute = (event) => {
    event?.stopPropagation();
    const video = videoRef.current;
    if (soundOnRef.current) {
      soundOnRef.current = false;
      setSoundOn(false);
      persistSound(false);
      if (video) video.muted = true;
    } else {
      enableSound();
    }
  };

  const go = useCallback(
    (delta) => {
      if (!items.length) return;
      const next = activeIndex + delta;
      if (next < 0) return;
      if (next >= items.length) {
        if (hasMore) loadMore();
        return;
      }
      if (clickTimerRef.current) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
      setCommentsOpen(false);
      setActiveId(items[next].id);
    },
    [activeIndex, hasMore, items, loadMore]
  );

  const handleWheel = (event) => {
    if (commentsOpen) return;
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (Math.abs(delta) < 16) return;
    const now = Date.now();
    if (now - wheelLockRef.current < 520) return;
    wheelLockRef.current = now;
    go(delta > 0 ? 1 : -1);
  };

  const handleTouchStart = (event) => {
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || commentsOpen) return;
    const touch = event.changedTouches[0];
    const dy = start.y - touch.clientY;
    const dx = Math.abs(start.x - touch.clientX);
    if (Math.abs(dy) > 56 && Math.abs(dy) > dx * 1.4) go(dy > 0 ? 1 : -1);
  };

  // 键盘：↑/↓ 切换，空格播放/暂停
  useEffect(() => {
    const onKeyDown = (event) => {
      if (commentsOpen) return;
      const target = event.target;
      const tagName = target?.tagName;
      if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || target?.isContentEditable) return;
      if (event.key === 'ArrowDown' || event.key === 'PageDown') {
        event.preventDefault();
        go(1);
      } else if (event.key === 'ArrowUp' || event.key === 'PageUp') {
        event.preventDefault();
        go(-1);
      } else if (event.key === ' ' || event.code === 'Space') {
        // 聚焦在按钮 / 链接上时，把空格留给控件自身的默认行为（如打开评论、点赞）
        if (tagName === 'BUTTON' || tagName === 'A' || target?.getAttribute?.('role') === 'button') return;
        event.preventDefault();
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) togglePlayback();
        else video.pause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleVideoClick = () => {
    if (clickTimerRef.current) return;
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      togglePlayback();
    }, 240);
  };

  const spawnHearts = (event) => {
    const rect = stageRef.current?.getBoundingClientRect();
    let baseX = 46;
    let baseY = 46;
    if (event && rect && event.clientX && event.clientY) {
      baseX = clamp(((event.clientX - rect.left) / rect.width) * 100, 14, 84);
      baseY = clamp(100 - ((event.clientY - rect.top) / rect.height) * 100, 14, 86);
    }
    const batch = [0, 1, 2].map((index) => ({
      id: ++burstSeq.current,
      x: clamp(baseX + (index - 1) * 8 + (Math.random() * 6 - 3), 8, 92),
      y: clamp(baseY + index * 3, 8, 90),
      rotate: Math.round(Math.random() * 36 - 18),
      scale: 0.82 + Math.random() * 0.36,
      delay: index * 55,
    }));
    setHeartBursts((previous) => [...previous.slice(-9), ...batch]);
    const ids = new Set(batch.map((item) => item.id));
    window.setTimeout(() => {
      setHeartBursts((previous) => previous.filter((item) => !ids.has(item.id)));
    }, 1050);
  };

  const handleLike = async (forceLike, event) => {
    if (!active) return;
    const video = active;
    if (!user) {
      openAuth('login');
      return;
    }
    if (forceLike) {
      if (video.isLiked) {
        spawnHearts(event);
        return;
      }
    } else if (likeBusyRef.current) {
      return;
    }
    if (likeBusyRef.current) return;
    likeBusyRef.current = true;
    // 单击点赞只播放按钮周围的粒子；双击画面才触发铺满屏幕的大爱心。
    if (!video.isLiked && forceLike) spawnHearts(event);
    try {
      const data = await api.videos.like(video.id);
      patchItem(video.id, { isLiked: Boolean(data.liked), likeCount: data.likeCount });
      if (data.liked) {
        setLikeBump(true);
        setLikeBurstId((previous) => previous + 1);
        setLikeBurstActive(true);
        window.setTimeout(() => setLikeBump(false), 360);
      } else {
        setLikeBurstActive(false);
      }
    } catch (requestError) {
      if (requestError.status === 401) openAuth('login');
      notify(requestError.message || '点赞失败，请稍后再试', 'error');
    } finally {
      likeBusyRef.current = false;
    }
  };

  const handleVideoDoubleClick = (event) => {
    if (event.target?.closest?.('a,button')) return;
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    handleLike(true, event);
  };

  const handleFavorite = async () => {
    if (!active) return;
    const video = active;
    if (!user) {
      openAuth('login');
      return;
    }
    if (favoriteBusyRef.current) return;
    favoriteBusyRef.current = true;
    try {
      const data = await api.videos.favorite(video.id);
      patchItem(video.id, { isFavorited: Boolean(data.favorited), favoriteCount: data.favoriteCount });
      notify(data.favorited ? '已收藏，随时回来再看' : '已取消收藏', 'success');
    } catch (requestError) {
      if (requestError.status === 401) openAuth('login');
      notify(requestError.message || '收藏失败，请稍后再试', 'error');
    } finally {
      favoriteBusyRef.current = false;
    }
  };

  const handleFollow = async () => {
    if (!active) return;
    const author = active.author;
    if (!user) {
      openAuth('login');
      return;
    }
    if (user.id === author.id || followBusyRef.current) return;
    followBusyRef.current = true;
    setFollowBusy(true);
    try {
      const data = await api.users.follow(author.id);
      setItems((previous) =>
        previous.map((item) =>
          item.author?.id === author.id ? { ...item, isFollowing: Boolean(data.following) } : item
        )
      );
      notify(data.following ? `已关注 @${author.nickname}` : `已取消关注 @${author.nickname}`, 'success');
    } catch (requestError) {
      if (requestError.status === 401) openAuth('login');
      notify(requestError.message || '关注操作失败', 'error');
    } finally {
      followBusyRef.current = false;
      setFollowBusy(false);
    }
  };

  const handleShare = async () => {
    if (!active) return;
    const video = active;
    const link = `${window.location.origin}/?v=${encodeURIComponent(video.id)}`;
    // 桌面端（包括带 Web Share API 的 Edge）直接复制链接，行为更可控；
    // 触屏 / 移动端才唤起系统原生分享面板。
    const preferNativeShare =
      typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches;
    try {
      if (preferNativeShare) {
        await navigator.share({ title: `映刻 · ${video.title}`, text: `来看看 @${video.author.nickname} 的这条视频`, url: link });
      } else {
        await copyText(link);
        notify('视频链接已复制，快去分享给朋友吧', 'success');
      }
    } catch (shareError) {
      if (shareError?.name === 'AbortError') return;
      try {
        await copyText(link);
        notify('视频链接已复制，快去分享给朋友吧', 'success');
      } catch {
        notify('复制失败，请手动复制浏览器地址栏链接', 'error');
        return;
      }
    }
    try {
      const data = await api.videos.share(video.id);
      patchItem(video.id, { shareCount: data.shareCount });
    } catch {
      // 分享次数统计失败不影响分享流程
    }
  };

  const handleSeek = (event) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    video.currentTime = ratio * video.duration;
    setProgress(ratio);
  };

  const openComments = useCallback(() => setCommentsOpen(true), []);
  const closeComments = useCallback(() => setCommentsOpen(false), []);
  const handleCommentCountChange = useCallback(
    (count) => {
      if (activeIdRef.current) patchItem(activeIdRef.current, { commentCount: count });
    },
    [patchItem]
  );

  const progressPercent = Math.min(100, Math.max(0, progress * 100));
  const isGuestFollowing = tab === 'following' && !user;
  const nextDisabled = loading || !active || (activeIndex >= items.length - 1 && !hasMore);

  return (
    <div className="feed-page">
      <div className="feed-tabs" role="tablist" aria-label="视频流切换">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'recommend'}
          className={`feed-tab ${tab === 'recommend' ? 'active' : ''}`}
          onClick={() => tab !== 'recommend' && navigate('/')}
        >
          <Compass size={17} />
          推荐
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'following'}
          className={`feed-tab ${tab === 'following' ? 'active' : ''}`}
          onClick={() => tab !== 'following' && navigate('/following')}
        >
          <Users size={17} />
          关注
        </button>
      </div>

      {tab === 'recommend' && <AdSlot slotCode="dy_home_banner" variant="banner" />}

      <div className="feed-body">
        <button
          type="button"
          className="feed-side-btn feed-prev"
          onClick={() => go(-1)}
          disabled={loading || !active || activeIndex <= 0}
          aria-label="上一个视频"
          title="上一个视频（↑）"
        >
          <ChevronUp size={24} />
        </button>

        <div className="feed-stage-wrap">
          <div
            className="feed-stage"
            ref={stageRef}
            onWheel={handleWheel}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {loading && (
              <div className="feed-stage-state">
                <LoaderCircle size={34} className="spin" />
                <p>正在加载精彩内容…</p>
              </div>
            )}

            {!loading && isGuestFollowing && (
              <div className="feed-stage-state feed-gate">
                <span className="feed-gate-icon">
                  <Users size={34} />
                </span>
                <h2>登录后查看关注动态</h2>
                <p>关注喜欢的创作者，他们的新作品会第一时间出现在这里。</p>
                <button type="button" className="btn btn-primary" onClick={() => openAuth('login')}>
                  <LogIn size={17} />
                  立即登录
                </button>
              </div>
            )}

            {!loading && !isGuestFollowing && error && (
              <div className="feed-stage-state feed-gate">
                <span className="feed-gate-icon">
                  <RotateCcw size={30} />
                </span>
                <h2>内容加载失败</h2>
                <p>{error}</p>
                <button type="button" className="btn btn-primary" onClick={() => loadFirstPage(activeIdRef.current)}>
                  <RotateCcw size={16} />
                  重新加载
                </button>
              </div>
            )}

            {!loading && !isGuestFollowing && !error && !active && (
              <div className="feed-stage-state feed-gate">
                <span className="feed-gate-icon">
                  {tab === 'following' ? <Users size={34} /> : <Play size={32} />}
                </span>
                <h2>{tab === 'following' ? '关注动态还是空的' : '还没有视频'}</h2>
                <p>
                  {tab === 'following'
                    ? '去推荐页逛逛，关注喜欢的创作者，他们的新作品会出现在这里。'
                    : '成为第一个分享此刻的人，上传你的第一条视频吧。'}
                </p>
                <button type="button" className="btn btn-primary" onClick={() => navigate(tab === 'following' ? '/' : '/upload')}>
                  {tab === 'following' ? '去推荐页看看' : '去发布作品'}
                </button>
              </div>
            )}

            {!loading && !isGuestFollowing && !error && active && (
              <>
                <video
                  key={active.id}
                  ref={videoRef}
                  className="feed-video"
                  src={active.videoUrl}
                  poster={active.coverUrl || undefined}
                  loop
                  playsInline
                  autoPlay
                  muted={!soundOn}
                  preload="auto"
                  onClick={handleVideoClick}
                  onDoubleClick={handleVideoDoubleClick}
                  onLoadedMetadata={(event) => {
                    const value = event.currentTarget.duration;
                    if (Number.isFinite(value) && value > 0) setDuration(value);
                  }}
                  onTimeUpdate={(event) => {
                    const video = event.currentTarget;
                    if (Number.isFinite(video.duration) && video.duration > 0) {
                      setProgress(video.currentTime / video.duration);
                    }
                  }}
                  onCanPlay={() => setWaiting(false)}
                  onWaiting={() => setWaiting(true)}
                  onPlaying={() => {
                    setWaiting(false);
                    setPaused(false);
                  }}
                  onPlay={() => setPaused(false)}
                  onPause={() => setPaused(true)}
                  onError={() => {
                    setWaiting(false);
                    setMediaError(true);
                    setPaused(true);
                  }}
                />

                {waiting && !paused && (
                  <div className="video-loading" aria-label="视频缓冲中">
                    <LoaderCircle size={30} className="spin" />
                  </div>
                )}

                {paused && (
                  <button type="button" className="video-paused-overlay" onClick={togglePlayback} aria-label="播放视频">
                    <span className="paused-play-circle">
                      {mediaError ? <RotateCcw size={28} /> : <Play size={30} fill="currentColor" />}
                    </span>
                    <span className="paused-text">
                      {mediaError ? '视频加载失败，点击重试' : soundOn ? '已暂停 · 点击继续播放' : '点击播放并开启声音'}
                    </span>
                  </button>
                )}

                {!paused && !soundOn && !mediaError && (
                  <button
                    type="button"
                    className="video-sound-hint"
                    onClick={(event) => {
                      event.stopPropagation();
                      enableSound();
                    }}
                  >
                    <VolumeX size={15} />
                    点击开启声音
                  </button>
                )}

                <div className="video-bottom-shade" aria-hidden="true" />

                {heartBursts.map((burst) => (
                  <span
                    key={burst.id}
                    className="heart-burst"
                    style={{
                      left: `${burst.x}%`,
                      bottom: `${burst.y}%`,
                      '--rot': `${burst.rotate}deg`,
                      '--scale': burst.scale,
                      animationDelay: `${burst.delay}ms`,
                    }}
                    aria-hidden="true"
                  >
                    <Heart size={64} fill="currentColor" strokeWidth={1.4} />
                  </span>
                ))}

                <div className="video-top-actions">
                  <button
                    type="button"
                    className="stage-sound-btn"
                    onClick={toggleMute}
                    aria-label={soundOn ? '静音' : '开启声音'}
                    title={soundOn ? '静音（点击画面可暂停）' : '开启声音'}
                  >
                    {soundOn ? <Volume2 size={19} /> : <VolumeX size={19} />}
                  </button>
                </div>

                <div className="video-caption">
                  <div className="caption-author-row">
                    <Link to={`/user/${active.author.id}`} className="caption-author">
                      @{active.author.nickname}
                    </Link>
                    <span className="caption-time">{relativeTime(active.createdAt)}</span>
                  </div>
                  <h2 className="caption-title">{active.title}</h2>
                  {active.description && <p className="caption-desc">{active.description}</p>}
                  {active.tags?.length > 0 && (
                    <div className="caption-tags">
                      {active.tags.map((tag) => (
                        <Link key={tag} to={`/search?tag=${encodeURIComponent(tag)}`} className="caption-tag">
                          #{tag}
                        </Link>
                      ))}
                    </div>
                  )}
                  <div className="caption-meta-row">
                    {active.musicTitle && (
                      <span className="caption-music">
                        <span
                          className="music-disc"
                          style={{
                            backgroundImage: active.coverUrl ? `url(${active.coverUrl})` : undefined,
                            animationPlayState: paused ? 'paused' : 'running',
                          }}
                        >
                          <Music2 size={10} />
                        </span>
                        <span className="music-marquee">{active.musicTitle}</span>
                      </span>
                    )}
                    {active.location && (
                      <span className="caption-location">
                        <MapPin size={12} />
                        {active.location}
                      </span>
                    )}
                  </div>
                  <AdSlot key={`${tab}-${active.id}`} slotCode="dy_feed_card" variant="feed" placementKey={active.id} />
                </div>

                <div className="action-rail">
                  <div className="rail-avatar-wrap">
                    <Link
                      to={`/user/${active.author.id}`}
                      className="rail-avatar"
                      aria-label={`查看 ${active.author.nickname} 的主页`}
                      title={`查看 @${active.author.nickname} 的主页`}
                    >
                      <Avatar user={active.author} size={48} ring />
                    </Link>
                    {user?.id !== active.author.id && (
                      <button
                        type="button"
                        className={`rail-follow ${active.isFollowing ? 'following' : ''}`}
                        onClick={handleFollow}
                        disabled={followBusy}
                        aria-label={active.isFollowing ? '取消关注作者' : '关注作者'}
                        title={active.isFollowing ? '已关注，点击取消' : '关注作者'}
                      >
                        {active.isFollowing ? <Check size={13} strokeWidth={3.2} /> : <Plus size={15} strokeWidth={3.2} />}
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`rail-btn rail-like ${active.isLiked ? 'active' : ''} ${likeBump ? 'bump' : ''}`}
                    onClick={(event) => handleLike(false, event)}
                    aria-label={active.isLiked ? '取消点赞' : '点赞'}
                    aria-pressed={active.isLiked}
                    title={active.isLiked ? '取消点赞' : '点赞（双击画面也可以）'}
                  >
                    <span className="rail-icon">
                      <Heart size={25} fill={active.isLiked ? 'currentColor' : 'none'} />
                      {likeBurstActive && (
                        <span key={likeBurstId} className="like-particles" aria-hidden="true">
                          {LIKE_PARTICLES.map((particle, index) => (
                            <span
                              key={index}
                              className="like-particle"
                              style={{
                                '--like-dx': `${particle.dx}px`,
                                '--like-dy': `${particle.dy}px`,
                                '--like-color': particle.color,
                                width: `${particle.size}px`,
                                height: `${particle.size}px`,
                              }}
                            />
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="rail-count">{formatCount(active.likeCount)}</span>
                  </button>

                  <button
                    type="button"
                    className="rail-btn rail-comment"
                    onClick={openComments}
                    aria-label="打开评论区"
                    title="查看评论"
                  >
                    <span className="rail-icon">
                      <MessageCircle size={25} />
                    </span>
                    <span className="rail-count">{formatCount(active.commentCount)}</span>
                  </button>

                  <button
                    type="button"
                    className={`rail-btn rail-favorite ${active.isFavorited ? 'active' : ''}`}
                    onClick={handleFavorite}
                    aria-label={active.isFavorited ? '取消收藏' : '收藏'}
                    aria-pressed={active.isFavorited}
                    title={active.isFavorited ? '取消收藏' : '收藏'}
                  >
                    <span className="rail-icon">
                      <Star size={24} fill={active.isFavorited ? 'currentColor' : 'none'} />
                    </span>
                    <span className="rail-count">{formatCount(active.favoriteCount)}</span>
                  </button>

                  <button type="button" className="rail-btn rail-share" onClick={handleShare} aria-label="分享视频" title="分享视频">
                    <span className="rail-icon">
                      <Share2 size={24} />
                    </span>
                    <span className="rail-count">{formatCount(active.shareCount)}</span>
                  </button>
                </div>

                <div
                  className="progress-track"
                  onClick={handleSeek}
                  role="slider"
                  aria-label="播放进度"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progressPercent)}
                  tabIndex={-1}
                >
                  <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
                  <span className="progress-thumb" style={{ left: `${progressPercent}%` }} />
                </div>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          className="feed-side-btn feed-next"
          onClick={() => go(1)}
          disabled={nextDisabled}
          aria-label="下一个视频"
          title="下一个视频（↓）"
        >
          {loadingMore ? <LoaderCircle size={22} className="spin" /> : <ChevronDown size={24} />}
        </button>
      </div>

      <p className="feed-hint">
        <span>滚轮 / ↑ ↓ 切换视频</span>
        <i>·</i>
        <span>双击画面点赞</span>
        <i>·</i>
        <span>点击画面{soundOn ? '暂停 / 播放' : '开启声音'}</span>
      </p>

      {commentsOpen && active && (
        <CommentsDrawer video={active} onClose={closeComments} onCommentCountChange={handleCommentCountChange} />
      )}
    </div>
  );
}
