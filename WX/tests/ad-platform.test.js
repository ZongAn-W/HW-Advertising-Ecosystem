'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { createApp } = require('../src/app');
const { deriveAdUid, hmacSha256Hex } = require('../src/security');
const { DEFAULT_AD_UID_SECRET } = require('../src/ad/config');

const AD_TABLES = [
  'members',
  'platform_admins',
  'advertiser_accounts',
  'publisher_accounts',
  'ad_slots',
  'ads',
  'ad_reviews',
  'behavior_events',
  'user_interests',
  'interest_adjust_logs',
  'ad_requests',
  'ad_events',
  'settlements',
  'billing_ledger',
  'console_sessions',
];

const MEMBER_SECRETS = {
  tb: 'tb-member-dev-secret-2026',
  dy: 'dy-member-dev-secret-2026',
};

async function startServer({ dir, ...options } = {}) {
  const tempDir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'wx-ad-test-'));
  const dbPath = path.join(tempDir, 'wx-test.db');
  const app = createApp({ dbPath, demoSeed: false, ...options });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const handle = {
    baseUrl,
    app,
    dir: tempDir,
    dbPath,
    closed: false,
    async close(keepDir = false) {
      if (handle.closed) return;
      await app.close();
      handle.closed = true;
      if (!keepDir) fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
  return handle;
}

async function api(baseUrl, pathname, { method = 'GET', body, headers = {}, cookie } = {}) {
  const finalHeaders = { ...headers };
  if (cookie) finalHeaders.Cookie = cookie;
  let payload;
  if (body !== undefined) {
    if (typeof body === 'string' || Buffer.isBuffer(body)) {
      payload = body;
    } else {
      payload = JSON.stringify(body);
      if (!Object.keys(finalHeaders).some((name) => name.toLowerCase() === 'content-type')) {
        finalHeaders['Content-Type'] = 'application/json';
      }
    }
  }
  const response = await fetch(`${baseUrl}${pathname}`, { method, headers: finalHeaders, body: payload });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { response, data, text };
}

function cookieFrom(response) {
  const raw = response.headers.get('set-cookie');
  assert.ok(raw, '响应应设置 Cookie');
  return { raw, pair: raw.split(';')[0] };
}

async function loginAdmin(baseUrl) {
  const result = await api(baseUrl, '/api/ad/auth/login', {
    method: 'POST',
    body: { mode: 'admin', username: 'admin', password: 'admin123456' },
  });
  assert.equal(result.response.status, 200);
  return { ...result, ...cookieFrom(result.response) };
}

async function loginWechat(baseUrl, wxUserId) {
  return api(baseUrl, '/api/ad/auth/login', {
    method: 'POST',
    body: { mode: 'wechat', wxUserId },
  });
}

function signedMemberRequest({
  code,
  action,
  body = '{}',
  key = code,
  secret = MEMBER_SECRETS[code] || 'wrong-secret-for-tests-2026',
  timestamp = String(Date.now()),
  requestId = crypto.randomBytes(8).toString('hex'),
  signWith = null,
} = {}) {
  const pathname = `/api/ad/members/${code}/${action}`;
  const rawBody = typeof body === 'string' ? body : JSON.stringify(body);
  const canonical = [
    'POST',
    pathname,
    timestamp,
    requestId,
    crypto.createHash('sha256').update(Buffer.from(rawBody, 'utf8')).digest('hex'),
  ].join('\n');
  const signature = hmacSha256Hex(signWith || secret, canonical);
  return {
    pathname,
    rawBody,
    headers: {
      'Content-Type': 'application/json',
      'X-WX-Key': key,
      'X-WX-Timestamp': timestamp,
      'X-WX-Request-Id': requestId,
      'X-WX-Signature': signature,
    },
  };
}

async function sendSigned(baseUrl, options) {
  const request = signedMemberRequest(options);
  return api(baseUrl, request.pathname, { method: 'POST', headers: request.headers, body: request.rawBody });
}

test('广告平台 15 张表与演示种子齐全，重复启动保持幂等', async () => {
  const srv = await startServer();
  try {
    const { db } = srv.app;
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((row) => row.name),
    );
    for (const table of AD_TABLES) assert.ok(tables.has(table), `缺少数据表 ${table}`);

    const members = db.prepare('SELECT id, code, name, type, status, key, secret FROM members ORDER BY id').all();
    assert.deepEqual(members.map((row) => row.code), ['tb', 'dy']);
    assert.equal(members[0].type, 'ecommerce');
    assert.equal(members[1].type, 'media');
    assert.ok(members.every((row) => row.status === 'active'));
    assert.ok(members.every((row) => row.secret.length >= 16));

    const admin = db.prepare('SELECT username, password_hash, status FROM platform_admins').get();
    assert.equal(admin.username, 'admin');
    assert.equal(admin.status, 'active');
    assert.match(admin.password_hash, /^scrypt\$[a-f0-9]+\$[a-f0-9]+$/);
    assert.equal(admin.password_hash.includes('admin123456'), false);

    const advertisers = db.prepare('SELECT shop_name, tb_merchant_id, member_id FROM advertiser_accounts ORDER BY tb_merchant_id').all();
    assert.equal(advertisers.length, 3);
    assert.deepEqual(advertisers.map((row) => row.shop_name), ['阿泽数码铺', '小鹿美妆生活馆', '南南好物铺']);
    assert.ok(advertisers.every((row) => row.member_id === members[0].id));

    const publisher = db.prepare('SELECT display_name, member_id FROM publisher_accounts').get();
    assert.equal(publisher.display_name, '映刻运营');
    assert.equal(publisher.member_id, members[1].id);

    const slots = db.prepare('SELECT code, member_id FROM ad_slots ORDER BY id').all();
    assert.equal(slots.length, 3);
    assert.ok(slots.every((row) => row.member_id === members[1].id));
    assert.deepEqual(slots.map((row) => row.code), ['dy_feed_card', 'dy_home_banner', 'dy_discover_card']);

    const ads = db.prepare('SELECT title, status, category, member_id, advertiser_id, product_snapshot_json FROM ads ORDER BY id').all();
    assert.equal(ads.length, 3);
    assert.deepEqual(ads.map((row) => row.status), ['active', 'active', 'pending']);
    assert.deepEqual(ads.map((row) => row.category), ['数码家电', '美妆个护', '食品生鲜']);
    assert.ok(ads.every((row) => row.member_id === members[0].id));
    assert.ok(ads.every((row) => JSON.parse(row.product_snapshot_json).title.length > 0));

    const reviews = db.prepare('SELECT action FROM ad_reviews').all();
    assert.deepEqual(reviews.map((row) => row.action), ['approve', 'approve']);
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS total FROM wx_users').get().total), 6);
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS total FROM behavior_events').get().total), 0);
    assert.equal(Number(db.prepare('SELECT COUNT(*) AS total FROM console_sessions').get().total), 0);

    await srv.close(true);
    const again = await startServer({ dir: srv.dir });
    try {
      const count = (table) => Number(again.app.db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total);
      assert.equal(count('members'), 2);
      assert.equal(count('platform_admins'), 1);
      assert.equal(count('advertiser_accounts'), 3);
      assert.equal(count('publisher_accounts'), 1);
      assert.equal(count('ad_slots'), 3);
      assert.equal(count('ads'), 3);
      assert.equal(count('ad_reviews'), 2);
    } finally {
      await again.close();
    }
  } finally {
    await srv.close();
  }
});

