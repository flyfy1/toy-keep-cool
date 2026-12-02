// Keep Cool: the baked sprites (spec section 4). Everything is matt: rice paper, bamboo, wool felt, unglazed clay,
// seed shells. Lamp light from the upper left. Each bake takes S, device px per design unit.
//
// Fan coordinates: the pivot is the origin, angles are degrees clockwise from straight up, a point at radius r and
// angle a is (r sin a, −r cos a). The leaf is baked fully open, once per leaf, with its pleats (lit and shaded
// faces, valley and ridge lines) on top of the ink, so the characters change tone at every fold.
import { FULL, LEFT, PAIRS, PAIR_DEG, rng } from './model'

export interface Spr {
  c: HTMLCanvasElement
  /** size in design units (the canvas is this times S) */
  w: number
  h: number
  /** the anchor inside the sprite, design units from its top left */
  ox: number
  oy: number
}

const mk = (w: number, h: number, S: number) => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w * S))
  c.height = Math.max(1, Math.ceil(h * S))
  const g = c.getContext('2d')!
  g.scale(S, S)
  return { c, g }
}

export const R_OUT = 190
export const R_IN = 76
export const R_GUARD = 196
export const rad = (d: number) => (d * Math.PI) / 180
/** canvas arc angle of a fan angle */
const ca = (a: number) => rad(a) - Math.PI / 2
export const polar = (r: number, a: number): [number, number] => [r * Math.sin(rad(a)), -r * Math.cos(rad(a))]

/** an annular sector from angle a0 to a1 (fan degrees) */
export function sector(g: CanvasRenderingContext2D, a0: number, a1: number, r0: number, r1: number) {
  g.beginPath()
  g.arc(0, 0, r1, ca(a0), ca(a1))
  g.arc(0, 0, r0, ca(a1), ca(a0), true)
  g.closePath()
}

// ---------------------------------------------------------------- the leaf

export type LeafKind = 'cjk' | 'ja' | 'latin'
/** the brush face shipped with the toy (Ma Shan Zheng, OFL, subset to the zh leaves); system kai faces after it */
export const BRUSH = 'FanBrush'

export function leafKind(glyphs: string[], ja: boolean): LeafKind {
  const cjk = glyphs.some((c) => /[぀-ヿ㐀-鿿豈-﫿]/.test(c))
  if (!cjk) return 'latin'
  return ja || glyphs.some((c) => /[぀-ヿ]/.test(c)) ? 'ja' : 'cjk'
}

function fontFor(kind: LeafKind, size: number) {
  if (kind === 'cjk') return `${size}px "${BRUSH}", "Kaiti SC", "STKaiti", "KaiTi", "Kaiti", "BiauKai", "Songti SC", "STSong", "Noto Serif SC", "Noto Serif CJK SC", "Source Han Serif SC", serif`
  if (kind === 'ja') return `600 ${size}px "Klee", "YuKyokasho", "Yu Kyokasho", "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif`
  return `italic 700 ${size}px Georgia, "Times New Roman", "Noto Serif", serif`
}

/** the baked leaf's box, design units about the pivot */
export const LEAF_BOX = { x0: -184, y0: -196, w: 368, h: 176 }

/** the centre radius of the writing */
const RC = 148

/**
 * Where each glyph sits. Glyph g of m is complete at θ = 140 g / m − 6 (model.ts), so its right edge is put exactly
 * there: its centre is that angle less δ, the half-width it subtends at its lowest point (an upright character is
 * widest in angle at its foot). Spacing stays even (140 / m), and the next glyph's ink starts as late as it can, so a
 * fan stopped in the half window shows the half and nothing of the next character (θ = 110 shows 莫生, not a sliver
 * of 气).
 */
export function glyphLayout(glyphs: string[], kind: LeafKind, measure: (font: string, ch: string) => number) {
  const m = glyphs.length
  let size: number
  let halfW: number
  let foot: number
  if (kind === 'latin') {
    // a heavy serif italic, as big as the narrowest slot allows
    const slot = RC * rad(FULL / m) * 0.84
    size = 52
    const widest = Math.max(1, ...glyphs.map((ch) => measure(fontFor(kind, size), ch)))
    size = Math.max(16, Math.min(52, Math.floor((size * slot) / widest)))
    halfW = (widest * size) / 52 / 2
    foot = RC - size * 0.36
  } else {
    size = m <= 2 ? 66 : m === 3 ? 60 : 50
    halfW = size * 0.47
    foot = RC - size * 0.47
  }
  const delta = (Math.atan(halfW / foot) * 180) / Math.PI + 0.5
  // the left guard covers about 3 degrees of the leaf
  const CLEAR = 3
  if (FULL / m - 6 - 2 * delta >= CLEAR) return { size, angles: glyphs.map((_, i) => LEFT + (FULL * (i + 1)) / m - 6 - delta) }
  // a long Latin leaf (KEEP COOL): the first slot is too narrow for an upright letter, so the letters are spread
  // evenly between the guards instead; each lands a few degrees after its nominal threshold, never before it
  const step = (FULL - 2 * CLEAR - 2 * delta) / Math.max(1, m - 1)
  return { size, angles: glyphs.map((_, i) => LEFT + CLEAR + delta + i * step) }
}

