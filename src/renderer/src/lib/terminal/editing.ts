import { relativeTime } from '../../components/adminShared'
import { fetchCompChangesPage, fetchTrackerChangesPage, type CompChange, type TrackerChange } from '../changesApi'
import { COMP_CHUNK_THRESHOLD, createCompProposalChunked } from '../compChunkedUpload'
import { existingCompPaths, proposeTagEdits } from '../compFileChanges'
import { getMediaType } from '../fileTypes'
import { apiFetch, getCompFileTags, listFilesRecursive, listSubtree, parseBrowseEntries, type JWApiBrowseResponse } from '../juicewrldApi'
import { loadLiveComp, localCompFiles, planCompReplace, runCompReplace } from '../compReplace'
import { loadSessionEditFiles, loadSessionEditLinks } from '../sessionEditsApi'
import { useStore } from '../../store/useStore'
import {
  adminCompFileHistory, adminFetchCompProposalStaging, compChangeTypeLabel, createCompProposal, createCompProposalUpload, createProposal,
  getLeaderboard, getMyApplication, getMyCompProposals, getMyProposals, getMyProposalsPage, MY_PROPOSALS_PAGE_SIZE, getProposal, resubmitProposal, submitApplication, updateCompProposal,
  updateProposal, withdrawCompProposal, withdrawProposal, COMP_TAG_KEYS, DISCORD_INVITE_URL, type CompTagChanges, type CompProposalChangeType, type ProposalChangeType, type ProposalStatus,
} from '../userApi'
import { pickLocalFile, pickLocalFolder, saveBlob } from './pick'
import { pageLines } from './more'
import { completeSongs, songFromArg } from './player'
import { asJson, confirmAction, fail, idArg, oneLine, parseArgs, parseJsonArg, table, type TermCommand, type TermCtx } from './types'

// The editor and contributor side of the site: song-edit proposals, comp file
// proposals, applying for a role, the leaderboard, the change feeds and the
// session-edit index. The API decides who may do what; these only need sign-in.
const st = (): ReturnType<typeof useStore.getState> => useStore.getState()
const signedIn = (): void => { if (!st().account) fail('sign in first (login)') }
const BODY_HINT = 'JSON of the fields to change, e.g. {"name":"New title"} (field names are in the API docs, editor workflow)'

// Everything from the first "{" is a JSON body; what's before it is words and flags.
function splitBody(args: string): { head: string; body: Record<string, unknown> | null } {
  const at = args.indexOf('{')
  if (at < 0) return { head: args, body: null }
  const parsed = parseJsonArg(args.slice(at), BODY_HINT)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) fail('the body must be a JSON object')
  return { head: args.slice(0, at), body: parsed as Record<string, unknown> }
}

const PROPOSAL_TYPES: ProposalChangeType[] = ['create', 'update', 'delete']
const COMP_TYPES: CompProposalChangeType[] = ['upload', 'replace', 'move', 'delete', 'create_folder', 'rename_folder', 'move_folder', 'delete_folder', 'retag']
const NEEDS_FILE = new Set<CompProposalChangeType>(['upload', 'replace'])
const NEEDS_DESTINATION = new Set<CompProposalChangeType>(['move', 'rename_folder', 'move_folder'])