test('ad_uid 由 unionid 与平台密钥稳定派生，不同用户和密钥互不相同', () => {
  const first = deriveAdUid('mock_unionid_aze_003', DEFAULT_AD_UID_SECRET);
  assert.match(first, /^u_[a-f0-9]{24}$/);
  assert.equal(deriveAdUid('mock_unionid_aze_003', DEFAULT_AD_UID_SECRET), first);
  assert.notEqual(deriveAdUid('mock_unionid_xiaolu_004', DEFAULT_AD_UID_SECRET), first);
  assert.notEqual(deriveAdUid('mock_unionid_aze_003', 'another-secret-2026'), first);
  assert.equal(
    first,
    `u_${hmacSha256Hex(DEFAULT_AD_UID_SECRET, `ad_uid:${'mock_unionid_aze_003'}`).slice(0, 24)}`,
  );
  assert.equal(first.includes('aze'), false);
});

test('登录选项只列出可进入控制台的账号，字段与角色归属正确', async () => {
  const srv = await startServer();
  try {
    const options = await api(srv.baseUrl, '/api/ad/auth/options');
    assert.equal(options.response.status, 200);
    assert.equal(options.data.ok, true);
    const users = options.data.wechatUsers;
    assert.equal(users.length, 4);
    assert.deepEqual(users.map((user) => user.nickname), ['阿泽', '小鹿', '南南', '映刻运营']);
    assert.deepEqual(users.map((user) => user.roles), [
      ['advertiser'],
      ['advertiser'],
      ['advertiser'],
      ['publisher'],
    ]);
    assert.deepEqual(users.map((user) => user.advertiser && user.advertiser.shopName), [
      '阿泽数码铺',
      '小鹿美妆生活馆',
      '南南好物铺',
      null,
    ]);
    assert.equal(users[3].publisher.memberCode, 'dy');
    assert.equal(users[3].publisher.displayName, '映刻运营');
    assert.equal(users[0].advertiser.memberCode, 'tb');
    assert.ok(users.every((user) => user.roles.length > 0));
    assert.equal(users.some((user) => ['橙小友', '山茶同学'].includes(user.nickname)), false);
    assert.ok(users.every((user) => user.avatarClass && user.avatarColor));
    const serialized = JSON.stringify(options.data);
    for (const field of ['unionid', 'openid', 'secret', 'password_hash', 'passwordHash', 'tb-member-dev-secret']) {
      assert.equal(serialized.includes(field), false, `options 不应包含 ${field}`);
    }
  } finally {
    await srv.close();
  }
});

