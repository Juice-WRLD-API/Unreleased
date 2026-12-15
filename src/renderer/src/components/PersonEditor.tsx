import { useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Search, Trash2, UserPlus, X } from 'lucide-react'
import { ModalOverlay } from './Modal'
import ThemedSelect from './ThemedSelect'
import { showAppToast } from '../lib/appToast'
import { errorMessage } from '../lib/format'
import { searchSongs, type JWApiSong } from '../lib/juicewrldApi'
import {
  createPerson, getPeople, isMergeResult, PERSON_ROLES, ROLE_LABELS, suggestPersonChange, updatePerson,
  type CreditChange, type PersonChanges, type PersonDetail, type PersonRole, type PersonSummary,
} from '../lib/discoveryApi'

// Change a person: name, bio, aliases (other spellings the people index folds
// in), picture, a merge into someone else, and credits added by hand (leakers,
// mostly). Trusted accounts save at once; anyone else signed in sends the
// change for review. With no person it makes a new one (trusted only).
// Backend: docs/36-discovery.md.

const FIELD = 'w-full px-3 py-2 rounded-xl bg-[var(--fill)] focus:bg-[var(--fill-strong)] text-sm text-text-primary placeholder:text-text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent/40'
const LABEL = 'block text-[11px] font-medium text-text-muted mb-1'

function aliasLines(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const line of text.split('\n')) {
    const a = line.trim()
    if (!a || seen.has(a.toLowerCase())) continue
    seen.add(a.toLowerCase())
    out.push(a)
  }
  return out
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i])
}

