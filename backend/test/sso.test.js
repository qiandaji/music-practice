import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-sso-test-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_PASSWORD = 'admin123';
process.env.SESSION_SECRET = 'test-session-secret';

const SECRET = 'practice-sso-secret';
// 契约 §1：票据签名、redeem 认证、internal 认证共用同一把系统密钥
const PORTAL_SECRET = SECRET;

const { app } = await import('../src/index.js');
const { db, metaSet } = await import('../src/db.js');
const auth = await import('../src/auth.js');

const redeemed = new Set();
const redeemCalls = [];
let denyNext = 0;
let portalSystemMissing = false;

const portal = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end('{"ok":true}');
  }
  if (req.method !== 'POST' || req.url !== '/internal/sso/redeem') {
    res.writeHead(404, { 'content-type': 'application/json' });
    return res.end('{"detail":"not found"}');
  }
  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
  });
  req.on('end', () => {
    const headerSecret = req.headers['x-portal-secret'] || '';
    const system = req.headers['x-system'] || '';
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end('{"detail":"格式错"}');
    }
    redeemCalls.push({ system, secret: headerSecret, ticket: body.ticket });
    if (denyNext > 0) {
      denyNext -= 1;
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end('{"detail":"密钥错误"}');
    }
    if (portalSystemMissing) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end('{"detail":"该系统未接入门户"}');
    }
    if (system !== 'practice' || headerSecret !== PORTAL_SECRET) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end('{"detail":"密钥错误"}');
    }
    const payloadB64 = String(body.ticket || '').split('.')[0];
    let payload;
    try {
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end('{"detail":"格式错"}');
    }
    if (redeemed.has(payload.nonce)) {
      res.writeHead(409, { 'content-type': 'application/json' });
      return res.end('{"detail":"票据已使用"}');
    }
    redeemed.add(payload.nonce);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        portal_user_id: 7,
        local_user_id: payload.luid,
        name: payload.name,
        phone: payload.phone,
      })
    );
  });
});

function sign(payloadB64) {
  return crypto.createHmac('sha256', SECRET).update(payloadB64).digest('base64url');
}

function ticketFor(uid, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    aud: 'practice',
    sub: 7,
    luid: String(uid),
    phone: null,
    name: '张三',
    nonce: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + 60,
    ...overrides,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { ticket: payloadB64 + '.' + sign(payloadB64), payload };
}

function sessionCookie(res) {
  for (const raw of res.headers.getSetCookie()) {
    if (raw.startsWith('mp_session=')) return raw;
  }
  return null;
}

function cookiePair(raw) {
  return raw.split(';')[0];
}

let server;
let base;

test.before(async () => {
  await new Promise((resolve) => portal.listen(0, '127.0.0.1', resolve));
  process.env.PORTAL_INTERNAL_URL = 'http://127.0.0.1:' + portal.address().port;
  process.env.PORTAL_PUBLIC_URL = 'https://portal.example.com';
  process.env.SSO_SECRET = SECRET;
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});

test.after(() => {
  server?.close();
  portal.close();
});

const STUDENT = { username: 'sso_student', password: 'student-pass-1' };