test('管理员账号密码登录、Cookie 属性、鉴权与退出', async () => {
  const srv = await startServer();
  try {
    const wrong = await api(srv.baseUrl, '/api/ad/auth/login', {
      method: 'POST',
      body: { mode: 'admin', username: 'admin', password: 'wrong-password' },
    });
    assert.equal(wrong.response.status, 401);
    assert.equal(wrong.data.error, 'invalid_credentials');

    const unknown = await api(srv.baseUrl, '/api/ad/auth/login', {
      method: 'POST',
      body: { mode: 'admin', username: 'nobody', password: 'wrong-password' },
    });
    assert.equal(unknown.response.status, 401);
    assert.equal(unknown.data.error, 'invalid_credentials');

    const missing = await api(srv.baseUrl, '/api/ad/auth/login', {
      method: 'POST',
      body: { mode: 'admin', username: 'admin', password: '' },
    });
    assert.equal(missing.response.status, 400);
    assert.equal(missing.data.error, 'invalid_request');

    const unsupported = await api(srv.baseUrl, '/api/ad/auth/login', {
      method: 'POST',
      body: { mode: 'sms' },
    });
    assert.equal(unsupported.response.status, 400);

    const wrongMethod = await api(srv.baseUrl, '/api/ad/auth/login');
    assert.equal(wrongMethod.response.status, 405);
    assert.equal(wrongMethod.response.headers.get('allow'), 'POST');

    const login = await loginAdmin(srv.baseUrl);
    const { raw, pair } = cookieFrom(login.response);
    assert.match(pair, /^wx_ad_session=[a-f0-9]+$/);
    assert.match(raw, /HttpOnly/i);
    assert.match(raw, /SameSite=Lax/i);
    assert.match(raw, /Path=\//i);
    assert.match(raw, /Max-Age=28800/);
    assert.equal(login.data.user.kind, 'admin');
    assert.deepEqual(login.data.user.roles, ['admin']);
    assert.equal(login.data.user.admin.username, 'admin');
    assert.equal(JSON.stringify(login.data).includes('password'), false);
    assert.equal(JSON.stringify(login.data).includes('token'), false);

    const dbSession = srv.app.db.prepare('SELECT token_hash FROM console_sessions').get();
    assert.notEqual(dbSession.token_hash, pair.split('=')[1]);
    assert.match(dbSession.token_hash, /^[a-f0-9]{64}$/);

    const me = await api(srv.baseUrl, '/api/ad/auth/me', { cookie: pair });
    assert.equal(me.response.status, 200);
    assert.deepEqual(me.data.user.roles, ['admin']);

    const anonymous = await api(srv.baseUrl, '/api/ad/auth/me');
    assert.equal(anonymous.response.status, 401);
    assert.equal(anonymous.data.error, 'unauthenticated');

    const forged = await api(srv.baseUrl, '/api/ad/auth/me', { cookie: 'wx_ad_session=forged-token' });
    assert.equal(forged.response.status, 401);

    const logout = await api(srv.baseUrl, '/api/ad/auth/logout', { method: 'POST', cookie: pair });
    assert.equal(logout.response.status, 200);
    assert.match(logout.response.headers.get('set-cookie'), /wx_ad_session=;/);
    assert.equal(Number(srv.app.db.prepare('SELECT COUNT(*) AS total FROM console_sessions').get().total), 0);

    const afterLogout = await api(srv.baseUrl, '/api/ad/auth/me', { cookie: pair });
    assert.equal(afterLogout.response.status, 401);
  } finally {
    await srv.close();
  }
});

test('微信用户演示登录仅允许投放商与广告位提供者进入控制台', async () => {
  const srv = await startServer();
  try {
    const advertiserLogin = await loginWechat(srv.baseUrl, 3);
    assert.equal(advertiserLogin.response.status, 200);
    assert.deepEqual(advertiserLogin.data.user.roles, ['advertiser']);
    assert.equal(advertiserLogin.data.user.advertiser.shopName, '阿泽数码铺');
    const advertiserCookie = cookieFrom(advertiserLogin.response).pair;
    assert.match(advertiserLogin.response.headers.get('set-cookie'), /HttpOnly/i);

    const advertiserMe = await api(srv.baseUrl, '/api/ad/auth/me', { cookie: advertiserCookie });
    assert.equal(advertiserMe.response.status, 200);
    assert.deepEqual(advertiserMe.data.user.roles, ['advertiser']);

    const publisherLogin = await loginWechat(srv.baseUrl, 6);
    assert.equal(publisherLogin.response.status, 200);
    assert.deepEqual(publisherLogin.data.user.roles, ['publisher']);
    assert.equal(publisherLogin.data.user.publisher.memberCode, 'dy');
    const publisherCookie = cookieFrom(publisherLogin.response).pair;

    const consumer = await loginWechat(srv.baseUrl, 2);
    assert.equal(consumer.response.status, 403);
    assert.equal(consumer.data.error, 'no_console_role');
    assert.equal(consumer.response.headers.get('set-cookie'), null);

    const consumerOrange = await loginWechat(srv.baseUrl, 1);
    assert.equal(consumerOrange.response.status, 403);
    assert.equal(consumerOrange.data.error, 'no_console_role');

    const missing = await loginWechat(srv.baseUrl, 999);
    assert.equal(missing.response.status, 404);
    assert.equal(missing.data.error, 'wechat_user_not_found');

    const invalid = await loginWechat(srv.baseUrl, 'abc');
    assert.equal(invalid.response.status, 400);

    const advertiserMembers = await api(srv.baseUrl, '/api/ad/admin/members', { cookie: advertiserCookie });
    assert.equal(advertiserMembers.response.status, 403);
    assert.equal(advertiserMembers.data.error, 'forbidden');

    const publisherMembers = await api(srv.baseUrl, '/api/ad/admin/members', { cookie: publisherCookie });
    assert.equal(publisherMembers.response.status, 403);
    assert.equal(publisherMembers.data.error, 'forbidden');

    const logout = await api(srv.baseUrl, '/api/ad/auth/logout', { method: 'POST', cookie: advertiserCookie });
    assert.equal(logout.response.status, 200);
    const afterLogout = await api(srv.baseUrl, '/api/ad/auth/me', { cookie: advertiserCookie });
    assert.equal(afterLogout.response.status, 401);
  } finally {
    await srv.close();
  }
});

test('管理员可查看会员列表并修改名称、联系人、状态，成员密钥不泄露', async () => {
  const srv = await startServer();
  try {
    const anonymous = await api(srv.baseUrl, '/api/ad/admin/members');
    assert.equal(anonymous.response.status, 401);

    const admin = await loginAdmin(srv.baseUrl);
    const cookie = cookieFrom(admin.response).pair;

    const listed = await api(srv.baseUrl, '/api/ad/admin/members', { cookie });
    assert.equal(listed.response.status, 200);
    assert.equal(listed.data.ok, true);
    assert.deepEqual(listed.data.members.map((member) => member.code), ['tb', 'dy']);
    const tb = listed.data.members[0];
    const dy = listed.data.members[1];
    assert.equal(tb.type, 'ecommerce');
    assert.equal(tb.key, 'tb');
    assert.equal(tb.status, 'active');
    assert.equal(dy.type, 'media');
    assert.equal(dy.key, 'dy');
    const serialized = JSON.stringify(listed.data);
    for (const field of ['secret', 'password_hash', 'passwordHash', 'tb-member-dev-secret', 'dy-member-dev-secret']) {
      assert.equal(serialized.includes(field), false, `会员列表不应包含 ${field}`);
    }

    const updated = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
      method: 'PATCH',
      cookie,
      body: { name: '  橙淘精选  ', contactName: '新联系人' },
    });
    assert.equal(updated.response.status, 200);
    assert.equal(updated.data.member.name, '橙淘精选');
    assert.equal(updated.data.member.contactName, '新联系人');
    assert.equal(updated.data.member.status, 'active');
    assert.equal(JSON.stringify(updated.data).includes('secret'), false);

    const disabled = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'disabled' },
    });
    assert.equal(disabled.response.status, 200);
    assert.equal(disabled.data.member.status, 'disabled');

    const dbTb = srv.app.db.prepare("SELECT secret, name, contact_name, status FROM members WHERE code = 'tb'").get();
    assert.equal(dbTb.secret, MEMBER_SECRETS.tb);
    assert.equal(dbTb.name, '橙淘精选');
    assert.equal(dbTb.contact_name, '新联系人');
    assert.equal(dbTb.status, 'disabled');

    const disabledLogin = await loginWechat(srv.baseUrl, 3);
    assert.equal(disabledLogin.response.status, 403);
    assert.equal(disabledLogin.data.error, 'no_console_role');

    const invalidCases = [
      [{}, 400, 'invalid_request'],
      [{ secret: 'hacked' }, 400, 'invalid_request'],
      [{ key: 'other' }, 400, 'invalid_request'],
      [{ status: 'paused' }, 400, 'invalid_request'],
      [{ name: '   ' }, 400, 'invalid_request'],
      [{ name: 'x'.repeat(41) }, 400, 'invalid_request'],
      [{ contactName: 12 }, 400, 'invalid_request'],
      [{ contactName: 'x'.repeat(41) }, 400, 'invalid_request'],
    ];
    for (const [body, status, code] of invalidCases) {
      const result = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
        method: 'PATCH',
        cookie,
        body,
      });
      assert.equal(result.response.status, status, JSON.stringify(body));
      assert.equal(result.data.error, code, JSON.stringify(body));
    }

    const missing = await api(srv.baseUrl, '/api/ad/admin/members/99999', {
      method: 'PATCH',
      cookie,
      body: { name: '不存在' },
    });
    assert.equal(missing.response.status, 404);
    assert.equal(missing.data.error, 'member_not_found');

    const malformed = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
      method: 'PATCH',
      cookie,
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(malformed.response.status, 400);

    const arrayBody = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
      method: 'PATCH',
      cookie,
      body: ['name'],
    });
    assert.equal(arrayBody.response.status, 400);

    const wrongMethod = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, { cookie });
    assert.equal(wrongMethod.response.status, 405);
    assert.equal(wrongMethod.response.headers.get('allow'), 'PATCH');

    const anonymousPatch = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
      method: 'PATCH',
      body: { name: '匿名篡改' },
    });
    assert.equal(anonymousPatch.response.status, 401);
    assert.equal(srv.app.db.prepare("SELECT name FROM members WHERE code = 'tb'").get().name, '橙淘精选');

    const enabled = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'active' },
    });
    assert.equal(enabled.response.status, 200);
    assert.equal(enabled.data.member.status, 'active');

    const advertiser = await loginWechat(srv.baseUrl, 4);
    assert.equal(advertiser.response.status, 200);
    const advertiserPatch = await api(srv.baseUrl, `/api/ad/admin/members/${tb.id}`, {
      method: 'PATCH',
      cookie: cookieFrom(advertiser.response).pair,
      body: { name: '越权修改' },
    });
    assert.equal(advertiserPatch.response.status, 403);
    assert.equal(advertiserPatch.data.error, 'forbidden');

    const reenabled = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events', body: { events: [] } });
    assert.equal(reenabled.response.status, 200);
    assert.equal(reenabled.data.accepted, 0);
  } finally {
    await srv.close();
  }
});

