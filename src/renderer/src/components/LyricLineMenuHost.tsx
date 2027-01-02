import { useMemo, useState } from 'react'
import { MessageSquareQuote, LogIn, Share2, X } from 'lucide-react'
import ContextMenu, { type ContextMenuEntry } from './ContextMenu'
import { ModalOverlay } from './Modal'
import { AnnotationCard, AnnotationForm, BorrowedNotes, SimilarInOtherSongs } from './LyricAnnotations'
import { useStore } from '../store/useStore'
import { canPropose, isTrusted } from '../lib/userApi'
import { notesOnLine, hasNoteText, placeWithBorrowed, useSongAnnotations, writeAnnotation } from '../hooks/useSongAnnotations'
import { ANNOTATION_MAX_SPAN } from '../lib/annotationsApi'
import { cleanLyricLine, lyricLinesOf } from '../lib/annotationAnchors'
import { isLrcFormat, parseLrc } from '../lib/lyrics'
import { showAppToast } from '../lib/appToast'
import { lazyOverlay } from '../lib/lazyView'
import { useBackToClose } from '../hooks/useBackToClose'
import {
  closeLyricLineDialog, closeLyricLineMenu, openLyricLineDialog, resolveLyricLine, useLyricLineMenu,
} from '../lib/lyricLineMenu'

const ShareLyricsModal = lazyOverlay(() => import('./ShareLyricsModal'))

// The menu a right-click on a lyric line opens, in every lyrics view
// (lib/lyricLineMenu): add a note on the line, or share lyrics from it. One
// host, mounted in App, so the dialogs outlive the view that opened them.

export default function LyricLineMenuHost(): JSX.Element | null {
  const { menu: req, dialog: asked } = useLyricLineMenu()
  useBackToClose(closeLyricLineDialog, asked !== null)
  useBackToClose(closeLyricLineMenu, req !== null)
  const account = useStore((s) => s.account)
  const dialog = useMemo(() => {
    if (!asked) return null
    const lines = lyricLinesOf(asked.req.rawLyrics, null)
    return { ...asked, lines, line: resolveLyricLine(lines, asked.req.lineIndex, asked.req.lineText) }
  }, [asked])

  const menu = useMemo(() => {
    if (!req) return null
    const lines = lyricLinesOf(req.rawLyrics, null)
    const line = resolveLyricLine(lines, req.lineIndex, req.lineText)
    const items: ContextMenuEntry[] = []
    if (req.songId != null && line != null) {
      if (!account) {
        items.push({ icon: LogIn, label: 'Sign in to add a note', onSelect: () => useStore.getState().setShowUserAuth(true) })
      } else if (canPropose(account)) {
        items.push({ icon: MessageSquareQuote, label: 'Add a note', onSelect: () => openLyricLineDialog('note', req) })
      }
    }
    items.push({ icon: Share2, label: 'Share lyrics', onSelect: () => openLyricLineDialog('share', req) })
    const extra = (req.extra ?? []).filter(Boolean)
    if (extra.length) items.push('divider', ...extra)
    return { items, title: line != null ? cleanLyricLine(lines[line]) : undefined }
  }, [req, account])

  return (
    <>
      {req && menu && (
        <ContextMenu x={req.x} y={req.y} onClose={closeLyricLineMenu} items={menu.items} title={menu.title} />
      )}
      {dialog?.kind === 'note' && dialog.req.songId != null && dialog.line != null && (
        <LyricNoteDialog
          songId={dialog.req.songId}
          title={dialog.req.title}
          lines={dialog.lines}
          from={dialog.line}
          trusted={isTrusted(account)}
          onClose={closeLyricLineDialog}
        />
      )}
      {dialog?.kind === 'notes' && dialog.req.songId != null && dialog.line != null && (
        <LyricNotesDialog
          songId={dialog.req.songId}
          title={dialog.req.title}
          rawLyrics={dialog.req.rawLyrics}
          lines={dialog.lines}
          line={dialog.line}
          onClose={closeLyricLineDialog}
        />
      )}
      {dialog?.kind === 'share' && (
        <ShareLyricsModal
          title={dialog.req.title || 'Lyrics'}
          artist={dialog.req.artist}
          imageUrl={dialog.req.imageUrl}
          rawLyrics={dialog.req.rawLyrics}
          startLine={dialog.line}
          songId={dialog.req.songId}
          onClose={closeLyricLineDialog}
        />
      )}
    </>
  )
}

/** The notes on a line (and on the background lines sung over it), for the player widget's note button: the widget is
 *  a page of its own and can't show them. With notes on similar lines in other songs under them. */
