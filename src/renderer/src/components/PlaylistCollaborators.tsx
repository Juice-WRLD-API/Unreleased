import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, Copy, Crown, Link2, Loader2, LogOut, Music2, RefreshCw, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { ModalOverlay } from './Modal'
import { SettingsGroup, Row, Toggle } from './SettingsRow'
import { useStorePick } from '../store/useStore'
import * as userApi from '../lib/userApi'
import type { PlaylistCollaborators, PlaylistInvitePreview, PlaylistPerson } from '../lib/userApi'
import { buildImageUrl } from '../lib/juicewrldApi'
import { routeUrl } from '../lib/apiServers'
import { copyText } from '../lib/clipboard'
import { showAppToast } from '../lib/appToast'
import { sureToLeave } from '../lib/deletePlaylists'

// Collaborative playlists, Spotify-style: the owner turns on an invite link
// and whoever opens it joins. Collaborators add, remove and reorder songs;
// the name, description, cover, visibility and deleting stay with the owner.

/** People payloads carry custom avatars as a site-relative API path
 *  (`/juicewrld/accounts/avatar/<id>/?v=`); send it to the configured API. */
function avatarSrc(avatar: string): string {
  if (avatar.startsWith('/juicewrld/')) return routeUrl(avatar.slice('/juicewrld'.length))
  return buildImageUrl(avatar) ?? ''
}