test('会员接口统一验签：合法签名进入业务校验，篡改与过期被拒绝', async () => {
  const srv = await startServer();
  try {
    const validCases = [
      ['tb', 'events'],
      ['tb', 'advertisers/bind'],
      ['dy', 'serve'],
      ['dy', 'report'],
    ];
    for (const [code, action] of validCases) {
      const result = await sendSigned(srv.baseUrl, {
        code,
        action,
        body: { probe: `${code}-${action}` },
      });
      // 四个会员动作均已启用：验签后进入业务参数校验，探测请求不合法返回 400。
      assert.equal(result.response.status, 400, `${code}/${action}`);
      assert.equal(result.data.error, 'invalid_request');
    }

    const base = signedMemberRequest({ code: 'tb', action: 'events', body: { eventId: 'evt-001' } });
    for (const header of ['X-WX-Key', 'X-WX-Timestamp', 'X-WX-Request-Id', 'X-WX-Signature']) {
      const headers = { ...base.headers };
      delete headers[header];
      const result = await api(srv.baseUrl, base.pathname, { method: 'POST', headers, body: base.rawBody });
      assert.equal(result.response.status, 401, `缺少 ${header}`);
      assert.equal(result.data.error, 'invalid_member_signature');
    }

    const wrongSignature = await api(srv.baseUrl, base.pathname, {
      method: 'POST',
      headers: { ...base.headers, 'X-WX-Signature': '0'.repeat(64) },
      body: base.rawBody,
    });
    assert.equal(wrongSignature.response.status, 401);
    assert.equal(wrongSignature.data.error, 'invalid_member_signature');

    const shortSignature = await api(srv.baseUrl, base.pathname, {
      method: 'POST',
      headers: { ...base.headers, 'X-WX-Signature': 'abcd' },
      body: base.rawBody,
    });
    assert.equal(shortSignature.response.status, 401);
    assert.equal(shortSignature.data.error, 'invalid_member_signature');

    const tampered = await api(srv.baseUrl, base.pathname, {
      method: 'POST',
      headers: base.headers,
      body: '{"eventId":"evt-hijacked"}',
    });
    assert.equal(tampered.response.status, 401);
    assert.equal(tampered.data.error, 'invalid_member_signature');

    const stale = await sendSigned(srv.baseUrl, {
      code: 'tb',
      action: 'events',
      timestamp: String(Date.now() - 6 * 60 * 1000),
    });
    assert.equal(stale.response.status, 401);
    assert.equal(stale.data.error, 'stale_request_timestamp');

    const future = await sendSigned(srv.baseUrl, {
      code: 'tb',
      action: 'events',
      timestamp: String(Date.now() + 6 * 60 * 1000),
    });
    assert.equal(future.response.status, 401);
    assert.equal(future.data.error, 'stale_request_timestamp');

    const badTime = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events', timestamp: 'abc' });
    assert.equal(badTime.response.status, 401);
    assert.equal(badTime.data.error, 'invalid_member_signature');

    const badRequestId = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events', requestId: 'bad id!' });
    assert.equal(badRequestId.response.status, 401);
    assert.equal(badRequestId.data.error, 'invalid_member_signature');

    const methodNotAllowed = await api(srv.baseUrl, '/api/ad/members/tb/events');
    assert.equal(methodNotAllowed.response.status, 405);
    assert.equal(methodNotAllowed.response.headers.get('allow'), 'POST');

    const notJson = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events', body: 'not-json' });
    assert.equal(notJson.response.status, 400);
    assert.equal(notJson.data.error, 'invalid_request');

    const arrayBody = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events', body: '[]' });
    assert.equal(arrayBody.response.status, 400);
    assert.equal(arrayBody.data.error, 'invalid_request');

    const emptyBody = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events', body: '' });
    assert.equal(emptyBody.response.status, 400);
    assert.equal(emptyBody.data.error, 'invalid_request');

    const unknownApi = await api(srv.baseUrl, '/api/ad/not-exist');
    assert.equal(unknownApi.response.status, 404);
    assert.equal(unknownApi.data.error, 'not_found');

    const unknownMemberApi = await api(srv.baseUrl, '/api/ad');
    assert.equal(unknownMemberApi.response.status, 404);
  } finally {
    await srv.close();
  }
});

