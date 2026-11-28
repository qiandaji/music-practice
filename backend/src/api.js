import express from 'express';
import crypto from 'node:crypto';
import { db, metaSet } from './db.js';
import * as auth from './auth.js';
import * as music from './music.js';

export const api = express.Router();

const TOKEN_TTL_MS = 2 * 3600 * 1000;
const INVITE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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

function inviteToJson(r) {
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

api.get('/health', (req, res) => res.json({ ok: true }));

api.post('/auth/register', (req, res) => {
  const { username, password, inviteCode } = req.body ?? {};
  if (typeof username !== 'string' || username.trim().length < 2 || username.trim().length > 24) {
    return fail(res, 400, 'INVALID_USERNAME', '用户名长度需为 2–24 个字符');
  }
  if (typeof password !== 'string' || password.length < 6) {
    return fail(res, 400, 'WEAK_PASSWORD', '密码至少 6 位');
  }
  const uname = username.trim();
  if (typeof inviteCode !== 'string' || !inviteCode.trim()) {
    return fail(res, 400, 'INVALID_INVITE', '邀请码无效');
  }
  const code = inviteCode.trim().toUpperCase();
  const inv = db.prepare('SELECT * FROM invite_codes WHERE code = ?').get(code);
  if (!inv) return fail(res, 400, 'INVALID_INVITE', '邀请码无效');
  if (inv.expires_at !== null && inv.expires_at <= Date.now()) {
    return fail(res, 400, 'INVITE_EXPIRED', '邀请码已过期');
  }
  if (inv.used_count >= inv.max_uses) return fail(res, 400, 'INVITE_EXHAUSTED', '邀请码已用完');
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(uname)) {
    return fail(res, 409, 'USERNAME_TAKEN', '用户名已被占用');
  }
  const salt = auth.newSalt();
  const hash = auth.hashPassword(password, salt);
  const now = Date.now();
  let userId;
  try {
    db.exec('BEGIN IMMEDIATE');
    const r = db.prepare('INSERT INTO users (username, password_hash, salt, created_at) VALUES (?, ?, ?, ?)')
      .run(uname, hash, salt, now);
    userId = Number(r.lastInsertRowid);
    const upd = db.prepare('UPDATE invite_codes SET used_count = used_count + 1 WHERE id = ? AND used_count < max_uses').run(inv.id);
    if (upd.changes !== 1) {
      db.exec('ROLLBACK');
      return fail(res, 400, 'INVITE_EXHAUSTED', '邀请码已用完');
    }
    if (inv.used_count + 1 >= inv.max_uses) {
      db.prepare('DELETE FROM invite_codes WHERE id = ?').run(inv.id);
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  auth.issueUserSession(res, userId);
  res.status(201).json({ user: { id: userId, username: uname } });
});

api.post('/auth/login', (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return fail(res, 401, 'INVALID_CREDENTIALS', '用户名或密码错误');
  }
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!row || !auth.verifyPassword(password, row.salt, row.password_hash)) {
    return fail(res, 401, 'INVALID_CREDENTIALS', '用户名或密码错误');
  }
  auth.issueUserSession(res, row.id);
  res.json({ user: { id: row.id, username: row.username } });
});

api.post('/auth/logout', (req, res) => {
  auth.clearUserSession(res);
  res.json({ ok: true });
});

api.get('/auth/me', auth.requireUser, (req, res) => {
  res.json({ user: { id: req.user.id, username: req.user.username } });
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
  res.json({ codes: rows.map(inviteToJson) });
});

api.post('/admin/invite-codes', auth.requireAdmin, (req, res) => {
  const { maxUses, expiresAt } = req.body ?? {};
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) {
    return fail(res, 400, 'BAD_REQUEST', 'maxUses 必须是 1–10000 的整数');
  }
  if (!(expiresAt === null || expiresAt === undefined || Number.isFinite(expiresAt))) {
    return fail(res, 400, 'BAD_REQUEST', 'expiresAt 必须是毫秒时间戳或 null');
  }
  const exp = expiresAt === null || expiresAt === undefined ? null : expiresAt;
  const now = Date.now();
  const code = generateInviteCode();
  const r = db.prepare('INSERT INTO invite_codes (code, max_uses, used_count, expires_at, created_at) VALUES (?, ?, 0, ?, ?)')
    .run(code, maxUses, exp, now);
  res.status(201).json({
    code: { id: Number(r.lastInsertRowid), code, maxUses, usedCount: 0, expiresAt: exp, createdAt: now },
  });
});

api.delete('/admin/invite-codes/:id', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return fail(res, 404, 'NOT_FOUND', '邀请码不存在');
  const r = db.prepare('DELETE FROM invite_codes WHERE id = ?').run(id);
  if (r.changes !== 1) return fail(res, 404, 'NOT_FOUND', '邀请码不存在');
  res.json({ ok: true });
});

api.get('/admin/stats', auth.requireAdmin, (req, res) => {
  const users = db.prepare('SELECT id, username, created_at FROM users ORDER BY id ASC').all();
  const modeNames = ['staff', 'chord', 'scale', 'interval'];
  const byModeStmt = db.prepare('SELECT SUM(total_notes) AS t, SUM(correct_notes) AS c, SUM(duration_ms) AS d FROM exercises WHERE user_id = ? AND mode = ?');
  const usersJson = users.map(u => {
    const agg = db.prepare('SELECT SUM(duration_ms) AS d, SUM(total_notes) AS t, SUM(correct_notes) AS c FROM exercises WHERE user_id = ?').get(u.id);
    const totalNotes = agg.t ?? 0;
    const correctNotes = agg.c ?? 0;
    const byMode = {};
    for (const mode of modeNames) {
      const m = byModeStmt.get(u.id, mode);
      const mt = m.t ?? 0;
      const mc = m.c ?? 0;
      byMode[mode] = mt > 0
        ? { totalNotes: mt, correctNotes: mc, accuracy: mc / mt, durationMs: m.d ?? 0 }
        : null;
    }
    return {
      id: u.id,
      username: u.username,
      createdAt: u.created_at,
      totalDurationMs: agg.d ?? 0,
      totalNotes,
      correctNotes,
      accuracy: totalNotes > 0 ? correctNotes / totalNotes : null,
      byMode,
    };
  });
  res.json({ users: usersJson });
});

