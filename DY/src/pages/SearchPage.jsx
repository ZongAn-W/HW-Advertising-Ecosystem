import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Compass, Hash, LoaderCircle, RotateCcw, Search, SearchX } from 'lucide-react';
import { api } from '../api.js';
import VideoCard, { VideoGridSkeleton } from '../components/VideoCard.jsx';

const SEARCH_LIMIT = 20;

export default function SearchPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const q = (searchParams.get('q') || '').trim();
  const tag = (searchParams.get('tag') || '').trim().replace(/^#/, '');

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const seqRef = useRef(0);

  const loadResults = useCallback(
    async (pageNumber, append) => {
      if (!q && !tag) {
        seqRef.current += 1;
        setItems([]);
        setTotal(0);
        setHasMore(false);
        setError('');
        setLoading(false);
        return;
      }
      const seq = append ? seqRef.current : ++seqRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const data = await api.videos.list({ q, tag, page: pageNumber, limit: SEARCH_LIMIT });
        if (seq !== seqRef.current) return;
        const fresh = Array.isArray(data?.items) ? data.items : [];
        setItems((previous) => (append ? [...previous, ...fresh.filter((item) => !previous.some((old) => old.id === item.id))] : fresh));
        setTotal(Number(data?.total) || fresh.length);
        setHasMore(Boolean(data?.hasMore));
        setPage(pageNumber);
      } catch (requestError) {
        if (seq !== seqRef.current) return;
        if (append) setError('');
        else {
          setError(requestError.message || '搜索失败，请稍后再试');
          setItems([]);
          setTotal(0);
          setHasMore(false);
        }
      } finally {
        if (seq === seqRef.current) {
          if (append) setLoadingMore(false);
          else setLoading(false);
        }
      }
    },
    [q, tag]
  );

  useEffect(() => {
    setItems([]);
    setPage(1);
    loadResults(1, false);
  }, [loadResults]);

  const hasQuery = Boolean(q || tag);
  const heading = tag ? `#${tag}` : `“${q}”`;

  return (
    <div className="page-container search-page">
      <div className="search-header">
        <button type="button" className="back-link" onClick={() => navigate(-1)}>
          <ArrowLeft size={17} />
          返回
        </button>
        {hasQuery ? (
          <>
            <span className="eyebrow">
              {tag ? <Hash size={14} /> : <Search size={14} />}
              {tag ? '话题搜索' : '搜索结果'}
            </span>
            <h1>
              {tag ? '话题 ' : '搜索 '}
              {heading}
            </h1>
            <p>{loading ? '正在搜索…' : `共找到 ${total} 个相关视频`}</p>
          </>
        ) : (
          <>
            <span className="eyebrow">
              <Search size={14} />
              搜索
            </span>
            <h1>搜一搜，发现此刻</h1>
            <p>在顶部搜索框输入视频标题、话题或创作者昵称，开始探索吧。</p>
          </>
        )}
      </div>

      {!hasQuery && (
        <div className="gate-card search-empty-card">
          <span className="gate-icon">
            <Search size={30} />
          </span>
          <h2>输入关键词开始搜索</h2>
          <p>比如：日落、治愈、露营、夜骑、橘猫、手冲咖啡……</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/discover')}>
            <Compass size={16} />
            去发现页看看热门话题
          </button>
        </div>
      )}

      {hasQuery && loading && <VideoGridSkeleton count={8} />}

      {hasQuery && !loading && error && (
        <div className="gate-card">
          <span className="gate-icon">
            <RotateCcw size={28} />
          </span>
          <h2>搜索出了点小问题</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => loadResults(1, false)}>
            <RotateCcw size={16} />
            重新搜索
          </button>
        </div>
      )}

      {hasQuery && !loading && !error && items.length === 0 && (
        <div className="gate-card">
          <span className="gate-icon">
            <SearchX size={30} />
          </span>
          <h2>没有找到相关内容</h2>
          <p>换个关键词或话题再试试，或者去发现页看看大家都在看什么。</p>
          <div className="gate-actions">
            {tag && q === '' && (
              <Link to={`/search?q=${encodeURIComponent(tag)}`} className="btn btn-ghost">
                改用关键词“{tag}”搜索
              </Link>
            )}
            <button type="button" className="btn btn-primary" onClick={() => navigate('/discover')}>
              <Compass size={16} />
              去发现页逛逛
            </button>
          </div>
        </div>
      )}

      {hasQuery && !loading && !error && items.length > 0 && (
        <>
          <div className="video-grid">
            {items.map((video) => (
              <VideoCard key={video.id} video={video} />
            ))}
          </div>
          {hasMore && (
            <div className="load-more-wrap">
              <button type="button" className="btn btn-ghost" onClick={() => loadResults(page + 1, true)} disabled={loadingMore}>
                {loadingMore ? <LoaderCircle size={17} className="spin" /> : null}
                {loadingMore ? '加载中…' : `加载更多（已显示 ${items.length} / ${total}）`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
