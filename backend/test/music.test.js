import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHORD_ROOTS, CHORD_QUALITIES, SCALE_CATEGORIES, INTERVAL_TABLE, chordTones, chordSymbolFor, chordNameZh,
  generateStaffQuestions, generateChordQuestions, generateScaleQuestions, generateIntervalQuestions,
  generateRecognizeQuestions, deriveRecognizeAnswer, judgeRecognize, normalizeChordSymbol,
  pitchToMidi, pitchToPc, mod12, judgeStaff, judgeChord, judgeScale, judgeInterval,
  RANGE,
} from '../src/music.js';

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('108 个和弦符号与 Real Book 语义', () => {
  assert.equal(CHORD_ROOTS.length * CHORD_QUALITIES.length, 108);
  const bySymbol = new Map();
  for (const root of CHORD_ROOTS) {
    for (const q of CHORD_QUALITIES) {
      const symbol = chordSymbolFor(root, q);
      assert.ok(!bySymbol.has(symbol), '符号重复: ' + symbol);
      bySymbol.set(symbol, { root, q });
    }
  }
  const pcs = (r, suffix) => chordTones(CHORD_ROOTS.find(x => x.name === r), CHORD_QUALITIES.find(x => x.suffix === suffix)).map(pitchToPc);
  assert.deepEqual(pcs('C', '7'), [0, 4, 7, 10]);
  assert.deepEqual(pcs('C', 'ø7'), [0, 3, 6, 10]);
  assert.deepEqual(pcs('C', '°7'), [0, 3, 6, 9]);
  assert.deepEqual(pcs('C', ''), [0, 4, 7]);
  assert.deepEqual(pcs('C', 'm'), [0, 3, 7]);
  assert.deepEqual(pcs('C', '△7'), [0, 4, 7, 11]);
  assert.deepEqual(pcs('C', 'm7'), [0, 3, 7, 10]);
  assert.deepEqual(pcs('C', '°'), [0, 3, 6]);
  assert.deepEqual(pcs('C', '+'), [0, 4, 8]);
  assert.deepEqual(pcs('Eb', '7'), [3, 7, 10, 1]);
  assert.deepEqual(pcs('F#', 'm7'), [6, 9, 1, 4]);
  assert.deepEqual(pcs('Bb', 'ø7'), [10, 1, 4, 8]);
});

test('和弦音按音程正确拼写（含重升/重降）', () => {
  const tones = (r, suffix) => chordTones(CHORD_ROOTS.find(x => x.name === r), CHORD_QUALITIES.find(x => x.suffix === suffix));
  assert.deepEqual(tones('Ab', 'ø7'), [
    { step: 'A', alter: -1 }, { step: 'C', alter: -1 }, { step: 'E', alter: -2 }, { step: 'G', alter: -1 },
  ]);
  assert.deepEqual(tones('C', '°7'), [
    { step: 'C', alter: 0 }, { step: 'E', alter: -1 }, { step: 'G', alter: -1 }, { step: 'B', alter: -2 },
  ]);
  assert.deepEqual(tones('Eb', '°7'), [
    { step: 'E', alter: -1 }, { step: 'G', alter: -1 }, { step: 'B', alter: -2 }, { step: 'D', alter: -2 },
  ]);
  assert.deepEqual(tones('F#', '+'), [
    { step: 'F', alter: 1 }, { step: 'A', alter: 1 }, { step: 'C', alter: 2 },
  ]);
  assert.deepEqual(tones('Ab', 'ø7').map(pitchToPc), [8, 11, 2, 6]);
});

test('staff 出题：范围、去重、谱号、数量', () => {
  for (const count of [5, 10, 20]) {
    const qs = generateStaffQuestions(count);
    assert.equal(qs.length, count);
    const mids = qs.map(q => pitchToMidi(q.prompt.pitch));
    assert.equal(new Set(mids).size, count);
    for (const q of qs) {
      const m = pitchToMidi(q.prompt.pitch);
      assert.ok(m >= RANGE.minMidi && m <= RANGE.maxMidi, 'midi 越界 ' + m);
      assert.equal(q.prompt.type, 'note');
      assert.equal(q.prompt.clef, m >= 60 ? 'treble' : 'bass');
      assert.equal(q.answer.notes.length, 1);
      assert.deepEqual(q.answer.notes[0], q.prompt.pitch);
    }
  }
});

