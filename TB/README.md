# 橙淘 CHENGTAO · 独立电商站（阶段 2 主体 + 阶段 5 生态归因完成）

橙淘是精准广告生态中的**独立电商网站**：面向消费者提供商品浏览、搜索、购物车、结算与订单；面向商家提供店铺开通、商品管理、图片上传、店铺订单；同时作为 WX 广告平台的**电商会员**，在用户浏览、搜索、加购、下单时把脱敏后的行为写入本地 Outbox 并异步上报，并在商家开店后自动绑定 WX 广告投放商身份。阶段 5 起，橙淘也承接 WX 广告点击落地与真实订单的成交归因回传，只上报命中广告商家商品的小计，不参与广告匹配或计费。

- 技术栈：零第三方依赖，Node.js 内置 `http`、`node:sqlite`、`node:crypto`，原生 HTML/CSS/JS 前端。
- 独立进程、独立数据库：只打开自己的 `data/shop.db`，绝不读取 `WX/data/wx.db` 或 `DY/data/yingke.db`，不 import 其它站点代码。
- 与 WX 只通过 HTTP 通信：OAuth 登录、会员 HMAC 行为事件、广告主绑定、广告点击落地与成交归因回传。与映刻（DY）没有直接通信。

## 快速开始

要求 Node.js ≥ 22.5.0（已在 Node.js 22.22.0 / Windows 验证）。

先启动 WX，再启动 TB：

```powershell
# 终端 1：WX 广告平台 / 模拟微信开放平台（默认 8090）
cd ..\WX
npm start

# 终端 2：橙淘（默认 3000，与 WX 默认 OAuth 回调一致）
cd ..\TB
npm start
```

- 橙淘当前默认访问地址：<http://127.0.0.1:3000>
- WX 广告平台：<http://127.0.0.1:8090>，控制台入口 `/ad/login`
- 健康检查：`GET /api/health`

> WX 的 OAuth 客户端 `chengtao-demo-app` 回调白名单包含 `127.0.0.1/localhost` 的 `3000` 与 `8080` 端口；如果换用其他端口，需要同步设置 `WX_REDIRECT_URI` 并在 WX 登记回调地址。

### 演示账号

橙淘已**完全移除本地账号密码注册/登录**，唯一登录方式是 WX 模拟微信 OAuth。首次登录自动创建本地用户并保存 `ad_uid`，不需要预先注册。

| WX 微信用户 | 身份 | 说明 |
| --- | --- | --- |
| 橙小友 / 山茶同学 | 普通消费者 | 可体验浏览、搜索、加购、下单、申请开店 |
| 阿泽 | 种子商家 + 投放商 | 阿泽数码铺（merchantId=1），5 件商品 |
| 小鹿 | 种子商家 + 投放商 | 小鹿美妆生活馆（merchantId=2），6 件商品 |
| 南南 | 种子商家 + 投放商 | 南南好物铺（merchantId=3），5 件商品 |
| 映刻运营 | 媒体广告位提供者 | 可在 WX 控制台进入媒体工作台 |

其他 WX 用户也可以直接在橙淘登录后进入「商家中心」填写店名与简介开通新店铺（测试中如「山茶同学」可新开店铺并自动绑定为投放商）。

## 功能一览（阶段 2 主体，当前随生态持续运行）

### 消费者侧

