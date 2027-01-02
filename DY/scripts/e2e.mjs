/**
 * 阶段 4/5 全链路浏览器验收：WX 统一身份 + 橙淘行为上报 + 映刻精准广告。
 *
 * 前置：三个站点已启动（WX 8090 / 橙淘 3000 / 映刻 3001）。
 * 运行：在 DY 目录执行 `npm run test:e2e`（需要本机 Microsoft Edge 与已安装的
 * playwright-core）。设置 E2E_SCREENSHOTS=1 时，会把验收截图写入根目录 docs/screenshots。
 *
 * 脚本使用真实浏览器完成两次独立的 OAuth 授权：先在橙淘以一个演示身份查看
 * 复古正红丝绒口红，再在映刻以同一微信账号登录；断言 WX 兴趣档案实时更新、映刻两个
 * 广告位由匿名兜底切换为美妆定向、曝光/点击流水与媒体收益真实入账。
 *
 * 默认富种子（31 个模拟微信账号、6 类历史投放）与单次验收后的脏库都可运行：模拟开放
 * 平台展示前 20 个账号；脚本会从其中选择尚未触发口红广告真实频控的身份，匿名兜底
 * 广告不写死，入账断言使用进入映刻前的快照做增量比较。需要复现文档中的干净增量截图时，
 * 先执行根目录 reset-demo.mjs 再运行本脚本。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const WX = process.env.WX_BASE_URL || 'http://127.0.0.1:8090';
const TB = process.env.TB_BASE_URL || 'http://127.0.0.1:3000';
const DY = process.env.DY_BASE_URL || 'http://127.0.0.1:3001';
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SHOTS = process.env.E2E_SCREENSHOTS === '1';
const SHOT_DIR = path.join(ROOT, 'docs', 'screenshots');
const WX_DB = process.env.WX_DB_PATH || path.join(ROOT, 'WX', 'data', 'wx.db');
const WX_ADMIN_USERNAME = process.env.WX_ADMIN_USERNAME || 'admin';
const WX_ADMIN_PASSWORD = process.env.WX_ADMIN_PASSWORD || 'admin123456';
let buyer = null;

if (SHOTS) fs.mkdirSync(SHOT_DIR, { recursive: true });

const started = Date.now();
let passed = 0;
function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}
async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOT_DIR, name) });
  console.log(`    ↳ 截图 docs/screenshots/${name}`);
}
async function poll(fn, { timeout = 10000, interval = 200, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw lastError || new Error(`等待超时：${label}`);
}

async function wxAdmin(pathname) {
  const login = await fetch(`${WX}/api/ad/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'admin', username: WX_ADMIN_USERNAME, password: WX_ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200, 'WX 管理员登录应成功');
  const cookie = login.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ');
  const response = await fetch(`${WX}${pathname}`, { headers: { Cookie: cookie } });
  assert.equal(response.status, 200, `WX 管理接口 ${pathname} 应返回 200`);
  return response.json();
}

/**
 * 阶段 5 上线了「同一 ad_uid × 同一广告 24h 最多 2 次」的真实频控。一次成功验收会用掉
 * 买家 2 次曝光（每次页面可能同时请求横幅与信息流），并且固定灰度分桶可能把用户划入
 * 对照组（只展示兜底、不参与个性化）。因此脏库复跑时自动换一个前 20 个模拟账号中
 * 灰度处理组、且尚未消耗该广告频控额度的买家：已有美妆画像的种子用户 → 尚无画像的
 * 基础用户（浏览口红后再定向）。
 */
