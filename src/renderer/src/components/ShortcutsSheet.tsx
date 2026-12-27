import { useEffect, useMemo, useRef, useState } from 'react'
import { Keyboard, Search, X } from 'lucide-react'
import { HOTKEY_ACTIONS, HOTKEY_CATEGORIES, comboTokens, effectiveBinding } from '../lib/hotkeys'
import { fold } from '../lib/quickSearch'
import { IS_ELECTRON } from '../lib/platform'
import { useShortcutsSheet } from '../store/shortcutsStore'
import { useStore } from '../store/useStore'
import { MotionOverlay } from './MotionOverlay'

// Every shortcut on one sheet, as they are bound right now. Settings →
// Shortcuts is where they are changed.

interface Row { label: string; keys: string[][]; also?: string }

const PERCENT = /^seek-\d+$/

// Things the mouse and the keys do that aren't actions with a binding.
const MORE: Row[] = [
  { label: 'Play the picked result in quick open', keys: [['Shift', 'Enter']] },
  { label: 'Queue the picked result in quick open', keys: [['Ctrl', 'Enter']] },
  { label: 'Queue a song, or put it in a playlist', keys: [['Drag']], also: 'from any list' },
  { label: 'Go into a song list', keys: [['\u2193']], also: 'from its search box' },
  { label: 'Play the song you are on', keys: [['Enter']], also: 'in a list' },
  { label: 'Select the song you are on', keys: [['Ctrl', 'Space']], also: 'in a list' },
  { label: 'Select a song in a list', keys: [['Ctrl', 'Click']] },
  { label: 'Select every song in the list', keys: [['Ctrl', 'A']], also: 'while selecting' },
  { label: 'Put the picked song in a tier', keys: [['1'], ['9']], also: 'on the tier list' },
  { label: 'Go to a folder in Files', keys: [['Ctrl', 'L']] },
  { label: 'Change the volume', keys: [['Scroll']], also: 'over the volume bar' },
  { label: 'Pick where the sound goes', keys: [['Right-click']], also: 'on the volume button' },
]

function rowsOf(overrides: Record<string, string>): { title: string; rows: Row[]; unbound: number }[] {
  const groups = HOTKEY_CATEGORIES.map((category) => {
    const rows: Row[] = []
    let unbound = 0
    const digits = HOTKEY_ACTIONS.filter((a) => PERCENT.test(a.id))
    // 0 to 9 read best as one line, as long as nobody moved them.
    const asOne = digits.every((a) => effectiveBinding(a.id, overrides) === a.defaultBinding)
    for (const a of HOTKEY_ACTIONS) {
      if (a.category !== category || a.devModeOnly || (a.electronOnly && !IS_ELECTRON)) continue
      if (asOne && PERCENT.test(a.id)) {
        if (a.id === digits[0].id) rows.push({ label: 'Jump to 0% through 90%', keys: [['0'], ['9']] })
        continue
      }
      const tokens = comboTokens(effectiveBinding(a.id, overrides))
      if (tokens.length) rows.push({ label: a.label, keys: [tokens] })
      else unbound++
    }
    return { title: category as string, rows, unbound }
  })
  return [...groups, { title: 'Mouse and lists', rows: MORE, unbound: 0 }]
}

function Keys({ keys }: { keys: string[][] }): JSX.Element {
  return (
    <span className="flex items-center gap-1 shrink-0">
      {keys.map((combo, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <span className="text-text-muted text-[11px]">to</span>}
          {combo.map((k) => (
            <kbd key={k} className="min-w-[22px] h-[22px] px-1.5 inline-flex items-center justify-center rounded-md bg-[var(--fill)] border border-[var(--border)] text-text-primary text-[11px] font-medium font-sans">
              {k}
            </kbd>
          ))}
        </span>
      ))}
    </span>
  )
}

