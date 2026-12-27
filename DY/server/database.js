import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';
import {
  DEMO_PASSWORD,
  seedUsers,
  seedVideos,
  seedFollows,
} from './seed-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(__dirname, 'schema.sql');

function isoHoursAgo(nowMs, hoursAgo) {
  return new Date(nowMs - hoursAgo * 60 * 60 * 1000).toISOString();
}

function removeDatabaseFiles(dbPath) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const target = `${dbPath}${suffix}`;
    if (fs.existsSync(target)) fs.rmSync(target, { force: true });
  }
}

/**
 * 向空数据库写入演示数据。整个过程在一个事务里，失败会完整回滚。
 */
export function seedDatabase(db, { password = DEMO_PASSWORD, nowMs = Date.now() } = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existing.count > 0) return { seeded: false };

  const insertUser = db.prepare(
    `INSERT INTO users (username, nickname, password_hash, avatar_url, bio, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertVideo = db.prepare(
    `INSERT INTO videos (
       user_id, title, description, tags, video_url, cover_url, duration,
       music_title, location, views_count, like_count, comment_count,
       favorite_count, share_count, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertLike = db.prepare(
    'INSERT INTO likes (user_id, video_id, created_at) VALUES (?, ?, ?)'
  );
  const insertFavorite = db.prepare(
    'INSERT INTO favorites (user_id, video_id, created_at) VALUES (?, ?, ?)'
  );
  const insertComment = db.prepare(
    'INSERT INTO comments (video_id, user_id, content, created_at) VALUES (?, ?, ?, ?)'
  );
  const insertFollow = db.prepare(
    'INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)'
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    const userIds = new Map();
    const passwordHash = hashPassword(password);
    let userIndex = 0;
    for (const user of seedUsers) {
      const createdAt = isoHoursAgo(nowMs, 24 * 30 - userIndex * 0.4);
      const result = insertUser.run(
        user.username,
        user.nickname,
        passwordHash,
        `/media/avatars/${user.username}.svg`,
        user.bio,
        createdAt
      );
      userIds.set(user.username, Number(result.lastInsertRowid));
      userIndex += 1;
    }

    const videoIds = new Map();
    for (const video of seedVideos) {
      const authorId = userIds.get(video.author);
      const createdAt = isoHoursAgo(nowMs, video.hoursAgo);
      const result = insertVideo.run(
        authorId,
        video.title,
        video.description,
        JSON.stringify(video.tags),
        `/media/videos/${video.slug}.mp4`,
        `/media/covers/${video.slug}.jpg`,
        video.duration,
        video.music,
        video.location,
        video.views,
        video.likes.length,
        video.comments.length,
        video.favorites.length,
        video.shares,
        createdAt
      );
      const videoId = Number(result.lastInsertRowid);
      videoIds.set(video.slug, videoId);

      video.likes.forEach((username, index) => {
        insertLike.run(
          userIds.get(username),
          videoId,
          isoHoursAgo(nowMs, Math.max(0.1, video.hoursAgo - 0.15 - index * 0.08))
        );
      });
      video.favorites.forEach((username, index) => {
        insertFavorite.run(
          userIds.get(username),
          videoId,
          isoHoursAgo(nowMs, Math.max(0.1, video.hoursAgo - 0.35 - index * 0.1))
        );
      });
      for (const comment of video.comments) {
        insertComment.run(
          videoId,
          userIds.get(comment.user),
          comment.text,
          isoHoursAgo(nowMs, comment.hoursAgo)
        );
      }
    }

    let followIndex = 0;
    for (const [follower, targets] of Object.entries(seedFollows)) {
      for (const target of targets) {
        insertFollow.run(
          userIds.get(follower),
          userIds.get(target),
          isoHoursAgo(nowMs, 24 * 5 - followIndex * 0.13)
        );
        followIndex += 1;
      }
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return { seeded: true };
}

export function getDatabaseStats(db) {
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return {
    users: count('users'),
    videos: count('videos'),
    likes: count('likes'),
    favorites: count('favorites'),
    comments: count('comments'),
    follows: count('follows'),
  };
}

/**
 * 打开（必要时创建）数据库。首次启动会自动建表并写入演示数据。
 */
export function initDatabase({
  dbPath,
  reset = false,
  seed = true,
  password = DEMO_PASSWORD,
} = {}) {
  if (!dbPath) throw new Error('initDatabase 需要 dbPath');
  const inMemory = dbPath === ':memory:';
  if (!inMemory) fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (reset && !inMemory) removeDatabaseFiles(dbPath);

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (!inMemory) db.exec('PRAGMA journal_mode = WAL;');
  db.exec(fs.readFileSync(schemaPath, 'utf8'));
  ensureUserAdUidColumn(db);

  if (seed) seedDatabase(db, { password });

  return db;
}

/** 旧库平滑升级：阶段 4 起映刻用户保存 WX 广告平台签发的匿名 ad_uid（只用于广告投放/上报）。 */
function ensureUserAdUidColumn(db) {
  const columns = db.prepare('PRAGMA table_info(users)').all();
  if (!columns.some((column) => column.name === 'ad_uid')) {
    db.exec('ALTER TABLE users ADD COLUMN ad_uid TEXT');
  }
  // 索引放在列迁移之后，避免旧库执行 schema.sql 时因列尚不存在而失败。
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_ad_uid ON users(ad_uid)');
}
