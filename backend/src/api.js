import express from 'express';
import crypto from 'node:crypto';
import { db, metaSet } from './db.js';
import * as auth from './auth.js';
import * as music from './music.js';
import { parseMusicXml } from './musicxml.js';
import { resolveSsoConfig, registerWithInviteCode } from './sso.js';

export const api = express.Router();

const TOKEN_TTL_MS = 2 * 3600 * 1000;
const INVITE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MODES = ['staff', 'chord', 'scale', 'interval', 'recognize'];

function fail(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function issueToken(payload) {
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return p + '.' + auth.sign(p);
}

function verifyToken(token) {
  if (typeof token !== 'string') return { error: 'TOKEN_INVALID' };
  const i = token.lastIndexOf('.');
  if (i <= 0) return { error: 'TOKEN_INVALID' };
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expect = auth.sign(payload);
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) {
    return { error: 'TOKEN_INVALID' };
  }
  let data;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString());
  } catch {
    return { error: 'TOKEN_INVALID' };
  }
  if (!data || typeof data.exp !== 'number' || !Array.isArray(data.questions)) return { error: 'TOKEN_INVALID' };
  if (data.exp <= Date.now()) return { error: 'TOKEN_EXPIRED' };
  return { data };
}

function adminInviteToJson(r) {
  return {
    id: r.id,
    code: r.code,
    kind: r.kind,
    teacherId: r.teacher_id,
    maxUses: r.max_uses,
    usedCount: r.used_count,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  };
}

function teacherInviteToJson(r) {
  return {
    id: r.id,
    code: r.code,
    maxUses: r.max_uses,
    usedCount: r.used_count,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  };
}

function parseSettings(s) {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

function parseJsonField(s) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

function validateBankIds(bankIds) {
  if (!Array.isArray(bankIds) || bankIds.length < 1 || bankIds.length > 20) {
    return { error: { code: 'BAD_SETTINGS', message: 'bankIds 必须是 1–20 个不重复整数' } };
  }
  const ids = [];
  for (const x of bankIds) {
    if (!Number.isInteger(x) || x < 1 || ids.includes(x)) {
      return { error: { code: 'BAD_SETTINGS', message: 'bankIds 必须是 1–20 个不重复整数' } };
    }
    ids.push(x);
  }
  return { bankIds: ids };
}

function validateModeSettings(mode, settings) {
  const s = settings ?? {};
  const count = s.count ?? 10;
  if (!Number.isInteger(count) || count < 5 || count > 20) {
    return { error: { code: 'BAD_SETTINGS', message: 'count 必须是 5–20 的整数' } };
  }
  if (mode === 'staff') {
    const difficulty = s.difficulty ?? 'basic';
    if (!['basic', 'entry', 'advanced'].includes(difficulty)) {
      return { error: { code: 'BAD_SETTINGS', message: 'difficulty 无效' } };
    }
    return { normalized: { count, difficulty } };
  }
  if (mode === 'chord') {
    const valid = new Set(music.CHORD_QUALITIES.map((q) => q.suffix));
    let qualities = null;
    if (s.qualities !== undefined && s.qualities !== null) {
      const q = s.qualities;
      if (!Array.isArray(q) || q.length === 0) {
        return { error: { code: 'BAD_SETTINGS', message: 'qualities 不能为空' } };
      }
      for (const x of q) {
        if (typeof x !== 'string' || !valid.has(x)) {
          return { error: { code: 'BAD_SETTINGS', message: 'qualities 含非法值' } };
        }
      }
      qualities = [...new Set(q)];
    }
    return { normalized: qualities ? { count, qualities } : { count } };
  }
  if (mode === 'scale') {
    const valid = new Set(music.SCALE_CATEGORIES);
    let categories = null;
    if (s.categories !== undefined && s.categories !== null) {
      const c = s.categories;
      if (!Array.isArray(c) || c.length === 0) {
        return { error: { code: 'BAD_SETTINGS', message: 'categories 不能为空' } };
      }
      for (const x of c) {
        if (typeof x !== 'string' || !valid.has(x)) {
          return { error: { code: 'BAD_SETTINGS', message: 'categories 含非法值' } };
        }
      }
      categories = [...new Set(c)];
    }
    return { normalized: categories ? { count, categories } : { count } };
  }
  if (mode === 'recognize') {
    const type = s.type ?? 'interval';
    if (!['interval', 'triad', 'seventh'].includes(type)) {
      return { error: { code: 'BAD_SETTINGS', message: 'recognize type 无效' } };
    }
    if (type === 'interval') {
      const difficulty = s.difficulty ?? 'basic';
      if (!['basic', 'entry', 'advanced'].includes(difficulty)) {
        return { error: { code: 'BAD_SETTINGS', message: 'difficulty 无效' } };
      }
      return { normalized: { count, type, difficulty } };
    }
    return { normalized: { count, type } };
  }
  const difficulty = s.difficulty ?? 'basic';
  if (!['basic', 'entry', 'advanced'].includes(difficulty)) {
    return { error: { code: 'BAD_SETTINGS', message: 'difficulty 无效' } };
  }
  return { normalized: { count, difficulty } };
}

function generateQuestions(mode, normalized) {
  if (mode === 'staff') return music.generateStaffQuestions(normalized.count, normalized.difficulty);
  if (mode === 'chord') return music.generateChordQuestions(normalized.count, normalized.qualities ?? null);
  if (mode === 'scale') return music.generateScaleQuestions(normalized.count, normalized.categories ?? null);
  if (mode === 'recognize') return music.generateRecognizeQuestions(normalized.count, normalized.type, normalized.difficulty ?? 'basic');
  return music.generateIntervalQuestions(normalized.count, normalized.difficulty);
}

function byModeStats(userId) {
  const byModeStmt = db.prepare('SELECT SUM(total_notes) AS t, SUM(correct_notes) AS c, SUM(duration_ms) AS d FROM exercises WHERE user_id = ? AND mode = ?');
  const byMode = {};
  for (const mode of MODES) {
    const m = byModeStmt.get(userId, mode);
    const mt = m.t ?? 0;
    const mc = m.c ?? 0;
    byMode[mode] = mt > 0
      ? { totalNotes: mt, correctNotes: mc, accuracy: mc / mt, durationMs: m.d ?? 0 }
      : null;
  }
  return byMode;
}

function exerciseToJson(r) {
  return {
    id: r.id,
    mode: r.mode,
    settings: parseSettings(r.settings),
    totalNotes: r.total_notes,
    correctNotes: r.correct_notes,
    durationMs: r.duration_ms,
    createdAt: r.created_at,
  };
}

function wrongAnswerStudentJson(r) {
  const q = parseJsonField(r.question);
  return {
    id: r.id,
    mode: r.mode,
    prompt: q.prompt,
    answer: q.answer,
    wrongNotes: parseJsonField(r.wrong_notes),
    createdAt: r.created_at,
  };
}

function wrongAnswerTeacherJson(r) {
  const q = parseJsonField(r.question);
  return {
    id: r.id,
    userId: r.user_id,
    username: r.username,
    mode: r.mode,
    prompt: q.prompt,
    answer: q.answer,
    wrongNotes: parseJsonField(r.wrong_notes),
    createdAt: r.created_at,
  };
}

api.get('/health', (req, res) => res.json({ ok: true }));

api.post('/auth/register', (req, res) => {
  const { username, password, inviteCode } = req.body ?? {};
  const result = registerWithInviteCode({ username, password, inviteCode });
  if (!result.ok) {
    return fail(res, result.status, result.code, result.message);
  }
  auth.issueUserSession(res, result.userId);
  res.status(201).json({ user: { id: result.userId, username: result.username, role: result.role } });
});

api.post('/auth/login', (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return fail(res, 401, 'INVALID_CREDENTIALS', '用户名或密码错误');
  }
  const uname = username.trim();
  if (uname === 'admin') {
    if (!auth.verifyAdminPassword(password)) {
      return fail(res, 401, 'INVALID_CREDENTIALS', '用户名或密码错误');
    }
    auth.clearUserSession(res);
    auth.issueAdminSession(res);
    return res.json({ user: { id: null, username: 'admin', role: 'admin' } });
  }
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(uname);
  if (!row || !auth.verifyPassword(password, row.salt, row.password_hash)) {
    return fail(res, 401, 'INVALID_CREDENTIALS', '用户名或密码错误');
  }
  if (row.role === 'teacher' && row.expires_at !== null && row.expires_at <= Date.now()) {
    return fail(res, 403, 'ACCOUNT_EXPIRED', '账号已过期');
  }
  if (row.role === 'student' && row.teacher_id !== null && row.teacher_id !== undefined) {
    const teacher = db.prepare('SELECT expires_at FROM users WHERE id = ?').get(row.teacher_id);
    if (teacher && teacher.expires_at !== null && teacher.expires_at <= Date.now()) {
      return fail(res, 403, 'GROUP_EXPIRED', '教师组已过期');
    }
  }
  auth.clearAdminSession(res);
  auth.issueUserSession(res, row.id);
  res.json({ user: { id: row.id, username: row.username, role: row.role } });
});