test('staff 难度：basic 单音范围、entry 单音+和弦(≤4音)、advanced 4–10 音和弦', () => {
  for (const [difficulty, min, max] of [['basic', 59, 84]]) {
    const qs = generateStaffQuestions(20, difficulty);
    assert.equal(qs.length, 20);
    const mids = qs.map(q => pitchToMidi(q.prompt.pitch));
    assert.equal(new Set(mids).size, 20);
    for (const q of qs) {
      assert.equal(q.prompt.type, 'note');
      const m = pitchToMidi(q.prompt.pitch);
      assert.ok(m >= min && m <= max, difficulty + ' midi 越界 ' + m);
      assert.equal(q.prompt.clef, m >= 60 ? 'treble' : 'bass');
      assert.deepEqual(q.answer.notes, [q.prompt.pitch]);
    }
  }
  const entry = generateStaffQuestions(20, 'entry', lcg(7));
  assert.equal(entry.length, 20);
  const entryTypes = new Set();
  for (const q of entry) {
    entryTypes.add(q.prompt.type);
    if (q.prompt.type === 'note') {
      const m = pitchToMidi(q.prompt.pitch);
      assert.ok(m >= 53 && m <= 89, 'entry note midi 越界 ' + m);
      assert.equal(q.prompt.clef, m >= 60 ? 'treble' : 'bass');
      assert.deepEqual(q.answer.notes, [q.prompt.pitch]);
    } else {
      assert.equal(q.prompt.type, 'chord');
      assert.ok(!('clef' in q.prompt), 'entry chord 不应携带 clef');
      const n = q.prompt.notes.length;
      assert.ok(n >= 3 && n <= 4, 'entry 和弦音数越界 ' + n);
      assert.deepEqual(q.answer.notes, q.prompt.notes);
      const qmids = q.prompt.notes.map(pitchToMidi);
      assert.ok(qmids.every(m => m >= 53 && m <= 89), 'entry chord midi 越界 ' + qmids);
      assert.ok(qmids.every((m, i) => i === 0 || m > qmids[i - 1]), 'entry chord 未按音高升序');
    }
  }
  assert.ok(entryTypes.has('note') && entryTypes.has('chord'), 'entry 应同时含单音与和弦');
  const qs = generateStaffQuestions(20, 'advanced', lcg(42));
  assert.equal(qs.length, 20);
  const keys = new Set();
  for (const q of qs) {
    assert.equal(q.prompt.type, 'chord');
    assert.ok(!('clef' in q.prompt), 'advanced 不应携带 clef');
    const n = q.prompt.notes.length;
    assert.ok(n >= 4 && n <= 10, '音数越界 ' + n);
    assert.deepEqual(q.answer.notes, q.prompt.notes);
    const mids = q.prompt.notes.map(pitchToMidi);
    assert.ok(mids.every(m => m >= RANGE.minMidi && m <= RANGE.maxMidi), 'midi 越界 ' + mids);
    assert.ok(q.prompt.notes.every(t => t.alter >= -2 && t.alter <= 2), 'advanced alter 越界 ' + JSON.stringify(q.prompt.notes));
    const perOctave = new Set();
    for (const t of q.prompt.notes) {
      const k = t.step + '|' + t.octave;
      assert.ok(!perOctave.has(k), 'advanced 同八度同字母冲突 ' + k + ' in ' + JSON.stringify(q.prompt.notes));
      perOctave.add(k);
    }
    if (n <= 7) {
      assert.equal(new Set(q.prompt.notes.map(t => t.step)).size, n, 'advanced n≤7 字母应全异 ' + JSON.stringify(q.prompt.notes));
    }
    keys.add(mids.join(','));
  }
  assert.equal(keys.size, 20);
  const seenN = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    for (const q of generateStaffQuestions(20, 'advanced', lcg(seed))) {
      seenN.add(q.prompt.notes.length);
    }
  }
  assert.deepEqual([...seenN].sort((a, b) => a - b), [4, 5, 6, 7, 8, 9, 10]);
});

