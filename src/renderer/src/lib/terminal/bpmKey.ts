import { getSongById, type JWApiSong } from '../juicewrldApi'
import { bpmKeyHint, bpmKeyValue, normalizeBpm, normalizeKeyName, proposeBpmKey, type BpmKeyField } from '../bpmKey'
import { completeSongs, songFromArg } from './player'
import { asJson, fail, parseArgs, type TermCommand, type TermCtx } from './types'

// BPM and key from the terminal (backend docs/40-bpm-and-key.md). Searching
// by them is `tracker bpm:140-160 key:"A minor" mode:minor`.

async function songFor(words: string[]): Promise<JWApiSong> {
  const arg = words.join(' ').trim()
  if (!arg) fail('name a song')
  const byId = /^id:(\d+)$/i.exec(arg)
  // Detail carries the source and confidence fields.
  const found = byId ? { id: Number(byId[1]) } : await songFromArg(arg)
  return getSongById(found.id)
}

function show(ctx: TermCtx, song: JWApiSong, fields: BpmKeyField[]): void {
  ctx.print(song.name, 'ok')
  for (const f of fields) {
    const v = bpmKeyValue(song, f)
    const label = f === 'bpm' ? 'BPM' : 'Key'
    if (!v) { ctx.print(`  ${label}: not known yet`, 'dim'); continue }
    const hint = bpmKeyHint(v)
    ctx.print(`  ${label}: ${v.value}${hint ? `  (${hint.toLowerCase()})` : ''}`)
  }
}

function command(field: BpmKeyField): TermCommand {
  const label = field === 'bpm' ? 'BPM' : 'key'
  const example = field === 'bpm' ? '150' : '"A minor" (or Am, F#m)'
  return {
    name: field, aliases: field === 'bpm' ? ['tempo'] : ['musicalkey'], group: 'Content',
    usage: `${field} <song> [--json] · ${field} set <value> <song> · ${field} confirm <song>`,
    description: [
      `A song's ${label}, and whether it was entered by a person or estimated.`,
      `  ${field} <song>                 show it (and the other of BPM/key)`,
      `  ${field} set <value> <song>     propose a correction, e.g. ${field} set ${example} lucid dreams`,
      `  ${field} confirm <song>         say an estimate is right`,
      'Both go to review; a trusted account approves them. Filter by it with tracker bpm:140-160 / key:"A minor".',
    ].join('\n'),
    covers: ['bpmKey.proposeBpmKey'],
    complete: (before, partial) => {
      if (before.length === 0) return ['set', 'confirm'].filter((s) => s.startsWith(partial.toLowerCase()))
      if (before[0] === 'set') return before.length < 2 ? [] : completeSongs(before.slice(2), partial)
      if (before[0] === 'confirm') return completeSongs(before.slice(1), partial)
      return completeSongs(before, partial)
    },
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const sub = rest[0]?.toLowerCase()
      if (sub === 'set') {
        if (rest.length < 3) fail(`usage: ${field} set <value> <song>`)
        const value = field === 'bpm' ? normalizeBpm(rest[1]) : normalizeKeyName(rest[1])
        if (!value) fail(field === 'bpm' ? 'BPM should be a number like 150' : 'key should look like "A minor", Am or F#m')
        const song = await songFor(rest.slice(2))
        const made = await proposeBpmKey(song, { [field]: value as string })
        ctx.print(`proposed ${label} ${value} for ${song.name} (proposal ${made.id}, waiting for review)`, 'ok')
        return
      }
      if (sub === 'confirm') {
        const song = await songFor(rest.slice(1))
        const v = bpmKeyValue(song, field)
        if (!v) fail(`${song.name} has no ${label} to confirm; use ${field} set`)
        if (!v!.estimate) { ctx.print(`${song.name}'s ${label} was already entered by a person`, 'dim'); return }
        const made = await proposeBpmKey(song, {}, [field])
        ctx.print(`confirmed ${label} ${v!.value} for ${song.name} (proposal ${made.id}, waiting for review)`, 'ok')
        return
      }
      const song = await songFor(rest)
      if (asJson(ctx, bool.has('json'), {
        id: song.id, name: song.name,
        bpm: song.bpm ?? null, bpm_source: song.bpm_source ?? null, bpm_confidence: song.bpm_confidence ?? null,
        key: song.key ?? null, key_source: song.key_source ?? null, key_confidence: song.key_confidence ?? null,
      })) return
      show(ctx, song, field === 'bpm' ? ['bpm', 'key'] : ['key', 'bpm'])
    },
  }
}

export const BPM_KEY_COMMANDS: TermCommand[] = [command('bpm'), command('key')]
