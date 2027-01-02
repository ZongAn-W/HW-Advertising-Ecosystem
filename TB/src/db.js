'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const {
  categories,
  products,
  merchants,
  demoMerchants,
  CORE_MERCHANT_BY_CATEGORY,
  MERCHANT_BY_CATEGORY,
} = require('./seed-data');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'shop.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wx_unionid TEXT UNIQUE,
  wx_openid TEXT,
  ad_uid TEXT,
  nickname TEXT NOT NULL DEFAULT '',
  avatar_color TEXT NOT NULL DEFAULT '#4b5de6',
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wechat_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  openid TEXT NOT NULL UNIQUE,
  unionid TEXT UNIQUE,
  nickname TEXT NOT NULL DEFAULT '',
  avatar_color TEXT NOT NULL DEFAULT '#4b5de6',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  redirect_uri TEXT NOT NULL,
  return_to TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '#4b5de6',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS merchants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wx_unionid TEXT NOT NULL UNIQUE,
  shop_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  bind_status TEXT NOT NULL DEFAULT 'pending' CHECK (bind_status IN ('pending', 'bound', 'failed')),
  bind_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category_id INTEGER NOT NULL REFERENCES categories(id),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  original_price_cents INTEGER,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  sales INTEGER NOT NULL DEFAULT 0 CHECK (sales >= 0),
  rating REAL NOT NULL DEFAULT 5.0,
  review_count INTEGER NOT NULL DEFAULT 0,
  badge TEXT NOT NULL DEFAULT '',
  keywords TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'on' CHECK (status IN ('on', 'off')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cart_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  selected INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  buyer_ad_uid TEXT,
  ad_click_token TEXT,
  subtotal_cents INTEGER NOT NULL,
  shipping_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  receiver_name TEXT NOT NULL,
  receiver_phone TEXT NOT NULL,
  receiver_address TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  title TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  unit_price_cents INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  subtotal_cents INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('event', 'bind')),
  dedupe_key TEXT NOT NULL UNIQUE,
  event_id TEXT,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'failed', 'sent', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER,
  last_error TEXT,
  member_code TEXT NOT NULL DEFAULT 'tb',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_conversion_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  order_no TEXT NOT NULL,
  click_token TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'failed', 'sent', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 广告点击凭证落地时记录一次可核验的归属上下文（凭证本身仍由 WX 签发与校验）。
