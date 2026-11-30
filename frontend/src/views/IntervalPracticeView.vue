<template>
  <div class="page">
    <el-card v-if="phase === 'setup'">
      <template #header><b>音程练习 · 设置</b></template>
      <el-form inline>
        <el-form-item label="题目数量">
          <el-input-number v-model="count" :min="5" :max="20" />
        </el-form-item>
        <el-form-item label="难度">
          <el-radio-group v-model="difficulty">
            <el-radio value="basic">基础</el-radio>
            <el-radio value="entry">入门</el-radio>
            <el-radio value="advanced">进阶</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="start()">开始练习</el-button>
        </el-form-item>
      </el-form>
      <p class="hint">显示「根音 上方/下方 音程名」，在键盘上选出根音与目标音两个音（顺序与八度不限）。</p>
    </el-card>

    <template v-else-if="phase === 'practicing'">
      <el-card>
        <div class="practice-head">
          <span>第 {{ idx + 1 }} / {{ questions.length }} 题</span>
          <el-tag v-if="feedback" :type="feedback.ok ? 'success' : 'danger'">{{ feedback.message }}</el-tag>
        </div>
        <div class="interval-title">{{ question.prompt.rootName }} {{ question.prompt.direction === 'up' ? '上方' : '下方' }}{{ question.prompt.intervalName }}</div>
      </el-card>
      <el-card>
        <PianoKeyboard :key-states="keyStates" @note="onNote" />
        <div class="action-row">
          <el-button v-if="!feedback" type="primary" :disabled="selectedMidis.size !== 2" @click="submitAnswer">提交答案</el-button>
          <el-button v-else type="primary" @click="nextQuestion">
            {{ idx + 1 < questions.length ? '下一题' : '完成练习' }}
          </el-button>
          <el-button v-if="!feedback" size="small" @click="clearSelection">清空选择</el-button>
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
import { computed, onMounted, reactive, ref } from 'vue'
import { api } from '../api.js'
import { pendingPreset } from '../store.js'
import PianoKeyboard from '../components/PianoKeyboard.vue'
import { midiToPitch, pitchToPc, pitchClassLabel } from '../music.js'
import { playChord } from '../audio.js'

const phase = ref('setup')
const count = ref(10)
const difficulty = ref('basic')
const loading = ref(false)
const token = ref('')
const questions = ref([])
const idx = ref(0)
const selectedMidis = reactive(new Set())
const keyStates = ref({})
const feedback = ref(null)
const answers = ref([])
const startTime = ref(0)
const summary = ref(null)

const question = computed(() => questions.value[idx.value] || { prompt: {}, answer: { pitchClasses: [] } })
const accuracyText = computed(() =>
  summary.value ? (summary.value.accuracy * 100).toFixed(1) + '%' : ''
)
const durationText = computed(() => {
  if (!summary.value) return ''
  const s = Math.round(summary.value.durationMs / 1000)
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'
})

async function start(presetSettings) {
  loading.value = true
  try {
    const settings = presetSettings || { count: count.value, difficulty: difficulty.value }
    const data = await api.createExercise('interval', settings)
    token.value = data.token
    questions.value = data.questions
    idx.value = 0
    startTime.value = Date.now()
    answers.value = []
    selectedMidis.clear()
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
  if (selectedMidis.has(midi)) {
    selectedMidis.delete(midi)
  } else {
    selectedMidis.add(midi)
  }
  syncKeyStates()
}
function syncKeyStates() {
  const s = {}
  for (const m of selectedMidis) s[m] = 'selected'
  keyStates.value = s
}
function clearSelection() {
  selectedMidis.clear()
  keyStates.value = {}
}
function selectedPcs() {
  return [...selectedMidis].map((m) => pitchToPc(midiToPitch(m))).sort((a, b) => a - b)
}
function submitAnswer() {
  if (selectedMidis.size !== 2) {
    ElMessage.warning('请选择恰好两个音')
    return
  }
  const q = question.value
  const expectPcs = q.answer.pitchClasses.map(pitchToPc).sort((a, b) => a - b)
  const gotPcs = selectedPcs()
  const ok = gotPcs.length === expectPcs.length && gotPcs.every((pc, i) => pc === expectPcs[i])
  const expectSet = new Set(expectPcs)
  const s = {}
  for (const m of selectedMidis) {
    s[m] = expectSet.has(pitchToPc(midiToPitch(m))) ? 'correct' : 'wrong'
  }
  keyStates.value = s
  feedback.value = {
    ok,
    message: ok
      ? '正确！'
      : '错误，正确答案是 ' + q.answer.pitchClasses.map(pitchClassLabel).join(' · '),
  }
  answers.value.push({ id: q.id, notes: [...selectedMidis].map(midiToPitch) })
  playChord(q.answer.pitchClasses.map((pc) => 60 + pitchToPc(pc)), 0.9)
}
function nextQuestion() {
  if (idx.value + 1 < questions.value.length) {
    idx.value += 1
    selectedMidis.clear()
    keyStates.value = {}
    feedback.value = null
  } else {
    finish()
  }
}
async function finish() {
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
  phase.value = 'setup'
  questions.value = []
  feedback.value = null
  summary.value = null
  selectedMidis.clear()
  keyStates.value = {}
}
function applyPreset(p) {
  token.value = p.token
  questions.value = p.questions
  idx.value = 0
  startTime.value = Date.now()
  answers.value = []
  selectedMidis.clear()
  keyStates.value = {}
  feedback.value = null
  summary.value = null
  phase.value = 'practicing'
}
onMounted(() => {
  if (pendingPreset.interval) {
    const p = pendingPreset.interval
    pendingPreset.interval = null
    if (p && p.token && Array.isArray(p.questions)) applyPreset(p)
    else start(p)
  }
})
</script>

<style scoped>
.practice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.interval-title { font-size: 28px; font-weight: 700; text-align: center; margin: 8px 0; }
.action-row { margin-top: 12px; display: flex; gap: 8px; }
</style>
