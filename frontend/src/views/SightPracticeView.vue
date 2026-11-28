<template>
  <div class="page">
    <el-card v-if="phase === 'setup'">
      <template #header><b>视奏练习 · 设置</b></template>
      <el-form inline>
        <el-form-item label="调式">
          <el-select v-model="tonic" style="width: 100px">
            <el-option v-for="t in tonics" :key="t" :label="t" :value="t" />
          </el-select>
        </el-form-item>
        <el-form-item label="大小调">
          <el-select v-model="mode" style="width: 100px">
            <el-option label="大调" value="major" />
            <el-option label="小调" value="minor" />
          </el-select>
        </el-form-item>
        <el-form-item label="小节数">
          <el-input-number v-model="measures" :min="4" :max="32" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="start">生成旋律</el-button>
        </el-form-item>
      </el-form>
      <p class="hint">生成后谱面常显，按顺序在键盘上弹奏旋律音；节奏不计分，只按音名序列判定，八度不限。</p>
    </el-card>

    <template v-else-if="phase === 'practicing'">
      <el-card>
        <div class="practice-head">
          <span>{{ question.prompt.keyName }} · {{ question.prompt.timeSignature }} · 第 {{ idx + 1 }} / {{ questions.length }} 段</span>
          <span>已弹对 {{ playedCount }} / {{ totalNotes }} 音</span>
        </div>
        <el-progress :percentage="progressPercent" :stroke-width="10" />
        <StaffDisplay
          mode="melody"
          :melody="question.prompt"
          :current-index="done ? -1 : playedCount"
        />
      </el-card>
      <el-card>
        <PianoKeyboard :key-states="keyStates" @note="onNote" />
        <div class="action-row">
          <el-button v-if="done && idx + 1 < questions.length" type="primary" @click="nextQuestion">下一段</el-button>
          <el-button v-if="done && idx + 1 >= questions.length" type="primary" :loading="loading" @click="finish">完成练习</el-button>
          <el-button v-if="!done" type="warning" :loading="loading" @click="finish">提前提交练习</el-button>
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
import { pitchClassLabel, pitchClassKey, midiToPitch } from '../music.js'

const tonics = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const phase = ref('setup')
const tonic = ref('C')
const mode = ref('major')
const measures = ref(8)
const loading = ref(false)
const token = ref('')
const questions = ref([])
const idx = ref(0)
const playedCount = ref(0)
const done = ref(false)
const playedNotes = ref([])
const keyStates = ref({})
const answers = ref([])
const startTime = ref(0)
const summary = ref(null)

const question = computed(() => questions.value[idx.value] || { prompt: { measures: [], keyName: '' }, answer: { notes: [] } })
const answerNotes = computed(() => question.value.answer.notes || [])
const totalNotes = computed(() => answerNotes.value.length)
const progressPercent = computed(() =>
  totalNotes.value ? Math.round((playedCount.value / totalNotes.value) * 100) : 0
)
const accuracyText = computed(() =>
  summary.value ? (summary.value.accuracy * 100).toFixed(1) + '%' : ''
)
const durationText = computed(() => {
  if (!summary.value) return ''
  const s = Math.round(summary.value.durationMs / 1000)
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒'
})

async function start() {
  loading.value = true
  try {
    const data = await api.createExercise('sight', {
      tonic: tonic.value,
      mode: mode.value,
      measures: measures.value,
    })
    token.value = data.token
    questions.value = data.questions
    idx.value = 0
    startTime.value = Date.now()
    playedCount.value = 0
    done.value = false
    playedNotes.value = []
    keyStates.value = {}
    answers.value = []
    summary.value = null
    phase.value = 'practicing'
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
function flash(midi, state) {
  keyStates.value = { ...keyStates.value, [midi]: state }
  setTimeout(() => {
    const s = { ...keyStates.value }
    delete s[midi]
    keyStates.value = s
  }, 260)
}
function onNote(midi) {
  if (phase.value !== 'practicing' || done.value) return
  const expected = answerNotes.value[playedCount.value]
  if (!expected) return
  if (pitchClassKey(midiToPitch(midi)) === pitchClassKey(expected)) {
    playedNotes.value.push({ ...expected })
    playedCount.value += 1
    flash(midi, 'correct')
    if (playedCount.value >= totalNotes.value) {
      done.value = true
      ElMessage.success('旋律弹奏完成，可提交汇总')
    }
  } else {
    playedNotes.value.push(midiToPitch(midi))
    playedCount.value += 1
    flash(midi, 'wrong')
    ElMessage.warning('应为 ' + pitchClassLabel(expected))
    if (playedCount.value >= totalNotes.value) {
      done.value = true
      ElMessage.success('旋律弹奏完成，可提交汇总')
    }
  }
}
function nextQuestion() {
  answers.value.push({ id: question.value.id, notes: playedNotes.value })
  idx.value += 1
  playedCount.value = 0
  done.value = false
  playedNotes.value = []
  keyStates.value = {}
}
async function finish() {
  if (!done.value && playedNotes.value.length) {
    answers.value.push({ id: question.value.id, notes: playedNotes.value })
  } else if (done.value) {
    answers.value.push({ id: question.value.id, notes: playedNotes.value })
  }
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
  summary.value = null
  playedNotes.value = []
  answers.value = []
  keyStates.value = {}
}
</script>

<style scoped>
.practice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.action-row { margin-top: 12px; display: flex; gap: 8px; }
</style>
