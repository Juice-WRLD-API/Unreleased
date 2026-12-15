import { useStore } from '../../store/useStore'
import { getSongById } from '../juicewrldApi'
import {
  forgetSongSnippets, formatSnippetDate, formatSnippetDuration, getSnippet, getSnippetFolders, getSnippets,
  getSnippetSuggestions, getSongSnippets, reviewSnippetSuggestion, SNIPPET_KIND_LABELS, SNIPPET_KINDS, SNIPPET_SORTS,
  snippetFolderLabel, snippetLabel, snippetToTrack, suggestSnippetFix, updateSnippet, withdrawSnippetSuggestion,
  type Snippet, type SnippetFix, type SnippetKind, type SnippetSort, type SnippetSuggestion, type SnippetSuggestionStatus,
} from '../snippetsApi'
import { openSnippet, publishSnippetChange } from '../snippetViewer'
import { canPropose, isChannelManager, trackIdToSongId } from '../userApi'
import { completeSongs, songFromArg } from './player'
import { asJson, fail, idArg, parseArgs, type TermCommand, type TermCtx } from './types'

// Snippets and footage from the terminal: the same API as the Snippets and
// Footage pages and the song sections (lib/snippetsApi.ts).

const LIST_USAGE = [
  'snippets [<song>] [--json]                     a song\'s snippets (the playing song with --playing)',
  'snippets --era <folder> --kind <kind> --sort new|views|old|title --q <text> --page N',
  'snippets --footage [...]                       footage instead of snippets (--all for both)',
  'snippets --unmatched                           snippets the index couldn\'t match to a song',
  'snippets folders [--footage]                   folder and kind counts',
].join('\n  ')

const SNIPPET_USAGE = [
  'snippet <id> [--json]                          one snippet',
  'snippet watch <id>                             open it in the viewer',
  'snippet play <id> · snippet queue <id> · snippet next <id>   its sound in the player',
  'snippet link <id> <song|id:N|none> [--note <text>]   link it to a song (none unlinks)',
  'snippet kind <id> <kind> [--note <text>]       ' + SNIPPET_KINDS.join(', '),
  '    trusted accounts save at once; anyone else signed in sends the fix for review',
  'snippet suggestions [--status pending|approved|rejected] [--json]   fixes you sent',
  'snippet withdraw <suggestion id>               take back a pending fix',
  'snippet queue-fixes [--status ...] [--json]    trusted: everyone\'s fixes waiting for review',
  'snippet review <suggestion id> approve|reject [<note>]   trusted: review a fix',
  'snippet unmatched [--page N]                   same as snippets --unmatched',
].join('\n  ')

const SNIPPET_SUBS = ['watch', 'play', 'queue', 'next', 'link', 'kind', 'unmatched', 'suggestions', 'withdraw', 'queue-fixes', 'review']
const SUGGESTION_STATUSES: SnippetSuggestionStatus[] = ['pending', 'approved', 'rejected']

function line(ctx: TermCtx, s: Snippet): void {
  const bits = [
    SNIPPET_KIND_LABELS[s.kind],
    formatSnippetDuration(s.duration_s),
    formatSnippetDate(s.created_at),
    s.view_count ? `${s.view_count.toLocaleString()} views` : '',
  ].filter(Boolean)
  const song = s.song ? `${s.song.name} (#${s.song.id})` : s.source === 'snippets' ? `no song · folder "${s.folder_title}"` : ''
  ctx.print(`#${String(s.id).padEnd(6)} ${snippetLabel(s)}${song ? `  →  ${song}` : ''}`, 'plain')
  ctx.print(`         ${bits.join(' · ')}${s.era_folder ? ` · ${snippetFolderLabel(s.era_folder)}` : ''}`, 'dim')
}

function kindArg(word: string | undefined): SnippetKind {
  const k = (word ?? '').toLowerCase().replace(/[\s-]+/g, '_') as SnippetKind
  return SNIPPET_KINDS.includes(k) ? k : fail(`kind is one of: ${SNIPPET_KINDS.join(', ')}`)
}

/** Trusted (a manager of the primary channel, or administrator) saves a fix
 *  at once, as the server's PATCH asks; anyone else signed in suggests it. */
