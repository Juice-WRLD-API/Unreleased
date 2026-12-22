import { useStore } from '../../store/useStore'
import { triggerDownload } from '../apiFilesShared'
import {
  COVER_SORTS, coverArtistLabel, coverFileName, coverFullUrl, coverPrefValue, coverSizeText, forgetSongCovers,
  getCover, getCoverArtists, getCovers, getCoverSuggestions, getSongCovers, reviewCoverSuggestion, suggestCoverSong,
  updateCover, withdrawCoverSuggestion,
  type CoverSort, type CoverSuggestion, type CoverSuggestionStatus, type GalleryCover,
} from '../coverGalleryApi'
import { openCover, publishCoverChange } from '../coverViewer'
import { canPropose, isChannelManager } from '../userApi'
import { completeSongs, songFromArg } from './player'
import { asJson, fail, idArg, parseArgs, type TermCommand, type TermCtx } from './types'

// The cover gallery from the terminal: the same API as the Covers page and a
// song's Covers strip (lib/coverGalleryApi.ts). `covers <song>` (coverArt.ts)
// is the older file search behind the Personalize panel; this is the index.

const USAGE = [
  'cover list [--song <song>] [--artist <name>] [--q <text>] [--sort az|new|artist] [--unmatched] [--page N] [--json]',
  'cover artists [--json]                         every artist with their cover count',
  'cover song <song> [--json]                     a song\'s covers (same as cover list --song)',
  'cover <id> [--json]                            one cover',
  'cover view <id>                                open it in the viewer',
  'cover download <id>                            save the full-size file',
  'cover use <id> [<song>]                        make it the song\'s personal cover (its own song by default)',
  'cover link <id> <song|id:N|none> [--note <text>]   fix its song (none unlinks)',
  '    trusted accounts save at once; anyone else signed in sends the fix for review',
  'cover suggestions [--status pending|approved|rejected] [--json]   fixes you sent',
  'cover withdraw <suggestion id>                 take back a pending fix',
  'cover queue-fixes [--status ...] [--json]      trusted: everyone\'s fixes waiting for review',
  'cover review <suggestion id> approve|reject [<note>]   trusted: review a fix',
].join('\n  ')

const SUBS = ['list', 'artists', 'song', 'view', 'download', 'use', 'link', 'suggestions', 'withdraw', 'queue-fixes', 'review']
const STATUSES: CoverSuggestionStatus[] = ['pending', 'approved', 'rejected']

function line(ctx: TermCtx, c: GalleryCover): void {
  const song = c.song ? `${c.song.name} (#${c.song.id})` : 'no song'
  ctx.print(`#${String(c.id).padEnd(6)} ${coverFileName(c)}  →  ${song}`, 'plain')
  const bits = [`by ${coverArtistLabel(c.artist)}`, c.variant, coverSizeText(c), c.channel ? `channel ${c.channel}` : ''].filter(Boolean)
  ctx.print(`         ${bits.join(' · ')}`, 'dim')
}

function fixesDirectly(): boolean {
  const { account, channels } = useStore.getState()
  if (!account) fail('sign in first (login)')
  if (!canPropose(account)) fail(account?.proposals_blocked_reason ? `you can't propose edits: ${account.proposals_blocked_reason}` : 'your account can\'t propose edits')
  return isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)
}

function needTrusted(): void {
  const { account, channels } = useStore.getState()
  if (!account) fail('sign in first (login)')
  if (!isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)) fail('reviewing cover fixes is for trusted accounts')
}

function songText(f: CoverSuggestion['proposed_data']): string {
  if (f.song == null) return 'no song'
  return f.song_name ? `${f.song_name} (#${f.song})` : `#${f.song}`
}

function statusArg(word: string | undefined): CoverSuggestionStatus | '' {
  if (!word) return ''
  const s = word.toLowerCase() as CoverSuggestionStatus
  return STATUSES.includes(s) ? s : fail(`--status is one of: ${STATUSES.join(', ')}`)
}

