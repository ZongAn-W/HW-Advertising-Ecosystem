# WX 广告投放平台（含模拟微信开放平台）

WX 是精准广告生态中的**广告平台与统一身份源**：保留并扩展模拟微信开放平台 OAuth 2.0，同时管理电商/媒体会员、广告主与广告位提供者、广告审核、投放匹配、曝光点击计费、四维账本与媒体结算。它独立运行在 `http://127.0.0.1:8090`，只使用自己的 SQLite 数据库 `data/wx.db`，不读取或写入橙淘（`../TB/data/shop.db`）与映刻（`../DY/data/yingke.db`）的数据。

> 当前状态（2026-12-27）：阶段 1–4 全部完成并验证。WX 侧已上线统一身份、会员与兴趣档案、投放商/管理员/广告位提供者三角色控制台、精准投放、防重计费、账本、结算与三方报表；橙淘与映刻已真实接入。并已完成默认富演示种子与三角色经营可视化：6 位投放商、16 条广告覆盖六类商品和六种投放状态，真实生成的近 14 天请求、曝光、点击、扣费与结算沉淀，以及无外部图表库的原生 SVG / CSS / `<progress>` 图表，兼容现有 CSP。总览见[根 README](../README.md)，设计与进度见[实施计划](../docs/精准广告投放系统实施计划.md)。

## 快速开始

Node.js ≥ 22.5，零第三方运行时依赖（内置 `http`、`node:sqlite`、`node:crypto`）。

```powershell
# 在 WX 目录执行
npm start        # http://127.0.0.1:8090
npm run dev      # node --watch 自动重启
npm test         # 37 项自动化测试（临时数据库，不污染实库）
```

- 广告平台控制台：<http://127.0.0.1:8090/ad/login>
- 模拟微信开放平台说明：<http://127.0.0.1:8090/>
- 首次启动创建 `data/wx.db` 并写入幂等种子；重复启动不覆盖控制台已改的会员启禁用状态。先启动 WX，再启动 TB（3000）与 DY（3001）。

### 演示账号

管理员使用本地密码；投放商、媒体运营与普通消费者都是 WX 自己的模拟微信用户，控制台选账号即可进入，无需密码。

| 身份 | 凭据 / 账号 | 角色与归属 |
| --- | --- | --- |
| 系统管理员 | `admin / admin123456`（仅本地演示） | `/ad/admin`；密码随机盐 scrypt 哈希；可用 `ADMIN_USERNAME/ADMIN_PASSWORD` 指定首次种子 |
| 阿泽 | 演示微信用户 | 广告投放商，绑定橙淘「阿泽数码铺」(merchantId=1)，`/ad/advertiser` |
| 小鹿 | 演示微信用户 | 广告投放商，绑定「小鹿美妆生活馆」(merchantId=2) |
| 南南 | 演示微信用户 | 广告投放商，绑定「南南好物铺」(merchantId=3) |
| 步履 | 富演示账号 | 广告投放商，经营服饰鞋包（3 条广告，主投「慵懒风加绒连帽卫衣」等） |
| 栖木 | 富演示账号 | 广告投放商，经营家居生活（2 条广告，主投「奶油风暖光床头台灯」等） |
| 山野 | 富演示账号 | 广告投放商，经营运动户外（2 条广告，主投「轻享防滑瑜伽垫」等） |
| 映刻运营 | 演示微信用户 | 广告位提供者，属于媒体会员 `dy`，`/ad/publisher` |
| 橙小友 / 山茶同学 | 基础演示微信用户 | 普通消费者，无控制台角色；可经 TB、DY 的 OAuth 授权登录，选其登录控制台返回 `403 no_console_role` |
| 白桃汽水 / 青柠 / 松果 / 晚风 / 星河漫步 / 栗子同学 | 富演示消费者 | 分别偏美妆、食品、家居、运动、数码、服饰；有真实生成的兴趣与行为历史，用于演示跨品类匹配 |

## 三站独立与通信

```text
TB 橙淘 (3000) ──OAuth / HMAC 行为事件 / 广告主绑定────────▶ WX (8090) ◀──OAuth / HMAC 精准投放、曝光、点击── DY 映刻 (3001)
TB/data/shop.db                                              WX/data/wx.db                                           DY/data/yingke.db
```

