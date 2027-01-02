import { useStore } from '../../store/useStore'
import {
  getPlaylist, getPlaylistCover, getPublicPlaylist, getPublicPlaylistCover, removePlaylistCover, renamePlaylist, reorderPlaylistItems,
  updatePlaylist, uploadPlaylistCover, type PlaylistSummary,
  getPlaylistCollaborators, enablePlaylistInvite, disablePlaylistInvite, removePlaylistCollaborator, leavePlaylist,
  getPlaylistInvite, joinPlaylist, ownsPlaylist, playlistInviteUrl, playlistInviteTokenFrom, type PlaylistCollaborators,
} from '../userApi'
import { copyText } from '../clipboard'
import { pageRows } from './more'
import { pickLocalFile } from './pick'
import { confirmAction, fail, oneLine, takeYes, type TermCtx } from './types'

// The rest of what the Playlists page does to a playlist: rename, describe,
// visibility, reorder, covers, and looking at a public one by id. `playlist`
// (library.ts) hands anything it doesn't know to runPlaylistEdit.
export const PLAYLIST_EDIT_SUBS = ['rename', 'describe', 'public', 'private', 'move', 'cover', 'view', 'collab', 'invite', 'join', 'leave'] as const

/** The owner-only subcommands, refused up front on a playlist you collaborate on. */
const OWNER_SUBS = new Set(['rename', 'describe', 'public', 'private', 'cover', 'invite'])

type FromArg = (arg: string) => Promise<PlaylistSummary>

const refresh = (): Promise<void> => useStore.getState().refreshPlaylists()

function coverLine(c: { cover_image_url?: string | null; cover_image?: string | null; trackImages: string[] }): string {
  return c.cover_image_url || c.cover_image ? `cover  ${c.cover_image_url ?? '(uploaded image)'}` : `no cover - the grid uses the first ${c.trackImages.length} track images`
}

function collabLines(c: PlaylistCollaborators, myId: number | undefined): string {
  const you = (id: number): string => (id === myId ? ' (you)' : '')
  return [
    `owner         ${c.owner.display_name}${you(c.owner.id)}`,
    ...(c.collaborators.length
      ? c.collaborators.map((p, i) => `${i ? '              ' : 'collaborators '}${p.display_name}${you(p.id)}`)
      : ['collaborators none']),
    ...(c.is_owner ? [`invite link   ${c.invite_token ? playlistInviteUrl(c.invite_token) : 'off (playlist invite <name|N>)'}`] : []),
  ].join('\n')
}

