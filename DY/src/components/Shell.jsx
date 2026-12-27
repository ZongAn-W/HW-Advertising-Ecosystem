import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Compass, Heart, Home, LogIn, LogOut, Plus, Search, Star, User, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import Avatar from './Avatar.jsx';
import Logo, { LogoMark } from './Logo.jsx';

function Sidebar() {
  const { user, authReady, openAuth, logout } = useApp();
  const location = useLocation();
  const profilePath = '/me';
  const ownProfilePath = user ? `/user/${user.id}` : '';
  const ownTab = location.pathname === ownProfilePath
    ? (new URLSearchParams(location.search).get('tab') || 'works')
    : '';

  const mainLinks = [
    { to: '/', label: '推荐', icon: Home, end: true },
    { to: '/following', label: '关注', icon: Users },
    { to: '/discover', label: '发现', icon: Compass },
    { to: '/upload', label: '发布作品', icon: Plus },
    { to: profilePath, label: '我的主页', icon: User },
  ];

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <Logo size={40} />
      </div>

      <nav className="sidebar-nav" aria-label="主导航">
        <span className="sidebar-label">探索映刻</span>
        {mainLinks.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => {
              const uploadActive = to === '/upload' && location.pathname === '/upload';
              // 自己的主页由 /me 重定向到 /user/:id，作品页时让「我的主页」保持高亮
              const ownWorksActive = to === profilePath && Boolean(ownProfilePath) && ownTab === 'works';
              return `sidebar-link ${isActive || uploadActive || ownWorksActive ? 'active' : ''}`;
            }}
          >
            <Icon size={20} strokeWidth={2} />
            <span>{label}</span>
          </NavLink>
        ))}

        {user && (
          <>
            <span className="sidebar-label sidebar-label-gap">我的互动</span>
            <Link
              to={`/user/${user.id}?tab=likes`}
              className={`sidebar-link sidebar-link-sub ${ownTab === 'likes' ? 'active' : ''}`}
            >
              <Heart size={19} />
              <span>我赞过的</span>
            </Link>
            <Link
              to={`/user/${user.id}?tab=favorites`}
              className={`sidebar-link sidebar-link-sub ${ownTab === 'favorites' ? 'active' : ''}`}
            >
              <Star size={19} />
              <span>我的收藏</span>
            </Link>
          </>
        )}
      </nav>

      <div className="sidebar-footer">
        {!authReady ? (
          <div className="sidebar-user-card sidebar-user-loading">
            <span className="skeleton skeleton-avatar" />
            <div>
              <span className="skeleton skeleton-line" />
              <span className="skeleton skeleton-line short" />
            </div>
          </div>
        ) : user ? (
          <div className="sidebar-user-card">
            <NavLink to={profilePath} className="sidebar-user-link">
              <Avatar user={user} size={40} />
              <div className="sidebar-user-meta">
                <strong>{user.nickname}</strong>
                <span>@{user.username}</span>
              </div>
            </NavLink>
            <button type="button" className="sidebar-logout" onClick={logout} title="退出登录" aria-label="退出登录">
              <LogOut size={17} />
            </button>
          </div>
        ) : (
          <div className="sidebar-guest">
            <p>使用微信授权登录，点赞、评论、收藏并关注喜欢的创作者</p>
            <button type="button" className="btn btn-primary btn-block" onClick={() => openAuth('login')}>
              <LogIn size={17} />
              微信登录
            </button>
          </div>
        )}
        <p className="sidebar-copy">© 2026 映刻 YINGKE · 记录每一个此刻</p>
      </div>
    </aside>
  );
}

function TopBar() {
  const { user, authReady, openAuth } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [keyword, setKeyword] = useState('');

  useEffect(() => {
    if (location.pathname === '/search') {
      const params = new URLSearchParams(location.search);
      setKeyword(params.get('q') || '');
    }
  }, [location.pathname, location.search]);

  const handleSearch = (event) => {
    event.preventDefault();
    const value = keyword.trim();
    if (!value) return;
    navigate(`/search?q=${encodeURIComponent(value)}`);
  };

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-mobile-logo">
          <NavLink to="/" aria-label="映刻首页">
            <LogoMark size={32} />
            <span>映刻</span>
          </NavLink>
        </div>

        <form className="topbar-search" onSubmit={handleSearch} role="search">
          <Search size={18} className="search-icon" aria-hidden="true" />
          <input
            type="text"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索视频、话题或创作者"
            aria-label="搜索视频、话题或创作者"
            maxLength={40}
            enterKeyHint="search"
          />
          {keyword && (
            <button type="button" className="search-clear" onClick={() => setKeyword('')} aria-label="清空搜索">
              <X size={15} />
            </button>
          )}
          <button type="submit" className="search-submit" aria-label="开始搜索">
            搜索
          </button>
        </form>

        <div className="topbar-actions">
          <button type="button" className="topbar-upload" onClick={() => navigate('/upload')}>
            <Plus size={18} />
            <span>发布作品</span>
          </button>
          {!authReady ? (
            <span className="skeleton topbar-user-skeleton" />
          ) : user ? (
            <NavLink to="/me" className="topbar-user" title="进入我的主页">
              <Avatar user={user} size={34} />
              <span>{user.nickname}</span>
            </NavLink>
          ) : (
            <button type="button" className="btn btn-primary btn-sm topbar-login" onClick={() => openAuth('login')}>
              微信登录
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function MobileNav() {
  const { user, openAuth } = useApp();
  const profileTo = user ? '/me' : '#login';
  return (
    <nav className="mobile-nav" aria-label="移动端导航">
      <NavLink to="/" end className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
        <Home size={22} />
        <span>推荐</span>
      </NavLink>
      <NavLink to="/discover" className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
        <Compass size={22} />
        <span>发现</span>
      </NavLink>
      <NavLink to="/upload" className="mobile-nav-upload" aria-label="发布作品">
        <span className="mobile-upload-btn">
          <Plus size={26} strokeWidth={2.6} />
        </span>
        <span>发布</span>
      </NavLink>
      <NavLink to="/following" className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
        <Users size={22} />
        <span>关注</span>
      </NavLink>
      {user ? (
        <NavLink to={profileTo} className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
          <User size={22} />
          <span>我的</span>
        </NavLink>
      ) : (
        <button
          type="button"
          className="mobile-nav-item mobile-nav-button"
          onClick={() => openAuth('login')}
        >
          <User size={22} />
          <span>微信登录</span>
        </button>
      )}
    </nav>
  );
}

export default function Layout() {
  const location = useLocation();
  const isFeed = location.pathname === '/' || location.pathname === '/following';

  useEffect(() => {
    if (!isFeed) window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname, isFeed]);

  return (
    <div className={`app-shell ${isFeed ? 'is-feed' : ''}`}>
      <Sidebar />
      <div className="app-content">
        <TopBar />
        <main className={isFeed ? 'app-main app-main-feed' : 'app-main'}>
          <Outlet />
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
