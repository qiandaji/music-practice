import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','teacher')),
  teacher_id    INTEGER REFERENCES users(id),
  expires_at    INTEGER,
  invite_quota  INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS invite_codes (
  id         INTEGER PRIMARY KEY,
  code       TEXT UNIQUE NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'student' CHECK(kind IN ('student','teacher')),
  teacher_id INTEGER REFERENCES users(id),
  max_uses   INTEGER NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS exercises (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  mode          TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')),
  settings      TEXT NOT NULL,
  total_notes   INTEGER NOT NULL,
  correct_notes INTEGER NOT NULL,
  duration_ms   INTEGER NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exercises_user ON exercises(user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_invite_codes_created ON invite_codes(created_at DESC, id DESC);
`);

function ensureColumn(table, name, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

ensureColumn('users', 'role', "role TEXT NOT NULL DEFAULT 'student'");
ensureColumn('users', 'teacher_id', 'teacher_id INTEGER REFERENCES users(id)');
ensureColumn('users', 'expires_at', 'expires_at INTEGER');
ensureColumn('users', 'invite_quota', 'invite_quota INTEGER NOT NULL DEFAULT 0');
ensureColumn('invite_codes', 'kind', "kind TEXT NOT NULL DEFAULT 'student'");
ensureColumn('invite_codes', 'teacher_id', 'teacher_id INTEGER REFERENCES users(id)');

db.exec(`
CREATE TABLE IF NOT EXISTS bank_questions (
  id         INTEGER PRIMARY KEY,
  mode       TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')),
  prompt     TEXT NOT NULL,
  answer     TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT 'teacher',
  teacher_id INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS assignments (
  id              INTEGER PRIMARY KEY,
  teacher_id      INTEGER NOT NULL REFERENCES users(id),
  student_id      INTEGER REFERENCES users(id),
  kind            TEXT NOT NULL CHECK(kind IN ('plan','bank')),
  mode            TEXT,
  settings        TEXT,
  bank_question_id INTEGER REFERENCES bank_questions(id),
  position        INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assignments_teacher ON assignments(teacher_id, student_id, position, id);
CREATE INDEX IF NOT EXISTS idx_bank_questions_created ON bank_questions(created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS wrong_answers (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  mode        TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')),
  question    TEXT NOT NULL,
  wrong_notes TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wrong_answers_user ON wrong_answers(user_id, id DESC);
`);

const exercisesSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'exercises'").get();
if (!exercisesSql || !String(exercisesSql.sql).includes('recognize')) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`
      BEGIN;
      CREATE TABLE exercises_new (
        id            INTEGER PRIMARY KEY,
        user_id       INTEGER NOT NULL REFERENCES users(id),
        mode          TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')),
        settings      TEXT NOT NULL,
        total_notes   INTEGER NOT NULL,
        correct_notes INTEGER NOT NULL,
        duration_ms   INTEGER NOT NULL,
        created_at    INTEGER NOT NULL
      );
      INSERT INTO exercises_new (id, user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at)
        SELECT id, user_id, mode, settings, total_notes, correct_notes, duration_ms, created_at FROM exercises;
      DROP TABLE exercises;
      ALTER TABLE exercises_new RENAME TO exercises;
      CREATE INDEX IF NOT EXISTS idx_exercises_user ON exercises(user_id, id DESC);
      COMMIT;
    `);
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    db.exec('PRAGMA foreign_keys = ON;');
    throw e;
  }
  db.exec('PRAGMA foreign_keys = ON;');
}

const bankSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bank_questions'").get();
if (!bankSql || !String(bankSql.sql).includes('recognize')) {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`
      BEGIN;
      CREATE TABLE bank_questions_new (
        id         INTEGER PRIMARY KEY,
        mode       TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')),
        prompt     TEXT NOT NULL,
        answer     TEXT NOT NULL,
        source     TEXT NOT NULL DEFAULT 'teacher',
        teacher_id INTEGER,
        created_at INTEGER NOT NULL
      );
      INSERT INTO bank_questions_new (id, mode, prompt, answer, source, teacher_id, created_at)
        SELECT id, mode, prompt, answer, source, teacher_id, created_at FROM bank_questions;
      DROP TABLE bank_questions;
      ALTER TABLE bank_questions_new RENAME TO bank_questions;
      CREATE INDEX IF NOT EXISTS idx_bank_questions_created ON bank_questions(created_at DESC, id DESC);
      COMMIT;
    `);
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    db.exec('PRAGMA foreign_keys = ON;');
    throw e;
  }
  db.exec('PRAGMA foreign_keys = ON;');
}

export function metaGet(key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function metaSet(key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
