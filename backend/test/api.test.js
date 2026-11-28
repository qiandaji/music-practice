import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-test-'));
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

async function json(res) {
  return { status: res.status, body: await res.json() };
}

test('API 全链路冒烟', async (t) => {
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const admin = jar();
  const user = jar();
  t.after(() => server.close());

  const health = await json(await fetch(base + '/api/health'));
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { ok: true });

  const adminLogin = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin123' }),
  });
  admin.set(adminLogin);
  assert.equal(adminLogin.status, 200);
  assert.deepEqual(await adminLogin.json(), { ok: true });

  const inv = await fetch(base + '/api/admin/invite-codes', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: admin.header() },
    body: JSON.stringify({ maxUses: 5, expiresAt: null }),
  });
  const invBody = await inv.json();
  assert.equal(inv.status, 201);
  assert.equal(invBody.code.code.length, 8);

  const reg = await fetch(base + '/api/auth/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'secret1', inviteCode: invBody.code.code }),
  });
  user.set(reg);
  const regBody = await reg.json();
  assert.equal(reg.status, 201);
  assert.equal(regBody.user.username, 'alice');
  assert.ok(regBody.user.id > 0);

  const me = await fetch(base + '/api/auth/me', { headers: { cookie: user.header() } });
  const meBody = await me.json();
  assert.equal(me.status, 200);
  assert.equal(meBody.user.username, 'alice');

  const modes = [];
  const post = (mode, settings) => fetch(base + '/api/exercises', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: user.header() },
    body: JSON.stringify({ mode, settings }),
  }).then(r => r.json().then(b => ({ status: r.status, body: b })));

  const staff = await post('staff', { count: 5 });
  assert.equal(staff.status, 201);
  assert.equal(staff.body.questions.length, 5);
  modes.push(staff.body);

  const chord = await post('chord', { count: 6 });
  assert.equal(chord.status, 201);
  assert.equal(chord.body.questions.length, 6);
  modes.push(chord.body);

  const sight = await post('sight', { tonic: 'C', mode: 'major', measures: 4 });
  assert.equal(sight.status, 201);
  assert.equal(sight.body.questions.length, 1);
  modes.push(sight.body);

  const totals = [5, 6, sight.body.questions[0].answer.notes.length];
  for (let i = 0; i < modes.length; i++) {
    const qs = modes[i].questions;
    const answers = qs.map(q => {
      const notes = q.answer.notes ?? q.answer.pitchClasses.map(pc => ({ ...pc, octave: 4 }));
      return { id: q.id, notes };
    });
    const r = await fetch(base + '/api/exercises/complete', {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: user.header() },
      body: JSON.stringify({ token: modes[i].token, answers, durationMs: 1234 }),
    });
    const b = await r.json();
    assert.equal(r.status, 201, JSON.stringify(b));
    assert.equal(b.summary.totalNotes, totals[i]);
    assert.equal(b.summary.correctNotes, totals[i]);
    assert.equal(b.summary.durationMs, 1234);
    assert.equal(b.summary.accuracy, 1);
  }

  const stats = await fetch(base + '/api/admin/stats', { headers: { cookie: admin.header() } });
  const statsBody = await stats.json();
  assert.equal(stats.status, 200);
  assert.equal(statsBody.users.length, 1);
  const u = statsBody.users[0];
  assert.equal(u.username, 'alice');
  assert.equal(u.totalNotes, 5 + 6 + totals[2]);
  assert.equal(u.correctNotes, u.totalNotes);
  assert.equal(u.accuracy, 1);
  assert.ok(u.byMode.staff && u.byMode.chord && u.byMode.sight);

  const detail = await fetch(base + '/api/admin/stats/' + u.id, { headers: { cookie: admin.header() } });
  const detailBody = await detail.json();
  assert.equal(detail.status, 200);
  assert.equal(detailBody.user.id, u.id);
  assert.equal(detailBody.exercises.length, 3);
  assert.deepEqual(detailBody.exercises.map(e => e.mode).sort(), ['chord', 'sight', 'staff']);

  const logout = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { cookie: user.header() } });
  user.set(logout);
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { ok: true });

  const meAfter = await fetch(base + '/api/auth/me', { headers: { cookie: user.header() } });
  assert.equal(meAfter.status, 401);
});