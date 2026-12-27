import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Compass,
  Flame,
  Hash,
  LoaderCircle,
  Plus,
  RotateCcw,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../context/AppContext.jsx';
import Avatar from '../components/Avatar.jsx';
import VideoCard, { VideoGridSkeleton } from '../components/VideoCard.jsx';
import AdSlot from '../components/AdSlot.jsx';
import { formatCount } from '../utils.js';

export default function DiscoverPage() {
  const { user, openAuth, notify } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [followBusyId, setFollowBusyId] = useState(null);

  const loadDiscover = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api.discover();
      setData(result);
    } catch (requestError) {
      setError(requestError.message || '发现页加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDiscover();
  }, [loadDiscover, user?.id]);

  const handleFollow = async (creator) => {
    if (!user) {
      openAuth('login');
      return;
    }
    if (followBusyId) return;
    setFollowBusyId(creator.id);
    try {
      const result = await api.users.follow(creator.id);
      setData((previous) =>
        previous
          ? {
              ...previous,
              creators: previous.creators.map((item) =>
                item.id === creator.id
                  ? { ...item, isFollowing: Boolean(result.following), followersCount: result.followersCount }
                  : item
              ),
            }
          : previous
      );
      notify(result.following ? `已关注 @${creator.nickname}` : `已取消关注 @${creator.nickname}`, 'success');
    } catch (requestError) {
      if (requestError.status === 401) openAuth('login');
      notify(requestError.message || '关注操作失败', 'error');
    } finally {
      setFollowBusyId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="page-container discover-page">
        <div className="discover-hero skeleton discover-hero-skeleton" />
        <div className="section-head">
          <span className="skeleton skeleton-line" style={{ width: 160, height: 24 }} />
        </div>
        <VideoGridSkeleton count={4} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="page-container">
        <div className="gate-card">
          <span className="gate-icon">
            <RotateCcw size={30} />
          </span>
          <h2>发现页加载失败</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={loadDiscover}>
            <RotateCcw size={16} />
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { tags = [], creators = [], featured = [], latest = [] } = data;
  const heroVideos = (featured.length ? featured : latest).slice(0, 3);
  const featuredAll = featured.length ? featured : latest.slice(0, 4);

  return (
    <div className="page-container discover-page">
      <section className="discover-hero">
        <div className="discover-hero-copy">
          <span className="eyebrow">
            <Sparkles size={15} />
            DISCOVER · 发现
          </span>
          <h1>
            发现此刻，
            <br />
            <span>遇见同频的人</span>
          </h1>
          <p>从城市夜色到山野星空，从一杯手冲到一场夜骑。每一条短片，都是一种认真生活的方式。</p>
          <div className="discover-hero-actions">
            <a href="#featured" className="btn btn-primary">
              <Flame size={17} />
              探索编辑精选
            </a>
            <button type="button" className="btn btn-ghost-light" onClick={() => navigate('/upload')}>
              <Plus size={17} />
              发布我的作品
            </button>
          </div>
          <div className="discover-hero-stats">
            <div>
              <strong>{featuredAll.length + latest.length > 0 ? `${Math.max(featuredAll.length, latest.length, 8)}+` : '0'}</strong>
              <span>精选短片</span>
            </div>
            <div>
              <strong>{creators.length}</strong>
              <span>活跃创作者</span>
            </div>
            <div>
              <strong>{tags.length}</strong>
              <span>热门话题</span>
            </div>
          </div>
        </div>

        <div className="discover-hero-visual" aria-hidden="true">
          {heroVideos.length > 0 ? (
            heroVideos.map((video, index) => (
              <Link
                key={video.id}
                to={`/?v=${video.id}`}
                className={`hero-cover hero-cover-${index + 1}`}
                tabIndex={-1}
                style={{ backgroundImage: video.coverUrl ? `url(${video.coverUrl})` : undefined }}
              >
                <span className="hero-cover-glow" />
              </Link>
            ))
          ) : (
            <div className="hero-cover hero-cover-1 hero-cover-placeholder">
              <Compass size={44} />
            </div>
          )}
        </div>
      </section>

      <section className="discover-section">
        <div className="section-head">
          <div>
            <h2>
              <TrendingUp size={21} />
              热门话题
            </h2>
            <p>看看大家最近都在记录什么</p>
          </div>
        </div>
        {tags.length > 0 ? (
          <div className="tag-cloud">
            {tags.map((tag, index) => (
              <Link
                key={tag.name}
                to={`/search?tag=${encodeURIComponent(tag.name)}`}
                className={`tag-chip ${index < 3 ? 'hot' : ''}`}
              >
                <Hash size={15} />
                <span>{tag.name}</span>
                <em>{tag.count}</em>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted-text">还没有话题，发布作品时添加话题就会出现在这里。</p>
        )}
      </section>

      <section className="discover-section" id="featured">
        <div className="section-head">
          <div>
            <h2>
              <Sparkles size={21} />
              编辑精选
            </h2>
            <p>值得你停下手指的片刻</p>
          </div>
          <Link to="/" className="section-more">
            去推荐页沉浸观看
            <ArrowRight size={16} />
          </Link>
        </div>
        {featuredAll.length > 0 ? (
          <div className="video-grid">
            <AdSlot slotCode="dy_discover_card" variant="discover" />
            {featuredAll.map((video) => (
              <VideoCard key={video.id} video={video} />
            ))}
          </div>
        ) : (
          <div className="inline-empty">
            <p>还没有精选内容，去发布第一条视频吧。</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/upload')}>
              发布作品
            </button>
          </div>
        )}
      </section>

      <section className="discover-section">
        <div className="section-head">
          <div>
            <h2>
              <UserPlus size={21} />
              值得关注的创作者
            </h2>
            <p>总有人把日子过成了你向往的样子</p>
          </div>
        </div>
        {creators.length > 0 ? (
          <div className="creator-grid">
            {creators.map((creator) => (
              <article className="creator-card" key={creator.id}>
                <Link to={`/user/${creator.id}`} className="creator-avatar" aria-label={`查看 ${creator.nickname} 的主页`}>
                  <Avatar user={creator} size={54} ring />
                </Link>
                <div className="creator-info">
                  <Link to={`/user/${creator.id}`} className="creator-name">
                    {creator.nickname}
                  </Link>
                  <span className="creator-username">@{creator.username}</span>
                  <p className="creator-bio">{creator.bio || '这个人很神秘，还没有写简介。'}</p>
                  <div className="creator-stats">
                    <span>
                      <strong>{formatCount(creator.followersCount)}</strong> 粉丝
                    </span>
                    <span>
                      <strong>{formatCount(creator.videosCount)}</strong> 作品
                    </span>
                    <span>
                      <strong>{formatCount(creator.likesReceived)}</strong> 获赞
                    </span>
                  </div>
                </div>
                {creator.isSelf ? (
                  <Link to="/me" className="btn btn-ghost btn-sm creator-action">
                    我的主页
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={`btn btn-sm creator-action ${creator.isFollowing ? 'btn-ghost' : 'btn-primary'}`}
                    onClick={() => handleFollow(creator)}
                    disabled={followBusyId === creator.id}
                  >
                    {followBusyId === creator.id ? (
                      <LoaderCircle size={15} className="spin" />
                    ) : creator.isFollowing ? (
                      <Check size={15} />
                    ) : (
                      <Plus size={15} />
                    )}
                    {creator.isFollowing ? '已关注' : '关注'}
                  </button>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="inline-empty">
            <p>暂时还没有创作者发布作品。</p>
          </div>
        )}
      </section>

      <section className="discover-section">
        <div className="section-head">
          <div>
            <h2>
              <Compass size={21} />
              最新发布
            </h2>
            <p>刚刚发生的、正在被记录的生活</p>
          </div>
        </div>
        {latest.length > 0 ? (
          <div className="video-grid">
            {latest.map((video) => (
              <VideoCard key={video.id} video={video} />
            ))}
          </div>
        ) : (
          <div className="inline-empty">
            <p>这里还很安静，等待你的第一条作品。</p>
          </div>
        )}
      </section>
    </div>
  );
}
