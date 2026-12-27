import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import AuthModal from '../components/AuthModal.jsx';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModal, setAuthModal] = useState({ open: false, mode: 'login' });
  const [toasts, setToasts] = useState([]);
  const [followVersion, setFollowVersion] = useState(0);
  const toastId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    api.auth
      .me()
      .then((data) => {
        if (!cancelled) setUser(data?.user || null);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAuthReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((previous) => previous.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (message, type = 'info') => {
      const id = ++toastId.current;
      setToasts((previous) => [...previous.slice(-3), { id, message, type }]);
      window.setTimeout(() => removeToast(id), 3000);
    },
    [removeToast]
  );

  // 从 WX 授权页回到映刻后，提示登录结果并把一次性参数从地址栏清理掉
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const wechat = params.get('wechat');
    if (!wechat) return;
    const isNew = params.get('new') === '1';
    const reason = params.get('reason') || '';
    params.delete('wechat');
    params.delete('new');
    params.delete('reason');
    const nextSearch = params.toString();
    navigate(
      {
        pathname: location.pathname,
        search: nextSearch ? `?${nextSearch}` : '',
        hash: location.hash,
      },
      { replace: true }
    );

    if (wechat === 'login') {
      notify(isNew ? '微信登录成功，已为你创建映刻账号' : '微信登录成功，欢迎回来！', 'success');
    } else if (wechat === 'cancelled') {
      notify('已取消微信授权，未登录任何账号', 'info');
    } else if (wechat === 'error') {
      const messages = {
        state: '微信登录校验失败，请重新发起登录',
        invalid_code: '微信授权码无效，请重新发起登录',
        unavailable: 'WX 模拟微信服务暂时不可用，请确认 8090 端口已启动',
        token: '微信授权失败，请重新发起登录',
        profile: '读取微信资料失败，请稍后重试',
        denied: '微信未完成授权，请重试',
      };
      notify(messages[reason] || '微信登录失败，请稍后重试', 'error');
    }
  }, [location.pathname, location.search, location.hash, navigate, notify]);

  const openAuth = useCallback((mode = 'login') => {
    setAuthModal({ open: true, mode });
  }, []);

  const closeAuth = useCallback(() => {
    setAuthModal((previous) => ({ ...previous, open: false }));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // 忽略退出时的网络异常，本地状态照常清理
    }
    setUser(null);
    notify('已退出登录', 'info');
  }, [notify]);

  const bumpFollow = useCallback(() => setFollowVersion((value) => value + 1), []);

  const value = useMemo(
    () => ({
      user,
      setUser,
      authReady,
      openAuth,
      closeAuth,
      notify,
      toasts,
      removeToast,
      logout,
      followVersion,
      bumpFollow,
    }),
    [user, authReady, openAuth, closeAuth, notify, toasts, removeToast, logout, followVersion, bumpFollow]
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <AuthModal open={authModal.open} mode={authModal.mode} onClose={closeAuth} />
      <ToastStack toasts={toasts} onDismiss={removeToast} />
    </AppContext.Provider>
  );
}

function ToastStack({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.type}`}>
          <span className="toast-icon">
            {toast.type === 'success' ? <CheckCircle2 size={18} /> : toast.type === 'error' ? <AlertCircle size={18} /> : <Info size={18} />}
          </span>
          <span className="toast-text">{toast.message}</span>
          <button type="button" className="toast-close" onClick={() => onDismiss(toast.id)} aria-label="关闭提示">
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
