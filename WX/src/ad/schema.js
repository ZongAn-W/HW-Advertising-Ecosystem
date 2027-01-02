'use strict';

// 广告平台业务表（14 张）+ 控制台会话表（1 张）。
const AD_SCHEMA = `
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('ecommerce', 'media')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  contact_name TEXT NOT NULL DEFAULT '',
  key TEXT NOT NULL UNIQUE,
  secret TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS advertiser_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wx_user_id INTEGER NOT NULL UNIQUE REFERENCES wx_users(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id),
  tb_merchant_id INTEGER NOT NULL UNIQUE,
  shop_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_advertiser_accounts_member ON advertiser_accounts(member_id, status);

CREATE TABLE IF NOT EXISTS publisher_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wx_user_id INTEGER NOT NULL UNIQUE REFERENCES wx_users(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id),
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  recommended_size TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ad_slots_member ON ad_slots(member_id, status);

CREATE TABLE IF NOT EXISTS ads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id),
  advertiser_id INTEGER NOT NULL REFERENCES advertiser_accounts(id),
  advertiser_wx_user_id INTEGER NOT NULL REFERENCES wx_users(id),
  tb_merchant_id INTEGER NOT NULL,
  tb_product_id INTEGER NOT NULL,
  product_snapshot_json TEXT NOT NULL DEFAULT '{}',
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  copy TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  cta_label TEXT NOT NULL DEFAULT '去看看',
  tags_json TEXT NOT NULL DEFAULT '[]',
  budget_li INTEGER NOT NULL CHECK (budget_li >= 0),
  spent_li INTEGER NOT NULL DEFAULT 0 CHECK (spent_li >= 0),
  cpm_li INTEGER NOT NULL DEFAULT 0 CHECK (cpm_li >= 0),
  cpc_li INTEGER NOT NULL DEFAULT 0 CHECK (cpc_li >= 0),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'pending', 'active', 'rejected', 'paused', 'exhausted', 'ended', 'taken_down')
  ),
  reject_reason TEXT NOT NULL DEFAULT '',
  submitted_at TEXT,
  reviewed_at TEXT,
  reviewed_by INTEGER REFERENCES platform_admins(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (spent_li <= budget_li),
  CHECK (cpm_li > 0 OR cpc_li > 0)
);
CREATE INDEX IF NOT EXISTS idx_ads_advertiser ON ads(advertiser_id, status);
CREATE INDEX IF NOT EXISTS idx_ads_status ON ads(status, start_at, end_at);

CREATE TABLE IF NOT EXISTS ad_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_id INTEGER NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  admin_id INTEGER REFERENCES platform_admins(id),
  action TEXT NOT NULL CHECK (action IN ('approve', 'reject', 'take_down')),
  reason TEXT NOT NULL DEFAULT '',
  snapshot_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ad_reviews_ad ON ad_reviews(ad_id, created_at);

CREATE TABLE IF NOT EXISTS behavior_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  ad_uid TEXT NOT NULL,
  wx_user_id INTEGER NOT NULL REFERENCES wx_users(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('view', 'search', 'cart', 'order')),
  product_id INTEGER,
  category TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  query TEXT NOT NULL DEFAULT '',
  order_id TEXT,
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_behavior_events_ad_uid ON behavior_events(ad_uid, received_at);
CREATE INDEX IF NOT EXISTS idx_behavior_events_user ON behavior_events(wx_user_id, received_at);

CREATE TABLE IF NOT EXISTS user_interests (
  ad_uid TEXT NOT NULL,
  tag TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (ad_uid, tag)
);
CREATE INDEX IF NOT EXISTS idx_user_interests_score ON user_interests(ad_uid, score);

CREATE TABLE IF NOT EXISTS interest_adjust_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_uid TEXT NOT NULL,
  tag TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('event', 'manual_set', 'manual_delta', 'remove', 'reset')
  ),
  delta REAL NOT NULL DEFAULT 0,
  old_score REAL NOT NULL DEFAULT 0,
  new_score REAL NOT NULL DEFAULT 0,
  admin_id INTEGER REFERENCES platform_admins(id),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_interest_logs_ad_uid ON interest_adjust_logs(ad_uid, created_at);

CREATE TABLE IF NOT EXISTS ad_requests (
  id TEXT PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id),
  slot_id INTEGER NOT NULL REFERENCES ad_slots(id),
  ad_id INTEGER REFERENCES ads(id) ON DELETE SET NULL,
  ad_uid TEXT,
  logged_in INTEGER NOT NULL DEFAULT 0 CHECK (logged_in IN (0, 1)),
  tags_snapshot_json TEXT NOT NULL DEFAULT '[]',
  match_score REAL NOT NULL DEFAULT 0,
  is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
  session_id TEXT,
  experiment_group TEXT,
  decision_reason TEXT NOT NULL DEFAULT 'filled',
  decision_detail_json TEXT NOT NULL DEFAULT '{}',
  simulated INTEGER NOT NULL DEFAULT 0 CHECK (simulated IN (0, 1)),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ad_requests_member ON ad_requests(member_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ad_requests_ad ON ad_requests(ad_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ad_requests_uid_frequency ON ad_requests(ad_uid, ad_id, created_at);

CREATE TABLE IF NOT EXISTS ad_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES ad_requests(id),
  type TEXT NOT NULL CHECK (type IN ('impression', 'click')),
  ad_id INTEGER NOT NULL REFERENCES ads(id),
  slot_id INTEGER NOT NULL REFERENCES ad_slots(id),
  member_id INTEGER NOT NULL REFERENCES members(id),
  ad_uid TEXT,
  billable INTEGER NOT NULL DEFAULT 0 CHECK (billable IN (0, 1)),
  unbillable_reason TEXT NOT NULL DEFAULT '',
  click_token TEXT,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (request_id, type)
);
CREATE INDEX IF NOT EXISTS idx_ad_events_ad ON ad_events(ad_id, type);
CREATE INDEX IF NOT EXISTS idx_ad_events_member ON ad_events(member_id, created_at);

CREATE TABLE IF NOT EXISTS conversion_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  click_event_id INTEGER NOT NULL REFERENCES ad_events(id),
  click_token TEXT NOT NULL,
  ad_id INTEGER NOT NULL REFERENCES ads(id),
  advertiser_id INTEGER NOT NULL REFERENCES advertiser_accounts(id),
  order_id TEXT NOT NULL UNIQUE,
  order_amount_li INTEGER NOT NULL CHECK (order_amount_li > 0),
  order_total_li INTEGER NOT NULL CHECK (order_total_li >= 0),
  items_json TEXT NOT NULL DEFAULT '[]',
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversion_events_ad ON conversion_events(ad_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conversion_events_advertiser ON conversion_events(advertiser_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conversion_events_click ON conversion_events(click_event_id);

CREATE TABLE IF NOT EXISTS settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  impressions INTEGER NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  gross_li INTEGER NOT NULL DEFAULT 0 CHECK (gross_li >= 0),
  fee_li INTEGER NOT NULL DEFAULT 0 CHECK (fee_li >= 0),
  net_li INTEGER NOT NULL DEFAULT 0 CHECK (net_li >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled')),
  created_by INTEGER REFERENCES platform_admins(id),
  created_at TEXT NOT NULL,
  settled_at TEXT,
  settled_by INTEGER REFERENCES platform_admins(id)
);
CREATE INDEX IF NOT EXISTS idx_settlements_member ON settlements(member_id, status);

CREATE TABLE IF NOT EXISTS billing_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_event_id INTEGER NOT NULL UNIQUE REFERENCES ad_events(id),
  ad_id INTEGER NOT NULL REFERENCES ads(id),
  advertiser_id INTEGER NOT NULL REFERENCES advertiser_accounts(id),
  slot_id INTEGER NOT NULL REFERENCES ad_slots(id),
  member_id INTEGER NOT NULL REFERENCES members(id),
  type TEXT NOT NULL CHECK (type IN ('impression', 'click')),
  gross_li INTEGER NOT NULL CHECK (gross_li >= 0),
  platform_fee_li INTEGER NOT NULL CHECK (platform_fee_li >= 0),
  media_income_li INTEGER NOT NULL CHECK (media_income_li >= 0),
  settlement_id INTEGER REFERENCES settlements(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  CHECK (gross_li = platform_fee_li + media_income_li)
);
CREATE INDEX IF NOT EXISTS idx_billing_ledger_member ON billing_ledger(member_id, settlement_id);
CREATE INDEX IF NOT EXISTS idx_billing_ledger_ad ON billing_ledger(ad_id, created_at);
CREATE INDEX IF NOT EXISTS idx_billing_ledger_advertiser ON billing_ledger(advertiser_id, created_at);

CREATE TABLE IF NOT EXISTS console_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER REFERENCES platform_admins(id) ON DELETE CASCADE,
  wx_user_id INTEGER REFERENCES wx_users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  CHECK (
    (admin_id IS NOT NULL AND wx_user_id IS NULL) OR
    (admin_id IS NULL AND wx_user_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_console_sessions_expires ON console_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_console_sessions_admin ON console_sessions(admin_id);
CREATE INDEX IF NOT EXISTS idx_console_sessions_wx ON console_sessions(wx_user_id);
`;

