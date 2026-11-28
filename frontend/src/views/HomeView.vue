<template>
  <div class="page">
    <el-card class="welcome">
      <h2>欢迎，{{ state.user ? state.user.username : '同学' }}</h2>
      <p class="hint">选择一种练习模式开始：</p>
    </el-card>
    <div class="mode-grid">
      <el-card class="mode-card">
        <h3>🎼 五线谱练习</h3>
        <p class="hint">看谱选音：单音谱面 → 键盘选音 → 即时反馈 → 提交汇总</p>
        <el-button type="primary" @click="go('staff')">开始</el-button>
      </el-card>
      <el-card class="mode-card">
        <h3>🎸 功能谱练习</h3>
        <p class="hint">看和弦标记选组成音：C7、Cø7、C△7 ……</p>
        <el-button type="primary" @click="go('chord')">开始</el-button>
      </el-card>
      <el-card class="mode-card">
        <h3>🎵 音阶练习</h3>
        <p class="hint">看题名按顺序弹出上行再下行，弹够音数自动判定</p>
        <el-button type="primary" @click="go('scale')">开始</el-button>
      </el-card>
      <el-card class="mode-card">
        <h3>🎶 音程练习</h3>
        <p class="hint">看「根音 上方/下方 音程名」在键盘上选出两个音，提交后即时判定</p>
        <el-button type="primary" @click="go('interval')">开始</el-button>
      </el-card>
    </div>
  </div>
</template>

<script setup>
import { state, go } from '../store.js'
</script>

<style scoped>
.mode-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
.mode-card h3 { margin-top: 0; }
</style>