api.get('/admin/stats/:userId', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.userId);
  const u = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id);
  if (!u) return fail(res, 404, 'NOT_FOUND', '用户不存在');
  const rows = db.prepare('SELECT * FROM exercises WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 200').all(id);
  res.json({
    user: { id: u.id, username: u.username },
    exercises: rows.map(r => ({
      id: r.id,
      mode: r.mode,
      settings: parseSettings(r.settings),
      totalNotes: r.total_notes,
      correctNotes: r.correct_notes,
      durationMs: r.duration_ms,
      createdAt: r.created_at,
    })),
  });
});

api.delete('/admin/stats', auth.requireAdmin, (req, res) => {
  const r = db.prepare('DELETE FROM exercises').run();
  res.json({ ok: true, deleted: Number(r.changes) });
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
    const u = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!u) {
      db.exec('ROLLBACK');
      return fail(res, 404, 'USER_NOT_FOUND', '用户不存在');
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

api.post('/exercises', auth.requireUser, (req, res) => {
  const { mode, settings } = req.body ?? {};
  if (!['staff', 'chord', 'scale', 'interval'].includes(mode)) {
    return fail(res, 400, 'BAD_SETTINGS', '练习模式无效');
  }
  const count = settings?.count ?? 10;
  if (!Number.isInteger(count) || count < 5 || count > 20) {
    return fail(res, 400, 'BAD_SETTINGS', 'count 必须是 5–20 的整数');
  }
  let normalized;
  let questions;
  if (mode === 'staff') {
    const difficulty = settings?.difficulty ?? 'basic';
    if (!['basic', 'entry', 'advanced'].includes(difficulty)) {
      return fail(res, 400, 'BAD_SETTINGS', 'difficulty 无效');
    }
    normalized = { count, difficulty };
    questions = music.generateStaffQuestions(count, difficulty);
  } else if (mode === 'chord') {
    const valid = new Set(music.CHORD_QUALITIES.map(q => q.suffix));
    let qualities = null;
    if (settings?.qualities !== undefined && settings?.qualities !== null) {
      const q = settings.qualities;
      if (!Array.isArray(q) || q.length === 0) return fail(res, 400, 'BAD_SETTINGS', 'qualities 不能为空');
      for (const s of q) {
        if (typeof s !== 'string' || !valid.has(s)) return fail(res, 400, 'BAD_SETTINGS', 'qualities 含非法值');
      }
      qualities = [...new Set(q)];
    }
    normalized = qualities ? { count, qualities } : { count };
    questions = music.generateChordQuestions(count, qualities);
  } else if (mode === 'scale') {
    const valid = new Set(music.SCALE_CATEGORIES);
    let categories = null;
    if (settings?.categories !== undefined && settings?.categories !== null) {
      const c = settings.categories;
      if (!Array.isArray(c) || c.length === 0) return fail(res, 400, 'BAD_SETTINGS', 'categories 不能为空');
      for (const s of c) {
        if (typeof s !== 'string' || !valid.has(s)) return fail(res, 400, 'BAD_SETTINGS', 'categories 含非法值');
      }
      categories = [...new Set(c)];
    }
    normalized = categories ? { count, categories } : { count };
    questions = music.generateScaleQuestions(count, categories);
  } else {
    const difficulty = settings?.difficulty ?? 'basic';
    if (!['basic', 'entry', 'advanced'].includes(difficulty)) {
      return fail(res, 400, 'BAD_SETTINGS', 'difficulty 无效');
    }
    normalized = { count, difficulty };
    questions = music.generateIntervalQuestions(count, difficulty);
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
  if (!['staff', 'chord', 'scale', 'interval'].includes(mode) || questions.length === 0) {
    return fail(res, 400, 'TOKEN_INVALID', '题目令牌无效');
  }
  const byId = new Map();
  for (const a of answers) {
    if (!a || typeof a !== 'object' || !Number.isInteger(a.id) || !Array.isArray(a.notes)) {
      return fail(res, 400, 'BAD_ANSWER', '答案格式无效');
    }
    if (byId.has(a.id)) return fail(res, 400, 'BAD_ANSWER', '答案中存在重复题号');
    byId.set(a.id, a.notes);
  }
  let totalNotes = 0;
  let correctNotes = 0;
  for (const q of questions) {
    const notes = byId.get(q.id);
    const type = q.prompt?.type;
    if (type === 'chord') {
      totalNotes += 1;
      const expected = q.answer?.pitchClasses ?? q.answer?.notes;
      if (music.judgeChord(expected, notes)) correctNotes += 1;
    } else if (type === 'scale') {
      const expected = q.answer?.notes ?? [];
      totalNotes += expected.length;
      correctNotes += music.judgeScale(expected, notes);
    } else if (type === 'interval') {
      totalNotes += 1;
      if (music.judgeInterval(q, notes)) correctNotes += 1;
    } else {
      totalNotes += 1;
      if (music.judgeStaff(q.answer?.notes?.[0], notes)) correctNotes += 1;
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
  db.prepare('INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(req.user.id, mode, JSON.stringify(settings ?? {}), totalNotes, correctNotes, dur, Date.now());
  res.status(201).json({ summary });
});
