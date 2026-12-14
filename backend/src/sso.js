import express from 'express';
import crypto from 'node:crypto';
import { db, metaGet } from './db.js';
import * as auth from './auth.js';

const AUD = 'practice';
const RESERVED_MS = 60 * 1000;
const REDEEM_TIMEOUT_MS = 5000;

export const sso = express.Router();

function metaOrEnv(metaKey, envName) {
  const v = metaGet(metaKey);
  if (v !== null) return v;
  return process.env[envName] || '';
}

export function resolveSsoConfig() {
  const secret = metaOrEnv('sso_secret', 'SSO_SECRET');
  const internal = metaOrEnv('sso_portal_internal_url', 'PORTAL_INTERNAL_URL').replace(/\/+$/, '');
  const publicUrl = metaOrEnv('sso_portal_public_url', 'PORTAL_PUBLIC_URL').replace(/\/+$/, '');
  const configured = Boolean(secret && internal);
  const enabled = metaOrEnv('sso_enabled', '') !== '0' && configured;
  return { secret, internal, publicUrl, configured, enabled, hasSecret: Boolean(secret) };
}

function ssoSecret() {
  return resolveSsoConfig().secret;
}

function portalInternalUrl() {
  return resolveSsoConfig().internal;
}

function portalPublicUrl() {
  return resolveSsoConfig().publicUrl;
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''), 'utf8');
  const right = Buffer.from(String(b ?? ''), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

const seenNonces = new Map();

function nonceReplay(nonce) {
  const now = Date.now();
  for (const [k, exp] of seenNonces) {
    if (exp <= now) seenNonces.delete(k);
  }
  return seenNonces.has(nonce);
}

function rememberNonce(nonce, expSeconds) {
  seenNonces.set(nonce, Math.max(Date.now(), expSeconds * 1000) + RESERVED_MS);
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function errorPage(res, status, message, extraHeaders = {}) {
  const portal = portalPublicUrl();
  const link = portal
    ? '<p class="back"><a href="' + esc(portal) + '">返回门户</a></p>'
    : '<p class="back">请联系门户管理员。</p>';
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cache-Control', 'no-store');
  for (const [name, value] of Object.entries(extraHeaders)) res.set(name, value);
  res.status(status).type('html').send(
    '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<meta name="referrer" content="no-referrer">\n<title>登录失败</title>\n' +
      '<style>body{font-family:system-ui,-apple-system,"PingFang SC",sans-serif;margin:0;padding:48px 20px;' +
      'background:#f7f7f8;color:#1f2328}main{max-width:520px;margin:0 auto;background:#fff;border-radius:12px;' +
      'padding:32px;box-shadow:0 1px 3px rgba(0,0,0,.08)}h1{font-size:20px;margin:0 0 12px}' +
      'p{line-height:1.7;margin:0 0 12px;color:#444}a{color:#0b62d6}</style>\n</head>\n<body>\n<main>\n' +
      '<h1>无法通过门户登录</h1>\n<p>' + esc(message) + '</p>\n' +
      '<p>请回到门户重新点击"音乐练习"，或使用用户名密码直接登录。</p>\n' + link +
      '\n</main>\n</body>\n</html>\n'
  );
}

function parseTicket(ticket) {
  if (typeof ticket !== 'string' || ticket.length === 0 || ticket.length > 4096) {
    return { status: 400, message: '登录票据缺失或格式不正确。' };
  }
  const parts = ticket.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { status: 400, message: '登录票据格式不正确。' };
  }
  const payloadB64 = parts[0];
  const expect = crypto.createHmac('sha256', ssoSecret()).update(payloadB64).digest('base64url');
  if (!safeEqual(parts[1], expect)) {
    return { status: 401, message: '登录票据签名无效。' };
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { status: 400, message: '登录票据内容损坏。' };
  }
  if (!payload || typeof payload !== 'object' || payload.v !== 1) {
    return { status: 400, message: '登录票据版本不受支持。' };
  }
  if (payload.aud !== AUD) {
    return { status: 401, message: '登录票据不属于本系统。' };
  }
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(payload.exp) || payload.exp < now) {
    return { status: 410, message: '登录票据已过期，请重新从门户进入。' };
  }
  if (typeof payload.nonce !== 'string' || payload.nonce.length < 8) {
    return { status: 400, message: '登录票据缺少随机数。' };
  }
  if (nonceReplay(payload.nonce)) {
    return { status: 409, message: '该登录票据已被使用，请重新从门户进入。' };
  }
  return { payload };
}

const REDEEM_MESSAGES = {
  400: '登录票据格式不正确。',
  401: '门户未能确认这次登录，请重新从门户进入。',
  409: '该登录票据已被使用，请重新从门户进入。',
  410: '登录票据已过期，请重新从门户进入。',
};

