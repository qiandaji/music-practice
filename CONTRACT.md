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
exercises(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users(id), mode TEXT NOT NULL CHECK(mode IN ('staff','chord','scale')), settings TEXT NOT NULL, total_notes INTEGER NOT NULL, correct_notes INTEGER NOT NULL, duration_ms INTEGER NOT NULL, created_at INTEGER NOT NULL)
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
GET /api/admin/stats -> 200 {users:[{id,username,createdAt,totalDurationMs,totalNotes,correctNotes,accuracy,byMode:{staff:{totalNotes,correctNotes,accuracy,durationMs}|null,chord:{...}|null,scale:{...}|null,interval:{...}|null}}]}
  仅统计已完成练习；accuracy = correctNotes/totalNotes（0~1，无数据为 null）；byMode 中无该模式数据为 null。
GET /api/admin/stats/:userId -> 200 {user:{id,username},exercises:[{id,mode,settings,totalNotes,correctNotes,durationMs,createdAt}]}（最近 200 条，倒序）

### 练习（requireUser）
POST /api/exercises {mode:'staff'|'chord'|'scale'|'interval', settings}
  201 {token, questions:[{id:0..n, prompt:{...}, answer:{...}}]}
  token = base64url(JSON{questions, exp:now+2h}).HMAC-SHA256(secret,payload)，服务端无状态校验，不落 pending 行。
  settings：
    staff: {count: 5..20 默认10, difficulty: 'basic'|'entry'|'advanced' 默认 'basic'}
    chord: {count: 5..20 默认10, qualities: [suffix 子集] 默认全部 9 种}
      suffix 集合：''(大三) 'm'(小三) '°'(减三) '+'(增三) '7'(属七) '△7'(大七) 'm7'(小七) 'ø7'(半减七) '°7'(减七)
    scale: {count: 5..20 默认10, categories: [子集] 默认全部 7 类}
    interval: {count: 5..20 默认10, difficulty: 'basic'|'entry'|'advanced' 默认 'basic'}
      categories: 'major' 自然大调 | 'naturalMinor' 自然小调 | 'harmonicMinor' 和声小调 | 'melodicMinor' 旋律小调 | 'modes' 中古调式 | 'wusheng' 五声调式 | 'qisheng' 七声调式
    非法/空数组 -> 400 BAD_SETTINGS。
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
  entry（入门）：单音与和弦混合（约各半随机），MIDI 53–89（F3–F6，上加五线与下加五线之间）；单音 12 半音等概率（含临时升降记号）；和弦为三和弦/七和弦（3–4 音，最多 4 音），按相对根音音程正确拼写（重升/重降如实保留），音域同样 53–89。
  advanced（进阶）：多音和弦，4–10 个音（音数 n 等概率），大谱表渲染。
- advanced 和弦生成：
  · 单和弦表（pcs 为相对根音的音级，共 n 个去重音级）：
    n=4：属七 [0,4,7,10]、大七 [0,4,7,11]、小七 [0,3,7,10]、半减七 [0,3,6,10]、减七 [0,3,6,9]，等概率
    n=5：属九 [0,4,7,10,2]、大九 [0,4,7,11,2]、小九 [0,3,7,10,2]，等概率
    n=6：属十一 [0,4,7,10,2,5]、大十一 [0,4,7,11,2,5]、小十一 [0,3,7,10,2,5]，等概率
    n=7：属十三 [0,4,7,10,2,5,9]、大十三 [0,4,7,11,2,5,9]、小十三 [0,3,7,10,2,5,9]，等概率
    n=8：下方七和弦（4 音，n=4 表抽）+ 上方七和弦（4 音，n=4 表抽），上方根音 = 下方根音 + 4..8 半音，合并去重音级数须 = 8，否则重抽（最多 200 次）
    n=9：下方九和弦（5 音，n=5 表抽）+ 上方七和弦（4 音），规则同上，去重 = 9
    n=10：下方九和弦（5 音）+ 上方九和弦（5 音），规则同上，去重 = 10
  · 根音 12 音级等概率；单和弦（n<=7）根音 midi 在 40..61 随机；各音按音级从根音起向上就近叠置（音级低于根音者 +12），若最高音 >84 则整体下移八度使其 <=84 且最低音 >=40。
  · 双和弦（n>=8）下方根音 midi 在 40..50 随机，上方根音 = 下方根音 + 4..8 半音；两组各自叠置后合并，全部音须落在 40..84，否则重抽。
- 单音题 prompt {type:'note', clef:'treble'|'bass', pitch}；clef 规则：pitch >= C4 用 treble，否则 bass。
- 和弦题 prompt {type:'chord', notes:[pitch×n]}（不携带单一 clef；前端按 midi>=60 进高音谱、<60 进低音谱渲染大谱表）。
- answer：单音 {notes:[pitch]}；和弦 {notes:[pitch×n]}（与 prompt 相同）。
- 判定：单音=用户提交 notes 恰好 1 个且 step/alter 全等（只判音名，不判八度）；和弦=提交 notes 的音级号（0–11，等音合并）集合与 answer 完全相等（顺序无关、八度无关）。