test('chord 出题：去重、qualities 过滤、答案 pitchClasses 合法', () => {
  for (const count of [5, 20]) {
    const qs = generateChordQuestions(count);
    assert.equal(qs.length, count);
    const symbols = qs.map(q => q.prompt.symbol);
    assert.equal(new Set(symbols).size, count);
    for (const q of qs) {
      assert.equal(q.prompt.type, 'chord');
      assert.ok(q.prompt.symbol.length > 0);
      assert.ok(q.prompt.nameZh.length > 0);
      for (const pc of q.answer.pitchClasses) {
        assert.ok(typeof pc.step === 'string' && Number.isInteger(pc.alter));
      }
    }
  }
  const bySymbol = new Map();
  for (const root of CHORD_ROOTS) {
    for (const q of CHORD_QUALITIES) {
      if (['7', '△7'].includes(q.suffix)) bySymbol.set(chordSymbolFor(root, q), { root, q });
    }
  }
  const filtered = generateChordQuestions(20, ['7', '△7']);
  assert.equal(filtered.length, 20);
  assert.equal(new Set(filtered.map(q => q.prompt.symbol)).size, 20);
  for (const q of filtered) {
    const hit = bySymbol.get(q.prompt.symbol);
    assert.ok(hit, '越界符号 ' + q.prompt.symbol);
    assert.deepEqual(q.answer.pitchClasses, chordTones(hit.root, hit.q));
    assert.equal(q.prompt.nameZh, chordNameZh(hit.root, hit.q));
  }
  assert.deepEqual(generateChordQuestions(5, []), []);
  const repeated = generateChordQuestions(20, ['']);
  assert.equal(repeated.length, 20);
  for (const q of repeated) assert.ok(bySymbolAll('').has(q.prompt.symbol));
});

function bySymbolAll(suffix) {
  const set = new Set();
  for (const root of CHORD_ROOTS) set.add(chordSymbolFor(root, CHORD_QUALITIES.find(q => q.suffix === suffix)));
  return set;
}

const MAJOR_SEQ = [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0];
const NATURAL_MINOR_SEQ = [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0];
const HARMONIC_MINOR_SEQ = [0, 2, 3, 5, 7, 8, 11, 0, 11, 8, 7, 5, 3, 2, 0];
const MELODIC_MINOR_SEQ = [0, 2, 3, 5, 7, 9, 11, 0, 10, 8, 7, 5, 3, 2, 0];
const MODE_SEQS = {
  '爱奥尼亚调式': [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0],
  '多利亚调式': [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0],
  '弗里几亚调式': [0, 1, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 1, 0],
  '利底亚调式': [0, 2, 4, 6, 7, 9, 11, 0, 11, 9, 7, 6, 4, 2, 0],
  '混合利底亚调式': [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0],
  '伊奥利亚调式': [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0],
  '洛克里亚调式': [0, 1, 3, 5, 6, 8, 10, 0, 10, 8, 6, 5, 3, 1, 0],
};
const WUSHENG_SEQS = {
  '宫调式（五声）': [0, 2, 4, 7, 9, 0, 9, 7, 4, 2, 0],
  '商调式（五声）': [0, 2, 5, 7, 10, 0, 10, 7, 5, 2, 0],
  '角调式（五声）': [0, 3, 5, 8, 10, 0, 10, 8, 5, 3, 0],
  '徵调式（五声）': [0, 2, 5, 7, 9, 0, 9, 7, 5, 2, 0],
  '羽调式（五声）': [0, 3, 5, 7, 10, 0, 10, 7, 5, 3, 0],
};
const QISHENG_SEQS = {
  '宫调式（清乐）': [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0],
  '商调式（清乐）': [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0],
  '角调式（清乐）': [0, 1, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 1, 0],
  '徵调式（清乐）': [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0],
  '羽调式（清乐）': [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0],
  '宫调式（雅乐）': [0, 2, 4, 6, 7, 9, 11, 0, 11, 9, 7, 6, 4, 2, 0],
  '商调式（雅乐）': [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0],
  '角调式（雅乐）': [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0],
  '徵调式（雅乐）': [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0],
  '羽调式（雅乐）': [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0],
  '宫调式（燕乐）': [0, 2, 4, 5, 7, 9, 10, 0, 10, 9, 7, 5, 4, 2, 0],
  '商调式（燕乐）': [0, 2, 3, 5, 7, 8, 10, 0, 10, 8, 7, 5, 3, 2, 0],
  '角调式（燕乐）': [0, 1, 3, 5, 6, 8, 10, 0, 10, 8, 6, 5, 3, 1, 0],
  '徵调式（燕乐）': [0, 2, 4, 5, 7, 9, 11, 0, 11, 9, 7, 5, 4, 2, 0],
  '羽调式（燕乐）': [0, 2, 3, 5, 7, 9, 10, 0, 10, 9, 7, 5, 3, 2, 0],
};

