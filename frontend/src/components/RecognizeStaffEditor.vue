<template>
  <div class="rec-editor">
    <div class="rec-staff-wrap">
      <div ref="vfRef" class="rec-staff"></div>
      <svg ref="svgRef" class="rec-overlay" viewBox="0 0 360 150" width="360" height="150" @click="onClick"></svg>
    </div>
    <div class="rec-tools">
      <div class="rec-toolbar">
        <el-radio-group v-model="clef" size="small">
          <el-radio value="treble">高音谱号</el-radio>
          <el-radio value="bass">低音谱号</el-radio>
        </el-radio-group>
        <el-button size="small" :disabled="!notes.length" @click="clearAll">一键清空</el-button>
      </div>
      <div class="rec-chips">
        <span v-if="!notes.length" class="hint">点击谱面添加音符</span>
        <span v-for="(n, i) in notes" :key="i" class="rec-chip">
          {{ pitchClassLabel(n) }}
          <el-button size="small" text @click="cycleAlter(i)">♯/♭/♮</el-button>
          <el-button size="small" text type="danger" @click="removeNote(i)">删除</el-button>
        </span>
      </div>
      <p class="hint">点击谱面空白处添加音符（{{ clef === 'treble' ? '高音谱号音域 C4–C6' : '低音谱号音域 E2–C4' }}，纵向吸附最近半音、横向可错开堆叠）；点击已添加音符可删除。预览：{{ previewText }}</p>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Renderer, Stave } from 'vexflow'
import { pitchClassLabel, pitchName, pitchToMidi, recognizePreviewText } from '../music.js'

// 在线五线谱编辑器：单谱表（高音 C4–C6 / 低音 E2–C4）、2–4 音
const props = defineProps({
  notes: { type: Array, default: () => [] },
  previewMode: { type: String, default: 'recognize' },
})
const emit = defineEmits(['update:notes'])

const vfRef = ref(null)
const svgRef = ref(null)
const stave = ref(null)
const clef = ref('treble')
const VIEW_W = 360
const VIEW_H = 150
const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
const ALTER_CYCLE = [0, 1, -1] // 还原 → 升 → 降
const CLEFS = {
  treble: { startIdx: 3, startOctave: 5, minLine: -2, maxLine: 5, minMidi: 60, maxMidi: 84 },
  bass: { startIdx: 5, startOctave: 3, minLine: -1, maxLine: 5, minMidi: 40, maxMidi: 60 },
}

const previewText = computed(() => {
  if (props.previewMode === 'staff') {
    if (!props.notes.length) return '点击谱面添加音符'
    return props.notes.map(pitchName).join(' · ')
  }
  return recognizePreviewText(props.notes)
})