- **三个独立项目、进程、数据库**；WX 不读 TB/DY 的库、不共享业务代码。
- 同一模拟微信用户在 WX 有一个稳定 `unionid` 与匿名 `ad_uid`；TB/DY 各自建本地账号，只通过 OAuth 得到资料与 `ad_uid`。`ad_uid = "u_" + HMAC-SHA256(AD_UID_SECRET, "ad_uid:" + unionid)[:24]`，跨站一致、不可直接反推原身份。兴趣与广告投放只认 `ad_uid`。
- 会员 `tb`（电商）、`dy`（媒体）的 `key/secret` 只存在 WX 会员表配置与服务端环境；secret 不经控制台或任何 HTTP 响应返回。
- 本项目经确认只接 **1 个媒体站 DY**（有多个广告位），原始“至少两个媒体网站”是已声明的范围豁免，不伪造第二个媒体站。

## 实现总览

### 阶段 1 · 身份底座、OAuth 与会员

- 保留 `/oauth/authorize`、扫描/确认模拟授权、`/oauth/token`、`/oauth/userinfo` 授权码流程：短期一次性事务/授权码、只存哈希、多客户端隔离、令牌 2 小时；`/oauth/userinfo` 新增 `ad_uid`。基础种子 6 个模拟微信用户，富演示种子再追加 3 个投放商与 6 个消费者，共 15 个。
- 管理员 scrypt 校验；微信用户进入控制台需有启用的业务角色且所属会员启用；随机会话令牌只存 SHA-256，HttpOnly/SameSite=Lax Cookie，默认 480 分钟；退出删除会话与 Cookie。
- 会员验签：机间接口统一 `POST` JSON，四个请求头 `X-WX-Key`、`X-WX-Timestamp`（10–16 位毫秒、±300 秒）、`X-WX-Request-Id`（1–128 位安全字符）、`X-WX-Signature`（64 位 hex）。签名串 5 行：`POST`、不含查询串的路径、原始时间戳、请求号、原始请求体的 SHA-256 小写 hex；HMAC-SHA256。依次校验头格式/时间窗/Key 路径归属/会员启用/会员类型可调用动作/恒定时间比较。错误如 `401 invalid_member_signature`、`401 stale_request_timestamp`、`403 member_key_mismatch`、`403 member_disabled`。
- 管理员会员管理：列表、名称/联系人备注、`active`/`disabled` 启禁用，返回白名单不含 secret。禁用后 TB/DY 签名的后续调用立即被拒。

### 阶段 2 · 行为事件与兴趣档案

- TB 调用 `POST /api/ad/members/tb/events`：`{events:[...]}` 逐条校验、按 `eventId` 幂等入库，非法条目进 `rejected` 不影响同批；`adUid` 必须对应真实 WX 用户。TB 在自己的 Outbox 异步派发，WX 故障不阻塞购物且恢复后补发。
- `POST /api/ad/members/tb/advertisers/bind`：按 `unionId + merchantId + shopName` 幂等绑定投放商；TB 新店/改店名同步并重试。
- 兴趣：有效分 = 存储分 × 0.5^(距今天数 / 7)，存储分上限 1000；权重 `view +1 / search +2 / cart +4 / order +6`，同订单同分类去重。每次事件/手工操作写 `interest_adjust_logs`。
- 管理员兴趣档案 `/api/ad/admin/interests`、`.../:adUid`、`.../:adUid/adjust`（`set|delta`）、`DELETE .../tags/:tag`、`POST .../reset`；控制台可搜索、查看事件与日志、手工校准/重置/移除标签。

### 阶段 3 · 广告供给与审核

