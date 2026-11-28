const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const PC_TABLE = [
  { step: 'C', alter: 0 }, { step: 'C', alter: 1 }, { step: 'D', alter: 0 }, { step: 'E', alter: -1 },
  { step: 'E', alter: 0 }, { step: 'F', alter: 0 }, { step: 'F', alter: 1 }, { step: 'G', alter: 0 },
  { step: 'A', alter: -1 }, { step: 'A', alter: 0 }, { step: 'B', alter: -1 }, { step: 'B', alter: 0 },
];
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10];

export const RANGE = { minMidi: 40, maxMidi: 84 };
export const TONIC_NAMES = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const DURATION_BEATS = { q: 1, h: 2, '8': 0.5 };

const TONIC_SPELLINGS = {
  'C': { step: 'C', alter: 0 }, 'C#': { step: 'C', alter: 1 }, 'Db': { step: 'D', alter: -1 },
  'D': { step: 'D', alter: 0 }, 'Eb': { step: 'E', alter: -1 }, 'E': { step: 'E', alter: 0 },
  'F': { step: 'F', alter: 0 }, 'F#': { step: 'F', alter: 1 }, 'G': { step: 'G', alter: 0 },
  'Ab': { step: 'A', alter: -1 }, 'A': { step: 'A', alter: 0 }, 'Bb': { step: 'B', alter: -1 }, 'B': { step: 'B', alter: 0 },
};

const MINOR_RELATIVE_MAJOR = {
  'C': 'Eb', 'C#': 'E', 'Db': 'E', 'D': 'F', 'Eb': 'Gb', 'E': 'G', 'F': 'Ab',
  'F#': 'A', 'G': 'Bb', 'Ab': 'Cb', 'A': 'C', 'Bb': 'Db', 'B': 'D',
};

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

export function pitchesEqual(a, b) {
  return isPitch(a) && isPitch(b) && a.step === b.step && a.alter === b.alter && a.octave === b.octave;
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
    if (alter > 1 || alter < -1) {
      out.push({ ...PC_TABLE[mod12(LETTER_PC[letter] + alter)] });
    } else {
      out.push({ step: letter, alter });
    }
  }
  return out;
}

export function chordSymbolFor(root, quality) {
  return root.name + quality.suffix;
}

export function chordNameZh(root, quality) {
  return root.name + ' ' + quality.nameZh;
}

export function randomPitch(rng = Math.random) {
  const midi = RANGE.minMidi + Math.floor(rng() * (RANGE.maxMidi - RANGE.minMidi + 1));
  return midiToPitch(midi);
}

export function generateStaffQuestions(count, rng = Math.random) {
  const seen = new Set();
  const questions = [];
  while (questions.length < count) {
    const pitch = randomPitch(rng);
    const midi = pitchToMidi(pitch);
    if (seen.has(midi)) continue;
    seen.add(midi);
    questions.push({
      id: questions.length,
      prompt: { type: 'note', clef: midi >= 60 ? 'treble' : 'bass', pitch },
      answer: { notes: [pitch] },
    });
  }
  return questions;
}

export function generateChordQuestions(count, rng = Math.random) {
  const all = [];
  for (const root of CHORD_ROOTS) {
    for (const quality of CHORD_QUALITIES) all.push({ root, quality });
  }
  const used = new Set();
  const questions = [];
  while (questions.length < count) {
    const idx = Math.floor(rng() * all.length);
    if (used.has(idx)) continue;
    used.add(idx);
    const { root, quality } = all[idx];
    questions.push({
      id: questions.length,
      prompt: { type: 'chord', symbol: chordSymbolFor(root, quality), nameZh: chordNameZh(root, quality) },
      answer: { pitchClasses: chordTones(root, quality) },
    });
  }
  return questions;
}

function buildKey(name, spelling, mode) {
  const rootIdx = LETTERS.indexOf(spelling.step);
  const rootPc = mod12(LETTER_PC[spelling.step] + spelling.alter);
  const scale = [];
  for (let d = 0; d < 7; d++) {
    const letter = LETTERS[(rootIdx + d) % 7];
    const naturalPc = mod12(LETTER_PC[spelling.step] + MAJOR_SCALE[d]);
    let diff = (naturalPc - LETTER_PC[letter] + 12) % 12;
    if (diff > 6) diff -= 12;
    const extra = mode === 'minor' && (d === 2 || d === 5 || d === 6) ? -1 : 0;
    const alter = spelling.alter + diff + extra;
    if (alter > 1 || alter < -1) {
      scale.push({ ...PC_TABLE[mod12(LETTER_PC[letter] + alter)] });
    } else {
      scale.push({ step: letter, alter });
    }
  }
  const keyName = name + ' ' + (mode === 'major' ? '大调' : '小调');
  const keySignature = mode === 'major' ? name : MINOR_RELATIVE_MAJOR[name];
  return { keyName, keySignature, tonicPc: rootPc, scale };
}

