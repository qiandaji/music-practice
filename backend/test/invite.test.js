import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-invite-test-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_PASSWORD = 'admin123';
process.env.SESSION_SECRET = 'test-session-secret';

const SECRET = 'practice-sso-secret';

const { app } = await import('../src/index.js');
const { db } = await import('../src/db.js');
const auth = await import('../src/auth.js');

let server;
let base;

test.before(async () => {
  process.env.SSO_SECRET = SECRET;
  process.env.PORTAL_PUBLIC_URL = 'https://portal.example.com';
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});

test.after(() => {
  server?.close();
});

function createUser(username, password, role = 'student') {
  const salt = auth.newSalt();
  const info = db
    .prepare('INSERT INTO users (username, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(username, auth.hashPassword(password, salt), salt, role, Date.now());
  return Number(info.lastInsertRowid);
}

function insertInvite({ code, kind = 'student', teacherId = null, maxUses = 1, usedCount = 0, expiresAt = null }) {
  db.prepare(
    'INSERT INTO invite_codes (code, kind, teacher_id, max_uses, used_count, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(code, kind, teacherId, maxUses, usedCount, expiresAt, Date.now());
  return code;
}

function inviteRow(code) {
  return db.prepare('SELECT * FROM invite_codes WHERE code = ?').get(code);
}

function userCount() {
  return db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
}

function post(name, body, headers = { 'content-type': 'application/json', 'x-portal-secret': SECRET }) {
  return fetch(base + '/internal/' + name, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function hasSessionCookie(res) {
  return res.headers.getSetCookie().some((raw) => raw.startsWith('mp_session='));
}

const teacherName = 'invite_teacher';
let teacherId;
test.before(() => {
  teacherId = createUser(teacherName, 'teacher-pass-1', 'teacher');
});

test('/internal/verify 响应追加 phone="" 与 username，且不建会话', async () => {
  const username = 'verify_invite_user';
  const uid = createUser(username, 'verify-pass-1');
  const res = await post('verify', { account: username, password: 'verify-pass-1' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, {
    ok: true,
    local_user_id: String(uid),
    name: username,
    account: username,
    phone: '',
    username,
  });
  assert.equal(hasSessionCookie(res), false);
});

test('/internal/invite/preview：可用学生码返回完整字段且不消耗', async () => {
  const code = insertInvite({ code: 'PREVIEW1', teacherId, maxUses: 3, usedCount: 1 });
  const usersBefore = userCount();
  const res = await post('invite/preview', { code: ' preview1 ' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, {
    found: true,
    valid: true,
    reason: '',
    account_type: 'username',
    kind: 'student',
    identity_label: '学生',
    account_name: teacherName,
  });
  assert.equal(inviteRow(code).used_count, 1, 'preview 不得消耗次数');
  assert.equal(userCount(), usersBefore, 'preview 不得建账号');
  assert.equal(hasSessionCookie(res), false);
});

test('/internal/invite/preview：教师码返回 kind=teacher / identity_label=教师', async () => {
  insertInvite({ code: 'PREVIEWT', kind: 'teacher', maxUses: 1 });
  const res = await post('invite/preview', { code: 'PREVIEWT' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    found: true,
    valid: true,
    reason: '',
    account_type: 'username',
    kind: 'teacher',
    identity_label: '教师',
  });
});

test('/internal/invite/preview：不存在或已作废（已删除）返回 found:false', async () => {
  const absent = await post('invite/preview', { code: 'NOSUCH99' });
  assert.equal(absent.status, 200);
  assert.deepEqual(await absent.json(), { found: false });

  const code = insertInvite({ code: 'REVOKED1', maxUses: 1 });
  db.prepare('DELETE FROM invite_codes WHERE code = ?').run(code);
  const revoked = await post('invite/preview', { code });
  assert.equal(revoked.status, 200);
  assert.deepEqual(await revoked.json(), { found: false });
});

test('/internal/invite/preview：已用满与已过期返回 valid:false 中文原因且不消耗', async () => {
  const usedUp = insertInvite({ code: 'EXHAUST1', maxUses: 2, usedCount: 2 });
  const usedRes = await post('invite/preview', { code: usedUp });
  assert.equal(usedRes.status, 200);
  assert.deepEqual(await usedRes.json(), {
    found: true,
    valid: false,
    reason: '邀请码已用完',
    account_type: 'username',
    kind: 'student',
    identity_label: '学生',
  });
  assert.equal(inviteRow(usedUp).used_count, 2);

  const expired = insertInvite({ code: 'EXPIRED1', maxUses: 5, expiresAt: Date.now() - 1000 });
  const expRes = await post('invite/preview', { code: expired });
  assert.equal(expRes.status, 200);
  assert.deepEqual(await expRes.json(), {
    found: true,
    valid: false,
    reason: '邀请码已过期',
    account_type: 'username',
    kind: 'student',
    identity_label: '学生',
  });
  assert.equal(inviteRow(expired).used_count, 0);
});

test('/internal/invite/preview：缺 code → 400', async () => {
  for (const body of [{}, { code: '' }, { code: '   ' }, { code: 123 }]) {
    const res = await post('invite/preview', body);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { detail: '缺少 code' });
  }
});

test('/internal/invite/register：学生码成功建用户、次数+1、单次码用完后失效', async () => {
  const code = insertInvite({ code: 'REGSTU01', teacherId, maxUses: 1 });
  const username = 'reg_student_1';
  const res = await post('invite/register', { code, username, name: '张三', password: 'secret123' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.account, username);
  assert.equal(body.name, username);
  assert.equal(body.kind, 'student');
  assert.equal(body.role, 'student');
  assert.equal(typeof body.local_user_id, 'string');
  assert.equal(hasSessionCookie(res), false, '门户调用不建会话');
  assert.ok(!JSON.stringify(body).includes('secret123'), '不返回密码');
  assert.ok(!JSON.stringify(body).includes('password_hash'));

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(body.local_user_id));
  assert.equal(row.username, username);
  assert.equal(row.role, 'student');
  assert.equal(row.teacher_id, teacherId);
  assert.equal(row.expires_at, null);
  assert.equal(row.invite_quota, 0);
  assert.equal(auth.verifyPassword('secret123', row.salt, row.password_hash), true);

  assert.equal(inviteRow(code), undefined, '单次码用完后应删除');
  assert.deepEqual(await (await post('invite/preview', { code })).json(), { found: false });

  const again = await post('invite/register', { code, username: 'reg_student_1b', password: 'secret123' });
  assert.equal(again.status, 400);
  assert.deepEqual(await again.json(), { detail: '邀请码无效' });
  assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get('reg_student_1b'), undefined);

  const login = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: 'secret123' }),
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).user.username, username);
});

