'use strict';

const path = require('node:path');
const { createApp } = require('./src/app');

const DEFAULT_PORT = 3000;
const rawPort = process.env.PORT === undefined ? String(DEFAULT_PORT) : process.env.PORT.trim();
const port = Number(rawPort);
if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`无效的 PORT：${rawPort}（应为 0-65535 的整数）`);
  process.exit(1);
}

const host = process.env.HOST || '127.0.0.1';
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'shop.db');
const app = createApp({
  dbPath,
  wxBaseUrl: process.env.WX_BASE_URL || undefined,
  publicBaseUrl: process.env.PUBLIC_BASE_URL || undefined,
  wxRedirectUri: process.env.WX_REDIRECT_URI || undefined,
  wxClientId: process.env.WX_CLIENT_ID || undefined,
  wxClientSecret: process.env.WX_CLIENT_SECRET || undefined,
  wxAdKey: process.env.WX_AD_KEY || undefined,
  wxAdSecret: process.env.WX_AD_SECRET || undefined,
});

app.server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${port} 已被占用，请关闭占用该端口的程序，或设置环境变量 PORT 后重试。`);
  } else {
    console.error('服务启动失败：', error.message);
  }
  process.exit(1);
});

app.server.listen(port, host, () => {
  const address = app.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const displayHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  console.log('');
  console.log('  橙淘商城已启动');
  console.log(`  访问地址：http://${displayHost}:${actualPort}`);
  console.log(`  数据库：  ${dbPath}`);
  console.log(`  登录方式：WX 模拟微信 OAuth（${process.env.WX_BASE_URL || 'http://127.0.0.1:8090'}）`);
  console.log(`  商家绑定：会员 ${process.env.WX_AD_KEY || 'tb'} → WX 广告平台异步 Outbox（失败自动重试）`);
  console.log('');
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  app.close().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
