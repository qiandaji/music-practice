<template>
  <div class="page">
    <el-card class="welcome">
      <h2>欢迎，{{ state.user ? state.user.username : '同学' }}</h2>
      <p class="hint">选择一种练习模式开始：</p>
    </el-card>

    <el-card v-if="assignments.length" class="assign-card">
      <template #header><b>教师布置</b></template>
      <div class="assign-list">
        <template v-for="item in assignments" :key="item.kind + '-' + (item.id ?? 0)">
          <el-button
            v-if="item.kind === 'plan'"
            type="primary"
            plain
            @click="openPlan(item)"
          >{{ modeName(item.mode) }} · {{ planSummary(item.mode, item.settings) }}</el-button>
          <el-button
            v-else
            type="warning"
            plain
            @click="openBank(item)"
          >{{ bankTitle(item) }}</el-button>
        </template>
      </div>
      <p class="hint" style="margin-top:8px">点击布置项直接进入练习，跳过设置。</p>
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
      <el-card class="mode-card">
        <h3>🎼 音程与和弦</h3>
        <p class="hint">看谱选择音程性质或和弦标记：音程/三和弦/四和弦</p>
        <el-button type="primary" @click="go('recognize')">开始</el-button>
      </el-card>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { state, go } from '../store.js'
import { api } from '../api.js'
import { pitchClassLabel } from '../music.js'

const assignments = ref([])

const MODE_NAMES = { staff: '五线谱', chord: '功能谱', scale: '音阶', interval: '音程', recognize: '音程与和弦' }
const RECOGNIZE_TYPE_NAMES = { interval: '音程', triad: '三和弦', seventh: '四和弦' }
const DIFF_NAMES = { basic: '基础', entry: '入门', advanced: '进阶' }
const QUALITY_NAMES = { '': '大三', m: '小三', '°': '减三', '+': '增三', 7: '属七', '△7': '大七', m7: '小七', 'ø7': '半减七', '°7': '减七' }
const CATEGORY_NAMES = {
  major: '自然大调', naturalMinor: '自然小调', harmonicMinor: '和声小调', melodicMinor: '旋律小调',
  modes: '中古调式', wusheng: '五声调式', qisheng: '七声调式',
}

function modeName(m) {
  return MODE_NAMES[m] || m
}
function planSummary(mode, s) {
  if (!s) return ''
  const parts = []
  if (s.count != null) parts.push(s.count + ' 题')
  if (mode === 'staff' && s.difficulty) parts.push(DIFF_NAMES[s.difficulty] || s.difficulty)
  if (mode === 'chord' && Array.isArray(s.qualities) && s.qualities.length) parts.push(s.qualities.map((q) => QUALITY_NAMES[q] || q).join('/'))
  if (mode === 'scale' && Array.isArray(s.categories) && s.categories.length) parts.push(s.categories.map((c) => CATEGORY_NAMES[c] || c).join('/'))
  if (mode === 'interval' && s.difficulty) parts.push(DIFF_NAMES[s.difficulty] || s.difficulty)
  if (mode === 'recognize') {
    if (s.type) parts.push(RECOGNIZE_TYPE_NAMES[s.type] || s.type)
    if (s.type === 'interval' && s.difficulty) parts.push(DIFF_NAMES[s.difficulty] || s.difficulty)
  }
  return parts.join(' · ')
}
function bankTitle(item) {
  const p = item.prompt || {}
  if (item.mode === 'staff') {
    if (p.type === 'note' && p.pitch) return pitchClassLabel(p.pitch) + ' 单音'
    if (p.type === 'chord' && p.notes) return p.notes.length + ' 音和弦'
  }
  if (item.mode === 'chord' && p.symbol) return p.symbol + (p.nameZh ? ' ' + p.nameZh : '')
  if (item.mode === 'scale' && p.name) return p.name
  if (item.mode === 'interval' && p.rootName) return p.rootName + ' ' + (p.direction === 'up' ? '上方' : '下方') + (p.intervalName || '')
  if (item.mode === 'recognize' && Array.isArray(p.notes)) {
    const subName = RECOGNIZE_TYPE_NAMES[p.sub] || p.sub || ''
    return p.notes.map(pitchClassLabel).join('·') + ' ' + subName
  }
  return '题库题目'
}
function openPlan(item) {
  go(item.mode, item.settings)
}
function openBank(item) {
  go(item.mode, { bankIds: [item.bankQuestionId] })
}

onMounted(async () => {
  if (!state.user) return
  try {
    if (state.user.role === 'student') {
      const data = await api.myGetAssignments()
      assignments.value = data.items || []
    } else if (state.user.role === 'teacher') {
      const data = await api.teacherGetAssignments()
      assignments.value = (data.group && data.group.items) || []
    }
  } catch (e) {
    // 布置区加载失败不阻塞首页
    assignments.value = []
  }
})
</script>

<style scoped>
.mode-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
.mode-card h3 { margin-top: 0; }
.assign-card { margin-bottom: 16px; }
.assign-list { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
