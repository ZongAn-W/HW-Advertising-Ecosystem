# WX 广告投放平台（含模拟微信开放平台）

WX 是精准广告生态中的**广告平台与统一身份源**：保留并扩展模拟微信开放平台 OAuth 2.0，同时管理电商/媒体会员、广告主与广告位提供者、广告审核、投放匹配、曝光点击计费、四维账本与媒体结算。它独立运行在 `http://127.0.0.1:8090`，只使用自己的 SQLite 数据库 `data/wx.db`，不读取或写入橙淘（`../TB/data/shop.db`）与映刻（`../DY/data/yingke.db`）的数据。

> 当前状态（2026-12-31）：阶段 1–5 全部完成并验证。WX 侧已上线统一身份、会员与兴趣档案、投放商/管理员/广告位提供者三角色控制台、精准投放、防重计费、账本、结算与三方报表；橙淘与映刻已真实接入。并已完成默认富演示种子与三角色经营可视化：6 位投放商、16 条广告覆盖六类商品和六种投放状态，真实生成的近 14 天请求、曝光、点击、扣费与结算沉淀，以及无外部图表库的原生 SVG / CSS / `<progress>` 图表，兼容现有 CSP。阶段 5 增加点击归因、成交回传、频控、固定灰度对照，以及管理员「经营增长分析」增长数据中台。总览见[根 README](../README.md)，设计与进度见[实施计划](../docs/精准广告投放系统实施计划.md)。

## 快速开始

Node.js ≥ 22.5，零第三方运行时依赖（内置 `http`、`node:sqlite`、`node:crypto`）。

```powershell
# 在 WX 目录执行
npm start        # http://127.0.0.1:8090
npm run dev      # node --watch 自动重启
npm test         # 49 项自动化测试（临时数据库，不污染实库）
```

- 广告平台控制台：<http://127.0.0.1:8090/ad/login>
- 模拟微信开放平台说明：<http://127.0.0.1:8090/>
- 首次启动创建 `data/wx.db` 并写入幂等种子；重复启动不覆盖控制台已改的会员启禁用状态。先启动 WX，再启动 TB（3000）与 DY（3001）。

### 演示账号

管理员使用本地密码；投放商与媒体运营都是 WX 自己的模拟微信用户，控制台选账号即可进入，无需密码。普通消费者没有控制台角色，不会出现在控制台登录列表里。

| 身份 | 凭据 / 账号 | 角色与归属 |
| --- | --- | --- |
| 系统管理员 | `admin / admin123456`（仅本地演示；登录页支持「一键登录」） | `/ad/admin`；密码随机盐 scrypt 哈希；可用 `ADMIN_USERNAME/ADMIN_PASSWORD` 指定首次种子 |
| 阿泽 | 演示微信用户 | 广告投放商，绑定橙淘「阿泽数码铺」(merchantId=1)，`/ad/advertiser` |
| 小鹿 | 演示微信用户 | 广告投放商，绑定「小鹿美妆生活馆」(merchantId=2) |
| 南南 | 演示微信用户 | 广告投放商，绑定「南南好物铺」(merchantId=3) |
| 步履 | 富演示账号 | 广告投放商，经营服饰鞋包（3 条广告，主投「慵懒风加绒连帽卫衣」等） |
| 栖木 | 富演示账号 | 广告投放商，经营家居生活（2 条广告，主投「奶油风暖光床头台灯」等） |
| 山野 | 富演示账号 | 广告投放商，经营运动户外（2 条广告，主投「轻享防滑瑜伽垫」等） |
| 映刻运营 | 演示微信用户 | 广告位提供者，属于媒体会员 `dy`，`/ad/publisher` |
| 橙小友 / 山茶同学 | 基础演示微信用户 | 普通消费者，无控制台角色；不在控制台登录列表中显示，仅可经 TB、DY 的 OAuth 授权登录（直接调用控制台登录接口返回 `403 no_console_role`） |
| 白桃汽水 / 青柠 / 松果 / 晚风 / 星河漫步 / 栗子同学 | 富演示消费者 | 分别偏美妆、食品、家居、运动、数码、服饰；有真实生成的兴趣与行为历史，用于演示跨品类匹配，同样不出现在控制台登录列表 |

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

### 阶段 5 · 增长数据中台、归因、频控与固定灰度实验

**增长引擎（全部使用 WX 自己库中的行为、兴趣、请求、事件、账本、转化与实验记录）**

