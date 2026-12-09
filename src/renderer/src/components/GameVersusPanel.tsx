// 1v1 Wordle and HiLo (backend docs/34-games.md). Heardle's versus keeps its
// own panel (HeardleVersusPanel); VersusPicker chooses between them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowRight, Loader2, Search, Swords, Trophy, Users, WifiOff } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { PairPicker, useClipPreview } from './catalogueGameParts'
import { tileTone } from '../lib/wordleViewShared'
import { loadPools, type HeardleSong } from '../lib/heardle'
import { playableEntries, searchOptions, type WordleEntry } from '../lib/wordle'
import {
  fetchVersusLeaderboard, joinVersusQueue, leaveVersusQueue,
  type HiloVersusState, type VersusBoardEntry, type WordleVersusRow, type WordleVersusState,
} from '../lib/gamesApi'
import {
  connectVersus, versusForfeit, versusJoin, versusLeaveQueue, versusMove, versusOpen, versusRebind,
  type VersusEnd, type VersusMatched,
} from '../lib/versusSocket'

type Phase = 'idle' | 'queue' | 'playing' | 'ended'
type HiloMove = { round: number; pick: 0 | 1; correct: boolean; answer: 0 | 1; reveal: { a: number; b: number } }

const LABEL = { wordle: 'Wordle', hilo: 'HiLo' } as const
const RULES = {
  wordle: 'You both get the same hidden released song title. Six guesses each; solving in fewer guesses wins.',
  hilo: 'You both get the same pairs of songs. Pick the one with more plays until you miss; the longer run wins.',
} as const

function MiniBoard({ rows, length, tries, letters }: { rows: (WordleVersusRow | WordleVersusRow['states'])[]; length: number; tries: number; letters: boolean }): JSX.Element {
  const size = letters ? (length > 12 ? 'w-6 h-7 text-[11px]' : 'w-8 h-9 text-sm') : 'w-3 h-3'
  return (
    <div className="space-y-1">
      {Array.from({ length: tries }, (_, r) => {
        const row = rows[r]
        const states = row ? (Array.isArray(row) ? row : row.states) : null
        const key = row && !Array.isArray(row) ? row.key : ''
        return (
          <div key={r} className="flex gap-1 justify-center">
            {Array.from({ length }, (_, i) => (
              <span key={i} className={`${size} rounded-[4px] border flex items-center justify-center font-bold ${tileTone(states ? states[i] : 'empty')}`}>
                {letters ? key[i] ?? '' : ''}
              </span>
            ))}
          </div>
        )
      })}
    </div>
  )
}

