'use strict';

const MAX_BODY_BYTES = 16 * 1024;

class MockError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.name = 'MockError';
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function sendJson(res, status, payload, headers = {}) {
  if (res.headersSent) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.statusCode = status;
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', body.length);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

function sendHtml(res, status, html, headers = {}) {
  if (res.headersSent) return;
  const body = Buffer.from(html, 'utf8');
  res.statusCode = status;
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Length', body.length);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sendRedirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(
    `<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><title>正在跳转</title><a href="${escapeHtml(location)}">继续前往授权应用</a></html>`,
  );
}

async function readRawBody(req, limit = MAX_BODY_BYTES) {
  const declared = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(declared) && declared > limit) {
    throw new MockError(413, 'invalid_request', '请求内容过大');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new MockError(413, 'invalid_request', '请求内容过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readBodyText(req, limit = MAX_BODY_BYTES) {
  return (await readRawBody(req, limit)).toString('utf8');
}

async function readJsonBody(req, { allowEmpty = false, limit = MAX_BODY_BYTES } = {}) {
  const text = (await readBodyText(req, limit)).trim();
  if (!text) {
    if (allowEmpty) return {};
    throw new MockError(400, 'invalid_request', '请求内容不能为空');
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new MockError(400, 'invalid_request', '请求内容不是有效的 JSON');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new MockError(400, 'invalid_request', '请求内容格式不正确');
  }
  return data;
}

async function readFormBody(req) {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/x-www-form-urlencoded') {
    throw new MockError(
      400,
      'invalid_request',
      'Content-Type 必须为 application/x-www-form-urlencoded',
    );
  }
  const text = await readBodyText(req);
  return new URLSearchParams(text);
}

function parseCookies(header) {
  const cookies = Object.create(null);
  if (typeof header !== 'string') return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name || Object.prototype.hasOwnProperty.call(cookies, name)) continue;
    let value = part.slice(index + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      // 保留原始值
    }
    cookies[name] = value;
  }
  return cookies;
}

module.exports = {
  MAX_BODY_BYTES,
  MockError,
  positiveNumber,
  sendJson,
  sendHtml,
  escapeHtml,
  sendRedirect,
  readRawBody,
  readBodyText,
  readJsonBody,
  readFormBody,
  parseCookies,
};
