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
    const naturalPc = mod12(LETTER_PC[root.step] + MAJOR_SCALE[(deg - 1) % 7]);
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
const ADV_EXT_QUALITIES = [
  { pcs: [0, 4, 7, 10, 2], tones: [[1, 0], [3, 0], [5, 0], [7, -1], [9, 0]] },
  { pcs: [0, 4, 7, 11, 2], tones: [[1, 0], [3, 0], [5, 0], [7, 0], [9, 0]] },
  { pcs: [0, 3, 7, 10, 2], tones: [[1, 0], [3, -1], [5, 0], [7, -1], [9, 0]] },
  { pcs: [0, 4, 7, 10, 2, 5], tones: [[1, 0], [3, 0], [5, 0], [7, -1], [9, 0], [11, 0]] },
  { pcs: [0, 4, 7, 11, 2, 5], tones: [[1, 0], [3, 0], [5, 0], [7, 0], [9, 0], [11, 0]] },
  { pcs: [0, 3, 7, 10, 2, 5], tones: [[1, 0], [3, -1], [5, 0], [7, -1], [9, 0], [11, 0]] },
  { pcs: [0, 4, 7, 10, 2, 5, 9], tones: [[1, 0], [3, 0], [5, 0], [7, -1], [9, 0], [11, 0], [13, 0]] },
  { pcs: [0, 4, 7, 11, 2, 5, 9], tones: [[1, 0], [3, 0], [5, 0], [7, 0], [9, 0], [11, 0], [13, 0]] },
  { pcs: [0, 3, 7, 10, 2, 5, 9], tones: [[1, 0], [3, -1], [5, 0], [7, -1], [9, 0], [11, 0], [13, 0]] },
];
const ADV_TABLES = {
  4: CHORD_QUALITIES.filter((q) => q.pcs.length === 4),
  5: ADV_EXT_QUALITIES.filter((q) => q.pcs.length === 5),
  6: ADV_EXT_QUALITIES.filter((q) => q.pcs.length === 6),
  7: ADV_EXT_QUALITIES.filter((q) => q.pcs.length === 7),
};
const ADV_EXTENDED = ADV_EXT_QUALITIES.filter((q) => q.pcs.length === 7);

function randomPitchInRange(min, max, rng) {
  const pc = Math.floor(rng() * 12);
  const candidates = [];
  for (let m = min; m <= max; m++) {
    if (mod12(m) === pc) candidates.push(m);
  }
  const midi = candidates[Math.floor(rng() * candidates.length)];
  return { pitch: midiToPitch(midi), midi };
}

function rootByPc(rootPc) {
  return CHORD_ROOTS.find((r) => mod12(LETTER_PC[r.step] + r.alter) === rootPc);
}

function placeChord(root, tones, lo, hi, rng) {
  const rootPc = mod12(LETTER_PC[root.step] + root.alter);
  const offsets = tones.map((t) => mod12(mod12(LETTER_PC[t.step] + t.alter) - rootPc));
  const span = Math.max(...offsets);
  const first = lo + mod12(rootPc - lo);
  const top = hi - span;
  const count = Math.max(1, Math.floor((top - first) / 12) + 1);
  const rootMidi = first + 12 * Math.floor(rng() * count);
  const midis = offsets.map((o) => rootMidi + o);
  const notes = tones
    .map((t, i) => ({ ...t, octave: (midis[i] - (LETTER_PC[t.step] + t.alter)) / 12 - 1 }))
    .sort((a, b) => pitchToMidi(a) - pitchToMidi(b));
  return { midis: midis.sort((a, b) => a - b), notes };
}

function advancedSingleChord(n, rng) {
  const table = ADV_TABLES[n];
  const quality = table[Math.floor(rng() * table.length)];
  const root = rootByPc(Math.floor(rng() * 12));
  const { midis, notes } = placeChord(root, chordTones(root, quality), RANGE.minMidi, RANGE.maxMidi, rng);
  return { notes, key: midis.join(',') };
}

