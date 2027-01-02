// The FX popover on a lane or folder: plug-ins, the one-knob chain and the shared sends.
import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, ClipboardPaste, Copy, Loader2, Plus, Power, RefreshCw, Settings2, SlidersHorizontal, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { vstPlugins, type VstScan } from '../../lib/vstPlugins'
import { uid, CHAIN_KEYS, CHAIN_LABELS, DRIVE_MODES, DRIVE_MODE_LABELS, ECHO_NOTES, FX_KEYS, FX_LABELS, REVERB_SIZES, chainReadout, hasEffects, pluginEditorKey, pluginRows, echoSeconds, type ChainKey, type DriveMode, type FxCopy, type FxEdit, type PluginRow, type SmPlugin, type EchoNote, type FxKey, type ReverbSize, type SmProject, type SmTrack } from '../../lib/sessionMaker'

/** Project-wide effect settings, shown in every lane's FX popover. */
export interface SharedFx { bpm: number | null; echoNote: EchoNote; reverbSize: ReverbSize }

/** The lanes an open FX popover acts on, where it sits, and the button that opened it (if one did). */
export interface FxTarget { ids: string[]; folderId?: string; anchor: HTMLElement | null; left: number; top: number }

/** The FX button on a lane or folder header. */
export function FxButton({ active, title, onOpen }: { active: boolean; title: string; onOpen: (anchor: HTMLElement) => void }): JSX.Element {
  return (
    <button
      className={`h-6 px-1.5 shrink-0 rounded-md text-[10px] font-bold transition-colors ${active ? 'bg-accent/80 text-white' : 'bg-[var(--surface-raised)] text-text-muted hover:text-text-primary'}`}
      title={title}
      onClick={(e) => onOpen(e.currentTarget)}
    >FX</button>
  )
}

/** The FX popover: the lanes' plug-ins and own chain, their sends, and the shared send
 *  settings. On several lanes each change goes to all of them; what's shown is the
 *  first lane's, with "mixed" where the others differ. */
