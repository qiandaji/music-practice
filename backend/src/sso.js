import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

sso.post('/internal/ping', requirePortalSecret, (req, res) => {
  res.json({ ok: true, system: 'practice' });
});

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
  res.json({
    ok: true,
    local_user_id: String(row.id),
    name: row.username,
    account: row.username,
    phone: '',
    username: row.username,
  });
});

function normalizeInviteCode(raw) {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

function inviteInvalidReason(inv, now) {
  if (inv.expires_at !== null && inv.expires_at <= now) return '邀请码已过期';
  if (inv.used_count >= inv.max_uses) return '邀请码已用完';
  return '';
}

export function registerWithInviteCode({ username, password, inviteCode }) {
  if (typeof username !== 'string' || username.trim().length < 2 || username.trim().length > 24) {
    return { ok: false, status: 400, code: 'INVALID_USERNAME', message: '用户名长度需为 2–24 个字符' };
  }
  if (typeof password !== 'string' || password.length < 6) {
    return { ok: false, status: 400, code: 'WEAK_PASSWORD', message: '密码至少 6 位' };
  }
  const code = normalizeInviteCode(inviteCode);
  if (!code) {
    return { ok: false, status: 400, code: 'INVALID_INVITE', message: '邀请码无效' };
  }
  const uname = username.trim();
  const inv = db.prepare('SELECT * FROM invite_codes WHERE code = ?').get(code);
  if (!inv) return { ok: false, status: 400, code: 'INVALID_INVITE', message: '邀请码无效' };
  const invalidReason = inviteInvalidReason(inv, Date.now());
  if (invalidReason === '邀请码已过期') {
    return { ok: false, status: 400, code: 'INVITE_EXPIRED', message: invalidReason };
  }
  if (invalidReason) {
    return { ok: false, status: 400, code: 'INVITE_EXHAUSTED', message: invalidReason };
  }
  if (uname.toLowerCase() === 'admin' || db.prepare('SELECT id FROM users WHERE username = ?').get(uname)) {
    return { ok: false, status: 409, code: 'USERNAME_TAKEN', message: '用户名已被占用' };
  }
  const salt = auth.newSalt();
  const hash = auth.hashPassword(password, salt);
  const now = Date.now();
  const role = inv.kind === 'teacher' ? 'teacher' : 'student';
  const teacherId = role === 'student' ? inv.teacher_id : null;
  let userId;
  try {
    db.exec('BEGIN IMMEDIATE');
    const r = db.prepare('INSERT INTO users (username, password_hash, salt, role, teacher_id, expires_at, invite_quota, created_at) VALUES (?, ?, ?, ?, ?, NULL, 0, ?)')
      .run(uname, hash, salt, role, teacherId, now);
    userId = Number(r.lastInsertRowid);
    const upd = db.prepare('UPDATE invite_codes SET used_count = used_count + 1 WHERE id = ? AND used_count < max_uses').run(inv.id);
    if (upd.changes !== 1) {
      db.exec('ROLLBACK');
      return { ok: false, status: 400, code: 'INVITE_EXHAUSTED', message: '邀请码已用完' };
    }
    const cur = db.prepare('SELECT used_count FROM invite_codes WHERE id = ?').get(inv.id);
    if (cur && cur.used_count >= inv.max_uses) {
      db.prepare('DELETE FROM invite_codes WHERE id = ?').run(inv.id);
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  return { ok: true, status: 201, userId, username: uname, role, kind: role };
}

sso.post('/internal/invite/preview', requirePortalSecret, (req, res) => {
  const body = req.body ?? {};
  const code = normalizeInviteCode(body.code);
  if (!code) {
    return res.status(400).json({ detail: '缺少 code' });
  }
  const inv = db.prepare('SELECT * FROM invite_codes WHERE code = ?').get(code);
  if (!inv) {
    return res.json({ found: false });
  }
  const reason = inviteInvalidReason(inv, Date.now());
  const kind = inv.kind === 'teacher' ? 'teacher' : 'student';
  const out = {
    found: true,
    valid: !reason,
    reason,
    account_type: 'username',
    kind,
    identity_label: kind === 'teacher' ? '教师' : '学生',
  };
  if (inv.teacher_id !== null && inv.teacher_id !== undefined) {
    const teacher = db.prepare('SELECT username FROM users WHERE id = ?').get(inv.teacher_id);
    if (teacher) out.account_name = teacher.username;
  }
  res.json(out);
});

sso.post('/internal/invite/register', requirePortalSecret, (req, res) => {
  const body = req.body ?? {};
  const result = registerWithInviteCode({
    username: body.username,
    password: body.password,
    inviteCode: body.code,
  });
  if (!result.ok) {
    return res.status(result.status).json({ detail: result.message });
  }
  res.json({
    ok: true,
    local_user_id: String(result.userId),
    account: result.username,
    name: result.username,
    kind: result.kind,
    role: result.role,
  });
});

sso.post('/internal/provision', requirePortalSecret, (req, res) => {
  const body = req.body ?? {};
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (!username) {
    return res.status(400).json({ detail: '缺少 username' });
  }
  if (username.toLowerCase() === 'admin') {
    return res.status(409).json({ detail: '用户名为系统保留' });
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

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(date.getUTCFullYear(), 1980);
  const time = ((date.getUTCHours() & 0x1f) << 11) | ((date.getUTCMinutes() & 0x3f) << 5) | ((Math.floor(date.getUTCSeconds() / 2)) & 0x1f);
  const day = (((year - 1980) & 0x7f) << 9) | (((date.getUTCMonth() + 1) & 0xf) << 5) | (date.getUTCDate() & 0x1f);
  return { time, day };
}

function buildZip(entries, now) {
  const { time, day } = dosDateTime(now);
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(day, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);

    offset += local.length + data.length;
  }
  const centralOffset = offset;
  const centralSize = centrals.reduce((sum, buf) => sum + buf.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

sso.get('/internal/backup', requirePortalSecret, (req, res) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'practice-backup-'));
  try {
    const snapshotPath = path.join(tmpDir, 'music-practice.db');
    db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
    const dbBuffer = fs.readFileSync(snapshotPath);
    const now = new Date();
    const manifest = Buffer.from(
      JSON.stringify({
        format: 'gudong-system-backup/1',
        system: 'practice',
        created_at: now.toISOString(),
        db: 'music-practice.db',
      }),
      'utf8'
    );
    const zip = buildZip(
      [
        { name: 'music-practice.db', data: dbBuffer },
        { name: 'manifest.json', data: manifest },
      ],
      now
    );
    const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15);
    const filename = 'practice-backup-' + stamp.slice(0, 8) + '-' + stamp.slice(9, 15) + '.zip';
    res.set('Content-Type', 'application/zip');
    res.set('Content-Disposition', 'attachment; filename="' + filename + '"');
    res.set('Cache-Control', 'no-store');
    res.send(zip);
  } catch {
    res.status(500).json({ detail: '备份生成失败' });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
