import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-teacher-'));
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
  assert.equal(code.body.code.kind, 'teacher');
  assert.equal(code.body.code.teacherId, null);
  const t = await req('POST', '/api/auth/register', { body: { username, password: 'secret1', inviteCode: code.body.code.code } });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  assert.equal(t.body.user.role, 'teacher');
  const j = jar();
  const login = await req('POST', '/api/auth/login', { jar: j, body: { username, password: 'secret1' } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return j;
}

test('教师模式：配额、到期、题库、布置与 bankIds 出题', async (t) => {
  const base = await startServer(t);
  const req = client(base);
  const admin = await loginAdmin(base, req);

  const teacherJar = await makeTeacher(base, req, admin, 'teacher1');
  const teacherMe = await req('GET', '/api/auth/me', { jar: teacherJar });
  assert.equal(teacherMe.status, 200);
  assert.equal(teacherMe.body.user.role, 'teacher');
  const teacherId = teacherMe.body.user.id;

  const put = await req('PUT', '/api/admin/teachers/' + teacherId, { jar: admin, body: { expiresAt: null, inviteQuota: 2 } });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.equal(put.body.teacher.inviteQuota, 2);
  assert.equal(put.body.teacher.studentCount, 0);
  assert.equal(put.body.teacher.expiresAt, null);

  const list0 = await req('GET', '/api/teacher/invite-codes', { jar: teacherJar });
  assert.equal(list0.status, 200);
  assert.deepEqual(list0.body.codes, []);

  const c1 = await req('POST', '/api/teacher/invite-codes', { jar: teacherJar, body: { maxUses: 1, expiresAt: null } });
  assert.equal(c1.status, 201, JSON.stringify(c1.body));
  assert.equal(c1.body.inviteQuota, 1);
  assert.equal(c1.body.code.usedCount, 0);
  assert.ok(!('kind' in c1.body.code));

  const c2 = await req('POST', '/api/teacher/invite-codes', { jar: teacherJar, body: { maxUses: 1, expiresAt: null } });
  assert.equal(c2.status, 201);
  assert.equal(c2.body.inviteQuota, 0);

  const over = await req('POST', '/api/teacher/invite-codes', { jar: teacherJar, body: { maxUses: 1, expiresAt: null } });
  assert.equal(over.status, 403);
  assert.equal(over.body.error.code, 'QUOTA_EXCEEDED');

  const del1 = await req('DELETE', '/api/teacher/invite-codes/' + c1.body.code.id, { jar: teacherJar });
  assert.equal(del1.status, 200, JSON.stringify(del1.body));
  assert.equal(del1.body.inviteQuota, 1);

  const c3 = await req('POST', '/api/teacher/invite-codes', { jar: teacherJar, body: { maxUses: 1, expiresAt: null } });
  assert.equal(c3.status, 201);
  assert.equal(c3.body.inviteQuota, 0);

  const stu = await req('POST', '/api/auth/register', { body: { username: 'stu1', password: 'secret1', inviteCode: c3.body.code.code } });
  assert.equal(stu.status, 201, JSON.stringify(stu.body));
  assert.equal(stu.body.user.role, 'student');
  const studentJar = jar();
  const stuLogin = await req('POST', '/api/auth/login', { jar: studentJar, body: { username: 'stu1', password: 'secret1' } });
  assert.equal(stuLogin.status, 200, JSON.stringify(stuLogin.body));
  const studentMe = await req('GET', '/api/auth/me', { jar: studentJar });
  assert.equal(studentMe.body.user.role, 'student');

  const students = await req('GET', '/api/teacher/students', { jar: teacherJar });
  assert.equal(students.status, 200);
  assert.equal(students.body.students.length, 1);
  assert.equal(students.body.students[0].username, 'stu1');
  assert.equal(students.body.students[0].totalNotes, 0);
  assert.equal(students.body.students[0].accuracy, null);
  assert.deepEqual(Object.keys(students.body.students[0].byMode), ['staff', 'chord', 'scale', 'interval', 'recognize']);

  const stats = await req('GET', '/api/admin/stats', { jar: admin });
  assert.equal(stats.status, 200);
  const tRow = stats.body.users.find((u) => u.username === 'teacher1');
  const sRow = stats.body.users.find((u) => u.username === 'stu1');
  assert.equal(tRow.role, 'teacher');
  assert.equal(tRow.expiresAt, null);
  assert.equal(tRow.inviteQuota, 0);
  assert.equal(sRow.role, 'student');
  assert.equal(sRow.teacherId, teacherId);
  assert.equal(sRow.expiresAt, null);
  assert.equal(sRow.inviteQuota, 0);

  const teachers = await req('GET', '/api/admin/teachers', { jar: admin });
  assert.equal(teachers.status, 200);
  const tAdmin = teachers.body.teachers.find((x) => x.id === teacherId);
  assert.equal(tAdmin.studentCount, 1);
  assert.equal(tAdmin.inviteQuota, 0);

  const qNote = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: { mode: 'staff', input: { type: 'note', pitch: { step: 'C', alter: 0, octave: 4 } } },
  });
  assert.equal(qNote.status, 201, JSON.stringify(qNote.body));
  assert.equal(qNote.body.question.mode, 'staff');
  assert.equal(qNote.body.question.prompt.clef, 'treble');
  assert.equal(qNote.body.question.source, 'teacher');
  assert.equal(qNote.body.question.teacherId, teacherId);
  const staffNoteId = qNote.body.question.id;

  const qChord = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: {
      mode: 'staff',
      input: { type: 'chord', notes: [{ step: 'C', alter: 0, octave: 4 }, { step: 'E', alter: 0, octave: 4 }, { step: 'G', alter: 0, octave: 4 }] },
    },
  });
  assert.equal(qChord.status, 201, JSON.stringify(qChord.body));
  assert.equal(qChord.body.question.prompt.type, 'chord');
  const staffChordId = qChord.body.question.id;

  const qChordBad = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: {
      mode: 'staff',
      input: { type: 'chord', notes: [{ step: 'C', alter: 0, octave: 4 }, { step: 'C', alter: 1, octave: 4 }] },
    },
  });
  assert.equal(qChordBad.status, 400);
  assert.equal(qChordBad.body.error.code, 'BAD_QUESTION');

  const qSymbol = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: { mode: 'chord', input: { type: 'symbol', root: { step: 'C', alter: 0 }, suffix: '7' } },
  });
  assert.equal(qSymbol.status, 201, JSON.stringify(qSymbol.body));
  assert.equal(qSymbol.body.question.prompt.symbol, 'C7');
  assert.equal(qSymbol.body.question.answer.pitchClasses.length, 4);
  const chordSymbolId = qSymbol.body.question.id;

  const qSymbolBad = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: { mode: 'chord', input: { type: 'symbol', root: { step: 'C', alter: 0 }, suffix: 'x' } },
  });
  assert.equal(qSymbolBad.status, 400);
  assert.equal(qSymbolBad.body.error.code, 'BAD_QUESTION');

  const qCustom = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: {
      mode: 'chord',
      input: { type: 'custom', symbol: 'X', nameZh: '自定义', pitchClasses: [{ step: 'C', alter: 0 }, { step: 'E', alter: 0 }, { step: 'G', alter: 0 }] },
    },
  });
  assert.equal(qCustom.status, 201, JSON.stringify(qCustom.body));
  assert.equal(qCustom.body.question.prompt.symbol, 'X');

  const qCustomDup = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: {
      mode: 'chord',
      input: { type: 'custom', symbol: 'X', nameZh: '重复', pitchClasses: [{ step: 'C', alter: 0 }, { step: 'C', alter: 0 }, { step: 'E', alter: 0 }] },
    },
  });
  assert.equal(qCustomDup.status, 400);
  assert.equal(qCustomDup.body.error.code, 'BAD_QUESTION');

  const qScale = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: { mode: 'scale', input: { rootName: 'D', category: 'major' } },
  });
  assert.equal(qScale.status, 201, JSON.stringify(qScale.body));
  assert.equal(qScale.body.question.prompt.name, 'D 自然大调');
  assert.equal(qScale.body.question.answer.notes.length, 15);
  const scaleId = qScale.body.question.id;

  const qInterval = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: { mode: 'interval', input: { rootName: 'C', intervalName: '大三度', direction: 'up' } },
  });
  assert.equal(qInterval.status, 201, JSON.stringify(qInterval.body));
  assert.equal(qInterval.body.question.prompt.intervalName, '大三度');
  assert.equal(qInterval.body.question.answer.pitchClasses.length, 2);

  const bankList = await req('GET', '/api/teacher/bank-questions', { jar: teacherJar });
  assert.equal(bankList.status, 200);
  assert.ok(bankList.body.questions.length >= 6, JSON.stringify(bankList.body.questions));
  for (const q of bankList.body.questions) {
    assert.equal(q.source, 'teacher');
    assert.equal(q.teacherId, teacherId);
  }

  const putGroup = await req('PUT', '/api/teacher/assignments', {
    jar: teacherJar,
    body: {
      scope: 'group',
      items: [
        { kind: 'plan', mode: 'staff', settings: { count: 5, difficulty: 'basic' } },
        { kind: 'bank', bankQuestionId: staffNoteId },
      ],
    },
  });
  assert.equal(putGroup.status, 200, JSON.stringify(putGroup.body));

  const getGroup = await req('GET', '/api/teacher/assignments', { jar: teacherJar });
  assert.equal(getGroup.status, 200);
  assert.equal(getGroup.body.group.items.length, 2);
  assert.deepEqual(getGroup.body.group.items[0], {
    id: getGroup.body.group.items[0].id,
    kind: 'plan',
    mode: 'staff',
    settings: { count: 5, difficulty: 'basic' },
  });
  assert.equal(getGroup.body.group.items[1].kind, 'bank');
  assert.equal(getGroup.body.group.items[1].bankQuestionId, staffNoteId);
  assert.equal(getGroup.body.group.items[1].mode, 'staff');
  assert.equal(getGroup.body.group.items[1].prompt.type, 'note');
  assert.equal(getGroup.body.personal.items.length, 0);

  const putPersonal = await req('PUT', '/api/teacher/assignments', {
    jar: teacherJar,
    body: { scope: 'student', studentId: studentMe.body.user.id, items: [{ kind: 'plan', mode: 'chord', settings: { count: 6 } }] },
  });
  assert.equal(putPersonal.status, 200, JSON.stringify(putPersonal.body));

  const getPersonal = await req('GET', '/api/teacher/assignments?studentId=' + studentMe.body.user.id, { jar: teacherJar });
  assert.equal(getPersonal.status, 200);
  assert.equal(getPersonal.body.group.items.length, 2);
  assert.equal(getPersonal.body.personal.items.length, 1);
  assert.equal(getPersonal.body.personal.items[0].mode, 'chord');
  assert.deepEqual(getPersonal.body.personal.items[0].settings, { count: 6 });

  const badScope = await req('PUT', '/api/teacher/assignments', {
    jar: teacherJar,
    body: { scope: 'student', studentId: 999999, items: [] },
  });
  assert.equal(badScope.status, 404);
  assert.equal(badScope.body.error.code, 'NOT_FOUND');

  const myAssign = await req('GET', '/api/my/assignments', { jar: studentJar });
  assert.equal(myAssign.status, 200);
  assert.equal(myAssign.body.items.length, 1);
  assert.equal(myAssign.body.items[0].kind, 'plan');
  assert.equal(myAssign.body.items[0].mode, 'chord');

  const bankExercise = await req('POST', '/api/exercises', {
    jar: studentJar,
    body: { mode: 'staff', settings: { bankIds: [staffNoteId, staffChordId] } },
  });
  assert.equal(bankExercise.status, 201, JSON.stringify(bankExercise.body));
  assert.equal(bankExercise.body.questions.length, 2);
  assert.equal(bankExercise.body.questions[0].prompt.type, 'note');
  const bankDone = await req('POST', '/api/exercises/complete', {
    jar: studentJar,
    body: {
      token: bankExercise.body.token,
      answers: bankExercise.body.questions.map((q) => ({ id: q.id, notes: q.answer.notes })),
      durationMs: 500,
    },
  });
  assert.equal(bankDone.status, 201, JSON.stringify(bankDone.body));
  assert.equal(bankDone.body.summary.totalNotes, 2);
  assert.equal(bankDone.body.summary.correctNotes, 2);

  const bankMissing = await req('POST', '/api/exercises', {
    jar: studentJar,
    body: { mode: 'staff', settings: { bankIds: [999999] } },
  });
  assert.equal(bankMissing.status, 400);
  assert.equal(bankMissing.body.error.code, 'QUESTION_NOT_FOUND');

  const bankEmpty = await req('POST', '/api/exercises', {
    jar: studentJar,
    body: { mode: 'staff', settings: { bankIds: [] } },
  });
  assert.equal(bankEmpty.status, 400);
  assert.equal(bankEmpty.body.error.code, 'BAD_SETTINGS');

  const scaleExercise = await req('POST', '/api/exercises', {
    jar: studentJar,
    body: { mode: 'scale', settings: { bankIds: [scaleId] } },
  });
  assert.equal(scaleExercise.status, 201, JSON.stringify(scaleExercise.body));
  assert.equal(scaleExercise.body.questions.length, 1);
  const scaleDone = await req('POST', '/api/exercises/complete', {
    jar: studentJar,
    body: {
      token: scaleExercise.body.token,
      answers: [{ id: 0, notes: scaleExercise.body.questions[0].answer.notes }],
      durationMs: 500,
    },
  });
  assert.equal(scaleDone.status, 201, JSON.stringify(scaleDone.body));
  assert.equal(scaleDone.body.summary.totalNotes, 15);
  assert.equal(scaleDone.body.summary.correctNotes, 15);

  const delOwn = await req('DELETE', '/api/teacher/bank-questions/' + staffChordId, { jar: teacherJar });
  assert.equal(delOwn.status, 200, JSON.stringify(delOwn.body));
  const bankListAfter = await req('GET', '/api/teacher/bank-questions', { jar: teacherJar });
  assert.ok(!bankListAfter.body.questions.some((q) => q.id === staffChordId));

  const expire = await req('PUT', '/api/admin/teachers/' + teacherId, { jar: admin, body: { expiresAt: Date.now() - 1000, inviteQuota: 0 } });
  assert.equal(expire.status, 200);

  const teacherLogin = await req('POST', '/api/auth/login', { body: { username: 'teacher1', password: 'secret1' } });
  assert.equal(teacherLogin.status, 403);
  assert.equal(teacherLogin.body.error.code, 'ACCOUNT_EXPIRED');

  const studentLogin = await req('POST', '/api/auth/login', { body: { username: 'stu1', password: 'secret1' } });
  assert.equal(studentLogin.status, 403);
  assert.equal(studentLogin.body.error.code, 'GROUP_EXPIRED');

  const teacherOldSession = await req('GET', '/api/teacher/students', { jar: teacherJar });
  assert.equal(teacherOldSession.status, 403);
  assert.equal(teacherOldSession.body.error.code, 'ACCOUNT_EXPIRED');

  const studentOldSession = await req('GET', '/api/my/assignments', { jar: studentJar });
  assert.equal(studentOldSession.status, 403);
  assert.equal(studentOldSession.body.error.code, 'GROUP_EXPIRED');

  const restore = await req('PUT', '/api/admin/teachers/' + teacherId, { jar: admin, body: { expiresAt: null, inviteQuota: 0 } });
  assert.equal(restore.status, 200);
  const studentLogin2 = await req('POST', '/api/auth/login', { body: { username: 'stu1', password: 'secret1' } });
  assert.equal(studentLogin2.status, 200);
});

