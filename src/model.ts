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
