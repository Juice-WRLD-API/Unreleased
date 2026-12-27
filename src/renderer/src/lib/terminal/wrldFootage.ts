import { useVizStore } from '../../store/vizStore'
import {
  addWrldFootage, getFootageProposal, getFootageProposals, getWrldFootage, getWrldFootageAdmin, getWrldFootageFile,
  proposeWrldFootage, removeWrldFootage, reviewFootageProposal, saveWrldFootageFile, updateWrldFootage,
  withdrawFootageProposal, type FootageProposalClip, type FootageProposalStatus, type WrldFootageClip, type WrldFootageInput, type WrldFootageProposal,
} from '../wrldFootageApi'
import { asJson, clock, confirmAction, fail, idArg, parseArgs, table, type TermCommand } from './types'

// The footage WRLD shows while a song has no video of its own (Settings: `set wrld-footage`). Administrators pick it;
// anyone signed in proposes clips (propose), and trusted accounts review them (review).
const SUBS = ['list', 'add', 'set', 'rm', 'file', 'cuts', 'clear', 'propose', 'proposals', 'proposal', 'withdraw', 'review']
const USAGE = 'footage [list] [--admin] · add <path> [--from <time>] [--to <time>] [--label <text>] · set <id> [--from|--to <time|none>] [--label <text>] [--path <path>] · rm <id> [-y] · file <path> · cuts <path> <from-to>… [--label <text>] · clear <path> [-y] · propose <path> <from-to>… [--label <text>] [--note <text>] · propose --upload <comp proposal id> <from-to>… · proposals [--queue] [--status pending|approved|rejected] · proposal <id> · withdraw <id> · review <id> approve|reject [--only 1,3] [--note <text>]'
const STATES: FootageProposalStatus[] = ['pending', 'approved', 'rejected']

const proposalLine = (p: WrldFootageProposal): string[] => [
  `#${p.id}`, p.status, `${p.clips.length} clip${p.clips.length === 1 ? '' : 's'}`, p.path,
  p.username ?? '-', p.file_ready ? '' : '(waiting for upload)',
]

/** "90", "1:30" or "1:02:03" as seconds; "none" (or "") as null, the file's own start or end. */
function seconds(word: string, flag: string): number | null {
  if (!word || word.toLowerCase() === 'none') return null
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(word)) fail(`--${flag} takes seconds, m:ss or h:mm:ss (or none)`)
  return word.split(':').reduce((total, part) => total * 60 + Number(part), 0)
}

/** "0:10-0:40" as a clip of the file; "whole" for all of it. */
const RANGE_RE = /^(\d[\d:.]*)-(\d[\d:.]*)$/
const isRange = (word: string): boolean => RANGE_RE.test(word) || word.toLowerCase() === 'whole'
function cutOf(word: string): { start: number | null; end: number | null } {
  if (word.toLowerCase() === 'whole') return { start: null, end: null }
  const m = RANGE_RE.exec(word) ?? fail(`not a range: ${word} (use from-to, like 0:10-0:40)`)
  return { start: seconds(m[1], 'from'), end: seconds(m[2], 'to') }
}

const range = (c: WrldFootageClip): string =>
  c.start === null && c.end === null ? 'whole file' : `${c.start === null ? 'start' : clock(c.start)}-${c.end === null ? 'end' : clock(c.end)}`

/** The fields --from, --to, --label and --path set, leaving out the ones not given. */
function inputFrom(value: Map<string, string>): WrldFootageInput {
  const input: WrldFootageInput = {}
  if (value.has('from')) input.start = seconds(value.get('from')!, 'from')
  if (value.has('to')) input.end = seconds(value.get('to')!, 'to')
  if (value.has('label')) input.label = value.get('label')!
  if (value.has('path')) input.path = value.get('path')!
  return input
}

