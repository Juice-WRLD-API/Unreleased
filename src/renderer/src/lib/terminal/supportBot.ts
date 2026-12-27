import { relativeTime } from '../../components/adminShared'
import {
  addSupportNote, clearSupportGaps, createSupportArticle, deleteSupportArticle, deleteSupportConversation,
  deleteSupportGap, deleteSupportMessage, deleteSupportNote, draftSupportArticle, forgetSupportPerson,
  forgetSupportThread, getSupportArticles, getSupportBotState, getSupportConversation, getSupportConversations,
  getSupportFiles, getSupportGaps, getSupportNotes, getSupportPeople, getSupportPrompts, getSupportSettings,
  getSupportStatus, getSupportTicket, getSupportTickets, removeSupportFile, setSupportThread, updateSupportArticle,
  updateSupportConversation, updateSupportMessage, updateSupportNote, updateSupportPrompt, updateSupportSettings,
  updateSupportTicket,
  type SupportTicketStatus, type SupportTuningKey,
} from '../supportBotApi'
import { asJson, confirmAction, fail, idArg, oneLine, parseArgs, parseBool, table, type TermCommand, type TermCtx } from './types'

// The Discord support bot, as Admin -> Support bot shows it. Everything that tab can change, this can too.

const SUBS = [
  'status', 'on', 'off', 'settings', 'set', 'tune', 'prompts', 'prompt', 'articles', 'article', 'draft', 'files', 'file',
  'tickets', 'ticket', 'convos', 'convo', 'message', 'people', 'person', 'gaps', 'gap', 'threads', 'thread',
]
const TICKET_STATUSES: SupportTicketStatus[] = ['open', 'in_progress', 'resolved', 'closed', 'duplicate']

const USAGE = [
  'supportbot [status] · on · off',
  'settings · set personality|temperature|remember|channels|roles <value> · tune [<key> <value>|reset]',
  'prompts · prompt <key> [set <text>|clear]',
  'articles [<words>] [--drafts] · article <id> [on|off|delete|title <text>|body <text>] · article add --title <t> <body> · draft <transcript>',
  'files · file remove <path>',
  'tickets [<words>] [--done|--all] [--kind bug|suggestion] · ticket <id> [status <s>|note <text>|dup <id>|dup none]',
  'convos [<words>] [--staff|--all] [--user <discord id>] · convo <id> [close|reopen|staff|handled|delete]',
  'message <id> edit <text> · message <id> delete',
  'people [<words>] · person <discord id> [note <text>|edit <n> <text>|forget <n>|forget all]',
  'gaps [--days <n>] [--topics] · gaps clear · gap <id> delete',
  'threads · thread <id> follow|unfollow|staff|unstaff|forget',
].join('\n  ')

/** The raw text after the first `skip` words of `args`, with `\n` as a line break. */
function textAfter(args: string, skip: number): string {
  const re = /"(?:[^"\\]|\\.)*"|'[^']*'|\S+/g
  let end = 0
  for (let i = 0; i < skip; i++) {
    const m = re.exec(args)
    if (!m) return ''
    end = m.index + m[0].length
  }
  let text = args.slice(end).replace(/(^|\s)(-y|--json)(?=\s|$)/g, '$1').trim()
  if (/^".*"$/s.test(text) || /^'.*'$/s.test(text)) text = text.slice(1, -1)
  return text.replace(/\\n/g, '\n')
}

const need = (text: string, usage: string): string => (text.trim() ? text : fail(`usage: supportbot ${usage}`))

async function status(ctx: TermCtx, json: boolean): Promise<void> {
  const [s, state] = await Promise.all([getSupportStatus(), getSupportBotState().catch(() => null)])
  if (asJson(ctx, json, { status: s, state })) return
  const p = state?.presence
  ctx.print(table([
    ['Discord bot', p ? (p.online ? `online${p.name ? ` as ${p.name}` : ''}` : `offline, last seen ${relativeTime(p.seen_at)}`) : 'unknown (administrators only)'],
    ['Answering', state ? (state.answering ? 'yes' : 'turned off') : '?'],
    ['Model', s.model_server ? s.model : 'down'],
    ['Embeddings', s.embeddings === null ? 'keywords only' : s.embeddings ? s.embed_model ?? '' : 'down'],
    ['Help', `${s.articles} articles on, ${s.chunks} pieces (${s.embedded_chunks} embedded)`],
    ['Open tickets', `${s.open_tickets.bug ?? 0} bugs, ${s.open_tickets.suggestion ?? 0} suggestions`],
    ['Waiting for staff', String(s.waiting_for_staff)],
    ['Threads', state ? String(state.threads.length) : '?'],
  ], 60))
}

