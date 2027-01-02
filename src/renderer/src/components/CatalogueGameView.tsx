// One view for the four catalogue games (HiLo, Leaked First, Beat Credit,
// Buy-In): intro, daily or unlimited, the rounds, the result with share text,
// and the leaderboard. HiLo also has a 1v1 tab. Rules: lib/catalogueGames.ts;
// requests: lib/gamesApi.ts; backend docs/34-games.md.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle, ArrowRight, BarChart3, Check, Copy, Flame, HelpCircle, Loader2, Play, RotateCcw, Swords, X,
} from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { GameBackdrop, GameCorners, GameSwitcher } from './gameShell'
import { BackButton } from './mobile/NavBar'
import { GlassSegmented } from './GlassSegmented'
import { glassPillButton } from './glassControls'
import { GameCover, GameLeaderboardPanel, PairPicker, SongTile, useClipPreview, type TileState } from './catalogueGameParts'
import GameVersusPanel from './GameVersusPanel'
import {
  checkGamePick, fetchGameDaily, fetchGamePool, submitGameResult,
  type BeatRound, type BuyRound, type GameApiId, type GameDaily, type GamePool, type GameResultResponse, type GameRound, type PairRound,
} from '../lib/gamesApi'
import {
  BUYIN_ROUNDS, GAME_DEFS, buyinPoints, formatDay, formatUsd, gameShareText, isRight, leakGap, loadDailyProgress,
  loadGameStats, nextLocalRound, recordLocalResult, runOver, runScore, saveDailyProgress, unlimitedRounds,
  type LocalRound, type PlayedRound,
} from '../lib/catalogueGames'
import { formatCountdown } from '../lib/heardleViewShared'
import { copyText } from '../lib/clipboard'
import { shareOrigin } from '../lib/platform'

type Mode = 'daily' | 'unlimited' | 'versus'
type Phase = 'loading' | 'intro' | 'playing' | 'over' | 'error'

const MODE_KEY = 'unreleased:games:mode:'

function readMode(game: GameApiId): Mode {
  try {
    const m = localStorage.getItem(MODE_KEY + game)
    return m === 'unlimited' || (m === 'versus' && game === 'hilo') ? m : 'daily'
  } catch {
    return 'daily'
  }
}

function msToMidnight(): number {
  const now = new Date()
  const next = new Date(now)
  next.setHours(24, 0, 0, 0)
  return next.getTime() - now.getTime()
}

// ─── Rounds ───────────────────────────────────────────────────────────────────