export const WRLD_FOOTAGE_COMMANDS: TermCommand[] = [
  {
    name: 'footage', aliases: ['wrldfootage'], group: 'Player',
    usage: USAGE,
    description: 'Footage of Juice that WRLD shows while a song has no video of its own, a random stretch of one clip at a time (turn it on with set wrld-footage). list shows the clips (--admin adds who added them); add, set and rm change them for every player (administrators). One video can give several clips: file lists them, cuts <path> 0:10-0:40 2:05-2:30 replaces them (whole for the entire video), clear takes the video out. A path is a video in Files’ primary channel; --from and --to keep players inside part of it. Anyone signed in can propose clips for a trusted account to review: propose <path> 0:10-0:40, or --upload <id> for a video you proposed as a comp upload (its clips wait for that upload). proposals lists yours (--queue: everyone’s, trusted), withdraw takes one back, review approves or rejects (--only 1,3 keeps just those clips)',
    covers: ['wrldFootageApi.getWrldFootage', 'wrldFootageApi.getWrldFootageAdmin', 'wrldFootageApi.addWrldFootage', 'wrldFootageApi.updateWrldFootage', 'wrldFootageApi.removeWrldFootage', 'wrldFootageApi.getWrldFootageFile', 'wrldFootageApi.saveWrldFootageFile', 'wrldFootageApi.proposeWrldFootage', 'wrldFootageApi.getFootageProposals', 'wrldFootageApi.getFootageProposal', 'wrldFootageApi.withdrawFootageProposal', 'wrldFootageApi.reviewFootageProposal'],
    complete: (before, partial) => (before.length === 0 ? SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['from', 'to', 'label', 'path', 'note', 'upload', 'status', 'only'])
      const json = bool.has('json')
      const first = (rest[0] ?? '').toLowerCase()
      const sub = SUBS.includes(first) ? first : rest.length ? fail(`usage: ${USAGE}`) : 'list'
      if (SUBS.includes(first)) rest.shift()

      if (sub === 'list') {
        const clips = bool.has('admin') ? (await getWrldFootageAdmin()).clips : await getWrldFootage(true)
        if (asJson(ctx, json, clips)) return
        const on = useVizStore.getState().wrldFootage
        if (!clips.length) { ctx.print('no footage picked yet: footage add <path>', 'dim'); return }
        ctx.print(table(clips.map((c) => [`#${c.id}`, c.label || '-', range(c), c.path, ...(bool.has('admin') ? [c.added_by ?? '-'] : [])]), 200))
        if (!on) ctx.print('(WRLD shows none while footage is off: set wrld-footage on)', 'dim')
        return
      }

      if (sub === 'add') {
        const path = rest.join(' ').trim() || value.get('path') || fail('usage: footage add <path> [--from <time>] [--to <time>] [--label <text>]')
        const clip = await addWrldFootage({ ...inputFrom(value), path })
        if (asJson(ctx, json, clip)) return
        ctx.print(`added #${clip.id}: ${clip.label || clip.path} (${range(clip)})`, 'ok')
        return
      }

      if (sub === 'file') {
        const path = rest.join(' ').trim() || fail('usage: footage file <path>')
        const { clips } = await getWrldFootageFile(path)
        if (asJson(ctx, json, clips)) return
        if (!clips.length) { ctx.print(`no clips from ${path} yet: footage cuts <path> <from-to>…`, 'dim'); return }
        ctx.print(table(clips.map((c, i) => [`${i + 1}.`, `#${c.id}`, c.label || '-', range(c), c.added_by ?? '-']), 200))
        return
      }

      if (sub === 'propose') {
        let n = rest.length
        while (n > 0 && isRange(rest[n - 1])) n--
        const path = rest.slice(0, n).join(' ').trim()
        const cuts = rest.slice(n).map(cutOf)
        const upload = value.get('upload')
        if ((!path && !upload) || !cuts.length) fail('usage: footage propose <path> <from-to>… [--label <text>] [--note <text>]  ·  footage propose --upload <comp proposal id> <from-to>…')
        const label = value.get('label') ?? ''
        const clips = cuts.map((c, i) => ({ ...c, label: label && cuts.length > 1 ? `${label} ${i + 1}` : label }))
        const notes = value.get('note') ?? ''
        const made = await proposeWrldFootage(upload ? { comp_proposal: idArg(upload, 'footage propose --upload <comp proposal id> <from-to>…'), clips, notes } : { path, clips, notes })
        if (asJson(ctx, json, made)) return
        ctx.print(made.status === 'approved'
          ? `added ${made.clips.length} clip(s) of ${made.path} to WRLD footage (#${made.id})`
          : `proposal #${made.id}: ${made.clips.length} clip(s) of ${made.path} sent for review${made.file_ready ? '' : ' (waits for the upload to be approved)'}`, 'ok')
        return
      }

      if (sub === 'proposals') {
        const status = (value.get('status') ?? '').toLowerCase() as FootageProposalStatus | ''
        if (status && !STATES.includes(status)) fail(`--status takes ${STATES.join(', ')}`)
        const page = await getFootageProposals({ queue: bool.has('queue'), status, limit: 200 })
        if (asJson(ctx, json, page)) return
        if (!page.results.length) { ctx.print(bool.has('queue') ? 'nothing waiting for review' : 'no footage proposals yet: footage propose <path> <from-to>…', 'dim'); return }
        ctx.print(table(page.results.map(proposalLine), 200))
        if (page.count > page.results.length) ctx.print(`(${page.results.length} of ${page.count})`, 'dim')
        return
      }

      if (sub === 'cuts' || sub === 'clear') {
        // The ranges come last, so a path with spaces needs no quotes.
        let n = rest.length
        while (sub === 'cuts' && n > 0 && isRange(rest[n - 1])) n--
        const path = rest.slice(0, n).join(' ').trim()
        const cuts = rest.slice(n).map(cutOf)
        if (!path || (sub === 'cuts' && !cuts.length)) fail(sub === 'cuts' ? 'usage: footage cuts <path> <from-to> [<from-to>…] [--label <text>]' : 'usage: footage clear <path> [-y]')
        const before = (await getWrldFootageFile(path)).clips
        const count = (k: number): string => `${k} clip${k === 1 ? '' : 's'}`
        const question = sub === 'clear'
          ? `Take ${path} (${count(before.length)}) out of WRLD's footage for every player?`
          : `Replace ${path}'s ${count(before.length)} with these ${cuts.length}?`
        if ((sub === 'clear' || before.length) && !(await confirmAction(ctx, question, bool.has('y')))) return
        const label = value.get('label') ?? ''
        const saved = await saveWrldFootageFile(path, cuts.map((c, i) => ({ ...c, label: label && cuts.length > 1 ? `${label} ${i + 1}` : label })))
        if (asJson(ctx, json, saved.clips)) return
        ctx.print(saved.clips.length ? `${path}: ${saved.clips.map(range).join(', ')}` : `${path} is out of WRLD footage`, 'ok')
        return
      }

      if (sub === 'proposal' || sub === 'withdraw' || sub === 'review') {
        const pid = idArg(rest[0], sub === 'review' ? 'footage review <id> approve|reject [--only 1,3] [--note <text>]' : `footage ${sub} <id>`)
        if (sub === 'withdraw') {
          await withdrawFootageProposal(pid)
          ctx.print(`withdrew #${pid}`, 'ok')
          return
        }
        if (sub === 'proposal') {
          const p = await getFootageProposal(pid)
          if (asJson(ctx, json, p)) return
          ctx.print(table([proposalLine(p)], 200))
          ctx.print(table(p.clips.map((c, i) => [`${i + 1}.`, c.label || '-', range({ ...c, id: 0, path: p.path })]), 200))
          if (p.notes) ctx.print(`note: ${p.notes}`, 'dim')
          if (p.review_notes) ctx.print(`review (${p.reviewer_username ?? '-'}): ${p.review_notes}`, 'dim')
          return
        }
        const word = (rest[1] ?? '').toLowerCase()
        const action = word === 'approve' || word === 'reject' ? word : fail('usage: footage review <id> approve|reject [--only 1,3] [--note <text>]')
        let clips: FootageProposalClip[] | undefined
        if (value.has('only')) {
          const p = await getFootageProposal(pid)
          const keep = new Set(value.get('only')!.split(',').map((s) => Number(s.trim())))
          clips = p.clips.filter((_, i) => keep.has(i + 1))
          if (!clips.length) fail(`--only names clips by number, 1 to ${p.clips.length}`)
        }
        const done = await reviewFootageProposal(pid, action, { notes: value.get('note') ?? '', clips })
        if (asJson(ctx, json, done)) return
        ctx.print(done.status === 'approved' ? `#${pid} approved: ${done.applied_clip_ids.length} clip(s) added` : `#${pid} rejected`, 'ok')
        return
      }

      const id = idArg(rest[0], sub === 'rm' ? 'footage rm <id> [-y]' : 'footage set <id> [--from|--to <time|none>] [--label <text>] [--path <path>]')

      if (sub === 'set') {
        const input = inputFrom(value)
        if (!Object.keys(input).length) fail('nothing to change: give --from, --to, --label or --path')
        const clip = await updateWrldFootage(id, input)
        if (asJson(ctx, json, clip)) return
        ctx.print(`#${clip.id}: ${clip.label || clip.path} (${range(clip)})`, 'ok')
        return
      }

      if (!(await confirmAction(ctx, `Take clip #${id} out of WRLD's footage for every player?`, bool.has('y')))) return
      await removeWrldFootage(id)
      ctx.print(`removed #${id}`, 'ok')
    },
  },
]