-- 一个点击只对应一个落地商品；后续订单只会把该商品所属商家的明细计为归因成交。
CREATE TABLE IF NOT EXISTS ad_click_landings (
  click_token TEXT PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  merchant_id INTEGER NOT NULL REFERENCES merchants(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_merchant ON products(merchant_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_merchant ON order_items(merchant_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_ad_outbox_due ON ad_outbox(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_ad_conversion_outbox_due ON ad_conversion_outbox(status, next_retry_at);
`;

function hasLegacySchema(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
  if (!tables.includes('users')) return false;
  const columns = db.prepare('PRAGMA table_info(users)').all().map((row) => row.name);
  // 阶段 1 的 users 表带 username/password_hash，且没有 wx_unionid/ad_uid。
  return columns.includes('username') || columns.includes('password_hash') || !columns.includes('wx_unionid');
}

function dropLegacyTables(db) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const table of ['ad_outbox', 'order_items', 'orders', 'cart_items', 'products', 'merchants', 'categories',
        'sessions', 'oauth_states', 'wechat_accounts', 'users']) {
        db.exec(`DROP TABLE IF EXISTS ${table}`);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
  if (!columns.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seedDatabase(db, options = {}) {
  const demoSeed = options.demoSeed !== false;
  const categoryMerchant = demoSeed ? MERCHANT_BY_CATEGORY : CORE_MERCHANT_BY_CATEGORY;
  const now = new Date().toISOString();
  const insertCategory = db.prepare(`
    INSERT OR IGNORE INTO categories (id, slug, name, icon, description, accent, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (const category of categories) {
    insertCategory.run(category.id, category.slug, category.name, category.icon || '', category.description || '', category.accent || '#4b5de6', category.sortOrder || 0);
  }

  const insertMerchant = db.prepare(`
    INSERT OR IGNORE INTO merchants (id, wx_unionid, shop_name, description, status, bind_status, bind_error, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', 'pending', NULL, ?, ?)
  `);
  for (const merchant of [...merchants, ...(demoSeed ? demoMerchants : [])]) {
    insertMerchant.run(merchant.id, merchant.wxUnionid, merchant.shopName, merchant.description || '', now, now);
  }

  const insertProduct = db.prepare(`
    INSERT OR IGNORE INTO products (
      id, merchant_id, title, subtitle, description, category_id, price_cents, original_price_cents,
      stock, sales, rating, review_count, badge, keywords, image, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'on', ?, ?)
  `);
  for (const product of products) {
    const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(product.id);
    if (existing) {
      // 旧阶段数据若缺商家归属（例如被手工改过），补齐归属；其他字段保持不动。
      db.prepare('UPDATE products SET merchant_id = ? WHERE id = ? AND (merchant_id IS NULL OR merchant_id = 0)')
        .run(categoryMerchant[product.categoryId] || 1, product.id);
      continue;
    }
    insertProduct.run(
      product.id,
      categoryMerchant[product.categoryId] || 1,
      product.title,
      product.subtitle || '',
      product.description || '',
      product.categoryId,
      product.priceCents,
      product.originalPriceCents ?? null,
      product.stock ?? 0,
      product.sales ?? 0,
      product.rating ?? 5.0,
      product.reviewCount ?? 0,
      product.badge || '',
      product.keywords || '',
      product.image || '',
      product.createdAt || now,
      product.updatedAt || product.createdAt || now,
    );
  }
}

const MIGRATIONS = [
  'ALTER TABLE products ADD COLUMN merchant_id INTEGER REFERENCES merchants(id)',
  'ALTER TABLE products ADD COLUMN status TEXT NOT NULL DEFAULT \'on\'',
  'ALTER TABLE products ADD COLUMN updated_at TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE orders ADD COLUMN buyer_ad_uid TEXT',
  'ALTER TABLE order_items ADD COLUMN merchant_id INTEGER',
];

function upgradeExistingSchema(db) {
  // 新结构由 CREATE TABLE IF NOT EXISTS 保证；这里仅处理同一新结构上的小版本补列。
  const productColumns = db.prepare('PRAGMA table_info(products)').all().map((row) => row.name);
  if (productColumns.length && !productColumns.includes('merchant_id')) {
    for (const statement of MIGRATIONS) {
      try { db.exec(statement); } catch (error) { if (!/duplicate column/i.test(error.message)) throw error; }
    }
    db.exec('UPDATE products SET status = \'on\' WHERE status IS NULL OR status = \'\'');
    db.exec('UPDATE products SET updated_at = created_at WHERE updated_at = \'\' OR updated_at IS NULL');
    // 旧订单明细没有商家归属：按商品当前归属回填；商品被删除的旧明细无法归属，归到 1 号商家以保证外键完整。
    db.exec('UPDATE order_items SET merchant_id = COALESCE((SELECT merchant_id FROM products WHERE products.id = order_items.product_id), 1) WHERE merchant_id IS NULL');
  }
}

function createDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH, options = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  if (hasLegacySchema(db)) {
    dropLegacyTables(db);
  }
  db.exec(SCHEMA);
  upgradeExistingSchema(db);
  ensureColumn(db, 'orders', 'ad_click_token', 'TEXT');

  // 兼容新结构但还没有 merchants 的老库：若 products.merchant_id 已存在但表是之前写的，不在这里猜测。
  seedDatabase(db, { demoSeed: options.demoSeed });
  return db;
}

function runInTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore rollback failure */ }
    throw error;
  }
}

module.exports = { createDatabase, seedDatabase, runInTransaction, DEFAULT_DB_PATH };
