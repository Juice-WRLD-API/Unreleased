import {
  checkGamePick, fetchGameDaily, fetchGameLeaderboard, fetchGamePool, fetchGamesSummary, fetchMyGameResults,
  fetchVersusLeaderboard, joinVersusQueue, leaveVersusQueue, submitGameResult,
  type GameApiId, type GameDaily, type GameMode, type GamePool, type GameRound, type LeaderboardRange, type VersusGame,
} from '../gamesApi'
import {
  BUYIN_ROUNDS, GAME_DEFS, buyinPoints, formatDay, formatUsd, gameShareText, isRight, leakGap, loadDailyProgress,
  nextLocalRound, recordLocalResult, runOver, runScore, saveDailyProgress, unlimitedRounds,
  type LocalRound, type PlayedRound,
} from '../catalogueGames'
import { buildStreamUrl } from '../juicewrldApi'
import { copyText } from '../clipboard'
import { shareOrigin } from '../platform'
import { useStore } from '../../store/useStore'
import { asJson, fail, parseArgs, table, type TermCommand, type TermCtx } from './types'

// HiLo, Leaked First, Beat Credit and Buy-In played as text, with the same
// daily round, saved progress and leaderboard as their pages
// (docs/34-games.md). `games` is the summary, leaderboards and the 1v1 queue.

const st = (): ReturnType<typeof useStore.getState> => useStore.getState()

interface Run {
  mode: 'daily' | 'unlimited'
  daily: GameDaily | null
  pool: GamePool | null
  local: LocalRound[]
  played: PlayedRound[]
  used: Set<number>
  finished: boolean
}

const runs = new Map<GameApiId, Run>()

const totalOf = (game: GameApiId, run: Run): number =>
  run.mode === 'daily' ? run.daily?.total ?? 0 : game === 'buyin' ? BUYIN_ROUNDS : Number.POSITIVE_INFINITY

const roundAt = (run: Run, i: number): GameRound | null =>
  run.mode === 'daily' ? run.daily?.rounds[i] ?? null : run.local[i]?.round ?? null

function describe(game: GameApiId, run: Run, i: number): string {
  const r = roundAt(run, i)
  if (!r) return '(no round)'
  const head = run.mode === 'daily' ? `${GAME_DEFS[game].label} #${run.daily?.number} · round ${i + 1}` : `${GAME_DEFS[game].label} · round ${i + 1}`
  if ('a' in r) {
    const line = (k: 'a' | 'b', s: typeof r.a): string => `  ${k}) ${s.name}${s.era ? `  [${s.era}]` : ''}`
    const q = game === 'hilo' ? 'more plays?' : `surfaced first? (${leakGap(i).label.toLowerCase()})`
    return `${head} · ${q}\n${line('a', r.a)}\n${line('b', r.b)}\npick: ${cmdName(game)} a|b${game === 'hilo' ? ` · hear one: ${cmdName(game)} play a|b` : ''}`
  }
  if ('song' in r) {
    return `${head} · who produced ${r.song.name}${r.song.era ? ` [${r.song.era}]` : ''}?\n${r.options.map((o, n) => `  ${n + 1}) ${o}`).join('\n')}\npick: ${cmdName(game)} 1-4${r.song.has_audio ? ` · hear it: ${cmdName(game)} play` : ''}`
  }
  const when = r.buy.ended_on ?? r.buy.started_on
  return `${head} of ${BUYIN_ROUNDS} · listed goal of "${r.buy.title}"${when ? ` (${formatDay(when)})` : ''}?${r.buy.songs.length ? `\n  songs: ${r.buy.songs.map((s) => s.name).join(', ')}` : ''}\nguess: ${cmdName(game)} <dollars>`
}

