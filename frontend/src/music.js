// 音高编码与音级工具
// pitch = { step:'C'|'D'|'E'|'F'|'G'|'A'|'B', alter:-2..2, octave:number }，C4=中央C
// 音域 C4(MIDI 60) ~ C6(MIDI 84)
export const MIN_MIDI = 60 // C4
export const MAX_MIDI = 84 // C6

const STEP_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

export function pitchToMidi(p) {
  return 12 * (p.octave + 1) + STEP_SEMITONE[p.step] + p.alter
}
// 音级号 0–11（等音合并：C#/Db 同号），用于和弦组成音集合比较
export function pitchToPc(p) {
  return ((STEP_SEMITONE[p.step] + p.alter) % 12 + 12) % 12
}
const CHORD_INTERVAL_NAMES = {
  '0,4,7': '根音、大三度、纯五度',
  '0,3,7': '根音、小三度、纯五度',
  '0,3,6': '根音、小三度、减五度',
  '0,4,8': '根音、大三度、增五度',
  '0,4,7,10': '根音、大三度、纯五度、小七度',
  '0,4,7,11': '根音、大三度、纯五度、大七度',
  '0,3,7,10': '根音、小三度、纯五度、小七度',
  '0,3,6,10': '根音、小三度、减五度、小七度',
  '0,3,6,9': '根音、小三度、减五度、减七度',
}
const INTERVAL_FALLBACK = ['根音', '小二度', '大二度', '小三度', '大三度', '纯四度', '减五度', '纯五度', '增五度', '减七度', '小七度', '大七度']
// 和弦音程构成描述：相对根音半音偏移排序后查表，未命中时逐半音兜底命名
export function chordIntervalText(pitchClasses) {
  const pcs = pitchClasses.map(pitchToPc)
  if (!pcs.length) return ''
  const root = pcs[0]
  const offsets = [...new Set(pcs.map((pc) => ((pc - root) % 12 + 12) % 12))].sort((a, b) => a - b)
  const key = offsets.join(',')
  if (CHORD_INTERVAL_NAMES[key]) return CHORD_INTERVAL_NAMES[key]
  return offsets.map((o) => INTERVAL_FALLBACK[o]).join('、')
}
// 固定拼写（与契约 §7 和弦音级拼写一致）：C, C#, D, Eb, E, F, F#, G, Ab, A, Bb, B
const PC_SPELLING = [
  { step: 'C', alter: 0 }, { step: 'C', alter: 1 }, { step: 'D', alter: 0 },
  { step: 'E', alter: -1 }, { step: 'E', alter: 0 }, { step: 'F', alter: 0 },
  { step: 'F', alter: 1 }, { step: 'G', alter: 0 }, { step: 'A', alter: -1 },
  { step: 'A', alter: 0 }, { step: 'B', alter: -1 }, { step: 'B', alter: 0 },
]
export function midiToPitch(midi) {
  const pc = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  return { ...PC_SPELLING[pc], octave }
}
export function midiToPitchName(midi, flat = false) {
  const pc = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  return (flat ? FLAT_NAMES : SHARP_NAMES)[pc] + octave
}
export function pitchName(p) {
  const suffix = p.alter === 1 ? '#' : p.alter === -1 ? 'b' : p.alter === 2 ? '##' : p.alter === -2 ? 'bb' : ''
  return p.step + suffix + p.octave
}
// 音名不带八度，如 {step:'F',alter:1} -> 'F#'
export function pitchClassLabel(p) {
  const suffix = p.alter === 1 ? '#' : p.alter === -1 ? 'b' : p.alter === 2 ? '##' : p.alter === -2 ? 'bb' : ''
  return p.step + suffix
}
export function pitchEquals(a, b) {
  return !!a && !!b && a.step === b.step && a.alter === b.alter && a.octave === b.octave
}
export function pitchClassKey(p) {
  return p.step + '|' + p.alter
}
export function isBlackKey(midi) {
  const pc = ((midi % 12) + 12) % 12
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10
}
// VexFlow 音名：c#/4 形式；withAlter=false 时只写自然音位置（旋律题依赖调号）
export function pitchToVexKey(p, withAlter = true) {
  let s = p.step.toLowerCase()
  if (withAlter) {
    if (p.alter === 1) s += '#'
    else if (p.alter === -1) s += 'b'
    else if (p.alter === 2) s += '##'
    else if (p.alter === -2) s += 'bb'
  }
  return s + '/' + p.octave
}
export function vexAccidental(p) {
  if (p.alter === 1) return '#'
  if (p.alter === -1) return 'b'
  if (p.alter === 2) return '##'
  if (p.alter === -2) return 'bb'
  return null
}