export default function GameVersusPanel({ game }: { game: 'wordle' | 'hilo' }): JSX.Element {
  const { account } = useStorePick('account')
  const clip = useClipPreview()
  const [phase, setPhase] = useState<Phase>('idle')
  const [connected, setConnected] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [matchId, setMatchId] = useState<string | null>(null)
  const [wordle, setWordle] = useState<WordleVersusState | null>(null)
  const [hilo, setHilo] = useState<HiloVersusState | null>(null)
  const [opponent, setOpponent] = useState<{ rows: WordleVersusRow['states'][]; score: number; status: string }>({ rows: [], score: 0, status: 'playing' })
  const [lastMove, setLastMove] = useState<HiloMove | null>(null)
  const [sending, setSending] = useState<number | null>(null)
  const [end, setEnd] = useState<VersusEnd | null>(null)
  const [board, setBoard] = useState<VersusBoardEntry[] | null>(null)
  const phaseRef = useRef(phase)
  phaseRef.current = phase

  const applyMatched = useCallback((m: VersusMatched) => {
    setMatchId(m.match_id)
    versusRebind(m.match_id)
    setWordle(m.wordle ?? null)
    setHilo(m.hilo ?? null)
    setOpponent({ rows: [], score: 0, status: 'playing' })
    setLastMove(null)
    setEnd(null)
    setError(null)
    setPhase('playing')
  }, [])

  useEffect(() => {
    if (!account) return
    return connectVersus({
      onWaiting: () => setPhase((p) => (p === 'idle' || p === 'queue' ? 'queue' : p)),
      onMatched: (m) => { if (m.game === game) applyMatched(m) },
      onMove: (m) => {
        if (m.user_id === account.id) {
          setSending(null)
          if (m.wordle) setWordle(m.wordle)
          if (m.hilo) setHilo(m.hilo)
          if (m.move && 'round' in m.move) setLastMove(m.move)
        } else if (m.opponent) {
          setOpponent({ rows: m.opponent.rows ?? [], score: m.guess_count, status: m.status })
        }
      },
      onEnd: (e) => { setEnd(e); setSending(null); setPhase('ended') },
      onError: (msg) => { setSending(null); setError(msg) },
      onConnection: setConnected,
    })
  }, [account, applyMatched, game])

  // Back from a dropped socket mid-match: ask where things stand.
  useEffect(() => {
    if (!connected || phaseRef.current !== 'playing' || !account) return
    void joinVersusQueue(game).then((r) => {
      if (r.match_id && r.match_id === matchId) {
        if (r.wordle) setWordle(r.wordle)
        if (r.hilo) setHilo(r.hilo)
      } else if (r.queued) {
        void leaveVersusQueue()
      }
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])

  useEffect(() => {
    if (phase !== 'idle' && phase !== 'ended') return
    let live = true
    fetchVersusLeaderboard(game).then((b) => { if (live) setBoard(b.entries.slice(0, 10)) }).catch(() => {})
    return () => { live = false }
  }, [game, phase])

  const findMatch = (): void => {
    setError(null)
    setEnd(null)
    setPhase('queue')
    if (!versusJoin(game)) {
      // Socket down: the REST queue holds the place until it's back.
      void joinVersusQueue(game).then((r) => {
        if (!r.queued && r.match_id && r.game === game) applyMatched({ game, match_id: r.match_id, wordle: r.wordle, hilo: r.hilo })
      }).catch((e: Error) => setError(e.message))
    }
  }

  const cancel = (): void => {
    versusLeaveQueue()
    void leaveVersusQueue()
    setPhase('idle')
  }

  const forfeit = (): void => {
    versusForfeit()
    setPhase('idle')
  }

  if (!account) {
    return (
      <div className="rounded-2xl glass-card p-6 text-center">
        <Swords size={22} className="mx-auto text-accent mb-2" />
        <p className="text-sm text-text-primary font-semibold">Sign in to play {LABEL[game]} 1v1</p>
        <p className="text-xs text-text-muted mt-1">{RULES[game]}</p>
      </div>
    )
  }

  const won = end && !end.drawn && end.winner_id === account.id
  const myScore = end?.scores?.[String(account.id)]
  const theirScore = end?.scores ? Object.entries(end.scores).find(([id]) => id !== String(account.id))?.[1] : undefined

  return (
    <div className="space-y-4">
      {!connected && phase !== 'idle' && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-500/15 px-3 py-2 text-xs text-text-primary">
          <WifiOff size={13} /> Reconnecting to the match…
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-text-primary">
          <AlertCircle size={13} className="text-red-500" /> {error}
        </div>
      )}

      {phase === 'idle' && (
        <div className="rounded-2xl glass-card p-6 text-center">
          <Swords size={24} className="mx-auto text-accent mb-2" />
          <h2 className="text-lg font-bold text-text-primary">{LABEL[game]} 1v1</h2>
          <p className="text-sm text-text-secondary mt-1 max-w-md mx-auto">{RULES[game]}</p>
          <button onClick={findMatch} className="mt-5 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-accent text-white font-semibold">
            <Users size={15} /> Find an opponent
          </button>
        </div>
      )}

      {phase === 'queue' && (
        <div className="rounded-2xl glass-card p-6 text-center">
          <Loader2 size={22} className="mx-auto animate-spin text-accent mb-2" />
          <p className="text-sm text-text-primary font-semibold">Looking for someone to play…</p>
          <p className="text-xs text-text-muted mt-1">You&apos;ll be paired with the next person who joins {LABEL[game]} 1v1.</p>
          <button onClick={cancel} className="mt-4 px-4 py-2 rounded-full bg-[var(--fill-strong)] text-text-primary text-sm">Cancel</button>
        </div>
      )}

      {phase === 'playing' && game === 'hilo' && hilo && (
        <HiloMatch
          state={hilo}
          opponent={opponent}
          lastMove={lastMove}
          sending={sending}
          clip={clip}
          onPick={(round, pick) => {
            setSending(pick)
            setLastMove(null)
            if (!versusMove({ round, pick })) setError('Not connected. Your pick goes through once the match is back.')
          }}
          onNext={() => setLastMove(null)}
        />
      )}

      {phase === 'playing' && game === 'wordle' && wordle && (
        <WordleMatch
          state={wordle}
          opponentRows={opponent.rows}
          opponentStatus={opponent.status}
          sending={sending !== null}
          onGuess={(song) => {
            setSending(song.id)
            setError(null)
            if (!versusMove({ song_id: song.id })) setError('Not connected. Your guess goes through once the match is back.')
          }}
        />
      )}

      {phase === 'playing' && (
        <div className="text-center">
          <button onClick={forfeit} className="text-xs text-text-muted hover:text-red-500">Leave match (counts as a loss)</button>
        </div>
      )}

      {phase === 'ended' && end && (
        <div className="rounded-2xl glass-card p-6 text-center">
          <div className="text-3xl font-black text-text-primary">
            {end.reason === 'forfeit' ? (end.user_id === account.id ? 'You left' : 'They left. You win')
              : end.drawn ? 'Draw' : won ? 'You win' : 'You lose'}
          </div>
          {myScore !== undefined && theirScore !== undefined && (
            <p className="mt-1 text-sm text-text-muted">
              {game === 'hilo' ? `${myScore} to ${theirScore}` : `${myScore} guesses to ${theirScore}`}
            </p>
          )}
          {end.reveal && <p className="mt-3 text-sm text-text-secondary">The title was <span className="font-semibold text-text-primary">{end.reveal.name}</span></p>}
          <button onClick={findMatch} className="mt-5 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-accent text-white font-semibold">
            <Swords size={15} /> Play again
          </button>
        </div>
      )}

      {(phase === 'idle' || phase === 'ended') && board && board.length > 0 && (
        <div className="rounded-2xl glass-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-text-primary mb-2"><Trophy size={14} className="text-accent" /> {LABEL[game]} 1v1 wins</h3>
          <ol className="space-y-1">
            {board.map((e) => (
              <li key={e.user_id} className={`flex items-center gap-2.5 rounded-lg px-2 py-1 text-sm ${e.user_id === account.id ? 'bg-accent/10' : ''}`}>
                <span className="w-5 text-xs text-text-muted tabular-nums text-right">{e.rank}</span>
                <span className="flex-1 min-w-0 truncate text-text-primary">{e.display_name}</span>
                <span className="text-xs text-text-muted tabular-nums">{e.won}–{e.lost}{e.drawn ? `–${e.drawn}` : ''}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

function HiloMatch({ state, opponent, lastMove, sending, clip, onPick, onNext }: {
  state: HiloVersusState
  opponent: { score: number; status: string }
  lastMove: HiloMove | null
  sending: number | null
  clip: ReturnType<typeof useClipPreview>
  onPick: (round: number, pick: 0 | 1) => void
  onNext: () => void
}): JSX.Element {
  const picks = state.picks ?? []
  const rounds = state.rounds ?? []
  const showing = lastMove ? lastMove.round : picks.length
  const round = rounds[showing]
  const finished = state.status !== 'playing'
  return (
    <div>
      <div className="flex items-center gap-3 mb-3 text-sm">
        <span className="font-semibold text-text-primary">You {state.score}</span>
        <span className="text-text-muted">vs</span>
        <span className="font-semibold text-text-primary">Them {opponent.score}{opponent.status !== 'playing' ? ' (done)' : ''}</span>
        <span className="ml-auto text-xs text-text-muted">Which has more plays?</span>
      </div>
      {finished && !lastMove ? (
        <div className="rounded-2xl glass-card p-6 text-center">
          <p className="text-sm text-text-primary font-semibold">You finished with {state.score}.</p>
          <p className="text-xs text-text-muted mt-1">Waiting for your opponent ({opponent.score} so far)…</p>
        </div>
      ) : round ? (
        <>
          <PairPicker
            game="hilo"
            round={round}
            onPick={(p) => onPick(showing, p)}
            checking={sending as 0 | 1 | null}
            revealed={lastMove ? { pick: lastMove.pick, answer: lastMove.answer, reveal: lastMove.reveal } : null}
            clip={clip}
          />
          <div className="h-14 mt-4 flex items-center justify-center">
            {lastMove && (
              <button onClick={onNext} className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-accent text-white font-semibold">
                {finished ? 'Done' : 'Next'} <ArrowRight size={15} />
              </button>
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}

function WordleMatch({ state, opponentRows, opponentStatus, sending, onGuess }: {
  state: WordleVersusState
  opponentRows: WordleVersusRow['states'][]
  opponentStatus: string
  sending: boolean
  onGuess: (song: HeardleSong) => void
}): JSX.Element {
  const [entries, setEntries] = useState<WordleEntry[] | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    let live = true
    loadPools(['released']).then((pool) => { if (live) setEntries(playableEntries(pool)) }).catch(() => { if (live) setEntries([]) })
    return () => { live = false }
  }, [])
  const guessed = useMemo(() => new Set((state.guesses ?? []).map((g) => g.song_id)), [state.guesses])
  const options = useMemo(
    () => (entries && query.trim() ? searchOptions(entries, state.length, query, 8).filter((s) => !guessed.has(s.id)) : []),
    [entries, guessed, query, state.length],
  )
  const finished = state.status !== 'playing'
  return (
    <div className="grid sm:grid-cols-[1fr_auto] gap-5 items-start">
      <div className="rounded-2xl glass-card p-4">
        <div className="text-xs text-text-muted mb-3 text-center">{state.length} letters · {state.tries} guesses</div>
        <MiniBoard rows={state.guesses ?? []} length={state.length} tries={state.tries} letters />
        {!finished ? (
          <div className="relative mt-4">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={entries ? `A released title with ${state.length} letters` : 'Loading titles…'}
              disabled={!entries || sending}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[var(--fill)] text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/50"
            />
            {options.length > 0 && (
              <ul className="absolute z-10 left-0 right-0 mt-1 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] shadow-xl overflow-hidden">
                {options.map((s) => (
                  <li key={s.id}>
                    <button
                      onClick={() => { onGuess(s); setQuery('') }}
                      className="w-full text-left px-3 py-2 text-sm text-text-primary hover:bg-[var(--fill)]"
                    >
                      {s.name} <span className="text-text-muted text-xs">{s.era}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="mt-4 text-center text-sm text-text-primary">
            {state.status === 'won' ? 'Solved. ' : 'Out of guesses. '}
            {state.reveal ? <>It was <span className="font-semibold">{state.reveal.name}</span>. </> : null}
            <span className="text-text-muted">Waiting for your opponent…</span>
          </p>
        )}
      </div>
      <div className="rounded-2xl glass-card p-4">
        <div className="text-xs text-text-muted mb-2 text-center">Opponent{opponentStatus === 'won' ? ' · solved' : opponentStatus === 'lost' ? ' · out' : ''}</div>
        <MiniBoard rows={opponentRows} length={state.length} tries={state.tries} letters={false} />
      </div>
    </div>
  )
}
