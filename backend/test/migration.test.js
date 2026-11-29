import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-migrate-'));
const dbPath = path.join(dataDir, 'music-practice.db');

function buildOldDb() {
  const old = new DatabaseSync(dbPath);
  old.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (
      id            INTEGER PRIMARY KEY,
      username      TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      salt          TEXT NOT NULL,
      created_at    INTEGER NOT NULL
    );
    CREATE TABLE exercises (
      id            INTEGER PRIMARY KEY,
      user_id       INTEGER NOT NULL REFERENCES users(id),
      mode          TEXT NOT NULL CHECK(mode IN ('staff','chord')),
      settings      TEXT NOT NULL,
      total_notes   INTEGER NOT NULL,
      correct_notes INTEGER NOT NULL,
      duration_ms   INTEGER NOT NULL,
      created_at    INTEGER NOT NULL
    );
    CREATE INDEX idx_exercises_user ON exercises(user_id, id DESC);
    CREATE TABLE bank_questions (
      id         INTEGER PRIMARY KEY,
      mode       TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval')),
      prompt     TEXT NOT NULL,
      answer     TEXT NOT NULL,
      source     TEXT NOT NULL DEFAULT 'teacher',
      teacher_id INTEGER,
      created_at INTEGER NOT NULL
    );
    INSERT INTO users (id, username, password_hash, salt, created_at) VALUES (1, 'u1', 'h', 's', 0);
    INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at)
      VALUES (1, 'staff', '{"count":5}', 5, 5, 100, 1),
             (1, 'chord', '{"count":3}', 3, 2, 200, 2);
    INSERT INTO bank_questions (id, mode, prompt, answer, source, teacher_id, created_at)
      VALUES (1, 'chord', '{}', '{}', 'teacher', NULL, 10);
  `);
  old.close();
}

test('旧 exercises/bank_questions 表 CHECK 自动迁移：保留数据并支持 recognize', async () => {
  buildOldDb();
  process.env.DATA_DIR = dataDir;
  const { db } = await import('../src/db.js');

  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'exercises'").get();
  assert.ok(row && row.sql.includes('recognize'), '迁移后 exercises CHECK 应包含 recognize');
  const bankRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bank_questions'").get();
  assert.ok(bankRow && bankRow.sql.includes('recognize'), '迁移后 bank_questions CHECK 应包含 recognize');

  const oldRows = db.prepare('SELECT id, mode, total_notes, correct_notes, duration_ms FROM exercises ORDER BY id').all();
  assert.equal(oldRows.length, 2);
  assert.deepEqual({ ...oldRows[0] }, { id: 1, mode: 'staff', total_notes: 5, correct_notes: 5, duration_ms: 100 });
  assert.deepEqual({ ...oldRows[1] }, { id: 2, mode: 'chord', total_notes: 3, correct_notes: 2, duration_ms: 200 });
  const oldBank = db.prepare('SELECT id, mode FROM bank_questions ORDER BY id').all();
  assert.deepEqual({ ...oldBank[0] }, { id: 1, mode: 'chord' });

  const insScale = db.prepare('INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(1, 'scale', '{}', 15, 15, 300, 3);
  assert.equal(Number(insScale.lastInsertRowid), 3);
  const insInterval = db.prepare('INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(1, 'interval', '{}', 1, 1, 400, 4);
  assert.equal(Number(insInterval.lastInsertRowid), 4);
  const insRecognize = db.prepare('INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(1, 'recognize', '{}', 2, 2, 500, 5);
  assert.equal(Number(insRecognize.lastInsertRowid), 5);
  const insBank = db.prepare("INSERT INTO bank_questions (mode, prompt, answer, source, teacher_id, created_at) VALUES ('recognize', '{}', '{}', 'teacher', NULL, 11)").run();
  assert.equal(Number(insBank.lastInsertRowid), 2);

  const modes = db.prepare('SELECT mode FROM exercises ORDER BY id').all().map(r => r.mode);
  assert.deepEqual(modes, ['staff', 'chord', 'scale', 'interval', 'recognize']);

  db.close();

  const script = `
    process.env.DATA_DIR = process.argv[1];
    const { db } = await import('./src/db.js');
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='exercises'").get();
    const brow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='bank_questions'").get();
    console.log('idempotent=' + row.sql.includes('recognize') + '/' + brow.sql.includes('recognize')
      + ' rows=' + db.prepare('SELECT COUNT(*) AS n FROM exercises').get().n
      + ' bankRows=' + db.prepare('SELECT COUNT(*) AS n FROM bank_questions').get().n);
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script, dataDir], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DATA_DIR: dataDir },
    encoding: 'utf8',
  });
  assert.ok(out.includes('idempotent=true/true rows=5 bankRows=2'), '再次加载应 no-op 且数据完整: ' + out.trim());
});

