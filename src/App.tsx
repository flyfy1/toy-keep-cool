// Keep Cool / 莫生气 (fan.integ.life): a folding fan on a felt desk mat, against the relatives' questions. Spread it
// and it says 莫生气; stop halfway and it says 「莫生」. Wave it and the questions blow off the desk. Slap it shut.
// Mum's tag does not blow away.
import { useEffect, useRef, useState } from 'react'
import { MoreMenu } from './components/MoreMenu'
import { Hint } from './components/Hint'
import { applyMeta, list, locale, t, type Key } from './i18n'
import { type GameApi, startGame } from './game'
import { landing, parseWords, stats, syncWordsToUrl, wordsFromUrl } from './share'
import { sound } from './sound'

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

export default function App() {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<GameApi | null>(null)
  const [initial] = useState(() => leafWords(wordsFromUrl(12)[0] || ''))
  const [text, setText] = useState(initial)
  const [touched, setTouched] = useState(false)
  const [line, setLine] = useState<Line | null>(null)
  const [cleared, setCleared] = useState(0)
  const [card, setCard] = useState('')
  const urlTimer = useRef(0)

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
        onOpen(how) {
          if (how) snaps++
          const own = api.current && stats.words?.[0]
          if (own) oneLine('fan_l8', { w: own })
          else oneLine('fan_l1')
          if (snaps === 10) oneLine('fan_l6')
        },
        onClose(how) {
          if (how) {
            snaps++
            oneLine('fan_l5')
            if (snaps === 10) oneLine('fan_l6')
          }
        },
        onHalf(half) {
          oneLine('fan_l2', { half })
        },
        onClear(_n, _g, clears) {
          if (clears === 1) oneLine('fan_l3')
        },
        onTagGone() {
          setCleared((c) => c + 1)
        },
        onLid() {
          oneLine('fan_l4')
        },
        onMum() {
          oneLine('fan_mumline')
        },
        onWaveEmpty() {
          oneLine(WINTER ? 'fan_l7' : 'fan_l7b')
        },
        onIdleOpen() {
          oneLine('fan_l9')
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
      const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: object) => number }).requestIdleCallback
      if (ric) ric(() => sound.prewarm(), { timeout: 1500 })
      else window.setTimeout(() => sound.prewarm(), 600)
    }
    return () => {
      window.clearTimeout(timer)
      g.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function onText(value: string) {
    setText(value)
    const w = leafWords(value)
    stats.words = w ? [w] : []
    api.current?.setWords(w)
    window.clearTimeout(urlTimer.current)
    urlTimer.current = window.setTimeout(() => syncWordsToUrl(stats.words || []), 300)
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
            className="fixed left-1/2 top-3 z-20 w-72 max-w-[78vw] -translate-x-1/2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-center text-base text-white placeholder-white/45 placeholder:text-sm outline-none backdrop-blur-md focus:border-white/40 focus:bg-white/20"
          />
          <div className="pointer-events-none fixed inset-x-0 top-[55px] z-10 flex justify-center select-none">
            <span className="rounded-full bg-[#1E211D]/70 px-3 py-[5px] text-[12px] font-medium tabular-nums leading-none tracking-wide text-[#F3EAD6]/85 shadow-[0_2px_8px_rgba(0,0,0,.3)] backdrop-blur-sm">
              {t('fan_count', { n: cleared })}
            </span>
          </div>
        </>
      )}
      {line && !OG && SHOT !== 'card' && (
        <div key={line.id} style={SHOT ? { animation: 'none' } : { animationDuration: `${line.ms}ms` }} className="fan-line pointer-events-none fixed inset-x-0 top-[84px] z-10 flex justify-center px-6 select-none">
          <span className="max-w-[320px] text-balance rounded-2xl bg-[#1E211D]/82 px-3.5 py-1.5 text-center text-[15px] font-medium leading-snug tracking-wide text-[#F6EEDC] shadow-[0_4px_14px_rgba(0,0,0,.3)] backdrop-blur-sm">
            {line.text}
          </span>
        </div>
      )}
      {(!SHOT || Q.has('hint')) && <Hint text={t('hint_fan')} hidden={touched} />}
      {card && <img src={card} alt="" className="fixed inset-0 z-30 m-auto max-h-full max-w-full bg-[#262B25] object-contain" />}
      {UI && <MoreMenu current="fan" />}
    </>
  )
}
