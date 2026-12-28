import { searchSongs } from '../juicewrldApi'
import { useChatStore, conversationTitle } from '../../store/chatStore'
import { useStore } from '../../store/useStore'
import { canRun, chatCommandsFor } from './access'
import { ACCOUNT_COMMANDS } from './account'
import { ADMIN_COMMANDS } from './admin'
import { BIND_COMMANDS } from './bind'
import { CDN_COMMANDS } from './cdn'
import { BETA_COMMANDS } from './beta'
import { ADMIN_EXTRA_COMMANDS } from './adminExtras'
import { CATALOG_COMMANDS } from './catalog'
import { CHAT_KEY_COMMANDS } from './chatKeys'
import { CHAT_MANAGE_COMMANDS } from './chatManage'
import { DONOR_COMMANDS } from './donor'
import { LYRICS_GEN_COMMANDS } from './lyricsGen'
import { THANKS_COMMANDS } from './thanks'
import { STATUS_COMMANDS } from './status'
import { LORE_COMMANDS } from './lore'
import { PARTY_COMMANDS } from './party'
import { DEVICE_COMMANDS } from './devices'
import { GAME_COMMANDS } from './games'
import { INTEGRATION_COMMANDS } from './integrations'
import { COMMUNITY_COMMANDS } from './community'
import { EDITING_COMMANDS } from './editing'
import { COVER_ART_COMMANDS } from './coverArt'
import { COMMUNITY_EDIT_COMMANDS } from './communityEdits'
import { FOOTAGE_SUBMISSION_COMMANDS } from './footageSubmissions'
import { COMMUNITY_EDITING_COMMANDS } from './communityEditing'
import { NEWS_COMMANDS } from './news'
import { VERSION_COMMANDS } from './versions'
import { MUSIC_VIDEO_COMMANDS } from './musicVideos'
import { WRLD_FOOTAGE_COMMANDS } from './wrldFootage'
import { IP_BLOCKLIST_COMMANDS } from './ipBlocklist'
import { API_KEY_ADMIN_COMMANDS } from './apiKeysAdmin'
import { SUPPORT_BOT_COMMANDS } from './supportBot'
import { SONG_COMMENT_COMMANDS } from './songComments'
import { GRAIL_COMMANDS } from './grails'
import { STUDIO_COMMANDS } from './studio'
import { LIBRARY_EXTRA_COMMANDS } from './libraryExtras'
import { RATING_COMMANDS } from './ratings'
import { BPM_KEY_COMMANDS } from './bpmKey'
import { TRACKER_SEARCH_COMMANDS } from './trackerSearch'
import { ANNOTATION_COMMANDS } from './annotations'
import { SONG_EXTRAS_COMMANDS } from './songExtras'
import { DISCOVERY_COMMANDS } from './discovery'
import { SNIPPET_COMMANDS } from './snippets'
import { COVER_GALLERY_COMMANDS } from './coverGallery'
import { APP_COMMANDS } from './app'
import { DESKTOP_COMMANDS } from './desktop'
import { FUN_COMMANDS } from './fun'
import { HTTP_COMMANDS } from './http'
import { MORE_COMMANDS } from './more'
import { LIBRARY_COMMANDS } from './library'
import { OFFLINE_SYNC_COMMANDS } from './offlineSync'
import { LOG_COMMANDS } from './logs'
import { PLAYER_COMMANDS } from './player'
import { RECOGNITION_COMMANDS } from './recognition'
import { LYRIC_CLIP_COMMANDS } from './lyricClip'
import { RADIO_CHAT_COMMANDS } from './radioChat'
import { GROUP_BUY_COMMANDS } from './groupBuys'
import { SETTINGS_COMMANDS, searchSettings } from './settings'
import { profileLink, type TermCommand, type TermGroup } from './types'
import { directory, matchUsers, USER_COMMANDS } from './users'

export type { TermCommand, TermCtx, TermGroup, TermScreen, TermTone } from './types'
export { canRun, chatCommandsFor, moderationChatCommandsFor, plainChatCommandsFor, termAccess, termUserName, type TermAccess } from './access'
export { juicesayText } from './fun'
export { directory, directorySync, resolveHandles } from './users'

const norm = (s: string): string => s.toLowerCase()
const section = (title: string, rows: string[], total = rows.length): string =>
  rows.length ? `${title}\n${rows.map((r) => `  ${r}`).join('\n')}${total > rows.length ? `\n  … ${total - rows.length} more` : ''}` : ''

