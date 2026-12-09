// Keep Cool / 莫生气 (fan.integ.life): a folding fan on a felt desk mat, against the relatives' questions. Spread it
// and it says 莫生气; stop halfway and it says 「莫生」. Wave it and the questions blow off the desk. Slap it shut.
// Mum's tag does not blow away.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MoreMenu } from './components/MoreMenu'
import { Hint } from './components/Hint'
import { applyMeta, list, locale, t, type Key } from './i18n'
import { type GameApi, startGame } from './game'
import { landing, live, offer, parseWords, peakEvery, sharePeak, stats, syncWordsToUrl, trackLanding, wordsFromUrl } from './share'
import { act, startAnalytics, track } from './analytics'
import { sound } from './sound'

let booted = false
/** the picture for the card: the open fan with the tags in the air, 0.25 s after the gust that clears the desk
 *  (dropped when the words change, so the card never shows an old leaf) */
let clearSnap: HTMLCanvasElement | null = null

const Q = new URLSearchParams(location.search)
const SHOT = Q.get('shot')
const OG = SHOT === 'og'
/** shots that show the interface (the lead checks nothing sits under the text box or the pills) */
const UI = !SHOT || ['closed', 'open', 'half', 'tags', 'wave', 'mum'].includes(SHOT)
/** ?date= overrides the device's date */
const today = () => {
  const q = Q.get('date')
  if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) return q
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** 除夕 to 初七: 5 to 12 February 2027 */
const NEW_YEAR = today() >= '2027-02-05' && today() <= '2027-02-12'
/** December to February: fanning yourself in winter */
const WINTER = ['12', '01', '02'].includes(today().slice(5, 7))
/** the relatives' tags (the only ones used in the New Year window) */
const RELATIVES = [0, 2, 4, 5, 6]

/** the leaf takes up to 4 CJK or 10 Latin characters: the first word typed */
export function leafWords(raw: string): string {
  const w = parseWords(raw, 12)[0] || ''
  const cjk = /[぀-ヿ㐀-鿿]/.test(w)
  return Array.from(w).slice(0, cjk ? 4 : 10).join('').trim()
}

type Line = { text: string; id: number; ms: number }

/** a value only its own small component re-renders on (a toast or a count must not re-render the whole page mid-snap) */
function cell<T>(v: T) {
  let val = v
  const subs = new Set<() => void>()
  const sub = (f: () => void) => {
    subs.add(f)
    return () => {
      subs.delete(f)
    }
  }
  return {
    get: () => val,
    set(n: T) {
      val = n
      subs.forEach((f) => f())
    },
    use: (): T => useSyncExternalStore(sub, () => val),
  }
}
const lineCell = cell<Line | null>(null)
const clearedCell = cell(0)

function Counter() {
  const n = clearedCell.use()
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[55px] z-10 flex justify-center select-none">
      <span className="rounded-full bg-[#1E211D]/70 px-3 py-[5px] text-[12px] font-medium tabular-nums leading-none tracking-wide text-[#F3EAD6]/85 shadow-[0_2px_8px_rgba(0,0,0,.3)]">
        {t('fan_count', { n })}
      </span>
    </div>
  )
}

function LineView() {
  const line = lineCell.use()
  if (!line || OG || SHOT === 'card') return null
  return (
    <div key={line.id} style={SHOT ? { animation: 'none' } : { animationDuration: `${line.ms}ms` }} className="fan-line pointer-events-none fixed inset-x-0 top-[84px] z-10 flex justify-center px-6 select-none">
      <span className="max-w-[320px] text-balance rounded-2xl bg-[#1E211D]/88 px-3.5 py-1.5 text-center text-[15px] font-medium leading-snug tracking-wide text-[#F6EEDC] shadow-[0_4px_14px_rgba(0,0,0,.3)]">
        {line.text}
      </span>
    </div>
  )
}

/** CSS px from the bottom for the hint's lower edge. On a phone its default place (80 px from the bottom) is across
 *  the teapot and the pile of melon-seed shells; it sits just above them (a longer hint grows upward, toward the
 *  fan's tassel). A wide screen keeps the default. */
