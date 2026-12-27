import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Check,
  Heart,
  LayoutGrid,
  LoaderCircle,
  LogIn,
  LogOut,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Star,
  User,
} from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../context/AppContext.jsx';
import Avatar from '../components/Avatar.jsx';
import EditProfileModal from '../components/EditProfileModal.jsx';
import VideoCard, { VideoGridSkeleton } from '../components/VideoCard.jsx';
import { formatCount, hashAccent } from '../utils.js';

const PROFILE_TABS = ['works', 'likes', 'favorites'];

export function MyProfileGate() {
  const { user, authReady, openAuth } = useApp();
  if (!authReady) {
    return (
      <div className="page-container page-center">
        <LoaderCircle size={30} className="spin" />
      </div>
    );
  }
  if (user) return <Navigate to={`/user/${user.id}`} replace />;
  return (
    <div className="page-container gate-page">
      <div className="gate-card">
        <span className="gate-icon">
          <User size={32} />
        </span>
        <h2>登录后查看我的主页</h2>
        <p>登录即可管理个人资料，查看自己发布的作品、赞过的视频和收藏夹。</p>
        <button type="button" className="btn btn-primary" onClick={() => openAuth('login')}>
          <LogIn size={17} />
          登录 / 注册
        </button>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  const { id: idParam } = useParams();
  const userId = Number(idParam);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user: currentUser, openAuth, notify, setUser, logout } = useApp();

  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [videos, setVideos] = useState([]);
  const [videosLoading, setVideosLoading] = useState(true);
  const [videosError, setVideosError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const isSelf = Boolean(profile?.isSelf);
  const requestedTab = searchParams.get('tab') || 'works';
  const tab = isSelf && PROFILE_TABS.includes(requestedTab) ? requestedTab : 'works';

  const loadProfile = useCallback(async () => {
    if (!Number.isInteger(userId) || userId <= 0) {
      setProfile(null);
      setProfileError('用户不存在');
      setProfileLoading(false);
      return;
    }
    setProfileLoading(true);
    setProfileError('');
    try {
      const data = await api.users.get(userId);
      setProfile(data);
    } catch (requestError) {
      setProfile(null);
      setProfileError(requestError.message || '用户信息加载失败');
    } finally {
      setProfileLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile, currentUser?.id]);

  // 当前登录用户编辑资料后，同步本人主页头部展示
  useEffect(() => {
    if (!currentUser) return;
    setProfile((previous) => {
      if (!previous?.isSelf) return previous;
      return {
        ...previous,
        user: {
          ...previous.user,
          nickname: currentUser.nickname,
          avatarUrl: currentUser.avatarUrl,
          bio: currentUser.bio,
        },
      };
    });
  }, [currentUser?.nickname, currentUser?.avatarUrl, currentUser?.bio]);

  useEffect(() => {
    if (!profile) return;
    if (requestedTab !== tab) {
      setSearchParams(tab === 'works' ? {} : { tab }, { replace: true });
    }
  }, [profile, requestedTab, tab, setSearchParams]);

  useEffect(() => {
    let cancelled = false;
    setVideosLoading(true);
    setVideosError('');
    api.users
      .videos(userId, tab)
      .then((data) => {
        if (!cancelled) setVideos(Array.isArray(data?.items) ? data.items : []);
      })
      .catch((requestError) => {
        if (cancelled) return;
        if ((requestError.status === 401 || requestError.status === 403) && tab !== 'works') {
          setSearchParams({}, { replace: true });
          return;
        }
        setVideos([]);
        setVideosError(requestError.message || '作品加载失败');
      })
      .finally(() => {
        if (!cancelled) setVideosLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, tab, currentUser?.id, setSearchParams]);

  const handleFollow = async () => {
    if (!profile) return;
    if (!currentUser) {
      openAuth('login');
      return;
    }
    if (profile.isSelf || followBusy) return;
    setFollowBusy(true);
    try {
      const result = await api.users.follow(profile.user.id);
      setProfile((previous) => ({
        ...previous,
        isFollowing: Boolean(result.following),
        stats: { ...previous.stats, followersCount: result.followersCount },
      }));
      notify(result.following ? `已关注 @${profile.user.nickname}` : `已取消关注 @${profile.user.nickname}`, 'success');
    } catch (requestError) {
      if (requestError.status === 401) openAuth('login');
      notify(requestError.message || '关注操作失败', 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const switchTab = (nextTab) => {
    if (nextTab === tab) return;
    setSearchParams(nextTab === 'works' ? {} : { tab: nextTab }, { replace: true });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  if (profileLoading) {
    return (
      <div className="page-container profile-page">
        <div className="profile-hero-skeleton">
          <div className="skeleton profile-cover-skeleton" />
          <div className="profile-head profile-head-skeleton">
            <span className="skeleton profile-avatar-skeleton" />
            <div className="profile-head-main">
              <span className="skeleton skeleton-line" style={{ width: 180, height: 26 }} />
              <span className="skeleton skeleton-line" style={{ width: 110 }} />
              <span className="skeleton skeleton-line" style={{ width: '60%' }} />
            </div>
          </div>
        </div>
        <VideoGridSkeleton count={4} />
      </div>
    );
  }

  if (profileError || !profile) {
    return (
      <div className="page-container gate-page">
        <div className="gate-card">
          <span className="gate-icon">
            <User size={32} />
          </span>
          <h2>{profileError === '用户不存在' ? '这位用户不存在' : '主页加载失败'}</h2>
          <p>{profileError || '请稍后再试'}</p>
          <div className="gate-actions">
            <button type="button" className="btn btn-ghost" onClick={() => navigate('/')}>
              返回首页
            </button>
            {profileError !== '用户不存在' && (
              <button type="button" className="btn btn-primary" onClick={loadProfile}>
                <RotateCcw size={16} />
                重新加载
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const { user: profileUser, stats } = profile;
  const [c1, c2] = hashAccent(profileUser.username);
  const isSelfProfile = Boolean(profile.isSelf);

  const emptyContent = {
    works: {
      icon: <Play size={28} />,
      title: isSelfProfile ? '还没有发布作品' : 'TA 还没有发布作品',
      desc: isSelfProfile ? '记录生活的第一个瞬间，从发布第一条视频开始。' : '关注 TA，第一时间看到新作品。',
      action: isSelfProfile ? (
        <Link to="/upload" className="btn btn-primary">
          <Plus size={17} />
          发布第一条视频
        </Link>
      ) : null,
    },
    likes: {
      icon: <Heart size={28} />,
      title: '还没有赞过的视频',
      desc: '在推荐页遇到喜欢的视频，点亮小红心，它就会出现在这里。',
      action: (
        <Link to="/" className="btn btn-primary">
          <Heart size={16} />
          去推荐页逛逛
        </Link>
      ),
    },
    favorites: {
      icon: <Star size={28} />,
      title: '收藏夹还是空的',
      desc: '遇到想反复观看的视频，点击收藏，随时回来再看。',
      action: (
        <Link to="/" className="btn btn-primary">
          <Star size={16} />
          发现好内容
        </Link>
      ),
    },
  }[tab];

  return (
    <div className="page-container profile-page">
      <section className="profile-hero">
        <div
          className="profile-cover"
          style={{ background: `linear-gradient(120deg, ${c1} 0%, ${c2} 100%)` }}
        >
          <span className="profile-cover-orb orb-one" />
          <span className="profile-cover-orb orb-two" />
          <span className="profile-cover-noise" />
        </div>
        <div className="profile-head">
          <div className="profile-avatar-box">
            <Avatar user={profileUser} size={108} ring />
          </div>
          <div className="profile-head-main">
            <div className="profile-name-row">
              <h1>{profileUser.nickname}</h1>
              {isSelfProfile && <span className="badge-self">我的主页</span>}
            </div>
            <p className="profile-username">
              @{profileUser.username}
              {profileUser.bio ? '' : ' · 这个人还没有写简介'}
            </p>
            <p className="profile-bio">{profileUser.bio || '这个人很神秘，把生活都藏在了视频里。'}</p>
            <div className="profile-stats">
              <div>
                <strong>{formatCount(stats.videosCount)}</strong>
                <span>作品</span>
              </div>
              <div>
                <strong>{formatCount(stats.likesReceived)}</strong>
                <span>获赞</span>
              </div>
              <div>
                <strong>{formatCount(stats.followersCount)}</strong>
                <span>粉丝</span>
              </div>
              <div>
                <strong>{formatCount(stats.followingCount)}</strong>
                <span>关注</span>
              </div>
            </div>
          </div>
          <div className="profile-actions">
            {isSelfProfile ? (
              <>
                <button type="button" className="btn btn-primary" onClick={() => setEditOpen(true)}>
                  <Pencil size={16} />
                  编辑资料
                </button>
                <Link to="/upload" className="btn btn-ghost">
                  <Plus size={16} />
                  发布作品
                </Link>
                <button type="button" className="btn btn-ghost profile-logout" onClick={handleLogout}>
                  <LogOut size={16} />
                  退出登录
                </button>
              </>
            ) : (
              <button
                type="button"
                className={`btn ${profile.isFollowing ? 'btn-ghost' : 'btn-primary'} profile-follow-btn`}
                onClick={handleFollow}
                disabled={followBusy}
              >
                {followBusy ? <LoaderCircle size={17} className="spin" /> : profile.isFollowing ? <Check size={17} /> : <Plus size={17} />}
                {profile.isFollowing ? '已关注' : '关注'} {profile.isFollowing ? '' : `@${profileUser.nickname}`}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="profile-content">
        <div className="profile-tabs" role="tablist" aria-label="主页内容分类">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'works'}
            className={`profile-tab ${tab === 'works' ? 'active' : ''}`}
            onClick={() => switchTab('works')}
          >
            <LayoutGrid size={17} />
            作品
            <em>{stats.videosCount}</em>
          </button>
          {isSelfProfile && (
            <>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'likes'}
                className={`profile-tab ${tab === 'likes' ? 'active' : ''}`}
                onClick={() => switchTab('likes')}
              >
                <Heart size={17} />
                喜欢
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'favorites'}
                className={`profile-tab ${tab === 'favorites' ? 'active' : ''}`}
                onClick={() => switchTab('favorites')}
              >
                <Star size={17} />
                收藏
              </button>
            </>
          )}
          {!isSelfProfile && <span className="profile-tab-note">仅展示公开作品</span>}
        </div>

        {videosLoading && <VideoGridSkeleton count={4} />}

        {!videosLoading && videosError && (
          <div className="inline-empty">
            <p>{videosError}</p>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setVideosError('');
                setVideosLoading(true);
                api.users
                  .videos(userId, tab)
                  .then((data) => setVideos(Array.isArray(data?.items) ? data.items : []))
                  .catch((requestError) => setVideosError(requestError.message || '作品加载失败'))
                  .finally(() => setVideosLoading(false));
              }}
            >
              <RotateCcw size={15} />
              重试
            </button>
          </div>
        )}

        {!videosLoading && !videosError && videos.length === 0 && (
          <div className="profile-empty">
            <span className="profile-empty-icon">{emptyContent.icon}</span>
            <h3>{emptyContent.title}</h3>
            <p>{emptyContent.desc}</p>
            {emptyContent.action}
          </div>
        )}

        {!videosLoading && !videosError && videos.length > 0 && (
          <div className="video-grid">
            {videos.map((video) => (
              <VideoCard key={video.id} video={video} showAuthor={tab !== 'works'} />
            ))}
          </div>
        )}
      </section>

      {isSelfProfile && <EditProfileModal open={editOpen} onClose={() => setEditOpen(false)} />}
    </div>
  );
}