async function settingsCmd(ctx: TermCtx, sub: string, rest: string[], args: string, json: boolean): Promise<void> {
  if (sub === 'settings') {
    const s = await getSupportSettings()
    if (asJson(ctx, json, s)) return
    ctx.print(table([
      ['Answering', s.answering ? 'yes' : 'turned off'],
      ['Temperature', String(s.temperature)],
      ['Remember people', s.remember_members ? 'on' : 'off'],
      ['Support channels', s.support_channel_ids.join(', ') || 'none'],
      ['Staff roles', s.staff_role_ids.join(', ') || 'none'],
      ['Personality', oneLine(s.personality, 60) || 'none'],
      ['Changed', `${relativeTime(s.updated_at)}${s.updated_by ? ` by ${s.updated_by}` : ''}`],
    ], 60))
    return
  }
  if (sub === 'on' || sub === 'off') {
    await updateSupportSettings({ answering: sub === 'on' })
    ctx.print(sub === 'on' ? 'the bot answers again (within 30 s)' : 'the bot is turned off: it reads and answers nothing (within 30 s)', 'ok')
    return
  }
  if (sub === 'set') {
    const field = (rest[0] ?? '').toLowerCase()
    const raw = textAfter(args, 2)
    let patch: Parameters<typeof updateSupportSettings>[0]
    if (field === 'personality') patch = { personality: raw }
    else if (field === 'temperature') {
      const t = Number(raw)
      if (!(t >= 0 && t <= 1)) fail('temperature is 0 to 1')
      patch = { temperature: t }
    } else if (field === 'remember') {
      const on = parseBool(raw)
      if (on === null) fail('usage: supportbot set remember on|off')
      patch = { remember_members: on as boolean }
    } else if (field === 'channels' || field === 'roles') {
      const ids = raw.trim() === '-' ? [] : raw.split(/[\s,]+/).filter(Boolean)
      if (ids.some((id) => !/^\d{5,25}$/.test(id))) fail('give Discord ids, separated by spaces or commas (none: "set channels -")')
      patch = field === 'channels' ? { support_channel_ids: ids } : { staff_role_ids: ids }
    } else return fail('usage: supportbot set personality|temperature|remember|channels|roles <value>')
    const s = await updateSupportSettings(patch)
    if (asJson(ctx, json, s)) return
    ctx.print(`saved ${field}`, 'ok')
    return
  }
  // tune
  if (!rest.length) {
    const s = await getSupportSettings()
    if (asJson(ctx, json, s.tuning)) return
    ctx.print(table(s.tuning.map((t) => [t.key, String(t.value), t.overridden ? `set here (.env ${t.env_value})` : 'from .env', t.label]), 50))
    return
  }
  const key = rest[0] as SupportTuningKey
  const raw = rest[1]
  if (raw === undefined) fail(`usage: supportbot tune ${key} <value>|reset`)
  let v: number | string | boolean | null
  if (raw.toLowerCase() === 'reset') v = null
  else if (parseBool(raw) !== null && key === 'self_learn') v = parseBool(raw)
  else if (key === 'chat_rate') v = raw
  else v = Number(raw)
  const s = await updateSupportSettings({ tuning: { [key]: v } })
  const row = s.tuning.find((t) => t.key === key)
  if (asJson(ctx, json, row)) return
  ctx.print(`${key} is now ${row?.value}${row?.overridden ? '' : ' (from .env)'}`, 'ok')
}

