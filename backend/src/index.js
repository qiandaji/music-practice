import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { api } from './api.js';
import { sso } from './sso.js';
import { getAdminPassword } from './auth.js';

export const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api', api);
app.use(sso);

if (fs.existsSync(config.staticDir)) {
  app.use(express.static(config.staticDir, { index: 'index.html' }));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      return res.sendFile(path.join(config.staticDir, 'index.html'));
    }
    next();
  });
}

app.use('/api', (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
});

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: '请求体不是合法 JSON' } });
  }
  console.error('[music-practice]', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: { code: 'INTERNAL', message: '服务器内部错误' } });
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  app.listen(config.port, () => {
    getAdminPassword();
    console.log(`[music-practice] 服务已启动，端口 ${config.port}`);
  });
}
