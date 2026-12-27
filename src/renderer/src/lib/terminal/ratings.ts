import { useStore } from '../../store/useStore'
import { getSongById, type JWApiSong } from '../juicewrldApi'
import {
  deleteReviewReply, deleteSongReview, formatStars, getReviewReplies, getSongReview, getSongReviews, getTopRated,
  putReviewReply, setReviewHelpful, type RatingSort, type SongReview,
} from '../ratingsApi'
import { loadMyRating, noteRatingSummary, rateSong, unrateSong } from '../songRatings'
import { commentAge } from '../songCommentsApi'
import { trackIdToSongId } from '../userApi'
import { completeSongs, songFromArg } from './player'
import { asJson, confirmAction, fail, idArg, parseArgs, table, type TermCommand, type TermCtx } from './types'

// Star ratings and reviews from the terminal: the same API as the Ratings
// block on the track page and in Song info (lib/ratingsApi.ts,
// docs/31-ratings-and-reviews.md).

const RATINGS_USAGE = [
  'ratings [<song>] [--new] [--page N] [--json]   average, histogram, your stars and reviews (the playing song by default)',
  'ratings top [--min N] [--era <name>] [--category <c>] [--limit N] [--json]   best rated (Bayesian average)',
].join('\n  ')

const RATING_USAGE = [
  'rating mine [<song>]              your stars and review',
  'rating show <id> [--json]         one review with its replies',
  'rating helpful <id> · rating unhelpful <id>',
  'rating replies <id> [--json]      every reply to a review',
  'rating reply <id> <text>          your one reply (writing again edits it)',
  'rating unreply <id>               remove your reply',
  'rating delete <id> [-y]           a review (yours, or anyone\'s as a manager)',
  'rating delete-reply <reply id> [-y]',
].join('\n  ')

const RATING_SUBS = ['mine', 'show', 'helpful', 'unhelpful', 'replies', 'reply', 'unreply', 'delete', 'rm', 'delete-reply']

const stars = (n: number): string => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n))

async function songFor(arg: string): Promise<JWApiSong> {
  if (arg.trim()) return songFromArg(arg.trim())
  const track = useStore.getState().currentTrack
  const id = track ? trackIdToSongId(track.id) : null
  if (id == null) fail(track ? `${track.title} isn't a catalogue song - name one` : 'nothing is playing - name a song')
  return getSongById(id as number)
}

function needAccount(): void {
  if (!useStore.getState().account) fail('sign in first (login)')
}

function printReview(ctx: TermCtx, r: SongReview): void {
  ctx.print(`#${r.id} ${stars(r.stars)} ${r.author.display_name} · ${commentAge(r.created_at)}${r.edited_at ? ' · edited' : ''}${r.helpful_count ? ` · ${r.helpful_count} helpful` : ''}${r.helpful ? ' (you)' : ''}`, 'plain')
  if (r.review) ctx.print(`  ${r.review.replace(/\n/g, '\n  ')}`, 'plain')
  for (const reply of r.replies) ctx.print(`    ↳ #${reply.id} ${reply.author.display_name}: ${reply.body}`, 'dim')
  if (r.reply_count > r.replies.length) ctx.print(`    ${r.reply_count - r.replies.length} more: rating replies ${r.id}`, 'dim')
}

