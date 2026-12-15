import { useRef, useState } from 'react'
import { useContentMotion } from '../hooks/useContentMotion'
import LyricsGenJobView from './LyricsGenJobView'
import { AdminJobs } from './LyricsGenJobLists'
import { QueuePage } from './adminQueue'

// Admin tab for lyrics generation: the Whisper model and everyone's jobs, the
// same as the Synced lyrics dialog's All jobs tab. A row opens the job in
// place, read and cancelled through the admin routes. The list stays mounted
// under an open job, so its filters are still set on the way back.

const noop = (): void => {}

export default function LyricsGenAdminTab(): JSX.Element {
  const [openJob, setOpenJob] = useState<string | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  useContentMotion(bodyRef, openJob ?? '')

  return (
    <QueuePage scrollRef={bodyRef} title="Lyrics generation" description="The Whisper model and everyone's sync jobs. Open a job to read or cancel it.">
      <div>
        {openJob && (
          <LyricsGenJobView
            key={openJob}
            jobId={openJob}
            admin
            audio={null}
            backLabel="All jobs"
            onBack={() => setOpenJob(null)}
            onContinue={noop}
            onRetry={noop}
            onDeleted={() => setOpenJob(null)}
          />
        )}
        <div className={openJob ? 'hidden' : ''}>
          <AdminJobs onOpen={setOpenJob} />
        </div>
      </div>
    </QueuePage>
  )
}
