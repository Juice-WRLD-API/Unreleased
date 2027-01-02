import { relativeTime } from '../../components/adminShared'
import { useStore } from '../../store/useStore'
import { findSessionZips } from '../juicewrldApi'
import { requestNewProject, requestOpenProject, requestOpenSession, requestRemaster } from '../sessionMakerOpen'
import {
  createStudioProject, deleteStudioProject, forgetSeparation, getRemasterMaterial, getSeparation, getStudioOptions, getStudioProject,
  listRemasterSongs, listSeparations, listStudioProjects, listUserEdits, requestSeparation, stemUrl, updateStudioProject,
  type Separation,
} from '../studioApi'
import { communityEditKindLabel } from '../communityEditsApi'
import { ls } from '../persist'
import { completeSongs, songFromArg } from './player'
import { asJson, confirmAction, fail, idArg, parseArgs, table, type TermCommand, type TermCtx } from './types'

// Studio (backend docs/44-studio.md): open a session or a fan remaster in the
// Studio view, vocal separation jobs, projects on this device and on the account,
// templates, and the Studio edits on someone's profile. The mixing itself only
// happens in the view.
const SUBS = ['open', 'new', 'local', 'versions', 'templates', 'template', 'remaster', 'remasters', 'separate', 'jobs', 'job', 'forget', 'projects', 'project', 'edits', 'options']
const USAGE = 'studio open <song> · new [name] [--template t] · local · versions <project> · templates · template delete <name> · remaster <song> · remasters [query] · separate <path> [--entry e] [--channel c] [--song s] [--wait] · jobs · job <id> · forget <id> · projects · project show|rename|delete <id> [name] · project open|save <project on this device> · edits <user id> · options'

// The projects Studio keeps on this device (lib/sessionMaker.ts LS_PROJECTS), read
// directly so the terminal doesn't load the editor's audio code.
interface LocalProject { v: 1; id: string; name: string; zipPath: string; cloudId?: string; studio?: { kind: string; songId: number }; bpm?: number | null; tracks: { clips?: unknown[] }[]; updatedAt: number }
const LOCAL_PROJECTS = 'sessionMaker:projects'

const localProjects = (): LocalProject[] => (ls.get<LocalProject[]>(LOCAL_PROJECTS) ?? []).filter((p) => p?.v === 1).sort((a, b) => b.updatedAt - a.updatedAt)
const localProject = (typed: string): LocalProject => {
  const name = typed.trim().toLowerCase(), all = localProjects(), hit = all.filter((p) => p.name.toLowerCase() === name || p.id === name)
  if (!name || hit.length !== 1) fail(hit.length ? `${hit.length} projects here are called that` : `no project on this device called "${typed}" (${all.slice(0, 5).map((p) => p.name).join(', ') || 'none'})`)
  return hit[0]
}
/** The rest of each project's name from the word being typed on, as completeSongs does it. */
const completeProject = (before: string[], partial: string): string[] => {
  const typed = [...before, partial].join(' ').toLowerCase(), skip = before.length ? before.join(' ').length + 1 : 0
  return localProjects().filter((p) => p.name.toLowerCase().startsWith(typed)).map((p) => p.name.slice(skip))
}
const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
/** Reads the templates' names and layouts, which live with the editor's code: loaded only when asked for. */
const templatesModule = (): Promise<typeof import('../studio/templates')> => import('../studio/templates')

const signedIn = (): void => { if (!useStore.getState().account) fail('sign in first (login)') }

const jobLine = (s: Separation): string => {
  const state = s.status === 'queued' && s.position ? `queued (#${s.position})` : s.status === 'processing' ? `processing ${Math.round(s.progress)}%` : s.status
  return `${s.id.slice(0, 8)} · ${state} · ${s.channel ? `${s.channel}:` : ''}${s.path}${s.entry ? ` › ${s.entry}` : ''}`
}

const jobDetail = (s: Separation): string => [
  jobLine(s),
  ...(s.error ? [`error: ${s.error}`] : []),
  ...(s.status === 'completed' ? [`vocal: ${stemUrl(s, 'vocal')}`, `instrumental: ${stemUrl(s, 'instrumental')}`] : []),
  `asked ${s.created_at ? relativeTime(s.created_at) : '?'}${s.finished_at ? ` · finished ${relativeTime(s.finished_at)}` : ''}`,
].join('\n')

/** A job id or the first characters of one from your list. */
async function jobArg(word: string | undefined, usage: string): Promise<string> {
  if (!word) fail(`usage: ${usage}`)
  if (/^[0-9a-f-]{36}$/i.test(word!)) return word!
  const hit = (await listSeparations()).filter((s) => s.id.startsWith(word!.toLowerCase()))
  if (hit.length !== 1) fail(hit.length ? `${word} matches ${hit.length} jobs; give more of the id` : `no job of yours starts with ${word}`)
  return hit[0].id
}

