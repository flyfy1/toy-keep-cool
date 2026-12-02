// Keep Cool / 莫生气: the fan's opening model (spec section 3). Pure arithmetic, no DOM, so test/model.test.ts runs
// it under `node --test`.
//
// One number, θ (0 to 140): the angle between the two guards. The left guard never moves; the fan opens one pleat
// pair at a time from the left, each pair fully before the next starts. The writing runs left to right across the
// leaf, so the wedge shows the left θ / 140 of it and the words appear in reading order.

/** pleat pairs (15 ribs) */
export const PAIRS = 14
/** degrees one pair opens to */
export const PAIR_DEG = 10
/** fully open (degrees) */
export const FULL = PAIRS * PAIR_DEG
/** the fixed left guard, degrees from straight up (negative is to the left) */
export const LEFT = -70

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

/** openness of pair j (1 at the fixed guard, 14 at the travelling guard), 0..1 */
export function pairOpen(theta: number, j: number): number {
  return clamp((theta - PAIR_DEG * (j - 1)) / PAIR_DEG, 0, 1)
}

/** how many pairs are fully open */
export function pairsOpen(theta: number): number {
  return Math.floor(clamp(theta, 0, FULL) / PAIR_DEG + 1e-9)
}

/** the θ at which glyph g of m (1-based) is complete: 140 g / m − 6 */
export function glyphAt(g: number, m: number): number {
  return (FULL * g) / m - 6
}

/** the glyphs of a leaf, by code point (a space counts as a glyph) */
export function glyphsOf(text: string): string[] {
  return Array.from(text)
}

/** how many glyphs are complete at θ */
export function complete(theta: number, m: number): number {
  let n = 0
  for (let g = 1; g <= m; g++) if (theta >= glyphAt(g, m) - 1e-9) n = g
  return n
}

/** the words showing at θ: the complete glyphs, trailing spaces dropped */
export function showing(theta: number, glyphs: string[]): string {
  return glyphs.slice(0, complete(theta, glyphs.length)).join('').replace(/\s+$/, '')
}

/** the length of a leaf's half: the first word if the leaf has a space, otherwise ceil(m / 2); 0 for one glyph */
export function halfLen(glyphs: string[]): number {
  const m = glyphs.length
  if (m <= 1) return 0
  const sp = glyphs.indexOf(' ')
  if (sp > 0) return sp
  return Math.ceil(m / 2)
}

/** the half window [from, to): opens when glyph h is complete, closes when the next glyph that is not a space is */
export function halfWindow(glyphs: string[]): { h: number; from: number; to: number; half: string } | null {
  const h = halfLen(glyphs)
  const m = glyphs.length
  if (!h || h >= m) return null
  let next = h + 1
  while (next <= m && glyphs[next - 1] === ' ') next++
  if (next > m) return null
  return { h, from: glyphAt(h, m), to: glyphAt(next, m), half: glyphs.slice(0, h).join('') }
}

// ---------------------------------------------------------------- where the writing sits (lead's gate, 2026-12-03)
//
// Calligraphy on a real fan stays close to upright, so the characters sit in the upper band, spread less than the
// full leaf, and lean with the leaf by at most TILT degrees. With that layout a glyph is complete when the leaf has
// opened past its right-most corner, so the thresholds come from the glyph boxes, not from 140 g / m − 6 (which the
// opening table above still documents). The half window opens when the half's last glyph is complete and closes
// when any corner of the next glyph would show beside the travelling guard.

/** the most a character leans from vertical (degrees) */
export const TILT = 22
/** how much of the leaf the travelling guard covers beside θ (degrees) */
export const GUARD_COVER = 2.5
/** the writing stays between these radii (the pasted edges are 3 px) */
const R_TOP = 183
const R_FOOT = 86

export interface GlyphBox {
  /** where it sits (fan degrees from straight up), how much it leans, the angles of its left- and right-most corners */
  p: number
  t: number
  amin: number
  amax: number
  /** its centre, about the pivot */
  x: number
  y: number
}

