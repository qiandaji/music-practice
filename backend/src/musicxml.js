import { XMLParser } from 'fast-xml-parser';
import { deriveRecognizeAnswer, pitchToMidi } from './music.js';

function asArray(v) {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

export function parseMusicXml(xml) {
  if (typeof xml !== 'string' || !xml.trim()) {
    throw Object.assign(new Error('XML 内容不能为空'), { status: 400 });
  }
  let doc;
  try {
    doc = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      allowBooleanAttributes: true,
      parseTagValue: false,
      trimValues: true,
    }).parse(xml);
  } catch {
    throw Object.assign(new Error('XML 解析失败'), { status: 400 });
  }
  const score = doc?.['score-partwise'];
  if (!score) {
    throw Object.assign(new Error('仅支持 score-partwise 格式的 MusicXML'), { status: 400 });
  }
  const parts = asArray(score.part);
  if (parts.length === 0) {
    throw Object.assign(new Error('未找到 part'), { status: 400 });
  }
  const measures = asArray(parts[0].measure);
  const clusters = [];
  let onset = 0;
  let current = null;
  const flush = () => {
    if (current && current.notes.length > 0) clusters.push(current);
    current = null;
  };
  const addNote = (pitch) => {
    if (!current) current = { onset, notes: [] };
    current.notes.push({
      step: pitch.step,
      alter: Number(pitch.alter ?? 0),
      octave: Number(pitch.octave),
    });
  };

  for (const measure of measures) {
    for (const [key, value] of Object.entries(measure)) {
      if (key.startsWith('@_') || key === '#text') continue;
      if (key === 'backup') {
        flush();
        onset -= Number(value.duration ?? 0);
        continue;
      }
      if (key === 'forward') {
        flush();
        onset += Number(value.duration ?? 0);
        continue;
      }
      if (key !== 'note') continue;
      for (const note of asArray(value)) {
        if (note.grace !== undefined) continue;
        const duration = Number(note.duration ?? 0);
        if (note.rest !== undefined) {
          flush();
          onset += duration;
          continue;
        }
        const isChord = note.chord !== undefined && note.chord !== null;
        if (!isChord) flush();
        if (note.pitch) addNote(note.pitch);
        if (!isChord) onset += duration;
      }
    }
  }
  flush();

  const candidates = [];
  let skipped = 0;
  for (const cluster of clusters) {
    const notes = [...cluster.notes].sort((a, b) => pitchToMidi(a) - pitchToMidi(b));
    const deduped = [];
    for (const n of notes) {
      const last = deduped[deduped.length - 1];
      if (!last || last.step !== n.step || last.alter !== n.alter || last.octave !== n.octave) {
        deduped.push(n);
      }
    }
    if (deduped.length < 2 || deduped.length > 4) {
      skipped++;
      continue;
    }
    const sub = deduped.length === 2 ? 'interval' : deduped.length === 3 ? 'triad' : 'seventh';
    const derived = deriveRecognizeAnswer(deduped);
    const candidate = {
      type: sub,
      notes: deduped,
      ok: derived.ok,
    };
    if (derived.ok) {
      candidate.answer = derived.answer;
      candidate.prompt = { type: 'recognize', sub, notes: deduped, clef: pitchToMidi(deduped[0]) < 60 ? 'bass' : 'treble' };
    } else {
      candidate.answer = null;
      candidate.prompt = null;
      candidate.reason = derived.reason;
    }
    candidates.push(candidate);
  }
  return { candidates, skipped };
}