export function FxPopover({ target, lanes, folderName, shared, host, clipboard, onEdit, onShared, onCopy, onPaste, onClose, children }: {
  target: FxTarget; lanes: SmTrack[]; folderName?: string; shared: SharedFx; host: PluginHost | null
  clipboard: { fx: FxCopy; from: string } | null
  onEdit: (ids: string[], e: FxEdit, history: boolean) => void
  onShared: (patch: Partial<Pick<SmProject, 'echoNote' | 'reverbSize'>>) => void
  onCopy: (trackId: string) => void
  onPaste: (ids: string[]) => void
  onClose: () => void
  /** The lane's own effects, at the top. */
  children?: React.ReactNode
}): JSX.Element | null {
  const popRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: PointerEvent): void => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || target.anchor?.contains(t) || (t instanceof Element && t.closest('[data-studio-window], [data-ctx-menu]'))) return
      onClose()
    }
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose() }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc) }
  }, [target, onClose])
  useEffect(() => { if (!lanes.length) onClose() }, [lanes.length, onClose])
  const lead = lanes[0]
  if (!lead) return null
  const ids = lanes.map((t) => t.id)
  const many = lanes.length > 1 ? ` (all ${lanes.length} lanes)` : ''
  const where = folderName ?? (lanes.length > 1 ? `${lanes.length} lanes` : lead.name)
  const edit = (e: FxEdit, history = true): void => onEdit(ids, e, history)
  const slider = (label: string, value: number, readout: string, set: (v: number) => void, title: string): JSX.Element => (
    <label className="flex items-center gap-2 text-xs text-text-secondary">
      <span className="w-14 shrink-0">{label}</span>
      <input
        type="range" min={0} max={1} step={0.02} value={value}
        onChange={(e) => set(Number(e.target.value))}
        onDoubleClick={() => set(0)}
        title={`${title}${many} - double-click to turn off`}
        className="flex-1 min-w-0 h-1 accent-[rgb(var(--accent-rgb))]"
      />
      <span className="w-12 text-right tabular-nums text-text-muted">{readout}</span>
    </label>
  )
  const seg = <T extends string>(options: readonly T[], value: T, set: (v: T) => void, label: (v: T) => string, disabled = false): JSX.Element => (
    <div className={`flex flex-1 rounded-md overflow-hidden border border-[var(--border)] ${disabled ? 'opacity-40 pointer-events-none' : ''}`}>
      {options.map((o) => (
        <button
          key={o}
          className={`flex-1 h-6 text-[11px] transition-colors ${o === value ? 'bg-accent/80 text-white' : 'text-text-muted hover:text-text-primary hover:bg-[var(--surface-raised)]'}`}
          onClick={() => set(o)}
        >{label(o)}</button>
      ))}
    </div>
  )
  const heading = 'text-[10px] font-semibold uppercase tracking-wider text-text-muted'
  const small = 'h-6 px-2 rounded-md text-[11px] flex items-center gap-1 bg-[var(--surface-raised)] text-text-secondary hover:text-text-primary disabled:opacity-40'
  return createPortal(
    // Portal events still bubble through React to the header, which would select the lane.
    <div
      ref={popRef}
      className="fixed z-50 w-[260px] p-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] shadow-xl space-y-2 overflow-y-auto"
      style={{ left: target.left, top: target.top, maxHeight: `calc(100vh - ${target.top + 8}px)` }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {(lanes.length > 1 || folderName) && (
        <div className="-mt-0.5 pb-1 border-b border-[var(--border)]">
          <div className="text-xs font-semibold text-text-primary truncate">{folderName ? `${folderName} - every lane` : `${lanes.length} lanes`}</div>
          <div className="text-[10px] text-text-muted truncate" title={lanes.map((t) => t.name).join(', ')}>
            {lanes.length > 1 ? `Each change goes to all ${lanes.length}: ${lanes.map((t) => t.name).join(', ')}` : lead.name}
          </div>
        </div>
      )}
      <div className={heading}>Effects</div>
      {children}
      {host && <PluginList host={host} lanes={lanes} where={where} many={many} heading={heading} onEdit={edit} />}
      <div className={`${heading} pt-1`}>Quick knobs</div>
      {CHAIN_KEYS.map((k: ChainKey) => {
        const v = lead.chain?.[k] ?? 0
        const mixed = lanes.some((t) => (t.chain?.[k] ?? 0) !== v)
        const row = slider(CHAIN_LABELS[k], v, mixed ? 'mixed' : chainReadout(k, v), (x) => edit({ kind: 'chain', key: k, value: x }, false), CHAIN_TITLES[k])
        if (k === 'drive' && v > 0) {
          return (
            <div key={k} className="space-y-1">
              {row}
              <div className="flex items-center gap-2 pl-16">
                {seg(DRIVE_MODES, lead.chain?.driveMode ?? 'soft', (m: DriveMode) => edit({ kind: 'chainOption', driveMode: m }), (m) => DRIVE_MODE_LABELS[m])}
              </div>
            </div>
          )
        }
        if (k === 'doubler' && v > 0) {
          return (
            <div key={k} className="space-y-1">
              {row}
              <div className="flex items-center gap-2 pl-16">
                {seg(['2', '4'] as const, String(lead.chain?.doublerVoices ?? 2) as '2' | '4', (n) => edit({ kind: 'chainOption', doublerVoices: n === '4' ? 4 : 2 }), (n) => `${n} voices`)}
              </div>
            </div>
          )
        }
        return <div key={k}>{row}</div>
      })}
      <div className={`${heading} pt-1`}>Sends</div>
      {FX_KEYS.map((k: FxKey) => {
        const v = lead.fx?.[k] ?? 0
        const mixed = lanes.some((t) => (t.fx?.[k] ?? 0) !== v)
        return <div key={k}>{slider(FX_LABELS[k], v, mixed ? 'mixed' : v > 0 ? `${Math.round(v * 100)}%` : 'off', (x) => edit({ kind: 'send', key: k, value: x }, false), `${FX_LABELS[k]} send`)}</div>
      })}
      <div className={`${heading} pt-1`}>Shared by every lane</div>
      <div className="flex items-center gap-2 text-xs text-text-secondary" title={shared.bpm ? `Echo repeats at ${Math.round(echoSeconds(shared) * 1000)} ms - ${shared.echoNote} at ${shared.bpm.toFixed(1)} BPM` : 'Set the tempo to time the echo to the beat - it repeats every 375 ms until then'}>
        <span className="w-14 shrink-0">Echo</span>
        {seg(Object.keys(ECHO_NOTES) as EchoNote[], shared.echoNote, (v) => onShared({ echoNote: v }), (v) => v, !shared.bpm)}
      </div>
      <div className="flex items-center gap-2 text-xs text-text-secondary" title="Reverb size">
        <span className="w-14 shrink-0">Reverb</span>
        {seg(Object.keys(REVERB_SIZES) as ReverbSize[], shared.reverbSize, (v) => onShared({ reverbSize: v }), (v) => v[0].toUpperCase() + v.slice(1))}
      </div>
      <div className="flex items-center gap-1 pt-1 border-t border-[var(--border)]">
        {lanes.length === 1 && (
          <button className={small} disabled={!hasEffects(lead)} onClick={() => onCopy(lead.id)} title="Copy this lane's effects and plug-ins, to paste onto other lanes or a folder">
            <Copy size={11} /> Copy
          </button>
        )}
        {clipboard && (
          <button className={small} onClick={() => onPaste(ids)} title={`Replace ${lanes.length > 1 ? 'these lanes\' effects' : 'this lane\'s effects'} with the ones copied from ${clipboard.from}`}>
            <ClipboardPaste size={11} /> Paste from {clipboard.from}
          </button>
        )}
      </div>
    </div>,
    document.body,
  )
}

