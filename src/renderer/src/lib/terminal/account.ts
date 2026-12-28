import { useStore } from '../../store/useStore'
import { getSongById } from '../juicewrldApi'
import {
  changePassword, changeUsername, deleteAccount, DELETE_ACCOUNT_PHRASE, checkUsername, compressImageFile, decideLoginApproval, getFavorites, getMe, getOtpSetup, listLoginApprovals, pollLoginApproval,
  confirmOtpSetup, getSignupChallenge, removeAvatar, requestLoginApproval, updateAvatar, updateBio, updateDisplayName,
  getNowPlaying, updateNowPlaying, updatePrivacySettings, updateUserSettings, type AccountUser,
  API_KEY_SCOPES, createApiKey, isManagerAnywhere, deleteApiKey, listApiKeys, updateApiKey, type ApiKeyScope, type UserApiKey,
} from '../userApi'
import { addPasskey, deletePasskey, getPasskeySupport, listPasskeys, renamePasskey, type Passkey } from '../passkeyApi'
import { relativeTime } from '../../components/adminShared'
import { pickLocalFile } from './pick'
import { songFromArg, completeSongs } from './player'
import { asJson, confirmAction, fail, oneLine, parseArgs, parseBool, parseJsonArg, table, takeYes, type TermCommand, type TermCtx } from './types'

// Everything the sign-in modal, the Settings account section and the
// sign-in-approval prompt do. Passwords are asked for with a masked prompt so
// they never reach the scrollback or the history.
const st = (): ReturnType<typeof useStore.getState> => useStore.getState()
const signedIn = (): AccountUser => st().account ?? fail('sign in first (login)')

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('cancelled')); return }
    const t = window.setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { window.clearTimeout(t); reject(new Error('cancelled')) }, { once: true })
  })

// `username` is the `discord_<id>` placeholder until a Discord account picks one.
const who = (a: AccountUser): string => (a.username_chosen !== false && a.username) || a.discord_username || a.display_name

const signInLine = (a: AccountUser): string => {
  if (a.username_chosen === undefined && a.has_password === undefined) return ''
  const name = a.username_chosen === false ? 'no username yet' : `username ${a.username}`
  const next = a.username_next_change_at ? ` (next change ${new Date(a.username_next_change_at).toLocaleDateString()})` : ''
  return `sign-in     ${[a.discord_id && 'discord', `${name}${next}`, a.has_password ? 'password set' : 'no password'].filter(Boolean).join(' · ')}`
}

// The login "approve on another device" flow: the request shows a code, a
// signed-in device approves it, and this polls until it is decided.
async function loginByApproval(username: string, password: string, ctx: TermCtx): Promise<void> {
  const req = await requestLoginApproval(username, password)
  ctx.print(`Approve this sign-in on a device that is already signed in. Code: ${req.code}\n(on that device: approvals, then approvals approve <id>) - Ctrl+C to give up`, 'ok')
  const deadline = Date.now() + req.expires_in * 1000
  for (;;) {
    await sleep(2000, ctx.signal)
    const res = await pollLoginApproval(req.id, req.secret)
    if (res.status === 'approved') { await st().completeApprovedLogin(res.token, res.user); return }
    if (res.status === 'denied') fail('the other device denied this sign-in')
    if (res.status === 'expired' || Date.now() > deadline) fail('the request expired - try again')
  }
}

async function passwordSignIn(username: string, ctx: TermCtx): Promise<void> {
  const password = await ctx.ask('password: ', { secret: true })
  if (!password) fail('a password is required')
  try {
    await st().loginWithPassword(username, password)
  } catch (err) {
    if (!/otp/i.test((err as Error)?.message ?? '')) throw err
    // Staff accounts have a second factor: a code, or a nod from another
    // device. A passkey counts as two-factor on its own, so it skips this step.
    const passkey = (await getPasskeySupport()).ceremonies
    const answer = (await ctx.ask(passkey
      ? '2FA code ("approve" to approve it on another device, "passkey" to use a passkey instead): '
      : '2FA code (or "approve" to approve it on another device): ')).trim()
    if (answer.toLowerCase() === 'approve') await loginByApproval(username, password, ctx)
    else if (passkey && answer.toLowerCase() === 'passkey') {
      ctx.print('Opening the passkey prompt…', 'dim')
      if (!(await st().loginWithPasskey())) fail('cancelled')
    } else await st().loginWithPassword(username, password, answer)
  }
}

