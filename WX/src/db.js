'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { sha256 } = require('./security');
const { normalizeMembers } = require('./ad/config');
const { AD_SCHEMA, migrateAdSchema } = require('./ad/schema');
const { seedAdPlatform } = require('./ad/seed');

const DEMO_USERS = Object.freeze([
  Object.freeze({
    openid: 'mock_openid_orange_001',
    unionid: 'mock_unionid_orange_001',
    nickname: '橙小友',
    avatarColor: '#07c160',
  }),
  Object.freeze({
    openid: 'mock_openid_camellia_002',
    unionid: 'mock_unionid_camellia_002',
    nickname: '山茶同学',
    avatarColor: '#2f8fb3',
  }),
  Object.freeze({
    openid: 'mock_openid_aze_003',
    unionid: 'mock_unionid_aze_003',
    nickname: '阿泽',
    avatarColor: '#e59b2d',
  }),
  Object.freeze({
    openid: 'mock_openid_xiaolu_004',
    unionid: 'mock_unionid_xiaolu_004',
    nickname: '小鹿',
    avatarColor: '#d85d8e',
  }),
  Object.freeze({
    openid: 'mock_openid_nannan_005',
    unionid: 'mock_unionid_nannan_005',
    nickname: '南南',
    avatarColor: '#2f9e7a',
  }),
  Object.freeze({
    openid: 'mock_openid_yingke_ops_006',
    unionid: 'mock_unionid_yingke_ops_006',
    nickname: '映刻运营',
    avatarColor: '#8b6fe8',
  }),
]);

// 演示生态：只在默认演示种子中追加，精简自动化测试仍使用上面的 6 个用户。
// 25 位社区消费者覆盖六大消费品类，主兴趣、次兴趣与活跃时段各不相同，供投放匹配与经营分析演示。
const DEMO_MARKET_USERS = Object.freeze([
  Object.freeze({ openid: 'mock_openid_bulu_007', unionid: 'mock_unionid_bulu_007', nickname: '步履', avatarColor: '#e59b2d' }),
  Object.freeze({ openid: 'mock_openid_qimu_008', unionid: 'mock_unionid_qimu_008', nickname: '栖木', avatarColor: '#2f9e7a' }),
  Object.freeze({ openid: 'mock_openid_shanye_009', unionid: 'mock_unionid_shanye_009', nickname: '山野', avatarColor: '#2f8fb3' }),
  Object.freeze({ openid: 'mock_openid_baitao_010', unionid: 'mock_unionid_baitao_010', nickname: '白桃汽水', avatarColor: '#d85d8e' }),
  Object.freeze({ openid: 'mock_openid_qingning_011', unionid: 'mock_unionid_qingning_011', nickname: '青柠', avatarColor: '#d85d8e' }),
  Object.freeze({ openid: 'mock_openid_songguo_012', unionid: 'mock_unionid_songguo_012', nickname: '松果', avatarColor: '#e59b2d' }),
  Object.freeze({ openid: 'mock_openid_wanfeng_013', unionid: 'mock_unionid_wanfeng_013', nickname: '晚风', avatarColor: '#2f8fb3' }),
  Object.freeze({ openid: 'mock_openid_xinghe_014', unionid: 'mock_unionid_xinghe_014', nickname: '星河漫步', avatarColor: '#6d6ae6' }),
  Object.freeze({ openid: 'mock_openid_lizi_015', unionid: 'mock_unionid_lizi_015', nickname: '栗子同学', avatarColor: '#d98b2b' }),
  Object.freeze({ openid: 'mock_openid_yunduo_016', unionid: 'mock_unionid_yunduo_016', nickname: '云朵收藏家', avatarColor: '#d85d8e' }),
  Object.freeze({ openid: 'mock_openid_youzi_017', unionid: 'mock_unionid_youzi_017', nickname: '柚子茶', avatarColor: '#e59b2d' }),
  Object.freeze({ openid: 'mock_openid_ajumao_018', unionid: 'mock_unionid_ajumao_018', nickname: '阿橘猫', avatarColor: '#d98b2b' }),
  Object.freeze({ openid: 'mock_openid_mumu_019', unionid: 'mock_unionid_mumu_019', nickname: '木木子', avatarColor: '#2f9e7a' }),
  Object.freeze({ openid: 'mock_openid_jiyan_020', unionid: 'mock_unionid_jiyan_020', nickname: '极客阿远', avatarColor: '#2f8fb3' }),
  Object.freeze({ openid: 'mock_openid_xiamu_021', unionid: 'mock_unionid_xiamu_021', nickname: '夏目', avatarColor: '#8b6fe8' }),
  Object.freeze({ openid: 'mock_openid_huajian_022', unionid: 'mock_unionid_huajian_022', nickname: '花间集', avatarColor: '#d85d8e' }),
  Object.freeze({ openid: 'mock_openid_matcha_023', unionid: 'mock_unionid_matcha_023', nickname: '抹茶拿铁', avatarColor: '#2f9e7a' }),
  Object.freeze({ openid: 'mock_openid_xiaoman_024', unionid: 'mock_unionid_xiaoman_024', nickname: '小满', avatarColor: '#e59b2d' }),
  Object.freeze({ openid: 'mock_openid_shanlan_025', unionid: 'mock_unionid_shanlan_025', nickname: '山岚', avatarColor: '#2f8fb3' }),
  Object.freeze({ openid: 'mock_openid_shenye_026', unionid: 'mock_unionid_shenye_026', nickname: '深夜食堂', avatarColor: '#d98b2b' }),
  Object.freeze({ openid: 'mock_openid_lujiao_027', unionid: 'mock_unionid_lujiao_027', nickname: '鹿角巷', avatarColor: '#2f9e7a' }),
  Object.freeze({ openid: 'mock_openid_xiangsu_028', unionid: 'mock_unionid_xiangsu_028', nickname: '像素猫', avatarColor: '#6d6ae6' }),
  Object.freeze({ openid: 'mock_openid_beidao_029', unionid: 'mock_unionid_beidao_029', nickname: '北岛来信', avatarColor: '#8b6fe8' }),
  Object.freeze({ openid: 'mock_openid_paozhe_030', unionid: 'mock_unionid_paozhe_030', nickname: '跑者阿凯', avatarColor: '#e59b2d' }),
  Object.freeze({ openid: 'mock_openid_tiancheng_031', unionid: 'mock_unionid_tiancheng_031', nickname: '甜橙', avatarColor: '#d98b2b' }),
]);

