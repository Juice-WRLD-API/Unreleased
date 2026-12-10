import { useChatStore } from '../../store/chatStore'
import { useStore } from '../../store/useStore'
import { APP_VERSION } from '../appVersion'
import { formatListeningTime, joinPlayedSongs, buildListeningStats, prefsForPeriod, type ListeningPeriod, type RankedEntry } from '../listeningStats'
import { resolveStatsSongs, statsSongToTrack } from '../statsCatalog'
import { fetchSongChart, chartRangePhrase, rankMovement, type ChartRange } from '../songChartsApi'
import { loadAllSongsWithLyricsAbortable } from '../juicewrldApi'
import { termAccess, termUserName } from './access'
import { asJson, fail, parseArgs, profileLinkPadded, table, type TermCommand } from './types'
import { fetchListenBoard, type ListenBoardRange } from '../listeningLeaderboardApi'
import { getTermFullscreen, setTermFullscreen } from './fullscreenStore'
import { getTermTheme, setTermTheme, TERM_THEMES } from './themeStore'
import { openRunnerGame } from '../runnerGame'

// The unserious end of the terminal: system-info flexing, fortunes, a cow, and
// the commands that hand the screen over to something live (matrix rain, the
// visualizer, karaoke lyrics, the games). None of it touches data.

// ─── cowsay ───────────────────────────────────────────────────────────────────

function wrap(text: string, width: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > width) { out.push(line); line = '' }
      // A word longer than the bubble is cut rather than allowed to break it.
      let w = word
      while (w.length > width) { out.push(w.slice(0, width)); w = w.slice(width) }
      line = line ? `${line} ${w}` : w
    }
    out.push(line)
  }
  return out.length ? out : ['']
}

export function juicesayText(text: string): string {
  const lines = wrap(text.trim() || '...', 40)
  const width = Math.max(...lines.map((l) => l.length))
  const body = lines.length === 1
    ? [`< ${lines[0].padEnd(width)} >`]
    : lines.map((l, i) => {
      const [l1, r1] = i === 0 ? ['/', '\\'] : i === lines.length - 1 ? ['\\', '/'] : ['|', '|']
      return `${l1} ${l.padEnd(width)} ${r1}`
    })
  return [
    ` ${'_'.repeat(width + 2)}`,
    ...body,
    ` ${'-'.repeat(width + 2)}`,
    '        \\   .-------.',
    '         \\  |_______|',
    '            | JUICE |',
    '            |  (:)  |',
    '            |_______|',
  ].join('\n')
}

// A random line from a random song's lyrics, read from the catalogue the app
// already loads (5 minute cache) rather than shipped in the source.
async function randomLyricLine(signal?: AbortSignal): Promise<string> {
  const songs = (await loadAllSongsWithLyricsAbortable(signal)).filter((s) => s.lyrics && s.lyrics.trim())
  if (songs.length === 0) fail('juicesay: no lyrics in the catalogue')
  for (let attempt = 0; attempt < 10; attempt++) {
    const song = songs[Math.floor(Math.random() * songs.length)]
    const lines = song.lyrics!.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length >= 8 && l.length <= 120 && !/^[[(].*[\])]$/.test(l))
    if (lines.length) return `${lines[Math.floor(Math.random() * lines.length)]}\n- ${song.name}`
  }
  return fail('juicesay: could not find a lyric line')
}

// ─── neofetch ─────────────────────────────────────────────────────────────────

const LOGO = [
  '      .-""""""-.      ',
  '    .\'  .----.  \'.    ',
  '   /   /  __  \\   \\   ',
  '  |   |  /  \\  |   |  ',
  '  |   |  \\__/  |   |  ',
  '   \\   \\      /   /   ',
  '    \'.  \'----\'  .\'    ',
  '      \'-......-\'      ',
]