- 投放商：工作台、只从 TB 伙伴接口取当前绑定店铺在售商品（字段规范化并校验归属/在售/快照）、新建/编辑草稿、上传素材（PNG/JPG/WebP ≤2MB 校验文件头与随机名存 `uploads/ads`）、提交、暂停/恢复、删除草稿/编辑驳回后重提、查看详情与驳回原因；预算/出价/排期/文案校验。提交后素材锁定；待审/暂停/下架等均不可投放。
- 管理员：按状态/分页查看广告与详情、通过、驳回（原因必填）、下架（原因必填）；审核与快照写 `ad_reviews`。
- 广告位提供者：管理所属会员 `dy` 的广告位，编码唯一创建后不可改，名称/描述/推荐尺寸/启停可改。种子 `dy_home_banner`（首页横幅）、`dy_feed_card`（视频信息流卡片）、`dy_discover_card`（发现页卡片）。

### 阶段 4 · 精准投放、计费、账本、结算与报表

**会员投放接口（已启用，真实实现）**

- `POST /api/ad/members/dy/serve`：调用方媒体会员 `dy`。输入 `slotCode`，可选 `adUid`（登录用户匿名标识，游客不带）与 `context`。校验广告位启用且属于媒体、广告状态 `active`、排期、预算、会员状态等，取用户兴趣快照与候选广告标签匹配；相关性优先，同分或兜底按预估价值（`cpm_li + 10 × cpc_li`）降序、`id` 升序。无兴趣/无可相关候选游客走确定性通用兜底；未填充明确返回 `filled:false`。请求落 `ad_requests` 并签发随机一次性凭证 `requestId`、TTL 默认 120 分钟，响应含创意渲染字段与匹配快照（WX 自己保存；DY 代理会过滤不下发）。
- `POST /api/ad/members/dy/report`：输入 `{requestId,type:"impression"|"click",adUid?}`。校验凭证归属/未过期/对应请求用户、广告仍可投、媒体会员启用、上报时间窗（默认曝光 30 分钟、点击 120 分钟），事件表 `(request_id,type)` 唯一幂等。同一事件重复上报返回 `duplicate:true` 不再扣费。首次有效事件在 `BEGIN IMMEDIATE` 事务内重新检查状态、预算与单次价格：`gross = round(cpm_li/1000)`（曝光）或 `cpc_li`（点击），校验余额足够、原子增加 `spent_li`、写事件与账本；余额不足/失效则 `billable:false` 并给出原因，不写超预算流水。扣费达预算则惰性进入 `exhausted`，不再被投放。点击成功返回广告商品 `redirectUrl`。
- 金额统一整数“厘”，`AD_PLATFORM_FEE_BPS` 默认 1000（10%）；每笔 `platform_fee_li = round(gross_li × bps / 10000)`，`media_income_li = gross_li - fee_li`，恒等 `gross = fee + mediaIncome`；`billing_ledger` 保存来源事件、广告/广告主/媒体/广告位、四维金额、创建时间、`settlement_id`。
- 默认富演示广告：覆盖六类的 16 条计划，其中 6 条 `active`、1 条 `pending`、1 条 `rejected`、3 条 `paused`、3 条 `ended`、2 条 `exhausted`。主投计划包括阿泽无线蓝牙耳机、小鹿复古正红丝绒口红、南南赣南脐橙、步履连帽卫衣、栖木床头台灯、山野瑜伽垫；南南的「打工人续命手冲」为带原因的驳回示例。新建广告默认出价 CPM 20000/CPC 500（可按输入调整）。

**结算**

- 管理员 `POST /api/ad/admin/settlements` 传媒体会员与账期，左闭右开，只归集该会员、已产生、尚未绑定结算单的媒体收入流水；核对有无可结流水并事务绑定 `settlement_id`。生成后待结算，流水锁定归属；再次创建不会重复统计已归属流水。
- 管理员 `POST /api/ad/admin/settlements/:id/settle` 确认核销，状态 `pending → settled` 不可逆；重复确认拒绝。媒体方只读自己结算单与关联流水，不显示其他会员数据。

**三角色报表与财务页面**

