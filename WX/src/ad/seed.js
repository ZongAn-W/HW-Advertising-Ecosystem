'use strict';

const {
  DEFAULT_AD_UID_SECRET,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_ADMIN_USERNAME,
  normalizeMembers,
} = require('./config');
const { hashPassword } = require('../security');

const DAY_MS = 24 * 60 * 60 * 1000;

function iso(ms) {
  return new Date(ms).toISOString();
}

function cleanBaseUrl(value) {
  return String(value || 'http://127.0.0.1:8080').replace(/\/+$/, '');
}

function insertRow(db, table, row) {
  const columns = Object.keys(row);
  const placeholders = columns.map(() => '?').join(', ');
  const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
  const result = db.prepare(sql).run(...columns.map((column) => row[column]));
  return Number(result.lastInsertRowid);
}

function upsertMember(db, member, nowIso) {
  const existing = db.prepare('SELECT id FROM members WHERE code = ?').get(member.code);
  if (!existing) {
    // status 只在首次创建时写入，后续启动不覆盖管理员在控制台里做的启/禁用操作。
    return insertRow(db, 'members', {
      code: member.code,
      name: member.name,
      type: member.type,
      status: 'active',
      contact_name: member.contactName || '',
      key: member.key,
      secret: member.secret,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }
  db.prepare(
    `UPDATE members
        SET name = ?, type = ?, contact_name = ?, key = ?, secret = ?, updated_at = ?
      WHERE id = ?`,
  ).run(member.name, member.type, member.contactName || '', member.key, member.secret, nowIso, existing.id);
  return Number(existing.id);
}

function ensureAdmin(db, username, password, nowIso) {
  const existing = db.prepare('SELECT id FROM platform_admins WHERE username = ?').get(username);
  if (existing) return Number(existing.id);
  return insertRow(db, 'platform_admins', {
    username,
    password_hash: hashPassword(password),
    display_name: '平台管理员',
    status: 'active',
    created_at: nowIso,
    last_login_at: null,
  });
}

function ensureWxUser(db, users, unionid, label) {
  const fromOptions = Array.isArray(users) ? users.find((user) => user.unionid === unionid) : null;
  const row = db
    .prepare('SELECT id FROM wx_users WHERE unionid = ? OR openid = ?')
    .get(unionid, fromOptions ? fromOptions.openid : '');
  if (!row) throw new Error(`广告平台种子缺少微信用户 ${label}（${unionid}）`);
  return Number(row.id);
}

function ensureAdvertiser(db, wxUserId, memberId, tbMerchantId, shopName, nowIso) {
  const existing = db
    .prepare('SELECT id FROM advertiser_accounts WHERE wx_user_id = ?')
    .get(wxUserId);
  if (!existing) {
    return insertRow(db, 'advertiser_accounts', {
      wx_user_id: wxUserId,
      member_id: memberId,
      tb_merchant_id: tbMerchantId,
      shop_name: shopName,
      status: 'active',
      created_at: nowIso,
      updated_at: nowIso,
    });
  }
  db.prepare(
    `UPDATE advertiser_accounts
        SET member_id = ?, tb_merchant_id = ?, shop_name = ?, updated_at = ?
      WHERE id = ?`,
  ).run(memberId, tbMerchantId, shopName, nowIso, existing.id);
  return Number(existing.id);
}

function ensurePublisher(db, wxUserId, memberId, displayName, nowIso) {
  const existing = db
    .prepare('SELECT id FROM publisher_accounts WHERE wx_user_id = ?')
    .get(wxUserId);
  if (!existing) {
    return insertRow(db, 'publisher_accounts', {
      wx_user_id: wxUserId,
      member_id: memberId,
      display_name: displayName,
      status: 'active',
      created_at: nowIso,
      updated_at: nowIso,
    });
  }
  db.prepare(
    `UPDATE publisher_accounts
        SET member_id = ?, display_name = ?, updated_at = ?
      WHERE id = ?`,
  ).run(memberId, displayName, nowIso, existing.id);
  return Number(existing.id);
}

function ensureSlots(db, memberId, nowIso) {
  const slots = [
    {
      code: 'dy_feed_card',
      name: '视频信息流卡片',
      description: '视频播放间隙插入的广告卡片，适合有图有卖点的商品。',
      recommended_size: '16:9 横版',
    },
    {
      code: 'dy_home_banner',
      name: '首页横幅',
      description: '首页推荐流顶部的横幅广告位，品牌与活动曝光首选。',
      recommended_size: '16:7 横版',
    },
    {
      code: 'dy_discover_card',
      name: '发现页卡片',
      description: '发现页列表中的原生卡片广告，与内容流自然融合。',
      recommended_size: '1:1 方形',
    },
  ];
  for (const slot of slots) {
    const existing = db.prepare('SELECT id FROM ad_slots WHERE code = ?').get(slot.code);
    if (!existing) {
      insertRow(db, 'ad_slots', {
        member_id: memberId,
        code: slot.code,
        name: slot.name,
        description: slot.description,
        recommended_size: slot.recommended_size,
        status: 'active',
        created_at: nowIso,
        updated_at: nowIso,
      });
    } else {
      db.prepare(
        `UPDATE ad_slots
            SET member_id = ?, name = ?, description = ?, recommended_size = ?, updated_at = ?
          WHERE id = ?`,
      ).run(memberId, slot.name, slot.description, slot.recommended_size, nowIso, existing.id);
    }
  }
}

function seedAdsIfEmpty(db, { adminId, nowMs, tbBaseUrl, advertisers }) {
  const count = Number(db.prepare('SELECT COUNT(*) AS total FROM ads').get().total);
  if (count > 0) return;

  const productUrl = (id) => `${tbBaseUrl}/?product=${id}`;
  const imageUrl = (file) => `${tbBaseUrl}/images/products/${file}`;
  const baseTime = nowMs;

  const demos = [
    {
      key: 'aze',
      title: '把世界调成静音，只留下好声音',
      copy: '云感降噪无线蓝牙耳机，象牙白机身搭配拉链收纳盒，通勤路上也能留一方安静。',
      imageUrl: imageUrl('headphones.jpg'),
      ctaLabel: '去看看',
      tags: ['数码家电', '蓝牙耳机', '无线耳机'],
      budgetLi: 500000,
      cpmLi: 25000,
      cpcLi: 500,
      startAt: iso(baseTime - DAY_MS),
      endAt: iso(baseTime + 30 * DAY_MS),
      status: 'active',
      submittedAt: iso(baseTime - DAY_MS - 60 * 60 * 1000),
      reviewedAt: iso(baseTime - DAY_MS - 30 * 60 * 1000),
      createdAt: iso(baseTime - 2 * DAY_MS),
      updatedAt: iso(baseTime - DAY_MS - 30 * 60 * 1000),
      snapshot: {
        productId: 1,
        merchantId: 1,
        title: '云感降噪无线蓝牙耳机',
        subtitle: '象牙白机身 · 拉链收纳盒随行',
        priceCents: 26900,
        originalPriceCents: 39900,
        category: '数码家电',
        imageUrl: imageUrl('headphones.jpg'),
        url: productUrl(1),
      },
      review: {
        action: 'approve',
        reason: '素材与类目信息完整，演示数据直接通过',
        createdAt: iso(baseTime - DAY_MS - 30 * 60 * 1000),
      },
    },
    {
      key: 'xiaolu',
      title: '一抹复古正红，温柔又有气场',
      copy: '复古正红丝绒口红，膏体顺滑显色，日常通勤与约会都能轻松驾驭。',
      imageUrl: imageUrl('lipstick.jpg'),
      ctaLabel: '去看看',
      tags: ['美妆个护', '口红', '彩妆'],
      budgetLi: 360000,
      cpmLi: 22000,
      cpcLi: 450,
      startAt: iso(baseTime - DAY_MS),
      endAt: iso(baseTime + 30 * DAY_MS),
      status: 'active',
      submittedAt: iso(baseTime - DAY_MS - 60 * 60 * 1000),
      reviewedAt: iso(baseTime - DAY_MS - 30 * 60 * 1000),
      createdAt: iso(baseTime - 2 * DAY_MS),
      updatedAt: iso(baseTime - DAY_MS - 30 * 60 * 1000),
      snapshot: {
        productId: 8,
        merchantId: 2,
        title: '复古正红丝绒口红',
        subtitle: '正红色调 · 丝绒雾面质地',
        priceCents: 6900,
        originalPriceCents: 10900,
        category: '美妆个护',
        imageUrl: imageUrl('lipstick.jpg'),
        url: productUrl(8),
      },
      review: {
        action: 'approve',
        reason: '素材与类目信息完整，演示数据直接通过',
        createdAt: iso(baseTime - DAY_MS - 30 * 60 * 1000),
      },
    },
    {
      key: 'nannan',
      title: '每天一把好坚果，把自然香甜装进日常',
      copy: '每日坚果果干分享装，酥脆坚果搭配酸甜果干，下午茶与朋友聚会的小满足。',
      imageUrl: imageUrl('nuts.jpg'),
      ctaLabel: '去看看',
      tags: ['食品生鲜', '坚果', '果干'],
      budgetLi: 300000,
      cpmLi: 18000,
      cpcLi: 380,
      startAt: iso(baseTime + DAY_MS),
      endAt: iso(baseTime + 31 * DAY_MS),
      status: 'pending',
      submittedAt: iso(baseTime - 2 * 60 * 60 * 1000),
      reviewedAt: null,
      createdAt: iso(baseTime - 3 * 60 * 60 * 1000),
      updatedAt: iso(baseTime - 2 * 60 * 60 * 1000),
      snapshot: {
        productId: 10,
        merchantId: 3,
        title: '每日坚果果干分享装',
        subtitle: '酥脆坚果 · 酸甜果干 · 自然好滋味',
        priceCents: 6990,
        originalPriceCents: 9900,
        category: '食品生鲜',
        imageUrl: imageUrl('nuts.jpg'),
        url: productUrl(10),
      },
      review: null,
    },
  ];

  for (const demo of demos) {
    const advertiser = advertisers[demo.key];
    const adId = insertRow(db, 'ads', {
      member_id: advertiser.memberId,
      advertiser_id: advertiser.id,
      advertiser_wx_user_id: advertiser.wxUserId,
      tb_merchant_id: advertiser.tbMerchantId,
      tb_product_id: demo.snapshot.productId,
      product_snapshot_json: JSON.stringify(demo.snapshot),
      category: demo.snapshot.category,
      title: demo.title,
      copy: demo.copy,
      image_url: demo.imageUrl,
      cta_label: demo.ctaLabel,
      tags_json: JSON.stringify(demo.tags),
      budget_li: demo.budgetLi,
      spent_li: 0,
      cpm_li: demo.cpmLi,
      cpc_li: demo.cpcLi,
      start_at: demo.startAt,
      end_at: demo.endAt,
      status: demo.status,
      reject_reason: '',
      submitted_at: demo.submittedAt,
      reviewed_at: demo.reviewedAt,
      reviewed_by: demo.review ? adminId : null,
      created_at: demo.createdAt,
      updated_at: demo.updatedAt,
    });
    if (demo.review) {
      insertRow(db, 'ad_reviews', {
        ad_id: adId,
        admin_id: adminId,
        action: demo.review.action,
        reason: demo.review.reason,
        snapshot_json: JSON.stringify({
          title: demo.title,
          category: demo.snapshot.category,
          budgetLi: demo.budgetLi,
          cpmLi: demo.cpmLi,
          cpcLi: demo.cpcLi,
        }),
        created_at: demo.review.createdAt,
      });
    }
  }
}

function seedAdPlatform(db, options = {}) {
  const members = normalizeMembers(options.members || undefined);
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const nowIso = iso(nowMs);
  const tbBaseUrl = cleanBaseUrl(options.tbBaseUrl);
  const adminUsername = options.adminUsername || DEFAULT_ADMIN_USERNAME;
  const adminPassword = options.adminPassword || DEFAULT_ADMIN_PASSWORD;
  const users = options.users || [];

  const memberIds = {};
  for (const member of members) {
    memberIds[member.code] = upsertMember(db, member, nowIso);
  }
  const adminId = ensureAdmin(db, adminUsername, adminPassword, nowIso);

  const tbId = memberIds.tb;
  const dyId = memberIds.dy;

  const azeWxId = ensureWxUser(db, users, 'mock_unionid_aze_003', '阿泽');
  const xiaoluWxId = ensureWxUser(db, users, 'mock_unionid_xiaolu_004', '小鹿');
  const nannanWxId = ensureWxUser(db, users, 'mock_unionid_nannan_005', '南南');
  const yingkeWxId = ensureWxUser(db, users, 'mock_unionid_yingke_ops_006', '映刻运营');

  const advertisers = {
    aze: {
      id: ensureAdvertiser(db, azeWxId, tbId, 1, '阿泽数码铺', nowIso),
      memberId: tbId,
      wxUserId: azeWxId,
      tbMerchantId: 1,
    },
    xiaolu: {
      id: ensureAdvertiser(db, xiaoluWxId, tbId, 2, '小鹿美妆生活馆', nowIso),
      memberId: tbId,
      wxUserId: xiaoluWxId,
      tbMerchantId: 2,
    },
    nannan: {
      id: ensureAdvertiser(db, nannanWxId, tbId, 3, '南南好物铺', nowIso),
      memberId: tbId,
      wxUserId: nannanWxId,
      tbMerchantId: 3,
    },
  };

  const demoSeed = options.demoSeed !== false;
  if (demoSeed) {
    const extraAdvertisers = [
      ['bulu', 'mock_unionid_bulu_007', '步履', 4, '步履生活馆'],
      ['qimu', 'mock_unionid_qimu_008', '栖木', 5, '栖木家居馆'],
      ['shanye', 'mock_unionid_shanye_009', '山野', 6, '山野运动社'],
    ];
    for (const [key, unionid, label, merchantId, shopName] of extraAdvertisers) {
      const wxUserId = ensureWxUser(db, users, unionid, label);
      advertisers[key] = {
        id: ensureAdvertiser(db, wxUserId, tbId, merchantId, shopName, nowIso),
        memberId: tbId,
        wxUserId,
        tbMerchantId: merchantId,
      };
    }
  }

  ensurePublisher(db, yingkeWxId, dyId, '映刻运营', nowIso);
  ensureSlots(db, dyId, nowIso);
  if (demoSeed) {
    require('./demo-seed').seedDemoMarketplace(db, {
      adminId,
      nowMs,
      tbBaseUrl,
      advertisers,
      adUidSecret: options.adUidSecret,
    });
  } else {
    seedAdsIfEmpty(db, { adminId, nowMs, tbBaseUrl, advertisers });
  }
}

module.exports = {
  DEFAULT_AD_UID_SECRET,
  seedAdPlatform,
};
