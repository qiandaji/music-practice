const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const PC_TABLE = [
  { step: 'C', alter: 0 }, { step: 'C', alter: 1 }, { step: 'D', alter: 0 }, { step: 'E', alter: -1 },
  { step: 'E', alter: 0 }, { step: 'F', alter: 0 }, { step: 'F', alter: 1 }, { step: 'G', alter: 0 },
  { step: 'A', alter: -1 }, { step: 'A', alter: 0 }, { step: 'B', alter: -1 }, { step: 'B', alter: 0 },
];
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const SPELL_SHARP = [
  { step: 'C', alter: 0 }, { step: 'C', alter: 1 }, { step: 'D', alter: 0 }, { step: 'D', alter: 1 },
  { step: 'E', alter: 0 }, { step: 'F', alter: 0 }, { step: 'F', alter: 1 }, { step: 'G', alter: 0 },
  { step: 'G', alter: 1 }, { step: 'A', alter: 0 }, { step: 'A', alter: 1 }, { step: 'B', alter: 0 },
];
const SPELL_FLAT = [
  { step: 'C', alter: 0 }, { step: 'D', alter: -1 }, { step: 'D', alter: 0 }, { step: 'E', alter: -1 },
  { step: 'E', alter: 0 }, { step: 'F', alter: 0 }, { step: 'G', alter: -1 }, { step: 'G', alter: 0 },
  { step: 'A', alter: -1 }, { step: 'A', alter: 0 }, { step: 'B', alter: -1 }, { step: 'B', alter: 0 },
];

export const RANGE = { minMidi: 40, maxMidi: 84 };

export const CHORD_ROOTS = [
  { name: 'C', step: 'C', alter: 0 }, { name: 'C#', step: 'C', alter: 1 }, { name: 'D', step: 'D', alter: 0 },
  { name: 'Eb', step: 'E', alter: -1 }, { name: 'E', step: 'E', alter: 0 }, { name: 'F', step: 'F', alter: 0 },
  { name: 'F#', step: 'F', alter: 1 }, { name: 'G', step: 'G', alter: 0 }, { name: 'Ab', step: 'A', alter: -1 },
  { name: 'A', step: 'A', alter: 0 }, { name: 'Bb', step: 'B', alter: -1 }, { name: 'B', step: 'B', alter: 0 },
];

export const CHORD_QUALITIES = [
  { suffix: '', nameZh: '大三', pcs: [0, 4, 7], tones: [[1, 0], [3, 0], [5, 0]] },
  { suffix: 'm', nameZh: '小三', pcs: [0, 3, 7], tones: [[1, 0], [3, -1], [5, 0]] },
  { suffix: '°', nameZh: '减三', pcs: [0, 3, 6], tones: [[1, 0], [3, -1], [5, -1]] },
  { suffix: '+', nameZh: '增三', pcs: [0, 4, 8], tones: [[1, 0], [3, 0], [5, 1]] },
  { suffix: '7', nameZh: '属七', pcs: [0, 4, 7, 10], tones: [[1, 0], [3, 0], [5, 0], [7, -1]] },
  { suffix: '△7', nameZh: '大七', pcs: [0, 4, 7, 11], tones: [[1, 0], [3, 0], [5, 0], [7, 0]] },
  { suffix: 'm7', nameZh: '小七', pcs: [0, 3, 7, 10], tones: [[1, 0], [3, -1], [5, 0], [7, -1]] },
  { suffix: 'ø7', nameZh: '半减七', pcs: [0, 3, 6, 10], tones: [[1, 0], [3, -1], [5, -1], [7, -1]] },
  { suffix: '°7', nameZh: '减七', pcs: [0, 3, 6, 9], tones: [[1, 0], [3, -1], [5, -1], [7, -2]] },
];

export const SCALE_CATEGORIES = ['major', 'naturalMinor', 'harmonicMinor', 'melodicMinor', 'modes', 'wusheng', 'qisheng'];

export function mod12(n) {
  return ((n % 12) + 12) % 12;
}

