import { useRef, useState } from 'react'
import { BarChart3, Play, Loader2, MoreHorizontal, Music2, Info, Lock, Share2 } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { useCanEdit } from '../hooks/useChannelRoles'
import { useContentMotion } from '../hooks/useContentMotion'
import { useWrapped, PLAY_TOP_N } from '../hooks/useWrapped'
import { DNA_PERIODS, dnaPeriodLabel, type DnaPeriod } from '../lib/listeningDna'
import { formatListeningTime, type RankedEntry } from '../lib/listeningStats'
import { statsSongToTrack } from '../lib/statsCatalog'
import { ELECTRON_TITLEBAR_CLEARANCE_Y, IS_ELECTRON } from '../lib/platform'
import { clickable } from '../lib/a11y'
import { startTrackDrag } from '../lib/trackDrag'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'
import { relativeTime, shortDate } from './adminShared'
import { GlassSegmented } from './GlassSegmented'
import { glassPillButton } from './glassControls'
import ListenLeaderboard from './ListenLeaderboard'
import { DnaSection, DnaShareCardModal, EraFingerprint, Habits, WrappedCard } from './WrappedDna'

// Wrapped (/wrapped, /dna): your listening for a period on one page. The
// numbers, top songs and credits come from your plays; the Your DNA parts
// (top era, tags, depth, habits, share card) read the same plays as a
// profile. All of it is worked out on this device (hooks/useWrapped).
//
// Plays from before the timestamped log only count toward All time (through
// songPrefs' running totals); habits and every other period read the log, and
// the line under the period switcher says when it starts if that's inside the
// period.

const TOP_SONGS_COLLAPSED = 10
const RECENT_COLLAPSED = 6