export const RATING_COMMANDS: TermCommand[] = [
  {
    name: 'rate', group: 'Content',
    usage: 'rate <song> <1-5> [-- <review>]',
    description: 'Rate a song 1 to 5 stars, optionally with a written review after --. Rating again replaces your stars; -- with nothing after it clears your review.',
    covers: ['songRatings.rateSong', 'ratingsApi.putSongRating'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      needAccount()
      const cut = args.indexOf(' -- ')
      const head = (cut >= 0 ? args.slice(0, cut) : args.replace(/\s--\s*$/, '')).trim()
      const review = cut >= 0 ? args.slice(cut + 4).trim() : /\s--\s*$/.test(args) ? '' : undefined
      const m = /^(.*\S)\s+([1-5])$/.exec(head)
      if (!m) fail('usage: rate <song> <1-5> [-- <review>]')
      const song = await songFor(m![1])
      const saved = await rateSong(song.id, Number(m![2]), review, song)
      if (!saved) fail('could not save the rating')
      ctx.print(`rated ${song.name} ${stars(Number(m![2]))} · average ${formatStars(saved!.rating_avg)} from ${saved!.rating_count}`, 'ok')
    },
  },
  {
    name: 'unrate', group: 'Content',
    usage: 'unrate <song>',
    description: 'Remove your rating (and review) of a song.',
    covers: ['songRatings.unrateSong', 'ratingsApi.clearSongRating'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      needAccount()
      const song = await songFor(args)
      const saved = await unrateSong(song.id)
      if (!saved) fail('could not remove the rating')
      ctx.print(`removed your rating of ${song.name}`, 'ok')
    },
  },
  {
    name: 'ratings', group: 'Content',
    usage: 'ratings [<song>] [--new] [--page N] · top [--min N] [--era <name>] [--category <c>] [--limit N]',
    description: `A song's star ratings and reviews, or the best-rated songs.\n  ${RATINGS_USAGE}`,
    covers: ['ratingsApi.getSongReviews', 'ratingsApi.getTopRated'],
    complete: (before, partial) => (before.length === 0 && 'top'.startsWith(partial.toLowerCase()) && partial
      ? ['top']
      : completeSongs(before, partial)),
    run: async (args, ctx) => {
      const trimmed = args.trim()
      if (/^top\b/i.test(trimmed)) {
        const { bool, value } = parseArgs(trimmed.slice(3), ['min', 'era', 'category', 'limit'])
        const data = await getTopRated({
          minCount: value.has('min') ? Number(value.get('min')) : undefined,
          limit: value.has('limit') ? Number(value.get('limit')) : undefined,
          era: value.get('era'),
          category: value.get('category'),
          signal: ctx.signal,
        })
        if (asJson(ctx, bool.has('json'), data)) return
        if (!data.results.length) { ctx.print(`no song has ${data.min_count}+ ratings yet - try --min 1`, 'dim'); return }
        ctx.print(table([
          ['#', 'Song', 'Era', 'Avg', 'Ratings', 'Score'],
          ...data.results.map((r) => [String(r.rank), r.song.name, r.song.era ?? '', formatStars(r.rating_avg), String(r.rating_count), r.score.toFixed(2)]),
        ]), 'plain')
        ctx.print(`songs with ${data.min_count}+ ratings, ranked by a Bayesian average (mean ${data.mean.toFixed(2)})`, 'dim')
        return
      }
      const { rest, bool, value } = parseArgs(trimmed, ['page', 'sort'])
      const sort: RatingSort = bool.has('new') || value.get('sort') === 'new' ? 'new' : 'helpful'
      const page = value.has('page') ? Number(value.get('page')) : 1
      if (!Number.isInteger(page) || page < 1) fail('--page needs a whole number')
      const song = await songFor(rest.join(' '))
      const data = await getSongReviews(song.id, { sort, page, signal: ctx.signal })
      noteRatingSummary(data)
      if (asJson(ctx, bool.has('json'), data)) return
      ctx.print(`${song.name} · ${data.rating_count ? `${formatStars(data.rating_avg)} from ${data.rating_count} ${data.rating_count === 1 ? 'rating' : 'ratings'}` : 'no ratings yet'}`, 'plain')
      if (data.rating_count) {
        for (const k of ['5', '4', '3', '2', '1'] as const) {
          const n = data.histogram[k]
          const bar = '█'.repeat(Math.round((n / data.rating_count) * 20))
          ctx.print(`  ${k} ${bar.padEnd(20, '·')} ${n}`, 'dim')
        }
      }
      if (data.mine) ctx.print(`your rating: ${stars(data.mine.stars)}${data.mine.review ? ' (with a review)' : ''}`, 'ok')
      if (!data.results.length) { ctx.print(page > 1 ? 'no more reviews' : 'no written reviews yet', 'dim'); return }
      ctx.print(`${data.count} ${data.count === 1 ? 'review' : 'reviews'} · ${sort === 'new' ? 'newest' : 'most helpful'} first · page ${data.page}`, 'dim')
      for (const r of data.results) printReview(ctx, r)
      if (data.has_more) ctx.print(`more: ratings ${song.name} --page ${page + 1}${sort === 'new' ? ' --new' : ''}`, 'dim')
    },
  },
  {
    name: 'rating', group: 'Content',
    usage: 'rating mine [<song>] · show <id> · helpful|unhelpful <id> · replies <id> · reply <id> <text> · unreply <id> · delete <id> · delete-reply <id>',
    description: `One review: read it, vote it helpful, reply, or delete.\n  ${RATING_USAGE}`,
    covers: [
      'songRatings.loadMyRating', 'ratingsApi.getSongReview', 'ratingsApi.setReviewHelpful', 'ratingsApi.getReviewReplies',
      'ratingsApi.putReviewReply', 'ratingsApi.deleteSongReview', 'ratingsApi.deleteReviewReply',
    ],
    complete: (before, partial) => (before.length === 0
      ? RATING_SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      : before[0] === 'mine' ? completeSongs(before.slice(1), partial) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const sub = (m?.[1] ?? '').toLowerCase()
      const tail = m?.[2] ?? ''
      if (!RATING_SUBS.includes(sub)) fail(`usage:\n  ${RATING_USAGE}`)

      if (sub === 'mine') {
        needAccount()
        const song = await songFor(tail)
        const live = await loadMyRating(song.id, ctx.signal)
        if (live.mine == null) { ctx.print(`you haven't rated ${song.name} - rate ${song.name} <1-5>`, 'dim'); return }
        ctx.print(`${song.name} · you: ${stars(live.mine)} · average ${formatStars(live.avg)} from ${live.count}`, 'plain')
        return
      }

      const { rest, bool } = parseArgs(tail)
      const id = idArg(rest[0], `rating ${sub} <id>`)

      if (sub === 'show') {
        const r = await getSongReview(id, ctx.signal)
        if (asJson(ctx, bool.has('json'), r)) return
        printReview(ctx, r)
        return
      }
      if (sub === 'replies') {
        const data = await getReviewReplies(id)
        if (asJson(ctx, bool.has('json'), data)) return
        if (!data.results.length) { ctx.print('no replies yet', 'dim'); return }
        for (const reply of data.results) ctx.print(`#${reply.id} ${reply.author.display_name} · ${commentAge(reply.created_at)}: ${reply.body}`, 'plain')
        return
      }

      needAccount()
      if (sub === 'helpful' || sub === 'unhelpful') {
        const s = await setReviewHelpful(id, sub === 'helpful')
        ctx.print(`${s.helpful ? 'marked' : 'unmarked'} review #${id} helpful · ${s.helpful_count}`, 'ok')
        return
      }
      if (sub === 'reply') {
        const text = tail.replace(/^\s*\d+\s*/, '').trim()
        if (!text) fail('usage: rating reply <id> <text>')
        const saved = await putReviewReply(id, text)
        ctx.print(`replied to review #${id} (reply #${saved.id})`, 'ok')
        return
      }
      if (sub === 'unreply') {
        const data = await getReviewReplies(id)
        const me = useStore.getState().account?.id
        const mine = data.results.find((r) => r.author.id === me)
        if (!mine) { ctx.print('you haven\'t replied to that review', 'dim'); return }
        await deleteReviewReply(mine.id)
        ctx.print(`removed your reply to review #${id}`, 'ok')
        return
      }
      if (sub === 'delete' || sub === 'rm') {
        if (!(await confirmAction(ctx, `Delete review #${id} and its stars?`, bool.has('y')))) return
        await deleteSongReview(id)
        ctx.print(`deleted review #${id}`, 'ok')
        return
      }
      if (sub === 'delete-reply') {
        if (!(await confirmAction(ctx, `Delete reply #${id}?`, bool.has('y')))) return
        await deleteReviewReply(id)
        ctx.print(`deleted reply #${id}`, 'ok')
      }
    },
  },
]
