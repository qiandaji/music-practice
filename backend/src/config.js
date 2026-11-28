import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
fs.mkdirSync(dataDir, { recursive: true });

export const config = {
  port: Number(process.env.PORT || 8080),
  dataDir,
  dbPath: path.join(dataDir, 'music-practice.db'),
  staticDir: path.resolve(here, '..', '..', 'frontend', 'dist'),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  sessionSecret: process.env.SESSION_SECRET || '',
};