async function chooseBuyer() {
  const [profiles, analytics] = await Promise.all([
    wxAdmin('/api/ad/admin/interests'),
    wxAdmin('/api/ad/admin/analytics'),
  ]);
  const experiment = analytics.experiments?.config || analytics.config || {};
  const holdoutPercent = Number(experiment.holdoutPercent ?? 10);
  const salt = experiment.saltVersion || 'wx-ad-holdout-v1';
  const profileByName = new Map(profiles.profiles.map((item) => [item.nickname, item]));
  const db = new DatabaseSync(WX_DB, { readOnly: true });
  let accounts;
  try {
    accounts = db.prepare('SELECT id, nickname FROM wx_users ORDER BY id ASC LIMIT 20').all();
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const used = db.prepare(`SELECT COUNT(*) AS count FROM ad_requests
      WHERE ad_uid = ? AND ad_id = 2 AND simulated = 0 AND created_at >= ? AND created_at <= ?`);
    const candidates = accounts.map((account, index) => {
      const profile = profileByName.get(account.nickname);
      const exposures = profile?.adUid ? Number(used.get(profile.adUid, since, new Date().toISOString()).count) : 0;
      const digest = profile?.adUid ? createHash('sha256').update(`${salt}:${profile.adUid}:user`).digest('hex') : '';
      const group = digest && parseInt(digest.slice(0, 8), 16) % 100 < holdoutPercent ? 'control' : 'treatment';
      const rank = profile?.topTag === '美妆个护' ? 0 : profile?.topTag == null ? 1 : 99;
      return { label: account.nickname, index, adUid: profile?.adUid || null, topTag: profile?.topTag || null, exposures, group, rank };
    }).filter((item) => item.adUid && item.exposures === 0 && item.rank < 99)
      .filter((item) => item.group === 'treatment')
      .sort((a, b) => a.rank - b.rank || a.index - b.index);
    assert.ok(candidates.length > 0, '模拟开放平台前 20 个账号都应可被选为验收买家；请先执行 reset-demo.mjs 重置演示库');
    return candidates[0];
  } finally {
    db.close();
  }
}

/** 在 WX 模拟开放平台选择指定演示账号、扫码并确认，等待回跳应用。 */
async function oauthLogin(page, appLabel, expectedOrigin) {
  await page.waitForURL((url) => url.origin === WX && url.pathname === '/oauth/authorize', {
    timeout: 15000,
    waitUntil: 'domcontentloaded',
  });
  const authorizeText = await page.locator('body').innerText();
  assert.ok(authorizeText.includes(`「${appLabel}」申请使用你的微信账号登录`), `OAuth 授权页应用应为 ${appLabel}`);
  assert.ok(authorizeText.includes('已扫码') === false);
  const scans = page.getByRole('button', { name: /模拟扫码/ });
  assert.equal(await scans.count(), 20, '模拟微信开放平台应展示富种子账号中的前 20 个');
  await scans.nth(buyer.index).click();
  const confirm = page.getByRole('button', { name: /确认登录/ });
  await confirm.waitFor({ timeout: 5000 });
  await confirm.click();
  await page.waitForURL((url) => url.origin === expectedOrigin, { timeout: 20000, waitUntil: 'load' });
}