function createUser(username, password, role = 'student') {
  const salt = auth.newSalt();
  const info = db
    .prepare('INSERT INTO users (username, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(username, auth.hashPassword(password, salt), salt, role, Date.now());
  return Number(info.lastInsertRowid);
}

test('正确票据：302 + mp_session，且现有鉴权端点接受该 Cookie', async () => {
  const uid = createUser(STUDENT.username, STUDENT.password);
  const { ticket } = ticketFor(uid);

  const res = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');

  const raw = sessionCookie(res);
  assert.ok(raw, '应下发 mp_session');
  assert.match(raw, /HttpOnly/);
  assert.match(raw, /SameSite=Lax/);
  assert.match(raw, /Path=\//);
  assert.match(raw, /Max-Age=2592000/);
  console.log('[cookie] ' + raw.replace(/=([^;]{6})[^;]*/, '=$1…'));

  const me = await fetch(base + '/api/auth/me', { headers: { cookie: cookiePair(raw) } });
  assert.equal(me.status, 200);
  const body = await me.json();
  assert.equal(body.user.id, uid);
  assert.equal(body.user.username, STUDENT.username);
});

test('票据经门户 redeem 校验：X-System 与 X-Portal-Secret 正确', async () => {
  const uid = createUser('sso_redeem_probe', 'probe-pass-1');
  const { ticket } = ticketFor(uid);
  const before = redeemCalls.length;
  const res = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(redeemCalls.length, before + 1);
  const call = redeemCalls.at(-1);
  assert.equal(call.system, 'practice');
  assert.equal(call.secret, PORTAL_SECRET);
  assert.equal(call.ticket, ticket);
});

test('伪造签名 / aud 不符 / 过期 全部拒绝且不下发 Cookie', async () => {
  const uid = db.prepare('SELECT id FROM users WHERE username = ?').get(STUDENT.username).id;

  const forged = ticketFor(uid);
  const forgedTicket = forged.ticket.slice(0, -3) + 'AAA';
  const forgedRes = await fetch(base + '/sso?ticket=' + encodeURIComponent(forgedTicket), { redirect: 'manual' });
  assert.equal(forgedRes.status, 401);
  assert.equal(sessionCookie(forgedRes), null);

  const wrongAud = ticketFor(uid, { aud: 'room' });
  const audRes = await fetch(base + '/sso?ticket=' + encodeURIComponent(wrongAud.ticket), { redirect: 'manual' });
  assert.equal(audRes.status, 401);
  assert.equal(sessionCookie(audRes), null);

  const now = Math.floor(Date.now() / 1000);
  const expired = ticketFor(uid, { iat: now - 120, exp: now - 60 });
  const expiredRes = await fetch(base + '/sso?ticket=' + encodeURIComponent(expired.ticket), { redirect: 'manual' });
  assert.equal(expiredRes.status, 410);
  assert.equal(sessionCookie(expiredRes), null);

  const tamperedBody = ticketFor(uid, { luid: '1' });
  const parts = tamperedBody.ticket.split('.');
  const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  payload.luid = '999999';
  const tamperedB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const tampered = tamperedB64 + '.' + parts[1];
  const tamperedRes = await fetch(base + '/sso?ticket=' + encodeURIComponent(tampered), { redirect: 'manual' });
  assert.equal(tamperedRes.status, 401);
  assert.equal(sessionCookie(tamperedRes), null);
});

test('失败页：中文文案 + 返回门户 + 安全响应头', async () => {
  const res = await fetch(base + '/sso?ticket=abc.def', { redirect: 'manual' });
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const html = await res.text();
  assert.match(html, /无法通过门户登录/);
  assert.match(html, /返回门户/);
  assert.match(html, /https:\/\/portal\.example\.com/);
});

test('重放：同一票据第二次拒绝（本地 nonce 缓存）', async () => {
  const uid = createUser('sso_replay', 'replay-pass-1');
  const { ticket } = ticketFor(uid);
  const first = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
  assert.equal(first.status, 302);
  const second = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
  assert.equal(second.status, 409);
  assert.equal(sessionCookie(second), null);
  const html = await second.text();
  assert.match(html, /已被使用/);
});

test('重放：门户 redeem 返回 409 时拒绝登录', async () => {
  const uid = createUser('sso_replay_portal', 'replay-pass-2');
  const { ticket, payload } = ticketFor(uid);
  redeemed.add(payload.nonce);
  const res = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
  assert.equal(res.status, 409);
  assert.equal(sessionCookie(res), null);
});

test('门户 redeem 返回 401（密钥不匹配/不可信）时拒绝登录', async () => {
  const uid = createUser('sso_internal_401', 'internal-pass-1');
  const { ticket } = ticketFor(uid);
  denyNext = 1;
  const res = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
  assert.equal(res.status, 401);
  assert.equal(sessionCookie(res), null);
  assert.match(await res.text(), /门户未能确认这次登录/);
});

test('门户不可达 → 502 且不建会话', async () => {
  const uid = db.prepare('SELECT id FROM users WHERE username = ?').get('sso_internal_401').id;
  const { ticket } = ticketFor(uid);
  const saved = process.env.PORTAL_INTERNAL_URL;
  process.env.PORTAL_INTERNAL_URL = 'http://127.0.0.1:1';
  try {
    const res = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
    assert.equal(res.status, 502);
    assert.equal(sessionCookie(res), null);
  } finally {
    process.env.PORTAL_INTERNAL_URL = saved;
  }
});

test('本地账号不存在 → 403 且不建会话', async () => {
  const { ticket } = ticketFor(987654);
  const res = await fetch(base + '/sso?ticket=' + encodeURIComponent(ticket), { redirect: 'manual' });
  assert.equal(res.status, 403);
  assert.equal(sessionCookie(res), null);
  assert.match(await res.text(), /联系管理员/);
});

test('缺少 ticket → 400 错误页', async () => {
  const res = await fetch(base + '/sso', { redirect: 'manual' });
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(sessionCookie(res), null);
});

test('SSO_SECRET 缺失：/sso 与 /internal/* 一律 503', async () => {
  const saved = process.env.SSO_SECRET;
  delete process.env.SSO_SECRET;
  try {
    const ssoRes = await fetch(base + '/sso?ticket=whatever', { redirect: 'manual' });
    assert.equal(ssoRes.status, 503);
    assert.equal(ssoRes.headers.get('referrer-policy'), 'no-referrer');
    for (const [name, body] of [
      ['link', { username: STUDENT.username }],
      ['verify', { account: STUDENT.username, password: STUDENT.password }],
      ['provision', { name: '李四', username: 'sso_prov_503' }],
    ]) {
      const res = await fetch(base + '/internal/' + name, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-portal-secret': PORTAL_SECRET },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 503, name + ' 应 503');
      assert.deepEqual(await res.json(), { detail: '本系统未配置 SSO 密钥' });
    }
    assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get('sso_prov_503'), undefined);
  } finally {
    process.env.SSO_SECRET = saved;
  }
});

test('/internal/* 密钥错误或缺失 → 401', async () => {
  const paths = [
    ['link', { username: STUDENT.username }],
    ['verify', { account: STUDENT.username, password: STUDENT.password }],
    ['provision', { name: '王五', username: 'sso_wrong_secret' }],
  ];
  for (const [name, body] of paths) {
    const wrong = await fetch(base + '/internal/' + name, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-portal-secret': 'nope' },
      body: JSON.stringify(body),
    });
    assert.equal(wrong.status, 401, name + ' 错误密钥应 401');
    assert.deepEqual(await wrong.json(), { detail: '密钥错误' });

    const missing = await fetch(base + '/internal/' + name, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(missing.status, 401, name + ' 缺少密钥应 401');
  }
  assert.equal(db.prepare('SELECT id FROM users WHERE username = ?').get('sso_wrong_secret'), undefined);
});

function portalPost(name, body) {
  return fetch(base + '/internal/' + name, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-portal-secret': PORTAL_SECRET },
    body: JSON.stringify(body),
  });
}

test('/internal/link 按 username 查询', async () => {
  const uid = db.prepare('SELECT id FROM users WHERE username = ?').get(STUDENT.username).id;
  const found = await portalPost('link', { username: STUDENT.username });
  assert.equal(found.status, 200);
  assert.deepEqual(await found.json(), {
    found: true,
    local_user_id: String(uid),
    name: STUDENT.username,
    account: STUDENT.username,
  });

  const missing = await portalPost('link', { username: 'no_such_user_xyz' });
  assert.equal(missing.status, 200);
  assert.deepEqual(await missing.json(), { found: false });

  const empty = await portalPost('link', {});
  assert.equal(empty.status, 400);
});

test('/internal/verify 只用用户名+密码校验，不建会话', async () => {
  const uid = db.prepare('SELECT id FROM users WHERE username = ?').get(STUDENT.username).id;
  const ok = await portalPost('verify', { account: STUDENT.username, password: STUDENT.password });
  assert.equal(ok.status, 200);
  const okBody = await ok.json();
  assert.equal(okBody.ok, true);
  assert.equal(okBody.local_user_id, String(uid));
  assert.equal(okBody.account, STUDENT.username);
  assert.equal(okBody.name, STUDENT.username);
  assert.equal(okBody.phone, '');
  assert.equal(okBody.username, STUDENT.username);
  assert.equal(sessionCookie(ok), null);

  const bad = await portalPost('verify', { account: STUDENT.username, password: 'wrong-pass' });
  assert.equal(bad.status, 401);
  assert.deepEqual(await bad.json(), { detail: '账号或密码错误' });
  assert.equal(sessionCookie(bad), null);

  const ghost = await portalPost('verify', { account: 'no_such_user_xyz', password: 'whatever' });
  assert.equal(ghost.status, 401);
});

test('/internal/provision：创建、幂等、密码可登录', async () => {
  const first = await portalPost('provision', {
    name: '李四',
    phone: null,
    username: 'sso_provisioned',
    password: 'prov-pass-123',
  });
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.created, true);
  assert.equal(firstBody.account, 'sso_provisioned');
  assert.equal(typeof firstBody.local_user_id, 'string');

  const second = await portalPost('provision', { name: '李四', username: 'sso_provisioned' });
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.created, false);
  assert.equal(secondBody.local_user_id, firstBody.local_user_id);

  const login = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'sso_provisioned', password: 'prov-pass-123' }),
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).user.username, 'sso_provisioned');

  const missing = await portalPost('provision', { name: '无用户名' });
  assert.equal(missing.status, 400);

  const randomPwd = await portalPost('provision', { name: '随机密码', username: 'sso_provisioned_random' });
  assert.equal(randomPwd.status, 200);
  const randomBody = await randomPwd.json();
  assert.equal(randomBody.created, true);
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(Number(randomBody.local_user_id));
  assert.equal(row.password_hash.length, 128);
  assert.ok(!JSON.stringify(randomBody).includes('password'));
});