function inkLayer(glyphs: string[], kind: LeafKind, S: number, R: () => number) {
  const { c, g } = mk(LEAF_BOX.w, LEAF_BOX.h, S)
  g.translate(-LEAF_BOX.x0, -LEAF_BOX.y0)
  const lay = glyphLayout(glyphs, kind, (font, ch) => {
    g.font = font
    return g.measureText(ch).width
  })
  const size = lay.size
  g.font = fontFor(kind, size)
  g.fillStyle = '#1E1A16'
  g.textAlign = 'center'
  g.textBaseline = kind === 'latin' ? 'alphabetic' : 'middle'
  const frames: { a: number; w: number }[] = []
  glyphs.forEach((ch, i) => {
    if (ch === ' ') return
    const a = lay.angles[i]
    g.save()
    g.rotate(rad(a))
    g.translate(0, -RC)
    // a brush hand is not a typesetter: each character leans and sits a little differently
    g.rotate((R() - 0.5) * 0.07)
    // a loaded brush: the face's strokes, filled and thickened a little
    g.lineJoin = 'round'
    g.strokeStyle = '#1E1A16'
    g.lineWidth = kind === 'latin' ? size * 0.02 : size * 0.04
    const dx = kind === 'latin' ? 0 : (R() - 0.5) * 2
    const dy = kind === 'latin' ? size * 0.34 : (R() - 0.5) * 3
    g.fillText(ch, dx, dy)
    g.strokeText(ch, dx, dy)
    g.restore()
    frames.push({ a, w: g.measureText(ch).width })
  })
  // dry brush: three or four paper hairlines through each character, along the brush's travel, and a few broken ends
  g.globalCompositeOperation = 'destination-out'
  for (const f of frames) {
    g.save()
    g.rotate(rad(f.a))
    g.translate(0, -RC)
    // three or four hairlines, close together, as one dry stroke would leave them: they show only where there is ink
    const n = 3 + Math.floor(R() * 2)
    const tilt = (R() - 0.5) * 0.3 - 0.12
    const band = (R() - 0.5) * size * 0.35
    const L = size * (0.5 + R() * 0.3)
    const x0 = (R() - 0.5) * size * 0.2 - L / 2
    for (let k = 0; k < n; k++) {
      const off = band + (k - (n - 1) / 2) * 1.6 + (R() - 0.5) * 0.6
      g.save()
      g.rotate(tilt)
      g.beginPath()
      const s0 = x0 + R() * L * 0.25
      g.moveTo(s0, off)
      g.quadraticCurveTo(x0 + L / 2, off + (R() - 0.5) * 1.5, x0 + L * (0.75 + R() * 0.25), off + (R() - 0.5) * 1.2)
      g.strokeStyle = `rgba(0,0,0,${0.5 + R() * 0.3})`
      g.lineWidth = 0.45 + R() * 0.25
      g.setLineDash([L * (0.3 + R() * 0.4), 1.5 + R() * 2.5, L * 0.25, 2])
      g.stroke()
      g.restore()
    }
    g.restore()
  }
  g.setLineDash([])
  // the paper's tooth through the ink
  for (let i = 0; i < 900; i++) {
    const a = LEFT + R() * FULL
    const r = RC - size * 0.6 + R() * size * 1.2
    const [x, y] = polar(r, a)
    g.fillStyle = `rgba(0,0,0,${0.12 + R() * 0.25})`
    g.fillRect(x, y, 0.5 + R() * 0.6, 0.5 + R() * 0.6)
  }
  // ink is not flat: thinner where the brush ran dry, so a soft lighter wash over some of it
  g.globalCompositeOperation = 'source-atop'
  for (let i = 0; i < 26; i++) {
    const a = LEFT + R() * FULL
    const r = RC + (R() - 0.5) * size
    const [x, y] = polar(r, a)
    const rr = 6 + R() * 14
    const rg = g.createRadialGradient(x, y, 0, x, y, rr)
    rg.addColorStop(0, 'rgba(92,80,66,0.35)')
    rg.addColorStop(1, 'rgba(92,80,66,0)')
    g.fillStyle = rg
    g.fillRect(x - rr, y - rr, rr * 2, rr * 2)
  }
  g.globalCompositeOperation = 'source-over'
  return c
}

