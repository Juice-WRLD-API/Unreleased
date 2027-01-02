import { useSyncExternalStore } from 'react'
import { Check, HardDriveDownload, Loader2 } from 'lucide-react'
import { askFirst } from '../../lib/askFirst'
import { cancelDownload, downloadSession, downloadsVersion, peekDownload, removeDownloadedSession, subscribeDownloads, type ScannedSession } from '../../lib/sessionMaker'
import { isDeviceSession } from '../../lib/studio/deviceSession'
import { formatBytes } from '../../lib/format'
import { btn } from './ui'

/** Downloads the whole session zip, so takes load from the device instead of streaming. */
export function SessionDownloadButton({ session, full }: { session: ScannedSession; full?: boolean }): JSX.Element | null {
  useSyncExternalStore(subscribeDownloads, downloadsVersion)
  if (!session.zipPath || isDeviceSession(session.zipPath)) return null
  const d = peekDownload(session.zipPath), size = formatBytes(session.zip.size), cls = full ? `${btn} w-full !justify-start` : btn
  if (session.zip.local) {
    return (
      <button
        className={`${cls} text-accent hover:text-red-400`}
        title={`This session (${size}) is on your device, so takes load instantly. Click to remove the download.`}
        onClick={() => { void askFirst({ title: 'Remove the downloaded session?', text: `It frees ${size}. Takes will stream again.`, action: 'Remove', danger: true }).then((yes) => { if (yes) void removeDownloadedSession(session.zipPath) }) }}
      >
        <Check size={15} /> Downloaded
      </button>
    )
  }
  if (d && !d.error) {
    return (
      <button className={`${cls} tabular-nums`} title="Downloading the whole session. Click to cancel" onClick={() => cancelDownload(session.zipPath)}>
        <Loader2 size={15} className="animate-spin" /> {Math.floor((d.received / (d.total || 1)) * 100)}%
      </button>
    )
  }
  return (
    <button
      className={`${cls} ${d?.error ? 'text-red-400' : ''}`}
      title={d?.error ? `The download failed: ${d.error}. Click to try again` : `Download the whole session (${size}) so previews and takes load instantly. It's kept for next time.`}
      onClick={() => downloadSession(session)}
    >
      <HardDriveDownload size={15} /> {d?.error ? 'Try again' : full ? `Download session (${size})` : size}
    </button>
  )
}