test('教师模式：管理员教师管理、删除教师解绑学员、题库保留', async (t) => {
  const base = await startServer(t);
  const req = client(base);
  const admin = await loginAdmin(base, req);

  const teacherJar = await makeTeacher(base, req, admin, 'teacher2');
  const teacherMe = await req('GET', '/api/auth/me', { jar: teacherJar });
  const teacherId = teacherMe.body.user.id;

  const put = await req('PUT', '/api/admin/teachers/' + teacherId, { jar: admin, body: { expiresAt: null, inviteQuota: 1 } });
  assert.equal(put.status, 200);
  assert.equal(put.body.teacher.inviteQuota, 1);

  const sc = await req('POST', '/api/teacher/invite-codes', { jar: teacherJar, body: { maxUses: 1, expiresAt: null } });
  assert.equal(sc.status, 201, JSON.stringify(sc.body));

  const stu = await req('POST', '/api/auth/register', { body: { username: 'stu2', password: 'secret1', inviteCode: sc.body.code.code } });
  assert.equal(stu.status, 201, JSON.stringify(stu.body));
  const studentJar = jar();
  const stuLogin = await req('POST', '/api/auth/login', { jar: studentJar, body: { username: 'stu2', password: 'secret1' } });
  assert.equal(stuLogin.status, 200, JSON.stringify(stuLogin.body));

  const q = await req('POST', '/api/teacher/bank-questions', {
    jar: teacherJar,
    body: { mode: 'staff', input: { type: 'note', pitch: { step: 'E', alter: 0, octave: 4 } } },
  });
  assert.equal(q.status, 201, JSON.stringify(q.body));
  const qid = q.body.question.id;

  const putAssign = await req('PUT', '/api/teacher/assignments', {
    jar: teacherJar,
    body: { scope: 'group', items: [{ kind: 'plan', mode: 'staff', settings: { count: 5 } }] },
  });
  assert.equal(putAssign.status, 200);

  const codes = await req('GET', '/api/admin/invite-codes', { jar: admin });
  assert.equal(codes.status, 200);
  for (const c of codes.body.codes) {
    assert.ok('kind' in c);
    assert.ok('teacherId' in c);
  }

  const teachers = await req('GET', '/api/admin/teachers', { jar: admin });
  const tAdmin = teachers.body.teachers.find((x) => x.id === teacherId);
  assert.equal(tAdmin.studentCount, 1);

  const del = await req('DELETE', '/api/admin/users/' + teacherId, { jar: admin });
  assert.equal(del.status, 200, JSON.stringify(del.body));

  const teachersAfter = await req('GET', '/api/admin/teachers', { jar: admin });
  assert.ok(!teachersAfter.body.teachers.some((x) => x.id === teacherId));

  const stats = await req('GET', '/api/admin/stats', { jar: admin });
  const sRow = stats.body.users.find((u) => u.username === 'stu2');
  assert.ok(sRow);
  assert.equal(sRow.role, 'student');
  assert.equal(sRow.teacherId, null);

  const studentLogin = jar();
  const studentLoginRes = await req('POST', '/api/auth/login', { jar: studentLogin, body: { username: 'stu2', password: 'secret1' } });
  assert.equal(studentLoginRes.status, 200);
  assert.equal(studentLoginRes.body.user.role, 'student');

  const myAssign = await req('GET', '/api/my/assignments', { jar: studentLogin });
  assert.equal(myAssign.status, 200);
  assert.deepEqual(myAssign.body.items, []);

  const delQ = await req('DELETE', '/api/admin/bank-questions/' + qid, { jar: admin });
  assert.equal(delQ.status, 200, JSON.stringify(delQ.body));

  const delQMissing = await req('DELETE', '/api/admin/bank-questions/999999', { jar: admin });
  assert.equal(delQMissing.status, 404);
  assert.equal(delQMissing.body.error.code, 'QUESTION_NOT_FOUND');

  const delTeacherMissing = await req('DELETE', '/api/admin/users/999999', { jar: admin });
  assert.equal(delTeacherMissing.status, 404);
  assert.equal(delTeacherMissing.body.error.code, 'USER_NOT_FOUND');
});
