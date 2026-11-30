<template>
  <div class="page">
    <el-card>
      <div class="wb-head">
        <b>错题集</b>
        <div class="wb-tools">
          <el-radio-group v-model="modeFilter" @change="loadItems">
            <el-radio-button value="">全部</el-radio-button>
            <el-radio-button v-for="m in MODES" :key="m.value" :value="m.value">{{ m.label }}</el-radio-button>
          </el-radio-group>
          <el-button type="primary" :disabled="!canRedo" @click="redoSelected">重练所选</el-button>
        </div>
      </div>
      <el-table ref="tableRef" :data="items" border @selection-change="onSelectionChange">
        <el-table-column type="selection" width="50" />
        <el-table-column label="模式" width="120">
          <template #default="{ row }">
            <el-tag>{{ modeName(row.mode) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="题目内容" min-width="280">
          <template #default="{ row }">
            <StaffDisplay
              v-if="row.mode === 'staff' || row.mode === 'recognize'"
              mode="single"
              :pitch="row.mode === 'staff' && row.prompt && row.prompt.type === 'note' ? row.prompt.pitch : null"
              :notes="row.mode === 'staff' ? (row.prompt && row.prompt.type === 'chord' ? row.prompt.notes : null) : (row.prompt && row.prompt.notes ? row.prompt.notes : null)"
              :clef="row.mode === 'staff' ? staffClef(row.prompt) : (row.prompt && row.prompt.clef) || 'treble'"
            />
            <span v-else class="question-text">{{ questionText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="我的答案" min-width="170">
          <template #default="{ row }">
            <span>{{ myAnswerText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="正确答案" min-width="200">
          <template #default="{ row }">
            <span>{{ rightAnswerText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="记录时间" min-width="160">
          <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
        </el-table-column>
        <template #empty>
          <el-empty description="暂无错题记录" />
        </template>
      </el-table>
    </el-card>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { api } from '../api.js'
import { state, go } from '../store.js'
import { pitchToMidi, pitchName, pitchClassLabel, chordIntervalText } from '../music.js'
import StaffDisplay from '../components/StaffDisplay.vue'

const MODES = [
  { value: 'staff', label: '五线谱' },
  { value: 'chord', label: '功能谱' },
  { value: 'scale', label: '音阶' },
  { value: 'interval', label: '音程' },
  { value: 'recognize', label: '音程与和弦' },
]
const MODE_NAMES = Object.fromEntries(MODES.map((m) => [m.value, m.label]))

const items = ref([])
const loading = ref(false)
const modeFilter = ref('')
const selectedRows = ref([])
const tableRef = ref(null)

const canRedo = computed(() => {
  if (!selectedRows.value.length) return false
  const first = selectedRows.value[0].mode
  return selectedRows.value.every((r) => r.mode === first)
})

function modeName(mode) {
  return MODE_NAMES[mode] || mode
}

function asObj(v) {
  if (v && typeof v === 'string') {
    try { return JSON.parse(v) } catch { return null }
  }
  return v || null
}

function staffClef(prompt) {
  const p = asObj(prompt)
  if (p && p.clef) return p.clef
  const notes = p && p.notes && p.notes.length ? p.notes : (p && p.pitch ? [p.pitch] : [])
  if (!notes.length) return 'treble'
  const min = Math.min(...notes.map((n) => pitchToMidi(n)))
  return min < 60 ? 'bass' : 'treble'
}

function questionText(row) {
  const p = asObj(row.prompt)
  if (!p) return ''
  if (row.mode === 'chord') return (p.symbol || '') + (p.nameZh ? ' ' + p.nameZh : '')
  if (row.mode === 'scale') return p.name || ''
  if (row.mode === 'interval') return (p.rootName || '') + ' ' + (p.direction === 'up' ? '上方' : '下方') + (p.intervalName || '')
  return ''
}

function noteListText(notes, withOctave) {
  if (!Array.isArray(notes)) return ''
  const label = withOctave ? pitchName : pitchClassLabel
  return notes
    .map((n) => (n && n.step != null ? label(n) : ''))
    .filter(Boolean)
    .join(' · ')
}

function myAnswerText(row) {
  const wrong = asObj(row.wrongNotes)
  if (!wrong) return ''
  if (row.mode === 'recognize') {
    if (typeof wrong === 'object') return wrong.intervalName || wrong.symbol || ''
    return String(wrong)
  }
  return noteListText(wrong, row.mode === 'staff')
}

function rightAnswerText(row) {
  const a = asObj(row.answer)
  if (!a) return ''
  if (row.mode === 'recognize') {
    if (a.kind === 'interval') return a.intervalName || ''
    return a.symbol ? a.symbol + (a.nameZh ? ' ' + a.nameZh : '') : (a.intervalName || '')
  }
  if (row.mode === 'chord') {
    const pcs = a.pitchClasses || []
    const base = pcs.map((p) => pitchClassLabel(p)).join(' · ')
    const desc = chordIntervalText(pcs)
    return base + (desc ? '（' + desc + '）' : '')
  }
  return noteListText(a.notes || a.pitchClasses || [], row.mode === 'staff')
}

function fmtTime(ms) {
  if (ms == null) return '—'
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
}

async function loadItems() {
  loading.value = true
  try {
    const data = await api.getWrongAnswers(modeFilter.value || undefined)
    items.value = data.items || []
    if (tableRef.value) tableRef.value.clearSelection()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}

function onSelectionChange(rows) {
  selectedRows.value = rows
}

async function redoSelected() {
  if (!canRedo.value) return
  const rows = selectedRows.value
  const mode = rows[0].mode
  loading.value = true
  try {
    const data = await api.redoExercise(rows.map((r) => r.id))
    go(mode, { token: data.token, questions: data.questions })
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (!state.user) {
    go('login')
    return
  }
  loadItems()
})
</script>

<style scoped>
.wb-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 8px; }
.wb-tools { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.question-text { font-size: 15px; font-weight: 600; }
</style>
