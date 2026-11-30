<template>
  <div class="page">
    <el-card v-if="phase === 'setup'">
      <template #header><b>音程与和弦识别 · 设置</b></template>
      <el-form inline>
        <el-form-item label="题型">
          <el-radio-group v-model="type">
            <el-radio value="interval">音程</el-radio>
            <el-radio value="triad">三和弦</el-radio>
            <el-radio value="seventh">四和弦</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="题目数量">
          <el-input-number v-model="count" :min="5" :max="20" />
        </el-form-item>
        <el-form-item v-if="type === 'interval'" label="难度">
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
      <p class="hint">看谱选择音程性质或和弦标记。音程题按当前难度过滤候选按钮；和弦题选择根音与性质。</p>
    </el-card>

    <template v-else-if="phase === 'practicing'">
      <el-card>
        <div class="practice-head">
          <span>第 {{ idx + 1 }} / {{ questions.length }} 题</span>
          <el-tag v-if="feedback" :type="feedback.ok ? 'success' : 'danger'">{{ feedback.message }}</el-tag>
        </div>
        <p class="hint">听题面：单谱表高音谱号堆叠音符。</p>
        <StaffDisplay mode="single" :notes="question.prompt.notes" :clef="question.prompt.clef || 'treble'" />
      </el-card>
      <el-card>
        <template v-if="sub === 'interval'">
          <p class="hint">选择音程性质：</p>
          <div class="interval-grid">
            <el-button
              v-for="n in intervalOptions"
              :key="n"
              :type="selectedInterval === n ? 'primary' : 'default'"
              @click="selectedInterval = n"
            >{{ n }}</el-button>
          </div>
        </template>
        <template v-else>
          <el-form inline>
            <el-form-item label="根音">
              <el-select v-model="selectedRoot" class="rec-root-select" style="width:120px">
                <el-option v-for="r in CHORD_ROOTS" :key="r.name" :label="r.name" :value="r.name" />
              </el-select>
            </el-form-item>
            <el-form-item label="性质">
              <el-select v-model="selectedQuality" class="rec-quality-select" style="width:170px">
                <el-option v-for="q in qualityOptions" :key="q.suffix" :label="q.nameZh" :value="q.suffix" />
              </el-select>
            </el-form-item>
          </el-form>
        </template>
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
import StaffDisplay from '../components/StaffDisplay.vue'
import {
  CHORD_ROOTS, CHORD_QUALITIES, intervalNamesForDifficulty, pitchToMidi,
} from '../music.js'
import { playChord } from '../audio.js'

const phase = ref('setup')
const type = ref('interval')
const count = ref(10)
const difficulty = ref('basic')
const loading = ref(false)
const token = ref('')
const questions = ref([])
const idx = ref(0)
const selectedInterval = ref('')
const selectedRoot = ref('C')
// null 表示未选择性质；'大三' 的 suffix 是 ''，所以不能用空字符串判断是否已选
const selectedQuality = ref(null)
const feedback = ref(null)
const answers = ref([])
const startTime = ref(0)
const summary = ref(null)
// 当前练习的难度过滤依据：设置里带 difficulty 才过滤，题库题（bankIds）显示全部 24 个
const activeDifficulty = ref(null)

const question = computed(() => questions.value[idx.value] || { prompt: {} })
const sub = computed(() => question.value.prompt.sub || 'interval')
const intervalOptions = computed(() => intervalNamesForDifficulty(activeDifficulty.value))
const qualityOptions = computed(() => CHORD_QUALITIES.filter((q) => q.pcs.length === (sub.value === 'triad' ? 3 : 4)))
const canSubmit = computed(() => {
  if (sub.value === 'interval') return !!selectedInterval.value
  return !!selectedRoot.value && selectedQuality.value !== null
})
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
    const settings = presetSettings || {
      count: count.value,
      type: type.value,
      ...(type.value === 'interval' ? { difficulty: difficulty.value } : {}),
    }
    // 有 bankIds 或没有 difficulty 时不过滤按钮（显示全部音程性质）
    activeDifficulty.value = (settings && settings.bankIds) ? null : (settings.difficulty ?? null)
    const data = await api.createExercise('recognize', settings)
    token.value = data.token
    questions.value = data.questions
    idx.value = 0
    startTime.value = Date.now()
    answers.value = []
    feedback.value = null
    summary.value = null
    resetSelection()
    phase.value = 'practicing'
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}
function resetSelection() {
  selectedInterval.value = ''
  selectedRoot.value = 'C'
  selectedQuality.value = null
}
function submitAnswer() {
  const q = question.value
  const answer = q.answer || {}
  let ok = false
  if (sub.value === 'interval') {
    ok = selectedInterval.value === answer.intervalName
  } else {
    const symbol = selectedRoot.value + selectedQuality.value
    ok = symbol === answer.symbol
  }
  const right = sub.value === 'interval'
    ? answer.intervalName
    : answer.symbol + (answer.nameZh ? ' ' + answer.nameZh : '')
  feedback.value = { ok, message: ok ? '正确！' : '错误，正确答案是 ' + right }
  // 契约 §7 recognize 答案形状：interval 提交 intervalName，和弦提交 symbol；后端 judgeRecognize 据此判定
  answers.value.push({
    id: q.id,
    notes: sub.value === 'interval'
      ? { intervalName: selectedInterval.value }
      : { symbol: selectedRoot.value + selectedQuality.value },
  })
  playChord((q.prompt.notes || []).map(pitchToMidi), 0.9)
}
function nextQuestion() {
  if (idx.value + 1 < questions.value.length) {
    idx.value += 1
    feedback.value = null
    resetSelection()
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
  resetSelection()
}
function applyPreset(p) {
  token.value = p.token
  questions.value = p.questions
  idx.value = 0
  startTime.value = Date.now()
  answers.value = []
  feedback.value = null
  summary.value = null
  activeDifficulty.value = null
  resetSelection()
  phase.value = 'practicing'
}
onMounted(() => {
  if (pendingPreset.recognize) {
    const p = pendingPreset.recognize
    pendingPreset.recognize = null
    if (p && p.token && Array.isArray(p.questions)) applyPreset(p)
    else start(p)
  }
})
</script>

<style scoped>
.practice-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.interval-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(90px, 1fr)); gap: 8px; }
.interval-grid .el-button { margin: 0; }
.action-row { margin-top: 12px; display: flex; gap: 8px; }
</style>