test('旧 users/invite_codes 表自动补教师模式列：幂等且保留数据', async () => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-migrate2-'));
  const dbPath2 = path.join(dir2, 'music-practice.db');
  const old = new DatabaseSync(dbPath2);
  old.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (
      id            INTEGER PRIMARY KEY,
      username      TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      salt          TEXT NOT NULL,
      created_at    INTEGER NOT NULL
    );
    CREATE TABLE invite_codes (
      id         INTEGER PRIMARY KEY,
      code       TEXT UNIQUE NOT NULL,
      max_uses   INTEGER NOT NULL,
      used_count INTEGER NOT NULL,
      expires_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE exercises (
      id            INTEGER PRIMARY KEY,
      user_id       INTEGER NOT NULL REFERENCES users(id),
      mode          TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval')),
      settings      TEXT NOT NULL,
      total_notes   INTEGER NOT NULL,
      correct_notes INTEGER NOT NULL,
      duration_ms   INTEGER NOT NULL,
      created_at    INTEGER NOT NULL
    );
    INSERT INTO users (id, username, password_hash, salt, created_at) VALUES (1, 'u1', 'h', 's', 0);
    INSERT INTO invite_codes (id, code, max_uses, used_count, expires_at, created_at) VALUES (1, 'ABCD2345', 3, 1, NULL, 0);
  `);
  old.close();

  const script = `
    process.env.DATA_DIR = process.argv[1];
    const { db } = await import('./src/db.js');
    const ucols = db.prepare("PRAGMA table_info('users')").all().map(c => c.name);
    const icols = db.prepare("PRAGMA table_info('invite_codes')").all().map(c => c.name);
    const u = db.prepare('SELECT role, teacher_id, expires_at, invite_quota FROM users WHERE id = 1').get();
    const inv = db.prepare('SELECT kind, teacher_id, used_count FROM invite_codes WHERE id = 1').get();
    const t = db.prepare("INSERT INTO users (username, password_hash, salt, role, teacher_id, expires_at, invite_quota, created_at) VALUES ('tea', 'h', 's', 'teacher', NULL, NULL, 2, 1)").run();
    const sc = db.prepare("INSERT INTO invite_codes (code, kind, teacher_id, max_uses, used_count, expires_at, created_at) VALUES ('WXYZ5678', 'student', ?, 2, 0, NULL, 1)").run(Number(t.lastInsertRowid));
    const migrated = {
      ucols: ucols.filter(c => ['role','teacher_id','expires_at','invite_quota'].includes(c)),
      icols: icols.filter(c => ['kind','teacher_id'].includes(c)),
      u,
      inv,
      teaId: Number(t.lastInsertRowid),
      scId: Number(sc.lastInsertRowid),
    };
    const { db: db2 } = await import('./src/db.js?again=1');
    const again = db2.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    console.log('MIGRATED=' + JSON.stringify({ migrated, again }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script, dir2], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DATA_DIR: dir2 },
    encoding: 'utf8',
  });
  const line = out.split('\n').find(l => l.startsWith('MIGRATED='));
  assert.ok(line, '子进程应输出 MIGRATED: ' + out.trim());
  const { migrated, again } = JSON.parse(line.slice('MIGRATED='.length));
  assert.deepEqual(migrated.ucols, ['role', 'teacher_id', 'expires_at', 'invite_quota']);
  assert.deepEqual(migrated.icols, ['kind', 'teacher_id']);
  assert.deepEqual({ ...migrated.u }, { role: 'student', teacher_id: null, expires_at: null, invite_quota: 0 });
  assert.deepEqual({ ...migrated.inv }, { kind: 'student', teacher_id: null, used_count: 1 });
  assert.ok(migrated.teaId > 0 && migrated.scId > 0);
  assert.equal(again, 2);
});