test('/internal/invite/register：多次码每次 +1，用满后删除并拒绝', async () => {
  const code = insertInvite({ code: 'REGMULT1', teacherId, maxUses: 2, usedCount: 0 });
  const first = await post('invite/register', { code, username: 'reg_multi_a', password: 'secret123' });
  assert.equal(first.status, 200);
  assert.equal(inviteRow(code).used_count, 1);
  const preview = await (await post('invite/preview', { code })).json();
  assert.equal(preview.found, true);
  assert.equal(preview.valid, true);

  const second = await post('invite/register', { code, username: 'reg_multi_b', password: 'secret123' });
  assert.equal(second.status, 200);
  const secondId = Number((await second.json()).local_user_id);
  assert.equal(db.prepare('SELECT teacher_id FROM users WHERE id = ?').get(secondId).teacher_id, teacherId);
  assert.equal(inviteRow(code), undefined, '用满后应删除码');

  const third = await post('invite/register', { code, username: 'reg_multi_c', password: 'secret123' });
  assert.equal(third.status, 400);
  assert.deepEqual(await third.json(), { detail: '邀请码无效' });
  assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get('reg_multi_c'), undefined);
});

test('/internal/invite/register：教师码创建 teacher 角色', async () => {
  const code = insertInvite({ code: 'REGTEACH', kind: 'teacher', maxUses: 1 });
  const username = 'reg_teacher_1';
  const res = await post('invite/register', { code, username, name: '王老师', password: 'secret123' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.kind, 'teacher');
  assert.equal(body.role, 'teacher');
  assert.equal(body.account, username);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(body.local_user_id));
  assert.equal(row.role, 'teacher');
  assert.equal(row.teacher_id, null);
  assert.equal(row.expires_at, null);
  assert.equal(row.invite_quota, 0);
  assert.equal(inviteRow(code), undefined);
});

test('/internal/invite/register：用户名占用 409、密码过短/用户名非法 400，均不消耗', async () => {
  const code = insertInvite({ code: 'REGCONF1', teacherId, maxUses: 5 });

  const taken = await post('invite/register', { code, username: teacherName, password: 'secret123' });
  assert.equal(taken.status, 409);
  assert.deepEqual(await taken.json(), { detail: '用户名已被占用' });
  assert.equal(inviteRow(code).used_count, 0);

  const shortPwd = await post('invite/register', { code, username: 'reg_short_pwd', password: '12345' });
  assert.equal(shortPwd.status, 400);
  assert.deepEqual(await shortPwd.json(), { detail: '密码至少 6 位' });
  assert.equal(inviteRow(code).used_count, 0);

  for (const username of ['', 'a', 'x'.repeat(25), undefined]) {
    const bad = await post('invite/register', { code, username, password: 'secret123' });
    assert.equal(bad.status, 400, 'username=' + String(username));
    assert.deepEqual(await bad.json(), { detail: '用户名长度需为 2–24 个字符' });
  }
  assert.equal(inviteRow(code).used_count, 0);
  assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get('reg_short_pwd'), undefined);
});