function advancedExtendedChord(n, rng) {
  const quality = ADV_EXTENDED[Math.floor(rng() * ADV_EXTENDED.length)];
  const root = rootByPc(Math.floor(rng() * 12));
  const { midis, notes } = placeChord(root, chordTones(root, quality), RANGE.minMidi, RANGE.maxMidi, rng);
  const extra = n - midis.length;
  const idxs = midis.map((_, i) => i);
  for (let i = idxs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idxs[i], idxs[j]] = [idxs[j], idxs[i]];
  }
  const extraNotes = [];
  const used = new Set(midis);
  for (const i of idxs) {
    if (extraNotes.length >= extra) break;
    const up = midis[i] + 12 <= RANGE.maxMidi;
    const m = up ? midis[i] + 12 : midis[i] - 12;
    if (used.has(m) || m < RANGE.minMidi) continue;
    const base = notes.find((nb) => pitchToMidi(nb) === midis[i]);
    extraNotes.push({ ...base, octave: base.octave + (up ? 1 : -1) });
    used.add(m);
  }
  const allNotes = [...notes, ...extraNotes].sort((a, b) => pitchToMidi(a) - pitchToMidi(b));
  return { notes: allNotes, key: allNotes.map(pitchToMidi).join(',') };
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
      const { notes, key } = n <= 7 ? advancedSingleChord(n, rng) : advancedExtendedChord(n, rng);
      if (seen.has(key)) continue;
      seen.add(key);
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

const CHORD_ALIASES = [
  ['maj7', '△7'],
  ['m7b5', 'ø7'],
  ['dim7', '°7'],
  ['dim', '°'],
  ['aug', '+'],
];

export function normalizeChordSymbol(sym) {
  if (typeof sym !== 'string') return sym;
  let s = sym.trim();
  for (const [alias, canon] of CHORD_ALIASES) {
    if (s.length > alias.length && s.endsWith(alias)) {
      s = s.slice(0, -alias.length) + canon;
    }
  }
  return s;
}

function spellNoteName(p) {
  const acc = p.alter > 0 ? '#'.repeat(p.alter) : p.alter < 0 ? 'b'.repeat(-p.alter) : '';
  return p.step + acc;
}

export function deriveRecognizeAnswer(notes) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > 4) {
    return { ok: false, reason: 'CLUSTER_SIZE' };
  }
  const midis = [];
  for (const n of notes) {
    if (!isPitch(n)) return { ok: false, reason: notes.length === 2 ? 'UNKNOWN_INTERVAL' : 'UNKNOWN_CHORD' };
    midis.push(pitchToMidi(n));
  }
  for (let i = 1; i < midis.length; i++) {
    if (midis[i] <= midis[i - 1]) {
      return { ok: false, reason: notes.length === 2 ? 'UNKNOWN_INTERVAL' : 'UNKNOWN_CHORD' };
    }
  }
  if (notes.length === 2) {
    const semitones = midis[1] - midis[0];
    const lettersUp = (LETTERS.indexOf(notes[1].step) - LETTERS.indexOf(notes[0].step) + 7) % 7;
    const degree = lettersUp + 1 + 7 * Math.floor(semitones / 12);
    const item = INTERVAL_TABLE.find((i) => i.semitones === semitones && i.degree === degree);
    if (!item) return { ok: false, reason: 'UNKNOWN_INTERVAL' };
    return { ok: true, answer: { kind: 'interval', intervalName: item.name } };
  }
  const rootPc = pitchToPc(notes[0]);
  const offsets = notes.map((n) => mod12(pitchToPc(n) - rootPc));
  const offsetSet = new Set(offsets);
  const quality = CHORD_QUALITIES.find((q) => q.pcs.length === notes.length
    && q.pcs.every((pc) => offsetSet.has(pc)));
  if (!quality) return { ok: false, reason: 'UNKNOWN_CHORD' };
  const root = CHORD_ROOTS.find((r) => r.step === notes[0].step && r.alter === notes[0].alter);
  const rootName = root ? root.name : spellNoteName(notes[0]);
  return {
    ok: true,
    answer: { kind: 'chord', symbol: rootName + quality.suffix, nameZh: quality.nameZh },
  };
}