export async function runPlaylistEdit(sub: string, rest: string, ctx: TermCtx, playlistFromArg: FromArg): Promise<void> {
  if (OWNER_SUBS.has(sub)) {
    const target = await playlistFromArg(rest.split(/\s+--\s+/)[0])
    if (!ownsPlaylist(target)) fail(`only ${target.owner?.display_name ?? 'the owner'} can do that to "${target.name}" (you're a collaborator)`)
  }
  switch (sub) {
    case 'collab': {
      // playlist collab <name|N> [-- remove <person>]
      const split = rest.split(/\s+--\s+/)
      const pl = await playlistFromArg(split[0])
      const myId = useStore.getState().account?.id
      const action = (split[1] ?? '').trim()
      if (!action) { ctx.print(`${pl.name}\n${collabLines(await getPlaylistCollaborators(pl.id), myId)}`); return }
      const remove = /^remove\s+(.+)$/i.exec(action) ?? fail('usage: playlist collab <name|N> [-- remove <person>]')
      const data = await getPlaylistCollaborators(pl.id)
      if (!data.is_owner) fail('only the owner can remove collaborators (to leave: playlist leave <name|N>)')
      const q = remove[1].trim().toLowerCase()
      const matches = data.collaborators.filter((p) => p.display_name.toLowerCase().includes(q))
      if (matches.length === 0) fail(`no collaborator matches "${remove[1].trim()}"`)
      if (matches.length > 1) fail(`"${remove[1].trim()}" matches ${matches.map((p) => p.display_name).join(', ')}`)
      await removePlaylistCollaborator(pl.id, matches[0].id)
      await refresh()
      ctx.print(`removed ${matches[0].display_name} from "${pl.name}"`, 'ok')
      return
    }
    case 'invite': {
      // playlist invite <name|N> [-- on | off | reset]
      const split = rest.split(/\s+--\s+/)
      const mode = (split[1] ?? 'on').trim().toLowerCase()
      const pl = await playlistFromArg(split[0])
      if (mode === 'off') {
        await disablePlaylistInvite(pl.id)
        await refresh()
        ctx.print(`invite link for "${pl.name}" is off. People who joined stay`, 'ok')
        return
      }
      if (mode !== 'on' && mode !== 'reset') fail('usage: playlist invite <name|N> [-- on | off | reset]')
      const data = await enablePlaylistInvite(pl.id, mode === 'reset')
      await refresh()
      const link = data.invite_token ? playlistInviteUrl(data.invite_token) : fail("the server didn't return a link")
      let copied = true
      try { await copyText(link) } catch { copied = false }
      ctx.print(`${mode === 'reset' ? 'new invite link (the old one stopped working)' : 'invite link'} for "${pl.name}"${copied ? ', copied' : ''}:\n${link}\nAnyone signed in who opens it can add, remove and reorder songs.`, 'ok')
      return
    }
    case 'join': {
      const token = playlistInviteTokenFrom(rest) || fail('usage: playlist join <invite link>')
      if (!useStore.getState().account) fail('sign in to join playlists')
      const preview = await getPlaylistInvite(token)
      if (preview.is_owner) { ctx.print(`"${preview.name}" is your own playlist`, 'dim'); return }
      if (preview.is_member) { ctx.print(`you're already a collaborator on "${preview.name}"`, 'dim'); return }
      const joined = await joinPlaylist(token)
      await refresh()
      ctx.print(`joined "${joined.name}" by ${preview.owner.display_name} (${preview.track_count} track${preview.track_count === 1 ? '' : 's'})`, 'ok')
      return
    }
    case 'leave': {
      const { text, yes } = takeYes(rest)
      const pl = await playlistFromArg(text)
      if (ownsPlaylist(pl)) fail(`"${pl.name}" is yours: delete it instead (playlist delete ${pl.name})`)
      const myId = useStore.getState().account?.id ?? fail('sign in first')
      if (!(await confirmAction(ctx, `Leave "${pl.name}"? You'll need a new invite to get back in.`, yes))) return
      await leavePlaylist(pl.id, myId)
      await refresh()
      ctx.print(`left "${pl.name}"`, 'ok')
      return
    }
    case 'view': {
      // Someone else's public playlist, by its id - no sign-in needed.
      const id = Number(rest.trim().replace(/^#/, ''))
      if (!Number.isInteger(id) || id < 1) fail('usage: playlist view <id>  (the id of a public playlist)')
      const pub = await getPublicPlaylist(id)
      const items = [...pub.items].sort((a, b) => a.position - b.position)
      ctx.print([
        `${pub.name}${pub.description ? ` - ${oneLine(pub.description)}` : ''}`,
        items.length ? pageRows(items.length, (n) => `${String(n + 1).padStart(3)}  ${items[n].song?.name ?? `${items[n].title || 'file'}  (file)`}`, 80) : '(empty)',
      ].join('\n'))
      return
    }
    case 'public': case 'private': {
      const pl = await playlistFromArg(rest)
      if (sub === 'public' && pl.can_be_public === false) fail(`"${pl.name}" holds your own or local files, so it can't be public (remove them first)`)
      await updatePlaylist(pl.id, { is_public: sub === 'public' })
      await refresh()
      ctx.print(`"${pl.name}" is now ${sub}`, 'ok')
      return
    }
    case 'rename': case 'describe': {
      const split = rest.split(/\s+--\s+/)
      const text = split.slice(1).join(' -- ').trim()
      if (split.length < 2 || !text) fail(`usage: playlist ${sub} <name|N> -- <${sub === 'rename' ? 'new name' : 'text'}>`)
      const pl = await playlistFromArg(split[0])
      if (sub === 'rename') await renamePlaylist(pl.id, text)
      else await updatePlaylist(pl.id, { description: text })
      await refresh()
      ctx.print(sub === 'rename' ? `renamed "${pl.name}" to "${text}"` : `description of "${pl.name}" saved`, 'ok')
      return
    }
    case 'move': {
      // playlist move <name|N> -- <from> <to>, positions as `playlist show` numbers
      // them. By entry id, so file entries move too.
      const split = rest.split(/\s+--\s+/)
      const pos = (split[1] ?? '').trim().split(/\s+/).map(Number)
      if (split.length < 2 || pos.length !== 2 || pos.some((n) => !Number.isInteger(n) || n < 1)) fail('usage: playlist move <name|N> -- <from> <to>')
      const pl = await playlistFromArg(split[0])
      const detail = await getPlaylist(pl.id)
      const ids = [...detail.items].sort((a, b) => a.position - b.position).map((i) => i.id)
      const [from, to] = pos
      if (from > ids.length || to > ids.length) fail(`${pl.name} has ${ids.length} entr${ids.length === 1 ? 'y' : 'ies'}`)
      const [moved] = ids.splice(from - 1, 1)
      ids.splice(to - 1, 0, moved)
      await reorderPlaylistItems(pl.id, ids)
      ctx.print(`moved #${from} to #${to} in "${pl.name}"`, 'ok')
      return
    }
    case 'cover': {
      // playlist cover <name|N | id:N> [-- show | set | rm]
      const split = rest.split(/\s+--\s+/)
      const mode = (split[1] ?? 'show').trim().toLowerCase()
      const pub = /^id:(\d+)$/i.exec(split[0].trim())
      if (pub) {
        if (mode !== 'show') fail('only your own playlists can have their cover changed')
        ctx.print(coverLine(await getPublicPlaylistCover(Number(pub[1]))))
        return
      }
      const pl = await playlistFromArg(split[0])
      if (mode === 'show') ctx.print(coverLine(await getPlaylistCover(pl.id)))
      else if (mode === 'rm' || mode === 'remove') {
        await removePlaylistCover(pl.id)
        await refresh()
        ctx.print(`removed the cover of "${pl.name}"`, 'ok')
      } else if (mode === 'set') {
        const file = await pickLocalFile('image/*')
        await uploadPlaylistCover(pl.id, file)
        await refresh()
        ctx.print(`cover of "${pl.name}" set from ${file.name}`, 'ok')
      } else fail('usage: playlist cover <name|N | id:N> [-- show | set | rm]')
      return
    }
    default:
      fail('usage: playlist <play|shuffle|show|open|create|delete|add|remove|rename|describe|public|private|move|cover|view|collab|invite|join|leave> ...')
  }
}
