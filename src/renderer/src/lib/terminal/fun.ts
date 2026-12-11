import { useChatStore } from '../../store/chatStore'
import { useStore } from '../../store/useStore'
import { APP_VERSION } from '../appVersion'
import { formatListeningTime, joinPlayedSongs, buildListeningStats, prefsForPeriod, type ListeningPeriod, type RankedEntry } from '../listeningStats'
import { resolveStatsSongs, statsSongToTrack } from '../statsCatalog'
import {
  fetchSongChart, fetchAlbumChart, fetchProducerChart, fetchExternalChart, chartRangePhrase, rankMovement,
  type ChartRange, type ChartCategory, type ExternalChartKind,
} from '../songChartsApi'
import { getTopRated, formatStars } from '../ratingsApi'
import { buildListeningDna, busiest, dnaCounts, dnaPeriodLabel, partOfDay, WEEKDAY_NAMES, type DnaPeriod } from '../listeningDna'
import { dnaCardBlob, dnaCardFileName } from '../dnaCard'
import { useGrailsStore } from '../../store/grailsStore'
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
const CHART_LISTS = ['songs', 'plays', 'liked', 'rated', 'everywhere', 'lastfm', 'albums', 'producers']
const CHART_RANGES_T = ['7d', '30d', 'all']
const DNA_PERIOD_WORDS: string[] = ['7', '30', 'month', 'year', 'all']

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
    name: 'charts', group: 'Content',
    usage: 'charts [songs | liked | rated | everywhere | lastfm | albums | producers] [7d | 30d | all] [N] [--era <name>] [--status <category>] [--play | --shuffle | --queue] [--json]',
    description: 'The Charts page from the command line: most played (plays, minutes, listeners, movement), liked, best rated, plays everywhere, Last.fm, top albums and producers',
    covers: ['songChartsApi.fetchSongChart', 'songChartsApi.fetchAlbumChart', 'songChartsApi.fetchProducerChart', 'songChartsApi.fetchExternalChart', 'ratingsApi.getTopRated'],
    complete: (before, partial) => (before.length <= 1 ? [...CHART_LISTS, ...CHART_RANGES_T].filter((p) => p.startsWith(partial)) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['era', 'status', 'range', 'list'])
      const listWord = (value.get('list') ?? rest.find((w) => CHART_LISTS.includes(w)) ?? 'songs').toLowerCase()
      if (!CHART_LISTS.includes(listWord)) fail(`unknown list "${listWord}" (${CHART_LISTS.join(', ')})`)
      const list = listWord === 'plays' ? 'songs' : listWord
      const rangeWord = (value.get('range') ?? rest.find((w) => CHART_RANGES_T.includes(w)) ?? '7d').toLowerCase()
      if (!CHART_RANGES_T.includes(rangeWord)) fail('range is 7d, 30d or all')
      const range = rangeWord as ChartRange
      const status = value.get('status')?.toLowerCase().replace(/s$/, '').replace(/^session$|^recording$/, 'recording_session').replace(/^leak$/, 'unreleased') as ChartCategory | undefined
      if (status && !['released', 'unreleased', 'unsurfaced', 'recording_session'].includes(status)) fail('status is released, unreleased, unsurfaced or recording_session')
      const era = value.get('era')
      const limit = Math.min(200, Math.max(1, Number(rest.find((w) => /^\d+$/.test(w))) || 20))
      const q = { range, era, category: status, limit }
      const where = `${era ? ` from ${era}` : ''}${status ? ` (${status.replace('_', ' ')})` : ''}`
      const move = (m: number | 'new' | null): string => (m === null ? '' : m === 'new' ? 'new' : m === 0 ? '-' : m > 0 ? `+${m}` : `${m}`)
      const moveOf = (rank: number, prev: number | null): string => move(range === 'all' ? null : prev == null ? 'new' : prev - rank)

      if (list === 'albums') {
        const chart = await fetchAlbumChart({ ...q, limit: Math.min(100, limit) }, ctx.signal)
        if (asJson(ctx, bool.has('json'), chart)) return
        if (chart.albums.length === 0) { ctx.print('no album plays in this range', 'dim'); return }
        ctx.print([`Top albums ${chartRangePhrase(range)}${where}`, '', table([
          ['#', '', 'album', 'type', 'plays', 'listeners'],
          ...chart.albums.map((a) => [String(a.rank), moveOf(a.rank, a.previous_rank), a.title, a.type, a.plays.toLocaleString(), a.listeners.toLocaleString()]),
        ], 40)].join('\n'))
        return
      }
      if (list === 'producers') {
        const chart = await fetchProducerChart({ ...q, limit: Math.min(100, limit) }, ctx.signal)
        if (asJson(ctx, bool.has('json'), chart)) return
        if (chart.producers.length === 0) { ctx.print('no producer credits in this range', 'dim'); return }
        ctx.print([`Top producers ${chartRangePhrase(range)}${where}`, '', table([
          ['#', '', 'producer', 'songs', 'plays', 'listeners'],
          ...chart.producers.map((p) => [String(p.rank), moveOf(p.rank, p.previous_rank), p.name, String(p.songs), p.plays.toLocaleString(), p.listeners.toLocaleString()]),
        ], 40)].join('\n'))
        return
      }

      // Song lists: one shape for printing and playing.
      let heading = ''
      let rows: { id: number; cells: string[] }[] = []
      let header: string[] = []
      let raw: unknown
      if (list === 'songs' || list === 'liked') {
        const sort = list === 'liked' ? 'likes' : 'plays'
        const r = list === 'liked' ? 'all' : range
        const chart = await fetchSongChart({ ...q, range: r, sort }, ctx.signal)
        raw = chart
        const t = chart.totals
        heading = sort === 'likes'
          ? `Most liked songs${where}`
          : `${t.plays.toLocaleString()} plays · ${t.minutes.toLocaleString()} min · ${t.listeners.toLocaleString()} listeners · ${t.songs.toLocaleString()} songs ${chartRangePhrase(r)}${where}`
        header = ['#', '', 'song', 'era', sort === 'likes' ? 'likes' : 'plays', 'min', 'listeners']
        rows = chart.songs.map((s) => ({ id: s.id, cells: [String(s.rank), move(rankMovement(s, r, sort)), s.name, s.era_name, (sort === 'likes' ? s.likes : s.plays).toLocaleString(), s.minutes.toLocaleString(), s.listeners.toLocaleString()] }))
      } else if (list === 'rated') {
        const top = await getTopRated({ minCount: 5, limit, era, category: status, signal: ctx.signal })
        raw = top
        heading = `Best rated${where} (at least ${top.min_count} ratings, weighted toward the overall average of ${top.mean.toFixed(2)})`
        header = ['#', 'song', 'era', 'stars', 'ratings']
        rows = top.results.map((r) => ({ id: r.song.id, cells: [String(r.rank), r.song.name, r.song.era ?? '', formatStars(r.rating_avg), String(r.rating_count)] }))
      } else {
        const chart = await fetchExternalChart(list as ExternalChartKind, { era, category: status, limit }, ctx.signal)
        raw = chart
        heading = `${list === 'lastfm' ? 'Last.fm scrobbles' : 'Plays everywhere (here + YouTube + Last.fm)'}${where}${chart.fetched_at ? ` · counts from ${new Date(chart.fetched_at).toLocaleDateString()}` : ' · not fetched yet'}`
        const n = (v?: { count: number } | undefined): string => (v ? v.count.toLocaleString() : '-')
        header = list === 'lastfm' ? ['#', 'song', 'era', 'scrobbles', 'listeners'] : ['#', 'song', 'era', 'total', 'here', 'youtube', 'last.fm']
        rows = chart.songs.map((s) => ({
          id: s.id,
          cells: list === 'lastfm'
            ? [String(s.rank), s.name, s.era_name, s.total.toLocaleString(), s.sources.lastfm?.listeners?.toLocaleString() ?? '-']
            : [String(s.rank), s.name, s.era_name, s.total.toLocaleString(), n(s.sources.app), n(s.sources.youtube), n(s.sources.lastfm)],
        }))
      }
      if (asJson(ctx, bool.has('json'), raw)) return
      if (rows.length === 0) { ctx.print('no songs in this chart', 'dim'); return }
      if (bool.has('play') || bool.has('shuffle') || bool.has('queue')) {
        const songs = await resolveStatsSongs(rows.map((s) => s.id), () => undefined, () => false, ctx.signal)
        const tracks = rows.map((s) => songs.get(s.id)).filter((s) => s?.path).map((s) => statsSongToTrack(s!))
        if (tracks.length === 0) fail('none of these songs have audio')
        const st = useStore.getState()
        if (bool.has('queue')) tracks.forEach((t) => st.addToQueue(t))
        else if (bool.has('shuffle')) void st.shufflePlay(tracks)
        else st.playTrack(tracks[0], tracks)
        ctx.print(`${bool.has('queue') ? 'queued' : bool.has('shuffle') ? 'shuffling' : 'playing'} ${tracks.length} songs`)
        return
      }
      ctx.print([heading, '', table([header, ...rows.map((r) => r.cells)], 36)].join('\n'))
    },
  },
  {
    name: 'dna', group: 'Library', usage: 'dna [7 | 30 | month | year | all] [--json]  ·  dna card [period]',
    description: 'Your listening DNA from Wrapped: eras, how deep you dig, top songs, habits and the tags you earned (private); `dna card` saves the share image',
    complete: (before, partial) => (before.length === 0 ? ['card', ...DNA_PERIOD_WORDS] : before[0] === 'card' && before.length === 1 ? DNA_PERIOD_WORDS : []).filter((p) => p.startsWith(partial)),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const card = rest[0] === 'card'
      const word = (card ? rest[1] : rest[0]) ?? 'month'
      const period = (word === '30d' ? '30' : word === '7d' ? '7' : word) as DnaPeriod
      if (!DNA_PERIOD_WORDS.includes(period)) fail('period is 7, 30, month, year or all')
      const st = useStore.getState()
      const counts = dnaCounts(st.listeningPlays, 'all', st.songPrefs)
      if (counts.size === 0) { ctx.print('nothing played yet', 'dim'); return }
      ctx.print(`reading ${counts.size} played songs…`, 'dim')
      const songs = await resolveStatsSongs([...counts.keys()], () => undefined, () => false, ctx.signal)
      const grails = useGrailsStore.getState()
      const dna = buildListeningDna({ period, events: st.listeningPlays, songPrefs: st.songPrefs, songs, grailCount: grails.mineLoaded ? Object.keys(grails.grailed).length : null })
      if (card) {
        if (dna.plays === 0) fail(`no plays for ${dnaPeriodLabel(period).toLowerCase()}`)
        const name = st.account && st.account.username_chosen !== false ? st.account.username : null
        const blob = await dnaCardBlob(dna, { name })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = dnaCardFileName(dna)
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
        ctx.print(`saved ${dnaCardFileName(dna)} (1080x1350)`)
        return
      }
      if (asJson(ctx, bool.has('json'), { ...dna, top: dna.top.map((t) => ({ id: t.song.id, name: t.song.name, plays: t.plays })) })) return
      if (dna.plays === 0) { ctx.print(`no plays for ${dnaPeriodLabel(period).toLowerCase()}`, 'dim'); return }
      const pct = (x: number): string => `${Math.round(x * 100)}%`.padStart(4)
      const bar = (x: number): string => '█'.repeat(Math.max(1, Math.round(x * 24)))
      const h = dna.habits
      ctx.print([
        `${dnaPeriodLabel(period)}: ${dna.plays.toLocaleString()} plays · ${dna.songs.toLocaleString()} songs · ${formatListeningTime(dna.seconds)}`,
        '',
        'Eras',
        ...dna.eras.slice(0, 6).map((e) => `  ${e.label.slice(0, 14).padEnd(14)} ${pct(e.share)} ${bar(e.share)}`),
        '',
        'Depth',
        ...dna.depth.map((d) => `  ${d.label.padEnd(14)} ${pct(d.share)} ${d.plays ? bar(d.share) : ''}`),
        '',
        'Top songs',
        ...dna.top.slice(0, 5).map((t, i) => `  ${i + 1}. ${t.song.name} (${t.plays})`),
        ...(h.timedPlays ? ['', `Habits: mostly ${partOfDay(busiest(h.hours))} listening, ${WEEKDAY_NAMES[busiest(h.weekdays)]}s most · longest streak ${h.longestStreak} days · current ${h.currentStreak}`] : []),
        '',
        dna.tags.length ? 'Tags' : 'No tags yet',
        ...dna.tags.map((t) => `  ${t.label}: ${t.why}`),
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