- **微信登录**：顶部/登录弹窗只有「微信登录」，服务端生成一次性 `state`，整页跳转 WX 授权页，授权后回调换 token 与 userinfo；本地创建或复用微信用户，保存 `ad_uid` 与本地会话。
- **商品首页**：顶部搜索、分类导航、活动 Banner、分类卡片、商品卡片；仅展示 `status='on'` 的在售商品；暖色橙白响应式设计。
- **搜索与筛选**：关键词（标题/副标题/关键词/分类名）、分类、价格区间、排序（综合/销量/价格升/价格降/好评）、分页。
- **商品详情**：库存、销量、评分、划线价、描述、数量步进、加入购物车、立即购买；未登录操作会先要求微信登录并在登录后恢复待处理动作。
- **购物车**：选中/全选、数量修改、删除、按用户隔离、实时小计/运费/合计（满 ¥99 包邮，否则 ¥8）；库存与单品上限 99 校验。
- **结算下单**：校验收货人、11 位手机号、详细地址；金额全部由服务端按数据库价格计算；`BEGIN IMMEDIATE` 事务内校验库存、扣库存、累加销量、写订单/订单明细快照、清空已结算购物车；失败整体回滚。
- **我的订单**：按用户展示订单号、状态（待发货）、时间、收货信息、商品明细与合计。
- **实时行为上报**：登录用户的商品浏览（`view`）、带关键词搜索（`search`）、加购成功（`cart`）、下单成功（`order`，按订单涉及分类去重）写入本地 Outbox，异步推送 WX；不阻塞主流程。
- **广告点击落地与成交归因（阶段 5）**：点击 DY 广告经 WX 计费后跳转到橙淘商品页，若 URL 带合法 `wx_click` 凭证，TB 写 HttpOnly/SameSite=Lax 的短期归因 Cookie，并仅在本地 `ad_click_landings` 记录点击 token、商品与商家；下单时服务端根据落地商品确定应归因的商家，只汇总购物车中**同一商家**的商品金额作为该广告带来的成交额（不是整单跨店合计），并把订单号、点击 token、商家小计、整单实付与明细写入 `ad_conversion_outbox`；真实点击有效性、广告/商家归属、归因窗口与幂等最终仍由 WX 重验。归因上报失败不影响下单，自动按退避重试。

### 商家中心

- **开通店铺**：未开店用户可填写店铺名称与简介申请；店铺与 `wx_unionid` 一一对应；WX 用户已有种子商家时直接进入对应店铺。
- **店铺设置**：查看/编辑店名、简介（名称变更通过 Outbox 同步到 WX 投放商资料）。
- **商品管理**：查看本店商品（含下架）、新增商品、编辑、上架/下架、删除（若已有订单明细引用则禁止删除）；严格按当前用户所属商家隔离，不能查看或修改他人商品。
- **图片上传**：`POST /api/merchant/upload`，支持 `image/jpeg`、`image/png`、`image/webp`、`image/svg+xml`，≤ 2MB；校验文件真实头/格式，随机文件名，拒绝含脚本/外链/实体的危险 SVG；上传文件保存在 `public/images/uploads/`，通过 `/images/uploads/...` 访问。
- **店铺订单**：只显示包含本店商品的订单，金额、数量与收货信息按本店商品明细隔离展示。
- **广告投放商绑定**：开店/编辑店名后写入 `kind='bind'` Outbox 并立即异步调用 WX 会员接口绑定；成功标记 `bound`；失败保留错误信息并按退避重试，商家中心显示绑定状态与「重试绑定」按钮，不阻塞开店或商品管理。
- **广告投放入口**：绑定成功后展示 WX 投放商工作台入口与当前广告主身份说明；广告创建、审核、投放数据与扣费流水已分别在 WX 阶段 3、4 上线。TB 自身不存放广告素材、兴趣或计费数据，也不与 DY 直接通信。

### 与 WX 的会员协议

- 机间请求全部 `POST` JSON，带 `X-WX-Key`、`X-WX-Timestamp`、`X-WX-Request-Id`、`X-WX-Signature`；签名串 5 行：`POST\n路径\n时间戳\n请求号\n原始请求体 SHA-256(hex)`，HMAC-SHA256 使用 `WX_AD_SECRET`，浏览器与前端源码中不出现 secret。
- 会员代码 `tb`，默认凭据仅本机演示用，生产需替换环境变量。
- WX 不可用或返回错误时，消费主流程继续，Outbox 记录失败与重试时间；服务重启后继续派发未完成项。

## 目录结构