async function projectArg(word: string | undefined, usage: string): Promise<string> {
  if (!word) fail(`usage: ${usage}`)
  const all = await listStudioProjects()
  const hit = all.filter((p) => p.id.startsWith(word!.toLowerCase()) || p.name.toLowerCase() === word!.toLowerCase())
  if (hit.length !== 1) fail(hit.length ? `${word} matches ${hit.length} projects` : `no project matches ${word} (studio projects lists them)`)
  return hit[0].id
}

async function waitFor(ctx: TermCtx, id: string): Promise<Separation> {
  let last = ''
  for (;;) {
    const s = await getSeparation(id, ctx.signal)
    const line = jobLine(s)
    if (line !== last) { ctx.print(line, 'dim'); last = line }
    if (s.status === 'completed' || s.status === 'failed') return s
    await new Promise((r) => setTimeout(r, 4000))
    if (ctx.signal?.aborted) fail('stopped waiting (the job keeps running)')
  }
}

const studioCommand: TermCommand = {
  name: 'studio', aliases: ['stems'], group: 'Content',
  usage: USAGE,
  description: "Studio: open a song's studio session or a fan remaster in the Studio view, list the songs that can be remastered, separate a Files path (or a take inside a session zip) into vocal and instrumental and follow the job, start or open projects on this device, your projects saved on the account, and the Studio edits on someone's profile",
  covers: [
    'studioApi.getStudioOptions', 'studioApi.requestSeparation', 'studioApi.getSeparation', 'studioApi.listSeparations',
    'studioApi.forgetSeparation', 'studioApi.listRemasterSongs', 'studioApi.getRemasterMaterial', 'studioApi.listStudioProjects',
    'studioApi.getStudioProject', 'studioApi.updateStudioProject', 'studioApi.deleteStudioProject', 'studioApi.listUserEdits',
    'studioApi.createStudioProject',
  ],
  complete: (before, partial) => {
    const p = partial.toLowerCase()
    if (before.length === 0) return SUBS.filter((v) => v.startsWith(p))
    if (before.length >= 1 && (before[0] === 'open' || before[0] === 'remaster')) return completeSongs(before.slice(1), partial)
    if (before.length === 1 && before[0] === 'project') return ['open', 'show', 'rename', 'delete', 'save'].filter((v) => v.startsWith(p))
    if (before[0] === 'versions') return completeProject(before.slice(1), partial)
    if (before[0] === 'project' && (before[1] === 'open' || before[1] === 'save')) return completeProject(before.slice(2), partial)
    return []
  },
  run: async (args, ctx) => {
    const { rest, bool, value } = parseArgs(args, ['entry', 'channel', 'song', 'template'])
    const sub = (rest.shift() ?? 'projects').toLowerCase()
    const json = bool.has('json')

    if (sub === 'open') {
      if (!rest.length) fail('usage: studio open <song>')
      const song = await songFromArg(rest.join(' '))
      if (song.category !== 'recording_session') fail(`${song.name} isn't a studio session${song.category === 'unsurfaced' ? ' (studio remaster opens unsurfaced songs)' : ''}`)
      const zips = await findSessionZips(song)
      if (!zips.length) fail(`no session zip found for ${song.name}`)
      if (zips.length > 1) ctx.print(`${zips.length} zips match; opening ${zips[0].name}`, 'dim')
      requestOpenSession(zips[0].path)
      useStore.getState().setActiveView('studio')
      ctx.print(`opening ${zips[0].name} in Studio`, 'ok')
    } else if (sub === 'remaster') {
      if (!rest.length) fail('usage: studio remaster <song>')
      const song = await songFromArg(rest.join(' '))
      const m = await getRemasterMaterial(song.id)
      if (json && asJson(ctx, true, m)) return
      if (!m.instrumentals.length && !m.snippets.length) fail(`nothing to remaster ${song.name} from: no instrumental or snippets in Files`)
      const separated = m.snippets.filter((s) => s.separation?.status === 'completed').length
      ctx.print(`${m.instrumentals.length} instrumental${m.instrumentals.length === 1 ? '' : 's'} · ${m.snippets.length} snippet${m.snippets.length === 1 ? '' : 's'} (${separated} separated)`, 'dim')
      requestRemaster(song.id, song.name)
      useStore.getState().setActiveView('studio')
      ctx.print(`opening a fan remaster of ${song.name} in Studio`, 'ok')
    } else if (sub === 'remasters') {
      const q = rest.join(' ').toLowerCase()
      const songs = (await listRemasterSongs()).filter((s) => !q || s.name.toLowerCase().includes(q))
      if (asJson(ctx, json, songs)) return
      if (!songs.length) { ctx.print(q ? `no remaster songs match "${q}"` : 'no songs to remaster yet', 'dim'); return }
      ctx.print(`${table(songs.map((s) => [`#${s.public_id ?? s.id}`, s.name, s.era ?? '']))}\n${songs.length} song${songs.length === 1 ? '' : 's'} · studio remaster <song>`)
    } else if (sub === 'separate') {
      signedIn()
      const path = rest.join(' ').trim()
      if (!path) fail('usage: studio separate <path> [--entry e] [--channel c] [--song s] [--wait]')
      const song = value.has('song') ? await songFromArg(value.get('song')!) : null
      const s = await requestSeparation({ path, entry: value.get('entry') ?? null, channel: value.get('channel') ?? null, song: song?.id ?? null })
      if (!bool.has('wait')) {
        if (asJson(ctx, json, s)) return
        ctx.print(jobDetail(s), s.status === 'failed' ? 'error' : 'ok')
        if (s.status !== 'completed' && s.status !== 'failed') ctx.print(`studio job ${s.id.slice(0, 8)} checks it · --wait follows it`, 'dim')
        return
      }
      const done = await waitFor(ctx, s.id)
      if (asJson(ctx, json, done)) return
      ctx.print(jobDetail(done), done.status === 'failed' ? 'error' : 'ok')
    } else if (sub === 'jobs') {
      signedIn()
      const list = await listSeparations()
      if (asJson(ctx, json, list)) return
      ctx.print(list.length ? list.map(jobLine).join('\n') : 'no separations yet (studio separate <path>)', list.length ? undefined : 'dim')
    } else if (sub === 'job') {
      const id = await jobArg(rest[0], 'studio job <id> [--wait]')
      const s = bool.has('wait') ? await waitFor(ctx, id) : await getSeparation(id, ctx.signal)
      if (asJson(ctx, json, s)) return
      ctx.print(jobDetail(s))
    } else if (sub === 'forget') {
      signedIn()
      const id = await jobArg(rest[0], 'studio forget <id>')
      await forgetSeparation(id)
      ctx.print('taken off your list (the stems stay on the server)', 'ok')
    } else if (sub === 'projects') {
      signedIn()
      const list = await listStudioProjects()
      if (asJson(ctx, json, list)) return
      if (!list.length) { ctx.print('no projects on your account (save one from its menu in Studio)', 'dim'); return }
      ctx.print(table(list.map((p) => [p.id.slice(0, 8), p.name, p.kind, p.song_name ?? '', relativeTime(p.updated_at)])))
    } else if (sub === 'local') {
      const all = localProjects()
      if (asJson(ctx, json, all.map(({ id, name, bpm, tracks, zipPath, cloudId, updatedAt }) => ({ id, name, bpm: bpm ?? null, tracks: tracks.length, clips: tracks.reduce((n, t) => n + (t.clips?.length ?? 0), 0), session: zipPath || null, account: cloudId ?? null, updatedAt })))) return
      if (!all.length) { ctx.print('no projects on this device (studio new starts one)', 'dim'); return }
      ctx.print(`${table(all.map((p) => [p.name, count(p.tracks.length, 'track'), count(p.tracks.reduce((n, t) => n + (t.clips?.length ?? 0), 0), 'clip'), p.bpm ? `${Math.round(p.bpm * 10) / 10} BPM` : '', p.cloudId ? 'on your account' : '', relativeTime(new Date(p.updatedAt).toISOString())]))}\nstudio project open <name>`)
    } else if (sub === 'new') {
      const name = rest.join(' ').trim() || undefined, template = value.get('template')
      if (template !== undefined && !(await templatesModule()).setupNamed(template)) fail(`no template called "${template}" (studio templates lists them)`)
      if (name && localProjects().some((p) => p.name.toLowerCase() === name.toLowerCase())) fail(`there's already a project called ${name} here (studio project open ${name})`)
      requestNewProject(name, template)
      useStore.getState().setActiveView('studio')
      ctx.print(`starting ${name ?? 'a new project'} in Studio${template ? ` from ${template}` : ''}`, 'ok')
    } else if (sub === 'versions') {
      const p = localProject(rest.join(' '))
      const list = await (await import('../studio/versions')).versionsOf(p.id)
      if (asJson(ctx, json, list.map(({ id, at, name }) => ({ id, at, name: name ?? null })))) return
      ctx.print(list.length ? `${table(list.map((v) => [relativeTime(new Date(v.at).toISOString()), v.name ?? 'kept by itself', count(v.data.tracks.length, 'track'), count(v.data.tracks.reduce((n, t) => n + t.clips.length, 0), 'clip')]))}\nbring one back from History (H) in Studio` : `no versions of ${p.name} yet`, list.length ? undefined : 'dim')
    } else if (sub === 'templates') {
      const t = await templatesModule(), own = t.savedTemplates()
      if (asJson(ctx, json, { yours: own.map((x) => ({ name: x.name, tracks: x.setup.tracks.length, at: x.at })), ready: t.READY_TEMPLATES.map((x) => x.name) })) return
      ctx.print(`${table([...own.map((x) => [x.name, `yours, ${count(x.setup.tracks.length, 'track')}`]), ...t.READY_TEMPLATES.map((x) => [x.name, x.hint])])}\nstudio new [name] --template "<template>"`)
    } else if (sub === 'template') {
      if ((rest.shift() ?? '').toLowerCase() !== 'delete' || !rest.length) fail('usage: studio template delete <name>')
      const t = await templatesModule(), name = rest.join(' ').trim().toLowerCase(), hit = t.savedTemplates().find((x) => x.name.toLowerCase() === name)
      if (!hit) fail(`none of your templates is called "${rest.join(' ')}"`)
      if (!(await confirmAction(ctx, `Delete the template ${hit!.name}? Projects made from it stay.`, bool.has('y')))) return
      t.deleteTemplate(hit!.id)
      ctx.print(`deleted ${hit!.name}`, 'ok')
    } else if (sub === 'project' && rest[0]?.toLowerCase() === 'open') {
      const p = localProject(rest.slice(1).join(' '))
      requestOpenProject(p.id)
      useStore.getState().setActiveView('studio')
      ctx.print(`opening ${p.name} in Studio`, 'ok')
    } else if (sub === 'project') {
      signedIn()
      const action = (rest.shift() ?? '').toLowerCase()
      if (action === 'show') {
        const p = await getStudioProject(await projectArg(rest[0], 'studio project show <id>'))
        if (asJson(ctx, json, p)) return
        const data = p.data as { tracks?: { clips?: unknown[] }[] } | null
        const clips = data?.tracks?.reduce((n, t) => n + (t.clips?.length ?? 0), 0) ?? 0
        ctx.print(`${p.name} · ${p.kind}${p.song_name ? ` · ${p.song_name}` : ''}\n${data?.tracks?.length ?? 0} lanes · ${clips} clips · saved ${relativeTime(p.updated_at)}`)
      } else if (action === 'rename') {
        const id = await projectArg(rest.shift(), 'studio project rename <id> <name>')
        const name = rest.join(' ').trim()
        if (!name) fail('usage: studio project rename <id> <name>')
        const p = await updateStudioProject(id, { name })
        ctx.print(`renamed to ${p.name}`, 'ok')
      } else if (action === 'save') {
        const local = localProjects(), p = localProject(rest.join(' '))
        const fields = { name: p.name, kind: p.studio?.kind === 'remaster' ? 'remaster' as const : p.zipPath ? 'session' as const : 'blank' as const, song: p.studio?.songId ?? null }
        if (p.cloudId) {
          const { cloudId: _, ...data } = p
          await updateStudioProject(p.cloudId, { ...fields, data })
          ctx.print(`updated ${p.name} on your account`, 'ok')
        } else {
          const rec = await createStudioProject({ ...fields, data: p })
          ls.set(LOCAL_PROJECTS, local.map((x) => (x.id === p.id ? { ...x, cloudId: rec.id } : x)))
          ctx.print(`saved ${p.name} to your account (${rec.id.slice(0, 8)})`, 'ok')
        }
      } else if (action === 'delete') {
        const id = await projectArg(rest[0], 'studio project delete <id>')
        if (!(await confirmAction(ctx, 'Delete this project from your account? Copies on your devices stay.', bool.has('y')))) return
        await deleteStudioProject(id)
        ctx.print('deleted from your account', 'ok')
      } else fail('usage: studio project show|rename|delete <id> [name] · project open|save <project on this device>')
    } else if (sub === 'edits') {
      const id = idArg(rest[0], 'studio edits <user id>')
      const page = await listUserEdits(id, ['studio_edit', 'remaster'])
      if (asJson(ctx, json, page)) return
      if (!page.results.length) { ctx.print('no Studio edits posted yet', 'dim'); return }
      ctx.print(table(page.results.map((e) => [`#${e.id}`, e.title, communityEditKindLabel(e.kind), e.song_name ?? '', relativeTime(e.created_at)])))
    } else if (sub === 'options') {
      const o = await getStudioOptions()
      if (asJson(ctx, json, o)) return
      ctx.print([
        o.separation_available ? `separation: on (${o.model})` : `separation: off${o.unavailable_reason ? ` (${o.unavailable_reason})` : ''}`,
        `up to ${Math.round(o.max_seconds / 60)} min of audio · ${o.active_limit} jobs at once · ${o.rate}`,
        `up to ${o.max_projects} projects on an account`,
      ].join('\n'))
    } else fail(`usage: ${USAGE}`)
  },
}

export const STUDIO_COMMANDS: TermCommand[] = [studioCommand]
