import { useLibraryTools, type LibraryToolsTab } from '../../store/libraryToolsStore'
import { fetchSpotifyPlaylist, spotifyLinksAvailable } from '../spotifyImportApi'
import { chosenSongIds } from '../spotifyImport'
import { createImportedPlaylist, matchSpotifyPlaylist, spotifyPlaylistFromCsv } from '../libraryImport'
import {
  backupCounts, backupFilename, exportLibrary, importLibrary, importSummaryText, parseLibraryBackup,
} from '../libraryBackup'
import { buildLibraryZipPlan, openLibraryZipTarget, saveLibraryZip } from '../libraryZip'
import { formatBytes } from '../format'
import { getToken } from '../userApi'
import { IS_MOBILE } from '../platform'
import { pickLocalFile, saveBlob } from './pick'
import { asJson, fail, parseArgs, table, type TermCommand } from './types'

// Library extras from the terminal: Spotify import, library backup and the
// "download everything" ZIP. Same code as the Library tools dialog
// (components/LibraryToolsModal); backend docs/42-library-import.md.

const IMPORT_USAGE = [
  'import spotify <link> [--name <name>] [--dry-run] [--review] [--json]   a public Spotify playlist as a playlist of the matching songs',
  'import spotify file [--name <name>] [--dry-run] [--review]              the same from a CSV export (opens a file picker)',
  'import spotify status                                                     whether this server can read Spotify links',
].join('\n  ')

const LIBRARY_USAGE = [
  'library export [file.json]    save liked songs, playlists, folders and song prefs to a file',
  'library import                merge a backup file into this library (opens a file picker)',
  'library zip [--dry-run]       one ZIP of your liked songs and playlists (desktop)',
  'library tools [spotify|backup|zip]   the Library tools dialog',
].join('\n  ')

const looksLikeLink = (s: string): boolean => /spotify\.com\/|^spotify:|^[A-Za-z0-9]{22}$/.test(s)