test('/internal/provision：用户名已被教师账号占用 → 409', async () => {
  const teacher = 'sso_teacher_name';
  createUser(teacher, 'teacher-pass-1', 'teacher');
  const res = await portalPost('provision', { name: '老师', username: teacher });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).detail, '用户名已被教师账号占用');
});


async function adminCookie() {
  const res = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin123' }),
  });
  assert.equal(res.status, 200);
  for (const raw of res.headers.getSetCookie()) {
    if (raw.startsWith('mp_admin=')) return raw.split(';')[0];
  }
  throw new Error('未拿到 mp_admin cookie');
}

function deleteSsoMeta() {
  for (const k of ['sso_secret', 'sso_portal_internal_url', 'sso_portal_public_url', 'sso_enabled']) {
    db.prepare('DELETE FROM meta WHERE key = ?').run(k);
  }
}

test('SSO 配置 meta 优先于环境变量，sso_enabled=0 强制关闭', async () => {
  const { resolveSsoConfig } = await import('../src/sso.js');
  const env = resolveSsoConfig();
  assert.equal(env.enabled, true);
  assert.equal(env.secret, SECRET);
  const envInternal = env.internal;
  metaSet('sso_secret', 'meta-secret-9');
  metaSet('sso_portal_internal_url', 'http://127.0.0.1:1');
  metaSet('sso_portal_public_url', 'https://meta.example.com');
  let cfg = resolveSsoConfig();
  assert.equal(cfg.secret, 'meta-secret-9');
  assert.equal(cfg.internal, 'http://127.0.0.1:1');
  assert.equal(cfg.publicUrl, 'https://meta.example.com');

  const uid = db.prepare('SELECT id FROM users WHERE username = ?').get(STUDENT.username).id;
  const t = ticketFor(uid);
  const res = await fetch(base + '/sso?ticket=' + encodeURIComponent(t.ticket), { redirect: 'manual' });
  assert.equal(res.status, 401, 'meta 密钥生效后，env 密钥签发的票据应验签失败');

  const statusRes = await fetch(base + '/api/auth/sso-status');
  let statusBody = await statusRes.json();
  assert.equal(statusBody.enabled, true);
  assert.equal(statusBody.portalUrl, 'https://meta.example.com');

  metaSet('sso_enabled', '0');
  cfg = resolveSsoConfig();
  assert.equal(cfg.enabled, false);
  const disabledStatus = await (await fetch(base + '/api/auth/sso-status')).json();
  assert.equal(disabledStatus.enabled, false);
  assert.equal(disabledStatus.portalUrl, 'https://meta.example.com');

  deleteSsoMeta();
  cfg = resolveSsoConfig();
  assert.equal(cfg.secret, SECRET);
  assert.equal(cfg.internal, envInternal);
  assert.equal(cfg.enabled, true);
});