```text
TB/
├─ server.js                  入口：环境变量、监听、优雅关闭
├─ package.json               脚本与 Node 版本要求（零第三方依赖）
├─ README.md
├─ src/
│  ├─ app.js                  路由、OAuth 客户端、商家/商品/订单/购物车业务、静态服务与安全头
│  ├─ db.js                   SQLite 建表、兼容旧库补列、种子初始化
│  ├─ seed-data.js            6 分类、16 件商品原始种子
│  ├─ security.js             token/hash、HMAC 签名工具
│  └─ ad-outbox.js            行为事件/绑定/成交回传 Outbox 的入队、签名派发、退避重试器
├─ public/
│  ├─ index.html              单页外壳
│  ├─ styles.css              全站样式与响应式布局
│  ├─ app.js                  原生 SPA：路由、状态、API 调用、OAuth 跳转、商家中心与弹窗
│  ├─ favicon.svg
│  └─ images/                 首页与商品 SVG 插画、uploads/ 用户上传
├─ tests/
│  └─ stage2.test.js          综合自动化测试（node:test，8 个用例）
├─ data/shop.db               默认 SQLite 数据库（首次启动生成，.gitignore）
└─ docs/                      旧版界面参考图（以根目录 docs/screenshots 新截图为交付依据）
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 监听端口；与默认 WX 回调白名单匹配 |
| `HOST` | `127.0.0.1` | 监听地址；局域网访问可改 `0.0.0.0` |
| `DB_PATH` | `data/shop.db` | TB 独立 SQLite 路径 |
| `PUBLIC_BASE_URL` | `http://127.0.0.1:<PORT>` | 对外地址，用于商品直链等；配置后同时放行 Cloudflare 代理注入的 Web Analytics beacon（仅公网模式需要） |
| `COOKIE_SECURE` | 未设置 | 设为 `1` 时会话与 OAuth state Cookie 追加 `Secure` |
| `WX_BASE_URL` | `http://127.0.0.1:8090` | WX 平台地址（OAuth + 会员行为/绑定/成交归因） |
| `WX_CLIENT_ID` | `chengtao-demo-app` | WX 登记的 OAuth 客户端 |
| `WX_CLIENT_SECRET` | `chengtao-demo-secret-2026` | 本地演示 OAuth 客户端密钥 |
| `WX_REDIRECT_URI` | `http://127.0.0.1:<PORT>/api/auth/wechat/callback` | OAuth 回调，必须命中 WX 白名单 |
| `WX_AD_KEY` / `WX_AD_SECRET` | `tb` / 内置本地演示值 | 会员接入凭据，须与 WX 侧一致；secret 仅在服务端使用 |

> 所有默认密钥仅用于本地课程演示，不可用于真实环境。

## 数据库设计（`TB/data/shop.db`）

SQLite `DatabaseSync`，开启外键与 WAL。当前共 13 张表（阶段2的11张 + 阶段5新增点击落地与成交 Outbox）：

| 分组 | 表 | 说明与关键字段 |
| --- | --- | --- |
| 身份 | `users` | 本地 WX 用户；`id`、`wx_unionid UNIQUE`、`wx_openid`、`ad_uid`、`nickname`、头像色、时间等；不再使用本地密码登录 |
| | `wechat_accounts` | 微信 openid/unionid 与本地用户映射、昵称/头像快照 |
| | `oauth_states` / `sessions` | OAuth 一次性 state 摘要与本地会话 Token 摘要（HttpOnly Cookie） |
| 电商 | `categories` | 6 个分类（slug/name/icon/description） |
| | `merchants` | 商家：`id, wx_unionid UNIQUE, shop_name, description, status, bind_status(pending/bound/failed), bind_error, wx_advertiser_id, created_at, updated_at` |
| | `products` | 商品：标题/副标题/描述/分类/价格分/划线价/库存/销量/评分/评价数/徽标/关键词/图片、`merchant_id`、`status('on'/'off')`、`updated_at` |
| | `cart_items` | 用户购物车项：`UNIQUE(user_id, product_id)`、数量 1–99、选中标记 |
| | `orders` / `order_items` | 订单主表与明细快照；明细含 `merchant_id` 支持按商家隔离；金额以整数「分」存储 |
| 会员同步 | `ad_outbox` | 行为与绑定 Outbox：`id, kind('event'/'bind'), dedupe_key UNIQUE, event_id, payload_json, status('pending'/'sent'/'failed'/'dead'), attempts, next_retry_at, last_error, member_code, created_at, updated_at` |
| 成交归因（阶段5） | `ad_click_landings` | 广告点击落地上下文：`click_token, product_id, merchant_id, created_at`；独立于订单，用于识别本店应归因明细 |
| | `ad_conversion_outbox` | 订单成交回传 Outbox：`order_id, order_no, click_token, order_amount_li, order_total_li, items_json, status('pending'/'sent'/'failed'/'dead'), attempts, next_retry_at, last_error, created_at, updated_at`；与行为 outbox 共用派发/退避器，状态和重试互不混淆 |