function SongSearch({ onPick }: { onPick: (song: JWApiSong) => void }): JSX.Element {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<JWApiSong[]>([])
  useEffect(() => {
    const text = q.trim()
    if (text.length < 2) { setResults([]); return }
    let live = true
    const t = setTimeout(() => {
      searchSongs(text, 8).then((r) => { if (live) setResults(r) }, () => { if (live) setResults([]) })
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  return (
    <div className="relative">
      <Search size={14} className="absolute left-3 top-[11px] text-text-muted pointer-events-none" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a song" aria-label="Find a song" className={`${FIELD} pl-8`} />
      {results.length > 0 && (
        <div className="mt-1 rounded-xl bg-[var(--fill)] overflow-hidden">
          {results.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => { onPick(s); setQ(''); setResults([]) }}
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--fill-strong)] flex gap-2"
            >
              <span className="truncate text-text-primary">{s.name}</span>
              <span className="text-text-muted shrink-0">{s.era?.name ?? ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function PersonSearch({ exclude, onPick }: { exclude: string; onPick: (p: PersonSummary) => void }): JSX.Element {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<PersonSummary[]>([])
  useEffect(() => {
    const text = q.trim()
    if (text.length < 2) { setResults([]); return }
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      getPeople({ q: text, pageSize: 8, signal: ctrl.signal })
        .then((r) => setResults(r.results.filter((p) => p.slug !== exclude)), () => {})
    }, 250)
    return () => { ctrl.abort(); clearTimeout(t) }
  }, [q, exclude])
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find the person to merge into" aria-label="Merge into" className={FIELD} />
      {results.length > 0 && (
        <div className="mt-1 rounded-xl bg-[var(--fill)] overflow-hidden">
          {results.map((p) => (
            <button key={p.slug} type="button" onClick={() => { onPick(p); setQ(''); setResults([]) }}
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-[var(--fill-strong)] flex gap-2">
              <span className="truncate text-text-primary">{p.name}</span>
              <span className="text-text-muted shrink-0">{p.song_count} songs</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function PersonEditor({ person, direct, onClose, onSaved }: {
  /** null makes a new person (trusted accounts). */
  person: PersonDetail | null
  /** Save at once (trusted) instead of sending a suggestion. */
  direct: boolean
  onClose: () => void
  /** The person the change ended on, once it applied (a merge ends on the target). */
  onSaved: (slug: string | null) => void
}): JSX.Element {
  const [name, setName] = useState(person?.name ?? '')
  const [bio, setBio] = useState(person?.bio ?? '')
  const [aliases, setAliases] = useState((person?.aliases ?? []).join('\n'))
  const [image, setImage] = useState(person?.image_path ?? '')
  const [merge, setMerge] = useState<PersonSummary | null>(null)
  const [adds, setAdds] = useState<(CreditChange & { song_name: string })[]>([])
  const [addRole, setAddRole] = useState<PersonRole>('leaker')
  const [removes, setRemoves] = useState<CreditChange[]>([])
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  const removable = useMemo(() => {
    const out: (CreditChange & { song_name: string })[] = []
    for (const era of person?.eras_detail ?? []) {
      for (const s of era.songs) for (const role of s.editor_roles) out.push({ song: s.id, role, song_name: s.name })
    }
    return out
  }, [person])

  const changes = useMemo((): PersonChanges => {
    const c: PersonChanges = {}
    const n = name.trim().replace(/\s+/g, ' ')
    if (n && n !== (person?.name ?? '')) c.name = n
    if (bio.trim() !== (person?.bio ?? '').trim()) c.bio = bio.trim()
    const list = aliasLines(aliases)
    if (!sameList(list, person?.aliases ?? [])) c.aliases = list
    if (image.trim() !== (person?.image_path ?? '')) c.image_path = image.trim()
    if (merge) c.merge_into = merge.slug
    if (adds.length) c.add_credits = adds.map(({ song, role }) => ({ song, role }))
    if (removes.length) c.remove_credits = removes
    return c
  }, [name, bio, aliases, image, merge, adds, removes, person])

  const nothing = person ? Object.keys(changes).length === 0 : !name.trim()

  const save = async (): Promise<void> => {
    if (nothing || busy) return
    setBusy(true)
    try {
      if (!person) {
        const { name: _n, ...rest } = changes
        const made = await createPerson(name.trim(), rest)
        showAppToast(`${made.name} added`, { tone: 'info' })
        onSaved(made.slug)
      } else if (direct) {
        const saved = await updatePerson(person.slug, changes)
        showAppToast(merge ? `Merged into ${saved.name}` : 'Saved', { tone: 'info' })
        onSaved(saved.slug)
      } else {
        const sent = await suggestPersonChange(person.slug, changes, notes.trim())
        if (isMergeResult(sent)) { showAppToast('Merged', { tone: 'info' }); onSaved(sent.slug) }
        else if (sent.status === 'approved') { showAppToast('Saved', { tone: 'info' }); onSaved(person.slug) }
        else { showAppToast('Sent for review. A trusted member will look at it.', { tone: 'info' }); onSaved(null) }
      }
      onClose()
    } catch (e) {
      showAppToast(errorMessage(e, person ? "Couldn't save the change" : "Couldn't add them"), { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const title = !person ? 'Add a person' : direct ? `Edit ${person.name}` : `Suggest a change to ${person.name}`

  return (
    <ModalOverlay
      onClose={onClose}
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-t-2xl md:rounded-2xl shadow-2xl w-full md:max-w-lg max-h-[92svh]"
      minWidth={380} minHeight={420}
    >
      {({ onHandleMouseDown }) => (
        <div className="bg-surface w-full h-full overflow-y-auto">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] sticky top-0 bg-surface z-10" onMouseDown={onHandleMouseDown}>
            <h2 className="flex items-center gap-2 text-text-primary text-sm font-semibold min-w-0">
              {person ? <Pencil size={15} className="shrink-0" /> : <UserPlus size={15} className="shrink-0" />}
              <span className="truncate">{title}</span>
            </h2>
            <button onClick={onClose} aria-label="Close" className="p-1 rounded-md text-text-muted hover:text-text-primary hover:bg-[var(--fill)]"><X size={16} /></button>
          </div>
          <div className="px-5 py-4 space-y-4">
            <div>
              <label className={LABEL} htmlFor="person-name">Name</label>
              <input id="person-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={255} className={FIELD} />
              {person && name.trim() && name.trim() !== person.name && (
                <p className="text-[11px] text-text-muted mt-1">The old spelling stays as an alias, so credits that use it still land here.</p>
              )}
            </div>
            <div>
              <label className={LABEL} htmlFor="person-bio">Bio</label>
              <textarea id="person-bio" value={bio} onChange={(e) => setBio(e.target.value)} rows={5} maxLength={5000} className={`${FIELD} resize-y`} placeholder="Who they are and how they worked with Juice" />
            </div>
            <div>
              <label className={LABEL} htmlFor="person-aliases">Other spellings, one per line</label>
              <textarea id="person-aliases" value={aliases} onChange={(e) => setAliases(e.target.value)} rows={3} className={`${FIELD} resize-y`} placeholder={'Nick MIra\nNickMira'} />
              <p className="text-[11px] text-text-muted mt-1">Credits written any of these ways count for this person. Case and spaces already don't matter.</p>
            </div>
            <div>
              <label className={LABEL} htmlFor="person-image">Picture</label>
              <input id="person-image" value={image} onChange={(e) => setImage(e.target.value)} className={FIELD} placeholder="A Files path, /assets/… or an https link" />
            </div>

            {person && (
              <div>
                <span className={LABEL}>Same person as someone else?</span>
                {merge ? (
                  <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-xl bg-[var(--fill)]">
                    <span className="flex-1 text-text-primary">Merge into <b>{merge.name}</b>: their page keeps both names and every credit.</span>
                    <button type="button" onClick={() => setMerge(null)} aria-label="Don't merge" className="p-1 rounded text-text-muted hover:text-text-primary"><X size={13} /></button>
                  </div>
                ) : <PersonSearch exclude={person.slug} onPick={setMerge} />}
              </div>
            )}

            <div>
              <span className={LABEL}>Add a credit</span>
              <div className="flex gap-2 mb-2">
                <ThemedSelect
                  value={addRole}
                  onChange={(v) => setAddRole(v as PersonRole)}
                  options={PERSON_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                  className="h-9 px-3 rounded-xl bg-[var(--fill)] text-xs text-text-primary min-w-[140px]"
                />
                <div className="flex-1 min-w-0">
                  <SongSearch onPick={(s) => setAdds((list) => list.some((c) => c.song === s.id && c.role === addRole) ? list : [...list, { song: s.id, role: addRole, song_name: s.name }])} />
                </div>
              </div>
              {adds.map((c) => (
                <div key={`${c.song}-${c.role}`} className="flex items-center gap-2 text-xs py-1">
                  <Plus size={12} className="text-emerald-500 shrink-0" />
                  <span className="flex-1 truncate text-text-primary">{c.song_name}</span>
                  <span className="text-text-muted">{ROLE_LABELS[c.role]}</span>
                  <button type="button" onClick={() => setAdds((list) => list.filter((x) => x !== c))} aria-label="Remove" className="p-1 rounded text-text-muted hover:text-text-primary"><X size={12} /></button>
                </div>
              ))}
              <p className="text-[11px] text-text-muted mt-1">For credits the song data doesn't name, like who leaked it. Producers and engineers come from the song's own credits: fix those with a song edit.</p>
            </div>

            {removable.length > 0 && (
              <div>
                <span className={LABEL}>Credits added by hand</span>
                {removable.map((c) => {
                  const on = removes.some((r) => r.song === c.song && r.role === c.role)
                  return (
                    <button
                      key={`${c.song}-${c.role}`}
                      type="button"
                      onClick={() => setRemoves((list) => on ? list.filter((r) => !(r.song === c.song && r.role === c.role)) : [...list, { song: c.song, role: c.role }])}
                      aria-pressed={on}
                      className={`w-full flex items-center gap-2 text-xs py-1 text-left ${on ? 'line-through text-text-muted' : 'text-text-primary'}`}
                    >
                      <Trash2 size={12} className={on ? 'text-red-400' : 'text-text-muted'} />
                      <span className="flex-1 truncate">{c.song_name}</span>
                      <span className="text-text-muted">{ROLE_LABELS[c.role]}</span>
                    </button>
                  )
                })}
              </div>
            )}

            {person && !direct && (
              <div>
                <label className={LABEL} htmlFor="person-notes">Note for the reviewer</label>
                <input id="person-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} className={FIELD} placeholder="Where this comes from (optional)" />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl text-sm text-text-secondary hover:bg-[var(--fill)]">Cancel</button>
              <button
                type="button"
                onClick={() => { void save() }}
                disabled={nothing || busy}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-accent text-white disabled:opacity-40"
              >
                {busy ? 'Saving…' : !person ? 'Add' : direct ? 'Save' : 'Send for review'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}