function fixesDirectly(): boolean {
  const { account, channels } = useStore.getState()
  if (!account) fail('sign in first (login)')
  if (!canPropose(account)) fail(account?.proposals_blocked_reason ? `you can't propose edits: ${account.proposals_blocked_reason}` : 'your account can\'t propose edits')
  return isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)
}

function needTrusted(): void {
  const { account, channels } = useStore.getState()
  if (!account) fail('sign in first (login)')
  if (!isChannelManager(account, channels.find((c) => c.is_primary)?.slug, true)) fail('reviewing snippet fixes is for trusted accounts')
}

async function saveFix(ctx: TermCtx, id: number, change: SnippetFix, note: string): Promise<Snippet | null> {
  if (fixesDirectly()) {
    const saved = await updateSnippet(id, change)
    publishSnippetChange(saved)
    forgetSongSnippets()
    return saved
  }
  const sent = await suggestSnippetFix(id, change, note)
  if (sent.status === 'approved') { publishSnippetChange(sent.snippet); return sent.snippet }
  ctx.print(`sent for review as suggestion #${sent.id}; a trusted member will look at it (snippet suggestions)`, 'ok')
  return null
}

function fixText(f: SnippetSuggestion['proposed_data']): string {
  const bits: string[] = []
  if ('song' in f) bits.push(f.song == null ? 'no song' : `song ${f.song_name ?? ''} (#${f.song})`.replace('song  (', 'song ('))
  if (f.kind) bits.push(`kind ${SNIPPET_KIND_LABELS[f.kind]}`)
  return bits.join(', ')
}

function suggestionLine(ctx: TermCtx, p: SnippetSuggestion, queue: boolean): void {
  const who = queue ? ` by ${p.username ?? 'someone'}` : ''
  ctx.print(`#${String(p.id).padEnd(6)} ${p.status.padEnd(8)} snippet #${p.snippet.id} ${snippetLabel(p.snippet)}${who}`, 'plain')
  ctx.print(`         ${fixText(p.original_snapshot) || '—'}  →  ${fixText(p.proposed_data)}`, 'dim')
  if (p.notes) ctx.print(`         note: ${p.notes}`, 'dim')
  if (p.review_notes) ctx.print(`         review: ${p.review_notes}${p.reviewer_username ? ` (${p.reviewer_username})` : ''}`, 'dim')
}

function statusArg(word: string | undefined): SnippetSuggestionStatus | '' {
  if (!word) return ''
  const s = word.toLowerCase() as SnippetSuggestionStatus
  return SUGGESTION_STATUSES.includes(s) ? s : fail(`--status is one of: ${SUGGESTION_STATUSES.join(', ')}`)
}

async function listPage(ctx: TermCtx, tail: string, forceUnmatched = false): Promise<void> {
  const { rest, bool, value } = parseArgs(tail, ['era', 'kind', 'sort', 'q', 'page'])
  const page = value.has('page') ? idArg(value.get('page'), 'snippets --page N') : 1
  const sort = (value.get('sort') ?? 'new').toLowerCase() as SnippetSort
  if (!SNIPPET_SORTS.includes(sort)) fail(`--sort is one of: ${SNIPPET_SORTS.join(', ')}`)
  const songArg = rest.join(' ').trim()

  if ((songArg || bool.has('playing')) && !forceUnmatched && !bool.has('unmatched')) {
    let songId: number
    let name: string
    if (bool.has('playing') && !songArg) {
      const track = useStore.getState().currentTrack
      const id = track ? trackIdToSongId(track.id) : null
      if (id == null) fail(track ? `${track.title} isn't a catalogue song` : 'nothing is playing - name a song')
      songId = id as number
      name = (await getSongById(songId)).name
    } else {
      const song = await songFromArg(songArg)
      songId = song.id
      name = song.name
    }
    const list = await getSongSnippets(songId)
    if (asJson(ctx, bool.has('json'), list)) return
    ctx.print(`${name} · ${list.length} snippet${list.length === 1 ? '' : 's'}`, 'plain')
    if (!list.length) { ctx.print('none linked - link or suggest one: snippet link <id> <song>', 'dim'); return }
    for (const s of list) line(ctx, s)
    ctx.print('watch one: snippet watch <id>', 'dim')
    return
  }

  const data = await getSnippets({
    source: bool.has('all') ? 'all' : bool.has('footage') ? 'footage' : 'snippets',
    era: value.get('era'),
    kind: value.has('kind') ? kindArg(value.get('kind')) : undefined,
    q: value.get('q'),
    sort,
    matched: forceUnmatched || bool.has('unmatched') ? false : undefined,
    page,
    signal: ctx.signal,
  })
  if (asJson(ctx, bool.has('json'), data)) return
  const pages = Math.max(1, Math.ceil(data.count / 48))
  ctx.print(`${data.count.toLocaleString()} video${data.count === 1 ? '' : 's'} · page ${page} of ${pages}`, 'plain')
  for (const s of data.results) line(ctx, s)
  if (data.next) ctx.print(`more: add --page ${page + 1}`, 'dim')
}

