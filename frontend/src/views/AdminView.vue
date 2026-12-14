<template>
  <div class="page">
    <el-card v-if="!store.isAdmin">
      <template #header><b>管理员登录</b></template>
      <el-form label-width="80px" style="max-width: 360px" @submit.prevent="login">
        <el-form-item label="管理员密码">
          <el-input v-model="adminPassword" type="password" show-password @keyup.enter="login" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loginLoading" @click="login">登录</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <template v-else>
      <div class="row-between" style="margin-bottom:8px">
        <b>管理员后台</b>
        <el-button size="small" type="primary" plain @click="openPwdDialog">修改密码</el-button>
      </div>
      <el-tabs v-model="tab">
        <el-tab-pane label="邀请码管理" name="invites">
          <el-card>
            <div class="row-between">
              <b>生成邀请码</b>
              <div>
                <el-input-number v-model="maxUses" :min="1" :max="10000" />
                <span style="margin-left:8px">最大使用次数</span>
              </div>
              <div>
                <el-select v-model="kind" style="width:120px">
                  <el-option label="学生码" value="student" />
                  <el-option label="教师码" value="teacher" />
                </el-select>
              </div>
              <div>
                <el-date-picker
                  v-model="expiresPicker"
                  type="datetime"
                  placeholder="过期时间（可选）"
                  value-format="x"
                />
                <span style="margin-left:8px">留空则永久</span>
              </div>
              <el-button type="primary" :loading="loading" @click="createCode">生成</el-button>
            </div>
            <el-table :data="codes" style="margin-top:16px" border>
              <el-table-column prop="code" label="邀请码" min-width="200" />
              <el-table-column prop="maxUses" label="最大使用" width="100" />
              <el-table-column prop="usedCount" label="已用" width="80" />
              <el-table-column label="过期时间" min-width="180">
                <template #default="{ row }">{{ fmtTime(row.expiresAt) }}</template>
              </el-table-column>
              <el-table-column label="创建时间" min-width="180">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="90">
                <template #default="{ row }">
                  <el-button size="small" type="danger" @click="deleteCode(row)">删除</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </el-tab-pane>

        <el-tab-pane label="教师管理" name="teachers">
          <el-card>
            <div class="row-between" style="margin-bottom:8px">
              <b>教师列表</b>
              <div style="display:flex;align-items:center;gap:8px">
                <el-input-number v-model="tMaxUses" :min="1" :max="10000" />
                <el-date-picker
                  v-model="tExpiresPicker"
                  type="datetime"
                  placeholder="过期时间（可选）"
                  value-format="x"
                />
                <el-button size="small" type="primary" :loading="loading" @click="createTeacherCode">生成教师邀请码</el-button>
              </div>
            </div>
            <el-table :data="teachers" border>
              <el-table-column prop="id" label="ID" width="70" />
              <el-table-column prop="username" label="用户名" min-width="120" />
              <el-table-column label="创建时间" min-width="170">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="使用期限" min-width="170">
                <template #default="{ row }">{{ fmtTime(row.expiresAt) }}</template>
              </el-table-column>
              <el-table-column prop="inviteQuota" label="邀请码配额" width="100" />
              <el-table-column prop="studentCount" label="学员数" width="90" />
              <el-table-column label="操作" width="200">
                <template #default="{ row }">
                  <el-button size="small" @click="openTeacherEdit(row)">设置</el-button>
                  <el-button size="small" type="danger" @click="deleteTeacher(row)">删除教师</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </el-tab-pane>

        <el-tab-pane label="用户统计" name="users">
          <el-card>
            <div class="row-between" style="margin-bottom:8px">
              <b>用户统计</b>
              <el-button size="small" type="danger" plain @click="clearAllStats">清空全部统计</el-button>
            </div>
            <el-table :data="users" border @row-click="openUser">
              <el-table-column prop="id" label="ID" width="70" />
              <el-table-column prop="username" label="用户名" min-width="120" />
              <el-table-column label="角色" min-width="150">
                <template #default="{ row }">
                  <span v-if="row.role === 'teacher'">教师 · 配额 {{ row.inviteQuota ?? 0 }}<span v-if="row.expiresAt" class="hint">（{{ fmtTime(row.expiresAt) }} 到期）</span></span>
                  <span v-else>学员<span v-if="row.teacherId" class="hint">（教师 #{{ row.teacherId }}）</span></span>
                </template>
              </el-table-column>
              <el-table-column label="创建时间" min-width="170">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
              <el-table-column label="练习时长" width="110">
                <template #default="{ row }">{{ fmtDuration(row.totalDurationMs) }}</template>
              </el-table-column>
              <el-table-column label="音符总数" width="90" prop="totalNotes" />
              <el-table-column label="正确音符" width="90" prop="correctNotes" />
              <el-table-column label="准确率" width="100">
                <template #default="{ row }">{{ row.accuracy == null ? '—' : (row.accuracy * 100).toFixed(1) + '%' }}</template>
              </el-table-column>
              <el-table-column label="五线谱" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.staff) }}</template>
              </el-table-column>
              <el-table-column label="功能谱" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.chord) }}</template>
              </el-table-column>
              <el-table-column label="音阶" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.scale) }}</template>
              </el-table-column>
              <el-table-column label="音程" width="100">
                <template #default="{ row }">{{ modeCell(row.byMode?.interval) }}</template>
              </el-table-column>
              <el-table-column label="音程与和弦" width="110">
                <template #default="{ row }">{{ modeCell(row.byMode?.recognize) }}</template>
              </el-table-column>
              <el-table-column label="操作" width="180">
                <template #default="{ row }">
                  <el-button size="small" @click.stop="clearUserExercises(row)">清除统计</el-button>
                  <el-button size="small" type="danger" @click.stop="deleteUser(row)">删除用户</el-button>
                </template>
              </el-table-column>
            </el-table>
            <p class="hint" style="margin-top:8px">点击行查看该用户练习明细。</p>
          </el-card>
          <el-dialog v-model="userDialog" :title="detailUser ? detailUser.username + ' 的练习明细' : '练习明细'" width="80%">
            <el-table :data="exercises" border>
              <el-table-column prop="id" label="ID" width="70" />
              <el-table-column label="模式" width="90">
                <template #default="{ row }">{{ modeName(row.mode) }}</template>
              </el-table-column>
              <el-table-column label="设置" min-width="180">
                <template #default="{ row }">{{ settingsText(row.settings) }}</template>
              </el-table-column>
              <el-table-column prop="totalNotes" label="音符总数" width="90" />
              <el-table-column prop="correctNotes" label="正确音符" width="90" />
              <el-table-column label="准确率" width="90">
                <template #default="{ row }">{{ (row.correctNotes / (row.totalNotes || 1) * 100).toFixed(1) }}%</template>
              </el-table-column>
              <el-table-column label="时长" width="100">
                <template #default="{ row }">{{ fmtDuration(row.durationMs) }}</template>
              </el-table-column>
              <el-table-column label="创建时间" min-width="170">
                <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
              </el-table-column>
            </el-table>
          </el-dialog>
        </el-tab-pane>

        <el-tab-pane label="系统设置" name="settings">
          <el-card style="max-width: 680px">
            <template #header><b>门户单点登录（SSO）</b></template>
            <el-form label-width="130px">
              <el-form-item label="启用门户登录">
                <el-switch v-model="ssoForm.enabled" />
              </el-form-item>
              <el-form-item label="门户内网地址">
                <el-input v-model="ssoForm.portalInternalUrl" placeholder="http://portal:8080" />
              </el-form-item>
              <el-form-item label="门户公网地址">
                <el-input v-model="ssoForm.portalPublicUrl" placeholder="https://portal.example.com" />
              </el-form-item>
              <el-form-item label="通信密钥">
                <el-input
                  v-model="ssoForm.secret"
                  type="password"
                  show-password
                  :placeholder="ssoHasSecret ? '已配置，留空保持不变' : '至少 8 位'"
                />
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="ssoSaving" @click="saveSso">保存设置</el-button>
                <el-button :loading="ssoTesting" @click="testSso">测试连接</el-button>
                <el-button v-if="ssoHasSecret" type="danger" plain @click="clearSsoSecret">清除密钥</el-button>
              </el-form-item>
            </el-form>
            <el-alert
              v-if="ssoTestResult"
              :type="ssoTestResult.ok ? 'success' : 'error'"
              :title="ssoTestResult.message"
              :closable="false"
              show-icon
              style="margin-bottom: 8px"
            />
            <p class="hint">保存后立即生效；密钥只写入不回显。启用后登录页会显示「门户登录」按钮。</p>
          </el-card>
        </el-tab-pane>
      </el-tabs>
      <el-dialog v-model="teacherDialog" title="教师设置" width="440px">
        <el-form label-width="90px">
          <el-form-item label="用户名">
            <el-input :model-value="teacherForm.username" disabled />
          </el-form-item>
          <el-form-item label="使用期限">
            <el-date-picker
              v-model="teacherExpiresPicker"
              type="datetime"
              placeholder="留空则永久"
              value-format="x"
              style="width:100%"
            />
          </el-form-item>
          <el-form-item label="邀请码配额">
            <el-input-number v-model="teacherForm.inviteQuota" :min="0" />
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="teacherDialog = false">取消</el-button>
          <el-button type="primary" :loading="loading" @click="saveTeacher">保存</el-button>
        </template>
      </el-dialog>
      <el-dialog v-model="pwdDialog" title="修改管理员密码" width="400px">
        <el-form label-width="90px" @submit.prevent="submitChangePwd">
          <el-form-item label="原密码">
            <el-input v-model="oldPwd" type="password" show-password />
          </el-form-item>
          <el-form-item label="新密码">
            <el-input v-model="newPwd" type="password" show-password placeholder="至少 6 位" />
          </el-form-item>
          <el-form-item label="确认新密码">
            <el-input v-model="confirmPwd" type="password" show-password @keyup.enter="submitChangePwd" />
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="pwdDialog = false">取消</el-button>
          <el-button type="primary" :loading="pwdLoading" @click="submitChangePwd">确定</el-button>
        </template>
      </el-dialog>
    </template>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { api } from '../api.js'
