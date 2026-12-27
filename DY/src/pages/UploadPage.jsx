import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  FileVideo,
  Film,
  Hash,
  ImagePlus,
  LoaderCircle,
  LogIn,
  MapPin,
  Music2,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react';
import { uploadVideo } from '../api.js';
import { useApp } from '../context/AppContext.jsx';
import { formatUploadSize, parseTagsInput } from '../utils.js';

const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
const COVER_EXT = /\.(jpe?g|png|webp)$/i;

export default function UploadPage() {
  const { user, authReady, openAuth, notify } = useApp();
  const navigate = useNavigate();

  const [file, setFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [coverFile, setCoverFile] = useState(null);
  const [coverUrl, setCoverUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [location, setLocation] = useState('');
  const [musicTitle, setMusicTitle] = useState('');
  const [duration, setDuration] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);

  const videoInputRef = useRef(null);
  const coverInputRef = useRef(null);

  useEffect(
    () => () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    },
    [videoUrl]
  );

  useEffect(
    () => () => {
      if (coverUrl) URL.revokeObjectURL(coverUrl);
    },
    [coverUrl]
  );

  if (!authReady) {
    return (
      <div className="page-container page-center">
        <LoaderCircle size={30} className="spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="page-container gate-page">
        <div className="gate-card">
          <span className="gate-icon">
            <UploadCloud size={32} />
          </span>
          <h2>登录后发布作品</h2>
          <p>分享你记录的生活瞬间，让更多人看见此刻。支持 MP4、WebM、MOV、M4V 格式，单个视频不超过 200MB。</p>
          <button type="button" className="btn btn-primary" onClick={() => openAuth('login')}>
            <LogIn size={17} />
            登录 / 注册
          </button>
        </div>
      </div>
    );
  }

  const acceptVideoFile = (nextFile) => {
    if (!nextFile || submitting) return;
    if (!VIDEO_EXT.test(nextFile.name)) {
      setError('视频格式仅支持 MP4、WebM、MOV、M4V');
      return;
    }
    if (nextFile.size > MAX_VIDEO_BYTES) {
      setError('视频文件不能超过 200MB，请压缩后再上传');
      return;
    }
    setError('');
    setVideoUrl(URL.createObjectURL(nextFile));
    setFile(nextFile);
    setDuration(0);
    setCoverFile(null);
    setCoverUrl('');
    setProgress(0);
    setTitle((previous) => previous || nextFile.name.replace(/\.[^.]+$/, '').slice(0, 60));
  };

  const acceptCoverFile = (nextFile) => {
    if (!nextFile || submitting) return;
    if (!COVER_EXT.test(nextFile.name) && !/^image\/(jpeg|png|webp)$/.test(nextFile.type || '')) {
      setError('封面格式仅支持 JPG、PNG、WebP');
      return;
    }
    if (nextFile.size > MAX_COVER_BYTES) {
      setError('封面图片不能超过 5MB');
      return;
    }
    setError('');
    setCoverUrl(URL.createObjectURL(nextFile));
    setCoverFile(nextFile);
  };

  const parsedTags = parseTagsInput(tagsInput);

  const resetForm = () => {
    setFile(null);
    setVideoUrl('');
    setCoverFile(null);
    setCoverUrl('');
    setTitle('');
    setDescription('');
    setTagsInput('');
    setLocation('');
    setMusicTitle('');
    setDuration(0);
    setProgress(0);
    setError('');
    if (videoInputRef.current) videoInputRef.current.value = '';
    if (coverInputRef.current) coverInputRef.current.value = '';
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (!file) {
      setError('请先选择要上传的视频文件');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('请填写视频标题');
      return;
    }
    if (cleanTitle.length > 60) {
      setError('视频标题不能超过 60 个字');
      return;
    }
    if (description.trim().length > 500) {
      setError('视频描述不能超过 500 个字');
      return;
    }
    if (location.trim().length > 30) {
      setError('拍摄地点不能超过 30 个字');
      return;
    }
    if (musicTitle.trim().length > 60) {
      setError('音乐名称不能超过 60 个字');
      return;
    }
    if (parsedTags.length > 5) {
      setError('最多添加 5 个话题');
      return;
    }
    const tooLongTag = parsedTags.find((tag) => Array.from(tag).length > 16);
    if (tooLongTag) {
      setError(`话题「${tooLongTag}」超过 16 个字，请缩短后再发布`);
      return;
    }

    const formData = new FormData();
    formData.append('video', file);
    if (coverFile) formData.append('cover', coverFile);
    formData.append('title', cleanTitle);
    formData.append('description', description.trim());
    formData.append('tags', parsedTags.join(' '));
    formData.append('location', location.trim());
    formData.append('musicTitle', musicTitle.trim());
    formData.append('duration', String(Number.isFinite(duration) ? duration : 0));

    setError('');
    setProgress(0);
    setSubmitting(true);
    try {
      const data = await uploadVideo(formData, (value) => setProgress(value));
      notify('作品发布成功，已经为你播放啦', 'success');
      navigate(`/?v=${data.video.id}`);
    } catch (requestError) {
      if (requestError.status === 401) {
        openAuth('login');
      }
      setError(requestError.message || '发布失败，请稍后再试');
      setProgress(0);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-container upload-page">
      <div className="upload-header">
        <span className="eyebrow">
          <Film size={14} />
          CREATE · 发布作品
        </span>
        <h1>分享你的此刻</h1>
        <p>上传一段视频，记录生活里那些值得被看见的瞬间。</p>
      </div>

      <form className="upload-layout" onSubmit={handleSubmit} noValidate>
        <section className="upload-preview-card">
          <div
            className={`upload-dropzone ${dragging ? 'dragging' : ''} ${file ? 'has-file' : ''}`}
            onClick={() => {
              if (!file && !submitting) videoInputRef.current?.click();
            }}
            onKeyDown={(event) => {
              if (!file && !submitting && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                videoInputRef.current?.click();
              }
            }}
            role={!file ? 'button' : undefined}
            tabIndex={!file ? 0 : undefined}
            aria-label={!file ? '点击或拖拽上传视频' : undefined}
            onDragOver={(event) => {
              event.preventDefault();
              if (!submitting) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const dropped = event.dataTransfer?.files?.[0];
              if (dropped) acceptVideoFile(dropped);
            }}
          >
            {file && videoUrl ? (
              <>
                <video
                  key={videoUrl}
                  className="upload-video-preview"
                  src={videoUrl}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={(event) => {
                    const value = event.currentTarget.duration;
                    if (Number.isFinite(value) && value > 0) setDuration(value);
                  }}
                />
                <div className="upload-preview-top">
                  <span className="upload-file-chip">
                    <FileVideo size={14} />
                    {file.name.length > 22 ? `${file.name.slice(0, 19)}…${file.name.slice(-4)}` : file.name}
                  </span>
                  <span className="upload-file-chip">{formatUploadSize(file.size)}</span>
                </div>
              </>
            ) : (
              <div className="upload-empty-state">
                <span className="upload-cloud-icon">
                  <UploadCloud size={40} />
                </span>
                <h3>{dragging ? '松开鼠标，放下视频' : '点击或拖拽视频到此处'}</h3>
                <p>支持 MP4、WebM、MOV、M4V，单个文件不超过 200MB</p>
                <span className="btn btn-primary upload-choose-btn">
                  <FileVideo size={17} />
                  选择视频文件
                </span>
                <em>竖屏 9:16 视频在信息流中展示效果最佳</em>
              </div>
            )}
          </div>
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/x-m4v,.mp4,.webm,.mov,.m4v"
            className="visually-hidden"
            onChange={(event) => {
              const selected = event.target.files?.[0];
              if (selected) acceptVideoFile(selected);
              event.target.value = '';
            }}
            disabled={submitting}
            tabIndex={-1}
            aria-label="选择视频文件"
          />

          <div className="upload-preview-footer">
            <div className="upload-meta-line">
              {file ? (
                <>
                  <span>
                    <FileVideo size={14} />
                    已选择视频
                  </span>
                  {duration > 0 && <span>时长 {Math.round(duration)} 秒</span>}
                </>
              ) : (
                <span>还没有选择视频</span>
              )}
            </div>
            <div className="upload-preview-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => videoInputRef.current?.click()}
                disabled={submitting}
              >
                <RotateCcw size={15} />
                {file ? '更换视频' : '选择视频'}
              </button>
              {file && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm} disabled={submitting}>
                  清空重选
                </button>
              )}
            </div>
          </div>
        </section>

        <section className="upload-form-card">
          <div className="upload-form-head">
            <h2>填写作品信息</h2>
            <span>
              以 <strong>@{user.nickname}</strong> 的身份发布
            </span>
          </div>

          <label className="field">
            <span className="field-label">
              视频标题 <em>{title.length}/60</em>
            </span>
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value.slice(0, 60))}
              placeholder="一个吸引人的标题，例如：把周末交给山野和星空"
              maxLength={60}
              disabled={submitting}
            />
          </label>

          <label className="field">
            <span className="field-label">
              视频描述 <em>{description.length}/500</em>
            </span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value.slice(0, 500))}
              placeholder="说说这段视频背后的故事、当时的心情或想分享的话…"
              rows={4}
              maxLength={500}
              disabled={submitting}
            />
          </label>

          <label className="field">
            <span className="field-label">
              话题 <em>{parsedTags.length}/5</em>
            </span>
            <div className="input-with-icon">
              <Hash size={16} />
              <input
                type="text"
                value={tagsInput}
                onChange={(event) => setTagsInput(event.target.value.slice(0, 120))}
                placeholder="用空格分隔，例如：治愈 日落 周末"
                maxLength={120}
                disabled={submitting}
              />
            </div>
            {parsedTags.length > 0 ? (
              <div className="upload-tag-preview">
                {parsedTags.map((tag) => (
                  <span className={`mini-tag ${Array.from(tag).length > 16 ? 'invalid' : ''}`} key={tag}>
                    #{tag}
                  </span>
                ))}
              </div>
            ) : (
              <span className="field-hint">最多添加 5 个话题，每个话题不超过 16 个字</span>
            )}
          </label>

          <div className="field-row">
            <label className="field">
              <span className="field-label">拍摄地点（可选）</span>
              <div className="input-with-icon">
                <MapPin size={16} />
                <input
                  type="text"
                  value={location}
                  onChange={(event) => setLocation(event.target.value.slice(0, 30))}
                  placeholder="例如：杭州 · 西湖"
                  maxLength={30}
                  disabled={submitting}
                />
              </div>
            </label>
            <label className="field">
              <span className="field-label">音乐名称（可选）</span>
              <div className="input-with-icon">
                <Music2 size={16} />
                <input
                  type="text"
                  value={musicTitle}
                  onChange={(event) => setMusicTitle(event.target.value.slice(0, 60))}
                  placeholder="不填则生成「原声 - 昵称」"
                  maxLength={60}
                  disabled={submitting}
                />
              </div>
            </label>
          </div>

          <div className="field">
            <span className="field-label">视频封面（可选）</span>
            <div className="cover-picker">
              {coverUrl ? (
                <div className="cover-picker-preview">
                  <img src={coverUrl} alt="自定义封面预览" />
                  <button
                    type="button"
                    className="cover-picker-remove"
                    onClick={() => {
                      setCoverFile(null);
                      setCoverUrl('');
                      if (coverInputRef.current) coverInputRef.current.value = '';
                    }}
                    disabled={submitting}
                    aria-label="移除封面"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="cover-picker-empty"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={submitting}
                >
                  <ImagePlus size={21} />
                  <span>上传封面</span>
                </button>
              )}
              <div className="cover-picker-text">
                <strong>{coverFile ? coverFile.name : '不传封面时将使用默认封面'}</strong>
                <span>支持 JPG、PNG、WebP，不超过 5MB；推荐竖版 9:16（如 540×960）。</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={submitting}
                >
                  {coverFile ? '更换封面' : '选择封面图片'}
                </button>
              </div>
            </div>
            <input
              ref={coverInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              className="visually-hidden"
              onChange={(event) => {
                const selected = event.target.files?.[0];
                if (selected) acceptCoverFile(selected);
                event.target.value = '';
              }}
              disabled={submitting}
              tabIndex={-1}
              aria-label="选择封面图片"
            />
          </div>

          {error && (
            <div className="form-error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {submitting && (
            <div className="upload-progress" role="status" aria-live="polite">
              <div className="upload-progress-head">
                <span>{progress >= 100 ? '上传完成，正在处理视频信息…' : '正在上传作品…'}</span>
                <strong>{progress}%</strong>
              </div>
              <div className="upload-progress-track">
                <div className="upload-progress-fill" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}

          <div className="upload-submit-row">
            <p>发布前请确认视频内容为原创或已获得合法授权。</p>
            <button type="submit" className="btn btn-primary btn-lg" disabled={submitting || !file}>
              {submitting ? <LoaderCircle size={19} className="spin" /> : <UploadCloud size={19} />}
              {submitting ? '正在发布…' : '发布作品'}
            </button>
          </div>
        </section>
      </form>
    </div>
  );
}
