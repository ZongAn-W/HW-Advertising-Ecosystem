# 映刻 YINGKE · 短视频媒体站（阶段 5）

一个从零实现的竖屏短视频网站，也是精准广告生态中的**独立媒体会员**：打开即可沉浸式刷视频；微信登录后可点赞、收藏、评论、关注、管理个人主页和上传作品。阶段 4 起，映刻已接入 WX 统一身份与广告平台，只通过 WX 模拟开放平台登录，并在首页横幅、信息流、发现页展示按用户兴趣匹配的赞助广告。种子视频已由真实实拍素材与真实配乐重建（见[素材来源与许可记录](../docs/素材来源.md)），不再是程序绘制的示意动画。

> 当前状态（2026-12-31）：WX-only 登录、`ad_uid` 同步、服务端会员签名代理、三类广告位、懒曝光/点击跳转、降级、生产构建与真实三站联调均已完成；阶段 5 增补登录态就绪门控、同身份短窗请求合并、可见延迟曝光，并验证频控下发现页自动改投下一高相关候选，以及成交归因后的增长数据闭环。项目说明总览见[根 README](../README.md)，平台契约见[实施计划](../docs/精准广告投放系统实施计划.md)。

## 一、独立边界

工作区中 **TB 橙淘**、**WX 广告平台/模拟微信开放平台**、**DY 映刻** 是三个独立项目、独立进程、独立数据库：

- 映刻默认 `http://127.0.0.1:3001`，只读写自己的 `data/yingke.db`（用户、视频、评论、点赞、收藏、关注、微信绑定、OAuth state）。不读取 `wx.db` / `shop.db`，不 import 其它站点业务模块。
- **登录只走网络 OAuth**：浏览器跳转 WX `/oauth/authorize`，授权后回跳 `/api/auth/wechat/callback`；映刻服务端用授权码向 WX 换 token、读取资料（含 `ad_uid`），签发自己的 HttpOnly JWT Cookie。WX 看不到映刻会话。
- **广告只走服务端 HTTP**：浏览器只访问 `/api/ads/*`；映刻后端以媒体会员 `dy` 的 Key/Secret 对请求做 HMAC-SHA256 签名，调用 WX `/api/ad/members/dy/serve` 与 `/report`。原始 `unionid/openid` 不出映刻；发往 WX 的只有匿名平台标识 `ad_uid`（游客不带）与一次性广告请求凭证。会员 Secret 不进入前端。
- 同一微信用户首次登录 TB、DY 时各自建立本地账号，两边点赞/订单/登录态互不相通；只有 WX 提供的稳定 `ad_uid` 和兴趣档案用于广告匹配。

| 当前界面 | 截图 |
| --- | --- |
| 游客首页：展示通用兜底广告 | ![游客首页](../docs/screenshots/stage4-dy-home-guest.png) |
| 微信授权登录弹窗（无密码输入、无演示账号登录） | ![登录弹窗](../docs/screenshots/stage4-dy-auth-modal.png) |
| 山茶同学浏览美妆后，横幅与信息流命中复古口红广告 | ![精准匹配首页](../docs/screenshots/stage4-dy-home-matched.png) |
| 发现页编辑精选首位的原生广告卡 | ![发现页广告](../docs/screenshots/stage4-dy-discover-matched.png) |

## 二、快速开始

要求 Node.js ≥ 22.12（内置 `node:sqlite`）与 npm；真实端到端测试需要本机 Edge 或 Chrome。

```powershell
# 先启动同级 WX（8090）与 TB（3000）；以下在 DY 目录
npm install
npm run build      # 构建 React 前端到 dist/
npm start          # Express 同时提供 API、上传文件与 dist 生产页面
# 访问 http://127.0.0.1:3001
```

开发模式 `npm run dev` 同时启动 API 与 Vite（默认 5173），仅本地调试；当前交付与验收使用构建后的单端口生产模式。首次启动自动创建 `data/yingke.db`：**8 条真实实拍素材的短视频（7 条 Mixkit + 1 条 Pexels，附真实 Mixkit 配乐）、6 位创作者及其点赞/收藏/关注/评论等演示数据**；不再提供可用的本地演示密码账号。所有视频、封面均托管在本站 `public/media/`，运行时不请求外部视频站或字体 CDN。