api.post('/auth/logout', (req, res) => {
  auth.clearUserSession(res);
  auth.clearAdminSession(res);
  res.json({ ok: true });
});

api.get('/auth/me', (req, res) => {
  if (auth.hasAdminSession(req)) {
    return res.json({ user: { id: null, username: 'admin', role: 'admin' } });
  }
  auth.requireUser(req, res, () => {
    res.json({ user: { id: req.user.id, username: req.user.username, role: req.user.role } });
  });
});

api.post('/auth/password', auth.requireUser, (req, res) => {
  const { oldPassword, newPassword } = req.body ?? {};
  const row = db.prepare('SELECT password_hash, salt FROM users WHERE id = ?').get(req.user.id);
  if (!row || typeof oldPassword !== 'string' || !auth.verifyPassword(oldPassword, row.salt, row.password_hash)) {
    return fail(res, 400, 'OLD_PASSWORD_WRONG', '原密码错误');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    return fail(res, 400, 'WEAK_PASSWORD', '密码至少 6 位');
  }
  const salt = auth.newSalt();
  const hash = auth.hashPassword(newPassword, salt);
  db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, req.user.id);
  res.json({ ok: true });
});

api.get('/auth/sso-status', (req, res) => {
  const cfg = resolveSsoConfig();
  res.json({ enabled: cfg.enabled && Boolean(cfg.publicUrl), portalUrl: cfg.publicUrl || null });
});

api.post('/admin/login', (req, res) => {
  const { password } = req.body ?? {};
  if (typeof password !== 'string' || !auth.verifyAdminPassword(password)) {
    return fail(res, 401, 'INVALID_CREDENTIALS', '管理员密码错误');
  }
  auth.issueAdminSession(res);
  res.json({ ok: true });
});

api.post('/admin/logout', (req, res) => {
  auth.clearAdminSession(res);
  res.json({ ok: true });
});

api.post('/admin/password', auth.requireAdmin, (req, res) => {
  const { oldPassword, newPassword } = req.body ?? {};
  if (typeof oldPassword !== 'string' || !auth.verifyAdminPassword(oldPassword)) {
    return fail(res, 400, 'OLD_PASSWORD_WRONG', '原密码错误');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    return fail(res, 400, 'WEAK_PASSWORD', '密码至少 6 位');
  }
  metaSet('admin_password', newPassword);
  res.json({ ok: true });
});