| 角色 | 页面/能力 |
| --- | --- |
| 管理员 | 平台总览（消耗、有效曝光/点击、待结/已结媒体收益、请求填充、14 天请求与填充趋势、收入结算构成环图、每日消耗/分成堆叠柱、品类消耗排行、计划状态环图、经营 KPI、审核队列）；广告审核；兴趣档案；数据与账本（按日期、媒体会员、广告主筛选 + 汇总）；结算单（生成账期结算、查看关联流水、确认核销） |
| 广告投放商 | 投放工作台；我的广告/创建广告；投放数据（近 7/30 天、按广告筛选、有效曝光、点击率、消耗、预算使用率、曝光点击趋势、每日消耗趋势、预算健康、计划消耗排行与效果明细）；扣费流水（日期/广告筛选、仅自己广告）；创建广告仍复用阶段 3 流程 |
| 广告位提供者 | 媒体工作台；广告位管理；数据统计（请求与填充趋势、曝光点击、媒体收入、每日收益、媒体收入构成环图、广告位收益/请求贡献排行、广告位表现明细）；收益流水（日期/广告位筛选、结算归属）；只读结算单（待结/已结） |

财务界面与 API 以整数厘运算、以“元”3 位小数展示（避免厘级误差被两位小数隐藏）；筛选、越权隔离、状态与汇总一致性见自动化与浏览器验收。阶段 4 检查中修复了金额三位小数显示的四舍五入、结算区间边界/并发竞态、后台统计与账本筛选联动等问题。数据深化中，新增图表全部取材于真实后端聚合或已授权列表明细，不新增虚构指标；管理员 `GET /api/ad/admin/overview` 的 `insights` 提供近 14 天每日请求/填充/曝光/点击/消耗/平台费/媒体分成序列与同窗口品类排行，计划状态分布和收入构成由总览财务/状态数据派生；投放商与媒体方图表使用既有统计接口返回的每日序列、`topAds`、`slots` 等数据在前端派生排行、贡献占比与构成。图表不使用内联 `style`，在有 `style-src 'self'` 的 CSP 下零违规运行。

## 接口速查

### OAuth 与模拟微信授权（兼容保留）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/`、`/api/health` | 模拟开放平台说明页；健康检查 `{ok:true,service:"wx-mock-oauth",time}` |
| `GET` | `/oauth/authorize` | 授权页，需 `client_id/redirect_uri/response_type=code/scope/state`，仅白名单客户端/回调 |
| `GET` | `/api/oauth/authorize/:txId` | 查询授权事务/二维码轮询状态 |
| `POST` | `/api/oauth/authorize/:txId/scan`、`.../approve`、`.../deny` | 模拟扫码、确认或取消授权，返回 redirectUrl |
| `POST` | `/oauth/token` | 表单授权码换令牌（一次性、绑定客户端与回调） |
| `GET` | `/oauth/userinfo` | Bearer 取资料，包含稳定匿名 `ad_uid`；不公开会员 secret |

### 控制台认证、角色与机间

| 方法 | 路径 | 权限/说明 |
| --- | --- | --- |
| `GET` | `/api/ad/auth/options` | 公开，返回演示微信账号与可选角色说明，不含敏感字段 |
| `POST` | `/api/ad/auth/login` / `logout` | `mode:"admin"`+账密或 `mode:"wechat"`+`wxUserId`；退出删会话与 Cookie |
| `GET` | `/api/ad/auth/me` | 当前会话身份、角色与绑定；未登录 401 |
| `GET` | `/api/ad/admin/members`；`PATCH .../members/:id` | 管理员列表/编辑/启禁用，不含 secret |
| `GET/POST/DELETE` | `/api/ad/admin/interests...` | 管理员查询/调整/删除标签/重置，审计日志见上 |
| `GET` | `/api/ad/admin/overview`、`/api/ad/admin/ledger` | 管理员实时总览、四维账本与筛选 |
| `GET/POST` | `/api/ad/admin/settlements`；`POST .../:id/settle` | 管理员结算列表/生成/核销 |
| `GET/POST` | `/api/ad/advertiser/dashboard`、`products`、`ads`、`uploads`、`stats`、`ledger` | 投放商工作台/选品/广告/素材/统计/扣费；仅当前投放商资源 |
| `GET/POST/PATCH/DELETE` | `/api/ad/advertiser/ads/:id`（及 `submit/pause/resume`、`/:id/stats`） | 投放商广告状态动作与单广告数据 |
| `GET/POST` | `/api/ad/admin/ads`、`.../ads/:id`、`approve/reject/take-down` | 管理员审核/下架 |
| `GET/POST/PATCH` | `/api/ad/publisher/dashboard`、`slots`、`slots/:id`、`stats`、`ledger`、`settlements` | 广告位主工作台/广告位/数据/收益/只读结算 |
| `POST` | `/api/ad/members/tb/events`、`tb/advertisers/bind` | 电商会员行为事件/广告主绑定（阶段 2 已实现） |
| `POST` | `/api/ad/members/dy/serve`、`dy/report` | 媒体会员精准投放/曝光点击上报（阶段 4 已实现） |

