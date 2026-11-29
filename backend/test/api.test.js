import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pitchToMidi, CHORD_ROOTS, CHORD_QUALITIES, chordSymbolFor } from '../src/music.js';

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

  const scale = await post('scale', { count: 5, categories: ['major'] });
  assert.equal(scale.status, 201);
  assert.equal(scale.body.questions.length, 5);
  for (const q of scale.body.questions) {
    assert.equal(q.prompt.type, 'scale');
    assert.equal(q.answer.notes.length, 15);
  }
  modes.push(scale.body);

  const intervalBad = await post('interval', { count: 5, difficulty: 'xxx' });
  assert.equal(intervalBad.status, 400);
  assert.equal(intervalBad.body.error.code, 'BAD_SETTINGS');

  const interval = await post('interval', { count: 5, difficulty: 'advanced' });
  assert.equal(interval.status, 201);
  assert.equal(interval.body.questions.length, 5);
  for (const q of interval.body.questions) {
    assert.equal(q.prompt.type, 'interval');
    assert.ok(q.prompt.semitones >= 1 && q.prompt.semitones <= 24);
    assert.ok(q.prompt.direction === 'up' || q.prompt.direction === 'down');
    assert.equal(q.answer.pitchClasses.length, 2);
  }
  modes.push(interval.body);

  const recognizeBad = await post('recognize', { count: 5, type: 'xxx' });
  assert.equal(recognizeBad.status, 400);
  assert.equal(recognizeBad.body.error.code, 'BAD_SETTINGS');

  const recognize = await post('recognize', { count: 5, type: 'triad' });
  assert.equal(recognize.status, 201);
  assert.equal(recognize.body.questions.length, 5);
  for (const q of recognize.body.questions) {
    assert.equal(q.prompt.type, 'recognize');
    assert.equal(q.prompt.sub, 'triad');
    assert.equal(q.prompt.notes.length, 3);
    assert.equal(q.answer.kind, 'chord');
    assert.ok(typeof q.answer.symbol === 'string');
    assert.ok(typeof q.answer.nameZh === 'string');
  }
  modes.push(recognize.body);

  const totals = [5, 6, 75, 5, 5];
  for (let i = 0; i < modes.length; i++) {
    const qs = modes[i].questions;
    const answers = qs.map(q => {
      if (q.prompt.type === 'recognize') return { id: q.id, notes: q.answer };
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
  assert.equal(u.totalNotes, 5 + 6 + 75 + 5 + 5);
  assert.equal(u.correctNotes, u.totalNotes);
  assert.equal(u.accuracy, 1);
  assert.ok(u.byMode.staff && u.byMode.chord && u.byMode.scale && u.byMode.interval && u.byMode.recognize);
  assert.deepEqual(Object.keys(u.byMode), ['staff', 'chord', 'scale', 'interval', 'recognize']);
  assert.equal(u.byMode.scale.totalNotes, 75);
  assert.equal(u.byMode.scale.correctNotes, 75);
  assert.equal(u.byMode.scale.accuracy, 1);
  assert.equal(u.byMode.interval.totalNotes, 5);
  assert.equal(u.byMode.interval.correctNotes, 5);
  assert.equal(u.byMode.recognize.totalNotes, 5);
  assert.equal(u.byMode.recognize.correctNotes, 5);
  assert.equal(u.byMode.recognize.accuracy, 1);

  const detail = await fetch(base + '/api/admin/stats/' + u.id, { headers: { cookie: admin.header() } });
  const detailBody = await detail.json();
  assert.equal(detail.status, 200);
  assert.equal(detailBody.user.id, u.id);
  assert.equal(detailBody.exercises.length, 5);
  assert.deepEqual(detailBody.exercises.map(e => e.mode).sort(), ['chord', 'interval', 'recognize', 'scale', 'staff']);

  const logout = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { cookie: user.header() } });
  user.set(logout);
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { ok: true });

  const meAfter = await fetch(base + '/api/auth/me', { headers: { cookie: user.header() } });
  assert.equal(meAfter.status, 401);
});
test('管理删除与邀请码自动清理', async (t) => {
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const admin = jar();
  t.after(() => server.close());

  const adminLogin = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin123' }),
  });
  admin.set(adminLogin);
  assert.equal(adminLogin.status, 200);

  const adminJson = async (url, method = 'GET') => {
    const r = await fetch(base + url, { method, headers: { cookie: admin.header() } });
    return { status: r.status, body: await r.json() };
  };
  const adminPost = (url, body) => fetch(base + url, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: admin.header() },
    body: JSON.stringify(body),
  }).then(async r => ({ status: r.status, body: await r.json() }));
  const register = async (username, inviteCode) => {
    const j = jar();
    const r = await fetch(base + '/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password: 'secret1', inviteCode }),
    });
    j.set(r);
    return { status: r.status, body: await r.json(), jar: j };
  };
  const userPost = async (jarObj, url, body) => {
    const r = await fetch(base + url, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: jarObj.header() },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };

  const c1 = await adminPost('/api/admin/invite-codes', { maxUses: 1, expiresAt: null });
  assert.equal(c1.status, 201);
  const code1 = c1.body.code.code;
  const bob = await register('bob', code1);
  assert.equal(bob.status, 201);
  const bob2 = await register('bob2', code1);
  assert.equal(bob2.status, 400);
  assert.equal(bob2.body.error.code, 'INVALID_INVITE');

  const cExp = await adminPost('/api/admin/invite-codes', { maxUses: 5, expiresAt: Date.now() - 1000 });
  assert.equal(cExp.status, 201);
  const codeExp = cExp.body.code.code;

  const c2 = await adminPost('/api/admin/invite-codes', { maxUses: 2, expiresAt: null });
  assert.equal(c2.status, 201);
  const code2 = c2.body.code.code;
  const carol = await register('carol', code2);
  assert.equal(carol.status, 201);
  const dave = await register('dave', code2);
  assert.equal(dave.status, 201);
  const eve = await register('eve', code2);
  assert.equal(eve.status, 400);
  assert.equal(eve.body.error.code, 'INVALID_INVITE');

  const list = await adminJson('/api/admin/invite-codes');
  assert.equal(list.status, 200);
  const codes = list.body.codes.map(c => c.code);
  assert.ok(!codes.includes(code1), 'maxUses=1 码应已删除');
  assert.ok(!codes.includes(code2), 'maxUses=2 码应已删除');
  assert.ok(!codes.includes(codeExp), '过期码应已删除');

  const cs = await userPost(carol.jar, '/api/exercises', { mode: 'staff', settings: { count: 5 } });
  assert.equal(cs.status, 201);
  const csAnswers = cs.body.questions.map(q => ({ id: q.id, notes: q.answer.notes }));
  const csDone = await userPost(carol.jar, '/api/exercises/complete', { token: cs.body.token, answers: csAnswers, durationMs: 999 });
  assert.equal(csDone.status, 201);

  const ds = await userPost(dave.jar, '/api/exercises', { mode: 'chord', settings: { count: 6 } });
  assert.equal(ds.status, 201);
  const dsAnswers = ds.body.questions.map(q => ({ id: q.id, notes: q.answer.pitchClasses.map(pc => ({ ...pc, octave: 4 })) }));
  const dsDone = await userPost(dave.jar, '/api/exercises/complete', { token: ds.body.token, answers: dsAnswers, durationMs: 999 });
  assert.equal(dsDone.status, 201);

  let stats = await adminJson('/api/admin/stats');
  const find = (name) => stats.body.users.find(u => u.username === name);
  assert.ok(find('carol'));
  assert.ok(find('dave'));
  assert.equal(find('carol').totalNotes, 5);
  assert.equal(find('dave').totalNotes, 6);

  const carolId = carol.body.user.id;
  const delUser = await adminJson('/api/admin/users/' + carolId, 'DELETE');
  assert.equal(delUser.status, 200);
  assert.deepEqual(delUser.body, { ok: true });
  stats = await adminJson('/api/admin/stats');
  assert.ok(!stats.body.users.some(u => u.username === 'carol'));
  const carolDetail = await adminJson('/api/admin/stats/' + carolId);
  assert.equal(carolDetail.status, 404);

  const delMissing = await adminJson('/api/admin/users/999999', 'DELETE');
  assert.equal(delMissing.status, 404);
  assert.equal(delMissing.body.error.code, 'USER_NOT_FOUND');

  const daveId = dave.body.user.id;
  const delDaveEx = await adminJson('/api/admin/users/' + daveId + '/exercises', 'DELETE');
  assert.equal(delDaveEx.status, 200);
  assert.equal(delDaveEx.body.deleted, 1);
  stats = await adminJson('/api/admin/stats');
  const daveStat = stats.body.users.find(u => u.username === 'dave');
  assert.ok(daveStat);
  assert.equal(daveStat.totalNotes, 0);
  assert.equal(daveStat.accuracy, null);
  assert.equal(daveStat.byMode.staff, null);
  assert.equal(daveStat.byMode.chord, null);
  assert.equal(daveStat.byMode.scale, null);
  const daveDetail = await adminJson('/api/admin/stats/' + daveId);
  assert.equal(daveDetail.status, 200);
  assert.deepEqual(daveDetail.body.exercises, []);

  const clearAll = await adminJson('/api/admin/stats', 'DELETE');
  assert.equal(clearAll.status, 200);
  assert.ok(Number.isInteger(clearAll.body.deleted) && clearAll.body.deleted >= 0);
  stats = await adminJson('/api/admin/stats');
  for (const u of stats.body.users) {
    assert.equal(u.totalNotes, 0);
    assert.equal(u.accuracy, null);
  }
});
test('修改密码与 staff 难度', async (t) => {
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const admin = jar();
  const user = jar();
  t.after(() => server.close());

  const adminLogin = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin123' }),
  });
  admin.set(adminLogin);
  assert.equal(adminLogin.status, 200);

  const inv = await fetch(base + '/api/admin/invite-codes', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: admin.header() },
    body: JSON.stringify({ maxUses: 5, expiresAt: null }),
  });
  const invBody = await inv.json();
  assert.equal(inv.status, 201);

  const reg = await fetch(base + '/api/auth/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'frank', password: 'secret1', inviteCode: invBody.code.code }),
  });
  user.set(reg);
  const regBody = await reg.json();
  assert.equal(reg.status, 201);

  const post = (url, jarObj, body) => fetch(base + url, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: jarObj.header() },
    body: JSON.stringify(body),
  }).then(async r => ({ status: r.status, body: await r.json() }));

  const badOld = await post('/api/auth/password', user, { oldPassword: 'wrong', newPassword: 'secret2' });
  assert.equal(badOld.status, 400);
  assert.equal(badOld.body.error.code, 'OLD_PASSWORD_WRONG');
  assert.equal(badOld.body.error.message, '原密码错误');

  const weakNew = await post('/api/auth/password', user, { oldPassword: 'secret1', newPassword: '123' });
  assert.equal(weakNew.status, 400);
  assert.equal(weakNew.body.error.code, 'WEAK_PASSWORD');

  const change = await post('/api/auth/password', user, { oldPassword: 'secret1', newPassword: 'secret2' });
  assert.equal(change.status, 200);
  assert.deepEqual(change.body, { ok: true });

  const oldLogin = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'frank', password: 'secret1' }),
  });
  assert.equal(oldLogin.status, 401);
  assert.equal((await oldLogin.json()).error.code, 'INVALID_CREDENTIALS');

  const newLogin = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'frank', password: 'secret2' }),
  });
  assert.equal(newLogin.status, 200);

  const adminBadOld = await post('/api/admin/password', admin, { oldPassword: 'wrong', newPassword: 'admin456' });
  assert.equal(adminBadOld.status, 400);
  assert.equal(adminBadOld.body.error.code, 'OLD_PASSWORD_WRONG');

  const adminChange = await post('/api/admin/password', admin, { oldPassword: 'admin123', newPassword: 'admin456' });
  assert.equal(adminChange.status, 200);

  const adminOldLogin = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin123' }),
  });
  assert.equal(adminOldLogin.status, 401);

  const adminNewLogin = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin456' }),
  });
  assert.equal(adminNewLogin.status, 200);

  const postExercise = (settings) => post('/api/exercises', user, { mode: 'staff', settings });

  const basic = await postExercise({ count: 5, difficulty: 'basic' });
  assert.equal(basic.status, 201);
  assert.equal(basic.body.questions.length, 5);
  for (const q of basic.body.questions) {
    assert.equal(q.prompt.type, 'note');
    const m = pitchToMidi(q.prompt.pitch);
    assert.ok(m >= 59 && m <= 84, 'basic 越界 ' + m);
  }
  const basicDone = await post('/api/exercises/complete', user, {
    token: basic.body.token,
    answers: basic.body.questions.map(q => ({ id: q.id, notes: q.answer.notes })),
    durationMs: 111,
  });
  assert.equal(basicDone.status, 201);
  assert.equal(basicDone.body.summary.correctNotes, 5);

  const entry = await postExercise({ count: 5, difficulty: 'entry' });
  assert.equal(entry.status, 201);
  assert.equal(entry.body.questions.length, 5);
  for (const q of entry.body.questions) {
    if (q.prompt.type === 'note') {
      const m = pitchToMidi(q.prompt.pitch);
      assert.ok(m >= 53 && m <= 89, 'entry 越界 ' + m);
    } else {
      assert.equal(q.prompt.type, 'chord');
      const n = q.prompt.notes.length;
      assert.ok(n >= 3 && n <= 4, 'entry 和弦音数越界 ' + n);
      const mids = q.prompt.notes.map(pitchToMidi);
      assert.ok(mids.every(m => m >= 53 && m <= 89), 'entry chord midi 越界 ' + mids);
      assert.deepEqual(q.answer.notes, q.prompt.notes);
    }
  }

  const advanced = await postExercise({ count: 5, difficulty: 'advanced' });
  assert.equal(advanced.status, 201);
  for (const q of advanced.body.questions) {
    assert.equal(q.prompt.type, 'chord');
    assert.ok(!('clef' in q.prompt), 'advanced 不应携带 clef');
    const n = q.prompt.notes.length;
    assert.ok(n >= 4 && n <= 10, 'advanced 音数越界 ' + n);
    const mids = q.prompt.notes.map(pitchToMidi);
    assert.ok(mids.every(m => m >= 40 && m <= 84), 'advanced midi 越界 ' + mids);
    assert.deepEqual(q.answer.notes, q.prompt.notes);
  }
  const advancedDone = await post('/api/exercises/complete', user, {
    token: advanced.body.token,
    answers: advanced.body.questions.map(q => ({ id: q.id, notes: q.answer.notes })),
    durationMs: 222,
  });
  assert.equal(advancedDone.status, 201);
  assert.equal(advancedDone.body.summary.correctNotes, 5);

  const invalid = await postExercise({ count: 5, difficulty: 'xxx' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'BAD_SETTINGS');
  assert.equal(invalid.body.error.message, 'difficulty 无效');
});
test('v1.7.0：chord qualities、scale 判分与统计聚合', async (t) => {
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const admin = jar();
  const user = jar();
  t.after(() => server.close());

  const adminLogin = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin456' }),
  });
  admin.set(adminLogin);
  assert.equal(adminLogin.status, 200);

  const inv = await fetch(base + '/api/admin/invite-codes', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: admin.header() },
    body: JSON.stringify({ maxUses: 5, expiresAt: null }),
  });
  const invBody = await inv.json();
  assert.equal(inv.status, 201);

  const reg = await fetch(base + '/api/auth/register', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'grace', password: 'secret1', inviteCode: invBody.code.code }),
  });
  user.set(reg);
  const regBody = await reg.json();
  assert.equal(reg.status, 201);
  const userId = regBody.user.id;

  const post = (url, jarObj, body) => fetch(base + url, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: jarObj.header() },
    body: JSON.stringify(body),
  }).then(async r => ({ status: r.status, body: await r.json() }));
  const postExercise = (mode, settings) => post('/api/exercises', user, { mode, settings });

  const invalidQualitiesEmpty = await postExercise('chord', { count: 5, qualities: [] });
  assert.equal(invalidQualitiesEmpty.status, 400);
  assert.equal(invalidQualitiesEmpty.body.error.code, 'BAD_SETTINGS');
  assert.equal(invalidQualitiesEmpty.body.error.message, 'qualities 不能为空');

  const invalidQualitiesBad = await postExercise('chord', { count: 5, qualities: ['x'] });
  assert.equal(invalidQualitiesBad.status, 400);
  assert.equal(invalidQualitiesBad.body.error.code, 'BAD_SETTINGS');
  assert.equal(invalidQualitiesBad.body.error.message, 'qualities 含非法值');

  const invalidCategoriesEmpty = await postExercise('scale', { count: 5, categories: [] });
  assert.equal(invalidCategoriesEmpty.status, 400);
  assert.equal(invalidCategoriesEmpty.body.error.code, 'BAD_SETTINGS');
  assert.equal(invalidCategoriesEmpty.body.error.message, 'categories 不能为空');

  const invalidCategoriesBad = await postExercise('scale', { count: 5, categories: ['x'] });
  assert.equal(invalidCategoriesBad.status, 400);
  assert.equal(invalidCategoriesBad.body.error.code, 'BAD_SETTINGS');
  assert.equal(invalidCategoriesBad.body.error.message, 'categories 含非法值');

  const invalidCategoriesPentatonic = await postExercise('scale', { count: 5, categories: ['pentatonic'] });
  assert.equal(invalidCategoriesPentatonic.status, 400);
  assert.equal(invalidCategoriesPentatonic.body.error.code, 'BAD_SETTINGS');
  assert.equal(invalidCategoriesPentatonic.body.error.message, 'categories 含非法值');

  const mixedScale = await postExercise('scale', { count: 5, categories: ['wusheng', 'qisheng'] });
  assert.equal(mixedScale.status, 201);
  assert.equal(mixedScale.body.questions.length, 5);
  const wuNames = new Set(['宫调式（五声）', '商调式（五声）', '角调式（五声）', '徵调式（五声）', '羽调式（五声）']);
  const qiNames = new Set(['（清乐）', '（雅乐）', '（燕乐）']);
  for (const q of mixedScale.body.questions) {
    assert.equal(q.prompt.type, 'scale');
    const isWu = [...wuNames].some(n => q.prompt.name.endsWith(n));
    const isQi = [...qiNames].some(n => q.prompt.name.endsWith(n));
    assert.ok(isWu || isQi, '题名非法 ' + q.prompt.name);
    assert.equal(q.answer.notes.length, isWu ? 11 : 15);
  }

  const invalidCount = await postExercise('scale', { count: 3 });
  assert.equal(invalidCount.status, 400);
  assert.equal(invalidCount.body.error.code, 'BAD_SETTINGS');

  const allowed = new Set(['7', '△7']);
  const chord = await postExercise('chord', { count: 8, qualities: ['7', '△7'] });
  assert.equal(chord.status, 201);
  assert.equal(chord.body.questions.length, 8);
  for (const q of chord.body.questions) {
    const suffix = ['△7', '7'].find(s => q.prompt.symbol.endsWith(s));
    assert.ok(suffix, '品质越界 ' + q.prompt.symbol);
    const rootName = q.prompt.symbol.slice(0, -suffix.length);
    const root = CHORD_ROOTS.find(r => r.name === rootName);
    const quality = CHORD_QUALITIES.find(c => c.suffix === suffix);
    assert.ok(root, '根音越界 ' + q.prompt.symbol);
    assert.equal(q.prompt.symbol, chordSymbolFor(root, quality));
  }
  const chordDone = await post('/api/exercises/complete', user, {
    token: chord.body.token,
    answers: chord.body.questions.map(q => ({ id: q.id, notes: q.answer.pitchClasses.map(pc => ({ ...pc, octave: 4 })) })),
    durationMs: 111,
  });
  assert.equal(chordDone.status, 201);
  assert.equal(chordDone.body.summary.totalNotes, 8);
  assert.equal(chordDone.body.summary.correctNotes, 8);

  const scale3 = await postExercise('scale', { count: 5, categories: ['major'] });
  assert.equal(scale3.status, 201);
  assert.equal(scale3.body.questions.length, 5);
  for (const q of scale3.body.questions) {
    assert.equal(q.prompt.type, 'scale');
    assert.ok(q.prompt.name.endsWith(' 自然大调'), q.prompt.name);
    assert.equal(q.answer.notes.length, 15);
  }
  const scale3Done = await post('/api/exercises/complete', user, {
    token: scale3.body.token,
    answers: scale3.body.questions.map(q => ({ id: q.id, notes: q.answer.notes })),
    durationMs: 222,
  });
  assert.equal(scale3Done.status, 201);
  assert.equal(scale3Done.body.summary.totalNotes, 75);
  assert.equal(scale3Done.body.summary.correctNotes, 75);
  assert.equal(scale3Done.body.summary.accuracy, 1);

  const scale1 = await postExercise('scale', { count: 5, categories: ['major'] });
  assert.equal(scale1.status, 201);
  const wrong = scale1.body.questions.map(q => {
    const notes = q.answer.notes.map(n => ({ ...n }));
    const e = q.answer.notes[1];
    notes[1] = { step: e.step === 'C' ? 'D' : 'C', alter: 0, octave: e.octave };
    return { id: q.id, notes };
  });
  const scale1Done = await post('/api/exercises/complete', user, {
    token: scale1.body.token,
    answers: wrong,
    durationMs: 333,
  });
  assert.equal(scale1Done.status, 201);
  assert.equal(scale1Done.body.summary.totalNotes, 75);
  assert.equal(scale1Done.body.summary.correctNotes, 70);
  assert.equal(scale1Done.body.summary.accuracy, 70 / 75);

  const stats = await fetch(base + '/api/admin/stats', { headers: { cookie: admin.header() } });
  const statsBody = await stats.json();
  assert.equal(stats.status, 200);
  const grace = statsBody.users.find(u => u.username === 'grace');
  assert.ok(grace);
  assert.equal(grace.totalNotes, 8 + 75 + 75);
  assert.equal(grace.correctNotes, 8 + 75 + 70);
  assert.ok(grace.byMode.scale);
  assert.equal(grace.byMode.scale.totalNotes, 150);
  assert.equal(grace.byMode.scale.correctNotes, 145);
  assert.equal(grace.byMode.scale.accuracy, 145 / 150);
  assert.ok(grace.byMode.chord);
  assert.equal(grace.byMode.chord.totalNotes, 8);
});