import { state as store } from '../store.js'

const tab = ref('invites')
const adminPassword = ref('')
const loginLoading = ref(false)
const loading = ref(false)
const codes = ref([])
const users = ref([])
const teachers = ref([])
const maxUses = ref(10)
const expiresPicker = ref(null)
const kind = ref('student')
const tMaxUses = ref(10)
const tExpiresPicker = ref(null)
const teacherDialog = ref(false)
const teacherForm = ref({ id: null, username: '', inviteQuota: 0 })
const teacherExpiresPicker = ref(null)
const userDialog = ref(false)
const detailUser = ref(null)
const exercises = ref([])
const pwdDialog = ref(false)
const oldPwd = ref('')
const newPwd = ref('')
const confirmPwd = ref('')
const pwdLoading = ref(false)
const ssoSaving = ref(false)
const ssoTesting = ref(false)
const ssoTestResult = ref(null)
const ssoHasSecret = ref(false)
const ssoForm = ref({ enabled: false, portalInternalUrl: '', portalPublicUrl: '', secret: '' })

function openPwdDialog() {
  oldPwd.value = ''
  newPwd.value = ''
  confirmPwd.value = ''
  pwdDialog.value = true
}
async function submitChangePwd() {
  if (!oldPwd.value) {
    ElMessage.warning('请输入原密码')
    return
  }
  if (newPwd.value.length < 6) {
    ElMessage.warning('新密码至少 6 位')
    return
  }
  if (newPwd.value !== confirmPwd.value) {
    ElMessage.warning('两次输入的新密码不一致')
    return
  }
  pwdLoading.value = true
  try {
    await api.adminChangePassword(oldPwd.value, newPwd.value)
    ElMessage.success('管理员密码已修改')
    pwdDialog.value = false
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    pwdLoading.value = false
  }
}