export const LIBRARY_EXTRA_COMMANDS: TermCommand[] = [
  {
    name: 'import', group: 'Library',
    usage: 'import spotify <link|file> [--name <name>] [--dry-run] [--review] · import spotify status',
    description: `Import a Spotify playlist: its Juice WRLD songs become a playlist here. Ambiguous matches take the best guess unless --review opens the dialog to pick.\n  ${IMPORT_USAGE}`,
    covers: [
      'spotifyImportApi.fetchSpotifyPlaylist', 'spotifyImportApi.spotifyLinksAvailable',
      'libraryImport.matchSpotifyPlaylist', 'libraryImport.createImportedPlaylist', 'libraryImport.spotifyPlaylistFromCsv',
    ],
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return ['spotify'].filter((v) => v.startsWith(p))
      if (before.length === 1) return ['file', 'status'].filter((v) => v.startsWith(p))
      return []
    },
    run: async (args, ctx) => {
      const { rest, bool, value } = parseArgs(args, ['name'])
      const [source, ...more] = rest
      if (source?.toLowerCase() !== 'spotify') fail(`usage:\n  ${IMPORT_USAGE}`)
      const what = more.join(' ').trim()
      if (what.toLowerCase() === 'status') {
        const ok = await spotifyLinksAvailable()
        if (asJson(ctx, bool.has('json'), { available: ok })) return
        ctx.print(ok ? 'Spotify links work on this server' : 'this server can\'t read Spotify links: use import spotify file', ok ? 'ok' : 'dim')
        return
      }
      if (!getToken()) fail('sign in first: the import becomes a synced playlist')
      const isFile = !what || what.toLowerCase() === 'file'
      if (!isFile && !looksLikeLink(what)) fail('that is not a Spotify playlist link (or say "file" to pick a CSV)')

      // The picker needs the keypress, so it goes before any await.
      const picked = isFile ? pickLocalFile('.csv,text/csv') : null
      if (bool.has('review')) {
        const file = picked ? await picked.then(async (f) => ({ name: f.name, text: await f.text() })) : undefined
        useLibraryTools.getState().openTools('spotify', file ? { file } : { url: what })
        ctx.print('opened Library tools', 'dim')
        return
      }
      const playlist = picked
        ? await picked.then(async (f) => spotifyPlaylistFromCsv(f.name, await f.text()))
        : await fetchSpotifyPlaylist(what, ctx.signal)
      ctx.print(`read "${playlist.name}": ${playlist.tracks.length} tracks${playlist.truncated ? ' (first 3,000 only)' : ''}`, 'dim')
      const { matches, skipped } = await matchSpotifyPlaylist(playlist)
      const ids = chosenSongIds(matches, {})
      const json = bool.has('json')
      if (!json) {
        ctx.print(table([
          ['Spotify track', 'Status', 'Song'],
          ...matches.map((m) => [
            m.track.title,
            m.status === 'matched' ? 'matched' : m.status === 'ambiguous' ? `guess (${m.candidates.length})` : 'not found',
            m.candidates[0] ? `${m.candidates[0].name}${m.candidates[0].era ? ` · ${m.candidates[0].era.name}` : ''}` : '',
          ]),
        ]), 'plain')
        if (skipped) ctx.print(`${skipped} tracks by other artists left out`, 'dim')
      }
      if (bool.has('dry-run')) {
        asJson(ctx, json, { name: playlist.name, song_ids: ids, matches: matches.map((m) => ({ title: m.track.title, status: m.status, candidates: m.candidates.map((c) => c.id) })), skipped })
        return
      }
      if (!ids.length) fail('no Juice WRLD songs matched, so nothing was created')
      const made = await createImportedPlaylist(value.get('name') ?? playlist.name, ids, playlist.id ? 'Imported from Spotify' : undefined)
      if (asJson(ctx, json, { id: made.id, name: made.name, song_ids: ids })) return
      ctx.print(`created "${made.name}" with ${ids.length} songs · playlist open ${made.name}`, 'ok')
    },
  },
  {
    name: 'library', group: 'Library',
    usage: 'library export [file] · import · zip [--dry-run] · tools [spotify|backup|zip]',
    description: `Back up your library to a file and merge one back in, or download all of it as one ZIP.\n  ${LIBRARY_USAGE}`,
    covers: ['libraryBackup.exportLibrary', 'libraryBackup.importLibrary', 'userApi.addFavorites', 'libraryZip.buildLibraryZipPlan', 'libraryZip.saveLibraryZip'],
    complete: (before, partial) => (before.length === 0
      ? ['export', 'import', 'zip', 'tools'].filter((v) => v.startsWith(partial.toLowerCase()))
      : before[0] === 'tools' && before.length === 1 ? ['spotify', 'backup', 'zip'].filter((v) => v.startsWith(partial.toLowerCase())) : []),
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const [sub, ...more] = rest
      const json = bool.has('json')
      switch ((sub ?? '').toLowerCase()) {
        case 'export': {
          let name = more.join(' ').trim() || backupFilename()
          if (!/\.json$/i.test(name)) name += '.json'
          const backup = await exportLibrary((m) => ctx.print(m, 'dim'))
          saveBlob(new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' }), name)
          if (asJson(ctx, json, { file: name, liked: backup.liked.length, playlists: backup.playlists.length, folders: backup.folders.length, prefs: backup.prefs.length })) return
          ctx.print(`saved ${name}: ${backupCounts(backup)}`, 'ok')
          return
        }
        case 'import': {
          const file = await pickLocalFile('.json,application/json')
          const backup = parseLibraryBackup(await file.text())
          ctx.print(`${file.name}: ${backupCounts(backup)}`, 'dim')
          const summary = await importLibrary(backup, (m) => ctx.print(m, 'dim'))
          if (asJson(ctx, json, summary)) return
          ctx.print(importSummaryText(summary), 'ok')
          return
        }
        case 'zip': {
          if (IS_MOBILE) fail('the full ZIP is on the desktop app and the website on a computer')
          const dry = bool.has('dry-run')
          // The save dialog needs the keypress: open it before anything else.
          const target = dry ? null : await openLibraryZipTarget()
          if (!dry && !target) fail('cancelled')
          const plan = await buildLibraryZipPlan((m) => ctx.print(m, 'dim'))
          if (json && dry) { asJson(ctx, true, { folders: plan.folders, audio: plan.audioCount, info: plan.infoCount, skipped: plan.skipped, estimated_bytes: plan.estimatedBytes }); return }
          ctx.print(table([
            ['Folder', 'Audio', 'Info', 'Left out'],
            ...plan.folders.map((f) => [f.name, String(f.audio), String(f.info), f.skipped ? String(f.skipped) : '']),
          ]), 'plain')
          ctx.print(`${plan.items.length} files${plan.estimatedBytes ? `, roughly ${formatBytes(plan.estimatedBytes)}` : ''}`, 'dim')
          if (dry || !target) return
          if (!plan.items.length) fail('nothing to download yet')
          const r = await saveLibraryZip(target, plan)
          if (r.cancelled) { ctx.print('cancelled', 'dim'); return }
          ctx.print(`saved ${r.saved} files${r.parts ? ` in ${r.parts} ZIPs` : ''}${r.failed ? `, ${r.failed} failed` : ''}`, r.saved ? 'ok' : 'error')
          return
        }
        case 'tools': {
          const tab = (more[0] ?? 'spotify').toLowerCase() as LibraryToolsTab
          if (!['spotify', 'backup', 'zip'].includes(tab)) fail('tools takes spotify, backup or zip')
          useLibraryTools.getState().openTools(tab)
          ctx.print('opened Library tools', 'dim')
          return
        }
        default:
          fail(`usage:\n  ${LIBRARY_USAGE}`)
      }
    },
  },
]