未登录受保护接口 `401 unauthorized`，角色不符 `403 forbidden`；广告主只能查改自己的广告/统计，广告位主只属 `dy`，越权均被服务端拒绝。更细的请求/响应字段见 `src/ad/*.js`、平台 tests 与实施计划第 6 节。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` / `HOST` | `8090` / `127.0.0.1` | 监听端口/地址 |
| `DB_PATH` | `<WX>/data/wx.db` | 独立 SQLite 路径 |
| `AD_UID_SECRET` | 内置本地演示值 | 派生匿名 `ad_uid`，部署需更换 |
| `CONSOLE_SESSION_TTL_MIN` | `480` | 控制台会话有效分钟 |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / `admin123456` | 首次初始化管理员；已有库不重置密码 |
| `TB_MEMBER_KEY` / `TB_MEMBER_SECRET` | `tb` / 本地种子 secret | 电商会员签名凭据（secret ≥16 字符） |
| `DY_MEMBER_KEY` / `DY_MEMBER_SECRET` | `dy` / 本地种子 secret | 媒体会员凭据，映刻服务端须一致 |
| `TB_BASE_URL` | `http://127.0.0.1:3000` | WX 代理投放商选品到橙淘伙伴接口 |
| `AD_REQUEST_TTL_MIN` | `120` | 广告请求凭证有效分钟 |
| `AD_IMPRESSION_WINDOW_MIN` | `30` | 有效曝光上报窗口分钟；点击固定限 120 分钟（见 delivery 实现） |
| `AD_PLATFORM_FEE_BPS` | `1000` | 平台服务费基点，1000=10%（0–10000 整数） |
| `DEMO_APP_URL` | `http://127.0.0.1:3000` | 开放平台说明页前往橙淘的链接 |
| `WX_CLIENT_ID/NAME/SECRET/REDIRECT_URIS` | 未设置 | 可选单客户端覆盖；未设使用内置两个 OAuth 客户端 |

默认密钥与密码仅本地课程演示，不可用于真实环境；部署需 HTTPS、独立强随机密钥并替换默认值。

## 数据库设计（`data/wx.db`，SQLite `DatabaseSync`，外键 + WAL）

原 OAuth 表保留：`wx_users`（基础 6 个 + 富演示 9 个，共 15 个种子）、`oauth_clients`、`oauth_transactions`、`oauth_codes`、`oauth_tokens`。平台迁移新增 15 张表：

| 分组 | 表 | 作用 |
| --- | --- | --- |
| 身份角色 | `members`、`platform_admins`、`advertiser_accounts`、`publisher_accounts`、`console_sessions` | 电商/媒体会员 Secret 与启停、管理员 scrypt、投放商↔TB 商家、媒体运营↔dy、会话摘要 |
| 供给 | `ad_slots`、`ads`、`ad_reviews` | 广告位、素材/商品快照/预算出价/排期/状态、审核下架与不可变记录 |
| 行为兴趣 | `behavior_events`、`user_interests`、`interest_adjust_logs` | 事件幂等存档、ad_uid+标签兴趣分、变更原因/前后值审计 |
| 投放计费 | `ad_requests`、`ad_events`、`billing_ledger`、`settlements` | 请求与匹配快照/随机凭证、曝光点击唯一事件/计费原因、可计费四维流水、媒体结算归属与状态 |