function generateInviteCode() {
  for (;;) {
    let s = '';
    for (let i = 0; i < 8; i++) s += INVITE_CHARSET[crypto.randomInt(INVITE_CHARSET.length)];
    if (!db.prepare('SELECT id FROM invite_codes WHERE code = ?').get(s)) return s;
  }
}

api.get('/admin/invite-codes', auth.requireAdmin, (req, res) => {
  db.prepare('DELETE FROM invite_codes WHERE used_count >= max_uses OR (expires_at IS NOT NULL AND expires_at <= ?)').run(Date.now());
  const rows = db.prepare('SELECT * FROM invite_codes ORDER BY created_at DESC, id DESC').all();
  res.json({ codes: rows.map(adminInviteToJson) });
});

api.post('/admin/invite-codes', auth.requireAdmin, (req, res) => {
  const { maxUses, expiresAt, kind } = req.body ?? {};
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) {
    return fail(res, 400, 'BAD_REQUEST', 'maxUses 必须是 1–10000 的整数');
  }
  if (!(expiresAt === null || expiresAt === undefined || Number.isFinite(expiresAt))) {
    return fail(res, 400, 'BAD_REQUEST', 'expiresAt 必须是毫秒时间戳或 null');
  }
  const codeKind = kind === undefined || kind === null ? 'student' : kind;
  if (codeKind !== 'student' && codeKind !== 'teacher') {
    return fail(res, 400, 'BAD_REQUEST', 'kind 只能是 student 或 teacher');
  }
  const exp = expiresAt === null || expiresAt === undefined ? null : expiresAt;
  const now = Date.now();
  const code = generateInviteCode();
  const r = db.prepare('INSERT INTO invite_codes (code, kind, teacher_id, max_uses, used_count, expires_at, created_at) VALUES (?, ?, NULL, ?, 0, ?, ?)')
    .run(code, codeKind, maxUses, exp, now);
  res.status(201).json({
    code: { id: Number(r.lastInsertRowid), code, kind: codeKind, teacherId: null, maxUses, usedCount: 0, expiresAt: exp, createdAt: now },
  });
});

api.delete('/admin/invite-codes/:id', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, 404, 'NOT_FOUND', '邀请码不存在');
  const r = db.prepare('DELETE FROM invite_codes WHERE id = ?').run(id);
  if (r.changes !== 1) return fail(res, 404, 'NOT_FOUND', '邀请码不存在');
  res.json({ ok: true });
});

api.get('/admin/teachers', auth.requireAdmin, (req, res) => {
  const rows = db.prepare(`SELECT u.id, u.username, u.created_at, u.expires_at, u.invite_quota,
      (SELECT COUNT(*) FROM users s WHERE s.role = 'student' AND s.teacher_id = u.id) AS student_count
    FROM users u WHERE u.role = 'teacher' ORDER BY u.id ASC`).all();
  res.json({
    teachers: rows.map((t) => ({
      id: t.id,
      username: t.username,
      createdAt: t.created_at,
      expiresAt: t.expires_at,
      inviteQuota: t.invite_quota,
      studentCount: t.student_count,
    })),
  });
});

api.put('/admin/teachers/:teacherId', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.teacherId);
  if (!Number.isInteger(id)) return fail(res, 404, 'USER_NOT_FOUND', '用户不存在');
  const { expiresAt, inviteQuota } = req.body ?? {};
  if (!(expiresAt === null || Number.isFinite(expiresAt))) {
    return fail(res, 400, 'BAD_REQUEST', 'expiresAt 必须是毫秒时间戳或 null');
  }
  if (!Number.isInteger(inviteQuota) || inviteQuota < 0) {
    return fail(res, 400, 'BAD_REQUEST', 'inviteQuota 必须是大于等于 0 的整数');
  }
  const teacher = db.prepare("SELECT id, username, created_at FROM users WHERE id = ? AND role = 'teacher'").get(id);
  if (!teacher) return fail(res, 404, 'USER_NOT_FOUND', '用户不存在');
  db.prepare('UPDATE users SET expires_at = ?, invite_quota = ? WHERE id = ?').run(expiresAt, inviteQuota, id);
  const studentCount = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'student' AND teacher_id = ?").get(id).c;
  res.json({
    teacher: {
      id: teacher.id,
      username: teacher.username,
      createdAt: teacher.created_at,
      expiresAt,
      inviteQuota,
      studentCount,
    },
  });
});

api.get('/admin/stats', auth.requireAdmin, (req, res) => {
  const users = db.prepare('SELECT id, username, role, teacher_id, expires_at, invite_quota, created_at FROM users ORDER BY id ASC').all();
  const usersJson = users.map((u) => {
    const agg = db.prepare('SELECT SUM(duration_ms) AS d, SUM(total_notes) AS t, SUM(correct_notes) AS c FROM exercises WHERE user_id = ?').get(u.id);
    const totalNotes = agg.t ?? 0;
    const correctNotes = agg.c ?? 0;
    return {
      id: u.id,
      username: u.username,
      role: u.role,
      teacherId: u.teacher_id,
      expiresAt: u.role === 'teacher' ? u.expires_at : null,
      inviteQuota: u.role === 'teacher' ? u.invite_quota : 0,
      createdAt: u.created_at,
      totalDurationMs: agg.d ?? 0,
      totalNotes,
      correctNotes,
      accuracy: totalNotes > 0 ? correctNotes / totalNotes : null,
      byMode: byModeStats(u.id),
    };
  });
  res.json({ users: usersJson });
});

api.get('/admin/stats/:userId', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.userId);
  const u = db.prepare('SELECT id, username, role, teacher_id FROM users WHERE id = ?').get(id);
  if (!u) return fail(res, 404, 'NOT_FOUND', '用户不存在');
  const rows = db.prepare('SELECT * FROM exercises WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(id);
  res.json({
    user: { id: u.id, username: u.username, role: u.role, teacherId: u.teacher_id },
    exercises: rows.map(exerciseToJson),
  });
});