### chord（功能和弦组成音）
- 和弦集合（根音用固定拼写 C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B）：
  {quality: 大三'', 小三'm', 减三'°', 增三'+', 属七'7', 大七'△7', 小七'm7', 半减'ø7', 减七'°7'}，共 12×9=108 个。
- 出题范围受 settings.qualities 过滤（如只选 ['7','△7'] 则仅属七/大七，根音仍 12 个随机）；qualities 为空或缺省 = 全部 9 种。
- 和弦解析逻辑移植自 interval-chord-web/analysis.js（《Real Book》标记法，参考文件只读），
  例如 C7 = {C,E,G,Bb}、Cø7 = {C,Eb,Gb,Bb}、Abø7 = {Ab,Cb,Ebb,Gb}、C°7 = {C,Eb,Gb,Bbb}。
- prompt {type:'chord', symbol:'C△7', nameZh:'C 大七'}。
- answer {pitchClasses:[{step,alter},...]}（和弦组成音的音级集合）。拼写按相对根音的音程正确推导：三度音取三度字母、五度音取五度字母、七度音取七度字母，alter 由实际半音数减自然音级求得，重升/重降如实保留（如 Ebb、Bbb、C##），不折叠成等音自然音名。
- 判定：用户提交 notes（可为任意八度实际音高）映射为音级号（0–11，等音合并 Db==C#、Gb==F#）集合后，与 answer 集合完全相等（顺序无关、八度无关）。前端本地判定与后端一致，也必须按音级号合并等音。

### scale（音阶练习，上行+下行）
- 题名格式：根音名 + 调式/音阶中文名。根音 12 音级等概率，拼写沿用 CHORD_ROOTS（C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B）。
  如 "D 自然大调"、"F# 多利亚调式"、"C 宫调式（五声）"、"Eb 商调式（雅乐）"。
- 音级序列（相对根音，0=主音；上行 N 音 + 主音高八度 + 下行 N 音）：
  major 自然大调: [0,2,4,5,7,9,11,0,11,9,7,5,4,2,0]（N=15）
  naturalMinor 自然小调: [0,2,3,5,7,8,10,0,10,8,7,5,3,2,0]（N=15）
  harmonicMinor 和声小调: [0,2,3,5,7,8,11,0,11,8,7,5,3,2,0]（N=15）
  melodicMinor 旋律小调: 上行 [0,2,3,5,7,9,11]，下行自然小调 → [0,2,3,5,7,9,11,0,10,8,7,5,3,2,0]（N=15）
  modes 中古调式（N=15，首尾主音）：
    Ionian 爱奥尼亚: 同 major；Dorian 多利亚: [0,2,3,5,7,9,10,0,10,9,7,5,3,2,0]
    Phrygian 弗里几亚: [0,1,3,5,7,8,10,0,10,8,7,5,3,1,0]
    Lydian 利底亚: [0,2,4,6,7,9,11,0,11,9,7,6,4,2,0]
    Mixolydian 混合利底亚: [0,2,4,5,7,9,10,0,10,9,7,5,4,2,0]
    Aeolian 伊奥利亚: 同 naturalMinor；Locrian 洛克里亚: [0,1,3,5,6,8,10,0,10,8,6,5,3,1,0]
  wusheng 五声调式（N=11；五声=宫商角徵羽，调式以正声为主音）：
    宫调式: [0,2,4,7,9,0,9,7,4,2,0]
    商调式: [0,2,5,7,10,0,10,7,5,2,0]
    角调式: [0,3,5,8,10,0,10,8,5,3,0]
    徵调式: [0,2,5,7,9,0,9,7,5,2,0]
    羽调式: [0,3,5,7,10,0,10,7,5,3,0]
  qisheng 七声调式（N=15；五正声+两偏音，三系统各 5 调式）：
    清乐（宫 商 角 清角 徵 羽 变宫，偏音=清角、变宫）：
      宫调式: [0,2,4,5,7,9,11,0,11,9,7,5,4,2,0]
      商调式: [0,2,3,5,7,9,10,0,10,9,7,5,3,2,0]
      角调式: [0,1,3,5,7,8,10,0,10,8,7,5,3,1,0]
      徵调式: [0,2,4,5,7,9,10,0,10,9,7,5,4,2,0]
      羽调式: [0,2,3,5,7,8,10,0,10,8,7,5,3,2,0]
    雅乐（宫 商 角 变徵 徵 羽 变宫，偏音=变徵、变宫）：
      宫调式: [0,2,4,6,7,9,11,0,11,9,7,6,4,2,0]
      商调式: [0,2,4,5,7,9,10,0,10,9,7,5,4,2,0]
      角调式: [0,2,3,5,7,8,10,0,10,8,7,5,3,2,0]
      徵调式: [0,2,4,5,7,9,11,0,11,9,7,5,4,2,0]
      羽调式: [0,2,3,5,7,9,10,0,10,9,7,5,3,2,0]
    燕乐（宫 商 角 清角 徵 羽 闰，偏音=清角、闰）：
      宫调式: [0,2,4,5,7,9,10,0,10,9,7,5,4,2,0]
      商调式: [0,2,3,5,7,8,10,0,10,8,7,5,3,2,0]
      角调式: [0,1,3,5,6,8,10,0,10,8,6,5,3,1,0]
      徵调式: [0,2,4,5,7,9,11,0,11,9,7,5,4,2,0]
      羽调式: [0,2,3,5,7,9,10,0,10,9,7,5,3,2,0]