export const SNIPPET_COMMANDS: TermCommand[] = [
  {
    name: 'snippets', group: 'Content',
    usage: 'snippets [<song>] [--playing] [--era <folder>] [--kind <kind>] [--sort new|views|old|title] [--q <text>] [--footage|--all] [--unmatched] [--page N] [--json] · snippets folders [--footage]',
    description: `Snippets and footage: the videos under Snippets/ and Footage/ in Files, matched to songs. A song's snippets, or a page of all of them.\n  ${LIST_USAGE}`,
    covers: ['snippetsApi.getSnippets', 'snippetsApi.getSongSnippets', 'snippetsApi.getSnippetFolders'],
    complete: (before, partial) => (before.length === 0
      ? ['folders', '--footage', '--unmatched', '--playing'].filter((s) => s.startsWith(partial.toLowerCase()))
      : completeSongs(before, partial)),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      if (m?.[1]?.toLowerCase() === 'folders') {
        const { bool } = parseArgs(m[2] ?? '')
        const data = await getSnippetFolders(bool.has('footage') ? 'footage' : 'snippets', ctx.signal)
        if (asJson(ctx, bool.has('json'), data)) return
        ctx.print(`${data.total.toLocaleString()} videos · ${data.unmatched.toLocaleString()} with no song`, 'plain')
        for (const f of data.folders) ctx.print(`  ${String(f.count).padStart(5)}  ${f.folder || '(loose files)'}`, 'plain')
        ctx.print(`  kinds: ${data.kinds.map((k) => `${SNIPPET_KIND_LABELS[k.kind] ?? k.kind} ${k.count}`).join(' · ')}`, 'dim')
        return
      }
      await listPage(ctx, args)
    },
  },
  {
    name: 'snippet', group: 'Content',
    usage: 'snippet <id> · watch|play|queue|next <id> · link <id> <song|id:N|none> · kind <id> <kind> · suggestions · withdraw <sid> · queue-fixes · review <sid> approve|reject · unmatched',
    description: `One snippet: details, watch it, play its sound, or fix its song or kind (trusted accounts save at once, anyone else sends the fix for review).\n  ${SNIPPET_USAGE}`,
    covers: [
      'snippetsApi.getSnippet', 'snippetsApi.updateSnippet', 'snippetsApi.countSnippetView', 'snippetsApi.getSnippets',
      'snippetsApi.suggestSnippetFix', 'snippetsApi.getSnippetSuggestions', 'snippetsApi.withdrawSnippetSuggestion',
      'snippetsApi.reviewSnippetSuggestion',
    ],
    complete: (before, partial) => (before.length === 0
      ? SNIPPET_SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      : before[0] === 'kind' && before.length === 2 ? SNIPPET_KINDS.filter((k) => k.startsWith(partial.toLowerCase()))
        : before[0] === 'review' && before.length === 2 ? ['approve', 'reject'].filter((a) => a.startsWith(partial.toLowerCase()))
          : before[0] === 'link' && before.length >= 2 ? completeSongs(before.slice(2), partial) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const first = (m?.[1] ?? '').toLowerCase()
      const sub = SNIPPET_SUBS.includes(first) ? first : 'show'
      const tail = sub === 'show' ? args : (m?.[2] ?? '')

      if (sub === 'unmatched') { await listPage(ctx, tail, true); return }

      if (sub === 'suggestions' || sub === 'queue-fixes') {
        const queue = sub === 'queue-fixes'
        if (queue) needTrusted()
        else if (!useStore.getState().account) fail('sign in first (login)')
        const { bool, value } = parseArgs(tail, ['status'])
        const page = await getSnippetSuggestions({ queue, status: statusArg(value.get('status')), limit: 200 }, ctx.signal)
        if (asJson(ctx, bool.has('json'), page)) return
        ctx.print(`${page.count} ${queue ? 'fix' : 'suggestion'}${page.count === 1 ? '' : queue ? 'es' : 's'}`, 'plain')
        for (const p of page.results) suggestionLine(ctx, p, queue)
        if (queue && page.results.some((p) => p.status === 'pending')) ctx.print('review one: snippet review <id> approve|reject [note]', 'dim')
        return
      }

      if (sub === 'withdraw') {
        const { rest } = parseArgs(tail)
        const sid = idArg(rest[0], 'snippet withdraw <suggestion id>')
        await withdrawSnippetSuggestion(sid)
        ctx.print(`suggestion #${sid} withdrawn`, 'ok')
        return
      }

      if (sub === 'review') {
        needTrusted()
        const { rest } = parseArgs(tail)
        const sid = idArg(rest[0], 'snippet review <suggestion id> approve|reject [note]')
        const action = (rest[1] ?? '').toLowerCase()
        if (action !== 'approve' && action !== 'reject') fail('usage: snippet review <suggestion id> approve|reject [note]')
        const done = await reviewSnippetSuggestion(sid, action as 'approve' | 'reject', rest.slice(2).join(' '))
        if (action === 'approve') publishSnippetChange(done.snippet)
        ctx.print(`#${sid} ${done.status}`, 'ok')
        return
      }

      const { rest, bool, value } = parseArgs(tail, ['note'])
      const note = value.get('note') ?? ''
      const id = idArg(rest[0], `snippet ${sub === 'show' ? '' : `${sub} `}<id>`)

      if (sub === 'show') {
        const s = await getSnippet(id, ctx.signal)
        if (asJson(ctx, bool.has('json'), s)) return
        line(ctx, s)
        ctx.print(`         ${s.path}`, 'dim')
        if (s.source === 'snippets') ctx.print(`         match: ${s.match_confidence || 'none'}${s.edited ? ' (fixed by hand)' : ''}`, 'dim')
        return
      }

      if (sub === 'watch') {
        const s = await getSnippet(id, ctx.signal)
        openSnippet([s], 0)
        ctx.print(`watching ${snippetLabel(s)}`, 'ok')
        return
      }

      if (sub === 'play' || sub === 'queue' || sub === 'next') {
        const s = await getSnippet(id, ctx.signal)
        const track = snippetToTrack(s)
        const st = useStore.getState()
        if (sub === 'play') st.playTrack(track, [track])
        else if (sub === 'next') st.playNext(track)
        else st.addToQueue(track)
        ctx.print(`${sub === 'play' ? 'playing' : sub === 'next' ? 'plays next' : 'queued'}: ${track.title}`, 'ok')
        return
      }

      if (sub === 'link') {
        const target = rest.slice(1).join(' ').trim()
        if (!target) fail('usage: snippet link <id> <song|id:N|none>')
        let songId: number | null
        if (/^(none|unlink|-)$/i.test(target)) songId = null
        else if (/^id:\d+$/i.test(target)) songId = Number(target.slice(3))
        else songId = (await songFromArg(target)).id
        const saved = await saveFix(ctx, id, { song: songId }, note)
        if (saved) ctx.print(saved.song ? `#${saved.id} linked to ${saved.song.name} (#${saved.song.id})` : `#${saved.id} unlinked`, 'ok')
        return
      }

      if (sub === 'kind') {
        const kind = kindArg(rest[1])
        const saved = await saveFix(ctx, id, { kind }, note)
        if (saved) ctx.print(`#${saved.id} is now ${SNIPPET_KIND_LABELS[saved.kind]}`, 'ok')
      }
    },
  },
]