function revealLine(game: GameApiId, r: GameRound, p: PlayedRound): string {
  const mark = game === 'buyin' ? `+${p.points ?? 0}` : p.correct ? '✓ right' : '✗ wrong'
  if ('a' in r) {
    const v = (k: 'a' | 'b'): string => (game === 'hilo' ? `${Number(p.answer.reveal[k]).toLocaleString('en-US')} plays` : formatDay(String(p.answer.reveal[k])))
    return `${mark} · ${r.a.name}: ${v('a')} · ${r.b.name}: ${v('b')}`
  }
  if ('song' in r) return `${mark} · ${p.answer.reveal.producer}`
  return `${mark} · listed goal ${formatUsd(Number(p.answer.answer))}, you said ${formatUsd(p.pick)}`
}

const CMD: Record<GameApiId, string> = { hilo: 'hilo', leaks: 'leakedfirst', beats: 'beatcredit', buyin: 'buyin' }
const cmdName = (game: GameApiId): string => CMD[game]

async function start(game: GameApiId, mode: 'daily' | 'unlimited', ctx: TermCtx): Promise<Run> {
  if (mode === 'daily') {
    const daily = await fetchGameDaily(game)
    let played: PlayedRound[] = []
    if (daily.me) {
      played = (daily.me.details.picks ?? []).map((pick, i) => {
        const n = Number(pick)
        const answer = daily.me!.answers[i]
        return { pick: n, answer, correct: isRight(game, n, answer), points: game === 'buyin' ? buyinPoints(n, Number(answer.answer)) : undefined }
      })
    } else {
      played = loadDailyProgress(game, daily.day)?.played ?? []
    }
    const run: Run = { mode, daily, pool: null, local: [], played, used: new Set(), finished: !!daily.me }
    runs.set(game, run)
    return run
  }
  const pool = await fetchGamePool(game)
  const run: Run = { mode, daily: null, pool, local: [], played: [], used: new Set(), finished: false }
  const first = nextLocalRound(pool, 0, run.used)
  if (!first) fail('not enough data for this game yet')
  run.local.push(first!)
  runs.set(game, run)
  void ctx
  return run
}