- prompt {type:'scale', name:'C 宫调式（五声）' 或 'D 商调式（雅乐）'}。
- answer {notes:[{step,alter}×N]}（octave 可用 4，判定不看 octave）。
- 判定 judgeScale：提交 notes 长度须 = N；逐位比较音级号（0–11，等音等价 Db==C#），不判八度；correctNotes=逐位匹配数；总音符数 totalNotes=N。前端本地判定一致。
- 答案拼写：按调号正确拼写升降号——七音阶（自然/和声/旋律小调、中古调式、七声调式）逐级用 A–G 连续字母；五声调式按宫音推导（宫商角徵羽对应宫调式自然大调音级 0/1/2/4/5）。例：Ab 自然大调=Ab·Bb·C·Db·Eb·F·G（不出现 # 号）；A 自然大调=A·B·C#·D·E·F#·G#（不出现 b 号）。

### interval（音程练习，与功能和弦练习同交互）
- 音程集合（24 个，每个含 degree 度数 / semitones 半音数 / name 中文名）：
  单音程（纯八度以内，12 个）：小二度(d2,1)、大二度(d2,2)、小三度(d3,3)、大三度(d3,4)、纯四度(d4,5)、三全音(d4,6)、纯五度(d5,7)、小六度(d6,8)、大六度(d6,9)、小七度(d7,10)、大七度(d7,11)、纯八度(d8,12)。
  复音程（九度～十五度，12 个）：小九度(d9,13)、大九度(d9,14)、小十度(d10,15)、大十度(d10,16)、纯十一度(d11,17)、增十一度(d11,18)、纯十二度(d12,19)、小十三度(d13,20)、大十三度(d13,21)、小十四度(d14,22)、大十四度(d14,23)、纯十五度(d15,24)。
- 难度：basic（基础）= 小二/大二/小三/大三/纯四/纯五/纯八度（7 个）；entry（入门）= 全部 12 个单音程（basic + 三全音/小六/大六/小七/大七）；advanced（进阶）= 全部 24 个（单音程 + 复音程）。
- 根音 12 音级等概率，拼写沿用 CHORD_ROOTS（C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B）；方向上行/下行等概率。
- prompt {type:'interval', rootName:'C', rootPc:0, intervalName:'大三度', semitones:4, degree:3, direction:'up'|'down'}；前端显示「C 上方大三度」或「E 下方大三度」。
- answer {pitchClasses:[{step,alter},{step,alter}]}：上行=[根音, 上方音]，下行=[下方音, 根音]（按音高升序）。
- 拼写：目标音按度数推导字母 letter = rootLetter ± (degree-1)（mod 7），alter = 目标音级号 − LETTER_PC[letter]（可为 ±2，重升/重降如实保留，不折叠成等音自然名）。例：C 上方小二度=Db；E 下方大三度=C；C 上方三全音=F#；Ab 上方纯五度=Eb。
- 判定 judgeInterval：提交 notes 恰好 2 个；两音映射为音级号（0–11，等音合并 Db==C#）后，多重集与 answer 多重集完全相等（顺序无关、八度无关；纯八度/纯十五度要求两个同音级）。前端本地判定一致。

