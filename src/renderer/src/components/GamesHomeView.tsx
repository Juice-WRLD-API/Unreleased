// The Games tab's home: every game with how today is going (plays today,
// best score, longest live streaks, and whether you've played), plus 1v1.
// Server numbers: GET /games/ (docs/34-games.md); your own come from this device.
import { useEffect, useMemo, useState } from 'react'
import { Check, Crown, Flame, Swords, Users } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { useIsMobile } from '../hooks/useIsMobile'
import { GameBackdrop, GameCorners, GameSwitcher } from './gameShell'
import { BackButton } from './mobile/NavBar'
import VersusPicker from './VersusPicker'
import { fetchGamesSummary, type GameSummaryEntry, type GamesSummary } from '../lib/gamesApi'
import { gameIcon } from '../lib/gameIcons'
import { GAME_DEFS, GAME_ORDER, loadDailyProgress, loadGameStats, runOver } from '../lib/catalogueGames'
import { loadStats as loadHeardleStats, todayKey } from '../lib/heardle'
import { loadStats as loadWordleStats } from '../lib/wordle'
import type { ViewType } from '../types'

/** Some names are only invisible characters; the line would read "·  1d". */
const shownName = (name: string): string => (/[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : 'Someone')

interface Card {
  view: ViewType
  label: string
  blurb: string
  streak?: number
  doneToday?: boolean
  summary?: GameSummaryEntry
}

export default function GamesHomeView(): JSX.Element {
  const { setActiveView } = useStorePick('setActiveView')
  const isMobile = useIsMobile()
  const [summary, setSummary] = useState<GamesSummary | null>(null)
  // The 1v1 panels open the match socket, so only once asked for.
  const [showVersus, setShowVersus] = useState(false)

  useEffect(() => {
    let live = true
    fetchGamesSummary().then((s) => { if (live) setSummary(s) }).catch(() => {})
    return () => { live = false }
  }, [])

  const cards = useMemo((): Card[] => {
    const today = todayKey()
    const heardle = loadHeardleStats('daily')
    const wordle = loadWordleStats()
    const catalogue = GAME_ORDER.map((id): Card => {
      const def = GAME_DEFS[id]
      const stats = loadGameStats(id)
      const s = summary?.games.find((g) => g.id === id)
      const day = summary?.day ?? today
      const saved = loadDailyProgress(id, day)
      return {
        view: def.view,
        label: def.label,
        blurb: def.blurb,
        streak: stats.lastDay ? stats.streak : 0,
        doneToday: stats.lastDay === day || (saved ? runOver(id, saved.played, id === 'buyin' ? 5 : Number.POSITIVE_INFINITY) : false),
        summary: s,
      }
    })
    return [
      { view: 'heardle', label: 'Heardle', blurb: 'Name the song from a clip that grows with every miss.', streak: heardle.currentStreak, doneToday: heardle.lastDay === today },
      { view: 'wordle', label: 'Wordle', blurb: 'Spell out a song title, letter by letter.', streak: wordle.currentStreak, doneToday: wordle.lastDay === today },
      ...catalogue,
      { view: 'tierlist', label: 'Tier List', blurb: 'Rank songs from S to F and share the list.' },
    ]
  }, [summary])

  return (
    <div className="relative flex-1 min-w-0 w-full h-full overflow-y-auto pb-player">
      <GameBackdrop />
      {!isMobile && <GameCorners current="games" />}
      <div className={`relative mx-auto w-full max-w-4xl px-4 ${isMobile ? 'pt-4' : 'pt-6'} pb-10`}>
        {isMobile && <div className="-ml-2 mb-2"><BackButton label="Home" onClick={() => setActiveView('home')} /></div>}
        <GameSwitcher current="games" />
        <header className="mb-5">
          <h1 className="text-2xl font-black tracking-tight text-text-primary">Games</h1>
          <p className="text-xs text-text-muted">A new daily round of each one every day, unlimited play whenever you like.</p>
        </header>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => {
            const unavailable = c.summary && !c.summary.available
            const Icon = gameIcon(c.view)
            return (
              <button
                key={c.view}
                onClick={() => setActiveView(c.view)}
                className="group relative flex flex-col text-left rounded-2xl glass-card p-4 transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="flex items-center gap-2.5 w-full min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-accent/15 flex items-center justify-center shrink-0">
                    <Icon size={17} className="text-accent" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-text-primary truncate">{c.label}</span>
                    {c.summary && <span className="block text-[11px] text-text-muted">Daily #{c.summary.number}</span>}
                  </span>
                  {c.doneToday && (
                    <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-semibold">
                      <Check size={11} /> Played
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs text-text-secondary leading-relaxed">{unavailable ? 'Coming once there is enough data for it.' : c.blurb}</p>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted">
                  {c.streak !== undefined && (
                    <span className="flex items-center gap-1"><Flame size={11} className={c.streak ? 'text-accent' : ''} /> {c.streak ? `${c.streak} day streak` : 'No streak yet'}</span>
                  )}
                  {c.summary && (
                    <>
                      <span className="flex items-center gap-1"><Users size={11} /> {c.summary.plays_today} played today</span>
                      {c.summary.best_today != null && <span>Best today {c.summary.best_today}</span>}
                    </>
                  )}
                </div>
                {c.summary && c.summary.top_streaks.length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5 text-[11px] text-text-muted min-w-0 w-full">
                    <Crown size={11} className="text-accent shrink-0" />
                    <span className="truncate">
                      {c.summary.top_streaks.map((t) => `${shownName(t.display_name)} ${t.streak}d`).join(' · ')}
                    </span>
                  </div>
                )}
              </button>
            )
          })}
        </div>

        <section className="mt-8">
          <h2 className="flex items-center gap-2 text-sm font-bold text-text-primary mb-3"><Swords size={15} className="text-accent" /> 1v1</h2>
          {showVersus ? <VersusPicker /> : (
            <div className="rounded-2xl glass-card p-5 flex flex-wrap items-center gap-4">
              <p className="flex-1 min-w-[12rem] text-sm text-text-secondary">Play Heardle, Wordle or HiLo against someone else who&apos;s on right now.</p>
              <button onClick={() => setShowVersus(true)} className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-accent text-white text-sm font-semibold">
                <Swords size={14} /> Play 1v1
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
