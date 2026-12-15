import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-backup-test-'));
process.env.DATA_DIR = dataDir;
process.env.ADMIN_PASSWORD = 'admin123';
process.env.SESSION_SECRET = 'test-session-secret';
const SECRET = 'backup-test-secret';
process.env.SSO_SECRET = SECRET;

const { app } = await import('../src/index.js');
const { db } = await import('../src/db.js');
const auth = await import('../src/auth.js');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function readZip(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.notEqual(eocd, -1, '缺少 EOCD');
  const total = buffer.readUInt16LE(eocd + 10);
  const cdSize = buffer.readUInt32LE(eocd + 12);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  assert.equal(buffer.readUInt32LE(cdOffset), 0x02014b50, '中央目录签名错误');
  const entries = new Map();
  let pos = cdOffset;
  const end = cdOffset + cdSize;
  for (let n = 0; n < total; n += 1) {
    assert.equal(buffer.readUInt32LE(pos), 0x02014b50, '中央目录项签名错误');
    const flags = buffer.readUInt16LE(pos + 8);
    assert.equal(flags & 0x0800, 0x0800, '文件名需带 UTF-8 标志');
    const method = buffer.readUInt16LE(pos + 10);
    const crc = buffer.readUInt32LE(pos + 16);
    const compSize = buffer.readUInt32LE(pos + 20);
    const uncompSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    assert.equal(buffer.readUInt32LE(localOffset), 0x04034b50, '本地文件头签名错误');
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buffer.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
    assert.equal(method === 0 || method === 8, true, '不支持的压缩方式');
    assert.equal(crc32(data), crc, name + ' CRC 不匹配');
    assert.equal(data.length, uncompSize, name + ' 长度不匹配');
    entries.set(name, data);
    pos += 46 + nameLen + extraLen + commentLen;
  }
  assert.equal(pos, end, '中央目录长度不匹配');
  return entries;
}

let server;
let base;
const STUDENT = { username: 'backup_student', password: 'backup-pass-1' };

test.before(async () => {
  const salt = auth.newSalt();
  db.prepare('INSERT INTO users (username, password_hash, salt, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(STUDENT.username, auth.hashPassword(STUDENT.password, salt), salt, 'student', Date.now());
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});

test.after(() => {
  server?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('GET /internal/backup：正确密钥返回可解压 ZIP，含一致数据库快照与 manifest', async () => {
  const res = await fetch(base + '/internal/backup', { headers: { 'x-portal-secret': SECRET } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/zip');
  assert.match(
    res.headers.get('content-disposition'),
    /^attachment; filename="practice-backup-\d{8}-\d{6}\.zip"$/
  );
  const zipBuffer = Buffer.from(await res.arrayBuffer());
  const entries = readZip(zipBuffer);
  assert.deepEqual([...entries.keys()], ['music-practice.db', 'manifest.json']);
  const manifest = JSON.parse(entries.get('manifest.json').toString('utf8'));
  assert.equal(manifest.format, 'gudong-system-backup/1');
  assert.equal(manifest.system, 'practice');
  assert.equal(manifest.db, 'music-practice.db');
  assert.match(manifest.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
  assert.ok(!Number.isNaN(Date.parse(manifest.created_at)));
  const dbBuffer = entries.get('music-practice.db');
  assert.equal(dbBuffer.subarray(0, 16).toString('latin1'), 'SQLite format 3\0');

  const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-backup-verify-'));
  try {
    const snapshotFile = path.join(verifyDir, 'music-practice.db');
    fs.writeFileSync(snapshotFile, dbBuffer);
    const snap = new DatabaseSync(snapshotFile);
    try {
      const integrity = snap.prepare('PRAGMA integrity_check').all();
      assert.deepEqual(integrity.map((r) => Object.values(r)[0]), ['ok']);
      const row = snap.prepare('SELECT username, role FROM users WHERE username = ?').get(STUDENT.username);
      assert.equal(row?.username, STUDENT.username);
      assert.equal(row?.role, 'student');
    } finally {
      snap.close();
    }
  } finally {
    fs.rmSync(verifyDir, { recursive: true, force: true });
  }
});

test('GET /internal/backup：错误或缺失密钥 → 401', async () => {
  const wrong = await fetch(base + '/internal/backup', { headers: { 'x-portal-secret': 'nope' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(await wrong.json(), { detail: '密钥错误' });
  const missing = await fetch(base + '/internal/backup');
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), { detail: '密钥错误' });
});

test('GET /internal/backup：SSO_SECRET 未配置 → 503', async () => {
  const saved = process.env.SSO_SECRET;
  delete process.env.SSO_SECRET;
  try {
    const res = await fetch(base + '/internal/backup', { headers: { 'x-portal-secret': SECRET } });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { detail: '本系统未配置 SSO 密钥' });
  } finally {
    process.env.SSO_SECRET = saved;
  }
});
