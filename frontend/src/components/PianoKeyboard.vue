<template>
  <div class="pk-root">
    <div class="pk-toolbar">
      <span class="pk-window">电脑键盘窗口：C4–C6</span>
      <el-popover placement="bottom" width="480" trigger="click">
        <template #reference>
          <el-button size="small" text type="primary">键盘映射说明</el-button>
        </template>
        <div class="pk-legend">
          <p>白键行：A S D F G H J K L ; ' Z X C V</p>
          <p>对应音：C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5 A5 B5 C6</p>
          <p>黑键行：W E R T Y U I O P [</p>
          <p>对应音：C#4 D#4 F#4 G#4 A#4 C#5 D#5 F#5 G#5 A#5</p>
          <p>窗口固定为 C4–C6，无八度移位快捷键。</p>
        </div>
      </el-popover>
    </div>
    <div ref="wrapRef" class="keyboard-wrap">
      <div class="piano" :style="{ width: pianoWidth + 'px', height: '150px' }">
        <button
          v-for="k in whiteKeys"
          :key="'w' + k.midi"
          type="button"
          class="pk-key pk-white"
          :class="stateClass(k.midi)"
          :style="{ left: k.left + 'px', width: whiteW + 'px' }"
          :title="k.name"
          @pointerdown.prevent="onPointer(k.midi)"
        >{{ k.name }}</button>
        <button
          v-for="k in blackKeys"
          :key="'b' + k.midi"
          type="button"
          class="pk-key pk-black"
          :class="stateClass(k.midi)"
          :style="{ left: k.left + 'px', width: blackW + 'px' }"
          :title="k.name"
          @pointerdown.prevent="onPointer(k.midi)"
        ></button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  MIN_MIDI, MAX_MIDI, isBlackKey, midiToPitchName, keyboardNoteForKey,
} from '../music.js'
import { playNote } from '../audio.js'

const props = defineProps({
  keyStates: { type: Object, default: () => ({}) },
  interactive: { type: Boolean, default: true },
})
const emit = defineEmits(['note'])

const MAX_WHITE_W = 30
const WHITE_COUNT = 15

// 白键宽随容器伸缩：15 个白键在 375px 视口下一屏放得下，桌面端上限 30px。
// wrapRef 由 ResizeObserver 测量容器宽度，whiteW = min(30, (容器宽 - 4) / 15)。
const wrapRef = ref(null)
const wrapWidth = ref(0)
let ro = null

const whiteW = computed(() => {
  if (!wrapWidth.value) return MAX_WHITE_W
  return Math.max(16, Math.min(MAX_WHITE_W, Math.floor((wrapWidth.value - 4) / WHITE_COUNT)))
})
const blackW = computed(() => Math.max(10, Math.round(whiteW.value * 0.6)))

const allKeys = computed(() => {
  const list = []
  for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
    list.push({ midi, name: midiToPitchName(midi), black: isBlackKey(midi) })
  }
  return list
})
const whiteKeys = computed(() => {
  let idx = 0
  return allKeys.value.filter((k) => !k.black).map((k) => ({ ...k, left: idx++ * whiteW.value }))
})
const blackKeys = computed(() => {
  return allKeys.value.filter((k) => k.black).map((k) => {
    const whitesBefore = allKeys.value.filter((x) => !x.black && x.midi < k.midi).length
    return { ...k, left: whitesBefore * whiteW.value - blackW.value / 2 }
  })
})
const pianoWidth = computed(() => whiteKeys.value.length * whiteW.value + 4)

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

function onKeydown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.repeat) return
  const midi = keyboardNoteForKey(e.key.toLowerCase())
  if (midi != null && midi >= MIN_MIDI && midi <= MAX_MIDI) {
    e.preventDefault()
    emitNote(midi)
  }
}

onMounted(() => {
  ro = new ResizeObserver((entries) => {
    const w = entries[0] && entries[0].contentRect.width ? entries[0].contentRect.width : 0
    wrapWidth.value = w
  })
  if (wrapRef.value) ro.observe(wrapRef.value)
  window.addEventListener('keydown', onKeydown)
})
onUnmounted(() => {
  if (ro) ro.disconnect()
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped>
.pk-root { width: 100%; }
.pk-toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
.pk-window { color: #606266; font-size: 13px; }
.keyboard-wrap { padding: 8px 0; }
.piano { position: relative; user-select: none; }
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
  height: 140px;
  background: #fff;
  top: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 4px;
}
.pk-black {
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
