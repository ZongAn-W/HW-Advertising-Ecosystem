import { useEffect, useState } from 'react';
import { AlertCircle, Check, LoaderCircle, X } from 'lucide-react';
import { api } from '../api.js';
import { useApp } from '../context/AppContext.jsx';
import Avatar from './Avatar.jsx';

const AVATAR_PRESETS = Array.from({ length: 6 }, (_, index) => `/media/avatars/preset-${index + 1}.svg`);

export default function EditProfileModal({ open, onClose }) {
  const { user, setUser, notify } = useApp();
  const [nickname, setNickname] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !user) return;
    setNickname(user.nickname || '');
    setBio(user.bio || '');
    setAvatarUrl(user.avatarUrl || null);
    setError('');
    setSaving(false);
  }, [open, user]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open, saving, onClose]);

  if (!open || !user) return null;

  const handleSave = async (event) => {
    event.preventDefault();
    if (saving) return;
    const cleanNickname = nickname.trim();
    if (!cleanNickname) {
      setError('昵称不能为空');
      return;
    }
    if (Array.from(cleanNickname).length > 20) {
      setError('昵称不能超过 20 个字符');
      return;
    }
    if (bio.trim().length > 100) {
      setError('个人简介不能超过 100 个字符');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const data = await api.users.updateMe({
        nickname: cleanNickname,
        bio: bio.trim(),
        avatarUrl: avatarUrl || null,
      });
      setUser((previous) => ({ ...previous, ...data.user }));
      notify('个人资料已更新', 'success');
      onClose();
    } catch (requestError) {
      setError(requestError.message || '保存失败，请稍后再试');
    } finally {
      setSaving(false);
    }
  };

  const avatarOptions = [{ url: null, label: '默认' }, ...AVATAR_PRESETS.map((url, index) => ({ url, label: ['晴空', '晚风', '山野', '海岸', '星辰', '赤霞'][index] }))];

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
      role="presentation"
    >
      <div className="edit-card" role="dialog" aria-modal="true" aria-label="编辑个人资料">
        <header className="edit-header">
          <div>
            <h2>编辑资料</h2>
            <p>让大家更好地认识你</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={saving} aria-label="关闭">
            <X size={20} />
          </button>
        </header>

        <form onSubmit={handleSave} className="edit-form" noValidate>
          <div className="edit-avatar-preview">
            <Avatar user={{ ...user, nickname, avatarUrl }} size={76} ring />
            <div>
              <strong>{nickname.trim() || '你的昵称'}</strong>
              <span>@{user.username}</span>
            </div>
          </div>

          <div className="field">
            <span className="field-label">选择头像</span>
            <div className="avatar-options">
              {avatarOptions.map((option) => {
                const selected = avatarUrl === option.url;
                return (
                  <button
                    key={option.label}
                    type="button"
                    className={`avatar-option ${selected ? 'selected' : ''}`}
                    onClick={() => setAvatarUrl(option.url)}
                    title={option.label}
                    aria-label={`选择头像：${option.label}`}
                    aria-pressed={selected}
                    disabled={saving}
                  >
                    <Avatar user={{ ...user, nickname, avatarUrl: option.url }} size={44} />
                    {selected && (
                      <span className="avatar-option-check">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="field">
            <span className="field-label">
              昵称 <em>{Array.from(nickname).length}/20</em>
            </span>
            <input
              type="text"
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="输入展示昵称"
              maxLength={20}
              disabled={saving}
              autoFocus
            />
          </label>

          <label className="field">
            <span className="field-label">
              个人简介 <em>{bio.length}/100</em>
            </span>
            <textarea
              value={bio}
              onChange={(event) => setBio(event.target.value.slice(0, 100))}
              placeholder="介绍一下自己，或者写一句喜欢的话…"
              rows={3}
              maxLength={100}
              disabled={saving}
            />
          </label>

          {error && (
            <div className="form-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          <div className="edit-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <LoaderCircle size={17} className="spin" /> : null}
              {saving ? '保存中…' : '保存修改'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
