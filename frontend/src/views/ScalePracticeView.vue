<template>
  <div class="page">
    <el-card v-if="phase === 'setup'">
      <template #header><b>音阶练习 · 设置</b></template>
      <el-form inline>
        <el-form-item label="题目数量">
          <el-input-number v-model="count" :min="5" :max="20" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="start()">开始练习</el-button>
        </el-form-item>
      </el-form>
      <div class="cat-block">
        <p class="hint">音阶类别（至少选 1 类）：</p>
        <el-checkbox-group v-model="selectedCategories">
          <el-checkbox v-for="c in CATEGORIES" :key="c.value" :value="c.value">{{ c.label }}</el-checkbox>
        </el-checkbox-group>
      </div>
      <p class="hint">显示题名后，按顺序弹出上行再下行，弹够音数自动判定。</p>
    </el-card>

    <template v-else-if="phase === 'practicing'">
      <el-card>
        <div class="practice-head">
          <span>第 {{ idx + 1 }} / {{ questions.length }} 题</span>
          <el-tag v-if="feedback" :type="feedback.ok ? 'success' : 'danger'">{{ feedback.message }}</el-tag>
        </div>
        <div class="scale-name">{{ question.prompt.name }}</div>
        <p class="hint" style="text-align:center">按顺序弹上行再下行，弹够音数自动判定</p>
      </el-card>
      <el-card>
        <div class="played-row">
          <span class="hint">已弹音名：</span>
          <span v-for="(p, i) in playedPitches" :key="i" class="chip" :class="chipClass(i)">
            {{ pitchClassLabel(p) }}
          </span>
        </div>
        <div v-if="!feedback" class="action-row" style="margin-top:4px">
          <el-button size="small" :disabled="playedMidis.length === 0" @click="undoNote">撤销上一音</el-button>
          <el-button size="small" :disabled="playedMidis.length === 0" @click="clearNotes">清空</el-button>
        </div>
        <PianoKeyboard :key-states="keyStates" @note="onNote" />
        <div v-if="feedback" class="action-row">
          <el-button type="primary" @click="nextQuestion">
            {{ idx + 1 < questions.length ? '下一题' : '完成练习' }}
          </el-button>
        </div>
      </el-card>
    </template>

    <el-card v-else>
      <div class="summary-box">
        <p>练习完成！</p>
        <div class="big">{{ summary.correctNotes }} / {{ summary.totalNotes }}</div>
        <p>准确率 {{ accuracyText }} · 用时 {{ durationText }}</p>
        <el-button type="primary" @click="again">再来一组</el-button>
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api } from '../api.js'
import { pendingPreset } from '../store.js'
import PianoKeyboard from '../components/PianoKeyboard.vue'
import { pitchClassLabel, pitchClassKey, pitchToPc, midiToPitch, pitchToMidi } from '../music.js'
import { playNote } from '../audio.js'

const CATEGORIES = [
  { value: 'major', label: '自然大调' },
  { value: 'naturalMinor', label: '自然小调' },
  { value: 'harmonicMinor', label: '和声小调' },
  { value: 'melodicMinor', label: '旋律小调' },
  { value: 'modes', label: '中古调式' },
  { value: 'wusheng', label: '五声调式' },
  { value: 'qisheng', label: '七声调式' },
]

const phase = ref('setup')
const count = ref(10)
const selectedCategories = ref(CATEGORIES.map((c) => c.value))
const loading = ref(false)
const token = ref('')
const questions = ref([])
const idx = ref(0)
const playedMidis = ref([])
const keyStates = ref({})
const feedback = ref(null)
const answers = ref([])
const startTime = ref(0)
const summary = ref(null)
let advanceTimer = null
let playTimers = []

const question = computed(() => questions.value[idx.value] || { prompt: {}, answer: { notes: [] } })
const playedPitches = computed(() => playedMidis.value.map(midiToPitch))
const accuracyText = computed(() =>
  summary.value ? (summary.value.accuracy * 100).toFixed(1) + '%' : ''
)
const durationText = computed(() => {
  if (!summary.value) return ''
  const s = Math.round(summary.value.durationMs / 1000)
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'
})

function clearAdvance() {
  if (advanceTimer != null) {
    clearTimeout(advanceTimer)
    advanceTimer = null
  }
}
function clearPlayTimers() {
  playTimers.forEach((t) => clearTimeout(t))
  playTimers = []
}
function syncKeyStates() {
  keyStates.value = Object.fromEntries(playedMidis.value.map((m) => [m, 'selected']))
}