async function promptsCmd(ctx: TermCtx, sub: string, rest: string[], args: string, json: boolean, yes: boolean): Promise<void> {
  const prompts = await getSupportPrompts()
  if (sub === 'prompts') {
    if (asJson(ctx, json, prompts)) return
    ctx.print(table(prompts.map((p) => [p.key, p.label, p.text ? `${p.text.length} chars` : 'EMPTY', p.used]), 60))
    return
  }
  const p = prompts.find((x) => x.key === (rest[0] ?? '').toLowerCase()) ?? fail(`which prompt? ${prompts.map((x) => x.key).join(', ')}`)
  const action = (rest[1] ?? '').toLowerCase()
  if (!action) {
    if (asJson(ctx, json, p)) return
    ctx.print(`${p.label} (${p.key}) · ${p.used}`, 'dim')
    ctx.print(p.text || '(empty)')
    return
  }
  if (action === 'set' || action === 'clear') {
    const text = action === 'clear' ? '' : need(textAfter(args, 3), `prompt ${p.key} set <text>`)
    if (!text && !(await confirmAction(ctx, `Empty the ${p.label} prompt? There is no default to go back to.`, yes))) return
    const saved = await updateSupportPrompt(p.key, text)
    if (asJson(ctx, json, saved)) return
    ctx.print(`${p.key} ${text ? `saved (${saved.text.length} chars)` : 'emptied'}`, 'ok')
    return
  }
  fail(`usage: supportbot prompt ${p.key} [set <text>|clear]`)
}

