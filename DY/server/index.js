import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import {
  getDatabaseStats,
  initDatabase,
} from './database.js';
import { DEFAULT_JWT_SECRET } from './auth.js';
import {
  DEFAULT_WX_BASE_URL,
  DEFAULT_WX_CLIENT_ID,
  DEFAULT_WX_CLIENT_SECRET,
} from './wechat.js';
import {
  DEFAULT_AD_MEMBER_KEY,
  DEFAULT_AD_MEMBER_SECRET,
  DEFAULT_AD_REQUEST_TIMEOUT_MS,
} from './ad-client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '127.0.0.1';
const dbPath = process.env.DB_PATH || path.join(ROOT, 'data', 'yingke.db');
const uploadDir = process.env.UPLOAD_DIR || path.join(ROOT, 'uploads');
const clientDist = process.env.CLIENT_DIST || path.join(ROOT, 'dist');
const jwtSecret = process.env.JWT_SECRET || DEFAULT_JWT_SECRET;
const wxBaseUrl = process.env.WX_BASE_URL || DEFAULT_WX_BASE_URL;
const wxClientId = process.env.WX_CLIENT_ID || DEFAULT_WX_CLIENT_ID;
const wxClientSecret = process.env.WX_CLIENT_SECRET || DEFAULT_WX_CLIENT_SECRET;
const wxRedirectUri =
  process.env.WX_REDIRECT_URI || `http://${host}:${port}/api/auth/wechat/callback`;
const adMemberBaseUrl = process.env.AD_MEMBER_BASE_URL || wxBaseUrl;
const adMemberKey = process.env.AD_MEMBER_KEY || DEFAULT_AD_MEMBER_KEY;
const adMemberSecret = process.env.AD_MEMBER_SECRET || DEFAULT_AD_MEMBER_SECRET;
const adRequestTimeoutMs = Number(process.env.AD_REQUEST_TIMEOUT_MS || DEFAULT_AD_REQUEST_TIMEOUT_MS);

const db = initDatabase({
  dbPath,
  reset: process.env.RESET_DB === 'true',
});
const app = createApp({
  db,
  uploadDir,
  clientDist: fs.existsSync(clientDist) ? clientDist : null,
  jwtSecret,
  wxBaseUrl,
  wxClientId,
  wxClientSecret,
  wxRedirectUri,
  adMemberBaseUrl,
  adMemberKey,
  adMemberSecret,
  adRequestTimeoutMs,
});

const server = app.listen(port, host, () => {
  const stats = getDatabaseStats(db);
  console.log('');
  console.log('  映刻 · 短视频网站已启动');
  console.log(`  API 服务   http://${host}:${port}`);
  console.log(`  前端页面   http://${host}:${port}${fs.existsSync(clientDist) ? '' : ' （开发模式请打开 Vite 输出的地址）'}`);
  console.log(`  数据库     ${dbPath}`);
  console.log(
    `  数据概览   用户 ${stats.users} · 视频 ${stats.videos} · 评论 ${stats.comments} · 点赞 ${stats.likes}`
  );
  console.log('  登录方式   仅 WX 统一身份（微信登录，无本地密码登录）');
  console.log(`  微信登录   WX ${wxBaseUrl} · 应用 ${wxClientId}`);
  console.log(`  微信回调   ${wxRedirectUri}`);
  console.log(`  广告平台   ${adMemberBaseUrl} · 媒体会员 ${adMemberKey}（签名凭据仅保存在服务端）`);
  if (jwtSecret === DEFAULT_JWT_SECRET) {
    console.log('  提示       当前使用本地默认 JWT 密钥，正式部署请设置环境变量 JWT_SECRET');
  }
  console.log('');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${port} 已被占用，请设置环境变量 PORT 使用其他端口后重试。`);
  } else {
    console.error('服务启动失败：', error);
  }
  process.exitCode = 1;
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => {
    try {
      db.close();
    } catch {
      // 数据库可能已经关闭
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
