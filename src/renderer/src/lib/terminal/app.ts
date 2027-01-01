import { copyText } from '../clipboard'
import { useChatStore, conversationTitle } from '../../store/chatStore'
import { useStore, type SettingsTab } from '../../store/useStore'
import { openPartyDialog } from '../../store/partyStore'
import { useQuickOpen } from '../../store/quickOpenStore'
import { useShortcutsSheet } from '../../store/shortcutsStore'
import type { AdminTab } from '../../hooks/useAdminQueue'
import type { ViewType } from '../../types'
import { APP_VERSION, COMMIT_HASH, fetchRunningCommit } from '../appVersion'
import { cancelZipTask, isZipTaskId } from '../clientZip'
import { formatBytes } from '../format'
import { isSteadyFullscreen, setSteadyFullscreen } from '../steadyFullscreen'
import { IS_WINDOWS_APP } from '../platform'
import { LITE_QUESTION, liteAvailable, switchToLite } from '../liteVersion'
import { clearNotifications, getNotifications, markNotificationsRead, removeNotification, type NotificationKind } from '../notificationHistory'
import { openNotificationTarget } from '../openNotification'
import { getToken } from '../userApi'
import { relativeTime } from '../../components/adminShared'
import { termAccess } from './access'
import { completeSongs } from './player'
import { asJson, confirmAction, fail, oneLine, parseArgs, pickByName, table, takeYes, type TermCommand } from './types'

const st = (): ReturnType<typeof useStore.getState> => useStore.getState()

// What `open <name>` can reach. The terminal is a page of its own, so going
// anywhere else leaves it (its scrollback and position are kept for when you
// come back); the overlays - queue, equalizer, diagnostics - open on top of it.
const VIEWS: Record<string, ViewType> = {
  home: 'home', discography: 'api-tracker', tracker: 'api-tracker', songs: 'api-tracker', files: 'api-files', playlists: 'playlists', liked: 'liked',
  chat: 'chat', news: 'news', docs: 'docs', wrld: 'wrld', stats: 'stats', statistics: 'statistics',
  heardle: 'heardle', wordle: 'wordle', tierlist: 'tierlist', studio: 'studio', sessions: 'studio', 'session-maker': 'studio', games: 'games', hilo: 'hilo', leakedfirst: 'leakedfirst', beatcredit: 'beatcredit', buyin: 'buyin', editor: 'editor', library: 'library', contributor: 'contributor',
  albums: 'albums', 'albums-admin': 'albums', status: 'status', grails: 'grails', community: 'community', contribute: 'community', groupbuys: 'groupbuys', 'group-buys': 'groupbuys',
  lore: 'lore', story: 'lore', socials: 'socials', charts: 'charts', dna: 'stats', wrapped: 'stats',
  snippets: 'snippets', footage: 'footage', covers: 'covers', 'cover-gallery': 'covers',
}
const SETTINGS_TABS: SettingsTab[] = ['account', 'general', 'appearance', 'navigation', 'playback', 'lyrics', 'connections', 'desktop', 'shortcuts', 'library', 'app', 'developer', 'about']
const ADMIN_TABS: AdminTab[] = ['proposals', 'comp-proposals', 'comp-replace', 'cover-art', 'community-edits', 'lore-suggestions', 'applications', 'reports', 'feedback', 'users', 'stats', 'channels', 'news-channels', 'eras', 'cdn-nodes', 'beta', 'lyrics', 'thanks', 'wrld-footage', 'footage-proposals', 'group-buys', 'person-fixes', 'annotations', 'song-links', 'ip-blocklist', 'api-keys', 'snippet-fixes', 'cover-fixes', 'footage-submissions', 'support-bot', 'logs']
const OPEN_TARGETS = [...Object.keys(VIEWS), 'party', 'settings', 'profile', 'admin', 'queue', 'eq', 'diagnostics', 'notifications', 'fm-chat', 'identify', 'submit', 'quick', 'shortcuts', 'user', 'song', 'track']
// `notifications` filters, by the names the notification area shows.
const NOTIFY_KINDS: Record<string, NotificationKind> = { chat: 'chat', news: 'news', announcements: 'broadcast', app: 'app' }
const NOTIFY_SUBS = ['ls', 'show', 'open', 'rm', 'read', 'clear']
const notifyKind = (word: string | undefined): NotificationKind | undefined =>
  word ? NOTIFY_KINDS[word.toLowerCase()] ?? fail(`kinds: ${Object.keys(NOTIFY_KINDS).join(', ')}`) : undefined