test('/internal/invite/register：过期/已用满/不存在（作废）拒绝且不消耗其他码', async () => {
  const expired = insertInvite({ code: 'REGEXP01', maxUses: 5, expiresAt: Date.now() - 1000 });
  const expRes = await post('invite/register', { code: expired, username: 'reg_expired', password: 'secret123' });
  assert.equal(expRes.status, 400);
  assert.deepEqual(await expRes.json(), { detail: '邀请码已过期' });
  assert.equal(inviteRow(expired).used_count, 0);

  const usedUp = insertInvite({ code: 'REGEXH01', maxUses: 2, usedCount: 2 });
  const usedRes = await post('invite/register', { code: usedUp, username: 'reg_usedup', password: 'secret123' });
  assert.equal(usedRes.status, 400);
  assert.deepEqual(await usedRes.json(), { detail: '邀请码已用完' });
  assert.equal(inviteRow(usedUp).used_count, 2);

  const revoked = insertInvite({ code: 'REGREV01', maxUses: 1 });
  db.prepare('DELETE FROM invite_codes WHERE code = ?').run(revoked);
  const revRes = await post('invite/register', { code: revoked, username: 'reg_revoked', password: 'secret123' });
  assert.equal(revRes.status, 400);
  assert.deepEqual(await revRes.json(), { detail: '邀请码无效' });

  for (const u of ['reg_expired', 'reg_usedup', 'reg_revoked']) {
    assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get(u), undefined);
  }
});

test('/internal/invite/register 与 /api/auth/register 产生一致的用户行字段', async () => {
  const codeA = insertInvite({ code: 'REGEQ001', teacherId, maxUses: 1 });
  const codeB = insertInvite({ code: 'REGEQ002', teacherId, maxUses: 1 });

  const internalRes = await post('invite/register', { code: codeA, username: 'reg_equiv_a', password: 'secret123' });
  assert.equal(internalRes.status, 200);
  const internalBody = await internalRes.json();

  const apiRes = await fetch(base + '/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'reg_equiv_b', password: 'secret123', inviteCode: codeB }),
  });
  assert.equal(apiRes.status, 201);
  assert.equal(hasSessionCookie(apiRes), true, '原注册端点仍下发会话');
  const apiBody = await apiRes.json();

  const a = db.prepare('SELECT role, teacher_id, expires_at, invite_quota FROM users WHERE id = ?').get(Number(internalBody.local_user_id));
  const b = db.prepare('SELECT role, teacher_id, expires_at, invite_quota FROM users WHERE id = ?').get(apiBody.user.id);
  assert.deepEqual({ ...a }, { ...b });
  assert.deepEqual({ ...a }, { role: 'student', teacher_id: teacherId, expires_at: null, invite_quota: 0 });
  assert.equal(inviteRow(codeA), undefined);
  assert.equal(inviteRow(codeB), undefined);
});

test('/internal/invite/preview 与 register：密钥错误或缺失 401', async () => {
  const code = insertInvite({ code: 'REGSEC01', maxUses: 1 });
  const cases = [
    ['invite/preview', { code }],
    ['invite/register', { code, username: 'reg_wrong_secret', password: 'secret123' }],
  ];
  for (const [name, body] of cases) {
    const wrong = await post(name, body, { 'content-type': 'application/json', 'x-portal-secret': 'nope' });
    assert.equal(wrong.status, 401, name + ' 密钥错误');
    assert.deepEqual(await wrong.json(), { detail: '密钥错误' });

    const missing = await post(name, body, { 'content-type': 'application/json' });
    assert.equal(missing.status, 401, name + ' 缺少密钥');
  }
  assert.equal(inviteRow(code).used_count, 0);
  assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get('reg_wrong_secret'), undefined);
});

test('/internal/invite/preview 与 register：SSO_SECRET 缺失 503', async () => {
  const code = insertInvite({ code: 'REGSEC02', maxUses: 1 });
  const saved = process.env.SSO_SECRET;
  delete process.env.SSO_SECRET;
  try {
    for (const [name, body] of [
      ['invite/preview', { code }],
      ['invite/register', { code, username: 'reg_no_secret', password: 'secret123' }],
    ]) {
      const res = await post(name, body, { 'content-type': 'application/json', 'x-portal-secret': SECRET });
      assert.equal(res.status, 503, name + ' 应 503');
      assert.deepEqual(await res.json(), { detail: '本系统未配置 SSO 密钥' });
    }
    assert.equal(inviteRow(code).used_count, 0);
    assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get('reg_no_secret'), undefined);
  } finally {
    process.env.SSO_SECRET = saved;
  }
});