function rootOfName(name) {
  return CHORD_ROOTS.find(r => name.startsWith(r.name + ' '));
}

test('scale 出题：全类与各类序列严格符合契约', () => {
  assert.deepEqual(SCALE_CATEGORIES, ['major', 'naturalMinor', 'harmonicMinor', 'melodicMinor', 'modes', 'wusheng', 'qisheng']);
  const all = generateScaleQuestions(20);
  assert.equal(all.length, 20);
  assert.equal(new Set(all.map(q => q.prompt.name)).size, 20);
  for (const q of all) {
    assert.equal(q.prompt.type, 'scale');
    assert.ok([15, 11].includes(q.answer.notes.length), q.prompt.name);
    for (const n of q.answer.notes) {
      assert.ok(typeof n.step === 'string' && Number.isInteger(n.alter) && Number.isInteger(n.octave));
    }
  }
  const named = {
    major: ['自然大调', MAJOR_SEQ],
    naturalMinor: ['自然小调', NATURAL_MINOR_SEQ],
    harmonicMinor: ['和声小调', HARMONIC_MINOR_SEQ],
    melodicMinor: ['旋律小调', MELODIC_MINOR_SEQ],
  };
  for (const [cat, [suffix, seq]] of Object.entries(named)) {
    const qs = generateScaleQuestions(12, [cat]);
    assert.equal(qs.length, 12, cat);
    const roots = new Set();
    for (const q of qs) {
      const root = rootOfName(q.prompt.name);
      assert.ok(root, '无法解析根音: ' + q.prompt.name);
      roots.add(root.name);
      assert.equal(q.prompt.name, root.name + ' ' + suffix);
      assert.deepEqual(q.answer.notes.map(pitchToPc), seq.map(pc => mod12(pitchToPc(root) + pc)));
      assert.equal(q.answer.notes[0].step, root.step);
      assert.equal(q.answer.notes[0].alter, root.alter);
    }
    assert.equal(roots.size, 12, cat + ' 根音未全覆盖');
  }
  const modes = generateScaleQuestions(84, ['modes']);
  assert.equal(modes.length, 84);
  const modeNames = new Set();
  for (const q of modes) {
    const root = rootOfName(q.prompt.name);
    assert.ok(root, '无法解析根音: ' + q.prompt.name);
    const modeName = q.prompt.name.slice(root.name.length + 1);
    const seq = MODE_SEQS[modeName];
    assert.ok(seq, '未知调式 ' + modeName);
    modeNames.add(modeName);
    assert.deepEqual(q.answer.notes.map(pitchToPc), seq.map(pc => mod12(pitchToPc(root) + pc)));
  }
  assert.equal(modeNames.size, 7);
  const wusheng = generateScaleQuestions(60, ['wusheng']);
  assert.equal(wusheng.length, 60);
  const wuNames = new Set();
  for (const q of wusheng) {
    const root = rootOfName(q.prompt.name);
    assert.ok(root, '无法解析根音: ' + q.prompt.name);
    const name = q.prompt.name.slice(root.name.length + 1);
    const seq = WUSHENG_SEQS[name];
    assert.ok(seq, '未知五声调式 ' + name);
    wuNames.add(name);
    assert.equal(q.answer.notes.length, 11);
    assert.deepEqual(q.answer.notes.map(pitchToPc), seq.map(pc => mod12(pitchToPc(root) + pc)));
  }
  assert.equal(wuNames.size, 5);
  const qisheng = generateScaleQuestions(180, ['qisheng']);
  assert.equal(qisheng.length, 180);
  const qiNames = new Set();
  for (const q of qisheng) {
    const root = rootOfName(q.prompt.name);
    assert.ok(root, '无法解析根音: ' + q.prompt.name);
    const name = q.prompt.name.slice(root.name.length + 1);
    const seq = QISHENG_SEQS[name];
    assert.ok(seq, '未知七声调式 ' + name);
    qiNames.add(name);
    assert.equal(q.answer.notes.length, 15);
    assert.deepEqual(q.answer.notes.map(pitchToPc), seq.map(pc => mod12(pitchToPc(root) + pc)));
  }
  assert.equal(qiNames.size, 15);
  assert.deepEqual(generateScaleQuestions(5, []), []);
});

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const INTERVAL_NAME_SEMITONES = new Map(INTERVAL_TABLE.map(i => [i.name, i.semitones]));

