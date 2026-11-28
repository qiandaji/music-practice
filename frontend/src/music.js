// 音高编码与计算机键盘映射
// pitch = { step:'C'|'D'|'E'|'F'|'G'|'A'|'B', alter:-2..2, octave:number }，C4=中央C
// 音域 C4(MIDI 60) ~ C6(MIDI 84)
//
// 电脑键盘映射方案（固定窗口 C4–C6，无八度移位）：
//   白键行（15 个白键，从 C4 起）：
//     A S D F G H J K L ; ' Z X C V
//     C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5 A5 B5 C6
//   黑键行（10 个黑键）：
//     W E R T Y U I O P [
//     C#4 D#4 F#4 G#4 A#4 C#5 D#5 F#5 G#5 A#5
export const MIN_MIDI = 60 // C4
export const MAX_MIDI = 84 // C6
export const KB_BASE_DEFAULT = 60 // C4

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
export const KB_WHITE = [
  { key: 'a', offset: 0 }, { key: 's', offset: 2 }, { key: 'd', offset: 4 },
  { key: 'f', offset: 5 }, { key: 'g', offset: 7 }, { key: 'h', offset: 9 },
  { key: 'j', offset: 11 }, { key: 'k', offset: 12 }, { key: 'l', offset: 14 },
  { key: ';', offset: 16 }, { key: "'", offset: 17 }, { key: 'z', offset: 19 },
  { key: 'x', offset: 21 }, { key: 'c', offset: 23 }, { key: 'v', offset: 24 },
]
export const KB_BLACK = [
  { key: 'w', offset: 1 }, { key: 'e', offset: 3 }, { key: 'r', offset: 6 },
  { key: 't', offset: 8 }, { key: 'y', offset: 10 }, { key: 'u', offset: 13 },
  { key: 'i', offset: 15 }, { key: 'o', offset: 18 }, { key: 'p', offset: 20 },
  { key: '[', offset: 22 },
]
export function keyboardNoteForKey(key, base = KB_BASE_DEFAULT) {
  const w = KB_WHITE.find((k) => k.key === key)
  if (w) return base + w.offset
  const b = KB_BLACK.find((k) => k.key === key)
  if (b) return base + b.offset
  return null
}
