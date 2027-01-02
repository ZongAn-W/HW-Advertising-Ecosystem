'use strict';

const path = require('node:path');
const { createApp } = require('./src/app');
const { DEFAULT_CLIENTS } = require('./src/db');
const {
  DEFAULT_AD_UID_SECRET,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_USERNAME,
  DEFAULT_AD_PLATFORM_FEE_BPS,
  DEFAULT_AD_FREQUENCY_CAP,
  DEFAULT_AD_FREQUENCY_WINDOW_HOURS,
  DEFAULT_AD_HOLDOUT_PERCENT,
  DEFAULT_AD_ATTRIBUTION_WINDOW_DAYS,
  DEFAULT_AD_REQUEST_TTL_MINUTES,
  DEFAULT_AD_IMPRESSION_WINDOW_MINUTES,
  DEFAULT_MEMBERS,
  normalizeMembers,
} = require('./src/ad/config');

function envList(name) {
  return String(process.env[name] || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function clientsFromEnv() {
  const tbSecret = process.env.WX_TB_CLIENT_SECRET;
  const dySecret = process.env.WX_DY_CLIENT_SECRET;
  const tbExtraUris = envList('WX_TB_REDIRECT_URIS');
  const dyExtraUris = envList('WX_DY_REDIRECT_URIS');
  const rawSecret = process.env.WX_CLIENT_SECRET;

  // 兼容旧的单客户端覆盖方式；部署时可用 TB/DY 各自的变量独立轮换密钥或追加回调地址。
  if (rawSecret && !tbSecret && !dySecret && !tbExtraUris.length && !dyExtraUris.length) {
    const rawUris = process.env.WX_REDIRECT_URIS || DEFAULT_CLIENTS[0].redirectUris.join(',');
    return [
      {
        clientId: process.env.WX_CLIENT_ID || DEFAULT_CLIENTS[0].clientId,
        name: process.env.WX_CLIENT_NAME || DEFAULT_CLIENTS[0].name,
        secret: rawSecret,
        redirectUris: rawUris
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      },
    ];
  }

  return DEFAULT_CLIENTS.map((client) => {
    const isTb = client.clientId === 'chengtao-demo-app';
    const extraUris = isTb ? tbExtraUris : dyExtraUris;
    const secret = isTb ? tbSecret || client.secret : dySecret || client.secret;
    return {
      ...client,
      secret,
      redirectUris: [...new Set([...client.redirectUris, ...extraUris])],
    };
  });
}

function membersFromEnv() {
  const byCode = Object.fromEntries(DEFAULT_MEMBERS.map((member) => [member.code, member]));
  return normalizeMembers([
    {
      code: 'tb',
      name: byCode.tb.name,
      type: 'ecommerce',
      contactName: byCode.tb.contactName,
      key: process.env.TB_MEMBER_KEY || byCode.tb.key,
      secret: process.env.TB_MEMBER_SECRET || byCode.tb.secret,
    },
    {
      code: 'dy',
      name: byCode.dy.name,
      type: 'media',
      contactName: byCode.dy.contactName,
      key: process.env.DY_MEMBER_KEY || byCode.dy.key,
      secret: process.env.DY_MEMBER_SECRET || byCode.dy.secret,
    },
  ]);
}

const port = Number(process.env.PORT || 8090);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT 必须是 1-65535 之间的整数');
  process.exit(1);
}
const host = process.env.HOST || '127.0.0.1';
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'wx.db');
const demoAppUrl = process.env.DEMO_APP_URL || 'http://127.0.0.1:8080';
const tbBaseUrl = process.env.TB_BASE_URL || 'http://127.0.0.1:3000';
const publicBaseUrl = process.env.PUBLIC_BASE_URL || '';
const consoleSessionTtlMinutes = Number(process.env.CONSOLE_SESSION_TTL_MIN || 480);
const requestTtlMinutes = Number(process.env.AD_REQUEST_TTL_MIN || DEFAULT_AD_REQUEST_TTL_MINUTES);
const impressionWindowMinutes = Number(process.env.AD_IMPRESSION_WINDOW_MIN || DEFAULT_AD_IMPRESSION_WINDOW_MINUTES);
const feeBps = Number(process.env.AD_PLATFORM_FEE_BPS || DEFAULT_AD_PLATFORM_FEE_BPS);
const frequencyCap = Number(process.env.AD_FREQUENCY_CAP ?? DEFAULT_AD_FREQUENCY_CAP);
const frequencyWindowHours = Number(process.env.AD_FREQUENCY_WINDOW_HOURS || DEFAULT_AD_FREQUENCY_WINDOW_HOURS);
const holdoutPercent = Number(process.env.AD_HOLDOUT_PERCENT ?? DEFAULT_AD_HOLDOUT_PERCENT);
const attributionWindowDays = Number(process.env.AD_ATTRIBUTION_WINDOW_DAYS || DEFAULT_AD_ATTRIBUTION_WINDOW_DAYS);

const app = createApp({
  dbPath,
  clients: clientsFromEnv(),
  demoAppUrl,
  tbBaseUrl,
  publicBaseUrl,
  members: membersFromEnv(),
  adUidSecret: process.env.AD_UID_SECRET || DEFAULT_AD_UID_SECRET,
  adminUsername: process.env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME,
  adminPassword: process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD,
  consoleSessionTtlMs:
    Number.isFinite(consoleSessionTtlMinutes) && consoleSessionTtlMinutes > 0
      ? consoleSessionTtlMinutes * 60 * 1000
      : undefined,
  requestTtlMs:
    Number.isFinite(requestTtlMinutes) && requestTtlMinutes > 0
      ? requestTtlMinutes * 60 * 1000
      : undefined,
  impressionWindowMs:
    Number.isFinite(impressionWindowMinutes) && impressionWindowMinutes > 0
      ? impressionWindowMinutes * 60 * 1000
      : undefined,
  feeBps: Number.isInteger(feeBps) && feeBps >= 0 && feeBps <= 10000 ? feeBps : undefined,
  frequencyCap: Number.isInteger(frequencyCap) && frequencyCap >= 0 ? frequencyCap : undefined,
  frequencyWindowMs: Number.isFinite(frequencyWindowHours) && frequencyWindowHours > 0 ? frequencyWindowHours * 60 * 60 * 1000 : undefined,
  holdoutPercent: Number.isFinite(holdoutPercent) && holdoutPercent >= 0 && holdoutPercent <= 100 ? holdoutPercent : undefined,
  attributionWindowMs: Number.isFinite(attributionWindowDays) && attributionWindowDays > 0 ? attributionWindowDays * 24 * 60 * 60 * 1000 : undefined,
  holdoutSalt: process.env.AD_HOLDOUT_SALT || undefined,
});

app.server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[wx-mock] 端口 ${port} 已被占用，请先停止旧进程或设置 PORT 环境变量。`);
  } else {
    console.error('[wx-mock] 服务启动失败:', error.message);
  }
  process.exit(1);
});

app.server.listen(port, host, () => {
  console.log(`[wx-mock] 模拟微信开放平台已启动: http://${host}:${port}`);
  console.log(`[wx-mock] 广告投送控制台: http://${host}:${port}/ad/login`);
  console.log(`[wx-mock] 数据库: ${dbPath}`);
  console.log('[wx-mock] 演示微信用户（6 个）: 橙小友、山茶同学、阿泽、小鹿、南南、映刻运营（仅本地模拟，不连接真实微信）');
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await app.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