/** glyph boxes for a leaf. `widestAt(size)` is the widest Latin glyph's advance at that font size (unused for CJK). */
export function layoutGlyphs(glyphs: string[], latin: boolean, widestAt: (size: number) => number): { size: number; rc: number; boxes: GlyphBox[] } {
  const m = glyphs.length
  // CJK: characters spread round the pivot, each leaning with the leaf by at most TILT
  const A = m <= 1 ? 0 : m === 2 ? 24 : m === 3 ? 42 : m === 4 ? 48 : 56
  const step = m > 1 ? (2 * A) / (m - 1) : 0
  // Latin: a word is set along a flatter arc (radius RT about a point below the pivot), so neighbouring letters stay
  // parallel enough to read as a word and the outer ones lean at most TILT
  const RT = 330
  const LSP = m > 1 ? Math.min(62, (RT * 2 * TILT * Math.PI) / 180 / (m - 1)) : 0
  const phiStep = (LSP / RT) * (180 / Math.PI)
  let rc = 150
  let size: number
  let hw: number
  let hh: number
  if (latin) {
    const w52 = Math.max(1, widestAt(52))
    size = Math.max(16, Math.min(50, Math.floor((52 * (LSP || 60) * 0.92) / w52)))
    hw = (w52 * size) / 52 / 2
    hh = size * 0.36
  } else {
    size = m <= 2 ? 64 : m === 3 ? 58 : 50
    hw = hh = size * 0.47
  }
  const centre = (i: number, rc: number): [number, number, number, number] => {
    if (latin) {
      const ph = (i - (m - 1) / 2) * phiStep
      const r = (ph * Math.PI) / 180
      const x = RT * Math.sin(r)
      const y = -rc + RT * (1 - Math.cos(r))
      return [x, y, bearing(0, 0, x, y), ph]
    }
    const p = -A + i * step
    const pr = (p * Math.PI) / 180
    return [rc * Math.sin(pr), -rc * Math.cos(pr), p, clamp(p, -TILT, TILT)]
  }
  const place = (rc: number) => {
    let rMax = 0
    let rMin = 1e9
    const boxes = glyphs.map((_, i) => {
      const [cx, cy, p, t] = centre(i, rc)
      const tr = (t * Math.PI) / 180
      let amin = 180
      let amax = -180
      for (const sx of [-hw, hw])
        for (const sy of [-hh, hh]) {
          const x = cx + sx * Math.cos(tr) - sy * Math.sin(tr)
          const y = cy + sx * Math.sin(tr) + sy * Math.cos(tr)
          const a = bearing(0, 0, x, y)
          amin = Math.min(amin, a)
          amax = Math.max(amax, a)
          rMax = Math.max(rMax, Math.hypot(x, y))
          rMin = Math.min(rMin, Math.hypot(x, y))
        }
      return { x: cx, y: cy, p, t, amin, amax }
    })
    return { boxes, rMax, rMin }
  }
  let r = place(rc)
  for (let i = 0; i < 20 && r.rMax > R_TOP && r.rMin > R_FOOT; i++) r = place((rc -= 1.5))
  return { size, rc, boxes: r.boxes }
}

/** the half window from the glyph boxes, in θ */
export function halfFromBoxes(glyphs: string[], boxes: GlyphBox[]): { h: number; from: number; to: number; half: string } | null {
  const h = halfLen(glyphs)
  const m = glyphs.length
  if (!h || h >= m) return null
  let n = h
  while (n < m && glyphs[n] === ' ') n++
  if (n >= m) return null
  const from = boxes[h - 1].amax - LEFT + 0.5
  const to = boxes[n].amin - LEFT + GUARD_COVER
  if (to - from < 4) return null
  return { h, from, to, half: glyphs.slice(0, h).join('') }
}

/** a gust's strength from the wave's speed (px/s) */
export function gustStrength(speed: number): number {
  return clamp(speed / 900, 0.2, 1)
}

/** the smallest signed difference between two angles (radians), in (−π, π] */
export function angleDelta(a: number, b: number): number {
  let d = a - b
  while (d > Math.PI) d -= 2 * Math.PI
  while (d <= -Math.PI) d += 2 * Math.PI
  return d
}

/** a pointer's angle about the pivot, in degrees measured clockwise from straight up (screen coordinates, y down) */
export function bearing(px: number, py: number, x: number, y: number): number {
  return (Math.atan2(x - px, py - y) * 180) / Math.PI
}

/** the ticks between two θ: pair boundaries crossed (every 10 degrees), signed */
export function ticksBetween(a: number, b: number): number {
  return pairsOpen(b) - pairsOpen(a)
}

/** mulberry32 */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