test('interval 出题：24 项表、三难度范围、拼写与方向', () => {
  assert.equal(INTERVAL_TABLE.length, 24);
  const basic = new Set([1, 2, 3, 4, 5, 7, 12]);
  const entry = new Set(Array.from({ length: 12 }, (_, i) => i + 1));
  const advanced = new Set(Array.from({ length: 24 }, (_, i) => i + 1));
  const cases = [['basic', basic], ['entry', entry], ['advanced', advanced]];
  for (const [difficulty, allowed] of cases) {
    const qs = generateIntervalQuestions(20, difficulty, lcg(difficulty.length));
    assert.equal(qs.length, 20, difficulty);
    const seen = new Set();
    for (const q of qs) {
      const semi = q.prompt.semitones;
      assert.ok(allowed.has(semi), difficulty + ' 越界半音 ' + semi);
      assert.equal(q.prompt.type, 'interval');
      assert.equal(q.prompt.intervalName, [...INTERVAL_NAME_SEMITONES.entries()].find(([, s]) => s === semi)[0]);
      assert.equal(q.prompt.degree, INTERVAL_TABLE.find(i => i.semitones === semi).degree);
      assert.ok(q.prompt.direction === 'up' || q.prompt.direction === 'down');
      const root = CHORD_ROOTS.find(r => r.name === q.prompt.rootName);
      assert.ok(root, '未知根音 ' + q.prompt.rootName);
      const rootPc = mod12(LETTER_PC[root.step] + root.alter);
      assert.equal(q.prompt.rootPc, rootPc);
      const sign = q.prompt.direction === 'up' ? 1 : -1;
      const targetPc = mod12(rootPc + sign * semi);
      assert.equal(q.answer.pitchClasses.length, 2);
      for (const n of q.answer.pitchClasses) {
        assert.ok(typeof n.step === 'string' && Number.isInteger(n.alter) && n.octave === 4);
      }
      const [first, second] = q.answer.pitchClasses;
      const rootNote = q.prompt.direction === 'up' ? first : second;
      const targetNote = q.prompt.direction === 'up' ? second : first;
      assert.equal(pitchToPc(rootNote), rootPc);
      assert.equal(rootNote.step, root.step);
      assert.equal(rootNote.alter, root.alter);
      assert.equal(pitchToPc(targetNote), targetPc);
      const rootIdx = LETTERS.indexOf(root.step);
      const letter = LETTERS[(((rootIdx + sign * (q.prompt.degree - 1)) % 7) + 7) % 7];
      assert.equal(targetNote.step, letter);
      let expectedAlter = ((targetPc - LETTER_PC[letter]) % 12 + 12) % 12;
      if (expectedAlter > 6) expectedAlter -= 12;
      assert.equal(targetNote.alter, expectedAlter);
      seen.add(rootPc + ':' + semi + ':' + q.prompt.direction);
    }
    assert.equal(seen.size, 20, difficulty + ' 出现重复题');
  }
  const full = generateIntervalQuestions(576, 'advanced');
  assert.equal(full.length, 576);
  assert.equal(new Set(full.map(q => q.prompt.rootName)).size, 12);
});

