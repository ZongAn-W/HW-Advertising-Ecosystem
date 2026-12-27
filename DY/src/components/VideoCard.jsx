import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Play } from 'lucide-react';
import Avatar from './Avatar.jsx';
import { buildVideoLink, formatCount, formatDuration } from '../utils.js';

export default function VideoCard({ video, showAuthor = true }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [video?.coverUrl]);

  if (!video) return null;

  return (
    <article className="video-card">
      <Link to={buildVideoLink(video.id)} className="video-card-cover" aria-label={`播放视频：${video.title}`}>
        {video.coverUrl && !imageFailed ? (
          <img src={video.coverUrl} alt={video.title} loading="lazy" onError={() => setImageFailed(true)} />
        ) : (
          <span className="video-card-cover-placeholder">
            <Play size={34} />
          </span>
        )}
        <span className="video-card-shade" />
        {video.duration > 0 && <span className="video-card-duration">{formatDuration(video.duration)}</span>}
        <span className="video-card-hover">
          <span>
            <Play size={22} fill="currentColor" />
          </span>
        </span>
        <span className="video-card-stats">
          <span>
            <Play size={13} fill="currentColor" />
            {formatCount(video.viewsCount)}
          </span>
          <span>
            <Heart size={13} fill="currentColor" />
            {formatCount(video.likeCount)}
          </span>
        </span>
      </Link>
      <div className="video-card-info">
        <Link to={buildVideoLink(video.id)} className="video-card-title" title={video.title}>
          {video.title}
        </Link>
        {showAuthor && video.author && (
          <Link to={`/user/${video.author.id}`} className="video-card-author">
            <Avatar user={video.author} size={22} />
            <span>{video.author.nickname}</span>
          </Link>
        )}
      </div>
    </article>
  );
}

export function VideoGridSkeleton({ count = 8 }) {
  return (
    <div className="video-grid" aria-label="内容加载中">
      {Array.from({ length: count }, (_, index) => (
        <div className="video-card skeleton-card" key={index}>
          <div className="video-card-cover skeleton" />
          <div className="video-card-info">
            <span className="skeleton skeleton-line" style={{ width: '82%' }} />
            <span className="skeleton skeleton-line short" style={{ width: '42%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
