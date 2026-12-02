// Keep Cool / 莫生气: a folding fan on a felt desk mat. Relatives' questions drift down as paper tags; spread the fan
// (one finger round the pivot, or two fingers apart) and it says 莫生气, pair by pair; wave it and the tags blow off
// the desk; slap it shut. The opening model is model.ts; the sprites are art.ts.
//
// Two canvases: the desk (felt, the teapot's body; baked once per size) and the live layer, redrawn while anything
// moves: shells, the fan, the lid, steam, tags. The leaf is baked fully open once per leaf; the open pairs never move
// (the left guard is fixed and pairs open in order), so the open part is the baked leaf clipped to its sector, and
// only the one pair that is partly open is drawn squashed.
// A `?shot=` still is the real model driven by one scripted pointer on a virtual clock, not hand-placed state.
import { FULL, LEFT, PAIRS, PAIR_DEG, angleDelta, bearing, clamp, glyphAt, glyphsOf, gustStrength, halfFromBoxes, pairsOpen, rng } from './model'
import {
  FACE_DEG, LEAF_BOX, POT, R_IN, R_OUT, type LeafKind, type Spr, bakeFanShadow, bakeFelt, bakeGuard, bakeLeaf, bakePot, bakeRib, bakeRivet, bakeShells, bakeStack, bakeSteam,
  bakeTag, bakeTassel, faceLit, glyphLayout, leafKind, polar, rad, sector,
} from './art'
import { sound } from './sound'

const Q = new URLSearchParams(location.search)
const SHOT = Q.get('shot')
const SEED = Number(Q.get('seed')) || 7
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** snap and slap: the release speed that triggers them, and the speed they finish at (degrees a second) */
const SNAP_MIN = 300
const SNAP_SPEED = 900
const OVERSHOOT = 4
const SETTLE_MS = 120
/** a wave: θ at least this, a press on the leaf, mostly vertical after 12 px */
const WAVE_MIN = 126
const TAG_EVERY = 5000
const TAG_FIRST = 1500
const TAG_AFTER_CLEAR = 6000
const MAX_TAGS = 5
/** a tag leaves when its gusts add up to this; the shells after 3 */
const TAG_LEAVE = 1
const SHELL_LEAVE = 3
const MUM_STAYS = 20000

export interface Counts {
  cleared: number
  opens: number
  slaps: number
  clears: number
}

export interface GameHooks {
  onReady(): void
  onFirst?(): void
  /** the fan reached full open: 0 slowly, 1 by a snap; with one or two fingers */
  onOpen?(how: 0 | 1, fingers: 1 | 2): void
  /** the fan closed: 0 slowly, 1 by a slap */
  onClose?(how: 0 | 1): void
  /** left 2 s inside the leaf's half window */
  onHalf?(half: string, h: number): void
  /** the desk was cleared: tags that left at once, the gusts it took, how many clears this visit */
  onClear?(tags: number, gusts: number, clears: number): void
  /** a gust (one stroke of the wave) */
  onGust?(): void
  /** the gust that sent the last tags on the desk flying (onClear follows when they are off screen) */
  onClearing?(): void
  /** a tag left the screen */
  onTagGone?(): void
  /** the fifth tag: the lid rattles */
  onLid?(): void
  /** Mum's tag was lifted by a gust and came back down where it was */
  onMum?(): void
  /** a gust with nothing on the desk */
  onWaveEmpty?(): void
  /** 20 s open and untouched */
  onIdleOpen?(): void
  /** the seed shells skittered off the desk, at this point (CSS px) */
  onShells?(at: readonly [number, number]): void
  /** a tag landed (the count on the desk) */
  onTag?(n: number): void
}

export interface GameApi {
  counts(): Counts
  /** the leaf's words: the player's own (own = true) stay until changed; otherwise the leaves take turns */
  setWords(own: string): void
  /** a point just above the closed fan (CSS px), for the slap portal */
  fanAt(): readonly [number, number]
  /** which leaf is showing: 0 the player's own words, 1–4 the built-in ones */
  leaf(): number
  snapshot(): HTMLCanvasElement
  dispose(): void
}

export interface GameOpts {
  /** the four leaves in this language */
  leaves: readonly string[]
  /** the eight tags; the relatives' indices, for the New Year window */
  tags: readonly string[]
  relatives: readonly number[]
  newYear: boolean
  mum: string
  /** the first tag, for a recipient: someone handed you a fan */
  gift?: string
  /** the player's own words ('' for none) and the first leaf (0 own, 1..4) */
  own: string
  leaf: number
  ja: boolean
}

interface Layout {
  W: number
  H: number
  dpr: number
  /** the pivot, the fan's scale, the UI scale */
  px: number
  py: number
  fk: number
  k: number
  pot: { x: number; y: number; s: number }
  shells: { x: number; y: number; s: number }
  /** where tags settle */
  slots: [number, number][]
  desktop: boolean
}

function layoutFor(W: number, H: number): Layout {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const desktop = W >= 700 && W > H * 0.9
  if (!desktop) {
    const k = Math.min(W / 390, H / 844)
    const ox = (W - 390 * k) / 2
    const oy = Math.max(0, (H - 844 * k) / 2)
    const at = (x: number, y: number): [number, number] => [ox + x * k, oy + y * k]
    const [px, py] = at(195, 560)
    const [tx, ty] = at(86, 736)
    const [sx, sy] = at(306, 748)
    const slots: [number, number][] = [
      [112, 152], [280, 186], [126, 236], [270, 280], [168, 322],
    ].map(([x, y]) => at(x, y))
    return { W, H, dpr, px, py, fk: k, k, pot: { x: tx, y: ty, s: k }, shells: { x: sx - 10 * k, y: sy - 6 * k, s: k * 1.75 }, slots, desktop }
  }
  // the same desk, more mat: the fan at 1.6x, centred
  const fk = Math.min(1.6, (H - 120) / 330, W / 520)
  const k = Math.min(1.25, H / 760)
  const px = W / 2
  const py = Math.min(H - 110 * fk, H * 0.5 + 190 * fk * 0.5)
  const half = 178 * fk
  const slots: [number, number][] = [
    [W / 2 - half * 0.95, 140], [W / 2 + half * 0.2, 128], [W / 2 - half * 0.3, 196], [W / 2 + half * 1.0, 180], [W / 2 - half * 1.45, 236],
  ]
  return {
    W, H, dpr, px, py, fk, k,
    pot: { x: Math.max(110 * k, W / 2 - half - 150 * k), y: H - 120 * k, s: k * 1.3 },
    shells: { x: Math.min(W - 80 * k, W / 2 + half + 140 * k), y: H - 110 * k, s: k * 1.7 },
    slots, desktop,
  }
}

interface Tag {
  text: string
  mum: boolean
  spr: Spr
  sh: Spr
  x: number
  y: number
  r: number
  hx: number
  hy: number
  hr: number
  slot: number
  st: 'in' | 'rest' | 'air' | 'fly' | 'out'
  t: number
  vx: number
  vy: number
  vr: number
  lift: number
  sum: number
  /** when it landed (Mum's leaves 20 s later) */
  at: number
}

