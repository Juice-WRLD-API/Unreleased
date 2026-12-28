import { CLIP_MOST, clipSpan, startLines } from '../../desktop/clip/job'
import { lyricLineNow } from '../desktopBridge'
import { formatBytes } from '../format'
import {
  canClip, cancelLyricClip, clipLineAt, clipLinesOf, lyricClipState, makeLyricClip, openClipOfPlaying, openMadeClip, saveLyricClip, watchLyricClip, type ClipSong,
} from '../lyricClip'
import { isLrcFormat } from '../lyrics'
import { useVizStore } from '../../store/vizStore'
import { clock, fail, parseArgs, type TermCommand } from './types'

// Lyric clips (Share lyrics → Video): the same lines, options and video as the dialog's.
const SUBCOMMANDS = ['lines', 'open', 'save', 'cancel', 'status']

function playingSong(): ClipSong & { lineIndex?: number | null } {
  const now = lyricLineNow()
  if (!now) return fail('play a song with lyrics first')
  if (!isLrcFormat(now.rawLyrics)) return fail('this song\'s lyrics aren\'t timed, so a clip has nothing to follow')
  if (!canClip(now)) return fail('lyric clips are made in the desktop app')
  return now
}

export const LYRIC_CLIP_COMMANDS: TermCommand[] = [
  {
    name: 'lyricclip', aliases: ['lyricvideo'], group: 'Player',
    usage: 'lyricclip [<line> | <from>-<to>] [--cover] [--no-info] [--save] · lyricclip lines|open|save|cancel|status',
    description: `Make a vertical video of the playing song's lyrics in JWA Lyrics, with the song in it (desktop app). Alone it takes the next few lines from the one being sung; lines numbers them, then lyricclip 12-16 takes those, up to ${CLIP_MOST} seconds. --cover leaves out the visualizer, --no-info the cover and title. save asks where to keep it, open shows it in the dialog. Ctrl+C stops it`,
    covers: ['lyricClip.makeLyricClip', 'lyricClip.openClipOfPlaying'],
    complete: (before, partial) => (before.length === 0 ? SUBCOMMANDS.filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args, [])
      const sub = (rest[0] ?? '').toLowerCase()
      const save = async (): Promise<void> => {
        const { made } = lyricClipState()
        if (!made) return fail('no clip made yet - lyricclip makes one')
        const to = await saveLyricClip(made)
        ctx.print(to ? `saved to ${to}` : 'not saved', to ? 'ok' : 'dim')
      }
      if (sub === 'save') return save()
      if (sub === 'cancel') {
        if (!lyricClipState().making) return fail('no clip is being made')
        cancelLyricClip()
        ctx.print('canceled', 'ok')
        return
      }
      if (sub === 'status') {
        const { making, made, error } = lyricClipState()
        ctx.print(making ? `${making.request.song.title}: ${making.stage}, ${Math.round(making.share * 100)}%` : made ? `${made.request.song.title}: ready, ${Math.round(made.seconds)} s, ${formatBytes(made.bytes)}` : error ? `the last one failed: ${error}` : 'no clip made yet', 'dim')
        return
      }
      if (sub === 'open') {
        // The clip that's made or on its way, else one to make of the song playing.
        if (!(await openMadeClip())) { playingSong(); await openClipOfPlaying() }
        ctx.print('share lyrics opened', 'ok')
        return
      }
      const song = playingSong()
      const lines = clipLinesOf(song)
      if (sub === 'lines') {
        lines.forEach((l, i) => ctx.print(`${String(i + 1).padStart(3)}  ${clock(l.time).padStart(5)}  ${l.text}`))
        return
      }
      let range = startLines(lines, song.lineIndex != null ? clipLineAt(song, lines, song.lineIndex) : 0)
      if (sub) {
        const asked = sub.match(/^(\d+)(?:-(\d+))?$/)
        if (!asked) return fail('which lines? lyricclip lines numbers them, then lyricclip 12-16')
        range = [Number(asked[1]) - 1, Number(asked[2] ?? asked[1]) - 1]
        if (range[0] < 0 || range[1] >= lines.length || range[1] < range[0]) return fail(`lines go from 1 to ${lines.length}`)
      }
      const { from, to } = clipSpan(lines, range[0], range[1])
      if (to - from > CLIP_MOST) return fail(`that's ${Math.round(to - from)} seconds - a clip can be ${CLIP_MOST} at most`)
      ctx.print(`"${song.title}", lines ${range[0] + 1}-${range[1] + 1}, ${Math.round(to - from)} s (Ctrl+C stops it)`, 'dim')
      const stopWatching = watchLyricClip()
      ctx.signal.addEventListener('abort', cancelLyricClip, { once: true })
      let told = 0
      const timer = window.setInterval(() => {
        const { making } = lyricClipState()
        const part = making?.stage === 'drawing' ? Math.floor(making.share * 4) : 0
        if (part > told && part < 4) { told = part; ctx.print(`${part * 25}%`, 'dim') }
      }, 500)
      try {
        const made = await makeLyricClip({ song, first: range[0], last: range[1], options: { scene: !bool.has('cover') && useVizStore.getState().activeMode !== 'none', info: !bool.has('no-info') } })
        if (!made) { ctx.print('canceled', 'dim'); return }
        ctx.print(`made: ${Math.round(made.seconds)} s, ${formatBytes(made.bytes)}. lyricclip save keeps it, lyricclip open shows it`, 'ok')
      } finally {
        window.clearInterval(timer)
        ctx.signal.removeEventListener('abort', cancelLyricClip)
        stopWatching()
      }
      if (bool.has('save')) await save()
    },
  },
]