- **频控与去重候选**：`AD_FREQUENCY_CAP` 默认 2、`AD_FREQUENCY_WINDOW_HOURS` 默认 24。媒体 `dy/serve` 可带可选 `sessionId`（8–64 位字母数字 `_-`），同一登录用户在窗口内同广告达到上限后排除；有会话时同会话同广告或同广告主也按策略排除并写 `decision_reason/session_same_ad|session_same_advertiser` 等可解释结果。当前 DY 浏览器前端未传 `sessionId`，线上实际生效用户级频控；会话级已由自动化覆盖。
- **固定灰度实验**：`AD_HOLDOUT_PERCENT` 默认 10（0–100），`AD_HOLDOUT_SALT`/配置盐只存服务端。仅登录流量分桶；`sha256(salt:adUid:sessionId/user)` 稳定分组 `treatment/control`，未登录为 `null` 且不进实验统计。控制组不参与兴趣定向，只能拿通用兜底广告（`decision_reason='control_holdout'`），曝光点击仍真实计费；固定桶保证同一用户在同一上下文稳定落组，前端游客不混入对照。实验结论只作运营观察，小样本“待积累”，不宣称统计显著。
- **点击归因链路**：WX 接受点击后生成随机 `click_token` 并随 `redirectUrl` 落到橙淘。TB 记录受限 HttpOnly SameSite Cookie + 本地落地商品；顾客真实下单时，TB 只把**被点击广告所属商家商品**的应归因金额与明细写 `ad_conversion_outbox`，通过会员 HMAC `POST /api/ad/members/tb/conversion` 异步可靠上报（复用重试/退避/死信，故障不阻断下单）。WX 按 `click_token` 找真实可计费点击，校验广告、商家、归因窗口 `AD_ATTRIBUTION_WINDOW_DAYS`（默认7天）、金额/订单明细及未来时间容差，写入 `conversion_events`（`order_id` 唯一幂等），重复上报返回 `duplicate`。整单实付与归因商家小计分别记录，ROAS 分母为广告消耗、分子为归因成交额，不把其他店铺商品算作本广告带来。
- **实验字段**：`ad_requests.session_id`、`ad_requests.experiment_group`、新增 `decision_reason/decision_detail_json`、`ad_events.click_token`；转化表为 `conversion_events`。`serve` 响应仍只给媒体必要渲染字段；DY 代理过滤内部匹配信息。
- **管理员增长数据中台**：页面 `/ad/admin/analytics`（左侧「经营增长分析」）调用 `GET /api/ad/admin/analytics?range=7d|14d|30d`，仅管理员可用；返回区间 KPI 与五段漏斗、每日收入/成本/流量、品类增长矩阵、广告主价值榜、可排序广告排行、人群资产与主兴趣画像、相似人群候选、留存队列、固定对照实验、流量决策构成、规则化下一步建议。金额统一由后端按元/3位小数格式化展示。
  - **KPI/财务守恒**：`归因成交额` 是本周期转化订单的归因商家小计求和；`归因实付` 是整单实付求和；`消耗` 取账本主扣费；`ROAS = 归因成交额 / 消耗`，`ROI = (归因成交额 - 消耗)/消耗`，`CPA = 消耗 / 归因订单数`，`RPM = 归因成交额×1000/曝光`；无分母时返回合理空值/0，不伪造结果。
  - **漏斗**：请求 → 成功填充（有 ad_id 的请求）→ 有效曝光 → 有效点击 → 归因成交；同时给相对上一步和相对起始的转化率；曝光/点击/成交均为去重后有效口径。
  - **品类与广告主/广告**：按归因周期统计真实消耗、成交、ROAS、CVR；广告排行支持消耗/成交/ROAS 等前端排序；只显示所属商家与广告，不泄漏原始 `unionid`。
  - **人群资产与相似扩展**：读取 WX `user_interests` 的有效分实时快照（7天半衰期后），按最高有效分归主兴趣；统计有画像覆盖、分层人数/REACH、各层消耗/成交/订单/CVR/客单/ROAS 及成员；相似候选以每品类高意向主兴趣用户为种子，对非种子按该品类有效兴趣分占全部有效分算相似度，仅作候选扩展洞察、不自动投放，也不声称机器学习黑盒。
  - **留存队列**：以近 14 个自然日橙淘行为活跃用户（浏览/搜索/加购/下单）为日队列，按第1/3/7个自然日是否再次活跃计算；未到观察日的队列显示“未到期”不参与均值；不是登录留存或订阅留存。
  - **流量决策构成**：由实际请求 `decision_reason/is_fallback/experiment_group` 聚合为兴趣精准匹配、无兴趣兜底、固定灰度对照、无可用广告、频控/会话排除等；被频控排除的候选并不改变其它广告正常填充口径。
  - **下一步行动**：按真实汇总自动挑出最佳人群/品类、低效素材、实验待积累、频控健康等建议；仅参考展示，不自动调预算/出价/暂停广告。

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
| `GET` | `/api/ad/auth/options` | 公开，只返回已绑定投放商/广告位提供者角色的微信账号（用于控制台登录），不含普通消费者与敏感字段 |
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
| `POST` | `/api/ad/members/tb/conversion` | 电商会员成交归因回传：clickToken、orderId、本店应归因金额与明细等（阶段 5） |
| `POST` | `/api/ad/members/dy/serve`、`dy/report` | 媒体会员精准投放/曝光点击上报（阶段 4 已实现） |
| `GET` | `/api/ad/admin/analytics` | 管理员经营增长分析聚合（阶段 5；支持近7/14/30天） |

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
| `PUBLIC_BASE_URL` | 未设置 | 公网访问基址（如 `https://wx.example.com`）：用于给相对广告素材生成 HTTPS 绝对地址，并放行 Cloudflare 代理注入的 Web Analytics；未设置时保持本地 `http://<Host>` 行为 |
| `COOKIE_SECURE` | 未设置 | 设为 `1` 或 `true` 时控制台会话 Cookie 追加 `Secure`；HTTPS 公网部署应开启 |
| `AD_REQUEST_TTL_MIN` | `120` | 广告请求凭证有效分钟 |
| `AD_IMPRESSION_WINDOW_MIN` | `30` | 有效曝光上报窗口分钟；点击固定限 120 分钟（见 delivery 实现） |
| `AD_PLATFORM_FEE_BPS` | `1000` | 平台服务费基点，1000=10%（0–10000 整数） |
| `AD_FREQUENCY_CAP` / `AD_FREQUENCY_WINDOW_HOURS` | `2` / `24` | 用户级同广告频控上限与窗口（阶段5） |
| `AD_HOLDOUT_PERCENT` | `10` | 登录流量固定灰度对照组百分比，0–100；未登录不分桶 |
| `AD_HOLDOUT_SALT` | `wx-ad-holdout-v1` | 稳定分桶盐，部署需设独立随机值 |
| `AD_ATTRIBUTION_WINDOW_DAYS` | `7` | 有效点击后允许归因成交的窗口天数 |
| `DEMO_APP_URL` | `http://127.0.0.1:3000` | 开放平台说明页前往橙淘的链接 |
| `WX_CLIENT_ID/NAME/SECRET/REDIRECT_URIS` | 未设置 | 可选单客户端覆盖；未设使用内置两个 OAuth 客户端 |
| `WX_TB_CLIENT_SECRET` / `WX_DY_CLIENT_SECRET` | 内置本地演示值 | 分别覆盖橙淘 / 映刻 OAuth 客户端密钥（TB、DY 的 `WX_CLIENT_SECRET` 须与对应值一致） |
| `WX_TB_REDIRECT_URIS` / `WX_DY_REDIRECT_URIS` | 空 | 逗号分隔的额外 OAuth 回调白名单，追加到对应内置客户端；公网需登记 `https://<tb或dy公网域名>/api/auth/wechat/callback` |