async function articlesCmd(ctx: TermCtx, sub: string, rest: string[], args: string, json: boolean, yes: boolean, drafts: boolean, title?: string): Promise<void> {
  if (sub === 'articles') {
    const d = await getSupportArticles({ q: rest.join(' '), draft: drafts || undefined })
    if (asJson(ctx, json, d)) return
    if (!d.results.length) { ctx.print(drafts ? 'no drafts waiting' : 'no article matches', 'dim'); return }
    ctx.print(table(d.results.map((a) => [`#${a.id}`, a.title, a.draft ? 'draft' : a.enabled ? 'on' : 'off', `${a.chunk_count} pieces`, relativeTime(a.updated_at)]), 50))
    return
  }
  if (sub === 'draft') {
    const transcript = need(textAfter(args, 1), 'draft <transcript: [USER] ... [STAFF] ...>')
    const r = await draftSupportArticle(transcript)
    if (asJson(ctx, json, r)) return
    if ('skipped' in r) ctx.print(`nothing drafted: ${r.reason}`, 'dim')
    else ctx.print(`drafted #${r.id} ${r.title} (off until approved: supportbot article ${r.id} on)`, 'ok')
    return
  }
  if ((rest[0] ?? '').toLowerCase() === 'add') {
    if (!title) fail('usage: supportbot article add --title <title> <body>')
    const body = need(textAfter(args, 2).replace(/--title\s+("[^"]*"|'[^']*'|\S+)/, '').trim(), 'article add --title <title> <body>')
    const a = await createSupportArticle({ title: title as string, body })
    if (asJson(ctx, json, a)) return
    ctx.print(`added #${a.id} ${a.title}`, 'ok')
    return
  }
  const id = idArg(rest[0], 'supportbot article <id> [on|off|delete|title <text>|body <text>]')
  const action = (rest[1] ?? '').toLowerCase()
  if (!action) {
    const d = await getSupportArticles({})
    const a = d.results.find((x) => x.id === id) ?? (await getSupportArticles({ draft: true })).results.find((x) => x.id === id) ?? fail(`no article #${id}`)
    if (asJson(ctx, json, a)) return
    ctx.print(`#${a.id} ${a.title} · ${a.draft ? 'draft' : a.enabled ? 'on' : 'off'}`, 'dim')
    ctx.print(a.body)
    return
  }
  if (action === 'delete') {
    if (!(await confirmAction(ctx, `Delete article #${id}? This can't be undone (off keeps it).`, yes))) return
    await deleteSupportArticle(id)
    ctx.print(`deleted #${id}`, 'ok')
    return
  }
  const patch = action === 'on' || action === 'off' ? { enabled: action === 'on' }
    : action === 'title' ? { title: need(textAfter(args, 3), `article ${id} title <text>`) }
    : action === 'body' ? { body: need(textAfter(args, 3), `article ${id} body <text>`) }
    : fail('usage: supportbot article <id> [on|off|delete|title <text>|body <text>]')
  const a = await updateSupportArticle(id, patch)
  if (asJson(ctx, json, a)) return
  ctx.print(`#${a.id} ${a.title} saved${'enabled' in patch ? ` (${a.enabled ? 'on' : 'off'})` : ''}`, 'ok')
}

async function ticketsCmd(ctx: TermCtx, sub: string, rest: string[], args: string, json: boolean, bool: Set<string>, kind?: string, limit?: number): Promise<void> {
  if (sub === 'tickets') {
    const status: SupportTicketStatus[] | undefined = bool.has('all') ? undefined : bool.has('done') ? ['resolved', 'closed', 'duplicate'] : ['open', 'in_progress']
    if (kind && kind !== 'bug' && kind !== 'suggestion') fail('--kind is bug or suggestion')
    const d = await getSupportTickets({ status, kind: kind as 'bug' | 'suggestion' | undefined, q: rest.join(' '), limit: limit ?? 50 })
    if (asJson(ctx, json, d)) return
    if (!d.results.length) { ctx.print('no ticket matches', 'dim'); return }
    ctx.print(table(d.results.map((t) => [`#${t.id}`, t.kind, t.status, oneLine(t.title, 50), t.reporter_name || t.reporter_discord_id, relativeTime(t.created_at)]), 50))
    if (d.count > d.results.length) ctx.print(`showing ${d.results.length} of ${d.count}`, 'dim')
    return
  }
  const id = idArg(rest[0], 'supportbot ticket <id> [status <s>|note <text>|dup <id>|dup none]')
  const action = (rest[1] ?? '').toLowerCase()
  if (!action) {
    const t = await getSupportTicket(id)
    if (asJson(ctx, json, t)) return
    ctx.print(`#${t.id} ${t.title} · ${t.kind} · ${t.status}`, 'dim')
    ctx.print(table([
      ['Reporter', `${t.reporter_name || t.reporter_discord_id}${t.supporter_count > 1 ? ` +${t.supporter_count - 1}` : ''}`],
      ['Platform', `${t.platform} ${t.app_version}`.trim() || '—'],
      ['Summary', t.summary], ['Steps', t.steps || '—'], ['Expected', t.expected || '—'], ['Actual', t.actual || '—'],
      ['Staff notes', t.staff_notes || '—'], ['Duplicate of', t.duplicate_of ? `#${t.duplicate_of}` : '—'],
    ], 80))
    return
  }
  let patch: Parameters<typeof updateSupportTicket>[1]
  if (action === 'status') {
    const s = (rest[2] ?? '').toLowerCase().replace('-', '_') as SupportTicketStatus
    if (!TICKET_STATUSES.includes(s)) fail(`status is one of ${TICKET_STATUSES.join(', ')}`)
    patch = { status: s }
  } else if (action === 'note') patch = { staff_notes: textAfter(args, 3) }
  else if (action === 'dup') patch = { duplicate_of: (rest[2] ?? '').toLowerCase() === 'none' ? null : idArg((rest[2] ?? '').replace('#', ''), `supportbot ticket ${id} dup <id>`) }
  else return fail('usage: supportbot ticket <id> [status <s>|note <text>|dup <id>|dup none]')
  const t = await updateSupportTicket(id, patch)
  if (asJson(ctx, json, t)) return
  ctx.print(`#${t.id} saved (${t.status})`, 'ok')
}

async function convosCmd(ctx: TermCtx, sub: string, rest: string[], args: string, json: boolean, bool: Set<string>, yes: boolean, user?: string, limit?: number): Promise<void> {
  if (sub === 'convos') {
    const d = await getSupportConversations({
      q: rest.join(' '), user, open: bool.has('all') || bool.has('staff') ? undefined : true,
      needsStaff: bool.has('staff') ? true : undefined, limit: limit ?? 50,
    })
    if (asJson(ctx, json, d)) return
    if (!d.results.length) { ctx.print('no conversation matches', 'dim'); return }
    ctx.print(table(d.results.map((c) => [
      String(c.id), c.discord_username || c.discord_user_id, `${c.message_count ?? 0} msgs`,
      c.closed_at ? 'closed' : c.needs_staff ? 'WAITING FOR STAFF' : 'open', relativeTime(c.updated_at), oneLine(c.last_message?.content, 40),
    ]), 40))
    if (d.count > d.results.length) ctx.print(`showing ${d.results.length} of ${d.count}`, 'dim')
    return
  }
  if (sub === 'message') {
    const id = idArg(rest[0], 'supportbot message <id> edit <text>|delete')
    const action = (rest[1] ?? '').toLowerCase()
    if (action === 'edit') {
      const m = await updateSupportMessage(id, need(textAfter(args, 3), `message ${id} edit <text>`))
      if (asJson(ctx, json, m)) return
      ctx.print(`message ${id} saved`, 'ok')
    } else if (action === 'delete') {
      if (!(await confirmAction(ctx, `Delete message ${id}? The bot will no longer remember it being said.`, yes))) return
      await deleteSupportMessage(id)
      ctx.print(`message ${id} deleted`, 'ok')
    } else fail('usage: supportbot message <id> edit <text>|delete')
    return
  }
  const id = idArg(rest[0], 'supportbot convo <id> [close|reopen|staff|handled|delete]')
  const action = (rest[1] ?? '').toLowerCase()
  if (!action) {
    const c = await getSupportConversation(id)
    if (asJson(ctx, json, c)) return
    ctx.print(`${c.discord_username || c.discord_user_id} in ${c.key} · ${c.closed_at ? 'closed' : 'open'}${c.needs_staff ? ' · waiting for staff' : ''}`, 'dim')
    for (const m of c.messages ?? []) {
      ctx.print(`[${m.id}] ${m.role === 'assistant' ? 'BOT' : 'MEMBER'} ${relativeTime(m.created_at)}${m.tool_calls.length ? ` (used ${m.tool_calls.map((t) => t.name).join(', ')})` : ''}`, 'dim')
      ctx.print(m.content)
    }
    return
  }
  if (action === 'delete') {
    if (!(await confirmAction(ctx, `Delete conversation ${id} and its messages? This can't be undone.`, yes))) return
    await deleteSupportConversation(id)
    ctx.print(`conversation ${id} deleted`, 'ok')
    return
  }
  const patch = action === 'close' ? { closed: true } : action === 'reopen' ? { closed: false }
    : action === 'staff' ? { needs_staff: true } : action === 'handled' ? { needs_staff: false }
    : fail('usage: supportbot convo <id> [close|reopen|staff|handled|delete]')
  const c = await updateSupportConversation(id, patch)
  if (asJson(ctx, json, c)) return
  ctx.print(`conversation ${id}: ${c.closed_at ? 'closed' : 'open'}${c.needs_staff ? ', waiting for staff' : ''}`, 'ok')
}

async function peopleCmd(ctx: TermCtx, sub: string, rest: string[], args: string, json: boolean, yes: boolean): Promise<void> {
  if (sub === 'people') {
    const d = await getSupportPeople(rest.join(' '))
    if (asJson(ctx, json, d)) return
    if (!d.results.length) { ctx.print('nobody matches', 'dim'); return }
    ctx.print(table(d.results.map((p) => [p.discord_user_id, p.name || '—', `${p.conversations} convos`, `${p.notes} notes`, p.last_seen ? relativeTime(p.last_seen) : '—']), 40))
    if (!d.remembering) ctx.print('remembering is off (supportbot set remember on)', 'dim')
    return
  }
  const id = rest[0] && /^\d{5,25}$/.test(rest[0]) ? rest[0] : fail('usage: supportbot person <discord id> [note <text>|edit <n> <text>|forget <n>|forget all]')
  const action = (rest[1] ?? '').toLowerCase()
  let d
  if (!action) d = await getSupportNotes(id)
  else if (action === 'note') d = await addSupportNote(id, need(textAfter(args, 3), `person ${id} note <text>`))
  else if (action === 'edit') d = await updateSupportNote(id, idArg(rest[2], `supportbot person ${id} edit <n> <text>`), need(textAfter(args, 4), `person ${id} edit <n> <text>`))
  else if (action === 'forget' && (rest[2] ?? '').toLowerCase() === 'all') {
    if (!(await confirmAction(ctx, `Forget every note about ${id}?`, yes))) return
    d = await forgetSupportPerson(id)
  } else if (action === 'forget') d = await deleteSupportNote(id, idArg(rest[2], `supportbot person ${id} forget <n>|all`))
  else return fail('usage: supportbot person <discord id> [note <text>|edit <n> <text>|forget <n>|forget all]')
  if (asJson(ctx, json, d)) return
  if (!d.notes.length) ctx.print(`no notes about ${id}`, 'dim')
  else ctx.print(table(d.notes.map((n) => [`${n.number}.`, n.note, n.added_by_staff ? 'staff' : 'themselves', relativeTime(n.created_at)]), 70))
}

async function gapsCmd(ctx: TermCtx, sub: string, rest: string[], json: boolean, bool: Set<string>, yes: boolean, days?: number): Promise<void> {
  if (sub === 'gap') {
    const id = idArg(rest[0], 'supportbot gap <id> delete')
    if ((rest[1] ?? '').toLowerCase() !== 'delete') fail('usage: supportbot gap <id> delete')
    await deleteSupportGap(id)
    ctx.print(`question ${id} deleted`, 'ok')
    return
  }
  if ((rest[0] ?? '').toLowerCase() === 'clear') {
    if (!(await confirmAction(ctx, 'Mark every unanswered question so far as dealt with?', yes))) return
    const { cleared } = await clearSupportGaps()
    ctx.print(`marked ${cleared} as dealt with`, 'ok')
    return
  }
  const d = await getSupportGaps(days ?? 14, bool.has('topics'))
  if (asJson(ctx, json, d)) return
  for (const t of d.topics ?? []) ctx.print(`${t.topic} (${t.count}): ${oneLine(t.examples.join(' · '), 80)}`)
  if (d.topics) ctx.print('')
  if (!d.questions.length) { ctx.print(`nothing unanswered in ${d.days} days`, 'dim'); return }
  ctx.print(table(d.questions.map((g) => [String(g.id), oneLine(g.question, 70), relativeTime(g.created_at)]), 70))
  if (d.count > d.questions.length) ctx.print(`the latest ${d.questions.length} of ${d.count}`, 'dim')
}

async function filesCmd(ctx: TermCtx, sub: string, rest: string[], json: boolean, yes: boolean): Promise<void> {
  const files = await getSupportFiles()
  if (sub === 'files') {
    if (asJson(ctx, json, files)) return
    if (!files.length) { ctx.print('no files are indexed', 'dim'); return }
    ctx.print(table(files.map((f) => [f.path, `${f.chunks} pieces`, relativeTime(f.updated_at)]), 70))
    return
  }
  if ((rest[0] ?? '').toLowerCase() !== 'remove') fail('usage: supportbot file remove <path>')
  const path = rest.slice(1).join(' ')
  const f = files.find((x) => x.path === path || x.source === path) ?? fail(`no indexed file ${path || '(none given)'}`)
  if (!(await confirmAction(ctx, `Take ${f.path} out of help search?`, yes))) return
  await removeSupportFile(f.source)
  ctx.print(`${f.path} is out of help search until support_index runs over it again`, 'ok')
}

async function threadsCmd(ctx: TermCtx, sub: string, rest: string[], json: boolean): Promise<void> {
  if (sub === 'threads') {
    const s = await getSupportBotState()
    if (asJson(ctx, json, s.threads)) return
    if (!s.threads.length) { ctx.print('the bot follows no thread', 'dim'); return }
    ctx.print(table(s.threads.map((t) => [t.thread_id, oneLine(t.name, 40) || '—', t.staff_took_over ? 'staff took over' : 'following', relativeTime(t.updated_at)]), 40))
    return
  }
  const id = rest[0] && /^\d{5,25}$/.test(rest[0]) ? rest[0] : fail('usage: supportbot thread <id> follow|unfollow|staff|unstaff|forget')
  const action = (rest[1] ?? '').toLowerCase()
  if (action === 'forget') {
    const r = await forgetSupportThread(id, true)
    if (asJson(ctx, json, r)) return
    ctx.print(`forgot thread ${id}${r.closed ? ` and started its conversation over` : ''}`, 'ok')
    return
  }
  const patch = action === 'follow' ? { following: true } : action === 'unfollow' ? { following: false }
    : action === 'staff' ? { staff_took_over: true } : action === 'unstaff' ? { staff_took_over: false }
    : fail('usage: supportbot thread <id> follow|unfollow|staff|unstaff|forget')
  const r = await setSupportThread(id, patch)
  if (asJson(ctx, json, r)) return
  ctx.print(`thread ${id}: ${r.following ? 'following' : 'not following'}${r.staff_took_over ? ', staff took over' : ''} (the bot picks it up within 30 s)`, 'ok')
}

export const SUPPORT_BOT_COMMANDS: TermCommand[] = [
  {
    name: 'supportbot', aliases: ['sbot'], group: 'Admin',
    usage: USAGE,
    description: 'The Discord support bot: turn it on or off, its settings, tuning and prompts, help articles and drafts, tickets, every conversation and message it stored, the notes it keeps about people, unanswered questions, indexed files and the threads it follows. Trusted accounts reach tickets, articles, gaps and status; the rest is for administrators. Changes reach the bot within 30 seconds.',
    covers: [
      'supportBotApi.getSupportStatus', 'supportBotApi.getSupportBotState', 'supportBotApi.getSupportSettings',
      'supportBotApi.updateSupportSettings', 'supportBotApi.getSupportPrompts', 'supportBotApi.updateSupportPrompt',
      'supportBotApi.getSupportArticles', 'supportBotApi.createSupportArticle', 'supportBotApi.updateSupportArticle',
      'supportBotApi.deleteSupportArticle', 'supportBotApi.draftSupportArticle', 'supportBotApi.getSupportFiles',
      'supportBotApi.removeSupportFile', 'supportBotApi.getSupportTickets', 'supportBotApi.getSupportTicket',
      'supportBotApi.updateSupportTicket', 'supportBotApi.getSupportGaps', 'supportBotApi.deleteSupportGap',
      'supportBotApi.clearSupportGaps', 'supportBotApi.getSupportConversations', 'supportBotApi.getSupportConversation',
      'supportBotApi.updateSupportConversation', 'supportBotApi.deleteSupportConversation',
      'supportBotApi.updateSupportMessage', 'supportBotApi.deleteSupportMessage', 'supportBotApi.getSupportPeople',
      'supportBotApi.getSupportNotes', 'supportBotApi.addSupportNote', 'supportBotApi.updateSupportNote',
      'supportBotApi.deleteSupportNote', 'supportBotApi.forgetSupportPerson', 'supportBotApi.setSupportThread',
      'supportBotApi.forgetSupportThread',
    ],
    complete: (before, partial) => (before.length === 0 ? SUBS.filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['limit', 'kind', 'user', 'days', 'title'])
      const json = bool.has('json')
      const yes = bool.has('y')
      const first = (rest[0] ?? '').toLowerCase()
      const sub = SUBS.includes(first) ? (rest.shift(), first) : 'status'
      const limit = value.has('limit') ? Math.max(1, Math.min(200, Number(value.get('limit')) || 50)) : undefined
      // Free text is read from the raw arguments, so the word count to skip includes the subcommand.
      const raw = sub === first ? args : `${sub} ${args}`

      switch (sub) {
        case 'status': return status(ctx, json)
        case 'on': case 'off': case 'settings': case 'set': case 'tune': return settingsCmd(ctx, sub, rest, raw, json)
        case 'prompts': case 'prompt': return promptsCmd(ctx, sub, rest, raw, json, yes)
        case 'articles': case 'article': case 'draft':
          return articlesCmd(ctx, sub, rest, raw, json, yes, bool.has('drafts'), value.get('title'))
        case 'files': case 'file': return filesCmd(ctx, sub, rest, json, yes)
        case 'tickets': case 'ticket': return ticketsCmd(ctx, sub, rest, raw, json, bool, value.get('kind'), limit)
        case 'convos': case 'convo': case 'message': return convosCmd(ctx, sub, rest, raw, json, bool, yes, value.get('user'), limit)
        case 'people': case 'person': return peopleCmd(ctx, sub, rest, raw, json, yes)
        case 'gaps': case 'gap': return gapsCmd(ctx, sub, rest, json, bool, yes, value.has('days') ? Number(value.get('days')) || 14 : undefined)
        case 'threads': case 'thread': return threadsCmd(ctx, sub, rest, json)
      }
    },
  },
]