/** a red seal: four abstract strokes cut in white (not characters, not anyone's seal) */
function seal(g: CanvasRenderingContext2D, R: () => number) {
  const s = 14
  g.save()
  g.beginPath()
  // a slightly uneven square: a stamp, not a printed box
  g.moveTo(-s / 2 + R() * 0.4, -s / 2)
  g.lineTo(s / 2, -s / 2 + R() * 0.4)
  g.lineTo(s / 2 - R() * 0.4, s / 2)
  g.lineTo(-s / 2, s / 2 - R() * 0.3)
  g.closePath()
  g.fillStyle = 'rgba(181,40,28,0.92)'
  g.fill()
  g.clip()
  g.strokeStyle = 'rgba(243,234,214,0.95)'
  g.lineCap = 'square'
  g.lineWidth = 1.3
  g.beginPath()
  g.moveTo(-3.5, -4.5)
  g.lineTo(-3.5, 4.5)
  g.moveTo(-1, -3)
  g.lineTo(4, -3)
  g.moveTo(-1, 0.6)
  g.lineTo(3.2, 0.6)
  g.lineTo(3.2, 4.2)
  g.moveTo(0.6, 2.4)
  g.lineTo(1.2, 4.6)
  g.stroke()
  g.lineWidth = 0.9
  g.strokeRect(-s / 2 + 1.3, -s / 2 + 1.3, s - 2.6, s - 2.6)
  // worn where the paste was thin
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(243,234,214,${0.2 + R() * 0.5})`
    g.fillRect((R() - 0.5) * s, (R() - 0.5) * s, 0.4 + R() * 0.6, 0.4 + R() * 0.6)
  }
  g.restore()
}

/** face f (0..27) is lit when even: it rises from a valley to the ridge, facing the lamp at the upper left */
export const faceLit = (f: number) => f % 2 === 0
export const FACE_DEG = PAIR_DEG / 2

/** the fully open leaf: paper, fibre, the pasted edges, the ribs through it, ink, the seal, then the pleats */
export function bakeLeaf(glyphs: string[], kind: LeafKind, S: number, seed = 7): HTMLCanvasElement {
  const R = rng(seed * 7919 + glyphs.length)
  const { c, g } = mk(LEAF_BOX.w, LEAF_BOX.h, S)
  g.translate(-LEAF_BOX.x0, -LEAF_BOX.y0)
  sector(g, LEFT, LEFT + FULL, R_IN, R_OUT)
  g.fillStyle = '#F3EAD6'
  g.fill()
  g.save()
  sector(g, LEFT, LEFT + FULL, R_IN, R_OUT)
  g.clip()
  // a faint mottling: rice paper is thicker in places
  for (let i = 0; i < 70; i++) {
    const [x, y] = polar(R_IN + R() * (R_OUT - R_IN), LEFT + R() * FULL)
    const rr = 6 + R() * 26
    const rg = g.createRadialGradient(x, y, 0, x, y, rr)
    const dark = R() < 0.55
    rg.addColorStop(0, dark ? 'rgba(160,130,80,0.06)' : 'rgba(255,252,240,0.12)')
    rg.addColorStop(1, dark ? 'rgba(160,130,80,0)' : 'rgba(255,252,240,0)')
    g.fillStyle = rg
    g.fillRect(x - rr, y - rr, rr * 2, rr * 2)
  }
  // fibre: about 200 short hairlines in every direction, and a few long pale ones
  const hair = (n: number, col: () => string, lw: number, l0: number, l1: number) => {
    for (let i = 0; i < n; i++) {
      const [x, y] = polar(R_IN + R() * (R_OUT - R_IN), LEFT + R() * FULL)
      const d = R() * Math.PI * 2
      const L = l0 + R() * (l1 - l0)
      const bend = (R() - 0.5) * L * 0.4
      g.beginPath()
      g.moveTo(x, y)
      g.quadraticCurveTo(x + (Math.cos(d) * L) / 2 - Math.sin(d) * bend, y + (Math.sin(d) * L) / 2 + Math.cos(d) * bend, x + Math.cos(d) * L, y + Math.sin(d) * L)
      g.strokeStyle = col()
      g.lineWidth = lw
      g.stroke()
    }
  }
  hair(210, () => `rgba(120,95,60,${0.08 + R() * 0.06})`, 0.5, 6, 18)
  hair(70, () => 'rgba(255,255,255,0.22)', 0.6, 8, 22)
  hair(40, () => 'rgba(120,95,60,0.07)', 0.4, 18, 34)
  // the ribs through the paper: a slightly darker line under every rib
  for (let i = 1; i < PAIRS; i++) {
    const a = LEFT + i * PAIR_DEG
    g.save()
    g.rotate(rad(a))
    const lg = g.createLinearGradient(0, -R_IN, 0, -R_OUT)
    lg.addColorStop(0, 'rgba(140,105,55,0.16)')
    lg.addColorStop(1, 'rgba(140,105,55,0.07)')
    g.fillStyle = lg
    g.beginPath()
    g.moveTo(-2.4, -R_IN)
    g.lineTo(2.4, -R_IN)
    g.lineTo(1.8, -R_OUT + 6)
    g.lineTo(-1.8, -R_OUT + 6)
    g.closePath()
    g.fill()
    g.restore()
  }
  // the pasted edge: a 3 px darker band along both arcs
  g.lineWidth = 3
  g.strokeStyle = '#D9C9A4'
  g.beginPath()
  g.arc(0, 0, R_OUT - 1.5, ca(LEFT), ca(LEFT + FULL))
  g.stroke()
  g.beginPath()
  g.arc(0, 0, R_IN + 1.5, ca(LEFT), ca(LEFT + FULL))
  g.stroke()
  g.lineWidth = 0.5
  g.strokeStyle = 'rgba(150,120,70,0.35)'
  g.beginPath()
  g.arc(0, 0, R_OUT - 3, ca(LEFT), ca(LEFT + FULL))
  g.stroke()
  g.beginPath()
  g.arc(0, 0, R_IN + 3, ca(LEFT), ca(LEFT + FULL))
  g.stroke()
  // the writing
  g.globalAlpha = 0.95
  g.drawImage(inkLayer(glyphs, kind, S, R), LEAF_BOX.x0, LEAF_BOX.y0, LEAF_BOX.w, LEAF_BOX.h)
  g.globalAlpha = 1
  // the seal at the right end, under the last character
  g.save()
  g.rotate(rad(LEFT + FULL - 7))
  g.translate(0, -95)
  g.rotate(-0.04)
  seal(g, R)
  g.restore()
  // the pleats: 28 faces, alternately lit and shaded, over everything
  for (let f = 0; f < PAIRS * 2; f++) {
    const a0 = LEFT + f * FACE_DEG
    sector(g, a0, a0 + FACE_DEG, R_IN - 1, R_OUT + 1)
    // the lamp is at the upper left: lit faces brighter on the left of the fan, shaded ones darker on the right
    const u = f / (PAIRS * 2 - 1)
    g.fillStyle = faceLit(f) ? `rgba(255,252,242,${0.2 - u * 0.08})` : `rgba(112,90,50,${0.15 + u * 0.06})`
    g.fill()
    // the shaded face deepens into its valley: a soft gradient across the face
    if (!faceLit(f)) {
      g.save()
      g.rotate(rad(a0 + FACE_DEG))
      const lg = g.createLinearGradient(-9, 0, 0, 0)
      lg.addColorStop(0, 'rgba(80,60,30,0)')
      lg.addColorStop(1, 'rgba(80,60,30,0.08)')
      g.fillStyle = lg
      g.fillRect(-12, -R_OUT - 2, 12, R_OUT - R_IN + 4)
      g.restore()
    } else {
      g.save()
      g.rotate(rad(a0 + FACE_DEG))
      const lg = g.createLinearGradient(-10, 0, 0, 0)
      lg.addColorStop(0, 'rgba(255,255,250,0)')
      lg.addColorStop(1, 'rgba(255,255,250,0.1)')
      g.fillStyle = lg
      g.fillRect(-12, -R_OUT - 2, 12, R_OUT - R_IN + 4)
      g.restore()
    }
  }
  // the fold lines: a dark valley at every rib, a pale ridge between
  for (let b = 1; b < PAIRS * 2; b++) {
    const a = LEFT + b * FACE_DEG
    const [x0, y0] = polar(R_IN, a)
    const [x1, y1] = polar(R_OUT, a)
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x1, y1)
    if (b % 2 === 0) {
      g.strokeStyle = 'rgba(60,45,25,0.35)'
      g.lineWidth = 0.9
    } else {
      g.strokeStyle = 'rgba(255,255,255,0.55)'
      g.lineWidth = 0.9
    }
    g.stroke()
  }
  // the whole leaf: lighter toward the lamp
  const lg = g.createLinearGradient(-150, -190, 150, -40)
  lg.addColorStop(0, 'rgba(255,240,215,0.07)')
  lg.addColorStop(1, 'rgba(50,35,20,0.06)')
  g.fillStyle = lg
  g.fillRect(LEAF_BOX.x0, LEAF_BOX.y0, LEAF_BOX.w, LEAF_BOX.h)
  g.restore()
  // the cut edge of the paper
  sector(g, LEFT, LEFT + FULL, R_IN, R_OUT)
  g.strokeStyle = 'rgba(120,96,58,0.45)'
  g.lineWidth = 0.6
  g.stroke()
  return c
}

/** the closed stack of n pleat pairs: the paper's folded edges, as a band lying along the travelling guard */
export function bakeStack(n: number, S: number): Spr {
  // the folded paper is thicker than the guard: it shows on both sides of it, more on the leaf's side
  const w = 6 + n
  const pad = 4
  const len = R_OUT - R_IN + 2
  const { c, g } = mk(w + pad * 2, len + pad * 2, S)
  g.translate(pad, pad)
  // a soft shadow on the leaf to its right
  g.fillStyle = 'rgba(40,28,12,0.14)'
  g.fillRect(w - 1, 1, 3, len)
  g.fillStyle = '#E4D9BE'
  g.beginPath()
  g.moveTo(0.6, 0)
  g.lineTo(w - 0.6, 0)
  g.lineTo(w, 1.5)
  g.lineTo(w, len)
  g.lineTo(0, len)
  g.lineTo(0, 1.5)
  g.closePath()
  g.fill()
  // the folded edges: fine parallel lines, dark and pale
  const k = Math.max(2, n * 2)
  for (let i = 0; i <= k; i++) {
    const x = 0.5 + ((w - 1) * i) / k
    g.fillStyle = i % 2 ? 'rgba(191,178,144,0.95)' : 'rgba(250,244,228,0.7)'
    g.fillRect(x - 0.22, 0.8, 0.44, len - 0.8)
  }
  // rounder toward the light: the left edge catches the lamp, the right one falls away
  const lg = g.createLinearGradient(0, 0, w, 0)
  lg.addColorStop(0, 'rgba(255,250,235,0.25)')
  lg.addColorStop(0.6, 'rgba(255,250,235,0)')
  lg.addColorStop(1, 'rgba(90,70,40,0.25)')
  g.fillStyle = lg
  g.fillRect(0, 0, w, len)
  // the outer end of the folds
  g.fillStyle = 'rgba(160,140,100,0.6)'
  g.fillRect(0, 0, w, 0.7)
  return { c, w: w + pad * 2, h: len + pad * 2, ox: pad + w - 8.5, oy: pad + len }
}

// ---------------------------------------------------------------- bamboo

/** one inner rib, pointing up from the pivot: 3 px at the pivot, 5 px where the leaf starts, a node mark if asked */
export function bakeRib(S: number, node: boolean, seed: number): Spr {
  const R = rng(seed)
  const top = R_OUT - 4
  const tail = 9
  const pad = 2
  const W = 8
  const { c, g } = mk(W + pad * 2, top + tail + pad * 2, S)
  g.translate(pad + W / 2, pad + top)
  const path = () => {
    g.beginPath()
    g.moveTo(-1.6, tail - 1.6)
    g.quadraticCurveTo(0, tail + 0.6, 1.6, tail - 1.6)
    g.lineTo(2.5, -R_IN)
    g.lineTo(2, -top + 2)
    g.quadraticCurveTo(0, -top - 0.5, -2, -top + 2)
    g.lineTo(-2.5, -R_IN)
    g.closePath()
  }
  path()
  const lg = g.createLinearGradient(0, tail, 0, -top)
  lg.addColorStop(0, '#9A7740')
  lg.addColorStop(0.22, '#B48F55')
  lg.addColorStop(0.42, '#C8A46A')
  lg.addColorStop(1, '#C9A770')
  g.fillStyle = lg
  g.fill()
  g.save()
  path()
  g.clip()
  // round: lit on the left, falling off on the right
  const cg = g.createLinearGradient(-2.5, 0, 2.5, 0)
  cg.addColorStop(0, 'rgba(255,240,205,0.35)')
  cg.addColorStop(0.45, 'rgba(255,240,205,0)')
  cg.addColorStop(1, 'rgba(70,45,15,0.35)')
  g.fillStyle = cg
  g.fillRect(-3, -top, 6, top + tail)
  // the bamboo's skin: fine lines along it
  for (let i = 0; i < 4; i++) {
    const x = -1.8 + i * 1.2 + (R() - 0.5) * 0.4
    g.fillStyle = 'rgba(110,80,40,0.16)'
    g.fillRect(x, -top, 0.3, top + tail)
  }
  // a node: a darker ring
  if (node) {
    const y = -44 - R() * 10
    g.fillStyle = 'rgba(95,65,30,0.55)'
    g.fillRect(-3, y, 6, 0.8)
    g.fillStyle = 'rgba(255,235,195,0.25)'
    g.fillRect(-3, y + 0.8, 6, 0.6)
  }
  g.restore()
  return { c, w: W + pad * 2, h: top + tail + pad * 2, ox: pad + W / 2, oy: pad + top }
}

/** a guard: 12 px wide at the end, stained darker, with a worn lighter edge, a rounded head round the rivet */
export function bakeGuard(S: number, seed: number): Spr {
  const R = rng(seed)
  const top = R_GUARD
  const tail = 11
  const pad = 3
  const W = 13
  const { c, g } = mk(W + pad * 2, top + tail + pad * 2, S)
  g.translate(pad + W / 2, pad + top)
  const path = () => {
    g.beginPath()
    g.arc(0, 0, 6.4, Math.PI * 0.15, Math.PI * 0.85)
    g.lineTo(-4.6, -30)
    g.lineTo(-6, -R_IN)
    g.lineTo(-6, -top + 4)
    g.quadraticCurveTo(-5.5, -top, -2, -top - 0.3)
    g.lineTo(2, -top - 0.3)
    g.quadraticCurveTo(5.5, -top, 6, -top + 4)
    g.lineTo(6, -R_IN)
    g.lineTo(4.6, -30)
    g.closePath()
  }
  path()
  const lg = g.createLinearGradient(0, tail, 0, -top)
  lg.addColorStop(0, '#6E4E26')
  lg.addColorStop(0.2, '#82602F')
  lg.addColorStop(1, '#8F6A3A')
  g.fillStyle = lg
  g.fill()
  g.save()
  path()
  g.clip()
  // grain
  for (let i = 0; i < 16; i++) {
    const x = -5.5 + R() * 11
    g.fillStyle = `rgba(${R() < 0.5 ? '60,38,14' : '190,150,95'},${0.12 + R() * 0.12})`
    g.fillRect(x, -top, 0.35 + R() * 0.3, top + tail)
  }
  // flat top with rounded edges: a lighter worn left edge (handled), a dark right edge
  const cg = g.createLinearGradient(-6, 0, 6, 0)
  cg.addColorStop(0, 'rgba(225,190,135,0.55)')
  cg.addColorStop(0.14, 'rgba(225,190,135,0.12)')
  cg.addColorStop(0.5, 'rgba(225,190,135,0)')
  cg.addColorStop(0.86, 'rgba(40,24,8,0.05)')
  cg.addColorStop(1, 'rgba(40,24,8,0.45)')
  g.fillStyle = cg
  g.fillRect(-7, -top - 1, 14, top + tail + 1)
  // worn lighter where the thumb goes, near the head
  const wg = g.createRadialGradient(0, -36, 0, 0, -36, 26)
  wg.addColorStop(0, 'rgba(210,170,110,0.22)')
  wg.addColorStop(1, 'rgba(210,170,110,0)')
  g.fillStyle = wg
  g.fillRect(-7, -70, 14, 70)
  g.restore()
  path()
  g.strokeStyle = 'rgba(45,28,10,0.5)'
  g.lineWidth = 0.5
  g.stroke()
  return { c, w: W + pad * 2, h: top + tail + pad * 2, ox: pad + W / 2, oy: pad + top }
}

/** the brass rivet: 9 px, matt, one small light dot */
export function bakeRivet(S: number): Spr {
  const { c, g } = mk(14, 14, S)
  g.translate(7, 7)
  g.beginPath()
  g.arc(0.6, 0.8, 4.9, 0, Math.PI * 2)
  g.fillStyle = 'rgba(30,18,6,0.4)'
  g.fill()
  g.beginPath()
  g.arc(0, 0, 4.5, 0, Math.PI * 2)
  const rg = g.createRadialGradient(-1.4, -1.4, 0.4, 0, 0, 4.6)
  rg.addColorStop(0, '#C9A55A')
  rg.addColorStop(0.6, '#B08D3C')
  rg.addColorStop(1, '#7E6226')
  g.fillStyle = rg
  g.fill()
  g.beginPath()
  g.arc(0, 0, 2.6, 0, Math.PI * 2)
  g.strokeStyle = 'rgba(70,52,18,0.45)'
  g.lineWidth = 0.5
  g.stroke()
  g.fillStyle = 'rgba(255,246,215,0.75)'
  g.beginPath()
  g.arc(-1.5, -1.6, 0.55, 0, Math.PI * 2)
  g.fill()
  return { c, w: 14, h: 14, ox: 7, oy: 7 }
}

/** the tassel, hanging down from its knot at the top centre: 22 px of red silk strands under a bound head */
export function bakeTassel(S: number): Spr {
  const R = rng(5)
  const W = 16
  const H = 28
  const { c, g } = mk(W, H, S)
  g.translate(W / 2, 2)
  // the strands
  for (let i = 0; i < 26; i++) {
    const x0 = (R() - 0.5) * 3.4
    const x1 = (R() - 0.5) * 9
    const L = 19 + R() * 4
    g.beginPath()
    g.moveTo(x0, 5)
    g.quadraticCurveTo(x0 + (x1 - x0) * 0.3, 5 + L * 0.5, x1, 5 + L)
    g.strokeStyle = R() < 0.3 ? '#7E1912' : R() < 0.6 ? '#A3221B' : '#B83A2C'
    g.lineWidth = 0.55
    g.stroke()
  }
  // the bound head and the knot
  g.fillStyle = '#8E1D16'
  g.beginPath()
  g.ellipse(0, 3.4, 2.6, 3.6, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#C2A04E'
  g.fillRect(-2.4, 5.2, 4.8, 1.3)
  g.fillStyle = 'rgba(255,230,200,0.18)'
  g.beginPath()
  g.ellipse(-0.9, 2.4, 0.9, 1.6, 0, 0, Math.PI * 2)
  g.fill()
  return { c, w: W, h: H, ox: W / 2, oy: 2 }
}

// ---------------------------------------------------------------- the desk

/** the felt mat: dark grey-green wool, fine fibre, a lighter worn patch where the fan lies, the lamp at the upper left */
export function bakeFelt(c: HTMLCanvasElement, W: number, H: number, dpr: number, worn: { x: number; y: number; r: number }) {
  c.width = Math.ceil(W * dpr)
  c.height = Math.ceil(H * dpr)
  const g = c.getContext('2d', { alpha: false })!
  const R = rng(11)
  g.fillStyle = '#3A4038'
  g.fillRect(0, 0, c.width, c.height)
  // per-pixel noise: wool is never flat
  const img = g.getImageData(0, 0, c.width, c.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (R() - 0.5) * 14
    d[i] += n
    d[i + 1] += n
    d[i + 2] += n
  }
  g.putImageData(img, 0, 0)
  g.scale(dpr, dpr)
  // the worn patch
  const wg = g.createRadialGradient(worn.x, worn.y, 0, worn.x, worn.y, worn.r)
  wg.addColorStop(0, 'rgba(200,210,190,0.07)')
  wg.addColorStop(0.7, 'rgba(200,210,190,0.03)')
  wg.addColorStop(1, 'rgba(200,210,190,0)')
  g.fillStyle = wg
  g.fillRect(0, 0, W, H)
  // fibres: short curly hairs, light and dark
  const n = Math.round((W * H) / 40)
  for (let i = 0; i < n; i++) {
    const x = R() * W
    const y = R() * H
    const a = R() * Math.PI * 2
    const L = 2 + R() * 5
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo(x + Math.cos(a + 0.8) * L * 0.6, y + Math.sin(a + 0.8) * L * 0.6, x + Math.cos(a) * L, y + Math.sin(a) * L)
    g.strokeStyle = R() < 0.5 ? 'rgba(220,230,210,0.05)' : 'rgba(10,14,10,0.09)'
    g.lineWidth = 0.5
    g.stroke()
  }
  // the lamp: warm at the upper left, falling to the lower right; a vignette at the edges
  const lg = g.createRadialGradient(W * 0.12, H * 0.05, 0, W * 0.12, H * 0.05, Math.hypot(W, H) * 0.95)
  lg.addColorStop(0, 'rgba(255,226,180,0.10)')
  lg.addColorStop(0.45, 'rgba(255,226,180,0.03)')
  lg.addColorStop(1, 'rgba(0,0,0,0.30)')
  g.fillStyle = lg
  g.fillRect(0, 0, W, H)
}

/** the clay teapot, body without its lid, about 96 px across: 紫砂, unglazed, seen from above and a little in front.
 *  The anchor is the centre of the lid opening. */
export const POT = { spout: [-64, -5] as const, hole: [3, -16] as const }
export function bakePot(S: number): { body: Spr; lid: Spr } {
  const R = rng(23)
  const W = 150
  const H = 120
  const ox = 70
  const oy = 58
  const { c, g } = mk(W, H, S)
  g.translate(ox, oy)
  // the shadow on the felt, down and to the right
  for (let i = 0; i < 6; i++) {
    g.beginPath()
    g.ellipse(7, 13, 50 - i * 1.5 + 6, 40 - i * 1.2 + 6, 0, 0, Math.PI * 2)
    g.fillStyle = 'rgba(0,0,0,0.07)'
    g.fill()
  }
  // the spout, to the left: a short tapered tube, its open end
  g.beginPath()
  g.moveTo(-36, -9)
  g.quadraticCurveTo(-52, -12, -62, -12)
  g.quadraticCurveTo(-68, -6, -63, 1)
  g.quadraticCurveTo(-52, 4, -38, 12)
  g.closePath()
  const sg = g.createLinearGradient(0, -12, 0, 12)
  sg.addColorStop(0, '#84503A')
  sg.addColorStop(0.5, '#6B3A2A')
  sg.addColorStop(1, '#4A2619')
  g.fillStyle = sg
  g.fill()
  g.beginPath()
  g.ellipse(-64, -5.6, 3.2, 5.6, 0.25, 0, Math.PI * 2)
  g.fillStyle = '#5A3022'
  g.fill()
  g.beginPath()
  g.ellipse(-64.3, -5.6, 1.8, 3.8, 0.25, 0, Math.PI * 2)
  g.fillStyle = '#1E0E08'
  g.fill()
  // the handle, a loop to the right
  g.beginPath()
  g.ellipse(46, 2, 17, 15, 0, 0, Math.PI * 2)
  g.ellipse(46, 2, 10, 8.5, 0, 0, Math.PI * 2, true)
  const hg = g.createLinearGradient(30, -14, 62, 18)
  hg.addColorStop(0, '#84503A')
  hg.addColorStop(0.5, '#6B3A2A')
  hg.addColorStop(1, '#4A2619')
  g.fillStyle = hg
  g.fill('evenodd')
  // the hole in the handle shows felt and the handle's own shadow
  g.beginPath()
  g.ellipse(48, 5, 9.5, 8, 0, 0, Math.PI * 2)
  g.fillStyle = 'rgba(0,0,0,0.12)'
  g.fill()
  // the body: the front wall shows as a darker crescent below the round shoulder
  g.beginPath()
  g.ellipse(0, 5, 47, 41, 0, 0, Math.PI * 2)
  g.fillStyle = '#4E2A1E'
  g.fill()
  g.beginPath()
  g.ellipse(0, 0, 46, 38, 0, 0, Math.PI * 2)
  const bg = g.createRadialGradient(-16, -16, 4, 0, 0, 50)
  bg.addColorStop(0, '#8C5640')
  bg.addColorStop(0.35, '#7A4632')
  bg.addColorStop(0.75, '#6B3A2A')
  bg.addColorStop(1, '#55301F')
  g.fillStyle = bg
  g.fill()
  // sandy speckle all over, clipped to the body
  g.save()
  g.beginPath()
  g.ellipse(0, 5, 47, 41, 0, 0, Math.PI * 2)
  g.clip()
  for (let i = 0; i < 700; i++) {
    const x = (R() - 0.5) * 96
    const y = (R() - 0.5) * 88
    const light = R() < 0.55
    g.fillStyle = light ? `rgba(214,170,130,${0.12 + R() * 0.22})` : `rgba(40,18,8,${0.14 + R() * 0.2})`
    const s = 0.35 + R() * 0.7
    g.fillRect(x, y, s, s)
  }
  // the only highlight: a broad soft patch at 12% white
  const hl = g.createRadialGradient(-17, -15, 0, -17, -15, 24)
  hl.addColorStop(0, 'rgba(255,255,255,0.12)')
  hl.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = hl
  g.fillRect(-46, -40, 60, 60)
  g.restore()
  // the shoulder line where the wall turns
  g.beginPath()
  g.ellipse(0, 1, 44, 36, 0, 0.15 * Math.PI, 0.85 * Math.PI)
  g.strokeStyle = 'rgba(40,18,8,0.3)'
  g.lineWidth = 0.8
  g.stroke()
  // the gallery the lid sits in
  g.beginPath()
  g.ellipse(0, -3, 23.5, 19.5, 0, 0, Math.PI * 2)
  g.fillStyle = '#3A1C12'
  g.fill()
  g.beginPath()
  g.ellipse(0, -3, 25, 21, 0, 0, Math.PI * 2)
  g.strokeStyle = 'rgba(150,95,70,0.45)'
  g.lineWidth = 1
  g.stroke()
  const body: Spr = { c, w: W, h: H, ox, oy }

  // the lid, separate so it can rattle: a low dome, a knob, the air hole
  const L = mk(54, 48, S)
  const lg = L.g
  lg.translate(27, 24)
  lg.beginPath()
  lg.ellipse(0, -3, 22, 18.3, 0, 0, Math.PI * 2)
  const dg = lg.createRadialGradient(-8, -10, 2, 0, -3, 24)
  dg.addColorStop(0, '#8C5640')
  dg.addColorStop(0.6, '#71402E')
  dg.addColorStop(1, '#55301F')
  lg.fillStyle = dg
  lg.fill()
  lg.save()
  lg.clip()
  for (let i = 0; i < 160; i++) {
    lg.fillStyle = R() < 0.55 ? `rgba(214,170,130,${0.12 + R() * 0.2})` : `rgba(40,18,8,${0.14 + R() * 0.2})`
    const s = 0.35 + R() * 0.6
    lg.fillRect((R() - 0.5) * 44, -3 + (R() - 0.5) * 38, s, s)
  }
  lg.restore()
  // the knob: a small pearl of clay with its own shadow
  lg.beginPath()
  lg.ellipse(1.6, -2, 7.4, 6.6, 0, 0, Math.PI * 2)
  lg.fillStyle = 'rgba(30,12,6,0.35)'
  lg.fill()
  lg.beginPath()
  lg.ellipse(0, -4.5, 7, 6.2, 0, 0, Math.PI * 2)
  const kg = lg.createRadialGradient(-2.5, -7, 0.5, 0, -4.5, 7.5)
  kg.addColorStop(0, '#93604A')
  kg.addColorStop(0.7, '#6E3E2C')
  kg.addColorStop(1, '#55301F')
  lg.fillStyle = kg
  lg.fill()
  // the air hole
  lg.beginPath()
  lg.arc(POT.hole[0], POT.hole[1] + 3, 1.2, 0, Math.PI * 2)
  lg.fillStyle = '#1E0E08'
  lg.fill()
  return { body, lid: { c: L.c, w: 54, h: 48, ox: 27, oy: 24 } }
}

/** steam: soft elongated puffs at 10% white */
export function bakeSteam(S: number): Spr[] {
  const out: Spr[] = []
  const R = rng(31)
  for (let i = 0; i < 6; i++) {
    const w = 18 + R() * 10
    const h = 30 + R() * 18
    const { c, g } = mk(w, h, S)
    g.translate(w / 2, h / 2)
    g.scale(1, h / w)
    for (let k = 0; k < 3; k++) {
      const x = (R() - 0.5) * w * 0.25
      const y = (R() - 0.5) * w * 0.25
      const rg = g.createRadialGradient(x, y, 0, x, y, w / 2 - 1)
      rg.addColorStop(0, 'rgba(255,255,255,0.07)')
      rg.addColorStop(0.6, 'rgba(255,255,255,0.03)')
      rg.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = rg
      g.fillRect(-w, -w, w * 2, w * 2)
    }
    out.push({ c, w, h, ox: w / 2, oy: h / 2 })
  }
  return out
}

// ---------------------------------------------------------------- seed shells (sweep's, a little larger)

function shellPath(g: CanvasRenderingContext2D, L: number, W: number, bend: number) {
  const hl = L / 2
  const hw = W / 2
  g.beginPath()
  g.moveTo(hl, bend * 0.6)
  g.bezierCurveTo(hl * 0.35, -hw * 1.05 + bend, -hl * 0.75, -hw * 1.1 + bend * 0.3, -hl, -hw * 0.15)
  g.quadraticCurveTo(-hl * 1.07, hw * 0.25, -hl * 0.85, hw * 0.75)
  g.bezierCurveTo(-hl * 0.5, hw * 1.12 + bend * 0.3, hl * 0.35, hw * 0.95 + bend, hl, bend * 0.6)
  g.closePath()
}

/** eight shell sprites: 0-3 the striped outside, 4-7 the pale inside */
export function bakeShells(S: number): Spr[] {
  const out: Spr[] = []
  const R = rng(41)
  for (let i = 0; i < 8; i++) {
    const L = 13 + R() * 2
    const W = 5.8 + R() * 1.1
    const bend = (R() - 0.5) * 1.4
    const pad = 3
    const { c, g } = mk(L + pad * 2, W + pad * 2, S)
    g.translate((L + pad * 2) / 2, (W + pad * 2) / 2)
    // a contact shadow
    g.save()
    g.translate(0.8, 1)
    shellPath(g, L, W, bend)
    g.fillStyle = 'rgba(0,0,0,0.35)'
    g.fill()
    g.restore()
    const inside = i >= 4
    shellPath(g, L, W, bend)
    if (!inside) {
      g.fillStyle = '#2B2620'
      g.fill()
      g.save()
      g.clip()
      const lg = g.createLinearGradient(0, -W / 2, 0, W / 2)
      lg.addColorStop(0, 'rgba(255,250,235,0.16)')
      lg.addColorStop(0.5, 'rgba(255,250,235,0)')
      lg.addColorStop(1, 'rgba(0,0,0,0.25)')
      g.fillStyle = lg
      g.fillRect(-L, -W, 2 * L, 2 * W)
      const n = i % 2 ? 3 : 2
      for (let k = 0; k < n; k++) {
        const off = n === 3 ? (k - 1) * W * 0.3 : (k - 0.5) * W * 0.42
        g.beginPath()
        g.moveTo(-L * 0.46, off * 0.75 + bend * 0.15)
        g.quadraticCurveTo(0, off * 1.05 + bend * 0.6, L * 0.44, off * 0.25 + bend * 0.6)
        g.strokeStyle = 'rgba(232,223,200,0.8)'
        g.lineWidth = 0.4 + R() * 0.2
        g.stroke()
      }
      g.restore()
      if (i % 2 === 0) {
        g.beginPath()
        g.moveTo(-L * 0.42, W * 0.36)
        g.quadraticCurveTo(0, W * 0.6 + bend * 0.5, L * 0.42, bend * 0.6 + W * 0.08)
        g.strokeStyle = 'rgba(214,204,182,0.6)'
        g.lineWidth = 0.45
        g.stroke()
      }
    } else {
      g.fillStyle = '#EDE4CC'
      g.fill()
      g.save()
      g.clip()
      const lg = g.createLinearGradient(0, -W / 2, 0, W / 2)
      lg.addColorStop(0, 'rgba(120,105,80,0.28)')
      lg.addColorStop(0.45, 'rgba(255,255,255,0.1)')
      lg.addColorStop(1, 'rgba(120,105,80,0.1)')
      g.fillStyle = lg
      g.fillRect(-L, -W, 2 * L, 2 * W)
      g.beginPath()
      g.moveTo(-L * 0.4, bend * 0.15 + 0.2)
      g.quadraticCurveTo(0, bend * 0.55 + 0.2, L * 0.42, bend * 0.6)
      g.strokeStyle = 'rgba(150,132,100,0.75)'
      g.lineWidth = 0.7
      g.stroke()
      g.restore()
      shellPath(g, L, W, bend)
      g.strokeStyle = i % 2 ? 'rgba(43,38,32,0.95)' : 'rgba(70,64,56,0.85)'
      g.lineWidth = 0.8
      g.stroke()
    }
    out.push({ c, w: L + pad * 2, h: W + pad * 2, ox: (L + pad * 2) / 2, oy: (W + pad * 2) / 2 })
  }
  return out
}

// ---------------------------------------------------------------- tags

export const TAG_FONT = '500 14px ui-sans-serif, system-ui, -apple-system, "PingFang SC", "Hiragino Sans", "Noto Sans SC", sans-serif'

/** split a tag's text at its first colon: the speaker (red) and the question (ink) */
export function splitTag(s: string): [string, string] {
  const m = /^(.{1,12}?[：:])\s?(.*)$/.exec(s)
  return m ? [m[1], m[2]] : ['', s]
}

/** a paper tag: cream, 2 px corners, the speaker in red, the question in ink. Wraps past maxW. Returns the tag and
 *  its shadow (separate, so a lifted tag's shadow can fall further away). */
export function bakeTag(text: string, S: number, maxW: number, seed: number, heavy = false): { tag: Spr; shadow: Spr } {
  const [who, what] = splitTag(text)
  const probe = document.createElement('canvas').getContext('2d')!
  probe.font = TAG_FONT
  const padX = 9
  const lineH = 19
  // lay out word by word (Latin) or character by character (CJK), the speaker first on the first line
  const tokens: { s: string; red: boolean }[] = []
  const push = (s: string, red: boolean) => {
    const parts = /[　-鿿]/.test(s) ? Array.from(s) : s.split(/(?<= )/)
    for (const p of parts) tokens.push({ s: p, red })
  }
  if (who) push(who + (/[：]$/.test(who) ? '' : ' '), true)
  push(what, false)
  const lines: { s: string; red: boolean; x: number }[][] = [[]]
  let x = 0
  let widest = 0
  for (const t of tokens) {
    const w = probe.measureText(t.s).width
    // closing punctuation never starts a line
    if (x + w > maxW - padX * 2 && x > 0 && t.s !== ' ' && !/^[，。！？、：；」』》）,.!?:;)]/.test(t.s)) {
      lines.push([])
      x = 0
      if (t.s.trim() === '') continue
    }
    lines[lines.length - 1].push({ ...t, x })
    x += w
    widest = Math.max(widest, x)
  }
  const w = Math.ceil(widest + padX * 2)
  const h = lines.length * lineH + 11
  const R = rng(seed)
  const pad = 2
  const { c, g } = mk(w + pad * 2, h + pad * 2, S)
  g.translate(pad, pad)
  const shape = () => {
    g.beginPath()
    g.roundRect(0, 0, w, h, 2)
  }
  shape()
  g.fillStyle = '#FFF8EA'
  g.fill()
  g.save()
  shape()
  g.clip()
  // paper: a few fibres, a slightly warmer lower edge
  for (let i = 0; i < Math.round((w * h) / 90); i++) {
    const x0 = R() * w
    const y0 = R() * h
    const a = R() * Math.PI * 2
    const L = 3 + R() * 7
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x0 + Math.cos(a) * L, y0 + Math.sin(a) * L)
    g.strokeStyle = 'rgba(140,110,70,0.08)'
    g.lineWidth = 0.4
    g.stroke()
  }
  const lg = g.createLinearGradient(0, 0, 0, h)
  lg.addColorStop(0, 'rgba(255,255,255,0.25)')
  lg.addColorStop(1, 'rgba(180,150,100,0.1)')
  g.fillStyle = lg
  g.fillRect(0, 0, w, h)
  if (heavy) {
    // Mum's: a thicker card, its edge visible
    g.fillStyle = 'rgba(163,34,27,0.07)'
    g.fillRect(0, 0, 3, h)
  }
  g.restore()
  shape()
  g.strokeStyle = heavy ? 'rgba(110,80,40,0.35)' : 'rgba(120,95,60,0.2)'
  g.lineWidth = heavy ? 0.8 : 0.5
  g.stroke()
  g.font = TAG_FONT
  g.textBaseline = 'middle'
  lines.forEach((ln, i) => {
    for (const t of ln) {
      g.fillStyle = t.red ? '#A3221B' : '#3A2A1C'
      g.fillText(t.s, padX + t.x, 6 + lineH * (i + 0.5))
    }
  })
  const tag: Spr = { c, w: w + pad * 2, h: h + pad * 2, ox: (w + pad * 2) / 2, oy: (h + pad * 2) / 2 }
  // the shadow, soft: a blurred dark card
  const sp = 10
  const sh = mk(w + sp * 2, h + sp * 2, S)
  sh.g.shadowColor = heavy ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.42)'
  sh.g.shadowBlur = 5 * S
  sh.g.shadowOffsetX = 1000 * S
  sh.g.fillStyle = '#000'
  sh.g.beginPath()
  sh.g.roundRect(sp - 1000, sp, w, h, 2)
  sh.g.fill()
  return { tag, shadow: { c: sh.c, w: w + sp * 2, h: h + sp * 2, ox: (w + sp * 2) / 2, oy: (h + sp * 2) / 2 } }
}

/** the fan's soft shadow on the mat, fully open (the frame clips it to the part that is open) */
export function bakeFanShadow(S: number): Spr {
  const pad = 14
  const { c, g } = mk(LEAF_BOX.w + pad * 2, LEAF_BOX.h + 60 + pad * 2, S)
  g.translate(-LEAF_BOX.x0 + pad, -LEAF_BOX.y0 + pad)
  g.shadowColor = 'rgba(0,0,0,0.3)'
  g.shadowBlur = 7 * S
  g.shadowOffsetX = 1000 * S
  g.translate(-1000, 0)
  sector(g, LEFT, LEFT + FULL, R_IN - 2, R_OUT)
  g.fillStyle = '#000'
  g.fill()
  return { c, w: LEAF_BOX.w + pad * 2, h: LEAF_BOX.h + 60 + pad * 2, ox: -LEAF_BOX.x0 + pad, oy: -LEAF_BOX.y0 + pad }
}
