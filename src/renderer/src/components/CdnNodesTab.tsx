import { useMemo, useRef } from 'react'
import { AlertCircle, Server } from 'lucide-react'
import { useCdnNodesAdmin, formatMbps } from '../hooks/useCdnNodesAdmin'
import CdnBinaryUpload from './CdnBinaryUpload'
import CdnWorldMap from './CdnWorldMap'
import { CdnBucketChip, CdnSyncBadge, CdnStatsStrip, CdnNodeNotices, CdnNodeFacts, CdnNodeActions, CdnNodeEventHistory, CdnCountryChips, countryFlag, nodeLocation } from './cdnNodesShared'
import { CardThumb, QueueCard, QueueEmpty, QueueError, QueueFilter, QueueList, QueuePage, QueueSearchField, RefreshButton } from './adminQueue'

// Admin-only roster of distributed-CDN nodes (the volunteer machines running
// jwa-cdn-node). Nodes register anonymously and serve nothing until approved
// here; the server also pulls them on its own after repeated hash reports.
// The map and totals sit on top; each node is a card that opens in place.
export default function CdnNodesTab(): JSX.Element {
  const {
    nodes, stats, loading, error, reload,
    filter, setFilter, filters, search, setSearch, visible,
    selectedId, setSelectedId,
    busyId, actionError,
    approve, revoke, setActive, resetTrust, restore, remove,
  } = useCdnNodesAdmin()
  const pageRef = useRef<HTMLDivElement>(null)

  // The map always shows the whole network; the roster filter/search only fades the rest.
  const dimmedIds = useMemo(() => {
    if (visible.length === nodes.length) return undefined
    const shown = new Set(visible.map((n) => n.node_id))
    return new Set(nodes.filter((n) => !shown.has(n.node_id)).map((n) => n.node_id))
  }, [nodes, visible])

  // A faded marker is outside the roster filter - widen it so the pick isn't dropped.
  const selectFromMap = (id: string): void => {
    if (dimmedIds?.has(id)) { setFilter('all'); setSearch('') }
    setSelectedId(id)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      pageRef.current?.querySelector(`[data-queue-card="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }))
  }

  return (
    <QueuePage
      scrollRef={pageRef}
      wide
      title="CDN nodes"
      description="Volunteer machines serving the archive. A new node serves nothing until it's approved here."
      actions={<RefreshButton onClick={reload} loading={loading} />}
    >
      {error && <QueueError message={error} />}
      <div className="space-y-3 mb-6">
        {stats && <CdnStatsStrip stats={stats} columns="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6" />}
        <CdnWorldMap nodes={nodes} dimmedIds={dimmedIds} selectedId={selectedId} onSelect={selectFromMap} wheelZoom />
        <CdnCountryChips nodes={nodes} />
        <CdnBinaryUpload />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <QueueFilter options={filters} value={filter} onChange={setFilter} />
        <QueueSearchField value={search} onChange={setSearch} placeholder="Search name, owner, region, IP" matches={visible.length} total={nodes.length} />
      </div>

      {visible.length === 0 && <QueueEmpty loading={loading && nodes.length === 0} title={nodes.length === 0 ? 'No nodes registered' : 'No nodes here'} />}
      <QueueList loading={loading && nodes.length > 0}>
        {visible.map((n) => {
          const open = selectedId === n.node_id
          const where = n.city || n.country_code ? `${countryFlag(n.country_code ?? '')} ${nodeLocation(n)}`.trim() : n.region
          return (
            <QueueCard
              key={n.node_id}
              id={n.node_id}
              open={open}
              onToggle={() => setSelectedId(open ? null : n.node_id)}
              muted={!n.is_active}
              leading={<CardThumb size="sm"><Server size={16} className={n.online ? 'text-emerald-400' : ''} /></CardThumb>}
              eyebrow={<>
                <span>{n.owner_username || 'unclaimed'}</span>
                {where && <span>{where}</span>}
                <span>{formatMbps(n.upload_speed_mbps)} up</span>
              </>}
              title={n.name}
              meta={<CdnBucketChip node={n} />}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <p className="flex-1 min-w-0 text-[11px] text-text-muted font-mono truncate">{n.node_id}</p>
                <CdnSyncBadge node={n} latest={n.manifest_version ?? stats?.manifest_version} onRefresh={reload} busy={loading} />
              </div>
              <CdnNodeNotices node={n} />
              <CdnNodeActions
                node={n}
                busy={busyId === n.node_id}
                sizing="h-9 px-4 text-xs"
                onApprove={() => approve(n)}
                onRevoke={() => revoke(n)}
                onSetActive={(active) => setActive(n, active)}
                onResetTrust={() => resetTrust(n)}
                onRestore={() => restore(n)}
                onDelete={() => remove(n)}
              />
              {actionError && open && (
                <p className="flex items-center gap-1.5 text-xs text-red-400"><AlertCircle size={12} /> {actionError}</p>
              )}
              <div className="rounded-xl bg-[var(--fill)] p-3.5">
                <CdnNodeFacts node={n} columns="grid-cols-2 sm:grid-cols-3" />
              </div>
              <CdnNodeEventHistory nodeId={n.node_id} />
            </QueueCard>
          )
        })}
      </QueueList>
    </QueuePage>
  )
}