api.delete('/admin/stats', auth.requireAdmin, (req, res) => {
  const r = db.prepare('DELETE FROM exercises').run();
  res.json({ ok: true, deleted: Number(r.changes) });
});

api.delete('/admin/bank-questions/:id', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, 404, 'QUESTION_NOT_FOUND', '题目不存在');
  try {
    db.exec('BEGIN IMMEDIATE');
    const q = db.prepare('SELECT id FROM bank_questions WHERE id = ?').get(id);
    if (!q) {
      db.exec('ROLLBACK');
      return fail(res, 404, 'QUESTION_NOT_FOUND', '题目不存在');
    }
    db.prepare('DELETE FROM assignments WHERE bank_question_id = ?').run(id);
    db.prepare('DELETE FROM bank_questions WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  res.json({ ok: true });
});

function validHttpUrlOrEmpty(s) {
  return typeof s === 'string' && (s === '' || /^https?:\/\//.test(s));
}

api.get('/admin/settings/sso', auth.requireAdmin, (req, res) => {
  const cfg = resolveSsoConfig();
  res.json({
    enabled: cfg.enabled,
    hasSecret: cfg.hasSecret,
    portalInternalUrl: cfg.internal || null,
    portalPublicUrl: cfg.publicUrl || null,
  });
});

api.put('/admin/settings/sso', auth.requireAdmin, (req, res) => {
  const b = req.body ?? {};
  if (typeof b.enabled !== 'boolean') {
    return fail(res, 400, 'BAD_SETTINGS', 'enabled 必须是布尔值');
  }
  const internal = typeof b.portalInternalUrl === 'string' ? b.portalInternalUrl.trim() : null;
  const publicUrl = typeof b.portalPublicUrl === 'string' ? b.portalPublicUrl.trim() : null;
  if (internal === null || !validHttpUrlOrEmpty(internal)) {
    return fail(res, 400, 'BAD_SETTINGS', '门户内网地址必须是 http(s) 地址或留空');
  }
  if (publicUrl === null || !validHttpUrlOrEmpty(publicUrl)) {
    return fail(res, 400, 'BAD_SETTINGS', '门户公网地址必须是 http(s) 地址或留空');
  }
  if (b.secret !== undefined && b.secret !== null) {
    if (typeof b.secret !== 'string') {
      return fail(res, 400, 'BAD_SETTINGS', '密钥必须是字符串');
    }
    if (b.secret !== '' && b.secret.length < 8) {
      return fail(res, 400, 'BAD_SETTINGS', '密钥至少 8 位');
    }
  }
  metaSet('sso_enabled', b.enabled ? '1' : '0');
  metaSet('sso_portal_internal_url', internal);
  metaSet('sso_portal_public_url', publicUrl);
  if (b.secret !== undefined && b.secret !== null) {
    metaSet('sso_secret', b.secret);
  }
  const cfg = resolveSsoConfig();
  res.json({
    ok: true,
    enabled: cfg.enabled,
    hasSecret: cfg.hasSecret,
    portalInternalUrl: cfg.internal || null,
    portalPublicUrl: cfg.publicUrl || null,
  });
});

function describeFetchError(e) {
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return '请求超时（5 秒）';
  const code = e && e.cause && e.cause.code;
  if (code) return '连接失败（' + code + '）';
  return '连接失败（' + (e && e.message ? e.message : '未知错误') + '）';
}

async function readPortalDetail(res) {
  try {
    const j = await res.json();
    if (j && typeof j.detail === 'string') return j.detail;
    return typeof j === 'string' ? j : JSON.stringify(j ?? '');
  } catch {
    return '';
  }
}

api.post('/admin/settings/sso/test', auth.requireAdmin, async (req, res) => {
  const b = req.body ?? {};
  const cfg = resolveSsoConfig();
  let internal;
  if (b.portalInternalUrl === undefined || b.portalInternalUrl === null) internal = cfg.internal;
  else if (typeof b.portalInternalUrl === 'string') internal = b.portalInternalUrl.trim().replace(/\/+$/, '');
  else return fail(res, 400, 'BAD_SETTINGS', '门户内网地址必须是 http(s) 地址');
  if (!internal || !/^https?:\/\//.test(internal)) {
    return fail(res, 400, 'BAD_SETTINGS', '请先填写合法的门户内网地址（http(s)）');
  }
  const secret = typeof b.secret === 'string' && b.secret !== '' ? b.secret : cfg.secret;
  if (!secret) return fail(res, 400, 'BAD_SETTINGS', '请先填写通信密钥');
  const signal = AbortSignal.timeout(5000);
  try {
    const health = await fetch(internal + '/healthz', { method: 'GET', signal });
    if (!health.ok) {
      return res.json({ ok: false, message: '门户内网地址可访问，但健康检查失败（HTTP ' + health.status + '）' });
    }
  } catch (e) {
    return res.json({ ok: false, message: '无法连接门户内网地址：' + describeFetchError(e) });
  }
  let redeem;
  try {
    redeem = await fetch(internal + '/internal/sso/redeem', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-System': 'practice', 'X-Portal-Secret': secret },
      body: JSON.stringify({ ticket: '' }),
      signal,
    });
  } catch (e) {
    return res.json({ ok: false, message: '门户健康检查通过，但调用票据兑换接口失败：' + describeFetchError(e) });
  }
  if (redeem.status === 400) {
    return res.json({ ok: true, message: '连接成功：门户可达，通信密钥校验通过' });
  }
  const detail = await readPortalDetail(redeem);
  const suffix = detail ? '：' + detail : '';
  if (redeem.status === 401) {
    if (detail.includes('密钥')) return res.json({ ok: false, message: '门户可达，但通信密钥不正确' });
    if (detail.includes('未接入')) return res.json({ ok: false, message: '门户可达，但门户尚未配置系统编码 practice' });
    return res.json({ ok: false, message: '门户可达，但认证失败（HTTP 401' + suffix + '）' });
  }
  if (redeem.status === 404) {
    return res.json({ ok: false, message: '门户可达，但未找到 /internal/sso/redeem 接口（请检查内网地址是否指向门户服务）' });
  }
  return res.json({ ok: false, message: '门户可达，但接口返回异常（HTTP ' + redeem.status + suffix + '）' });
});

