import { useState } from 'react'
import { X, ScrollText, ShieldCheck } from 'lucide-react'
import { ModalOverlay, LockToggle } from './Modal'
import { useDragToDismiss } from '../hooks/useDragToDismiss'
import { PrivacyContent, TermsContent, type LegalDoc } from './legalContent'

export type { LegalDoc }

// ─── Modal shell ──────────────────────────────────────────────────────────────

export default function LegalModal({ initialDoc = 'terms', onClose }: { initialDoc?: LegalDoc; onClose: () => void }): JSX.Element {
  const [doc, setDoc] = useState<LegalDoc>(initialDoc)
  // Swipe-down-to-dismiss on mobile, armed from the header only so it doesn't
  // fight the scrollable body.
  const { dragY, dragging, handlers: dragHandlers } = useDragToDismiss(onClose)

  const Tab = ({ id, icon: Icon, label }: { id: LegalDoc; icon: typeof ScrollText; label: string }): JSX.Element => (
    <button
      onClick={() => setDoc(id)}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
        doc === id
          ? 'bg-accent/15 text-accent border border-accent/25'
          : 'text-text-muted hover:text-text-primary bg-[var(--surface-overlay)] hover:bg-[var(--surface-raised)] border border-[var(--border)]'
      }`}
    >
      <Icon size={13} />
      {label}
    </button>
  )

  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[70]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-3xl md:rounded-3xl shadow-2xl w-full max-w-[520px] h-[640px] max-h-[85vh]"
      minWidth={420} minHeight={420}
      dragY={dragY} dragging={dragging}
    >
      {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
        <div className="w-full h-full flex flex-col overflow-hidden">
          <div
            className={`flex items-center justify-between px-6 py-4 border-b border-[var(--border)] shrink-0 ${canLock ? 'cursor-grab active:cursor-grabbing' : ''}`}
            onMouseDown={onHandleMouseDown}
            {...dragHandlers}
          >
            <div className="flex items-center gap-2">
              {doc === 'terms' ? <ScrollText size={16} className="text-accent" /> : <ShieldCheck size={16} className="text-accent" />}
              <h2 className="text-text-primary font-black text-lg tracking-tight">
                {doc === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
              </h2>
            </div>
            <div className="flex items-center gap-1">
              {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
              <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
                <X size={20} />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 px-6 py-3 border-b border-[var(--border)] shrink-0">
            <Tab id="terms" icon={ScrollText} label="Terms of Service" />
            <Tab id="privacy" icon={ShieldCheck} label="Privacy Policy" />
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-4">
            {doc === 'terms' ? <TermsContent /> : <PrivacyContent />}
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}
