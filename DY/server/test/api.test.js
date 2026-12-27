import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../app.js';
import { initDatabase } from '../database.js';
import { signToken } from '../auth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const JWT_SECRET = 'api-test-secret';
const WX_REDIRECT_URI = 'http://127.0.0.1:3001/api/auth/wechat/callback';
const WX_STATE_COOKIE = 'yingke_wx_state';

let server;
let db;
let baseUrl;
let tmpDir;
let uploadRoot;
let wxHandler;

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** 带 Cookie 会话的小型 HTTP 客户端，用来模拟浏览器里的登录用户。 */
function createClient() {
  const cookies = new Map();

  async function request(method, urlPath, { body, form, headers = {} } = {}) {
    const requestHeaders = { ...headers };
    const cookieHeader = [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    if (cookieHeader) requestHeaders.Cookie = cookieHeader;
    let payload;
    if (form) {
      payload = form;
    } else if (body !== undefined) {
      requestHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const response = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: requestHeaders,
      body: payload,
      redirect: 'manual',
    });
    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : response.headers.get('set-cookie')
          ? [response.headers.get('set-cookie')]
          : [];
    for (const raw of setCookies) {
      const pair = raw.split(';')[0];
      const index = pair.indexOf('=');
      if (index < 1) continue;
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = /max-age=0(?:[^\d]|$)/i.test(raw) || /expires=thu, 01 jan 1970/i.test(raw);
      if (!value || expired) cookies.delete(name);
      else cookies.set(name, value);
    }
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : await response.text();
    return { status: response.status, data, headers: response.headers };
  }

  return {
    get: (urlPath, options) => request('GET', urlPath, options),
    post: (urlPath, body, options) => request('POST', urlPath, { ...options, body }),
    patch: (urlPath, body, options) => request('PATCH', urlPath, { ...options, body }),
    delete: (urlPath, options) => request('DELETE', urlPath, options),
    request,
    get cookie() {
      return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    },
    cookieValue(name) {
      return cookies.get(name) || '';
    },
  };
}

/**
 * 用模拟微信上游走完整 OAuth 流程，返回带登录 Cookie 的客户端。
 * 每个测试用户使用独立的 openid/unionid，互不复用账号。
 */
async function loginWithWechat({ key, nickname = '测试用户', adUid = null, avatarColor = '#2f8fb3' }) {
  const suffix = sha256Hex(`fixture:${key}`).slice(0, 16);
  installFakeWechat({
    openid: `mock_openid_${suffix}`,
    unionid: `mock_unionid_${suffix}`,
    nickname,
    avatarColor,
    adUid,
  });
  const client = createClient();
  const begin = await client.post('/api/auth/wechat/authorize', { returnTo: '/' });
  assert.equal(begin.status, 200, `authorize ${key}`);
  const state = new URL(begin.data.authorizeUrl).searchParams.get('state');
  const callback = await client.get(`/api/auth/wechat/callback?code=${'a'.repeat(48)}&state=${state}`);
  assert.equal(callback.status, 302, `callback ${key}`);
  assert.match(callback.headers.get('location') || '', /wechat=login/, `oauth login ${key}`);
  const me = await client.get('/api/auth/me');
  assert.ok(me.data.user, `session ${key}`);
  return { client, user: me.data.user };
}