async function listPage(ctx: TermCtx, tail: string, forceSong?: string): Promise<void> {
  const { rest, bool, value } = parseArgs(tail, ['song', 'artist', 'q', 'sort', 'page'])
  const songArg = forceSong ?? value.get('song')
  if (songArg) {
    const song = await songFromArg(songArg)
    const data = await getSongCovers(song.id)
    if (asJson(ctx, bool.has('json'), data)) return
    ctx.print(`${song.name} · ${data.count} cover${data.count === 1 ? '' : 's'}`, 'plain')
    if (!data.results.length) { ctx.print('none linked - link one: cover link <id> <song>', 'dim'); return }
    for (const c of data.results) line(ctx, c)
    ctx.print('use one: cover use <id> · look at it: cover view <id>', 'dim')
    return
  }
  const page = value.has('page') ? idArg(value.get('page'), 'cover list --page N') : 1
  const sort = (value.get('sort') ?? 'az').toLowerCase() as CoverSort
  if (!COVER_SORTS.includes(sort)) fail(`--sort is one of: ${COVER_SORTS.join(', ')}`)
  const data = await getCovers({
    artist: value.get('artist'),
    q: value.get('q') ?? (rest.join(' ').trim() || undefined),
    sort,
    matched: bool.has('unmatched') ? false : undefined,
    page,
    signal: ctx.signal,
  })
  if (asJson(ctx, bool.has('json'), data)) return
  const pages = Math.max(1, Math.ceil(data.count / 60))
  ctx.print(`${data.count.toLocaleString()} cover${data.count === 1 ? '' : 's'} · page ${page} of ${pages}`, 'plain')
  for (const c of data.results) line(ctx, c)
  if (data.next) ctx.print(`more: add --page ${page + 1}`, 'dim')
}