function describeMe(a: AccountUser): string {
  // Anyone signed in proposes; trusted (manager) accounts review. The old editor/contributor flags are always on now, so they say nothing.
  const roles = [a.is_administrator && 'administrator', !a.is_administrator && (a.is_trusted || a.is_manager) && 'trusted', a.proposals_blocked && 'blocked from proposing', a.is_news && 'news', a.is_donor && 'donor'].filter(Boolean)
  return [
    `${a.display_name}  (@${who(a)})  #${a.id}`,
    `roles       ${roles.length ? roles.join(', ') : 'listener'}${a.otp_enabled ? '  ·  2FA on' : ''}`,
    `bio         ${oneLine(a.bio, 120) || '-'}`,
    `public      history ${a.public_play_history ? 'on' : 'off'} · playlists ${a.public_playlists ? 'on' : 'off'} · now playing ${a.public_now_playing ? 'on' : 'off'}`,
    a.hidden_from_community && 'community   hidden (set hide-from-community off to show again)',
    signInLine(a),
  ].filter(Boolean).join('\n')
}

// `read,write` -> validated scope list in canonical order. Like the Settings
// picker, `admin` is only for administrators and managers - unless the key
// already has it (`had`), so changing other scopes doesn't trip on it.
function parseScopes(raw: string | undefined, had: ApiKeyScope[] = []): ApiKeyScope[] {
  const a = signedIn()
  const staff = a.is_administrator || isManagerAnywhere(a)
  const allowed = API_KEY_SCOPES.filter((sc) => sc !== 'admin' || staff || had.includes('admin'))
  const words = (raw ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
  const bad = words.filter((w) => !allowed.includes(w as ApiKeyScope))
  if (bad.length) {
    fail(bad.length === 1 && bad[0] === 'admin'
      ? 'the admin scope is only for administrators and managers'
      : `unknown scope ${bad.join(', ')} (${allowed.join(', ')})`)
  }
  if (words.length === 0) fail(`pick at least one scope: ${allowed.join(', ')}`)
  return API_KEY_SCOPES.filter((sc) => words.includes(sc))
}

// A key by full id, id prefix, key prefix or exact name.
async function findApiKey(ref: string | undefined): Promise<UserApiKey> {
  if (!ref) return fail('which key? (id, prefix or name - see apikeys)')
  const keys = await listApiKeys()
  const lower = ref.toLowerCase()
  const hits = keys.filter((k) => k.id === ref || k.key_prefix === ref || k.name.toLowerCase() === lower)
  const pool = hits.length ? hits : keys.filter((k) => k.id.startsWith(lower) || k.key_prefix.startsWith(ref))
  if (pool.length === 1) return pool[0]
  return fail(pool.length ? `${ref} matches ${pool.length} keys - use more of the id` : `no API key matches ${ref}`)
}

// A passkey by full id, id prefix or exact name.
async function findPasskey(ref: string | undefined): Promise<Passkey> {
  if (!ref) return fail('which passkey? (id, prefix or name - see passkeys)')
  const all = await listPasskeys()
  const lower = ref.toLowerCase()
  const hits = all.filter((p) => p.id === ref || p.name.toLowerCase() === lower)
  const pool = hits.length ? hits : all.filter((p) => p.id.startsWith(lower))
  if (pool.length === 1) return pool[0]
  return fail(pool.length ? `${ref} matches ${pool.length} passkeys - use more of the id` : `no passkey matches ${ref}`)
}

const passkeyLine = (p: Passkey): string[] => [
  p.id.slice(0, 8), p.name, p.transports.join(',') || '-', p.backed_up ? 'synced' : 'device-bound',
  p.created_at ? `added ${relativeTime(p.created_at)}` : '-',
  p.last_used_at ? `used ${relativeTime(p.last_used_at)}` : 'never used',
]

const apiKeyLine = (k: UserApiKey): string[] => [
  k.id.slice(0, 8), k.name, `${k.key_prefix}…`, k.scopes.join(','), k.is_active ? (k.unthrottled ? 'active, unthrottled' : 'active') : 'revoked',
  k.last_used_at ? `used ${relativeTime(k.last_used_at)}` : 'never used',
]

const PRIVACY_KEYS: Record<string, 'public_play_history' | 'public_playlists' | 'public_now_playing'> = {
  history: 'public_play_history', playlists: 'public_playlists', nowplaying: 'public_now_playing',
}

export const ACCOUNT_COMMANDS: TermCommand[] = [
  {
    name: 'login', aliases: ['signin'], group: 'Account', usage: 'login [username] | login discord [--window | pasted callback url] | login passkey',
    description: 'Sign in (asks for the password, then a 2FA code or a nod from another device if the account needs one). `login discord` opens Discord sign-in (in your browser on the desktop app; `--window` uses a window in the app instead); `login passkey` opens the passkey prompt (website or Windows app)',
    covers: ['userApi.passwordLogin', 'userApi.requestLoginApproval', 'userApi.pollLoginApproval', 'userApi.getDiscordAuthUrl', 'userApi.exchangeDiscord', 'userApi.discordRedirectUri', 'userApi.setToken', 'passkeyApi.signInWithPasskey', 'passkeyApi.startPasskeySignIn', 'passkeyApi.finishPasskeySignIn'],
    complete: (before, partial) => (before.length === 0 ? ['discord', 'passkey'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest } = parseArgs(args)
      if (st().account) fail(`already signed in as ${who(st().account as AccountUser)} (logout first)`)
      if (rest[0]?.toLowerCase() === 'passkey') {
        const support = await getPasskeySupport()
        if (!support.ceremonies) fail(support.reason ?? 'passkeys are not available here')
        ctx.print('Opening the passkey prompt…', 'dim')
        if (!(await st().loginWithPasskey())) { ctx.print('cancelled', 'dim'); return }
        ctx.print(`signed in as ${who(signedIn())}`, 'ok')
        return
      }
      if (rest[0]?.toLowerCase() === 'discord') {
        const pasted = rest[1]
        if (!pasted || pasted === '--window') {
          const inAppWindow = pasted === '--window'
          const inBrowser = !inAppWindow && !!(window as { electron?: { discordBrowserLoginStart?: unknown } }).electron?.discordBrowserLoginStart
          ctx.print(inBrowser ? 'Opening Discord sign-in in your browser… (Ctrl+C to cancel)' : 'Opening Discord sign-in…', 'dim')
          const stop = (): void => st().cancelDiscordLogin()
          ctx.signal.addEventListener('abort', stop)
          try {
            if (!(await st().loginWithDiscord({ inAppWindow }))) { ctx.print('cancelled', 'dim'); return }
          } finally {
            ctx.signal.removeEventListener('abort', stop)
          }
          ctx.print(`signed in as ${who(signedIn())}`, 'ok')
          return
        }
        // The address Discord sent you back to, with ?code=…&state=… on the end.
        let code: string | null = null
        let state: string | null = null
        let redirectUri: string | undefined
        try {
          const u = new URL(pasted)
          code = u.searchParams.get('code'); state = u.searchParams.get('state')
          // The exchange needs the redirect the code was issued for.
          redirectUri = `${u.origin}${u.pathname}`
        } catch { /* not a URL */ }
        if (!code || !state) fail('that address has no code and state in it')
        await st().completeDiscordLogin(code as string, state as string, redirectUri)
        ctx.print(`signed in as ${who(signedIn())}`, 'ok')
        return
      }
      const username = (rest[0] ?? (await ctx.ask('username: '))).trim()
      if (!username) fail('a username is required')
      await passwordSignIn(username, ctx)
      ctx.print(`signed in as ${who(signedIn())}`, 'ok')
    },
  },
  {
    name: 'register', aliases: ['signup'], group: 'Account', usage: 'register [username] [--name "Display name"]',
    description: 'Create a username + password account (asks for the password twice)',
    covers: ['userApi.registerAccount', 'userApi.getSignupChallenge'],
    run: async (args, ctx) => {
      const { rest, value } = parseArgs(args, ['name'])
      if (st().account) fail('you are signed in - logout first to create another account')
      if ((await getSignupChallenge()).required) fail('sign-ups need a security check here - use Sign up in the account dialog')
      const username = (rest[0] ?? (await ctx.ask('username: '))).trim()
      if (!username) fail('a username is required')
      const password = await ctx.ask('password: ', { secret: true })
      if (!password) fail('a password is required')
      if (password !== (await ctx.ask('again: ', { secret: true }))) fail('the passwords don’t match')
      await st().signupWithPassword(username, password, value.get('name'))
      ctx.print(`account created - signed in as ${who(signedIn())}`, 'ok')
    },
  },
  {
    name: 'username', group: 'Account', usage: 'username [<new name> [-y] | check <name>]',
    description: 'Show, choose or change your sign-in username (once every 14 days), or check whether a name is free',
    covers: ['userApi.changeUsername', 'userApi.checkUsername'],
    run: async (args, ctx) => {
      const { text, yes } = takeYes(args)
      const [first, second] = text.trim().split(/\s+/).filter(Boolean)
      if (first === 'check') {
        if (!second) fail('usage: username check <name>')
        const r = await checkUsername(second)
        ctx.print(r.available ? `${r.username} is free` : `${r.username}: ${r.reason}`, r.available ? 'ok' : 'error')
        return
      }
      const a = signedIn()
      if (!first) {
        ctx.print(a.username_chosen === false
          ? 'no username yet - choose one with: username <name>'
          : `${a.username}${a.username_next_change_at ? `  (can change again ${new Date(a.username_next_change_at).toLocaleDateString()})` : ''}`)
        return
      }
      if (a.username_next_change_at) fail(`you can change your username again on ${new Date(a.username_next_change_at).toLocaleDateString()}`)
      const action = a.username_chosen === false ? `choose ${first} as your username` : `change your username from ${a.username} to ${first}`
      if (!(await confirmAction(ctx, `${action}? It can't change again for 14 days.`, yes))) return
      const updated = await changeUsername(first)
      useStore.setState({ account: updated })
      ctx.print(`username is now ${updated.username}`, 'ok')
    },
  },
  {
    name: 'password', aliases: ['passwd'], group: 'Account', usage: 'password',
    description: 'Add a password to your account (Discord accounts pick a username first) or change it; a change signs your other devices out',
    covers: ['userApi.changePassword'],
    run: async (_args, ctx) => {
      let a = signedIn()
      if (a.username_chosen === false) {
        const name = (await ctx.ask('choose a username: ')).trim()
        if (!name) fail('a username is required to sign in with a password')
        a = await changeUsername(name)
        useStore.setState({ account: a })
        ctx.print(`username is now ${a.username}`, 'ok')
      }
      const current = a.has_password ? await ctx.ask('current password: ', { secret: true }) : undefined
      if (a.has_password && !current) fail('the current password is required')
      const next = await ctx.ask('new password: ', { secret: true })
      if (!next) fail('a password is required')
      if (next !== (await ctx.ask('again: ', { secret: true }))) fail('the passwords don’t match')
      const res = await changePassword({ new_password: next, ...(current ? { current_password: current } : {}) })
      useStore.setState({ account: res.user })
      ctx.print(a.has_password
        ? `password changed${res.signed_out ? ` - signed out of ${res.signed_out} other device${res.signed_out === 1 ? '' : 's'}` : ''}`
        : `password added - you can sign in as ${res.user.username} with it`, 'ok')
    },
  },
  {
    name: 'deleteaccount', group: 'Account', usage: 'deleteaccount',
    description: 'Delete your account for good: playlists, likes, settings, history, proposals and keys go with it',
    covers: ['userApi.deleteAccount'],
    run: async (_args, ctx) => {
      const a = signedIn()
      if (a.is_administrator) fail("administrators can't delete their account - ask another administrator to remove your role first")
      ctx.print('This deletes your account and everything on it: playlists, likes, settings, listening history,', 'error')
      ctx.print('proposals, API keys and passkeys. It can\u2019t be undone.', 'error')
      const typed = (await ctx.ask(`type "${DELETE_ACCOUNT_PHRASE}" to confirm: `)).trim().toLowerCase()
      if (typed !== DELETE_ACCOUNT_PHRASE) { ctx.print('cancelled', 'dim'); return }
      const password = a.has_password ? await ctx.ask('password: ', { secret: true }) : undefined
      if (a.has_password && !password) fail('your password is required')
      const otp = a.otp_enabled ? (await ctx.ask('2FA code: ')).trim() : undefined
      if (a.otp_enabled && !otp) fail('a 2FA code is required')
      await deleteAccount({ ...(password ? { password } : {}), ...(otp ? { otp } : {}) })
      await st().logoutAccount()
      ctx.print('account deleted - you are signed out', 'ok')
    },
  },
  {
    name: 'me', aliases: ['whoami'], group: 'Account', usage: 'me [--json]', description: 'Your account: name, roles, bio and privacy switches (re-read from the API)',
    covers: ['userApi.getMe'],
    run: async (args, ctx) => {
      const { bool } = parseArgs(args)
      if (!st().account) fail('not signed in (login)')
      const me = await getMe()
      useStore.setState({ account: me })
      if (!asJson(ctx, bool.has('json'), me)) ctx.print(describeMe(me))
    },
  },
  {
    name: 'profile', group: 'Account', usage: 'profile <name <text> | bio <text> | avatar [set|rm] | privacy [history|playlists|nowplaying] [on|off] | settings [json]>',
    description: 'Edit your profile: display name, bio, avatar (opens a file picker), the public-profile switches and the synced settings blob',
    covers: ['userApi.updateDisplayName', 'userApi.updateBio', 'userApi.updateAvatar', 'userApi.removeAvatar', 'userApi.compressImageFile', 'userApi.updatePrivacySettings', 'userApi.updateUserSettings'],
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return ['name', 'bio', 'avatar', 'privacy', 'settings'].filter((v) => v.startsWith(p))
      if (before[0] === 'avatar' && before.length === 1) return ['set', 'rm'].filter((v) => v.startsWith(p))
      if (before[0] === 'privacy' && before.length === 1) return Object.keys(PRIVACY_KEYS).filter((v) => v.startsWith(p))
      if (before[0] === 'privacy' && before.length === 2) return ['on', 'off'].filter((v) => v.startsWith(p))
      return []
    },
    run: async (args, ctx) => {
      const account = signedIn()
      const trimmed = args.trim()
      const sub = (trimmed.split(/\s+/)[0] ?? '').toLowerCase()
      const text = trimmed.slice(sub.length).trim()
      if (sub === 'name') {
        if (!text) fail('usage: profile name <new display name>')
        useStore.setState({ account: await updateDisplayName(text) })
        ctx.print(`display name is now ${text}`, 'ok')
      } else if (sub === 'bio') {
        useStore.setState({ account: await updateBio(text) })
        ctx.print(text ? 'bio saved' : 'bio cleared', 'ok')
      } else if (sub === 'avatar') {
        const mode = text.toLowerCase()
        if (mode === 'rm' || mode === 'remove') {
          useStore.setState({ account: await removeAvatar() })
          ctx.print('avatar removed', 'ok')
        } else if (!mode || mode === 'set') {
          const file = await pickLocalFile('image/*')
          const base64 = await compressImageFile(file, 256, 200)
          useStore.setState({ account: await updateAvatar(base64) })
          ctx.print(`avatar set from ${file.name}`, 'ok')
        } else fail('usage: profile avatar [set | rm]')
      } else if (sub === 'privacy') {
        const [key, flag] = text.toLowerCase().split(/\s+/)
        if (!key) {
          ctx.print(Object.entries(PRIVACY_KEYS).map(([k, field]) => `${k.padEnd(12)}${account[field] ? 'public' : 'private'}`).join('\n'))
          return
        }
        const field = PRIVACY_KEYS[key] ?? fail(`privacy: ${Object.keys(PRIVACY_KEYS).join(' | ')}`)
        const on = flag === undefined ? !account[field] : (parseBool(flag) ?? fail('usage: profile privacy <history|playlists|nowplaying> [on|off]'))
        useStore.setState({ account: await updatePrivacySettings({ [field]: on }) })
        ctx.print(`${key} is now ${on ? 'public' : 'private'}`, 'ok')
      } else if (sub === 'settings') {
        const current = account.user_settings ?? {}
        if (!text) { ctx.print(JSON.stringify(current, null, 2)); return }
        const patch = parseJsonArg(text, 'profile settings {"theme":"dark"}')
        if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) fail('settings must be a JSON object')
        // The blob is stored whole, so a change is merged into what is there.
        useStore.setState({ account: await updateUserSettings({ ...current, ...(patch as Record<string, unknown>) }) })
        await st().loadAccount()
        ctx.print('settings saved', 'ok')
      } else fail('usage: profile <name | bio | avatar | privacy | settings> …')
    },
  },
  {
    name: 'nowplaying', group: 'Account', usage: 'nowplaying [set <song> | clear]',
    description: 'What your profile shows as now playing (no argument: the current value)',
    covers: ['userApi.updateNowPlaying'],
    complete: (before, partial) => (before.length === 0 ? ['set', 'clear'].filter((v) => v.startsWith(partial.toLowerCase())) : before[0] === 'set' ? completeSongs(before.slice(1), partial) : []),
    run: async (args, ctx) => {
      const account = signedIn()
      const [sub = '', ...more] = args.trim().split(/\s+/).filter(Boolean)
      if (!sub) {
        // What anyone else (a bot, a profile page) reads from /np/. The cached
        // account copy is only as fresh as the last account load, since the
        // app's sharer never writes its pushes back into it.
        const live = await getNowPlaying(account.id).catch(() => null)
        const np = (live ? live.now_playing : account.now_playing) as { song?: number; path?: string; position?: number; updated_at?: string } | null | undefined
        if (!np?.song) {
          ctx.print(account.public_now_playing
            ? 'nothing shown as now playing (it clears on pause, radio and Files tracks, and after 5 minutes without an update)'
            : 'nothing shown as now playing: "Show what you are listening to" is off (set public-now-playing on)', 'dim')
          return
        }
        const song = await getSongById(np.song).catch(() => null)
        ctx.print(`${song?.name ?? `song #${np.song}`}  ${np.position ? `at ${Math.round(np.position)}s` : ''}${np.updated_at ? `  ·  ${relativeTime(np.updated_at)}` : ''}`)
      } else if (sub.toLowerCase() === 'clear') {
        const now_playing = await updateNowPlaying(null)
        useStore.setState((s) => (s.account ? { account: { ...s.account, now_playing } } : {}))
        ctx.print('now playing cleared', 'ok')
      } else if (sub.toLowerCase() === 'set') {
        if (more.length === 0) fail('usage: nowplaying set <song>')
        const song = await songFromArg(more.join(' '))
        const now_playing = await updateNowPlaying({ song: song.id, path: song.path, position: 0 })
        useStore.setState((s) => (s.account ? { account: { ...s.account, now_playing } } : {}))
        ctx.print(`now playing set to ${song.name}`, 'ok')
      } else fail('usage: nowplaying [set <song> | clear]')
    },
  },
  {
    name: 'approvals', group: 'Account', usage: 'approvals [approve <id> [code] | deny <id>]',
    description: 'Sign-in requests from other devices waiting for you to approve (staff 2FA option)',
    covers: ['userApi.listLoginApprovals', 'userApi.decideLoginApproval'],
    complete: (before, partial) => (before.length === 0 ? ['approve', 'deny'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      signedIn()
      const [sub = '', id = '', typedCode = ''] = args.trim().split(/\s+/)
      if (!sub) {
        const list = await listLoginApprovals()
        if (list.length === 0) { ctx.print('no sign-in requests waiting', 'dim'); return }
        ctx.print(`${table(list.map((a) => [a.id, a.code ? `code ${a.code}` : 'type the code', a.ip ?? '?', oneLine(a.user_agent, 40), relativeTime(a.created_at)]))}\napprovals approve <id> [code] · approvals deny <id>`)
        return
      }
      const verb = sub.toLowerCase()
      if ((verb !== 'approve' && verb !== 'deny') || !id) fail('usage: approvals [approve <id> [code] | deny <id>]')
      let code = verb === 'approve' ? typedCode : ''
      if (verb === 'approve' && !code) {
        const entry = (await listLoginApprovals()).find((a) => a.id === id)
        if (entry?.code_required) code = (await ctx.ask('code shown on the new device: ')).trim()
      }
      await decideLoginApproval(id, verb as 'approve' | 'deny', code || undefined)
      ctx.print(`${verb === 'approve' ? 'approved' : 'denied'} ${id}`, 'ok')
    },
  },
  {
    name: 'apikeys', aliases: ['apikey'], group: 'Account',
    usage: 'apikeys [ls] [--json] | new <name> [--scopes read,write,admin] | rename <key> <name> | scopes <key> <read,write,admin> | revoke <key> | restore <key> | rm <key> [-y]',
    description: 'API keys for scripts and integrations. The secret is shown once, when the key is made. <key> is an id, id prefix, key prefix or name',
    covers: ['userApi.listApiKeys', 'userApi.createApiKey', 'userApi.updateApiKey', 'userApi.deleteApiKey'],
    complete: (before, partial) => (before.length === 0 ? ['ls', 'new', 'rename', 'scopes', 'revoke', 'restore', 'rm'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      signedIn()
      const { rest, bool, value } = parseArgs(args, ['scopes'])
      const sub = (rest.shift() ?? 'ls').toLowerCase()
      if (sub === 'ls' || sub === 'list') {
        const keys = await listApiKeys()
        if (asJson(ctx, bool.has('json'), keys)) return
        if (keys.length === 0) { ctx.print('no API keys yet (apikeys new <name>)', 'dim'); return }
        ctx.print(table(keys.map(apiKeyLine)))
        return
      }
      if (sub === 'new' || sub === 'create') {
        const name = rest.join(' ').trim()
        if (!name) fail('usage: apikeys new <name> [--scopes read,write,admin]')
        const k = await createApiKey(name, parseScopes(value.get('scopes') ?? 'read'))
        ctx.print([
          `created ${k.name} (${k.scopes.join(', ')})`,
          `key  ${k.key}`,
          k.message || 'Store this API key now. It will not be shown again.',
        ].join('\n'), 'ok')
        return
      }
      if (sub === 'rename') {
        const k = await findApiKey(rest.shift())
        const name = rest.join(' ').trim()
        if (!name) fail('usage: apikeys rename <key> <name>')
        await updateApiKey(k.id, { name })
        ctx.print(`renamed ${k.name} to ${name}`, 'ok')
        return
      }
      if (sub === 'scopes') {
        const k = await findApiKey(rest.shift())
        const scopes = parseScopes(rest.join(','), k.scopes)
        await updateApiKey(k.id, { scopes })
        ctx.print(`${k.name} scopes: ${scopes.join(', ')}`, 'ok')
        return
      }
      if (sub === 'revoke' || sub === 'restore') {
        const k = await findApiKey(rest.join(' '))
        await updateApiKey(k.id, { is_active: sub === 'restore' })
        ctx.print(`${sub === 'restore' ? 'restored' : 'revoked'} ${k.name}`, 'ok')
        return
      }
      if (sub === 'rm' || sub === 'delete') {
        const k = await findApiKey(rest.join(' '))
        if (!(await confirmAction(ctx, `Delete API key ${k.name} for good?`, bool.has('y')))) return
        await deleteApiKey(k.id)
        ctx.print(`deleted ${k.name}`, 'ok')
        return
      }
      fail('usage: apikeys [ls | new | rename | scopes | revoke | restore | rm]')
    },
  },
  {
    name: 'passkeys', aliases: ['passkey'], group: 'Account',
    usage: 'passkeys [ls] [--json] | add [name] | rename <passkey> <name> | rm <passkey> [-y]',
    description: 'Passkeys for signing in without a password. `add` opens the passkey prompt (website or Windows app). <passkey> is an id, id prefix or name',
    covers: ['passkeyApi.listPasskeys', 'passkeyApi.addPasskey', 'passkeyApi.startPasskeyRegistration', 'passkeyApi.finishPasskeyRegistration', 'passkeyApi.renamePasskey', 'passkeyApi.deletePasskey'],
    complete: (before, partial) => (before.length === 0 ? ['ls', 'add', 'rename', 'rm'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      signedIn()
      const { rest, bool } = parseArgs(args)
      const sub = (rest.shift() ?? 'ls').toLowerCase()
      if (sub === 'ls' || sub === 'list') {
        const all = await listPasskeys()
        if (asJson(ctx, bool.has('json'), all)) return
        if (all.length === 0) { ctx.print('no passkeys yet (passkeys add <name>)', 'dim'); return }
        ctx.print(table(all.map(passkeyLine)))
        return
      }
      if (sub === 'add' || sub === 'new') {
        const support = await getPasskeySupport()
        if (!support.ceremonies) fail(support.reason ?? 'passkeys are not available here')
        ctx.print('Opening the passkey prompt…', 'dim')
        const p = await addPasskey(rest.join(' ').trim() || undefined)
        if (!p) { ctx.print('cancelled', 'dim'); return }
        ctx.print(`added ${p.name}`, 'ok')
        return
      }
      if (sub === 'rename') {
        const p = await findPasskey(rest.shift())
        const name = rest.join(' ').trim()
        if (!name) fail('usage: passkeys rename <passkey> <name>')
        await renamePasskey(p.id, name)
        ctx.print(`renamed ${p.name} to ${name}`, 'ok')
        return
      }
      if (sub === 'rm' || sub === 'remove' || sub === 'delete') {
        const p = await findPasskey(rest.join(' '))
        if (!(await confirmAction(ctx, `Remove passkey ${p.name}? You won't be able to sign in with it any more.`, bool.has('y')))) return
        await deletePasskey(p.id)
        ctx.print(`removed ${p.name}`, 'ok')
        return
      }
      fail('usage: passkeys [ls | add | rename | rm]')
    },
  },
  {
    name: 'otp', group: 'Account', usage: 'otp [setup | confirm <code>]',
    description: 'Two-factor authentication: show the secret to put in an authenticator app, then confirm it with a code',
    covers: ['userApi.getOtpSetup', 'userApi.confirmOtpSetup'],
    complete: (before, partial) => (before.length === 0 ? ['setup', 'confirm'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      signedIn()
      const [sub = 'setup', code = ''] = args.trim().split(/\s+/)
      if (sub.toLowerCase() === 'confirm') {
        if (!code) fail('usage: otp confirm <6-digit code>')
        const r = await confirmOtpSetup(code)
        ctx.print(r.otp_enabled ? '2FA is on' : 'that code wasn’t accepted', r.otp_enabled ? 'ok' : 'error')
        return
      }
      if (sub.toLowerCase() !== 'setup') fail('usage: otp [setup | confirm <code>]')
      const s = await getOtpSetup()
      if (s.otp_enabled && !s.otp_secret) { ctx.print('2FA is already on for this account', 'dim'); return }
      ctx.print([
        `account   ${s.account_label ?? ''}`,
        `secret    ${s.otp_secret ?? '(none)'}`,
        s.provisioning_uri ? `uri       ${s.provisioning_uri}` : '',
        'Add it to an authenticator app, then: otp confirm <code>',
      ].filter(Boolean).join('\n'))
    },
  },
  {
    name: 'favorites', aliases: ['favs'], group: 'Library', usage: 'favorites [ls | add <song> | rm <song>] [--json]',
    description: 'Your liked songs on the server (like / unlike act on what is playing)',
    covers: ['userApi.getFavorites', 'userApi.addFavorite', 'userApi.removeFavorite'],
    complete: (before, partial) => (before.length === 0 ? ['ls', 'add', 'rm'].filter((v) => v.startsWith(partial.toLowerCase())) : completeSongs(before.slice(1), partial)),
    run: async (args, ctx) => {
      signedIn()
      const { rest, bool } = parseArgs(args)
      const sub = (rest.shift() ?? 'ls').toLowerCase()
      if (sub === 'ls' || sub === 'list') {
        const list = await getFavorites()
        if (asJson(ctx, bool.has('json'), list)) return
        if (list.length === 0) { ctx.print('no liked songs yet', 'dim'); return }
        ctx.print(`${table(list.map((f, i) => [String(i + 1), f.song.name, f.song.era?.name ?? f.song.category]))}\n${list.length} liked`)
        return
      }
      if ((sub !== 'add' && sub !== 'rm' && sub !== 'remove') || rest.length === 0) fail('usage: favorites [ls | add <song> | rm <song>]')
      const song = await songFromArg(rest.join(' '))
      const id = `jw-${song.id}`
      const liked = st().likedTrackIds.includes(id)
      if (sub === 'add') {
        if (liked) { ctx.print(`${song.name} is already liked`, 'dim'); return }
        st().toggleLike(id)
        ctx.print(`♥ liked ${song.name}`, 'ok')
      } else {
        if (!liked) { ctx.print(`${song.name} isn’t in your liked songs`, 'dim'); return }
        if (!(await confirmAction(ctx, `Remove ${song.name} from your liked songs?`, bool.has('y')))) return
        st().toggleLike(id)
        ctx.print(`♡ removed ${song.name}`, 'ok')
      }
    },
  },
]
