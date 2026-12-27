'use strict';

const crypto = require('node:crypto');

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

function safeEqualText(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function safeEqualHash(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  if (!/^[a-f0-9]{64}$/.test(left) || !/^[a-f0-9]{64}$/.test(right)) return false;
  return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

function hmacSha256Hex(secret, value) {
  return crypto
    .createHmac('sha256', String(secret))
    .update(String(value), 'utf8')
    .digest('hex');
}

// 由全局 unionid 稳定派生广告平台匿名标识：同一微信用户跨站点一致，但不可直接反推 unionid。
function deriveAdUid(unionid, secret) {
  if (typeof unionid !== 'string' || !unionid) return null;
  return `u_${hmacSha256Hex(secret, `ad_uid:${unionid}`).slice(0, 24)}`;
}

const SCRYPT_SALT_BYTES = 16;
const SCRYPT_KEY_BYTES = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEY_BYTES);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(expectedHex)) return false;
  let actual;
  try {
    actual = crypto.scryptSync(password, salt, SCRYPT_KEY_BYTES);
  } catch {
    return false;
  }
  const expected = Buffer.from(expectedHex, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
}

module.exports = {
  randomToken,
  sha256,
  sha256Buffer,
  safeEqualText,
  safeEqualHash,
  hmacSha256Hex,
  deriveAdUid,
  hashPassword,
  verifyPassword,
};
