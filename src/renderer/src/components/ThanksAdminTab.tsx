import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import {
  getThanksAdmin, resetThanksPage, saveThanksPage, THANKS_DEFAULT, THANKS_ICONS,
  type ThanksAdminPayload, type ThanksIcon, type ThanksPageContent,
} from '../lib/thanksApi'
import { errorMessage } from '../lib/format'
import { showAppToast } from '../lib/appToast'
import { relativeTime } from './adminShared'
import ThemedSelect from './ThemedSelect'
import { ADMIN_AREA, ADMIN_BTN, ADMIN_FIELD, ADMIN_ICON_BTN, PageSection, Pane, PaneField, QueuePage } from './adminQueue'
import { askFirst } from '../lib/askFirst'

// Admin tab for the Thank you page. Saving replaces the whole page on the
// server; every player picks it up the next time the page opens. Reset deletes
// the server copy, so players fall back to the page they ship with. Names are
// one per line.


const NL = '\n'
const ICON_OPTIONS =THANKS_ICONS.map((icon) => ({ value: icon, label: icon ? icon[0].toUpperCase() + icon.slice(1) : 'No icon' }))

interface DraftSection { title: string; icon: ThanksIcon; names: string }
interface Draft { title: string; intro: string; footnote: string; sections: DraftSection[] }

function toDraft(content: ThanksPageContent): Draft {
  return { ...content, sections: content.sections.map((s) => ({ title: s.title, icon: s.icon, names: s.names.join('\n') })) }
}

function fromDraft(draft: Draft): ThanksPageContent {
  return {
    title: draft.title.trim(),
    intro: draft.intro.trim(),
    footnote: draft.footnote.trim(),
    sections: draft.sections.map((s) => ({
      title: s.title.trim(), icon: s.icon, names: s.names.split('\n').map((n) => n.trim()).filter(Boolean),
    })),
  }
}