### 演示账号与登录

- 本地密码/注册入口已全部移除：前端登录弹窗只有「微信授权登录」按钮；`POST /api/auth/register`、`POST /api/auth/login` 统一返回 HTTP 410 `{ error, code: "wechat_login_only" }`。
- 在登录弹窗点击「微信授权登录」→ 跳 WX 模拟授权页 → 选择种子微信账号（如 `橙小友`、`山茶同学`，或商家 `阿泽/小鹿/南南`、`映刻运营`）→「模拟扫码」→ 确认授权。首次自动建立 `wx_xxxxxxxx` 本地账号，之后复用；资料更新、`ad_uid` 同步；取消/state 失效/上游异常不会建号或签发 Cookie。
- **体验精准广告**：用 `山茶同学` 登录 TB，浏览「美妆个护」下「复古正红丝绒口红」等商品，在 WX 产生「美妆个护」兴趣；再到 DY 点微信登录并选同一个 `山茶同学`，首页横幅/信息流应命中「小鹿美妆生活馆」的同款复古口红；点击后 302 到 TB 对应商品详情。`橙小友` 浏览数码可看到阿泽的「云感降噪无线蓝牙耳机」广告；未登录游客只得到通用兜底（根据在投候选价值，不读取任何用户档案）。

## 三、保留的核心功能

1. **沉浸式视频浏览**：竖屏信息流、上下按钮/滚轮/键盘/移动端滑动切换、`?v=视频ID` 同步、播放/暂停、静音提示与声音开关、双击点赞、推荐/关注双流；关注流与互动需登录，未登录自动引导登录。
2. **个人主页与资料**：头像/昵称/简介/统计、作品/喜欢/收藏标签（喜欢与收藏仅本人可见，接口校验）、编辑资料、访问他人主页与关注；退出回到原页面。
3. **互动**：点赞/取消、收藏/取消、关注/取关、评论列表与发表/删除自己的评论或作为视频作者删除评论、复制分享并计数。写接口要求会话 Cookie；计数与明细事务更新。
4. **发现与搜索**：发现页头图、热门话题、推荐创作者、编辑精选按时间/热度推荐；全站搜索标题、描述、标签、作者；话题筛选。**发现页编辑精选中插入 WX 原生广告卡**。
5. **发布作品**：登录后真实 multipart 上传 MP4/WebM/MOV/M4V 与封面，浏览器内预览并读取时长，标题/描述/话题/地点/音乐，落盘并入库；未登录自动弹出登录框。视频 ≤200MB、封面 ≤5MB，失败清理临时文件。
6. **响应式**：桌面侧栏 + 顶栏 + 居中舞台；≤768px 底部导航与自适应舞台；深色映刻主题与统一图标；运行时不依赖外部媒体或字体 CDN。移动端 390×844 首页已用真实素材与真实广告重新检查，无横向溢出、广告不遮挡视频操作区。

## 四、阶段 4：微信身份与精准广告

### 4.1 微信 OAuth-only 与 `ad_uid`

- `server/wechat.js` 封装授权地址构造、服务端换 token 与取 userinfo，读取 `ad_uid`。
- 授权发起 `POST /api/auth/wechat/authorize`：`returnTo` 仅站内相对路径；24 字节随机 `state` 同时写入数据库 `oauth_states`（只存 SHA-256）与 HttpOnly/SameSite=Lax 的短期 Cookie；10 分钟有效、一次性消费。
- 回调 `GET /api/auth/wechat/callback`：校验 Cookie/query state 一致性、未过期、未使用；服务端换取资料；在事务中按 openid/unionid 创建或复用本地用户并保存/更新 `users.ad_uid`；签发 HttpOnly JWT 后 302 回站内页面。取消授权 `wechat=cancelled`；错误只回可读 reason，不返回上游 token/secret。
- 旧 `users` 表的创作者种子仍存在，密码用途停用；不提供任何本地密码登录接口。

### 4.2 服务端会员签名客户端

