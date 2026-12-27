import { useEffect, useState } from 'react';
import { hashAccent } from '../utils.js';

export default function Avatar({ user, size = 40, className = '', ring = false }) {
  const [failed, setFailed] = useState(false);
  const url = user?.avatarUrl;
  const name = user?.nickname || user?.username || '映';

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const style = { width: size, height: size, flexShrink: 0 };
  const classes = `avatar ${ring ? 'avatar-ring' : ''} ${className}`.trim();

  if (url && !failed) {
    return (
      <img
        className={classes}
        style={style}
        src={url}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  const [c1, c2] = hashAccent(user?.username || name);
  const initial = Array.from(name)[0] || '映';
  return (
    <span
      className={`${classes} avatar-fallback`}
      style={{
        ...style,
        fontSize: Math.max(11, Math.round(size * 0.42)),
        background: `linear-gradient(135deg, ${c1}, ${c2})`,
      }}
      aria-label={name}
    >
      {initial}
    </span>
  );
}
