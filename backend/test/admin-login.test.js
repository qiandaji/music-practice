import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-admin-login-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_PASSWORD = 'admin123';

const { app } = await import('../src/index.js');

function jar() {
  const cookies = new Map();
  return {
    set(res) {
      for (const c of res.headers.getSetCookie()) {
        const pair = c.split(';')[0];
        const i = pair.indexOf('=');
        cookies.set(pair.slice(0, i), pair.slice(i + 1));
      }
    },
    header() {
      return [...cookies.entries()].map(([k, v]) => k + '=' + v).join('; ');
    },
  };
}

function setCookies(res) {
  return res.headers.getSetCookie();
}

test('管理员用用户名 admin 经 /api/auth/login 登录', async (t) => {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(() => server.close());

  const post = (p, body, jarObj) =>
    fetch(base + p, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(jarObj ? { cookie: jarObj.header() } : {}),
      },
      body: JSON.stringify(body),
    });

  const bad = await post('/api/auth/login', { username: 'admin', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).error.code, 'INVALID_CREDENTIALS');

  const admin = jar();
  const login = await post('/api/auth/login', { username: 'admin', password: 'admin123' });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { user: { id: null, username: 'admin', role: 'admin' } });
  admin.set(login);
  const loginCookies = setCookies(login);
  assert.ok(loginCookies.some((c) => c.startsWith('mp_admin=') && !c.includes('Expires=Thu, 01 Jan 1970')));
  assert.ok(!loginCookies.some((c) => c.startsWith('mp_session=') && !c.includes('Expires=Thu, 01 Jan 1970')));

  const me = await fetch(base + '/api/auth/me', { headers: { cookie: admin.header() } });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { user: { id: null, username: 'admin', role: 'admin' } });

  const stats = await fetch(base + '/api/admin/stats', { headers: { cookie: admin.header() } });
  assert.equal(stats.status, 200);

  const inv = await post('/api/admin/invite-codes', { maxUses: 5, expiresAt: null }, admin);
  assert.equal(inv.status, 201);
  const code = (await inv.json()).code.code;

  for (const uname of ['admin', 'Admin']) {
    const reg = await post('/api/auth/register', { username: uname, password: 'pass1234', inviteCode: code });
    assert.equal(reg.status, 409);
    assert.equal((await reg.json()).error.code, 'USERNAME_TAKEN');
  }

  const student = jar();
  const reg = await post('/api/auth/register', { username: 'stu_1', password: 'pass1234', inviteCode: code });
  assert.equal(reg.status, 201);
  student.set(reg);

  // 普通用户登录成功后清除 mp_admin cookie
  const relogin = await post('/api/auth/login', { username: 'stu_1', password: 'pass1234' });
  assert.equal(relogin.status, 200);
  assert.equal((await relogin.json()).user.role, 'student');
  assert.ok(setCookies(relogin).some((c) => c.startsWith('mp_admin=') && c.includes('Expires=Thu, 01 Jan 1970')));

  // 登出同时清两个 cookie
  const logout = await post('/api/auth/logout', {}, admin);
  assert.equal(logout.status, 200);
  const logoutCookies = setCookies(logout);
  for (const name of ['mp_session=', 'mp_admin=']) {
    assert.ok(
      logoutCookies.some((c) => c.startsWith(name) && c.includes('Expires=Thu, 01 Jan 1970')),
      'logout clears ' + name
    );
  }
});
