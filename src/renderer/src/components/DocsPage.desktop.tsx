import { useMemo } from 'react'
import { ChevronLeft, ExternalLink, Search, X } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { TABS, TabPanel } from './docs/content'
import { DocsPrimitivesProvider } from './docs/primitivesContext'
import { Code, Section, Endpoint, MethodPath } from './docs/primitives.desktop'
import { useDocsSearch } from '../hooks/useDocsSearch'
import { GLASS_SEARCH, GLASS_SEARCH_WRAP, glassPillButton } from './glassControls'
import { GlassSegmented } from './GlassSegmented'

export default function DocsPage(): JSX.Element {
  const { activeTab, setActiveTab, rawQuery, setRawQuery, query, register, hitsByTab, totalHits } = useDocsSearch()
  const { setActiveView, previousView } = useStorePick('setActiveView', 'previousView')

  // Return to wherever Docs was opened from (e.g. Settings), not a fixed page.
  const backView = previousView && previousView !== 'docs' ? previousView : 'wrld'

  const primitives = useMemo(() => ({ Code, Section, Endpoint, MethodPath }), [])

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex-shrink-0 px-6 pt-6 pb-3">
        <div className="flex items-center gap-3 mb-4">
          <button
            onClick={() => setActiveView(backView)}
            title="Back"
            aria-label="Back"
            className="p-1 -ml-1 rounded-lg text-text-muted hover:text-text-primary hover:bg-[var(--fill)] transition-colors shrink-0"
          >
            <ChevronLeft size={18} />
          </button>
          <h1 className="text-text-primary text-xl font-bold">API Docs</h1>
          <span className="text-xs text-text-muted font-mono">juicewrldapi.com</span>
          <a
            href="https://juicewrldapi.com/api-docs"
            target="_blank"
            rel="noopener noreferrer"
            className={`ml-auto ${glassPillButton(false)}`}
          >
            Open live docs <ExternalLink size={12} />
          </a>
        </div>
        {/* Search */}
        <div className={`${GLASS_SEARCH_WRAP} mb-3`}>
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" />
          <input
            value={rawQuery}
            onChange={(e) => setRawQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setRawQuery('') }}
            placeholder="Search all docs: endpoints, fields, params…"
            className={`${GLASS_SEARCH} pl-9 pr-16`}
          />
          {rawQuery && (
            <>
              <span className="absolute right-10 top-1/2 -translate-y-1/2 text-[10px] text-text-muted tabular-nums">
                {totalHits}
              </span>
              <button
                onClick={() => setRawQuery('')}
                title="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded text-text-muted hover:text-text-primary transition-colors"
              >
                <X size={13} />
              </button>
            </>
          )}
        </div>
        {/* Tabs. While searching no tab is chosen: a click jumps to that
            category's results instead of clearing the query - every matching
            tab stays rendered (stacked, filtered by `visible` below). */}
        <GlassSegmented<(typeof TABS)[number]['id'] | ''>
          ariaLabel="Docs section"
          value={query ? '' : activeTab}
          onChange={(id) => {
            if (!id) return
            setActiveTab(id)
            if (query && (hitsByTab.get(id) ?? 0) > 0) {
              document.getElementById(`docs-panel-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          }}
          options={TABS.map((tab) => {
            const hits = hitsByTab.get(tab.id) ?? 0
            return {
              value: tab.id,
              label: (
                <span className={query && hits === 0 ? 'opacity-40' : ''}>
                  {tab.label}
                  {!!query && hits > 0 && <span className="ml-1.5 text-[10px] tabular-nums text-accent">{hits}</span>}
                </span>
              ),
            }
          })}
        />
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 pt-3 pb-player">
        <div className="max-w-4xl mx-auto space-y-6">
          {query && totalHits === 0 && (
            <div className="text-center py-16">
              <Search size={28} className="mx-auto text-text-muted mb-3 opacity-40" />
              <p className="text-sm text-text-secondary">No matches for &ldquo;{rawQuery.trim()}&rdquo;</p>
              <p className="text-xs text-text-muted mt-1">Try an endpoint path, a field name, or a parameter.</p>
            </div>
          )}
          <DocsPrimitivesProvider value={primitives}>
            {TABS.map(tab => (
              <TabPanel
                key={tab.id}
                tab={tab}
                query={query}
                register={register}
                visible={query ? (hitsByTab.get(tab.id) ?? 0) > 0 : activeTab === tab.id}
                showLabel={!!query}
              />
            ))}
          </DocsPrimitivesProvider>
        </div>
      </div>
    </div>
  )
}