const DEFAULT_CLIENTS = Object.freeze([
  Object.freeze({
    clientId: 'chengtao-demo-app',
    name: '橙淘',
    secret: 'chengtao-demo-secret-2026',
    redirectUris: [
      'http://127.0.0.1:8080/api/auth/wechat/callback',
      'http://localhost:8080/api/auth/wechat/callback',
      'http://127.0.0.1:3000/api/auth/wechat/callback',
      'http://localhost:3000/api/auth/wechat/callback',
    ],
  }),
  Object.freeze({
    clientId: 'yingke-demo-app',
    name: '映刻',
    secret: 'yingke-demo-secret-2026',
    redirectUris: [
      'http://127.0.0.1:3001/api/auth/wechat/callback',
      'http://localhost:3001/api/auth/wechat/callback',
    ],
  }),
]);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS wx_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  openid TEXT NOT NULL UNIQUE,
  unionid TEXT UNIQUE,
  nickname TEXT NOT NULL,
  avatar_color TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  client_secret_hash TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_transactions (
  tx_id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  state TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'scanned', 'authorized', 'denied', 'expired')),
  wx_user_id INTEGER REFERENCES wx_users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  scanned_at TEXT,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_oauth_tx_expires ON oauth_transactions(expires_at);

CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  wx_user_id INTEGER NOT NULL REFERENCES wx_users(id),
  scope TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON oauth_codes(expires_at);

CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  wx_user_id INTEGER NOT NULL REFERENCES wx_users(id),
  scope TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_expires ON oauth_tokens(expires_at);
`;

const transactionDepths = new WeakMap();

/**
 * 执行事务。最外层使用 BEGIN IMMEDIATE / COMMIT；内层通过 SAVEPOINT 嵌套，
 * 让批量种子可以在一个大事务里调用带事务的业务服务，同时保持失败整体回滚。
 */
function runInTransaction(db, work) {
  const depth = transactionDepths.get(db) || 0;
  const savepoint = `wx_nested_${depth}`;
  if (depth === 0) db.exec('BEGIN IMMEDIATE');
  else db.exec(`SAVEPOINT ${savepoint}`);
  transactionDepths.set(db, depth + 1);
  try {
    const result = work();
    if (depth === 0) db.exec('COMMIT');
    else db.exec(`RELEASE SAVEPOINT ${savepoint}`);
    return result;
  } catch (error) {
    try {
      if (depth === 0) {
        db.exec('ROLLBACK');
      } else {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
    } catch {
      // 回滚失败时保留原始错误
    }
    throw error;
  } finally {
    if (depth === 0) transactionDepths.delete(db);
    else transactionDepths.set(db, depth);
  }
}

function normalizeClient(client) {
  if (!client || typeof client.clientId !== 'string' || !client.clientId) {
    throw new Error('OAuth 客户端配置缺少 clientId');
  }
  if (typeof client.secret !== 'string' || !client.secret) {
    throw new Error(`OAuth 客户端 ${client.clientId} 缺少 client secret`);
  }
  if (!Array.isArray(client.redirectUris) || client.redirectUris.length === 0) {
    throw new Error(`OAuth 客户端 ${client.clientId} 至少需要一个 redirect_uri`);
  }
  for (const uri of client.redirectUris) {
    let parsed;
    try {
      parsed = new URL(uri);
    } catch {
      throw new Error(`OAuth 客户端 ${client.clientId} 的 redirect_uri 无效: ${uri}`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.hash) {
      throw new Error(`OAuth 客户端 ${client.clientId} 的 redirect_uri 必须是 http(s) 地址且不能含 #`);
    }
  }
  return {
    clientId: client.clientId,
    name: client.name || client.clientId,
    secret: client.secret,
    redirectUris: [...new Set(client.redirectUris)],
  };
}