function recognizeLoCandidates(pc, min, max) {
  const out = [];
  for (let m = min; m <= max; m++) {
    if (mod12(m) === pc) out.push(m);
  }
  return out;
}

function pitchAtMidi(step, alter, midi) {
  return { step, alter, octave: (midi - (LETTER_PC[step] + alter)) / 12 - 1 };
}

export function generateRecognizeQuestions(count, type = 'interval', difficulty = 'basic', rng = Math.random) {
  if (type === 'interval') {
    const allowed = INTERVAL_SEMITONE_SETS[difficulty] ?? INTERVAL_SEMITONE_SETS.basic;
    const items = INTERVAL_TABLE.filter((i) => allowed.has(i.semitones));
    const all = [];
    for (const root of CHORD_ROOTS) {
      for (const item of items) {
        const rootPc = mod12(LETTER_PC[root.step] + root.alter);
        const cands = recognizeLoCandidates(rootPc, 60, 84 - item.semitones);
        if (cands.length === 0) continue;
        all.push({ root, item, cands });
      }
    }
    return sampleItems(count, all, rng, ({ root, item, cands }, id) => {
      const lo = cands[Math.floor(rng() * cands.length)];
      const hi = lo + item.semitones;
      const target = intervalTargetPitch(root, item.degree, item.semitones, 'up');
      return {
        id,
        prompt: {
          type: 'recognize',
          sub: 'interval',
          notes: [pitchAtMidi(root.step, root.alter, lo), pitchAtMidi(target.step, target.alter, hi)],
        },
        answer: { kind: 'interval', intervalName: item.name },
      };
    });
  }
  const sub = type === 'triad' ? 'triad' : 'seventh';
  const size = sub === 'triad' ? 3 : 4;
  const qualities = CHORD_QUALITIES.filter((q) => q.pcs.length === size);
  const all = [];
  for (const root of CHORD_ROOTS) {
    for (const quality of qualities) {
      const tones = chordTones(root, quality);
      const rootPc = mod12(LETTER_PC[root.step] + root.alter);
      const offsets = tones.map((t) => mod12(mod12(LETTER_PC[t.step] + t.alter) - rootPc));
      const span = Math.max(...offsets);
      const loMax = sub === 'triad' ? Math.min(77, 84 - span) : Math.min(74, 84 - span);
      const cands = recognizeLoCandidates(rootPc, 60, loMax);
      if (cands.length === 0) continue;
      all.push({ root, quality, tones, offsets, cands });
    }
  }
  return sampleItems(count, all, rng, ({ root, quality, tones, offsets, cands }, id) => {
    const lo = cands[Math.floor(rng() * cands.length)];
    const midis = offsets.map((o) => lo + o);
    const notes = tones
      .map((t, i) => pitchAtMidi(t.step, t.alter, midis[i]))
      .sort((a, b) => pitchToMidi(a) - pitchToMidi(b));
    return {
      id,
      prompt: { type: 'recognize', sub, notes },
      answer: { kind: 'chord', symbol: chordSymbolFor(root, quality), nameZh: quality.nameZh },
    };
  });
}

export function judgeRecognize(question, answer) {
  const sub = question?.prompt?.sub;
  if (sub === 'interval') {
    return !!answer && typeof answer.intervalName === 'string'
      && answer.intervalName === question?.answer?.intervalName;
  }
  if (sub === 'triad' || sub === 'seventh') {
    return !!answer && typeof answer.symbol === 'string'
      && normalizeChordSymbol(answer.symbol) === normalizeChordSymbol(question?.answer?.symbol);
  }
  return false;
}