export default function ShortcutsSheet(): JSX.Element {
  const hide = useShortcutsSheet((s) => s.hide)
  const overrides = useStore((s) => s.hotkeyBindings)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const cameFrom = useRef<Element | null>(null)

  const close = (): void => {
    hide()
    if (cameFrom.current instanceof HTMLElement && cameFrom.current.isConnected) cameFrom.current.focus()
  }

  useEffect(() => {
    cameFrom.current ??= document.activeElement
    inputRef.current?.focus()
  }, [])

  const all = useMemo(() => rowsOf(overrides), [overrides])
  const unbound = all.reduce((n, g) => n + g.unbound, 0)
  const groups = useMemo(() => {
    const words = fold(query).split(' ').filter(Boolean)
    if (!words.length) return all
    return all
      .map((g) => ({
        ...g,
        rows: g.rows.filter((r) => {
          const text = fold(`${r.label} ${r.also ?? ''} ${r.keys.flat().join(' ')}`)
          return words.every((w) => text.includes(w))
        }),
      }))
  }, [all, query])
  const shown = groups.filter((g) => g.rows.length > 0)

  return (
    <MotionOverlay
      className="fixed inset-0 z-[178] flex items-center justify-center p-6"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (query) setQuery(''); else close() } }}
    >
      <div className="absolute inset-0 bg-black/30 pointer-events-none" aria-hidden="true" />
      <div
        role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"
        className="relative modal-glass w-full max-w-[860px] h-[min(680px,calc(100vh-48px))] rounded-2xl border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center gap-3 px-5 h-[56px] shrink-0 border-b border-[var(--border)]">
          <Keyboard size={17} className="text-text-muted shrink-0" />
          <h2 className="text-text-primary text-[15px] font-semibold shrink-0">Keyboard shortcuts</h2>
          <label className="ml-auto flex items-center gap-2 h-8 w-[220px] max-w-[40%] px-3 rounded-full bg-[var(--fill)]">
            <Search size={13} className="text-text-muted shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a shortcut"
              aria-label="Find a shortcut"
              autoComplete="off" spellCheck={false}
              className="flex-1 min-w-0 bg-transparent text-text-primary text-xs placeholder:text-text-muted focus:outline-none"
            />
          </label>
          <button aria-label="Close" onClick={close} className="p-1.5 -mr-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors shrink-0">
            <X size={17} />
          </button>
        </div>
        {/* The columns are inside the scroller: on it, whatever doesn't fit goes sideways into more columns. */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
          <div className="sm:columns-2 gap-x-8">
          {shown.map((g) => (
            <section key={g.title} className="mb-5 break-inside-avoid">
              <h3 className="pb-1.5 text-[11px] font-medium text-text-muted">{g.title}</h3>
              {g.rows.map((r) => (
                <div key={r.label} className="flex items-center gap-3 min-h-[32px] py-1 break-inside-avoid border-b border-[var(--border)] last:border-b-0">
                  <span className="flex-1 min-w-0 text-text-secondary text-[13px] leading-snug">
                    {r.label}
                    {r.also && <span className="text-text-muted"> {r.also}</span>}
                  </span>
                  <Keys keys={r.keys} />
                </div>
              ))}
            </section>
          ))}
          {shown.length === 0 && <p className="py-10 text-center text-text-muted text-sm [column-span:all]">No shortcut matches “{query.trim()}”</p>}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 px-5 py-3 shrink-0 border-t border-[var(--border)]">
          <p className="text-text-muted text-xs min-w-0">
            {unbound === 0 ? 'Every action has a key.' : unbound === 1 ? '1 more action has no key yet.' : `${unbound} more actions have no key yet.`}
          </p>
          <button
            onClick={() => { hide(); useStore.getState().openSettings('shortcuts') }}
            className="h-8 px-3.5 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-medium transition-colors shrink-0"
          >
            Change shortcuts
          </button>
        </div>
      </div>
    </MotionOverlay>
  )
}
