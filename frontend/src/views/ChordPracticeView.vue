<template>
  <div class="page">
    <el-card v-if="phase === 'setup'">
      <template #header><b>功能谱练习 · 设置</b></template>
      <el-form inline>
        <el-form-item label="题目数量">
          <el-input-number v-model="count" :min="5" :max="20" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="start()">开始练习</el-button>
        </el-form-item>
      </el-form>
      <div class="quality-block">
        <p class="hint">和弦品质（至少选 1 种）：</p>
        <el-checkbox-group v-model="selectedQualities">
          <el-checkbox v-for="q in QUALITIES" :key="q.suffix" :value="q.suffix">{{ q.label }}</el-checkbox>
        </el-checkbox-group>
      </div>
      <p class="hint">显示和弦标记，在键盘上选出该和弦的全部组成音（顺序与八度不限）。</p>
    </el-card>

    <template v-else-if="phase === 'practicing'">
      <el-card>
        <div class="practice-head">
          <span>第 {{ idx + 1 }} / {{ questions.length }} 题</span>
          <el-tag v-if="feedback" :type="feedback.ok ? 'success' : 'danger'">{{ feedback.message }}</el-tag>
        </div>
        <div class="chord-symbol">{{ question.prompt.symbol }}</div>
        <p class="hint" style="text-align:center">{{ question.prompt.nameZh }}</p>
      </el-card>
      <el-card>
        <PianoKeyboard :key-states="keyStates" @note="onNote" />
        <div class="action-row">
          <el-button v-if="!feedback" type="primary" :disabled="selectedMidis.size === 0" @click="submitAnswer">提交答案</el-button>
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
import { midiToPitch, pitchToPc, chordIntervalText } from '../music.js'
import { playChord } from '../audio.js'

const QUALITIES = [
  { suffix: '', label: '大三和弦' },
  { suffix: 'm', label: '小三和弦' },
  { suffix: '°', label: '减三和弦' },
  { suffix: '+', label: '增三和弦' },
  { suffix: '7', label: '属七和弦' },
  { suffix: '△7', label: '大七和弦' },
  { suffix: 'm7', label: '小七和弦' },
  { suffix: 'ø7', label: '半减七和弦' },
  { suffix: '°7', label: '减七和弦' },
]

const phase = ref('setup')
const count = ref(10)
const selectedQualities = ref(QUALITIES.map((q) => q.suffix))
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

function pcName(pc) {
  const suffix = pc.alter === 1 ? '#' : pc.alter === -1 ? 'b' : pc.alter === 2 ? '##' : pc.alter === -2 ? 'bb' : ''
  return pc.step + suffix
}

async function start(presetSettings) {
  if (!presetSettings && selectedQualities.value.length === 0) {
    ElMessage.warning('请至少选择一种和弦品质')
    return
  }
  loading.value = true
  try {
    const settings = presetSettings || { count: count.value, qualities: selectedQualities.value }
    const data = await api.createExercise('chord', settings)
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
function selectedSet() {
  const set = new Set()
  for (const m of selectedMidis) set.add(pitchToPc(midiToPitch(m)))
  return set
}
function submitAnswer() {
  const q = question.value
  const expect = new Set(q.answer.pitchClasses.map(pitchToPc))
  const got = selectedSet()
  const ok = got.size === expect.size && [...expect].every((k) => got.has(k))
  const s = {}
  for (const m of selectedMidis) {
    s[m] = expect.has(pitchToPc(midiToPitch(m))) ? 'correct' : 'wrong'
  }
  keyStates.value = s
  feedback.value = {
    ok,
    message: ok
      ? '正确！'
      : '错误，组成音：' + q.answer.pitchClasses.map(pcName).join('、') + '；音程构成：' + chordIntervalText(q.answer.pitchClasses),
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
  if (pendingPreset.chord) {
    const p = pendingPreset.chord
    pendingPreset.chord = null
    if (p && p.token && Array.isArray(p.questions)) applyPreset(p)
    else start(p)
  }
})
</script>

<style scoped>
.practice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.action-row { margin-top: 12px; display: flex; gap: 8px; }
.quality-block { margin: 4px 0 8px; }
</style>
