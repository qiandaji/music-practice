import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-wrongbook-'));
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

function client(base) {
  return async (method, url, { jar: j, body } = {}) => {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (j) headers.cookie = j.header();
    const r = await fetch(base + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (j) j.set(r);
    return { status: r.status, body: await r.json(), jar: j };
  };
}

async function startServer(t) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

async function loginAdmin(base, req) {
  const j = jar();
  const r = await req('POST', '/api/admin/login', { jar: j, body: { password: 'admin123' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return j;
}

async function makeTeacher(base, req, admin, username) {
  const code = await req('POST', '/api/admin/invite-codes', { jar: admin, body: { maxUses: 1, expiresAt: null, kind: 'teacher' } });
  assert.equal(code.status, 201, JSON.stringify(code.body));
  const reg = await req('POST', '/api/auth/register', { body: { username, password: 'secret1', inviteCode: code.body.code.code } });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  assert.equal(reg.body.user.role, 'teacher');
  const j = jar();
  const login = await req('POST', '/api/auth/login', { jar: j, body: { username, password: 'secret1' } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { jar: j, id: reg.body.user.id };
}

async function makeStudent(base, req, teacherJar, username) {
  const code = await req('POST', '/api/teacher/invite-codes', { jar: teacherJar, body: { maxUses: 1, expiresAt: null } });
  assert.equal(code.status, 201, JSON.stringify(code.body));
  const reg = await req('POST', '/api/auth/register', { body: { username, password: 'secret1', inviteCode: code.body.code.code } });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  assert.equal(reg.body.user.role, 'student');
  const j = jar();
  const login = await req('POST', '/api/auth/login', { jar: j, body: { username, password: 'secret1' } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { jar: j, id: reg.body.user.id };
}

function wrongNote(pitch, pool) {
  const step = pool.find((s) => s !== pitch.step);
  return [{ step, alter: 0, octave: 4 }];
}

async function createExercise(base, req, j, mode, settings) {
  const r = await req('POST', '/api/exercises', { jar: j, body: { mode, settings } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

async function complete(base, req, j, token, answers, durationMs = 1000) {
  return req('POST', '/api/exercises/complete', { jar: j, body: { token, answers, durationMs } });
}

test('错题集：complete 记错去重、redo、教师列表过滤与删除权限', async (t) => {
  const base = await startServer(t);
  const req = client(base);
  const admin = await loginAdmin(base, req);

  const teacher1 = await makeTeacher(base, req, admin, 'wb-teacher1');
  const put1 = await req('PUT', '/api/admin/teachers/' + teacher1.id, { jar: admin, body: { expiresAt: null, inviteQuota: 5 } });
  assert.equal(put1.status, 200, JSON.stringify(put1.body));
  const student1 = await makeStudent(base, req, teacher1.jar, 'wb-stu1');

  const teacher2 = await makeTeacher(base, req, admin, 'wb-teacher2');
  const put2 = await req('PUT', '/api/admin/teachers/' + teacher2.id, { jar: admin, body: { expiresAt: null, inviteQuota: 1 } });
  assert.equal(put2.status, 200, JSON.stringify(put2.body));
  const student2 = await makeStudent(base, req, teacher2.jar, 'wb-stu2');

  // student1 staff 全错 -> 记 5 条错题
  const staff = await createExercise(base, req, student1.jar, 'staff', { count: 5, difficulty: 'basic' });
  const staffWrong = staff.questions.map((q) => ({ id: q.id, notes: wrongNote(q.answer.notes[0], ['C', 'D', 'E']) }));
  const staffDone = await complete(base, req, student1.jar, staff.token, staffWrong);
  assert.equal(staffDone.status, 201, JSON.stringify(staffDone.body));
  assert.equal(staffDone.body.summary.totalNotes, 5);
  assert.equal(staffDone.body.summary.correctNotes, 0);

  let mine = await req('GET', '/api/wrong-answers', { jar: student1.jar });
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.items.length, 5);
  for (const item of mine.body.items) {
    assert.equal(item.mode, 'staff');
    assert.ok(Number.isInteger(item.id) && Number.isInteger(item.createdAt));
    const q = staff.questions.find((x) => JSON.stringify({ prompt: x.prompt, answer: x.answer }) === JSON.stringify({ prompt: item.prompt, answer: item.answer }));
    assert.ok(q, '错题 prompt/answer 快照应与原题一致');
    const a = staffWrong.find((x) => x.id === q.id);
    assert.deepEqual(item.wrongNotes, a.notes);
  }

  // 同一 token 再交一次不同错误答案 -> 同题去重，仅保留最新
  const staffWrong2 = staff.questions.map((q) => ({ id: q.id, notes: wrongNote(q.answer.notes[0], ['E', 'F', 'G']) }));
  const staffDone2 = await complete(base, req, student1.jar, staff.token, staffWrong2);
  assert.equal(staffDone2.status, 201, JSON.stringify(staffDone2.body));
  assert.equal(staffDone2.body.summary.correctNotes, 0);
  mine = await req('GET', '/api/wrong-answers', { jar: student1.jar });
  assert.equal(mine.body.items.length, 5, '同题去重后应仍为 5 条');
  for (const item of mine.body.items) {
    const q = staff.questions.find((x) => JSON.stringify({ prompt: x.prompt, answer: x.answer }) === JSON.stringify({ prompt: item.prompt, answer: item.answer }));
    const a = staffWrong2.find((x) => x.id === q.id);
    assert.deepEqual(item.wrongNotes, a.notes, '应保留最新提交的错误答案');
  }

  // redo 同 mode 成功，并按 ids 顺序重映射 id
  const staffIds = mine.body.items.map((x) => x.id);
  const redo = await req('POST', '/api/exercises/redo', { jar: student1.jar, body: { ids: staffIds } });
  assert.equal(redo.status, 201, JSON.stringify(redo.body));
  assert.equal(redo.body.questions.length, 5);
  assert.deepEqual(redo.body.questions.map((q) => q.id), [0, 1, 2, 3, 4]);
  for (let i = 0; i < 5; i++) {
    const src = mine.body.items.find((x) => x.id === staffIds[i]);
    assert.deepEqual(redo.body.questions[i].prompt, src.prompt);
    assert.deepEqual(redo.body.questions[i].answer, src.answer);
  }

  // redo 后全对 complete -> 记入 exercises，且不新增错题
  const redoDone = await complete(base, req, student1.jar, redo.body.token, redo.body.questions.map((q) => ({ id: q.id, notes: q.answer.notes })));
  assert.equal(redoDone.status, 201, JSON.stringify(redoDone.body));
  assert.equal(redoDone.body.summary.totalNotes, 5);
  assert.equal(redoDone.body.summary.correctNotes, 5);
  mine = await req('GET', '/api/wrong-answers', { jar: student1.jar });
  assert.equal(mine.body.items.length, 5, '全对 redo 不应新增错题');

  // 非法 ids 校验
  const badIds = [
    [],
    [1, 1],
    [0],
    ['1'],
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51],
  ];
  for (const ids of badIds) {
    const r = await req('POST', '/api/exercises/redo', { jar: student1.jar, body: { ids } });
    assert.equal(r.status, 400, JSON.stringify(ids));
    assert.equal(r.body.error.code, 'BAD_SETTINGS');
  }

  // student1 chord 全错 -> 跨 mode redo 400
  const chord = await createExercise(base, req, student1.jar, 'chord', { count: 5 });
  const chordWrong = chord.questions.map((q) => ({ id: q.id, notes: [{ step: 'C', alter: 0, octave: 4 }] }));
  const chordDone = await complete(base, req, student1.jar, chord.token, chordWrong);
  assert.equal(chordDone.status, 201, JSON.stringify(chordDone.body));
  assert.equal(chordDone.body.summary.correctNotes, 0);

  mine = await req('GET', '/api/wrong-answers?mode=chord', { jar: student1.jar });
  assert.equal(mine.status, 200);
  assert.equal(mine.body.items.length, 5);
  const chordId = mine.body.items[0].id;
  const cross = await req('POST', '/api/exercises/redo', { jar: student1.jar, body: { ids: [staffIds[0], chordId] } });
  assert.equal(cross.status, 400);
  assert.equal(cross.body.error.code, 'BAD_SETTINGS');

  // 学生 mode 过滤与非法 mode
  const staffOnly = await req('GET', '/api/wrong-answers?mode=staff', { jar: student1.jar });
  assert.equal(staffOnly.status, 200);
  assert.equal(staffOnly.body.items.length, 5);
  assert.ok(staffOnly.body.items.every((x) => x.mode === 'staff'));
  const badMode = await req('GET', '/api/wrong-answers?mode=bogus', { jar: student1.jar });
  assert.equal(badMode.status, 400);
  assert.equal(badMode.body.error.code, 'BAD_SETTINGS');

  // student2 staff 全错 -> 他人 id redo 404
  const staff2 = await createExercise(base, req, student2.jar, 'staff', { count: 5, difficulty: 'basic' });
  const staff2Wrong = staff2.questions.map((q) => ({ id: q.id, notes: wrongNote(q.answer.notes[0], ['C', 'D', 'E']) }));
  const staff2Done = await complete(base, req, student2.jar, staff2.token, staff2Wrong);
  assert.equal(staff2Done.status, 201, JSON.stringify(staff2Done.body));
  const mine2 = await req('GET', '/api/wrong-answers', { jar: student2.jar });
  assert.equal(mine2.body.items.length, 5);
  const otherId = mine2.body.items[0].id;
  const otherRedo = await req('POST', '/api/exercises/redo', { jar: student1.jar, body: { ids: [otherId] } });
  assert.equal(otherRedo.status, 404);
  assert.equal(otherRedo.body.error.code, 'WRONG_ANSWER_NOT_FOUND');
  const missingRedo = await req('POST', '/api/exercises/redo', { jar: student1.jar, body: { ids: [999999] } });
  assert.equal(missingRedo.status, 404);
  assert.equal(missingRedo.body.error.code, 'WRONG_ANSWER_NOT_FOUND');

  // 教师列表：JOIN 用户名 + studentId/mode 过滤
  const allT = await req('GET', '/api/teacher/wrong-answers', { jar: teacher1.jar });
  assert.equal(allT.status, 200, JSON.stringify(allT.body));
  assert.equal(allT.body.items.length, 10);
  assert.ok(allT.body.items.every((x) => x.userId === student1.id && x.username === 'wb-stu1'));
  assert.ok(!allT.body.items.some((x) => x.userId === student2.id));

  const byStudent = await req('GET', '/api/teacher/wrong-answers?studentId=' + student1.id, { jar: teacher1.jar });
  assert.equal(byStudent.status, 200);
  assert.equal(byStudent.body.items.length, 10);
  assert.ok(byStudent.body.items.every((x) => x.userId === student1.id));

  const byMode = await req('GET', '/api/teacher/wrong-answers?mode=staff', { jar: teacher1.jar });
  assert.equal(byMode.status, 200);
  assert.equal(byMode.body.items.length, 5);
  assert.ok(byMode.body.items.every((x) => x.mode === 'staff'));

  const byStudentMode = await req('GET', '/api/teacher/wrong-answers?studentId=' + student1.id + '&mode=chord', { jar: teacher1.jar });
  assert.equal(byStudentMode.status, 200);
  assert.equal(byStudentMode.body.items.length, 5);
  assert.ok(byStudentMode.body.items.every((x) => x.mode === 'chord' && x.userId === student1.id));

  const foreignStudent = await req('GET', '/api/teacher/wrong-answers?studentId=' + student2.id, { jar: teacher1.jar });
  assert.equal(foreignStudent.status, 400);
  assert.equal(foreignStudent.body.error.code, 'BAD_SETTINGS');
  const missingStudent = await req('GET', '/api/teacher/wrong-answers?studentId=999999', { jar: teacher1.jar });
  assert.equal(missingStudent.status, 400);
  assert.equal(missingStudent.body.error.code, 'BAD_SETTINGS');

  // 教师删除：本人学员 200，非本人学员 404
  const delOwn = await req('DELETE', '/api/teacher/wrong-answers/' + staffIds[0], { jar: teacher1.jar });
  assert.equal(delOwn.status, 200, JSON.stringify(delOwn.body));
  assert.deepEqual(delOwn.body, { ok: true });
  const afterDel = await req('GET', '/api/teacher/wrong-answers?mode=staff', { jar: teacher1.jar });
  assert.equal(afterDel.body.items.length, 4);
  assert.ok(!afterDel.body.items.some((x) => x.id === staffIds[0]));

  const delForeign = await req('DELETE', '/api/teacher/wrong-answers/' + otherId, { jar: teacher1.jar });
  assert.equal(delForeign.status, 404);
  assert.equal(delForeign.body.error.code, 'WRONG_ANSWER_NOT_FOUND');
  const delMissing = await req('DELETE', '/api/teacher/wrong-answers/999999', { jar: teacher1.jar });
  assert.equal(delMissing.status, 404);
  assert.equal(delMissing.body.error.code, 'WRONG_ANSWER_NOT_FOUND');

  // 学生端视角同步：删除后本人列表也少一条
  const mineAfterDel = await req('GET', '/api/wrong-answers?mode=staff', { jar: student1.jar });
  assert.equal(mineAfterDel.body.items.length, 4);
});
