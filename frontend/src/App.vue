<template>
  <el-config-provider :locale="zhCn">
    <header class="app-header">
      <span class="title" @click="go('home')">🎹 音乐练习</span>
      <template v-if="state.user">
        <span class="hint">你好，{{ state.user.username }}</span>
        <el-button size="small" @click="go('home')">首页</el-button>
        <el-button size="small" type="primary" plain @click="go('admin')">管理员</el-button>
        <el-button size="small" @click="logout">退出登录</el-button>
      </template>
      <template v-else>
        <el-button size="small" @click="go('login')">登录</el-button>
        <el-button size="small" type="primary" plain @click="go('admin')">管理员</el-button>
        <el-button size="small" type="primary" @click="go('register')">注册</el-button>
      </template>
    </header>
    <main class="page">
      <component :is="views[state.view] || HomeView" />
    </main>
    <footer class="app-footer">系统由咕咚星球音乐工作室运行维护·当前版本 v{{ APP_VERSION }}</footer>
  </el-config-provider>
</template>

<script setup>
import { onMounted, defineAsyncComponent } from 'vue'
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
  admin: defineAsyncComponent(() => import('./views/AdminView.vue')),
}

onMounted(async () => {
  setUnauthorizedHandlers({
    user: () => {
      resetSession()
      ElMessage.warning('登录已过期，请重新登录')
    },
    admin: () => {
      state.isAdmin = false
      go('admin')
      ElMessage.warning('管理员登录已过期，请重新登录')
    },
  })
  try {
    const data = await api.me()
    state.user = data.user
    go('home')
  } catch (e) {
    state.user = null
    go('login')
  }
})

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
