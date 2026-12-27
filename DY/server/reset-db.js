import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabaseStats, initDatabase } from './database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const dbPath = process.env.DB_PATH || path.join(ROOT, 'data', 'yingke.db');

const db = initDatabase({ dbPath, reset: true, seed: true });
const stats = getDatabaseStats(db);
db.close();

console.log('数据库已重建并写入演示数据：');
console.log(`  ${dbPath}`);
console.log(
  `  用户 ${stats.users} · 视频 ${stats.videos} · 评论 ${stats.comments} · 点赞 ${stats.likes} · 收藏 ${stats.favorites} · 关注 ${stats.follows}`
);
console.log('  登录方式：通过 WX 模拟微信 OAuth 登录（不提供本地账号或密码）');
