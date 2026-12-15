import { useState } from 'react'
import { BarChart3, Play, Loader2, Share2, Lock } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { useCanEdit } from '../hooks/useChannelRoles'
import { useWrapped, PLAY_TOP_N } from '../hooks/useWrapped'
import { apiFetch, JWApiSong } from '../lib/juicewrldApi'
import { DNA_PERIODS, dnaPeriodLabel } from '../lib/listeningDna'
import { formatListeningTime, type RankedEntry } from '../lib/listeningStats'
import { statsSongToTrack } from '../lib/statsCatalog'
import { clickable } from '../lib/a11y'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import SongInfoModal from './SongInfoModal'
import SongContextMenu, { type SongContextMenuState } from './SongContextMenu'
import { relativeTime, shortDate } from './adminShared'
import { CompactBar, LargeTitle, LARGE_TITLE_COLLAPSE, useScrolledPast } from './mobile/NavBar'
import { GroupedSection } from './mobile/Grouped'
import { ListRow, RowDuration, RowMenuButton } from './mobile/ListRow'
import ListenLeaderboard from './ListenLeaderboard'
import { DnaSection, DnaShareCardModal, EraFingerprint, Habits } from './WrappedDna'

// Wrapped on phones: the same page as StatsView.desktop (listening plus Your
// DNA, from hooks/useWrapped), in one column with the phone's list rows.

const TOP_SONGS_COLLAPSED = 10
const RECENT_COLLAPSED = 6

