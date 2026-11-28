import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHORD_ROOTS, CHORD_QUALITIES, chordTones, chordSymbolFor,
  generateStaffQuestions, generateChordQuestions,
  pitchToMidi, pitchToPc, judgeStaff, judgeChord,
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

test('staff 难度：basic/entry 单音范围、advanced 原位三和弦', () => {
  for (const [difficulty, min, max] of [['basic', 59, 84], ['entry', 53, 89]]) {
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
  const qs = generateStaffQuestions(20, 'advanced');
  assert.equal(qs.length, 20);
  const keys = new Set();
  for (const q of qs) {
    assert.equal(q.prompt.type, 'chord');
    assert.equal(q.prompt.notes.length, 3);
    assert.equal(q.answer.notes.length, 3);
    const mids = q.prompt.notes.map(pitchToMidi);
    assert.ok(mids[0] >= 53 && mids[0] <= 81, '根音越界 ' + mids[0]);
    assert.ok(mids[2] <= 89, '最高音越界 ' + mids[2]);
    assert.equal(q.prompt.clef, mids[0] >= 60 ? 'treble' : 'bass');
    const pcs = q.answer.notes.map(pitchToPc);
    const third = (pcs[1] - pcs[0] + 12) % 12;
    const fifth = (pcs[2] - pcs[0] + 12) % 12;
    assert.ok([3, 4].includes(third), '三音间隔 ' + third);
    assert.ok([6, 7, 8].includes(fifth), '五音间隔 ' + fifth);
    keys.add(pcs[0] + ':' + third + ':' + fifth);
  }
  assert.equal(keys.size, 20);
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