export function resolveKey(tonic, mode) {
  let spelling = TONIC_SPELLINGS[tonic];
  if (mode === 'minor' && tonic === 'Db') {
    return buildKey('C#', TONIC_SPELLINGS['C#'], 'minor');
  }
  return buildKey(tonic, spelling, mode);
}

export function scalePitchesInRange(key) {
  const out = [];
  for (let octave = 1; octave <= 7; octave++) {
    for (const sp of key.scale) {
      const midi = (octave + 1) * 12 + LETTER_PC[sp.step] + sp.alter;
      if (midi >= RANGE.minMidi && midi <= RANGE.maxMidi) {
        out.push({ step: sp.step, alter: sp.alter, octave, midi });
      }
    }
  }
  return out;
}

function nearestTonic(key, scaleList) {
  let best = null;
  let bestDist = Infinity;
  for (const p of scaleList) {
    if (pitchToPc(p) !== key.tonicPc) continue;
    const d = Math.abs(p.midi - 60);
    if (d < bestDist || (d === bestDist && p.midi < best.midi)) {
      best = p;
      bestDist = d;
    }
  }
  return best;
}

const RHYTHM_PATTERNS = [
  { weight: 55, durations: ['q', 'q', 'q', 'q'] },
  { weight: 15, durations: ['h', 'q', 'q'] },
  { weight: 15, durations: ['q', 'q', 'h'] },
  { weight: 15, durations: ['q', 'q', 'q', '8', '8'] },
];

function pickPattern(rng) {
  let r = rng() * 100;
  for (const p of RHYTHM_PATTERNS) {
    r -= p.weight;
    if (r <= 0) return p.durations;
  }
  return RHYTHM_PATTERNS[0].durations;
}

function rhythmForMeasures(measures, rng) {
  const notes = [];
  for (let m = 0; m < measures; m++) {
    const durations = pickPattern(rng);
    let beat = 0;
    for (const d of durations) {
      notes.push({ measure: m, duration: d, beat });
      beat += DURATION_BEATS[d];
    }
  }
  return notes;
}

function weightedCandidate(candidates, prev, rng) {
  const weights = candidates.map(p => 1 / (1 + Math.abs(p.midi - prev.midi)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

export function generateSightQuestion(settings, rng = Math.random) {
  const measures = settings.measures;
  const key = resolveKey(settings.tonic, settings.mode);
  const scaleList = scalePitchesInRange(key);
  const tonicPitch = nearestTonic(key, scaleList);
  const rhythm = rhythmForMeasures(measures, rng);
  const n = rhythm.length;
  let pitches = null;
  for (let attempt = 0; attempt < 300 && !pitches; attempt++) {
    const seq = [tonicPitch];
    let ok = true;
    for (let i = 1; i < n - 1; i++) {
      const prev = seq[i - 1];
      const isPenultimate = i === n - 2;
      const candidates = scaleList.filter(p =>
        Math.abs(p.midi - prev.midi) <= 12
        && (!isPenultimate || Math.abs(p.midi - tonicPitch.midi) <= 12)
      );
      if (candidates.length === 0) {
        ok = false;
        break;
      }
      seq.push(weightedCandidate(candidates, prev, rng));
    }
    if (!ok) continue;
    seq.push(tonicPitch);
    if (n < 2 || Math.abs(seq[n - 1].midi - seq[n - 2].midi) <= 12) {
      pitches = seq;
    }
  }
  if (!pitches) throw new Error('无法生成满足约束的旋律');

  const answerNotes = pitches.map(p => ({ step: p.step, alter: p.alter, octave: p.octave }));
  const measureNotes = [];
  for (let m = 0; m < measures; m++) measureNotes.push({ number: m, notes: [] });
  for (let i = 0; i < rhythm.length; i++) {
    const r = rhythm[i];
    const p = pitches[i];
    measureNotes[r.measure].notes.push({
      pitch: { step: p.step, alter: p.alter, octave: p.octave },
      duration: r.duration,
      beat: r.beat,
    });
  }
  return [{
    id: 0,
    prompt: {
      type: 'melody',
      keyName: key.keyName,
      keySignature: key.keySignature,
      timeSignature: '4/4',
      measures: measureNotes,
    },
    answer: { notes: answerNotes },
  }];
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

export function judgeSight(expectedNotes, notes) {
  if (!Array.isArray(notes)) return 0;
  let correct = 0;
  for (let i = 0; i < expectedNotes.length; i++) {
    if (isPitch(notes[i]) && notes[i].step === expectedNotes[i].step && notes[i].alter === expectedNotes[i].alter) correct++;
  }
  return correct;
}