export const COVER_GALLERY_COMMANDS: TermCommand[] = [
  {
    name: 'cover', aliases: ['gallery'], group: 'Content',
    usage: 'cover list|artists|song <song> · cover <id> · view|download|use|link <id> · suggestions · withdraw <sid> · queue-fixes · review <sid> approve|reject',
    description: `The cover gallery: every image under Cover Arts/ in Files, matched to songs. Browse it, download a cover, use one as a song's cover, or fix its song (trusted accounts save at once, anyone else sends the fix for review). The Covers page is "open covers".\n  ${USAGE}`,
    covers: [
      'coverGalleryApi.getCovers', 'coverGalleryApi.getCoverArtists', 'coverGalleryApi.getSongCovers', 'coverGalleryApi.getCover',
      'coverGalleryApi.updateCover', 'coverGalleryApi.suggestCoverSong', 'coverGalleryApi.getCoverSuggestions',
      'coverGalleryApi.withdrawCoverSuggestion', 'coverGalleryApi.reviewCoverSuggestion',
    ],
    complete: (before, partial) => (before.length === 0
      ? SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      : before[0] === 'review' && before.length === 2 ? ['approve', 'reject'].filter((a) => a.startsWith(partial.toLowerCase()))
        : before[0] === 'song' ? completeSongs(before.slice(1), partial)
          : (before[0] === 'link' || before[0] === 'use') && before.length >= 2 ? completeSongs(before.slice(2), partial) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const first = (m?.[1] ?? '').toLowerCase()
      if (!first) { await listPage(ctx, ''); return }
      const sub = SUBS.includes(first) ? first : 'show'
      const tail = sub === 'show' ? args : (m?.[2] ?? '')

      if (sub === 'list') { await listPage(ctx, tail); return }

      if (sub === 'song') {
        const { rest } = parseArgs(tail)
        if (!rest.length) fail('usage: cover song <song>')
        await listPage(ctx, tail.replace(rest.join(' '), ''), rest.join(' '))
        return
      }

      if (sub === 'artists') {
        const { bool } = parseArgs(tail)
        const data = await getCoverArtists(ctx.signal)
        if (asJson(ctx, bool.has('json'), data)) return
        ctx.print(`${data.total.toLocaleString()} covers · ${data.artists.length} artists · ${data.unmatched.toLocaleString()} with no song`, 'plain')
        for (const a of data.artists) ctx.print(`  ${String(a.count).padStart(5)}  ${coverArtistLabel(a.artist)}`, 'plain')
        ctx.print('one artist: cover list --artist <name>', 'dim')
        return
      }

      if (sub === 'suggestions' || sub === 'queue-fixes') {
        const queue = sub === 'queue-fixes'
        if (queue) needTrusted()
        else if (!useStore.getState().account) fail('sign in first (login)')
        const { bool, value } = parseArgs(tail, ['status'])
        const page = await getCoverSuggestions({ queue, status: statusArg(value.get('status')), limit: 200 }, ctx.signal)
        if (asJson(ctx, bool.has('json'), page)) return
        ctx.print(`${page.count} ${queue ? 'fix' : 'suggestion'}${page.count === 1 ? '' : queue ? 'es' : 's'}`, 'plain')
        for (const p of page.results) {
          ctx.print(`#${String(p.id).padEnd(6)} ${p.status.padEnd(8)} cover #${p.cover.id} ${coverFileName(p.cover)}${queue ? ` by ${p.username ?? 'someone'}` : ''}`, 'plain')
          ctx.print(`         ${songText(p.original_snapshot)}  →  ${songText(p.proposed_data)}`, 'dim')
          if (p.notes) ctx.print(`         note: ${p.notes}`, 'dim')
          if (p.review_notes) ctx.print(`         review: ${p.review_notes}${p.reviewer_username ? ` (${p.reviewer_username})` : ''}`, 'dim')
        }
        if (queue && page.results.some((p) => p.status === 'pending')) ctx.print('review one: cover review <id> approve|reject [note]', 'dim')
        return
      }

      if (sub === 'withdraw') {
        const { rest } = parseArgs(tail)
        const sid = idArg(rest[0], 'cover withdraw <suggestion id>')
        await withdrawCoverSuggestion(sid)
        ctx.print(`suggestion #${sid} withdrawn`, 'ok')
        return
      }

      if (sub === 'review') {
        needTrusted()
        const { rest } = parseArgs(tail)
        const sid = idArg(rest[0], 'cover review <suggestion id> approve|reject [note]')
        const action = (rest[1] ?? '').toLowerCase()
        if (action !== 'approve' && action !== 'reject') fail('usage: cover review <suggestion id> approve|reject [note]')
        const done = await reviewCoverSuggestion(sid, action as 'approve' | 'reject', rest.slice(2).join(' '))
        if (action === 'approve') publishCoverChange(done.cover)
        ctx.print(`#${sid} ${done.status}`, 'ok')
        return
      }

      const { rest, bool, value } = parseArgs(tail, ['note'])
      const id = idArg(rest[0], `cover ${sub === 'show' ? '' : `${sub} `}<id>`)
      const c = await getCover(id, ctx.signal)

      if (sub === 'show') {
        if (asJson(ctx, bool.has('json'), c)) return
        line(ctx, c)
        ctx.print(`         ${c.path}`, 'dim')
        ctx.print(`         match: ${c.match_confidence || 'none'}${c.edited ? ' (fixed by hand)' : ''}`, 'dim')
        return
      }

      if (sub === 'view') {
        openCover([c], 0)
        ctx.print(`showing ${coverFileName(c)}`, 'ok')
        return
      }

      if (sub === 'download') {
        await triggerDownload(coverFullUrl(c), coverFileName(c))
        ctx.print(`downloading ${coverFileName(c)}${c.size ? ` (${coverSizeText(c)})` : ''}`, 'ok')
        return
      }

      if (sub === 'use') {
        const target = rest.slice(1).join(' ').trim()
        const song = target ? await songFromArg(target) : null
        const songId = song?.id ?? c.song?.id ?? fail('this cover has no song - name one: cover use <id> <song>')
        useStore.getState().setSongCover(songId, coverPrefValue(c))
        ctx.print(`${song?.name ?? c.song?.name} now uses ${coverFileName(c)} by ${coverArtistLabel(c.artist)}`, 'ok')
        return
      }

      if (sub === 'link') {
        const target = rest.slice(1).join(' ').trim()
        if (!target) fail('usage: cover link <id> <song|id:N|none>')
        let songId: number | null
        if (/^(none|unlink|-)$/i.test(target)) songId = null
        else if (/^id:\d+$/i.test(target)) songId = Number(target.slice(3))
        else songId = (await songFromArg(target)).id
        if (fixesDirectly()) {
          const saved = await updateCover(id, songId)
          publishCoverChange(saved)
          forgetSongCovers()
          ctx.print(saved.song ? `#${saved.id} linked to ${saved.song.name} (#${saved.song.id})` : `#${saved.id} unlinked`, 'ok')
          return
        }
        const sent = await suggestCoverSong(id, songId, value.get('note') ?? '')
        if (sent.status === 'approved') { publishCoverChange(sent.cover); ctx.print(`#${id} saved`, 'ok'); return }
        ctx.print(`sent for review as suggestion #${sent.id}; a trusted member will look at it (cover suggestions)`, 'ok')
      }
    },
  },
]