export function isPitch(p) {
  return !!p && typeof p === 'object'
    && typeof p.step === 'string' && Number.isInteger(p.alter) && Number.isInteger(p.octave)
    && Object.hasOwn(LETTER_PC, p.step);
}

export function pitchToMidi(p) {
  return (p.octave + 1) * 12 + LETTER_PC[p.step] + p.alter;
}

export function midiToPitch(midi) {
  const pc = mod12(midi);
  return { ...PC_TABLE[pc], octave: Math.floor(midi / 12) - 1 };
}

export function pitchToPc(p) {
  return mod12(LETTER_PC[p.step] + p.alter);
}

export function chordTones(root, quality) {
  const rootIdx = LETTERS.indexOf(root.step);
  const out = [];
  for (const [deg, alt] of quality.tones) {
    const letter = LETTERS[(rootIdx + deg - 1) % 7];
    const naturalPc = mod12(LETTER_PC[root.step] + MAJOR_SCALE[deg - 1]);
    let diff = (naturalPc - LETTER_PC[letter] + 12) % 12;
    if (diff > 6) diff -= 12;
    const alter = root.alter + diff + alt;
    out.push({ step: letter, alter });
  }
  return out;
}

export function chordSymbolFor(root, quality) {
  return root.name + quality.suffix;
}

export function chordNameZh(root, quality) {
  return root.name + ' ' + quality.nameZh;
}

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
];

const INTERVAL_SEMITONE_SETS = {
  basic: new Set([1, 2, 3, 4, 5, 7, 12]),
  entry: new Set(Array.from({ length: 12 }, (_, i) => i + 1)),
  advanced: new Set(Array.from({ length: 24 }, (_, i) => i + 1)),
};

export function randomPitch(rng = Math.random) {
  const midi = RANGE.minMidi + Math.floor(rng() * (RANGE.maxMidi - RANGE.minMidi + 1));
  return midiToPitch(midi);
}

const STAFF_RANGES = {
  basic: { min: 59, max: 84 },
  entry: { min: 53, max: 89 },
};
const ADV_SINGLE_MIN = 40;
const ADV_SINGLE_MAX = 61;
const ADV_DOUBLE_MIN = 40;
const ADV_DOUBLE_MAX = 50;

const ADV_CHORDS_4 = [
  { pcs: [0, 4, 7, 10] },
  { pcs: [0, 4, 7, 11] },
  { pcs: [0, 3, 7, 10] },
  { pcs: [0, 3, 6, 10] },
  { pcs: [0, 3, 6, 9] },
];
const ADV_CHORDS_5 = [
  { pcs: [0, 4, 7, 10, 2] },
  { pcs: [0, 4, 7, 11, 2] },
  { pcs: [0, 3, 7, 10, 2] },
];
const ADV_CHORDS_6 = [
  { pcs: [0, 4, 7, 10, 2, 5] },
  { pcs: [0, 4, 7, 11, 2, 5] },
  { pcs: [0, 3, 7, 10, 2, 5] },
];
const ADV_CHORDS_7 = [
  { pcs: [0, 4, 7, 10, 2, 5, 9] },
  { pcs: [0, 4, 7, 11, 2, 5, 9] },
  { pcs: [0, 3, 7, 10, 2, 5, 9] },
];
const ADV_TABLES = { 4: ADV_CHORDS_4, 5: ADV_CHORDS_5, 6: ADV_CHORDS_6, 7: ADV_CHORDS_7 };
const ADV_DOUBLE_FALLBACK = {
  8: { li: 4, ui: 4, off: 4 },
  9: { li: 2, ui: 2, off: 6 },
  10: { li: 1, ui: 1, off: 6 },
};

function randomMidiForPc(min, max, pc, rng) {
  const candidates = [];
  for (let m = min; m <= max; m++) {
    if (mod12(m) === pc) candidates.push(m);
  }
  return candidates[Math.floor(rng() * candidates.length)];
}

function randomPitchInRange(min, max, rng) {
  const pc = Math.floor(rng() * 12);
  const candidates = [];
  for (let m = min; m <= max; m++) {
    if (mod12(m) === pc) candidates.push(m);
  }
  const midi = candidates[Math.floor(rng() * candidates.length)];
  return { pitch: midiToPitch(midi), midi };
}