async function start(presetSettings) {
  if (!presetSettings && selectedCategories.value.length === 0) {
    ElMessage.warning('请至少选择一种音阶类别')
    return
  }
  clearAdvance()
  clearPlayTimers()
  loading.value = true
  try {
    const settings = presetSettings || { count: count.value, categories: selectedCategories.value }
    const data = await api.createExercise('scale', settings)
    token.value = data.token
    questions.value = data.questions
    idx.value = 0
    startTime.value = Date.now()
    answers.value = []
    playedMidis.value = []
    keyStates.value = {}
    feedback.value = null
    summary.value = null
    phase.value = 'practicing'
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}

function onNote(midi) {
  if (phase.value !== 'practicing' || feedback.value) return
  playedMidis.value.push(midi)
  syncKeyStates()
  if (playedMidis.value.length >= question.value.answer.notes.length) judge()
}
function undoNote() {
  if (feedback.value) return
  playedMidis.value.pop()
  syncKeyStates()
}
function clearNotes() {
  if (feedback.value) return
  playedMidis.value = []
  keyStates.value = {}
}

function chipClass(i) {
  if (!feedback.value) return ''
  const expect = question.value.answer.notes
  const p = playedPitches.value[i]
  if (!p || i >= expect.length) return 'chip-bad'
  return pitchClassKey(p) === pitchClassKey(expect[i]) ? 'chip-ok' : 'chip-bad'
}

// 音阶播放音高：先升后降，最高音（第一个 pitch class 回落处）提升八度，
// 其余按相邻音级就近取实际 MIDI，使播放听感为真实上行+下行。
function scalePlaybackMidis(notes) {
  if (!notes.length) return []
  const midis = [pitchToMidi({ ...notes[0], octave: 4 })]
  let peak = 1
  for (let i = 1; i < notes.length; i++) {
    if (pitchToPc(notes[i]) < pitchToPc(notes[i - 1])) {
      peak = i
      break
    }
  }
  for (let i = 1; i < notes.length; i++) {
    const pc = pitchToPc(notes[i])
    const prevPc = pitchToPc(notes[i - 1])
    const prev = midis[i - 1]
    if (i <= peak) {
      let delta = ((pc - prevPc) % 12 + 12) % 12
      if (delta === 0) delta = 12
      midis.push(prev + delta)
    } else {
      let delta = ((prevPc - pc) % 12 + 12) % 12
      if (delta === 0) delta = 12
      midis.push(prev - delta)
    }
  }
  return midis
}

function playScale(notes) {
  clearPlayTimers()
  const midis = scalePlaybackMidis(notes)
  midis.forEach((m, i) => {
    playTimers.push(setTimeout(() => playNote(m, 0.18), i * 180))
  })
}

function judge() {
  const q = question.value
  const expect = q.answer.notes
  const got = playedMidis.value.map(midiToPitch)
  let correctNotes = 0
  for (let i = 0; i < expect.length; i++) {
    if (i < got.length && pitchToPc(got[i]) === pitchToPc(expect[i])) correctNotes++
  }
  const ok = got.length === expect.length && correctNotes === expect.length
  feedback.value = {
    ok,
    message: ok ? '正确！' : '错误，正确答案是 ' + expect.map(pitchClassLabel).join(' · '),
  }
  answers.value.push({ id: q.id, notes: got })
  playScale(expect)
  if (ok) advanceTimer = setTimeout(advance, expect.length * 180 + 200)
}

function advance() {
  if (idx.value + 1 < questions.value.length) {
    idx.value += 1
    playedMidis.value = []
    keyStates.value = {}
    feedback.value = null
  } else {
    finish()
  }
}
function nextQuestion() {
  clearAdvance()
  advance()
}
async function finish() {
  clearAdvance()
  clearPlayTimers()
  loading.value = true
  try {
    const data = await api.completeExercise(token.value, answers.value, Date.now() - startTime.value)
    summary.value = data.summary
    phase.value = 'done'
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
function again() {
  clearAdvance()
  clearPlayTimers()
  phase.value = 'setup'
  questions.value = []
  feedback.value = null
  summary.value = null
  playedMidis.value = []
  keyStates.value = {}
}
function applyPreset(p) {
  clearAdvance()
  clearPlayTimers()
  token.value = p.token
  questions.value = p.questions
  idx.value = 0
  startTime.value = Date.now()
  answers.value = []
  playedMidis.value = []
  keyStates.value = {}
  feedback.value = null
  summary.value = null
  phase.value = 'practicing'
}
onMounted(() => {
  if (pendingPreset.scale) {
    const p = pendingPreset.scale
    pendingPreset.scale = null
    if (p && p.token && Array.isArray(p.questions)) applyPreset(p)
    else start(p)
  }
})
onUnmounted(() => {
  clearAdvance()
  clearPlayTimers()
})
</script>

<style scoped>
.practice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.scale-name { font-size: 24px; font-weight: 700; text-align: center; padding: 6px 0; }
.played-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 4px 0 10px; min-height: 30px; }
.chip { padding: 2px 8px; border-radius: 12px; background: #ecf5ff; color: #409eff; font-size: 13px; border: 1px solid #d9ecff; }
.chip-ok { background: #f0f9eb; color: #67c23a; border-color: #c2e7b0; }
.chip-bad { background: #fef0f0; color: #f56c6c; border-color: #fbc4c4; }
.action-row { margin-top: 12px; display: flex; gap: 8px; }
.cat-block { margin: 4px 0 8px; }
</style>
