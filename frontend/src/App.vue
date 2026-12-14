<template>
  <el-config-provider :locale="zhCn">
    <header class="app-header">
      <span class="title" @click="go('home')">🎹 音乐练习</span>
      <template v-if="state.user && state.user.role === 'admin'">
        <span class="hint">你好，{{ state.user.username }}</span>
        <el-tag size="small" type="warning">管理员</el-tag>
        <el-button size="small" type="primary" @click="go('admin')">管理员后台</el-button>
        <el-button size="small" @click="logout">退出登录</el-button>
      </template>
      <template v-else-if="state.user">
        <span class="hint">你好，{{ state.user.username }}</span>
        <el-button size="small" @click="go('home')">首页</el-button>
        <el-button size="small" @click="go('wrongbook')">错题集</el-button>
        <el-button v-if="state.user.role === 'teacher'" size="small" type="primary" @click="go('teacher')">教师管理</el-button>
        <el-button size="small" type="primary" plain @click="openPwdDialog">修改密码</el-button>
        <el-button size="small" @click="logout">退出登录</el-button>
      </template>
    </header>
    <main class="page">
      <component :is="views[state.view] || HomeView" />
    </main>
    <footer class="app-footer">系统由咕咚星球音乐工作室运行维护·当前版本 v{{ APP_VERSION }}</footer>
    <el-dialog v-model="pwdDialog" title="修改密码" width="400px">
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
  </el-config-provider>
</template>

<script setup>
import { onMounted, ref, defineAsyncComponent } from 'vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { state, go, resetSession } from './store.js'
import { api, setUnauthorizedHandlers } from './api.js'
import HomeView from './views/HomeView.vue'

const APP_VERSION = __APP_VERSION__

const views = {
  login: defineAsyncComponent(() => import('./views/LoginView.vue')),
  register: defineAsyncComponent(() => import('./views/RegisterView.vue')),
  home: HomeView,
  staff: defineAsyncComponent(() => import('./views/StaffPracticeView.vue')),
  chord: defineAsyncComponent(() => import('./views/ChordPracticeView.vue')),
  scale: defineAsyncComponent(() => import('./views/ScalePracticeView.vue')),
  interval: defineAsyncComponent(() => import('./views/IntervalPracticeView.vue')),
  recognize: defineAsyncComponent(() => import('./views/RecognizePracticeView.vue')),
  teacher: defineAsyncComponent(() => import('./views/TeacherView.vue')),
  wrongbook: defineAsyncComponent(() => import('./views/WrongBookView.vue')),
  admin: defineAsyncComponent(() => import('./views/AdminView.vue')),
}

onMounted(async () => {
  setUnauthorizedHandlers({
    user: () => {
      resetSession()
      ElMessage.warning('登录已过期，请重新登录')
    },
    admin: () => {
      resetSession()
      ElMessage.warning('登录已过期，请重新登录')
    },
  })
  try {
    const data = await api.me()
    state.user = data.user
    if (data.user.role === 'admin') {
      state.isAdmin = true
      go('admin')
    } else {
      state.isAdmin = false
      go('home')
    }
  } catch (e) {
    state.user = null
    state.isAdmin = false
    go('login')
  }
})

const pwdDialog = ref(false)
const oldPwd = ref('')
const newPwd = ref('')
const confirmPwd = ref('')
const pwdLoading = ref(false)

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
    await api.changePassword(oldPwd.value, newPwd.value)
    ElMessage.success('密码已修改')
    pwdDialog.value = false
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    pwdLoading.value = false
  }
}

async function logout() {
  try {
    if (state.isAdmin) await api.adminLogout()
    await api.logout()
  } catch (e) {
    // 忽略登出错误
  }
  resetSession()
  ElMessage.success('已退出登录')
}
</script>