test('judgeInterval：两音多重集判定（等音合并、顺序/八度无关、纯八度同音级）', () => {
  const maj3 = {
    answer: { pitchClasses: [{ step: 'C', alter: 0, octave: 4 }, { step: 'E', alter: 0, octave: 4 }] },
  };
  assert.equal(judgeInterval(maj3, [{ step: 'C', alter: 0, octave: 5 }, { step: 'E', alter: 0, octave: 4 }]), true);
  assert.equal(judgeInterval(maj3, [{ step: 'B', alter: 1, octave: 4 }, { step: 'E', alter: 0, octave: 4 }]), true);
  assert.equal(judgeInterval(maj3, [{ step: 'E', alter: 0, octave: 4 }, { step: 'C', alter: 0, octave: 4 }]), true);
  assert.equal(judgeInterval(maj3, [{ step: 'C', alter: 0, octave: 4 }, { step: 'D', alter: 0, octave: 4 }]), false);
  assert.equal(judgeInterval(maj3, [{ step: 'C', alter: 0, octave: 4 }]), false);
  assert.equal(judgeInterval(maj3, [{ step: 'C', alter: 0, octave: 4 }, { step: 'E', alter: 0, octave: 4 }, { step: 'G', alter: 0, octave: 4 }]), false);
  assert.equal(judgeInterval(maj3, null), false);
  assert.equal(judgeInterval({}, []), false);
  const octave = {
    answer: { pitchClasses: [{ step: 'C', alter: 0, octave: 4 }, { step: 'C', alter: 0, octave: 4 }] },
  };
  assert.equal(judgeInterval(octave, [{ step: 'C', alter: 0, octave: 4 }, { step: 'C', alter: 0, octave: 5 }]), true);
  assert.equal(judgeInterval(octave, [{ step: 'C', alter: 0, octave: 4 }, { step: 'D', alter: 0, octave: 4 }]), false);
});

test('judgeStaff：恰好 1 个音符且 step/alter 全等（八度不限）', () => {
  const pitch = { step: 'C', alter: 1, octave: 4 };
  assert.equal(judgeStaff(pitch, [pitch]), true);
  assert.equal(judgeStaff(pitch, [{ ...pitch, octave: 5 }]), true);
  assert.equal(judgeStaff(pitch, [{ step: 'D', alter: -1, octave: 4 }]), false);
  assert.equal(judgeStaff(pitch, [pitch, pitch]), false);
  assert.equal(judgeStaff(pitch, []), false);
  assert.equal(judgeStaff(pitch, null), false);
});

test('judgeChord：音级集合相等（无视八度/顺序/等音拼写）', () => {
  const c7 = chordTones(CHORD_ROOTS[0], CHORD_QUALITIES.find(x => x.suffix === '7'));
  assert.equal(judgeChord(c7, [
    { step: 'C', alter: 0, octave: 3 },
    { step: 'E', alter: 0, octave: 5 },
    { step: 'G', alter: 0, octave: 4 },
    { step: 'A', alter: 1, octave: 4 },
  ]), true);
  assert.equal(judgeChord(c7, [
    { step: 'C', alter: 0, octave: 4 },
    { step: 'E', alter: 0, octave: 4 },
    { step: 'G', alter: 0, octave: 4 },
  ]), false);
  assert.equal(judgeChord(c7, [
    { step: 'C', alter: 0, octave: 4 },
    { step: 'E', alter: 0, octave: 4 },
    { step: 'G', alter: 0, octave: 4 },
    { step: 'B', alter: -1, octave: 4 },
    { step: 'C', alter: 0, octave: 5 },
  ]), true);
  assert.equal(judgeChord(c7, []), false);
});

test('judgeScale：长度须相等、逐位按音级(0-11)匹配（八度不限、等音等价）', () => {
  const expected = [
    { step: 'C', alter: 0, octave: 4 },
    { step: 'D', alter: 0, octave: 4 },
    { step: 'E', alter: 0, octave: 4 },
  ];
  assert.equal(judgeScale(expected, [
    { step: 'C', alter: 0, octave: 5 },
    { step: 'D', alter: 0, octave: 6 },
    { step: 'F', alter: 0, octave: 4 },
  ]), 2);
  assert.equal(judgeScale(expected, [
    { step: 'C', alter: 1, octave: 4 },
    { step: 'D', alter: 0, octave: 4 },
    { step: 'E', alter: -1, octave: 4 },
  ]), 1);
  assert.equal(judgeScale([{ step: 'D', alter: -1, octave: 4 }], [{ step: 'C', alter: 1, octave: 4 }]), 1);
  assert.equal(judgeScale([{ step: 'G', alter: 1, octave: 4 }], [{ step: 'A', alter: -1, octave: 4 }]), 1);
  assert.equal(judgeScale(expected, expected.slice(0, 2)), 0);
  assert.equal(judgeScale(expected, null), 0);
  assert.equal(judgeScale(expected, [
    { step: 'C', alter: 0, octave: 4 },
    { step: 'D', alter: 0, octave: 4 },
    { step: 'E', alter: 0, octave: 4 },
  ]), 3);
});

