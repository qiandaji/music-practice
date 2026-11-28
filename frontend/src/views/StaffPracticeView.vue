<template>
  <div class="page">
    <el-card v-if="phase === 'setup'">
      <template #header><b>五线谱练习 · 设置</b></template>
      <el-form inline>
        <el-form-item label="题目数量">
          <el-input-number v-model="count" :min="5" :max="20" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="start">开始练习</el-button>
        </el-form-item>
      </el-form>
      <p class="hint">随机单音谱面（高音/低音谱表），在键盘上选出对应的音；只判断音名，八度不限。</p>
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
          :pitch="question.prompt.pitch"
          :highlight="!!feedback"
        />
      </el-card>
      <el-card>
        <PianoKeyboard :key-states="keyStates" :sound="false" @note="onNote" />
        <div class="action-row">
          <el-button v-if="!feedback" type="primary" :disabled="selectedMidi == null" @click="submitAnswer">提交答案</el-button>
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
import { computed, ref } from 'vue'
import { api } from '../api.js'
import PianoKeyboard from '../components/PianoKeyboard.vue'
import StaffDisplay from '../components/StaffDisplay.vue'
import { pitchClassLabel, pitchClassKey, midiToPitch, pitchToMidi } from '../music.js'
import { playNote } from '../audio.js'

const phase = ref('setup')
const count = ref(10)
const loading = ref(false)
const token = ref('')
const questions = ref([])
const idx = ref(0)
const selectedMidi = ref(null)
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
const accuracyText = computed(() =>
  summary.value ? (summary.value.accuracy * 100).toFixed(1) + '%' : ''
)
const durationText = computed(() => {
  if (!summary.value) return ''
  const s = Math.round(summary.value.durationMs / 1000)
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'
})

async function start() {
  clearAdvance()
  loading.value = true
  try {
    const data = await api.createExercise('staff', { count: count.value })
    token.value = data.token
    questions.value = data.questions
    idx.value = 0
    startTime.value = Date.now()
    answers.value = []
    selectedMidi.value = null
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
  selectedMidi.value = midi
  keyStates.value = { [midi]: 'selected' }
}
function selectedPitchObject() {
  return midiToPitch(selectedMidi.value)
}
function submitAnswer() {
  if (selectedMidi.value == null) {
    ElMessage.warning('请先在键盘上选择一个音')
    return
  }
  const q = question.value
  const answerPitch = q.answer.notes[0]
  const ok = pitchClassKey(midiToPitch(selectedMidi.value)) === pitchClassKey(answerPitch)
  keyStates.value = { [selectedMidi.value]: ok ? 'correct' : 'wrong' }
  feedback.value = {
    ok,
    message: ok ? '正确！' : '错误，正确答案是 ' + pitchClassLabel(answerPitch),
  }
  answers.value.push({ id: q.id, notes: [selectedPitchObject()] })
  playNote(pitchToMidi(answerPitch))
  advanceTimer = setTimeout(advance, 1200)
}
function advance() {
  if (idx.value + 1 < questions.value.length) {
    idx.value += 1
    selectedMidi.value = null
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
}
</script>

<style scoped>
.practice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.action-row { margin-top: 12px; }
</style>
