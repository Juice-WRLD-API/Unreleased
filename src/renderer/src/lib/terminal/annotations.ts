import { useStore } from '../../store/useStore'
import { getSongById, type JWApiSong } from '../juicewrldApi'
import {
  deleteAnnotation, editAnnotation, getAnnotation, getPendingAnnotations, getSimilarAnnotations, getSongAnnotations, getSongSimilarAnnotations,
  postAnnotation, reviewAnnotation, setAnnotationVoted, ANNOTATION_MAX_SPAN, type AnnotationColor, type LyricAnnotation,
  type SimilarMatch,
} from '../annotationsApi'
import { LYRIC_COLORS, lyricColorOf } from '../lyricColors'
import { cleanLyricLine, lineKey, lyricLinesOf, placeAnnotations } from '../annotationAnchors'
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

const ANNOTATE_USAGE = [
  'annotate [<song>] <line#> [--span n] [--color <c> [--words "<words>"]] [-- <text>]',
  '    note on a line (and the n-1 after it), the playing song if none is named; --color colors --words (or every word),',
  `    text optional then. Colors: ${Object.keys(LYRIC_COLORS).join(', ')} or #hex`,
].join('\n  ')

const ANNOTATION_USAGE = [
  'annotation show <id> [--json]',
  'annotation edit <id> <text>          your own; an untrusted edit goes back to review',
  'annotation color <id> <c>|none ["<words>"]   color words of your note (all its words without <words>); none clears',
  'annotation rm <id> [-y]              yours, or anyone\'s as a trusted account',
  'annotation vote <id> · annotation unvote <id>',
  'annotation similar <id>|"<lines>" [--lines] [--json]   notes on other songs\' lines sharing a telling phrase ("R Kelly");',
  '    --lines also lists other songs\' lines with it. Separate several lines with " / "',
  'annotation pending [--page N] [--json]   the review queue (trusted accounts)',
  'annotation review <id> approve|reject [<note>]',
].join('\n  ')

const SUBS = ['show', 'edit', 'color', 'rm', 'delete', 'vote', 'unvote', 'pending', 'review', 'similar']

/** A matched line with its phrase in [brackets]. */
function markedLine(m: SimilarMatch): string {
  if (!m.span) return m.line
  const [a, b] = m.span
  return `${m.line.slice(0, a)}[${m.line.slice(a, b)}]${m.line.slice(b)}`
}

/** Where `words` are in a note's lines (each as cleanLyricLine gives it), case ignored: every match, or every word
 *  when `words` is empty. `color` null gives the stretches to clear. */
function wordStretches(lines: string[], words: string, color: string): AnnotationColor[] {
  const out: AnnotationColor[] = []
  const want = cleanLyricLine(words).toLowerCase()
  lines.forEach((line, li) => {
    const text = cleanLyricLine(line)
    if (!want) {
      if (text) out.push({ line: li, from: 0, to: text.length, color })
      return
    }
    const lower = text.toLowerCase()
    for (let at = lower.indexOf(want); at >= 0; at = lower.indexOf(want, at + want.length)) {
      out.push({ line: li, from: at, to: at + want.length, color })
    }
  })
  return out
}

/** `colors` with `add` laid over them: whatever `add` covers takes its color (or none, for `clear`). */
function layColors(lines: string[], colors: readonly AnnotationColor[], add: readonly AnnotationColor[], clear = false): AnnotationColor[] {
  const out: AnnotationColor[] = []
  lines.forEach((line, li) => {
    const text = cleanLyricLine(line)
    const chars = new Array<string | undefined>(text.length).fill(undefined)
    for (const c of colors) if (c.line === li) chars.fill(c.color, c.from, Math.min(c.to, text.length))
    for (const c of add) if (c.line === li) chars.fill(clear ? undefined : c.color, c.from, Math.min(c.to, text.length))
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i]
      if (!c) continue
      const last = out[out.length - 1]
      if (last && last.line === li && last.color === c && last.to === i) last.to = i + 1
      else out.push({ line: li, from: i, to: i + 1, color: c })
    }
  })
  return out
}