function BarList({ title, entries, empty }: { title: string; entries: RankedEntry[]; empty: string }): JSX.Element {
  // Scaled against the top entry, not the total, so a long tail stays visible.
  const max = entries[0]?.plays ?? 0
  return (
    <GroupedSection header={title}>
      <div className="py-3.5">
        {entries.length === 0 ? (
          <p className="text-subhead text-text-secondary">{empty}</p>
        ) : (
          <div className="space-y-3">
            {entries.slice(0, 6).map((e) => (
              <div key={e.key}>
                <div className="flex items-baseline gap-2 mb-1.5">
                  <span className="text-subhead text-text-primary truncate flex-1 min-w-0" title={e.label}>{e.label}</span>
                  <span className="text-footnote text-text-muted tabular-nums shrink-0">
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
      </div>
    </GroupedSection>
  )
}

function StatCard({ value, label }: { value: string; label: string }): JSX.Element {
  return (
    <div className="glass-card relative rounded-[20px] px-4 py-3.5 min-w-0">
      <p className="text-title2 text-text-primary tabular-nums truncate" title={value}>{value}</p>
      <p className="text-footnote text-text-secondary truncate">{label}</p>
    </div>
  )
}

export default function StatsView(): JSX.Element {
  const { account, playTrack, playCollection, playNext, setActiveView, setPendingEditorSongId } = useStorePick(
    'account', 'playTrack', 'playCollection', 'playNext', 'setActiveView', 'setPendingEditorSongId')
  const { period, setPeriod, dna, stats, topTracks, recent, songs, eraImages, unresolved, loading, progress, nothingEverPlayed } = useWrapped()
  const canEdit = useCanEdit()
  const [songsOpen, setSongsOpen] = useState(false)
  const [recentOpen, setRecentOpen] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<SongContextMenuState | null>(null)
  const [infoSong, setInfoSong] = useState<JWApiSong | null>(null)
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const collapsed = useScrolledPast(scrollEl, LARGE_TITLE_COLLAPSE)

  const openSongInfo = async (songId: number): Promise<void> => {
    try { setInfoSong(await apiFetch<JWApiSong>(`/songs/${songId}/`)) } catch { /* the menu just closes */ }
  }

  if (nothingEverPlayed) {
    return (
      <div className="flex-1 flex flex-col min-h-0">
        <LargeTitle title="Wrapped" />
        <div className="flex-1 flex flex-col items-center justify-center text-center px-8 pb-dock">
          <BarChart3 size={44} strokeWidth={1.75} className="text-text-muted mb-4" />
          <h2 className="text-title3 text-text-primary mb-1">Nothing to wrap yet</h2>
          <p className="text-subhead text-text-secondary max-w-sm">
            Play some songs and they'll show up here. A song counts once you've listened
            to 30 seconds of it (or half of it, if it's shorter than a minute).
          </p>
        </div>
      </div>
    )
  }

  const shownSongs = songsOpen ? stats.played : stats.played.slice(0, TOP_SONGS_COLLAPSED)
  const shownRecent = recentOpen ? recent : recent.slice(0, RECENT_COLLAPSED)
  const busy = loading && dna.plays === 0
  const noPlaysPhrase = period === 'month' ? 'this month' : period === 'year' ? 'this year' : period === 'all' ? 'yet' : `in the last ${period} days`
  const subtitle = busy ? dnaPeriodLabel(period) : `${dnaPeriodLabel(period)} · ${dna.plays.toLocaleString()} plays · ${dna.songs.toLocaleString()} songs`

  return (
    <>
      <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
        <CompactBar title="Wrapped" shown={collapsed} />
        <div ref={setScrollEl} className="flex-1 min-h-0 overflow-y-auto overscroll-contain pb-dock">
          <LargeTitle title="Wrapped" subtitle={subtitle} />

          <div className="px-4 pt-1">
            {/* Five periods are too many for the segmented control: chips that scroll sideways. */}
            <div role="tablist" aria-label="Period" className="flex gap-1.5 -mx-4 px-4 overflow-x-auto no-scrollbar" data-native-wheel>
              {DNA_PERIODS.map((p) => (
                <button
                  key={p.value}
                  role="tab"
                  aria-selected={period === p.value}
                  onClick={() => { setPeriod(p.value); setSongsOpen(false); setRecentOpen(false) }}
                  className={`shrink-0 h-8 px-3.5 rounded-full whitespace-nowrap text-footnote transition-opacity ${
                    period === p.value ? 'bg-accent text-white font-semibold' : 'glass-track text-text-primary font-medium active:opacity-60'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="text-footnote text-text-muted mt-3 flex items-start gap-1.5">
              <Lock size={12} className="mt-0.5 shrink-0" />
              <span>
                Only you see this. It's worked out on this device from your plays.
                {dna.partialSince && <> {period === 'all' ? 'Habits' : 'Counted'} since {shortDate(new Date(dna.partialSince).toISOString())}, when this device started logging plays.</>}
              </span>
            </p>

            {busy ? (
              <div className="flex items-center justify-center gap-2 py-16 text-subhead text-text-secondary">
                <Loader2 size={16} className="animate-spin" />
                {progress?.phase === 'songs' ? `Loading song details… ${progress.done}/${progress.total}`
                  : progress?.phase === 'catalog' && progress.total > 0 ? `Loading song catalogue… ${progress.done}/${progress.total}`
                    : 'Loading…'}
              </div>
            ) : (
              <div className="flex gap-2 mt-4">
                {topTracks.length > 0 && (
                  <button
                    onClick={() => playCollection(topTracks.slice(0, PLAY_TOP_N))}
                    className="flex-1 h-12 flex items-center justify-center gap-2 rounded-full bg-[var(--fill)] text-accent text-headline active:bg-[var(--fill-strong)] transition-colors"
                  >
                    <Play size={18} fill="currentColor" strokeWidth={0} /> Play top {Math.min(PLAY_TOP_N, topTracks.length)}
                  </button>
                )}
                <button
                  onClick={() => setSharing(true)}
                  disabled={dna.plays === 0}
                  className="flex-1 h-12 flex items-center justify-center gap-2 rounded-full bg-[var(--fill)] text-text-primary text-headline active:bg-[var(--fill-strong)] disabled:opacity-50 transition-colors"
                >
                  <Share2 size={17} /> Share card
                </button>
              </div>
            )}
          </div>

          {!busy && (dna.plays === 0 ? (
            <p className="text-subhead text-text-secondary text-center px-4 py-10">No plays {noPlaysPhrase}.</p>
          ) : (
            <>
              <div className="px-4 mt-5 space-y-3">
                <EraFingerprint dna={dna} eraImages={eraImages} />
                <div className="grid grid-cols-2 gap-3">
                  <StatCard value={stats.totalPlays.toLocaleString()} label="plays" />
                  <StatCard value={stats.distinctSongs.toLocaleString()} label="songs" />
                  <StatCard value={formatListeningTime(stats.totalSeconds)} label="listened" />
                  <StatCard value={dna.habits.timedPlays ? dna.habits.activeDays.toLocaleString() : '—'} label="days you listened" />
                </div>
                <DnaSection dna={dna} />
                <Habits dna={dna} />
              </div>

              <div className="flex items-baseline justify-between gap-3 px-4 mt-8 mb-1">
                <h2 className="text-title2 text-text-primary">Top songs</h2>
                {stats.played.length > TOP_SONGS_COLLAPSED && (
                  <button onClick={() => setSongsOpen((v) => !v)} className="text-body text-accent active:opacity-60 transition-opacity">
                    {songsOpen ? 'Show less' : `Show all ${stats.played.length.toLocaleString()}`}
                  </button>
                )}
              </div>
              {shownSongs.map((entry, i) => {
                const track = topTracks[i]
                const songId = entry.song.id
                return (
                  <div key={songId} className="h-16">
                    <ListRow
                      art={<AlbumArtThumbnail track={track} size={48} />}
                      rank={i + 1}
                      title={track.title}
                      subtitle={entry.song.era?.name ?? track.artist}
                      trailing={
                        <>
                          <RowDuration>{entry.playcount.toLocaleString()}</RowDuration>
                          <RowMenuButton onClick={(e) => setCtxMenu((prev) => prev?.track.id === track.id ? null : { track, songId, x: e.clientX, y: e.clientY })} />
                        </>
                      }
                      {...clickable(() => playTrack(track, topTracks))}
                    />
                  </div>
                )
              })}
              {unresolved > 0 && (
                <p className="text-footnote text-text-muted mt-2 px-4">
                  {unresolved.toLocaleString()} played {unresolved === 1 ? 'song' : 'songs'} couldn't be loaded and {unresolved === 1 ? 'is' : 'are'} not counted here.
                </p>
              )}

              <div className="px-4 space-y-6 mt-8">
                <BarList title="Top producers" entries={stats.producers} empty="No producer credits on your played songs." />
                <BarList title="Top features" entries={stats.collaborators} empty="No features on your played songs." />
              </div>
            </>
          ))}

          {!busy && (
            <>
              <div className="px-4 mt-7">
                <ListenLeaderboard period={period} />
              </div>

              {recent.length > 0 && (
                <>
                  <div className="flex items-baseline justify-between gap-3 px-4 mt-8 mb-1">
                    <h2 className="text-title2 text-text-primary">Recently played</h2>
                    {recent.length > RECENT_COLLAPSED && (
                      <button onClick={() => setRecentOpen((v) => !v)} className="text-body text-accent active:opacity-60 transition-opacity">
                        {recentOpen ? 'Show less' : `Show ${recent.length}`}
                      </button>
                    )}
                  </div>
                  {shownRecent.map((event, index) => {
                    const song = songs.get(event.song)
                    const track = song ? statsSongToTrack(song) : null
                    const title = song?.name ?? `Song #${event.song}`
                    return (
                      <div key={`${event.song}-${event.played_at}-${index}`} className="h-16">
                        <ListRow
                          art={track ? <AlbumArtThumbnail track={track} size={48} /> : null}
                          title={title}
                          subtitle={song?.era?.name ?? track?.artist ?? ''}
                          trailing={
                            <>
                              <RowDuration>{relativeTime(event.played_at)}</RowDuration>
                              {track ? (
                                <RowMenuButton onClick={(e) => setCtxMenu((prev) => prev?.songId === event.song ? null : { track, songId: event.song, x: e.clientX, y: e.clientY })} />
                              ) : <span className="w-2 shrink-0" />}
                            </>
                          }
                          {...clickable(() => track && playTrack(track, [track]))}
                        />
                      </div>
                    )
                  })}
                </>
              )}
            </>
          )}

          <div className="px-4 mt-8 space-y-2">
            <p className="text-footnote text-text-muted">
              A play counts once you've listened to 30 seconds of a song (or half of it, if it's
              shorter than a minute). Downloaded songs count the same as streamed ones; local files
              you imported yourself aren't tracked. All time counts every play ever. Habits and the
              other periods read the timestamped play log, which starts later and holds a bounded
              number of plays.
            </p>
            {!account && (
              <p className="text-footnote text-text-muted">These stats are saved on this device. Log in to sync them across devices.</p>
            )}
          </div>
        </div>
      </div>

      {sharing && <DnaShareCardModal dna={dna} eraImages={eraImages} onClose={() => setSharing(false)} />}
      {ctxMenu && (
        <SongContextMenu
          state={ctxMenu}
          onClose={() => setCtxMenu(null)}
          canEdit={canEdit}
          onInfo={() => ctxMenu.songId != null && openSongInfo(ctxMenu.songId)}
          onPlay={() => playTrack(ctxMenu.track, topTracks)}
          onPlayNext={() => playNext(ctxMenu.track)}
        />
      )}
      <SongInfoModal
        song={infoSong}
        onClose={() => setInfoSong(null)}
        onEdit={canEdit ? (songId) => { setInfoSong(null); setPendingEditorSongId(songId); setActiveView('editor') } : undefined}
      />
    </>
  )
}
