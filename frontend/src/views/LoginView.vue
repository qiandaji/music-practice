<template>
  <div class="page auth-page">
    <el-card class="auth-card">
      <template #header><b>登录</b></template>
      <el-form label-width="70px">
        <el-form-item label="用户名">
          <el-input v-model="username" placeholder="2–24 字符" @keyup.enter="submit" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="password" type="password" show-password @keyup.enter="submit" />
        </el-form-item>
        <div class="auth-actions">
          <el-button type="primary" :loading="loading" @click="submit">登录</el-button>
          <el-button text type="primary" @click="go('register')">没有账号？去注册</el-button>
          <el-button text type="primary" @click="go('admin')">管理员登录</el-button>
        </div>
      </el-form>
    </el-card>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { api } from '../api.js'
import { state, go } from '../store.js'

const username = ref('')
const password = ref('')
const loading = ref(false)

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
    go('home')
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
</style>
