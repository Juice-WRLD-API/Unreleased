import { fetchProposalPropagation } from '../cdnAdminApi'
import { adminUpdateUser } from '../userApi'
import { adminSetChannelMember, fetchChannelList } from '../channelApi'
import { asJson, fail, idArg, parseArgs, parseBool, table, type TermCommand } from './types'
import { resolveUser, directory } from './users'

const completeUser = async (before: string[], partial: string): Promise<string[]> =>
  (before.length === 0 ? (await directory()).map((u) => u.username).filter((n) => n.toLowerCase().startsWith(partial.toLowerCase())) : [])

/** Trusted = the manager role: globally (primary channel and the review
 *  queues) or on one other channel through a membership. */
async function setTrusted(args: string, on: boolean): Promise<string> {
  const { rest, value } = parseArgs(args, ['channel'])
  if (rest.length === 0) fail(`usage: ${on ? 'trust' : 'untrust'} <user> [--channel slug]`)
  const user = await resolveUser(rest.join(' '))
  const slug = value.get('channel')
  if (slug) {
    const channel = (await fetchChannelList()).find((c) => c.slug === slug) ?? fail(`no channel "${slug}"`)
    if (!channel.is_primary) {
      await adminSetChannelMember(channel.id, { user_id: user.id, manager_enabled: on })
      return `${user.username} is ${on ? 'now trusted' : 'no longer trusted'} on ${channel.name}`
    }
  }
  const u = await adminUpdateUser(user.id, { manager_enabled: on })
  return `${u.username} is ${u.manager_enabled ? 'now trusted' : 'no longer trusted'}${slug ? '' : ' (every channel)'}`
}

// More of the Admin page: editing a user's role and switches, and watching a
// proposal spread across the CDN. Admin-only like the rest of the group.
const ROLES = ['editor', 'contributor', 'manager', 'applicant'] as const
type Role = (typeof ROLES)[number]

const SWITCHES: Record<string, 'contributor_enabled' | 'manager_enabled' | 'news_enabled' | 'artist_enabled' | 'is_active' | 'auto_approve_proposals' | 'auto_approve_comp_proposals' | 'proposals_blocked'> = {
  contributor: 'contributor_enabled', manager: 'manager_enabled', trusted: 'manager_enabled', news: 'news_enabled', artist: 'artist_enabled', active: 'is_active', 'auto-edits': 'auto_approve_proposals', 'auto-comp': 'auto_approve_comp_proposals', blocked: 'proposals_blocked',
}

