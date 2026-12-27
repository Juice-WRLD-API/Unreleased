import { useStore } from '../../store/useStore'
import { getSongById, songToTrack, type JWApiSong } from '../juicewrldApi'
import {
  commentAge, deleteSongComment, editSongComment, formatCommentTime, getCommentReplies, getCommentSummary,
  getCommentThread, getSongComments, parseCommentTime, postSongComment, replyToComment, setCommentLiked,
  type SongComment,
} from '../songCommentsApi'
import { getReplyNotices, markReplyNoticesSeen, replyNoticeTitle } from '../replyNoticesApi'
import { openComments, playSongAt, refreshCommentSummary } from '../commentsPanel'
import { forgetSongComments } from '../../components/SongComments'
import { getWaveform, waveformSource } from '../waveformApi'
import { trackIdToSongId } from '../userApi'
import { completeSongs, songFromArg } from './player'
import { asJson, confirmAction, fail, idArg, parseArgs, profileLink, type TermCommand, type TermCtx } from './types'

// Song comments from the terminal: the same API as the Comments section in
// Song info and Now Playing (lib/songCommentsApi.ts).

const USAGE = [
  'comments [<song>] [--new] [--page N] [--json]   threads on a song (the playing one by default)',
  'comments replies <id> [--json]                 every reply in a thread',
  'comments thread <id> [--json]                  the thread a comment is in',
  'comments summary [<song>] [--json]             the count and the timed comments (seek-bar markers)',
  'comments inbox [--seen] [--json]               replies to your comments and reviews not shown on any device yet; --seen marks them',
  'comments post [--at 1:23] <text> [-- <song>]   comment on the playing song, or the one after --; --at pins it to a time',
  'comments reply <id> <text>',
  'comments edit <id> <text>                      your own comment, up to 5 min after posting',
  'comments delete|rm <id> [-y]                   yours, or anyone\'s as a manager',
  'comments like <id> · comments unlike <id>',
  'comments open [<song>]                         Song info, where the comments are',
  'comments panel [<id>]                          Now Playing\'s comments, on a thread if given',
  'comments play <id>                             play a timed comment\'s song from its time',
].join('\n  ')

const SUBS = ['inbox', 'replies', 'thread', 'summary', 'post', 'reply', 'edit', 'delete', 'rm', 'like', 'unlike', 'open', 'panel', 'play']

async function songFor(arg: string): Promise<JWApiSong> {
  if (arg) return songFromArg(arg)
  const track = useStore.getState().currentTrack
  const id = track ? trackIdToSongId(track.id) : null
  if (id == null) fail(track ? `${track.title} isn't a catalogue song, so it has no comments - name one` : 'nothing is playing - name a song')
  return getSongById(id as number)
}

function line(ctx: TermCtx, c: SongComment, indent: string): void {
  if (c.deleted) {
    ctx.print(`${indent}#${c.id}  (deleted)`, 'dim')
    return
  }
  const who = c.author ? profileLink(c.author.id, c.author.display_name) : 'someone'
  const bits = [
    c.position_ms != null ? `at ${formatCommentTime(c.position_ms)}` : '',
    commentAge(c.created_at),
    c.edited_at ? 'edited' : '',
    `♥${c.like_count}${c.liked ? ' (you)' : ''}`,
    c.reply_count ? `${c.reply_count} ${c.reply_count === 1 ? 'reply' : 'replies'}` : '',
  ].filter(Boolean)
  ctx.print(`${indent}#${c.id}  ${who} · ${bits.join(' · ')}`, 'plain')
  for (const text of c.body.split('\n')) ctx.print(`${indent}    ${text}`, 'dim')
}

/** "<text> -- <song>": the text, and the song after the last ` -- ` if any. */
function splitSong(raw: string): { text: string; song: string } {
  const at = raw.lastIndexOf(' -- ')
  return at < 0 ? { text: raw.trim(), song: '' } : { text: raw.slice(0, at).trim(), song: raw.slice(at + 4).trim() }
}

function needText(text: string, usage: string): string {
  return text.trim() || fail(`usage: comments ${usage}`)
}