种子：2 会员、1 管理员、6 投放商、1 广告位主、15 微信用户、3 启用广告位、16 广告及审核记录。`src/ad/demo-seed.js` 在基础身份/广告位种子后执行富数据阶段：为六位消费者写入带标签与权重的近 14 天行为事件，按不同时段产生请求流量；由真实投放/计费/结算函数写入请求、匹配快照、有效曝光、有效点击、预算扣减、账本与结算；最终广告状态由真实生命周期和预算结果决定。阶段 4 所有投放、事件、账本、结算表均由真实业务使用，无占位页或 501 接口。所有金额列是整数厘；时间 ISO 文本；外键/WAL 开启。

安全要点：OAuth client secret、授权码、access token、控制台 session 均只保存哈希/摘要或用后不落前端；管理员密码 scrypt；会员 HMAC 恒定时间比较；广告商/媒体凭据服务端；控制台 CSP 仅同源资源、无内联脚本；HTML 输出转义；上传限类型/大小/真实文件头；数据库读写参数化、关键状态用事务。

## 目录结构

```text
WX/
├─ server.js                       入口：环境变量、监听、优雅退出
├─ package.json                    脚本与 Node 要求（无第三方运行时依赖）
├─ README.md
├─ src/
│  ├─ app.js                       路由分发、OAuth、控制台 API、安全响应头
│  ├─ db.js                        原 OAuth 数据层、6 用户种子、调用广告建表种子
│  ├─ oauth-page.js               说明页、模拟授权页、错误页
│  ├─ security.js                 随机值、哈希、scrypt、ad_uid、HMAC、恒定时间比较
│  ├─ http-utils.js               JSON/重定向/原始请求体等
│  └─ ad/
│     ├─ config.js                默认密钥/参数/会员配置校验
│     ├─ schema.js                平台表、索引、约束
│     ├─ seed.js                  会员/角色/广告位/广告种子
│     ├─ platform.js              会话认证、角色守卫、会员管理、机间验签、财务路由分发
│     ├─ interests.js             事件接收、幂等、衰减、兴趣查询/调整审计
│     ├─ ads.js                   工作台、选品、广告、素材、审核、广告位
│     ├─ delivery.js              serve/report、匹配、防重、计费、账本、结算、三角色统计与洞察聚合
│     └─ demo-seed.js             近 14 天确定性富演示数据（经真实业务函数生成）
├─ public/
│  ├─ wechat.css / wechat.js      原有模拟授权页
│  ├─ favicon.svg
│  └─ ad/                         控制台 SPA：index.html / ad.css / ad.js
├─ tests/
│  ├─ oauth.test.js               OAuth 回归 7 项
│  ├─ ad-platform.test.js         身份/会员/验签 9 项
│  ├─ ad-interests.test.js        行为与兴趣 4 项
│  ├─ ad-ads.test.js              广告供给/审核/广告位 8 项
│  ├─ ad-delivery.test.js         精准投放/计费/预算/结算/财务 6 项
│  ├─ ad-insights.test.js         统计窗口/趋势/构成/排行口径
│  └─ ad-demo-seed.test.js        富种子规模、状态覆盖、账本与结算一致性
└─ data/wx.db                     运行时数据库（自动生成，忽略提交）
```

## 测试与验证

最近一次全量回归（2026-12-27，Node 22.22.0 / Windows）：直接运行

```powershell
node --test tests/oauth.test.js tests/ad-platform.test.js tests/ad-interests.test.js tests/ad-ads.test.js tests/ad-delivery.test.js tests/ad-insights.test.js tests/ad-demo-seed.test.js
```

结果 **37 项全部通过 / 0 失败**（原 OAuth 7 + 平台 9 + 兴趣 4 + 广告供给 8 + 投放计费结算 6，共 34 项；新增统计洞察与富种子验证 3 项）；`npm test` 已配置同等集合。所有测试用独立临时库，与运行实库隔离。

