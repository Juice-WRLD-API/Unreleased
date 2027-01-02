// The frame every Studio dialog shares: a title row over a scrolling body.
import React from 'react'
import { X } from 'lucide-react'
import { ModalOverlay } from '../Modal'

export function StudioDialog({ icon: Icon, title, hint, width = 'md:max-w-2xl', height = 'h-[620px]', onClose, footer, children }: {
  icon: React.ElementType; title: string; hint?: string; width?: string; height?: string
  onClose: () => void; footer?: React.ReactNode; children: React.ReactNode
}): JSX.Element {
  return (
    <ModalOverlay
      standalone
      onClose={onClose}
      zIndexClassName="z-[170]"
      panelClassName={`border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full ${width} max-h-[92svh] ${height}`}
    >
      {() => (
        <div className="w-full h-full flex flex-col min-h-0" data-studio-dialog onKeyDown={(e) => { if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation() }}>
          <div className="shrink-0 flex items-center gap-2 px-5 py-3.5 border-b border-[var(--border)]">
            <Icon size={16} className="text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
            {hint && <span className="text-xs text-text-muted truncate">{hint}</span>}
            <div className="flex-1" />
            <button onClick={onClose} title="Close (Esc)" className="w-7 h-7 rounded-lg flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors"><X size={16} /></button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col">{children}</div>
          {footer && <div className="shrink-0 flex items-center gap-2 px-5 py-3 border-t border-[var(--border)]">{footer}</div>}
        </div>
      )}
    </ModalOverlay>
  )
}

export const primaryBtn = 'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl text-sm font-medium bg-accent text-white hover:bg-accent-hover transition-colors disabled:opacity-40 disabled:pointer-events-none'
export const plainBtn = 'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-sm text-text-secondary hover:text-text-primary bg-[var(--fill)] hover:bg-[var(--fill-strong)] transition-colors disabled:opacity-40 disabled:pointer-events-none'
