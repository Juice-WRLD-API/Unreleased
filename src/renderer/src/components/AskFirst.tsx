import { useEffect, useId, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MotionOverlay } from './MotionOverlay'
import { useBackToClose } from '../hooks/useBackToClose'
import { useEscapeToClose } from '../hooks/useEscapeToClose'
import { currentQuestion, subscribeQuestions } from '../lib/askFirst'

/** The app's "are you sure?" dialog. Enter goes ahead (the button has the
 *  focus), Escape and a click outside don't. */
export function AskDialog({ title, body, action, cancel = 'Cancel', danger = false, onAnswer }: {
  title: string
  body?: ReactNode
  action: string
  cancel?: string
  danger?: boolean
  onAnswer: (yes: boolean) => void
}): JSX.Element {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const go = useRef<HTMLButtonElement>(null)
  useEscapeToClose(() => onAnswer(false))
  useBackToClose(() => onAnswer(false))

  // Back to what had the keyboard before, if it's still there.
  const before = useRef(document.activeElement).current
  useEffect(() => {
    go.current?.focus()
    return () => {
      const now = document.activeElement
      if (before instanceof HTMLElement && before.isConnected && (!now || now === document.body)) before.focus({ preventScroll: true })
    }
  }, [before])

  // Keys stay in here: Tab goes between the two buttons, Escape closes this and
  // not the dialog under it, and Space on a button doesn't pause the song.
  const onKeyDown = (e: KeyboardEvent): void => {
    e.stopPropagation()
    if (e.key === 'Escape') { onAnswer(false); return }
    if (e.key !== 'Tab' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const buttons = [...(panel.current?.querySelectorAll('button') ?? [])]
    buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + 1) % buttons.length]?.focus()
  }

  return createPortal(
    <MotionOverlay
      className="fixed inset-0 z-[10050] flex items-center justify-center p-4 glass-scrim"
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onAnswer(false) }}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      <div
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        aria-describedby={body ? `${id}-b` : undefined}
        className="relative modal-glass w-full max-w-sm rounded-2xl border border-[var(--border)] bg-surface shadow-2xl p-5"
      >
        <h3 id={`${id}-t`} className="text-base font-bold text-text-primary break-words">{title}</h3>
        {body && <div id={`${id}-b`} className="mt-1.5 text-sm text-text-secondary leading-relaxed whitespace-pre-line break-words">{body}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => onAnswer(false)} className="px-4 py-2 rounded-xl text-sm font-semibold text-text-secondary hover:bg-[var(--fill)] hover:text-text-primary transition-colors">
            {cancel}
          </button>
          <button
            ref={go}
            onClick={() => onAnswer(true)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${danger ? 'on-dark bg-red-500 text-white hover:bg-red-600' : 'bg-accent text-white hover:brightness-110'}`}
          >
            {action}
          </button>
        </div>
      </div>
    </MotionOverlay>,
    document.body,
  )
}

/** Shows what `askFirst` asks, one at a time. One per window. */
export default function AskFirstHost(): JSX.Element | null {
  const q = useSyncExternalStore(subscribeQuestions, currentQuestion)
  return q && <AskDialog key={q.id} title={q.title} body={q.text} action={q.action} cancel={q.cancel} danger={q.danger} onAnswer={q.answer} />
}
