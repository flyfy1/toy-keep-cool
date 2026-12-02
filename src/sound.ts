// Keep Cool's sound (spec section 6), synthesised with the shared AudioEngine. Starting recipes: nobody has listened
// to them on a phone yet. Paper and bamboo, a clay lid; nothing metal.
import { audio } from './engine/AudioEngine'
import { haptic } from './engine/juice'

/** silent while hidden, and in the scripted stills */
const STILL = new URLSearchParams(location.search).has('shot')
const quiet = () => STILL || document.hidden

export const sound = {
  unlock() {
    if (!STILL) audio.unlock()
  },
  prewarm() {
    if (!STILL) audio.prewarm()
  },
  /** a pleat pair opened or closed: a 4 ms click at 2.4 kHz, a little higher with each pair while opening */
  tick(pairs: number, opening: boolean) {
    if (quiet()) return
    const f = 2400 * (opening ? Math.pow(1.03, pairs) : 1)
    audio.noise({ dur: 0.004 + 0.004, gain: 0.05, filter: 'bandpass', freq: f, q: 3 })
    haptic(3)
  },
  /** 唰: the remaining ticks over 60 to 150 ms, on a noise swept from 1 to 5 kHz */
  snap(remaining: number) {
    if (quiet()) return
    audio.noise({ dur: 0.12, gain: 0.12, filter: 'bandpass', freq: 1000, freqEnd: 5000, q: 1.2, attack: 0.01 })
    const span = 0.06 + Math.min(1, remaining / 14) * 0.09
    for (let i = 0; i < remaining; i++) audio.noise({ dur: 0.006, gain: 0.04, filter: 'bandpass', freq: 2400 * Math.pow(1.03, i), q: 3, delay: (span * i) / Math.max(1, remaining) })
    haptic(12)
  },
  /** 啪: the ticks in 80 ms, then a 25 ms burst low-passed at 1.8 kHz and a 90 Hz thump */
  slap(remaining: number) {
    if (quiet()) return
    for (let i = 0; i < remaining; i++) audio.noise({ dur: 0.006, gain: 0.04, filter: 'bandpass', freq: 2400, q: 3, delay: (0.08 * i) / Math.max(1, remaining) })
    audio.noise({ dur: 0.025, gain: 0.5, filter: 'lowpass', freq: 1800, delay: 0.08 })
    audio.tone({ freq: 90, freqEnd: 60, dur: 0.06, gain: 0.45, delay: 0.08 })
    haptic(12)
  },
  /** one half-stroke of air: noise low-passed at 500 Hz, its gain following the fan's speed */
  wave(s: number) {
    if (quiet()) return
    audio.noise({ dur: 0.15, gain: 0.08 + 0.22 * s, filter: 'lowpass', freq: 500, attack: 0.04 })
  },
  tagLand() {
    if (quiet()) return
    audio.noise({ dur: 0.015, gain: 0.03, filter: 'highpass', freq: 2500 })
  },
  tagLeave() {
    if (quiet()) return
    for (let i = 0; i < 4; i++) audio.noise({ dur: 0.008, gain: 0.03, filter: 'bandpass', freq: 3000, q: 1, delay: i * 0.03 })
  },
  /** the clay lid: 12 Hz clicks at 1.5 kHz, one call per click */
  lid() {
    if (quiet()) return
    audio.noise({ dur: 0.01, gain: 0.02, filter: 'bandpass', freq: 1500, q: 4 })
  },
}
