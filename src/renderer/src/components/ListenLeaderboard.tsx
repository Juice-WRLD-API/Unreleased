import { useEffect, useState } from 'react'
import { Loader2, Trophy } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { fetchListenBoard, type ListenBoard, type ListenBoardRange } from '../lib/listeningLeaderboardApi'
import { updatePrivacySettings } from '../lib/userApi'
import type { DnaPeriod } from '../lib/listeningDna'
import { showAppToast } from '../lib/appToast'
import { PersonAvatar } from './PlaylistCollaborators'

// Wrapped's listening leaderboard: who logged the most plays in the period
// the page is showing. Only accounts with a public play history are on it;
// a hidden listener sees where they'd place and can join from here.

// The server ranks 7 days, 30 days and all time; calendar month and year
// borrow the nearest one, and the header says which it is.
const RANGE_FOR: Record<DnaPeriod, ListenBoardRange> = { '7': 'week', '30': 'month', month: 'month', year: 'all', all: 'all' }
const COLLAPSED = 10
const SHOWN_MAX = 50

// Wrapped remounts on every visit; keep the last board per range so the
// panel doesn't flash a spinner while it refreshes.
const lastBoards = new Map<ListenBoardRange, ListenBoard>()

const RANK_TINT = ['text-amber-300', 'text-zinc-300', 'text-orange-400']

const plural = (n: number, word: string): string => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

