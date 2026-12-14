# music-practice 契约（API 与架构，实施前冻结）

项目根目录：music-practice/。本契约是 backend 与 frontend 两个子代理之间的唯一接口依据；如需偏离必须先 hand_back。

## 1. 目录与职责
- backend/** —— 后端子代理独占（API、DB、认证、音乐逻辑、测试）。
- frontend/** —— 前端子代理独占（Vue 应用全部代码）。
- Dockerfile / docker-compose.yml / README.md —— lead 负责，子代理不得编辑。

## 2. 技术约束
- 后端：Node >=22.5，ESM，依赖仅 express@^4.21、cookie-parser@^1.4、fast-xml-parser（仅 MusicXML 解析用）；数据库用内置 node:sqlite（DatabaseSync），禁止 better-sqlite3。
- 前端：Vue 3 + Vite 5 + Element Plus + vexflow（npm 最新稳定 4.x/5.x，安装前用 npm view 确认）；运行时零外部网络依赖（无 CDN、无外部字体/音频文件）。
- 全部界面与错误提示为中文；代码标识符英文，注释尽量少。
- 本地构建/测试一律用 Node 24：/Users/qianhongji/Documents/deepseek-harness/default-workspace/.tools/node-v24.22.3-darwin-arm64/bin/（其 bin 内含 node、npm、npx）。
- 端口 8080；数据目录环境变量 DATA_DIR（默认 ./data，容器内 /app/data）；管理员密码环境变量 ADMIN_PASSWORD。

## 3. 音高编码
pitch = { step: 'C'|'D'|'E'|'F'|'G'|'A'|'B', alter: 整数(-2..2)，octave: 整数 }（科学音高，C4=中央C）。
音域：E2（{E,0,2}，MIDI 40）到 C6（{C,0,6}，MIDI 84）闭区间。

## 4. 数据模型（SQLite，WAL）
users(id INTEGER PK, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','teacher')), teacher_id INTEGER NULL REFERENCES users(id), expires_at INTEGER NULL, invite_quota INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)
invite_codes(id INTEGER PK, code TEXT UNIQUE NOT NULL, kind TEXT NOT NULL DEFAULT 'student' CHECK(kind IN ('student','teacher')), teacher_id INTEGER NULL REFERENCES users(id), max_uses INTEGER NOT NULL, used_count INTEGER NOT NULL DEFAULT 0, expires_at INTEGER, created_at INTEGER NOT NULL)
exercises(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users(id), mode TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')), settings TEXT NOT NULL, total_notes INTEGER NOT NULL, correct_notes INTEGER NOT NULL, duration_ms INTEGER NOT NULL, created_at INTEGER NOT NULL)
bank_questions(id INTEGER PK, mode TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')), prompt TEXT NOT NULL, answer TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'teacher', teacher_id INTEGER NULL REFERENCES users(id), created_at INTEGER NOT NULL)
assignments(id INTEGER PK, teacher_id INTEGER NOT NULL REFERENCES users(id), student_id INTEGER NULL REFERENCES users(id), kind TEXT NOT NULL CHECK(kind IN ('plan','bank')), mode TEXT NULL, settings TEXT NULL, bank_question_id INTEGER NULL REFERENCES bank_questions(id), position INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)
wrong_answers(id INTEGER PK, user_id INTEGER NOT NULL REFERENCES users(id), mode TEXT NOT NULL CHECK(mode IN ('staff','chord','scale','interval','recognize')), question TEXT NOT NULL, wrong_notes TEXT NOT NULL, created_at INTEGER NOT NULL)
（管理员不落 users 表：密码走 ADMIN_PASSWORD，见 §5。）
- wrong_answers=错题集：question=JSON.stringify({prompt, answer})（题目内容+正确答案快照），wrong_notes=JSON.stringify(用户提交的答案)，同一用户同一 mode+question 只保留最新一条（答错时先删同键旧行再插入）。删除仅教师可操作；答对不自动移除。
- 字段语义：users.role='student'|'teacher'；users.teacher_id=学员所属教师（学员才有，教师为 NULL）；users.expires_at=教师组使用期限（毫秒时间戳，NULL=永久；到期后该教师与其全部学员禁止登录/练习）；users.invite_quota=教师剩余可生成学生邀请码总数。
- invite_codes.kind='student'|'teacher'；kind='student' 且由教师生成时 teacher_id=生成教师（注册后自动归属该教师）；管理员生成的 student 码 teacher_id=NULL；teacher 码由管理员生成、teacher_id=NULL。
- assignments：kind='plan' 为练习方案项（mode+settings 必填，bank_question_id 为 NULL）；kind='bank' 为题库题单项（bank_question_id 必填，mode/settings 为 NULL）。student_id=NULL 表示全组默认；student_id=某学员表示该学员个人覆盖。学员生效项=个人项非空时用个人项，否则用组默认项。
- 迁移：启动时对旧库做幂等迁移——PRAGMA table_info 检测缺列则 ALTER TABLE ADD COLUMN（users 加 role/teacher_id/expires_at/invite_quota，invite_codes 加 kind/teacher_id），并 CREATE TABLE IF NOT EXISTS bank_questions/assignments/wrong_answers；数据保留。

## 5. 认证
- 密码哈希：crypto.scryptSync(password, salt, 64)，salt 每用户 16 字节随机，存 hex。
- 会话：cookie 格式 base64url(JSON).HMAC-SHA256(secret, payload)。用户 cookie 名 mp_session，payload {uid, exp}，TTL 30 天；管理员 cookie 名 mp_admin，payload {exp}，TTL 12 小时。教师与学员共用 mp_session。
- 会话密钥：优先环境变量 SESSION_SECRET，否则首次启动随机生成并持久化到 meta 表。
- 管理员密码：ADMIN_PASSWORD 环境变量；未设置则随机生成并打印日志（沿用 score-library 行为）。管理员修改密码后持久化到 meta 表 admin_password，此后 meta 优先于 ADMIN_PASSWORD 环境变量。
- 门户 SSO 配置（meta 优先于环境变量，key 见下）：sso_secret / sso_portal_internal_url / sso_portal_public_url / sso_enabled。resolveSsoConfig 读取：四个 meta 键（sso_secret / sso_portal_internal_url / sso_portal_public_url / sso_enabled）只要存在即作为权威值（含空串），不存在才回落 env SSO_SECRET / PORTAL_INTERNAL_URL / PORTAL_PUBLIC_URL。enabled = meta sso_enabled 非 '0' 且 secret 与 internal 均已配置（meta sso_enabled='0' 强制关闭，即使环境变量已配）。管理员在 AdminView「系统设置」页签配置，密钥不回显（只返回 hasSecret）。
- 邀请码：服务端生成，8 位，字符集 ABCDEFGHJKLMNPQRSTUVWXYZ23456789（无易混淆字符），大写。
- 角色与到期校验：requireUser 从 users 读 {id,username,role,teacher_id,expires_at}（学生另 JOIN 其教师的 expires_at）。role='teacher' 且自身 expires_at<=now → 403 ACCOUNT_EXPIRED（账号已过期）；role='student' 且所属教师 expires_at<=now → 403 GROUP_EXPIRED（教师组已过期）。login 与 requireUser 均执行该校验；管理员 mp_admin 不受影响。
- requireTeacher = requireUser 后校验 req.user.role==='teacher'，否则 403 FORBIDDEN（需要教师身份）。

## 6. API 全量（前缀 /api，JSON；错误统一 {error:{code,message}}，message 中文）

### 认证
POST /api/auth/register {username, password, inviteCode}
  201 {user:{id,username,role}}；错误码：USERNAME_TAKEN / WEAK_PASSWORD(密码<6位) / INVALID_INVITE / INVITE_EXPIRED / INVITE_EXHAUSTED
  username 2–24 字符；'admin'（不区分大小写）为系统保留用户名，返回 409 USERNAME_TAKEN。邀请码 kind='teacher' → 注册为教师（role='teacher'，teacher_id=NULL，invite_quota=0，expires_at=NULL）；
  kind='student' → role='student'，teacher_id=该码的 teacher_id（管理员码为 NULL，即无教师归属）。
  成功时邀请码 used_count+1，并自动登录（发 mp_session cookie）；used_count+1 后若 >= max_uses，同一事务内物理删除该邀请码。
POST /api/auth/login {username, password}
  200 {user:{id,username,role}} 并 set cookie；401 INVALID_CREDENTIALS；403 ACCOUNT_EXPIRED（教师账号到期）/ GROUP_EXPIRED（学员所属教师组到期）
  管理员登录：username 为 'admin' 且 password 为管理员密码（ADMIN_PASSWORD / meta admin_password，沿用原密码）→ 200 {user:{id:null, username:'admin', role:'admin'}} 并 set mp_admin cookie（同时清 mp_session）；密码错误同样 401 INVALID_CREDENTIALS。
  普通用户登录成功 → set mp_session 并清 mp_admin。
POST /api/auth/logout -> 200 {ok:true}，清 mp_session 与 mp_admin cookie
GET /api/auth/me -> 200 {user:{id,username,role}}（有 mp_admin 会话时返回 {id:null,username:'admin',role:'admin'}）；401 UNAUTHORIZED
POST /api/auth/password {oldPassword,newPassword}（requireUser）
  200 {ok:true}；400 OLD_PASSWORD_WRONG(原密码错误) / 400 WEAK_PASSWORD(新密码<6位)
GET /api/auth/sso-status -> 200 {enabled:boolean, portalUrl:string|null}（公开，无认证）
  enabled=resolveSsoConfig().enabled 且 public 已配置；portalUrl=public（未配置为 null）。前端登录页据此显示「门户登录」按钮。

### 管理员（requireAdmin 中间件，校验 mp_admin cookie）
POST /api/admin/login {password} -> 200 {ok:true} 并 set cookie；401 INVALID_CREDENTIALS
POST /api/admin/logout -> 200 {ok:true}
POST /api/admin/password {oldPassword,newPassword}（requireAdmin）
  200 {ok:true}；400 OLD_PASSWORD_WRONG / 400 WEAK_PASSWORD；新密码写入 meta 表 admin_password 并立即生效
GET /api/admin/invite-codes -> 200 {codes:[{id,code,kind,teacherId,maxUses,usedCount,expiresAt,createdAt}]}（createdAt 倒序）；返回前自动物理删除 used_count>=max_uses 或已过期（expires_at<=now）的码
POST /api/admin/invite-codes {maxUses, expiresAt, kind?} -> 201 {code:{id,code,kind,teacherId,maxUses,usedCount:0,expiresAt,createdAt}}
  maxUses 整数 1..10000；expiresAt 为毫秒时间戳或 null（永不过期）；kind='student'|'teacher' 默认 'student'。kind='teacher' 的码注册为教师账号（teacher_id=NULL）；kind='student' 的码 teacher_id=NULL（无教师归属）。
DELETE /api/admin/invite-codes/:id -> 200 {ok:true}（物理删除）
GET /api/admin/teachers -> 200 {teachers:[{id,username,createdAt,expiresAt,inviteQuota,studentCount}]}
  仅 role='teacher' 的用户；studentCount=名下学员数。
PUT /api/admin/teachers/:teacherId {expiresAt, inviteQuota} -> 200 {teacher:{id,username,createdAt,expiresAt,inviteQuota,studentCount}}
  expiresAt 为毫秒时间戳或 null（永久）；inviteQuota 整数 >=0（覆盖式设置累计可生成总数）；404 USER_NOT_FOUND（非教师）。
DELETE /api/admin/users/:userId -> 200 {ok:true}（物理删除该用户及其全部练习记录）；404 USER_NOT_FOUND
  删除教师时：同一事务内先 UPDATE users SET teacher_id=NULL WHERE teacher_id=该教师（学员解除归属），再删除该教师的 invite_codes/assignments（bank_questions 保留，source 不变），再删 users；练习记录保留学生记录仅随学生本人删除。
DELETE /api/admin/users/:userId/exercises -> 200 {ok:true, deleted:N}（清除该用户统计，保留账号）；404 USER_NOT_FOUND
DELETE /api/admin/stats -> 200 {ok:true, deleted:N}（清空全部用户统计）
GET /api/admin/stats -> 200 {users:[{id,username,role,teacherId,expiresAt,inviteQuota,createdAt,totalDurationMs,totalNotes,correctNotes,accuracy,byMode:{staff:{totalNotes,correctNotes,accuracy,durationMs}|null,chord:{...}|null,scale:{...}|null,interval:{...}|null,recognize:{...}|null}}]}
  仅统计已完成练习；accuracy = correctNotes/totalNotes（0~1，无数据为 null）；byMode 中无该模式数据为 null。expiresAt/inviteQuota 仅教师行有值（学员行 null/0）。
GET /api/admin/stats/:userId -> 200 {user:{id,username,role,teacherId},exercises:[{id,mode,settings,totalNotes,correctNotes,durationMs,createdAt}]}（最近 200 条，倒序）
DELETE /api/admin/bank-questions/:id -> 200 {ok:true}；404 QUESTION_NOT_FOUND
GET /api/admin/settings/sso -> 200 {enabled:boolean, hasSecret:boolean, portalInternalUrl:string|null, portalPublicUrl:string|null}
PUT /api/admin/settings/sso {enabled, portalInternalUrl, portalPublicUrl, secret?} -> 200 {ok:true, enabled, hasSecret, portalInternalUrl, portalPublicUrl}
  enabled 布尔；portalInternalUrl/portalPublicUrl 为空串或合法 http(s) URL（非法 -> 400 BAD_SETTINGS），空串=写入空值并保持为空（不回退环境变量）；
  secret 省略/undefined=保持不变，空串=清除并保持为空（不回退环境变量），非空=写入 meta（≥8 字符，否则 400 BAD_SETTINGS）。
  全部写入 meta 表：sso_enabled('1'|'0') / sso_portal_internal_url / sso_portal_public_url / sso_secret。
POST /api/admin/settings/sso/test {portalInternalUrl?, secret?} -> 200 {ok:boolean, message:string}
  测试门户连接：portalInternalUrl 省略取当前生效配置，空串/非法 -> 400 BAD_SETTINGS；secret 非空用传入值，省略/空串用已保存密钥，均无 -> 400 BAD_SETTINGS。
  先 GET {internal}/healthz（5 秒超时）确认门户可达；再 POST {internal}/internal/sso/redeem（X-System: practice、X-Portal-Secret: 密钥、体 {ticket:''}）探测密钥：
  返回 400（票据格式错误）视为密钥正确、系统已接入 -> {ok:true,message:'连接成功：门户可达，通信密钥校验通过'}；
  401 且 detail 含「密钥」 -> ok:false 密钥不正确；detail 含「未接入」 -> ok:false 门户尚未配置系统编码 practice；网络失败/超时/404/其他状态 -> ok:false 带可读原因。

### 教师（requireTeacher 中间件，校验 mp_session 且 role='teacher'）
GET /api/teacher/invite-codes -> 200 {codes:[{id,code,maxUses,usedCount,expiresAt,createdAt}]}（本人生成的学生码，createdAt 倒序）
POST /api/teacher/invite-codes {maxUses, expiresAt} -> 201 {code:{id,code,maxUses,usedCount:0,expiresAt,createdAt},inviteQuota:剩余数}
  maxUses 1..10000；expiresAt 毫秒时间戳或 null。生成前检查本人 invite_quota>0，否则 403 QUOTA_EXCEEDED；成功同事务内 invite_quota-1；码 kind='student'、teacher_id=本人。
DELETE /api/teacher/invite-codes/:id -> 200 {ok:true,inviteQuota:剩余数}（仅本人码；若 used_count=0，同事务返还 1 配额）；404 NOT_FOUND
GET /api/teacher/students -> 200 {students:[{id,username,createdAt,totalDurationMs,totalNotes,correctNotes,accuracy,byMode:{...同 admin 形状}}]}（仅本人学员，按 username 排序）
GET /api/teacher/students/:studentId -> 200 {user:{id,username},exercises:[...]}（仅本人学员）；404 NOT_FOUND
GET /api/teacher/assignments?studentId= -> 200 {group:{items:[...]}, personal:{items:[...]}}
  不传 studentId：只返回 group（personal 为 []）。items 形状：plan 项 {id,kind:'plan',mode,settings:{...}}；bank 项 {id,kind:'bank',bankQuestionId,mode,prompt:{...}}（mode/prompt 由 bank_questions 联表带出，供前端显示标题）。
PUT /api/teacher/assignments {scope:'group'} | {scope:'student', studentId} body {items:[{kind:'plan',mode,settings}|{kind:'bank',bankQuestionId}]}
  200 {ok:true}；同事务先 DELETE 该 scope 全部旧项（group: student_id IS NULL；student: student_id=studentId）再按顺序 INSERT；
  校验：scope='student' 时 studentId 必须是本人学员（404）；plan 项 mode/settings 按 §6 练习 settings 校验（不含 bankIds）；bank 项 bankQuestionId 必须存在（400 QUESTION_NOT_FOUND）。
GET /api/teacher/bank-questions -> 200 {questions:[{id,mode,prompt:{...},answer:{...},source,teacherId,createdAt}]}（全校共享，全部教师可见，createdAt 倒序）
POST /api/teacher/bank-questions {mode, input:{...}} -> 201 {question:{id,mode,prompt:{...},answer:{...},source:'teacher',teacherId,createdAt}}
  结构化表单校验与答案计算见 §7「题库表单」。source='teacher'、teacher_id=本人；校验失败 400 BAD_QUESTION（message 说明具体字段）。
DELETE /api/teacher/bank-questions/:id -> 200 {ok:true}（仅本人创建，source='teacher' 且 teacher_id=本人）；404 QUESTION_NOT_FOUND
POST /api/teacher/bank-questions/parse-xml {xml} -> 200 {candidates:[{type,notes,answer,prompt,ok}]}
  解析 MusicXML 文本（body 为 {xml: 字符串}，express.json 1mb 限制内）；把同一 onset（含 <chord/> 后续音）的 2/3/4 个音聚簇为候选题目：2 音→type='interval'、3 音→'triad'、4 音→'seventh'；自动推导答案（复用 deriveRecognizeAnswer），ok=true 表示推导成功；ok=false 的候选含 reason（如 UNKNOWN_INTERVAL/UNKNOWN_CHORD/CLUSTER_SIZE），前端列表展示、教师勾选确认后逐条 POST 入库。其余规模音簇跳过并计入 skipped。解析失败 400 BAD_XML。

### 教师错题集（requireTeacher，仅本人学员）
GET /api/teacher/wrong-answers[?studentId=&mode=]
  200 {items:[{id, userId, username, mode, prompt, answer, wrongNotes, createdAt}]}，按 id DESC；studentId 可选过滤到单个学员、mode 可选过滤练习模式；studentId 不是本人学员 -> 400 BAD_SETTINGS。
DELETE /api/teacher/wrong-answers/:id
  200 {ok:true}；仅可删除本人学员的错题记录，否则 404 WRONG_ANSWER_NOT_FOUND。

### 学生布置（requireUser）
GET /api/my/assignments -> 200 {items:[...]}
  生效项=本人个人项（student_id=本人）非空时用个人项，否则用本人教师（teacher_id）的组默认项；无教师时 []。items 形状同上（plan/bank）。

### 练习（requireUser）
POST /api/exercises {mode:'staff'|'chord'|'scale'|'interval'|'recognize', settings}
  201 {token, questions:[{id:0..n, prompt:{...}, answer:{...}}]}
  token = base64url(JSON{questions, exp:now+2h}).HMAC-SHA256(secret,payload)，服务端无状态校验，不落 pending 行。
  settings：
    staff: {count: 5..20 默认10, difficulty: 'basic'|'entry'|'advanced' 默认 'basic'}
    chord: {count: 5..20 默认10, qualities: [suffix 子集] 默认全部 9 种}
      suffix 集合：''(大三) 'm'(小三) '°'(减三) '+'(增三) '7'(属七) '△7'(大七) 'm7'(小七) 'ø7'(半减七) '°7'(减七)
    scale: {count: 5..20 默认10, categories: [子集] 默认全部 7 类}
    interval: {count: 5..20 默认10, difficulty: 'basic'|'entry'|'advanced' 默认 'basic'}
    recognize: {count: 5..20 默认10, type: 'interval'|'triad'|'seventh' 默认 'interval', difficulty: 'basic'|'entry'|'advanced' 默认 'basic'（仅 type='interval' 生效，和弦题忽略）}
      categories: 'major' 自然大调 | 'naturalMinor' 自然小调 | 'harmonicMinor' 和声小调 | 'melodicMinor' 旋律小调 | 'modes' 中古调式 | 'wusheng' 五声调式 | 'qisheng' 七声调式
    非法/空数组 -> 400 BAD_SETTINGS。
  任一模式均可传 settings.bankIds: [bank_question id 数组，1..20 个不重复整数]：
    存在 bankIds 时忽略其他随机生成字段，按 bankIds 顺序取题库题（settings 规范化记为 {count:n, bankIds:[...]}）；任一 id 不存在 -> 400 QUESTION_NOT_FOUND；
    题库题直接复用 bank_questions.prompt/answer（id 重映射 0..n），题目可少于 5 题（下限降为 1）。
  questions 形状见 §7。
POST /api/exercises/complete {token, answers, durationMs}
  201 {summary:{mode,totalNotes,correctNotes,durationMs,accuracy}}
  服务端验签+验期（2h），逐题判定后写 exercises 表。answers 数组可含全部或部分题号；缺题按错计。错误码 TOKEN_INVALID / TOKEN_EXPIRED / BAD_ANSWER。
  判定后把每道答错的题记入 wrong_answers（同用户同 mode+question 先删旧行再插新行，question=JSON.stringify({prompt,answer})，wrong_notes=JSON.stringify(该题提交的 notes)）。
POST /api/exercises/redo {ids:[错题记录 id 数组，1..50 个不重复整数，必须全部属于当前用户]}
  201 {token, questions:[{id:0..n, prompt, answer}]}（token 与 /api/exercises 同机制，mode=这些错题的 mode）
  要求 ids 对应的错题记录全部为同一 mode，否则 400 BAD_SETTINGS；任一 id 不属于当前用户或不存在 -> 404 WRONG_ANSWER_NOT_FOUND。questions 按 ids 顺序取错题快照 {prompt, answer}（id 重映射 0..n）。
GET /api/wrong-answers[?mode=]（requireUser，本人错题集）
  200 {items:[{id, mode, prompt, answer, wrongNotes, createdAt}]}，按 id DESC；mode 可选过滤，非法 mode -> 400 BAD_SETTINGS。

### 其他
GET /api/health -> 200 {ok:true}（无需登录）

### 门户 SSO（非 /api 前缀，契约与 portal/CONTRACT.md v1 对齐）
GET /sso?ticket=<payload>.<sig>
  · 本地验签（HMAC-SHA256，aud='practice'，v=1，exp>=now，nonce 32 位 hex）→ 本地内存 nonce 防重放 → 调门户 POST {PORTAL_INTERNAL_URL}/internal/sso/redeem（头 X-System: practice、X-Portal-Secret: secret，体 {ticket}）→ 非 200 渲染中文错误页（Referrer-Policy: no-referrer，含「返回门户」链接）→ 200 按 local_user_id 载入本地用户 → issueUserSession → 302 /。
  · secret 或 portal_internal_url 未配置 -> 503 错误页；非 200 一律不建会话。
POST /internal/link {username} -> 200 {found:true,local_user_id,name,account} | {found:false}（X-Portal-Secret 错误 401；未配置 503）
POST /internal/verify {account,password} -> 200 {ok:true,local_user_id,name,account} | 401 {detail:"账号或密码错误"}（practice 的 account=用户名）
POST /internal/provision {username,password?} -> 200 {ok:true,local_user_id,created:true|false,account} | 400 缺字段 | 409 用户名被教师占用
  创建 role='student' 用户，password 缺省时随机生成（不返回）；已存在（学员）幂等 created:false。

## 7. 题目生成与判定
### staff（五线谱练习，含难度）
- difficulty：
  basic（基础）：单音，MIDI 59–84（B3–C6，上加二线与下加二线之间），12 半音等概率（含临时升降记号）。
  entry（入门）：单音与和弦混合（约各半随机），MIDI 53–89（F3–F6，上加五线与下加五线之间）；单音 12 半音等概率（含临时升降记号）；和弦为三和弦/七和弦（3–4 音，最多 4 音），按相对根音音程正确拼写（重升/重降如实保留），音域同样 53–89。
  advanced（进阶）：多音和弦，4–10 个音（音数 n 等概率），大谱表渲染。
- advanced 和弦生成（真实和弦拼写，遵循音乐理论；同八度内字母不重复）：
  · n=4：属七 [0,4,7,10]、大七 [0,4,7,11]、小七 [0,3,7,10]、半减七 [0,3,6,10]、减七 [0,3,6,9]，等概率
  · n=5：属九 [0,4,7,10,2]、大九 [0,4,7,11,2]、小九 [0,3,7,10,2]，等概率
  · n=6：属十一 [0,4,7,10,2,5]、大十一 [0,4,7,11,2,5]、小十一 [0,3,7,10,2,5]，等概率
  · n=7：属十三 [0,4,7,10,2,5,9]、大十三 [0,4,7,11,2,5,9]、小十三 [0,3,7,10,2,5,9]，等概率
  · n=8..10：7 音十三和弦（n=7 表）全部 7 音 + (n-7) 个同和弦音的八度加倍音（优先 +12，超 84 则 −12，音域 40–84，去重）。
  · 根音 12 音级等概率（CHORD_ROOTS 固定拼写）；各音按相对根音的音程度数推导字母与 alter（9/11/13 度用 MAJOR_SCALE[(deg-1)%7]，重升/重降如实保留）；根音 midi 在音域内同音级的八度随机；音符按音高升序；同八度内字母不重复，n<=7 时字母全异。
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

### recognize（音程与和弦识别，看谱选性质/标记）
- 题型 type：'interval'（音程，2 音）、'triad'（三和弦，3 音）、'seventh'（四和弦=七和弦，4 音）；settings.type 单选其一。
- 谱面：单谱表高音谱号渲染堆叠音符；音域 C4–C6（所有音符 midi∈[60,84]）；音符始终按音高升序（下方音在前）。
- 生成（generateRecognizeQuestions）：
  · interval：难度 basic=7 个单音程（小二/大二/小三/大三/纯四/纯五/纯八度）、entry=12 个单音程（basic+三全音/小六/大六/小七/大七）、advanced=24 个（单+复音程九度～十五度）；低音=随机根音（CHORD_ROOTS 拼写），低音 midi lo 从 [60, 84-semitones] 等概率取（保证两音都在 C4–C6），高音 midi=lo+semitones；方向恒为上行（下方根音+上方音）。
  · triad：4 品质（大三/小三/减三/增三）×12 根音等概率；根音 midi lo∈[60,77]（最高音 lo+7≤84），音符=chordTones(root,quality) 按 lo 定八度。
  · seventh：5 品质（属七/大七/小七/半减七/减七）×12 根音等概率；根音 midi lo∈[60,74]（最高音 lo+10≤84），音符=chordTones(root,quality)。
- prompt {type:'recognize', sub:'interval'|'triad'|'seventh', notes:[pitch...], clef:'treble'|'bass'}；随机生成题恒为高音谱号 clef:'treble'，题库题按最低音 midi<60 取 'bass' 否则 'treble'（前端据此渲染谱号，缺省按 treble）。answer：interval→{kind:'interval', intervalName:'大三度'}；triad/seventh→{kind:'chord', symbol:'C7', nameZh:'属七'}。
- 判定 judgeRecognize：interval=answer.intervalName 与题面推导名精确相等；chord=answer.symbol 与题面 symbol 精确相等（前端结构化输入产生的答案；后端仍做符号规范化，接受别名：△7≡maj7、ø7≡m7b5、°7≡dim7、°≡dim、+≡aug）。前端本地判定与后端一致。
- 题库输入：{mode:'recognize', input:{type, notes:[pitch...]}}——音符数须与 type 匹配（2/3/4）、每音 midi∈[40,84]、严格升序无重复；后端 deriveRecognizeAnswer(notes) 自动推导：interval 按度数（字母距离 mod7+1）与半音数查 24 音程表；triad/seventh 按音级集合匹配 CHORD_QUALITIES（3 音匹配 4 个三和弦品质、4 音匹配 5 个七和弦品质），根音=最低音拼写；推导失败 400 BAD_QUESTION。教师不可覆盖答案（如需改答案请改音符）。

### 题库表单（POST /api/teacher/bank-questions 输入与校验，mode 分五类）
- 通用：input 为结构化对象，系统逐字段校验；校验通过后由后端按题目规则计算 prompt/answer 入库；任一字段非法 -> 400 BAD_QUESTION（message 指明字段）。校验须与自由练习的题目生成器共用同一套音级/音程逻辑，保证判定一致。
- staff 单音：{mode:'staff', input:{type:'note', pitch:{step,alter,octave}}}——step∈A–G、alter∈[-2,2]、pitchToMidi∈[40,84]；prompt {type:'note', clef: midi>=60?'treble':'bass', pitch}；answer {notes:[pitch]}。
- staff 和弦：{mode:'staff', input:{type:'chord', notes:[{step,alter,octave}...]}}——2..10 音；每音 pitchToMidi∈[40,84]、严格升序、无重复；同八度同字母不重复；prompt {type:'chord', notes}；answer {notes}。
- chord 符号：{mode:'chord', input:{type:'symbol', root:{step,alter}, suffix}}——root∈CHORD_ROOTS 拼写、suffix∈9 品质；prompt {type:'chord', symbol, nameZh}；answer {pitchClasses: chordTones(root,suffix)}（按相对根音音程拼写，重升/重降如实保留）。
- chord 自定义：{mode:'chord', input:{type:'custom', symbol, nameZh, pitchClasses:[{step,alter}...]}}——symbol 非空且≤16 字符、nameZh 非空且≤16 字符；pitchClasses 3..7 项，每项 step∈A–G、alter∈[-2,2]，音级号 0–11 去重后数量=项数（不允许重复音级）；prompt {type:'chord', symbol, nameZh}；answer {pitchClasses}。
- scale：{mode:'scale', input:{rootName, category}}——rootName∈CHORD_ROOTS 名、category∈SCALE_CATEGORIES；按该根音+类别生成完整音阶题（与自由练习同逻辑）；prompt {type:'scale', name}；answer {notes}。
- interval：{mode:'interval', input:{rootName, intervalName, direction}}——rootName∈CHORD_ROOTS 名、intervalName∈24 音程名、direction∈'up'|'down'；prompt {type:'interval', rootName, rootPc, intervalName, semitones, degree, direction}；answer {pitchClasses}（同 §7 interval）。
- recognize：{mode:'recognize', input:{type:'interval'|'triad'|'seventh', notes:[pitch...]}}——校验与推导见 §7 recognize；prompt {type:'recognize', sub, notes, clef: 最低音 midi<60?'bass':'treble'}；answer {kind:'interval', intervalName} 或 {kind:'chord', symbol, nameZh}。

## 8. 前端要求（frontend 子代理范围）
- 视图：注册（用户名+密码+邀请码）、登录、首页（5 张自由练习模式卡：五线谱/功能谱/音阶/音程/音程与和弦 + 教师布置区，见下）、五线谱练习、功能谱练习、音阶练习、音程练习、教师（见下）、管理员（管理员账号登录后进入，AdminView 不再有独立密码登录卡片；邀请码管理：列表/生成/删除，生成时可选 kind 学生/教师；教师管理 tab：教师列表/生成教师邀请码/设置使用期限与邀请码配额/删除教师；用户统计：总表+单用户明细+行内「清除统计」「删除用户」+表头「清空全部统计」，全部带确认弹窗；系统设置 tab：SSO 启用开关 + 门户内网地址 + 门户公网地址 + SSO 密钥（已设置时输入框留空保持不变，并提供「清除密钥」按钮），保存调 PUT /api/admin/settings/sso）。
- PianoKeyboard.vue：屏幕钢琴键固定 C4–C6 两个八度（白键+黑键，宽度自适应容器，移动端无需横向滚动）；按键有 Web Audio 合成音（短包络振荡器，无外部音频资源）；选中/正确/错误视觉状态；白键不显示音名文字（黑键本无文字），保留 title 悬停提示。
- StaffDisplay.vue：用 vexflow 渲染；单音题显示对应单谱表（treble/bass），当前待弹音高亮；多音和弦题若音跨两侧（既有 midi>=60 又有 midi<60）渲染大谱表（treble+bass 两行 Stave，Brace 连接，midi>=60 进 treble、<60 进 bass，各音含临时升降记号），全部同侧则单谱表。
- 练习流程：设置→开始→逐题作答（即时反馈，错题显示正确答案）→提交 complete→显示本次汇总（正确数/总数/准确率/用时）。提交答案后立即播放该题音频（Web Audio 合成音）。自动切题规则：五线谱提交正确→播放后约 1.2s 自动切下一题（最后一题自动完成）；音阶全对→音阶播放完成后自动切下一题；任何模式答错一律不自动切题，保留「下一题」手动按钮；功能谱始终手动「下一题」（不自动切题）。
- api.js 封装 §6 全部端点（fetch + credentials）；未登录跳转登录页。
- 页头：未登录不显示任何登录按钮；普通用户登录后显示「首页/错题集/修改密码/退出登录」（教师另有「教师管理」），不显示「管理员」；管理员（用户名 admin）登录后显示「管理员后台/退出登录」，进入即显示管理员后台（管理员可在 AdminView 内修改密码）。
- 登录页：本地登录表单（用户名+密码）+「注册」按钮；管理员用用户名 admin 与管理员密码从同一登录表单登录（无独立「管理员」登录按钮）；若 GET /api/auth/sso-status 返回 enabled=true，表单下方显示「门户登录」按钮（点击跳转 portalUrl，新窗口打开）。登录/注册表单均 @submit.prevent（密码框回车触发登录，不得刷新页面）。
- 修改密码：用户=页头「修改密码」弹窗（原密码/新密码/确认）→ POST /api/auth/password；管理员=AdminView 已登录工具栏「修改密码」弹窗 → POST /api/admin/password。成功后提示并清空表单。
- 五线谱练习 setup：难度单选（基础/入门/进阶）只显示三个难度名称，不显示具体说明文字。
- 功能谱练习 setup：题目数量 + 和弦品质复选（9 种中文名 checkbox，默认全选、至少选 1，开始练习时把所选 suffix 传入 settings.qualities）。
- 音阶练习（新增 ScalePracticeView）：setup=题目数量 + 类别复选（自然大调/自然小调/和声小调/旋律小调/中古调式/五声调式/七声调式，默认全选、至少选 1）→开始；practicing=显示题名 + 提示「按顺序弹上行再下行，弹够音数自动判定」+ 已弹音名序列 chips（含撤销上一音/清空按钮）+ PianoKeyboard（发声、顺序追加，不取消已选）；弹到与答案等长自动提交判定；判定后 chips 逐位绿/红 + 反馈「正确！」或「错误，正确答案是 …」；全对时 playNote 播放该音阶（自根音起依次 0.18s 间隔），播放完成后自动切下一题；有错时不自动切题（保留「下一题」手动按钮）。本地判定与后端 judgeScale 一致（逐位按音级号 0–11 比对，等音等价）。
- 音程练习（新增 IntervalPracticeView）：setup=题目数量 + 难度单选（基础/入门/进阶，只显示三个名称）→开始；practicing=显示题名「C 上方大三度」（direction='up' 显示「上方」、'down' 显示「下方」）+ PianoKeyboard（发声、多选切换/取消，交互同功能谱）+ 提交按钮；提交后逐键标正确/错误 + 反馈「正确！」或「错误，正确答案是 Db · F」；提交后 playChord 播放两音（dur 0.9，钢琴音色）；与功能谱一致：始终手动「下一题」，不自动切题。本地判定=两音音级号多重集与 answer.pitchClasses 完全相等（等音合并）。
- 音程与和弦识别（新增 RecognizePracticeView）：setup=题型单选（音程/三和弦/四和弦，只显示三个名称）+ 题目数量 5–20 + 难度单选（基础/入门/进阶，仅音程题显示，和弦题隐藏）→开始；practicing=单谱表高音谱号渲染堆叠音符（复用 VexFlow，音符含临时升降记号）+ 结构化作答：音程题=允许音程性质按钮组（按当前难度过滤 7/12/24 个，网格排列），和弦题=根音下拉（12 个）+ 性质下拉（三和弦 4 项：大三/小三/减三/增三；四和弦 5 项：属七/大七/小七/半减七/减七）+ 提交按钮；提交后显示「正确！」或「错误，正确答案是 …」；提交后 playChord 播放题面音符（dur 0.9，钢琴音色）；始终手动「下一题」，不自动切题；本地判定与后端 judgeRecognize 一致（intervalName 或 symbol 精确相等）。
- 和弦题键盘为多选（点击切换选中/取消，选中态可见），提交后逐键标正确/错误并在反馈中列出正确答案音名；单音题保持单选。提交后播放：单音 playNote(题面实际音高)，和弦 playChord(题面和弦各音实际音高)；全对时约 1.2s 自动切下一题，答错不自动切题（保留「下一题」按钮）。
- AdminView 用户统计表增加「音阶」列（byMode.scale，模式名映射 scale→'音阶'）、「音程」列（byMode.interval，模式名映射 interval→'音程'）与「音程与和弦」列（byMode.recognize，模式名映射 recognize→'音程与和弦'）；增加「角色」列（role student→学员 / teacher→教师，学员另显示 teacherId 归属；教师显示到期时间 expiresAt 与剩余邀请码配额 inviteQuota）。
- 错题集（新增 WrongBookView，任何已登录用户页头显示「错题集」入口）：本人错题列表（GET /api/wrong-answers，默认全部模式，可按模式筛选五线谱/功能谱/音阶/音程/音程与和弦）+ 每条展示模式标签、题目内容（复用各模式渲染：五线谱/识别题用 StaffDisplay 单谱表、功能谱/音程显示题名与答案音名、音阶显示题名）、「我的答案」与「正确答案」（音名/符号文本）+ 记录时间；支持勾选错题 +「重练所选」按钮（勾选必须同一模式，否则禁用并提示；调用 POST /api/exercises/redo 后携带 {token, questions} 预设进入对应练习视图直接出题）；列表空时显示空状态。
- 教师视图（新增 TeacherView，role='teacher' 登录后页头显示「教师管理」入口，未登录/学员不显示）含 5 个 tab：
  ① 学生统计：本人学员列表（用户名/创建时间/练习时长/音符总数/正确音符/准确率/分模式列，同管理员统计形状）+ 点击行看该学员练习明细（GET /api/teacher/students/:id）。
  ② 练习布置：一个 scope 切换（全组默认 / 选择某学员个人）+ 当前 scope 布置项列表 + 添加项：可从题库勾选（kind='bank'，按模式过滤搜索）或新建方案项（kind='plan'，选择模式并填写对应 settings，校验同自由练习）；保存=PUT /api/teacher/assignments 整体替换该 scope。
  ③ 题库管理：全校共享题库列表（按模式筛选、显示题目标题/提示）+「添加题目」结构化表单（按模式切换表单字段，对应 §7 题库表单；staff 和弦需音符列表编辑器、chord 自定义需音级列表编辑器、recognize 用在线五线谱编辑器+MusicXML 上传，见下）+ 删除本人题目；POST 校验失败时展示后端返回的 message。
  在线五线谱编辑器（recognize 出题用）：单谱表可切换高音谱号（音域 C4–C6）与低音谱号（音域 E2–C4），并提供「一键清空」按钮删除全部音符；点击谱面添加音符（纵向吸附到最近半音、横向可错开堆叠），点击已添加音符删除它，每个音符可切换升/降/还原记号（拼写影响推导结果）；仅允许 2–4 个音；编辑器实时用本地推导显示「音程：大三度」或「和弦：C7」预览；确认后以 {mode:'recognize', input:{type, notes}} 调 POST。
  MusicXML 上传：题库管理内「上传乐谱 XML」按钮→选择 .xml/.musicxml 文件→读取文本→POST /api/teacher/bank-questions/parse-xml→展示候选列表（音符、推导出的性质/标记、ok 状态）；教师勾选 ok=true 的候选项逐条 POST 入库；显示 skipped 数与 ok=false 的 reason。
  ④ 邀请码：本人生成学生码（maxUses/expiresAt 表单）、列表、删除；顶部显示剩余配额（inviteQuota）。
  ⑤ 错题集：本人全部学员的错题列表（GET /api/teacher/wrong-answers，可按学生下拉筛选 + 模式筛选）+ 每条展示学员用户名、模式标签、题目内容、学生答案、正确答案、记录时间 + 行内「删除」按钮（DELETE /api/teacher/wrong-answers/:id，确认弹窗）；空状态提示。
- 首页教师布置区：学员（role='student'）且 GET /api/my/assignments 非空时，在 4 张自由练习卡上方显示「教师布置」区——plan 项渲染为按钮（模式名+关键设置摘要），点击进入对应练习视图并按 settings 直接出题；bank 项按模式分组渲染为按钮（显示题目标题），点击进入对应练习视图并携带 bankIds。教师本人也显示自己的组默认布置区（预览，可进练习）。
- 练习视图支持预设入口：路由 query 可携带 preset（如 ?preset=1 表示用教师布置项，或直接传 settings/bankIds）；有预设时跳过 setup 直接调 /api/exercises 出题；无预设保持原 setup 流程。另支持重练预设：pendingPreset[模式]={token, questions} 时直接进入 practicing（不调 /api/exercises，直接使用预设的 token/questions 与完整作答流程，complete 不变）。
- api.js 增封装：adminCreateTeacherCode(可选 kind)、adminGetTeachers/adminUpdateTeacher/adminDeleteBankQuestion、teacherGetCodes/teacherCreateCode/teacherDeleteCode、teacherGetStudents/teacherGetStudent、teacherGetAssignments/teacherPutAssignments、teacherGetBankQuestions/teacherCreateBankQuestion/teacherDeleteBankQuestion、myGetAssignments；新增 recognize 相关：parseBankQuestionsXml(xml)、createRecognizeExercise 复用 createExercise；错题集相关：getWrongAnswers(mode?)、redoExercise(ids)、teacherGetWrongAnswers(filters)、teacherDeleteWrongAnswer(id)；现有封装适配 login/me 返回 role 与 register 返回 role。
- 构建产物 frontend/dist；npm run build 必须零错误。

## 9. 本地验证命令（无 Docker 环境，用 Node 24）
export NODE24=/Users/qianhongji/Documents/deepseek-harness/default-workspace/.tools/node-v24.22.3-darwin-arm64/bin
后端：cd backend && $NODE24/npm install && $NODE24/npm test && DATA_DIR=./tmp-data PORT=8080 $NODE24/node src/index.js &
前端：cd frontend && $NODE24/npm install && $NODE24/npm run build
集成：后端服务托管 frontend/dist，用 curl 冒烟（health/register/login/exercises/complete/admin stats）。
