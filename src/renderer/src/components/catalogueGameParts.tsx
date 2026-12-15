// Pieces the catalogue games share: song tiles with a short clip, the
// two-song picker (HiLo, Leaked First, and HiLo 1v1) and the leaderboard.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, Music2, Pause, Play, Trophy, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { buildImageUrl, buildStreamUrl, smallCoverUrl } from '../lib/juicewrldApi'
import { FallbackImg } from './ProgressiveCover'
import { GlassSegmented } from './GlassSegmented'
import {
  fetchGameLeaderboard,
  type GameApiId, type GameLeaderboard, type GameMode, type GameSongCard, type LeaderboardRange, type PairRound,
} from '../lib/gamesApi'
import { formatDay, formatPlays } from '../lib/catalogueGames'

// ─── Clip preview ─────────────────────────────────────────────────────────────
// One element for the whole tab, outside the player and its effects chain, so
// a preview never touches the queue. Starting one pauses the player.

const CLIP_SECONDS = 9
let clipEl: HTMLAudioElement | null = null
let clipOwner: ((id: number | null) => void) | null = null
let clipTimer: number | undefined

function stopClip(): void {
  clipEl?.pause()
  window.clearTimeout(clipTimer)
  clipOwner?.(null)
}

export function useClipPreview(): { playingId: number | null; play: (song: GameSongCard) => void; stop: () => void } {
  const [playingId, setPlayingId] = useState<number | null>(null)
  const play = useCallback((song: GameSongCard) => {
    if (!song.path) return
    const st = useStore.getState()
    if (st.isPlaying) st.setIsPlaying(false)
    stopClip()
    clipOwner = setPlayingId
    const el = clipEl ?? (clipEl = new Audio())
    el.src = buildStreamUrl(song.path)
    el.volume = Math.max(0, Math.min(1, st.volume ?? 0.8))
    // Skip the intro: a third of the way in, or 45 s, whichever is sooner.
    el.onloadedmetadata = () => {
      const d = Number.isFinite(el.duration) ? el.duration : 0
      if (d > 20) el.currentTime = Math.min(45, d * 0.33)
    }
    el.play().catch(() => stopClip())
    setPlayingId(song.id)
    clipTimer = window.setTimeout(stopClip, CLIP_SECONDS * 1000)
  }, [])
  useEffect(() => () => { if (clipOwner === setPlayingId) stopClip() }, [])
  return { playingId, play, stop: stopClip }
}

// ─── Covers and tiles ─────────────────────────────────────────────────────────

export function GameCover({ url, className = '' }: { url: string | null | undefined; className?: string }): JSX.Element {
  const full = buildImageUrl(url)
  return (
    <div className={`relative overflow-hidden bg-[var(--fill)] ${className}`}>
      {full ? (
        <FallbackImg sources={[smallCoverUrl(full), full]} stallMs={5000} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-text-muted"><Music2 size={22} /></div>
      )}
    </div>
  )
}

const CATEGORY: Record<string, string> = {
  released: 'Released', unreleased: 'Unreleased', unsurfaced: 'Unsurfaced', recording_session: 'Session',
}

export type TileState = 'idle' | 'checking' | 'right' | 'wrong' | 'answer' | 'other'

/** A song as one side of a pair. The whole tile is the pick; the round play
 *  button only plays. Hovering for a moment plays too, on a mouse. */
export function SongTile({ song, state, reveal, onPick, disabled, clip, compact = false }: {
  song: GameSongCard
  state: TileState
  reveal?: string | null
  onPick?: () => void
  disabled?: boolean
  clip: ReturnType<typeof useClipPreview>
  compact?: boolean
}): JSX.Element {
  const hoverTimer = useRef<number>()
  const playing = clip.playingId === song.id
  const ring = state === 'right' || state === 'answer'
    ? 'ring-2 ring-emerald-500'
    : state === 'wrong' ? 'ring-2 ring-red-500' : ''
  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={() => { if (!disabled) onPick?.() }}
      onKeyDown={(e) => { if (!disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick?.() } }}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse' || !song.has_audio || disabled) return
        hoverTimer.current = window.setTimeout(() => clip.play(song), 450)
      }}
      onPointerLeave={() => {
        window.clearTimeout(hoverTimer.current)
        if (playing) clip.stop()
      }}
      className={`group relative flex flex-col rounded-2xl glass-card overflow-hidden text-left transition-transform duration-200 ${ring} ${
        disabled ? 'cursor-default' : 'cursor-pointer hover:-translate-y-0.5'
      } ${state === 'other' ? 'opacity-70' : ''}`}
    >
      <GameCover url={song.image_url} className={compact ? 'aspect-[4/3]' : 'aspect-square'} />
      {song.has_audio && (
        <button
          onClick={(e) => { e.stopPropagation(); if (playing) clip.stop(); else clip.play(song) }}
          title={playing ? 'Stop' : 'Play a few seconds'}
          className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/70 transition-colors"
        >
          {playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
        </button>
      )}
      {(state === 'right' || state === 'wrong') && (
        <span className={`absolute top-2 left-2 w-8 h-8 rounded-full flex items-center justify-center text-white ${state === 'right' ? 'bg-emerald-500' : 'bg-red-500'}`}>
          {state === 'right' ? <Check size={16} /> : <X size={16} />}
        </span>
      )}
      {state === 'checking' && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/30"><Loader2 size={22} className="animate-spin text-white" /></span>
      )}
      <div className="p-3 min-w-0">
        <div className="text-sm font-semibold text-text-primary leading-snug line-clamp-2">{song.name}</div>
        <div className="mt-0.5 text-[11px] text-text-muted truncate">
          {[song.era, CATEGORY[song.category] ?? song.category].filter(Boolean).join(' · ')}
        </div>
        {reveal != null && (
          <div className={`mt-2 text-base font-bold tabular-nums ${state === 'right' || state === 'answer' ? 'text-emerald-500' : 'text-text-primary'}`}>
            {reveal}
          </div>
        )}
      </div>
    </div>
  )
}