function bankError(message) {
  const e = new Error(message);
  e.isBankError = true;
  return e;
}

function isBankPitch(p) {
  return isPitch(p) && p.alter >= -2 && p.alter <= 2;
}

export function buildBankQuestion(mode, input) {
  if (!input || typeof input !== 'object') throw bankError('input 格式无效');
  if (mode === 'staff') {
    if (input.type === 'note') {
      const pitch = input.pitch;
      if (!isBankPitch(pitch)) throw bankError('staff.note.pitch 不合法');
      const midi = pitchToMidi(pitch);
      if (midi < RANGE.minMidi || midi > RANGE.maxMidi) throw bankError('staff.note.pitch 超出音域');
      return {
        prompt: { type: 'note', clef: midi >= 60 ? 'treble' : 'bass', pitch },
        answer: { notes: [pitch] },
      };
    }
    if (input.type === 'chord') {
      const notes = input.notes;
      if (!Array.isArray(notes) || notes.length < 2 || notes.length > 10) {
        throw bankError('staff.chord.notes 需为 2–10 个音');
      }
      const midis = [];
      for (const n of notes) {
        if (!isBankPitch(n)) throw bankError('staff.chord.notes 含非法音');
        const m = pitchToMidi(n);
        if (m < RANGE.minMidi || m > RANGE.maxMidi) throw bankError('staff.chord.notes 超出音域');
        midis.push(m);
      }
      for (let i = 1; i < midis.length; i++) {
        if (midis[i] <= midis[i - 1]) throw bankError('staff.chord.notes 须按音高严格升序');
      }
      for (let i = 0; i < notes.length; i++) {
        for (let j = i + 1; j < notes.length; j++) {
          if (notes[i].octave === notes[j].octave && notes[i].step === notes[j].step) {
            throw bankError('staff.chord.notes 同八度内同字母音不能重复');
          }
        }
      }
      return { prompt: { type: 'chord', notes }, answer: { notes } };
    }
    throw bankError('staff.input.type 必须为 note 或 chord');
  }
  if (mode === 'chord') {
    if (input.type === 'symbol') {
      const root = CHORD_ROOTS.find((r) => r.step === input.root?.step && r.alter === input.root?.alter);
      if (!root) throw bankError('chord.symbol.root 拼写不合法');
      const quality = CHORD_QUALITIES.find((q) => q.suffix === input.suffix);
      if (!quality) throw bankError('chord.symbol.suffix 不合法');
      return {
        prompt: { type: 'chord', symbol: chordSymbolFor(root, quality), nameZh: chordNameZh(root, quality) },
        answer: { pitchClasses: chordTones(root, quality) },
      };
    }
    if (input.type === 'custom') {
      const symbol = input.symbol;
      const nameZh = input.nameZh;
      const pitchClasses = input.pitchClasses;
      if (typeof symbol !== 'string' || !symbol.trim() || symbol.length > 16) {
        throw bankError('chord.custom.symbol 需为非空且不超过 16 字符');
      }
      if (typeof nameZh !== 'string' || !nameZh.trim() || nameZh.length > 16) {
        throw bankError('chord.custom.nameZh 需为非空且不超过 16 字符');
      }
      if (!Array.isArray(pitchClasses) || pitchClasses.length < 3 || pitchClasses.length > 7) {
        throw bankError('chord.custom.pitchClasses 需为 3–7 项');
      }
      const pcs = new Set();
      for (const p of pitchClasses) {
        if (!p || typeof p !== 'object' || typeof p.step !== 'string' || !Object.hasOwn(LETTER_PC, p.step)
          || !Number.isInteger(p.alter) || p.alter < -2 || p.alter > 2) {
          throw bankError('chord.custom.pitchClasses 含非法项');
        }
        const pc = pitchToPc(p);
        if (pcs.has(pc)) throw bankError('chord.custom.pitchClasses 含重复音级');
        pcs.add(pc);
      }
      return {
        prompt: { type: 'chord', symbol: symbol.trim(), nameZh: nameZh.trim() },
        answer: { pitchClasses },
      };
    }
    throw bankError('chord.input.type 必须为 symbol 或 custom');
  }
  if (mode === 'scale') {
    const root = CHORD_ROOTS.find((r) => r.name === input.rootName);
    if (!root) throw bankError('scale.rootName 不合法');
    if (!SCALE_CATEGORIES.includes(input.category)) throw bankError('scale.category 不合法');
    const item = scaleItems([input.category])[0];
    const notes = scaleNoteSpellings(root, item).map((p) => ({ ...p, octave: 4 }));
    return {
      prompt: { type: 'scale', name: root.name + ' ' + item.name },
      answer: { notes },
    };
  }
  if (mode === 'interval') {
    const root = CHORD_ROOTS.find((r) => r.name === input.rootName);
    if (!root) throw bankError('interval.rootName 不合法');
    const item = INTERVAL_TABLE.find((i) => i.name === input.intervalName);
    if (!item) throw bankError('interval.intervalName 不合法');
    if (input.direction !== 'up' && input.direction !== 'down') throw bankError('interval.direction 不合法');
    const rootPc = mod12(LETTER_PC[root.step] + root.alter);
    const target = intervalTargetPitch(root, item.degree, item.semitones, input.direction);
    const rootNote = { step: root.step, alter: root.alter, octave: 4 };
    const targetNote = { ...target, octave: 4 };
    return {
      prompt: {
        type: 'interval',
        rootName: root.name,
        rootPc,
        intervalName: item.name,
        semitones: item.semitones,
        degree: item.degree,
        direction: input.direction,
      },
      answer: {
        pitchClasses: input.direction === 'up' ? [rootNote, targetNote] : [targetNote, rootNote],
      },
    };
  }
  if (mode === 'recognize') {
    if (input.type !== 'interval' && input.type !== 'triad' && input.type !== 'seventh') {
      throw bankError('recognize.input.type 必须为 interval、triad 或 seventh');
    }
    if (!Array.isArray(input.notes)) throw bankError('recognize.input.notes 需为数组');
    if (input.type === 'interval' && input.notes.length !== 2) throw bankError('recognize 音程需恰好 2 个音');
    if ((input.type === 'triad' && input.notes.length !== 3) || (input.type === 'seventh' && input.notes.length !== 4)) {
      throw bankError('recognize 和弦音数不匹配');
    }
    const midis = [];
    for (const n of input.notes) {
      if (!isBankPitch(n)) throw bankError('recognize.input.notes 含非法音');
      const m = pitchToMidi(n);
      if (m < RANGE.minMidi || m > RANGE.maxMidi) throw bankError('recognize.input.notes 超出音域');
      midis.push(m);
    }
    for (let i = 1; i < midis.length; i++) {
      if (midis[i] <= midis[i - 1]) throw bankError('recognize.input.notes 须按音高严格升序');
    }
    for (let i = 0; i < input.notes.length; i++) {
      for (let j = i + 1; j < input.notes.length; j++) {
        if (input.notes[i].octave === input.notes[j].octave && input.notes[i].step === input.notes[j].step) {
          throw bankError('recognize.input.notes 同八度内同字母音不能重复');
        }
      }
    }
    const derived = deriveRecognizeAnswer(input.notes);
    if (!derived.ok) throw bankError(derived.reason === 'CLUSTER_SIZE' ? 'recognize 音符数必须为 2、3 或 4' : 'recognize 无法推导该音符组合');
    return {
      prompt: {
        type: 'recognize',
        sub: input.type,
        notes: input.notes,
        clef: pitchToMidi(input.notes[0]) < 60 ? 'bass' : 'treble',
      },
      answer: derived.answer,
    };
  }
  throw bankError('mode 无效');
}
