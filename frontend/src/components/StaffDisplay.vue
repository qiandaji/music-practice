<template>
  <div class="staff-display">
    <div v-if="mode === 'single'" ref="singleRef" class="staff-box"></div>
    <div v-else ref="melodyRef" class="staff-box melody-box"></div>
  </div>
</template>

<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import {
  Renderer, Stave, StaveNote, Accidental, Formatter, StaveConnector,
} from 'vexflow'
import { pitchToMidi, pitchToVexKey, vexAccidental } from '../music.js'

const props = defineProps({
  mode: { type: String, required: true }, // 'single' | 'melody'
  clef: { type: String, default: 'treble' },
  pitch: { type: Object, default: null },
  notes: { type: Array, default: null },
  highlight: { type: Boolean, default: false },
  melody: { type: Object, default: null },
  currentIndex: { type: Number, default: -1 },
})

const singleRef = ref(null)
const melodyRef = ref(null)
const HIGHLIGHT = { fillStyle: '#e6a23c', strokeStyle: '#e6a23c' }

function clearEl(el) {
  if (el) el.innerHTML = ''
}
function durBeats(d) {
  if (d === 'q') return 1
  if (d === 'h') return 2
  if (d === '8') return 0.5
  return 1
}
function restNote(clef, duration) {
  const key = clef === 'treble' ? 'b/4' : 'd/3'
  return new StaveNote({ type: 'r', keys: [key], duration, clef })
}
function makeNote(record, clef) {
  const n = new StaveNote({
    clef,
    keys: [pitchToVexKey(record.pitch, false)],
    duration: record.duration,
  })
  n.flatIdx = record.flatIdx
  return n
}
function near(a, b) {
  return Math.abs(a - b) < 1e-6
}
function buildTickables(notes, clef) {
  if (!notes.length) return [restNote(clef, 'w')]
  const sorted = [...notes].sort((a, b) => a.beat - b.beat)
  const out = []
  let beat = 0
  for (const n of sorted) {
    while (beat < n.beat - 1e-6) {
      const gap = n.beat - beat
      if (gap >= 1 - 1e-6 || near(gap, 1)) {
        out.push(restNote(clef, 'q'))
        beat += 1
      } else {
        out.push(restNote(clef, '8'))
        beat += 0.5
      }
    }
    out.push(makeNote(n, clef))
    beat += durBeats(n.duration)
  }
  while (beat < 4 - 1e-6) {
    const gap = 4 - beat
    if (gap >= 1 - 1e-6 || near(gap, 1)) {
      out.push(restNote(clef, 'q'))
      beat += 1
    } else {
      out.push(restNote(clef, '8'))
      beat += 0.5
    }
  }
  return out
}
function drawStaveNotes(ctx, stave, notes, clef) {
  const tickables = buildTickables(notes, clef)
  for (const t of tickables) {
    if (Number.isInteger(t.flatIdx) && t.flatIdx === props.currentIndex) {
      t.setStyle(HIGHLIGHT)
    }
  }
  Formatter.FormatAndDraw(ctx, stave, tickables, { autoBeam: true })
}
function drawChordStave(ctx, stave, clef, pitches) {
  const note = new StaveNote({
    clef,
    keys: pitches.map((p) => pitchToVexKey(p, true)),
    duration: 'q',
  })
  pitches.forEach((p, i) => {
    const acc = vexAccidental(p)
    if (acc) note.addModifier(new Accidental(acc), i)
  })
  if (props.highlight) note.setStyle(HIGHLIGHT)
  Formatter.FormatAndDraw(ctx, stave, [note])
}
function renderSingle() {
  const el = singleRef.value
  clearEl(el)
  if (!el) return
  const renderer = new Renderer(el, Renderer.Backends.SVG)
  const ctx = renderer.getContext()
  const isChord = !!(props.notes && props.notes.length)
  if (isChord) {
    // 和弦题：音跨两侧（既有 midi>=60 又有 midi<60）渲染大谱表，否则单谱表
    const treble = props.notes.filter((p) => pitchToMidi(p) >= 60)
    const bass = props.notes.filter((p) => pitchToMidi(p) < 60)
    if (treble.length && bass.length) {
      renderer.resize(280, 250)
      const stTop = new Stave(10, 30, 260).addClef('treble')
      const stBot = new Stave(10, 130, 260).addClef('bass')
      stTop.setContext(ctx).draw()
      stBot.setContext(ctx).draw()
      new StaveConnector(stTop, stBot).setType(StaveConnector.type.BRACE).setContext(ctx).draw()
      drawChordStave(ctx, stTop, 'treble', treble)
      drawChordStave(ctx, stBot, 'bass', bass)
      return
    }
    renderer.resize(280, 150)
    const clef = treble.length ? 'treble' : 'bass'
    const pitches = treble.length ? treble : bass
    const stave = new Stave(10, 40, 260)
    stave.addClef(clef)
    stave.setContext(ctx).draw()
    drawChordStave(ctx, stave, clef, pitches)
    return
  }
  if (!props.pitch) return
  // 单音题：按题面 clef 渲染单谱表
  renderer.resize(280, 150)
  const stave = new Stave(10, 40, 260)
  stave.addClef(props.clef)
  stave.setContext(ctx).draw()
  const note = new StaveNote({
    clef: props.clef,
    keys: [pitchToVexKey(props.pitch, true)],
    duration: 'q',
  })
  const acc = vexAccidental(props.pitch)
  if (acc) note.addModifier(new Accidental(acc), 0)
  if (props.highlight) note.setStyle(HIGHLIGHT)
  Formatter.FormatAndDraw(ctx, stave, [note])
}
function buildMeasures(melody) {
  const measures = [...melody.measures].sort((a, b) => a.number - b.number)
  let flatIdx = 0
  return measures.map((m) => {
    const notes = [...m.notes].sort((a, b) => a.beat - b.beat)
      .map((n) => ({ ...n, flatIdx: flatIdx++ }))
    return { ...m, notes }
  })
}
function renderMelody() {
  const el = melodyRef.value
  clearEl(el)
  if (!el || !props.melody) return
  const melody = props.melody
  const measures = buildMeasures(melody)
  const perRow = 4
  const rows = Math.ceil(measures.length / perRow)
  const mw = 220
  const rh = 200
  const padX = 40
  const padY = 30
  const renderer = new Renderer(el, Renderer.Backends.SVG)
  renderer.resize(padX * 2 + perRow * mw, padY * 2 + rows * rh)
  const ctx = renderer.getContext()
  const keySig = melody.keySignature || 'C'
  const timeSig = melody.timeSignature || '4/4'
  measures.forEach((m, i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    const x = padX + col * mw
    const yTop = padY + row * rh
    const yBot = yTop + 90
    const w = mw - 20
    const stTop = new Stave(x, yTop, w).addClef('treble')
    const stBot = new Stave(x, yBot, w).addClef('bass')
    if (col === 0) {
      stTop.addKeySignature(keySig)
      stBot.addKeySignature(keySig)
    }
    if (row === 0 && col === 0) {
      stTop.addTimeSignature(timeSig)
      stBot.addTimeSignature(timeSig)
    }
    stTop.setContext(ctx).draw()
    stBot.setContext(ctx).draw()
    if (col === 0) {
      new StaveConnector(stTop, stBot).setType(StaveConnector.type.BRACE).setContext(ctx).draw()
    }
    const trebleNotes = m.notes.filter((n) => pitchToMidi(n.pitch) >= 60)
    const bassNotes = m.notes.filter((n) => pitchToMidi(n.pitch) < 60)
    drawStaveNotes(ctx, stTop, trebleNotes, 'treble')
    drawStaveNotes(ctx, stBot, bassNotes, 'bass')
  })
}

onMounted(() => {
  nextTick(() => {
    if (props.mode === 'single') renderSingle()
    else renderMelody()
  })
})
watch(
  () => [props.mode, props.clef, props.pitch, props.notes, props.highlight, props.melody, props.currentIndex],
  () => nextTick(() => {
    if (props.mode === 'single') renderSingle()
    else renderMelody()
  }),
  { deep: true },
)
</script>

<style scoped>
.staff-box { overflow-x: auto; }
.melody-box { min-height: 120px; }
</style>