function createDatabase(dbPath, options = {}) {
  const seed = options.seed !== false;
  const demoSeed = options.demoSeed !== false;
  const clients = (options.clients || DEFAULT_CLIENTS).map(normalizeClient);
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  db.exec(AD_SCHEMA);
  migrateAdSchema(db);
  // 阶段 2：行为事件保留订单号（旧库自动补列）。
  const behaviorColumns = db.prepare('PRAGMA table_info(behavior_events)').all().map((row) => row.name);
  if (!behaviorColumns.includes('order_id')) {
    db.exec('ALTER TABLE behavior_events ADD COLUMN order_id TEXT');
  }

  if (seed) {
    const now = new Date().toISOString();
    const insertUser = db.prepare(
      `INSERT INTO wx_users (openid, unionid, nickname, avatar_color, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(openid) DO UPDATE SET
         unionid = excluded.unionid,
         nickname = excluded.nickname,
         avatar_color = excluded.avatar_color`,
    );
    const seedUsers = demoSeed ? [...DEMO_USERS, ...DEMO_MARKET_USERS] : DEMO_USERS;
    for (const user of seedUsers) {
      insertUser.run(user.openid, user.unionid, user.nickname, user.avatarColor, now);
    }

    const upsertClient = db.prepare(
      `INSERT INTO oauth_clients (client_id, name, client_secret_hash, redirect_uris, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(client_id) DO UPDATE SET
         name = excluded.name,
         client_secret_hash = excluded.client_secret_hash,
         redirect_uris = excluded.redirect_uris`,
    );
    for (const client of clients) {
      upsertClient.run(
        client.clientId,
        client.name,
        sha256(client.secret),
        JSON.stringify(client.redirectUris),
        now,
      );
    }

    seedAdPlatform(db, {
      members: normalizeMembers(options.members || undefined),
      users: seedUsers,
      demoSeed,
      nowMs: options.seedNowMs,
      tbBaseUrl: options.tbBaseUrl || options.demoAppUrl,
      adUidSecret: options.adUidSecret,
      adminUsername: options.adminUsername,
      adminPassword: options.adminPassword,
    });
  }
  // 旧演示库曾从 DEMO_APP_URL(8080) 生成素材地址；切到独立橙淘地址后同步演示素材 URL。
  const targetTb = String(options.tbBaseUrl || '').replace(/\/+$/, '');
  const legacyTb = 'http://127.0.0.1:8080';
  if (targetTb && targetTb !== legacyTb) {
    let localTarget = false;
    try {
      const parsed = new URL(targetTb);
      localTarget = parsed.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(parsed.hostname)
        && ['3000', '8080'].includes(parsed.port);
    } catch {
      localTarget = false;
    }
    if (localTarget) {
      db.prepare(`UPDATE ads SET image_url = REPLACE(image_url, ?, ?) WHERE image_url LIKE ?`)
        .run(legacyTb, targetTb, `${legacyTb}%`);
      db.prepare(`UPDATE ads SET product_snapshot_json = REPLACE(product_snapshot_json, ?, ?) WHERE product_snapshot_json LIKE ?`)
        .run(legacyTb, targetTb, `%${legacyTb}%`);
      db.prepare(`UPDATE ad_reviews SET snapshot_json = REPLACE(snapshot_json, ?, ?) WHERE snapshot_json LIKE ?`)
        .run(legacyTb, targetTb, `%${legacyTb}%`);
    }
  }
  return db;
}

module.exports = { createDatabase, runInTransaction, DEFAULT_CLIENTS, DEMO_USERS, DEMO_MARKET_USERS };
