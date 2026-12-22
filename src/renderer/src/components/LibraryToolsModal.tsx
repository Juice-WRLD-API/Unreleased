import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Check, Download, FileUp, Library, Link2, Loader2, Upload, X } from 'lucide-react'
import { ModalOverlay, LockToggle } from './Modal'
import ThemedSelect from './ThemedSelect'
import { useStore } from '../store/useStore'
import { useLibraryTools, type LibraryToolsTab } from '../store/libraryToolsStore'
import type { JWApiSong } from '../lib/juicewrldApi'
import { chosenSongIds, type MatchResult, type SpotifyPlaylist } from '../lib/spotifyImport'
import { fetchSpotifyPlaylist, spotifyLinksAvailable, SpotifyNotConfiguredError } from '../lib/spotifyImportApi'
import { createImportedPlaylist, matchSpotifyPlaylist, spotifyPlaylistFromCsv } from '../lib/libraryImport'
import {
  backupCounts, backupFilename, exportLibrary, importLibrary, importSummaryText, parseLibraryBackup, type LibraryBackup,
} from '../lib/libraryBackup'
import { buildLibraryZipPlan, openLibraryZipTarget, saveLibraryZip, type LibraryZipPlan } from '../lib/libraryZip'
import { downloadBlob } from '../lib/playlistExport'
import { errorMessage, formatBytes } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { isAbortError } from '../lib/apiClient'
import { IS_MOBILE } from '../lib/platform'

// Library tools: import a Spotify playlist, back the library up to a file
// (and restore one), and download everything as one ZIP. Mounted once at the
// app root and driven by store/libraryToolsStore. The ZIP is left out of the
// phone builds (huge archives and a phone's storage don't mix).

const TABS: { id: LibraryToolsTab; label: string }[] = [
  { id: 'spotify', label: 'Import from Spotify' },
  { id: 'backup', label: 'Backup' },
  ...(IS_MOBILE ? [] : [{ id: 'zip' as const, label: 'Download everything' }]),
]

const FIELD = 'w-full bg-[var(--fill)] rounded-lg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted/60 focus:outline-none focus:ring-1 focus:ring-accent/50'
const PRIMARY = 'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-accent text-black text-xs font-semibold hover:brightness-105 disabled:opacity-50 disabled:pointer-events-none'
const SECONDARY = 'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-medium disabled:opacity-50 disabled:pointer-events-none'

export default function LibraryToolsModal(): JSX.Element | null {
  const open = useLibraryTools((s) => s.open)
  if (!open) return null
  return <LibraryToolsDialog tab={IS_MOBILE && open === 'zip' ? 'spotify' : open} />
}