export default function ThanksAdminTab(): JSX.Element {
  const [meta, setMeta] = useState<ThanksAdminPayload | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null)

  const load = (payload: ThanksAdminPayload): void => {
    setMeta(payload)
    // Nothing saved yet: start from the built-in page, so the first save copies it over.
    setDraft(toDraft(payload.configured ? payload : THANKS_DEFAULT))
  }

  useEffect(() => {
    const ctrl = new AbortController()
    getThanksAdmin(ctrl.signal).then(load).catch((e) => { if (!ctrl.signal.aborted) setError(errorMessage(e, 'Could not load the Thank you page.')) })
    return () => ctrl.abort()
  }, [])

  const patch = (next: Partial<Draft>): void => setDraft((d) => (d ? { ...d, ...next } : d))
  const patchSection = (i: number, next: Partial<DraftSection>): void =>
    setDraft((d) => (d ? { ...d, sections: d.sections.map((s, j) => (j === i ? { ...s, ...next } : s)) } : d))
  const moveSection = (i: number, by: number): void => setDraft((d) => {
    if (!d) return d
    const j = i + by
    if (j < 0 || j >= d.sections.length) return d
    const sections = [...d.sections]
    ;[sections[i], sections[j]] = [sections[j], sections[i]]
    return { ...d, sections }
  })

  const save = async (): Promise<void> => {
    if (!draft) return
    setBusy('save')
    try {
      load(await saveThanksPage(fromDraft(draft)))
      showAppToast('Thank you page saved', { tone: 'info' })
    } catch (e) {
      showAppToast(`Couldn't save: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setBusy(null) }
  }

  const reset = async (): Promise<void> => {
    if (!(await askFirst({ title: 'Remove the saved page?', text: 'Players go back to the built-in Thank you page.', action: 'Remove', danger: true }))) return
    setBusy('reset')
    try {
      load(await resetThanksPage())
      showAppToast('Thank you page reset to built-in')
    } catch (e) {
      showAppToast(`Couldn't reset: ${errorMessage(e, 'request failed')}`, { tone: 'error' })
    } finally { setBusy(null) }
  }

  const status = !meta ? undefined : meta.configured
    ? <>Live on every player{meta.updated_by ? <> · last saved by {meta.updated_by}</> : null}{meta.updated_at ? <> {relativeTime(meta.updated_at)}</> : null}</>
    : 'Not saved yet: players show the built-in page below. Save to take it over.'

  return (
    <QueuePage
      title="Thank you page"
      description={status}
      actions={draft && meta ? <>
        {meta.configured && (
          <button onClick={reset} disabled={!!busy} className={ADMIN_BTN.quiet}>
            {busy === 'reset' ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Reset to built-in
          </button>
        )}
        <button onClick={save} disabled={!!busy} className={ADMIN_BTN.primary}>
          {busy === 'save' ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save
        </button>
      </> : undefined}
    >
      {error && <p className="text-xs text-red-400">{error}</p>}
      {!error && (!draft || !meta) && <div className="py-10 flex justify-center"><Loader2 size={18} className="animate-spin text-text-muted" /></div>}
      {draft && meta && (
        <div className="space-y-6">
          <PageSection title="Page">
            <Pane>
              <PaneField label="Heading">
                <input value={draft.title} onChange={(e) => patch({ title: e.target.value })} maxLength={80} placeholder={THANKS_DEFAULT.title} className={ADMIN_FIELD} />
              </PaneField>
              <PaneField label="Intro">
                <textarea value={draft.intro} onChange={(e) => patch({ intro: e.target.value })} maxLength={2000} rows={3} placeholder={THANKS_DEFAULT.intro} className={ADMIN_AREA} />
              </PaneField>
              <PaneField label="Note under the first list">
                <input value={draft.footnote} onChange={(e) => patch({ footnote: e.target.value })} maxLength={500} placeholder={THANKS_DEFAULT.footnote} className={ADMIN_FIELD} />
              </PaneField>
            </Pane>
          </PageSection>

          <PageSection title={`Sections · ${draft.sections.length}`} actions={
            <button onClick={() => patch({ sections: [...draft.sections, { title: '', icon: '', names: '' }] })} disabled={draft.sections.length >= 20}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:opacity-80 disabled:opacity-40">
              <Plus size={12} /> Add section
            </button>
          }>
            {draft.sections.map((section, i) => (
              <Pane key={i}>
                <div className="flex items-center gap-1.5">
                  <input value={section.title} onChange={(e) => patchSection(i, { title: e.target.value })} maxLength={80} placeholder="Section title" className={`${ADMIN_FIELD} flex-1 font-semibold`} />
                  <ThemedSelect value={section.icon} onChange={(v) => patchSection(i, { icon: v as ThanksIcon })} options={ICON_OPTIONS}
                    className="h-9 w-28 rounded-xl bg-[var(--fill)] px-3 text-xs flex items-center justify-between" />
                  <button onClick={() => moveSection(i, -1)} disabled={i === 0} title="Move up" className={ADMIN_ICON_BTN}><ArrowUp size={14} /></button>
                  <button onClick={() => moveSection(i, 1)} disabled={i === draft.sections.length - 1} title="Move down" className={ADMIN_ICON_BTN}><ArrowDown size={14} /></button>
                  <button onClick={() => patch({ sections: draft.sections.filter((_, j) => j !== i) })} title="Remove section" className={`${ADMIN_ICON_BTN} hover:text-red-400`}><Trash2 size={14} /></button>
                </div>
                <textarea value={section.names} onChange={(e) => patchSection(i, { names: e.target.value })} rows={Math.min(10, Math.max(3, section.names.split(NL).length + 1))}
                  placeholder="One name per line" className={`${ADMIN_AREA} font-mono`} />
                <p className="text-[11px] text-text-muted">{section.names.split(NL).filter((n) => n.trim()).length} names</p>
              </Pane>
            ))}
            {!draft.sections.length && <Pane><p className="text-xs text-text-muted text-center py-2">No sections. Add one for each list of names.</p></Pane>}
          </PageSection>
        </div>
      )}
    </QueuePage>
  )
}