function fmtTime(ms) {
  if (!ms) return '永久'
  const d = new Date(Number(ms))
  const p = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
}
function fmtDuration(ms) {
  if (!ms) return '0 秒'
  const s = Math.round(ms / 1000)
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'
}
function modeName(m) {
  return m === 'staff' ? '五线谱' : m === 'chord' ? '功能谱' : m === 'scale' ? '音阶' : m === 'interval' ? '音程' : m === 'recognize' ? '音程与和弦' : m === 'sight' ? '视奏' : m
}
function modeCell(bm) {
  if (!bm || !bm.totalNotes) return '—'
  return (bm.accuracy * 100).toFixed(1) + '% · ' + Math.round(bm.durationMs / 1000) + 's'
}
function settingsText(s) {
  if (!s) return ''
  const parts = []
  if (s.count != null) parts.push(s.count + ' 题')
  if (s.tonic != null) parts.push(s.tonic)
  if (s.mode != null) parts.push(s.mode === 'minor' ? '小调' : '大调')
  if (s.measures != null) parts.push(s.measures + ' 小节')
  return parts.join(' · ')
}

async function login() {
  if (!adminPassword.value) {
    ElMessage.warning('请输入管理员密码')
    return
  }
  loginLoading.value = true
  try {
    await api.adminLogin(adminPassword.value)
    store.isAdmin = true
    adminPassword.value = ''
    ElMessage.success('管理员登录成功')
    loadInvites()
    loadUsers()
    loadTeachers()
    loadSso()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loginLoading.value = false
  }
}
async function loadInvites() {
  loading.value = true
  try {
    const data = await api.adminInviteCodes()
    codes.value = data.codes || []
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
async function loadUsers() {
  try {
    const data = await api.adminStats()
    users.value = data.users || []
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function createCode() {
  const payload = { maxUses: maxUses.value }
  if (expiresPicker.value) payload.expiresAt = Number(expiresPicker.value)
  else payload.expiresAt = null
  loading.value = true
  try {
    await api.adminCreateInviteCode(payload.maxUses, payload.expiresAt, kind.value)
    ElMessage.success('邀请码已生成')
    expiresPicker.value = null
    await loadInvites()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
async function loadTeachers() {
  try {
    const data = await api.adminGetTeachers()
    teachers.value = data.teachers || []
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function createTeacherCode() {
  loading.value = true
  try {
    const expiresAt = tExpiresPicker.value ? Number(tExpiresPicker.value) : null
    await api.adminCreateInviteCode(tMaxUses.value, expiresAt, 'teacher')
    ElMessage.success('教师邀请码已生成')
    tExpiresPicker.value = null
    await loadInvites()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
function openTeacherEdit(row) {
  teacherForm.value = { id: row.id, username: row.username, inviteQuota: row.inviteQuota ?? 0 }
  teacherExpiresPicker.value = row.expiresAt ? String(row.expiresAt) : null
  teacherDialog.value = true
}
async function saveTeacher() {
  loading.value = true
  try {
    const expiresAt = teacherExpiresPicker.value ? Number(teacherExpiresPicker.value) : null
    await api.adminUpdateTeacher(teacherForm.value.id, { expiresAt, inviteQuota: teacherForm.value.inviteQuota })
    ElMessage.success('教师设置已保存')
    teacherDialog.value = false
    await loadTeachers()
    await loadUsers()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
async function deleteTeacher(row) {
  try {
    await ElMessageBox.confirm('确定删除教师 ' + row.username + ' 吗？其学员将解除归属，该教师的邀请码与布置将被删除，且不可恢复。', '删除教师', { type: 'warning' })
  } catch {
    return
  }
  try {
    await api.adminDeleteUser(row.id)
    ElMessage.success('已删除教师 ' + row.username)
    await loadTeachers()
    await loadUsers()
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function deleteCode(row) {
  try {
    await ElMessageBox.confirm('确定删除邀请码 ' + row.code + ' 吗？', '删除确认', { type: 'warning' })
  } catch {
    return
  }
  try {
    await api.adminDeleteInviteCode(row.id)
    ElMessage.success('已删除')
    await loadInvites()
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function clearAllStats() {
  try {
    await ElMessageBox.confirm('确定清空全部用户的练习统计吗？该操作会清除所有练习记录且不可恢复。', '清空全部统计', { type: 'warning' })
  } catch {
    return
  }
  try {
    const data = await api.adminClearAllStats()
    ElMessage.success('已清空全部统计（删除 ' + (data.deleted ?? 0) + ' 条记录）')
    await loadUsers()
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function clearUserExercises(row) {
  try {
    await ElMessageBox.confirm('确定清除用户 ' + row.username + ' 的练习统计吗？该操作会清除其全部练习记录。', '清除统计', { type: 'warning' })
  } catch {
    return
  }
  try {
    const data = await api.adminClearUserExercises(row.id)
    ElMessage.success('已清除 ' + row.username + ' 的统计（删除 ' + (data.deleted ?? 0) + ' 条记录）')
    await loadUsers()
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function deleteUser(row) {
  try {
    await ElMessageBox.confirm('确定删除用户 ' + row.username + ' 吗？该操作会同时删除其全部练习记录，且不可恢复。', '删除用户', { type: 'warning' })
  } catch {
    return
  }
  try {
    await api.adminDeleteUser(row.id)
    ElMessage.success('已删除用户 ' + row.username)
    await loadUsers()
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function openUser(row) {
  try {
    const data = await api.adminUserExercises(row.id)
    detailUser.value = data.user
    exercises.value = data.exercises || []
    userDialog.value = true
  } catch (e) {
    ElMessage.error(e.message)
  }
}
async function loadSso() {
  try {
    const s = await api.adminGetSsoSettings()
    ssoForm.value.enabled = !!s.enabled
    ssoForm.value.portalInternalUrl = s.portalInternalUrl || ''
    ssoForm.value.portalPublicUrl = s.portalPublicUrl || ''
    ssoForm.value.secret = ''
    ssoHasSecret.value = !!s.hasSecret
    ssoTestResult.value = null
  } catch (e) {
    ElMessage.error(e.message)
  }
}

function ssoPayload() {
  const p = {
    enabled: !!ssoForm.value.enabled,
    portalInternalUrl: ssoForm.value.portalInternalUrl.trim(),
    portalPublicUrl: ssoForm.value.portalPublicUrl.trim(),
  }
  if (ssoForm.value.secret !== '') p.secret = ssoForm.value.secret
  return p
}

async function saveSso() {
  ssoSaving.value = true
  try {
    const s = await api.adminSaveSsoSettings(ssoPayload())
    ssoForm.value.secret = ''
    ssoHasSecret.value = !!s.hasSecret
    ElMessage.success(s.enabled ? 'SSO 设置已保存并启用' : 'SSO 设置已保存')
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    ssoSaving.value = false
  }
}

async function testSso() {
  ssoTesting.value = true
  ssoTestResult.value = null
  try {
    const payload = { portalInternalUrl: ssoForm.value.portalInternalUrl.trim() }
    if (ssoForm.value.secret !== '') payload.secret = ssoForm.value.secret
    const r = await api.adminTestSsoConnection(payload)
    ssoTestResult.value = { ok: !!r.ok, message: r.message || '' }
    if (r.ok) ElMessage.success(r.message || '连接成功')
    else ElMessage.error(r.message || '连接失败')
  } catch (e) {
    ssoTestResult.value = { ok: false, message: e.message }
    ElMessage.error(e.message)
  } finally {
    ssoTesting.value = false
  }
}

async function clearSsoSecret() {
  try {
    await ElMessageBox.confirm('确定清除门户通信密钥？清除后无法通过门户登录。', '清除密钥', { type: 'warning' })
  } catch (e) {
    return
  }
  ssoSaving.value = true
  try {
    const s = await api.adminSaveSsoSettings({ ...ssoPayload(), secret: '' })
    ssoForm.value.secret = ''
    ssoHasSecret.value = !!s.hasSecret
    ElMessage.success('密钥已清除')
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    ssoSaving.value = false
  }
}

onMounted(() => {
  if (store.isAdmin) {
    loadInvites()
    loadUsers()
    loadTeachers()
    loadSso()
  }
})
</script>

<style scoped>
.row-between { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
</style>
