import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Bookmark, Pencil, X } from 'lucide-react'
import { useSavedSearches } from '../store/savedSearchesStore'
import { filterWords, isSearch, NAME_MAX, sameSearch, suggestName, type SavedSearch, type SearchSetup } from '../lib/savedSearches'
import { showAppToast } from '../lib/appToast'
import { glassToolButton } from './glassControls'

/** The bookmark button beside Discography's filters: keeps the search on
 *  screen, and lists the kept ones. */
export default function SavedSearches({ current, onOpen }: { current: SearchSetup; onOpen: (s: SavedSearch) => void }): JSX.Element {
  const [open, setOpen] = useState(false)
  const kept = useSavedSearches((s) => s.list.find((x) => sameSearch(x, current)))
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent): void => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key, true) }
  }, [open])

  return (
    <div ref={box} className="relative shrink-0 hidden md:block">
      <button
        onClick={() => setOpen((v) => !v)}
        className={glassToolButton(open || !!kept)}
        title={kept ? `Saved as ${kept.name}` : 'Saved searches'}
        aria-label="Saved searches"
        aria-expanded={open}
      >
        <Bookmark size={15} fill={kept ? 'currentColor' : 'none'} />
      </button>
      {open && <Panel current={current} kept={kept} onOpen={(s) => { onOpen(s); setOpen(false) }} />}
    </div>
  )
}

function Panel({ current, kept, onOpen }: { current: SearchSetup; kept?: SavedSearch; onOpen: (s: SavedSearch) => void }): JSX.Element {
  const { list, save, rename, remove, restore } = useSavedSearches()
  const [name, setName] = useState(() => suggestName(current))
  const [renaming, setRenaming] = useState<string | null>(null)
  const canSave = isSearch(current) && !kept

  const keep = (e: FormEvent): void => {
    e.preventDefault()
    if (!save(current, name)) showAppToast('That is as many searches as fit. Remove one first.')
  }
  const drop = (s: SavedSearch): void => {
    const at = list.indexOf(s)
    remove(s.id)
    showAppToast(`Removed ${s.name}`, { tone: 'info', action: { label: 'Undo', onClick: () => restore(s, at) } })
  }

  return (
    <div className="absolute right-0 top-full mt-2 w-80 menu-glass is-panel z-50 !p-2 animate-menu-pop">
      <p className="text-text-primary text-xs font-semibold px-2 pt-1 pb-1.5">Saved searches</p>
      {canSave && (
        <form onSubmit={keep} className="flex gap-1.5 px-1 pb-2">
          <input
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Name for this search"
            className="flex-1 min-w-0 h-8 px-3 rounded-full bg-[var(--fill)] text-text-primary text-xs outline-none focus:ring-1 focus:ring-accent"
          />
          <button type="submit" className="h-8 px-3.5 rounded-full bg-accent text-white text-xs font-semibold hover:brightness-105 transition-[filter]">Save</button>
        </form>
      )}
      {list.length === 0 && !canSave && (
        <p className="text-text-muted text-xs leading-relaxed px-2 pb-2">
          Search or pick filters, then save them here to come back to the same songs. Saved searches show up in quick open too.
        </p>
      )}
      {list.length > 0 && (
        <ul className="max-h-72 overflow-y-auto -mx-0.5 px-0.5">
          {list.map((s) => {
            const sub = [s.query, ...filterWords(s)].filter(Boolean).join(' · ')
            return (
              <li key={s.id} className="group relative rounded-[10px] hover:bg-[var(--fill)] focus-within:bg-[var(--fill)] transition-colors">
                {renaming === s.id ? (
                  <form
                    className="p-1"
                    onSubmit={(e) => { e.preventDefault(); rename(s.id, new FormData(e.currentTarget).get('name') as string); setRenaming(null) }}
                  >
                    <input
                      autoFocus
                      name="name"
                      defaultValue={s.name}
                      maxLength={NAME_MAX}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={(e) => { rename(s.id, e.currentTarget.value); setRenaming(null) }}
                      aria-label={`New name for ${s.name}`}
                      className="w-full h-8 px-2.5 rounded-lg bg-[var(--fill)] text-text-primary text-sm outline-none focus:ring-1 focus:ring-accent"
                    />
                  </form>
                ) : (
                  <>
                    <button onClick={() => onOpen(s)} className="w-full text-left px-2 py-1.5 pr-16 outline-none">
                      <span className={`block text-sm truncate ${s === kept ? 'text-accent font-semibold' : 'text-text-primary'}`}>{s.name}</span>
                      {sub !== s.name && <span className="block text-xs text-text-muted truncate">{sub}</span>}
                    </button>
                    <span className="absolute right-1.5 top-1/2 -translate-y-1/2 flex opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                      <button onClick={() => setRenaming(s.id)} title="Rename" aria-label={`Rename ${s.name}`} className="p-1.5 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)]"><Pencil size={12} /></button>
                      <button onClick={() => drop(s)} title="Remove" aria-label={`Remove ${s.name}`} className="p-1.5 rounded-full text-text-muted hover:text-text-primary hover:bg-[var(--fill-strong)]"><X size={13} /></button>
                    </span>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