`server/ad-client.js` 是唯一持有广告会员凭据的地方，导出 `signAdMemberRequest` 与 `createAdMemberClient`：

```text
POST
/api/ad/members/dy/{serve|report}
<毫秒时间戳>
<每次随机请求号 requestId>
<请求原始 JSON 字节的 SHA-256 小写 hex>
```

以上 5 行用 `\n` 连接，以 `dy` 的会员 Secret 计算 HMAC-SHA256，随 `X-WX-Key / X-WX-Timestamp / X-WX-Request-Id / X-WX-Signature` 发送。默认 `AD_MEMBER_BASE_URL=http://127.0.0.1:8090`、`AD_MEMBER_KEY=dy`；默认 Secret 仅本地课程演示。请求 4 秒超时，非 2xx、坏 JSON、超时、连接失败统一映射为 `AdMemberError`，不把上游内部内容传给浏览器。游客只发 `{slotCode}`/`{requestId,type}`，登录用户额外带当前会话的匿名 `adUid`。

### 4.3 广告代理接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/ads/serve?slotCode=...` | 合法编码 `^[a-z][a-z0-9_]{1,63}$`；取当前用户的 `ad_uid` 调 WX serve。成功返回白名单渲染字段 `{filled:true,requestId,slotCode,ad:{title,copy,imageUrl,ctaLabel,sponsorName,category,tags}}`；不返回匹配分、兴趣快照或内部 ID。未填充 `{filled:false,reason}`；WX 不可用/坏响应 `{filled:false,degraded:true,reason}` HTTP 仍 200。非法广告位 400 `invalid_slot`。 |
| `POST` | `/api/ads/impression` | body `{requestId}`，校验随机凭证格式后转发 WX report(`type:"impression"`)，仅返回 `{ok,duplicate,billable,unbillableReason}`；非法凭证 400 `invalid_request_id` 且不调用上游；上游故障返回 `{ok:false,degraded:true,reason}`。 |
| `GET` | `/api/ads/click?requestId=...&returnTo=...` | 转发 WX report(`type:"click"`)，成功只 302 到 WX 返回的 `http(s)` 广告落地地址（商品详情带 `product=ID`）；非法凭证、无有效目标或上游故障回安全站内 `returnTo` 并带 `ads_unavailable=1`，不回显上游错误。 |

`/api/auth/*`、`/api/users/*`、`/api/videos*`、`/api/comments/*`、`/api/discover` 等视频业务 API 保留；`/api/health` 公开。需要登录的互动/上传/资料更新使用自有 JWT 会话。

### 4.4 前端广告组件与布局

`src/components/AdSlot.jsx` 支持横幅/发现卡/信息流卡三种版式：

- 进入页面或登录态变化时请求当前广告位，但先等待 AppContext 的 `authReady`，避免 OAuth 回跳瞬间 Cookie 已登录、React 用户态仍为首帧游客而造成同一访问“先游客请求一次、再登录请求一次”的重复计数。未登录得到兜底/未填充/加载失败/降级，组件不报错、不占位破坏版面，必要时静默隐藏。
- **阶段 5 请求合并**：同一 `slotCode + 身份 + placementKey(如当前视频)` 的并发/800ms 内短窗请求复用同一在途 Promise（`SERVED_CACHE_TTL_MS=800`），避免登录回跳清理查询参数后页面短暂重挂载为同一次展示多占广告请求；不同用户、不同视频或缓存过期仍独立请求。该优化只消除前端重复请求，不伪造或缓存曝光/点击事件。
- 用 `IntersectionObserver` 观察实际可见性，仅当广告进入视口且可见比例≥0.5、持续约650ms 才懒上报一次曝光；离开视口取消未触发计时，重复渲染/隐藏不重复上报，卸载清理观察器；短暂网络波动时在仍停留于广告位的情况下重试一次（2.2s）。上报失败不回滚界面。
- 点击使用 `/api/ads/click?requestId=...&returnTo=当前站内地址` 整页跳转由后端记费并 302；关闭按钮仅本地隐藏该位置，用户可正常继续刷视频。
- **挂载位置**：`FeedPage` 推荐页顶部 `dy_home_banner`（按当前用户加载，不挡声音/切换控件）；`FeedPage` 视频文案下方 `dy_feed_card`，以 `active.id` 为 key 随视频切换重新请求/观察；`DiscoverPage` 编辑精选栅格首位 `dy_discover_card`，图片优先、原生融合。已适配窄屏：移动端 390×844 首页广告不横向溢出、不遮挡视频操作区。