test('GET/PUT /api/admin/settings/sso：校验、写 meta、密钥不回显与保持/清除', async () => {
  const ck = await adminCookie();
  const headers = { 'content-type': 'application/json', cookie: ck };

  const get1 = await fetch(base + '/api/admin/settings/sso', { headers });
  assert.equal(get1.status, 200);
  const get1Body = await get1.json();
  assert.equal(get1Body.enabled, true);
  assert.equal(get1Body.hasSecret, true);
  assert.equal(typeof get1Body.portalInternalUrl, 'string');
  assert.equal(get1Body.portalPublicUrl, 'https://portal.example.com');
  assert.equal(get1Body.secret, undefined, '密钥值不得回显');

  const badUrl = await fetch(base + '/api/admin/settings/sso', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: true, portalInternalUrl: 'ftp://x', portalPublicUrl: '' }),
  });
  assert.equal(badUrl.status, 400);
  assert.deepEqual(await badUrl.json(), { error: { code: 'BAD_SETTINGS', message: '门户内网地址必须是 http(s) 地址或留空' } });

  const shortSecret = await fetch(base + '/api/admin/settings/sso', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: true, portalInternalUrl: 'http://127.0.0.1:1', portalPublicUrl: '', secret: 'short' }),
  });
  assert.equal(shortSecret.status, 400);
  assert.deepEqual(await shortSecret.json(), { error: { code: 'BAD_SETTINGS', message: '密钥至少 8 位' } });

  const clear = await fetch(base + '/api/admin/settings/sso', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: false, portalInternalUrl: 'http://127.0.0.1:9999', portalPublicUrl: 'https://new.example.com', secret: '' }),
  });
  assert.equal(clear.status, 200);
  const clearBody = await clear.json();
  assert.equal(clearBody.ok, true);
  assert.equal(clearBody.enabled, false);
  assert.equal(clearBody.hasSecret, false);
  assert.equal(clearBody.portalInternalUrl, 'http://127.0.0.1:9999');
  assert.equal(clearBody.portalPublicUrl, 'https://new.example.com');

  const omitSecret = await fetch(base + '/api/admin/settings/sso', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: true, portalInternalUrl: 'http://127.0.0.1:9999', portalPublicUrl: 'https://new.example.com' }),
  });
  assert.equal(omitSecret.status, 200);
  const omitBody = await omitSecret.json();
  assert.equal(omitBody.hasSecret, false, '省略 secret 表示保持，已清空则仍为空');

  const setSecret = await fetch(base + '/api/admin/settings/sso', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: true, portalInternalUrl: 'http://127.0.0.1:9999', portalPublicUrl: 'https://new.example.com', secret: 'fresh-secret-1' }),
  });
  assert.equal(setSecret.status, 200);
  const setBody = await setSecret.json();
  assert.equal(setBody.enabled, true);
  assert.equal(setBody.hasSecret, true);

  const keep = await fetch(base + '/api/admin/settings/sso', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: false, portalInternalUrl: 'http://127.0.0.1:9999', portalPublicUrl: '' }),
  });
  assert.equal(keep.status, 200);
  const keepBody = await keep.json();
  assert.equal(keepBody.enabled, false);
  assert.equal(keepBody.hasSecret, true, '省略 secret 表示保持');

  deleteSsoMeta();
  const get2 = await fetch(base + '/api/admin/settings/sso', { headers });
  const get2Body = await get2.json();
  assert.equal(get2Body.enabled, true);
  assert.equal(get2Body.hasSecret, true);
  assert.equal(get2Body.portalPublicUrl, 'https://portal.example.com');
});

