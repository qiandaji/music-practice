# music-practice 契约（API 与架构，实施前冻结）

项目根目录：music-practice/。本契约是 backend 与 frontend 两个子代理之间的唯一接口依据；如需偏离必须先 hand_back。

## 1. 目录与职责
- backend/** —— 后端子代理独占（API、DB、认证、音乐逻辑、测试）。
- frontend/** —— 前端子代理独占（Vue 应用全部代码）。
- Dockerfile / docker-compose.yml / README.md —— lead 负责，子代理不得编辑。

## 2. 技术约束
- 后端：Node >=22.5，ESM，依赖仅 express@^4.21、cookie-parser@^1.4；数据库用内置 node:sqlite（DatabaseSync），禁止 better-sqlite3。
- 前端：Vue 3 + Vite 5 + Element Plus + vexflow（npm 最新稳定 4.x/5.x，安装前用 npm view 确认）；运行时零外部网络依赖（无 CDN、无外部字体/音频文件）。
- 全部界面与错误提示为中文；代码标识符英文，注释尽量少。
- 本地构建/测试一律用 Node 24：/Users/qianhongji/Documents/deepseek-harness/default-workspace/.tools/node-v24.22.3-darwin-arm64/bin/（其 bin 内含 node、npm、npx）。
- 端口 8080；数据目录环境变量 DATA_DIR（默认 ./data，容器内 /app/data）；管理员密码环境变量 ADMIN_PASSWORD。

## 3. 音高编码
pitch = { step: 'C'|'D'|'E'|'F'|'G'|'A'|'B', alter: 整数(-2..2)，octave: 整数 }（科学音高，C4=中央C）。
音域：E2（{E,0,2}，MIDI 40）到 C6（{C,0,6}，MIDI 84）闭区间。

## 4. 数据模型（SQLite，WAL）
users(id INTEGER PK, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at INTEGER NOT NULL)
invite_codes(id INTEGER PK, code TEXT UNIQUE NOT NULL, max_uses INTEGER NOT NULL, used_count INTEGER NOT NULL DEFAULT 0, expires_at INTEGER, created_at INTEGER NOT NULL)
exercises(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users(id), mode TEXT NOT NULL CHECK(mode IN ('staff','chord')), settings TEXT NOT NULL, total_notes INTEGER NOT NULL, correct_notes INTEGER NOT NULL, duration_ms INTEGER NOT NULL, created_at INTEGER NOT NULL)
（管理员不落 users 表：密码走 ADMIN_PASSWORD，见 §5。）

## 5. 认证
- 密码哈希：crypto.scryptSync(password, salt, 64)，salt 每用户 16 字节随机，存 hex。
- 会话：cookie 格式 base64url(JSON).HMAC-SHA256(secret, payload)。用户 cookie 名 mp_session，payload {uid, exp}，TTL 30 天；管理员 cookie 名 mp_admin，payload {exp}，TTL 12 小时。
- 会话密钥：优先环境变量 SESSION_SECRET，否则首次启动随机生成并持久化到 meta 表。
- 管理员密码：ADMIN_PASSWORD 环境变量；未设置则随机生成并打印日志（沿用 score-library 行为）。管理员修改密码后持久化到 meta 表 admin_password，此后 meta 优先于 ADMIN_PASSWORD 环境变量。
- 邀请码：服务端生成，8 位，字符集 ABCDEFGHJKLMNPQRSTUVWXYZ23456789（无易混淆字符），大写。

## 6. API 全量（前缀 /api，JSON；错误统一 {error:{code,message}}，message 中文）

### 认证
POST /api/auth/register {username, password, inviteCode}
  201 {user:{id,username}}；错误码：USERNAME_TAKEN / WEAK_PASSWORD(密码<6位) / INVALID_INVITE / INVITE_EXPIRED / INVITE_EXHAUSTED
  username 2–24 字符。成功时邀请码 used_count+1，并自动登录（发 mp_session cookie）；
  used_count+1 后若 >= max_uses，同一事务内物理删除该邀请码（自动清除已用尽的码）。
POST /api/auth/login {username, password}
  200 {user:{id,username}} 并 set cookie；401 INVALID_CREDENTIALS
POST /api/auth/logout -> 200 {ok:true}，清 cookie
GET /api/auth/me -> 200 {user:{id,username}}；401 UNAUTHORIZED
POST /api/auth/password {oldPassword,newPassword}（requireUser）
  200 {ok:true}；400 OLD_PASSWORD_WRONG(原密码错误) / 400 WEAK_PASSWORD(新密码<6位)

### 管理员（requireAdmin 中间件，校验 mp_admin cookie）
POST /api/admin/login {password} -> 200 {ok:true} 并 set cookie；401 INVALID_CREDENTIALS
POST /api/admin/logout -> 200 {ok:true}
POST /api/admin/password {oldPassword,newPassword}（requireAdmin）
  200 {ok:true}；400 OLD_PASSWORD_WRONG / 400 WEAK_PASSWORD；新密码写入 meta 表 admin_password 并立即生效
GET /api/admin/invite-codes -> 200 {codes:[{id,code,maxUses,usedCount,expiresAt,createdAt}]}（createdAt 倒序）；返回前自动物理删除 used_count>=max_uses 或已过期（expires_at<=now）的码
POST /api/admin/invite-codes {maxUses, expiresAt} -> 201 {code:{id,code,maxUses,usedCount:0,expiresAt,createdAt}}
  maxUses 整数 1..10000；expiresAt 为毫秒时间戳或 null（永不过期）。
DELETE /api/admin/invite-codes/:id -> 200 {ok:true}（物理删除）
DELETE /api/admin/users/:userId -> 200 {ok:true}（物理删除该用户及其全部练习记录）；404 USER_NOT_FOUND
DELETE /api/admin/users/:userId/exercises -> 200 {ok:true, deleted:N}（清除该用户统计，保留账号）；404 USER_NOT_FOUND
DELETE /api/admin/stats -> 200 {ok:true, deleted:N}（清空全部用户统计）
GET /api/admin/stats -> 200 {users:[{id,username,createdAt,totalDurationMs,totalNotes,correctNotes,accuracy,byMode:{staff:{totalNotes,correctNotes,accuracy,durationMs}|null,chord:{...}|null}}]}
  仅统计已完成练习；accuracy = correctNotes/totalNotes（0~1，无数据为 null）；byMode 中无该模式数据为 null。
GET /api/admin/stats/:userId -> 200 {user:{id,username},exercises:[{id,mode,settings,totalNotes,correctNotes,durationMs,createdAt}]}（最近 200 条，倒序）

### 练习（requireUser）
POST /api/exercises {mode:'staff'|'chord', settings}
  201 {token, questions:[{id:0..n, prompt:{...}, answer:{...}}]}
  token = base64url(JSON{questions, exp:now+2h}).HMAC-SHA256(secret,payload)，服务端无状态校验，不落 pending 行。
  settings：
    staff: {count: 5..20 默认10, difficulty: 'basic'|'entry'|'advanced' 默认 'basic'}
    chord: {count: 5..20，默认10}
  questions 形状见 §7。
POST /api/exercises/complete {token, answers, durationMs}
  201 {summary:{mode,totalNotes,correctNotes,durationMs,accuracy}}
  服务端验签+验期（2h），逐题判定后写 exercises 表。answers 数组可含全部或部分题号；缺题按错计。错误码 TOKEN_INVALID / TOKEN_EXPIRED / BAD_ANSWER。

### 其他
GET /api/health -> 200 {ok:true}（无需登录）

## 7. 题目生成与判定
### staff（五线谱练习，含难度）
- difficulty：
  basic（基础）：单音，MIDI 59–84（B3–C6，上加二线与下加二线之间），12 半音等概率（含临时升降记号）。
  entry（入门）：单音，MIDI 53–89（F3–F6，上加五线与下加五线之间），12 半音等概率（含临时升降记号）。
  advanced（进阶）：三和弦（品质 大三/小三/减三/增三 等概率，根音 12 音级等概率，根音 MIDI 53–81 使原位和弦整体落在 53–89），含临时升降记号。
- 单音题 prompt {type:'note', clef:'treble'|'bass', pitch}；clef 规则：pitch >= C4 用 treble，否则 bass。
- 和弦题 prompt {type:'chord', clef:'treble'|'bass', notes:[pitch×3]}（根音位置叠置，clef 按最低音 pitch>=C4 用 treble 否则 bass）。
- answer：单音 {notes:[pitch]}；和弦 {notes:[pitch×3]}。
- 判定：单音=用户提交 notes 恰好 1 个且 step/alter 全等（只判音名，不判八度）；和弦=提交 notes 的音级号（0–11，等音合并）集合与 answer 完全相等（顺序无关、八度无关）。

### chord（功能和弦组成音）
- 和弦集合（根音用固定拼写 C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B）：
  {quality: 大三'', 小三'm', 减三'°', 增三'+', 属七'7', 大七'△7', 小七'm7', 半减'ø7', 减七'°7'}，共 12×9=108 个。
- 和弦解析逻辑移植自 interval-chord-web/analysis.js（《Real Book》标记法，参考文件只读），
  例如 C7 = {C,E,G,Bb}、Cø7 = {C,Eb,Gb,Bb}、C°7 = {C,Eb,Gb,A(理论 Bbb，实际按 A 处理)}。
- prompt {type:'chord', symbol:'C△7', nameZh:'C 大七'}。
- answer {pitchClasses:[{step,alter},...]}（和弦组成音的音级集合）。
- 判定：用户提交 notes（可为任意八度实际音高）映射为音级号（0–11，等音合并 Db==C#、Gb==F#）集合后，与 answer 集合完全相等（顺序无关、八度无关）。前端本地判定与后端一致，也必须按音级号合并等音。


## 8. 前端要求（frontend 子代理范围）
- 视图：注册（用户名+密码+邀请码）、登录、首页（选练习模式：五线谱/功能谱）、五线谱练习、功能谱练习、管理员（密码登录；邀请码管理：列表/生成/删除；用户统计：总表+单用户明细+行内「清除统计」「删除用户」+表头「清空全部统计」，全部带确认弹窗）。
- PianoKeyboard.vue：屏幕钢琴键固定 C4–C6 两个八度（白键+黑键，宽度自适应容器，移动端无需横向滚动）；电脑键盘映射固定 C4–C6 窗口（无八度移位，映射方案自定并在 README 说明）；按键有 Web Audio 合成音（短包络振荡器，无外部音频资源）；选中/正确/错误视觉状态。
- StaffDisplay.vue：用 vexflow 渲染；单音题显示对应单谱表（treble/bass），当前待弹音高亮。
- 练习流程：设置→开始→逐题作答（即时反馈，错题显示正确答案）→提交 complete→显示本次汇总（正确数/总数/准确率/用时）。五线谱练习提交答案后立即播放该题实际音高（Web Audio 合成音），约 1.2 秒后自动切到下一题（最后一题自动完成）。
- api.js 封装 §6 全部端点（fetch + credentials）；未登录跳转登录页。
- 页头：未登录仅显示「管理员」按钮（直达管理员密码登录）；普通用户登录后显示「首页/修改密码/退出登录」，不显示「管理员」；管理员登录后显示「退出登录」（管理员可在 AdminView 内修改密码）。
- 登录页：「没有账号？去注册」改为仅「注册」；移除「管理员登录」按钮。登录/注册/管理员登录表单均 @submit.prevent（密码框回车触发登录，不得刷新页面）。
- 修改密码：用户=页头「修改密码」弹窗（原密码/新密码/确认）→ POST /api/auth/password；管理员=AdminView 已登录工具栏「修改密码」弹窗 → POST /api/admin/password。成功后提示并清空表单。
- 五线谱练习 setup：难度单选（基础/入门/进阶）选项只显示名称；选中后在下方显示该难度说明（基础=有临时升降记号，上加二线与下加二线之间，单音；入门=…上加五线与下加五线之间，单音；进阶=…上加五线与下加五线之间，和弦）。
- StaffDisplay.vue 支持和弦题渲染（同谱表多音叠置 StaveNote，各音含临时升降记号）。
- 和弦题键盘为多选（点击切换选中/取消，选中态可见），提交后逐键标正确/错误并在反馈中列出正确答案音名；单音题保持单选。提交后播放：单音 playNote(题面实际音高)，和弦 playChord(题面和弦各音实际音高)，随后约 1.2s 自动切下一题。
- 构建产物 frontend/dist；npm run build 必须零错误。

## 9. 本地验证命令（无 Docker 环境，用 Node 24）
export NODE24=/Users/qianhongji/Documents/deepseek-harness/default-workspace/.tools/node-v24.22.3-darwin-arm64/bin
后端：cd backend && $NODE24/npm install && $NODE24/npm test && DATA_DIR=./tmp-data PORT=8080 $NODE24/node src/index.js &
前端：cd frontend && $NODE24/npm install && $NODE24/npm run build
集成：后端服务托管 frontend/dist，用 curl 冒烟（health/register/login/exercises/complete/admin stats）。