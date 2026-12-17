import { useEffect } from 'react'
import { X, Upload, ImagePlus, FileAudio, Clapperboard, ChevronRight, ChevronLeft } from 'lucide-react'
import { ModalOverlay, LockToggle } from './Modal'
import { useStore, type SubmitKind } from '../store/useStore'

// The one "Submit" dialog behind Home → Tools and the Tools menu. It only
// asks what is being sent in and hands off to that kind's own dialog
// (CoverArtSubmitModal, CommunityEditSubmitModal, FootageSubmitModal), which
// then shows a back arrow (`SubmitBackButton`) to return here.

type Choice = {
  kind: SubmitKind
  title: string
  blurb: string
  limits: string
  icon: JSX.Element
  /** Icon tile tint; plain Tailwind colors so it reads the same on every skin. */
  tint: string
}

const CHOICES: Choice[] = [
  {
    kind: 'cover-art',
    title: 'Cover art',
    blurb: 'Better art for any song in the catalogue',
    limits: 'JPEG, PNG or WebP · up to 20 MB',
    icon: <ImagePlus size={20} />,
    tint: 'bg-amber-400/15 text-amber-400',
  },
  {
    kind: 'remix',
    title: 'Remix or edit',
    blurb: 'Your remix, session edit or stem edit',
    limits: 'MP3, FLAC, WAV and more · up to 95 MB',
    icon: <FileAudio size={20} />,
    tint: 'bg-violet-400/15 text-violet-400',
  },
  {
    kind: 'footage',
    title: 'Footage',
    blurb: "A video of Juice we don't have yet",
    limits: 'Any common video format · up to 5 GB',
    icon: <Clapperboard size={20} />,
    tint: 'bg-sky-400/15 text-sky-400',
  },
]

export default function SubmitChooserModal(): JSX.Element | null {
  const open = useStore((s) => s.submitChooser)
  const close = useStore((s) => s.closeSubmitChooser)
  if (!open) return null
  return <SubmitChooser onClose={close} />
}

function SubmitChooser({ onClose }: { onClose: () => void }): JSX.Element {
  const choose = useStore((s) => s.chooseSubmit)

  // 1, 2 and 3 pick a kind, as the hints on the cards say.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      const choice = CHOICES[Number(e.key) - 1]
      if (!choice) return
      e.preventDefault()
      choose(choice.kind)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [choose])

  const openAccount = (): void => {
    onClose()
    useStore.getState().openSettings('account')
  }

  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-md max-h-[92svh]"
      minWidth={380} minHeight={400}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
      <div className="bg-surface w-full h-full flex flex-col min-h-0">
        <div
          className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0"
          onMouseDown={onHandleMouseDown}
        >
          <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold">
            <Upload size={15} className="text-accent" /> Submit
          </h2>
          <div className="flex items-center gap-1">
            {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-5 pb-4">
          <p className="text-text-primary text-base font-semibold">What are you sending in?</p>
          <p className="text-text-muted text-xs mt-1 leading-relaxed">
            A trusted reviewer checks everything before it's added to Files.
          </p>

          <div className="mt-4 space-y-2">
            {CHOICES.map((c, i) => (
              <button
                key={c.kind}
                onClick={() => choose(c.kind)}
                className="group w-full flex items-center gap-3.5 rounded-xl bg-[var(--fill)] hover:bg-[var(--fill-strong)] border border-transparent hover:border-[var(--border)] px-3.5 py-3 text-left transition-colors focus:outline-none focus-visible:border-accent/60"
              >
                <span className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${c.tint}`}>
                  {c.icon}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2 text-text-primary text-sm font-semibold">
                    {c.title}
                    <kbd className="hidden md:inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-md border border-[var(--border)] text-[10px] font-medium text-text-muted">
                      {i + 1}
                    </kbd>
                  </span>
                  <span className="block text-text-secondary text-xs mt-0.5 truncate">{c.blurb}</span>
                  <span className="block text-text-muted text-[11px] mt-0.5 truncate">{c.limits}</span>
                </span>
                <ChevronRight
                  size={16}
                  className="text-text-muted shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] group-hover:translate-x-0.5 group-hover:text-text-primary motion-reduce:transition-none"
                />
              </button>
            ))}
          </div>

          <p className="text-[11px] text-text-muted mt-4 text-center">
            Follow what you've sent in{' '}
            <button onClick={openAccount} className="text-accent hover:underline">Settings → Account</button>.
          </p>
        </div>
      </div>
      )}
    </ModalOverlay>
  )
}

/** The back arrow a submit dialog shows when it was opened from the picker. */
export function SubmitBackButton(): JSX.Element | null {
  const viaChooser = useStore((s) => s.submitViaChooser)
  const back = useStore((s) => s.openSubmitChooser)
  if (!viaChooser) return null
  return (
    <button
      onClick={back}
      title="Back"
      aria-label="Back to Submit"
      className="-ml-1 mr-0.5 p-0.5 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors"
    >
      <ChevronLeft size={17} />
    </button>
  )
}
