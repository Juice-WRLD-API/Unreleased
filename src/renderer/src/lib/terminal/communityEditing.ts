import { useStore } from '../../store/useStore'
import {
  fieldLabel, getPublicProposalDetail, getPublicProposals, getSongHistory, getSongHistoryField, historyValueText,
  setProposalVote, type HistoryChange, type PendingChange, type SuggestionSort,
} from '../communityApi'
import { completeSongs, songFromArg } from './player'
import { asJson, fail, idArg, parseArgs, table, type TermCommand, type TermCtx } from './types'

// Community editing from the terminal (backend docs/45-community-editing.md):
// a song's change history, the edits waiting for review, and votes on them.
// `history` was already the terminal's command history (and a chat command),
// so a song's page history lives under `songhistory`. The missing-info board
// is `missing list`; contributors this week are `leaderboard --week`.

async function songIdFor(words: string[]): Promise<{ id: number; name: string }> {
  const arg = words.join(' ').trim()
  if (!arg) fail('name a song')
  const byId = /^id:(\d+)$/i.exec(arg)
  if (byId) return { id: Number(byId[1]), name: `song ${byId[1]}` }
  const found = await songFromArg(arg)
  return { id: found.id, name: found.name }
}

const oneLine = (s: string, max = 60): string => {
  const flat = s.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function changeLine(c: HistoryChange): string {
  if (c.long) return `  ${fieldLabel(c.field)}: changed (${c.before_length} → ${c.after_length} characters)`
  const before = historyValueText(c.before)
  const after = historyValueText(c.after)
  return `  ${fieldLabel(c.field)}: ${before ? oneLine(before, 40) : '(empty)'} → ${after ? oneLine(after, 40) : '(empty)'}`
}

function printPending(ctx: TermCtx, c: PendingChange, creating: boolean): void {
  const before = historyValueText(c.before)
  const after = historyValueText(c.after)
  const multiline = before.includes('\n') || after.includes('\n') || before.length + after.length > 120
  if (!multiline) {
    ctx.print(creating ? `  ${fieldLabel(c.field)}: ${after || '(empty)'}` : `  ${fieldLabel(c.field)}: ${before || '(empty)'} → ${after || '(empty)'}`, 'plain')
  } else {
    ctx.print(`  ${fieldLabel(c.field)}:`, 'plain')
    if (!creating) {
      ctx.print('  before:', 'dim')
      ctx.print(before || '(empty)', 'plain')
    }
    ctx.print(creating ? '  value:' : '  after:', 'dim')
    ctx.print(after || '(empty)', 'plain')
  }
  if ('now' in c) {
    const now = historyValueText(c.now)
    ctx.print(`  (the song has changed since this was sent${now.includes('\n') || now.length > 80 ? '' : `; it now says: ${now || '(empty)'}`})`, 'dim')
  }
}

const SUGGESTION_SUBS = ['show', 'vote', 'unvote']

export const COMMUNITY_EDITING_COMMANDS: TermCommand[] = [
  {
    name: 'songhistory', group: 'Editor',
    usage: 'songhistory <song|id:N> [--page N] [--change ID --field F] [--json]',
    description: [
      'Who changed a song and what: every approved edit, newest first, with before → after.',
      '  songhistory <song>                          the change list',
      '  songhistory <song> --change 8812 --field lyrics   the full text of a long field in one change',
    ].join('\n'),
    covers: ['communityApi.getSongHistory', 'communityApi.getSongHistoryField'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['page', 'change', 'field'])
      const song = await songIdFor(rest)
      if (value.has('change')) {
        const change = idArg(value.get('change'), 'songhistory <song> --change ID --field F')
        const field = value.get('field') ?? fail('--field is required with --change')
        const res = await getSongHistoryField(song.id, change, field, ctx.signal)
        if (asJson(ctx, bool.has('json'), res)) return
        ctx.print(`${song.name} · change #${change} · ${fieldLabel(field)}`, 'dim')
        ctx.print('before:', 'dim')
        ctx.print(historyValueText(res.before) || '(empty)', 'plain')
        ctx.print('after:', 'dim')
        ctx.print(historyValueText(res.after) || '(empty)', 'plain')
        return
      }
      const page = value.has('page') ? Number(value.get('page')) : 1
      if (!Number.isInteger(page) || page < 1) fail('--page needs a whole number')
      const data = await getSongHistory(song.id, page, ctx.signal)
      if (asJson(ctx, bool.has('json'), data)) return
      if (!data.results.length) { ctx.print(`${song.name} · no changes through the edit queue yet`, 'dim'); return }
      ctx.print(`${song.name} · ${data.count.toLocaleString()} ${data.count === 1 ? 'change' : 'changes'} · page ${page}`, 'dim')
      for (const e of data.results) {
        const when = new Date(e.at).toLocaleDateString()
        const tags = [e.status === 'reversed' ? 'undone' : '', e.revised ? 'adjusted in review' : ''].filter(Boolean).join(', ')
        ctx.print(`#${e.id}  ${when}  ${e.author?.name ?? 'someone'}  ${e.action}${tags ? ` (${tags})` : ''}`, 'plain')
        if (e.summary) ctx.print(`  “${oneLine(e.summary, 70)}”`, 'dim')
        for (const c of e.changes) ctx.print(changeLine(c), 'dim')
      }
      if (data.next) ctx.print(`more: songhistory id:${song.id} --page ${page + 1}`, 'dim')
    },
  },
  {
    name: 'suggestions', group: 'Editor',
    usage: 'suggestions [--sort votes|new] [--song S] [--page N] [--json]',
    description: 'Edits waiting for review, everyone’s, with votes. See one with suggestion show <id>, vote with suggestion vote <id>.',
    covers: ['communityApi.getPublicProposals'],
    run: async (args, ctx) => {
      const { bool, value } = parseArgs(args, ['sort', 'song', 'page'])
      const raw = value.get('sort') ?? 'votes'
      const sort: SuggestionSort = raw === 'votes' || raw === 'new' ? raw : fail('--sort is votes or new')
      const page = value.has('page') ? Number(value.get('page')) : 1
      if (!Number.isInteger(page) || page < 1) fail('--page needs a whole number')
      const song = value.has('song') ? (await songIdFor([value.get('song') ?? ''])).id : undefined
      const data = await getPublicProposals({ sort, song, page, signal: ctx.signal })
      if (asJson(ctx, bool.has('json'), data)) return
      if (!data.results.length) { ctx.print('nothing waiting for review', 'dim'); return }
      ctx.print(`${data.count.toLocaleString()} waiting · page ${page}`, 'dim')
      ctx.print(table([
        ['ID', 'Votes', 'Song', 'Fields', 'By'],
        ...data.results.map((p) => [
          String(p.id),
          `${p.vote_count}${p.voted ? ' ✓' : ''}`,
          oneLine(p.title || '(untitled)', 34),
          p.change_type === 'update' ? oneLine(p.changed_fields.map(fieldLabel).join(', '), 34) : p.change_type,
          p.mine ? 'you' : p.author?.name ?? '',
        ]),
      ]), 'plain')
      if (data.next) ctx.print(`more: suggestions --sort ${sort}${value.has('song') ? ` --song "${value.get('song')}"` : ''} --page ${page + 1}`, 'dim')
    },
  },
  {
    name: 'suggestion', group: 'Editor',
    usage: 'suggestion show|vote|unvote <id> [--json]',
    description: [
      'An edit waiting for review: see what it changes, then vote for it (or take your vote back). Not your own.',
      '  suggestion show 9001     every field it changes, before → after',
      '  suggestion vote 9001     back it',
    ].join('\n'),
    covers: ['communityApi.setProposalVote', 'communityApi.getPublicProposalDetail'],
    complete: (before, partial) => (before.length === 0 ? SUGGESTION_SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const sub = rest[0]?.toLowerCase()
      if (sub !== 'show' && sub !== 'vote' && sub !== 'unvote') fail('usage: suggestion show|vote|unvote <id>')
      if (!useStore.getState().account) fail('sign in first (login)')
      const id = idArg(rest[1], `suggestion ${sub} <id>`)
      if (sub === 'show') {
        const d = await getPublicProposalDetail(id, ctx.signal)
        if (asJson(ctx, bool.has('json'), d)) return
        const who = d.mine ? 'you' : d.author?.name ?? 'someone'
        ctx.print(`#${d.id}  ${d.title || '(untitled)'}  ${d.change_type}  by ${who}  ${d.vote_count} ${d.vote_count === 1 ? 'vote' : 'votes'}${d.voted ? ' (yours included)' : ''}`, 'plain')
        if (d.summary) ctx.print(`“${d.summary}”`, 'dim')
        if (d.change_type === 'delete') { ctx.print('  removes this song from the catalogue', 'plain'); return }
        if (!d.changes.length) { ctx.print('  nothing here differs from what the song says now', 'dim'); return }
        for (const c of d.changes) printPending(ctx, c, d.change_type === 'create')
        if (!d.mine) ctx.print(`vote: suggestion ${d.voted ? 'unvote' : 'vote'} ${d.id}`, 'dim')
        return
      }
      const res = await setProposalVote(id, sub === 'vote')
      if (asJson(ctx, bool.has('json'), res)) return
      ctx.print(`${res.voted ? 'voted for' : 'took your vote back from'} #${id} · ${res.vote_count} ${res.vote_count === 1 ? 'vote' : 'votes'}`, 'ok')
    },
  },
]