export function PersonAvatar({ person, size = 32, className = '' }: {
  person: Pick<PlaylistPerson, 'display_name' | 'avatar'>
  size?: number
  className?: string
}): JSX.Element {
  const [broken, setBroken] = useState(false)
  const src = person.avatar ? avatarSrc(person.avatar) : ''
  useEffect(() => setBroken(false), [src])
  const initial = (person.display_name.trim()[0] ?? '?').toUpperCase()
  return (
    <span
      className={`relative shrink-0 rounded-full overflow-hidden bg-[var(--fill-strong)] text-text-secondary flex items-center justify-center font-semibold ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      title={person.display_name}
    >
      {src && !broken
        ? <img src={src} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} />
        : initial}
    </span>
  )
}

/** Overlapping avatars for the playlist byline: owner first, then collaborators. */
export function PeopleStack({ people, size = 22, max = 4 }: { people: PlaylistPerson[]; size?: number; max?: number }): JSX.Element {
  const shown = people.slice(0, max)
  const extra = people.length - shown.length
  return (
    <span className="flex items-center">
      {shown.map((p, i) => (
        <PersonAvatar key={p.id} person={p} size={size} className={`ring-2 ring-[var(--surface)] ${i ? '-ml-1.5' : ''}`} />
      ))}
      {extra > 0 && (
        <span
          className="-ml-1.5 rounded-full ring-2 ring-[var(--surface)] bg-[var(--fill-strong)] text-text-secondary flex items-center justify-center font-semibold"
          style={{ width: size, height: size, fontSize: size * 0.4 }}
        >
          +{extra}
        </span>
      )}
    </span>
  )
}

const PILL = 'flex items-center gap-1.5 h-8 px-3 rounded-full bg-[var(--fill)] hover:bg-[var(--fill-strong)] text-text-primary text-xs font-medium disabled:opacity-50 transition-colors'
const PILL_DANGER = 'flex items-center gap-1.5 h-8 px-3 rounded-full bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-medium disabled:opacity-50 transition-colors'

function joinedLabel(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `Joined ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
}

/** Who can edit a playlist, the invite link (owner) and Leave (collaborators). */
export function PlaylistCollaboratorsModal({ playlistId, playlistName, onClose, onChanged, onLeft }: {
  playlistId: number
  playlistName: string
  onClose: () => void
  /** The people or the link changed, so the playlist list should refresh. */
  onChanged?: () => void
  /** The account left the playlist. */
  onLeft?: () => void
}): JSX.Element {
  const { account } = useStorePick('account')
  const [data, setData] = useState<PlaylistCollaborators | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let alive = true
    userApi.getPlaylistCollaborators(playlistId)
      .then(d => { if (alive) setData(d) })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : "Couldn't load the collaborators") })
    return () => { alive = false }
  }, [playlistId])

  const inviteOn = !!data?.invite_token
  const link = data?.invite_token ? userApi.playlistInviteUrl(data.invite_token) : ''

  const copyLink = async (url = link): Promise<void> => {
    if (!url) return
    try { await copyText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1600) }
    catch { showAppToast("Couldn't copy the link") }
  }

  // Optimistic: the switch flips at once and flips back if the server says no.
  const toggleInvite = async (): Promise<void> => {
    if (!data) return
    const prev = data
    const turningOn = !inviteOn
    setData({ ...data, invite_token: turningOn ? 'pending' : null })
    try {
      const next = turningOn ? await userApi.enablePlaylistInvite(playlistId) : await userApi.disablePlaylistInvite(playlistId)
      setData(next)
      onChanged?.()
      if (turningOn && next.invite_token) void copyLink(userApi.playlistInviteUrl(next.invite_token))
    } catch {
      setData(prev)
      showAppToast(turningOn ? "Couldn't turn on the invite link" : "Couldn't turn off the invite link")
    }
  }

  const resetLink = async (): Promise<void> => {
    setBusy('reset')
    try { setData(await userApi.enablePlaylistInvite(playlistId, true)); showAppToast('New link made. The old one no longer works.') }
    catch { showAppToast("Couldn't reset the link") }
    finally { setBusy(null) }
  }

  const remove = async (person: PlaylistPerson): Promise<void> => {
    setBusy(`remove:${person.id}`)
    try { setData(await userApi.removePlaylistCollaborator(playlistId, person.id)); onChanged?.() }
    catch { showAppToast(`Couldn't remove ${person.display_name}`) }
    finally { setBusy(null) }
  }

  const leave = async (): Promise<void> => {
    if (!account || !(await sureToLeave(playlistName))) return
    setBusy('leave')
    try { await userApi.leavePlaylist(playlistId, account.id); onLeft?.(); onClose() }
    catch { showAppToast("Couldn't leave the playlist"); setBusy(null) }
  }

  const isOwner = !!data?.is_owner

  return (
    <ModalOverlay
      onClose={onClose}
      standalone
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-md max-h-[85vh]"
      minWidth={340}
      minHeight={300}
    >
      {() => (
        <div className="flex flex-col h-full max-h-[85vh]">
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 shrink-0">
            <div className="min-w-0">
              <h2 className="text-text-primary text-base font-semibold flex items-center gap-2"><Users size={16} /> Collaborators</h2>
              <p className="text-text-muted text-xs truncate mt-0.5">{playlistName}</p>
            </div>
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors shrink-0"><X size={18} /></button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-5">
            {error ? (
              <p className="text-red-400 text-sm py-6 text-center">{error}</p>
            ) : !data ? (
              <div className="flex justify-center py-10"><Loader2 size={20} className="animate-spin text-text-muted" /></div>
            ) : (
              <>
                {isOwner && (
                  <SettingsGroup
                    title="Invite"
                    footer="Anyone signed in who opens the link can add, remove and reorder songs. Only you can rename, change the cover, make it public or delete it."
                  >
                    <Row icon={Link2} iconColor="#0a84ff" label="Invite link" sub={inviteOn ? 'On' : 'Off'}>
                      <Toggle on={inviteOn} onClick={() => { void toggleInvite() }} />
                    </Row>
                    {inviteOn && data.invite_token !== 'pending' && (
                      <div className="py-3 flex flex-col gap-2">
                        <input
                          readOnly
                          value={link}
                          onFocus={e => e.currentTarget.select()}
                          className="glass-field w-full h-9 rounded-full px-3.5 text-xs text-text-secondary"
                        />
                        <div className="flex items-center gap-2">
                          <button onClick={() => { void copyLink() }} className={PILL}>
                            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy link'}
                          </button>
                          <button onClick={() => { void resetLink() }} disabled={busy === 'reset'} className={PILL} title="Make a new link. The old one stops working; people who joined stay.">
                            {busy === 'reset' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Reset link
                          </button>
                        </div>
                      </div>
                    )}
                  </SettingsGroup>
                )}

                <SettingsGroup title="People">
                  <div className="flex items-center gap-3 py-2.5 border-b border-[var(--border)] last:border-b-0">
                    <PersonAvatar person={data.owner} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="text-text-primary text-sm truncate">{data.owner.display_name}{data.owner.id === account?.id ? ' (you)' : ''}</p>
                      <p className="text-text-muted text-[11px] flex items-center gap-1"><Crown size={10} /> Owner</p>
                    </div>
                  </div>
                  {data.collaborators.map(person => {
                    const me = person.id === account?.id
                    return (
                      <div key={person.id} className="flex items-center gap-3 py-2.5 border-b border-[var(--border)] last:border-b-0">
                        <PersonAvatar person={person} size={34} />
                        <div className="min-w-0 flex-1">
                          <p className="text-text-primary text-sm truncate">{person.display_name}{me ? ' (you)' : ''}</p>
                          <p className="text-text-muted text-[11px]">{joinedLabel(person.added_at)}</p>
                        </div>
                        {isOwner && (
                          <button
                            onClick={() => { void remove(person) }}
                            disabled={busy === `remove:${person.id}`}
                            title={`Remove ${person.display_name}`}
                            className="w-8 h-8 flex items-center justify-center rounded-full text-text-muted hover:text-red-400 hover:bg-red-500/10 disabled:opacity-50 transition-colors shrink-0"
                          >
                            {busy === `remove:${person.id}` ? <Loader2 size={14} className="animate-spin" /> : <UserMinus size={14} />}
                          </button>
                        )}
                      </div>
                    )
                  })}
                  {data.collaborators.length === 0 && (
                    <p className="text-text-muted text-xs py-3">
                      {isOwner ? 'No collaborators yet. Turn on the invite link and send it to someone.' : 'No other collaborators.'}
                    </p>
                  )}
                </SettingsGroup>

                {!isOwner && (
                  <div className="flex justify-end">
                    <button onClick={() => { void leave() }} disabled={busy === 'leave'} className={PILL_DANGER}>
                      {busy === 'leave' ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />} Leave playlist
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}

/** Opening an invite link: preview the playlist, then join it. With no token,
 *  it asks for the link first (the desktop app can't open links itself). */
export function PlaylistJoinModal({ initialToken = '', onClose, onJoined }: {
  initialToken?: string
  onClose: () => void
  onJoined: (playlistId: number) => void
}): JSX.Element {
  const { account, setShowUserAuth, refreshPlaylists } = useStorePick('account', 'setShowUserAuth', 'refreshPlaylists')
  const [token, setToken] = useState(initialToken)
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState<PlaylistInvitePreview | null>(null)
  const [error, setError] = useState('')
  const [joining, setJoining] = useState(false)

  useEffect(() => {
    if (!token || !account) return
    let alive = true
    setPreview(null)
    setError('')
    userApi.getPlaylistInvite(token)
      .then(p => { if (alive) setPreview(p) })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'This invite link is no longer valid.') })
    return () => { alive = false }
  }, [token, account])

  const submitLink = (e: FormEvent): void => {
    e.preventDefault()
    const t = userApi.playlistInviteTokenFrom(draft)
    if (!t) { setError("That doesn't look like a playlist invite link."); return }
    setError('')
    setToken(t)
  }

  const join = async (): Promise<void> => {
    if (!preview) return
    if (preview.is_member) { onJoined(preview.id); onClose(); return }
    setJoining(true)
    try {
      const detail = await userApi.joinPlaylist(token)
      await refreshPlaylists()
      showAppToast(`You joined “${detail.name}”`, { tone: 'info' })
      onJoined(detail.id)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't join the playlist")
      setJoining(false)
    }
  }

  const cover = preview ? (buildImageUrl(preview.cover_image) ?? buildImageUrl(preview.cover_image_url) ?? null) : null

  return (
    <ModalOverlay
      onClose={onClose}
      standalone
      zIndexClassName="z-[170]"
      panelClassName="bg-surface border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-sm"
      minWidth={320}
      minHeight={260}
    >
      {() => (
        <div className="flex flex-col p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-text-primary text-base font-semibold flex items-center gap-2"><UserPlus size={16} /> Join a playlist</h2>
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors"><X size={18} /></button>
          </div>

          {!account ? (
            <div className="flex flex-col items-center text-center gap-3 py-4">
              <p className="text-text-secondary text-sm">Sign in to join someone's playlist and add songs to it.</p>
              <button onClick={() => setShowUserAuth(true)} className="h-9 px-4 rounded-full bg-accent text-black text-sm font-semibold hover:brightness-105">Sign in</button>
            </div>
          ) : !token ? (
            <form onSubmit={submitLink} className="flex flex-col gap-3">
              <p className="text-text-muted text-xs">Paste the invite link the playlist's owner sent you.</p>
              <input
                autoFocus
                value={draft}
                onChange={e => setDraft(e.target.value)}
                placeholder="https://player.juicewrldapi.com/playlists/join/…"
                className="glass-field w-full h-10 rounded-full px-4 text-sm text-text-primary placeholder:text-text-muted"
              />
              {error && <p className="text-red-400 text-xs">{error}</p>}
              <button type="submit" disabled={!draft.trim()} className="self-end h-9 px-4 rounded-full bg-accent text-black text-sm font-semibold hover:brightness-105 disabled:opacity-50">Continue</button>
            </form>
          ) : error ? (
            <div className="flex flex-col items-center text-center gap-3 py-4">
              <p className="text-red-400 text-sm">{error}</p>
              {!initialToken && <button onClick={() => { setToken(''); setError('') }} className={PILL}>Try another link</button>}
            </div>
          ) : !preview ? (
            <div className="flex justify-center py-10"><Loader2 size={20} className="animate-spin text-text-muted" /></div>
          ) : (
            <div className="flex flex-col items-center text-center">
              <div className="w-32 h-32 rounded-xl overflow-hidden bg-[var(--fill)] flex items-center justify-center mb-3 shadow-lg">
                {cover ? <img src={cover} alt="" className="w-full h-full object-cover" /> : <Music2 size={36} className="text-text-muted opacity-40" />}
              </div>
              <p className="text-text-primary text-lg font-bold truncate max-w-full">{preview.name}</p>
              <p className="text-text-muted text-xs mt-1 flex items-center gap-1.5">
                <PersonAvatar person={preview.owner} size={16} />
                {preview.owner.display_name} · {preview.track_count} {preview.track_count === 1 ? 'track' : 'tracks'}
                {preview.collaborator_count > 0 && <> · {preview.collaborator_count} {preview.collaborator_count === 1 ? 'collaborator' : 'collaborators'}</>}
              </p>
              <p className="text-text-secondary text-xs mt-3">
                {preview.is_owner ? 'This is your playlist.'
                  : preview.is_member ? "You're already a collaborator."
                  : `${preview.owner.display_name} invited you to add, remove and reorder songs.`}
              </p>
              <button
                onClick={() => { void join() }}
                disabled={joining}
                className="mt-4 h-10 px-5 rounded-full bg-accent text-black text-sm font-semibold hover:brightness-105 disabled:opacity-60 flex items-center gap-2"
              >
                {joining && <Loader2 size={14} className="animate-spin" />}
                {preview.is_member ? 'Open playlist' : 'Join playlist'}
              </button>
            </div>
          )}
        </div>
      )}
    </ModalOverlay>
  )
}