api.delete('/admin/users/:userId/exercises', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.userId);
  if (!Number.isInteger(id)) return fail(res, 404, 'USER_NOT_FOUND', '用户不存在');
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!u) return fail(res, 404, 'USER_NOT_FOUND', '用户不存在');
  const r = db.prepare('DELETE FROM exercises WHERE user_id = ?').run(id);
  res.json({ ok: true, deleted: Number(r.changes) });
});

api.delete('/admin/users/:userId', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.userId);
  if (!Number.isInteger(id)) return fail(res, 404, 'USER_NOT_FOUND', '用户不存在');
  try {
    db.exec('BEGIN IMMEDIATE');
    const u = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id);
    if (!u) {
      db.exec('ROLLBACK');
      return fail(res, 404, 'USER_NOT_FOUND', '用户不存在');
    }
    if (u.role === 'teacher') {
      db.prepare('UPDATE users SET teacher_id = NULL WHERE teacher_id = ?').run(id);
      db.prepare('DELETE FROM invite_codes WHERE teacher_id = ?').run(id);
      db.prepare('DELETE FROM assignments WHERE teacher_id = ? OR student_id = ?').run(id, id);
    } else {
      db.prepare('DELETE FROM assignments WHERE student_id = ?').run(id);
    }
    db.prepare('DELETE FROM exercises WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  res.json({ ok: true });
});

function assignmentItem(row, bq) {
  if (row.kind === 'plan') {
    return { id: row.id, kind: 'plan', mode: row.mode, settings: parseSettings(row.settings) };
  }
  return { id: row.id, kind: 'bank', bankQuestionId: row.bank_question_id, mode: bq.mode, prompt: parseJsonField(bq.prompt) };
}

function fetchAssignmentItems(whereSql, params) {
  const rows = db.prepare(`SELECT a.* FROM assignments a WHERE ${whereSql} ORDER BY a.position ASC, a.id ASC`).all(...params);
  const qStmt = db.prepare('SELECT mode, prompt FROM bank_questions WHERE id = ?');
  return rows.map((r) => {
    const bq = r.kind === 'bank' ? qStmt.get(r.bank_question_id) : null;
    return assignmentItem(r, bq);
  });
}

api.get('/teacher/invite-codes', auth.requireTeacher, (req, res) => {
  const rows = db.prepare("SELECT * FROM invite_codes WHERE kind = 'student' AND teacher_id = ? ORDER BY created_at DESC, id DESC").all(req.user.id);
  res.json({ codes: rows.map(teacherInviteToJson) });
});

api.post('/teacher/invite-codes', auth.requireTeacher, (req, res) => {
  const { maxUses, expiresAt } = req.body ?? {};
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) {
    return fail(res, 400, 'BAD_REQUEST', 'maxUses 必须是 1–10000 的整数');
  }
  if (!(expiresAt === null || expiresAt === undefined || Number.isFinite(expiresAt))) {
    return fail(res, 400, 'BAD_REQUEST', 'expiresAt 必须是毫秒时间戳或 null');
  }
  const exp = expiresAt === null || expiresAt === undefined ? null : expiresAt;
  const me = db.prepare('SELECT invite_quota FROM users WHERE id = ?').get(req.user.id);
  if (!me || me.invite_quota <= 0) return fail(res, 403, 'QUOTA_EXCEEDED', '邀请码配额不足');
  const code = generateInviteCode();
  const now = Date.now();
  let inviteQuota;
  try {
    db.exec('BEGIN IMMEDIATE');
    const upd = db.prepare('UPDATE users SET invite_quota = invite_quota - 1 WHERE id = ? AND invite_quota > 0').run(req.user.id);
    if (upd.changes !== 1) {
      db.exec('ROLLBACK');
      return fail(res, 403, 'QUOTA_EXCEEDED', '邀请码配额不足');
    }
    const r = db.prepare("INSERT INTO invite_codes (code, kind, teacher_id, max_uses, used_count, expires_at, created_at) VALUES (?, 'student', ?, ?, 0, ?, ?)")
      .run(code, req.user.id, maxUses, exp, now);
    inviteQuota = db.prepare('SELECT invite_quota FROM users WHERE id = ?').get(req.user.id).invite_quota;
    db.exec('COMMIT');
    res.status(201).json({
      code: { id: Number(r.lastInsertRowid), code, maxUses, usedCount: 0, expiresAt: exp, createdAt: now },
      inviteQuota,
    });
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
});

api.delete('/teacher/invite-codes/:id', auth.requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, 404, 'NOT_FOUND', '邀请码不存在');
  try {
    db.exec('BEGIN IMMEDIATE');
    const row = db.prepare("SELECT * FROM invite_codes WHERE id = ? AND kind = 'student' AND teacher_id = ?").get(id, req.user.id);
    if (!row) {
      db.exec('ROLLBACK');
      return fail(res, 404, 'NOT_FOUND', '邀请码不存在');
    }
    if (row.used_count === 0) {
      db.prepare('UPDATE users SET invite_quota = invite_quota + 1 WHERE id = ?').run(req.user.id);
    }
    db.prepare('DELETE FROM invite_codes WHERE id = ?').run(id);
    const inviteQuota = db.prepare('SELECT invite_quota FROM users WHERE id = ?').get(req.user.id).invite_quota;
    db.exec('COMMIT');
    res.json({ ok: true, inviteQuota });
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
});