/** Two songs side by side. `revealed` is set once the pick is checked. */
export function PairPicker({ game, round, onPick, checking, revealed, clip }: {
  game: 'hilo' | 'leaks'
  round: PairRound
  onPick: (pick: 0 | 1) => void
  checking: 0 | 1 | null
  revealed: { pick: number; answer: number; reveal: Record<string, number | string> } | null
  clip: ReturnType<typeof useClipPreview>
}): JSX.Element {
  const sides: [GameSongCard, 0 | 1][] = [[round.a, 0], [round.b, 1]]
  const fmt = (v: number | string | undefined): string | null => {
    if (v === undefined) return null
    return game === 'hilo' ? `${formatPlays(Number(v))} plays` : formatDay(String(v))
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      {sides.map(([song, side]) => {
        let state: TileState = 'idle'
        if (checking === side) state = 'checking'
        else if (revealed) {
          if (revealed.pick === side) state = revealed.pick === revealed.answer ? 'right' : 'wrong'
          else state = revealed.answer === side ? 'answer' : 'other'
        }
        return (
          <SongTile
            key={`${song.id}-${side}`}
            song={song}
            state={state}
            reveal={revealed ? fmt(revealed.reveal[side === 0 ? 'a' : 'b']) : null}
            onPick={() => onPick(side)}
            disabled={checking !== null || revealed !== null}
            clip={clip}
          />
        )
      })}
    </div>
  )
}

// ─── Leaderboard ──────────────────────────────────────────────────────────────

function Avatar({ url, name }: { url: string; name: string }): JSX.Element {
  return url
    ? <img src={url} alt="" className="w-7 h-7 rounded-full object-cover shrink-0" />
    : <span className="w-7 h-7 rounded-full bg-accent/20 text-accent text-xs font-bold flex items-center justify-center shrink-0">{name.slice(0, 1).toUpperCase()}</span>
}

export function GameLeaderboardPanel({ game, initialMode = 'daily', refreshKey = 0, scoreLabel = 'Best' }: {
  game: GameApiId
  initialMode?: GameMode
  refreshKey?: number
  scoreLabel?: string
}): JSX.Element {
  const [range, setRange] = useState<LeaderboardRange>('day')
  const [mode, setMode] = useState<GameMode>(initialMode)
  const [board, setBoard] = useState<GameLeaderboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const myId = useStore((s) => s.account?.id ?? null)

  useEffect(() => {
    let live = true
    setError(null)
    fetchGameLeaderboard(game, range, mode)
      .then((b) => { if (live) setBoard(b) })
      .catch((e: Error) => { if (live) setError(e.message || 'Could not load the leaderboard') })
    return () => { live = false }
  }, [game, range, mode, refreshKey])

  const meShown = board?.me && board.entries.some((e) => e.user_id === board.me!.user_id)
  return (
    <div className="rounded-2xl glass-card p-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Trophy size={15} className="text-accent" />
        <h3 className="text-sm font-bold text-text-primary mr-auto">Leaderboard</h3>
        <GlassSegmented<GameMode>
          ariaLabel="Mode"
          value={mode}
          onChange={setMode}
          options={[{ value: 'daily', label: 'Daily' }, { value: 'unlimited', label: 'Unlimited' }]}
        />
        <GlassSegmented<LeaderboardRange>
          ariaLabel="Range"
          value={range}
          onChange={setRange}
          options={[{ value: 'day', label: 'Today' }, { value: 'week', label: 'Week' }, { value: 'all', label: 'All time' }]}
        />
      </div>
      {error && <p className="text-xs text-text-muted py-4 text-center">{error}</p>}
      {!error && !board && <div className="py-6 flex justify-center"><Loader2 size={18} className="animate-spin text-text-muted" /></div>}
      {!error && board && board.entries.length === 0 && (
        <p className="text-xs text-text-muted py-4 text-center">No scores yet. Be the first.</p>
      )}
      {!error && board && board.entries.length > 0 && (
        <ol className="space-y-1">
          {board.entries.slice(0, 20).map((e) => (
            <li key={e.user_id} className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 ${e.user_id === myId ? 'bg-accent/10' : ''}`}>
              <span className="w-6 text-xs font-bold text-text-muted tabular-nums text-right">{e.rank}</span>
              <Avatar url={e.discord_avatar} name={e.display_name} />
              <span className="flex-1 min-w-0 truncate text-sm text-text-primary">{e.display_name}</span>
              {mode === 'daily' && e.streak > 1 && <span className="text-[11px] text-text-muted tabular-nums">{e.streak}d</span>}
              <span className="text-sm font-bold text-text-primary tabular-nums w-12 text-right" title={scoreLabel}>{e.score}</span>
            </li>
          ))}
          {board.me && !meShown && (
            <li className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 bg-accent/10 mt-2">
              <span className="w-6 text-xs font-bold text-text-muted tabular-nums text-right">{board.me.rank}</span>
              <Avatar url={board.me.discord_avatar} name={board.me.display_name} />
              <span className="flex-1 min-w-0 truncate text-sm text-text-primary">You</span>
              <span className="text-sm font-bold text-text-primary tabular-nums w-12 text-right">{board.me.score}</span>
            </li>
          )}
        </ol>
      )}
    </div>
  )
}