console.log('0. 选择本次验收买家（避开 24h 内已使用口红广告频控额度的演示账号）');
buyer = await chooseBuyer();
ok(`本次买家：${buyer.label}（模拟账号序号 ${buyer.index + 1}/20，${buyer.group} 处理组，画像 ${buyer.topTag || '待浏览激活'}，口红广告真实请求 ${buyer.exposures}/2）`);

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: process.env.E2E_HEADED !== '1',
  args: ['--no-sandbox'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.setDefaultTimeout(15000);
const runtimeErrors = [];
let stage = '启动';
page.on('pageerror', (error) => runtimeErrors.push(`[${stage}] pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error' && !/Failed to load resource.*401/.test(message.text())) {
    runtimeErrors.push(`[${stage}] console: ${message.text()}`);
  }
});

try {
  console.log('\n1. 橙淘：同一微信身份浏览美妆商品，实时上报行为');
  stage = 'TB 登录';
  await page.goto(`${TB}/`, { waitUntil: 'networkidle' });
  await page.locator('button').filter({ hasText: '欢迎来到橙淘' }).first().click();
  const tbAuthButton = page.getByRole('button', { name: /使用微信登录/ });
  await tbAuthButton.waitFor();
  await tbAuthButton.click();
  await oauthLogin(page, '橙淘', TB);
  await page.waitForFunction((name) => document.body.innerText.includes(name), buyer.label);
  ok(`橙淘通过 WX OAuth 登录为「${buyer.label}」`);
  await page.waitForTimeout(4200);

  stage = 'TB 浏览商品';
  await page.getByRole('button', { name: /复古正红丝绒口红/ }).first().click();
  await page.waitForFunction(() => document.body.innerText.includes('一抹显色饱满'));
  ok('打开美妆个护商品「复古正红丝绒口红」详情');
  await page.waitForTimeout(1100);
  await shot(page, 'stage5-e2e-tb-beauty-browse.png');

  const profiles = await wxAdmin('/api/ad/admin/interests');
  const buyerProfile = profiles.profiles.find((item) => item.nickname === buyer.label);
  assert.ok(buyerProfile?.adUid, '兴趣档案中应存在该微信用户的匿名 ad_uid');
  const detail = await poll(async () => {
    const result = await wxAdmin(`/api/ad/admin/interests/${buyerProfile.adUid}`);
    const profile = result.profile;
    return profile.summary.topTag === '美妆个护'
      && profile.events.some((event) => event.type === 'view' && event.productId === 8)
      && profile.interests.some((item) => item.tag === '美妆个护')
      ? profile : null;
  }, { timeout: 10000, label: '橙淘浏览行为写入 WX 兴趣档案' });
  ok(`WX 实时兴趣档案：${detail.summary.topTag}（存储分 ${detail.interests[0].score ?? detail.interests[0].storedScore}，事件 ${detail.events.length} 条）`);

  console.log('\n2. 映刻：游客兜底 → 微信登录 → 美妆兴趣精准命中');
  // 富种子已经带有历史请求、点击与消耗；以下以进入映刻之前为基线做严格增量断言。
  const baseline = await wxAdmin('/api/ad/admin/overview');
  const baselineAds = await wxAdmin('/api/ad/admin/ads');
  const lipstickBefore = baselineAds.ads.find((ad) => ad.id === 2);
  assert.ok(lipstickBefore, '种子中应存在美妆口红广告（ID 2）');
  stage = 'DY 游客';
  await page.goto(`${DY}/`, { waitUntil: 'networkidle' });
  const banner = page.locator('.ad-slot-banner');
  const feedAd = page.locator('.ad-slot-feed');
  await banner.waitFor();
  await feedAd.waitFor();
  const guestBanner = (await banner.innerText()).replace(/\s+/g, ' ');
  const guestFeed = (await feedAd.innerText()).replace(/\s+/g, ' ');
  assert.match(guestBanner, /广告/);
  assert.match(guestBanner, /去看看/);
  assert.match(guestFeed, /赞助内容/);
  assert.ok(guestBanner.trim().length > 4 && guestFeed.trim().length > 4, '匿名兜底广告也应有真实标题与落地入口');
  ok('未登录游客：推荐页首页横幅 + 视频内信息流两个广告位均由平台兜底填充并清晰标注广告');
  await page.waitForTimeout(1300);
  await shot(page, 'stage5-e2e-dy-home-guest.png');

  stage = 'DY OAuth';
  await page.getByRole('button', { name: /微信登录/ }).first().click();
  assert.equal(await page.locator('.auth-card input[type="password"]').count(), 0, '微信登录弹窗不应有密码输入框');
  const modalText = await page.locator('.auth-card').innerText();
  assert.match(modalText, /微信授权登录/);
  assert.match(modalText, /不再提供本地密码或演示账号登录/);
  ok('映刻登录弹窗仅为 WX 微信授权入口（无本地密码/注册）');
  await page.waitForTimeout(550);
  await shot(page, 'stage5-e2e-dy-auth-modal.png');
  await page.locator('.auth-wechat-submit').click();
  await oauthLogin(page, '映刻', DY);

  await page.waitForFunction((name) => {
    const body = document.body.innerText;
    const home = document.querySelector('.ad-slot-banner')?.innerText || '';
    const card = document.querySelector('.ad-slot-feed')?.innerText || '';
    return body.includes(name) && home.includes('小鹿美妆生活馆') && card.includes('小鹿美妆生活馆');
  }, buyer.label, { timeout: 15000 });
  const matchedBanner = (await banner.innerText()).replace(/\s+/g, ' ');
  const matchedFeed = (await feedAd.innerText()).replace(/\s+/g, ' ');
  assert.match(matchedBanner, /美妆个护/);
  assert.match(matchedBanner, /一抹复古正红，温柔又有气场/);
  assert.match(matchedBanner, /小鹿美妆生活馆/);
  assert.doesNotMatch(matchedBanner, /阿泽数码铺/);
  assert.match(matchedFeed, /复古正红丝绒口红/);
  assert.match(matchedFeed, /美妆个护/);
  assert.doesNotMatch(matchedFeed, /云感降噪无线蓝牙耳机/);
  ok('同一设备在微信登录后，两个广告位均由匿名兜底切换为同一微信身份的美妆定向口红广告');
  await page.waitForTimeout(4600);
  await shot(page, 'stage5-e2e-dy-home-matched.png');

  console.log('\n3. 验证曝光入账与点击归因（映刻 → WX → 橙淘落地页）');
  stage = 'DY 广告曝光核对';
  const beforeClick = await wxAdmin('/api/ad/admin/overview');
  const newImpressions = beforeClick.events.impressions - baseline.events.impressions;
  const newLedgers = beforeClick.finance.ledgerCount - baseline.finance.ledgerCount;
  assert.ok(newImpressions >= 4, `本次游客兜底 + 登录定向应新增至少 4 次有效曝光，实际 ${newImpressions}`);
  assert.ok(newLedgers >= 4 && beforeClick.finance.grossLi > baseline.finance.grossLi, '本次曝光应新增真实扣费流水');
  assert.ok(beforeClick.finance.platformFeeLi + beforeClick.finance.mediaIncomeLi === beforeClick.finance.grossLi, '平台服务费 + 媒体分成 = 广告主扣费');
  const adsBefore = await wxAdmin('/api/ad/admin/ads');
  const lipstickAd = adsBefore.ads.find((ad) => ad.id === 2);
  assert.ok(lipstickAd.spentLi - lipstickBefore.spentLi >= 44, '定向口红广告本次应新增至少 2 次曝光消耗（2 × ¥0.022）');
  ok(`本次新增 ${newImpressions} 次有效曝光、${newLedgers} 笔流水；WX 累计曝光 ${beforeClick.events.impressions}、流水 ${beforeClick.finance.ledgerCount} 笔`);

  stage = 'DY 广告点击';
  const clickHref = await page.locator('.ad-slot-banner .ad-banner-link').getAttribute('href');
  assert.match(clickHref, /^\/api\/ads\/click\?requestId=/);
  assert.ok(!/secret|signature|X-WX/i.test(clickHref), '浏览器点击链接不应携带会员密钥或签名');
  await Promise.all([
    page.waitForURL((url) => url.origin === TB && url.searchParams.get('product') === '8', { timeout: 20000, waitUntil: 'load' }),
    page.locator('.ad-slot-banner .ad-banner-link').click(),
  ]);
  await page.waitForFunction(() => document.body.innerText.includes('一抹显色饱满'));
  ok('点击映刻横幅广告 → WX 记录点击并 302 → 橙淘对应商品落地页（product=8）');
  await page.waitForTimeout(900);
  await shot(page, 'stage5-e2e-dy-click-landing-tb.png');

  const afterClick = await wxAdmin('/api/ad/admin/overview');
  assert.ok(afterClick.events.clicks > beforeClick.events.clicks, 'WX 点击事件应增加');
  assert.ok(afterClick.finance.grossLi > beforeClick.finance.grossLi, '点击后广告主扣费应增加');
  const recentLedger = await wxAdmin('/api/ad/admin/ledger');
  const newest = recentLedger.ledger[0];
  assert.equal(newest.type, 'click');
  assert.equal(newest.adId, 2);
  assert.equal(newest.memberCode, 'dy');
  assert.equal(newest.slotCode, 'dy_home_banner');
  assert.equal(newest.grossLi, 450);
  assert.equal(newest.grossLi, newest.platformFeeLi + newest.mediaIncomeLi);
  ok(`点击流水 #${newest.id}：广告主主扣费 ${newest.grossLi} 厘 = 平台 ${newest.platformFeeLi} 厘 + 媒体 ${newest.mediaIncomeLi} 厘`);

  console.log('\n4. 发现页原生广告（频控生效）+ 后台兴趣/账本可视化');
  stage = 'DY 发现页';
  await page.goto(`${DY}/discover`, { waitUntil: 'networkidle' });
  const discoverAd = page.locator('.ad-slot-discover');
  await discoverAd.waitFor();
  await page.waitForFunction(() => {
    const text = document.querySelector('.ad-slot-discover')?.innerText || '';
    return text.includes('赞助推荐') && text.includes('去看看');
  }, null, { timeout: 10000 });
  const discoverText = (await discoverAd.innerText()).replace(/\s+/g, ' ');
  assert.match(discoverText, /赞助推荐/);
  assert.match(discoverText, /去看看/);
  // 首页横幅 + 信息流已经用完同一用户的 2 次/24h 口红广告频控额度；同一页面会话的
  // 第三个广告位必须遵守频控，不能为了旧截图断言而绕过上限。它仍应正常填充为其他
  // 可用广告（种子用户按下一高相关兴趣匹配，单纯基础用户则走匿名兜底）。
  assert.doesNotMatch(discoverText, /小鹿美妆生活馆|一抹复古正红/);
  await discoverAd.scrollIntoViewIfNeeded();
  await page.waitForTimeout(2100);
  await shot(page, 'stage5-e2e-dy-discover-frequency-cap.png');
  ok('发现页原生广告卡正常填充并清晰标识；同一口红广告已受 24h/2次频控限制，未重复触达');

  stage = 'WX 管理后台';
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const admin = await adminContext.newPage();
  admin.setDefaultTimeout(15000);
  await admin.goto(`${WX}/ad/login`, { waitUntil: 'networkidle' });
  await admin.getByPlaceholder('请输入管理员账号').fill(WX_ADMIN_USERNAME);
  await admin.getByPlaceholder('请输入登录密码').fill(WX_ADMIN_PASSWORD);
  await admin.getByRole('button', { name: /登录控制台/ }).click();
  await admin.waitForFunction(() => document.body.innerText.includes('平台总览') && document.body.innerText.includes('阶段 4'));
  await admin.getByText('兴趣档案', { exact: true }).first().click();
  await admin.waitForFunction((name) => document.body.innerText.includes('用户档案') && document.body.innerText.includes(name), buyer.label);
  await admin.getByText(buyer.label, { exact: true }).first().click();
  await admin.waitForFunction(() => document.body.innerText.includes('美妆个护') && document.body.innerText.includes('行为事件'));
  await admin.waitForTimeout(700);
  await shot(admin, 'stage5-e2e-wx-admin-interest-live.png');
  ok(`WX 管理后台兴趣档案可见「${buyer.label}」美妆个护标签及浏览行为事件`);
  await admin.getByText('数据与账本', { exact: true }).first().click();
  await admin.waitForFunction(() => document.body.innerText.includes('账本流水') && document.body.innerText.includes('实时入账'));
  await admin.waitForTimeout(800);
  await shot(admin, 'stage5-e2e-wx-admin-ledger-live.png');
  ok('WX 管理后台数据与账本展示来自映刻的真实曝光/点击流水');
  await adminContext.close();

  stage = '最终核对';
  const finalOverview = await wxAdmin('/api/ad/admin/overview');
  const finalAds = await wxAdmin('/api/ad/admin/ads');
  const finalSpent = finalAds.ads.find((ad) => ad.id === 2).spentLi;
  assert.equal(runtimeErrors.length, 0, `页面运行期不应有脚本错误：\n${runtimeErrors.join('\n')}`);
  ok('映刻/橙淘页面运行期 0 个 JavaScript 报错、0 个 console.error');

  console.log('\n全链路验收通过：');
  console.log(`  微信身份：${buyer.label}（橙淘 + 映刻共用同一 WX unionid / ad_uid）`);
  console.log(`  广告请求 ${finalOverview.requests.filled}/${finalOverview.requests.total} 已填充 · 有效曝光 ${finalOverview.events.impressions} · 有效点击 ${finalOverview.events.clicks}`);
  console.log(`  广告主扣费 ¥${(finalOverview.finance.grossLi / 1000).toFixed(3)} = 平台服务费 ¥${(finalOverview.finance.platformFeeLi / 1000).toFixed(3)} + 媒体分成 ¥${(finalOverview.finance.mediaIncomeLi / 1000).toFixed(3)}`);
  console.log(`  口红广告（ID 2）累计消耗 ${finalSpent} 厘 = ¥${(finalSpent / 1000).toFixed(3)}；流水 ${finalOverview.finance.ledgerCount} 笔`);
  console.log(`  通过 ${passed} 项端到端断言，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`);
} catch (error) {
  console.error(`\n✗ E2E 失败于「${stage}」（页面 ${page.url()}）`);
  console.error(error?.stack || error);
  if (runtimeErrors.length) console.error('页面错误：\n' + runtimeErrors.join('\n'));
  if (SHOTS) await page.screenshot({ path: path.join(SHOT_DIR, '_e2e-failure.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