test('scale 拼写：按调号拼写升降号（bA 大调无 # 号，A 大调用 G# 不用 Ab）', () => {
  const abMajor = generateScaleQuestions(12, ['major']).find(q => q.prompt.name === 'Ab 自然大调');
  assert.ok(abMajor);
  assert.deepEqual(abMajor.answer.notes.map(n => n.step + (n.alter > 0 ? '#' : n.alter < 0 ? 'b' : '')), [
    'Ab', 'Bb', 'C', 'Db', 'Eb', 'F', 'G', 'Ab', 'G', 'F', 'Eb', 'Db', 'C', 'Bb', 'Ab',
  ]);
  assert.equal(abMajor.answer.notes.some(n => n.alter > 0), false);
  const aMajor = generateScaleQuestions(12, ['major']).find(q => q.prompt.name === 'A 自然大调');
  assert.ok(aMajor);
  assert.deepEqual(aMajor.answer.notes.map(n => n.step + (n.alter > 0 ? '#' : n.alter < 0 ? 'b' : '')), [
    'A', 'B', 'C#', 'D', 'E', 'F#', 'G#', 'A', 'G#', 'F#', 'E', 'D', 'C#', 'B', 'A',
  ]);
  const eMajor = generateScaleQuestions(12, ['major']).find(q => q.prompt.name === 'E 自然大调');
  assert.ok(eMajor);
  assert.deepEqual(eMajor.answer.notes.slice(0, 7).map(n => n.step + (n.alter > 0 ? '#' : n.alter < 0 ? 'b' : '')), [
    'E', 'F#', 'G#', 'A', 'B', 'C#', 'D#',
  ]);
});

test('recognize 生成：音程/三和弦/四和弦形状与音域', () => {
  const intervalQs = generateRecognizeQuestions(20, 'interval', 'advanced', lcg(101));
  assert.equal(intervalQs.length, 20);
  const seen = new Set();
  for (const q of intervalQs) {
    assert.equal(q.prompt.type, 'recognize');
    assert.equal(q.prompt.sub, 'interval');
    assert.equal(q.prompt.notes.length, 2);
    assert.equal(q.answer.kind, 'interval');
    const [lo, hi] = q.prompt.notes;
    assert.ok(pitchToMidi(lo) >= 60 && pitchToMidi(lo) <= 84);
    assert.ok(pitchToMidi(hi) >= 60 && pitchToMidi(hi) <= 84);
    assert.ok(pitchToMidi(hi) > pitchToMidi(lo));
    const item = INTERVAL_TABLE.find((i) => i.name === q.answer.intervalName);
    assert.ok(item);
    assert.equal(pitchToMidi(hi) - pitchToMidi(lo), item.semitones);
    assert.equal(judgeRecognize(q, q.answer), true);
    seen.add(q.answer.intervalName);
  }
  assert.ok(seen.size > 1);

  const triadQs = generateRecognizeQuestions(48, 'triad', 'basic', lcg(102));
  assert.equal(triadQs.length, 48);
  const triadSymbols = new Set();
  for (const q of triadQs) {
    assert.equal(q.prompt.type, 'recognize');
    assert.equal(q.prompt.sub, 'triad');
    assert.equal(q.prompt.notes.length, 3);
    assert.equal(q.answer.kind, 'chord');
    for (const n of q.prompt.notes) {
      assert.ok(pitchToMidi(n) >= 60 && pitchToMidi(n) <= 84);
    }
    for (let i = 1; i < q.prompt.notes.length; i++) {
      assert.ok(pitchToMidi(q.prompt.notes[i]) > pitchToMidi(q.prompt.notes[i - 1]));
    }
    triadSymbols.add(q.answer.symbol);
  }
  assert.equal(triadSymbols.size, 48);

  const seventhQs = generateRecognizeQuestions(60, 'seventh', 'basic', lcg(103));
  assert.equal(seventhQs.length, 60);
  const seventhSymbols = new Set();
  for (const q of seventhQs) {
    assert.equal(q.prompt.sub, 'seventh');
    assert.equal(q.prompt.notes.length, 4);
    for (const n of q.prompt.notes) {
      assert.ok(pitchToMidi(n) >= 60 && pitchToMidi(n) <= 84);
    }
    seventhSymbols.add(q.answer.symbol);
  }
  assert.equal(seventhSymbols.size, 60);
});

