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


// ---------- §7 recognize：音程与和弦识别（本地推导与前端 UI 共用） ----------
const STEP_INDEX = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 }

// 24 音程表（名称/度数/半音数），顺序与契约 §7 一致
export const INTERVAL_TABLE = [
  { name: '小二度', degree: 2, semitones: 1 },
  { name: '大二度', degree: 2, semitones: 2 },
  { name: '小三度', degree: 3, semitones: 3 },
  { name: '大三度', degree: 3, semitones: 4 },
  { name: '纯四度', degree: 4, semitones: 5 },
  { name: '三全音', degree: 4, semitones: 6 },
  { name: '纯五度', degree: 5, semitones: 7 },
  { name: '小六度', degree: 6, semitones: 8 },
  { name: '大六度', degree: 6, semitones: 9 },
  { name: '小七度', degree: 7, semitones: 10 },
  { name: '大七度', degree: 7, semitones: 11 },
  { name: '纯八度', degree: 8, semitones: 12 },
  { name: '小九度', degree: 9, semitones: 13 },
  { name: '大九度', degree: 9, semitones: 14 },
  { name: '小十度', degree: 10, semitones: 15 },
  { name: '大十度', degree: 10, semitones: 16 },
  { name: '纯十一度', degree: 11, semitones: 17 },
  { name: '增十一度', degree: 11, semitones: 18 },
  { name: '纯十二度', degree: 12, semitones: 19 },
  { name: '小十三度', degree: 13, semitones: 20 },
  { name: '大十三度', degree: 13, semitones: 21 },
  { name: '小十四度', degree: 14, semitones: 22 },
  { name: '大十四度', degree: 14, semitones: 23 },
  { name: '纯十五度', degree: 15, semitones: 24 },
]
export const INTERVAL_NAMES = INTERVAL_TABLE.map((i) => i.name)
const DIFFICULTY_SEMITONES = {
  basic: [1, 2, 3, 4, 5, 7, 12],
  entry: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  advanced: Array.from({ length: 24 }, (_, i) => i + 1),
}
// 按难度过滤可作答的音程性质名（basic 7 / entry 12 / advanced 24；未知难度返回全部 24）
export function intervalNamesForDifficulty(difficulty) {
  const allowed = DIFFICULTY_SEMITONES[difficulty]
  if (!allowed) return INTERVAL_NAMES.slice()
  const set = new Set(allowed)
  return INTERVAL_TABLE.filter((i) => set.has(i.semitones)).map((i) => i.name)
}
// 和弦根音固定拼写（与后端 CHORD_ROOTS 一致）
export const CHORD_ROOTS = [
  { name: 'C', step: 'C', alter: 0 },
  { name: 'C#', step: 'C', alter: 1 },
  { name: 'D', step: 'D', alter: 0 },
  { name: 'Eb', step: 'E', alter: -1 },
  { name: 'E', step: 'E', alter: 0 },
  { name: 'F', step: 'F', alter: 0 },
  { name: 'F#', step: 'F', alter: 1 },
  { name: 'G', step: 'G', alter: 0 },
  { name: 'Ab', step: 'A', alter: -1 },
  { name: 'A', step: 'A', alter: 0 },
  { name: 'Bb', step: 'B', alter: -1 },
  { name: 'B', step: 'B', alter: 0 },
]
// 和弦品质：3 音 4 项、4 音 5 项（suffix/中文名/相对根音音级集合）
export const CHORD_QUALITIES = [
  { suffix: '', nameZh: '大三', pcs: [0, 4, 7] },
  { suffix: 'm', nameZh: '小三', pcs: [0, 3, 7] },
  { suffix: '°', nameZh: '减三', pcs: [0, 3, 6] },
  { suffix: '+', nameZh: '增三', pcs: [0, 4, 8] },
  { suffix: '7', nameZh: '属七', pcs: [0, 4, 7, 10] },
  { suffix: '△7', nameZh: '大七', pcs: [0, 4, 7, 11] },
  { suffix: 'm7', nameZh: '小七', pcs: [0, 3, 7, 10] },
  { suffix: 'ø7', nameZh: '半减七', pcs: [0, 3, 6, 10] },
  { suffix: '°7', nameZh: '减七', pcs: [0, 3, 6, 9] },
]
// 音程推导：半音数 + 字母距离（度数 mod 7）双条件查表，与后端 deriveRecognizeAnswer 一致
export function deriveIntervalName(low, high) {
  const semitones = pitchToMidi(high) - pitchToMidi(low)
  const letterDistance = ((STEP_INDEX[high.step] - STEP_INDEX[low.step]) % 7 + 7) % 7
  const baseDegree = letterDistance + 1
  const item = INTERVAL_TABLE.find(
    (i) => i.semitones === semitones && ((i.degree - 1) % 7) + 1 === baseDegree,
  )
  return item ? item.name : null
}
// 识别题推导：2 音→音程；3/4 音→按音级集合匹配品质，根音=最低音拼写；失败返回 null
export function deriveRecognizeAnswer(notes) {
  if (!notes || notes.length < 2) return null
  const sorted = [...notes].sort((a, b) => pitchToMidi(a) - pitchToMidi(b))
  if (sorted.length === 2) {
    const name = deriveIntervalName(sorted[0], sorted[1])
    return name ? { kind: 'interval', intervalName: name } : null
  }
  if (sorted.length === 3 || sorted.length === 4) {
    const root = sorted[0]
    const rootPc = pitchToPc(root)
    const offsets = sorted.map((p) => ((pitchToPc(p) - rootPc) % 12 + 12) % 12).sort((a, b) => a - b)
    const quality = CHORD_QUALITIES.find(
      (q) => q.pcs.length === sorted.length && q.pcs.every((v, i) => v === offsets[i]),
    )
    if (!quality) return null
    const rootName = CHORD_ROOTS.find((r) => ((STEP_SEMITONE[r.step] + r.alter) % 12 + 12) % 12 === rootPc)?.name
    if (!rootName) return null
    return { kind: 'chord', symbol: rootName + quality.suffix, nameZh: quality.nameZh }
  }
  return null
}
export function recognizeTypeFor(notes) {
  if (!notes) return null
  if (notes.length === 2) return 'interval'
  if (notes.length === 3) return 'triad'
  if (notes.length === 4) return 'seventh'
  return null
}
export function recognizePreviewText(notes) {
  if (!notes || notes.length < 2 || notes.length > 4) return '请添加 2–4 个音符'
  const ans = deriveRecognizeAnswer(notes)
  if (!ans) return '无法识别（请调整音高拼写或音数）'
  return ans.kind === 'interval' ? '音程：' + ans.intervalName : '和弦：' + ans.symbol
}