function BarList({ title, entries, empty }: { title: string; entries: RankedEntry[]; empty: string }): JSX.Element {
  // Scaled against the top entry, not the total, so a long tail stays visible.
  const max = entries[0]?.plays ?? 0
  return (
    <WrappedCard title={title}>
      {entries.length === 0 ? (
        <p className="text-text-muted text-xs">{empty}</p>
      ) : (
        <div className="space-y-2.5">
          {entries.slice(0, 6).map((e) => (
            <div key={e.key}>
              <div className="flex items-baseline gap-2 mb-1">
                <span className="text-text-primary text-xs font-medium truncate flex-1 min-w-0" title={e.label}>{e.label}</span>
                <span className="text-text-muted text-[10px] tabular-nums shrink-0">
                  {e.plays.toLocaleString()} {e.plays === 1 ? 'play' : 'plays'} · {Math.round(e.share * 100)}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--fill)] overflow-hidden">
                <div className="h-full rounded-full bg-accent" style={{ width: `${max > 0 ? Math.max(2, (e.plays / max) * 100) : 0}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </WrappedCard>
  )
}

function Headline({ value, label }: { value: string; label: string }): JSX.Element {
  return (
    <div className="min-w-0">
      <p className="text-text-primary text-2xl font-bold tabular-nums truncate" title={value}>{value}</p>
      <p className="text-text-muted text-xs">{label}</p>
    </div>
  )
}

const plural = (n: number, one: string): string => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`

export default function StatsView(): JSX.Element {
  const { account, playTrack, playCollection, playNext, appMenuPosition } = useStorePick('account', 'playTrack', 'playCollection', 'playNext', 'appMenuPosition')
  const { period, setPeriod, dna, stats, topTracks, recent, songs, eraImages, unresolved, loading, progress, nothingEverPlayed } = useWrapped()
  const canEdit = useCanEdit()
  const [songsOpen, setSongsOpen] = useState(false)
  const [recentOpen, setRecentOpen] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<SongContextMenuState | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  useContentMotion(bodyRef, period, !loading)

  const pickPeriod = (p: DnaPeriod): void => { setPeriod(p); setSongsOpen(false); setRecentOpen(false) }
  const shownSongs = songsOpen ? stats.played : stats.played.slice(0, TOP_SONGS_COLLAPSED)
  const topPlays = stats.played[0]?.playcount ?? 0
  const shownRecent = recentOpen ? recent : recent.slice(0, RECENT_COLLAPSED)
  const noPlaysPhrase = period === 'month' ? 'this month' : period === 'year' ? 'this year' : period === 'all' ? 'yet' : `in the last ${period} days`

  return (
    <div className="flex-1 min-h-0 overflow-y-auto pb-player">
      <div className="w-full max-w-5xl mx-auto px-4 md:px-6 pb-12" style={{ paddingTop: IS_ELECTRON && appMenuPosition !== 'title-bar' ? ELECTRON_TITLEBAR_CLEARANCE_Y : 24 }}>
        <div className="flex items-end gap-3 flex-wrap mb-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-text-primary text-3xl font-bold">Your Wrapped</h1>
            <p className="text-text-muted text-sm mt-1 flex items-center gap-1.5"><Lock size={12} />Only you see this. It's worked out on this device from your plays.</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setSharing(true)} disabled={loading || dna.plays === 0} className={`${glassPillButton(false)} flex items-center gap-1.5 disabled:opacity-50`}>
              <Share2 size={14} />Share card
            </button>
            {topTracks.length > 0 && (
              <button
                onClick={() => playCollection(topTracks.slice(0, PLAY_TOP_N))}
                className="flex items-center gap-2 px-4 h-9 rounded-full bg-accent text-black text-sm font-semibold hover:opacity-90 transition-opacity"
                title={`Play your top ${Math.min(PLAY_TOP_N, topTracks.length)} songs`}
              >
                <Play size={14} fill="currentColor" />Play top {Math.min(PLAY_TOP_N, topTracks.length)}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-4">
          <GlassSegmented<DnaPeriod> ariaLabel="Period" value={period} onChange={pickPeriod} options={DNA_PERIODS} />
          {!nothingEverPlayed && !(loading && dna.plays === 0) && (
            <p className="text-text-muted text-xs tabular-nums">
              {dnaPeriodLabel(period)} · <b className="text-text-primary font-medium">{dna.plays.toLocaleString()}</b> {dna.plays === 1 ? 'play' : 'plays'} · <b className="text-text-primary font-medium">{dna.songs.toLocaleString()}</b> {dna.songs === 1 ? 'song' : 'songs'} · <b className="text-text-primary font-medium">{formatListeningTime(dna.seconds)}</b>
              {dna.partialSince && <> · {period === 'all' ? 'habits' : 'counted'} since {shortDate(new Date(dna.partialSince).toISOString())}, when this device started logging plays</>}
            </p>
          )}
        </div>

        {nothingEverPlayed ? (
          <WrappedCard>
            <div className="flex flex-col items-center text-center py-8">
              <BarChart3 size={36} className="text-text-muted mb-3" />
              <p className="text-text-primary font-semibold mb-1">Nothing to wrap yet</p>
              <p className="text-text-muted text-sm max-w-sm">Play some songs and they'll show up here. A song counts once you've listened to 30 seconds of it (or half of it, if it's shorter than a minute).</p>
            </div>
          </WrappedCard>
        ) : loading && dna.plays === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-text-muted text-sm">
            <Loader2 size={16} className="animate-spin" />
            {progress?.phase === 'songs' ? `Loading song details… ${progress.done}/${progress.total}`
              : progress?.phase === 'catalog' && progress.total > 0 ? `Loading song catalogue… ${progress.done}/${progress.total}`
                : 'Loading…'}
          </div>
        ) : (
          <div ref={bodyRef} className="space-y-4">
            {dna.plays === 0 ? (
              <WrappedCard><p className="text-text-muted text-sm py-4 text-center">No plays {noPlaysPhrase}.</p></WrappedCard>
            ) : (
              <>
                <div className="flex flex-wrap gap-4">
                  <EraFingerprint dna={dna} eraImages={eraImages} className="flex-[2_1_460px]" />
                  <WrappedCard className="flex-[1_1_260px] grid grid-cols-2 gap-x-4 gap-y-5 content-center">
                    <Headline value={stats.totalPlays.toLocaleString()} label="plays" />
                    <Headline value={stats.distinctSongs.toLocaleString()} label="songs" />
                    <Headline value={formatListeningTime(stats.totalSeconds)} label="listened" />
                    <Headline value={dna.habits.timedPlays ? dna.habits.activeDays.toLocaleString() : '—'} label="days you listened" />
                  </WrappedCard>
                </div>

                <DnaSection dna={dna} />

                <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start">
                  <WrappedCard
                    title="Top songs"
                    action={stats.played.length > TOP_SONGS_COLLAPSED && (
                      <button onClick={() => setSongsOpen((v) => !v)} className="text-accent hover:opacity-80 text-xs font-semibold transition-opacity">
                        {songsOpen ? 'Show less' : `Show all ${stats.played.length.toLocaleString()}`}
                      </button>
                    )}
                  >
                    <ol className="space-y-0.5 -mx-1.5">
                      {shownSongs.map((entry, i) => {
                        const track = topTracks[i]
                        const songId = entry.song.id
                        return (
                          <li
                            key={songId}
                            className="group flex items-center gap-3 px-1.5 py-1.5 rounded-lg hover:bg-[var(--fill)] transition-colors"
                            onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ track, songId, x: e.clientX, y: e.clientY }) }}
                            draggable data-track-drag onDragStart={(e) => startTrackDrag(e, track)}
                          >
                            <span className="w-6 text-center text-xs font-semibold text-text-muted tabular-nums shrink-0">{i + 1}</span>
                            <button onClick={() => playTrack(track, topTracks)} className="relative shrink-0" aria-label={`Play ${track.title}`}>
                              <AlbumArtThumbnail track={track} size={40} className="rounded-md" />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 rounded-md transition-opacity">
                                <Play size={16} className="text-white" fill="currentColor" />
                              </span>
                            </button>
                            <div className="min-w-0 flex-1 cursor-pointer" {...clickable(() => playTrack(track, topTracks))}>
                              <p className="text-text-primary text-sm font-medium truncate" title={track.title}>{track.title}</p>
                              <p className="text-text-muted text-xs truncate">{entry.song.era?.name ?? track.artist}</p>
                            </div>
                            <div className="hidden sm:block w-20 shrink-0">
                              <div className="h-1.5 rounded-full bg-[var(--fill)] overflow-hidden">
                                <div className="h-full rounded-full bg-accent/70" style={{ width: `${topPlays > 0 ? Math.max(3, (entry.playcount / topPlays) * 100) : 0}%` }} />
                              </div>
                            </div>
                            <span className="text-text-secondary text-xs tabular-nums shrink-0 w-16 text-right">{plural(entry.playcount, 'play')}</span>
                            <button
                              onClick={(e) => { e.stopPropagation(); setCtxMenu((prev) => prev?.track.id === track.id ? null : { track, songId, x: e.clientX, y: e.clientY }) }}
                              className="p-1 text-text-muted hover:text-text-primary opacity-0 group-hover:opacity-100 transition-all shrink-0"
                              title="More options"
                              aria-label="More options"
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          </li>
                        )
                      })}
                    </ol>
                    {unresolved > 0 && (
                      <p className="text-text-muted text-xs mt-3">
                        {plural(unresolved, 'played song')} couldn't be loaded and {unresolved === 1 ? 'is' : 'are'} not counted here.
                      </p>
                    )}
                  </WrappedCard>
                  <Habits dna={dna} />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <BarList title="Top producers" entries={stats.producers} empty="No producer credits on your played songs." />
                  <BarList title="Top features" entries={stats.collaborators} empty="No features on your played songs." />
                </div>
              </>
            )}

            <div className="grid gap-4 lg:grid-cols-2 items-start">
              <ListenLeaderboard period={period} />
              {recent.length > 0 && (
                <WrappedCard
                  title="Recently played"
                  action={recent.length > RECENT_COLLAPSED && (
                    <button onClick={() => setRecentOpen((v) => !v)} className="text-accent hover:opacity-80 text-xs font-semibold transition-opacity">
                      {recentOpen ? 'Show less' : `Show ${recent.length}`}
                    </button>
                  )}
                >
                  <div className="space-y-0.5 -mx-1.5">
                    {shownRecent.map((event, index) => {
                      const song = songs.get(event.song)
                      const track = song ? statsSongToTrack(song) : null
                      const title = song?.name ?? `Song #${event.song}`
                      return (
                        <div
                          key={`${event.song}-${event.played_at}-${index}`}
                          className="group flex items-center gap-3 px-1.5 py-1.5 rounded-lg hover:bg-[var(--fill)] transition-colors"
                          onContextMenu={(e) => { if (track) { e.preventDefault(); setCtxMenu({ track, songId: event.song, x: e.clientX, y: e.clientY }) } }}
                          draggable={!!track} data-track-drag onDragStart={(e) => { if (track) startTrackDrag(e, track) }}
                        >
                          {track ? (
                            <button onClick={() => playTrack(track)} className="relative shrink-0" aria-label={`Play ${title}`}>
                              <AlbumArtThumbnail track={track} size={36} className="rounded-md" />
                              <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 rounded-md transition-opacity">
                                <Play size={14} className="text-white" fill="currentColor" />
                              </span>
                            </button>
                          ) : (
                            <div className="w-9 h-9 rounded-md bg-[var(--fill)] shrink-0" />
                          )}
                          <div className="min-w-0 flex-1 cursor-pointer" {...clickable(() => track && playTrack(track))}>
                            <p className="text-text-primary text-sm font-medium truncate" title={title}>{title}</p>
                            <p className="text-text-muted text-xs truncate">{song?.era?.name ?? track?.artist ?? ''}</p>
                          </div>
                          <span
                            className="text-text-muted text-[11px] tabular-nums shrink-0 inline-flex items-center gap-1 cursor-help"
                            title={new Date(event.played_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                          >
                            {relativeTime(event.played_at)}<Info size={12} className="opacity-60" />
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </WrappedCard>
              )}
            </div>

            <div className="pt-4 border-t border-[var(--border)] space-y-1.5">
              <p className="text-text-muted text-[11px] leading-relaxed flex items-start gap-1.5">
                <Music2 size={12} className="mt-0.5 shrink-0 opacity-60" />
                <span>
                  A play counts once you've listened to 30 seconds of a song (or half of it, if it's shorter
                  than a minute). Downloaded songs count the same as streamed ones; local files you imported
                  yourself aren't tracked. All time counts every play ever. Habits and the other periods read
                  the timestamped play log, which starts later and holds a bounded number of plays.
                </span>
              </p>
              {!account && (
                <p className="text-text-muted/70 text-[11px] leading-relaxed">These stats are saved on this device. Log in to sync them across devices.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {sharing && <DnaShareCardModal dna={dna} eraImages={eraImages} onClose={() => setSharing(false)} />}
      {ctxMenu && (
        <SongContextMenu
          state={ctxMenu}
          onClose={() => setCtxMenu(null)}
          canEdit={canEdit}
          onInfo={() => ctxMenu.songId != null && useStore.getState().setInfoSongId(ctxMenu.songId)}
          onPlay={() => playTrack(ctxMenu.track, topTracks)}
          onPlayNext={() => playNext(ctxMenu.track)}
        />
      )}
    </div>
  )
}