test('deriveRecognizeAnswer 推导与别名规范化', () => {
  const n = (step, alter, octave) => ({ step, alter, octave });
  assert.deepEqual(deriveRecognizeAnswer([n('C', 0, 4), n('E', 0, 4)]).answer, { kind: 'interval', intervalName: '大三度' });
  assert.deepEqual(deriveRecognizeAnswer([n('C', 0, 4), n('E', -1, 4)]).answer, { kind: 'interval', intervalName: '小三度' });
  assert.deepEqual(deriveRecognizeAnswer([n('C', 0, 4), n('E', 0, 4), n('G', 0, 4)]).answer, { kind: 'chord', symbol: 'C', nameZh: '大三' });
  assert.deepEqual(deriveRecognizeAnswer([n('C', 0, 4), n('E', -1, 4), n('G', -1, 4), n('B', -1, 4)]).answer, { kind: 'chord', symbol: 'Cø7', nameZh: '半减七' });
  assert.deepEqual(deriveRecognizeAnswer([n('C', 0, 4), n('E', 0, 4), n('G', 0, 4), n('B', -1, 4)]).answer, { kind: 'chord', symbol: 'C7', nameZh: '属七' });
  assert.equal(deriveRecognizeAnswer([n('C', 0, 4), n('C', 1, 4), n('D', 0, 4)]).ok, false);
  assert.equal(deriveRecognizeAnswer([n('C', 0, 4)]).reason, 'CLUSTER_SIZE');
  assert.equal(deriveRecognizeAnswer([n('C', 0, 4), n('E', 0, 4), n('G', 0, 4), n('B', 0, 4), n('D', 0, 5)]).reason, 'CLUSTER_SIZE');
  assert.equal(normalizeChordSymbol('Cmaj7'), 'C△7');
  assert.equal(normalizeChordSymbol('Cm7b5'), 'Cø7');
  assert.equal(normalizeChordSymbol('Cdim7'), 'C°7');
  assert.equal(normalizeChordSymbol('Cdim'), 'C°');
  assert.equal(normalizeChordSymbol('Caug'), 'C+');
  assert.equal(normalizeChordSymbol('C7'), 'C7');
});

test('judgeRecognize 判定：interval 精确相等、chord 接受别名', () => {
  const intervalQ = generateRecognizeQuestions(1, 'interval', 'basic', lcg(104))[0];
  assert.equal(judgeRecognize(intervalQ, { kind: 'interval', intervalName: intervalQ.answer.intervalName }), true);
  assert.equal(judgeRecognize(intervalQ, { kind: 'interval', intervalName: intervalQ.answer.intervalName + 'x' }), false);
  assert.equal(judgeRecognize(intervalQ, null), false);
  const q = { prompt: { type: 'recognize', sub: 'seventh' }, answer: { kind: 'chord', symbol: 'C△7' } };
  assert.equal(judgeRecognize(q, { kind: 'chord', symbol: 'Cmaj7' }), true);
  assert.equal(judgeRecognize(q, { kind: 'chord', symbol: 'C7' }), false);
  const half = { prompt: { type: 'recognize', sub: 'seventh' }, answer: { kind: 'chord', symbol: 'Cø7' } };
  assert.equal(judgeRecognize(half, { kind: 'chord', symbol: 'Cm7b5' }), true);
  const dim = { prompt: { type: 'recognize', sub: 'triad' }, answer: { kind: 'chord', symbol: 'C°' } };
  assert.equal(judgeRecognize(dim, { kind: 'chord', symbol: 'Cdim' }), true);
});

