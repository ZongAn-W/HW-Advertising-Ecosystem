'use strict';

const { MockError } = require('../http-utils');
const { runInTransaction } = require('../db');
const { deriveAdUid } = require('../security');

const DAY_MS = 24 * 60 * 60 * 1000;
const HALF_LIFE_DAYS = 7;
const MAX_SCORE = 1000;
const EVENT_WEIGHTS = Object.freeze({ view: 1, search: 2, cart: 4, order: 6 });
const EVENT_TYPES = new Set(Object.keys(EVENT_WEIGHTS));
const AD_UID_PATTERN = /^u_[a-f0-9]{24}$/;
const EVENT_ID_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;
const EVENT_FIELDS = new Set([
  'eventId',
  'adUid',
  'type',
  'productId',
  'category',
  'title',
  'query',
  'occurredAt',
  'orderId',
]);
const ACTION_LABELS = Object.freeze({
  event: '行为累加',
  manual_set: '手工设分',
  manual_delta: '手工增减',
  remove: '删除标签',
  reset: '重置档案',
});

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function clampScore(value) {
  return Math.min(MAX_SCORE, Math.max(0, Number(value) || 0));
}

/**
 * 当前有效分 = 存储分 × 0.5 ^ (经过天数 / 7)。
 * 展示保留两位小数，存储与日志保留四位，避免浮点尾差。
 */
function effectiveScore(storedScore, updatedAtIso, nowMs) {
  const stored = Number(storedScore) || 0;
  const updatedMs = Date.parse(updatedAtIso);
  if (!Number.isFinite(updatedMs)) return round(stored, 2);
  const days = Math.max(0, nowMs - updatedMs) / DAY_MS;
  return stored * 0.5 ** (days / HALF_LIFE_DAYS);
}

