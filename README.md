# 音乐练习平台（music-practice）

通过 Docker 部署的 Web 项目，用于练习五线谱与功能谱。用户使用邀请码注册登录，管理员可查看每个用户的练习时长与准确率。

## 功能

- **五线谱练习**：根据给出的五线谱音符，在屏幕钢琴键或电脑键盘上选择对应的音（只判音名、不限八度），提交后播放实际音高并自动进入下一题。
- **功能谱练习**：根据给出的和弦标记（Real Book 风格，如 C7、Cø7、C°7），在键盘上选择对应的和弦音（黑键等音如 Db 与 C# 视为相同音级）。
- **邀请码注册**：管理员在后台生成邀请码，可设使用次数与有效期；用户凭邀请码注册登录。
- **管理统计**：管理员查看每个用户的练习时长、音符总数、正确音符数、准确率及两种模式的分项统计。
- **门户 SSO**：管理员在后台「系统设置」页签配置门户单点登录（密钥/门户内网地址/门户公网地址/启用开关，无需改环境变量），启用后登录页出现「门户登录」按钮。

## 技术栈

- 后端：Node.js 24（内置 node:sqlite）+ Express 4，单容器部署，无外部数据库。
- 前端：Vue 3 + Vite 5 + Element Plus（按需引入）+ VexFlow（五线谱渲染）+ Web Audio（键盘发音）。
- 音域：大谱表，低音谱表 E2–C4，高音谱表 C4–C6。
- 前端已做资源优化：Element Plus 按需加载、路由懒加载，显著降低构建峰值内存与运行内存。

## 部署（推荐：预构建镜像，无需在服务器上编译）

> ⚠️ 源码构建会占用较多内存与 CPU。低配服务器（< 4GB 内存）上执行 `npm run build` 可能把整机拖到无响应、面板与其它容器都无法访问。**生产 / 1Panel 部署请优先使用预构建镜像。**

### 1Panel / 服务器部署步骤

1. 1Panel → 容器 → 编排 → 创建编排，粘贴以下 compose：

```yaml
services:
  music-practice:
    image: ghcr.io/qiandaji/music-practice:latest
    container_name: music-practice
    restart: unless-stopped
    ports:
      - "8080:8080"
    volumes:
      - ./data:/app/data
    environment:
      - PORT=8080
      - ADMIN_PASSWORD=请改成强密码
```

2. 启动后访问 `http://服务器IP:8080`，用 ADMIN_PASSWORD 登录管理员后台。

镜像地址：`ghcr.io/qiandaji/music-practice`（tag：`latest`、`v1.3.0`、`v1.0.x`；公开，免登录拉取）。

## 源码构建（仅开发 / 自建镜像）

前置要求：已安装 Docker 与 Docker Compose，机器内存建议 ≥ 4GB。

```bash
cd music-practice
docker compose up -d --build
```

Dockerfile 已内置构建资源上限（`NODE_OPTIONS=--max-old-space-size=1024`、`GOMAXPROCS=2`），配合 Element Plus 按需引入，构建峰值资源已大幅下降；即便如此，低配服务器仍建议用上面的预构建镜像。

访问 <http://localhost:8080>。

- 数据保存在 ./data 卷（SQLite 数据库 + 会话密钥），删除该目录会清空所有用户与练习记录。
- 首次启动后请修改 docker-compose.yml 中的 ADMIN_PASSWORD 再重启。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| ADMIN_PASSWORD | 无（未设置则随机生成并打印到日志） | 管理员登录密码 |
| SESSION_SECRET | 无（首次启动随机生成并持久化到 data） | 会话 HMAC 密钥 |
| PORT | 8080 | 服务端口 |
| DATA_DIR | ./data（容器内 /app/data） | SQLite 数据目录 |
| APP_NAME | 五线谱练习 | 页面标题 |
| SSO_SECRET / PORTAL_INTERNAL_URL / PORTAL_PUBLIC_URL | 无 | 门户 SSO（旧环境变量方式；在后台「系统设置」配置后 meta 优先，无需再设环境变量） |

## 使用说明

1. 在登录页用用户名 `admin` + 管理员密码（ADMIN_PASSWORD / 后台修改后的密码）登录，自动进入管理员后台（页头显示「管理员后台」）。
2. 在「邀请码管理」生成邀请码（可设最大使用次数与有效期），把邀请码发给学员。
3. 学员在登录页「注册」，填写用户名、密码与邀请码，自动登录。
4. 首页选择练习模式：五线谱练习 / 功能谱练习。
5. 管理员在「用户统计」查看每个用户的练习时长与准确率。
6. 用户统计行内可「清除统计」（清除该用户练习记录、保留账号）、「删除用户」（删除账号及其全部练习记录）；表格上方可「清空全部统计」；均需确认。
7. 邀请码用完或用过期后自动清理，无需手动删除。
8. 「系统设置」页签配置门户 SSO：启用开关 + 门户内网地址 + 门户公网地址 + 通信密钥（保存后立即生效，密钥只写入不回显，可一键清除）；启用后登录页显示「门户登录」按钮。点「测试连接」可在保存前用当前表单值验证门户可达与通信密钥是否正确。
9. 页面底部显示「系统由咕咚星球音乐工作室运行维护·当前版本 vX.Y.Z」，版本号取自 frontend/package.json，每次发布前更新。

## 操作说明

- 屏幕钢琴键固定覆盖 C4–C6 两个八度共 25 键（移动端自适应宽度），鼠标/触摸点击选音；**无电脑键盘映射**。
- 五线谱练习：点击按键不发声；提交答案后播放正确音（钢琴音色，约 0.9 秒），随后自动进入下一题。
- 功能谱练习：点击按键发声；提交答案后播放整组和弦音（时长与音色同五线谱）。选中的音属于该和弦显示绿色、不属于显示红色；答错时提示组成音与音程构成。

## 本地开发（不使用 Docker）

需要 Node.js ≥ 22.5（node:sqlite）。

```bash
# 后端（端口 8080）
cd backend
npm install
DATA_DIR=../data ADMIN_PASSWORD=gudongmusic npm start

# 前端（Vite 开发服务器，代理 /api → 127.0.0.1:8080）
cd frontend
npm install
npm run dev
```

后端测试：

```bash
cd backend
npm test   # 6 项测试：108 个和弦符号语义、两种出题与判分、API 全链路
```

## 目录结构

```
music-practice/
├── CONTRACT.md           # 前后端接口契约（API、数据模型、出题规则）
├── Dockerfile            # 多阶段构建：前端构建 → 后端 + 静态托管
├── docker-compose.yml    # 单容器部署编排
├── README.md
├── backend/              # Express + node:sqlite 后端
│   ├── src/{index,api,auth,db,music,config}.js
│   └── test/{music,api}.test.js
└── frontend/             # Vue 3 + Vite + Element Plus 前端
    └── src/
        ├── views/        # 登录/注册/首页/三种练习/管理后台
        └── components/   # PianoKeyboard、StaffDisplay
```
