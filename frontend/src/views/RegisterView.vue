<template>
  <div class="page auth-page">
    <el-card class="auth-card">
      <template #header><b>注册</b></template>
      <el-form label-width="70px">
        <el-form-item label="用户名">
          <el-input v-model="username" placeholder="2–24 字符" @keyup.enter="submit" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="password" type="password" show-password placeholder="至少 6 位" @keyup.enter="submit" />
        </el-form-item>
        <el-form-item label="邀请码">
          <el-input v-model="inviteCode" placeholder="8 位邀请码" @keyup.enter="submit" />
        </el-form-item>
        <div class="auth-actions">
          <el-button type="primary" :loading="loading" @click="submit">注册</el-button>
          <el-button text type="primary" @click="go('login')">已有账号？去登录</el-button>
        </div>
      </el-form>
    </el-card>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api } from '../api.js'
import { state, go } from '../store.js'

const username = ref('')
const password = ref('')
const inviteCode = ref('')
const loading = ref(false)

async function submit() {
  if (!username.value.trim() || !password.value || !inviteCode.value.trim()) {
    ElMessage.warning('请填写用户名、密码和邀请码')
    return
  }
  loading.value = true
  try {
    const data = await api.register(username.value.trim(), password.value, inviteCode.value.trim())
    state.user = data.user
    ElMessage.success('注册成功，已自动登录')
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
