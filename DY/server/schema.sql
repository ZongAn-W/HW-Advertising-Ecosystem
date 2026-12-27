-- 映刻短视频网站 · SQLite 数据库结构
-- 所有时间字段均使用 ISO 8601 UTC 字符串保存

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  nickname      TEXT    NOT NULL,
  password_hash TEXT    NOT NULL,
  avatar_url    TEXT,
  ad_uid        TEXT,
  bio           TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS videos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title          TEXT    NOT NULL,
  description    TEXT    NOT NULL DEFAULT '',
  tags           TEXT    NOT NULL DEFAULT '[]',
  video_url      TEXT    NOT NULL,
  cover_url      TEXT    NOT NULL,
  duration       REAL    NOT NULL DEFAULT 0,
  music_title    TEXT    NOT NULL DEFAULT '',
  location       TEXT    NOT NULL DEFAULT '',
  views_count    INTEGER NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  like_count     INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  comment_count  INTEGER NOT NULL DEFAULT 0 CHECK (comment_count >= 0),
  favorite_count INTEGER NOT NULL DEFAULT 0 CHECK (favorite_count >= 0),
  share_count    INTEGER NOT NULL DEFAULT 0 CHECK (share_count >= 0),
  created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS likes (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id   INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, video_id)
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id   INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, video_id)
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id <> following_id)
);

CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id   INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content    TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_videos_user_id ON videos(user_id);
CREATE INDEX IF NOT EXISTS idx_videos_created_at ON videos(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_video_id ON comments(video_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_likes_video_id ON likes(video_id);
CREATE INDEX IF NOT EXISTS idx_favorites_video_id ON favorites(video_id);
CREATE INDEX IF NOT EXISTS idx_follows_following_id ON follows(following_id);

-- 微信登录：一个微信身份（openid）绑定一个本地映刻账号
CREATE TABLE IF NOT EXISTS wechat_accounts (
  openid        TEXT    PRIMARY KEY,
  unionid       TEXT,
  user_id       INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  nickname      TEXT    NOT NULL,
  avatar_color  TEXT    NOT NULL DEFAULT '#07c160',
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- OAuth state 一次性票据：只保存哈希，10 分钟过期
CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash    TEXT    PRIMARY KEY,
  redirect_uri  TEXT    NOT NULL,
  return_to     TEXT    NOT NULL DEFAULT '/',
  created_at    TEXT    NOT NULL,
  expires_at    TEXT    NOT NULL,
  used_at       TEXT
);

CREATE INDEX IF NOT EXISTS idx_wechat_accounts_unionid ON wechat_accounts(unionid);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);