const hintTopFor = (): number | undefined => {
  // the same test and fit as game.ts layoutFor: the phone layout puts the teapot at design (86, 736) of 390 x 844
  const W = window.innerWidth
  const H = window.innerHeight
  if (W >= 700 && W > H * 0.9) return undefined
  const k = Math.min(W / 390, H / 844)
  return Math.round(H - (Math.max(0, (H - 844 * k) / 2) + 708 * k))
}

export default function App() {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<GameApi | null>(null)
  const [initial] = useState(() => leafWords(wordsFromUrl(12)[0] || ''))
  const [text, setText] = useState(initial)
  const [touched, setTouched] = useState(false)
  const [hintTop, setHintTop] = useState(hintTopFor)
  useEffect(() => {
    const on = () => setHintTop(hintTopFor())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  const setLine = lineCell.set
  const [card, setCard] = useState('')
  const urlTimer = useRef(0)
  const gaTimer = useRef(0)

  useEffect(() => {
    applyMeta('fan')
    stats.words = initial ? [initial] : []
    const queue: Line[] = []
    let busyUntil = 0
    let timer = 0
    const show = (text: string, ms = 3200) => {
      // a still shows the last line set
      if (SHOT) return setLine({ text, id: performance.now() + Math.random(), ms: 60000 })
      queue.push({ text, id: performance.now() + Math.random(), ms })
      pump()
    }
    const pump = () => {
      const now = performance.now()
      if (now < busyUntil || !queue.length) return
      const l = queue.shift()!
      busyUntil = now + l.ms
      setLine(l)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setLine(null)
        busyUntil = 0
        pump()
      }, l.ms)
    }
    const once = new Set<string>()
    const oneLine = (key: Key, vars: Record<string, string> = {}) => {
      if (once.has(key)) return
      once.add(key)
      show(t(key, vars))
    }
    let snaps = 0
    let slaps = 0
    let slapsSinceClear = 0
    let opens = 0
    let clears = 0
    /** the picture for the card: the open fan with the tags in the air, 0.25 s after the gust that clears the desk */
    clearSnap = null
    const data = () => ({ c: clearedCell.get(), o: opens, s: slaps })
    const peak = (quiet = false) => {
      if (SHOT || !api.current) return
      const p = { snap: clearSnap ?? api.current.snapshot(), data: data() }
      sharePeak('fan', p, quiet)
    }
    // once per page (StrictMode runs this effect twice in development)
    if (!SHOT && !booted) {
      booted = true
      startAnalytics('fan')
      trackLanding({ words: initial ? 1 : 0 })
    }
    const leafQ = Q.get('leaf')
    const g = startGame(
      host.current!,
      {
        onReady() {
          if (SHOT === 'card') {
            void import('./card').then(async (m) => {
              const cd = await m.makeCard('fan', { snap: g.snapshot(), data: { c: 7, o: 3, s: 2 } })
              setCard(cd.url)
              document.body.dataset.ready = '1'
            })
            return
          }
          document.body.dataset.ready = '1'
        },
        onFirst() {
          setTouched(true)
        },
        onOpen(how, fingers) {
          opens++
          if (how) snaps++
          const own = stats.words?.[0]
          if (own && api.current?.leaf() === 0) oneLine('fan_l8', { w: own })
          else oneLine('fan_l1')
          if (snaps === 10) oneLine('fan_l6')
          if (SHOT) return
          act('spread')
          if (how) act('snap')
          track('fan_open', { how, fingers, leaf: api.current?.leaf() ?? 1 })
        },
        onClose(how) {
          if (how) {
            snaps++
            slaps++
            slapsSinceClear++
            oneLine('fan_l5')
            if (snaps === 10) oneLine('fan_l6')
          }
          if (SHOT) return
          if (how) act('snap')
          track('fan_close', { how })
          // the first slap after a clear is a peak; after the third slap of the visit, the way to knock
          if (how && slapsSinceClear === 1 && clears > 0) peak()
          if (how && slaps === 3) offer('fan', 'slap', () => api.current?.fanAt() ?? null, 2000)
        },
        onHalf(half, h) {
          oneLine('fan_l2', { half })
          if (!SHOT) track('half', { g: h, leaf: api.current?.leaf() ?? 1 })
        },
        onClearing() {
          if (SHOT) return
          window.setTimeout(() => {
            clearSnap = api.current?.snapshot() ?? null
          }, 250)
        },
        onClear(n, gusts, c) {
          clears = c
          slapsSinceClear = 0
          if (c === 1) oneLine('fan_l3')
          if (SHOT) return
          track('clear', { tags: n, gusts })
          if (c === 1) peak()
          else if (c % 5 === 0) peak()
          else peakEvery('fan', c, { snap: clearSnap ?? g.snapshot(), data: data() })
        },
        onTagGone() {
          clearedCell.set(clearedCell.get() + 1)
        },
        onGust() {
          if (!SHOT) act('wave')
        },
        onLid() {
          oneLine('fan_l4')
          if (!SHOT) track('lid')
        },
        onMum() {
          oneLine('fan_mumline')
          if (!SHOT) track('mum')
        },
        onWaveEmpty() {
          oneLine(WINTER ? 'fan_l7' : 'fan_l7b')
        },
        onIdleOpen() {
          oneLine('fan_l9')
        },
        onShells(at) {
          if (!SHOT) offer('fan', 'shell', () => at, 1500)
        },
      },
      {
        leaves: list('fan_leaves'),
        tags: list('fan_tags'),
        relatives: RELATIVES,
        newYear: NEW_YEAR,
        mum: t('fan_mum'),
        gift: landing.recipient && initial ? t('fan_gift') : undefined,
        own: initial,
        leaf: leafQ !== null ? Number(leafQ) : initial ? 0 : 1,
        ja: locale === 'ja',
      },
    )
    api.current = g
    if (NEW_YEAR) window.setTimeout(() => oneLine('fan_l10'), SHOT ? 0 : 600)
    if (!SHOT) {
      live.data = data
      live.snap = () => clearSnap ?? api.current?.snapshot() ?? null
      const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: object) => number }).requestIdleCallback
      if (ric) ric(() => sound.prewarm(), { timeout: 1500 })
      else window.setTimeout(() => sound.prewarm(), 600)
    }
    // the session, on leaving: once per new count
    let sent = ''
    const onVis = () => {
      if (SHOT || document.visibilityState !== 'hidden') return
      const key = `${opens}|${clears}|${slaps}`
      if (key === sent || !(opens || clears || slaps)) return
      sent = key
      track('session_fan', { opens, clears, slaps })
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVis)
      g.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function onText(value: string) {
    setText(value)
    const w = leafWords(value)
    stats.words = w ? [w] : []
    api.current?.setWords(w)
    clearSnap = null
    window.clearTimeout(urlTimer.current)
    urlTimer.current = window.setTimeout(() => syncWordsToUrl(stats.words || []), 300)
    // only the length goes to GA, never the words
    window.clearTimeout(gaTimer.current)
    if (w) gaTimer.current = window.setTimeout(() => track('words_set', { len: Array.from(w).length }), 2000)
  }

  return (
    <>
      <div ref={host} />
      {UI && (
        <>
          <input
            value={text}
            maxLength={24}
            placeholder={t('fan_placeholder')}
            enterKeyHint="done"
            aria-label={t('fan_placeholder')}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="fixed left-1/2 top-3 z-20 w-72 max-w-[78vw] -translate-x-1/2 rounded-full border border-white/20 bg-[#2A2F29]/80 px-4 py-1.5 text-center text-base text-white placeholder-white/45 placeholder:text-sm outline-none focus:border-white/40 focus:bg-[#353B34]/90"
          />
          <Counter />
        </>
      )}
      <LineView />
      {(!SHOT || Q.has('hint')) && <Hint text={t('hint_fan')} hidden={touched} bottom={hintTop} />}
      {card && <img src={card} alt="" className="fixed inset-0 z-30 m-auto max-h-full max-w-full bg-[#262B25] object-contain" />}
      {UI && <MoreMenu current="fan" />}
    </>
  )
}