/** What the FX popover needs from the view to list, add and open VST3 plug-ins. */
export interface PluginHost {
  scan: VstScan | null
  scanning: boolean
  /** Plug-in windows open now, by pluginEditorKey. */
  open: ReadonlySet<string>
  /** Opens a plug-in's window; `lanes` share it, the first one's settings show. */
  edit: (lanes: string[], pl: SmPlugin, where: string) => void
  /** Same, but as plain sliders for the plug-in's parameters rather than its own window. */
  controls: (lanes: string[], pl: SmPlugin, where: string) => void
  /** Settings → Plug-ins: folders, hidden plug-ins, the ones that failed. */
  manage: () => void
}

/** The lanes' VST3 plug-ins, in order (linked ones as one row), and the picker for adding one. */
export function PluginList({ host, lanes, where, many, heading, onEdit }: {
  host: PluginHost; lanes: SmTrack[]; where: string; many: string; heading: string
  onEdit: (e: FxEdit) => void
}): JSX.Element {
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const { scan, scanning } = host
  useEffect(() => { if (adding && !scan && !scanning) void vstPlugins.load() }, [adding, scan, scanning])
  const rows: PluginRow[] = pluginRows(lanes)
  const q = query.trim().toLowerCase()
  const shown = (scan?.plugins ?? []).filter((info) => !info.hidden)
  const found = shown.filter((info) => !q || `${info.name} ${info.vendor}`.toLowerCase().includes(q))
  const hiddenCount = (scan?.plugins.length ?? 0) - shown.length
  const icon = 'w-5 h-5 shrink-0 rounded flex items-center justify-center transition-colors'
  const small = 'h-6 px-2 rounded-md text-[11px] flex items-center gap-1 bg-[var(--surface-raised)] text-text-secondary hover:text-text-primary disabled:opacity-40'
  return (
    <>
      <div className="flex items-center justify-between">
        <div className={heading}>Plug-ins</div>
        <button className={small} onClick={() => setAdding((a) => !a)} title={`Add a VST3 plug-in${many}`}>
          {adding ? <X size={12} /> : <Plus size={12} />} {adding ? 'Done' : 'Add'}
        </button>
      </div>
      {!rows.length && !adding && (
        <div className="text-[11px] leading-snug text-text-muted">
          Your VST3 effects - Auto-Tune, EQs, anything installed. In the Windows app, changes are heard live during playback.
        </div>
      )}
      {rows.map(({ plugin: pl, lanes: on }, i) => {
        const open = on.some((id) => host.open.has(pluginEditorKey(id, pl.id)))
        const partial = on.length < lanes.length
        return (
          <div key={pl.id} className="flex items-center gap-1 text-xs">
            <button
              className={`${icon} ${pl.bypass ? 'text-text-muted hover:text-text-primary' : 'text-accent'}`}
              title={pl.bypass ? `Turn ${pl.name} back on${many}` : `Bypass ${pl.name}${many}`}
              onClick={() => onEdit({ kind: 'bypassPlugin', id: pl.id, bypass: !pl.bypass })}
            >
              <Power size={12} />
            </button>
            <button
              className={`flex-1 min-w-0 truncate text-left rounded px-1 h-6 hover:bg-[var(--surface-raised)] ${pl.bypass ? 'text-text-muted line-through' : 'text-text-primary'}`}
              title={`${open ? 'Bring up' : 'Open'} ${pl.name}'s window${pl.vendor ? ` (${pl.vendor})` : ''}${on.length > 1 ? ` - its settings go to all ${on.length} lanes that have it` : ''}`}
              onClick={() => host.edit(on, pl, on.length === lanes.length ? where : on.length > 1 ? `${on.length} lanes` : lanes.find((t) => t.id === on[0])?.name ?? where)}
            >
              {pl.name}{open && <span className="ml-1 text-accent">●</span>}
            </button>
            <button
              className={`${icon} text-text-muted hover:text-text-primary`}
              title={`Simple controls for ${pl.name} - plain sliders for every parameter`}
              onClick={() => host.controls(on, pl, on.length === lanes.length ? where : on.length > 1 ? `${on.length} lanes` : lanes.find((t) => t.id === on[0])?.name ?? where)}
            >
              <SlidersHorizontal size={12} />
            </button>
            {partial && (
              <button
                className="h-5 px-1 shrink-0 rounded text-[10px] tabular-nums text-text-muted hover:text-accent hover:bg-[var(--surface-raised)]"
                title={`On ${on.length} of ${lanes.length} lanes (${on.map((id) => lanes.find((t) => t.id === id)?.name).join(', ')}) - click to add it, with the same settings, to the rest`}
                onClick={() => onEdit({ kind: 'spreadPlugin', id: pl.id })}
              >
                {on.length}/{lanes.length}
              </button>
            )}
            {i > 0 && (
              <button
                className={`${icon} text-text-muted hover:text-text-primary`}
                title="Move earlier in the chain"
                onClick={() => onEdit({ kind: 'movePlugin', id: pl.id })}
              >
                <ArrowUp size={12} />
              </button>
            )}
            <button
              className={`${icon} text-text-muted hover:text-red-400`}
              title={`Remove ${pl.name}${on.length > 1 ? ` from all ${on.length} lanes that have it` : ''}`}
              onClick={() => onEdit({ kind: 'removePlugin', id: pl.id })}
            >
              <X size={12} />
            </button>
          </div>
        )
      })}
      {adding && (
        <div className="rounded-md border border-[var(--border)] p-1.5 space-y-1.5">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search plug-ins"
            className="w-full h-6 px-2 rounded bg-[var(--surface-raised)] text-xs text-text-primary outline-none"
          />
          <div className="max-h-48 overflow-y-auto">
            {!scan ? (
              <div className="px-1 py-2 text-[11px] text-text-muted flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Looking for plug-ins…</div>
            ) : !found.length ? (
              <div className="px-1 py-2 text-[11px] text-text-muted">{shown.length ? 'No match' : hiddenCount ? 'Every plug-in is hidden - bring some back in Manage plug-ins.' : 'No VST3 effects found - install some, or add the folder they\'re in.'}</div>
            ) : found.map((info) => (
              <button
                key={`${info.path}|${info.cid}`}
                className="w-full flex items-baseline gap-1.5 px-1 py-1 rounded text-left text-xs hover:bg-[var(--surface-raised)]"
                title={`${info.name}${info.version ? ` ${info.version}` : ''}${info.sub ? ` - ${info.sub.replace(/\|/g, ', ')}` : ''}\n${info.path}`}
                onClick={() => {
                  // One id on every lane links them.
                  const pl: SmPlugin = { id: uid(), path: info.path, cid: info.cid, name: info.name, ...(info.vendor ? { vendor: info.vendor } : {}) }
                  onEdit({ kind: 'addPlugin', plugin: pl })
                  setAdding(false)
                  setQuery('')
                  host.edit(lanes.map((t) => t.id), pl, where)
                }}
              >
                <span className="truncate text-text-primary">{info.name}</span>
                <span className="truncate text-[10px] text-text-muted">{info.vendor}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button className={small} disabled={scanning} onClick={() => void vstPlugins.rescan()} title="Look through the plug-in folders again">
              <RefreshCw size={11} className={scanning ? 'animate-spin' : ''} /> Rescan
            </button>
            <button className={small} onClick={host.manage} title="Plug-in folders, hidden plug-ins and the ones that wouldn't load - in Settings">
              <Settings2 size={11} /> Manage…
            </button>
          </div>
          {(!!hiddenCount || !!scan?.failed.length) && (
            <div className="text-[10px] text-text-muted">
              {[hiddenCount ? `${hiddenCount} hidden` : '', scan?.failed.length ? `${scan.failed.length} couldn't be loaded` : ''].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>
      )}
    </>
  )
}

const CHAIN_TITLES: Record<ChainKey, string> = {
  lowCut: 'Low cut - clears rumble and mic thumps below the voice',
  comp: 'Compressor - evens out loud and quiet words',
  presence: 'Presence - brings the voice forward (3.5 kHz)',
  air: 'Air - adds top-end sheen (10 kHz shelf)',
  drive: 'Drive - saturation: soft, tube, tape or hard clipping',
  doubler: 'Doubler - 2 or 4 detuned copies spread across the stereo field',
  lofi: 'Lo-fi - telephone band-pass with grit',
}