const proposalCommand: TermCommand = {
  name: 'proposal', aliases: ['edits'], group: 'Editor',
  usage: 'proposal [ls [--status s] [--search q] [--page n]] · show <id> · new <create|update|delete> [song] [{json}] [--title t] [--note n] · edit <id> [{json}] [--title t] [--note n] · withdraw <id> · resubmit <id>   (--channel c)',
  description: 'Your song-edit proposals: list, show, create, change, withdraw or resubmit one. The JSON body is the fields you propose, e.g. proposal new update <song> {"name":"New title"}',
  covers: ['userApi.getMyProposals', 'userApi.getMyProposalsPage', 'userApi.getProposal', 'userApi.withProposalData', 'userApi.createProposal', 'userApi.updateProposal', 'userApi.withdrawProposal', 'userApi.resubmitProposal'],
  complete: (before, partial) => {
    const p = partial.toLowerCase()
    if (before.length === 0) return ['ls', 'show', 'new', 'edit', 'withdraw', 'resubmit'].filter((v) => v.startsWith(p))
    if (before[0] === 'new' && before.length === 1) return PROPOSAL_TYPES.filter((v) => v.startsWith(p))
    if (before[0] === 'new' && before[1] !== 'create') return completeSongs(before.slice(2), partial)
    return []
  },
  run: async (args, ctx) => {
    signedIn()
    const { head, body } = splitBody(args)
    const { rest, bool, value } = parseArgs(head, ['title', 'note', 'channel', 'status', 'search', 'page'])
    const channel = value.get('channel')
    const sub = (rest.shift() ?? 'ls').toLowerCase()

    if ((sub === 'ls' || sub === 'list') && (value.has('status') || value.has('search') || value.has('page'))) {
      // One server-side page, filtered, with the totals per status.
      const status = value.get('status')
      if (status && !['pending', 'approved', 'rejected', 'reversed'].includes(status)) fail('status is pending, approved, rejected or reversed')
      const page = Math.max(1, Math.floor(Number(value.get('page') ?? 1)) || 1)
      const got = await getMyProposalsPage(channel, {
        offset: (page - 1) * MY_PROPOSALS_PAGE_SIZE, status: status as ProposalStatus | undefined, q: value.get('search'),
      })
      if (asJson(ctx, bool.has('json'), got)) return
      if (got.results.length === 0) { ctx.print('no matching proposals', 'dim'); return }
      const c = got.counts
      ctx.print(`${table(got.results.map((p) => [`#${p.id}`, p.status, p.change_type, p.title, relativeTime(p.created_at)]))}
${got.count} match · page ${page} of ${Math.ceil(got.count / MY_PROPOSALS_PAGE_SIZE)}${c ? ` · ${c.total} total (${c.pending} pending, ${c.approved} approved, ${c.rejected} rejected)` : ''}`)
    } else if (sub === 'ls' || sub === 'list') {
      const list = await getMyProposals(channel)
      if (asJson(ctx, bool.has('json'), list)) return
      if (list.length === 0) { ctx.print('no proposals yet', 'dim'); return }
      ctx.print(`${table(list.map((p) => [`#${p.id}`, p.status, p.change_type, p.title, relativeTime(p.created_at)]))}\n${list.length} proposal${list.length === 1 ? '' : 's'}`)
    } else if (sub === 'show') {
      const p = await getProposal(idArg(rest[0], 'proposal show <id>'))
      if (asJson(ctx, bool.has('json'), p)) return
      ctx.print([
        `#${p.id} ${p.change_type} · ${p.status} · ${p.title}`,
        `${relativeTime(p.created_at)}${p.reviewer_username ? ` · reviewed by ${p.reviewer_username}` : ''}${p.edit_count ? ` · edited ${p.edit_count}×` : ''}`,
        ...(p.editor_notes ? [`notes: ${oneLine(p.editor_notes, 300)}`] : []),
        ...(p.review_notes ? [`review: ${oneLine(p.review_notes, 300)}`] : []),
        `changes: ${oneLine(JSON.stringify(p.proposed_data ?? {}), 600)}`,
      ].join('\n'))
    } else if (sub === 'new') {
      const type = (rest.shift() ?? '').toLowerCase() as ProposalChangeType
      if (!PROPOSAL_TYPES.includes(type)) fail('usage: proposal new <create|update|delete> [song] [{json}]')
      let song: number | null = null
      let title = value.get('title')
      if (type !== 'create') {
        if (rest.length === 0) fail(`usage: proposal new ${type} <song>${type === 'update' ? ' {json}' : ''}`)
        const s = await songFromArg(rest.join(' '))
        song = s.id
        title ??= s.name
      }
      if (type !== 'delete' && !body) fail(`usage: proposal new ${type}${type === 'update' ? ' <song>' : ''} {json}  - ${BODY_HINT}`)
      const made = await createProposal({ song, change_type: type, title, proposed_data: body ?? {}, editor_notes: value.get('note'), channel })
      ctx.print(`proposal #${made.id} sent (${made.status}): ${oneLine(made.title)}`, 'ok')
    } else if (sub === 'edit') {
      const id = idArg(rest[0], 'proposal edit <id> [{json}] [--title t] [--note n]')
      const patch = { title: value.get('title'), proposed_data: body ?? undefined, editor_notes: value.get('note') }
      if (patch.title === undefined && !patch.proposed_data && patch.editor_notes === undefined) fail('nothing to change - give a {json} body, --title or --note')
      const p = await updateProposal(id, patch)
      ctx.print(`proposal #${p.id} updated (${p.status}, edited ${p.edit_count}×)`, 'ok')
    } else if (sub === 'withdraw') {
      const id = idArg(rest[0], 'proposal withdraw <id>')
      if (!(await confirmAction(ctx, `Withdraw proposal #${id}?`, bool.has('y')))) return
      await withdrawProposal(id)
      ctx.print(`proposal #${id} withdrawn`, 'ok')
    } else if (sub === 'resubmit') {
      const id = idArg(rest[0], 'proposal resubmit <id>')
      const mine = (await getMyProposals(channel)).find((p) => p.id === id) ?? fail(`#${id} isn’t one of your proposals`)
      if (!(await confirmAction(ctx, `Withdraw #${id} and send it again as a new proposal?`, bool.has('y')))) return
      const made = await resubmitProposal(mine)
      ctx.print(`#${id} resubmitted as #${made.id}`, 'ok')
    } else fail('usage: proposal [ls | show | new | edit | withdraw | resubmit] …')
  },
}

