const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const PC_TABLE = [
  { step: 'C', alter: 0 }, { step: 'C', alter: 1 }, { step: 'D', alter: 0 }, { step: 'E', alter: -1 },
  { step: 'E', alter: 0 }, { step: 'F', alter: 0 }, { step: 'F', alter: 1 }, { step: 'G', alter: 0 },
  { step: 'A', alter: -1 }, { step: 'A', alter: 0 }, { step: 'B', alter: -1 }, { step: 'B', alter: 0 },
];
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];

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

const STAFF_RANGES = {
  basic: { min: 59, max: 84 },
  entry: { min: 53, max: 89 },
};
const ADVANCED_ROOT_MIN = 53;
const ADVANCED_ROOT_MAX = 81;
const TRIAD_QUALITIES = CHORD_QUALITIES.slice(0, 4);

function pitchForMidi(step, alter, midi) {
  let octave = Math.floor(midi / 12) - 1;
  let p = { step, alter, octave };
  while (pitchToMidi(p) < midi) p = { step, alter, octave: ++octave };
  while (pitchToMidi(p) > midi) p = { step, alter, octave: --octave };
  return p;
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

export function generateStaffQuestions(count, difficulty = 'basic', rng = Math.random) {
  const seen = new Set();
  const questions = [];
  while (questions.length < count) {
    if (difficulty === 'advanced') {
      const quality = TRIAD_QUALITIES[Math.floor(rng() * TRIAD_QUALITIES.length)];
      const rootPc = Math.floor(rng() * 12);
      const candidates = [];
      for (let m = ADVANCED_ROOT_MIN; m <= ADVANCED_ROOT_MAX; m++) {
        if (mod12(m) === rootPc) candidates.push(m);
      }
      const rootMidi = candidates[Math.floor(rng() * candidates.length)];
      const key = rootPc + ':' + quality.suffix;
      if (seen.has(key)) continue;
      seen.add(key);
      const rootPitch = midiToPitch(rootMidi);
      const tones = chordTones(rootPitch, quality);
      const midis = [rootMidi, rootMidi + quality.pcs[1], rootMidi + quality.pcs[2]];
      const notes = tones.map((tone, i) => pitchForMidi(tone.step, tone.alter, midis[i]));
      questions.push({
        id: questions.length,
        prompt: { type: 'chord', clef: rootMidi >= 60 ? 'treble' : 'bass', notes },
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
