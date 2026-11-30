<template>
  <div class="page">
    <el-card v-if="phase === 'setup'">
      <template #header><b>五线谱练习 · 设置</b></template>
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
    </el-card>

    <template v-else-if="phase === 'practicing'">
      <el-card>
        <div class="practice-head">
          <span>第 {{ idx + 1 }} / {{ questions.length }} 题</span>
          <el-tag v-if="feedback" :type="feedback.ok ? 'success' : 'danger'">{{ feedback.message }}</el-tag>
        </div>
        <StaffDisplay
          mode="single"
          :clef="question.prompt.clef"
          :pitch="question.prompt.type === 'note' ? question.prompt.pitch : null"
          :notes="question.prompt.type === 'chord' ? question.prompt.notes : null"
          :highlight="!!feedback"
        />
      </el-card>
      <el-card>
        <PianoKeyboard :key-states="keyStates" :sound="false" @note="onNote" />
        <p v-if="isChord" class="hint" style="margin-top:8px">和弦题：点击琴键可多选/取消，提交后逐键判定。</p>
        <div class="action-row">
          <el-button v-if="!feedback" type="primary" :disabled="!canSubmit" @click="submitAnswer">提交答案</el-button>
          <el-button v-else type="primary" @click="nextQuestion">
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
import { computed, onMounted, ref } from 'vue'
import { api } from '../api.js'
import { pendingPreset } from '../store.js'
import PianoKeyboard from '../components/PianoKeyboard.vue'
import StaffDisplay from '../components/StaffDisplay.vue'
import { pitchClassLabel, pitchClassKey, pitchToPc, midiToPitch, pitchToMidi } from '../music.js'
import { playNote, playChord } from '../audio.js'

const phase = ref('setup')
const count = ref(10)
const loading = ref(false)
const token = ref('')
const questions = ref([])
const idx = ref(0)
const selectedMidi = ref(null)
const selectedMidis = ref([])
const difficulty = ref('basic')
const keyStates = ref({})
const feedback = ref(null)
const answers = ref([])
const startTime = ref(0)
const summary = ref(null)
let advanceTimer = null
function clearAdvance() {
  if (advanceTimer != null) {
    clearTimeout(advanceTimer)
    advanceTimer = null
  }
}

const question = computed(() => questions.value[idx.value] || { prompt: {}, answer: { notes: [] } })
const isChord = computed(() => question.value.prompt.type === 'chord')
const canSubmit = computed(() =>
  isChord.value ? selectedMidis.value.length > 0 : selectedMidi.value != null
)
const accuracyText = computed(() =>
  summary.value ? (summary.value.accuracy * 100).toFixed(1) + '%' : ''
)
const durationText = computed(() => {
  if (!summary.value) return ''
  const s = Math.round(summary.value.durationMs / 1000)
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'
})

async function start(presetSettings) {
  clearAdvance()
  loading.value = true
  try {
    const settings = presetSettings || { count: count.value, difficulty: difficulty.value }
    const data = await api.createExercise('staff', settings)
    token.value = data.token
    questions.value = data.questions
    idx.value = 0
    startTime.value = Date.now()
    answers.value = []
    selectedMidi.value = null
    selectedMidis.value = []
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
  if (isChord.value) {
    const arr = selectedMidis.value
    const i = arr.indexOf(midi)
    if (i >= 0) arr.splice(i, 1)
    else arr.push(midi)
    keyStates.value = Object.fromEntries(arr.map((m) => [m, 'selected']))
  } else {
    selectedMidi.value = midi
    keyStates.value = { [midi]: 'selected' }
  }
}
function selectedPitchObject() {
  return midiToPitch(selectedMidi.value)
}
function submitAnswer() {
  if (!canSubmit.value) {
    ElMessage.warning(isChord.value ? '请至少选择一个音' : '请先在键盘上选择一个音')
    return
  }
  const q = question.value
  if (isChord.value) {
    const expect = new Set(q.answer.notes.map(pitchToPc))
    const selPitches = selectedMidis.value.map(midiToPitch)
    const selPcs = selPitches.map(pitchToPc)
    const states = {}
    selectedMidis.value.forEach((m, i) => {
      states[m] = expect.has(selPcs[i]) ? 'correct' : 'wrong'
    })
    keyStates.value = states
    const ok = new Set(selPcs).size === q.answer.notes.length && selPcs.every((pc) => expect.has(pc))
    feedback.value = {
      ok,
      message: ok ? '正确！' : '错误，正确答案是 ' + q.answer.notes.map(pitchClassLabel).join(' · '),
    }
    answers.value.push({ id: q.id, notes: selPitches })
    playChord(q.answer.notes.map(pitchToMidi))
  } else {
    const answerPitch = q.answer.notes[0]
    const ok = pitchClassKey(midiToPitch(selectedMidi.value)) === pitchClassKey(answerPitch)
    keyStates.value = { [selectedMidi.value]: ok ? 'correct' : 'wrong' }
    feedback.value = {
      ok,
      message: ok ? '正确！' : '错误，正确答案是 ' + pitchClassLabel(answerPitch),
    }
    answers.value.push({ id: q.id, notes: [selectedPitchObject()] })
    playNote(pitchToMidi(answerPitch))
  }
  if (feedback.value.ok) advanceTimer = setTimeout(advance, 1200)
}
function advance() {
  if (idx.value + 1 < questions.value.length) {
    idx.value += 1
    selectedMidi.value = null
    selectedMidis.value = []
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
  phase.value = 'setup'
  questions.value = []
  feedback.value = null
  summary.value = null
  keyStates.value = {}
  selectedMidi.value = null
  selectedMidis.value = []
}
function applyPreset(p) {
  clearAdvance()
  token.value = p.token
  questions.value = p.questions
  idx.value = 0
  startTime.value = Date.now()
  answers.value = []
  selectedMidi.value = null
  selectedMidis.value = []
  keyStates.value = {}
  feedback.value = null
  summary.value = null
  phase.value = 'practicing'
}
onMounted(() => {
  if (pendingPreset.staff) {
    const p = pendingPreset.staff
    pendingPreset.staff = null
    if (p && p.token && Array.isArray(p.questions)) applyPreset(p)
    else start(p)
  }
})
</script>

<style scoped>
.practice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.action-row { margin-top: 12px; }
</style>
