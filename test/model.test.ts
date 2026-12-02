// node --test test/  (Node 23+ strips the types). Reproduces the opening table (spec section 3) and the four half
// windows (section 5) from the formula.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TILT, complete, glyphAt, glyphsOf, halfFromBoxes, halfWindow, layoutGlyphs, pairOpen, pairsOpen, showing, ticksBetween } from '../src/model.ts'

// the lead's gate (2026-12-03): characters near upright, thresholds from where the glyphs sit
test('upright layout: no glyph leans more than TILT, and every leaf keeps a findable half window', () => {
  const widest = (s: number) => s * 0.8
  for (const [leaf, latin] of [['莫生气', false], ['与我无关', false], ['怒らない', false], ['KEEP COOL', true], ['NOT MY JOB', true]] as const) {
    const g = glyphsOf(leaf)
    const L = layoutGlyphs(g, latin, widest)
    for (const b of L.boxes) assert.ok(Math.abs(b.t) <= TILT + 1e-9, leaf)
    // inside the leaf, clear of both guards
    assert.ok(L.boxes[0].amin > -68 && L.boxes[g.length - 1].amax < 68, leaf)
    const h = halfFromBoxes(g, L.boxes)!
    assert.ok(h && h.to - h.from >= 10, `${leaf}: window ${h?.from}..${h?.to}`)
  }
  // 莫生 at θ = 90: 生 is complete and nothing of 气 shows beside the guard
  const z = halfFromBoxes(glyphsOf('莫生气'), layoutGlyphs(glyphsOf('莫生气'), false, widest).boxes)!
  assert.equal(z.half, '莫生')
  assert.ok(z.from <= 90 && 90 < z.to)
})

const r1 = (v: number) => Math.round(v * 10) / 10

test('pairs open one at a time, each fully before the next', () => {
  assert.equal(pairOpen(0, 1), 0)
  assert.equal(pairOpen(5, 1), 0.5)
  assert.equal(pairOpen(5, 2), 0)
  assert.equal(pairOpen(70, 7), 1)
  assert.equal(pairOpen(70, 8), 0)
  assert.equal(pairOpen(140, 14), 1)
  assert.equal(pairsOpen(70), 7)
  assert.equal(pairsOpen(69.9), 6)
  // a tick every 10 degrees, both ways
  assert.equal(ticksBetween(0, 140), 14)
  assert.equal(ticksBetween(95, 61), -3)
})

test('zh thresholds: 莫生气 (m = 3)', () => {
  assert.deepEqual([1, 2, 3].map((g) => r1(glyphAt(g, 3))), [40.7, 87.3, 134])
  const zh = glyphsOf('莫生气')
  const rows: [number, string][] = [
    [0, ''], [40, ''], [41, '莫'], [87, '莫'], [88, '莫生'], [110, '莫生'], [133, '莫生'], [134, '莫生气'], [140, '莫生气'],
  ]
  for (const [th, s] of rows) assert.equal(showing(th, zh), s, `θ = ${th}`)
})

test('en thresholds: KEEP COOL (m = 9, the space counts)', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => r1(glyphAt(g, 9))),
    [9.6, 25.1, 40.7, 56.2, 71.8, 87.3, 102.9, 118.4, 134],
  )
  const en = glyphsOf('KEEP COOL')
  const rows: [number, string][] = [
    [9.6, 'K'], [25.2, 'KE'], [40.7, 'KEE'], [56.3, 'KEEP'], [72, 'KEEP'], [87.4, 'KEEP C'], [102.9, 'KEEP CO'], [118.5, 'KEEP COO'], [134, 'KEEP COOL'], [87.3, 'KEEP'],
  ]
  for (const [th, s] of rows) assert.equal(showing(th, en), s, `θ = ${th}`)
  assert.equal(complete(9.5, 9), 0)
})

test('the four half windows', () => {
  const rows: [string, string, number, number][] = [
    ['莫生气', '莫生', 88, 133],
    ['KEEP COOL', 'KEEP', 57, 87],
    ['难得糊涂', '难得', 64, 98],
    ['NOT MY JOB', 'NOT', 36, 63],
  ]
  for (const [leaf, half, from, to] of rows) {
    const w = halfWindow(glyphsOf(leaf))!
    assert.equal(w.half, half, leaf)
    // integer degrees inside the window
    assert.equal(Math.ceil(w.from), from, `${leaf} opens`)
    assert.equal(Math.ceil(w.to) - 1, to, `${leaf} closes`)
  }
  // KEEP COOL: the space at 71.8 does not close the window, the C at 87.3 does
  const k = halfWindow(glyphsOf('KEEP COOL'))!
  assert.equal(r1(k.to), 87.3)
  // a one-glyph leaf has no half
  assert.equal(halfWindow(glyphsOf('忍')), null)
})