// Prints upload progress a quarter at a time - a terminal can't redraw a bar.
function progressPrinter(ctx: TermCtx, label: string): (sent: number, total: number) => void {
  let shown = 0
  return (sent, total) => {
    const pct = total > 0 ? Math.floor((sent / total) * 4) * 25 : 0
    if (pct > shown && pct < 100) { shown = pct; ctx.print(`${label} ${pct}%`, 'dim') }
  }
}

// The audio files at a comp path: the file itself, or a folder's audio
// (its whole subtree with --recursive).
async function compAudioAt(path: string, channel: string | undefined, recursive: boolean): Promise<string[]> {
  const isAudio = (name: string): boolean => getMediaType(name) === 'audio'
  if (isAudio(path)) return [path]
  const entries = recursive
    ? (await listSubtree(path, channel)) ?? await listFilesRecursive(path, channel)
    : parseBrowseEntries(await apiFetch<JWApiBrowseResponse>('/files/browse/', { path: path || undefined, channel }))
  return entries.filter((e) => e.type === 'file' && isAudio(e.name)).map((e) => e.path)
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('could not read the image'))
    reader.readAsDataURL(file)
  })
}

const TAGS_HINT = `{"album":"GBGR","year":"2018"} - tags: ${COMP_TAG_KEYS.join(', ')}; "" removes one, "cover":"" removes the cover`