test('recognize：题库推导、MusicXML 解析与练习统计', async (t) => {
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const admin = jar();
  const teacher = jar();
  const student = jar();
  t.after(() => server.close());

  const jpost = (url, cookie, body) => fetch(base + url, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  }).then(r => r.json().then(b => ({ status: r.status, body: b })));

  const adminLogin = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'admin456' }),
  });
  admin.set(adminLogin);
  assert.equal(adminLogin.status, 200);

  const tInv = await jpost('/api/admin/invite-codes', admin.header(), { maxUses: 1, kind: 'teacher' });
  assert.equal(tInv.status, 201);
  const tReg = await jpost('/api/auth/register', null, { username: 'rteacher', password: 'secret1', inviteCode: tInv.body.code.code });
  assert.equal(tReg.status, 201);
  assert.equal(tReg.body.user.role, 'teacher');
  const tLogin = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'rteacher', password: 'secret1' }),
  });
  teacher.set(tLogin);
  assert.equal(tLogin.status, 200);
  const tLoginBody = await tLogin.json();

  const quota = await fetch(base + '/api/admin/teachers/' + tLoginBody.user.id, {
    method: 'PUT', headers: { 'content-type': 'application/json', cookie: admin.header() },
    body: JSON.stringify({ expiresAt: null, inviteQuota: 5 }),
  });
  assert.equal(quota.status, 200);

  const n = (step, alter, octave) => ({ step, alter, octave });
  const bankCases = [
    { type: 'interval', notes: [n('C', 0, 4), n('E', 0, 4)], want: { kind: 'interval', intervalName: '大三度' }, wantClef: 'treble' },
    { type: 'triad', notes: [n('C', 0, 4), n('E', 0, 4), n('G', 0, 4)], want: { kind: 'chord', symbol: 'C', nameZh: '大三' }, wantClef: 'treble' },
    { type: 'seventh', notes: [n('C', 0, 4), n('E', 0, 4), n('G', 0, 4), n('B', -1, 4)], want: { kind: 'chord', symbol: 'C7', nameZh: '属七' }, wantClef: 'treble' },
    { type: 'interval', notes: [n('E', 0, 2), n('C', 0, 3)], want: { kind: 'interval', intervalName: '小六度' }, wantClef: 'bass' },
  ];
  const bankIds = [];
  for (const c of bankCases) {
    const r = await jpost('/api/teacher/bank-questions', teacher.header(), { mode: 'recognize', input: c });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual(r.body.question.answer, c.want);
    assert.equal(r.body.question.prompt.sub, c.type);
    assert.equal(r.body.question.prompt.clef, c.wantClef);
    bankIds.push(r.body.question.id);
  }
  const badBank = await jpost('/api/teacher/bank-questions', teacher.header(), { mode: 'recognize', input: { type: 'triad', notes: [n('C', 0, 4), n('E', 0, 4), n('C', 0, 4)] } });
  assert.equal(badBank.status, 400);
  assert.equal(badBank.body.error.code, 'BAD_QUESTION');

  const xml = '<?xml version="1.0"?>\n<score-partwise>\n  <part>\n    <measure>\n      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>\n      <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration></note>\n      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration></note>\n      <note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration></note>\n      <note><chord/><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration></note>\n      <note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration></note>\n    </measure>\n  </part>\n</score-partwise>';
  const parsed = await jpost('/api/teacher/bank-questions/parse-xml', teacher.header(), { xml });
  assert.equal(parsed.status, 200, JSON.stringify(parsed.body));
  assert.equal(parsed.body.skipped, 1);
  assert.equal(parsed.body.candidates.length, 2);
  assert.equal(parsed.body.candidates[0].ok, true);
  assert.equal(parsed.body.candidates[0].type, 'interval');
  assert.equal(parsed.body.candidates[0].answer.intervalName, '大三度');
  assert.equal(parsed.body.candidates[1].type, 'triad');
  assert.equal(parsed.body.candidates[1].answer.symbol, 'G');
  const badXml = await jpost('/api/teacher/bank-questions/parse-xml', teacher.header(), { xml: '<not-music>' });
  assert.equal(badXml.status, 400);
  assert.equal(badXml.body.error.code, 'BAD_XML');

  const sInv = await jpost('/api/teacher/invite-codes', teacher.header(), { maxUses: 1 });
  assert.equal(sInv.status, 201);
  const sReg = await jpost('/api/auth/register', null, { username: 'rstudent', password: 'secret1', inviteCode: sInv.body.code.code });
  assert.equal(sReg.status, 201);
  assert.equal(sReg.body.user.role, 'student');
  const sLogin = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'rstudent', password: 'secret1' }),
  });
  student.set(sLogin);
  assert.equal(sLogin.status, 200);

  const putAssign = await fetch(base + '/api/teacher/assignments', {
    method: 'PUT', headers: { 'content-type': 'application/json', cookie: teacher.header() },
    body: JSON.stringify({ scope: 'group', items: [{ kind: 'bank', bankQuestionId: bankIds[1] }] }),
  });
  assert.equal(putAssign.status, 200);
  const myAssign = await fetch(base + '/api/my/assignments', { headers: { cookie: student.header() } });
  const myAssignBody = await myAssign.json();
  assert.equal(myAssign.status, 200);
  assert.equal(myAssignBody.items.length, 1);
  assert.equal(myAssignBody.items[0].prompt.type, 'recognize');

  const ex1 = await jpost('/api/exercises', student.header(), { mode: 'recognize', settings: { bankIds: [bankIds[1]] } });
  assert.equal(ex1.status, 201, JSON.stringify(ex1.body));
  assert.equal(ex1.body.questions[0].prompt.type, 'recognize');
  const done1 = await jpost('/api/exercises/complete', student.header(), {
    token: ex1.body.token,
    answers: ex1.body.questions.map(q => ({ id: q.id, notes: q.answer })),
    durationMs: 1000,
  });
  assert.equal(done1.status, 201);
  assert.equal(done1.body.summary.accuracy, 1);

  const ex2 = await jpost('/api/exercises', student.header(), { mode: 'recognize', settings: { count: 5, type: 'seventh' } });
  assert.equal(ex2.status, 201, JSON.stringify(ex2.body));
  assert.equal(ex2.body.questions.length, 5);
  const wrongAnswers = ex2.body.questions.map((q, i) => i === 0
    ? { id: q.id, notes: { kind: 'chord', symbol: q.answer.symbol + 'x' } }
    : { id: q.id, notes: q.answer });
  const done2 = await jpost('/api/exercises/complete', student.header(), {
    token: ex2.body.token,
    answers: wrongAnswers,
    durationMs: 1000,
  });
  assert.equal(done2.status, 201);
  assert.equal(done2.body.summary.totalNotes, 5);
  assert.equal(done2.body.summary.correctNotes, 4);
  assert.equal(done2.body.summary.accuracy, 0.8);

  const badAnswer = await jpost('/api/exercises/complete', student.header(), {
    token: ex2.body.token,
    answers: [{ id: 0, notes: [] }],
    durationMs: 1000,
  });
  assert.equal(badAnswer.status, 400);
  assert.equal(badAnswer.body.error.code, 'BAD_ANSWER');

  const stats = await fetch(base + '/api/admin/stats', { headers: { cookie: admin.header() } });
  const statsBody = await stats.json();
  const stu = statsBody.users.find(u => u.username === 'rstudent');
  assert.ok(stu);
  assert.ok(stu.byMode.recognize);
  assert.equal(stu.byMode.recognize.totalNotes, 6);
  assert.equal(stu.byMode.recognize.correctNotes, 5);
  assert.equal(stu.byMode.recognize.accuracy, 5 / 6);
});