function LyricNotesDialog({ songId, title, rawLyrics, lines, line, onClose }: {
  songId: number
  title: string
  rawLyrics: string
  lines: string[]
  line: number
  onClose: () => void
}): JSX.Element {
  const { notes, borrowed, loaded } = useSongAnnotations(songId)
  const backing = useMemo(() => (isLrcFormat(rawLyrics) ? parseLrc(rawLyrics)[line]?.backing : undefined), [rawLyrics, line])
  const here = useMemo(
    () => notesOnLine(placeWithBorrowed(lines, notes.filter(hasNoteText), borrowed), line, backing),
    [lines, notes, borrowed, line, backing],
  )
  const own = here.filter((n) => !n.borrowed)
  const quote = own[0]?.anchor_text ?? here[0]?.borrowed?.line ?? cleanLyricLine(lines[line] ?? '')

  return (
    <ModalOverlay
      onClose={onClose}
      standalone
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-md max-h-[85svh]"
      minWidth={360} minHeight={260}
    >
      {() => (
        <div className="flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)] shrink-0">
            <h2 className="flex items-center gap-2 min-w-0 text-text-primary text-sm font-semibold">
              <MessageSquareQuote size={15} className="text-accent shrink-0" />
              <span className="truncate">{here.length > 1 ? `${here.length} notes` : 'Note'}{title ? ` · ${title}` : ''}</span>
            </h2>
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
            <p className="text-xs text-text-muted italic whitespace-pre-line border-l-2 border-accent/50 pl-2.5">{quote}</p>
            {own.length ? (
              <div className="space-y-4">
                {own.map((n) => <AnnotationCard key={n.id} note={n} onGone={own.length === 1 ? onClose : undefined} onLeave={onClose} />)}
              </div>
            ) : here.length ? (
              <BorrowedNotes notes={here} onOpenSong={onClose} />
            ) : (
              <p className="text-xs text-text-muted">{loaded ? 'No notes on this line any more.' : 'Loading…'}</p>
            )}
            {(own.length > 0 || !here.length) && <SimilarInOtherSongs lines={quote.split('\n')} songId={songId} onOpenSong={onClose} />}
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}

/** A note on the line picked and, if wanted, the few after it. */
function LyricNoteDialog({ songId, title, lines, from, trusted, onClose }: {
  songId: number
  title: string
  lines: string[]
  from: number
  trusted: boolean
  onClose: () => void
}): JSX.Element {
  // The picked line and the lines with words after it, up to a note's span.
  const choices = useMemo(() => {
    const out: number[] = []
    for (let i = from; i < lines.length && out.length < ANNOTATION_MAX_SPAN; i++) if (lines[i].trim()) out.push(i)
    return out
  }, [lines, from])
  const [to, setTo] = useState(from)
  const selected = lines.slice(from, to + 1).map(cleanLyricLine).filter(Boolean)

  return (
    <ModalOverlay
      onClose={onClose}
      standalone
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-md max-h-[85svh]"
      minWidth={360} minHeight={320}
    >
      {() => (
        <div className="flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border)] shrink-0">
            <h2 className="flex items-center gap-2 min-w-0 text-text-primary text-sm font-semibold">
              <MessageSquareQuote size={15} className="text-accent shrink-0" />
              <span className="truncate">Add a note{title ? ` · ${title}` : ''}</span>
            </h2>
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
            {choices.length > 1 && (
              <div>
                <p className="text-[11px] text-text-muted mb-1.5">Lines the note is about. Pick a later line to cover it too.</p>
                <div className="space-y-1">
                  {choices.map((i) => {
                    const on = i <= to
                    return (
                      <button
                        key={i}
                        onClick={() => setTo(i === to && i !== from ? choices[choices.indexOf(i) - 1] : i)}
                        className={`block w-full text-left rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                          on ? 'bg-accent/15 text-text-primary' : 'text-text-muted hover:bg-[var(--fill)]'
                        }`}
                      >
                        {cleanLyricLine(lines[i])}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            <AnnotationForm
              lines={selected}
              quote={choices.length > 1 ? undefined : selected.join('\n')}
              songId={songId}
              submitLabel={trusted ? 'Post' : 'Send for review'}
              onCancel={onClose}
              onSubmit={async (body, colors) => {
                const made = await writeAnnotation(songId, selected, from, body, colors)
                showAppToast(made.status === 'approved' ? 'Note posted.' : 'Sent for review. Only you can see it until it\'s approved.', { tone: 'info' })
                onClose()
              }}
            />
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}