const compCommand: TermCommand = {
  name: 'comp', group: 'Editor',
  usage: 'comp [ls] · new <type> <path> [--to dest] [--note n] [--new-leak] · edit <id> [--path p] [--to dest] [--note n] [--file] [--new-leak|--not-new-leak] · withdraw <id> · staging <id> · history <path> · tags <file|folder> [--recursive] · retag <file|folder> {tags} [--cover] [--recursive] [--note n]   (--channel c)',
  description: `Your comp file proposals (changes to the Files tab): types ${COMP_TYPES.join(', ')}. upload/replace open a file picker. tags reads a file's or folder's tags; retag proposes tag changes on every audio file there as one batch (--cover picks a cover image). staging and history are for reviewers`,
  covers: [
    'userApi.getMyCompProposals', 'userApi.createCompProposal', 'userApi.createCompProposalUpload', 'userApi.updateCompProposal', 'userApi.withdrawCompProposal',
    'userApi.adminFetchCompProposalStaging', 'userApi.adminCompFileHistory', 'compChunkedUpload.createCompProposalChunked',
    'juicewrldApi.getCompFileTags', 'compFileChanges.proposeTagEdits', 'userApi.submitCompProposalBatch',
  ],
  complete: (before, partial) => {
    const p = partial.toLowerCase()
    if (before.length === 0) return ['ls', 'new', 'edit', 'withdraw', 'staging', 'history', 'tags', 'retag'].filter((v) => v.startsWith(p))
    if (before[0] === 'new' && before.length === 1) return COMP_TYPES.filter((v) => v.startsWith(p))
    return []
  },
  run: async (args, ctx) => {
    // retag carries a JSON body of tags; everything before it is the usual words and flags.
    const { head, body } = /^\s*retag\b/i.test(args) ? splitBody(args) : { head: args, body: null }
    const { rest, bool, value } = parseArgs(head, ['to', 'note', 'channel', 'path'])
    const channel = value.get('channel')
    const sub = (rest.shift() ?? 'ls').toLowerCase()
    if (sub !== 'tags') signedIn()

    if (sub === 'tags') {
      const path = rest.join(' ')
      if (!path) fail('usage: comp tags <file|folder> [--recursive] [--json]')
      const paths = await compAudioAt(path, channel, bool.has('recursive'))
      const tags = await getCompFileTags(paths, channel)
      if (asJson(ctx, bool.has('json'), Object.fromEntries(tags))) return
      if (tags.size === 0) { ctx.print('no audio with readable tags there', 'dim'); return }
      if (tags.size === 1) {
        const [only] = [...tags.values()]
        ctx.print(table([...COMP_TAG_KEYS.map((k) => [k, only[k] || '-']), ['cover', only.has_cover ? 'yes' : 'no']]))
        return
      }
      ctx.print(`${table([...tags].map(([p, t]) => [p.split('/').pop() ?? p, t.artist, t.album, t.year, t.has_cover ? 'cover' : '']))}\n${tags.size} files`)
      return
    }
    if (sub === 'retag') {
      const path = rest.join(' ')
      if (!path || (!body && !bool.has('cover'))) fail(`usage: comp retag <file|folder> {tags} [--cover] [--recursive] [--note n] - ${TAGS_HINT}`)
      const tags: CompTagChanges = {}
      for (const [k, v] of Object.entries(body ?? {})) {
        if (k !== 'cover' && !(COMP_TAG_KEYS as readonly string[]).includes(k)) fail(`unknown tag "${k}" - ${TAGS_HINT}`)
        tags[k as keyof CompTagChanges] = v == null ? '' : String(v)
      }
      const paths = await compAudioAt(path, channel, bool.has('recursive'))
      if (paths.length === 0) fail(`no audio files at ${path}`)
      const cover = bool.has('cover') ? await readAsDataUrl(await pickLocalFile('image/png,image/jpeg')) : undefined
      if (!(await confirmAction(ctx, `Propose tag changes on ${paths.length} file${paths.length === 1 ? '' : 's'}?`, bool.has('y') || paths.length === 1))) return
      const res = await proposeTagEdits(paths.map((p) => ({ path: p, tags, cover })), channel ?? '', value.get('note') ?? '')
      ctx.print(`${res.count} retag proposal${res.count === 1 ? '' : 's'} sent as batch ${res.batch_id.slice(0, 8)} (${res.auto_approved} applied, ${res.pending} pending)`, 'ok')
      if (res.auto_approve_error) ctx.print(`stopped at #${res.auto_approve_error.id}: ${res.auto_approve_error.detail}`, 'error')
      return
    }

    if (sub === 'ls' || sub === 'list') {
      const list = await getMyCompProposals(channel)
      if (asJson(ctx, bool.has('json'), list)) return
      if (list.length === 0) { ctx.print('no comp proposals yet', 'dim'); return }
      ctx.print(`${table(list.map((p) => [`#${p.id}`, p.status, compChangeTypeLabel(p.change_type) + (p.is_new_leak ? ' (new leak)' : ''), p.file_path, relativeTime(p.created_at)]))}\n${list.length} proposal${list.length === 1 ? '' : 's'}`)
    } else if (sub === 'new') {
      const type = (rest.shift() ?? '').toLowerCase() as CompProposalChangeType
      const path = rest.join(' ')
      if (!COMP_TYPES.includes(type) || !path) fail(`usage: comp new <${COMP_TYPES.join('|')}> <path> [--to dest] [--note n] [--new-leak]`)
      const dest = value.get('to')
      if (NEEDS_DESTINATION.has(type) && !dest) fail(`${type} needs a destination: --to <path>`)
      const metadata = { change_type: type, file_path: path, destination_path: NEEDS_DESTINATION.has(type) ? dest : undefined, contributor_notes: value.get('note') ?? '', is_new_leak: NEEDS_FILE.has(type) && bool.has('new-leak'), channel }
      if (type === 'upload') {
        // The server refuses an upload onto a taken path only after the body has gone up.
        const slash = path.lastIndexOf('/')
        const taken = await existingCompPaths(slash < 0 ? '' : path.slice(0, slash), [path.slice(slash + 1)], channel)
        if (taken.has(path)) fail(`${path} is already in the comp - use comp new replace to change it`)
      }
      if (NEEDS_FILE.has(type)) {
        const file = await pickLocalFile('*/*')
        ctx.print(`uploading ${file.name} (${(file.size / 1048576).toFixed(1)} MB)…`, 'dim')
        const onProgress = progressPrinter(ctx, file.name)
        const form = new FormData()
        form.append('file_path', path)
        if (metadata.destination_path) form.append('destination_path', metadata.destination_path)
        form.append('change_type', type)
        form.append('contributor_notes', metadata.contributor_notes)
        form.append('is_new_leak', String(metadata.is_new_leak))
        form.append('file', file)
        if (channel) form.append('channel', channel)
        // Big files go up in chunks, small ones in one request - the same split the Files tab makes.
        const upload = file.size >= COMP_CHUNK_THRESHOLD ? createCompProposalChunked(file, metadata, { onProgress }) : createCompProposalUpload(form, { onProgress })
        ctx.signal.addEventListener('abort', upload.abort, { once: true })
        const made = await upload.promise
        ctx.print(`comp proposal #${made.id} sent (${made.status}): ${compChangeTypeLabel(made.change_type)} ${made.file_path}`, 'ok')
        return
      }
      const form = new FormData()
      form.append('file_path', path)
      if (metadata.destination_path) form.append('destination_path', metadata.destination_path)
      form.append('change_type', type)
      form.append('contributor_notes', metadata.contributor_notes)
      form.append('is_new_leak', 'false')
      if (channel) form.append('channel', channel)
      const made = await createCompProposal(form)
      ctx.print(`comp proposal #${made.id} sent (${made.status}): ${compChangeTypeLabel(made.change_type)} ${made.file_path}`, 'ok')
    } else if (sub === 'edit') {
      const id = idArg(rest[0], 'comp edit <id> [--path p] [--to dest] [--note n] [--file] [--new-leak|--not-new-leak]')
      const form = new FormData()
      if (value.has('path')) form.append('file_path', value.get('path') as string)
      if (value.has('to')) form.append('destination_path', value.get('to') as string)
      if (value.has('note')) form.append('contributor_notes', value.get('note') as string)
      if (bool.has('new-leak') && bool.has('not-new-leak')) fail('pick one of --new-leak or --not-new-leak')
      if (bool.has('new-leak') || bool.has('not-new-leak')) form.append('is_new_leak', String(bool.has('new-leak')))
      if (bool.has('file')) form.append('file', await pickLocalFile('*/*'))
      if (channel) form.append('channel', channel)
      if ([...form.keys()].every((k) => k === 'channel')) fail('nothing to change - give --path, --to, --note, --file, --new-leak or --not-new-leak')
      const p = await updateCompProposal(id, form)
      ctx.print(`comp proposal #${p.id} updated (${p.status}, edited ${p.edit_count}×)`, 'ok')
    } else if (sub === 'withdraw') {
      const id = idArg(rest[0], 'comp withdraw <id>')
      if (!(await confirmAction(ctx, `Withdraw comp proposal #${id}?`, bool.has('y')))) return
      await withdrawCompProposal(id)
      ctx.print(`comp proposal #${id} withdrawn`, 'ok')
    } else if (sub === 'staging') {
      const id = idArg(rest[0], 'comp staging <id>')
      const blob = await adminFetchCompProposalStaging(id, channel, ctx.signal)
      const name = `proposal-${id}-staged`
      saveBlob(blob, name)
      ctx.print(`saved ${name} (${(blob.size / 1048576).toFixed(2)} MB) to your downloads`, 'ok')
    } else if (sub === 'history') {
      const path = rest.join(' ')
      if (!path) fail('usage: comp history <path>')
      const h = await adminCompFileHistory(path, channel)
      if (asJson(ctx, bool.has('json'), h)) return
      if (h.revisions.length === 0) { ctx.print('no revisions', 'dim'); return }
      ctx.print(table(h.revisions.map((r) => [r.is_current ? '*' : ' ', r.commit_id.slice(0, 8), `${(r.size / 1024).toFixed(0)} KB`, r.proposal_id ? `proposal #${r.proposal_id}` : '', relativeTime(r.created_at)])))
    } else fail('usage: comp [ls | new | edit | withdraw | staging | history] …')
  },
}

const compReplaceCommand: TermCommand = {
  name: 'comp-replace', group: 'Editor',
  usage: 'comp-replace [--dry-run] [--all] [--note n] [-y]   (--channel c)',
  description: 'Swap a whole comp for a folder on this computer in one step (channel managers). Opens a folder picker; files with the same path and size are kept, everything else is uploaded, and anything not in the folder is removed. --dry-run only shows the plan, --all uploads every file again',
  covers: ['userApi.adminReplaceComp', 'compChunkedUpload.stageCompFiles', 'compReplace.loadLiveComp', 'compReplace.runCompReplace'],
  run: async (args, ctx) => {
    signedIn()
    const { bool, value } = parseArgs(args, ['note', 'channel'])
    const channel = value.get('channel')
    const picked = localCompFiles(await pickLocalFolder())
    ctx.print('comparing with the current comp…', 'dim')
    const plan = planCompReplace(picked.files, await loadLiveComp(channel), { reuploadAll: bool.has('all'), skipped: picked.skipped })
    if (asJson(ctx, bool.has('json'), { ...plan, upload: plan.upload.map((f) => f.path) })) return
    const mb = plan.upload.reduce((n, f) => n + f.file.size, 0) / 1048576
    ctx.print(table([
      ['files', String(plan.reuse.length + plan.upload.length)],
      ['unchanged', String(plan.unchanged)],
      ['moved', String(plan.moved.length)],
      ['new', String(plan.added.length)],
      ['changed', String(plan.changed.length)],
      ['removed', String(plan.removed.length)],
      ['skipped', String(plan.skipped.length)],
      ['to upload', `${plan.upload.length} (${mb.toFixed(1)} MB)`],
    ]))
    for (const p of plan.removed.slice(0, 20)) ctx.print(`- ${p}`, 'dim')
    if (plan.removed.length > 20) ctx.print(`  …and ${plan.removed.length - 20} more removed`, 'dim')
    for (const s of plan.skipped.slice(0, 10)) ctx.print(`skipped ${s.path}: ${s.reason}`, 'dim')
    if (bool.has('dry-run')) return
    if (!(await confirmAction(ctx, `Replace the whole comp? ${plan.upload.length} files to upload, ${plan.removed.length} removed.`, bool.has('y')))) return
    const run = runCompReplace(plan, {
      channel,
      notes: value.get('note'),
      onPhase: (phase) => ctx.print(phase === 'uploading' ? `uploading ${plan.upload.length} files…` : 'swapping in the new comp (the server finishes this even if you leave)…', 'dim'),
      onProgress: progressPrinter(ctx, 'upload'),
    })
    ctx.signal.addEventListener('abort', run.abort, { once: true })
    const r = await run.promise
    ctx.print(`comp replaced: ${r.files} files (${r.added} added, ${r.changed} changed, ${r.removed} removed, ${r.unchanged} unchanged), commit ${r.commit_id}`, 'ok')
  },
}

export const EDITING_COMMANDS: TermCommand[] = [
  proposalCommand,
  compCommand,
  compReplaceCommand,
  {
    name: 'apply', group: 'Editor', usage: 'apply [status] artist [--motivation "…"] [--contact "…"] [--name "…"] [--portfolio "links"] [--folder "name"]',
    description: 'Apply for an artist cover folder, or check your application (apply status artist). Editor and contributor applications are closed: anyone signed in can propose edits, and trusted reviewers are picked by the team on Discord',
    covers: ['userApi.getMyApplication', 'userApi.submitApplication'],
    complete: (before, partial) => (before.length === 0 ? ['status', 'artist'].filter((v) => v.startsWith(partial.toLowerCase())) : before.length === 1 && before[0] === 'status' ? ['artist'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      signedIn()
      const { rest, value } = parseArgs(args, ['motivation', 'contact', 'name', 'portfolio', 'folder'])
      const status = rest[0]?.toLowerCase() === 'status'
      if (status) rest.shift()
      const type = (rest[0] ?? '').toLowerCase()
      if (type === 'editor' || type === 'contributor') {
        ctx.print(`Applications are closed. Anyone signed in can suggest edits (see: proposal, comp). To become trusted and approve edits, contact us on the Discord server: ${DISCORD_INVITE_URL}`, 'plain')
        return
      }
      if (type !== 'artist') fail('usage: apply [status] artist --motivation "why you want a folder"')
      if (!status && useStore.getState().account?.is_artist) fail('you are already an artist (see: covers folder)')
      if (status) {
        const { application: a } = await getMyApplication()
        ctx.print(a ? `artist application #${a.id}: ${a.status}${a.artist_folder ? ` · folder "${a.artist_folder}"` : ''}${a.review_notes ? `\nreviewer: ${oneLine(a.review_notes, 200)}` : ''}\nsent ${relativeTime(a.created_at)}` : 'no artist application yet', a ? 'plain' : 'dim')
        return
      }
      const motivation = value.get('motivation') ?? fail('--motivation "…" is required')
      const made = await submitApplication({ motivation, portfolio: value.get('portfolio'), artist_folder: value.get('folder'), contact: value.get('contact'), display_name: value.get('name') })
      ctx.print(`artist application #${made.id} sent (${made.status})`, 'ok')
    },
  },
  {
    name: 'leaderboard', aliases: ['lb', 'contributors'], group: 'Editor', usage: 'leaderboard [--week] [--json]',
    description: 'The people with the most approved edits; --week counts the last seven days only',
    covers: ['userApi.getLeaderboard'],
    run: async (args, ctx) => {
      const { bool } = parseArgs(args)
      const week = bool.has('week')
      const rows = await getLeaderboard(week ? 'week' : undefined)
      if (asJson(ctx, bool.has('json'), rows)) return
      if (rows.length === 0) { ctx.print(week ? 'no approved edits this week yet' : 'nobody on the board yet', 'dim'); return }
      ctx.print(table(rows.slice(0, 30).map((r) => [`#${r.rank}`, r.username, `${r.approved_count} approved`, r.badges.map((b) => b.name).join(', ')])))
    },
  },
  {
    name: 'changes', group: 'Editor', usage: 'changes [tracker|comp] [--limit N] [--offset N] [--json]', description: 'The recent-changes feeds: song edits (tracker, the default) or comp file changes; --offset pages further back',
    covers: ['changesApi.fetchTrackerChangesPage', 'changesApi.fetchCompChangesPage', 'changesApi.fetchTrackerChanges', 'changesApi.fetchCompChanges'],
    complete: (before, partial) => (before.length === 0 ? ['tracker', 'comp'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['limit', 'offset'])
      const which = (rest[0] ?? 'tracker').toLowerCase()
      const limit = Math.min(200, Math.max(1, Number(value.get('limit') ?? 30) || 30))
      const offset = Math.max(0, Math.floor(Number(value.get('offset') ?? 0) || 0))
      if (which !== 'tracker' && which !== 'comp') fail('usage: changes [tracker|comp] [--limit N] [--offset N]')
      const page = which === 'tracker' ? await fetchTrackerChangesPage(offset, limit) : await fetchCompChangesPage(offset, limit)
      const rows: (TrackerChange | CompChange)[] = page.results
      if (asJson(ctx, bool.has('json'), rows)) return
      if (rows.length === 0) { ctx.print('no changes', 'dim'); return }
      ctx.print(table(rows.map((r) => [r.timestamp ? relativeTime(r.timestamp) : '', r.action, r.name, r.user])))
      if (page.nextOffset != null) ctx.print(`more: changes ${which} --offset ${page.nextOffset}${value.has('limit') ? ` --limit ${limit}` : ''}`, 'dim')
    },
  },
  {
    name: 'session-edits', aliases: ['sessions'], group: 'Library', usage: 'session-edits [era] [links] [--channel c] [--json]',
    description: 'The session-edit files by era, or (links) which songs have one linked',
    covers: ['sessionEditsApi.loadSessionEditFiles', 'sessionEditsApi.loadSessionEditLinks'],
    complete: (before, partial) => (before.length === 0 ? ['links'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['channel'])
      const channel = value.get('channel') ?? ''
      if (rest[0]?.toLowerCase() === 'links') {
        const links = await loadSessionEditLinks(channel)
        if (asJson(ctx, bool.has('json'), [...links.entries()].map(([song, l]) => ({ song, ...l })))) return
        ctx.print(`${links.size} song${links.size === 1 ? '' : 's'} have a session edit linked`)
        return
      }
      const files = await loadSessionEditFiles(channel)
      const era = rest.join(' ').toLowerCase()
      const shown = era ? files.filter((f) => f.era.toLowerCase().includes(era)) : files
      if (asJson(ctx, bool.has('json'), shown)) return
      if (shown.length === 0) { ctx.print('no session edits', 'dim'); return }
      ctx.print(pageLines(table(shown.map((f) => [f.era, f.name, f.duration ?? ''])).split('\n'), 100))
    },
  },
]