## 8. 前端要求（frontend 子代理范围）
- 视图：注册（用户名+密码+邀请码）、登录、首页（4 张模式卡：五线谱/功能谱/音阶/音程）、五线谱练习、功能谱练习、音阶练习、音程练习、管理员（密码登录；邀请码管理：列表/生成/删除；用户统计：总表+单用户明细+行内「清除统计」「删除用户」+表头「清空全部统计」，全部带确认弹窗）。
- PianoKeyboard.vue：屏幕钢琴键固定 C4–C6 两个八度（白键+黑键，宽度自适应容器，移动端无需横向滚动）；按键有 Web Audio 合成音（短包络振荡器，无外部音频资源）；选中/正确/错误视觉状态；白键不显示音名文字（黑键本无文字），保留 title 悬停提示。
- StaffDisplay.vue：用 vexflow 渲染；单音题显示对应单谱表（treble/bass），当前待弹音高亮；多音和弦题若音跨两侧（既有 midi>=60 又有 midi<60）渲染大谱表（treble+bass 两行 Stave，Brace 连接，midi>=60 进 treble、<60 进 bass，各音含临时升降记号），全部同侧则单谱表。
- 练习流程：设置→开始→逐题作答（即时反馈，错题显示正确答案）→提交 complete→显示本次汇总（正确数/总数/准确率/用时）。提交答案后立即播放该题音频（Web Audio 合成音）。自动切题规则：五线谱提交正确→播放后约 1.2s 自动切下一题（最后一题自动完成）；音阶全对→音阶播放完成后自动切下一题；任何模式答错一律不自动切题，保留「下一题」手动按钮；功能谱始终手动「下一题」（不自动切题）。
- api.js 封装 §6 全部端点（fetch + credentials）；未登录跳转登录页。
- 页头：未登录仅显示「管理员」按钮（直达管理员密码登录）；普通用户登录后显示「首页/修改密码/退出登录」，不显示「管理员」；管理员登录后显示「退出登录」（管理员可在 AdminView 内修改密码）。
- 登录页：「没有账号？去注册」改为仅「注册」；移除「管理员登录」按钮。登录/注册/管理员登录表单均 @submit.prevent（密码框回车触发登录，不得刷新页面）。
- 修改密码：用户=页头「修改密码」弹窗（原密码/新密码/确认）→ POST /api/auth/password；管理员=AdminView 已登录工具栏「修改密码」弹窗 → POST /api/admin/password。成功后提示并清空表单。
- 五线谱练习 setup：难度单选（基础/入门/进阶）只显示三个难度名称，不显示具体说明文字。
- 功能谱练习 setup：题目数量 + 和弦品质复选（9 种中文名 checkbox，默认全选、至少选 1，开始练习时把所选 suffix 传入 settings.qualities）。
- 音阶练习（新增 ScalePracticeView）：setup=题目数量 + 类别复选（自然大调/自然小调/和声小调/旋律小调/中古调式/五声调式/七声调式，默认全选、至少选 1）→开始；practicing=显示题名 + 提示「按顺序弹上行再下行，弹够音数自动判定」+ 已弹音名序列 chips（含撤销上一音/清空按钮）+ PianoKeyboard（发声、顺序追加，不取消已选）；弹到与答案等长自动提交判定；判定后 chips 逐位绿/红 + 反馈「正确！」或「错误，正确答案是 …」；全对时 playNote 播放该音阶（自根音起依次 0.18s 间隔），播放完成后自动切下一题；有错时不自动切题（保留「下一题」手动按钮）。本地判定与后端 judgeScale 一致（逐位按音级号 0–11 比对，等音等价）。
- 音程练习（新增 IntervalPracticeView）：setup=题目数量 + 难度单选（基础/入门/进阶，只显示三个名称）→开始；practicing=显示题名「C 上方大三度」（direction='up' 显示「上方」、'down' 显示「下方」）+ PianoKeyboard（发声、多选切换/取消，交互同功能谱）+ 提交按钮；提交后逐键标正确/错误 + 反馈「正确！」或「错误，正确答案是 Db · F」；提交后 playChord 播放两音（dur 0.9，钢琴音色）；与功能谱一致：始终手动「下一题」，不自动切题。本地判定=两音音级号多重集与 answer.pitchClasses 完全相等（等音合并）。
- 和弦题键盘为多选（点击切换选中/取消，选中态可见），提交后逐键标正确/错误并在反馈中列出正确答案音名；单音题保持单选。提交后播放：单音 playNote(题面实际音高)，和弦 playChord(题面和弦各音实际音高)；全对时约 1.2s 自动切下一题，答错不自动切题（保留「下一题」按钮）。
- AdminView 用户统计表增加「音阶」列（byMode.scale，模式名映射 scale→'音阶'）与「音程」列（byMode.interval，模式名映射 interval→'音程'）。
- 构建产物 frontend/dist；npm run build 必须零错误。

## 9. 本地验证命令（无 Docker 环境，用 Node 24）
export NODE24=/Users/qianhongji/Documents/deepseek-harness/default-workspace/.tools/node-v24.22.3-darwin-arm64/bin
后端：cd backend && $NODE24/npm install && $NODE24/npm test && DATA_DIR=./tmp-data PORT=8080 $NODE24/node src/index.js &
前端：cd frontend && $NODE24/npm install && $NODE24/npm run build
集成：后端服务托管 frontend/dist，用 curl 冒烟（health/register/login/exercises/complete/admin stats）。
