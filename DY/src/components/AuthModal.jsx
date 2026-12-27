import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, LoaderCircle, ShieldCheck, X } from 'lucide-react';
import { api } from '../api.js';
import { LogoMark } from './Logo.jsx';

function WeChatGlyph({ size = 20 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d="M8.7 4C4.9 4 1.8 6.6 1.8 9.8c0 1.8 1 3.4 2.6 4.5l-.7 2.1 2.4-1.2c.8.2 1.7.4 2.6.4h.4a5.6 5.6 0 0 1-.3-1.8c0-3.3 3.1-6 6.9-6h.6C15.7 5.5 12.5 4 8.7 4Zm-2.3 3.1a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Zm4.6 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Z" />
      <path d="M15.7 9.2c-3.2 0-5.8 2.1-5.8 4.7s2.6 4.7 5.8 4.7c.7 0 1.4-.1 2.1-.3l2 1-.6-1.7c1.4-.9 2.3-2.2 2.3-3.7 0-2.6-2.6-4.7-5.8-4.7Zm-1.9 2.4a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Zm3.8 0a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Z" />
    </svg>
  );
}

const BENEFITS = [
  '一个 WX 身份，同时畅游映刻与橙淘',
  '首次授权自动创建映刻账号，无需填写密码',
  '映刻只读取公开资料，不保存微信 access_token',
];

export default function AuthModal({ open, onClose }) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const wechatRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setError('');
    setLoading(false);
    const timer = window.setTimeout(() => wechatRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const handlePageShow = () => setLoading(false);
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !loading) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open, onClose, loading]);

  if (!open) return null;

  const handleWechatLogin = async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      const data = await api.auth.wechatAuthorize({ returnTo });
      if (data?.authorizeUrl) {
        window.location.assign(data.authorizeUrl);
        return;
      }
      setError('WX 统一身份服务暂未返回授权地址，请稍后再试');
    } catch (requestError) {
      setError(`微信登录暂时不可用：${requestError.message}`);
    }
    setLoading(false);
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onClose();
      }}
      role="presentation"
    >
      <div className="auth-card auth-card-wechat" role="dialog" aria-modal="true" aria-labelledby="wx-auth-title">
        <button type="button" className="modal-close" onClick={onClose} disabled={loading} aria-label="关闭">
          <X size={20} />
        </button>

        <div className="auth-brand">
          <LogoMark size={46} />
          <div>
            <span className="auth-eyebrow">WX UNIFIED IDENTITY</span>
            <h2 id="wx-auth-title">微信登录映刻</h2>
            <p>一次授权，带着同一个身份逛遍映刻与橙淘。</p>
          </div>
        </div>

        <div className="auth-wechat-panel">
          <div className="auth-wechat-orbit">
            <span className="auth-wechat-orbit-ring" aria-hidden="true" />
            <span className="auth-wechat-orbit-icon"><WeChatGlyph size={34} /></span>
          </div>
          <h3>使用你的 WX 模拟微信账号授权</h3>
          <p>安全跳转到本地 WX 模拟开放平台扫码确认，不改动任何真实微信账号。</p>
          <ul className="auth-benefits">
            {BENEFITS.map((text) => (
              <li key={text}><CheckCircle2 size={16} />{text}</li>
            ))}
          </ul>
        </div>

        {error && (
          <div className="form-error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <button
          ref={wechatRef}
          type="button"
          className="btn btn-wechat btn-block auth-wechat-submit"
          onClick={handleWechatLogin}
          disabled={loading}
        >
          {loading ? <LoaderCircle size={20} className="spin" /> : <WeChatGlyph size={22} />}
          <span>{loading ? '正在前往 WX 统一身份授权…' : '微信授权登录'}</span>
          {!loading && <span className="btn-wechat-badge">WX OAuth</span>}
        </button>

        <p className="auth-hint auth-hint-wechat">
          <ShieldCheck size={14} />
          映刻已接入 WX 统一身份，不再提供本地密码或演示账号登录。
        </p>
      </div>
    </div>
  );
}
