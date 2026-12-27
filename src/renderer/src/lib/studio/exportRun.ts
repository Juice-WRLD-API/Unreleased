// Runs an export: renders each file, brings it to the loudness asked for, and saves it.
import { downloadZip } from 'client-zip'
import { downloadBlob, encodeMp3, renderProject, type BufferFor, type SmProject } from '../sessionMaker'
import type { ZipTarget } from '../clientZip'
import { FILE_TYPES, encodeSound, fileNames, finish, levelOf, stemProject, type FileType, type Level, type Sound, type Stem } from './exporters'

export interface ExportJob {
  project: SmProject
  name: string
  /** One stem holding everything, with an empty name, is the mix itself. */
  stems: Stem[]
  type: FileType
  /** Timeline seconds; the whole song when left out. */
  from?: number
  to?: number
  /** Let echoes and reverb ring out past the end. */
  tail: boolean
  rate: number
  /** Loudness for the mix, LUFS. */
  target: number | null
  /** Run stems through the master's effects too. */
  master: boolean
}
export interface ExportedFile { name: string; level: Level; blob: Blob }

const soundOf = (b: AudioBuffer): Sound => ({ ch: Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), sr: b.sampleRate })
function bufferOf(s: Sound): AudioBuffer {
  const b = new AudioBuffer({ numberOfChannels: s.ch.length, length: s.ch[0].length, sampleRate: s.sr })
  s.ch.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i))
  return b
}

/** The files one after another, so only one is ever held in memory. */
export async function* exportFiles(job: ExportJob, bufferFor: BufferFor, onStep: (what: string, done: number) => void, signal?: AbortSignal): AsyncGenerator<ExportedFile> {
  const { project: p, stems, type } = job, ext = FILE_TYPES.find((t) => t.id === type)!.ext, names = fileNames(job.name, stems, ext)
  for (let i = 0; i < stems.length; i++) {
    const whole = !stems[i].name, at = (x: number): number => (i + x) / stems.length, who = stems[i].name || 'the mix'
    onStep(`Mixing ${who}`, at(0))
    const buf = await renderProject(whole ? p : stemProject(p, stems[i].ids, job.master), bufferFor, {
      from: job.from, to: job.to, tail: job.tail, sampleRate: job.rate, signal, safety: whole ? undefined : false,
      onProgress: (x) => onStep(`Mixing ${who}`, at(x * 0.8)),
    })
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
    let sound = soundOf(buf), level: Level
    if (whole) {
      if (job.target != null) onStep('Setting the loudness', at(0.8))
      // A float file can go over full scale; the others would clip there.
      if (type === 'wav32' && job.target == null) level = await levelOf(sound)
      else ({ sound, level } = await finish(sound, job.target, -1, signal))
    } else level = await levelOf(sound)
    onStep(`Writing ${who}`, at(0.95))
    const markers = (p.markers ?? []).map((m) => ({ ...m, at: m.at - (job.from ?? 0) })).filter((m) => m.at >= 0 && m.at * sound.sr <= sound.ch[0].length)
    const blob = type === 'mp3' ? await encodeMp3(bufferOf(sound)) : new Blob([encodeSound(sound, type, markers)], { type: ext === 'aiff' ? 'audio/aiff' : 'audio/wav' })
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError')
    yield { name: names[i], level, blob }
  }
}

/** Exports and saves: one file by itself, several as a ZIP written as they are made. */
export async function runExport(job: ExportJob, bufferFor: BufferFor, zip: ZipTarget | null, onStep: (what: string, done: number) => void, onFile: (f: Omit<ExportedFile, 'blob'>) => void, signal?: AbortSignal): Promise<void> {
  const files = exportFiles(job, bufferFor, onStep, signal)
  if (!zip) {
    for await (const f of files) { downloadBlob(f.blob, f.name); onFile(f) }
    return
  }
  let failed: unknown
  const entries = async function* (): AsyncGenerator<{ name: string; input: Blob; lastModified: Date }> {
    try {
      for await (const f of files) { yield { name: f.name, input: f.blob, lastModified: new Date() }; onFile(f) }
    } catch (err) { failed = err; throw err }
  }
  try {
    const packed = downloadZip(entries())
    if (zip.kind === 'disk') await packed.body!.pipeTo(await zip.handle.createWritable(), { signal })
    else downloadBlob(await packed.blob(), zip.filename)
  } catch (err) { throw failed ?? err }
}
