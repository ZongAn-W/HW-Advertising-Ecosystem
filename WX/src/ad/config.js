'use strict';

const DEFAULT_AD_UID_SECRET = 'wx-ad-uid-dev-secret-2026';
const DEFAULT_ADMIN_USERNAME = 'admin';
const DEFAULT_ADMIN_PASSWORD = 'admin123456';
const DEFAULT_AD_REQUEST_TTL_MINUTES = 120;
const DEFAULT_AD_IMPRESSION_WINDOW_MINUTES = 30;
const DEFAULT_AD_PLATFORM_FEE_BPS = 1000;
const DEFAULT_AD_FREQUENCY_CAP = 2;
const DEFAULT_AD_FREQUENCY_WINDOW_HOURS = 24;
const DEFAULT_AD_HOLDOUT_PERCENT = 10;
const DEFAULT_AD_ATTRIBUTION_WINDOW_DAYS = 7;

const DEFAULT_MEMBERS = Object.freeze([
  Object.freeze({
    code: 'tb',
    name: '橙淘',
    type: 'ecommerce',
    contactName: '橙淘平台运营',
    key: 'tb',
    secret: 'tb-member-dev-secret-2026',
  }),
  Object.freeze({
    code: 'dy',
    name: '映刻',
    type: 'media',
    contactName: '映刻平台运营',
    key: 'dy',
    secret: 'dy-member-dev-secret-2026',
  }),
]);

function normalizeMembers(input) {
  const source = Array.isArray(input) && input.length > 0 ? input : DEFAULT_MEMBERS;
  const normalized = source.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`会员配置 #${index + 1} 无效`);
    const code = typeof item.code === 'string' ? item.code.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const type = typeof item.type === 'string' ? item.type.trim() : '';
    const contactName = typeof item.contactName === 'string' ? item.contactName.trim() : '';
    const key = typeof item.key === 'string' ? item.key.trim() : '';
    const secret = typeof item.secret === 'string' ? item.secret : '';
    if (!code || !/^[a-z][a-z0-9_-]{1,31}$/.test(code)) {
      throw new Error(`会员配置 #${index + 1} 的 code 无效`);
    }
    if (!name || name.length > 40) throw new Error(`会员 ${code} 的 name 无效`);
    if (type !== 'ecommerce' && type !== 'media') throw new Error(`会员 ${code} 的 type 无效`);
    if (contactName.length > 40) throw new Error(`会员 ${code} 的 contactName 过长`);
    if (!key || key.length > 64 || /\s/.test(key)) throw new Error(`会员 ${code} 的 key 无效`);
    if (secret.length < 16 || secret.length > 256) {
      throw new Error(`会员 ${code} 的 secret 长度必须在 16–256 个字符之间`);
    }
    return { code, name, type, contactName, key, secret };
  });

  const codes = new Set(normalized.map((item) => item.code));
  const keys = new Set(normalized.map((item) => item.key));
  if (normalized.length !== 2 || !codes.has('tb') || !codes.has('dy')) {
    throw new Error('广告平台必须配置 tb 与 dy 两个会员');
  }
  if (keys.size !== normalized.length) throw new Error('会员接入密钥 key 不能重复');
  const tb = normalized.find((item) => item.code === 'tb');
  const dy = normalized.find((item) => item.code === 'dy');
  if (tb.type !== 'ecommerce' || dy.type !== 'media') {
    throw new Error('会员 tb 必须为 ecommerce，会员 dy 必须为 media');
  }
  return normalized;
}

module.exports = {
  DEFAULT_AD_UID_SECRET,
  DEFAULT_ADMIN_USERNAME,
  DEFAULT_ADMIN_PASSWORD,
  DEFAULT_AD_REQUEST_TTL_MINUTES,
  DEFAULT_AD_IMPRESSION_WINDOW_MINUTES,
  DEFAULT_AD_PLATFORM_FEE_BPS,
  DEFAULT_AD_FREQUENCY_CAP,
  DEFAULT_AD_FREQUENCY_WINDOW_HOURS,
  DEFAULT_AD_HOLDOUT_PERCENT,
  DEFAULT_AD_ATTRIBUTION_WINDOW_DAYS,
  DEFAULT_MEMBERS,
  normalizeMembers,
};