// 旧库在原表上增量补列；新库这些列已包含在 AD_SCHEMA 中。
function migrateAdSchema(db) {
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
  const requestColumns = columns('ad_requests');
  const requestAdditions = [
    ['session_id', 'TEXT'],
    ['experiment_group', 'TEXT'],
    ['decision_reason', "TEXT NOT NULL DEFAULT 'filled'"],
    ['decision_detail_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['simulated', 'INTEGER NOT NULL DEFAULT 0 CHECK (simulated IN (0, 1))'],
  ];
  let addedSimulated = false;
  for (const [name, definition] of requestAdditions) {
    if (!requestColumns.includes(name)) {
      db.exec(`ALTER TABLE ad_requests ADD COLUMN ${name} ${definition}`);
      if (name === 'simulated') addedSimulated = true;
    }
  }
  if (addedSimulated) {
    // 升级前已存在的请求全部是历史演示回放，不参与上线后的实时频控。
    db.exec('UPDATE ad_requests SET simulated = 1');
  }
  const eventColumns = columns('ad_events');
  if (!eventColumns.includes('click_token')) {
    db.exec('ALTER TABLE ad_events ADD COLUMN click_token TEXT');
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ad_events_click_token ON ad_events(click_token) WHERE click_token IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_ad_requests_uid_frequency ON ad_requests(ad_uid, ad_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_ad_requests_session ON ad_requests(session_id, created_at);
  `);
}

module.exports = { AD_SCHEMA, migrateAdSchema };