export default function ListenLeaderboard({ period }: { period: DnaPeriod }): JSX.Element {
  const range = RANGE_FOR[period]
  const { account, openPublicProfile, setShowUserAuth } = useStorePick('account', 'openPublicProfile', 'setShowUserAuth')
  const [board, setBoard] = useState<ListenBoard | null>(() => lastBoards.get(range) ?? null)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [joined, setJoined] = useState(false)
  const signedIn = !!account

  useEffect(() => {
    let live = true
    setBoard(lastBoards.get(range) ?? null)
    setError(null)
    setExpanded(false)
    fetchListenBoard(range, SHOWN_MAX)
      .then((b) => { lastBoards.set(range, b); if (live) setBoard(b) })
      .catch((e: Error) => { if (live) setError(e.message || 'Could not load the leaderboard') })
    return () => { live = false }
  }, [range, signedIn])

  // Joining turns on the public play history, the same switch as Settings →
  // Account. Optimistic: the account and the "you" row flip at once and go
  // back if the request fails. The board itself is cached on the server for
  // a few minutes, so the new row shows up there a little later.
  const join = async (): Promise<void> => {
    const before = useStore.getState().account
    if (!before) return
    const prevBoard = board
    useStore.setState({ account: { ...before, public_play_history: true } })
    if (board?.me) setBoard({ ...board, me: { ...board.me, listed: true } })
    setJoined(true)
    try {
      useStore.setState({ account: await updatePrivacySettings({ public_play_history: true }) })
    } catch {
      const now = useStore.getState().account
      if (now) useStore.setState({ account: { ...now, public_play_history: before.public_play_history } })
      setBoard(prevBoard)
      setJoined(false)
      showAppToast('Could not join the leaderboard. Try again.', { tone: 'error' })
    }
  }

  const entries = board?.entries ?? []
  const shown = expanded ? entries : entries.slice(0, COLLAPSED)
  const top = entries[0]?.plays ?? 0
  const me = board?.me ?? null
  const meShown = !!me && me.listed && shown.some((e) => e.user_id === me.user_id)
  const periodPhrase = range === 'week' ? 'this week' : range === 'month' ? 'in the last 30 days' : 'all time'

  return (
    <section className="glass-card relative rounded-2xl p-4 min-w-0">
      <div className="flex items-center gap-2 mb-3">
        <Trophy size={14} className="text-accent" />
        <h2 className="text-[11px] font-semibold uppercase tracking-widest text-text-muted flex-1">Top listeners</h2>
        {board && board.total > 0 && (
          <span className="text-text-muted text-[11px] tabular-nums">{plural(board.total, 'listener')} {periodPhrase}</span>
        )}
      </div>

      {error && !board ? (
        <p className="text-text-muted text-xs py-3">{error}</p>
      ) : !board ? (
        <div className="py-5 flex justify-center"><Loader2 size={16} className="animate-spin text-text-muted" /></div>
      ) : entries.length === 0 ? (
        <p className="text-text-muted text-xs py-3">Nobody on the board {periodPhrase} yet.</p>
      ) : (
        <ol className="space-y-0.5">
          {shown.map((e) => {
            const mine = e.user_id === account?.id
            return (
              <li
                key={e.user_id}
                className={`flex items-center gap-3 px-2 py-1.5 rounded-lg ${mine ? 'bg-accent/10' : ''}`}
              >
                <span className={`w-6 text-center text-xs font-bold tabular-nums shrink-0 ${RANK_TINT[e.rank - 1] ?? 'text-text-muted'}`}>{e.rank}</span>
                <PersonAvatar person={e} size={28} />
                <div className="min-w-0 flex-1">
                  <button
                    onClick={() => openPublicProfile(e.user_id)}
                    className="block max-w-full truncate text-left text-sm font-medium text-text-primary hover:underline"
                    title={e.display_name}
                  >
                    {mine ? `${e.display_name} (you)` : e.display_name}
                  </button>
                  <p className="text-text-muted text-[11px] tabular-nums">{plural(e.songs, 'song')}</p>
                </div>
                <div className="hidden sm:block w-24 shrink-0">
                  <div className="h-1.5 rounded-full bg-surface-raised overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent/70"
                      style={{ width: `${top > 0 ? Math.max(3, (e.plays / top) * 100) : 0}%` }}
                    />
                  </div>
                </div>
                <span className="text-text-secondary text-xs tabular-nums shrink-0 w-20 text-right">{plural(e.plays, 'play')}</span>
              </li>
            )
          })}
        </ol>
      )}

      {entries.length > COLLAPSED && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 text-accent hover:text-accent/80 text-xs font-semibold transition-colors"
        >
          {expanded ? 'Show less' : `Show top ${entries.length}`}
        </button>
      )}

      {/* Where you stand, when your row isn't already in the list above. */}
      {board && !signedIn && (
        <p className="mt-3 pt-3 border-t border-[var(--border)] text-text-muted text-xs">
          <button onClick={() => setShowUserAuth(true)} className="text-accent font-semibold hover:underline">Sign in</button>
          {' '}to see where you rank.
        </p>
      )}
      {board && me && !meShown && (
        <div className="mt-3 pt-3 border-t border-[var(--border)] flex items-center gap-3 flex-wrap">
          <p className="text-text-secondary text-xs flex-1 min-w-[200px]">
            {me.plays === 0
              ? `You haven't played anything ${periodPhrase}.`
              : me.listed
                ? <>You're <span className="font-semibold text-text-primary">#{me.rank}</span> with {plural(me.plays, 'play')}.</>
                : <>You'd be <span className="font-semibold text-text-primary">#{me.rank}</span> with {plural(me.plays, 'play')}. Your listening history is private, so you're not on the board.</>}
            {joined && ' Your listening history is public now; you\'ll show up on the board within a few minutes.'}
          </p>
          {!me.listed && (
            <button
              onClick={() => void join()}
              className="px-3 py-1.5 rounded-full bg-accent text-black text-xs font-semibold hover:scale-105 transition-transform shrink-0"
              title="Makes your listening history public on your profile (Settings → Account → Public profile → Listening history)"
            >
              Join the board
            </button>
          )}
        </div>
      )}
      {range === 'all' && !!me && me.plays > 0 && (
        <p className="mt-2 text-text-muted text-[11px]">
          The board counts up to your last 10,000 saved plays. Your own all-time total can be higher, since it includes older ones.
        </p>
      )}
    </section>
  )
}