// line 0 = 谱表第五线（高音 F5 / 低音 A3）；+0.5 = 向下一个自然音级
function lineToNaturalPitch(l, clefName) {
  const spec = CLEFS[clefName]
  const steps = Math.round(l * 2)
  let idx = spec.startIdx
  let octave = spec.startOctave
  let s = steps
  while (s > 0) {
    idx = (idx + 6) % 7
    if (idx === 6) octave -= 1
    s -= 1
  }
  while (s < 0) {
    idx = (idx + 1) % 7
    if (idx === 0) octave += 1
    s += 1
  }
  return { step: STEPS[idx], alter: 0, octave }
}
function naturalLineOf(p, clefName) {
  const spec = CLEFS[clefName]
  for (let l = spec.minLine; l <= spec.maxLine + 0.0001; l += 0.5) {
    const n = lineToNaturalPitch(Math.round(l * 2) / 2, clefName)
    if (n.step === p.step && n.octave === p.octave) return Math.round(l * 2) / 2
  }
  return 0
}
function snapLine(y) {
  const spacing = stave.value.getSpacingBetweenLines()
  const y0 = stave.value.getYForLine(0)
  const raw = (y - y0) / (spacing / 2)
  const l = Math.round(raw) / 2
  const spec = CLEFS[clef.value]
  return Math.min(spec.maxLine, Math.max(spec.minLine, l))
}
function ledgerLines(l) {
  const out = []
  if (l < 0) {
    for (let k = -1; k >= Math.floor(l); k--) out.push(k)
  } else if (l > 4) {
    for (let k = 5; k <= Math.ceil(l); k++) out.push(k)
  }
  return out
}
function accGlyph(alter) {
  if (alter === 1) return '♯'
  if (alter === -1) return '♭'
  if (alter === 2) return '𝄪'
  if (alter === -2) return '𝄫'
  return ''
}
function notePositions() {
  if (!stave.value) return []
  return props.notes.map((n, i) => ({
    index: i,
    x: n._x != null ? n._x : 50 + i * 20,
    y: stave.value.getYForLine(naturalLineOf(n, clef.value)),
    line: naturalLineOf(n, clef.value),
  }))
}
function renderNotes() {
  const svg = svgRef.value
  if (!svg || !stave.value) return
  let html = ''
  for (const pos of notePositions()) {
    const n = props.notes[pos.index]
    for (const k of ledgerLines(pos.line)) {
      const ly = stave.value.getYForLine(k)
      html += '<line x1="' + (pos.x - 13) + '" y1="' + ly + '" x2="' + (pos.x + 13) + '" y2="' + ly + '" class="ledger" />'
    }
    const glyph = accGlyph(n.alter)
    if (glyph) {
      html += '<text x="' + (pos.x - 15) + '" y="' + (pos.y + 4) + '" class="acc">' + glyph + '</text>'
    }
    html += '<ellipse cx="' + pos.x + '" cy="' + pos.y + '" rx="8" ry="5.4" class="nh" />'
  }
  svg.innerHTML = html
}
function commit(next) {
  emit('update:notes', next)
}
function clearAll() {
  commit([])
}
function onClick(evt) {
  if (!stave.value) return
  const rect = svgRef.value.getBoundingClientRect()
  const x = ((evt.clientX - rect.left) / rect.width) * VIEW_W
  const y = ((evt.clientY - rect.top) / rect.height) * VIEW_H
  const hit = notePositions().find((p) => Math.abs(p.x - x) <= 14 && Math.abs(p.y - y) <= 12)
  if (hit) {
    removeNote(hit.index)
    return
  }
  if (props.notes.length >= 4) {
    ElMessage.warning('最多添加 4 个音符')
    return
  }
  const l = snapLine(y)
  const pitch = lineToNaturalPitch(l, clef.value)
  const spec = CLEFS[clef.value]
  if (pitchToMidi(pitch) < spec.minMidi || pitchToMidi(pitch) > spec.maxMidi) {
    ElMessage.warning(spec.minMidi === 60 ? '音域仅限 C4–C6' : '音域仅限 E2–C4')
    return
  }
  pitch._x = Math.min(300, Math.max(30, x))
  const next = [...props.notes, pitch].sort((a, b) => pitchToMidi(a) - pitchToMidi(b))
  commit(next)
}
function removeNote(i) {
  const next = props.notes.slice()
  next.splice(i, 1)
  commit(next)
}
function cycleAlter(i) {
  const cur = props.notes[i]
  const idx = ALTER_CYCLE.indexOf(cur.alter)
  const spec = CLEFS[clef.value]
  for (let step = 1; step <= 3; step++) {
    const alter = ALTER_CYCLE[(idx + step) % ALTER_CYCLE.length]
    const midi = pitchToMidi({ ...cur, alter })
    if (midi < spec.minMidi || midi > spec.maxMidi) continue
    const next = props.notes.slice()
    next[i] = { ...cur, alter }
    next.sort((a, b) => pitchToMidi(a) - pitchToMidi(b))
    commit(next)
    return
  }
  ElMessage.warning(spec.minMidi === 60 ? '该音变音后超出 C4–C6 音域' : '该音变音后超出 E2–C4 音域')
}
function drawStave() {
  const el = vfRef.value
  if (!el) return
  el.innerHTML = ''
  const renderer = new Renderer(el, Renderer.Backends.SVG)
  renderer.resize(VIEW_W, VIEW_H)
  const ctx = renderer.getContext()
  const st = new Stave(10, 40, 300)
  st.addClef(clef.value)
  st.setContext(ctx).draw()
  stave.value = st
  renderNotes()
}
onMounted(() => {
  nextTick(drawStave)
})
watch(() => props.notes, renderNotes, { deep: true })
watch(clef, () => nextTick(drawStave))
</script>

<style scoped>
.rec-editor { position: relative; }
.rec-staff-wrap { position: relative; width: 360px; height: 150px; }
.rec-staff { position: absolute; left: 0; top: 0; width: 360px; height: 150px; }
.rec-overlay { position: absolute; left: 0; top: 0; cursor: crosshair; }
.rec-tools { margin-top: 4px; }
.rec-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
.rec-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
.rec-chip { display: inline-flex; align-items: center; gap: 2px; border: 1px solid #dcdfe6; border-radius: 4px; padding: 2px 6px; }
:deep(.nh) { fill: #1a1a1a; }
:deep(.acc) { fill: #1a1a1a; font-size: 14px; text-anchor: middle; }
:deep(.ledger) { stroke: #1a1a1a; stroke-width: 1.2; }
</style>