function createInterestService({ db, adUidSecret, now = () => Date.now() } = {}) {
  if (!db) throw new Error('createInterestService 需要 db');
  if (!adUidSecret) throw new Error('createInterestService 需要 adUidSecret');

  function nowMs() {
    const value = Number(now());
    return Number.isFinite(value) ? value : Date.now();
  }

  function listWxUsersWithAdUid() {
    return db
      .prepare(
        'SELECT id, unionid, nickname, avatar_color, created_at FROM wx_users ORDER BY id ASC',
      )
      .all()
      .map((row) => ({
        id: Number(row.id),
        unionid: row.unionid,
        nickname: row.nickname,
        avatarColor: row.avatar_color,
        createdAt: row.created_at,
        adUid: deriveAdUid(row.unionid, adUidSecret),
      }));
  }

  function findWxUserByAdUid(adUid) {
    if (typeof adUid !== 'string' || !AD_UID_PATTERN.test(adUid)) return null;
    return listWxUsersWithAdUid().find((user) => user.adUid === adUid) || null;
  }

  function publicAccount(row) {
    return {
      id: Number(row.id),
      wxUserId: Number(row.wx_user_id),
      memberId: Number(row.member_id),
      memberCode: 'tb',
      tbMerchantId: Number(row.tb_merchant_id),
      shopName: row.shop_name,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function bindAdvertiser(input) {
    const body = input && typeof input === 'object' ? input : {};
    const unionId = typeof body.unionId === 'string' ? body.unionId.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(unionId)) {
      throw new MockError(400, 'invalid_request', 'unionId 格式不正确');
    }
    const merchantId = body.merchantId;
    if (!Number.isSafeInteger(merchantId) || merchantId <= 0) {
      throw new MockError(400, 'invalid_request', 'merchantId 必须为正整数');
    }
    const shopName = typeof body.shopName === 'string' ? body.shopName.trim() : '';
    if (!shopName || shopName.length > 60) {
      throw new MockError(400, 'invalid_request', '店铺名称长度需为 1-60 个字符');
    }

    const member = db
      .prepare("SELECT id, status FROM members WHERE code = 'tb' AND type = 'ecommerce'")
      .get();
    if (!member || member.status !== 'active') {
      throw new MockError(403, 'member_disabled', '橙淘会员当前不可用');
    }
    const wxUser = db
      .prepare('SELECT id FROM wx_users WHERE unionid = ?')
      .get(unionId);
    if (!wxUser) throw new MockError(404, 'wx_user_not_found', '未找到对应的微信用户');

    const account = runInTransaction(db, () => {
      const byWx = db
        .prepare('SELECT * FROM advertiser_accounts WHERE wx_user_id = ?')
        .get(wxUser.id);
      const byMerchant = db
        .prepare('SELECT * FROM advertiser_accounts WHERE tb_merchant_id = ?')
        .get(merchantId);
      if (byWx && Number(byWx.tb_merchant_id) !== merchantId) {
        throw new MockError(409, 'merchant_binding_conflict', '该微信用户已绑定其他橙淘商家');
      }
      if (byMerchant && Number(byMerchant.wx_user_id) !== Number(wxUser.id)) {
        throw new MockError(409, 'merchant_binding_conflict', '该橙淘商家已绑定其他微信用户');
      }
      const nowIso = new Date(nowMs()).toISOString();
      if (byWx) {
        db.prepare(
          'UPDATE advertiser_accounts SET shop_name = ?, updated_at = ? WHERE id = ?',
        ).run(shopName, nowIso, byWx.id);
        return db.prepare('SELECT * FROM advertiser_accounts WHERE id = ?').get(byWx.id);
      }
      const info = db
        .prepare(
          `INSERT INTO advertiser_accounts
            (wx_user_id, member_id, tb_merchant_id, shop_name, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'active', ?, ?)`,
        )
        .run(wxUser.id, member.id, merchantId, shopName, nowIso, nowIso);
      return db.prepare('SELECT * FROM advertiser_accounts WHERE id = ?').get(info.lastInsertRowid);
    });

    return publicAccount(account);
  }

  function validateEvent(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { reason: 'invalid_event' };
    }
    for (const key of Object.keys(raw)) {
      if (!EVENT_FIELDS.has(key)) return { reason: 'unknown_field' };
    }
    const { eventId, adUid, type, occurredAt } = raw;
    if (typeof eventId !== 'string' || !EVENT_ID_PATTERN.test(eventId)) {
      return { reason: 'invalid_event_id' };
    }
    if (typeof adUid !== 'string' || !AD_UID_PATTERN.test(adUid)) {
      return { reason: 'invalid_ad_uid' };
    }
    if (typeof type !== 'string' || !EVENT_TYPES.has(type)) {
      return { reason: 'invalid_type' };
    }

    let productId = null;
    if (raw.productId !== undefined && raw.productId !== null) {
      if (!Number.isSafeInteger(raw.productId) || raw.productId <= 0) {
        return { reason: 'invalid_product_id' };
      }
      productId = raw.productId;
    }
    const category = raw.category === undefined || raw.category === null ? '' : raw.category;
    if (typeof category !== 'string' || category.trim().length > 40) {
      return { reason: 'invalid_category' };
    }
    const title = raw.title === undefined || raw.title === null ? '' : raw.title;
    if (typeof title !== 'string' || title.trim().length > 200) {
      return { reason: 'invalid_title' };
    }
    const query = raw.query === undefined || raw.query === null ? '' : raw.query;
    if (typeof query !== 'string' || query.trim().length > 120) {
      return { reason: 'invalid_query' };
    }
    if (
      raw.orderId !== undefined &&
      raw.orderId !== null &&
      !(
        (typeof raw.orderId === 'string' && raw.orderId.length <= 64) ||
        (typeof raw.orderId === 'number' && Number.isFinite(raw.orderId))
      )
    ) {
      return { reason: 'invalid_order_id' };
    }
    if (typeof occurredAt !== 'string' || !occurredAt.trim()) {
      return { reason: 'invalid_occurred_at' };
    }
    const occurredMs = Date.parse(occurredAt);
    if (!Number.isFinite(occurredMs)) return { reason: 'invalid_occurred_at' };
    const orderId =
      raw.orderId === undefined || raw.orderId === null ? '' : String(raw.orderId);

    return {
      event: {
        eventId,
        adUid,
        type,
        productId,
        category: category.trim(),
        title: title.trim(),
        query: query.trim(),
        orderId,
        occurredAt: new Date(occurredMs).toISOString(),
      },
    };
  }

  function applyEvent(raw) {
    const checked = validateEvent(raw);
    if (!checked.event) return { status: 'rejected', reason: checked.reason };
    const event = checked.event;
    const user = findWxUserByAdUid(event.adUid);
    if (!user) return { status: 'rejected', reason: 'unknown_ad_uid' };

    return runInTransaction(db, () => {
      const duplicate = db
        .prepare('SELECT id FROM behavior_events WHERE event_id = ?')
        .get(event.eventId);
      if (duplicate) return { status: 'duplicate' };

      const nowValue = nowMs();
      const nowIso = new Date(nowValue).toISOString();
      db.prepare(
        `INSERT INTO behavior_events
          (event_id, ad_uid, wx_user_id, event_type, product_id, category, title, query, order_id, occurred_at, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        event.eventId,
        event.adUid,
        user.id,
        event.type,
        event.productId,
        event.category,
        event.title,
        event.query,
        event.orderId || null,
        event.occurredAt,
        nowIso,
      );

      if (event.category) {
        const tag = event.category;
        const weight = EVENT_WEIGHTS[event.type];
        const previous = db
          .prepare('SELECT score, updated_at FROM user_interests WHERE ad_uid = ? AND tag = ?')
          .get(event.adUid, tag);
        const oldEffective = previous
          ? effectiveScore(previous.score, previous.updated_at, nowValue)
          : 0;
        const newScore = clampScore(oldEffective + weight);
        if (previous) {
          db.prepare(
            'UPDATE user_interests SET score = ?, updated_at = ? WHERE ad_uid = ? AND tag = ?',
          ).run(newScore, nowIso, event.adUid, tag);
        } else {
          db.prepare(
            'INSERT INTO user_interests (ad_uid, tag, score, updated_at) VALUES (?, ?, ?, ?)',
          ).run(event.adUid, tag, newScore, nowIso);
        }
        db.prepare(
          `INSERT INTO interest_adjust_logs
            (ad_uid, tag, action, delta, old_score, new_score, admin_id, note, created_at)
           VALUES (?, ?, 'event', ?, ?, ?, NULL, ?, ?)`,
        ).run(
          event.adUid,
          tag,
          weight,
          round(oldEffective, 4),
          round(newScore, 4),
          event.eventId,
          nowIso,
        );
      }
      return { status: 'accepted' };
    });
  }

  function ingestEvents(events) {
    if (!Array.isArray(events)) {
      throw new MockError(400, 'invalid_request', 'events 必须为数组');
    }
    let accepted = 0;
    let duplicates = 0;
    const rejected = [];
    for (const raw of events) {
      const result = applyEvent(raw);
      if (result.status === 'accepted') {
        accepted += 1;
      } else if (result.status === 'duplicate') {
        duplicates += 1;
      } else {
        rejected.push({
          eventId:
            raw && typeof raw.eventId === 'string' ? raw.eventId.slice(0, 128) : null,
          reason: result.reason,
        });
      }
    }
    return { accepted, duplicates, rejected };
  }

  function publicInterest(row, nowValue) {
    return {
      tag: row.tag,
      score: round(effectiveScore(row.score, row.updated_at, nowValue), 2),
      storedScore: round(Number(row.score), 4),
      updatedAt: row.updated_at,
    };
  }

  function listProfiles(query) {
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    const nowValue = nowMs();
    const users = listWxUsersWithAdUid().filter((user) => {
      if (!q) return true;
      return (
        user.nickname.toLowerCase().includes(q) || user.adUid.toLowerCase().includes(q)
      );
    });
    const interestRows = db.prepare('SELECT ad_uid, tag, score, updated_at FROM user_interests').all();
    const byUser = new Map();
    for (const row of interestRows) {
      if (!byUser.has(row.ad_uid)) byUser.set(row.ad_uid, []);
      byUser.get(row.ad_uid).push(publicInterest(row, nowValue));
    }
    const recentRows = db
      .prepare(
        'SELECT ad_uid, MAX(received_at) AS recentAt FROM behavior_events GROUP BY ad_uid',
      )
      .all();
    const recentByUser = new Map(recentRows.map((row) => [row.ad_uid, row.recentAt]));

    return users
      .map((user) => {
        const interests = (byUser.get(user.adUid) || []).slice().sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return a.tag.localeCompare(b.tag, 'zh-Hans-CN');
        });
        const top = interests[0] || null;
        return {
          adUid: user.adUid,
          wxUserId: user.id,
          nickname: user.nickname,
          avatarColor: user.avatarColor,
          tagCount: interests.length,
          topTag: top ? top.tag : null,
          topScore: top ? top.score : 0,
          recentEventAt: recentByUser.get(user.adUid) || null,
        };
      })
      .sort((a, b) => {
        if (a.recentEventAt && b.recentEventAt && a.recentEventAt !== b.recentEventAt) {
          return a.recentEventAt < b.recentEventAt ? 1 : -1;
        }
        if (Boolean(a.recentEventAt) !== Boolean(b.recentEventAt)) return a.recentEventAt ? -1 : 1;
        return a.wxUserId - b.wxUserId;
      });
  }

  function requireProfileUser(adUid) {
    const user = findWxUserByAdUid(adUid);
    if (!user) throw new MockError(404, 'interest_profile_not_found', '未找到该用户的兴趣档案');
    return user;
  }

  function getProfile(adUid) {
    const user = requireProfileUser(adUid);
    const nowValue = nowMs();
    const interests = db
      .prepare('SELECT tag, score, updated_at FROM user_interests WHERE ad_uid = ?')
      .all(adUid)
      .map((row) => publicInterest(row, nowValue))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.tag.localeCompare(b.tag, 'zh-Hans-CN');
      });
    const events = db
      .prepare(
        `SELECT event_id AS eventId, event_type AS type, product_id AS productId,
                category, title, query, order_id AS orderId, occurred_at AS occurredAt, received_at AS receivedAt
           FROM behavior_events WHERE ad_uid = ?
          ORDER BY received_at DESC, id DESC LIMIT 30`,
      )
      .all(adUid)
      .map((row) => ({
        ...row,
        productId: row.productId === null ? null : Number(row.productId),
      }));
    const logs = db
      .prepare(
        `SELECT l.id, l.tag, l.action, l.delta, l.old_score AS oldScore,
                l.new_score AS newScore, l.admin_id AS adminId,
                COALESCE(a.display_name, a.username, '') AS adminName,
                l.note, l.created_at AS createdAt
           FROM interest_adjust_logs l
           LEFT JOIN platform_admins a ON a.id = l.admin_id
          WHERE l.ad_uid = ?
          ORDER BY l.id DESC LIMIT 60`,
      )
      .all(adUid)
      .map((row) => ({
        id: Number(row.id),
        tag: row.tag,
        action: row.action,
        actionLabel: ACTION_LABELS[row.action] || row.action,
        delta: round(Number(row.delta), 4),
        oldScore: round(Number(row.oldScore), 2),
        newScore: round(Number(row.newScore), 2),
        adminId: row.adminId === null ? null : Number(row.adminId),
        adminName: row.adminName,
        note: row.note,
        createdAt: row.createdAt,
      }));
    const recent = events[0] ? events[0].receivedAt : null;
    return {
      user: {
        adUid: user.adUid,
        wxUserId: user.id,
        nickname: user.nickname,
        avatarColor: user.avatarColor,
      },
      summary: {
        tagCount: interests.length,
        topTag: interests[0] ? interests[0].tag : null,
        topScore: interests[0] ? interests[0].score : 0,
        recentEventAt: recent,
      },
      interests,
      events,
      logs,
    };
  }

  function normalizeTag(raw) {
    if (typeof raw !== 'string') throw new MockError(400, 'invalid_request', '标签不能为空');
    const tag = raw.trim();
    if (!tag || tag.length > 40) {
      throw new MockError(400, 'invalid_request', '标签长度需为 1-40 个字符');
    }
    return tag;
  }

  function normalizeNote(raw) {
    if (raw === undefined || raw === null) return '';
    if (typeof raw !== 'string') throw new MockError(400, 'invalid_request', '备注必须是字符串');
    const note = raw.trim();
    if (note.length > 200) throw new MockError(400, 'invalid_request', '备注不能超过 200 个字符');
    return note;
  }

  function writeInterest(adUid, tag, newScore, nowIso) {
    const existing = db
      .prepare('SELECT tag FROM user_interests WHERE ad_uid = ? AND tag = ?')
      .get(adUid, tag);
    if (existing) {
      db.prepare(
        'UPDATE user_interests SET score = ?, updated_at = ? WHERE ad_uid = ? AND tag = ?',
      ).run(newScore, nowIso, adUid, tag);
    } else {
      db.prepare(
        'INSERT INTO user_interests (ad_uid, tag, score, updated_at) VALUES (?, ?, ?, ?)',
      ).run(adUid, tag, newScore, nowIso);
    }
  }

  function logManual(adUid, tag, action, delta, oldScore, newScore, adminId, note, nowIso) {
    db.prepare(
      `INSERT INTO interest_adjust_logs
        (ad_uid, tag, action, delta, old_score, new_score, admin_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      adUid,
      tag,
      action,
      round(delta, 4),
      round(oldScore, 4),
      round(newScore, 4),
      adminId,
      note,
      nowIso,
    );
  }

  function adjustInterest(adUid, input, adminId) {
    const user = requireProfileUser(adUid);
    const body = input && typeof input === 'object' ? input : {};
    const tag = normalizeTag(body.tag);
    if (body.mode !== 'set' && body.mode !== 'delta') {
      throw new MockError(400, 'invalid_request', 'mode 只能是 set 或 delta');
    }
    if (typeof body.value !== 'number' || !Number.isFinite(body.value)) {
      throw new MockError(400, 'invalid_request', '分值必须为数字');
    }
    if (body.mode === 'set' && (body.value < 0 || body.value > MAX_SCORE)) {
      throw new MockError(400, 'invalid_request', '设定分值必须在 0-1000 之间');
    }
    if (body.mode === 'delta' && (body.value < -MAX_SCORE || body.value > MAX_SCORE)) {
      throw new MockError(400, 'invalid_request', '增减量必须在 -1000 到 1000 之间');
    }
    const note = normalizeNote(body.note);
    const nowValue = nowMs();
    const nowIso = new Date(nowValue).toISOString();

    const result = runInTransaction(db, () => {
      const previous = db
        .prepare('SELECT score, updated_at FROM user_interests WHERE ad_uid = ? AND tag = ?')
        .get(adUid, tag);
      const oldEffective = previous
        ? effectiveScore(previous.score, previous.updated_at, nowValue)
        : 0;
      const rawNew = body.mode === 'set' ? body.value : oldEffective + body.value;
      const newScore = round(clampScore(rawNew), 2);
      writeInterest(adUid, tag, newScore, nowIso);
      const action = body.mode === 'set' ? 'manual_set' : 'manual_delta';
      logManual(adUid, tag, action, newScore - oldEffective, oldEffective, newScore, adminId, note, nowIso);
      return {
        tag,
        mode: body.mode,
        value: body.value,
        oldScore: round(oldEffective, 2),
        newScore,
      };
    });
    return { user: getProfile(user.adUid).user, ...result, profile: getProfile(user.adUid) };
  }

  function removeInterest(adUid, rawTag, adminId, note = '') {
    requireProfileUser(adUid);
    const tag = normalizeTag(rawTag);
    const safeNote = normalizeNote(note);
    const nowValue = nowMs();
    const nowIso = new Date(nowValue).toISOString();
    return runInTransaction(db, () => {
      const previous = db
        .prepare('SELECT score, updated_at FROM user_interests WHERE ad_uid = ? AND tag = ?')
        .get(adUid, tag);
      if (!previous) throw new MockError(404, 'interest_not_found', '该兴趣标签不存在');
      const oldEffective = effectiveScore(previous.score, previous.updated_at, nowValue);
      db.prepare('DELETE FROM user_interests WHERE ad_uid = ? AND tag = ?').run(adUid, tag);
      logManual(adUid, tag, 'remove', -oldEffective, oldEffective, 0, adminId, safeNote, nowIso);
      return { tag, removed: 1, oldScore: round(oldEffective, 2) };
    });
  }

  function resetInterests(adUid, adminId, note = '') {
    requireProfileUser(adUid);
    const safeNote = normalizeNote(note);
    const nowValue = nowMs();
    const nowIso = new Date(nowValue).toISOString();
    return runInTransaction(db, () => {
      const previousRows = db
        .prepare('SELECT tag, score, updated_at FROM user_interests WHERE ad_uid = ?')
        .all(adUid);
      db.prepare('DELETE FROM user_interests WHERE ad_uid = ?').run(adUid);
      for (const row of previousRows) {
        const oldEffective = effectiveScore(row.score, row.updated_at, nowValue);
        logManual(adUid, row.tag, 'reset', -oldEffective, oldEffective, 0, adminId, safeNote, nowIso);
      }
      return { removedTags: previousRows.length, removed: previousRows.length };
    });
  }

  return {
    bindAdvertiser,
    ingestEvents,
    listProfiles,
    getProfile,
    adjustInterest,
    removeInterest,
    resetInterests,
    findWxUserByAdUid,
    rights: Object.freeze({ HALF_LIFE_DAYS, MAX_SCORE, EVENT_WEIGHTS }),
  };
}

module.exports = {
  createInterestService,
  effectiveScore,
  EVENT_WEIGHTS,
  MAX_SCORE,
  HALF_LIFE_DAYS,
};
