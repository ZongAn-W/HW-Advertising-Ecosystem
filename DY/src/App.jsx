import { useEffect, useState } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Shell.jsx';
import { AppProvider } from './context/AppContext.jsx';
import DiscoverPage from './pages/DiscoverPage.jsx';
import FeedPage from './pages/FeedPage.jsx';
import ProfilePage, { MyProfileGate } from './pages/ProfilePage.jsx';
import SearchPage from './pages/SearchPage.jsx';
import UploadPage from './pages/UploadPage.jsx';
import { Compass, Home } from 'lucide-react';

function NotFoundPage() {
  return (
    <div className="page-container gate-page">
      <div className="gate-card">
        <span className="not-found-code">404</span>
        <h2>这一页走丢了</h2>
        <p>你访问的页面不存在，不如回到推荐页，继续发现有趣的此刻。</p>
        <div className="gate-actions">
          <Link to="/" className="btn btn-primary">
            <Home size={16} />
            回到推荐页
          </Link>
          <Link to="/discover" className="btn btn-ghost">
            <Compass size={16} />
            去发现页
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<FeedPage />} />
            <Route path="/following" element={<FeedPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/me" element={<MyProfileGate />} />
            <Route path="/user/:id" element={<ProfilePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </AppProvider>
    </BrowserRouter>
  );
}