function advancedSingleChord(n, rng) {
  const table = ADV_TABLES[n][Math.floor(rng() * ADV_TABLES[n].length)];
  const rootPc = Math.floor(rng() * 12);
  const rootMidi = randomMidiForPc(ADV_SINGLE_MIN, ADV_SINGLE_MAX, rootPc, rng);
  const pcs = [...table.pcs].sort((a, b) => a - b);
  let midis = pcs.map(pc => rootMidi + pc);
  if (midis[midis.length - 1] > RANGE.maxMidi) {
    midis = midis.map(m => m - 12);
    if (midis[0] < RANGE.minMidi) midis = midis.map(m => m + 12);
  }
  return { midis, key: n + ':' + table.pcs.join(',') + ':' + rootMidi };
}

function advancedDoubleChord(n, rng) {
  const lowerTables = n === 8 ? ADV_CHORDS_4 : ADV_CHORDS_5;
  const upperTables = n === 8 || n === 9 ? ADV_CHORDS_4 : ADV_CHORDS_5;
  let li = 0;
  let ui = 0;
  let off = 4;
  for (let tries = 0; tries < 200; tries++) {
    li = Math.floor(rng() * lowerTables.length);
    ui = Math.floor(rng() * upperTables.length);
    off = 4 + Math.floor(rng() * 5);
    const set = new Set();
    for (const pc of lowerTables[li].pcs) set.add(mod12(pc));
    for (const pc of upperTables[ui].pcs) set.add(mod12(pc + off));
    if (set.size === n) break;
    if (tries === 199) {
      const fb = ADV_DOUBLE_FALLBACK[n];
      li = fb.li;
      ui = fb.ui;
      off = fb.off;
    }
  }
  const lowerRoot = ADV_DOUBLE_MIN + Math.floor(rng() * (ADV_DOUBLE_MAX - ADV_DOUBLE_MIN + 1));
  const upperRoot = lowerRoot + off;
  const midis = [];
  for (const pc of lowerTables[li].pcs) midis.push(lowerRoot + pc);
  for (const pc of upperTables[ui].pcs) midis.push(upperRoot + pc);
  midis.sort((a, b) => a - b);
  return { midis, key: n + ':' + midis.join(',') };
}

function entryChord(rng) {
  const root = CHORD_ROOTS[Math.floor(rng() * CHORD_ROOTS.length)];
  const quality = CHORD_QUALITIES[Math.floor(rng() * CHORD_QUALITIES.length)];
  const tones = chordTones(root, quality);
  const rootPc = mod12(LETTER_PC[root.step] + root.alter);
  const offsets = tones.map((t) => mod12(mod12(LETTER_PC[t.step] + t.alter) - rootPc));
  const span = Math.max(...offsets);
  const range = STAFF_RANGES.entry;
  const lo = range.min;
  const hi = range.max - span;
  const first = lo + mod12(rootPc - lo);
  const count = Math.floor((hi - first) / 12) + 1;
  const rootMidi = first + 12 * Math.floor(rng() * count);
  const midis = offsets.map((o) => rootMidi + o);
  const notes = tones
    .map((t, i) => ({ ...t, octave: (midis[i] - (LETTER_PC[t.step] + t.alter)) / 12 - 1 }))
    .sort((a, b) => pitchToMidi(a) - pitchToMidi(b));
  return { midis: midis.sort((a, b) => a - b), notes };
}