// The Admin page is for administrators and chat is for staff, so neither is offered otherwise.
const offered = (target: string): boolean => {
  const a = termAccess()
  return (target !== 'admin' || a.admin) && (target !== 'chat' || a.chat)
}

export const APP_COMMANDS: TermCommand[] = [
  {
    name: 'open', aliases: ['go', 'goto'], group: 'Navigation',
    get usage() { return `open <page> · open settings [tab] · ${offered('admin') ? 'open admin [tab] · ' : ''}open user <id> · open song <title> · open track <title|id> · open party|queue|eq|diagnostics|notifications|fm-chat|identify|submit|shortcuts · open quick [words]` },
    description: 'Go to any page, as if you had clicked it. The terminal keeps its place for when you return (Ctrl+` or the Terminal button)',
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return OPEN_TARGETS.filter((t) => t.startsWith(p) && offered(t))
      if (before.length === 1 && before[0].toLowerCase() === 'settings') return SETTINGS_TABS.filter((t) => t.startsWith(p))
      if (before.length === 1 && before[0].toLowerCase() === 'admin') return ADMIN_TABS.filter((t) => t.startsWith(p))
      if (before.length >= 1 && ['song', 'track'].includes(before[0].toLowerCase())) return completeSongs(before.slice(1), partial)
      return []
    },
    run: async (args, ctx) => {
      const [target = '', ...restWords] = args.trim().split(/\s+/)
      const rest = restWords.join(' ')
      const key = target.toLowerCase()
      if (!key) fail(`usage: open <${Object.keys(VIEWS).filter(offered).join('|')}|settings|${offered('admin') ? 'admin|' : ''}profile|queue|eq|diagnostics|notifications|identify>`)
      if (!offered(key)) fail(`no page "${target}" (try: open home)`)
      const s = st()
      if (key === 'settings') {
        const tab = rest ? SETTINGS_TABS.find((t) => t.startsWith(rest.toLowerCase())) ?? fail(`settings tabs: ${SETTINGS_TABS.join(', ')}`) : undefined
        s.openSettings(tab)
        return
      }
      if (key === 'admin') {
        const tab = rest ? ADMIN_TABS.find((t) => t.startsWith(rest.toLowerCase())) ?? fail(`admin tabs: ${ADMIN_TABS.join(', ')}`) : null
        s.setActiveAdminTab(tab)
        s.setActiveView('admin')
        return
      }
      if (key === 'profile') { s.openProfile(); return }
      if (key === 'party') { openPartyDialog(); ctx.print('listening party opened', 'ok'); return }
      if (key === 'queue') { s.setShowQueue(true); ctx.print('queue panel opened', 'ok'); return }
      if (key === 'eq') { s.setShowEqPanel(true); ctx.print('equalizer opened', 'ok'); return }
      if (key === 'diagnostics' || key === 'diag') { s.setShowDiagnostics(true); ctx.print('diagnostics opened', 'ok'); return }
      if (key === 'notifications') { s.setShowNotifications(true); ctx.print('notification area opened', 'ok'); return }
      if (key === 'fm-chat') {
        s.setShowNotifications(false)
        s.setShowDownloadManager(false)
        const { useRadioChatStore } = await import('../../store/radioChatStore')
        useRadioChatStore.getState().setPopupOpen(true)
        ctx.print('999 FM chat opened', 'ok')
        return
      }
      if (key === 'identify') { s.setShowRecognition(true); ctx.print('identify song opened', 'ok'); return }
      if (key === 'submit') { s.openSubmitChooser(); ctx.print('submit opened', 'ok'); return }
      if (key === 'shortcuts') { useShortcutsSheet.getState().show(); ctx.print('shortcuts are up', 'ok'); return }
      if (key === 'quick') { useQuickOpen.getState().show(rest); ctx.print('quick open is up', 'ok'); return }
      if (key === 'user') {
        if (!/^\d+$/.test(rest)) fail('usage: open user <numeric id>')
        s.openPublicProfile(Number(rest))
        return
      }
      if (key === 'track' || key === 'songpage') {
        if (!rest) fail('usage: open track <title | song id>')
        const { openSongPage } = await import('../songPage')
        if (/^\d+$/.test(rest)) { openSongPage(Number(rest)); ctx.print(`opening song ${rest}`, 'ok'); return }
        const { resolveTitleToSong } = await import('../juicewrldApi')
        const song = (await resolveTitleToSong(rest)) ?? fail(`no song found for "${rest}"`)
        openSongPage(song.id)
        ctx.print(`opening ${song.name}`, 'ok')
        return
      }
      if (key === 'song') {
        if (!rest) fail('usage: open song <title>')
        const { resolveTitleToSong } = await import('../juicewrldApi')
        const song = (await resolveTitleToSong(rest)) ?? fail(`no song found for "${rest}"`)
        s.setInfoSongId(song.id)
        ctx.print(`showing ${song.name}`, 'ok')
        return
      }
      const view = VIEWS[key] ?? VIEWS[pickByName(Object.keys(VIEWS), (k) => k, key) ?? ''] ?? fail(`no page "${target}" (try: open home)`)
      s.setActiveView(view)
    },
  },
  {
    name: 'token', aliases: ['apikey', 'api-key'], group: 'App', usage: 'token [show | copy]',
    description: 'The API token for your account (the Authorization: Token value the app sends). Masked unless you say show; copy puts it on the clipboard. Treat it like a password',
    complete: (before, partial) => (before.length === 0 ? ['show', 'copy'].filter((w) => w.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const mode = args.trim().toLowerCase()
      if (mode && mode !== 'show' && mode !== 'copy') fail('usage: token [show | copy]')
      const token = getToken() ?? fail('not signed in, so there is no token')
      // A script (`source`) runs lines nobody typed, so it doesn't get to read secrets.
      if (mode && ctx.scripted) fail(`token ${mode}: not available from a script`)
      if (mode === 'copy') {
        try { await copyText(token) } catch { fail('the clipboard is not available here (try: token show)') }
        ctx.print('token copied to the clipboard', 'ok')
        return
      }
      if (mode === 'show') {
        ctx.print(`${token}
Send it as  Authorization: Token <value>.  Anyone who has it can act as you; clear wipes this screen.`)
        return
      }
      ctx.print(`${token.slice(0, 4)}${'•'.repeat(Math.max(4, Math.min(24, token.length - 8)))}${token.slice(-4)}
token show prints it in full · token copy puts it on the clipboard`)
    },
  },
  {
    name: 'downloads', aliases: ['uploads', 'transfers'], group: 'App', usage: 'downloads [clear | cancel N]', description: 'Show downloads, uploads and ZIP builds in progress; clear the finished ones or cancel a ZIP',
    complete: (before, partial) => (before.length === 0 ? ['clear', 'cancel'].filter((s) => s.startsWith(partial.toLowerCase())) : []),
    run: (args, ctx) => {
      const [sub = '', n = ''] = args.trim().split(/\s+/)
      const s = st()
      if (sub === 'clear') { s.clearCompletedDownloads(); ctx.print('cleared finished transfers', 'ok'); return }
      if (sub === 'cancel') {
        const item = s.downloads[Number(n) - 1] ?? fail(`cancel which? 1-${s.downloads.length}`)
        if (!isZipTaskId(item.id)) fail('only ZIP downloads can be cancelled from here')
        cancelZipTask(item.id)
        ctx.print(`cancelling ${item.filename}`, 'ok')
        return
      }
      if (s.downloads.length === 0) { ctx.print('no transfers', 'dim'); return }
      ctx.print(s.downloads.map((u, i) => {
        const size = u.total ? `${formatBytes(u.bytesReceived ?? u.received ?? 0)} / ${formatBytes(u.total)}` : u.bytesReceived ? formatBytes(u.bytesReceived) : ''
        return `${String(i + 1).padStart(3)}  ${u.state.padEnd(11)}${String(u.percent).padStart(3)}%  ${u.filename}${u.detail ? `  ${u.detail}` : ''}${size ? `  ${size}` : ''}${u.error && u.state === 'error' ? `  (${u.error})` : ''}`
      }).join('\n'))
    },
  },
  {
    name: 'notifications', aliases: ['notifs', 'inbox'], group: 'App',
    usage: 'notifications [ls [chat|news|announcements|app]] · show · open N · rm N · read · clear [kind]',
    description: 'The notification area: past chat, news and announcement notifications and app notices on this device. show opens the panel; open N goes where entry N points (or prints all of it)',
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return [...NOTIFY_SUBS, ...Object.keys(NOTIFY_KINDS)].filter((w) => w.startsWith(p))
      if (before.length === 1 && ['ls', 'clear'].includes(before[0].toLowerCase())) return Object.keys(NOTIFY_KINDS).filter((w) => w.startsWith(p))
      return []
    },
    run: (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const first = (rest[0] ?? 'ls').toLowerCase()
      // A bare kind lists it: `notifications chat`.
      const sub = NOTIFY_SUBS.includes(first) ? (rest.shift(), first) : 'ls'
      const all = getNotifications()
      if (sub === 'show') { st().setShowNotifications(true); ctx.print('notification area opened', 'ok'); return }
      if (sub === 'read') { markNotificationsRead(); ctx.print('marked every notification read', 'ok'); return }
      if (sub === 'clear') {
        const kind = notifyKind(rest[0])
        clearNotifications(kind ? [kind] : undefined)
        ctx.print(kind ? `cleared the ${rest[0].toLowerCase()} notifications` : 'cleared the notification area', 'ok')
        return
      }
      if (sub === 'open' || sub === 'rm') {
        if (all.length === 0) fail('no notifications')
        const entry = all[Number(rest[0]) - 1] ?? fail(`${sub} which? 1-${all.length} (numbers from notifications ls)`)
        if (sub === 'rm') { removeNotification(entry.id); ctx.print(`removed "${oneLine(entry.title, 50)}"`, 'ok'); return }
        markNotificationsRead([entry.id])
        if (entry.target) { openNotificationTarget(entry.target); return }
        ctx.print(`${entry.title}${entry.count && entry.count > 1 ? `  (×${entry.count})` : ''}\n${relativeTime(new Date(entry.at).toISOString())}${entry.body ? `\n\n${entry.body}` : ''}`)
        return
      }
      const kind = notifyKind(rest[0])
      // Numbered across the whole list, so `open N` means the same entry
      // whatever the filter.
      const rows = all.map((e, i) => ({ e, n: i + 1 })).filter(({ e }) => !kind || e.kind === kind)
      if (asJson(ctx, bool.has('json'), rows.map(({ e }) => e))) return
      if (rows.length === 0) { ctx.print(kind ? `no ${rest[0].toLowerCase()} notifications` : 'no notifications yet', 'dim'); return }
      const label = Object.fromEntries(Object.entries(NOTIFY_KINDS).map(([k, v]) => [v, k])) as Record<NotificationKind, string>
      ctx.print(`${table(rows.map(({ e, n }) => [
        String(n).padStart(3), e.read ? ' ' : '•', relativeTime(new Date(e.at).toISOString()), label[e.kind],
        `${oneLine(e.title, 60)}${e.count && e.count > 1 ? ` ×${e.count}` : ''}${e.body ? `  ${oneLine(e.body, 80)}` : ''}`,
      ]))}\n${rows.length} notification${rows.length === 1 ? '' : 's'} · • unread · open N to go there`)
    },
  },
  {
    name: 'channel', group: 'App', usage: 'channel [slug]', description: 'List the Files tab channels, or switch the active one',
    complete: (before, partial) => (before.length === 0 ? st().channels.map((c) => c.slug).filter((c) => c.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      if (st().channels.length === 0) await st().loadChannels()
      const channels = st().channels
      const arg = args.trim()
      if (!arg) {
        ctx.print(channels.map((c) => `${c.slug === st().activeChannel ? '*' : ' '} ${c.slug.padEnd(18)}${c.name}${c.is_primary ? ' (primary)' : ''}`).join('\n') || 'no channels', 'plain')
        return
      }
      const match = pickByName(channels, (c) => c.slug, arg) ?? pickByName(channels, (c) => c.name, arg) ?? fail(`no channel "${arg}"`)
      st().setActiveChannel(match.slug)
      ctx.print(`files channel: ${match.slug}`, 'ok')
    },
  },
  {
    name: 'servers', group: 'App', chat: true, usage: 'servers', description: 'List your chat servers with their channels and unread counts',
    run: (_a, ctx) => {
      const cs = useChatStore.getState()
      if (cs.servers.length === 0) { ctx.print('no servers', 'dim'); return }
      ctx.print(cs.servers.map((srv) => {
        const channels = srv.channels.map((c) => {
          const n = cs.unread[`c:${c.id}`] ?? 0
          return `${c.name.replace(/\s+/g, '-')}${n ? ` (${n})` : ''}`
        })
        return `${srv.name}${srv.id === cs.activeServerId ? ' *' : ''}\n  ${channels.join('  ') || '(no channels)'}`
      }).join('\n'))
    },
  },
  {
    name: 'dms', group: 'App', chat: true, usage: 'dms', description: 'List your direct messages with unread counts',
    run: (_a, ctx) => {
      const cs = useChatStore.getState()
      if (cs.conversations.length === 0) { ctx.print('no conversations', 'dim'); return }
      ctx.print(cs.conversations.map((c) => {
        const n = cs.unread[`d:${c.id}`] ?? 0
        return `@${conversationTitle(c, cs.meId).replace(/\s+/g, '-')}${n ? `  (${n} unread)` : ''}`
      }).join('\n'))
    },
  },
  {
    name: 'unread', group: 'App', chat: true, usage: 'unread', description: 'Total unread chat messages',
    run: (_a, ctx) => { const n = useChatStore.getState().totalUnread(); ctx.print(n ? `${n} unread message${n === 1 ? '' : 's'}` : 'all caught up', n ? 'plain' : 'dim') },
  },
  {
    name: 'logout', aliases: ['kms'], group: 'App', usage: 'logout [-y]', description: 'Sign out of your account',
    run: async (args, ctx) => {
      if (!(await confirmAction(ctx, 'Sign out of your account?', parseArgs(args).bool.has('y')))) return
      await st().logoutAccount()
      ctx.print('signed out', 'ok')
    },
  },
  {
    name: 'reload', group: 'App', usage: 'reload', description: 'Reload the app',
    run: () => { window.location.reload() },
  },
  {
    name: 'restart', aliases: ['relaunch'], group: 'App', usage: 'restart',
    description: 'Quit and reopen the desktop app (reload only refreshes the page)',
    run: async (_a, ctx) => {
      const el = (window as unknown as { electron?: { relaunchApp?: () => Promise<unknown> } }).electron
      const relaunch = el?.relaunchApp ?? fail('restart is only available in the desktop app (try: reload)')
      ctx.print('restarting…', 'ok')
      await relaunch()
    },
  },
  {
    name: 'version', group: 'App', usage: 'version', description: 'The app version this build is running, and the commit it was built from',
    run: async (_a, ctx) => {
      ctx.print(`unreleased ${APP_VERSION}`)
      if (COMMIT_HASH === 'dev') { ctx.print('commit: dev build (no commit baked in)', 'dim'); return }
      try {
        const c = await fetchRunningCommit()
        const when = c.date ? `  ${new Date(c.date).toLocaleString()}` : ''
        ctx.print(`commit ${c.sha.slice(0, 7)}  ${c.message.split('\n')[0]}\n  ${c.author}${when}`, 'dim')
      } catch {
        // Offline or rate limited: the hash alone is still baked into the build.
        ctx.print(`commit ${COMMIT_HASH.slice(0, 7)}`, 'dim')
      }
    },
  },
  {
    name: 'update', aliases: ['upgrade'], group: 'App', usage: 'update [check | install | force [-y]]',
    description: 'Update the desktop app: check (default) looks for a new release and downloads it, install restarts into a downloaded update, force reinstalls the latest release',
    complete: (before, partial) => (before.length === 0 ? ['check', 'install', 'force'].filter((w) => w.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const [sub = 'check', ...flags] = args.trim().split(/\s+/).filter(Boolean)
      const mode = sub.toLowerCase()
      if (!['check', 'install', 'force'].includes(mode)) fail('usage: update [check | install | force [-y]]')
      type Status = { type: string; version?: string; percent?: number; message?: string }
      const maybeEl = (window as unknown as { electron?: {
        checkForUpdates?: () => Promise<unknown>; forceUpdate?: () => Promise<unknown>; installUpdate?: () => Promise<unknown>
        onUpdateStatus?: (cb: (d: Status) => void) => () => void
      } }).electron
      const el = maybeEl?.checkForUpdates ? maybeEl : fail('updates are only available in the desktop app')
      if (mode === 'install') {
        if (!el.installUpdate) fail('install is not available in this build')
        ctx.print('restarting to install the downloaded update (if there is none, run: update)', 'ok')
        await (el.installUpdate ?? fail('install is not available in this build'))()
        return
      }
      if (mode === 'force' && !(await confirmAction(ctx, 'Download the latest release and reinstall the app?', flags.includes('-y')))) return
      // The updater reports through events; wait for one that ends the run.
      let lastPercent = -10
      await new Promise<void>((resolve) => {
        const off = el.onUpdateStatus?.((d) => {
          if (d.type === 'checking') ctx.print('checking for updates…', 'dim')
          else if (d.type === 'available') ctx.print(`update available${d.version ? `: v${d.version}` : ''}`, 'ok')
          else if (d.type === 'downloading') {
            const pct = d.percent ?? 0
            if (pct - lastPercent >= 10 || pct === 100) { lastPercent = pct; ctx.print(`downloading… ${pct}%`, 'dim') }
          } else if (d.type === 'not-available') { ctx.print(`up to date (v${APP_VERSION})`, 'ok'); off?.(); resolve() }
          else if (d.type === 'downloaded') { ctx.print(`v${d.version ?? ''} downloaded - run: update install`.replace('vv', 'v'), 'ok'); off?.(); resolve() }
          else if (d.type === 'error') { ctx.print(`update failed: ${d.message ?? 'unknown error'}${mode === 'check' ? ' (try: update force)' : ''}`, 'error'); off?.(); resolve() }
        })
        const start = mode === 'force' ? el.forceUpdate : el.checkForUpdates
        // No event stream means nothing else will resolve this, so settle on the call itself.
        start?.().then(() => { if (!el.onUpdateStatus) resolve() }, (e: Error) => { ctx.print(`update failed: ${e.message}`, 'error'); off?.(); resolve() })
      })
    },
  },
  {
    name: 'lite', group: 'App', usage: 'lite [-y]',
    description: 'Switch to Unreleased Lite, a small player that opens in place of this app from then on (Windows, beta). Its settings have a button to switch back. Same as Settings → App → Use the Lite version',
    covers: ['liteVersion.switchToLite'],
    run: async (args, ctx) => {
      if (!(await liteAvailable())) return fail('the Lite version is only in the Windows app')
      if (!(await confirmAction(ctx, `${LITE_QUESTION.title} ${LITE_QUESTION.text}`, takeYes(args).yes))) return
      ctx.print('starting Lite…', 'dim')
      ctx.print(await switchToLite() ? 'this app closes now' : 'canceled', 'dim')
    },
  },
  {
    name: 'flashfix', group: 'App', usage: 'flashfix [on|off]',
    description: 'For an app that flashes black in full screen (Windows): draws the window another way. Needs a restart. Same as Settings → App → Fix black flashing',
    run: async (args, ctx) => {
      if (!IS_WINDOWS_APP) return fail('flashfix is only in the Windows app')
      const want = args.trim().toLowerCase()
      if (!want) return ctx.print(`black flashing fix: ${(await isSteadyFullscreen()) ? 'on' : 'off'}`)
      if (want !== 'on' && want !== 'off') return fail('usage: flashfix [on|off]')
      ctx.print(`black flashing fix ${want} from the next start`, 'ok')
      await setSteadyFullscreen(want === 'on')
    },
  },
  {
    name: 'history', group: 'App', usage: 'history [N]', description: 'The last commands you ran in this room’s terminal',
    run: (args, ctx) => {
      const all = (ctx.history()).slice(0, -1)
      const n = Math.max(1, Math.min(all.length, Number(args) || 25))
      const from = all.length - n
      ctx.print(all.slice(from).map((c, i) => `${String(from + i + 1).padStart(4)}  ${c}`).join('\n') || 'no history', all.length ? 'plain' : 'dim')
    },
  },
  {
    name: 'echo', group: 'App', usage: 'echo <text>', description: 'Print text',
    run: (args, ctx) => { ctx.print(args) },
  },
  {
    name: 'date', group: 'App', usage: 'date', description: 'The current date and time',
    run: (_a, ctx) => { ctx.print(new Date().toString()) },
  },
]
