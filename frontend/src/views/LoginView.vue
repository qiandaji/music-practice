<template>
  <div class="page auth-page">
    <el-card class="auth-card">
      <template #header><b>登录</b></template>
      <el-form label-width="70px" @submit.prevent="submit">
        <el-form-item label="用户名">
          <el-input v-model="username" placeholder="2–24 字符" @keyup.enter="submit" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="password" type="password" show-password @keyup.enter="submit" />
        </el-form-item>
        <div class="auth-actions">
          <el-button type="primary" :loading="loading" @click="submit">登录</el-button>
          <el-button text type="primary" @click="go('register')">注册</el-button>
        </div>
        <template v-if="portalUrl">
          <el-divider><span class="hint">或</span></el-divider>
          <el-button class="portal-btn" type="success" @click="portalLogin">门户登录</el-button>
        </template>
      </el-form>
    </el-card>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { api } from '../api.js'
import { state, go } from '../store.js'

const username = ref('')
const password = ref('')
const loading = ref(false)
const portalUrl = ref('')

onMounted(async () => {
  try {
    const s = await api.getSsoStatus()
    if (s && s.enabled) portalUrl.value = s.portalUrl
  } catch (e) {
    /* 忽略，保持隐藏门户登录按钮 */
  }
})

function portalLogin() {
  if (portalUrl.value) window.open(portalUrl.value, '_blank', 'noopener')
}

async function submit() {
  if (!username.value.trim() || !password.value) {
    ElMessage.warning('请输入用户名和密码')
    return
  }
  loading.value = true
  try {
    const data = await api.login(username.value.trim(), password.value)
    state.user = data.user
    ElMessage.success('登录成功')
    if (data.user.role === 'admin') {
      state.isAdmin = true
      go('admin')
    } else {
      state.isAdmin = false
      go('home')
    }
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.auth-page { display: flex; justify-content: center; padding-top: 60px; }
.auth-card { width: 420px; }
.auth-actions { display: flex; justify-content: space-between; align-items: center; }
.portal-btn { width: 100%; }
</style>
