import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHORD_ROOTS, CHORD_QUALITIES, chordTones, chordSymbolFor,
  generateStaffQuestions, generateChordQuestions, generateSightQuestion,
  pitchToMidi, pitchToPc, judgeStaff, judgeChord, judgeSight,
  RANGE,
} from '../src/music.js';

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

test('chord 出题：去重、答案 pitchClasses 合法', () => {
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
});

test('sight 出题：范围、调式、4/4、首尾主音、邻音<=八度', () => {
  const settings = { tonic: 'G', mode: 'major', measures: 8 };
  const [q] = generateSightQuestion(settings);
  const p = q.prompt;
  assert.equal(p.type, 'melody');
  assert.equal(p.keyName, 'G 大调');
  assert.equal(p.keySignature, 'G');
  assert.equal(p.timeSignature, '4/4');
  assert.equal(p.measures.length, 8);
  const answer = q.answer.notes;
  assert.ok(answer.length > 0);
  const tonicPc = pitchToPc(answer[0]);
  assert.equal(pitchToPc(answer[answer.length - 1]), tonicPc);
  let prev = null;
  for (let m = 0; m < p.measures.length; m++) {
    const me = p.measures[m];
    assert.equal(me.number, m);
    let beats = 0;
    for (const n of me.notes) {
      beats += n.duration === 'q' ? 1 : n.duration === 'h' ? 2 : 0.5;
      const midi = pitchToMidi(n.pitch);
      assert.ok(midi >= RANGE.minMidi && midi <= RANGE.maxMidi, 'midi 越界 ' + midi);
      assert.ok([0, 2, 4, 6, 7, 9, 11].includes(pitchToPc(n.pitch)), '不在 G 大调内');
      if (prev !== null) assert.ok(Math.abs(midi - prev) <= 12, '邻音超过八度');
      prev = midi;
    }
    assert.equal(beats, 4);
  }
  // 答案与提示一致
  let i = 0;
  for (const me of p.measures) {
    for (const n of me.notes) {
      assert.deepEqual(n.pitch, answer[i]);
      i++;
    }
  }
  assert.equal(i, answer.length);
});

test('sight 所有 13 个主音 x 2 调式可生成且合法', () => {
  const tonics = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  for (const tonic of tonics) {
    for (const mode of ['major', 'minor']) {
      const [q] = generateSightQuestion({ tonic, mode, measures: 4 });
      const notes = q.answer.notes;
      const scalePcs = new Set();
      for (const n of notes) scalePcs.add(pitchToPc(n));
      assert.ok(scalePcs.size >= 1);
      const first = pitchToPc(notes[0]);
      assert.equal(pitchToPc(notes[notes.length - 1]), first);
    }
  }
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

test('judgeSight：按位置逐个比较，返回正确数', () => {
  const notes = [
    { step: 'G', alter: 0, octave: 4 },
    { step: 'A', alter: 0, octave: 4 },
    { step: 'B', alter: 0, octave: 4 },
  ];
  assert.equal(judgeSight(notes, [
    { step: 'G', alter: 0, octave: 4 },
    { step: 'C', alter: 0, octave: 5 },
  ]), 1);
  assert.equal(judgeSight(notes, null), 0);
  assert.equal(judgeSight(notes, notes.slice(0, 2)), 2);
  assert.equal(judgeSight(
    [{ step: 'A', alter: 0, octave: 4 }],
    [{ step: 'A', alter: 0, octave: 5 }],
  ), 1);
  assert.equal(judgeSight(
    [{ step: 'A', alter: 0, octave: 4 }],
    [{ step: 'C', alter: 0, octave: 5 }],
  ), 0);
});