// One search across everything the terminal can name, so you don't have to know
// which command owns the thing you're after.
const LOOKUP: TermCommand = {
  name: 'lookup', aliases: ['search-all', 'whatis'], group: 'People', usage: 'lookup <text>',
  description: 'Search people, rooms, playlists, settings, commands and songs at once',
  run: async (args, ctx) => {
    const q = args.trim()
    if (!q) throw new Error('usage: lookup <text>')
    const cs = useChatStore.getState()
    const ql = norm(q)

    const [people, songs] = await Promise.all([directory(), searchSongs(q, 5).catch(() => [])])
    const users = matchUsers(people, q)
    const rooms = [
      ...cs.servers.flatMap((srv) => srv.channels.filter((c) => norm(c.name).includes(ql) || norm(srv.name).includes(ql)).map((c) => `#${c.name.replace(/\s+/g, '-')}  in ${srv.name}   → room ${srv.id === cs.activeServerId ? '' : `${srv.name.toLowerCase().replace(/\s+/g, '-')}/`}${c.name.toLowerCase().replace(/\s+/g, '-')}`)),
      ...cs.conversations.filter((c) => norm(conversationTitle(c, cs.meId)).includes(ql)).map((c) => `@${conversationTitle(c, cs.meId)}   → room @${conversationTitle(c, cs.meId).toLowerCase().replace(/\s+/g, '-')}`),
    ]
    const playlists = useStore.getState().playlists.filter((p) => norm(p.name).includes(ql)).map((p) => `${p.name}  (${p.track_count})   → playlist play ${p.name}`)
    const settings = searchSettings(q).map((s) => `${s.key} = ${s.value}   → set ${s.key} <value>`)
    const all = [...FUN_COMMANDS, ...PLAYER_COMMANDS, ...RECOGNITION_COMMANDS, ...LYRIC_CLIP_COMMANDS, ...LIBRARY_COMMANDS, ...OFFLINE_SYNC_COMMANDS, ...SETTINGS_COMMANDS, ...BIND_COMMANDS, ...ADMIN_COMMANDS, ...CDN_COMMANDS, ...BETA_COMMANDS, ...LOG_COMMANDS, ...APP_COMMANDS, ...DESKTOP_COMMANDS, ...HTTP_COMMANDS, ...ACCOUNT_COMMANDS, ...EDITING_COMMANDS, ...COVER_ART_COMMANDS, ...COMMUNITY_EDIT_COMMANDS, ...FOOTAGE_SUBMISSION_COMMANDS, ...COMMUNITY_EDITING_COMMANDS, ...VERSION_COMMANDS, ...MUSIC_VIDEO_COMMANDS, ...WRLD_FOOTAGE_COMMANDS, ...IP_BLOCKLIST_COMMANDS, ...API_KEY_ADMIN_COMMANDS, ...SUPPORT_BOT_COMMANDS, ...SONG_COMMENT_COMMANDS, ...SONG_EXTRAS_COMMANDS, ...DISCOVERY_COMMANDS, ...GRAIL_COMMANDS, ...STUDIO_COMMANDS, ...LIBRARY_EXTRA_COMMANDS, ...RATING_COMMANDS, ...BPM_KEY_COMMANDS, ...TRACKER_SEARCH_COMMANDS, ...ANNOTATION_COMMANDS, ...NEWS_COMMANDS, ...CATALOG_COMMANDS, ...COMMUNITY_COMMANDS, ...RADIO_CHAT_COMMANDS, ...GAME_COMMANDS, ...DONOR_COMMANDS, ...LYRICS_GEN_COMMANDS, ...THANKS_COMMANDS, ...STATUS_COMMANDS, ...GROUP_BUY_COMMANDS, ...LORE_COMMANDS, ...PARTY_COMMANDS, ...DEVICE_COMMANDS, ...INTEGRATION_COMMANDS, ...ADMIN_EXTRA_COMMANDS, ...CHAT_MANAGE_COMMANDS, ...CHAT_KEY_COMMANDS, ...SNIPPET_COMMANDS, ...COVER_GALLERY_COMMANDS, ...USER_COMMANDS].filter((c) => canRun(c))
    const commands = [
      ...chatCommandsFor().filter((c) => c.name.includes(ql) || norm(c.description).includes(ql)).map((c) => `${c.usage}  - ${c.description}`),
      ...all.filter((c) => c.name.includes(ql) || c.aliases?.some((a) => a.includes(ql)) || norm(c.description).includes(ql)).map((c) => `${c.usage}  - ${c.description}`),
    ]

    const out = [
      section('People', users.slice(0, 8).map((u) => `${profileLink(u.id, u.username)}${u.display && u.display !== u.username ? ` (${u.display})` : ''}  #${u.id}   → user ${u.username}`), users.length),
      section('Rooms', rooms.slice(0, 8), rooms.length),
      section('Playlists', playlists.slice(0, 8), playlists.length),
      section('Songs', songs.map((s) => `${s.name}  (${s.era?.name ?? s.category})   → find ${s.name}`).slice(0, 5)),
      section('Settings', settings.slice(0, 8), settings.length),
      section('Commands', commands.slice(0, 8), commands.length),
    ].filter(Boolean)
    ctx.print(out.length ? out.join('\n') : `nothing matches "${q}"`, out.length ? 'plain' : 'dim')
  },
}

