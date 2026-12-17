// The Discord support bot (support-bot/), managed from Admin -> Support bot and the terminal's `supportbot`.
// The service runs beside the API and is reached through nginx at /juicewrld/support/, so it follows the
// main API server and any `/support` route rule. Its own docs: support-bot/docs/API.md.
//
// Trusted accounts get tickets, articles, gaps and the status, and can read settings and prompts. Changing
// settings or prompts, and everything that holds people's messages or notes (conversations, people, live
// state), is for administrators; the service answers 403 otherwise.
import { routeUrl } from './apiServers'
import { authedRequest } from './apiClient'
import { getToken } from './userApi'

const BASE = routeUrl('/support')

function supportUrl(path: string, params?: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v === undefined || v === null || v === '') continue
    qs.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v))
  }
  const s = qs.toString()
  return `${BASE}${path}${s ? `?${s}` : ''}`
}

function supportCall<T>(path: string, method: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return authedRequest<T>(path, { method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, getToken())
}

// ── Status and settings ─────────────────────────────────────────────────────

export interface SupportStatus {
  model: string
  model_server: boolean
  embed_model: string | null
  embeddings: boolean | null
  articles: number
  chunks: number
  embedded_chunks: number
  open_tickets: Record<string, number>
  waiting_for_staff: number
}

export function getSupportStatus(signal?: AbortSignal): Promise<SupportStatus> {
  return supportCall(supportUrl('/status/'), 'GET', undefined, signal)
}

export type SupportTuningKey = 'history_messages' | 'max_tool_rounds' | 'search_results' | 'min_score' | 'duplicate_score'
  | 'conversation_idle_hours' | 'channel_idle_minutes' | 'chat_rate' | 'self_learn'

export interface SupportTuning {
  key: SupportTuningKey
  label: string
  type: 'int' | 'float' | 'rate' | 'bool'
  min: number | null
  max: number | null
  value: number | string | boolean
  /** What `.env` (or the built-in default) says; used again when the override is dropped. */
  env_value: number | string | boolean
  overridden: boolean
}

export interface SupportSettings {
  personality: string
  temperature: number
  support_channel_ids: string[]
  staff_role_ids: string[]
  remember_members: boolean
  /** Off: the bot reads nothing and answers nobody. */
  answering: boolean
  updated_by: string
  updated_at: string
  tuning: SupportTuning[]
}

export interface SupportSettingsPatch {
  personality?: string
  temperature?: number
  support_channel_ids?: string[]
  staff_role_ids?: string[]
  remember_members?: boolean
  answering?: boolean
  /** null goes back to the .env value. */
  tuning?: Partial<Record<SupportTuningKey, number | string | boolean | null>>
}

export function getSupportSettings(signal?: AbortSignal): Promise<SupportSettings> {
  return supportCall(supportUrl('/settings/'), 'GET', undefined, signal)
}

export function updateSupportSettings(patch: SupportSettingsPatch): Promise<SupportSettings> {
  return supportCall(supportUrl('/settings/'), 'PATCH', patch)
}

// ── Prompts ─────────────────────────────────────────────────────────────────

export interface SupportPrompt {
  key: string
  label: string
  /** Where the bot uses it. */
  used: string
  text: string
  updated_by: string
  updated_at: string | null
}

/** Longest prompt the service takes. */
export const SUPPORT_PROMPT_MAX = 6000

export async function getSupportPrompts(signal?: AbortSignal): Promise<SupportPrompt[]> {
  const data = await supportCall<{ results: SupportPrompt[] }>(supportUrl('/prompts/'), 'GET', undefined, signal)
  return data.results
}

/** Empty text empties the prompt; the bot runs without it. There is nothing to reset to. */
export function updateSupportPrompt(key: string, text: string): Promise<SupportPrompt> {
  return supportCall(supportUrl(`/prompts/${encodeURIComponent(key)}/`), 'PATCH', { text })
}

// ── Help articles ───────────────────────────────────────────────────────────

export interface SupportArticle {
  id: number
  title: string
  body: string
  enabled: boolean
  /** Written by the model from a solved thread; off until approved (switching it on approves it). */
  draft: boolean
  source: string
  updated_by: string
  chunk_count: number
  created_at: string
  updated_at: string
}

export async function getSupportArticles(query: { q?: string; draft?: boolean } = {}, signal?: AbortSignal): Promise<{ count: number; results: SupportArticle[] }> {
  return supportCall(supportUrl('/articles/', { q: query.q?.trim(), draft: query.draft }), 'GET', undefined, signal)
}

export function createSupportArticle(article: { title: string; body: string; enabled?: boolean }): Promise<SupportArticle> {
  return supportCall(supportUrl('/articles/'), 'POST', article)
}

export function updateSupportArticle(id: number, patch: { title?: string; body?: string; enabled?: boolean }): Promise<SupportArticle> {
  return supportCall(supportUrl(`/articles/${id}/`), 'PATCH', patch)
}

export async function deleteSupportArticle(id: number): Promise<void> {
  await supportCall(supportUrl(`/articles/${id}/`), 'DELETE')
}

export interface SupportIndexedFile {
  source: string
  path: string
  chunks: number
  updated_at: string
}

/** Markdown files `support_index` put into help search on the server. */
export async function getSupportFiles(signal?: AbortSignal): Promise<SupportIndexedFile[]> {
  const data = await supportCall<{ results: SupportIndexedFile[] }>(supportUrl('/files/'), 'GET', undefined, signal)
  return data.results
}

/** Drops a file from help search until support_index runs over it again. Administrators only. */
export async function removeSupportFile(source: string): Promise<void> {
  await supportCall(supportUrl('/files/', { source }), 'DELETE')
}

// ── Tickets ─────────────────────────────────────────────────────────────────

export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed' | 'duplicate'

export interface SupportTicket {
  id: number
  kind: 'bug' | 'suggestion'
  title: string
  summary: string
  platform: string
  app_version: string
  steps: string
  expected: string
  actual: string
  status: SupportTicketStatus
  duplicate_of: number | null
  reporter_discord_id: string
  reporter_name: string
  supporters: string[]
  supporter_count: number
  conversation: number | null
  staff_notes: string
  reviewed_by_username: string | null
  created_at: string
  updated_at: string
}

export interface SupportTicketQuery {
  kind?: 'bug' | 'suggestion'
  status?: SupportTicketStatus[]
  /** A Discord user id: tickets they filed or were added to. */
  reporter?: string
  q?: string
  limit?: number
  offset?: number
}

export function getSupportTickets(query: SupportTicketQuery = {}, signal?: AbortSignal): Promise<{ count: number; results: SupportTicket[] }> {
  return supportCall(supportUrl('/tickets/', {
    kind: query.kind, status: query.status?.join(','), reporter: query.reporter, q: query.q?.trim(),
    limit: query.limit, offset: query.offset,
  }), 'GET', undefined, signal)
}

export function getSupportTicket(id: number, signal?: AbortSignal): Promise<SupportTicket> {
  return supportCall(supportUrl(`/tickets/${id}/`), 'GET', undefined, signal)
}

/** `duplicate_of` also adds this ticket's reporters to that one and marks this one a duplicate. */
export function updateSupportTicket(id: number, patch: { status?: SupportTicketStatus; staff_notes?: string; duplicate_of?: number | null }): Promise<SupportTicket> {
  return supportCall(supportUrl(`/tickets/${id}/`), 'PATCH', patch)
}

// ── Gaps ────────────────────────────────────────────────────────────────────

export interface SupportGaps {
  days: number
  count: number
  questions: { id: number; question: string; created_at: string }[]
  topics: { topic: string; count: number; examples: string[] }[] | null
}

/** `topics` asks the model to group the questions, which takes a while. */
export function getSupportGaps(days = 14, topics = false, signal?: AbortSignal): Promise<SupportGaps> {
  return supportCall(supportUrl('/gaps/', { days, topics: topics || undefined }), 'GET', undefined, signal)
}

export async function deleteSupportGap(id: number): Promise<void> {
  await supportCall(supportUrl(`/gaps/${id}/`), 'DELETE')
}

/** Marks every question logged so far as dealt with. */
export function clearSupportGaps(): Promise<{ cleared: number }> {
  return supportCall(supportUrl('/gaps/clear/'), 'POST', {})
}

/** A draft article from a transcript, saved switched off. `skipped` when nothing was clearly solved. */
export function draftSupportArticle(transcript: string, titleHint = ''): Promise<SupportArticle | { skipped: true; reason: string }> {
  return supportCall(supportUrl('/articles/draft/'), 'POST', { transcript, title_hint: titleHint, source: 'app' })
}

// ── Conversations ───────────────────────────────────────────────────────────

export interface SupportMessage {
  id: number
  role: 'user' | 'assistant'
  content: string
  tool_calls: { name: string; ok: boolean }[]
  sources: { title: string; source: string; score: number }[]
  created_at: string
}

export interface SupportConversation {
  id: number
  /** The Discord thread or channel id it happened in. */
  key: string
  discord_user_id: string
  discord_username: string
  guild_id: string
  channel_id: string
  needs_staff: boolean
  staff_reason: string
  created_at: string
  updated_at: string
  closed_at: string | null
  message_count: number | null
  ticket_ids: number[]
  last_message?: { role: 'user' | 'assistant'; content: string; created_at: string }
  messages?: SupportMessage[]
}

export interface SupportConversationQuery {
  q?: string
  /** A Discord user id. */
  user?: string
  key?: string
  open?: boolean
  needsStaff?: boolean
  limit?: number
  offset?: number
}

export function getSupportConversations(query: SupportConversationQuery = {}, signal?: AbortSignal): Promise<{ count: number; results: SupportConversation[] }> {
  return supportCall(supportUrl('/conversations/', {
    q: query.q?.trim(), user: query.user, key: query.key, open: query.open, needs_staff: query.needsStaff,
    limit: query.limit, offset: query.offset,
  }), 'GET', undefined, signal)
}

export function getSupportConversation(id: number, signal?: AbortSignal): Promise<SupportConversation> {
  return supportCall(supportUrl(`/conversations/${id}/`), 'GET', undefined, signal)
}

/** `closed: false` opens it again (and closes any newer open one in the same place). */
export function updateSupportConversation(id: number, patch: { needs_staff?: boolean; staff_reason?: string; closed?: boolean }): Promise<SupportConversation> {
  return supportCall(supportUrl(`/conversations/${id}/`), 'PATCH', patch)
}

export async function deleteSupportConversation(id: number): Promise<void> {
  await supportCall(supportUrl(`/conversations/${id}/`), 'DELETE')
}

/** The model reads stored messages as the conversation's history, so this changes what it remembers. */
export function updateSupportMessage(id: number, content: string): Promise<SupportMessage> {
  return supportCall(supportUrl(`/messages/${id}/`), 'PATCH', { content })
}

export async function deleteSupportMessage(id: number): Promise<void> {
  await supportCall(supportUrl(`/messages/${id}/`), 'DELETE')
}

// ── People ──────────────────────────────────────────────────────────────────

export interface SupportPerson {
  discord_user_id: string
  name: string
  conversations: number
  notes: number
  last_seen: string | null
  waiting_for_staff: boolean
}

export interface SupportNote {
  /** Place in the list, oldest first; shifts when an earlier note goes. */
  number: number
  note: string
  added_by_staff: boolean
  created_at: string
}

export interface SupportNotes {
  discord_user_id: string
  remembering: boolean
  notes: SupportNote[]
}

export function getSupportPeople(q = '', signal?: AbortSignal): Promise<{ count: number; remembering: boolean; results: SupportPerson[] }> {
  return supportCall(supportUrl('/members/', { q: q.trim(), limit: 200 }), 'GET', undefined, signal)
}

export function getSupportNotes(discordId: string, signal?: AbortSignal): Promise<SupportNotes> {
  return supportCall(supportUrl(`/members/${encodeURIComponent(discordId)}/`), 'GET', undefined, signal)
}

export function addSupportNote(discordId: string, note: string): Promise<SupportNotes> {
  return supportCall(supportUrl(`/members/${encodeURIComponent(discordId)}/`), 'POST', { note, by_staff: true })
}

export function updateSupportNote(discordId: string, number: number, note: string): Promise<SupportNotes> {
  return supportCall(supportUrl(`/members/${encodeURIComponent(discordId)}/notes/${number}/`), 'PATCH', { note })
}

export function deleteSupportNote(discordId: string, number: number): Promise<SupportNotes> {
  return supportCall(supportUrl(`/members/${encodeURIComponent(discordId)}/notes/${number}/`), 'DELETE')
}

/** Forgets every note about someone. */
export function forgetSupportPerson(discordId: string): Promise<SupportNotes & { forgotten: number }> {
  return supportCall(supportUrl(`/members/${encodeURIComponent(discordId)}/`), 'DELETE')
}

// ── Live state ──────────────────────────────────────────────────────────────

export interface SupportThread {
  thread_id: string
  name: string
  guild_id: string
  parent_id: string
  /** It answers follow-ups here without a mention. */
  following: boolean
  /** A staff member wrote here; it stays quiet until mentioned again. */
  staff_took_over: boolean
  updated_by: string
  updated_at: string
}

export interface SupportGuild {
  id: string
  name: string
  channels: { id: string; name: string; kind: 'text' | 'forum' | string }[]
  roles: { id: string; name: string }[]
}

export interface SupportBotState {
  answering: boolean
  presence: {
    /** It checked in within the last 90 seconds. */
    online: boolean
    user_id: string
    name: string
    started_at: string | null
    seen_at: string | null
    guilds: SupportGuild[]
  }
  threads: SupportThread[]
  waiting_for_staff: number
}

export function getSupportBotState(signal?: AbortSignal): Promise<SupportBotState> {
  return supportCall(supportUrl('/bot/state/'), 'GET', undefined, signal)
}

/** Both flags false forgets the thread. The bot picks it up within 30 seconds. */
export function setSupportThread(threadId: string, patch: { following?: boolean; staff_took_over?: boolean }): Promise<Partial<SupportThread>> {
  return supportCall(supportUrl(`/bot/threads/${encodeURIComponent(threadId)}/`), 'PUT', patch)
}

/** Forgets a thread; `reset` also closes its open conversations so the next message starts fresh. */
export function forgetSupportThread(threadId: string, reset = false): Promise<{ thread_id: string; closed: number }> {
  return supportCall(supportUrl(`/bot/threads/${encodeURIComponent(threadId)}/`, { reset: reset || undefined }), 'DELETE')
}
