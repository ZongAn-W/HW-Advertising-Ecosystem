import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, LogIn, MessageCircle, Send, Trash2, X } from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../context/AppContext.jsx';
import { formatCount, relativeTime } from '../utils.js';
import Avatar from './Avatar.jsx';

export default function CommentsDrawer({ video, onClose, onCommentCountChange }) {
  const { user, openAuth, notify } = useApp();
  const [comments, setComments] = useState([]);
  const [total, setTotal] = useState(video?.commentCount ?? 0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [input, setInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const onCountRef = useRef(onCommentCountChange);
  onCountRef.current = onCommentCountChange;

  const loadComments = useCallback(async () => {
    if (!video?.id) return;
    setLoading(true);
    setError('');
    try {
      const data = await api.videos.comments(video.id);
      const items = data?.items || data?.comments || [];
      setComments(items);
      const nextTotal = data?.total ?? data?.commentCount ?? items.length;
      setTotal(nextTotal);
      onCountRef.current?.(nextTotal);
    } catch (requestError) {
      setError(requestError.message || '评论加载失败');
    } finally {
      setLoading(false);
    }
  }, [video?.id]);

  useEffect(() => {
    setInput('');
    setDeletingId(null);
    setComments([]);
    setTotal(video?.commentCount ?? 0);
    loadComments();
  }, [video?.id, loadComments]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = async () => {
    const content = input.trim();
    if (!content) {
      notify('说点什么再发送吧', 'info');
      return;
    }
    if (!user) {
      openAuth('login');
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    try {
      const data = await api.videos.addComment(video.id, content);
      const nextTotal = data.commentCount ?? total + 1;
      setComments((previous) => [data.comment, ...previous]);
      setTotal(nextTotal);
      setInput('');
      onCountRef.current?.(nextTotal);
      notify('评论发布成功', 'success');
      if (listRef.current) listRef.current.scrollTop = 0;
    } catch (requestError) {
      if (requestError.status === 401) openAuth('login');
      notify(requestError.message || '评论发布失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (comment) => {
    if (deletingId) return;
    const confirmed = window.confirm('确定删除这条评论吗？删除后无法恢复。');
    if (!confirmed) return;
    setDeletingId(comment.id);
    try {
      const data = await api.videos.deleteComment(comment.id);
      const remaining = comments.filter((item) => item.id !== comment.id);
      setComments(remaining);
      const nextTotal = data?.commentCount ?? Math.max(0, total - 1);
      setTotal(nextTotal);
      onCountRef.current?.(nextTotal);
      notify('评论已删除', 'success');
    } catch (requestError) {
      notify(requestError.message || '删除失败', 'error');
      if (requestError.status === 404) loadComments();
    } finally {
      setDeletingId(null);
    }
  };

  if (!video) return null;

  return (
    <div className="comments-layer">
      <div className="comments-backdrop" onMouseDown={onClose} aria-hidden="true" />
      <aside className="comments-panel" role="dialog" aria-modal="true" aria-label="评论区" onMouseDown={(event) => event.stopPropagation()}>
        <header className="comments-header">
          <div>
            <h3>评论</h3>
            <span>{formatCount(total)} 条讨论</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭评论区">
            <X size={20} />
          </button>
        </header>

        <div className="comments-list" ref={listRef}>
          {loading && (
            <div className="comment-skeletons" aria-label="评论加载中">
              {[0, 1, 2].map((index) => (
                <div className="comment-skeleton" key={index}>
                  <span className="skeleton skeleton-avatar" />
                  <div>
                    <span className="skeleton skeleton-line short" />
                    <span className="skeleton skeleton-line" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && error && (
            <div className="comments-state">
              <p>{error}</p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={loadComments}>
                重新加载
              </button>
            </div>
          )}

          {!loading && !error && comments.length === 0 && (
            <div className="comments-state comments-empty">
              <span className="empty-icon">
                <MessageCircle size={30} />
              </span>
              <h4>还没有评论</h4>
              <p>来抢个沙发，说点友善又好玩的话吧～</p>
            </div>
          )}

          {!loading &&
            !error &&
            comments.map((comment) => (
              <article className="comment-item" key={comment.id}>
                <Avatar user={comment.author} size={38} />
                <div className="comment-main">
                  <div className="comment-meta">
                    <strong>{comment.author?.nickname || '映刻用户'}</strong>
                    {comment.isVideoAuthor && <span className="badge-author">作者</span>}
                    <span className="comment-time">{relativeTime(comment.createdAt)}</span>
                  </div>
                  <p className="comment-content">{comment.content}</p>
                </div>
                {comment.canDelete && (
                  <button
                    type="button"
                    className="comment-delete"
                    onClick={() => handleDelete(comment)}
                    disabled={deletingId === comment.id}
                    aria-label="删除评论"
                    title="删除评论"
                  >
                    {deletingId === comment.id ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} />}
                  </button>
                )}
              </article>
            ))}
        </div>

        <footer className="comments-footer">
          {user ? (
            <>
              <Avatar user={user} size={34} />
              <div className="comment-input-wrap">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(event) => setInput(event.target.value.slice(0, 200))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      handleSubmit();
                    }
                  }}
                  placeholder="留下你的友善评论…"
                  rows={1}
                  maxLength={200}
                  disabled={submitting}
                  aria-label="发表评论"
                />
                {input.length > 150 && <span className="comment-counter">{input.length}/200</span>}
              </div>
              <button type="button" className="comment-send" onClick={handleSubmit} disabled={submitting || !input.trim()} aria-label="发送评论">
                {submitting ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />}
              </button>
            </>
          ) : (
            <button type="button" className="comments-login-btn" onClick={() => openAuth('login')}>
              <LogIn size={17} />
              <span>登录后参与评论，分享你的想法</span>
            </button>
          )}
        </footer>
      </aside>
    </div>
  );
}