api.get('/teacher/students', auth.requireTeacher, (req, res) => {
  const rows = db.prepare("SELECT id, username, created_at FROM users WHERE role = 'student' AND teacher_id = ? ORDER BY username ASC").all(req.user.id);
  res.json({
    students: rows.map((s) => {
      const agg = db.prepare('SELECT SUM(duration_ms) AS d, SUM(total_notes) AS t, SUM(correct_notes) AS c FROM exercises WHERE user_id = ?').get(s.id);
      const totalNotes = agg.t ?? 0;
      const correctNotes = agg.c ?? 0;
      return {
        id: s.id,
        username: s.username,
        createdAt: s.created_at,
        totalDurationMs: agg.d ?? 0,
        totalNotes,
        correctNotes,
        accuracy: totalNotes > 0 ? correctNotes / totalNotes : null,
        byMode: byModeStats(s.id),
      };
    }),
  });
});

api.get('/teacher/students/:studentId', auth.requireTeacher, (req, res) => {
  const id = Number(req.params.studentId);
  if (!Number.isInteger(id)) return fail(res, 404, 'NOT_FOUND', '学员不存在');
  const u = db.prepare("SELECT id, username FROM users WHERE id = ? AND role = 'student' AND teacher_id = ?").get(id, req.user.id);
  if (!u) return fail(res, 404, 'NOT_FOUND', '学员不存在');
  const rows = db.prepare('SELECT * FROM exercises WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(id);
  res.json({ user: { id: u.id, username: u.username }, exercises: rows.map(exerciseToJson) });
});

api.get('/teacher/assignments', auth.requireTeacher, (req, res) => {
  const group = fetchAssignmentItems('teacher_id = ? AND student_id IS NULL', [req.user.id]);
  let personal = [];
  if (req.query.studentId !== undefined && req.query.studentId !== '') {
    const sid = Number(req.query.studentId);
    if (Number.isInteger(sid)) {
      personal = fetchAssignmentItems('teacher_id = ? AND student_id = ?', [req.user.id, sid]);
    }
  }
  res.json({ group: { items: group }, personal: { items: personal } });
});

api.put('/teacher/assignments', auth.requireTeacher, (req, res) => {
  const { scope, studentId, items } = req.body ?? {};
  if (scope !== 'group' && scope !== 'student') {
    return fail(res, 400, 'BAD_REQUEST', 'scope 无效');
  }
  let sid = null;
  if (scope === 'student') {
    if (!Number.isInteger(studentId)) return fail(res, 404, 'NOT_FOUND', '学员不存在');
    const stu = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student' AND teacher_id = ?").get(studentId, req.user.id);
    if (!stu) return fail(res, 404, 'NOT_FOUND', '学员不存在');
    sid = studentId;
  }
  if (!Array.isArray(items)) return fail(res, 400, 'BAD_REQUEST', 'items 必须是数组');
  const prepared = [];
  for (const it of items) {
    if (!it || typeof it !== 'object' || typeof it.kind !== 'string') {
      return fail(res, 400, 'BAD_REQUEST', 'items 格式无效');
    }
    if (it.kind === 'plan') {
      if (!MODES.includes(it.mode)) return fail(res, 400, 'BAD_SETTINGS', '练习模式无效');
      const v = validateModeSettings(it.mode, it.settings);
      if (v.error) return fail(res, 400, v.error.code, v.error.message);
      prepared.push({ kind: 'plan', mode: it.mode, settings: JSON.stringify(v.normalized), bankQuestionId: null });
    } else if (it.kind === 'bank') {
      if (!Number.isInteger(it.bankQuestionId)) return fail(res, 400, 'QUESTION_NOT_FOUND', '题目不存在');
      const bq = db.prepare('SELECT id FROM bank_questions WHERE id = ?').get(it.bankQuestionId);
      if (!bq) return fail(res, 400, 'QUESTION_NOT_FOUND', '题目不存在');
      prepared.push({ kind: 'bank', mode: null, settings: null, bankQuestionId: it.bankQuestionId });
    } else {
      return fail(res, 400, 'BAD_REQUEST', 'items 格式无效');
    }
  }
  try {
    db.exec('BEGIN IMMEDIATE');
    if (scope === 'group') {
      db.prepare('DELETE FROM assignments WHERE teacher_id = ? AND student_id IS NULL').run(req.user.id);
    } else {
      db.prepare('DELETE FROM assignments WHERE teacher_id = ? AND student_id = ?').run(req.user.id, sid);
    }
    const ins = db.prepare('INSERT INTO assignments (teacher_id, student_id, kind, mode, settings, bank_question_id, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    prepared.forEach((p, i) => {
      ins.run(req.user.id, sid, p.kind, p.mode, p.settings, p.bankQuestionId, i, Date.now());
    });
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  res.json({ ok: true });
});

api.get('/teacher/bank-questions', auth.requireTeacher, (req, res) => {
  const rows = db.prepare('SELECT * FROM bank_questions ORDER BY created_at DESC, id DESC').all();
  res.json({
    questions: rows.map((r) => ({
      id: r.id,
      mode: r.mode,
      prompt: parseJsonField(r.prompt),
      answer: parseJsonField(r.answer),
      source: r.source,
      teacherId: r.teacher_id,
      createdAt: r.created_at,
    })),
  });
});

api.post('/teacher/bank-questions', auth.requireTeacher, (req, res) => {
  const { mode, input } = req.body ?? {};
  if (!MODES.includes(mode)) return fail(res, 400, 'BAD_QUESTION', '练习模式无效');
  let built;
  try {
    built = music.buildBankQuestion(mode, input);
  } catch (e) {
    return fail(res, 400, 'BAD_QUESTION', e.message || '题目表单不合法');
  }
  const now = Date.now();
  const r = db.prepare("INSERT INTO bank_questions (mode, prompt, answer, source, teacher_id, created_at) VALUES (?, ?, ?, 'teacher', ?, ?)")
    .run(mode, JSON.stringify(built.prompt), JSON.stringify(built.answer), req.user.id, now);
  res.status(201).json({
    question: {
      id: Number(r.lastInsertRowid),
      mode,
      prompt: built.prompt,
      answer: built.answer,
      source: 'teacher',
      teacherId: req.user.id,
      createdAt: now,
    },
  });
});

api.post('/teacher/bank-questions/parse-xml', auth.requireTeacher, (req, res) => {
  const xml = req.body?.xml;
  if (typeof xml !== 'string' || !xml.trim()) {
    return fail(res, 400, 'BAD_XML', 'XML 内容不能为空');
  }
  try {
    return res.json(parseMusicXml(xml));
  } catch (e) {
    return fail(res, 400, 'BAD_XML', e.message || 'XML 解析失败');
  }
});

api.delete('/teacher/bank-questions/:id', auth.requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, 404, 'QUESTION_NOT_FOUND', '题目不存在');
  try {
    db.exec('BEGIN IMMEDIATE');
    const q = db.prepare("SELECT id FROM bank_questions WHERE id = ? AND source = 'teacher' AND teacher_id = ?").get(id, req.user.id);
    if (!q) {
      db.exec('ROLLBACK');
      return fail(res, 404, 'QUESTION_NOT_FOUND', '题目不存在');
    }
    db.prepare('DELETE FROM assignments WHERE bank_question_id = ?').run(id);
    db.prepare('DELETE FROM bank_questions WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  res.json({ ok: true });
});

api.get('/my/assignments', auth.requireUser, (req, res) => {
  if (req.user.role !== 'student' || req.user.teacherId === null || req.user.teacherId === undefined) {
    return res.json({ items: [] });
  }
  const personal = fetchAssignmentItems('student_id = ?', [req.user.id]);
  const src = personal.length > 0
    ? personal
    : fetchAssignmentItems('teacher_id = ? AND student_id IS NULL', [req.user.teacherId]);
  res.json({ items: src });
});

api.post('/exercises', auth.requireUser, (req, res) => {
  const { mode, settings } = req.body ?? {};
  if (!MODES.includes(mode)) {
    return fail(res, 400, 'BAD_SETTINGS', '练习模式无效');
  }
  const s = settings ?? {};
  let normalized;
  let questions;
  if (s.bankIds !== undefined && s.bankIds !== null) {
    const b = validateBankIds(s.bankIds);
    if (b.error) return fail(res, 400, b.error.code, b.error.message);
    const rows = [];
    for (const id of b.bankIds) {
      const row = db.prepare('SELECT * FROM bank_questions WHERE id = ?').get(id);
      if (!row) return fail(res, 400, 'QUESTION_NOT_FOUND', '题库题目不存在');
      rows.push(row);
    }
    normalized = { count: rows.length, bankIds: b.bankIds };
    questions = rows.map((row, i) => ({
      id: i,
      prompt: parseJsonField(row.prompt),
      answer: parseJsonField(row.answer),
    }));
  } else {
    const v = validateModeSettings(mode, s);
    if (v.error) return fail(res, 400, v.error.code, v.error.message);
    normalized = v.normalized;
    questions = generateQuestions(mode, normalized);
  }
  const token = issueToken({ mode, settings: normalized, questions, exp: Date.now() + TOKEN_TTL_MS });
  res.status(201).json({ token, questions });
});

api.post('/exercises/complete', auth.requireUser, (req, res) => {
  const { token, answers, durationMs } = req.body ?? {};
  const v = verifyToken(token);
  if (v.error) {
    return fail(res, 400, v.error, v.error === 'TOKEN_EXPIRED' ? '题目已过期，请重新生成' : '题目令牌无效');
  }
  if (!Array.isArray(answers)) return fail(res, 400, 'BAD_ANSWER', '答案格式无效');
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    return fail(res, 400, 'BAD_ANSWER', '练习时长无效');
  }
  const { mode, settings, questions } = v.data;
  if (!MODES.includes(mode) || questions.length === 0) {
    return fail(res, 400, 'TOKEN_INVALID', '题目令牌无效');
  }
  const byId = new Map();
  for (const a of answers) {
    if (!a || typeof a !== 'object' || !Number.isInteger(a.id)) {
      return fail(res, 400, 'BAD_ANSWER', '答案格式无效');
    }
    const notesOk = mode === 'recognize'
      ? (a.notes !== null && typeof a.notes === 'object' && !Array.isArray(a.notes))
      : Array.isArray(a.notes);
    if (!notesOk) return fail(res, 400, 'BAD_ANSWER', '答案格式无效');
    if (byId.has(a.id)) return fail(res, 400, 'BAD_ANSWER', '答案中存在重复题号');
    byId.set(a.id, a.notes);
  }
  let totalNotes = 0;
  let correctNotes = 0;
  const wrongs = [];
  const collectWrong = (q, notes) => {
    wrongs.push({
      mode,
      question: JSON.stringify({ prompt: q.prompt, answer: q.answer }),
      wrongNotes: JSON.stringify(notes ?? null),
    });
  };
  for (const q of questions) {
    const notes = byId.get(q.id);
    const type = q.prompt?.type;
    if (type === 'chord') {
      totalNotes += 1;
      const expected = q.answer?.pitchClasses ?? q.answer?.notes;
      if (music.judgeChord(expected, notes)) correctNotes += 1;
      else collectWrong(q, notes);
    } else if (type === 'scale') {
      const expected = q.answer?.notes ?? [];
      totalNotes += expected.length;
      const got = music.judgeScale(expected, notes);
      correctNotes += got;
      if (got < expected.length) collectWrong(q, notes);
    } else if (type === 'interval') {
      totalNotes += 1;
      if (music.judgeInterval(q, notes)) correctNotes += 1;
      else collectWrong(q, notes);
    } else if (type === 'recognize') {
      totalNotes += 1;
      if (music.judgeRecognize(q, notes)) correctNotes += 1;
      else collectWrong(q, notes);
    } else {
      totalNotes += 1;
      if (music.judgeStaff(q.answer?.notes?.[0], notes)) correctNotes += 1;
      else collectWrong(q, notes);
    }
  }
  const dur = Math.floor(durationMs);
  const summary = {
    mode,
    totalNotes,
    correctNotes,
    durationMs: dur,
    accuracy: totalNotes > 0 ? correctNotes / totalNotes : 0,
  };
  const now = Date.now();
  try {
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(req.user.id, mode, JSON.stringify(settings ?? {}), totalNotes, correctNotes, dur, now);
    const delWrong = db.prepare('DELETE FROM wrong_answers WHERE user_id = ? AND mode = ? AND question = ?');
    const insWrong = db.prepare('INSERT INTO wrong_answers (user_id, mode, question, wrong_notes, created_at) VALUES (?, ?, ?, ?, ?)');
    for (const w of wrongs) {
      delWrong.run(req.user.id, w.mode, w.question);
      insWrong.run(req.user.id, w.mode, w.question, w.wrongNotes, now);
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  res.status(201).json({ summary });
});

function validOptionalMode(mode) {
  return mode === undefined || mode === '' || MODES.includes(mode);
}

api.get('/wrong-answers', auth.requireUser, (req, res) => {
  const { mode } = req.query;
  if (!validOptionalMode(mode)) {
    return fail(res, 400, 'BAD_SETTINGS', '练习模式无效');
  }
  const rows = (mode !== undefined && mode !== '')
    ? db.prepare('SELECT * FROM wrong_answers WHERE user_id = ? AND mode = ? ORDER BY id DESC').all(req.user.id, mode)
    : db.prepare('SELECT * FROM wrong_answers WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ items: rows.map(wrongAnswerStudentJson) });
});

api.post('/exercises/redo', auth.requireUser, (req, res) => {
  const { ids } = req.body ?? {};
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 50) {
    return fail(res, 400, 'BAD_SETTINGS', 'ids 必须是 1–50 个不重复整数');
  }
  const seen = new Set();
  for (const x of ids) {
    if (!Number.isInteger(x) || x < 1 || seen.has(x)) {
      return fail(res, 400, 'BAD_SETTINGS', 'ids 必须是 1–50 个不重复整数');
    }
    seen.add(x);
  }
  const getWrong = db.prepare('SELECT * FROM wrong_answers WHERE id = ? AND user_id = ?');
  const rows = [];
  for (const id of ids) {
    const row = getWrong.get(id, req.user.id);
    if (!row) return fail(res, 404, 'WRONG_ANSWER_NOT_FOUND', '错题记录不存在');
    rows.push(row);
  }
  const mode = rows[0].mode;
  if (rows.some((r) => r.mode !== mode)) {
    return fail(res, 400, 'BAD_SETTINGS', '错题必须属于同一练习模式');
  }
  const questions = rows.map((r, i) => {
    const q = parseJsonField(r.question);
    return { id: i, prompt: q.prompt, answer: q.answer };
  });
  const token = issueToken({ mode, settings: { redo: true, ids }, questions, exp: Date.now() + TOKEN_TTL_MS });
  res.status(201).json({ token, questions });
});

api.get('/teacher/wrong-answers', auth.requireTeacher, (req, res) => {
  const { studentId, mode } = req.query;
  if (!validOptionalMode(mode)) {
    return fail(res, 400, 'BAD_SETTINGS', '练习模式无效');
  }
  let sid = null;
  if (studentId !== undefined && studentId !== '') {
    if (!Number.isInteger(Number(studentId))) {
      return fail(res, 400, 'BAD_SETTINGS', '学员不存在');
    }
    sid = Number(studentId);
    const stu = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'student' AND teacher_id = ?").get(sid, req.user.id);
    if (!stu) return fail(res, 400, 'BAD_SETTINGS', '学员不存在');
  }
  const conds = ["u.role = 'student'", 'u.teacher_id = ?'];
  const params = [req.user.id];
  if (sid !== null) {
    conds.push('u.id = ?');
    params.push(sid);
  }
  if (mode !== undefined && mode !== '') {
    conds.push('wa.mode = ?');
    params.push(mode);
  }
  const rows = db.prepare(`SELECT wa.*, u.username FROM wrong_answers wa JOIN users u ON u.id = wa.user_id WHERE ${conds.join(' AND ')} ORDER BY wa.id DESC`).all(...params);
  res.json({ items: rows.map(wrongAnswerTeacherJson) });
});

api.delete('/teacher/wrong-answers/:id', auth.requireTeacher, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, 404, 'WRONG_ANSWER_NOT_FOUND', '错题记录不存在');
  const row = db.prepare('SELECT wa.id, u.teacher_id FROM wrong_answers wa JOIN users u ON u.id = wa.user_id WHERE wa.id = ?').get(id);
  if (!row || row.teacher_id !== req.user.id) {
    return fail(res, 404, 'WRONG_ANSWER_NOT_FOUND', '错题记录不存在');
  }
  db.prepare('DELETE FROM wrong_answers WHERE id = ?').run(id);
  res.json({ ok: true });
});
