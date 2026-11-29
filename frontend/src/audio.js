// Web Audio 钢琴音合成：基频 + 泛音叠加 + 快起音短包络，无外部音频资源
let ctx = null

export function ensureAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (AC) ctx = new AC()
  }
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

const PARTIAL_GAINS = [0.6, 0.25, 0.12, 0.06]

function schedulePianoNote(ac, midi, t, dur) {
  if (!Number.isFinite(midi)) return
  const freq = 440 * Math.pow(2, (midi - 69) / 12)
  PARTIAL_GAINS.forEach((amp, i) => {
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = 'triangle'
    osc.frequency.value = freq * (i + 1)
    const attack = 0.005
    const decay = Math.max(dur / (i + 1), attack * 2)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(amp, t + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decay)
    osc.connect(gain)
    gain.connect(ac.destination)
    osc.start(t)
    osc.stop(t + dur + 0.05)
  })
}

export function playNote(midi, dur = 0.9) {
  const ac = ensureAudio()
  if (!ac) return
  schedulePianoNote(ac, midi, ac.currentTime, dur)
}

export function playChord(midis, dur = 0.9) {
  const ac = ensureAudio()
  if (!ac) return
  const t = ac.currentTime
  for (const midi of midis) schedulePianoNote(ac, midi, t, dur)
}
