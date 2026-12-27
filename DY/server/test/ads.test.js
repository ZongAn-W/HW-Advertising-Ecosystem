import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { initDatabase } from '../database.js';
import { signToken } from '../auth.js';
import {
  AdMemberError,
  createAdMemberClient,
  normalizeAdBaseUrl,
  signAdMemberRequest,
} from '../ad-client.js';

const JWT_SECRET = 'ads-api-test-secret';
const AD_BASE = 'http://ad.mock.test';
const AD_KEY = 'dy';
const AD_SECRET = 'ads-member-test-secret-2026';
const USER_AD_UID = 'u_ads_test_logged_0001';

let db;
let server;
let baseUrl;
let tmpDir;
let userId;
let upstreamCalls;
let upstreamHandler;

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

/** 独立按 WX 会员协议计算预期签名，不调用 ad-client 的签名函数。 */
function expectedSignature(pathname, timestamp, requestId, rawBody) {
  const canonical = ['POST', pathname, String(timestamp), requestId, createHash('sha256').update(rawBody).digest('hex')].join('\n');
  return createHmac('sha256', AD_SECRET).update(canonical).digest('hex');
}

function authHeaders() {
  return { Authorization: `Bearer ${signToken(String(userId), JWT_SECRET)}` };
}

function resetUpstream() {
  upstreamCalls = [];
  upstreamHandler = async (url) => {
    if (String(url).endsWith('/serve')) {
      return jsonResponse({
        ok: true,
        filled: true,
        requestId: 'req-from-wx-0001',
        slotCode: 'dy_discover_card',
        title: '降噪耳机，通勤更安静',
        copy: '40 小时长续航，地铁与咖啡馆都能沉浸聆听。',
        imageUrl: '/uploads/ads/headphones.png',
        ctaLabel: '立即选购',
        sponsorName: '阿泽数码铺',
        // 以下均为上游内部信息，不应到达浏览器。
        matchScore: 96.5,
        isFallback: false,
        expiresAt: '2099-01-01T00:00:00.000Z',
        context: { interestTags: ['数码家电'] },
        internalSecret: 'must-not-leak',
        ad: {
          id: 8,
          title: '降噪耳机，通勤更安静',
          copy: '40 小时长续航，地铁与咖啡馆都能沉浸聆听。',
          imageUrl: '/uploads/ads/headphones.png',
          ctaLabel: '立即选购',
          sponsorName: '阿泽数码铺',
          category: '数码家电',
          tags: ['数码家电', ' 品质好物 ', 7, ''],
          internalCpm: 25,
        },
      });
    }
    if (String(url).endsWith('/report')) {
      return jsonResponse({
        ok: true,
        duplicate: false,
        billable: true,
        adId: 8,
        requestId: 'req-from-wx-0001',
        internalMargin: 0.9,
      });
    }
    throw new Error(`unexpected ad upstream request: ${url}`);
  };
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yingke-ads-test-'));
  db = initDatabase({ dbPath: ':memory:' });
  const inserted = db
    .prepare(
      `INSERT INTO users (username, nickname, password_hash, avatar_url, ad_uid, bio)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run('wx_ads_test', '广告测试员', 'scrypt$test$hash', null, USER_AD_UID, '测试');
  userId = Number(inserted.lastInsertRowid);

  const app = createApp({
    db,
    uploadDir: path.join(tmpDir, 'uploads'),
    clientDist: null,
    jwtSecret: JWT_SECRET,
    adMemberBaseUrl: AD_BASE,
    adMemberKey: AD_KEY,
    adMemberSecret: AD_SECRET,
    adRequestTimeoutMs: 1000,
    adFetch: async (url, options) => {
      upstreamCalls.push({ url: String(url), options });
      return upstreamHandler(String(url), options);
    },
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  resetUpstream();
});

beforeEach(() => {
  resetUpstream();
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  try {
    db.close();
  } catch {
    // 已关闭
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('会员签名：canonical 与 HMAC-SHA256 可独立复算，正文/路径/时间戳变化都会改变签名', () => {
  const input = {
    secret: AD_SECRET,
    pathname: '/api/ad/members/dy/serve',
    timestamp: '1760000000000',
    requestId: 'req-fixed-001',
    rawBody: '{"slotCode":"dy_feed_card"}',
  };
  const signature = signAdMemberRequest(input);
  assert.match(signature, /^[a-f0-9]{64}$/);
  assert.equal(
    signature,
    expectedSignature(input.pathname, input.timestamp, input.requestId, input.rawBody)
  );
  assert.notEqual(signAdMemberRequest({ ...input, rawBody: `${input.rawBody} ` }), signature);
  assert.notEqual(signAdMemberRequest({ ...input, pathname: '/api/ad/members/tb/serve' }), signature);
  assert.notEqual(signAdMemberRequest({ ...input, timestamp: '1760000000001' }), signature);
  assert.notEqual(signAdMemberRequest({ ...input, requestId: 'req-fixed-002' }), signature);
  assert.throws(() => signAdMemberRequest({ ...input, secret: '' }), /secret/);
  assert.throws(() => signAdMemberRequest({ ...input, pathname: 'api/ad/serve' }), /pathname/);
  assert.throws(() => signAdMemberRequest({ ...input, timestamp: 'abc' }), /timestamp/);
  assert.throws(() => signAdMemberRequest({ ...input, requestId: 'bad id' }), /requestId/);
  assert.equal(normalizeAdBaseUrl('https://wx.example/prefix///'), 'https://wx.example/prefix');
  assert.throws(() => normalizeAdBaseUrl('file:///etc/passwd'), /http/);
});

test('会员客户端：仅服务端持有 Secret，请求原始字节与四个签名头完全匹配，游客不传 adUid', async () => {
  const requests = [];
  const fakeFetch = async (url, options) => {
    requests.push({ url, options });
    return jsonResponse({ ok: true, filled: false, reason: 'no_fill' });
  };
  const client = createAdMemberClient({
    baseUrl: 'http://ad.mock.test/',
    key: AD_KEY,
    secret: AD_SECRET,
    now: () => 1760000000123,
    requestIdFactory: () => 'req-client-unit-0001',
    fetchImpl: fakeFetch,
  });
  assert.equal(client.key, AD_KEY);
  assert.equal(client.baseUrl, AD_BASE);

  await client.serve({ slotCode: ' dy_home_banner ', adUid: ' u_mock_01 ', context: ' dy_home_banner ' });
  assert.equal(requests.length, 1);
  const serve = requests[0];
  const serveBody = '{"slotCode":"dy_home_banner","adUid":"u_mock_01","context":"dy_home_banner"}';
  assert.equal(serve.url, `${AD_BASE}/api/ad/members/dy/serve`);
  assert.equal(serve.options.method, 'POST');
  assert.equal(serve.options.body, serveBody);
  assert.equal(serve.options.headers['X-WX-Key'], AD_KEY);
  assert.equal(serve.options.headers['X-WX-Timestamp'], '1760000000123');
  assert.equal(serve.options.headers['X-WX-Request-Id'], 'req-client-unit-0001');
  assert.equal(
    serve.options.headers['X-WX-Signature'],
    expectedSignature('/api/ad/members/dy/serve', 1760000000123, 'req-client-unit-0001', serveBody)
  );
  assert.equal(serveBody.includes('secret'), false);

  await client.serve({ slotCode: 'dy_feed_card' });
  assert.equal(requests[1].options.body, '{"slotCode":"dy_feed_card"}');
  assert.equal('adUid' in JSON.parse(requests[1].options.body), false);

  await client.report({ requestId: ' req-report-0001 ', type: 'click', adUid: 'u_mock_01' });
  const report = requests[2];
  const reportBody = '{"requestId":"req-report-0001","type":"click","adUid":"u_mock_01"}';
  assert.equal(report.url, `${AD_BASE}/api/ad/members/dy/report`);
  assert.equal(report.options.body, reportBody);
  assert.equal(
    report.options.headers['X-WX-Signature'],
    expectedSignature('/api/ad/members/dy/report', 1760000000123, 'req-client-unit-0001', reportBody)
  );

  await client.report({ requestId: 'req-report-0002', type: 'impression' });
  assert.equal(requests[3].options.body, '{"requestId":"req-report-0002","type":"impression"}');
  await assert.rejects(client.serve({ slotCode: '  ' }), (error) => error instanceof AdMemberError && error.code === 'invalid_request');
  await assert.rejects(client.report({ requestId: 'ok', type: 'view' }), (error) => error instanceof AdMemberError && error.code === 'invalid_request');
});

test('会员客户端：平台停用、非 JSON、超时均映射为可识别错误，不把上游内容抛给浏览器', async () => {
  const baseOptions = {
    baseUrl: AD_BASE,
    key: AD_KEY,
    secret: AD_SECRET,
    timeoutMs: 50,
  };
  const disabled = createAdMemberClient({
    ...baseOptions,
    fetchImpl: async () => jsonResponse({ ok: false, error: 'member_disabled', message: '媒体会员已停用' }, 403),
  });
  await assert.rejects(disabled.serve({ slotCode: 'dy_feed_card' }), (error) => {
    assert.ok(error instanceof AdMemberError);
    assert.equal(error.code, 'member_disabled');
    assert.equal(error.status, 403);
    assert.equal(error.degraded, true);
    return true;
  });

  const garbled = createAdMemberClient({
    ...baseOptions,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('bad json');
      },
    }),
  });
  await assert.rejects(garbled.report({ requestId: 'req-1', type: 'impression' }), (error) => {
    return error instanceof AdMemberError && error.code === 'bad_response';
  });

  const timedOut = createAdMemberClient({
    ...baseOptions,
    fetchImpl: async () => {
      const error = new Error('The operation was aborted due to timeout');
      error.name = 'TimeoutError';
      throw error;
    },
  });
  await assert.rejects(timedOut.serve({ slotCode: 'dy_discover_card' }), (error) => {
    return error instanceof AdMemberError && error.code === 'platform_unavailable' && /超时/.test(error.message);
  });
});

test('映刻 → WX 投放代理：游客请求不携带 adUid，只下发白名单渲染字段', async () => {
  const response = await fetch(`${baseUrl}/api/ads/serve?slotCode=dy_discover_card`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await response.json();
  assert.equal(upstreamCalls.length, 1);
  const call = upstreamCalls[0];
  assert.equal(call.url, `${AD_BASE}/api/ad/members/dy/serve`);
  const rawBody = call.options.body;
  assert.deepEqual(JSON.parse(rawBody), { slotCode: 'dy_discover_card', context: 'dy_discover_card' });
  assert.equal(call.options.headers['X-WX-Key'], AD_KEY);
  assert.equal(
    call.options.headers['X-WX-Signature'],
    expectedSignature('/api/ad/members/dy/serve', call.options.headers['X-WX-Timestamp'], call.options.headers['X-WX-Request-Id'], rawBody)
  );
  assert.equal(rawBody.includes('openid'), false);
  assert.equal(rawBody.includes('unionid'), false);

  assert.deepEqual(Object.keys(data).sort(), ['ad', 'filled', 'requestId', 'slotCode']);
  assert.equal(data.filled, true);
  assert.equal(data.requestId, 'req-from-wx-0001');
  assert.equal(data.slotCode, 'dy_discover_card');
  assert.deepEqual(Object.keys(data.ad).sort(), [
    'category',
    'copy',
    'ctaLabel',
    'imageUrl',
    'sponsorName',
    'tags',
    'title',
  ]);
  assert.deepEqual(data.ad.tags, ['数码家电', '品质好物']);
  assert.equal(data.ad.imageUrl, '/uploads/ads/headphones.png');
  const text = JSON.stringify(data);
  for (const hidden of ['matchScore', 'isFallback', 'expiresAt', 'interestTags', 'internalSecret', 'internalCpm', 'must-not-leak']) {
    assert.equal(text.includes(hidden), false, `不得泄露 ${hidden}`);
  }
});

test('登录用户投放代理：只传 WX 签发的匿名 adUid，不泄露映刻账号或原始 unionid/openid', async () => {
  const response = await fetch(`${baseUrl}/api/ads/serve?slotCode=dy_home_banner`, {
    headers: authHeaders(),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.filled, true);
  assert.equal(upstreamCalls.length, 1);
  const rawBody = upstreamCalls[0].options.body;
  assert.deepEqual(JSON.parse(rawBody), {
    slotCode: 'dy_home_banner',
    adUid: USER_AD_UID,
    context: 'dy_home_banner',
  });
  assert.equal(rawBody.includes('mock_unionid'), false);
  assert.equal(rawBody.includes('mock_openid'), false);
  assert.equal(rawBody.includes('wx_ads_test'), false);
});

test('投放参数与空填充：无效广告位 400，未填充保持透明且不返回上游调试信息', async () => {
  const invalid = await fetch(`${baseUrl}/api/ads/serve?slotCode=Bad-Code`);
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'invalid_slot');
  assert.equal((await fetch(`${baseUrl}/api/ads/serve`)).status, 400);
  assert.equal(upstreamCalls.length, 0);

  upstreamHandler = async () => jsonResponse({ filled: false, reason: 'no_eligible_ad', debug: { secret: 'x' } });
  const empty = await fetch(`${baseUrl}/api/ads/serve?slotCode=dy_feed_card`, { headers: authHeaders() });
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { filled: false, reason: 'no_eligible_ad' });

  upstreamHandler = async () => jsonResponse({ filled: true, requestId: 'req-bad', title: '', secret: 'x' });
  const badShape = await fetch(`${baseUrl}/api/ads/serve?slotCode=dy_feed_card`);
  assert.equal(badShape.status, 200);
  assert.deepEqual(await badShape.json(), { filled: false, degraded: true, reason: 'bad_response' });
});

test('曝光上报代理：转发登录用户 ad_uid，响应去除内部字段，非法凭证 400 且不调用上游', async () => {
  const guest = await fetch(`${baseUrl}/api/ads/impression`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: 'req-impression-guest' }),
  });
  assert.equal(guest.status, 200);
  assert.deepEqual(await guest.json(), { ok: true, duplicate: false, billable: true, unbillableReason: null });
  assert.deepEqual(JSON.parse(upstreamCalls[0].options.body), {
    requestId: 'req-impression-guest',
    type: 'impression',
  });
  assert.match(upstreamCalls[0].url, /\/api\/ad\/members\/dy\/report$/);

  upstreamCalls = [];
  const loggedIn = await fetch(`${baseUrl}/api/ads/impression`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ requestId: 'req-impression-user' }),
  });
  assert.equal(loggedIn.status, 200);
  assert.deepEqual(JSON.parse(upstreamCalls[0].options.body), {
    requestId: 'req-impression-user',
    type: 'impression',
    adUid: USER_AD_UID,
  });

  upstreamCalls = [];
  upstreamHandler = async () =>
    jsonResponse({ ok: true, duplicate: true, billable: false, unbillableReason: 'already_billed', adId: 8 });
  const duplicate = await fetch(`${baseUrl}/api/ads/impression`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: 'req-impression-user' }),
  });
  const duplicateText = await duplicate.text();
  assert.deepEqual(JSON.parse(duplicateText), {
    ok: true,
    duplicate: true,
    billable: false,
    unbillableReason: 'already_billed',
  });
  assert.equal(duplicateText.includes('adId'), false, '不得把计费扣款细节暴露给媒体前端');

  upstreamCalls = [];
  for (const body of [{}, { requestId: '' }, { requestId: 'bad request id!' }, { requestId: 'x'.repeat(129) }]) {
    const bad = await fetch(`${baseUrl}/api/ads/impression`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, 'invalid_request_id');
  }
  assert.equal(upstreamCalls.length, 0);
});

test('点击代理：记录点击后 302 到 WX 指定广告落地地址；不合法目标与非法凭证回退站内', async () => {
  upstreamHandler = async () =>
    jsonResponse({
      ok: true,
      duplicate: false,
      billable: true,
      redirectUrl: 'https://shop.example/offer?from=wx',
      internalMargin: 0.9,
    });
  const loggedIn = await fetch(`${baseUrl}/api/ads/click?requestId=req-click-user&returnTo=%2Fdiscover%3Ftab%3Dfeatured`, {
    headers: authHeaders(),
    redirect: 'manual',
  });
  assert.equal(loggedIn.status, 302);
  assert.equal(loggedIn.headers.get('location'), 'https://shop.example/offer?from=wx');
  assert.deepEqual(JSON.parse(upstreamCalls[0].options.body), {
    requestId: 'req-click-user',
    type: 'click',
    adUid: USER_AD_UID,
  });

  // WX 返回非 http(s) 目标：拒绝开放重定向/脚本协议，回到映刻原页并标明广告暂不可用。
  for (const unsafeTarget of ['javascript:alert(1)', '//evil.example/phish', 'data:text/html,x', '']) {
    upstreamCalls = [];
    upstreamHandler = async () => jsonResponse({ ok: true, redirectUrl: unsafeTarget });
    const res = await fetch(`${baseUrl}/api/ads/click?requestId=req-click-unsafe&returnTo=%2Fvideo%2F123%3Ffrom%3Dfeed`, {
      redirect: 'manual',
    });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/video/123?from=feed&ads_unavailable=1');
    assert.equal(upstreamCalls.length, 1);
  }

  upstreamCalls = [];
  const invalid = await fetch(
    `${baseUrl}/api/ads/click?requestId=${encodeURIComponent('bad id!')}&returnTo=${encodeURIComponent('https://evil.example/phish')}`,
    { redirect: 'manual' }
  );
  assert.equal(invalid.status, 302);
  assert.equal(invalid.headers.get('location'), '/?ads_unavailable=1');
  assert.equal(upstreamCalls.length, 0);
});

test('WX 不可用或超时：投放静默降级为未填充，曝光返回降级标记，点击安全回跳映刻，不阻断页面', async () => {
  upstreamHandler = async () => jsonResponse({ error: 'platform_maintenance', message: '内部维护详情' }, 503);

  const serve = await fetch(`${baseUrl}/api/ads/serve?slotCode=dy_feed_card`, { headers: authHeaders() });
  assert.equal(serve.status, 200);
  assert.deepEqual(await serve.json(), { filled: false, degraded: true, reason: 'platform_maintenance' });

  const impression = await fetch(`${baseUrl}/api/ads/impression`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: 'req-degraded' }),
  });
  assert.equal(impression.status, 200);
  assert.deepEqual(await impression.json(), { ok: false, degraded: true, reason: 'platform_maintenance' });

  const click = await fetch(`${baseUrl}/api/ads/click?requestId=req-degraded&returnTo=%2F`, { redirect: 'manual' });
  assert.equal(click.status, 302);
  assert.equal(click.headers.get('location'), '/?ads_unavailable=1');

  // 网络层超时同样只暴露稳定的 platform_unavailable 错误码。
  upstreamHandler = async () => {
    const error = new Error('timeout');
    error.name = 'TimeoutError';
    throw error;
  };
  const timeout = await fetch(`${baseUrl}/api/ads/serve?slotCode=dy_discover_card`);
  assert.equal(timeout.status, 200);
  assert.deepEqual(await timeout.json(), { filled: false, degraded: true, reason: 'platform_unavailable' });
  const clickTimeout = await fetch(`${baseUrl}/api/ads/click?requestId=req-timeout&returnTo=%2Fdiscover`, { redirect: 'manual' });
  assert.equal(clickTimeout.headers.get('location'), '/discover?ads_unavailable=1');
});