export const SONG_COMMENT_COMMANDS: TermCommand[] = [
  {
    name: 'comments', aliases: ['comment'], group: 'Content',
    usage: 'comments [<song>] [--new] · replies|thread <id> · summary [<song>] · inbox [--seen] · post [--at m:ss] <text> [-- <song>] · reply <id> <text> · edit <id> <text> · delete <id> · like|unlike <id> · open [<song>] · panel [<id>] · play <id>',
    description: `Comments on a song, like Spotify's: read the threads (top first, --new for newest), post (optionally pinned to a time in the song), reply, like, edit or delete your own. The playing song unless one is named.\n  ${USAGE}`,
    covers: [
      'songCommentsApi.getSongComments', 'songCommentsApi.getCommentReplies', 'songCommentsApi.postSongComment',
      'songCommentsApi.replyToComment', 'songCommentsApi.editSongComment', 'songCommentsApi.deleteSongComment',
      'songCommentsApi.setCommentLiked', 'songCommentsApi.getCommentThread', 'songCommentsApi.getCommentSummary',
      'commentsPanel.playSongAt', 'commentsPanel.refreshCommentSummary', 'commentsPanel.loadCommentSummary',
      'replyNoticesApi.getReplyNotices', 'replyNoticesApi.markReplyNoticesSeen',
    ],
    complete: (before, partial) => (before.length === 0
      ? SUBS.filter((s) => s.startsWith(partial.toLowerCase()))
      : before[0] === 'open' ? completeSongs(before.slice(1), partial) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const first = (m?.[1] ?? '').toLowerCase()
      const sub = first === 'rm' ? 'delete' : SUBS.includes(first) ? first : 'list'
      const tail = SUBS.includes(first) ? (m?.[2] ?? '') : args
      const signedIn = !!useStore.getState().account
      const needSignIn = (): void => { if (!signedIn) fail('sign in first (login)') }

      if (sub === 'list') {
        const { rest, bool, value } = parseArgs(tail, ['page'])
        const song = await songFor(rest.join(' '))
        const page = value.has('page') ? idArg(value.get('page'), 'comments [<song>] --page N') : 1
        const data = await getSongComments(song.id, { sort: bool.has('new') ? 'new' : 'top', page, signal: ctx.signal })
        if (asJson(ctx, bool.has('json'), data)) return
        ctx.print(`${song.name} · ${data.total} comment${data.total === 1 ? '' : 's'} · ${data.sort === 'new' ? 'newest' : 'top'} first${data.page > 1 ? ` · page ${data.page}` : ''}`, 'plain')
        if (!data.results.length) { ctx.print(data.page > 1 ? 'no more comments' : 'no comments yet - comments post <text>', 'dim'); return }
        for (const t of data.results) {
          line(ctx, t, '')
          for (const r of t.replies ?? []) line(ctx, r, '    ↳ ')
          const more = (t.reply_count ?? 0) - (t.replies?.length ?? 0)
          if (more > 0) ctx.print(`    ↳ ${more} more: comments replies ${t.id}`, 'dim')
        }
        if (data.has_more) ctx.print(`more: comments ${rest.join(' ')}${bool.has('new') ? ' --new' : ''} --page ${data.page + 1}`.replace(/\s+/g, ' '), 'dim')
        return
      }

      if (sub === 'replies') {
        const { rest, bool } = parseArgs(tail)
        const data = await getCommentReplies(idArg(rest[0], 'comments replies <id>'))
        if (asJson(ctx, bool.has('json'), data)) return
        if (!data.results.length) { ctx.print('no replies', 'dim'); return }
        for (const r of data.results) line(ctx, r, '')
        return
      }

      if (sub === 'thread') {
        const { rest, bool } = parseArgs(tail)
        const t = await getCommentThread(idArg(rest[0], 'comments thread <id>'), ctx.signal)
        if (asJson(ctx, bool.has('json'), t)) return
        line(ctx, t, '')
        for (const r of t.replies ?? []) line(ctx, r, '    ↳ ')
        return
      }

      if (sub === 'inbox') {
        needSignIn()
        const { bool } = parseArgs(tail)
        const rows = await getReplyNotices(ctx.signal)
        const ids = rows.flatMap((n) => (n.notice_id != null ? [n.notice_id] : []))
        if (bool.has('seen') && ids.length) await markReplyNoticesSeen(ids)
        if (asJson(ctx, bool.has('json'), rows)) return
        if (!rows.length) { ctx.print('no new replies - ones already shown are in: notifications', 'dim'); return }
        for (const n of rows) {
          ctx.print(`${replyNoticeTitle(n)}${n.created_at ? ` · ${commentAge(n.created_at)}` : ''}`, 'plain')
          ctx.print(`  ${n.text.replace(/\n/g, '\n  ')}`, 'plain')
          ctx.print(`  ${n.type === 'song_comment' ? `comments thread ${n.comment_id}` : `rating show ${n.rating_id}`}`, 'dim')
        }
        if (bool.has('seen')) ctx.print(`marked ${ids.length} seen`, 'ok')
        return
      }

      if (sub === 'summary') {
        const { rest, bool } = parseArgs(tail)
        const song = await songFor(rest.join(' '))
        const data = await getCommentSummary(song.id, ctx.signal)
        if (asJson(ctx, bool.has('json'), data)) return
        ctx.print(`${song.name} · ${data.total} comment${data.total === 1 ? '' : 's'} · ${data.timed.length} timed`, 'plain')
        for (const t of data.timed) {
          ctx.print(`  ${formatCommentTime(t.position_ms).padStart(7)}  #${t.id}  ${profileLink(t.author.id, t.author.display_name)} · ♥${t.like_count}`, 'plain')
          ctx.print(`           ${t.body.split('\n')[0]}`, 'dim')
        }
        return
      }

      if (sub === 'panel') {
        const id = tail.trim() ? idArg(tail.trim(), 'comments panel [<id>]') : null
        if (id == null) { openComments(); ctx.print('opened comments in Now Playing', 'ok'); return }
        const t = await getCommentThread(id, ctx.signal)
        const playing = trackIdToSongId(useStore.getState().currentTrack?.id ?? '') === t.song_id
        if (!playing) useStore.getState().playTrack(songToTrack(await getSongById(t.song_id)))
        openComments({ songId: t.song_id, commentId: id })
        ctx.print(`opened thread #${t.id}`, 'ok')
        return
      }

      if (sub === 'play') {
        const id = idArg(tail.trim(), 'comments play <id>')
        const t = await getCommentThread(id, ctx.signal)
        // Only top-level comments carry a time; a reply's id gives its thread.
        if (t.id !== id) fail(`#${id} is a reply, and replies have no time`)
        if (t.position_ms == null) fail(`#${id} has no time`)
        await playSongAt(t.song_id, t.position_ms as number)
        ctx.print(`playing from ${formatCommentTime(t.position_ms as number)}`, 'ok')
        return
      }

      if (sub === 'open') {
        const song = await songFor(tail.trim())
        useStore.getState().setInfoSongId(song.id)
        ctx.print(`opened ${song.name}`, 'ok')
        return
      }

      if (sub === 'post') {
        needSignIn()
        let body = tail
        let at: number | null = null
        const atm = /(^|\s)--at\s+(\S+)/.exec(body)
        if (atm) {
          at = parseCommentTime(atm[2])
          if (at == null) fail(`--at takes a time like 1:23, not ${atm[2]}`)
          body = body.slice(0, atm.index) + body.slice(atm.index + atm[0].length)
        }
        const { text, song: songArg } = splitSong(body)
        const song = await songFor(songArg)
        const c = await postSongComment(song.id, needText(text, 'post [--at 1:23] <text> [-- <song>]'), null, at)
        forgetSongComments(song.id)
        refreshCommentSummary(song.id)
        ctx.print(`posted #${c.id} on ${song.name}${c.position_ms != null ? ` at ${formatCommentTime(c.position_ms)}` : ''}`, 'ok')
        return
      }

      const idm = /^(\S+)\s*([\s\S]*)$/.exec(tail.trim())
      const usageFor: Record<string, string> = {
        reply: 'reply <id> <text>', edit: 'edit <id> <text>', delete: 'delete|rm <id> [-y]', like: 'like <id>', unlike: 'unlike <id>',
      }
      const id = idArg(idm?.[1], `comments ${usageFor[sub]}`)
      const rest = idm?.[2] ?? ''
      needSignIn()

      if (sub === 'reply') {
        const c = await replyToComment(id, needText(rest, usageFor.reply))
        forgetSongComments(c.song_id)
        refreshCommentSummary(c.song_id)
        ctx.print(`replied #${c.id} in thread #${c.parent_id}`, 'ok')
        return
      }
      if (sub === 'edit') {
        const c = await editSongComment(id, needText(rest, usageFor.edit))
        ctx.print(`saved #${c.id}`, 'ok')
        return
      }
      if (sub === 'delete') {
        const yes = /(^|\s)-y(?=\s|$)/i.test(rest)
        if (!(await confirmAction(ctx, `Delete comment #${id}?`, yes))) return
        await deleteSongComment(id)
        ctx.print(`deleted #${id}`, 'ok')
        return
      }
      const s = await setCommentLiked(id, sub === 'like')
      ctx.print(`${s.liked ? 'liked' : 'unliked'} #${s.id} · ♥${s.like_count}`, 'ok')
    },
  },
  {
    name: 'waveform', group: 'Content',
    usage: 'waveform [<song>] [--width N] [--json]',
    description: 'The loudness bars the waveform seek bar draws for a song (the playing one by default): set waveform-seek turns the bar on or off',
    covers: ['waveformApi.getWaveform'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['width'])
      let source: { path: string; channel?: string } | null
      let name: string
      if (rest.length) {
        const song = await songFromArg(rest.join(' '))
        source = waveformSource(songToTrack(song).streamUrl)
        name = song.name
      } else {
        const track = useStore.getState().currentTrack
        if (!track) fail('nothing is playing - name a song')
        source = waveformSource(track?.streamUrl)
        name = track?.title ?? ''
      }
      if (!source) fail(`${name} has no comp file behind it, so it has no waveform`)
      const wf = await getWaveform(source!.path, source!.channel)
      if (!wf) fail('the server has no waveform for it right now (busy, or the file would not decode)')
      if (asJson(ctx, bool.has('json'), { duration_ms: wf!.durationMs, bars: Array.from(wf!.bars) })) return
      const cols = value.has('width') ? Math.max(10, Math.min(200, Number(value.get('width')) || 60)) : 60
      const ramp = '▁▂▃▄▅▆▇█'
      let line = ''
      for (let i = 0; i < cols; i++) {
        const lo = Math.floor((i / cols) * wf!.bars.length)
        const hi = Math.max(lo + 1, Math.floor(((i + 1) / cols) * wf!.bars.length))
        let v = 0
        for (let j = lo; j < hi; j++) v = Math.max(v, wf!.bars[j])
        line += ramp[Math.min(ramp.length - 1, Math.floor((v / 256) * ramp.length))]
      }
      ctx.print(`${name} · ${formatCommentTime(wf!.durationMs)}`, 'plain')
      ctx.print(line, 'plain')
    },
  },
]