默认密钥与密码仅本地课程演示，不可用于真实环境；部署需 HTTPS、独立强随机密钥并替换默认值。

## 数据库设计（`data/wx.db`，SQLite `DatabaseSync`，外键 + WAL）

原 OAuth 表保留：`wx_users`（基础 6 个 + 富演示 9 个，共 15 个种子）、`oauth_clients`、`oauth_transactions`、`oauth_codes`、`oauth_tokens`。平台迁移新增 16 张业务表（含阶段5 `conversion_events`）：

| 分组 | 表 | 作用 |
| --- | --- | --- |
| 身份角色 | `members`、`platform_admins`、`advertiser_accounts`、`publisher_accounts`、`console_sessions` | 电商/媒体会员 Secret 与启停、管理员 scrypt、投放商↔TB 商家、媒体运营↔dy、会话摘要 |
| 供给 | `ad_slots`、`ads`、`ad_reviews` | 广告位、素材/商品快照/预算出价/排期/状态、审核下架与不可变记录 |
| 行为兴趣 | `behavior_events`、`user_interests`、`interest_adjust_logs` | 事件幂等存档、ad_uid+标签兴趣分、变更原因/前后值审计 |
| 投放计费 | `ad_requests`、`ad_events`、`billing_ledger`、`settlements`、`conversion_events` | 请求与匹配快照/随机凭证/会话与实验桶/决策原因、曝光点击唯一事件/点击token/计费原因、可计费四维流水、媒体结算归属与状态、订单归因成交（订单唯一） |