### 4.5 阶段 5 与频控、实验和成交归因的关系

- **频控与替代候选**：DY 目前不向 WX 传请求级 `sessionId`，各次请求由 WX 按 `ad_uid` 用户级计数（默认同一广告每24小时最多2次请求）。一次正常登录首页会加载横幅与信息流两处，两处都命中同一高相关广告；随后切到发现页的第3次请求会被频控排除该广告，平台在剩余候选中重新选择下一相关广告（验收中白桃汽水看到栖木家居床头灯）。DY 的 `discover` 广告位应视为可正常填充的原生广告位，测试与验收不硬编码“第三处必为同一口红”。
- **固定对照与游客**：媒体端无需感知用户实验组；WX 在服务端按稳定哈希分桶，并只在登录流量启用实验。实验控制组只返回通用兜底，界面仍正常展示带“广告”标识的赞助内容并真实计曝光/点击，不向浏览器暴露分组或内部匹配分。游客不参与实验，仍只收通用兜底。当前 DY 不传会话标识，因此实验分桶是用户级稳定，服务端也支持会话维度供后续使用。
- **点击落地与成交归因**：DY 的 `/api/ads/click` 仍只做服务端代理跳转；WX 点击成功后返回带 `wx_click` 的 TB 商品落地地址，DY 不读取、不解析、不保存归因 token，更不参与下单或佣金计算。顾客在橙淘真实下单后由 TB 独立回传成交，DY 的收益仍以 WX 账本中已确认的有效曝光/点击媒体分成为准；管理员在 WX「经营增长分析」查看归因成交与 ROAS，不在 DY 本地造数。
- **前端性能**：真实 UGC 短视频与图片仍由 DY 本地静态服务提供；广告请求只在身份就绪后发起且在同展示短窗复用，不因广告组件或登录回跳阻塞视频播放、互动或降级。

![移动端首页实际检查](docs/screenshots/feed-mobile.png)

> 上图为阶段 4 真实素材与广告接入后的 390×844 移动端首页（雨窗实拍视频 + 真实耳机广告兜底）。阶段 4 桌面验收截图位于仓库根 `docs/screenshots/stage4-*`；旧 `wechat-*` 图片为阶段 2 的历史记录。

## 五、数据库与目录

`data/yingke.db`（WAL、外键、参数化 SQL）；`server/schema.sql` 与 `database.js` 首次启动建表/种子，已有库自动做 `users.ad_uid` 迁移与索引。

| 表 | 作用 / 关键字段 |
| --- | --- |
| `users` | 本地账号：`id, username UNIQUE(忽略大小写), nickname, password_hash, avatar_url, bio, created_at`；阶段 4 新增 `ad_uid`（可空，来自 WX，仅用于广告匿名匹配） |
| `videos` | 视频：作者、标题/描述、JSON 标签、video_url、cover_url、时长、音乐/地点、播放与互动计数、created_at |
| `likes` / `favorites` / `follows` | 复合主键关系；外键级联；关注禁止自己 |
| `comments` | 评论作者/视频/内容/时间 |
| `wechat_accounts` | `openid` 主键、`unionid`、本地 `user_id`、昵称/头像色、登录时间；OAuth 绑定映射 |
| `oauth_states` | `state_hash` 主键(SHA-256)、redirect_uri、return_to、创建/过期/使用时间 |

