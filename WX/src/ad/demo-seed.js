'use strict';

/**
 * 阶段 4 演示生态种子：真实走兴趣计算、广告请求、曝光/点击与计费服务，
 * 生成近 14 天的可追溯数据。所有随机数使用固定种子，便于复现与自动化验证。
 *
 * 仅当广告表为空且未显式关闭 demoSeed 时执行；旧阶段测试仍使用精简数据。
 */

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const TEMP_BUDGET_LI = 50_000_000;
const SEED = 20261227;
const { runInTransaction } = require('../db');

function iso(ms) {
  return new Date(ms).toISOString();
}

function insertRow(db, table, row) {
  const columns = Object.keys(row);
  const result = db
    .prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
    .run(...columns.map((column) => row[column]));
  return Number(result.lastInsertRowid);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weightedPick(items, weightOf, rng) {
  const total = items.reduce((sum, item) => sum + Math.max(0, weightOf(item)), 0);
  let roll = rng() * total;
  for (const item of items) {
    roll -= Math.max(0, weightOf(item));
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

/** TB 商品目录快照（与 TB/src/seed-data.js 及真实图片一一对应）。 */
const PRODUCTS = [
  null,
  { id: 1, title: '云感降噪无线蓝牙耳机', subtitle: '象牙白机身 · 拉链收纳盒随行', priceCents: 26900, originalPriceCents: 39900, category: '数码家电', image: 'headphones.jpg' },
  { id: 2, title: '奶油白复古带屏便携音箱', subtitle: '复古格栅造型 · 掌心小巧尺寸', priceCents: 15900, originalPriceCents: 23900, category: '数码家电', image: 'speaker.jpg' },
  { id: 3, title: '奶油风圆帽机械键盘', subtitle: '奶白圆形键帽 · 紧凑桌面布局', priceCents: 18900, originalPriceCents: 25900, category: '数码家电', image: 'keyboard.jpg' },
  { id: 4, title: '慵懒风加绒连帽卫衣', subtitle: '奶白纯色 · 宽松落肩版型', priceCents: 12900, originalPriceCents: 19900, category: '服饰鞋包', image: 'hoodie.jpg' },
  { id: 5, title: '奶油帆布拼皮小托特包', subtitle: '拼皮提手 · 轻巧日常斜挎', priceCents: 7900, originalPriceCents: 12900, category: '服饰鞋包', image: 'tote.jpg' },
  { id: 6, title: '复古撞色厚底高帮鞋', subtitle: '米白鞋面 · 黑色线条勾勒', priceCents: 16900, originalPriceCents: 26900, category: '服饰鞋包', image: 'sneakers.jpg' },
  { id: 7, title: '山茶花柔润洁面乳', subtitle: '氨基酸表活 · 绵密云朵泡沫', priceCents: 5900, originalPriceCents: 8900, category: '美妆个护', image: 'cleanser.jpg' },
  { id: 8, title: '复古正红丝绒口红', subtitle: '正红色调 · 丝绒雾面质地', priceCents: 6900, originalPriceCents: 10900, category: '美妆个护', image: 'lipstick.jpg' },
  { id: 9, title: '雪松琥珀淡香氛喷雾', subtitle: '清冷雪松 × 温暖琥珀 · 50ml', priceCents: 13900, originalPriceCents: 21900, category: '美妆个护', image: 'perfume.jpg' },
  { id: 10, title: '每日坚果果干分享装', subtitle: '酥脆坚果 · 酸甜果干 · 自然好滋味', priceCents: 6990, originalPriceCents: 9900, category: '食品生鲜', image: 'nuts.jpg' },
  { id: 11, title: '云南小粒手冲咖啡粉', subtitle: '中深烘焙 · 坚果可可香 · 250g', priceCents: 4990, originalPriceCents: 7900, category: '食品生鲜', image: 'coffee.jpg' },
  { id: 12, title: '赣南早熟青皮脐橙', subtitle: '5斤装 · 清甜多汁 · 当季现摘', priceCents: 5990, originalPriceCents: 8900, category: '食品生鲜', image: 'orange.jpg' },
  { id: 13, title: '奶油风暖光床头台灯', subtitle: '柔和暖光 · 卧室床头氛围灯', priceCents: 11900, originalPriceCents: 16900, category: '家居生活', image: 'lamp.jpg' },
  { id: 14, title: '复古蓝花陶瓷咖啡杯', subtitle: '手绘蓝花纹 · 温润釉面', priceCents: 4500, originalPriceCents: 6900, category: '家居生活', image: 'mug.jpg' },
  { id: 15, title: '轻享防滑瑜伽垫', subtitle: '卷收便携 · 温和支撑每一次伸展', priceCents: 8900, originalPriceCents: 13900, category: '运动户外', image: 'yoga.jpg' },
  { id: 16, title: '户外随行保温水壶', subtitle: '不锈钢杯身 · 便携随行', priceCents: 6500, originalPriceCents: 9900, category: '运动户外', image: 'bottle.jpg' },
];

/**
 * 六位广告主、十六个计划。window = [开始日偏移, 结束日偏移, 开始小时]；
 * legacy 表示历史上由另一计划接棒（ended / paused / exhausted）。
 */
const CAMPAIGNS = [
  { id: 1, advertiser: 'aze', productId: 1, title: '把世界调成静音，只留下好声音', copy: '云感降噪无线蓝牙耳机，象牙白机身搭配小巧拉链收纳盒。通勤、自习或深夜独处，都能拥有一段沉浸时刻。', ctaLabel: '去看看', tags: ['数码家电', '降噪耳机', '通勤好物'], cpmLi: 25000, cpcLi: 500, ctr: 0.042, budgetFactor: 1.45, window: [-9, 30, 0], role: 'main' },
  { id: 2, advertiser: 'xiaolu', productId: 8, title: '一抹复古正红，温柔又有气场', copy: '复古正红丝绒口红，膏体顺滑易涂，显色饱满不挑皮。薄涂通勤提气色，厚涂赴约更出彩。', ctaLabel: '去看看', tags: ['美妆个护', '口红', '通勤妆容'], cpmLi: 22000, cpcLi: 450, ctr: 0.048, budgetFactor: 1.3, window: [-8, 30, 0], role: 'main' },
  { id: 3, advertiser: 'nannan', productId: 10, title: '每天一袋，把坚果香装进日常', copy: '酥脆坚果搭配酸甜果干，独立小包装随手带。早餐、下午茶或加班间隙，给自己补一份自然好滋味。', ctaLabel: '去看看', tags: ['食品生鲜', '坚果', '休闲零食'], cpmLi: 18000, cpcLi: 380, ctr: 0, window: null, role: 'pending', plannedBudgetLi: 300000 },
  { id: 4, advertiser: 'aze', productId: 3, title: '敲下好心情，从这一抹奶油白开始', copy: '奶油风圆帽机械键盘，圆形键帽搭配紧凑布局，码字、游戏都顺手。给桌面换一件温柔的新装备。', ctaLabel: '去看看', tags: ['数码家电', '机械键盘', '桌搭'], cpmLi: 23000, cpcLi: 420, ctr: 0.03, plannedBudgetLi: 360000, window: [-11, -9, 0], role: 'legacy', final: 'paused' },
  { id: 5, advertiser: 'aze', productId: 2, title: '把复古好声音，装进口袋里', copy: '奶油白复古带屏便携音箱，细腻格栅搭配圆润机身，小巧一手可握。周末宅家，也能被喜欢的歌包围。', ctaLabel: '去看看', tags: ['数码家电', '蓝牙音箱', '复古好物'], cpmLi: 20000, cpcLi: 380, ctr: 0.028, plannedBudgetLi: 180000, window: [-13, -11, 10], role: 'legacy', final: 'ended' },
  { id: 6, advertiser: 'xiaolu', productId: 9, title: '让雪松与琥珀，陪你慢下来', copy: '雪松琥珀淡香氛喷雾，清冷木香包裹温暖琥珀尾调，轻轻一喷，通勤、约会都恰到好处。', ctaLabel: '去看看', tags: ['美妆个护', '香氛', '氛围感'], cpmLi: 24000, cpcLi: 480, ctr: 0.026, plannedBudgetLi: 260000, window: [-11, -8, 0], role: 'legacy', final: 'ended' },
  { id: 7, advertiser: 'xiaolu', productId: 7, title: '洗去一天的疲惫，留住云朵般柔软', copy: '山茶花柔润洁面乳，氨基酸表活，泡沫绵密细腻，洗后清爽不紧绷，让每天的洁面都温柔一点。', ctaLabel: '去看看', tags: ['美妆个护', '洁面乳', '温和清洁'], cpmLi: 20000, cpcLi: 360, ctr: 0.026, window: [-13, -11, 10], role: 'legacy', final: 'exhausted' },
  { id: 8, advertiser: 'nannan', productId: 12, title: '一口清甜爆汁，把秋天装进果篮', copy: '赣南早熟青皮脐橙，5斤装，果皮青绿、果肉饱满，酸甜清爽正适意。产地直发，切开就是满屋橙香。', ctaLabel: '去看看', tags: ['食品生鲜', '当季脐橙', '产地直发'], cpmLi: 21000, cpcLi: 400, ctr: 0.05, budgetFactor: 1.7, window: [-13, 30, 10], role: 'main' },
  { id: 9, advertiser: 'nannan', productId: 11, title: '打工人的续命手冲，只要三分钟', copy: '云南小粒手冲咖啡粉，中深烘焙带来坚果与可可香，热水缓缓注入，办公室里也能拥有手冲仪式感。', ctaLabel: '去看看', tags: ['食品生鲜', '手冲咖啡', '办公室好物'], cpmLi: 19000, cpcLi: 360, ctr: 0, plannedBudgetLi: 240000, window: null, role: 'rejected', rejectReason: '标题使用“续命”等夸大表述，请改为客观描述咖啡风味后重新提交。' },
  { id: 10, advertiser: 'bulu', productId: 4, title: '把秋天的风，裹进一件软乎乎里', copy: '慵懒风加绒连帽卫衣，奶白纯色、宽松落肩版型，单穿或叠搭都松弛有型。降温的日子，也要暖暖地出门。', ctaLabel: '去看看', tags: ['服饰鞋包', '连帽卫衣', '秋冬穿搭'], cpmLi: 26000, cpcLi: 500, ctr: 0.041, budgetFactor: 1.4, window: [-9, 30, 0], role: 'main' },
  { id: 11, advertiser: 'bulu', productId: 6, title: '一双复古高帮，走稳秋天的每一步', copy: '复古撞色厚底高帮鞋，米白鞋面勾勒黑色线条，厚底显高又百搭，陪你轻松走过通勤与周末。', ctaLabel: '去看看', tags: ['服饰鞋包', '高帮鞋', '厚底'], cpmLi: 24000, cpcLi: 460, ctr: 0.034, window: [-13, -11, 10], role: 'legacy', final: 'exhausted' },
  { id: 12, advertiser: 'bulu', productId: 5, title: '装得下日常，也装得下小浪漫', copy: '奶油帆布拼皮小托特包，柔和奶白拼出随性层次，轻巧包身装下随身小物，通勤逛街都百搭。', ctaLabel: '去看看', tags: ['服饰鞋包', '托特包', '通勤包'], cpmLi: 19000, cpcLi: 360, ctr: 0.03, plannedBudgetLi: 240000, window: [-11, -9, 0], role: 'legacy', final: 'ended' },
  { id: 13, advertiser: 'qimu', productId: 13, title: '把夜晚调成暖色，让房间慢慢安静', copy: '奶油风暖光床头台灯，柔和光晕搭配圆润灯身，为卧室添一份安心氛围。睡前读几页书，或只是安静发会儿呆。', ctaLabel: '去看看', tags: ['家居生活', '床头台灯', '氛围好物'], cpmLi: 23000, cpcLi: 430, ctr: 0.038, budgetFactor: 1.55, window: [-10, 30, 0], role: 'main' },
  { id: 14, advertiser: 'qimu', productId: 14, title: '把清晨，盛进一只复古蓝花杯里', copy: '复古蓝花陶瓷咖啡杯，手绘蓝花纹搭配温润釉面，杯型圆润好握，在家慢慢喝一杯咖啡也有仪式感。', ctaLabel: '去看看', tags: ['家居生活', '陶瓷杯', '咖啡杯'], cpmLi: 19000, cpcLi: 340, ctr: 0.027, plannedBudgetLi: 180000, window: [-13, -10, 10], role: 'legacy', final: 'paused' },
  { id: 15, advertiser: 'shanye', productId: 15, title: '铺开一张垫子，把生活调成舒展模式', copy: '轻享防滑瑜伽垫，卷收便携、回弹柔软，为每一次拉伸提供温和支撑。下班后留二十分钟，好好感受呼吸。', ctaLabel: '去看看', tags: ['运动户外', '瑜伽垫', '居家运动'], cpmLi: 22000, cpcLi: 420, ctr: 0.036, budgetFactor: 1.32, window: [-9, 30, 0], role: 'main' },
  { id: 16, advertiser: 'shanye', productId: 16, title: '走到更远的风景，也带着一口热茶', copy: '户外随行保温水壶，不锈钢杯身搭配便携提手，登山、骑行都能随身带。让温热的水，陪你走完全程。', ctaLabel: '去看看', tags: ['运动户外', '保温壶', '户外装备'], cpmLi: 21000, cpcLi: 380, ctr: 0.026, plannedBudgetLi: 160000, window: [-13, -9, 10], role: 'legacy', final: 'paused' },
];

/**
 * 25 位社区消费者：六大品类各有 3~5 位主兴趣用户，并保留合理的次兴趣。
 * 白桃汽水等早期 6 位走骨干流量，其余用户补充长尾；橙小友、山茶同学保持空档案，供演示与 E2E 从零产生行为。
 */
const PERSONAS = [
  { unionid: 'mock_unionid_baitao_010', name: '白桃汽水', weights: { 数码家电: 0.03, 美妆个护: 0.72, 服饰鞋包: 0.08, 食品生鲜: 0.08, 家居生活: 0.06, 运动户外: 0.03 }, traffic: 0.07 },
  { unionid: 'mock_unionid_qingning_011', name: '青柠', weights: { 数码家电: 0.02, 美妆个护: 0.05, 服饰鞋包: 0.03, 食品生鲜: 0.72, 家居生活: 0.10, 运动户外: 0.08 }, traffic: 0.06 },
  { unionid: 'mock_unionid_songguo_012', name: '松果', weights: { 数码家电: 0.08, 美妆个护: 0.03, 服饰鞋包: 0.03, 食品生鲜: 0.08, 家居生活: 0.74, 运动户外: 0.04 }, traffic: 0.04 },
  { unionid: 'mock_unionid_wanfeng_013', name: '晚风', weights: { 数码家电: 0.12, 美妆个护: 0.02, 服饰鞋包: 0.08, 食品生鲜: 0.06, 家居生活: 0.04, 运动户外: 0.68 }, traffic: 0.05 },
  { unionid: 'mock_unionid_xinghe_014', name: '星河漫步', weights: { 数码家电: 0.72, 美妆个护: 0.02, 服饰鞋包: 0.04, 食品生鲜: 0.05, 家居生活: 0.07, 运动户外: 0.10 }, traffic: 0.055 },
  { unionid: 'mock_unionid_lizi_015', name: '栗子同学', weights: { 数码家电: 0.04, 美妆个护: 0.05, 服饰鞋包: 0.78, 食品生鲜: 0.04, 家居生活: 0.03, 运动户外: 0.06 }, traffic: 0.06 },
  { unionid: 'mock_unionid_bulu_007', name: '步履', weights: { 数码家电: 0.06, 美妆个护: 0.02, 服饰鞋包: 0.05, 食品生鲜: 0.05, 家居生活: 0.06, 运动户外: 0.76 }, traffic: 0.035 },
  { unionid: 'mock_unionid_qimu_008', name: '栖木', weights: { 数码家电: 0.04, 美妆个护: 0.06, 服饰鞋包: 0.02, 食品生鲜: 0.06, 家居生活: 0.78, 运动户外: 0.04 }, traffic: 0.025 },
  { unionid: 'mock_unionid_shanye_009', name: '山野', weights: { 数码家电: 0.08, 美妆个护: 0.02, 服饰鞋包: 0.04, 食品生鲜: 0.06, 家居生活: 0.06, 运动户外: 0.74 }, traffic: 0.035 },
  { unionid: 'mock_unionid_yunduo_016', name: '云朵收藏家', weights: { 数码家电: 0.02, 美妆个护: 0.76, 服饰鞋包: 0.08, 食品生鲜: 0.04, 家居生活: 0.06, 运动户外: 0.04 }, traffic: 0.045 },
  { unionid: 'mock_unionid_youzi_017', name: '柚子茶', weights: { 数码家电: 0.03, 美妆个护: 0.08, 服饰鞋包: 0.04, 食品生鲜: 0.73, 家居生活: 0.06, 运动户外: 0.06 }, traffic: 0.04 },
  { unionid: 'mock_unionid_ajumao_018', name: '阿橘猫', weights: { 数码家电: 0.04, 美妆个护: 0.05, 服饰鞋包: 0.02, 食品生鲜: 0.07, 家居生活: 0.78, 运动户外: 0.04 }, traffic: 0.03 },
  { unionid: 'mock_unionid_mumu_019', name: '木木子', weights: { 数码家电: 0.05, 美妆个护: 0.08, 服饰鞋包: 0.76, 食品生鲜: 0.03, 家居生活: 0.04, 运动户外: 0.04 }, traffic: 0.04 },
  { unionid: 'mock_unionid_jiyan_020', name: '极客阿远', weights: { 数码家电: 0.80, 美妆个护: 0.02, 服饰鞋包: 0.03, 食品生鲜: 0.04, 家居生活: 0.05, 运动户外: 0.06 }, traffic: 0.035 },
  { unionid: 'mock_unionid_xiamu_021', name: '夏目', weights: { 数码家电: 0.05, 美妆个护: 0.70, 服饰鞋包: 0.08, 食品生鲜: 0.06, 家居生活: 0.08, 运动户外: 0.03 }, traffic: 0.04 },
  { unionid: 'mock_unionid_huajian_022', name: '花间集', weights: { 数码家电: 0.02, 美妆个护: 0.74, 服饰鞋包: 0.08, 食品生鲜: 0.04, 家居生活: 0.08, 运动户外: 0.04 }, traffic: 0.03 },
  { unionid: 'mock_unionid_matcha_023', name: '抹茶拿铁', weights: { 数码家电: 0.03, 美妆个护: 0.05, 服饰鞋包: 0.04, 食品生鲜: 0.74, 家居生活: 0.09, 运动户外: 0.05 }, traffic: 0.04 },
  { unionid: 'mock_unionid_xiaoman_024', name: '小满', weights: { 数码家电: 0.04, 美妆个护: 0.06, 服饰鞋包: 0.70, 食品生鲜: 0.06, 家居生活: 0.10, 运动户外: 0.04 }, traffic: 0.04 },
  { unionid: 'mock_unionid_shanlan_025', name: '山岚', weights: { 数码家电: 0.06, 美妆个护: 0.04, 服饰鞋包: 0.04, 食品生鲜: 0.06, 家居生活: 0.08, 运动户外: 0.72 }, traffic: 0.03 },
  { unionid: 'mock_unionid_shenye_026', name: '深夜食堂', weights: { 数码家电: 0.04, 美妆个护: 0.04, 服饰鞋包: 0.04, 食品生鲜: 0.78, 家居生活: 0.06, 运动户外: 0.04 }, traffic: 0.035 },
  { unionid: 'mock_unionid_lujiao_027', name: '鹿角巷', weights: { 数码家电: 0.03, 美妆个护: 0.08, 服饰鞋包: 0.05, 食品生鲜: 0.07, 家居生活: 0.74, 运动户外: 0.03 }, traffic: 0.025 },
  { unionid: 'mock_unionid_xiangsu_028', name: '像素猫', weights: { 数码家电: 0.76, 美妆个护: 0.02, 服饰鞋包: 0.04, 食品生鲜: 0.02, 家居生活: 0.06, 运动户外: 0.10 }, traffic: 0.035 },
  { unionid: 'mock_unionid_beidao_029', name: '北岛来信', weights: { 数码家电: 0.06, 美妆个护: 0.05, 服饰鞋包: 0.74, 食品生鲜: 0.05, 家居生活: 0.06, 运动户外: 0.04 }, traffic: 0.04 },
  { unionid: 'mock_unionid_paozhe_030', name: '跑者阿凯', weights: { 数码家电: 0.06, 美妆个护: 0.03, 服饰鞋包: 0.03, 食品生鲜: 0.05, 家居生活: 0.03, 运动户外: 0.80 }, traffic: 0.03 },
  { unionid: 'mock_unionid_tiancheng_031', name: '甜橙', weights: { 数码家电: 0.03, 美妆个护: 0.08, 服饰鞋包: 0.06, 食品生鲜: 0.70, 家居生活: 0.08, 运动户外: 0.05 }, traffic: 0.035 },
];

const CATEGORY_NAMES = ['数码家电', '服饰鞋包', '美妆个护', '食品生鲜', '家居生活', '运动户外'];
// 按自然日的小时活跃权重（本地时间）：凌晨低、午间与晚间高。
const HOUR_WEIGHTS = [0.12, 0.06, 0.03, 0.02, 0.02, 0.03, 0.06, 0.10, 0.14, 0.15, 0.15, 0.16, 0.22, 0.20, 0.19, 0.20, 0.24, 0.28, 0.30, 0.31, 0.30, 0.28, 0.26, 0.21];

function buildProductSnapshot(baseUrl, product) {
  return {
    productId: product.id,
    merchantId: null,
    title: product.title,
    subtitle: product.subtitle,
    priceCents: product.priceCents,
    originalPriceCents: product.originalPriceCents,
    category: product.category,
    imageUrl: `${baseUrl}/images/products/${product.image}`,
    url: `${baseUrl}/?product=${product.id}`,
  };
}

/**
 * 写入六家广告主的真实业务计划并回放近 14 天投放。
 * @returns {{ads:number, requests:number, events:number, advertisers:number, consumers:number}|null}
 */
function seedMarketplaceInTransaction(db, options = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM ads').get();
  if (Number(existing.count) > 0) return null;
  if (!options.advertisers || !options.adminId || !Number.isFinite(Number(options.nowMs))) {
    throw new Error('seedDemoMarketplace 缺少必要参数');
  }

  const {
    DEFAULT_AD_UID_SECRET,
    DEFAULT_AD_HOLDOUT_PERCENT,
    DEFAULT_AD_FREQUENCY_CAP,
    DEFAULT_AD_FREQUENCY_WINDOW_HOURS,
  } = require('./config');
  const { deriveAdUid } = require('../security');
  const { createInterestService } = require('./interests');
  const { createAdSupply } = require('./ads');
  const { createDeliveryService } = require('./delivery');

  const secret = options.adUidSecret || DEFAULT_AD_UID_SECRET;
  const nowMs = Number(options.nowMs);
  const adminId = Number(options.adminId);
  const advertisers = options.advertisers;
  const tbBaseUrl = String(options.tbBaseUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
  const rng = mulberry32(SEED);
  // 独立的成交随机流：加入归因种子后不改变既有请求/点击的历史回放轨迹。
  const conversionRng = mulberry32(SEED ^ 0x9e3779b9);

  const localToday = new Date(nowMs);
  localToday.setHours(0, 0, 0, 0);
  const today0 = localToday.getTime();
  const at = (dayOffset, hour = 0, minute = 0) => today0 + dayOffset * DAY_MS + hour * HOUR_MS + minute * MINUTE_MS;
  const futureMs = nowMs + 30 * DAY_MS;
  const endMs = Math.max(today0, nowMs - 2 * MINUTE_MS);
  const merchants = { aze: 1, xiaolu: 2, nannan: 3, bulu: 4, qimu: 5, shanye: 6 };

  const state = { clock: at(-16, 10, 0) };
  const interests = createInterestService({ db, adUidSecret: secret, now: () => state.clock });
  const ads = createAdSupply({ db, tbBaseUrl, now: () => state.clock });
  const delivery = createDeliveryService({
    db, interests, ads, now: () => state.clock,
    holdoutPercent: DEFAULT_AD_HOLDOUT_PERCENT,
    frequencyCap: DEFAULT_AD_FREQUENCY_CAP,
    frequencyWindowMs: DEFAULT_AD_FREQUENCY_WINDOW_HOURS * HOUR_MS,
  });
  const mediaMember = db.prepare("SELECT id, code, type, status FROM members WHERE code = 'dy'").get();
  if (!mediaMember) throw new Error('演示种子缺少映刻媒体会员');
  const tbMember = db.prepare("SELECT id, code, type, status FROM members WHERE code = 'tb'").get();
  if (!tbMember) throw new Error('演示种子缺少橙淘电商会员');

  /* ---------- 1. 写入计划（active 供历史回放） ---------- */
  const inserted = new Map();
  for (const spec of CAMPAIGNS) {
    const product = PRODUCTS[spec.productId];
    const advertiser = advertisers[spec.advertiser];
    if (!product || !advertiser) throw new Error(`演示计划 ${spec.id} 缺少商品或广告主`);
    const snapshot = buildProductSnapshot(tbBaseUrl, product);
    snapshot.merchantId = merchants[spec.advertiser];
    const imageUrl = snapshot.imageUrl;
    let createdAt;
    let submittedAt;
    let reviewedAt;
    let updatedAt;
    let status;
    let startAt;
    let endAt;
    let budgetLi;
    let rejectReason = '';
    let history = false;

    if (spec.role === 'pending') {
      createdAt = nowMs - 3 * HOUR_MS;
      submittedAt = nowMs - 2 * HOUR_MS;
      reviewedAt = null;
      updatedAt = submittedAt;
      status = 'pending';
      startAt = nowMs - DAY_MS;
      endAt = nowMs + 6 * DAY_MS;
      budgetLi = spec.plannedBudgetLi;
    } else if (spec.role === 'rejected') {
      createdAt = nowMs - 2 * DAY_MS;
      submittedAt = nowMs - DAY_MS - 3 * HOUR_MS;
      reviewedAt = nowMs - DAY_MS;
      updatedAt = reviewedAt;
      status = 'rejected';
      startAt = nowMs - DAY_MS;
      endAt = nowMs + 6 * DAY_MS;
      budgetLi = spec.plannedBudgetLi;
      rejectReason = spec.rejectReason;
    } else {
      history = true;
      const [startDay, endDay] = spec.window;
      // 首日 10:00 开始投放；之后的计划统一在本地零点接棒，避免同品类重叠。
      startAt =
        spec.role === 'main' && startDay !== -13
          ? at(startDay, 0, 0)
          : at(startDay, spec.window[2] || 0, 0);
      createdAt = startAt - 3 * DAY_MS;
      submittedAt = startAt - 5 * HOUR_MS;
      reviewedAt = startAt - 2 * HOUR_MS;
      updatedAt = reviewedAt;
      status = 'active';
      endAt = spec.role === 'main' ? futureMs : at(endDay, 0, 0);
      budgetLi = TEMP_BUDGET_LI;
    }

    const adId = insertRow(db, 'ads', {
      member_id: advertiser.memberId,
      advertiser_id: advertiser.id,
      advertiser_wx_user_id: advertiser.wxUserId,
      tb_merchant_id: advertiser.tbMerchantId,
      tb_product_id: product.id,
      product_snapshot_json: JSON.stringify(snapshot),
      category: product.category,
      title: spec.title,
      copy: spec.copy,
      image_url: imageUrl,
      cta_label: spec.ctaLabel,
      tags_json: JSON.stringify(spec.tags),
      budget_li: budgetLi,
      spent_li: 0,
      cpm_li: spec.cpmLi,
      cpc_li: spec.cpcLi,
      start_at: iso(startAt),
      end_at: iso(endAt),
      status,
      reject_reason: rejectReason,
      submitted_at: iso(submittedAt),
      reviewed_at: reviewedAt === null ? null : iso(reviewedAt),
      reviewed_by: reviewedAt === null ? null : adminId,
      created_at: iso(createdAt),
      updated_at: iso(updatedAt),
    });
    inserted.set(spec.id, { id: adId, spec, budgetLi, history, startAt, endAt, submittedAt, reviewedAt, status });
  }

  /* ---------- 2. 四位社区用户近 14 天的真实浏览/搜索/加购/下单行为 ---------- */
  const wxRows = new Map(
    db.prepare('SELECT id, unionid FROM wx_users').all().map((row) => [row.unionid, row]),
  );
  const personaState = PERSONAS.map((persona) => {
    const row = wxRows.get(persona.unionid);
    if (!row) throw new Error(`演示种子缺少社区用户 ${persona.name}`);
    return {
      ...persona,
      wxUserId: Number(row.id),
      adUid: deriveAdUid(persona.unionid, secret),
    };
  });
  let behaviorCount = 0;
  for (let day = -13; day <= 0; day += 1) {
    for (const persona of personaState) {
      const perDay = 1 + Math.floor(rng() * 3);
      for (let n = 0; n < perDay; n += 1) {
        const hour = weightedPick(HOUR_WEIGHTS.map((_, index) => index), (index) => HOUR_WEIGHTS[index], rng);
        const occurredMs = at(day, hour, Math.floor(rng() * 60)) + Math.floor(rng() * 50000);
        if (occurredMs >= endMs) continue;
        const roll = rng();
        const category = weightedPick(CATEGORY_NAMES, (name) => persona.weights[name], rng);
        const product = weightedPick(PRODUCTS.slice(1).filter((item) => item.category === category), () => 1, rng);
        let type = 'view';
        if (roll > 0.66 && roll <= 0.78) type = 'search';
        else if (roll > 0.78 && roll <= 0.92) type = 'cart';
        else if (roll > 0.92) type = 'order';
        behaviorCount += 1;
        const event = {
          eventId: `demo-evt-${day + 13}-${persona.wxUserId}-${String(behaviorCount).padStart(4, '0')}`,
          adUid: persona.adUid,
          type,
          productId: product.id,
          category,
          occurredAt: iso(occurredMs),
        };
        if (type === 'search') event.query = `${category} 好物`;
        if (type === 'order') event.orderId = `DEMO-${String(day + 13).padStart(2, '0')}-${String(behaviorCount).padStart(4, '0')}`;
        state.clock = occurredMs;
        const result = interests.ingestEvents([event]);
        if (!result || (result.rejected && result.rejected.length)) {
          throw new Error(`演示行为写入失败 ${event.eventId}: ${JSON.stringify(result)}`);
        }
      }
    }
  }

  /* ---------- 3. 回放广告请求、曝光、点击、扣费（全部走真实服务） ---------- */
  const slotCodes = ['dy_feed_card', 'dy_home_banner', 'dy_discover_card'];
  const slotWeights = [0.46, 0.34, 0.2];
  const slotViewRate = { dy_feed_card: 0.95, dy_home_banner: 0.78, dy_discover_card: 0.68 };
  let requestCount = 0;
  let eventCount = 0;
  let billableCount = 0;
  let conversionCount = 0;

  for (let day = -13; day <= 0; day += 1) {
    const dayStart = at(day, 0, 0);
    if (dayStart >= endMs) break;

    // 零点接棒：上一周期的历史计划停止投放，下一计划开始。
    for (const item of inserted.values()) {
      if (!item.history || item.spec.role !== 'legacy') continue;
      if (item.endAt !== dayStart) continue;
      const spent = Number(db.prepare('SELECT spent_li FROM ads WHERE id = ?').get(item.id).spent_li);
      const finalState = item.spec.final;
      const nextBudget = finalState === 'exhausted' ? spent : item.spec.plannedBudgetLi;
      db.prepare('UPDATE ads SET status = ?, budget_li = ?, updated_at = ? WHERE id = ?')
        .run(finalState, nextBudget, iso(dayStart), item.id);
      item.budgetLi = nextBudget;
      item.status = finalState;
    }

    const weekDay = new Date(dayStart).getDay();
    const weekendBoost = weekDay === 0 || weekDay === 6 ? 1.12 : 1;
    const count = Math.round((520 + (day + 13) * 10) * weekendBoost * (0.97 + 0.03 * Math.sin(day + 13)));
    for (let i = 0; i < count; i += 1) {
      const hour = weightedPick(HOUR_WEIGHTS.map((_, index) => index), (index) => HOUR_WEIGHTS[index], rng);
      // 晚间权重峰值后移半小时，使时间线更自然。
      const ts = at(day, hour, Math.floor(rng() * 60)) + Math.floor(rng() * 60000);
      if (ts >= dayStart + DAY_MS || ts > endMs) continue;
      state.clock = ts;

      const isGuest = rng() > 0.88;
      const persona = isGuest ? null : weightedPick(personaState, (p) => p.traffic, rng);
      const adUid = persona ? persona.adUid : null;
      const slotCode = weightedPick(slotCodes, (code) => slotWeights[slotCodes.indexOf(code)], rng);
      const served = delivery.serve(mediaMember, { slotCode, adUid }, { simulation: true });
      requestCount += 1;
      if (!served.filled) continue;

      const adRow = [...inserted.values()].find((entry) => entry.id === Number(served.adId));
      const viewRate = slotViewRate[slotCode] || 0.8;
      if (rng() > viewRate) continue;
      state.clock = Math.min(ts + 1500 + Math.floor(rng() * 38000), endMs);
      if (state.clock <= ts) state.clock = ts + 500;
      const impression = delivery.report(mediaMember, { requestId: served.requestId, type: 'impression', adUid });
      eventCount += 1;
      if (!impression.billable) continue;
      billableCount += 1;

      const targetCtr = (adRow ? adRow.spec.ctr : 0.03) * (served.isFallback ? 0.55 : 1);
      // 午后与夜间点击意愿略高，让广告效果呈现可解释的时间差异。
      const localHour = new Date(ts).getHours();
      const timeFactor = localHour >= 20 ? 1.12 : localHour >= 12 && localHour <= 17 ? 1.05 : 0.94;
      if (rng() > targetCtr * timeFactor) continue;
      const clickDelay = 2500 + Math.floor(rng() * 50000);
      state.clock = Math.min(ts + clickDelay, endMs);
      if (state.clock <= ts) state.clock = ts + 800;
      const click = delivery.report(mediaMember, { requestId: served.requestId, type: 'click', adUid });
      eventCount += 1;
      if (click.billable) {
        billableCount += 1;
        // 演示成交由真实点击凭证触发；对照桶不个性化，成交概率更低，体现定向的增量价值。
        const targetCvr = served.decisionReason === 'control_holdout' ? 0.048 : served.isFallback ? 0.062 : 0.108;
        if (conversionRng() < targetCvr * timeFactor) {
          const clickMs = state.clock;
          const delay = 6 * MINUTE_MS + Math.floor(conversionRng() * 6 * HOUR_MS);
          state.clock = Math.min(clickMs + delay, nowMs - 1000);
          if (state.clock > clickMs) {
            const product = PRODUCTS[adRow.spec.productId];
            const merchantId = merchants[adRow.spec.advertiser];
            const quantity = 1 + Math.floor(conversionRng() * conversionRng() * 3);
            const amountLi = product.priceCents * quantity * 10;
            const discountLi = conversionRng() < 0.35 ? Math.round((amountLi * 0.07) / 1000) * 1000 : 0;
            const result = delivery.reportConversion(tbMember, {
              clickToken: click.clickToken,
              orderId: `DEMO-TB-${String(conversionCount + 1).padStart(5, '0')}`,
              orderAmountLi: amountLi,
              orderTotalLi: amountLi - discountLi,
              occurredAt: iso(state.clock),
              items: [{
                productId: product.id,
                merchantId,
                title: product.title,
                quantity,
                amountLi,
              }],
            });
            if (!result || !result.ok) throw new Error('演示成交归因写入失败');
            conversionCount += 1;
          }
        }
      }
    }
  }
  state.clock = nowMs;

  /* ---------- 3b. 对已结束的历史账期走真实结算流程，保留当日未结算资金 ---------- */
  const firstPeriod = delivery.createAdminSettlement(adminId, {
    memberId: mediaMember.id,
    from: iso(at(-13, 0, 0)),
    to: iso(at(-4, 0, 0)),
  });
  delivery.settleAdminSettlement(adminId, firstPeriod.settlement.id);
  const secondPeriod = delivery.createAdminSettlement(adminId, {
    memberId: mediaMember.id,
    from: iso(at(-4, 0, 0)),
    to: iso(at(0, 0, 0)),
  });
  // 让确认时间落在被结算账期结束后的合理时点，而不是所有历史账期都堆在同一秒。
  db.prepare('UPDATE settlements SET created_at = ?, settled_at = ?, settled_by = ? WHERE id = ?').run(
    iso(at(-3, 10, 0)),
    iso(at(-3, 10, 12)),
    adminId,
    firstPeriod.settlement.id,
  );
  db.prepare('UPDATE settlements SET created_at = ? WHERE id = ?').run(iso(at(0, 0, 30)), secondPeriod.settlement.id);

  /* ---------- 4. 收尾：预算与状态落入最终演示态，再补审核记录 ---------- */
  for (const item of inserted.values()) {
    const spec = item.spec;
    if (spec.role === 'main') {
      const spent = Number(db.prepare('SELECT spent_li FROM ads WHERE id = ?').get(item.id).spent_li);
      const rawBudget = Math.ceil((spent * spec.budgetFactor) / 10000) * 10000;
      item.budgetLi = Math.max(10000, rawBudget);
      db.prepare("UPDATE ads SET budget_li = ?, status = 'active' WHERE id = ?").run(item.budgetLi, item.id);
    } else if (spec.role === 'legacy') {
      if (spec.final === 'paused') {
        // 暂停计划恢复到可继续投放的时间窗；状态保持 paused，不会影响历史回放。
        db.prepare('UPDATE ads SET end_at = ? WHERE id = ?').run(iso(futureMs), item.id);
      }
    }
  }

  for (const item of inserted.values()) {
    const spec = item.spec;
    if (spec.role === 'pending') continue;
    const status = spec.role === 'main' ? 'active' : spec.role === 'legacy' ? spec.final : spec.role;
    item.status = status;
    insertRow(db, 'ad_reviews', {
      ad_id: item.id,
      admin_id: adminId,
      action: status === 'rejected' ? 'reject' : 'approve',
      reason: status === 'rejected' ? spec.rejectReason : '',
      snapshot_json: JSON.stringify({
        title: spec.title,
        category: PRODUCTS[spec.productId].category,
        budgetLi: item.budgetLi,
        cpmLi: spec.cpmLi,
        cpcLi: spec.cpcLi,
      }),
      created_at: item.reviewedAt === null ? iso(nowMs) : iso(item.reviewedAt),
    });
  }

  return {
    ads: inserted.size,
    advertisers: Object.keys(advertisers).length,
    consumers: personaState.length,
    behaviorEvents: behaviorCount,
    requests: requestCount,
    events: eventCount,
    billableEvents: billableCount,
    conversions: conversionCount,
    settlements: 2,
  };
}

function seedDemoMarketplace(db, options = {}) {
  // 单事务回放：服务内部通过嵌套 SAVEPOINT 正常工作，整批失败可完整回滚。
  return runInTransaction(db, () => seedMarketplaceInTransaction(db, options));
}

module.exports = { seedDemoMarketplace, CAMPAIGNS, PRODUCTS, PERSONAS };
