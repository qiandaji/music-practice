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
    INSERT INTO users (id, username, password_hash, salt, created_at) VALUES (1, 'u1', 'h', 's', 0);
    INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at)
      VALUES (1, 'staff', '{"count":5}', 5, 5, 100, 1),
             (1, 'chord', '{"count":3}', 3, 2, 200, 2);
  `);
  old.close();
}

test('旧 exercises 表 CHECK 自动迁移：保留数据并支持 scale/interval', async () => {
  buildOldDb();
  process.env.DATA_DIR = dataDir;
  const { db } = await import('../src/db.js');

  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'exercises'").get();
  assert.ok(row && row.sql.includes('interval'), '迁移后 CHECK 应包含 interval');

  const oldRows = db.prepare('SELECT id, mode, total_notes, correct_notes, duration_ms FROM exercises ORDER BY id').all();
  assert.equal(oldRows.length, 2);
  assert.deepEqual({ ...oldRows[0] }, { id: 1, mode: 'staff', total_notes: 5, correct_notes: 5, duration_ms: 100 });
  assert.deepEqual({ ...oldRows[1] }, { id: 2, mode: 'chord', total_notes: 3, correct_notes: 2, duration_ms: 200 });

  const insScale = db.prepare('INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(1, 'scale', '{}', 15, 15, 300, 3);
  assert.equal(Number(insScale.lastInsertRowid), 3);
  const insInterval = db.prepare('INSERT INTO exercises (user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(1, 'interval', '{}', 1, 1, 400, 4);
  assert.equal(Number(insInterval.lastInsertRowid), 4);

  const modes = db.prepare('SELECT mode FROM exercises ORDER BY id').all().map(r => r.mode);
  assert.deepEqual(modes, ['staff', 'chord', 'scale', 'interval']);

  db.close();

  const script = `
    process.env.DATA_DIR = process.argv[1];
    const { db } = await import('./src/db.js');
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='exercises'").get();
    console.log('idempotent=' + row.sql.includes('interval') + ' rows=' + db.prepare('SELECT COUNT(*) AS n FROM exercises').get().n);
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script, dataDir], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, DATA_DIR: dataDir },
    encoding: 'utf8',
  });
  assert.ok(out.includes('idempotent=true rows=4'), '再次加载应 no-op 且数据完整: ' + out.trim());
});