test('POST /api/admin/settings/sso/test：可达与密钥校验、密钥错、未接入、不可达、非法地址、未登录', async () => {
  const ck = await adminCookie();
  const headers = { 'content-type': 'application/json', cookie: ck };
  const post = (body) =>
    fetch(base + '/api/admin/settings/sso/test', { method: 'POST', headers, body: JSON.stringify(body) });

  const noAuth = await fetch(base + '/api/admin/settings/sso/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(noAuth.status, 401);

  const ok = await post({});
  assert.equal(ok.status, 200);
  const okBody = await ok.json();
  assert.equal(okBody.ok, true);
  assert.match(okBody.message, /连接成功/);

  const okInline = await post({ secret: SECRET });
  assert.equal(okInline.status, 200);
  assert.equal((await okInline.json()).ok, true);

  const badSecret = await post({ secret: 'wrong-secret-xyz' });
  assert.equal(badSecret.status, 200);
  const badSecretBody = await badSecret.json();
  assert.equal(badSecretBody.ok, false);
  assert.match(badSecretBody.message, /密钥不正确/);

  portalSystemMissing = true;
  const missing = await post({});
  portalSystemMissing = false;
  assert.equal(missing.status, 200);
  const missingBody = await missing.json();
  assert.equal(missingBody.ok, false);
  assert.match(missingBody.message, /尚未配置系统编码 practice/);

  const unreachable = await post({ portalInternalUrl: 'http://127.0.0.1:1' });
  assert.equal(unreachable.status, 200);
  const unreachableBody = await unreachable.json();
  assert.equal(unreachableBody.ok, false);
  assert.match(unreachableBody.message, /无法连接门户内网地址/);

  const badUrl = await post({ portalInternalUrl: 'ftp://x' });
  assert.equal(badUrl.status, 400);
  assert.deepEqual(await badUrl.json(), {
    error: { code: 'BAD_SETTINGS', message: '请先填写合法的门户内网地址（http(s)）' },
  });

  const emptyUrl = await post({ portalInternalUrl: '' });
  assert.equal(emptyUrl.status, 400);

  const badHealth = http.createServer((req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"detail":"not found"}');
  });
  await new Promise((resolve) => badHealth.listen(0, '127.0.0.1', resolve));
  const noPortal = await post({ portalInternalUrl: 'http://127.0.0.1:' + badHealth.address().port });
  badHealth.close();
  assert.equal(noPortal.status, 200);
  const noPortalBody = await noPortal.json();
  assert.equal(noPortalBody.ok, false);
  assert.match(noPortalBody.message, /健康检查失败（HTTP 404）/);

  await fetch(base + '/api/admin/settings/sso', {
    method: 'PUT', headers,
    body: JSON.stringify({ enabled: true, portalInternalUrl: 'http://127.0.0.1:1', portalPublicUrl: '', secret: '' }),
  });
  const noSecret = await post({ portalInternalUrl: process.env.PORTAL_INTERNAL_URL });
  assert.equal(noSecret.status, 400);
  assert.deepEqual(await noSecret.json(), {
    error: { code: 'BAD_SETTINGS', message: '请先填写通信密钥' },
  });
  deleteSsoMeta();
});



test('/internal/ping：正确密钥返回 ok，错误或缺失密钥 401', async () => {
  const ok = await fetch(base + '/internal/ping', {
    method: 'POST',
    headers: { 'x-portal-secret': PORTAL_SECRET },
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, system: 'practice' });
  const wrong = await fetch(base + '/internal/ping', {
    method: 'POST',
    headers: { 'x-portal-secret': 'nope' },
  });
  assert.equal(wrong.status, 401);
  const missing = await fetch(base + '/internal/ping', { method: 'POST' });
  assert.equal(missing.status, 401);
});
