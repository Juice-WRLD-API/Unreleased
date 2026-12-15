import { isAndroidApp } from '../androidUpdate'
import { buildCarLibrary, syncCarLibrary } from '../carLibrary'
import { formatBytes } from '../format'
import { fail, type TermCommand } from './types'
import { pageLines } from './more'

// Settings → Playback → Android Auto, from the terminal.
export const CAR_COMMANDS: TermCommand[] = [
  {
    name: 'androidauto', aliases: ['car'], group: 'App',
    usage: 'androidauto [show|sync]',
    description: 'What Android Auto can browse (show, the default) or save a fresh copy for the car now (sync). Android app only',
    covers: ['carLibrary.buildCarLibrary', 'carLibrary.syncCarLibrary'],
    complete: (before, partial) => (before.length === 0 ? ['show', 'sync'].filter((w) => w.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      if (!isAndroidApp()) fail('Android Auto needs the Android app')
      const mode = args.trim().toLowerCase() || 'show'
      if (mode === 'sync') {
        const r = await syncCarLibrary()
        ctx.print(`${r.changed ? 'saved' : 'already current'}: ${r.lists} lists, ${r.tracks} songs (${formatBytes(r.bytes)})`, 'ok')
        return
      }
      if (mode !== 'show') fail('usage: androidauto [show|sync]')
      const snap = await buildCarLibrary()
      const lines = [
        `999 FM${snap.radio ? '' : ' (off)'}`,
        ...snap.lists.map((l) => `${l.kind.padEnd(9)} ${l.title} · ${l.ids.length}`),
      ]
      ctx.print(pageLines(lines, 40))
    },
  },
]