async function registerUser(username, nickname = '测试用户') {
  return loginWithWechat({
    key: `user:${username}`,
    nickname,
    adUid: `u_test_${sha256Hex(username).slice(0, 16)}`,
  });
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yingke-api-test-'));
  uploadRoot = path.join(tmpDir, 'uploads');
  db = initDatabase({ dbPath: ':memory:' });
  wxHandler = async () => jsonResponse({ error: 'temporarily_unavailable' }, 503);
  const app = createApp({
    db,
    uploadDir: uploadRoot,
    clientDist: null,
    jwtSecret: JWT_SECRET,
    wxBaseUrl: 'http://wx.mock.test',
    wxClientId: 'yingke-demo-app',
    wxClientSecret: 'yingke-demo-secret-2026',
    wxRedirectUri: WX_REDIRECT_URI,
    wxFetch: async (url, options) => wxHandler(String(url), options || {}),
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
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

test('健康检查与种子数据：首次启动自动建表并写入 8 条演示视频', async () => {
  const client = createClient();
  const health = await client.get('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);

  const feed = await client.get('/api/videos?limit=20');
  assert.equal(feed.status, 200);
  assert.equal(feed.data.total, 8);
  assert.equal(feed.data.items.length, 8);
  assert.equal(feed.data.hasMore, false);
  const first = feed.data.items[0];
  assert.ok(first.title && first.author?.nickname);
  assert.ok(first.videoUrl.startsWith('/media/videos/'));
  assert.equal(first.isLiked, false);
  assert.equal('password_hash' in first.author, false);
  assert.equal('passwordHash' in first.author, false);

  const detail = await client.get(`/api/videos/${first.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.video.id, first.id);

  const missing = await client.get('/api/videos/999999');
  assert.equal(missing.status, 404);
  const notFound = await client.get('/api/does-not-exist');
  assert.equal(notFound.status, 404);
  assert.match(notFound.data.error, /接口不存在/);
});

test('认证：本地账号入口全部 410，微信登录后资料可校验更新并可退出', async () => {
  const guest = createClient();
  assert.equal((await guest.get('/api/auth/me')).data.user, null);

  for (const path of ['/api/auth/login', '/api/auth/register']) {
    const closed = await guest.post(path, { username: 'demo', password: 'demo123456' });
    assert.equal(closed.status, 410, path);
    assert.equal(closed.data.code, 'wechat_login_only');
    assert.match(closed.data.error, /请使用微信登录/);
  }
  assert.equal(guest.cookieValue('yingke_token'), '');
  assert.equal((await guest.get('/api/auth/me')).data.user, null);

  const { client, user } = await loginWithWechat({
    key: 'profile',
    nickname: '小映测试',
    adUid: 'u_profile_mock_0001',
  });
  assert.equal(user.nickname, '小映测试');
  assert.equal(user.adUid, 'u_profile_mock_0001');
  assert.match(user.username, /^wx_[a-f0-9]{8}$/);
  assert.equal('password_hash' in user, false);
  assert.equal('passwordHash' in user, false);
  assert.ok(client.cookie.includes('yingke_token='));

  const me = await client.get('/api/auth/me');
  assert.equal(me.data.user.id, user.id);
  assert.equal(me.data.user.adUid, 'u_profile_mock_0001');
  const works = await client.get(`/api/users/${user.id}/videos?type=works`);
  assert.equal(works.data.total, 0);
  assert.equal((await client.get('/api/users/999999')).status, 404);

  // 资料校验与更新
  assert.equal((await client.patch('/api/users/me', { nickname: '   ' })).status, 400);
  assert.equal((await client.patch('/api/users/me', { bio: 'a'.repeat(101) })).status, 400);
  assert.equal((await client.patch('/api/users/me', { avatarUrl: 'https://evil.example/a.png' })).status, 400);
  const updated = await client.patch('/api/users/me', {
    nickname: '小映同学',
    bio: '认真生活，好好看世界。',
    avatarUrl: '/media/avatars/preset-2.svg',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.nickname, '小映同学');
  assert.equal(updated.data.user.avatarUrl, '/media/avatars/preset-2.svg');
  assert.equal(updated.data.user.adUid, 'u_profile_mock_0001');

  const logout = await client.post('/api/auth/logout', {});
  assert.equal(logout.status, 200);
  assert.equal((await client.get('/api/auth/me')).data.user, null);
  assert.equal((await client.patch('/api/users/me', { nickname: 'x' })).status, 401);
});

test('首次微信登录：自动建立独立映刻账号、写入匿名 ad_uid 且新主页为空', async () => {
  const { client, user } = await loginWithWechat({
    key: 'first-login-new-user',
    nickname: '新用户',
    adUid: 'u_new_user_mock_0002',
  });
  assert.equal(user.nickname, '新用户');
  assert.equal(user.adUid, 'u_new_user_mock_0002');
  assert.equal(user.bio, '通过微信登录加入映刻');
  assert.match(user.avatarUrl, /^data:image\/svg\+xml;charset=utf-8,/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wechat_accounts WHERE user_id = ?').get(user.id).n, 1);

  const me = await client.get('/api/auth/me');
  assert.equal(me.data.user.username, user.username);
  assert.equal(me.data.user.adUid, 'u_new_user_mock_0002');
  const profile = await client.get(`/api/users/${user.id}`);
  assert.equal(profile.data.stats.videosCount, 0);
  assert.equal(profile.data.stats.followingCount, 0);
  assert.equal(profile.data.isSelf, true);
});

test('互动：点赞/收藏/关注可切换、计数一致、喜欢与收藏仅自己可见', async () => {
  const { client: alice, user: aliceUser } = await registerUser('alice_test', '爱丽丝');
  const { client: bob } = await registerUser('bob_test', '鲍勃');
  const videos = (await alice.get('/api/videos?limit=20')).data.items;
  const target = videos[0];
  const authorId = target.author.id;

  // 未登录不能写入互动
  const guest = createClient();
  assert.equal((await guest.post(`/api/videos/${target.id}/like`, {})).status, 401);
  assert.equal((await guest.post(`/api/videos/${target.id}/favorite`, {})).status, 401);
  assert.equal((await guest.post(`/api/users/${authorId}/follow`, {})).status, 401);

  const liked = await alice.post(`/api/videos/${target.id}/like`, {});
  assert.deepEqual(liked.data, { liked: true, likeCount: target.likeCount + 1 });
  assert.equal((await alice.get(`/api/videos/${target.id}`)).data.video.isLiked, true);
  const unlike = await alice.post(`/api/videos/${target.id}/like`, {});
  assert.deepEqual(unlike.data, { liked: false, likeCount: target.likeCount });

  await alice.post(`/api/videos/${target.id}/like`, {});
  const favorited = await alice.post(`/api/videos/${target.id}/favorite`, {});
  assert.deepEqual(favorited.data, { favorited: true, favoriteCount: target.favoriteCount + 1 });

  const likes = await alice.get(`/api/users/${aliceUser.id}/videos?type=likes`);
  assert.equal(likes.status, 200);
  assert.deepEqual(likes.data.items.map((v) => v.id), [target.id]);
  const favorites = await alice.get(`/api/users/${aliceUser.id}/videos?type=favorites`);
  assert.deepEqual(favorites.data.items.map((v) => v.id), [target.id]);
  assert.equal((await bob.get(`/api/users/${aliceUser.id}/videos?type=likes`)).status, 403);
  assert.equal((await guest.get(`/api/users/${aliceUser.id}/videos?type=favorites`)).status, 401);
  assert.equal((await bob.get(`/api/users/${aliceUser.id}/videos?type=works`)).status, 200);

  // 关注 / 取消关注与关注流
  const followed = await alice.post(`/api/users/${authorId}/follow`, {});
  assert.equal(followed.data.following, true);
  assert.ok(followed.data.followersCount >= 1);
  const followingFeed = await alice.get('/api/videos?tab=following&limit=20');
  assert.equal(followingFeed.status, 200);
  assert.ok(followingFeed.data.total >= 1);
  assert.ok(followingFeed.data.items.every((v) => v.author.id === authorId));
  assert.equal((await guest.get('/api/videos?tab=following')).status, 401);
  assert.equal((await alice.post(`/api/users/${aliceUser.id}/follow`, {})).status, 400);
  assert.equal((await alice.post('/api/users/999999/follow', {})).status, 404);

  const unfollowed = await alice.post(`/api/users/${authorId}/follow`, {});
  assert.equal(unfollowed.data.following, false);
  assert.equal((await alice.get('/api/videos?tab=following')).data.total, 0);
});

test('评论：空内容/超长校验、发表、权限删除与评论数同步', async () => {
  const { client: alice } = await registerUser('alice_comment');
  const { client: bob } = await registerUser('bob_comment');
  const video = (await alice.get('/api/videos?limit=1')).data.items[0];
  // 视频作者是种子用户，为其签发测试会话，用于验证“作者可删除自己视频下的任何评论”。
  const authorHeaders = { Authorization: `Bearer ${signToken(String(video.author.id), JWT_SECRET)}` };
  const videoAuthor = createClient();
  assert.equal((await videoAuthor.get('/api/auth/me', { headers: authorHeaders })).data.user.id, video.author.id);

  assert.equal((await alice.post(`/api/videos/${video.id}/comments`, { content: '   ' })).status, 400);
  assert.equal((await alice.post(`/api/videos/${video.id}/comments`, { content: '啊'.repeat(201) })).status, 400);
  assert.equal((await createClient().post(`/api/videos/${video.id}/comments`, { content: '访客' })).status, 401);

  const created = await alice.post(`/api/videos/${video.id}/comments`, { content: '第一条接口测试评论' });
  assert.equal(created.status, 201);
  assert.equal(created.data.comment.content, '第一条接口测试评论');
  assert.equal(created.data.comment.canDelete, true);
  assert.equal(created.data.commentCount, video.commentCount + 1);
  const commentId = created.data.comment.id;

  const list = await bob.get(`/api/videos/${video.id}/comments`);
  assert.equal(list.data.total, video.commentCount + 1);
  assert.ok(list.data.items.some((c) => c.id === commentId));
  assert.equal(list.data.items.find((c) => c.id === commentId).canDelete, false);

  // 普通访客不能删；视频作者可以删除自己视频下的任何评论
  assert.equal((await bob.delete(`/api/comments/${commentId}`)).status, 403);
  const bobComment = await bob.post(`/api/videos/${video.id}/comments`, { content: '待作者删除' });
  assert.equal(bobComment.status, 201);
  assert.equal(bobComment.data.commentCount, video.commentCount + 2);
  const authorView = await videoAuthor.get(`/api/videos/${video.id}/comments`, { headers: authorHeaders });
  assert.equal(authorView.data.items.find((c) => c.id === bobComment.data.comment.id).canDelete, true);
  assert.equal(authorView.data.items.find((c) => c.id === commentId).canDelete, true);
  const authorDeleted = await videoAuthor.delete(`/api/comments/${bobComment.data.comment.id}`, {
    headers: authorHeaders,
  });
  assert.equal(authorDeleted.status, 200);
  assert.equal(authorDeleted.data.ok, true);
  assert.equal(authorDeleted.data.commentCount, video.commentCount + 1);

  // 评论作者可以删除自己的评论，其他人不行
  const selfDeleted = await alice.delete(`/api/comments/${commentId}`);
  assert.equal(selfDeleted.status, 200);
  assert.equal(selfDeleted.data.commentCount, video.commentCount);
  assert.equal((await alice.delete(`/api/comments/${commentId}`)).status, 404);
});

test('搜索、话题、推荐与发现页聚合接口', async () => {
  const client = createClient();
  const search = await client.get('/api/videos?q=' + encodeURIComponent('咖啡'));
  assert.equal(search.status, 200);
  assert.ok(search.data.total >= 1);
  assert.ok(
    search.data.items.some((v) =>
      [v.title, v.description, v.tags.join(' '), v.author.nickname, v.author.username].join(' ').includes('咖啡')
    )
  );

  const byAuthor = await client.get('/api/videos?q=' + encodeURIComponent('阿泽'));
  assert.ok(byAuthor.data.total >= 1);
  assert.ok(byAuthor.data.items.every((v) => v.author.nickname.includes('阿泽') || v.title.includes('阿泽') || v.description.includes('阿泽')));

  const byTag = await client.get('/api/videos?tag=' + encodeURIComponent('#城市漫游'));
  assert.equal(byTag.data.total, 1);
  assert.ok(byTag.data.items[0].tags.includes('城市漫游'));

  const empty = await client.get('/api/videos?q=zzzz_no_such_keyword');
  assert.equal(empty.data.total, 0);
  assert.deepEqual(empty.data.items, []);

  const page = await client.get('/api/videos?limit=3&page=2');
  assert.equal(page.data.items.length, 3);
  assert.equal(page.data.page, 2);
  assert.equal(page.data.hasMore, true);
  assert.equal(page.data.total, 8);

  const discover = await client.get('/api/discover');
  assert.equal(discover.status, 200);
  assert.ok(discover.data.tags.length >= 1);
  assert.ok(discover.data.creators.length >= 1 && discover.data.creators.length <= 6);
  assert.equal(discover.data.featured.length, 4);
  assert.ok(discover.data.latest.length >= 1);
  assert.ok(discover.data.tags.every((t) => t.name && t.count >= 1));

  // 播放与分享计数
  const before = (await client.get('/api/videos/1')).data.video;
  const view = await client.post('/api/videos/1/view', {});
  assert.equal(view.data.viewsCount, before.viewsCount + 1);
  const share = await client.post('/api/videos/1/share', {});
  assert.equal(share.data.shareCount, before.shareCount + 1);
});

test('上传发布：鉴权、真实 multipart、文件落盘可访问、参数校验与失败清理', async () => {
  const { client, user } = await registerUser('uploader_test', '上传测试员');
  const videoBytes = fs.readFileSync(path.join(ROOT, 'public', 'media', 'videos', 'coffee-morning.mp4'));
  const coverBytes = fs.readFileSync(path.join(ROOT, 'public', 'media', 'covers', 'coffee-morning.jpg'));
  const makeForm = ({ withVideo = true, withCover = true, title = '接口上传测试', ext = '.mp4' } = {}) => {
    const form = new FormData();
    if (withVideo) form.append('video', new Blob([videoBytes], { type: 'video/mp4' }), `sample${ext}`);
    if (withCover) form.append('cover', new Blob([coverBytes], { type: 'image/jpeg' }), 'cover.jpg');
    form.append('title', title);
    form.append('description', '通过接口测试上传的视频');
    form.append('tags', '#接口测试 #夜景 e2e');
    form.append('duration', '8.2');
    form.append('location', '测试城市');
    return form;
  };

  assert.equal((await createClient().request('POST', '/api/videos', { form: makeForm() })).status, 401);
  const noVideo = await client.request('POST', '/api/videos', { form: makeForm({ withVideo: false }) });
  assert.equal(noVideo.status, 400);
  assert.match(noVideo.data.error, /请选择要上传的视频文件/);
  const badExt = await client.request('POST', '/api/videos', { form: makeForm({ ext: '.exe' }) });
  assert.equal(badExt.status, 400);
  assert.match(badExt.data.error, /视频格式/);

  const filesBefore = fs.readdirSync(path.join(uploadRoot, 'videos')).length;
  const noTitle = await client.request('POST', '/api/videos', { form: makeForm({ title: '   ' }) });
  assert.equal(noTitle.status, 400);
  assert.match(noTitle.data.error, /请填写视频标题/);
  assert.equal(fs.readdirSync(path.join(uploadRoot, 'videos')).length, filesBefore, '失败上传会清理已写入的视频文件');

  const created = await client.request('POST', '/api/videos', { form: makeForm() });
  assert.equal(created.status, 201);
  const video = created.data.video;
  assert.equal(video.title, '接口上传测试');
  assert.deepEqual(video.tags, ['接口测试', '夜景', 'e2e']);
  assert.equal(video.author.id, user.id);
  assert.equal(video.duration, 8.2);
  assert.equal(video.musicTitle, '原声 - 上传测试员');
  assert.match(video.videoUrl, /^\/uploads\/videos\/.+\.mp4$/);
  assert.match(video.coverUrl, /^\/uploads\/covers\/.+\.jpg$/);
  assert.equal(video.viewsCount, 0);

  const file = await fetch(`${baseUrl}${video.videoUrl}`);
  assert.equal(file.status, 200);
  assert.equal((await file.arrayBuffer()).byteLength, videoBytes.length);
  const cover = await fetch(`${baseUrl}${video.coverUrl}`);
  assert.equal(cover.status, 200);
  assert.equal(cover.headers.get('x-content-type-options'), 'nosniff');

  const works = await client.get(`/api/users/${user.id}/videos?type=works`);
  assert.equal(works.data.total, 1);
  assert.equal(works.data.items[0].id, video.id);
  const detail = await client.get(`/api/videos/${video.id}`);
  assert.equal(detail.data.video.isLiked, false);
  assert.equal((await fetch(`${baseUrl}/uploads/videos/not-found.mp4`)).status, 404);
});

function installFakeWechat({
  code = 'a'.repeat(48),
  openid = 'mock_openid_camellia_002',
  unionid = 'mock_unionid_camellia_002',
  nickname = '山茶同学',
  avatarColor = '#2f8fb3',
  tokenStatus = 200,
  adUid = 'u_camellia_mock_002',
} = {}) {
  const calls = [];
  const accessToken = 't'.repeat(64);
  wxHandler = async (url, options) => {
    calls.push({ url, options });
    if (tokenStatus !== 200) {
      return jsonResponse({ error: 'temporarily_unavailable', error_description: '模拟微信服务繁忙' }, tokenStatus);
    }
    if (url === 'http://wx.mock.test/oauth/token') {
      const form = new URLSearchParams(String(options.body || ''));
      const valid =
        options.method === 'POST' &&
        String(options.headers?.['Content-Type'] || '').startsWith('application/x-www-form-urlencoded') &&
        form.get('grant_type') === 'authorization_code' &&
        form.get('client_id') === 'yingke-demo-app' &&
        form.get('client_secret') === 'yingke-demo-secret-2026' &&
        form.get('redirect_uri') === WX_REDIRECT_URI &&
        form.get('code') === code;
      if (!valid) return jsonResponse({ error: 'invalid_grant', error_description: '授权码无效' }, 400);
      return jsonResponse({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 7200,
        scope: 'snsapi_login',
        openid,
        ...(unionid ? { unionid } : {}),
      });
    }
    if (url === 'http://wx.mock.test/oauth/userinfo') {
      if (options.method !== 'GET' || options.headers?.Authorization !== `Bearer ${accessToken}`) {
        return jsonResponse({ error: 'invalid_token', error_description: '访问令牌无效' }, 401);
      }
      return jsonResponse({
        openid,
        unionid: unionid || null,
        nickname,
        avatarColor,
        clientId: 'yingke-demo-app',
        scope: 'snsapi_login',
        ...(adUid ? { ad_uid: adUid } : {}),
      });
    }
    throw new Error(`unexpected WX request: ${url}`);
  };
  return calls;
}

test('微信 OAuth 发起授权：浏览器跳转 WX，state 只存哈希并绑定 HttpOnly Cookie 与站内回跳', async () => {
  const client = createClient();
  const res = await client.post('/api/auth/wechat/authorize', { returnTo: '/discover?tab=hot' });
  assert.equal(res.status, 200);
  assert.match(res.data.authorizeUrl, /^http:\/\/wx\.mock\.test\/oauth\/authorize\?/);
  assert.ok(Date.parse(res.data.expiresAt) > Date.now());

  const authorizeUrl = new URL(res.data.authorizeUrl);
  assert.equal(authorizeUrl.origin, 'http://wx.mock.test');
  assert.equal(authorizeUrl.pathname, '/oauth/authorize');
  assert.equal(authorizeUrl.searchParams.get('client_id'), 'yingke-demo-app');
  assert.equal(authorizeUrl.searchParams.get('redirect_uri'), WX_REDIRECT_URI);
  assert.equal(authorizeUrl.searchParams.get('response_type'), 'code');
  assert.equal(authorizeUrl.searchParams.get('scope'), 'snsapi_login');
  const state = authorizeUrl.searchParams.get('state');
  assert.match(state, /^[a-f0-9]{48}$/);
  assert.equal(client.cookieValue(WX_STATE_COOKIE), state);

  const setCookie = res.headers.get('set-cookie') || '';
  assert.match(setCookie, /yingke_wx_state=[a-f0-9]{48}/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\/api\/auth\/wechat/i);

  const row = db
    .prepare('SELECT state_hash, redirect_uri, return_to, used_at FROM oauth_states WHERE state_hash = ?')
    .get(sha256Hex(state));
  assert.equal(row.redirect_uri, WX_REDIRECT_URI);
  assert.equal(row.return_to, '/discover?tab=hot');
  assert.equal(row.used_at, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM oauth_states WHERE state_hash = ?').get(state).n, 0);

  // 开放重定向、绝对 URL、反斜杠等一律回退到首页
  for (const unsafe of ['//evil.example/phish', 'https://evil.example/', '/\\evil.example', 'javascript:alert(1)']) {
    const probe = createClient();
    const begin = await probe.post('/api/auth/wechat/authorize', { returnTo: unsafe });
    const probeState = new URL(begin.data.authorizeUrl).searchParams.get('state');
    const stored = db.prepare('SELECT return_to FROM oauth_states WHERE state_hash = ?').get(sha256Hex(probeState));
    assert.equal(stored.return_to, '/', `unsafe returnTo ${unsafe}`);
  }

  // state 与浏览器 Cookie 不一致：拒绝回调，不建立登录会话
  const forged = await client.get(`/api/auth/wechat/callback?code=${'a'.repeat(48)}&state=${'b'.repeat(48)}`);
  assert.equal(forged.status, 302);
  assert.equal(forged.headers.get('location'), '/?wechat=error&reason=state');
  assert.equal(client.cookieValue('yingke_token'), '');
});

test('微信 OAuth 取消、state 过期与重放：不创建账号，不签发登录 Cookie', async () => {
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const accountsBefore = db.prepare('SELECT COUNT(*) AS n FROM wechat_accounts').get().n;

  const client = createClient();
  const begin = await client.post('/api/auth/wechat/authorize', { returnTo: '/discover?tab=hot' });
  const state = new URL(begin.data.authorizeUrl).searchParams.get('state');
  const cancelled = await client.get(`/api/auth/wechat/callback?error=access_denied&state=${state}`);
  assert.equal(cancelled.status, 302);
  assert.equal(cancelled.headers.get('location'), '/discover?tab=hot&wechat=cancelled');
  assert.equal(client.cookieValue('yingke_token'), '');
  assert.equal(client.cookieValue(WX_STATE_COOKIE), '');
  const used = db.prepare('SELECT used_at FROM oauth_states WHERE state_hash = ?').get(sha256Hex(state));
  assert.ok(used.used_at);

  // 已消费的 state 不能再次换码
  const replay = await client.get(`/api/auth/wechat/callback?code=${'a'.repeat(48)}&state=${state}`);
  assert.equal(replay.status, 302);
  assert.match(replay.headers.get('location'), /wechat=error&reason=state/);
  assert.equal(client.cookieValue('yingke_token'), '');

  const expiredClient = createClient();
  const beginExpired = await expiredClient.post('/api/auth/wechat/authorize', { returnTo: '/' });
  const expiredState = new URL(beginExpired.data.authorizeUrl).searchParams.get('state');
  db.prepare('UPDATE oauth_states SET expires_at = ? WHERE state_hash = ?').run(
    new Date(Date.now() - 1000).toISOString(),
    sha256Hex(expiredState)
  );
  const expired = await expiredClient.get(
    `/api/auth/wechat/callback?code=${'a'.repeat(48)}&state=${expiredState}`
  );
  assert.equal(expired.status, 302);
  assert.equal(expired.headers.get('location'), '/?wechat=error&reason=state');
  assert.equal(expiredClient.cookieValue('yingke_token'), '');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, userCount);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wechat_accounts').get().n, accountsBefore);
});

test('微信 OAuth 完整登录：服务端换码取资料，首次自动建号、再次登录复用同一账号', async () => {
  const usersBefore = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const calls = installFakeWechat();
  const code = 'a'.repeat(48);

  const client = createClient();
  const begin = await client.post('/api/auth/wechat/authorize', { returnTo: '/discover?tab=hot' });
  const state = new URL(begin.data.authorizeUrl).searchParams.get('state');
  assert.equal(client.cookieValue(WX_STATE_COOKIE), state);
  const callback = await client.get(`/api/auth/wechat/callback?code=${code}&state=${state}`);
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get('location'), '/discover?tab=hot&wechat=login&new=1');
  assert.ok(client.cookieValue('yingke_token'));
  assert.equal(client.cookieValue(WX_STATE_COOKIE), '');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'http://wx.mock.test/oauth/token');
  assert.equal(calls[1].url, 'http://wx.mock.test/oauth/userinfo');
  assert.match(String(calls[1].options.headers.Authorization || ''), /^Bearer t{64}$/);

  const me = await client.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.nickname, '山茶同学');
  assert.match(me.data.user.username, /^wx_[a-f0-9]{8}$/);
  assert.match(me.data.user.avatarUrl, /^data:image\/svg\+xml;charset=utf-8,/);
  assert.equal(me.data.user.bio, '通过微信登录加入映刻');
  assert.equal(me.data.user.adUid, 'u_camellia_mock_002');
  assert.equal('password_hash' in me.data.user, false);
  const userId = me.data.user.id;
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, usersBefore + 1);

  const account = db.prepare('SELECT * FROM wechat_accounts WHERE openid = ?').get('mock_openid_camellia_002');
  assert.equal(account.user_id, userId);
  assert.equal(account.unionid, 'mock_unionid_camellia_002');
  assert.equal(account.nickname, '山茶同学');
  assert.equal(account.avatar_color, '#2f8fb3');
  const storedUser = db.prepare('SELECT username, password_hash, ad_uid FROM users WHERE id = ?').get(userId);
  assert.match(storedUser.password_hash, /^scrypt\$/);
  assert.equal(storedUser.ad_uid, 'u_camellia_mock_002');
  assert.equal(storedUser.username, me.data.user.username);

  // 重放同一 state/code 不触发任何微信请求，也不会覆盖现有登录态
  const replay = await client.get(`/api/auth/wechat/callback?code=${code}&state=${state}`);
  assert.equal(replay.status, 302);
  assert.match(replay.headers.get('location'), /wechat=error&reason=state/);
  assert.equal(calls.length, 2);
  assert.ok(client.cookieValue('yingke_token'));
  assert.equal((await client.get('/api/auth/me')).data.user.id, userId);

  // 同一微信身份再次登录：复用账号，不重复建号，不带 new=1
  const returning = createClient();
  const beginAgain = await returning.post('/api/auth/wechat/authorize', { returnTo: '/' });
  const stateAgain = new URL(beginAgain.data.authorizeUrl).searchParams.get('state');
  const callbackAgain = await returning.get(`/api/auth/wechat/callback?code=${code}&state=${stateAgain}`);
  assert.equal(callbackAgain.status, 302);
  const locationAgain = new URL(callbackAgain.headers.get('location'), baseUrl);
  assert.equal(locationAgain.pathname, '/');
  assert.equal(locationAgain.searchParams.get('wechat'), 'login');
  assert.equal(locationAgain.searchParams.get('new'), null);
  assert.equal((await returning.get('/api/auth/me')).data.user.id, userId);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, usersBefore + 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wechat_accounts WHERE user_id = ?').get(userId).n, 1);
});

test('微信 OAuth 上游异常：不创建本地账号与登录会话，回跳错误原因供前端提示', async () => {
  const usersBefore = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const accountsBefore = db.prepare('SELECT COUNT(*) AS n FROM wechat_accounts').get().n;

  installFakeWechat({ tokenStatus: 503 });
  const client = createClient();
  const begin = await client.post('/api/auth/wechat/authorize', { returnTo: '/' });
  const state = new URL(begin.data.authorizeUrl).searchParams.get('state');
  const unavailable = await client.get(`/api/auth/wechat/callback?code=${'a'.repeat(48)}&state=${state}`);
  assert.equal(unavailable.status, 302);
  assert.equal(unavailable.headers.get('location'), '/?wechat=error&reason=unavailable');
  assert.equal(client.cookieValue('yingke_token'), '');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, usersBefore);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wechat_accounts').get().n, accountsBefore);

  installFakeWechat({ code: 'c'.repeat(48) });
  const second = createClient();
  const beginAgain = await second.post('/api/auth/wechat/authorize', { returnTo: '/' });
  const stateAgain = new URL(beginAgain.data.authorizeUrl).searchParams.get('state');
  const badCode = await second.get(`/api/auth/wechat/callback?code=${'b'.repeat(48)}&state=${stateAgain}`);
  assert.equal(badCode.status, 302);
  assert.equal(badCode.headers.get('location'), '/?wechat=error&reason=token');
  assert.equal(second.cookieValue('yingke_token'), '');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, usersBefore);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wechat_accounts').get().n, accountsBefore);
});