function uptime(): string {
  const s = Math.floor(performance.now() / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s % 60}s` : `${s}s`
}

function browserName(): string {
  const ua = navigator.userAgent
  if (/Electron\//.test(ua)) return `Electron ${/Electron\/(\S+)/.exec(ua)?.[1] ?? ''}`.trim()
  if (/Edg\//.test(ua)) return `Edge ${/Edg\/(\d+)/.exec(ua)?.[1] ?? ''}`.trim()
  if (/Firefox\//.test(ua)) return `Firefox ${/Firefox\/(\d+)/.exec(ua)?.[1] ?? ''}`.trim()
  if (/Chrome\//.test(ua)) return `Chrome ${/Chrome\/(\d+)/.exec(ua)?.[1] ?? ''}`.trim()
  if (/Safari\//.test(ua)) return 'Safari'
  return 'unknown browser'
}

function fetchText(): string {
  const s = useStore.getState()
  const cs = useChatStore.getState()
  const rooms = cs.servers.reduce((n, srv) => n + srv.channels.length, 0)
  const info: [string, string][] = [
    ['OS', `${navigator.platform || 'unknown'} · ${browserName()}`],
    ['Host', `Unreleased ${APP_VERSION}`],
    ['Uptime', uptime()],
    ['Shell', 'unreleased-term'],
    ['Theme', `${s.theme} · terminal ${getTermTheme().id}`],
    ['Resolution', `${window.innerWidth}x${window.innerHeight}`],
    ...(termAccess().chat ? [['Chat', `${cs.servers.length} server${cs.servers.length === 1 ? '' : 's'}, ${rooms} channels, ${cs.conversations.length} DMs`] as [string, string]] : []),
    ['Library', `${s.playlists.length} playlists · ${s.likedTrackIds.length} liked · queue ${s.queue.length}`],
    ['Playing', s.currentTrack ? `${s.isPlaying ? '▶' : '⏸'} ${s.currentTrack.title}` : 'nothing'],
  ]
  const head = `${termUserName()}@unreleased`
  const text = [head, '-'.repeat(head.length), ...info.map(([k, v]) => `${k}: ${v}`)]
  const rows = Math.max(LOGO.length, text.length)
  return Array.from({ length: rows }, (_, i) => `${LOGO[i] ?? ' '.repeat(LOGO[0].length)}  ${text[i] ?? ''}`).join('\n')
}

// ─── stats ────────────────────────────────────────────────────────────────────

function barRows(entries: RankedEntry[], limit: number): string[] {
  const top = entries.slice(0, limit)
  const max = Math.max(1, ...top.map((e) => e.plays))
  const width = Math.min(26, Math.max(...top.map((e) => e.label.length), 4))
  return top.map((e) => {
    const bar = '█'.repeat(Math.max(1, Math.round((e.plays / max) * 24)))
    return `  ${e.label.slice(0, width).padEnd(width)}  ${bar} ${e.plays}`
  })
}

const PERIODS = ['all', '7', '30']
const CHART_TABS = ['7d', '30d', 'all', 'liked']

// ─── the commands ─────────────────────────────────────────────────────────────

export const FUN_COMMANDS: TermCommand[] = [
  {
    name: 'neofetch', aliases: ['fetch'], group: 'Fun', usage: 'neofetch', description: 'System info, with a logo',
    run: (_a, ctx) => { ctx.print(fetchText()) },
  },
  {
    name: 'fortune', group: 'Fun', usage: 'fortune  ·  fortune | juicesay', description: 'A random line from a random song (pipe it into juicesay)',
    run: async (_a, ctx) => { ctx.print(await randomLyricLine(ctx.signal)) },
  },
  {
    name: 'juicesay', group: 'Fun', usage: 'juicesay [text]  ·  <command> | juicesay', description: 'A juice box says things (a random lyric line when you give it nothing)',
    run: async (args, ctx) => { ctx.print(juicesayText(args.trim() || await randomLyricLine(ctx.signal))) },
  },
  {
    name: 'termtheme', aliases: ['colors'], group: 'Fun', usage: 'termtheme [name]', description: 'List the terminal colour schemes, or switch to one',
    complete: (before, partial) => (before.length === 0 ? TERM_THEMES.map((t) => t.id).filter((id) => id.startsWith(partial.toLowerCase())) : []),
    run: (args, ctx) => {
      const want = args.trim()
      if (!want) {
        const now = getTermTheme().id
        ctx.print(TERM_THEMES.map((t) => `${t.id === now ? '*' : ' '} ${t.id.padEnd(8)} ${t.label}`).join('\n'))
        return
      }
      const set = setTermTheme(want) ?? fail(`no theme "${want}" (try: termtheme)`)
      ctx.print(`terminal theme: ${set.label}`, 'ok')
    },
  },
  {
    name: 'full', aliases: ['fullscreen'], group: 'App', usage: 'full', description: 'Fullscreen the site and hide the rest of the app so only the terminal shows. Run it again to bring it back',
    run: (_a, ctx) => {
      const next = !getTermFullscreen()
      setTermFullscreen(next)
      ctx.print(next ? 'fullscreen on - run full again to exit' : 'fullscreen off', 'dim')
    },
  },
  {
    name: 'runner', aliases: ['offline-run'], group: 'Fun', usage: 'runner',
    description: 'Offline Run, the little runner game the outage banner offers. Space jumps, down ducks, Esc leaves',
    run: (_a, ctx) => {
      openRunnerGame()
      ctx.print('Offline Run is open. Space or click to start, Esc to close.', 'dim')
    },
  },
  {
    name: 'matrix', group: 'Fun', usage: 'matrix', description: 'Digital rain. Any key leaves',
    run: (_a, ctx) => ctx.screen({ kind: 'matrix' }),
  },
  {
    name: 'visualizer', aliases: ['viz'], group: 'Fun', usage: 'visualizer', description: 'A live spectrum of whatever is playing. Any key leaves',
    run: (_a, ctx) => ctx.screen({ kind: 'visualizer' }),
  },
  {
    name: 'karaoke', aliases: ['lyrics'], group: 'Fun', usage: 'karaoke', description: 'The current song’s lyrics, following along (synced lyrics scroll with the song). q leaves',
    run: (_a, ctx) => {
      if (!useStore.getState().currentTrack) fail('nothing is playing')
      ctx.screen({ kind: 'karaoke' })
    },
  },
  {
    name: 'wordle', group: 'Fun', usage: 'wordle [daily | unlimited]', description: 'The song-title Wordle, in the terminal (same daily puzzle and saved progress as the page)',
    complete: (before, partial) => (before.length === 0 ? ['daily', 'unlimited'].filter((w) => w.startsWith(partial.toLowerCase())) : []),
    run: (args, ctx) => {
      const mode = args.trim().toLowerCase()
      if (mode && !['daily', 'unlimited', 'practice'].includes(mode)) fail('usage: wordle [daily | unlimited]')
      ctx.screen({ kind: 'wordle', unlimited: mode === 'unlimited' || mode === 'practice' })
    },
  },
  {
    name: 'heardle', group: 'Fun', usage: 'heardle', description: 'Name the song from a short clip (practice rounds, with the page’s settings)',
    run: (_a, ctx) => ctx.screen({ kind: 'heardle' }),
  },
  {
    name: 'watch', group: 'App', usage: 'watch [-n seconds] <command>  (quote a pipe: watch "users | head 5")', description: 'Re-run a command every few seconds on a live screen (default 2s). q leaves',
    run: (args, ctx) => {
      const m = /^(?:-n\s*(\d+(?:\.\d+)?)\s+)?([\s\S]+)$/.exec(args.trim())
      if (!m) fail('usage: watch [-n seconds] <command>')
      const seconds = Math.min(300, Math.max(1, m![1] ? Number(m![1]) : 2))
      const command = m![2].trim().replace(/^(["'])([\s\S]*)\1$/, '$2')
      if (/^watch\b/i.test(command)) fail('watch: no watching a watch')
      ctx.screen({ kind: 'watch', command, seconds })
    },
  },
  {
    name: 'charts', group: 'Content', usage: 'charts [7d | 30d | all | liked] [N] [--era <name>] [--play | --shuffle | --queue] [--json]',
    description: 'Most played songs across every listener (the Statistics page chart): plays, minutes, listeners and rank movement',
    covers: ['songChartsApi.fetchSongChart'],
    complete: (before, partial) => (before.length === 0 ? CHART_TABS.filter((p) => p.startsWith(partial)) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['era'])
      const tab = rest.find((w) => CHART_TABS.includes(w)) ?? '7d'
      const limit = Math.min(200, Math.max(1, Number(rest.find((w) => /^\d+$/.test(w))) || 20))
      const range: ChartRange = tab === 'liked' ? 'all' : tab as ChartRange
      const sort = tab === 'liked' ? 'likes' : 'plays'
      const chart = await fetchSongChart({ range, sort, era: value.get('era'), limit }, ctx.signal)
      if (asJson(ctx, bool.has('json'), chart)) return
      if (chart.songs.length === 0) { ctx.print('no songs in this chart', 'dim'); return }
      if (bool.has('play') || bool.has('shuffle') || bool.has('queue')) {
        const songs = await resolveStatsSongs(chart.songs.map((s) => s.id), () => undefined, () => false, ctx.signal)
        const tracks = chart.songs.map((s) => songs.get(s.id)).filter((s) => s?.path).map((s) => statsSongToTrack(s!))
        if (tracks.length === 0) fail('none of these songs have audio')
        const st = useStore.getState()
        if (bool.has('queue')) tracks.forEach((t) => st.addToQueue(t))
        else if (bool.has('shuffle')) void st.shufflePlay(tracks)
        else st.playTrack(tracks[0], tracks)
        ctx.print(`${bool.has('queue') ? 'queued' : bool.has('shuffle') ? 'shuffling' : 'playing'} ${tracks.length} songs`)
        return
      }
      const t = chart.totals
      const move = (m: number | 'new' | null): string => (m === null ? '' : m === 'new' ? 'new' : m === 0 ? '-' : m > 0 ? `+${m}` : `${m}`)
      ctx.print([
        sort === 'likes'
          ? `Most liked songs${chart.era ? ` from ${chart.era}` : ''}`
          : `${t.plays.toLocaleString()} plays · ${t.minutes.toLocaleString()} min · ${t.listeners.toLocaleString()} listeners · ${t.songs.toLocaleString()} songs ${chartRangePhrase(range)}${chart.era ? ` (${chart.era})` : ''}`,
        '',
        table([
          ['#', '', 'song', 'era', sort === 'likes' ? 'likes' : 'plays', 'min', 'listeners'],
          ...chart.songs.map((s) => [String(s.rank), move(rankMovement(s, range, sort)), s.name, s.era_name, (sort === 'likes' ? s.likes : s.plays).toLocaleString(), s.minutes.toLocaleString(), s.listeners.toLocaleString()]),
        ], 36),
      ].join('\n'))
    },
  },
  {
    name: 'stats', group: 'Library', usage: 'stats [all | 7 | 30] [N]', description: 'Your listening stats as bar charts: top songs, eras, categories, collaborators',
    complete: (before, partial) => (before.length === 0 ? PERIODS.filter((p) => p.startsWith(partial)) : []),
    run: async (args, ctx) => {
      const words = args.trim().split(/\s+/).filter(Boolean)
      const period = (words.find((w) => PERIODS.includes(w)) ?? 'all') as ListeningPeriod
      const limit = Math.min(30, Math.max(3, Number(words.find((w) => /^\d+$/.test(w) && !PERIODS.includes(w))) || 10))
      const plays = useStore.getState().listeningPlays
      if (plays.length === 0) { ctx.print('nothing played yet', 'dim'); return }
      const prefs = prefsForPeriod(plays, period, useStore.getState().songPrefs)
      if (prefs.length === 0) { ctx.print(`no plays in the last ${period} days`, 'dim'); return }
      ctx.print(`reading ${prefs.length} played songs…`, 'dim')
      const songs = await resolveStatsSongs(prefs.map((p) => p.song), () => undefined, () => false, ctx.signal)
      const stats = buildListeningStats(joinPlayedSongs(prefs, songs))
      const top = stats.played.slice(0, limit)
      const topMax = Math.max(1, top[0]?.playcount ?? 1)
      const width = Math.min(32, Math.max(...top.map((p) => p.song.name.length), 4))
      ctx.print([
        `${period === 'all' ? 'All time' : `Last ${period} days`}: ${stats.totalPlays} plays · ${stats.distinctSongs} songs · ${formatListeningTime(stats.totalSeconds)}`,
        '',
        'Top songs',
        ...top.map((p) => `  ${p.song.name.slice(0, width).padEnd(width)}  ${'█'.repeat(Math.max(1, Math.round((p.playcount / topMax) * 24)))} ${p.playcount}`),
        '',
        'Eras',
        ...barRows(stats.eras, 6),
        '',
        'Categories',
        ...barRows(stats.categories, 5),
        ...(stats.collaborators.length ? ['', 'Collaborators', ...barRows(stats.collaborators, 5)] : []),
      ].join('\n'))
    },
  },
  {
    name: 'listeners', aliases: ['toplisteners'], group: 'Library', usage: 'listeners [week | month | all] [N] [--json]',
    description: 'The listening leaderboard from Wrapped: who played the most this week, in 30 days or all time, and where you stand. Only public play histories are listed',
    covers: ['listeningLeaderboardApi.fetchListenBoard'],
    complete: (before, partial) => (before.length === 0 ? ['week', 'month', 'all'].filter((p) => p.startsWith(partial)) : []),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const range = (rest.find((w) => w === 'week' || w === 'month' || w === 'all') ?? 'week') as ListenBoardRange
      const limit = Math.min(100, Math.max(1, Number(rest.find((w) => /^\d+$/.test(w))) || 20))
      const board = await fetchListenBoard(range, limit)
      if (asJson(ctx, bool.has('json'), board)) return
      const phrase = range === 'week' ? 'this week' : range === 'month' ? 'in the last 30 days' : 'all time'
      if (board.entries.length === 0) ctx.print(`nobody on the board ${phrase} yet`, 'dim')
      else {
        const width = Math.min(24, Math.max(...board.entries.map((e) => e.display_name.length), 4))
        ctx.print(`Top listeners ${phrase} (${board.total} listed)`)
        ctx.print(table(board.entries.map((e) => [
          `#${e.rank}`, profileLinkPadded(e.user_id, e.display_name.slice(0, width), width), `${e.plays} plays`, `${e.songs} songs`,
        ])))
      }
      const me = board.me
      if (!me) { ctx.print('sign in with login to see where you rank', 'dim'); return }
      if (me.plays === 0) { ctx.print(`you haven't played anything ${phrase}`, 'dim'); return }
      ctx.print(me.listed
        ? `you: #${me.rank} with ${me.plays} plays`
        : `you'd be #${me.rank} with ${me.plays} plays; your history is private (set public-history on to join)`, 'dim')
    },
  },
]