export function generateStaffQuestions(count, difficulty = 'basic', rng = Math.random) {
  const seen = new Set();
  const questions = [];
  while (questions.length < count) {
    if (difficulty === 'advanced') {
      const n = 4 + Math.floor(rng() * 7);
      const { midis, key } = n <= 7 ? advancedSingleChord(n, rng) : advancedDoubleChord(n, rng);
      if (seen.has(key)) continue;
      seen.add(key);
      const notes = midis.map(midiToPitch);
      questions.push({
        id: questions.length,
        prompt: { type: 'chord', notes },
        answer: { notes },
      });
    } else if (difficulty === 'entry' && rng() < 0.5) {
      const { midis, notes } = entryChord(rng);
      const key = 'chord:' + midis.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      questions.push({
        id: questions.length,
        prompt: { type: 'chord', notes },
        answer: { notes },
      });
    } else {
      const range = STAFF_RANGES[difficulty] ?? STAFF_RANGES.basic;
      const { pitch, midi } = randomPitchInRange(range.min, range.max, rng);
      if (seen.has(midi)) continue;
      seen.add(midi);
      questions.push({
        id: questions.length,
        prompt: { type: 'note', clef: midi >= 60 ? 'treble' : 'bass', pitch },
        answer: { notes: [pitch] },
      });
    }
  }
  return questions;
}

function sampleItems(count, all, rng, makeQuestion) {
  if (all.length === 0) return [];
  const questions = [];
  if (all.length >= count) {
    const used = new Set();
    while (questions.length < count) {
      const idx = Math.floor(rng() * all.length);
      if (used.has(idx)) continue;
      used.add(idx);
      questions.push(makeQuestion(all[idx], questions.length));
    }
  } else {
    const order = [...all];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (let i = 0; i < count; i++) {
      questions.push(makeQuestion(order[i % order.length], i));
    }
  }
  return questions;
}

export function generateChordQuestions(count, qualities = null, rng = Math.random) {
  let available = CHORD_QUALITIES;
  if (qualities != null) {
    const set = new Set(qualities);
    available = CHORD_QUALITIES.filter(q => set.has(q.suffix));
  }
  const all = [];
  for (const root of CHORD_ROOTS) {
    for (const quality of available) all.push({ root, quality });
  }
  return sampleItems(count, all, rng, ({ root, quality }, id) => ({
    id,
    prompt: { type: 'chord', symbol: chordSymbolFor(root, quality), nameZh: chordNameZh(root, quality) },
    answer: { pitchClasses: chordTones(root, quality) },
  }));
}

function intervalTargetPitch(root, degree, semitones, direction) {
  const rootIdx = LETTERS.indexOf(root.step);
  const sign = direction === 'up' ? 1 : -1;
  const letter = LETTERS[(((rootIdx + sign * (degree - 1)) % 7) + 7) % 7];
  const rootPc = mod12(LETTER_PC[root.step] + root.alter);
  const targetPc = mod12(rootPc + sign * semitones);
  let alter = ((targetPc - LETTER_PC[letter]) % 12 + 12) % 12;
  if (alter > 6) alter -= 12;
  return { step: letter, alter };
}

export function generateIntervalQuestions(count, difficulty = 'basic', rng = Math.random) {
  const allowed = INTERVAL_SEMITONE_SETS[difficulty] ?? INTERVAL_SEMITONE_SETS.basic;
  const items = INTERVAL_TABLE.filter(i => allowed.has(i.semitones));
  const all = [];
  for (const root of CHORD_ROOTS) {
    for (const item of items) {
      for (const direction of ['up', 'down']) all.push({ root, item, direction });
    }
  }
  return sampleItems(count, all, rng, ({ root, item, direction }, id) => {
    const rootPc = mod12(LETTER_PC[root.step] + root.alter);
    const target = intervalTargetPitch(root, item.degree, item.semitones, direction);
    const rootNote = { step: root.step, alter: root.alter, octave: 4 };
    const targetNote = { ...target, octave: 4 };
    return {
      id,
      prompt: {
        type: 'interval',
        rootName: root.name,
        rootPc,
        intervalName: item.name,
        semitones: item.semitones,
        degree: item.degree,
        direction,
      },
      answer: {
        pitchClasses: direction === 'up' ? [rootNote, targetNote] : [targetNote, rootNote],
      },
    };
  });
}