test('会员 Key、接口所属会员、账号类型与禁用状态均受校验', async () => {
  const srv = await startServer();
  try {
    const wrongKey = await sendSigned(srv.baseUrl, {
      code: 'dy',
      action: 'serve',
      key: 'tb',
      secret: MEMBER_SECRETS.tb,
      signWith: MEMBER_SECRETS.tb,
    });
    assert.equal(wrongKey.response.status, 403);
    assert.equal(wrongKey.data.error, 'member_key_mismatch');

    const signedWithOtherSecret = await sendSigned(srv.baseUrl, {
      code: 'dy',
      action: 'serve',
      key: 'dy',
      secret: MEMBER_SECRETS.tb,
    });
    assert.equal(signedWithOtherSecret.response.status, 401);
    assert.equal(signedWithOtherSecret.data.error, 'invalid_member_signature');

    const unknownKey = await sendSigned(srv.baseUrl, {
      code: 'tb',
      action: 'events',
      key: 'tb',
      secret: 'unknown-member-secret-2026',
    });
    // Key 仍为 tb，但签名用了错误密钥；应返回验签失败。
    assert.equal(unknownKey.response.status, 401);
    assert.equal(unknownKey.data.error, 'invalid_member_signature');

    const tbToServe = await sendSigned(srv.baseUrl, { code: 'tb', action: 'serve' });
    assert.equal(tbToServe.response.status, 403);
    assert.equal(tbToServe.data.error, 'member_key_mismatch');

    const dyToEvents = await sendSigned(srv.baseUrl, { code: 'dy', action: 'events' });
    assert.equal(dyToEvents.response.status, 403);
    assert.equal(dyToEvents.data.error, 'member_key_mismatch');

    const admin = await loginAdmin(srv.baseUrl);
    const cookie = cookieFrom(admin.response).pair;
    const members = (await api(srv.baseUrl, '/api/ad/admin/members', { cookie })).data.members;
    const tbId = members.find((member) => member.code === 'tb').id;
    const dyId = members.find((member) => member.code === 'dy').id;

    const disableTb = await api(srv.baseUrl, `/api/ad/admin/members/${tbId}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'disabled' },
    });
    assert.equal(disableTb.response.status, 200);
    const tbWhenDisabled = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events' });
    assert.equal(tbWhenDisabled.response.status, 403);
    assert.equal(tbWhenDisabled.data.error, 'member_disabled');

    const dyStillWorks = await sendSigned(srv.baseUrl, { code: 'dy', action: 'serve' });
    assert.equal(dyStillWorks.response.status, 400);
    assert.equal(dyStillWorks.data.error, 'invalid_request');

    const disableDy = await api(srv.baseUrl, `/api/ad/admin/members/${dyId}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'disabled' },
    });
    assert.equal(disableDy.response.status, 200);
    const dyWhenDisabled = await sendSigned(srv.baseUrl, { code: 'dy', action: 'report' });
    assert.equal(dyWhenDisabled.response.status, 403);
    assert.equal(dyWhenDisabled.data.error, 'member_disabled');

    const enableTb = await api(srv.baseUrl, `/api/ad/admin/members/${tbId}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'active' },
    });
    assert.equal(enableTb.response.status, 200);
    const tbRestored = await sendSigned(srv.baseUrl, { code: 'tb', action: 'events', body: { events: [] } });
    assert.equal(tbRestored.response.status, 200);

    const enableDy = await api(srv.baseUrl, `/api/ad/admin/members/${dyId}`, {
      method: 'PATCH',
      cookie,
      body: { status: 'active' },
    });
    assert.equal(enableDy.response.status, 200);
    const dyRestored = await sendSigned(srv.baseUrl, { code: 'dy', action: 'serve' });
    assert.equal(dyRestored.response.status, 400);
    assert.equal(dyRestored.data.error, 'invalid_request');
  } finally {
    await srv.close();
  }
});

test('控制台页面、SPA 回退、静态资源与安全响应头', async () => {
  const srv = await startServer();
  try {
    for (const pathname of ['/ad', '/ad/login', '/ad/admin/members', '/ad/any/deep/route']) {
      const page = await api(srv.baseUrl, pathname);
      assert.equal(page.response.status, 200, pathname);
      assert.match(page.response.headers.get('content-type'), /text\/html/);
      assert.match(page.text, /id="adApp"/);
      assert.match(page.text, /\/assets\/ad\.css/);
      assert.match(page.text, /\/assets\/ad\.js/);
      assert.doesNotMatch(page.text, /onclick=/);
      assert.match(page.response.headers.get('content-security-policy'), /script-src 'self'/);
      assert.match(page.response.headers.get('content-security-policy'), /style-src 'self'/);
      assert.equal(page.response.headers.get('x-frame-options'), 'DENY');
      assert.equal(page.response.headers.get('x-content-type-options'), 'nosniff');
    }

    const head = await api(srv.baseUrl, '/ad/login', { method: 'HEAD' });
    assert.equal(head.response.status, 200);
    assert.equal(head.response.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(head.text, '');

    const postPage = await api(srv.baseUrl, '/ad/login', { method: 'POST' });
    assert.equal(postPage.response.status, 405);

    const css = await api(srv.baseUrl, '/assets/ad.css');
    assert.equal(css.response.status, 200);
    assert.match(css.response.headers.get('content-type'), /text\/css/);
    assert.match(css.text, /\.ad-login/);

    const js = await api(srv.baseUrl, '/assets/ad.js');
    assert.equal(js.response.status, 200);
    assert.match(js.response.headers.get('content-type'), /javascript/);
    assert.match(js.text, /\/api\/ad\/auth\/login/);
    assert.match(js.text, /\/api\/ad\/admin\/members/);

    const health = await api(srv.baseUrl, '/api/health');
    assert.equal(health.response.status, 200);
    assert.equal(health.data.adPlatform, 'ready');

    const landing = await api(srv.baseUrl, '/');
    assert.equal(landing.response.status, 200);
    assert.match(landing.text, /\/ad\/login/);
    assert.match(landing.text, /进入广告投送控制台/);
    assert.match(landing.text, /阿泽/);
  } finally {
    await srv.close();
  }
});