function BeatPicker({ round, onPick, checking, revealed, clip }: {
  round: BeatRound
  onPick: (i: number) => void
  checking: number | null
  revealed: PlayedRound | null
  clip: ReturnType<typeof useClipPreview>
}): JSX.Element {
  return (
    <div className="grid sm:grid-cols-[minmax(0,15rem)_1fr] gap-4 items-start">
      <div className="max-w-[15rem] w-full mx-auto">
        <SongTile song={round.song} state="idle" clip={clip} disabled />
      </div>
      <div className="grid gap-2">
        {round.options.map((name, i) => {
          let tone = 'glass-card hover:bg-[var(--fill)]'
          if (revealed) {
            if (i === revealed.answer.answer) tone = 'bg-emerald-500/20 ring-2 ring-emerald-500'
            else if (i === revealed.pick) tone = 'bg-red-500/15 ring-2 ring-red-500'
            else tone = 'glass-card opacity-60'
          }
          return (
            <button
              key={name}
              onClick={() => onPick(i)}
              disabled={checking !== null || revealed !== null}
              className={`relative flex items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold text-text-primary transition-colors ${tone}`}
            >
              <span className="w-6 h-6 rounded-full bg-[var(--fill-strong)] text-[11px] text-text-muted flex items-center justify-center shrink-0">{i + 1}</span>
              <span className="flex-1 min-w-0 truncate">{name}</span>
              {checking === i && <Loader2 size={15} className="animate-spin text-text-muted" />}
              {revealed && i === revealed.answer.answer && <Check size={16} className="text-emerald-400" />}
              {revealed && i === revealed.pick && !revealed.correct && <X size={16} className="text-red-400" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function BuyPicker({ round, onPick, checking, revealed }: {
  round: BuyRound
  onPick: (amount: number) => void
  checking: boolean
  revealed: PlayedRound | null
}): JSX.Element {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const { buy } = round
  useEffect(() => { setValue(''); inputRef.current?.focus() }, [buy.id])
  const amount = Number(value.replace(/[$,\s]/g, ''))
  const valid = amount > 0 && Number.isFinite(amount)
  const when = buy.ended_on ?? buy.started_on
  return (
    <div className="rounded-2xl glass-card p-4 sm:p-5">
      <div className="text-[10px] font-bold uppercase tracking-widest text-text-muted mb-1">Group buy{when ? ` · ${formatDay(when)}` : ''}</div>
      <h3 className="text-lg font-bold text-text-primary leading-snug">{buy.title}</h3>
      {buy.blind && <p className="text-xs text-text-muted mt-0.5">Blind buy: the song wasn&apos;t named until it closed.</p>}
      {buy.songs.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {buy.songs.map((s) => (
            <div key={s.id} className="flex items-center gap-2 rounded-lg bg-[var(--fill)] pr-3 max-w-full">
              <GameCover url={s.image_url} className="w-9 h-9 rounded-lg shrink-0" />
              <span className="text-xs font-medium text-text-primary truncate">{s.name}</span>
            </div>
          ))}
        </div>
      )}
      {revealed ? (
        <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-text-muted">Listed goal</div>
            <div className="text-2xl font-bold text-text-primary tabular-nums">{formatUsd(Number(revealed.answer.answer))}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-text-muted">You said</div>
            <div className="text-lg font-semibold text-text-secondary tabular-nums">{formatUsd(revealed.pick)}</div>
          </div>
          <div className={`ml-auto text-2xl font-bold tabular-nums ${(revealed.points ?? 0) >= 50 ? 'text-emerald-400' : 'text-text-primary'}`}>
            +{revealed.points ?? 0}
          </div>
        </div>
      ) : (
        <form
          className="mt-5 flex gap-2"
          onSubmit={(e) => { e.preventDefault(); if (valid && !checking) onPick(Math.round(amount)) }}
        >
          <div className="relative flex-1">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted text-sm">$</span>
            <input
              ref={inputRef}
              inputMode="numeric"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Listed goal in USD"
              className="w-full h-11 pl-7 pr-3 rounded-xl bg-[var(--fill)] text-text-primary text-base tabular-nums placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/50"
            />
          </div>
          <button type="submit" disabled={!valid || checking} className="h-11 px-5 rounded-xl bg-accent text-white text-sm font-semibold disabled:opacity-40 flex items-center gap-2">
            {checking ? <Loader2 size={15} className="animate-spin" /> : 'Guess'}
          </button>
        </form>
      )}
    </div>
  )
}

// ─── The view ─────────────────────────────────────────────────────────────────

export default function CatalogueGameView({ game }: { game: GameApiId }): JSX.Element {
  const def = GAME_DEFS[game]
  const { account, setActiveView } = useStorePick('account', 'setActiveView')
  const isMobile = useIsMobile()
  const clip = useClipPreview()

  const [mode, setModeState] = useState<Mode>(() => readMode(game))
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState<string | null>(null)
  const [daily, setDaily] = useState<GameDaily | null>(null)
  const [pool, setPool] = useState<GamePool | null>(null)
  const [local, setLocal] = useState<LocalRound[]>([])
  const [played, setPlayed] = useState<PlayedRound[]>([])
  const [revealing, setRevealing] = useState(false)
  const [checking, setChecking] = useState<number | null>(null)
  const [result, setResult] = useState<GameResultResponse | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [showHow, setShowHow] = useState(false)
  const [boardKey, setBoardKey] = useState(0)
  const [countdown, setCountdown] = useState(msToMidnight())
  const usedRef = useRef(new Set<number>())
  const finishedRef = useRef(false)

  const setMode = (m: Mode): void => {
    clip.stop()
    setModeState(m)
    try { localStorage.setItem(MODE_KEY + game, m) } catch {}
  }

  useEffect(() => {
    const t = window.setInterval(() => setCountdown(msToMidnight()), 1000)
    return () => window.clearInterval(t)
  }, [])

  // ── Loading a mode ──
  const loadDaily = useCallback(async () => {
    setPhase('loading'); setError(null); setResult(null); setSaveError(null); setRevealing(false)
    finishedRef.current = false
    try {
      const d = await fetchGameDaily(game)
      setDaily(d)
      if (d.me) {
        const picks = d.me.details.picks ?? []
        const rows: PlayedRound[] = picks.map((pick, i) => {
          const answer = d.me!.answers[i]
          const n = typeof pick === 'number' ? pick : Number(pick)
          return { pick: n, answer, correct: isRight(game, n, answer), points: game === 'buyin' ? buyinPoints(n, Number(answer.answer)) : undefined }
        })
        setPlayed(rows)
        setResult({ ...d.me, duplicate: true, rank: null })
        finishedRef.current = true
        setPhase('over')
        return
      }
      const saved = loadDailyProgress(game, d.day)
      const rows = saved?.played ?? []
      setPlayed(rows)
      if (runOver(game, rows, d.total)) {
        setPhase('over')
      } else {
        setPhase(rows.length ? 'playing' : 'intro')
      }
    } catch (e) {
      setError((e as Error).message || 'Could not load today\'s game')
      setPhase('error')
    }
  }, [game])

  const startUnlimited = useCallback(async () => {
    setPhase('loading'); setError(null); setResult(null); setSaveError(null); setRevealing(false)
    finishedRef.current = false
    try {
      const p = pool ?? await fetchGamePool(game)
      setPool(p)
      usedRef.current = new Set()
      const first = nextLocalRound(p, 0, usedRef.current)
      if (!first) throw new Error('Not enough data for this game yet')
      setLocal([first])
      setPlayed([])
      setPhase('playing')
    } catch (e) {
      setError((e as Error).message || 'Could not load the game')
      setPhase('error')
    }
  }, [game, pool])

  useEffect(() => {
    if (mode === 'daily') void loadDaily()
    else if (mode === 'unlimited') setPhase('intro')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, game])

  const total = mode === 'daily' ? daily?.total ?? 0 : game === 'buyin' ? BUYIN_ROUNDS : Number.POSITIVE_INFINITY
  const index = revealing ? played.length - 1 : played.length
  const round: GameRound | null = mode === 'daily'
    ? daily?.rounds[index] ?? null
    : local[index]?.round ?? null
  const over = runOver(game, played, total)
  const score = runScore(game, played)

  // ── Finishing ──
  const finish = useCallback(async (rows: PlayedRound[]) => {
    if (finishedRef.current) return
    finishedRef.current = true
    const day = daily?.day ?? new Date().toISOString().slice(0, 10)
    const finalScore = runScore(game, rows)
    recordLocalResult(game, mode === 'daily' ? 'daily' : 'unlimited', finalScore, day)
    if (mode === 'daily' && daily) saveDailyProgress(game, { day: daily.day, played: rows, submitted: false })
    if (!account) return
    try {
      const res = mode === 'daily' && daily
        ? await submitGameResult({ game, mode: 'daily', day: daily.day, picks: rows.map((r) => r.pick) })
        : await submitGameResult({ game, mode: 'unlimited', rounds: unlimitedRounds(game, local, rows) })
      setResult(res)
      setBoardKey((k) => k + 1)
      if (mode === 'daily' && daily) saveDailyProgress(game, { day: daily.day, played: rows, submitted: true })
    } catch (e) {
      finishedRef.current = false
      setSaveError((e as Error).message || 'Your score wasn\'t saved')
    }
  }, [account, daily, game, local, mode])

  // A daily run finished on this device while signed out (or whose result
  // didn't go through) is sent once there's an account to send it with.
  useEffect(() => {
    if (mode !== 'daily' || phase !== 'over' || !account || !daily || result) return
    const saved = loadDailyProgress(game, daily.day)
    if (saved && !saved.submitted && runOver(game, saved.played, daily.total)) void finish(saved.played)
  }, [account, daily, finish, game, mode, phase, result])

  // ── Picking ──
  const pick = useCallback(async (value: number) => {
    if (checking !== null || revealing || over || !round) return
    clip.stop()
    let row: PlayedRound
    if (mode === 'daily' && daily) {
      setChecking(game === 'buyin' ? 0 : value)
      try {
        const res = await checkGamePick(game, daily.day, index, value)
        row = { pick: value, correct: res.correct, answer: { answer: res.answer, reveal: res.reveal }, points: res.points }
      } catch (e) {
        setChecking(null)
        setSaveError((e as Error).message || 'Could not check that pick')
        return
      }
      setChecking(null)
    } else {
      const answer = local[index].answer
      row = { pick: value, correct: isRight(game, value, answer), answer, points: game === 'buyin' ? buyinPoints(value, Number(answer.answer)) : undefined }
    }
    setSaveError(null)
    const rows = [...played, row]
    setPlayed(rows)
    setRevealing(true)
    if (mode === 'daily' && daily) saveDailyProgress(game, { day: daily.day, played: rows })
    if (runOver(game, rows, total)) void finish(rows)
  }, [checking, clip, daily, finish, game, index, local, mode, over, played, revealing, round, total])

  const next = (): void => {
    if (over) { setRevealing(false); setPhase('over'); return }
    if (mode === 'unlimited' && pool && !local[played.length]) {
      const r = nextLocalRound(pool, played.length, usedRef.current)
      if (!r) { setRevealing(false); setPhase('over'); return }
      setLocal((l) => [...l, r])
    }
    setRevealing(false)
  }

  // Enter moves on after a reveal; 1/2 (or A/B) pick on the pair games.
  useEffect(() => {
    if (phase !== 'playing') return
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (revealing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); next(); return }
      if (revealing || !round) return
      if ((game === 'hilo' || game === 'leaks') && ['1', '2', 'a', 'b', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        void pick(e.key === '1' || e.key === 'a' || e.key === 'ArrowLeft' ? 0 : 1)
      } else if (game === 'beats' && ['1', '2', '3', '4'].includes(e.key)) {
        void pick(Number(e.key) - 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const shareLink = `${shareOrigin()}${def.path}`
  const share = (): void => {
    void copyText(gameShareText(game, daily?.number ?? null, played, mode === 'daily' ? 'daily' : 'unlimited', shareLink))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const stats = useMemo(() => loadGameStats(game), [game, phase])
  const revealed = revealing ? played[played.length - 1] : null

  // ── Pieces ──
  const roundView = (): JSX.Element | null => {
    if (!round) return null
    if (game === 'hilo' || game === 'leaks') {
      return (
        <PairPicker
          game={game}
          round={round as PairRound}
          onPick={(p) => void pick(p)}
          checking={checking as 0 | 1 | null}
          revealed={revealed ? { pick: revealed.pick, answer: Number(revealed.answer.answer), reveal: revealed.answer.reveal } : null}
          clip={clip}
        />
      )
    }
    if (game === 'beats') {
      return <BeatPicker round={round as BeatRound} onPick={(i) => void pick(i)} checking={checking} revealed={revealed} clip={clip} />
    }
    return <BuyPicker round={round as BuyRound} onPick={(n) => void pick(n)} checking={checking !== null} revealed={revealed} />
  }

  const question = game === 'hilo' ? 'Which has more plays?'
    : game === 'leaks' ? 'Which surfaced first?'
      : game === 'beats' ? 'Who produced it?'
        : 'What was the listed goal?'

  const modeOptions = [
    { value: 'daily' as Mode, label: 'Daily' },
    { value: 'unlimited' as Mode, label: 'Unlimited' },
    ...(game === 'hilo' ? [{ value: 'versus' as Mode, label: '1v1', icon: <Swords size={13} /> }] : []),
  ]

  return (
    <div className="relative flex-1 min-w-0 w-full h-full overflow-y-auto pb-player">
      <GameBackdrop />
      {!isMobile && <GameCorners current={def.view} />}
      <div className={`relative mx-auto w-full max-w-3xl px-4 ${isMobile ? 'pt-4' : 'pt-6'} pb-10`}>
        {/* Phones: back to the Games list, as Heardle's and Wordle's phone views go back. */}
        {isMobile && <div className="-ml-2 mb-2"><BackButton label="Games" onClick={() => setActiveView('games')} /></div>}
        <GameSwitcher current={def.view} />

        <header className="flex flex-wrap items-center gap-3 mb-5">
          <div className="mr-auto min-w-0">
            <h1 className="text-2xl font-black tracking-tight text-text-primary">{def.label}</h1>
            <p className="text-xs text-text-muted">
              {mode === 'daily' && daily ? `Daily #${daily.number} · ${formatDay(daily.day)}` : def.blurb}
            </p>
          </div>
          <GlassSegmented<Mode> ariaLabel="Mode" value={mode} onChange={setMode} options={modeOptions} />
          <button onClick={() => setShowHow((v) => !v)} className={glassPillButton(showHow)} title="How to play">
            <HelpCircle size={14} /> {!isMobile && 'How to play'}
          </button>
        </header>

        {showHow && (
          <div className="rounded-2xl glass-card p-4 mb-5">
            <ul className="space-y-1.5 text-sm text-text-secondary list-disc pl-5">
              {def.how.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </div>
        )}

        {mode === 'versus' && <GameVersusPanel game="hilo" />}

        {mode !== 'versus' && phase === 'loading' && (
          <div className="py-24 flex justify-center"><Loader2 size={24} className="animate-spin text-text-muted" /></div>
        )}

        {mode !== 'versus' && phase === 'error' && (
          <div className="rounded-2xl glass-card p-6 text-center">
            <AlertCircle size={22} className="mx-auto text-text-muted mb-2" />
            <p className="text-sm text-text-primary">{error}</p>
            <button onClick={() => void (mode === 'daily' ? loadDaily() : startUnlimited())} className="mt-4 px-4 py-2 rounded-full bg-accent text-white text-sm font-semibold">
              Try again
            </button>
          </div>
        )}

        {mode !== 'versus' && phase === 'intro' && (
          <div className="rounded-2xl glass-card p-6 sm:p-8 text-center">
            <h2 className="text-xl font-bold text-text-primary">{def.blurb}</h2>
            <ul className="mt-4 space-y-1.5 text-sm text-text-secondary text-left max-w-md mx-auto list-disc pl-5">
              {def.how.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <div className="mt-5 flex items-center justify-center gap-4 text-xs text-text-muted">
              <span className="flex items-center gap-1"><Flame size={12} className={stats.streak ? 'text-accent' : ''} /> {stats.streak} day streak</span>
              <span>Best {mode === 'daily' ? stats.bestDaily : stats.bestUnlimited}</span>
            </div>
            <button
              onClick={() => (mode === 'daily' ? setPhase('playing') : void startUnlimited())}
              className="mt-6 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-accent text-white font-semibold"
            >
              <Play size={15} /> {mode === 'daily' ? `Play daily #${daily?.number ?? ''}` : 'Start'}
            </button>
            {!account && <p className="mt-3 text-[11px] text-text-muted">Sign in to put your scores on the leaderboard.</p>}
          </div>
        )}

        {mode !== 'versus' && phase === 'playing' && round && (
          <div>
            <div className="flex items-center gap-3 mb-3">
              <span className="text-sm font-semibold text-text-primary">{question}</span>
              <span className="ml-auto flex items-center gap-1.5 text-sm font-bold text-text-primary tabular-nums">
                {game === 'buyin'
                  ? <>{score} <span className="text-text-muted font-medium">pts · {Math.min(index + 1, total)}/{total}</span></>
                  : <><Flame size={14} className={score ? 'text-accent' : 'text-text-muted'} /> {score}</>}
              </span>
            </div>
            {game === 'leaks' && <p className="text-[11px] text-text-muted mb-3">{leakGap(index).label}</p>}
            {roundView()}
            <div className="h-14 mt-4 flex items-center justify-center">
              {revealing && (
                <button onClick={next} className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-accent text-white font-semibold">
                  {over ? 'See result' : 'Next'} <ArrowRight size={15} />
                </button>
              )}
              {saveError && !revealing && <p className="text-xs text-red-400">{saveError}</p>}
            </div>
          </div>
        )}

        {mode !== 'versus' && phase === 'over' && (
          <div className="space-y-5">
            <div className="rounded-2xl glass-card p-6 text-center">
              <div className="text-[10px] font-bold uppercase tracking-widest text-text-muted">
                {mode === 'daily' && daily ? `Daily #${daily.number}` : 'Unlimited'}
              </div>
              <div className="mt-1 text-5xl font-black text-text-primary tabular-nums">{score}</div>
              <div className="text-sm text-text-muted">
                {game === 'buyin' ? `points out of ${BUYIN_ROUNDS * 100}` : 'right in a row'}
                {mode === 'daily' && daily && game !== 'buyin' && score === daily.total ? ' · cleared the set' : ''}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-text-muted">
                {result?.streak ? <span className="flex items-center gap-1"><Flame size={12} className="text-accent" /> {result.streak} day streak</span> : null}
                {result?.rank ? <span>#{result.rank} today</span> : null}
                {!account && <span>Sign in to save your scores</span>}
              </div>
              <div className="mt-4 flex justify-center gap-0.5 flex-wrap max-w-sm mx-auto">
                {played.map((p, i) => (
                  <span
                    key={i}
                    className={`w-3.5 h-3.5 rounded-sm ${game === 'buyin'
                      ? ((p.points ?? 0) >= 80 ? 'bg-emerald-500' : (p.points ?? 0) >= 40 ? 'bg-amber-500' : (p.points ?? 0) > 0 ? 'bg-orange-500' : 'bg-red-500')
                      : p.correct ? 'bg-emerald-500' : 'bg-red-500'}`}
                  />
                ))}
              </div>
              {saveError && (
                <p className="mt-3 text-xs text-red-400">
                  {saveError} <button className="underline" onClick={() => void finish(played)}>Retry</button>
                </p>
              )}
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button onClick={share} className={glassPillButton(copied)}>
                  {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Share'}
                </button>
                {mode === 'unlimited' ? (
                  <button onClick={() => void startUnlimited()} className="inline-flex items-center gap-2 h-10 md:h-9 px-4 rounded-full bg-accent text-white text-sm font-semibold">
                    <RotateCcw size={14} /> Play again
                  </button>
                ) : (
                  <button onClick={() => setMode('unlimited')} className="inline-flex items-center gap-2 h-10 md:h-9 px-4 rounded-full bg-accent text-white text-sm font-semibold">
                    <Play size={14} /> Play unlimited
                  </button>
                )}
              </div>
              {mode === 'daily' && (
                <p className="mt-4 text-xs text-text-muted">Next daily in <span className="tabular-nums">{formatCountdown(countdown)}</span></p>
              )}
            </div>

            <RoundList game={game} rounds={mode === 'daily' ? daily?.rounds ?? [] : local.map((l) => l.round)} played={played} />

            <GameLeaderboardPanel game={game} initialMode={mode === 'unlimited' ? 'unlimited' : 'daily'} refreshKey={boardKey} />
          </div>
        )}

        {mode !== 'versus' && phase !== 'over' && phase !== 'loading' && (
          <div className="mt-8">
            <details className="group">
              <summary className="cursor-pointer list-none flex items-center gap-2 text-xs font-semibold text-text-muted hover:text-text-primary">
                <BarChart3 size={13} /> Leaderboard
              </summary>
              <div className="mt-3"><GameLeaderboardPanel game={game} initialMode={mode === 'unlimited' ? 'unlimited' : 'daily'} refreshKey={boardKey} /></div>
            </details>
          </div>
        )}
      </div>
    </div>
  )
}

/** What each round was, once the run is over. */
function RoundList({ game, rounds, played }: { game: GameApiId; rounds: GameRound[]; played: PlayedRound[] }): JSX.Element | null {
  if (!played.length) return null
  const label = (r: GameRound, p: PlayedRound): { title: string; detail: string } => {
    if ('a' in r) {
      const winner = Number(p.answer.answer) === 0 ? r.a : r.b
      const other = Number(p.answer.answer) === 0 ? r.b : r.a
      const v = (side: 'a' | 'b'): string => (game === 'hilo' ? `${Number(p.answer.reveal[side]).toLocaleString('en-US')}` : formatDay(String(p.answer.reveal[side])))
      return { title: `${winner.name} over ${other.name}`, detail: `${v('a')} vs ${v('b')}` }
    }
    if ('song' in r) return { title: r.song.name, detail: String(p.answer.reveal.producer) }
    return { title: r.buy.title, detail: `${formatUsd(Number(p.answer.answer))} goal · you said ${formatUsd(p.pick)} · +${p.points ?? 0}` }
  }
  return (
    <div className="rounded-2xl glass-card p-4">
      <h3 className="text-sm font-bold text-text-primary mb-2">Rounds</h3>
      <ol className="space-y-1.5 max-h-72 overflow-y-auto">
        {played.map((p, i) => {
          const r = rounds[i]
          if (!r) return null
          const { title, detail } = label(r, p)
          const tone: TileState = p.correct ? 'right' : 'wrong'
          return (
            <li key={i} className="flex items-start gap-2.5 text-sm">
              <span className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-white ${tone === 'right' ? 'bg-emerald-500' : 'bg-red-500'}`}>
                {p.correct ? <Check size={12} /> : <X size={12} />}
              </span>
              <span className="min-w-0">
                <span className="block text-text-primary truncate">{title}</span>
                <span className="block text-[11px] text-text-muted">{detail}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