const SCALE_NAMED = {
  major: { name: '自然大调', seq: [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0] },
  naturalMinor: { name: '自然小调', seq: [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0] },
  harmonicMinor: { name: '和声小调', seq: [0, 2, 3, 5, 7, 8, 11, 0, 11, 8, 7, 5, 3, 2, 0] },
  melodicMinor: { name: '旋律小调', seq: [0, 2, 3, 5, 7, 9, 11, 0, 10, 8, 7, 5, 3, 2, 0] },
};
const SCALE_MODES = [
  { name: '爱奥尼亚调式', seq: [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0] },
  { name: '多利亚调式', seq: [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0] },
  { name: '弗里几亚调式', seq: [0, 1, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 1, 0] },
  { name: '利底亚调式', seq: [0, 2, 4, 6, 7, 9, 11, 0, 11, 9, 7, 6, 4, 2, 0] },
  { name: '混合利底亚调式', seq: [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0] },
  { name: '伊奥利亚调式', seq: [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0] },
  { name: '洛克里亚调式', seq: [0, 1, 3, 5, 6, 8, 10, 0, 10, 8, 6, 5, 3, 1, 0] },
];
const SCALE_WUSHENG = [
  { name: '宫调式（五声）', seq: [0, 2, 4, 7, 9, 0, 9, 7, 4, 2, 0] },
  { name: '商调式（五声）', seq: [0, 2, 5, 7, 10, 0, 10, 7, 5, 2, 0] },
  { name: '角调式（五声）', seq: [0, 3, 5, 8, 10, 0, 10, 8, 5, 3, 0] },
  { name: '徵调式（五声）', seq: [0, 2, 5, 7, 9, 0, 9, 7, 5, 2, 0] },
  { name: '羽调式（五声）', seq: [0, 3, 5, 7, 10, 0, 10, 7, 5, 3, 0] },
];
const SCALE_QISHENG = [
  { name: '宫调式（清乐）', seq: [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0] },
  { name: '商调式（清乐）', seq: [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0] },
  { name: '角调式（清乐）', seq: [0, 1, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 1, 0] },
  { name: '徵调式（清乐）', seq: [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0] },
  { name: '羽调式（清乐）', seq: [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0] },
  { name: '宫调式（雅乐）', seq: [0, 2, 4, 6, 7, 9, 11, 0, 11, 9, 7, 6, 4, 2, 0] },
  { name: '商调式（雅乐）', seq: [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0] },
  { name: '角调式（雅乐）', seq: [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0] },
  { name: '徵调式（雅乐）', seq: [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0] },
  { name: '羽调式（雅乐）', seq: [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0] },
  { name: '宫调式（燕乐）', seq: [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0] },
  { name: '商调式（燕乐）', seq: [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0] },
  { name: '角调式（燕乐）', seq: [0, 1, 3, 5, 6, 8, 10, 0, 10, 8, 6, 5, 3, 1, 0] },
  { name: '徵调式（燕乐）', seq: [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0] },
  { name: '羽调式（燕乐）', seq: [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0] },
];

function spellPc(pc, preferFlat) {
  return (preferFlat ? SPELL_FLAT : SPELL_SHARP)[pc];
}

function normalizeAlter(d) {
  if (d > 6) d -= 12;
  if (d < -6) d += 12;
  return d;
}

const WUSHENG_META = {
  '宫调式（五声）': { gongOffset: 0, asc: [0, 1, 2, 4, 5] },
  '商调式（五声）': { gongOffset: 2, asc: [1, 2, 4, 5, 7] },
  '角调式（五声）': { gongOffset: 4, asc: [2, 4, 5, 7, 8] },
  '徵调式（五声）': { gongOffset: 7, asc: [4, 5, 7, 8, 9] },
  '羽调式（五声）': { gongOffset: 9, asc: [5, 7, 8, 9, 11] },
};

