import { relativeTime } from '../../components/adminShared'
import { formatLength, openCommunityEditMatch } from '../../components/communityEditShared'
import { useStore } from '../../store/useStore'
import {
  DuplicateFootageError, FOOTAGE_ACCEPT, FOOTAGE_KINDS, FOOTAGE_STATUSES,
  adminFootageCounts, adminListFootage, adminReverseFootage, adminReviewFootage,
  checkFootageFile, checkFootageHash, footageKindLabel, getMyFootage, listMyFootage, sha256OfVideo, submitFootage,
  withdrawFootage,
  type FootageKind, type FootageMatch, type FootageStatus, type FootageSubmission,
} from '../footageSubmissionsApi'
import { formatBytes } from '../format'
import { pickLocalFile } from './pick'
import { completeSongs, songFromArg } from './player'
import { asJson, confirmAction, fail, idArg, oneLine, parseArgs, table, type TermCommand, type TermCtx } from './types'

// Footage submissions: Home → Tools → Submit → Footage, My footage in Settings →
// Account, and Admin → New footage. Not the `footage` command, which is WRLD's
// background clips. submit hashes the video first, like the dialog, and
// footage the server already has is named (--open goes there). queue/counts/
// approve/reject/reverse are for trusted accounts and admins.
const SUBS = ['ls', 'show', 'submit', 'check', 'withdraw', 'open', 'queue', 'counts', 'approve', 'reject', 'reverse']
const USAGE = 'newfootage [ls [status]] · show <id> · submit [--title t] [--kind freestyle|instagram_live|studio|concert|interview|music_video|other] [--song s] [--from where] [--note n] [--open] · check [--open] · withdraw <id> · open <id> · queue [status] · counts · approve <id> [--title t] [note] · reject <id> [note] · reverse <id>   (--limit n --offset n)'

const signedIn = (): void => { if (!useStore.getState().account) fail('sign in first (login)') }

function statusArg(word: string | undefined, fallback: FootageStatus | undefined): FootageStatus | undefined {
  if (!word) return fallback
  if (word.toLowerCase() === 'all') return undefined
  return FOOTAGE_STATUSES.find((s) => s.startsWith(word.toLowerCase())) ?? fail(`status must be one of: ${FOOTAGE_STATUSES.join(', ')}, all`)
}

function kindArg(word: string | undefined): FootageKind {
  if (!word) return 'other'
  const w = word.toLowerCase().replace(/[- ]/g, '_')
  return FOOTAGE_KINDS.find((k) => k.id.startsWith(w))?.id ?? fail(`--kind must be one of: ${FOOTAGE_KINDS.map((k) => k.id).join(', ')}`)
}

function numberFlag(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : fail(`--${name} must be a whole number`)
}

const listRows = (list: FootageSubmission[], submitter: boolean): string => table(list.map((s) => [
  `#${s.id}`, s.status, s.title, footageKindLabel(s.kind), ...(submitter ? [s.submitter_username || 'deleted account'] : []),
  formatLength(s.duration), formatBytes(s.size), relativeTime(s.created_at),
]))

