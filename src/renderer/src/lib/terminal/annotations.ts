import { useStore } from '../../store/useStore'
import { getSongById, type JWApiSong } from '../juicewrldApi'
import {
  deleteAnnotation, editAnnotation, getAnnotation, getPendingAnnotations, getSongAnnotations, postAnnotation,
  reviewAnnotation, setAnnotationVoted, ANNOTATION_MAX_SPAN, type LyricAnnotation,
} from '../annotationsApi'
import { cleanLyricLine, lyricLinesOf, placeAnnotations } from '../annotationAnchors'
import { commentAge } from '../songCommentsApi'
import { loadSongAnnotations } from '../../hooks/useSongAnnotations'
import { trackIdToSongId } from '../userApi'
import { completeSongs, songFromArg } from './player'
import { asJson, confirmAction, fail, idArg, parseArgs, profileLink, type TermCommand, type TermCtx } from './types'

// Lyric annotations from the terminal: the same API as the notes on lyric
// lines in Now Playing, the song page and Song info (lib/annotationsApi.ts,
// docs/32-lyric-annotations.md). Line numbers are 1-based, as
// `annotations --lines` prints them.

const ANNOTATIONS_USAGE = [
  'annotations [<song>] [--lines] [--json]   notes on a song\'s lyrics (the playing song by default); --lines numbers every lyric line',
].join('\n  ')

const ANNOTATE_USAGE = 'annotate [<song>] <line#> [--span n] -- <text>   note on a line (and the n-1 after it); the playing song if none is named'

const ANNOTATION_USAGE = [
  'annotation show <id> [--json]',
  'annotation edit <id> <text>          your own; an untrusted edit goes back to review',
  'annotation rm <id> [-y]              yours, or anyone\'s as a trusted account',
  'annotation vote <id> · annotation unvote <id>',
  'annotation pending [--page N] [--json]   the review queue (trusted accounts)',
  'annotation review <id> approve|reject [<note>]',
].join('\n  ')

const SUBS = ['show', 'edit', 'rm', 'delete', 'vote', 'unvote', 'pending', 'review']

async function songFor(arg: string): Promise<JWApiSong> {
  if (arg) return songFromArg(arg)
  const track = useStore.getState().currentTrack
  const id = track ? trackIdToSongId(track.id) : null
  if (id == null) fail(track ? `${track.title} isn't a catalogue song, so it has no notes - name one` : 'nothing is playing - name a song')
  return getSongById(id as number)
}

function statusTag(a: LyricAnnotation): string {
  if (a.status === 'pending') return ' · waiting for review'
  if (a.status === 'rejected') return ` · not approved${a.review_note ? `: ${a.review_note}` : ''}`
  return ''
}

function printNote(ctx: TermCtx, a: LyricAnnotation, where: string): void {
  const who = a.author ? profileLink(a.author.id, a.author.display_name) : 'someone'
  ctx.print(`#${a.id}  ${where} · ${who} · ${commentAge(a.created_at)}${a.edited_at ? ' · edited' : ''} · ▲${a.upvotes}${a.voted ? ' (you)' : ''}${statusTag(a)}`, 'plain')
  for (const l of a.anchor_text.split('\n')) ctx.print(`    > ${l}`, 'dim')
  for (const l of a.body.split('\n')) ctx.print(`    ${l}`, 'plain')
}

function refresh(songId: number): void {
  void loadSongAnnotations(songId, true)
}

