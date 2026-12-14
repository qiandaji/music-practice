import crypto from 'node:crypto';
import { db, metaGet, metaSet } from './db.js';
import { config } from './config.js';

const USER_TTL_MS = 30 * 24 * 3600 * 1000;
const ADMIN_TTL_MS = 12 * 3600 * 1000;

export function getSessionSecret() {
  let s = config.sessionSecret;
  if (!s) {
    s = metaGet('session_secret');
    if (!s) {
      s = crypto.randomBytes(32).toString('hex');
      metaSet('session_secret', s);
    }
  }
  return s;
}

export function getAdminPassword() {
  let p = metaGet('admin_password');
  if (!p) {
    p = config.adminPassword;
    if (!p) {
      p = crypto.randomBytes(9).toString('base64url');
      metaSet('admin_password', p);
      console.log(`[auth] 未设置 ADMIN_PASSWORD，已生成初始管理员密码: ${p}（可通过环境变量 ADMIN_PASSWORD 指定）`);
    }
  }
  return p;
}

export function newSalt() {
  return crypto.randomBytes(16).toString('hex');
}

export function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

export function verifyPassword(password, salt, hash) {
  const a = Buffer.from(hashPassword(password, salt), 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyAdminPassword(password) {
  const a = Buffer.from(String(password));
  const b = Buffer.from(getAdminPassword());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sign(payload) {
  return crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
}

function issueCookie(res, name, data, maxAge) {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  const value = payload + '.' + sign(payload);
  res.cookie(name, value, { httpOnly: true, sameSite: 'lax', maxAge, path: '/' });
}

export function issueUserSession(res, uid) {
  issueCookie(res, 'mp_session', { uid, exp: Date.now() + USER_TTL_MS }, USER_TTL_MS);
}

export function issueAdminSession(res) {
  issueCookie(res, 'mp_admin', { exp: Date.now() + ADMIN_TTL_MS }, ADMIN_TTL_MS);
}

export function clearUserSession(res) {
  res.clearCookie('mp_session', { path: '/' });
}

export function clearAdminSession(res) {
  res.clearCookie('mp_admin', { path: '/' });
}

function verifyCookie(req, name) {
  const c = req.cookies?.[name];
  if (!c) return null;
  const i = c.lastIndexOf('.');
  if (i <= 0) return null;
  const payload = c.slice(0, i);
  const sig = c.slice(i + 1);
  const expect = sign(payload);
  if (sig.length !== expect.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof data.exp !== 'number' || data.exp <= Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function expiryError(row) {
  const now = Date.now();
  if (row.role === 'teacher') {
    if (row.expires_at !== null && row.expires_at <= now) {
      return { code: 'ACCOUNT_EXPIRED', message: '账号已过期' };
    }
    return null;
  }
  if (row.role === 'student' && row.teacher_id !== null && row.teacher_id !== undefined) {
    const teacher = db.prepare('SELECT expires_at FROM users WHERE id = ?').get(row.teacher_id);
    if (teacher && teacher.expires_at !== null && teacher.expires_at <= now) {
      return { code: 'GROUP_EXPIRED', message: '教师组已过期' };
    }
  }
  return null;
}

export function requireUser(req, res, next) {
  const data = verifyCookie(req, 'mp_session');
  if (!data || !Number.isInteger(data.uid)) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: '请先登录' } });
  }
  const row = db.prepare('SELECT id, username, role, teacher_id, expires_at FROM users WHERE id = ?').get(data.uid);
  if (!row) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: '请先登录' } });
  }
  const exp = expiryError(row);
  if (exp) {
    return res.status(403).json({ error: exp });
  }
  req.user = { id: row.id, username: row.username, role: row.role, teacherId: row.teacher_id };
  next();
}

export function requireTeacher(req, res, next) {
  requireUser(req, res, () => {
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: '需要教师身份' } });
    }
    next();
  });
}

export function hasAdminSession(req) {
  return Boolean(verifyCookie(req, 'mp_admin'));
}

export function requireAdmin(req, res, next) {
  if (!hasAdminSession(req)) {
    return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: '需要管理员登录' } });
  }
  next();
}