const detail = (s: FootageSubmission): string => [
  `#${s.id} · ${s.status} · ${s.title} (${footageKindLabel(s.kind)})`,
  `by ${s.submitter_username || 'deleted account'}, ${relativeTime(s.created_at)}${s.reviewer_username ? ` · reviewed by ${s.reviewer_username}${s.reviewed_at ? ` ${relativeTime(s.reviewed_at)}` : ''}` : ''}`,
  `${formatLength(s.duration)} · ${formatBytes(s.size)} · ${s.extension.toUpperCase()} · sha256 ${s.sha256.slice(0, 16)}…`,
  ...(s.song_name ? [`song: ${s.song_name}${s.song_public_id != null ? ` (#${s.song_public_id})` : ''}`] : []),
  ...(s.source ? [`from: ${oneLine(s.source, 300)}`] : []),
  ...(s.notes ? [`notes: ${oneLine(s.notes, 300)}`] : []),
  ...(s.review_notes ? [`review: ${oneLine(s.review_notes, 300)}`] : []),
  ...(s.comp_path ? [`in Files: ${s.comp_channel ?? '?'}:${s.comp_path}`] : []),
].join('\n')

function describeMatch(match: FootageMatch): string {
  if (match.target === 'file') return `already in Files: ${match.channel ? `${match.channel}:` : ''}${match.path} (${match.score}%)`
  return `already sent in${match.mine && match.submission != null ? ` by you as #${match.submission}${match.title ? ` "${match.title}"` : ''}` : ' by someone else'}, waiting for review (${match.score}%)`
}

function reportMatch(ctx: TermCtx, match: FootageMatch, open: boolean): void {
  ctx.print(describeMatch(match), 'dim')
  if (match.target === 'pending') return
  if (open) {
    openCommunityEditMatch(match)
    ctx.print('opened it in Files', 'ok')
  } else ctx.print('add --open to go there', 'dim')
}

const newFootageCommand: TermCommand = {
  name: 'newfootage', aliases: ['footage-submit', 'submitfootage'], group: 'Content',
  usage: USAGE,
  description: 'Videos of Juice you sent in for Files: list, show, submit (opens a file picker; footage we already have is turned away and named), check a video without sending it, withdraw a pending one, or open an approved one in Files. queue, counts, approve, reject and reverse are the review side for trusted accounts and admins. WRLD background clips are the footage command',
  covers: [
    'footageSubmissionsApi.listMyFootage', 'footageSubmissionsApi.getMyFootage', 'footageSubmissionsApi.submitFootage',
    'footageSubmissionsApi.checkFootageHash', 'footageSubmissionsApi.withdrawFootage',
    'footageSubmissionsApi.adminListFootage', 'footageSubmissionsApi.adminFootageCounts',
    'footageSubmissionsApi.adminReviewFootage', 'footageSubmissionsApi.adminReverseFootage',
  ],
  complete: (before, partial) => {
    const p = partial.toLowerCase()
    if (before.length === 0) return SUBS.filter((v) => v.startsWith(p))
    if (before.length === 1 && (before[0] === 'ls' || before[0] === 'queue')) return [...FOOTAGE_STATUSES, 'all'].filter((v) => v.startsWith(p))
    if (before[0] === 'submit' && before[before.length - 1] === '--song') return completeSongs([], partial)
    if (before[0] === 'submit' && before[before.length - 1] === '--kind') return FOOTAGE_KINDS.map((k) => k.id).filter((v) => v.startsWith(p))
    return []
  },
  run: async (args, ctx) => {
    signedIn()
    const { rest, bool, value } = parseArgs(args, ['title', 'kind', 'song', 'from', 'note', 'limit', 'offset'])
    const sub = (rest.shift() ?? 'ls').toLowerCase()
    const limit = numberFlag(value.get('limit'), 'limit')
    const offset = numberFlag(value.get('offset'), 'offset')

    if (sub === 'ls' || sub === 'list' || sub === 'queue') {
      const review = sub === 'queue'
      const status = statusArg(rest[0], review ? 'pending' : undefined)
      const page = review
        ? await adminListFootage({ status, limit, offset })
        : await listMyFootage({ status, limit, offset })
      if (asJson(ctx, bool.has('json'), page)) return
      if (page.results.length === 0) {
        ctx.print(review ? `no ${status ? `${status} ` : ''}footage in the queue` : status ? `none of your footage is ${status}` : 'no footage sent in yet', 'dim')
        return
      }
      const shown = `${page.offset + 1}–${page.offset + page.results.length} of ${page.count}`
      ctx.print(`${listRows(page.results, review)}\n${shown}${review ? ' · newfootage approve <id> · reject <id> [note]' : ''}`)
    } else if (sub === 'show' || sub === 'open') {
      const id = idArg(rest[0], `newfootage ${sub} <id>`)
      let s: FootageSubmission
      try {
        s = await getMyFootage(id)
      } catch (err) {
        s = (await adminListFootage({ limit: 200 }).catch(() => { throw err })).results.find((r) => r.id === id) ?? fail(`no footage #${id} among the 200 newest`)
      }
      if (sub === 'open') {
        if (!s.comp_path) fail(`footage #${id} is ${s.status}, not in Files`)
        openCommunityEditMatch({ source: 'footage_submission', score: 100, verdict: 'duplicate', target: 'file', path: s.comp_path!, channel: s.comp_channel })
        ctx.print(`opened ${s.comp_channel ?? '?'}:${s.comp_path} in Files`, 'ok')
        return
      }
      if (asJson(ctx, bool.has('json'), s)) return
      ctx.print(detail(s))
    } else if (sub === 'check' || sub === 'submit') {
      // The picker has to open straight after the keypress, so it goes first.
      const picking = pickLocalFile(FOOTAGE_ACCEPT)
      const song = sub === 'submit' && value.has('song') ? await songFromArg(value.get('song')!) : null
      const kind = sub === 'submit' ? kindArg(value.get('kind')) : 'other'
      const file = await picking
      const problem = checkFootageFile(file)
      if (problem) fail(problem)
      ctx.print(`checking ${file.name} (${formatBytes(file.size)})…`, 'dim')
      const match = await checkFootageHash(await sha256OfVideo(file, undefined, ctx.signal), ctx.signal)
      if (match) { reportMatch(ctx, match, bool.has('open')); return }
      if (sub === 'check') {
        ctx.print('no exact copy here (submit runs the full check, which also catches re-encodes by their sound)', 'ok')
        return
      }
      const title = (value.get('title') ?? file.name.replace(/\.[^.]+$/, '')).trim()
      if (!title) fail('give it a title with --title')
      let lastShown = -1
      try {
        const made = await submitFootage(file, {
          title, kind, songId: song?.id ?? null, source: value.get('from'), notes: value.get('note'),
        }, (f) => {
          const pct = Math.floor(f * 10) * 10
          if (pct !== lastShown && pct < 100) { lastShown = pct; ctx.print(`uploading ${pct}%`, 'dim') }
          else if (f >= 1 && lastShown !== 100) { lastShown = 100; ctx.print('uploaded; checking it against what we have…', 'dim') }
        }, ctx.signal)
        ctx.print(`footage #${made.id} sent for review: ${made.title}`, 'ok')
      } catch (err) {
        if (!(err instanceof DuplicateFootageError)) throw err
        ctx.print(err.message, 'error')
        reportMatch(ctx, err.match, bool.has('open'))
      }
    } else if (sub === 'withdraw') {
      const id = idArg(rest[0], 'newfootage withdraw <id>')
      if (!(await confirmAction(ctx, `Withdraw footage #${id}? The video is deleted.`, bool.has('y')))) return
      await withdrawFootage(id)
      ctx.print(`footage #${id} withdrawn`, 'ok')
    } else if (sub === 'counts') {
      const c = await adminFootageCounts()
      if (asJson(ctx, bool.has('json'), c)) return
      ctx.print(`pending ${c.pending}\napproved ${c.approved}\nrejected ${c.rejected}\nreversed ${c.reversed}\ntotal ${c.total}`)
    } else if (sub === 'approve' || sub === 'reject') {
      const id = idArg(rest.shift(), `newfootage ${sub} <id> [note]`)
      const s = await adminReviewFootage(id, sub, rest.join(' '), sub === 'approve' ? value.get('title') : undefined)
      ctx.print(`footage #${id} ${s.status}: ${s.title}${s.comp_path ? ` · filed at ${s.comp_channel ?? '?'}:${s.comp_path}` : ''}`, 'ok')
    } else if (sub === 'reverse') {
      const id = idArg(rest[0], 'newfootage reverse <id>')
      if (!(await confirmAction(ctx, `Take back footage #${id}? It is taken out of Files.`, bool.has('y')))) return
      const s = await adminReverseFootage(id)
      ctx.print(`footage #${id} reversed: ${s.title}`, 'ok')
    } else fail(`usage: ${USAGE}`)
  },
}

export const FOOTAGE_SUBMISSION_COMMANDS: TermCommand[] = [newFootageCommand]