```text
DY/
├─ src/
│  ├─ App.jsx / main.jsx / api.js / styles.css
│  ├─ context/AppContext.jsx
│  ├─ components/ Shell, AuthModal, AdSlot, VideoCard, CommentsDrawer, EditProfileModal, Avatar, Logo
│  └─ pages/ FeedPage, DiscoverPage, SearchPage, ProfilePage, UploadPage
├─ server/
│  ├─ index.js            服务入口、环境变量、启动日志
│  ├─ app.js              REST API、WX OAuth、广告签名代理、上传与静态托管
│  ├─ ad-client.js        会员 canonical/HMAC 签名与 serve/report 客户端
│  ├─ wechat.js           WX OAuth 客户端（授权地址、换码、取资料）
│  ├─ database.js / schema.sql / seed-data.js
│  ├─ auth.js / validate.js / reset-db.js
│  └─ test/api.test.js（11 项）、test/ads.test.js（9 项）
├─ scripts/
│  ├─ dev.mjs             本地开发同时启动 API 与 Vite
│  └─ e2e.mjs             阶段 5 三站真实浏览器联调/验收（WX→TB→DY→WX→TB下单→WX增长）
├─ public/media/          真实实拍视频、成片封面、头像（音乐已混入成片音轨）
├─ docs/screenshots/      阶段 2 历史截图与移动端成品检查截图
├─ dist/                  npm run build 产物（服务默认托管）
├─ data/yingke.db         运行库（首次启动自动生成，忽略提交）
└─ uploads/               用户上传视频/封面
```

## 六、配置项

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` / `HOST` | `3001` / `127.0.0.1` | DY API 与静态站点监听 |
| `DB_PATH` | `data/yingke.db` | 本地 SQLite |
| `UPLOAD_DIR` / `CLIENT_DIST` | `uploads` / `dist` | 上传根目录、生产前端目录 |
| `JWT_SECRET` | 本地开发默认值 | 映刻会话 JWT 签名密钥；部署必须改为强随机值 |
| `COOKIE_SECURE` | `false` | HTTPS 部署设 true |
| `RESET_DB` | `false` | 启动时重建本地库（仅本地初始化） |
| `WX_BASE_URL` | `http://127.0.0.1:8090` | WX OAuth 服务端基址 |
| `WX_CLIENT_ID` / `WX_CLIENT_SECRET` | `yingke-demo-app` / 本地种子值 | 映刻 OAuth 客户端，Secret 只在服务端 |
| `WX_REDIRECT_URI` | `http://127.0.0.1:3001/api/auth/wechat/callback` | 必须匹配 WX 回调白名单 |
| `AD_MEMBER_BASE_URL` | 未设时取 `WX_BASE_URL` | 广告平台地址（可用独立服务端口） |
| `AD_MEMBER_KEY` / `AD_MEMBER_SECRET` | `dy` / 本地种子值 | 映刻媒体会员凭据；Secret ≥16 字符且只在后端 |
| `AD_REQUEST_TIMEOUT_MS` | `4000` | WX 广告调用超时；超时静默降级 |

默认密钥/密码只供课程演示，不能用于真实部署。

## 七、测试与验证

```powershell
# 在 DY 目录
node --test server/test/api.test.js server/test/ads.test.js   # 20 项，独立临时库
npm test                                                      # 同上，经 npm 脚本
npm run build                                                 # Vite 生产构建
$env:E2E_SCREENSHOTS="1"; node scripts/e2e.mjs                 # 三站均在运行；真实 Edge 联调
```

最近一次结果（2026-12-31，Node 22.22.0 / Windows）：