export const ANNOTATION_COMMANDS: TermCommand[] = [
  {
    name: 'annotations', group: 'Content',
    usage: 'annotations [<song>] [--lines] [--json]',
    description: `Community notes on a song's lyric lines: approved ones, plus your own waiting for review.\n  ${ANNOTATIONS_USAGE}\n  ${ANNOTATE_USAGE}\n  ${ANNOTATION_USAGE}`,
    covers: ['annotationsApi.getSongAnnotations'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const song = await songFor(rest.join(' '))
      const data = await getSongAnnotations(song.id, ctx.signal)
      if (asJson(ctx, bool.has('json'), data)) return
      const full = song.lyrics === undefined ? await getSongById(song.id) : song
      const lines = lyricLinesOf(full.lyrics, full.synced_lyrics)
      const placed = placeAnnotations(lines, data.results)
      if (bool.has('lines')) {
        if (!lines.length) ctx.print(`${song.name} has no lyrics`, 'dim')
        lines.forEach((l, i) => {
          if (!l.trim()) return
          const mark = placed.byLine.has(i) ? '*' : ' '
          ctx.print(`${String(i + 1).padStart(4)}${mark} ${l}`, placed.byLine.has(i) ? 'plain' : 'dim')
        })
        ctx.print('* has a note · annotate <song> <line#> -- <text>', 'dim')
        return
      }
      ctx.print(`${song.name} · ${data.results.length} note${data.results.length === 1 ? '' : 's'}`, 'plain')
      if (!data.results.length) { ctx.print('no notes yet - annotations --lines, then annotate <line#> -- <text>', 'dim'); return }
      for (const a of data.results) {
        const start = placed.startOf.get(a.id)
        const where = start == null ? 'lines changed' : a.span > 1 ? `lines ${start + 1}-${start + a.span}` : `line ${start + 1}`
        printNote(ctx, a, where)
      }
    },
  },
  {
    name: 'annotate', group: 'Content',
    usage: 'annotate [<song>] <line#> [--span n] -- <text>',
    description: `Write a note on a lyric line. Trusted accounts' notes go live; everyone else's wait for review.\n  ${ANNOTATE_USAGE}`,
    covers: ['annotationsApi.postAnnotation'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      if (!useStore.getState().account) fail('sign in first (login)')
      const at = args.indexOf(' -- ')
      if (at < 0) fail(`usage: ${ANNOTATE_USAGE}`)
      const text = args.slice(at + 4).trim() || fail('write the note after --')
      const { rest, value } = parseArgs(args.slice(0, at), ['span'])
      const lineWord = rest.pop()
      const lineNo = idArg(lineWord, 'annotate [<song>] <line#> -- <text>')
      const span = value.has('span') ? idArg(value.get('span'), 'annotate <line#> --span n -- <text>') : 1
      if (span > ANNOTATION_MAX_SPAN) fail(`a note covers at most ${ANNOTATION_MAX_SPAN} lines`)
      const song = await songFor(rest.join(' '))
      const full = song.lyrics === undefined ? await getSongById(song.id) : song
      const lines = lyricLinesOf(full.lyrics, full.synced_lyrics)
      const start = lineNo - 1
      if (!lines[start]?.trim()) fail(`line ${lineNo} is ${lines[start] === undefined ? 'past the end of the lyrics' : 'blank'} - see annotations --lines`)
      // The run: `span` non-blank lines from the start.
      const picked: string[] = []
      for (let i = start; i < lines.length && picked.length < span; i++) {
        const l = cleanLyricLine(lines[i])
        if (l) picked.push(l)
      }
      if (picked.length < span) fail(`only ${picked.length} line${picked.length === 1 ? '' : 's'} left from line ${lineNo}`)
      const made = await postAnnotation(song.id, picked, start, text)
      refresh(song.id)
      ctx.print(`#${made.id} ${made.status === 'approved' ? 'posted' : 'sent for review'} on ${song.name}`, 'ok')
    },
  },
  {
    name: 'annotation', group: 'Content',
    usage: 'annotation show|edit|rm|vote|unvote <id> · pending · review <id> approve|reject [<note>]',
    description: `One lyric note: read, edit or delete your own, vote, and (trusted accounts) review the queue.\n  ${ANNOTATION_USAGE}`,
    covers: [
      'annotationsApi.getAnnotation', 'annotationsApi.editAnnotation', 'annotationsApi.deleteAnnotation',
      'annotationsApi.setAnnotationVoted', 'annotationsApi.getPendingAnnotations', 'annotationsApi.reviewAnnotation',
    ],
    complete: (before, partial) => (before.length === 0 ? SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const sub = (m?.[1] ?? '').toLowerCase()
      const tail = m?.[2] ?? ''
      if (!SUBS.includes(sub)) fail(`usage:\n  ${ANNOTATION_USAGE}`)
      const signedIn = !!useStore.getState().account
      if (sub !== 'show' && !signedIn) fail('sign in first (login)')

      if (sub === 'show') {
        const { rest, bool } = parseArgs(tail)
        const a = await getAnnotation(idArg(rest[0], 'annotation show <id>'), ctx.signal)
        if (asJson(ctx, bool.has('json'), a)) return
        printNote(ctx, a, a.song?.name ?? `song ${a.song_id}`)
        return
      }

      if (sub === 'pending') {
        const { bool, value } = parseArgs(tail, ['page'])
        const page = value.has('page') ? idArg(value.get('page'), 'annotation pending --page N') : 1
        const data = await getPendingAnnotations(page, 30, ctx.signal)
        if (asJson(ctx, bool.has('json'), data)) return
        ctx.print(`${data.count} waiting for review${data.page > 1 ? ` · page ${data.page}` : ''}`, 'plain')
        for (const a of data.results) printNote(ctx, a, a.song?.name ?? `song ${a.song_id}`)
        if (data.has_more) ctx.print(`more: annotation pending --page ${data.page + 1}`, 'dim')
        if (data.results.length) ctx.print('annotation review <id> approve|reject [<note>]', 'dim')
        return
      }

      const idMatch = /^(\S+)\s*([\s\S]*)$/.exec(tail.trim())
      const id = idArg(idMatch?.[1], `annotation ${sub} <id>`)
      const after = (idMatch?.[2] ?? '').trim()

      if (sub === 'edit') {
        if (!after) fail('usage: annotation edit <id> <text>')
        const a = await editAnnotation(id, after)
        refresh(a.song_id)
        ctx.print(`#${a.id} saved${a.status === 'pending' ? ' · back in review' : ''}`, 'ok')
        return
      }

      if (sub === 'rm' || sub === 'delete') {
        const { bool } = parseArgs(after)
        const a = await getAnnotation(id, ctx.signal)
        if (!confirmAction(ctx, `Delete note #${id} on ${a.song?.name ?? 'this song'}?`, bool.has('y'))) return
        await deleteAnnotation(id)
        refresh(a.song_id)
        ctx.print(`deleted #${id}`, 'ok')
        return
      }

      if (sub === 'vote' || sub === 'unvote') {
        const res = await setAnnotationVoted(id, sub === 'vote')
        const a = await getAnnotation(id, ctx.signal).catch(() => null)
        if (a) refresh(a.song_id)
        ctx.print(`#${id} · ▲${res.upvotes}${res.voted ? ' (you)' : ''}`, 'ok')
        return
      }

      // review
      const rm = /^(approve|reject)\b\s*([\s\S]*)$/i.exec(after)
      if (!rm) fail('usage: annotation review <id> approve|reject [<note>]')
      const action = rm![1].toLowerCase() as 'approve' | 'reject'
      const a = await reviewAnnotation(id, action, rm![2].trim())
      refresh(a.song_id)
      ctx.print(`#${a.id} ${action === 'approve' ? 'approved' : 'rejected'}`, 'ok')
    },
  },
]