设计要点：

- 金额统一整数分；订单快照保存下单时标题、图片、成交价，后续改价不影响历史订单。成交归因回传的 `order_amount_li`（本店应归因小计）与 `order_total_li`（整单实付）为整数厘，只统计有效点击所落地商家的商品，不把其他商家商品算进归因成交额。
- 初始种子：3 家商家（绑定状态 `pending`，首次访问/登录触发绑定）、16 件在售商品（归属 1/2/3 号店，数量 5/6/5）；用户、购物车、订单、Outbox 初始为空。
- 新用户首次 WX 登录时创建本地用户并同步 `ad_uid`；具体用户表兼容迁移保留旧列但不提供密码登录入口。
- 下单事务内同时写入行为事件 Outbox，保证订单与上报事件同事务落库；提交后异步派发，失败按退避重试。

## API 说明（全部 `/api/*`，JSON）

除公开接口外，/api/merchant/*、/api/cart*、/api/orders* 均需 WX 登录会话；未登录 401，越权 403/404，业务校验错误返回 4xx 中文提示与错误码。

### 健康、目录与伙伴接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查 `{ ok: true, service: 'chengtao-shop', ... }` |
| `GET` | `/api/categories` | 分类列表与在售商品数量 |
| `GET` | `/api/products` | 在售商品列表；`q`、`category`、`minPrice`、`maxPrice`、`sort`（default/sales/price_asc/price_desc/rating）、`page`、`pageSize`（1–24，默认 8） |
| `GET` | `/api/products/:id` | 商品详情（下架商品不进入公共目录） |
| `GET` | `/api/ad/partner/products?merchantId=` | 供 WX 广告平台选品使用的只读在售商品快照（标题/图/分类/价格/详情直链等），不返回敏感成本策略 |

### 认证与微信 OAuth

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/auth/wechat/authorize` | `{ returnTo? }`；校验 WX 可用，生成一次 `state` 并写 HttpOnly state Cookie，返回 `{ authorizeUrl, expiresAt }` |
| `GET` | `/api/auth/wechat/callback` | 校验/原子消费 state，服务端换 token、取 userinfo（含 `ad_uid`），建号/绑定并签发会话 Cookie，302 回站内；取消/失败带中文提示参数 |
| `GET` | `/api/auth/me` | 未登录 `{ user: null }`；登录返回 `{ user, cartCount? }`，含 `id, adUid, nickname, displayName, loginProvider:'wechat', wechat, merchant }` |
| `POST` | `/api/auth/logout` | 删除当前会话并清 Cookie |

> 旧的 `/api/auth/register`、`/api/auth/login` 等本地密码接口已移除，访问返回 404/不可用。

### 商家中心（需登录且为商家本人）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/merchant/open` | `{ shopName, description? }` 开通店铺，写入 `bind` Outbox，触发异步绑定 |
| `GET` | `/api/merchant/me` | 当前用户店铺信息（未开店返回 `merchant:null` 或约定结构）；进入时可触发失败绑定重试 |
| `PATCH` | `/api/merchant/me` | 修改店名/简介（店名变化同步投放商资料） |
| `POST` | `/api/merchant/bind-advertiser/retry` | 手动重试绑定 WX 投放商 |
| `POST` | `/api/merchant/upload` | 图片上传（multipart/form-data 字段 `image` 或 `file`，由前端使用）；返回 `{ url }` |
| `GET` | `/api/merchant/products` | 本店商品列表（含下架） |
| `POST` | `/api/merchant/products` | 新增商品：`title` 必填 1–80、`categoryId` 存在、`priceCents` 1–99999999、`stock` 0–99999；`subtitle≤120`、`description≤2000`、`badge≤12`、`keywords≤200`、`originalPriceCents`、`image` 可选；`status` 默认 `on` |
| `PUT` / `PATCH` | `/api/merchant/products/:id` | 编辑本店商品，可局部更新；校验同新增；不可操作他店商品 |
| `DELETE` | `/api/merchant/products/:id` | 删除本店商品；已有订单引用时拒绝保护历史 |
| `GET` | `/api/merchant/orders` | 本店订单（只含本店商品行与小计，含收货信息、状态） |

### 购物车与订单（需登录）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/cart` | 当前用户购物车明细与汇总 |
| `POST` | `/api/cart/items` | `{ productId, quantity? }`；仅在售商品可加，累加数量不超库存/上限 |
| `PATCH` | `/api/cart/items/:id` | `{ quantity?, selected? }` |
| `DELETE` | `/api/cart/items/:id` | 移除购物车项 |
| `PATCH` | `/api/cart/select-all` | `{ selected }` 全选/取消全选 |
| `GET` | `/api/orders` | 当前用户订单列表（含明细快照、收货信息、状态） |
| `POST` | `/api/orders` | `{ receiverName, phone, address }` 将已勾选购物车项生成订单；事务内校验库存、扣库存、写订单与 Outbox；库存不足/无选中返回 409/400 |

## 行为事件Outbox 与兴趣联动

1. 服务端在 `view`（打开商品详情）、`search`（带关键词且命中，取结果中最多分类）、`cart`（加购成功）、`order`（下单成功按分类去重，每类一条，含 `orderId`）生成标准事件。
2. 事件以 `kind='event'` 写入 `ad_outbox`，`dedupe_key` 防重复入队；`order` 事件的 `dedupe_key` 包含订单维度防重。
3. 提交后立即异步派发 `POST {WX_BASE_URL}/api/ad/members/tb/events`，请求体 `{ events: [...] }`，带 HMAC 头；成功标记 `sent`；
4. 失败保留 `pending/failed` 与 `attempts`、`next_retry_at`、`last_error`，按退避（初始 1s、5s、30s、5m、15m…上限 30 分钟）由定时器重试；进程重启恢复未完成项。达到最大尝试进入 `dead` 不阻塞业务。
5. 绑定消息 `kind='bind'` 发往 `/api/ad/members/tb/advertisers/bind`，`{ unionId, merchantId, shopName }`；成功更新商家 `bind_status='bound'`；重试幂等。

WX 端收到事件后幂等存档并计算兴趣分（7 天半衰期、view+1 / search+2 / cart+4 / order+6），供 WX 管理端「兴趣档案」查看与校准，并用于阶段 4/5 的精准广告匹配与增长分析。商品详情页同时也是 WX 广告点击后的授权落地页，不向媒体暴露用户原始 unionid。

### 阶段 5 成交归因 Outbox

1. 广告点击落地带 `wx_click` 时，仅接受符合 token 格式的凭证并写 `ad_click_landings`；`ad_attribution` 依赖服务端点击落地记录，不信任客户端传来的金额或商家 ID。
2. 下单事务内按落地商品所属商家筛出应归因明细，写入 `ad_conversion_outbox`；同一订单只有一条归因回传，事务整体回滚时不留下孤立消息。
3. 异步派发 `POST /api/ad/members/tb/conversion`，带与行为相同的会员 HMAC 头，内容为订单号、`clickToken`、归因商家小计/整单实付（厘）及商品明细；成功标 `sent`，网络/5xx 按退避重试，4xx（除临时错误）视业务无效不无谓重试。
4. WX 返回重复订单、点击超窗口或广告已失效时，TB 不阻断订单也不伪造归因成功；订单详情可查看归因消息的处理状态。当前归因 Cookie 有效期与 WX 默认归因窗口均为 7 天，最终以 WX 服务端时间/点击校验为准。

## 测试与验证

```powershell
cd TB
npm test
```

- `tests/stage2.test.js`：**8 项全部通过**（Node.js 22.22.0 / Windows，约 7 秒；使用独立临时 SQLite 与临时 WX 服务，不污染 `data/shop.db` 与运行中的实例）：
  1. 公开目录、搜索/筛选/排序/分页、参数校验、商品详情；
  2. WX OAuth：authorize 跳转、state 校验、回调建号、登录会话、购物车延续、多用户隔离、退出、取消授权；
  3. 种子商家绑定、新用户开店自动绑定 WX 投放商、店名同步、Outbox retry 幂等；
  4. 商家商品：新增校验、图片上传安全、编辑/上下架、删除保护、归属隔离、商城在售同步、伙伴接口同步；
  5. 购物车与下单：金额/运费/库存/用户隔离/订单快照、按商家订单隔离、Outbox 与订单同事务事件、发送、下架商品保护；
  6. 前端静态资源与 SPA 回退、未知 API 404；
  7. Outbox 绑定真实 HTTP：新商家开店自动绑定 WX 投放商，重复 retry 幂等不重复请求。
  8. 成交归因：点击落地写受限 HttpOnly Cookie 与落地商品记录；下单事务只汇总命中商家商品，生成独立成交 Outbox，异步签名回传 WX，多商家/重复订单/失败重试与幂等均有覆盖。
- 浏览器端到端（Edge 无头 / Playwright，1440×1000）已走通：首页与搜索、游客浏览、微信 OAuth 授权页、新用户确认自动建号、加购/结算/订单、游客进入商家中心开店并自动绑定、商家新增/编辑/上下架/删除商品、商家订单隔离、退出登录；截图保存在 `../docs/screenshots/stage2-*.png`。
- 阶段 2 收尾时实库曾恢复干净种子；阶段 4 历史联调保留过山茶同学数据。阶段 5 最终验收后当前演示实库保留 `白桃汽水` 的美妆兴趣来源、一次真实广告点击及订单 `DEMO-TB-00021` 的成交归因 outbox（购买复古正红丝绒口红 ×2，本店归因小计 ¥138.000、整单实付 ¥128.000），便于直接核对 Outbox、WX 兴趣、归因成交与广告扣费闭环。运行实例：TB `http://127.0.0.1:3000`，WX `http://127.0.0.1:8090`，DY `http://127.0.0.1:3001`。

### 重置数据

先停止 TB，再删除 `data/shop.db`、`data/shop.db-wal`、`data/shop.db-shm`（以及如需清空上传图片可删除 `public/images/uploads/` 下文件，保留目录），重启后自动重建种子：

```powershell
# 在 TB 目录，确保服务已停止
Remove-Item data\shop.db* -Force -ErrorAction SilentlyContinue
npm start
```

`npm test` 使用临时目录/临时数据库，不需要手动重置实库。

## 当前阶段边界（2026-12-31）

- 本仓库三个子项目的阶段 1–5 已完成并验证：TB 保持纯 WX 登录、商品/商家/订单、行为与成交双 Outbox、广告主绑定；WX 已上线广告审核、精准投放、CPM/CPC 扣费、账本、结算、三方报表、频控/实验/成交归因与经营增长分析；DY 已改 WX-only 登录并接入首页横幅、信息流与发现页广告。
- TB 的职责仍是独立电商、行为与成交信号源：商家在「商家中心」看到 WX 投放商工作台入口（同源 `<http://127.0.0.1:8090/ad/advertiser>` 或从 WX 登录）；具体广告管理/数据/流水/增长分析在 WX 对应角色控制台完成，不在 TB 重复建站。阶段 5 真实验收中，白桃汽水在 TB 浏览美妆→WX 兴趣命中→DY 展示复古口红广告→点击回到 TB 同款商品详情→下单成交→TB 成交 Outbox 回传 WX→WX 经营增长分析体现归因订单与成交额。TB 不读取 WX/DY 数据库，也不自行计算 ROAS 或决定广告归因有效性。
- 数据集已真实化：TB 的 16 件在售商品全部改用 Pexels 真实商品实拍图（4:3 JPEG），商品标题、副标题、卖点、规格按图片可见品类重写，不再使用 SVG 示意插画或图文不符的包装；前端仍保留自绘品牌 / 分类图标与装饰插画。逐图来源、作者、许可与裁切见根 [docs/素材来源.md](../docs/素材来源.md)。
- 范围豁免：按确认的方案 A 仅 DY 一个媒体站（提供三种广告位），不声称已有两个独立媒体站。
- 本项目为课程作业/演示原型，不产生真实支付、配送或真实广告提现；微信为本地模拟 OAuth，不接入真实微信开放平台。各站金额/扣费仅为平台内整数厘账本。