- **接口/单元测试：20 / 20 通过**。`api.test.js`（11 组）覆盖：健康/种子、所有本地登录入口 410、微信首次建号与匿名 `ad_uid`、资料校验与退出、互动权限与计数、评论增删权限、搜索/话题/发现、真实 multipart 上传与失败清理、OAuth 发起 state 哈希与 Cookie、取消/过期/重放不建号、完整换码登录与复用、上游异常不建会话。`ads.test.js`（9 组）覆盖：canonical 与 HMAC 独立复算/正文路径时间戳变化；仅服务端持有 Secret、原始字节与四签名头匹配、游客不带 adUid；上游停用/非 JSON/超时错误映射；游客代理白名单字段；登录用户只传匿名 adUid；非法/空填充；曝光代理与非法凭证；点击代理 302 与安全回退；WX 不可用/超时全链路降级。
- **三站真实浏览器联调（阶段5）：14 项断言全部通过，约 30 秒，0 页面 JS 异常、0 console.error**。脚本从当前富种子中动态选择未被对照组/频控用尽的登录消费者 `白桃汽水`：游客首页兜底真实耳机；TB 经 WX 授权登录并浏览美妆「复古正红丝绒口红」→ WX `美妆个护` 兴趣来到 27.93/29条行为；DY 微信登录回跳后首页横幅与信息流都精确命中小鹿口红；点击经 WX 计费→DY 302 到 TB 同一口红详情；TB 真实下单生成 `DEMO-TB-00021` 并通过成交 outbox 回传 WX；回到 DY 发现页时口红因 2次/24h 频控被排除，原生广告位自动展示栖木家居床头灯并上报真实曝光；WX 管理端核对兴趣、归因成交、账本与金额恒等。最终富种子+E2E增量快照见根 README，历史阶段4的13项/请求7条记录仅作阶段留档。
- `npm run build` 成功生成本次验收使用的 dist；WX 8090、TB 3000、DY 3001 均以生产模式实测运行。移动端 390×844 由无头浏览器检查首页版式与无横向溢出。
- 注意：`scripts/e2e.mjs` 是**真实运行实例的联调脚本**，会写入三站实库并累积演示数据，不会自动重置或使用临时库；默认每次运行选取新的可用消费者，若候选已被频控/对照组用尽需先按根 README 重置演示数据。设置 `E2E_SCREENSHOTS=1` 时脚本把 `stage5-e2e-*.png` 输出到仓库根 `docs/screenshots`。

### 重置本地库

先停止 DY 服务，再删除 `data/yingke.db*` 或执行 `npm run db:reset`；重启后自动写入种子。重置数据库不会删除 `uploads/` 中用户上传文件；需要完全还原可同时清空 `uploads`（保留 `.gitkeep`）。`npm run build` 产物可保留。

## 八、实现说明与边界

- 反馈与错误：API 失败返回 `{error}`（广告代理网络降级时保留结构化 `{filled:false,degraded:true}`），未预期错误 500；前端登录态用 `/api/auth/me` 恢复；Cookie HttpOnly、SameSite=Lax；JSON 请求体上限 1MB；上传文件名随机、目录静态响应 nosniff。
- 视频上传限于自己作品；封面受控；评论、资料、互动、喜欢/收藏可见性均在服务端校验归属。广告不读取本地昵称/个人资料，不把微信 token 写入 DY 数据库；OAuth access token 只在服务端内存流程使用，本地只保留 OAuth 绑定与 `ad_uid`。
- 本原型不实现真实微信、真实支付、投放竞赛竞价或强制风控；模型是兴趣标签相关性排序 + 价值兜底 + 按曝光/点击定额计费（CPM/1000 与 CPC）。广告降级是为了媒体体验不阻断，不是广告平台故障时仍计费。

### 真实素材与编码

- 8 条种子视频全部是实拍动态素材：7 条来自 Mixkit、1 条来自 Pexels（#31032885 橘猫）；逐条配以 8 首不同的 Mixkit 真实配乐。最终成片 H.264 High / yuv420p / 720×1280 / 30 fps / 8.00 秒 + AAC 128 kbps 立体声 44.1 kHz，统一封装为支持流式播放的 MP4；封面从成片抽取。
- 种子标题、描述、话题、地点、音乐署名、评论按成片真实画面重写，例如 `city-night` 是「雨滴落在车窗」的真实雨窗近景，`coffee-morning` 是手冲咖啡注水，`orange-cat` 是碎花毯上安睡的橘猫，`rainy-bookstore` 是书架前挑书（不再虚构雨景或原创动画）。
- 旧 `generate-demo-media.mjs`、`media/canvas-kit.mjs` 等自动绘制脚本和 `@napi-rs/canvas` / `ffmpeg-static` 开发依赖、`media:generate` 命令已移除，避免重新生成旧动画覆盖真实素材。如替换素材，直接覆盖 `public/media/videos` 与 `public/media/covers` 同名文件并更新 `server/seed-data.js`；来源、作者、许可和逐条处理参数见 [docs/素材来源.md](../docs/素材来源.md)。