async function redeemTicket(ticket) {
  const base = portalInternalUrl();
  if (!base) {
    return { status: 503, message: '门户服务地址未配置，暂时无法登录。' };
  }
  let response;
  try {
    response = await fetch(base + '/internal/sso/redeem', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-system': AUD,
        'x-portal-secret': ssoSecret(),
      },
      body: JSON.stringify({ ticket }),
      signal: AbortSignal.timeout(REDEEM_TIMEOUT_MS),
    });
  } catch {
    return { status: 502, message: '无法连接门户校验票据，请稍后重试。' };
  }
  if (response.status !== 200) {
    return { status: response.status, message: REDEEM_MESSAGES[response.status] || '门户未能确认这次登录，请重新从门户进入。' };
  }
  let data;
  try {
    data = await response.json();
  } catch {
    return { status: 502, message: '门户返回了无法识别的响应。' };
  }
  if (!data || data.ok !== true) {
    return { status: 401, message: '门户未能确认这次登录，请重新从门户进入。' };
  }
  return { data };
}

function localUserId(data, payload) {
  const raw = data.local_user_id ?? payload.luid;
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const uid = Number(raw);
  return Number.isInteger(uid) && uid > 0 ? uid : null;
}

sso.get('/sso', async (req, res) => {
  if (!resolveSsoConfig().configured) {
    return errorPage(res, 503, '本系统未配置 SSO 密钥或门户地址，暂时无法通过门户登录。');
  }
  const parsed = parseTicket(typeof req.query.ticket === 'string' ? req.query.ticket : '');
  if (parsed.payload === undefined) {
    return errorPage(res, parsed.status, parsed.message);
  }
  const redeemed = await redeemTicket(req.query.ticket);
  if (redeemed.data === undefined) {
    return errorPage(res, redeemed.status, redeemed.message);
  }
  const uid = localUserId(redeemed.data, parsed.payload);
  const row = uid === null ? null : db.prepare('SELECT id, username FROM users WHERE id = ?').get(uid);
  if (!row) {
    return errorPage(res, 403, '本系统中没有与该门户账号绑定的账号，请联系管理员。');
  }
  rememberNonce(parsed.payload.nonce, parsed.payload.exp);
  auth.issueUserSession(res, row.id);
  res.set('Referrer-Policy', 'no-referrer');
  res.set('Cache-Control', 'no-store');
  res.redirect(302, '/');
});

function requirePortalSecret(req, res, next) {
  const secret = ssoSecret();
  if (!secret) {
    return res.status(503).json({ detail: '本系统未配置 SSO 密钥' });
  }
  if (!safeEqual(req.get('x-portal-secret'), secret)) {
    return res.status(401).json({ detail: '密钥错误' });
  }
  next();
}

sso.post('/internal/link', requirePortalSecret, (req, res) => {
  const body = req.body ?? {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (!username) {
    return res.status(400).json({ detail: '缺少 username' });
  }
  const row = db.prepare('SELECT id, username FROM users WHERE username = ?').get(username);
  if (!row) {
    return res.json({ found: false });
  }
  res.json({ found: true, local_user_id: String(row.id), name: row.username, account: row.username });
});

sso.post('/internal/verify', requirePortalSecret, (req, res) => {
  const body = req.body ?? {};
  const account = typeof body.account === 'string' ? body.account.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!account || !password) {
    return res.status(401).json({ detail: '账号或密码错误' });
  }
  const row = db.prepare('SELECT id, username, salt, password_hash FROM users WHERE username = ?').get(account);
  if (!row || !auth.verifyPassword(password, row.salt, row.password_hash)) {
    return res.status(401).json({ detail: '账号或密码错误' });
  }
  res.json({ ok: true, local_user_id: String(row.id), name: row.username, account: row.username });
});

sso.post('/internal/provision', requirePortalSecret, (req, res) => {
  const body = req.body ?? {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (!username) {
    return res.status(400).json({ detail: '缺少 username' });
  }
  const existing = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(username);
  if (existing) {
    if (existing.role === 'teacher') {
      return res.status(409).json({ detail: '用户名已被教师账号占用' });
    }
    return res.json({ ok: true, local_user_id: String(existing.id), created: false, account: existing.username });
  }
  const password = typeof body.password === 'string' && body.password ? body.password : crypto.randomBytes(18).toString('base64url');
  const salt = auth.newSalt();
  try {
    const info = db
      .prepare('INSERT INTO users (username, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(username, auth.hashPassword(password, salt), salt, 'student', Date.now());
    res.json({ ok: true, local_user_id: String(info.lastInsertRowid), created: true, account: username });
  } catch {
    const row = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(username);
    if (!row) {
      return res.status(500).json({ detail: '创建账号失败' });
    }
    if (row.role === 'teacher') {
      return res.status(409).json({ detail: '用户名已被教师账号占用' });
    }
    res.json({ ok: true, local_user_id: String(row.id), created: false, account: row.username });
  }
});