function colorsText(a: LyricAnnotation): string {
  const lines = a.anchor_text.split('\n')
  const named = new Map(Object.entries(LYRIC_COLORS).map(([n, hex]) => [hex, n]))
  return (a.colors ?? []).map((c) => `${named.get(c.color) ?? c.color} "${cleanLyricLine(lines[c.line] ?? '').slice(c.from, c.to)}"`).join(', ')
}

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
  if (a.colors?.length) ctx.print(`    colors: ${colorsText(a)}`, 'plain')
  if (a.body) for (const l of a.body.split('\n')) ctx.print(`    ${l}`, 'plain')
}

function refresh(songId: number): void {
  void loadSongAnnotations(songId, true)
}

export const ANNOTATION_COMMANDS: TermCommand[] = [
  {
    name: 'annotations', group: 'Content',
    usage: 'annotations [<song>] [--lines] [--json]',
    description: `Community notes on a song's lyric lines: approved ones, plus your own waiting for review.\n  ${ANNOTATIONS_USAGE}\n  ${ANNOTATE_USAGE}\n  ${ANNOTATION_USAGE}`,
    covers: ['annotationsApi.getSongAnnotations', 'annotationsApi.getSongSimilarAnnotations'],
    complete: (before, partial) => completeSongs(before, partial),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const song = await songFor(rest.join(' '))
      const data = await getSongAnnotations(song.id, ctx.signal)
      if (asJson(ctx, bool.has('json'), data)) return
      const full = song.lyrics === undefined ? await getSongById(song.id) : song
      const lines = lyricLinesOf(full.lyrics, full.synced_lyrics)
      const placed = placeAnnotations(lines, data.results)
      // Lines that notes on other songs explain. A server without this lists none.
      const borrowed = (await getSongSimilarAnnotations(song.id, ctx.signal).catch(() => null))?.lines ?? []
      if (bool.has('lines')) {
        const elsewhere = new Set(borrowed.map((b) => lineKey(b.text)))
        if (!lines.length) ctx.print(`${song.name} has no lyrics`, 'dim')
        lines.forEach((l, i) => {
          if (!l.trim()) return
          const mark = placed.byLine.has(i) ? '*' : elsewhere.has(lineKey(l)) ? '+' : ' '
          ctx.print(`${String(i + 1).padStart(4)}${mark} ${l}`, placed.byLine.has(i) ? 'plain' : 'dim')
        })
        ctx.print('* has a note · + explained by a note on another song · annotate <song> <line#> -- <text>', 'dim')
        return
      }
      ctx.print(`${song.name} · ${data.results.length} note${data.results.length === 1 ? '' : 's'}`, 'plain')
      if (!data.results.length) ctx.print('no notes yet - annotations --lines, then annotate <line#> -- <text>', 'dim')
      for (const a of data.results) {
        const start = placed.startOf.get(a.id)
        const where = start == null ? 'lines changed' : a.span > 1 ? `lines ${start + 1}-${start + a.span}` : `line ${start + 1}`
        printNote(ctx, a, where)
      }
      if (borrowed.length) ctx.print('explained by notes on other songs:', 'plain')
      for (const b of borrowed) {
        ctx.print(`  ${b.text}`, 'plain')
        for (const n of b.notes) printNote(ctx, { ...n, anchor_text: markedLine(n.match) }, n.song?.name ?? `song ${n.song_id}`)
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
      const text = at < 0 ? '' : args.slice(at + 4).trim()
      const { rest, value } = parseArgs(at < 0 ? args : args.slice(0, at), ['span', 'color', 'words'])
      const color = value.has('color') ? lyricColorOf(value.get('color') ?? '') ?? fail(`unknown color: ${value.get('color')}`) : null
      if (!text && !color) fail(`write the note after --, or give --color\n  ${ANNOTATE_USAGE}`)
      if (value.has('words') && !color) fail('--words needs --color')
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
      const colors = color ? wordStretches(picked, value.get('words') ?? '', color) : []
      if (color && !colors.length) fail(`"${value.get('words')}" isn't in ${picked.length === 1 ? 'that line' : 'those lines'}`)
      const made = await postAnnotation(song.id, picked, start, text, colors)
      refresh(song.id)
      ctx.print(`#${made.id} ${made.status === 'approved' ? 'posted' : 'sent for review'} on ${song.name}`, 'ok')
    },
  },
  {
    name: 'annotation', group: 'Content',
    usage: 'annotation show|edit|rm|vote|unvote|similar <id> · pending · review <id> approve|reject [<note>]',
    description: `One lyric note: read, edit or delete your own, vote, and (trusted accounts) review the queue.\n  ${ANNOTATION_USAGE}`,
    covers: [
      'annotationsApi.getAnnotation', 'annotationsApi.editAnnotation', 'annotationsApi.deleteAnnotation',
      'annotationsApi.setAnnotationVoted', 'annotationsApi.getPendingAnnotations', 'annotationsApi.reviewAnnotation',
      'annotationsApi.getSimilarAnnotations',
    ],
    complete: (before, partial) => (before.length === 0 ? SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const m = /^(\S+)\s*([\s\S]*)$/.exec(args.trim())
      const sub = (m?.[1] ?? '').toLowerCase()
      const tail = m?.[2] ?? ''
      if (!SUBS.includes(sub)) fail(`usage:\n  ${ANNOTATION_USAGE}`)
      const signedIn = !!useStore.getState().account
      if (sub !== 'show' && sub !== 'similar' && !signedIn) fail('sign in first (login)')

      if (sub === 'show') {
        const { rest, bool } = parseArgs(tail)
        const a = await getAnnotation(idArg(rest[0], 'annotation show <id>'), ctx.signal)
        if (asJson(ctx, bool.has('json'), a)) return
        printNote(ctx, a, a.song?.name ?? `song ${a.song_id}`)
        return
      }

      if (sub === 'similar') {
        const { rest, bool } = parseArgs(tail)
        const arg = rest.join(' ').trim().replace(/^"([\s\S]*)"$/, '$1')
        if (!arg) fail('usage: annotation similar <id>|"<lines>" [--lines]')
        const note = /^\d+$/.test(arg) ? await getAnnotation(Number(arg), ctx.signal) : null
        const lines = note ? note.anchor_text.split('\n') : arg.split(' / ').map(cleanLyricLine).filter(Boolean)
        const data = await getSimilarAnnotations(
          lines, { songId: note?.song_id, exclude: note?.id, withLines: bool.has('lines'), limit: 20 }, ctx.signal,
        )
        if (asJson(ctx, bool.has('json'), data)) return
        if (!data.phrases.length) { ctx.print('nothing telling to match on - no other song shares a rare phrase with that', 'dim'); return }
        ctx.print(`matched on: ${data.phrases.join(', ')}`, 'plain')
        if (!data.notes.length) ctx.print('no notes on those phrases in other songs yet', 'dim')
        for (const a of data.notes) {
          printNote(ctx, { ...a, anchor_text: markedLine(a.match) }, a.song?.name ?? `song ${a.song_id}`)
        }
        if (data.lines?.length) {
          ctx.print('lines in other songs:', 'plain')
          for (const l of data.lines) ctx.print(`    ${l.song.name}: ${markedLine(l)}${l.also ? ` (+${l.also})` : ''}`, 'dim')
        }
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
        const a = await editAnnotation(id, { body: after })
        refresh(a.song_id)
        ctx.print(`#${a.id} saved${a.status === 'pending' ? ' · back in review' : ''}`, 'ok')
        return
      }

      if (sub === 'color') {
        const cm = /^(\S+)\s*([\s\S]*)$/.exec(after)
        if (!cm) fail('usage: annotation color <id> <color>|none ["<words>"]')
        const words = cm![2].trim().replace(/^"([\s\S]*)"$/, '$1')
        const clear = cm![1].toLowerCase() === 'none'
        const color = clear ? '' : lyricColorOf(cm![1]) ?? fail(`unknown color: ${cm![1]}`)
        const note = await getAnnotation(id, ctx.signal)
        if (!note.is_mine) fail('you can only color your own notes')
        const lines = note.anchor_text.split('\n')
        const add = wordStretches(lines, words, color as string)
        if (!add.length) fail(`"${words}" isn't in that note's lines`)
        const colors = clear && !words ? [] : layColors(lines, note.colors ?? [], add, clear)
        const a = await editAnnotation(id, { colors })
        refresh(a.song_id)
        ctx.print(`#${a.id} ${colors.length ? `colors: ${colorsText(a)}` : 'colors cleared'}${a.status === 'pending' ? ' · back in review' : ''}`, 'ok')
        return
      }

      if (sub === 'rm' || sub === 'delete') {
        const { bool } = parseArgs(after)
        const a = await getAnnotation(id, ctx.signal)
        if (!(await confirmAction(ctx, `Delete note #${id} on ${a.song?.name ?? 'this song'}?`, bool.has('y')))) return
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