function LibraryToolsDialog({ tab }: { tab: LibraryToolsTab }): JSX.Element {
  const close = useLibraryTools((s) => s.close)
  const setTab = useLibraryTools((s) => s.setTab)
  return (
    <ModalOverlay
      onClose={close}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-xl max-h-[92svh] h-[640px]"
      minWidth={440} minHeight={420}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
        <div className="bg-surface w-full h-full flex flex-col min-h-0">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]" onMouseDown={onHandleMouseDown}>
            <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold">
              <Library size={15} className="text-accent" /> Library tools
            </h2>
            <div className="flex items-center gap-1">
              {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
              <button onClick={close} title="Close" className="text-text-muted hover:text-text-primary transition-colors"><X size={18} /></button>
            </div>
          </div>
          <div className="flex gap-1 px-5 pt-3 overflow-x-auto" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${
                  tab === t.id ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text-primary hover:bg-[var(--fill)]'
                }`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
            {tab === 'spotify' && <SpotifyTab onDone={close} />}
            {tab === 'backup' && <BackupTab />}
            {tab === 'zip' && <ZipTab />}
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}

function SignInPrompt({ what }: { what: string }): JSX.Element {
  const setShowUserAuth = useStore((s) => s.setShowUserAuth)
  const close = useLibraryTools((s) => s.close)
  return (
    <div className="py-8 flex flex-col items-center text-center gap-3">
      <p className="text-text-secondary text-sm">Sign in to {what}.</p>
      <button onClick={() => { setShowUserAuth(true); close() }} className={PRIMARY}>Log in</button>
    </div>
  )
}

// ── Spotify ─────────────────────────────────────────────────────────────────

type Reviewed = { playlist: SpotifyPlaylist; result: MatchResult<JWApiSong> }

function songLabel(s: JWApiSong): string {
  const bits = [s.era?.name, s.category.replace('_', ' '), s.length].filter(Boolean)
  return `${s.name}${bits.length ? ` · ${bits.join(' · ')}` : ''}`
}

function SpotifyTab({ onDone }: { onDone: () => void }): JSX.Element {
  const account = useStore((s) => s.account)
  const [linksOk, setLinksOk] = useState<boolean | null>(null)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reviewed, setReviewed] = useState<Reviewed | null>(null)
  const [name, setName] = useState('')
  // Track index -> chosen song id, or null to leave it out. Unset follows the match.
  const [picks, setPicks] = useState<Record<number, number | null>>({})
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!account) return
    let alive = true
    void spotifyLinksAvailable().then((ok) => { if (alive) setLinksOk(ok) })
    return () => { alive = false; abortRef.current?.abort() }
  }, [account])

  const review = async (playlist: SpotifyPlaylist): Promise<void> => {
    setBusy('Matching songs…')
    const result = await matchSpotifyPlaylist(playlist)
    setReviewed({ playlist, result })
    setName(playlist.name)
    setPicks({})
  }

  const readLink = async (link: string): Promise<void> => {
    if (!link.trim()) return
    setError(null)
    setBusy('Reading the playlist…')
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      await review(await fetchSpotifyPlaylist(link.trim(), ctrl.signal))
    } catch (e) {
      if (isAbortError(e)) return
      if (e instanceof SpotifyNotConfiguredError) setLinksOk(false)
      setError(errorMessage(e, "Couldn't read that playlist"))
    } finally {
      setBusy(null)
    }
  }

  const readCsv = async (file: { name: string; text: string }): Promise<void> => {
    setError(null)
    try {
      await review(spotifyPlaylistFromCsv(file.name, file.text))
    } catch (e) {
      setError(errorMessage(e, "Couldn't read that file"))
    } finally {
      setBusy(null)
    }
  }

  // A link or file handed over by the terminal.
  useEffect(() => {
    if (!account) return
    const pending = useLibraryTools.getState().takePendingSpotify()
    if (pending?.url) { setUrl(pending.url); void readLink(pending.url) }
    else if (pending?.file) void readCsv(pending.file)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account])

  const ids = useMemo(() => (reviewed ? chosenSongIds(reviewed.result.matches, picks) : []), [reviewed, picks])

  const create = async (): Promise<void> => {
    if (!reviewed || !ids.length) return
    setBusy('Creating the playlist…')
    try {
      const made = await createImportedPlaylist(name, ids, reviewed.playlist.id ? 'Imported from Spotify' : undefined)
      showAppToast(`Created "${made.name}" with ${ids.length} song${ids.length === 1 ? '' : 's'}`, { tone: 'info' })
      const s = useStore.getState()
      s.setPlaylistsSelectedId(made.id)
      s.setActiveView('playlists')
      onDone()
    } catch (e) {
      setError(errorMessage(e, "Couldn't create the playlist"))
    } finally {
      setBusy(null)
    }
  }

  if (!account) return <SignInPrompt what="import a Spotify playlist" />

  if (reviewed) {
    const { matches, skipped } = reviewed.result
    const count = (st: string): number => matches.filter((m) => m.status === st).length
    return (
      <div className="space-y-3">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Playlist name" className={FIELD} />
        <p className="text-[11px] text-text-muted">
          {count('matched')} matched · {count('ambiguous')} to check · {count('missing')} not found
          {skipped ? ` · ${skipped} by other artists left out` : ''}
          {reviewed.playlist.truncated ? ' · only the first 3,000 tracks were read' : ''}
        </p>
        {matches.length === 0 ? (
          <p className="text-xs text-text-secondary py-4">No Juice WRLD songs in that playlist.</p>
        ) : (
          <ul className="space-y-1">
            {matches.map((m, i) => {
              const picked = i in picks ? picks[i] : (m.candidates[0]?.id ?? null)
              return (
                <li key={i} className={`rounded-lg px-3 py-2 bg-[var(--fill)] ${m.status === 'missing' ? 'opacity-60' : ''}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex-1 min-w-0 truncate text-xs text-text-primary">{m.track.title}</span>
                    <span className={`shrink-0 text-[10px] font-medium ${m.status === 'matched' ? 'text-accent' : m.status === 'ambiguous' ? 'text-amber-400' : 'text-text-muted'}`}>
                      {m.status === 'matched' ? 'Matched' : m.status === 'ambiguous' ? 'Pick one' : 'Not found'}
                    </span>
                  </div>
                  {m.status !== 'missing' && (
                    <ThemedSelect
                      value={picked == null ? '' : String(picked)}
                      onChange={(v) => setPicks((p) => ({ ...p, [i]: v ? Number(v) : null }))}
                      options={[
                        ...m.candidates.map((c) => ({ value: String(c.id), label: songLabel(c) })),
                        { value: '', label: 'Leave out' },
                      ]}
                      className="mt-1.5 w-full bg-[var(--fill-strong)] rounded-md px-2 py-1 text-[11px] text-text-secondary"
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="flex items-center gap-2 pt-1">
          <button onClick={() => void create()} disabled={!!busy || !ids.length} className={PRIMARY}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            Create playlist ({ids.length} song{ids.length === 1 ? '' : 's'})
          </button>
          <button onClick={() => { setReviewed(null); setError(null) }} disabled={!!busy} className={SECONDARY}>Back</button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-text-secondary">
        Turn a Spotify playlist into a playlist of the matching Juice WRLD songs here. Only public playlist links
        and export files are read; your Spotify login is never asked for.
      </p>
      <div className="space-y-2">
        <div className="flex gap-2">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void readLink(url) }}
            disabled={linksOk === false || !!busy}
            placeholder={linksOk === false ? 'Links are not set up on this server' : 'https://open.spotify.com/playlist/…'}
            className={FIELD}
          />
          <button onClick={() => void readLink(url)} disabled={linksOk === false || !!busy || !url.trim()} className={PRIMARY}>
            <Link2 size={13} /> Read
          </button>
        </div>
        {linksOk === false && (
          <p className="text-[11px] text-text-muted">This server can't read Spotify links. Use a CSV export instead.</p>
        )}
      </div>
      <div className="space-y-1.5">
        <button onClick={() => fileRef.current?.click()} disabled={!!busy} className={SECONDARY}>
          <FileUp size={13} /> Pick a CSV export
        </button>
        <p className="text-[11px] text-text-muted">
          From a Spotify export tool such as Exportify. Needs a track name column; artist and duration columns make matching better.
          Private playlists only work this way.
        </p>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setBusy('Reading the file…')
          void f.text().then((text) => readCsv({ name: f.name, text }), () => { setBusy(null); setError("Couldn't read that file") })
        }} />
      </div>
      {busy && <p className="flex items-center gap-2 text-xs text-text-muted"><Loader2 size={13} className="animate-spin" /> {busy}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

// ── Backup ──────────────────────────────────────────────────────────────────

function BackupTab(): JSX.Element {
  const account = useStore((s) => s.account)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<LibraryBackup | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const doExport = async (): Promise<void> => {
    setError(null); setNote(null)
    setBusy('Collecting your library…')
    try {
      const backup = await exportLibrary(setBusy)
      downloadBlob(JSON.stringify(backup, null, 1), 'application/json', backupFilename())
      setNote(`Saved ${backupFilename()}: ${backupCounts(backup)}.`)
    } catch (e) {
      setError(errorMessage(e, "Couldn't export the library"))
    } finally {
      setBusy(null)
    }
  }

  const doImport = async (): Promise<void> => {
    if (!pending) return
    setError(null)
    setBusy('Importing…')
    try {
      const summary = await importLibrary(pending, setBusy)
      setNote(`${importSummaryText(summary)}.`)
      setPending(null)
    } catch (e) {
      setError(errorMessage(e, "Couldn't import the backup"))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-text-primary">Export</h3>
        <p className="text-[11px] text-text-muted">
          Liked songs, {account ? 'your playlists (with folders), ' : ''}device playlists and song prefs (renames, covers,
          default versions) in one file.{account ? '' : ' Sign in to include your synced playlists.'}
        </p>
        <button onClick={() => void doExport()} disabled={!!busy} className={PRIMARY}><Download size={13} /> Export library</button>
      </section>
      <section className="space-y-2">
        <h3 className="text-xs font-semibold text-text-primary">Import</h3>
        <p className="text-[11px] text-text-muted">
          Merges a backup into this library: nothing here is removed or overwritten. Likes are added, playlists are created
          (with "(imported)" when the name is taken and the contents differ), and prefs fill only what's empty.
        </p>
        {pending ? (
          <div className="rounded-lg bg-[var(--fill)] px-3 py-2.5 space-y-2">
            <p className="text-xs text-text-primary">
              Backup from {pending.exported_at ? new Date(pending.exported_at).toLocaleDateString() : 'an unknown date'}: {backupCounts(pending)}.
            </p>
            {!account && pending.playlists.length > 0 && (
              <p className="text-[11px] text-text-muted">Sign in first to restore its {pending.playlists.length} synced playlists.</p>
            )}
            <div className="flex gap-2">
              <button onClick={() => void doImport()} disabled={!!busy} className={PRIMARY}><Check size={13} /> Merge into my library</button>
              <button onClick={() => setPending(null)} disabled={!!busy} className={SECONDARY}>Cancel</button>
            </div>
          </div>
        ) : (
          <button onClick={() => fileRef.current?.click()} disabled={!!busy} className={SECONDARY}><Upload size={13} /> Pick a backup file</button>
        )}
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setError(null); setNote(null)
          void f.text().then((text) => {
            try { setPending(parseLibraryBackup(text)) } catch (err) { setError(errorMessage(err, 'That is not a backup file')) }
          })
        }} />
      </section>
      {busy && <p className="flex items-center gap-2 text-xs text-text-muted"><Loader2 size={13} className="animate-spin" /> {busy}</p>}
      {note && <p className="text-xs text-text-secondary">{note}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

// ── Download everything ────────────────────────────────────────────────────

function ZipTab(): JSX.Element {
  const [plan, setPlan] = useState<LibraryZipPlan | null>(null)
  const [busy, setBusy] = useState<string | null>('Looking at your library…')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    buildLibraryZipPlan((m) => { if (alive) setBusy(m) })
      .then((p) => { if (alive) setPlan(p) }, (e) => { if (alive) setError(errorMessage(e, "Couldn't read your library")) })
      .finally(() => { if (alive) setBusy(null) })
    return () => { alive = false }
  }, [])

  const start = async (): Promise<void> => {
    if (!plan) return
    // The save dialog needs this click's user activation: ask before any await.
    const target = await openLibraryZipTarget()
    if (!target) return
    setError(null); setResult(null)
    setSaving({ done: 0, total: plan.items.length })
    try {
      const r = await saveLibraryZip(target, plan, (p) => setSaving({ done: p.done, total: p.total }))
      setResult(r.cancelled ? 'Cancelled.' : `Saved ${r.saved} file${r.saved === 1 ? '' : 's'}${r.parts ? ` in ${r.parts} ZIPs` : ''}${r.failed ? `, ${r.failed} failed` : ''}.`)
    } catch (e) {
      setError(errorMessage(e, 'The ZIP failed'))
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-text-secondary">
        One ZIP with a folder for your liked songs and one per playlist. Songs with no audio go in as a small .txt with what's known about them.
      </p>
      {busy && <p className="flex items-center gap-2 text-xs text-text-muted"><Loader2 size={13} className="animate-spin" /> {busy}</p>}
      {plan && (
        <>
          {plan.items.length === 0 ? (
            <p className="text-xs text-text-secondary">Nothing to download yet: like some songs or make a playlist first.</p>
          ) : (
            <div className="rounded-lg bg-[var(--fill)] px-3 py-2.5 space-y-1.5">
              <p className="text-xs text-text-primary">
                {plan.audioCount} audio file{plan.audioCount === 1 ? '' : 's'}
                {plan.infoCount ? ` and ${plan.infoCount} info file${plan.infoCount === 1 ? '' : 's'}` : ''} in {plan.folders.length} folder{plan.folders.length === 1 ? '' : 's'}
                {plan.estimatedBytes ? `, roughly ${formatBytes(plan.estimatedBytes)}` : ''}.
              </p>
              {plan.skipped > 0 && (
                <p className="text-[11px] text-text-muted">{plan.skipped} of your own uploads or device files are left out; they're already yours.</p>
              )}
              <ul className="text-[11px] text-text-muted max-h-40 overflow-y-auto">
                {plan.folders.map((f) => (
                  <li key={f.name} className="flex gap-2"><span className="flex-1 min-w-0 truncate">{f.name}/</span><span>{f.audio + f.info}</span></li>
                ))}
              </ul>
              {(plan.estimatedBytes ?? 0) > 2 * 1024 ** 3 && (
                <p className="text-[11px] text-amber-400">That's a big download. Make sure the drive has room; you can cancel from the Downloads panel.</p>
              )}
            </div>
          )}
          <button onClick={() => void start()} disabled={!plan.items.length || !!saving} className={PRIMARY}>
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
            {saving ? `Saving… ${saving.done} / ${saving.total}` : 'Download ZIP'}
          </button>
        </>
      )}
      {result && <p className="text-xs text-text-secondary">{result}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}
