import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Clapperboard, FileVideo, Loader2, Send, X } from 'lucide-react'
import { ModalOverlay, LockToggle } from './Modal'
import { SubmitBackButton } from './SubmitChooserModal'
import { useStore } from '../store/useStore'
import {
  DuplicateFootageError, FOOTAGE_ACCEPT, FOOTAGE_KINDS, FOOTAGE_MAX_NOTES, FOOTAGE_MAX_SOURCE, FOOTAGE_MAX_TITLE,
  checkFootageFile, checkFootageHash, sha256OfVideo, submitFootage,
  type FootageKind, type FootageMatch,
} from '../lib/footageSubmissionsApi'
import { errorMessage, formatBytes } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { isAbortError } from '../lib/apiClient'
import { MatchCard, formatLength } from './communityEditShared'
import { SongPicker } from './CommunityEditSubmitModal'

// Global "Submit footage" dialog, mounted once at the app root and driven by
// the store's `footageSubmitModal`. Opened from Home → Tools and the Tools
// menu. Works like the remix dialog: the video's hash is checked before
// anything goes up, so an exact copy never leaves the device, and the server
// then compares its sound with every video in Files and turns away footage we
// already have. A trusted account reviews the rest, and approving files it
// in Files under Footage/.
export default function FootageSubmitModal(): JSX.Element | null {
  const open = useStore((s) => s.footageSubmitModal)
  const close = useStore((s) => s.closeFootageSubmit)
  if (!open) return null
  return <FootageDialog onClose={close} />
}

type Picked = { file: File; duration: number | null }
type Duplicate = { match: FootageMatch; message: string }

const titleFromName = (name: string): string => name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, FOOTAGE_MAX_TITLE)

function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const done = (value: number | null): void => { video.removeAttribute('src'); URL.revokeObjectURL(url); resolve(value) }
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration : null)
    // Codecs this runtime can't play (some MKVs) still go up; the server measures them.
    video.onerror = () => done(null)
    video.src = url
  })
}

function duplicateMessage(match: FootageMatch): string {
  if (match.target === 'file') return `This exact video is already in Files at ${match.path}.`
  return match.mine ? 'You already sent in this exact video. It is waiting for review.' : 'Someone already sent in this exact video. It is waiting for review.'
}

const pendingNote = (match: FootageMatch): string => match.target === 'pending' && match.mine
  ? 'You sent this one in already. It is in Settings → Account → My footage.'
  : 'Someone sent it in already. It shows up in Files once a trusted account approves it.'

const FIELD = 'w-full bg-surface border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted/60 focus:outline-none focus:border-accent/50'

function FootageDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const account = useStore((s) => s.account)
  const setShowUserAuth = useStore((s) => s.setShowUserAuth)
  const inputRef = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  // null while idle; 0-1 while the video is being hashed on this device.
  const [hashing, setHashing] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [duplicate, setDuplicate] = useState<Duplicate | null>(null)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<FootageKind>('other')
  const [song, setSong] = useState<{ id: number; name: string } | null>(null)
  const [source, setSource] = useState('')
  const [notes, setNotes] = useState('')
  // null while idle; 0-1 while uploading; 1 then means the server is checking it.
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const sending = progress !== null
  const checking = hashing !== null

  // Closing mid-hash or mid-upload cancels it.
  useEffect(() => () => abortRef.current?.abort(), [])

  const pick = async (file: File | undefined): Promise<void> => {
    if (!file || sending || checking) return
    setError(null)
    setDuplicate(null)
    const problem = checkFootageFile(file)
    if (problem) { setError(problem); return }
    const controller = new AbortController()
    abortRef.current = controller
    setHashing(0)
    try {
      const [sha, duration] = await Promise.all([sha256OfVideo(file, setHashing, controller.signal), readDuration(file)])
      // Only the hash goes up here; an exact copy is caught without an upload.
      const match = await checkFootageHash(sha, controller.signal).catch((e) => { if (isAbortError(e)) throw e; return null })
      if (match) { setPicked(null); setDuplicate({ match, message: duplicateMessage(match) }); return }
      setPicked({ file, duration })
      if (!title.trim()) setTitle(titleFromName(file.name))
    } catch (e) {
      if (isAbortError(e)) return
      setError(errorMessage(e, "Couldn't read that file"))
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setHashing(null)
    }
  }

  const submit = async (): Promise<void> => {
    if (!picked || sending || !title.trim()) return
    setError(null)
    setProgress(0)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await submitFootage(picked.file, { title, kind, songId: song?.id ?? null, source, notes }, setProgress, controller.signal)
      showAppToast('Footage sent for review', { tone: 'info' })
      onClose()
    } catch (e) {
      if (isAbortError(e) || (e instanceof Error && e.message === 'cancelled')) return
      if (e instanceof DuplicateFootageError) { setPicked(null); setDuplicate({ match: e.match, message: e.message }); return }
      setError(errorMessage(e, "Couldn't send the footage"))
    } finally {
      abortRef.current = null
      setProgress(null)
    }
  }

  const reset = (): void => { setDuplicate(null); setPicked(null); setError(null) }

  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-lg max-h-[92svh]"
      minWidth={420} minHeight={360}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
      <div className="bg-surface w-full h-full flex flex-col min-h-0">
        <div
          className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0"
          onMouseDown={onHandleMouseDown}
        >
          <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold">
            <SubmitBackButton /><Clapperboard size={15} className="text-accent" /> Submit footage
          </h2>
          <div className="flex items-center gap-1">
            {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">

          {!account ? (
            <div className="px-5 py-8 flex flex-col items-center text-center gap-3">
              <p className="text-text-secondary text-sm">Sign in to send in footage.</p>
              <button onClick={() => { setShowUserAuth(true); onClose() }}
                className="px-4 py-2 rounded-xl bg-accent text-white text-sm font-semibold hover:opacity-90">
                Log in
              </button>
            </div>
          ) : (
          <div className="px-5 py-4 space-y-3.5">
            {duplicate ? (
              <>
                <MatchCard match={duplicate.match} message={duplicate.message} onOpened={onClose} pendingNote={pendingNote(duplicate.match)} />
                <button onClick={reset} className="text-xs text-accent hover:underline">Pick a different video</button>
              </>
            ) : (
              <>
                <button
                  onClick={() => inputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); void pick(e.dataTransfer.files[0]) }}
                  disabled={sending || checking}
                  className={`w-full rounded-xl border px-4 py-5 flex items-center gap-3 text-left transition-colors ${
                    dragOver ? 'border-accent bg-accent/10' : picked ? 'border-[var(--border)] bg-surface-raised' : 'border-dashed border-[var(--border)] bg-surface-raised hover:bg-surface-overlay'
                  }`}
                >
                  {checking ? <Loader2 size={20} className="animate-spin text-text-muted shrink-0" /> : <FileVideo size={20} className="text-accent shrink-0" />}
                  <span className="min-w-0 flex-1">
                    {checking ? (
                      <span className="block text-xs text-text-muted">Checking whether we have it… {Math.round((hashing ?? 0) * 100)}%</span>
                    ) : picked ? (
                      <>
                        <span className="block text-xs text-text-primary font-medium truncate">{picked.file.name}</span>
                        <span className="block text-[10px] text-text-muted">
                          {picked.duration != null ? `${formatLength(picked.duration)} · ` : ''}{formatBytes(picked.file.size)} · click to pick another
                        </span>
                      </>
                    ) : (
                      <span className="block text-xs text-text-muted">Pick or drop a video</span>
                    )}
                  </span>
                </button>
                <input
                  ref={inputRef}
                  type="file"
                  accept={FOOTAGE_ACCEPT}
                  className="hidden"
                  onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }}
                />

                {picked && (
                  <>
                    <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={FOOTAGE_MAX_TITLE}
                      placeholder="Title, e.g. Freestyle on Tim Westwood" className={FIELD} />
                    <div className="flex flex-wrap gap-1">
                      {FOOTAGE_KINDS.map((k) => (
                        <button key={k.id} onClick={() => setKind(k.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors ${
                            kind === k.id ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text-primary hover:bg-surface-overlay'
                          }`}>
                          {k.label}
                        </button>
                      ))}
                    </div>
                    <SongPicker value={song} onChange={setSong} placeholder="Which song is in it? (optional)" />
                    <input value={source} onChange={(e) => setSource(e.target.value)} maxLength={FOOTAGE_MAX_SOURCE}
                      placeholder="Where is it from? e.g. Instagram live, May 2018 (optional)" className={FIELD} />
                    <div>
                      <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        rows={3}
                        maxLength={FOOTAGE_MAX_NOTES}
                        placeholder="Anything a reviewer should know (optional)"
                        className={`${FIELD} resize-none py-2.5 leading-relaxed`}
                      />
                      <span className="text-[10px] text-text-muted/60">{notes.length}/{FOOTAGE_MAX_NOTES}</span>
                    </div>
                  </>
                )}

                <p className="text-[11px] text-text-muted leading-relaxed">
                  MP4, MOV or MKV, up to 5 GB. Videos we already have, even re-uploads and re-encodes, are turned away.
                  A trusted account reviews it before it shows up in Files under Footage.
                </p>

                {error && (
                  <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
                    <AlertCircle size={13} className="shrink-0 mt-0.5" /> {error}
                  </div>
                )}

                <button
                  onClick={() => void submit()}
                  disabled={!picked || sending || checking || !title.trim()}
                  className="relative w-full overflow-hidden flex items-center justify-center gap-2 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold transition-opacity disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90"
                >
                  {sending && progress! < 1 && (
                    <span className="absolute inset-y-0 left-0 bg-white/15 origin-left w-full transition-transform duration-300"
                      style={{ transform: `scaleX(${progress})` }} />
                  )}
                  <span className="relative flex items-center gap-2">
                    {sending
                      ? <><Loader2 size={14} className="animate-spin" /> {progress! < 1 ? `Uploading ${Math.round(progress! * 100)}%` : 'Checking it against what we have…'}</>
                      : <><Send size={14} /> Submit for review</>}
                  </span>
                </button>
              </>
            )}
          </div>
          )}
        </div>
      </div>
      )}
    </ModalOverlay>
  )
}
