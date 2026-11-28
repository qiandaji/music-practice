<template>
  <div class="pk-root">
    <div class="keyboard-wrap">
      <div class="piano" :style="{ width: pianoWidth + 'px', height: '172px' }">
        <button
          v-for="k in whiteKeys"
          :key="'w' + k.midi"
          type="button"
          class="pk-key pk-white"
          :class="stateClass(k.midi)"
          :style="{ left: k.left + 'px', width: WHITE_W + 'px' }"
          :title="k.name"
          @pointerdown.prevent="onPointer(k.midi)"
        ></button>
        <button
          v-for="k in blackKeys"
          :key="'b' + k.midi"
          type="button"
          class="pk-key pk-black"
          :class="stateClass(k.midi)"
          :style="{ left: k.left + 'px', width: BLACK_W + 'px' }"
          :title="k.name"
          @pointerdown.prevent="onPointer(k.midi)"
        ></button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { MIN_MIDI, MAX_MIDI, isBlackKey, midiToPitchName } from '../music.js'
import { playNote } from '../audio.js'

const props = defineProps({
  keyStates: { type: Object, default: () => ({}) },
  interactive: { type: Boolean, default: true },
  sound: { type: Boolean, default: true },
})
const emit = defineEmits(['note'])

// 固定键宽，对齐 interval-chord-web「键盘模式」：白键 40px、黑键 24px。
// 15 个白键总宽 604px，移动端容器窄时 .keyboard-wrap 横向滚动、键不缩小。
const WHITE_W = 40
const BLACK_W = 24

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
  if (props.sound) playNote(midi)
  if (props.interactive) emit('note', midi)
}
function onPointer(midi) {
  emitNote(midi)
}
</script>

<style scoped>
.pk-root { width: 100%; }
.keyboard-wrap { padding: 8px 0; }
.piano { position: relative; margin: 0 auto; user-select: none; }
.pk-key {
  position: absolute;
  border: 1px solid #909399;
  border-radius: 0 0 4px 4px;
  cursor: pointer;
  padding: 0;
  font-size: 10px;
  color: #606266;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
.pk-white {
  height: 172px;
  background: #fff;
  top: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 4px;
}
.pk-black {
  height: 108px;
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
</style>