interface Shell {
  x: number
  y: number
  r: number
  v: number
  vx: number
  vy: number
  vr: number
  z: number
}

interface Puff {
  x: number
  y: number
  vx: number
  age: number
  life: number
  v: number
  s: number
  ph: number
}

interface Pt {
  x: number
  y: number
}

export function startGame(host: HTMLElement, hooks: GameHooks, opts: GameOpts): GameApi {
  const mkCanvas = (alpha = true) => {
    const c = document.createElement('canvas')
    c.style.position = 'fixed'
    c.style.left = '0'
    c.style.top = '0'
    host.appendChild(c)
    return { c, g: c.getContext('2d', { alpha })! }
  }
  const desk = mkCanvas(false)
  /** the fan alone: redrawn only when it moves (the gate's 4x throttle dropped frames re-rastering it every frame) */
  const fanL = mkCanvas()
  /** the tags lying still */
  const tagsL = mkCanvas()
  const live = mkCanvas()
  live.c.style.touchAction = 'none'

  let L = layoutFor(innerWidth, innerHeight)
  const R = rng(SEED)

  // ---------------------------------------------------------------- sprites
  let S = 1
  let leafC: HTMLCanvasElement
  let shadow: Spr
  let ribs: Spr[] = []
  let guardL: Spr
  let guardR: Spr
  let rivet: Spr
  let tassel: Spr
  let stacks: (Spr | undefined)[] = []
  let pot: ReturnType<typeof bakePot>
  let steamSpr: Spr[] = []
  let shellSpr: Spr[] = []
  let words = opts.own
  let leafNo = opts.own ? 0 : clamp(Math.round(opts.leaf) || 1, 1, 4)
  let glyphs: string[] = []
  let kind: LeafKind = 'cjk'
  let half: ReturnType<typeof halfFromBoxes> = null
  let leafVersion = 0

  function leafText() {
    return leafNo === 0 && words ? words : opts.leaves[(Math.max(1, leafNo) - 1) % opts.leaves.length]
  }
  function bakeLeafNow() {
    glyphs = glyphsOf(leafText())
    kind = leafKind(glyphs, opts.ja)
    // the half window from where the glyphs actually sit (model.ts layoutGlyphs)
    half = halfFromBoxes(glyphs, glyphLayout(glyphs, kind).boxes)
    leafVersion++
    leafC = bakeLeaf(glyphs, kind, S, SEED + leafNo)
  }
  function bakeAll() {
    S = L.dpr * L.fk
    const sk = L.dpr * L.k
    bakeLeafNow()
    shadow = bakeFanShadow(S)
    ribs = []
    for (let i = 0; i <= PAIRS; i++) ribs.push(bakeRib(S, i % 3 === 1, 100 + i))
    guardL = bakeGuard(S, 3)
    guardR = bakeGuard(S, 4)
    rivet = bakeRivet(S)
    tassel = bakeTassel(S)
    // every stack size up front: a snap passes through all of them in a few frames
    stacks = []
    for (let n = 1; n <= PAIRS; n++) stacks[n] = bakeStack(n, S)
    pot = bakePot(L.dpr * L.pot.s)
    steamSpr = bakeSteam(L.dpr * L.pot.s)
    shellSpr = bakeShells(L.dpr * L.shells.s)
    for (const t of tags) {
      const b = bakeTag(t.text, sk, tagMaxW(t.mum), 7 + t.slot, t.mum)
      t.spr = b.tag
      t.sh = b.shadow
    }
  }
  const stackFor = (n: number) => (stacks[n] ??= bakeStack(n, S))
  const tagMaxW = (mum: boolean) => (mum ? 250 : 200)

  function paintDesk() {
    desk.c.style.width = `${L.W}px`
    desk.c.style.height = `${L.H}px`
    for (const l of [live, fanL, tagsL]) {
      l.c.width = Math.ceil(L.W * L.dpr)
      l.c.height = Math.ceil(L.H * L.dpr)
      l.c.style.width = `${L.W}px`
      l.c.style.height = `${L.H}px`
    }
    fanKey = ''
    restKey = ''
    const worn = L.desktop ? { x: L.px - 40 * L.fk, y: L.py - 90 * L.fk, r: 260 * L.fk } : { x: L.px - 50 * L.fk, y: L.py - 80 * L.fk, r: 230 * L.fk }
    bakeFelt(desk.c, L.W, L.H, L.dpr, worn)
    const g = desk.g
    g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0)
    const p = pot.body
    const s = L.pot.s
    g.drawImage(p.c, L.pot.x - p.ox * s, L.pot.y - p.oy * s, p.w * s, p.h * s)
  }

  // ---------------------------------------------------------------- state
  let now = 0
  let theta = 0
  /** an overshoot after a snap or slap, drawn as a small swing of the whole fan (degrees) */
  let swing = 0
  let anim: { from: number; to: number; t0: number; dur: number; kind: 'snap' | 'slap' } | null = null
  let settle: { from: number; t0: number } | null = null
  const hist: { t: number; th: number }[] = []
  let lastPairs = 0
  let wasOpen = false
  let wasClosed = true
  let fingers: 1 | 2 = 1
  /** the half window: when θ entered it */
  let halfSince = -1
  let halfFired = false
  let lastTouch = 0
  let idleFired = false
  const counts: Counts = { cleared: 0, opens: 0, slaps: 0, clears: 0 }

  // the wave
  let waveOff = 0
  let waveAnchor = 0
  let waveVy = 0
  let squash = 1
  let stroke: { dir: number; travel: number; t0: number; y: number } | null = null
  let gustsSinceClear = 0
  let wind = 0
  /** 0 on the desk, 1 held up and waving: the shadow falls further away */
  let lifted = 0

  // the tassel: an angle from straight down, and its speed
  let tas = 0.45
  let tasV = 0

  // tags
  const tags: Tag[] = []
  let tagIx = 0
  let nextTagAt = TAG_FIRST
  let mumDone = false
  let mumSeen = false
  let leftThisClear = 0
  let lidFired = false
  let lidAt = 0
  let lid = { x: 0, y: 0 }
  let slapJump = -1

  // shells
  const shells: Shell[] = []
  let shellSum = 0
  let shellsGone = false
  let shellsLeft = false
  {
    const r = rng(SEED * 13 + 5)
    for (let i = 0; i < 12; i++) {
      const a = r() * Math.PI * 2
      const d = Math.sqrt(r()) * 15
      shells.push({ x: Math.cos(a) * d * 1.25, y: Math.sin(a) * d * 0.85, r: r() * Math.PI * 2, v: Math.floor(r() * 8), vx: 0, vy: 0, vr: 0, z: 0 })
    }
  }

  // steam
  const puffs: Puff[] = []
  let puffAcc = 0

  // ---------------------------------------------------------------- the fan's geometry on screen
  /** a screen point in the fan's frame (design units about the pivot, before any wave) */
  function toFan(x: number, y: number): Pt {
    return { x: (x - L.px) / L.fk, y: (y - L.py - waveOff) / L.fk }
  }
  const pivotScreen = (): readonly [number, number] => [L.px, L.py + waveOff]

  function setTheta(th: number) {
    const v = clamp(th, 0, FULL)
    const p = pairsOpen(v)
    const d = p - lastPairs
    if (d !== 0 && !anim) {
      sound.tick(p, d > 0)
    }
    // the tassel lags the guard
    tasV -= rad(v - theta) * 5
    lastPairs = p
    const prev = theta
    theta = v
    const t = evNow()
    hist.push({ t, th: v })
    while (hist.length > 2 && t - hist[0].t > 160) hist.shift()
    // a fling that carries the guard all the way to an end is a slap (or a snap), not a slow close
    if (!anim) {
      const w = omega()
      if (v <= 1e-6 && prev > 1e-6 && w <= -SNAP_MIN) {
        sound.slap(Math.min(3, pairsOpen(prev)))
        tasV += 4
        landSlap()
        return
      }
      if (v >= FULL - 1e-6 && prev < FULL - 1e-6 && w >= SNAP_MIN) {
        sound.snap(1)
        tasV -= 4
        if (!REDUCED) settle = { from: OVERSHOOT, t0: now }
        wasOpen = false
        checkEnds(1)
        return
      }
    }
    checkEnds()
  }

  /** the slap landed: the desk jumps, the lid rattles, it counts */
  function landSlap() {
    if (!REDUCED) settle = { from: -OVERSHOOT, t0: now }
    counts.slaps++
    slapJump = now
    lidAt = now
    wasClosed = false
    checkEnds(1)
  }

  /** input time: the real clock (several pointer events can arrive inside one frame), the virtual one in stills */
  const evNow = () => (SHOT ? now : performance.now() - t0)

  function checkEnds(how: 0 | 1 = 0) {
    if (theta >= FULL - 1e-6 && !wasOpen) {
      wasOpen = true
      counts.opens++
      hooks.onOpen?.(how, fingers)
    }
    if (theta < FULL - 8) wasOpen = false
    if (theta <= 1e-6 && !wasClosed) {
      wasClosed = true
      hooks.onClose?.(how)
      // after a clear, the next leaf (the player's own words stay)
      if (needNextLeaf && !(words && leafNo === 0)) {
        leafNo = (leafNo % 4) + 1
        bakeLeafNow()
      }
      needNextLeaf = false
    }
    if (theta > 8) wasClosed = false
  }
  let needNextLeaf = false

  /** the mean angular speed over the last 80 ms (degrees a second) */
  function omega() {
    const cut = evNow() - 80
    let a = hist[0]
    for (const h of hist) if (h.t <= cut) a = h
    const b = hist[hist.length - 1]
    if (!a || !b || b.t - a.t < 8) return 0
    return ((b.th - a.th) / (b.t - a.t)) * 1000
  }

  function release() {
    const w = omega()
    hist.length = 0
    if (w >= SNAP_MIN && theta < FULL) startAnim(FULL, 'snap')
    else if (w <= -SNAP_MIN && theta > 0) startAnim(0, 'slap')
  }

  function startAnim(to: number, k: 'snap' | 'slap') {
    const from = theta
    const remaining = Math.abs(pairsOpen(to) - pairsOpen(from))
    const dur = (Math.abs(to - from) / SNAP_SPEED) * 1000
    anim = { from, to, t0: now, dur, kind: k }
    if (k === 'snap') sound.snap(remaining)
    else sound.slap(remaining)
    // the tassel swings
    tasV += k === 'snap' ? -4 : 4
  }

  function stepAnim() {
    if (anim) {
      const t = clamp((now - anim.t0) / Math.max(1, anim.dur), 0, 1)
      const e = t * t * (3 - 2 * t) * 0.3 + t * 0.7
      const prev = theta
      theta = anim.from + (anim.to - anim.from) * e
      tasV -= rad(theta - prev) * 5
      lastPairs = pairsOpen(theta)
      if (t >= 1) {
        const k = anim.kind
        theta = anim.to
        anim = null
        if (k === 'slap') landSlap()
        else {
          if (!REDUCED) settle = { from: OVERSHOOT, t0: now }
          wasOpen = false
          checkEnds(1)
        }
      }
    }
    if (settle) {
      const t = clamp((now - settle.t0) / SETTLE_MS, 0, 1)
      swing = settle.from * (1 - t) * (1 - t)
      if (t >= 1) {
        settle = null
        swing = 0
      }
    }
  }

  // ---------------------------------------------------------------- input
  const ptrs = new Map<number, Pt>()
  type Mode =
    | { k: 'none' }
    | { k: 'grab'; id: number; th0: number; phi0: number; phi: number }
    | { k: 'two'; l: number; r: number; th0: number; a0: number; a: number; dist: boolean; d0: number }
    | { k: 'pending'; id: number; x0: number; y0: number }
    | { k: 'wave'; id: number; lastY: number; lastT: number }
  let mode: Mode = { k: 'none' }
  let first = true

  const phiOf = (p: Pt) => {
    const f = toFan(p.x, p.y)
    return bearing(0, 0, f.x, f.y)
  }
  /** the angle between two touches as seen from the pivot (degrees, unwrapped by the caller) */
  const spread = (a: Pt, b: Pt) => phiOf(b) - phiOf(a)

  function beginGrab(id: number, p: Pt) {
    const phi = phiOf(p)
    mode = { k: 'grab', id, th0: theta, phi0: phi, phi }
  }
  function beginTwo() {
    const [[ia, a], [ib, b]] = [...ptrs.entries()]
    const fa = toFan(a.x, a.y)
    const fb = toFan(b.x, b.y)
    const close = Math.hypot(fa.x - fb.x, fa.y - fb.y) < 30
    // the touch further round (clockwise) is the travelling guard's: spread = its angle minus the other's
    const [l, r] = phiOf(a) <= phiOf(b) ? [ia, ib] : [ib, ia]
    const s = spread(ptrs.get(l)!, ptrs.get(r)!)
    mode = { k: 'two', l, r, th0: theta, a0: s, a: s, dist: close, d0: Math.hypot(fa.x - fb.x, fa.y - fb.y) }
    fingers = 2
  }

  function down(id: number, x: number, y: number) {
    lastTouch = now
    idleFired = false
    if (first) {
      first = false
      hooks.onFirst?.()
    }
    sound.unlock()
    ptrs.set(id, { x, y })
    anim = null
    if (ptrs.size === 2) {
      if (mode.k === 'wave') endWave()
      beginTwo()
      return
    }
    if (ptrs.size > 2) return
    fingers = 1
    const f = toFan(x, y)
    const r = Math.hypot(f.x, f.y)
    if (r > 230) return
    const phi = bearing(0, 0, f.x, f.y)
    const guardA = LEFT + theta
    const nearGuard = Math.abs(angleDelta(rad(phi), rad(guardA))) * Math.max(r, 40) < 40
    const onLeaf = r >= R_IN && r <= R_OUT + 10 && phi >= LEFT - 2 && phi <= guardA + 2
    if (theta >= WAVE_MIN && onLeaf && !nearGuard) mode = { k: 'pending', id, x0: x, y0: y }
    else beginGrab(id, { x, y })
  }

  function move(id: number, x: number, y: number) {
    const p = ptrs.get(id)
    if (!p) return
    p.x = x
    p.y = y
    lastTouch = now
    if (mode.k === 'pending' && mode.id === id) {
      const dx = x - mode.x0
      const dy = y - mode.y0
      if (Math.hypot(dx, dy) < 12 * L.k) return
      if (Math.abs(dy) > 1.5 * Math.abs(dx)) {
        mode = { k: 'wave', id, lastY: y, lastT: now }
        waveAnchor = y - waveOff * 1
        stroke = { dir: Math.sign(dy), travel: 0, t0: now, y }
      } else {
        beginGrab(id, { x: mode.x0, y: mode.y0 })
      }
    }
    if (mode.k === 'grab' && mode.id === id) {
      const phi = phiOf(p)
      // unwrap across ±180
      mode.phi += (angleDelta(rad(phi), rad(mode.phi)) * 180) / Math.PI
      setTheta(mode.th0 + (mode.phi - mode.phi0))
    } else if (mode.k === 'two') {
      const a = ptrs.get(mode.l)
      const b = ptrs.get(mode.r)
      if (!a || !b) return
      if (mode.dist) {
        // two touches that started within 30 px of each other: their distance instead
        const fa = toFan(a.x, a.y)
        const fb = toFan(b.x, b.y)
        setTheta(mode.th0 + (Math.hypot(fa.x - fb.x, fa.y - fb.y) - mode.d0) * 0.6)
      } else {
        const s = spread(a, b)
        mode.a += (angleDelta(rad(s), rad(mode.a)) * 180) / Math.PI
        setTheta(mode.th0 + (mode.a - mode.a0))
      }
    } else if (mode.k === 'wave' && mode.id === id) {
      waveMove(y)
    }
  }

  function up(id: number) {
    if (!ptrs.has(id)) return
    ptrs.delete(id)
    if (mode.k === 'two') {
      // the other finger carries on as one pointer
      const rest = [...ptrs.entries()][0]
      if (rest) {
        beginGrab(rest[0], rest[1])
        return
      }
      release()
      mode = { k: 'none' }
      return
    }
    if (mode.k === 'wave' && mode.id === id) endWave()
    else if (mode.k === 'grab' && mode.id === id) release()
    if (!ptrs.size) mode = { k: 'none' }
  }

  // ---------------------------------------------------------------- waving
  function waveMove(y: number) {
    if (mode.k !== 'wave' || !stroke) return
    const range = 40 * L.k
    // the fan follows the finger by up to 40 px each way: the anchor drags behind
    if (y - waveAnchor > range) waveAnchor = y - range
    if (y - waveAnchor < -range) waveAnchor = y + range
    const dt = Math.max(1, now - mode.lastT)
    const dy = y - mode.lastY
    waveVy = waveVy * 0.6 + ((dy / dt) * 1000) * 0.4
    mode.lastY = y
    mode.lastT = now
    waveOff = y - waveAnchor
    const dir = Math.sign(dy)
    if (dir && stroke.dir && dir !== stroke.dir && Math.abs(dy) > 0.5) {
      halfStroke()
      stroke = { dir, travel: Math.abs(dy), t0: now, y }
      return
    }
    if (dir) stroke.dir = dir
    stroke.travel += Math.abs(dy)
    if (stroke.travel >= 60 * L.k) {
      halfStroke()
      stroke = { dir: stroke.dir, travel: 0, t0: now, y }
    }
  }
  function halfStroke() {
    if (!stroke) return
    const secs = Math.max(0.03, (now - stroke.t0) / 1000)
    const speed = stroke.travel / L.k / secs
    if (stroke.travel < 8 * L.k) return
    gust(gustStrength(speed))
  }
  function endWave() {
    if (stroke && stroke.travel >= 20 * L.k) halfStroke()
    stroke = null
    mode = { k: 'none' }
    waveVy = 0
  }

  function gust(s: number) {
    gustsSinceClear++
    wind = Math.max(wind, s)
    sound.wave(s)
    let onDesk = 0
    const [px, py] = pivotScreen()
    for (const t of tags) {
      if (t.st === 'fly' || t.st === 'out') continue
      onDesk++
      t.sum += s
      let dx = t.x - px
      let dy = t.y - (py - 120 * L.fk)
      const d = Math.hypot(dx, dy) || 1
      dx /= d
      dy /= d
      const v = 260 * s * L.k
      t.vx = dx * v + (R() - 0.5) * 40 * s * L.k
      t.vy = dy * v - 30 * s * L.k
      t.vr = (R() - 0.5) * 7 * s + Math.sign(dx) * 2 * s
      t.lift = Math.min(1, t.lift + 0.6 + s * 0.4)
      t.t = now
      if (!t.mum && t.sum >= TAG_LEAVE - 1e-6) {
        t.st = 'fly'
        sound.tagLeave()
      } else t.st = 'air'
    }
    hooks.onGust?.()
    if (!onDesk) hooks.onWaveEmpty?.()
    // this gust sent every tag on the desk off: the clearing one
    else if (!deskTags()) hooks.onClearing?.()
    if (!shellsGone) {
      shellSum += s
      for (const sh of shells) sh.z = Math.max(sh.z, 1.5 * s)
      if (shellSum >= SHELL_LEAVE) {
        shellsGone = true
        const r = rng(SEED + 99)
        for (const sh of shells) {
          sh.vx = (260 + r() * 300) * L.k
          sh.vy = (r() - 0.5) * 90 * L.k
          sh.vr = (r() - 0.5) * 20
        }
      }
    }
  }

  // ---------------------------------------------------------------- tags
  function deskTags() {
    let n = 0
    for (const t of tags) if (t.st !== 'fly' && t.st !== 'out') n++
    return n
  }
  function freeSlot(): number {
    const used = new Set(tags.filter((t) => t.st !== 'fly' && t.st !== 'out').map((t) => t.slot))
    const order = [0, 1, 2, 3, 4]
    for (const i of order) if (!used.has(i)) return i
    return -1
  }
  function addTag(text: string, mum = false) {
    const slot = freeSlot()
    if (slot < 0) return
    const [sx, sy] = L.slots[slot]
    const r = rng(SEED * 31 + tagIx * 7 + slot)
    const b = bakeTag(text, L.dpr * L.k, tagMaxW(mum), 7 + slot, mum)
    // Mum's lands in the middle of the desk, over whatever is there
    const hx = mum ? L.W / 2 : clamp(sx + (r() - 0.5) * 16 * L.k, b.tag.w * L.k * 0.5 + 6, L.W - b.tag.w * L.k * 0.5 - 6)
    const hy = mum ? L.slots[2][1] + 4 * L.k : sy + (r() - 0.5) * 10 * L.k
    const hr = rad((r() - 0.5) * 8)
    tags.push({ text, mum, spr: b.tag, sh: b.shadow, x: hx + (r() - 0.5) * 50 * L.k, y: -40 * L.k, r: hr * 3, hx, hy, hr, slot, st: 'in', t: now, vx: 0, vy: 0, vr: 0, lift: 1, sum: 0, at: now })
  }
  function nextTagText(): { text: string; mum: boolean } {
    if (counts.clears >= 3 && !mumDone) {
      mumDone = true
      return { text: opts.mum, mum: true }
    }
    if (opts.gift && tagIx === 0 && !giftDone) {
      giftDone = true
      return { text: opts.gift, mum: false }
    }
    const pool = opts.newYear ? opts.relatives.map((i) => opts.tags[i]) : opts.tags
    const text = pool[tagIx % pool.length]
    tagIx++
    return { text, mum: false }
  }
  let giftDone = false

  function stepTags(dt: number) {
    if (now >= nextTagAt) {
      if (deskTags() < MAX_TAGS) {
        const n = nextTagText()
        addTag(n.text, n.mum)
      }
      nextTagAt = now + TAG_EVERY
    }
    const k = L.k
    for (const t of tags) {
      const age = now - t.t
      if (t.st === 'in') {
        const u = clamp(age / (REDUCED ? 1 : 700), 0, 1)
        const e = 1 - Math.pow(1 - u, 3)
        t.y = -40 * k + (t.hy + 40 * k) * e
        t.x += (t.hx - t.x) * Math.min(1, dt * 6)
        t.r = t.hr + (1 - e) * t.hr * 3 + Math.sin(age / 120) * (1 - e) * 0.15
        t.lift = 1 - e
        if (u >= 1) {
          t.st = 'rest'
          t.x = t.hx
          t.r = t.hr
          t.lift = 0
          t.at = now
          sound.tagLand()
          const n = deskTags()
          hooks.onTag?.(n)
          if (n >= MAX_TAGS && !lidFired) {
            lidFired = true
            hooks.onLid?.()
          }
        }
      } else if (t.st === 'air') {
        // a lift and a slide that dies away; Mum's comes back to where it was
        t.x += t.vx * dt
        t.y += t.vy * dt
        t.r += t.vr * dt
        const f = Math.exp(-dt * 5)
        t.vx *= f
        t.vy *= f
        t.vr *= f
        t.lift *= Math.exp(-dt * 3.2)
        if (t.mum && age > 120) {
          // it lifts, hangs, and drops straight back where it was
          const p = Math.min(1, dt * 12)
          t.x += (t.hx - t.x) * p
          t.y += (t.hy - t.y) * p
          t.r += (t.hr - t.r) * p
          t.lift *= Math.exp(-dt * 7)
        }
        if (t.lift < 0.04) {
          t.lift = 0
          t.st = 'rest'
          if (t.mum) {
            t.x = t.hx
            t.y = t.hy
            t.r = t.hr
            sound.tagLand()
            if (!mumSeen) {
              mumSeen = true
              hooks.onMum?.()
            }
          } else {
            t.hx = t.x
            t.hy = clamp(t.y, 90 * k, L.H - 40 * k)
            t.y = t.hy
            t.hr = t.r
          }
        }
      } else if (t.st === 'fly') {
        // gone: it keeps going, faster, spinning, until it is off the screen
        t.x += t.vx * dt
        t.y += t.vy * dt
        t.r += t.vr * dt
        const a = 1 + dt * 2.2
        t.vx *= a
        t.vy = t.vy * a - 60 * k * dt
        t.lift = Math.min(1.6, t.lift + dt)
        const m = 80 * k
        if (t.x < -m || t.x > L.W + m || t.y < -m || t.y > L.H + m) {
          t.st = 'out'
          counts.cleared++
          leftThisClear++
          hooks.onTagGone?.()
        }
      } else if (t.st === 'rest' && t.mum && now - t.at > MUM_STAYS) {
        // Mum's leaves by itself, slowly, the way it came
        t.st = 'fly'
        t.vx = 0
        t.vy = -60 * k
        t.vr = 0
        t.sum = 99
        mumLeaving = true
      }
    }
    for (let i = tags.length - 1; i >= 0; i--) if (tags[i].st === 'out') tags.splice(i, 1)
    // the desk cleared by a gust
    if (leftThisClear && !tags.length) {
      if (mumLeaving) {
        mumLeaving = false
        leftThisClear = 0
      } else {
        counts.clears++
        hooks.onClear?.(leftThisClear, gustsSinceClear, counts.clears)
        leftThisClear = 0
        gustsSinceClear = 0
        needNextLeaf = true
      }
      nextTagAt = now + TAG_AFTER_CLEAR
    }
  }
  let mumLeaving = false

  // ---------------------------------------------------------------- the rest of the desk
  function stepDesk(dt: number) {
    const k = L.k
    // shells: a jump on a slap, a shiver on a gust, and at 3.0 they skitter off the right edge
    for (const sh of shells) {
      sh.z *= Math.exp(-dt * 8)
      if (shellsGone) {
        sh.x += (sh.vx * dt) / L.shells.s
        sh.y += (sh.vy * dt) / L.shells.s
        sh.r += sh.vr * dt
        sh.vx *= Math.exp(-dt * 0.4)
      }
    }
    if (shellsGone && !shellsLeft) {
      const all = shells.every((sh) => L.shells.x + sh.x * L.shells.s > L.W + 20)
      if (all) {
        shellsLeft = true
        hooks.onShells?.([L.W - 24 * k, L.shells.y])
      }
    }
    // the wave relaxes when the finger is not moving it
    if (mode.k !== 'wave') {
      waveOff *= Math.exp(-dt * 9)
      waveVy *= Math.exp(-dt * 12)
    } else {
      waveVy *= Math.exp(-dt * 6)
    }
    squash = REDUCED ? 1 : 1 - 0.14 * clamp(Math.abs(waveVy) / 900 / k, 0, 1)
    wind *= Math.exp(-dt * 1.6)
    lifted += ((mode.k === 'wave' ? 1 : 0) - lifted) * Math.min(1, dt * 10)
    // the tassel: a damped pendulum about its rest, pushed by the fan
    tasV += (-(tas - 0.45) * 38 - tasV * 3.2 + (waveVy / 900) * (mode.k === 'wave' ? 2 : 0)) * dt
    tas += tasV * dt
    // steam: one wisp with nothing on the desk, one more per tag
    const wisps = Math.min(6, 1 + deskTags())
    puffAcc += dt * wisps * 1.5
    const s = L.pot.s
    while (puffAcc >= 1) {
      puffAcc -= 1
      const fromSpout = R() < 0.55
      const [ex, ey] = fromSpout ? POT.spout : POT.hole
      puffs.push({ x: L.pot.x + ex * s, y: L.pot.y + ey * s, vx: (R() - 0.5) * 6, age: 0, life: 3 + R() * 1.4, v: Math.floor(R() * steamSpr.length), s: 0.75 + R() * 0.3, ph: R() * 6 })
    }
    for (const p of puffs) {
      p.age += dt
      p.y -= 24 * s * dt
      // the gust bends it away from the fan (down and to the left) and thins it
      p.x += (p.vx + Math.sin(p.ph + p.age * 1.7) * 5 - wind * 90) * s * dt
      p.y += wind * 20 * s * dt
      p.s += dt * 0.35
    }
    for (let i = puffs.length - 1; i >= 0; i--) if (puffs[i].age > puffs[i].life) puffs.splice(i, 1)
    // the lid rattles at five tags (2 px, 12 Hz), and ticks once on a slap
    const rattle = deskTags() >= MAX_TAGS
    const tick = Math.floor(now / (1000 / 12))
    if (rattle && tick !== lastLidTick) {
      lastLidTick = tick
      const r = rng(tick)
      lid = { x: (r() - 0.5) * 2 * L.pot.s, y: (r() - 0.5) * 4 * L.pot.s }
      sound.lid()
    } else if (!rattle) {
      const since = now - lidAt
      lid = since < 90 && lidAt > 0 ? { x: 0, y: -1.5 * L.pot.s * (1 - since / 90) } : { x: 0, y: 0 }
    }
    // half-open: line 2 after 2 s inside the window
    if (half && !anim && mode.k !== 'two' && theta >= half.from && theta < half.to) {
      if (halfSince < 0) halfSince = now
      if (!halfFired && now - halfSince >= 2000) {
        halfFired = true
        hooks.onHalf?.(half.half, half.h)
      }
    } else halfSince = -1
    // open and untouched for 20 s
    if (theta >= FULL && !ptrs.size && !idleFired && now - lastTouch > 20000 && lastTouch > 0) {
      idleFired = true
      hooks.onIdleOpen?.()
    }
  }
  let lastLidTick = -1

  // ---------------------------------------------------------------- drawing
  let g = live.g
  let fanKey = ''
  let restKey = ''
  const draw = (s: Spr, x: number, y: number, k: number) => g.drawImage(s.c, x - s.ox * k, y - s.oy * k, s.w * k, s.h * k)

  function drawShells() {
    const s = L.shells.s
    const jump = slapJump >= 0 && now - slapJump < 220 ? Math.sin(((now - slapJump) / 220) * Math.PI) * 3 * L.k : 0
    for (const sh of shells) {
      const x = L.shells.x + sh.x * s
      const y = L.shells.y + sh.y * s - jump - sh.z * L.k
      if (x > L.W + 30) continue
      const sp = shellSpr[sh.v]
      g.save()
      g.translate(x, y)
      g.rotate(sh.r)
      draw(sp, 0, 0, s)
      g.restore()
    }
  }

  /** a stick (rib or guard) at fan angle a, in the fan's frame */
  function stick(s: Spr, a: number) {
    g.save()
    g.rotate(rad(a))
    g.drawImage(s.c, -s.ox, -s.oy, s.w, s.h)
    g.restore()
  }

  /** the fan at one opening angle, in its own frame (its shadow, and its body without the tassel), cached until θ or
   *  the leaf changes: a wave or a settled fan only re-composites two images */
  const FB = { x0: -212, y0: -212, w: 424, h: 240 }
  const shadowC = document.createElement('canvas')
  const bodyC = document.createElement('canvas')
  let spriteKey = ''
  function fanSprites(th: number) {
    const key = `${th.toFixed(2)}|${leafVersion}|${S}`
    if (key === spriteKey) return
    spriteKey = key
    const keep = g
    const w = Math.ceil(FB.w * S)
    const h = Math.ceil(FB.h * S)
    for (const [c, paint] of [
      [shadowC, paintShadow],
      [bodyC, paintBody],
    ] as const) {
      if (c.width !== w || c.height !== h) {
        c.width = w
        c.height = h
      }
      g = c.getContext('2d')!
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, w, h)
      g.setTransform(S, 0, 0, S, -FB.x0 * S, -FB.y0 * S)
      paint(th)
    }
    g = keep
  }

  /** the shadow on the mat under the open part, and under the sticks */
  function paintShadow(th: number) {
    const aT = LEFT + th
    if (th > 0.2) {
      g.save()
      sector(g, LEFT - 2, aT + 1, 0, R_OUT + 20)
      g.clip()
      g.drawImage(shadow.c, -shadow.ox, -shadow.oy, shadow.w, shadow.h)
      g.restore()
    }
    g.lineCap = 'round'
    g.strokeStyle = 'rgba(0,0,0,0.22)'
    for (const a of th > 0.2 ? [LEFT, aT] : [LEFT]) {
      const [x0, y0] = polar(-6, a)
      const [x1, y1] = polar(194, a)
      g.lineWidth = 13
      g.beginPath()
      g.moveTo(x0, y0)
      g.lineTo(x1, y1)
      g.stroke()
    }
  }

  /** ribs, leaf, the opening pair, the stack, the guards and the rivet */
  function paintBody(th: number) {
    const k = pairsOpen(th)
    const part = th - k * PAIR_DEG
    const aT = LEFT + th
    // the inner ribs: rib i sits at the right edge of pair i; closed pairs' ribs lie under the travelling guard
    for (let i = 1; i < PAIRS; i++) stick(ribs[i], LEFT + Math.min(i * PAIR_DEG, th))
    // the open pairs: the baked leaf, clipped
    if (k > 0) {
      g.save()
      sector(g, LEFT, LEFT + k * PAIR_DEG, R_IN - 1, R_OUT + 1)
      g.clip()
      g.drawImage(leafC, LEAF_BOX.x0, LEAF_BOX.y0, LEAF_BOX.w, LEAF_BOX.h)
      g.restore()
    }
    // the pair that is opening: its two faces squashed into its share of the angle, steeper and so more contrasted
    if (part > 0.01 && k < PAIRS) {
      const o = part / PAIR_DEG
      for (let side = 0; side < 2; side++) {
        const f = k * 2 + side
        const a0 = LEFT + k * PAIR_DEG + side * FACE_DEG
        const b0 = LEFT + k * PAIR_DEG + side * FACE_DEG * o
        g.save()
        g.rotate(rad(b0 + (FACE_DEG * o) / 2))
        g.scale(o, 1)
        g.rotate(-rad(a0 + FACE_DEG / 2))
        sector(g, a0, a0 + FACE_DEG, R_IN, R_OUT)
        g.clip()
        g.drawImage(leafC, LEAF_BOX.x0, LEAF_BOX.y0, LEAF_BOX.w, LEAF_BOX.h)
        g.fillStyle = faceLit(f) ? `rgba(255,252,240,${0.18 * (1 - o)})` : `rgba(90,70,35,${0.3 * (1 - o)})`
        g.fill()
        g.restore()
      }
    }
    // the closed stack under the travelling guard
    const n = PAIRS - k - (part > 0.01 ? 1 : 0)
    if (n > 0) {
      const st = stackFor(n)
      g.save()
      g.rotate(rad(aT))
      g.drawImage(st.c, -st.ox, -st.oy - R_IN, st.w, st.h)
      g.restore()
    }
    // the guards and the rivet
    stick(guardL, LEFT)
    stick(guardR, aT)
    g.drawImage(rivet.c, -rivet.ox, -rivet.oy, rivet.w, rivet.h)
  }

  function drawFan() {
    const th = clamp(theta, 0, FULL)
    const k = pairsOpen(th)
    fanSprites(th)
    g.save()
    g.translate(L.px, L.py + waveOff)
    if (squash !== 1) {
      const cy = -120 * L.fk
      g.translate(0, cy)
      g.scale(1, squash)
      g.translate(0, -cy)
    }
    g.rotate(rad(swing))
    g.scale(L.fk, L.fk)
    // the shadow, 8 px down and right on the mat; further away and fainter while the fan is held up and waved
    g.save()
    g.translate(8 + lifted * 16, 8 + lifted * 22)
    g.globalAlpha = 1 - lifted * 0.35
    g.drawImage(shadowC, FB.x0, FB.y0, FB.w, FB.h)
    g.restore()
    // a fast wave smears: two faint copies trailing behind it, and the air it pushes, ahead of it
    const sp = clamp(Math.abs(waveVy) / (700 * L.k), 0, 1)
    if (k > 0 && sp > 0.15 && !REDUCED) {
      const dir = Math.sign(waveVy) / L.fk
      for (let i = 2; i >= 1; i--) {
        g.globalAlpha = (0.32 * sp) / i
        g.drawImage(bodyC, FB.x0, FB.y0 - dir * 9 * i * sp, FB.w, FB.h)
      }
      g.globalAlpha = 1
      g.save()
      g.strokeStyle = `rgba(246,238,220,${0.3 * sp})`
      g.lineCap = 'round'
      for (let i = 0; i < 5; i++) {
        const a0 = LEFT + 12 + i * 26
        const r = R_OUT + 12 + (i % 2) * 9
        const off = dir > 0 ? 18 : 0
        g.lineWidth = 1.6 - (i % 2) * 0.6
        g.beginPath()
        g.arc(0, off, r, rad(a0) - Math.PI / 2, rad(a0 + 16) - Math.PI / 2)
        g.stroke()
      }
      g.restore()
    }
    g.drawImage(bodyC, FB.x0, FB.y0, FB.w, FB.h)
    // the tassel's cord, from the rivet, lying on the mat
    const len = 60
    const tx = Math.sin(tas - rad(swing)) * len
    const ty = Math.cos(tas - rad(swing)) * len
    g.beginPath()
    g.moveTo(0, 2)
    g.quadraticCurveTo(tx * 0.35 + 6, ty * 0.55, tx, ty)
    g.strokeStyle = 'rgba(0,0,0,0.25)'
    g.lineWidth = 2.6
    g.save()
    g.translate(1.5, 2)
    g.stroke()
    g.restore()
    g.strokeStyle = '#A3221B'
    g.lineWidth = 1.7
    g.stroke()
    g.strokeStyle = 'rgba(255,200,180,0.25)'
    g.lineWidth = 0.6
    g.setLineDash([1.4, 1.6])
    g.stroke()
    g.setLineDash([])
    g.save()
    g.translate(tx, ty)
    g.rotate(-(tas - rad(swing)))
    g.save()
    g.translate(1.5, 2)
    g.globalAlpha = 0.25
    g.drawImage(tassel.c, -tassel.ox, -tassel.oy, tassel.w, tassel.h)
    g.restore()
    g.drawImage(tassel.c, -tassel.ox, -tassel.oy, tassel.w, tassel.h)
    g.restore()
    g.restore()
  }

  function drawPot() {
    const s = L.pot.s
    const l = pot.lid
    // the lid in its gallery (the body is on the desk layer)
    draw(l, L.pot.x + lid.x, L.pot.y - 3 * s + lid.y + 3 * s, s)
    for (const p of puffs) {
      const u = p.age / p.life
      const a = Math.min(1, u * 4) * (1 - u) * (1 - wind * 0.6)
      if (a <= 0.01) continue
      const sp = steamSpr[p.v]
      g.globalAlpha = a
      draw(sp, p.x, p.y, s * p.s)
    }
    g.globalAlpha = 1
  }

  function drawTags(resting: boolean) {
    // the ones on the desk first, the ones in the air over them
    const order = tags.filter((t) => (t.st === 'rest') === resting).sort((a, b) => a.lift - b.lift)
    const k = L.k
    for (const t of order) {
      const lift = t.lift
      const sc = 1 + lift * 0.06
      g.save()
      g.translate(t.x + (3 + lift * 14) * k, t.y + (4 + lift * 18) * k)
      g.rotate(t.r)
      g.globalAlpha = 0.85 - lift * 0.35
      draw(t.sh, 0, 0, k * sc)
      g.restore()
      g.save()
      g.translate(t.x, t.y)
      g.rotate(t.r)
      // a tag in the air turns a little edge-on as it spins
      if (lift > 0.05) g.scale(sc * (1 - 0.18 * Math.abs(Math.sin(t.r * 1.3)) * Math.min(1, lift)), sc)
      draw(t.spr, 0, 0, k)
      g.restore()
    }
  }

  const frameMs: number[] = []
  function render() {
    const t0 = performance.now()
    // the fan: only when something about it changed
    const key = `${theta.toFixed(2)}|${swing.toFixed(2)}|${waveOff.toFixed(1)}|${squash.toFixed(3)}|${tas.toFixed(3)}|${lifted.toFixed(3)}|${waveVy.toFixed(0)}|${leafVersion}`
    if (key !== fanKey) {
      fanKey = key
      g = fanL.g
      g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0)
      g.clearRect(0, 0, L.W, L.H)
      drawFan()
      g = live.g
    }
    g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0)
    g.clearRect(0, 0, L.W, L.H)
    drawShells()
    // the tags lying still on the desk: their own layer, redrawn only when one lands, lifts or leaves
    let rk = `${L.W}`
    for (const t of tags) if (t.st === 'rest') rk += `|${t.text}@${t.x.toFixed(1)},${t.y.toFixed(1)},${t.r.toFixed(3)}`
    if (rk !== restKey) {
      restKey = rk
      g = tagsL.g
      g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0)
      g.clearRect(0, 0, L.W, L.H)
      drawTags(true)
      g = live.g
    }
    drawPot()
    drawTags(false)
    frameMs.push(performance.now() - t0)
    if (frameMs.length > 600) frameMs.shift()
  }

  function step(dt: number) {
    stepAnim()
    stepTags(dt)
    stepDesk(dt)
  }

  // ---------------------------------------------------------------- the loop
  let raf = 0
  let last = 0
  function frame(t: number) {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.05, (t - last) / 1000)
    last = t
    now = t - t0
    step(dt)
    render()
  }
  const t0 = performance.now()

  // ---------------------------------------------------------------- events
  const ev = (e: PointerEvent) => {
    if (SHOT) return
    const x = e.clientX
    const y = e.clientY
    if (e.type === 'pointerdown') {
      live.c.setPointerCapture?.(e.pointerId)
      down(e.pointerId, x, y)
    } else if (e.type === 'pointermove') move(e.pointerId, x, y)
    else up(e.pointerId)
  }
  for (const n of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) live.c.addEventListener(n, ev)

  function resize() {
    L = layoutFor(innerWidth, innerHeight)
    bakeAll()
    paintDesk()
    for (const t of tags) {
      t.x = clamp(t.x, 0, L.W)
      t.hx = clamp(t.hx, 0, L.W)
    }
    if (SHOT) render()
  }
  let resizeTimer = 0
  const onResize = () => {
    window.clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(resize, 120)
  }
  window.addEventListener('resize', onResize)

  // ---------------------------------------------------------------- the scripted stills
  /** advance the virtual clock by ms in 1/60 s steps */
  function run(ms: number) {
    const end = now + ms
    while (now < end) {
      now = Math.min(end, now + 1000 / 60)
      step(1 / 60)
    }
  }
  /** one pointer along fan-frame points (radius, angle), dt ms apart */
  const atFan = (r: number, a: number): [number, number] => {
    const [x, y] = polar(r, a)
    return [L.px + x * L.fk, L.py + y * L.fk + waveOff]
  }
  function dragArc(r: number, from: number, to: number, ms: number, lift = true) {
    const steps = Math.max(2, Math.round(ms / (1000 / 60)))
    let [x, y] = atFan(r, from)
    down(1, x, y)
    for (let i = 1; i <= steps; i++) {
      run(1000 / 60)
      ;[x, y] = atFan(r, from + ((to - from) * i) / steps)
      move(1, x, y)
    }
    if (lift) {
      run(100)
      up(1)
    }
  }
  /** a wave: vertical strokes on the leaf, amp px each way, period ms per half-stroke */
  function waveStrokes(halfs: number, amp: number, ms: number, end = true) {
    const [x, y0] = atFan(150, 20)
    down(2, x, y0)
    let y = y0
    let dir = -1
    const steps = Math.round(ms / (1000 / 60))
    // the first 12 px decide it is a wave
    for (let i = 0; i < 4; i++) {
      run(1000 / 60)
      y += dir * 5 * L.k
      move(2, x, y)
    }
    for (let h = 0; h < halfs; h++) {
      for (let i = 0; i < steps; i++) {
        run(1000 / 60)
        y += (dir * amp * 2 * L.k) / steps
        move(2, x, y)
      }
      dir = -dir
    }
    if (end) up(2)
  }

  async function shot(name: string) {
    const enAlt = Q.get('theta')
    switch (name) {
      case 'closed':
        run(2600)
        break
      case 'open':
        run(400)
        dragArc(150, LEFT + 2, LEFT + FULL + 6, 1400)
        run(600)
        break
      // the link preview: the half-open fan, 莫生 (seo.py's OG hook)
      case 'og':
      case 'half': {
        // the middle of the leaf's half window (recomputed from the upright layout), on a pair boundary if one is inside
        let target = enAlt ? Number(enAlt) : half ? Math.round((half.from + half.to) / 2) : 70
        if (!enAlt && half) {
          const b = Math.round(target / PAIR_DEG) * PAIR_DEG
          if (b > half.from + 1 && b < half.to - 1) target = b
        }
        run(400)
        dragArc(150, LEFT + 2, LEFT + 2 + target, 1600)
        run(2400)
        break
      }
      case 'tags':
        run(TAG_FIRST + TAG_EVERY * 4 + 900)
        run(1000 / 24)
        break
      case 'wave': {
        run(TAG_FIRST + TAG_EVERY * 3 + 900)
        dragArc(150, LEFT + 2, LEFT + FULL + 6, 900)
        run(500)
        // two lazy half-strokes, then a hard one, still moving: the tags are leaving
        waveStrokes(2, 26, 300, false)
        const p = ptrs.get(2)!
        const dir = -(stroke?.dir || -1)
        let y = p.y
        for (let i = 0; i < 6; i++) {
          run(1000 / 60)
          y += dir * 15 * L.k
          move(2, p.x, y)
        }
        run(1000 / 60)
        move(2, p.x, y + dir * 8 * L.k)
        run(70)
        break
      }
      case 'mum': {
        // three clears, then Mum's tag arrives with the others, and a hard gust
        run(400)
        dragArc(150, LEFT + 2, LEFT + FULL + 6, 900)
        for (let c = 0; c < 3; c++) {
          run(TAG_FIRST + 1200)
          for (let i = 0; i < 60 && deskTags() < 2; i++) run(500)
          run(800)
          waveStrokes(3, 36, 120)
          run(1800)
        }
        for (let i = 0; i < 200 && !tags.some((t) => t.mum && t.st === 'rest'); i++) run(250)
        for (let i = 0; i < 100 && deskTags() < 3; i++) run(250)
        run(900)
        waveStrokes(2, 40, 80)
        // the others are leaving; hers has come back down where it was
        for (let i = 0; i < 100 && !mumSeen; i++) run(50)
        run(60)
        break
      }
      case 'card':
        run(TAG_FIRST + TAG_EVERY * 2 + 900)
        dragArc(150, LEFT + 2, LEFT + FULL + 6, 900)
        waveStrokes(1, 40, 110, false)
        run(250)
        break
      default:
        run(2000)
    }
    render()
  }

  // ---------------------------------------------------------------- go
  const ready = async () => {
    try {
      await document.fonts?.load(`64px FanBrush`, glyphs.join('') || '莫')
    } catch {
      /* the system faces then */
    }
  }
  bakeAll()
  paintDesk()
  void ready().then(async () => {
    bakeLeafNow()
    if (SHOT) {
      await shot(SHOT)
    } else {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
    hooks.onReady()
  })

  const api: GameApi = {
    counts: () => ({ ...counts }),
    setWords(own: string) {
      words = own
      leafNo = own ? 0 : Math.max(1, leafNo)
      bakeLeafNow()
    },
    // just above the closed fan, which lies along the fixed guard
    fanAt: () => [L.px + Math.sin(rad(LEFT)) * 110 * L.fk, L.py - Math.cos(rad(LEFT)) * 110 * L.fk - 34 * L.k],
    leaf: () => leafNo,
    snapshot() {
      const c = document.createElement('canvas')
      c.width = live.c.width
      c.height = live.c.height
      const x = c.getContext('2d')!
      x.drawImage(desk.c, 0, 0)
      x.drawImage(fanL.c, 0, 0)
      x.drawImage(tagsL.c, 0, 0)
      x.drawImage(live.c, 0, 0)
      return c
    },
    dispose() {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      desk.c.remove()
      fanL.c.remove()
      tagsL.c.remove()
      live.c.remove()
    },
  }
  if (!SHOT || Q.has('debug')) {
    ;(window as unknown as { __fan: object }).__fan = {
      frameMs,
      get theta() {
        return theta
      },
      down,
      move,
      up,
      gust,
      glyphAt,
    }
  }
  return api
}
