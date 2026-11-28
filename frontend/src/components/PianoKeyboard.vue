<template>
  <div class="pk-root">
    <div class="pk-toolbar">
      <el-button size="small" @click="shiftBase(1)" :disabled="base >= 60">↑ 八度上移</el-button>
      <el-button size="small" @click="shiftBase(-1)" :disabled="base <= 36">↓ 八度下移</el-button>
      <span class="pk-window">电脑键盘窗口：{{ windowLabelText }}</span>
      <el-popover placement="bottom" width="480" trigger="click">
        <template #reference>
          <el-button size="small" text type="primary">键盘映射说明</el-button>
        </template>
        <div class="pk-legend">
          <p>白键行：A S D F G H J K L ; ' Z X C V</p>
          <p>对应音：C D E F G A B C D E F G A B C（从窗口最低 C 起）</p>
          <p>黑键行：W E R T Y U I O P [</p>
          <p>对应音：C# D# F# G# A# C# D# F# G# A#</p>
          <p>快捷键：↑ / ↓ 八度移位窗口；默认窗口 C4–C6。</p>
        </div>
      </el-popover>
    </div>
    <div class="keyboard-wrap">
      <div class="piano" :style="{ width: pianoWidth + 'px', height: '150px' }">
        <button
          v-for="k in whiteKeys"
          :key="'w' + k.midi"
          type="button"
          class="pk-key pk-white"
          :class="stateClass(k.midi)"
          :style="{ left: k.left + 'px' }"
          :title="k.name"
          @pointerdown.prevent="onPointer(k.midi)"
        >{{ k.name }}</button>
        <button
          v-for="k in blackKeys"
          :key="'b' + k.midi"
          type="button"
          class="pk-key pk-black"
          :class="stateClass(k.midi)"
          :style="{ left: k.left + 'px' }"
          :title="k.name"
          @pointerdown.prevent="onPointer(k.midi)"
        >{{ k.name }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  MIN_MIDI, MAX_MIDI, KB_BASE_DEFAULT, KB_SHIFTS, KB_WINDOW_SIZE,
  isBlackKey, midiToPitchName, keyboardNoteForKey, windowLabel,
} from '../music.js'
import { playNote } from '../audio.js'

const props = defineProps({
  keyStates: { type: Object, default: () => ({}) },
  interactive: { type: Boolean, default: true },
})
const emit = defineEmits(['note'])

const WHITE_W = 30
const WHITE_H = 140
const BLACK_W = 18
const BLACK_H = 88

const base = ref(KB_BASE_DEFAULT)

const allKeys = computed(() => {
  const list = []
  for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
    list.push({ midi, name: midiToPitchName(midi), black: isBlackKey(midi) })
  }
  return list
})
const whiteKeys = computed(() => {
  let idx = 0
  return allKeys.value.filter((k) => !k.black).map((k) => ({ ...k, left: idx++ * WHITE_W }))
})
const blackKeys = computed(() => {
  return allKeys.value.filter((k) => k.black).map((k) => {
    const whitesBefore = allKeys.value.filter((x) => !x.black && x.midi < k.midi).length
    return { ...k, left: whitesBefore * WHITE_W - BLACK_W / 2 }
  })
})
const pianoWidth = computed(() => whiteKeys.value.length * WHITE_W + 4)

function stateClass(midi) {
  const s = props.keyStates[midi]
  if (s === 'selected') return 'pk-selected'
  if (s === 'correct') return 'pk-correct'
  if (s === 'wrong') return 'pk-wrong'
  return ''
}
function emitNote(midi) {
  if (midi < MIN_MIDI || midi > MAX_MIDI) return
  playNote(midi)
  if (props.interactive) emit('note', midi)
}
function onPointer(midi) {
  emitNote(midi)
}
function shiftBase(dir) {
  const next = base.value + 12 * dir
  if (KB_SHIFTS.includes((next - 60) / 12) && next + KB_WINDOW_SIZE - 1 <= MAX_MIDI) {
    base.value = next
  }
}
const windowLabelText = computed(() => windowLabel(base.value))

function onKeydown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    shiftBase(1)
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    shiftBase(-1)
    return
  }
  if (e.repeat) return
  const midi = keyboardNoteForKey(e.key.toLowerCase(), base.value)
  if (midi != null && midi >= MIN_MIDI && midi <= MAX_MIDI) {
    e.preventDefault()
    emitNote(midi)
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

defineExpose({ base, windowLabel: windowLabelText })
</script>

<style scoped>
.pk-root { width: 100%; }
.pk-toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
.pk-window { color: #606266; font-size: 13px; }
.piano { position: relative; user-select: none; }
.pk-key {
  position: absolute;
  border: 1px solid #909399;
  border-radius: 0 0 4px 4px;
  cursor: pointer;
  padding: 0;
  font-size: 10px;
  color: #606266;
}
.pk-white {
  width: 30px;
  height: 140px;
  background: #fff;
  top: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 4px;
}
.pk-black {
  width: 18px;
  height: 88px;
  background: #1f2329;
  color: #f0f2f5;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 4px;
  border: 1px solid #1f2329;
}
.pk-key:hover { filter: brightness(0.94); }
.pk-selected { background: #79bbff !important; border-color: #409eff !important; }
.pk-correct { background: #67c23a !important; border-color: #529b2e !important; }
.pk-wrong { background: #f56c6c !important; border-color: #d9534f !important; }
.pk-legend p { margin: 4px 0; font-size: 12px; color: #606266; }
</style>