function scaleNoteSpellings(root, item) {
  const rootPc = mod12(LETTER_PC[root.step] + root.alter);
  const rootIdx = LETTERS.indexOf(root.step);
  const tonic = { step: root.step, alter: root.alter };
  if (item.cat === 'wusheng') {
    const meta = WUSHENG_META[item.name];
    const gongPc = mod12(rootPc - meta.gongOffset);
    const gong = spellPc(gongPc, root.alter <= 0);
    const gongIdx = LETTERS.indexOf(gong.step);
    const letterAt = (pos) => LETTERS[(gongIdx + pos) % 7];
    const pitchAt = (pos) => mod12(gongPc + MAJOR_SCALE[pos % 7] + 12 * Math.floor(pos / 7));
    const asc = meta.asc.map((pos) => {
      const letter = letterAt(pos);
      return { step: letter, alter: normalizeAlter(pitchAt(pos) - LETTER_PC[letter]) };
    });
    const desc = [...asc].reverse();
    return [...asc, tonic, ...desc];
  }
  const ascPcs = item.seq.slice(0, 7);
  const descPcs = item.seq.slice(8);
  const ascLetters = ascPcs.map((_, i) => LETTERS[(rootIdx + i) % 7]);
  const asc = ascPcs.map((off, i) => {
    const letter = ascLetters[i];
    return { step: letter, alter: normalizeAlter(mod12(rootPc + off) - LETTER_PC[letter]) };
  });
  const descLetters = [...ascLetters].reverse();
  const desc = descPcs.map((off, i) => {
    const letter = descLetters[i];
    return { step: letter, alter: normalizeAlter(mod12(rootPc + off) - LETTER_PC[letter]) };
  });
  return [...asc, tonic, ...desc];
}

function scaleItems(categories) {
  const items = [];
  for (const cat of categories) {
    if (cat === 'modes') {
      for (const m of SCALE_MODES) items.push({ cat, name: m.name, seq: m.seq });
    } else if (cat === 'wusheng') {
      for (const m of SCALE_WUSHENG) items.push({ cat, name: m.name, seq: m.seq });
    } else if (cat === 'qisheng') {
      for (const m of SCALE_QISHENG) items.push({ cat, name: m.name, seq: m.seq });
    } else {
      items.push({ cat, name: SCALE_NAMED[cat].name, seq: SCALE_NAMED[cat].seq });
    }
  }
  return items;
}

export function generateScaleQuestions(count, categories = null, rng = Math.random) {
  const cats = categories == null ? SCALE_CATEGORIES : categories;
  const items = scaleItems(cats);
  const all = [];
  for (const root of CHORD_ROOTS) {
    for (const item of items) all.push({ root, item });
  }
  return sampleItems(count, all, rng, ({ root, item }, id) => {
    const notes = scaleNoteSpellings(root, item).map(p => ({ ...p, octave: 4 }));
    return {
      id,
      prompt: { type: 'scale', name: root.name + ' ' + item.name },
      answer: { notes },
    };
  });
}

export function judgeStaff(expectedPitch, notes) {
  return Array.isArray(notes) && notes.length === 1
    && isPitch(notes[0]) && notes[0].step === expectedPitch.step && notes[0].alter === expectedPitch.alter;
}

export function judgeChord(expectedPitchClasses, notes) {
  if (!Array.isArray(notes)) return false;
  const expect = new Set(expectedPitchClasses.map(pitchToPc));
  const actual = new Set();
  for (const n of notes) {
    if (!isPitch(n)) return false;
    actual.add(pitchToPc(n));
  }
  if (expect.size !== actual.size) return false;
  for (const pc of expect) {
    if (!actual.has(pc)) return false;
  }
  return true;
}

export function judgeInterval(question, notes) {
  const expected = question?.answer?.pitchClasses;
  if (!Array.isArray(expected) || !Array.isArray(notes) || notes.length !== 2) return false;
  const countPcs = (arr) => {
    const m = new Map();
    for (const n of arr) {
      if (!isPitch(n)) return null;
      const pc = pitchToPc(n);
      m.set(pc, (m.get(pc) ?? 0) + 1);
    }
    return m;
  };
  const a = countPcs(expected);
  const b = countPcs(notes);
  if (!a || !b || a.size !== b.size) return false;
  for (const [pc, count] of a) {
    if (b.get(pc) !== count) return false;
  }
  return true;
}

export function judgeScale(expectedNotes, notes) {
  if (!Array.isArray(notes) || notes.length !== expectedNotes.length) return 0;
  let correct = 0;
  for (let i = 0; i < expectedNotes.length; i++) {
    const n = notes[i];
    if (isPitch(n) && pitchToPc(n) === pitchToPc(expectedNotes[i])) correct++;
  }
  return correct;
}
