import { Link } from 'react-router-dom';

export function LogoMark({ size = 38 }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }}>
      <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
        <rect x="8.5" y="4" width="27" height="31" rx="8.5" fill="#25f4ee" opacity="0.88" />
        <rect x="4.5" y="6.5" width="27" height="31" rx="8.5" fill="#fe2c55" opacity="0.92" />
        <rect x="6.5" y="5" width="27" height="31" rx="8.5" fill="#111118" />
        <path d="M17.2 13.2c0-.9 1-1.5 1.8-1l9.6 5.8c.8.5.8 1.6 0 2.1l-9.6 5.8c-.8.5-1.8-.1-1.8-1V13.2Z" fill="#ffffff" />
      </svg>
    </span>
  );
}

export default function Logo({ size = 38, withSub = true, className = '' }) {
  return (
    <Link to="/" className={`logo ${className}`} aria-label="映刻首页">
      <LogoMark size={size} />
      <span className="logo-words">
        <span className="logo-text">
          映刻<span className="logo-dot">.</span>
        </span>
        {withSub && <span className="logo-sub">YINGKE · 发现此刻</span>}
      </span>
    </Link>
  );
}