- `oauth.test.js`：授权全流程、异常、过期、一次性码/令牌哈希、多客户端隔离、6 用户 `ad_uid`。
- `ad-platform.test.js`：表/种子幂等、ad_uid 稳定/密钥隔离、登录选项脱敏、管理员/微信角色登录会话与退出、会员编辑启禁用不泄 secret、HMAC 验签/篡改/过期/路径/类型/禁用、静态资源/头。
- `ad-interests.test.js`：事件校验/幂等/未知用户、权重与半衰期、手工设分/增减/删除/重置/审计、越权与非法输入。
- `ad-ads.test.js`：三角色越权、商品归属/字段/状态校验、素材 MIME/大小/随机名、提交锁定与审核驳回重提、暂停恢复下架、预算耗尽/端期、广告位编码不可改与启停、TB 字段适配。
- `ad-delivery.test.js`：用户兴趣匹配与游客兜底/未填充、角色与非法参数、广告状态/排期候选过滤、请求凭证过期/归属、曝光点击窗口与重复幂等、CPM 四舍五入与 CPC 拆分、预算耗尽/不足不超支、暂停/下架/会员禁用等上报失效、按日/角色统计与越权、结算左闭右开/未归属流水/防重复创建与核销不可逆等。
- `ad-insights.test.js`（1 项）：锁定总览 `insights` 的 14 日连续日期序列，逐日汇总请求/填充并与 `ad_requests`、逐日曝光/点击/扣费/平台费/媒体分成并与 `billing_ledger` 对账；校验六品类同窗口聚合、降序及品类合计等于日合计，同时核对总览平台费 + 已核销 + 尚未结算（含待核销结算单）等于广告主总扣费，且待核销小于尚未结算总额。
- `ad-demo-seed.test.js`（2 项）：验证富种子 15 用户/6 投放商/16 广告、六个主投类目非兜底命中与六种广告状态、真实业务流水及预算消耗、广告支出等于账本总扣费、两张结算单（一张已核销、一张待核销）与绑定流水一致、未结算流水仍可供下一期结算，并验证再次调用幂等；第二项验证嵌套事务保存点部分回滚与最外层整体回滚。

### 真实浏览器与三站验收

- 阶段 4 收尾时从当时干净种子启动三站，Playwright-core + 本机 Edge 真实走通：山茶同学在 TB 浏览美妆「复古正红丝绒口红」产生兴趣→DY 游客兜底阿泽耳机→WX OAuth 模拟授权→DY 登录后首页横幅+信息流匹配小鹿的复古口红广告→点击 302 到 TB 同款商品详情→发现页原生广告可见曝光→管理员兴趣档案/账本核对，**13 项断言全部通过，0 JS 异常/console.error**。该次增量验收实库：请求7/填充7、有效曝光5、有效点击1、6 笔流水、总扣费 ¥0.566（平台费 ¥0.057、媒体收入 ¥0.509），口红广告累计消耗 ¥0.516。这是历史验收证据，不是当前富种子库的绝对值。完整商品/视频真实素材来源见根 `../docs/素材来源.md`。
- 数据深化后的默认富种子以当前 `data/wx.db` 为准：约 7,946 请求、7,860 填充、6,620 曝光、255 点击、6,875 笔流水，广告主扣费约 ¥264.819 = 平台费 ¥26.508 + 媒体分成 ¥238.311；媒体分成中已核销 ¥145.070、尚未结算 ¥93.241（其中待核销结算单 ¥78.455、尚未归集结算单 ¥14.786）；数据随重置时刻及日界线会略变。真实浏览器已核验三角色桌面整页及 390×844 移动端，无 CSP 违规、无 console.error、无横向溢出。新截图：`stage4-admin-overview.png`、`stage4-admin-overview-full.png`、`stage4-admin-overview-mobile.png`、`stage4-advertiser-stats.png`、`stage4-advertiser-stats-full.png`、`stage4-publisher-stats.png`、`stage4-publisher-stats-full.png`、`stage4-publisher-stats-mobile.png`；原账本、结算、流水与联调截图见同目录 `stage4-*.png`。
- 阶段 1–3 历史真实浏览器验收（身份登录/会员、兴趣调整、商家运营、广告创建上传/驳回重提/通过暂停/下架、广告位 CRUD）回归保持通过；历史截图仍位于根 `docs/screenshots/stage1-*.png`、`stage2-*.png`、`stage3-*.png`。

> 运行中演示实库已重置为默认富演示种子，便于直接在控制台查看完整经营数据；需要重新演示时，先停止 WX 等服务，删除 `data/wx.db*` 后重启即可按当前时间自动重建同结构富种子，或见根 README「重置演示数据」。测试不会自动清空实库。