种子：2 会员、1 管理员、6 投放商、1 广告位主、15 微信用户、3 启用广告位、16 广告及审核记录。`src/ad/demo-seed.js` 在基础身份/广告位种子后执行富数据阶段：为新增消费者写入带标签与权重的近 14 天行为事件，按不同时段产生请求流量；由真实投放/计费/结算函数写入请求、匹配快照、有效曝光、有效点击、预算扣减、账本与结算；最终广告状态由真实生命周期和预算结果决定。阶段 5 在富种子中额外按真实业务函数补写可追溯订单归因成交（`DEMO-TB-*` 来源记录），并生成实验桶、频控/决策轨迹，使经营增长分析默认可观察 KPI、漏斗、六品类、六广告主、人群、留存与灰度对照。所有金额列整数厘；时间 ISO 文本；外键/WAL 开启。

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
│  └─ ad/                         控制台 SPA：index.html / ad.css / ad.js / growth.js / growth.css
├─ tests/
│  ├─ oauth.test.js               OAuth 回归 7 项
│  ├─ ad-platform.test.js         身份/会员/验签 9 项
│  ├─ ad-interests.test.js        行为与兴趣 4 项
│  ├─ ad-ads.test.js              广告供给/审核/广告位 8 项
│  ├─ ad-delivery.test.js         精准投放/计费/预算/结算/财务 6 项
│  ├─ ad-insights.test.js         统计窗口/趋势/构成/排行口径
│  ├─ ad-analytics.test.js        增长数据中台权限、汇总守恒与人群口径
│  ├─ ad-attribution.test.js      点击token、成交归因、窗口、频控、实验分桶
│  └─ ad-demo-seed.test.js        富种子规模、状态覆盖、账本与结算一致性
└─ data/wx.db                     运行时数据库（自动生成，忽略提交）
```

## 测试与验证

最近一次全量回归（2026-12-31，Node 22.22.0 / Windows）：直接运行

```powershell
node --test tests/oauth.test.js tests/ad-platform.test.js tests/ad-interests.test.js tests/ad-ads.test.js tests/ad-delivery.test.js tests/ad-insights.test.js tests/ad-analytics.test.js tests/ad-attribution.test.js tests/ad-demo-seed.test.js
```

结果 **49 项全部通过 / 0 失败**（阶段4累计37项 + 增长分析1项 + 归因/频控/实验6项 + 相关扩展与回归调整；`npm test` 已配置同等集合）。所有测试用独立临时库，与运行实库隔离。

- `oauth.test.js`：授权全流程、异常、过期、一次性码/令牌哈希、多客户端隔离、6 用户 `ad_uid`。
- `ad-platform.test.js`：表/种子幂等、ad_uid 稳定/密钥隔离、登录选项脱敏、管理员/微信角色登录会话与退出、会员编辑启禁用不泄 secret、HMAC 验签/篡改/过期/路径/类型/禁用、静态资源/头。
- `ad-interests.test.js`：事件校验/幂等/未知用户、权重与半衰期、手工设分/增减/删除/重置/审计、越权与非法输入。
- `ad-ads.test.js`：三角色越权、商品归属/字段/状态校验、素材 MIME/大小/随机名、提交锁定与审核驳回重提、暂停恢复下架、预算耗尽/端期、广告位编码不可改与启停、TB 字段适配。
- `ad-delivery.test.js`：用户兴趣匹配与游客兜底/未填充、角色与非法参数、广告状态/排期候选过滤、请求凭证过期/归属、曝光点击窗口与重复幂等、CPM 四舍五入与 CPC 拆分、预算耗尽/不足不超支、暂停/下架/会员禁用等上报失效、按日/角色统计与越权、结算左闭右开/未归属流水/防重复创建与核销不可逆等。
- `ad-insights.test.js`（1 项）：锁定总览 `insights` 的 14 日连续日期序列，逐日汇总请求/填充并与 `ad_requests`、逐日曝光/点击/扣费/平台费/媒体分成并与 `billing_ledger` 对账；校验六品类同窗口聚合、降序及品类合计等于日合计，同时核对总览平台费 + 已核销 + 尚未结算（含待核销结算单）等于广告主总扣费，且待核销小于尚未结算总额。
- `ad-demo-seed.test.js`（2 项）：验证富种子 15 用户/6 投放商/16 广告、六个主投类目非兜底命中与六种广告状态、真实业务流水及预算消耗、广告支出等于账本总扣费、两张结算单（一张已核销、一张待核销）与绑定流水一致、未结算流水仍可供下一期结算，并验证再次调用幂等；第二项验证嵌套事务保存点部分回滚与最外层整体回滚。
- `ad-analytics.test.js`：增长接口仅管理员可读、汇总守恒、人群/相似/留存/实验/建议结构；`ad-attribution.test.js`：点击落地与订单归因全链路幂等、归因超时、用户频控、会话频次排除、A/B 稳定分桶与控制组只兜底不匹配。

### 真实浏览器与三站验收

- 阶段 4 收尾时从当时干净种子启动三站，Playwright-core + 本机 Edge 真实走通：山茶同学在 TB 浏览美妆「复古正红丝绒口红」产生兴趣→DY 游客兜底阿泽耳机→WX OAuth 模拟授权→DY 登录后首页横幅+信息流匹配小鹿的复古口红广告→点击 302 到 TB 同款商品详情→发现页原生广告可见曝光→管理员兴趣档案/账本核对，**13 项断言全部通过，0 JS 异常/console.error**。该次增量验收实库：请求7/填充7、有效曝光5、有效点击1、6 笔流水、总扣费 ¥0.566（平台费 ¥0.057、媒体收入 ¥0.509），口红广告累计消耗 ¥0.516。这是历史验收证据，不是当前富种子库的绝对值。完整商品/视频真实素材来源见根 `../docs/素材来源.md`。
- 数据深化后的默认富种子以当前 `data/wx.db` 为准：约 7,946 请求、7,860 填充、6,620 曝光、255 点击、6,875 笔流水，广告主扣费约 ¥264.819 = 平台费 ¥26.508 + 媒体分成 ¥238.311；媒体分成中已核销 ¥145.070、尚未结算 ¥93.241（其中待核销结算单 ¥78.455、尚未归集结算单 ¥14.786）；数据随重置时刻及日界线会略变。真实浏览器已核验三角色桌面整页及 390×844 移动端，无 CSP 违规、无 console.error、无横向溢出。新截图：`stage4-admin-overview.png`、`stage4-admin-overview-full.png`、`stage4-admin-overview-mobile.png`、`stage4-advertiser-stats.png`、`stage4-advertiser-stats-full.png`、`stage4-publisher-stats.png`、`stage4-publisher-stats-full.png`、`stage4-publisher-stats-mobile.png`；原账本、结算、流水与联调截图见同目录 `stage4-*.png`。
- **阶段 5 真实验收（2026-12-31）**：干净富种子后运行三站真实 Edge E2E，`白桃汽水` 经 TB 浏览美妆口红→WX 兴趣 `美妆个护` 存储分27.93/29条行为→DY游客兜底→OAuth只微信登录→首页横幅+信息流命中口红→点击→TB同商品详情→真实下单生成 `DEMO-TB-00021` 并通过 TB 成交 outbox 回传 WX `conversion_events`；再切发现页时因频控2次/24h排除口红并命中栖木家居灯。**14项断言全过，0页面异常/0 console.error**。最终验收库存量快照：请求7,842/填充7,757、有效曝光6,547、有效点击233、归因成交1笔、流水6,780笔、广告主扣费 ¥253.523 = 平台费 ¥25.426 + 媒体分成 ¥228.097；媒体分成中已绑定结算单 ¥220.313（已核销 ¥146.252 + 待核销 ¥74.061）、尚未归集 ¥7.784。截图/整页/移动端见根 `docs/screenshots/stage5-growth-*.png` 与 `stage5-e2e-*.png`；真实浏览器检查 1440/1024/768/390 四档布局、桌面及移动端主图/漏斗/环图/热力表、无内联样式 CSP 违规、无页面级横向溢出（宽表在自身容器内横滚）。数据随重置时刻和日界线略变，以实时控制台为准。
- 阶段 1–3 历史真实浏览器验收（身份登录/会员、兴趣调整、商家运营、广告创建上传/驳回重提/通过暂停/下架、广告位 CRUD）回归保持通过；历史截图仍位于根 `docs/screenshots/stage1-*.png`、`stage2-*.png`、`stage3-*.png`。

> 运行中演示实库已重置为默认富演示种子，便于直接在控制台查看完整经营数据；需要重新演示时，先停止 WX 等服务，删除 `data/wx.db*` 后重启即可按当前时间自动重建同结构富种子，或见根 README「重置演示数据」。测试不会自动清空实库。