// Everything the terminal can do beyond the chat slash commands and its own
// shell builtins (cd, ls, get, ...). The terminal looks a typed word up here
// before handing it to the chat command runner.
export const TERM_COMMANDS: TermCommand[] = [
  ...USER_COMMANDS,
  LOOKUP,
  ...PLAYER_COMMANDS,
  ...RECOGNITION_COMMANDS,
  ...LYRIC_CLIP_COMMANDS,
  ...LIBRARY_COMMANDS,
  ...OFFLINE_SYNC_COMMANDS,
  ...SETTINGS_COMMANDS,
  ...BIND_COMMANDS,
  ...ADMIN_COMMANDS,
  ...CDN_COMMANDS,
  ...BETA_COMMANDS,
  ...LOG_COMMANDS,
  ...APP_COMMANDS,
  ...DESKTOP_COMMANDS,
  ...HTTP_COMMANDS,
  ...MORE_COMMANDS,
  ...ACCOUNT_COMMANDS,
  ...EDITING_COMMANDS,
  ...COVER_ART_COMMANDS,
  ...COMMUNITY_EDIT_COMMANDS,
  ...FOOTAGE_SUBMISSION_COMMANDS,
  ...COMMUNITY_EDITING_COMMANDS,
  ...VERSION_COMMANDS,
  ...MUSIC_VIDEO_COMMANDS,
  ...WRLD_FOOTAGE_COMMANDS,
  ...IP_BLOCKLIST_COMMANDS,
  ...API_KEY_ADMIN_COMMANDS,
  ...SUPPORT_BOT_COMMANDS,
  ...SONG_COMMENT_COMMANDS,
  ...GRAIL_COMMANDS,
  ...STUDIO_COMMANDS,
  ...LIBRARY_EXTRA_COMMANDS,
  ...RATING_COMMANDS,
  ...BPM_KEY_COMMANDS,
  ...TRACKER_SEARCH_COMMANDS,
  ...ANNOTATION_COMMANDS,
  ...SONG_EXTRAS_COMMANDS,
  ...DISCOVERY_COMMANDS,
  ...SNIPPET_COMMANDS,
  ...COVER_GALLERY_COMMANDS,
  ...NEWS_COMMANDS,
  ...CATALOG_COMMANDS,
  ...COMMUNITY_COMMANDS,
  ...RADIO_CHAT_COMMANDS,
  ...GAME_COMMANDS,
  ...DONOR_COMMANDS,
  ...LYRICS_GEN_COMMANDS,
  ...THANKS_COMMANDS,
  ...STATUS_COMMANDS,
  ...GROUP_BUY_COMMANDS,
  ...LORE_COMMANDS,
  ...PARTY_COMMANDS, ...DEVICE_COMMANDS,
  ...INTEGRATION_COMMANDS,
  ...ADMIN_EXTRA_COMMANDS,
  ...CHAT_MANAGE_COMMANDS,
  ...CHAT_KEY_COMMANDS,
  ...FUN_COMMANDS,
]

export const TERM_GROUPS: TermGroup[] = ['People', 'Account', 'Player', 'Library', 'Editor', 'Content', 'Navigation', 'Settings', 'Admin', 'App', 'Fun']

/** A command by name or alias - only one this account can run. */
export function findTermCommand(word: string): TermCommand | null {
  const name = word.trim().replace(/^\//, '').toLowerCase()
  if (!name) return null
  const command = TERM_COMMANDS.find((c) => c.name === name || c.aliases?.includes(name))
  return command && canRun(command) ? command : null
}