async function finish(game: GameApiId, run: Run, ctx: TermCtx): Promise<void> {
  if (run.finished) return
  run.finished = true
  const score = runScore(game, run.played)
  const day = run.daily?.day ?? new Date().toISOString().slice(0, 10)
  recordLocalResult(game, run.mode, score, day)
  if (run.daily) saveDailyProgress(game, { day: run.daily.day, played: run.played })
  const unit = game === 'buyin' ? `${score}/${BUYIN_ROUNDS * 100} points` : `streak ${score}`
  if (!st().account) { ctx.print(`over: ${unit} (sign in with login to put it on the leaderboard)`, 'ok'); return }
  try {
    const res = run.mode === 'daily' && run.daily
      ? await submitGameResult({ game, mode: 'daily', day: run.daily.day, picks: run.played.map((p) => p.pick) })
      : await submitGameResult({ game, mode: 'unlimited', rounds: unlimitedRounds(game, run.local, run.played) })
    if (run.daily) saveDailyProgress(game, { day: run.daily.day, played: run.played, submitted: true })
    ctx.print(`over: ${unit}${res.rank ? ` · #${res.rank} today` : ''}${res.streak ? ` · ${res.streak} day streak` : ''} · ${cmdName(game)} share`, 'ok')
  } catch (e) {
    run.finished = false
    ctx.print(`over: ${unit} · not saved (${(e as Error).message}); try ${cmdName(game)} status`, 'error')
  }
}

let clip: HTMLAudioElement | null = null
function playClip(path: string): void {
  clip?.pause()
  const a = new Audio(buildStreamUrl(path))
  clip = a
  a.onloadedmetadata = () => { if (a.duration > 20) a.currentTime = Math.min(45, a.duration * 0.33) }
  if (st().isPlaying) st().setIsPlaying(false)
  void a.play()
  window.setTimeout(() => { if (clip === a) a.pause() }, 9000)
}

function parsePick(game: GameApiId, run: Run, word: string): number {
  const r = roundAt(run, run.played.length)
  if (!r) fail('no round open')
  const w = word.toLowerCase()
  if (game === 'hilo' || game === 'leaks') {
    if (w === 'a' || w === '1') return 0
    if (w === 'b' || w === '2') return 1
    return fail(`pick a or b (${cmdName(game)} a)`)
  }
  if (game === 'beats') {
    const opts = (r as { options: string[] }).options
    const n = Number(w)
    if (Number.isInteger(n) && n >= 1 && n <= opts.length) return n - 1
    const i = opts.findIndex((o) => o.toLowerCase().startsWith(w))
    return i >= 0 ? i : fail('pick 1-4 or the start of a producer\'s name')
  }
  const amount = Number(word.replace(/[$,]/g, '').replace(/k$/i, '000'))
  return amount > 0 ? Math.round(amount) : fail('guess a dollar amount, e.g. buyin 1500 or buyin 2k')
}

function makeGameCommand(game: GameApiId): TermCommand {
  const name = cmdName(game)
  const def = GAME_DEFS[game]
  const pickUsage = game === 'buyin' ? '<dollars>' : game === 'beats' ? '1-4' : 'a|b'
  return {
    name, group: 'Fun',
    usage: `${name} [daily|unlimited] · ${name} ${pickUsage}${game === 'hilo' || game === 'beats' ? ` · ${name} play${game === 'hilo' ? ' a|b' : ''}` : ''} · ${name} status · share · board [day|week|all] [--unlimited] · open`,
    description: `${def.label}: ${def.blurb} Same daily round and leaderboard as the page`,
    covers: ['gamesApi.fetchGameDaily', 'gamesApi.fetchGamePool', 'gamesApi.checkGamePick', 'gamesApi.submitGameResult', 'gamesApi.fetchGameLeaderboard'],
    complete: (before, partial) => {
      if (before.length) return before[0] === 'board' ? ['day', 'week', 'all', '--unlimited'].filter((v) => v.startsWith(partial)) : []
      const words = ['daily', 'unlimited', 'status', 'share', 'board', 'open', ...(game === 'buyin' ? [] : game === 'beats' ? ['1', '2', '3', '4', 'play'] : ['a', 'b']), ...(game === 'hilo' ? ['play'] : [])]
      return words.filter((v) => v.startsWith(partial.toLowerCase()))
    },
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const sub = (rest.shift() ?? '').toLowerCase()
      if (sub === 'open') { st().setActiveView(def.view); return }
      if (sub === 'board') {
        const range = (['day', 'week', 'all'].includes(rest[0]) ? rest[0] : 'day') as LeaderboardRange
        const mode: GameMode = bool.has('unlimited') ? 'unlimited' : 'daily'
        const res = await fetchGameLeaderboard(game, range, mode)
        if (asJson(ctx, bool.has('json'), res)) return
        ctx.print(`${def.label} · ${mode} · ${range}\n${res.entries.length ? table(res.entries.slice(0, 25).map((e) => [`#${e.rank}`, e.display_name, String(e.score), e.streak > 1 ? `${e.streak}d` : ''])) : '(no scores yet)'}${res.me ? `\nyou: #${res.me.rank} · ${res.me.score}` : ''}`)
        return
      }
      if (sub === 'daily' || sub === 'unlimited' || (sub === '' && !runs.get(game))) {
        const run = await start(game, sub === 'unlimited' ? 'unlimited' : 'daily', ctx)
        const total = totalOf(game, run)
        if (runOver(game, run.played, total)) {
          ctx.print(`${def.label} #${run.daily?.number}: already played today (${game === 'buyin' ? `${runScore(game, run.played)} points` : `streak ${runScore(game, run.played)}`}). ${name} unlimited to keep going`, 'dim')
          if (!run.finished) await finish(game, run, ctx)
          return
        }
        ctx.print(describe(game, run, run.played.length))
        return
      }
      const run = runs.get(game) ?? fail(`no game open - start one with: ${name} daily`)
      const total = totalOf(game, run)
      if (sub === 'status' || sub === '') {
        if (runOver(game, run.played, total)) {
          ctx.print(`over: ${game === 'buyin' ? `${runScore(game, run.played)} points` : `streak ${runScore(game, run.played)}`}`, 'dim')
          if (!run.finished) await finish(game, run, ctx)
        } else ctx.print(describe(game, run, run.played.length))
        return
      }
      if (sub === 'share') {
        if (!run.played.length) fail('nothing played yet')
        const text = gameShareText(game, run.daily?.number ?? null, run.played, run.mode, `${shareOrigin()}${def.path}`)
        void copyText(text)
        ctx.print(`${text}\n(copied)`, 'ok')
        return
      }
      if (sub === 'play') {
        const r = roundAt(run, run.played.length) ?? fail('no round open')
        const song = 'a' in r ? (rest[0]?.toLowerCase() === 'b' ? r.b : r.a) : 'song' in r ? r.song : fail('nothing to play in Buy-In')
        if (!song.path) fail('that song has no audio')
        playClip(song.path)
        ctx.print(`▶ ${song.name}`, 'ok')
        return
      }
      if (runOver(game, run.played, total)) fail(`this run is over (${name} unlimited for another)`)
      const pick = parsePick(game, run, sub)
      const i = run.played.length
      const r = roundAt(run, i)!
      let row: PlayedRound
      if (run.mode === 'daily' && run.daily) {
        const res = await checkGamePick(game, run.daily.day, i, pick)
        row = { pick, correct: res.correct, answer: { answer: res.answer, reveal: res.reveal }, points: res.points }
      } else {
        const answer = run.local[i].answer
        row = { pick, correct: isRight(game, pick, answer), answer, points: game === 'buyin' ? buyinPoints(pick, Number(answer.answer)) : undefined }
      }
      run.played.push(row)
      if (run.daily) saveDailyProgress(game, { day: run.daily.day, played: run.played })
      ctx.print(revealLine(game, r, row), row.correct ? 'ok' : 'error')
      if (runOver(game, run.played, total)) { await finish(game, run, ctx); return }
      if (run.mode === 'unlimited' && run.pool) {
        const next = nextLocalRound(run.pool, run.played.length, run.used)
        if (!next) { await finish(game, run, ctx); return }
        run.local.push(next)
      }
      ctx.print(describe(game, run, run.played.length))
    },
  }
}

const VERSUS: VersusGame[] = ['heardle', 'wordle', 'hilo']

const gamesCommand: TermCommand = {
  name: 'games', group: 'Fun',
  usage: 'games · games board <hilo|leaks|beats|buyin> [day|week|all] [--unlimited] · games results [game] · games versus join|leave|board [heardle|wordle|hilo] · open games',
  description: 'Every game\'s plays today, best score and live streaks; the catalogue games\' leaderboards; your results; and the 1v1 queue (the live match plays on the Games page)',
  covers: [
    'gamesApi.fetchGamesSummary', 'gamesApi.fetchGameLeaderboard', 'gamesApi.fetchMyGameResults',
    'gamesApi.joinVersusQueue', 'gamesApi.leaveVersusQueue', 'gamesApi.fetchVersusLeaderboard',
  ],
  complete: (before, partial) => {
    const p = partial.toLowerCase()
    if (before.length === 0) return ['board', 'leaderboard', 'results', 'versus', 'open'].filter((v) => v.startsWith(p))
    if (before[0] === 'versus') return (before.length === 1 ? ['join', 'leave', 'board'] : VERSUS).filter((v) => v.startsWith(p))
    if (before.length === 1) return ['hilo', 'leaks', 'beats', 'buyin'].filter((v) => v.startsWith(p))
    return ['day', 'week', 'all', '--unlimited'].filter((v) => v.startsWith(p))
  },
  run: async (args, ctx) => {
    const { rest, bool, value } = parseArgs(args, ['game', 'range'])
    const sub = (rest.shift() ?? '').toLowerCase()
    const gameArg = (word: string | undefined): GameApiId => {
      const w = (word ?? value.get('game') ?? '').toLowerCase()
      const hit = (Object.keys(CMD) as GameApiId[]).find((g) => g === w || CMD[g] === w)
      return hit ?? fail('which game? hilo, leaks, beats or buyin')
    }
    if (sub === 'open') { st().setActiveView('games'); return }
    if (sub === '' || sub === 'summary') {
      const s = await fetchGamesSummary()
      if (asJson(ctx, bool.has('json'), s)) return
      ctx.print(`games · ${s.day}\n${table(s.games.map((g) => [
        g.label, `#${g.number}`, `${g.plays_today} today`, g.best_today != null ? `best ${g.best_today}` : '',
        g.top_streaks.map((t) => `${t.display_name} ${t.streak}d`).join(', '), g.available ? '' : '(not enough data yet)',
      ]))}`)
      return
    }
    if (sub === 'board' || sub === 'leaderboard') {
      const game = gameArg(rest[0])
      const range = ((value.get('range') ?? rest[1] ?? 'day') as LeaderboardRange)
      if (!['day', 'week', 'all'].includes(range)) fail('range: day, week or all')
      const res = await fetchGameLeaderboard(game, range, bool.has('unlimited') ? 'unlimited' : 'daily')
      if (asJson(ctx, bool.has('json'), res)) return
      ctx.print(`${GAME_DEFS[game].label} · ${res.mode} · ${range}\n${res.entries.length ? table(res.entries.slice(0, 25).map((e) => [`#${e.rank}`, e.display_name, String(e.score), `${e.played} played`])) : '(no scores yet)'}${res.me ? `\nyou: #${res.me.rank} · ${res.me.score}` : ''}`)
      return
    }
    if (!st().account) fail('sign in first (login)')
    if (sub === 'results') {
      const game = rest[0] || value.get('game') ? gameArg(rest[0]) : undefined
      const res = await fetchMyGameResults(game)
      if (asJson(ctx, bool.has('json'), res)) return
      ctx.print(res.results.length ? table(res.results.map((r) => [GAME_DEFS[r.game]?.label ?? r.game, r.mode, r.day, String(r.score), r.streak ? `${r.streak}d` : ''])) : '(no results yet)')
      return
    }
    if (sub === 'versus') {
      const verb = (rest[0] ?? '').toLowerCase()
      const game = (VERSUS.find((g) => g === rest[1]?.toLowerCase()) ?? 'heardle') as VersusGame
      if (verb === 'join') {
        const res = await joinVersusQueue(game)
        ctx.print(res.match_id ? `matched (${res.game})! the match plays on the Games page: open games` : `in the ${game} queue - run again to check (games versus leave to stop)`, res.match_id ? 'ok' : 'plain')
      } else if (verb === 'leave') {
        await leaveVersusQueue()
        ctx.print('left the 1v1 queue', 'ok')
      } else if (verb === 'board') {
        const res = await fetchVersusLeaderboard(game)
        if (asJson(ctx, bool.has('json'), res)) return
        ctx.print(`${game} 1v1\n${res.entries.length ? table(res.entries.slice(0, 25).map((e) => [`#${e.rank}`, e.display_name, `${e.won}-${e.lost}${e.drawn ? `-${e.drawn}` : ''}`, `${e.win_rate}%`])) : '(no matches yet)'}`)
      } else fail('usage: games versus join|leave|board [heardle|wordle|hilo]')
      return
    }
    fail('usage: games [board | results | versus | open]')
  },
}

export const CATALOGUE_GAME_COMMANDS: TermCommand[] = [
  makeGameCommand('hilo'), makeGameCommand('leaks'), makeGameCommand('beats'), makeGameCommand('buyin'), gamesCommand,
]