export const ADMIN_EXTRA_COMMANDS: TermCommand[] = [
  {
    name: 'trust', group: 'Admin', usage: 'trust <user> [--channel slug]',
    description: 'Make someone trusted: they approve proposals. Without --channel it covers every channel (the Users tab Trusted switch); with one, just that channel',
    covers: ['userApi.adminUpdateUser', 'channelApi.adminSetChannelMember', 'channelApi.fetchChannelList'],
    complete: completeUser,
    run: async (args, ctx) => { ctx.print(await setTrusted(args, true), 'ok') },
  },
  {
    name: 'untrust', group: 'Admin', usage: 'untrust <user> [--channel slug]',
    description: 'Take trusted (approving proposals) away from someone, everywhere or on one channel',
    covers: ['userApi.adminUpdateUser', 'channelApi.adminSetChannelMember', 'channelApi.fetchChannelList'],
    complete: completeUser,
    run: async (args, ctx) => { ctx.print(await setTrusted(args, false), 'ok') },
  },
  {
    name: 'block-proposals', group: 'Admin', usage: 'block-proposals <user> -- <reason>',
    description: 'Stop someone from proposing edits. The reason after -- is shown to them; they can still see and withdraw what they sent',
    covers: ['userApi.adminUpdateUser'],
    complete: completeUser,
    run: async (args, ctx) => {
      const [who, ...why] = args.split(/\s--(?:\s|$)/)
      const reason = why.join(' -- ').trim()
      if (!who.trim()) fail('usage: block-proposals <user> -- <reason>')
      const user = await resolveUser(who.trim())
      const u = await adminUpdateUser(user.id, { proposals_blocked: true, proposals_blocked_reason: reason })
      ctx.print(`${u.username} is blocked from proposing${u.proposals_blocked_reason ? ` (${u.proposals_blocked_reason})` : ''}`, 'ok')
    },
  },
  {
    name: 'unblock-proposals', group: 'Admin', usage: 'unblock-proposals <user>',
    description: 'Let a blocked account propose edits again',
    covers: ['userApi.adminUpdateUser'],
    complete: completeUser,
    run: async (args, ctx) => {
      if (!args.trim()) fail('usage: unblock-proposals <user>')
      const user = await resolveUser(args.trim())
      const u = await adminUpdateUser(user.id, { proposals_blocked: false })
      ctx.print(`${u.username} can propose again`, 'ok')
    },
  },
  {
    name: 'usermod', group: 'Admin',
    usage: `usermod <user> [--role ${ROLES.join('|')}] [--trusted on|off] [--blocked on|off] [--contributor on|off] [--manager on|off] [--news on|off] [--artist on|off] [--artist-folder name] [--active on|off] [--auto-edits on|off] [--auto-comp on|off]`,
    description: 'Change a user’s role and switches (the Admin page’s Users tab). <user> is a name or id as for `user`',
    covers: ['userApi.adminUpdateUser'],
    complete: async (before, partial) => (before.length === 0 ? (await directory()).map((u) => u.username).filter((n) => n.toLowerCase().startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, value } = parseArgs(args, ['role', 'artist-folder', ...Object.keys(SWITCHES)])
      if (rest.length === 0) fail('usage: usermod <user> --role … / --active off …')
      const user = await resolveUser(rest.join(' '))
      const patch: Parameters<typeof adminUpdateUser>[1] = {}
      if (value.has('role')) {
        const role = (value.get('role') as string).toLowerCase() as Role
        if (!ROLES.includes(role)) fail(`--role is one of ${ROLES.join(', ')}`)
        patch.role = role
      }
      for (const [flag, field] of Object.entries(SWITCHES)) {
        const v = value.get(flag)
        if (v === undefined) continue
        patch[field] = parseBool(v) ?? fail(`--${flag} takes on or off`)
      }
      const folder = value.get('artist-folder')
      if (folder !== undefined) patch.artist_folder = folder.trim() || fail('--artist-folder needs a name')
      if (Object.keys(patch).length === 0) fail('nothing to change - give --role or a switch')
      const u = await adminUpdateUser(user.id, patch)
      ctx.print(`${u.username}: ${u.role}${u.is_active ? '' : ' (inactive)'}${u.manager_enabled ? ' · trusted' : ''}${u.proposals_blocked ? ' · blocked from proposing' : ''} · auto-approve edits ${u.auto_approve_proposals ? 'on' : 'off'}, comp ${u.auto_approve_comp_proposals ? 'on' : 'off'}${u.artist_enabled ? ` · artist (Cover Arts/${u.artist_folder ?? ''})` : ''}`, 'ok')
    },
  },
  {
    name: 'propagation', group: 'Admin', usage: 'propagation <proposalId> [--json]',
    description: 'How far an approved comp proposal has spread across the CDN nodes',
    covers: ['cdnAdminApi.fetchProposalPropagation'],
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const p = await fetchProposalPropagation(idArg(rest[0], 'propagation <proposalId>'))
      if (asJson(ctx, bool.has('json'), p)) return
      ctx.print([
        `proposal #${p.proposal.id}  ${p.proposal.change_type} ${p.proposal.file_path}  (${p.proposal.status})`,
        p.nodes.length ? table(p.nodes.map((n) => [n.name, n.online ? 'online' : 'offline', String(n.state), [n.city, n.country_code].filter(Boolean).join(', ')])) : 'no nodes',
      ].join('\n'))
    },
  },
]
