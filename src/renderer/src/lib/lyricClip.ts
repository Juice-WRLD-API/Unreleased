// Lyric clips: a few lines of a song as a vertical video in JWA Lyrics, with the song playing (Share lyrics → Video,
// terminal `lyricclip`). This gathers what goes in one - the song's sound, its words, the cover, the visualizer as WRLD
// has it - and the main process makes the video (electron/lyricClip.js, desktop/pages/clip.ts). Desktop app only.
//
// One at a time, and it goes on with the dialog closed: how it's coming along is kept here for whoever shows it.
import { useSyncExternalStore } from 'react'
import { CLIP_MOST, CLIP_SIZE, RUN_UP, clipLines, clipSpan, singable, type ClipJob } from '../desktop/clip/job'
import { albumColorsFor } from '../desktop/artColors'
import { paletteOf } from '../desktop/deskViz'
import { lyricFontFor } from '../desktop/lyrics/looks'
import { timedFromLines, type TimedLine } from '../desktop/lyrics/timing'
import { peekSongAnnotations } from '../hooks/useSongAnnotations'
import { useStore } from '../store/useStore'
import { useVizStore } from '../store/vizStore'
import type { Track } from '../types'
import { lyricLinesOf, noteColorSpans } from './annotationAnchors'
import { showAppToast } from './appToast'
import { fetchImageDataUrl } from './coverImage'
import { ensureDonorUrl, isDonorStreamUrl } from './donorPlayback'
import { wavOf } from './exactSeekAudio'
import { toFileUrl } from './fileTypes'
import { getSongById, songToTrack } from './juicewrldApi'
import { paintLine } from './lyricColors'
import { isLrcFormat, parseLrc } from './lyrics'
import { isOfflineCopyUnreadable } from './offlineCopies'
import { effectsReduced } from './reduceEffects'
import { trackIdToSongId } from './userApi'

/** What a clip is of: a song and its lyrics as they're shown. `songId` is null for a file. */
export interface ClipSong { songId: number | null; title: string; artist: string; imageUrl: string | null | undefined; rawLyrics: string }
export interface ClipOptions {
  /** WRLD's visualizer behind the lyrics, not the blurred cover alone. */
  scene: boolean
  /** The cover, title and artist under them. */
  info: boolean
}
export interface ClipRequest { song: ClipSong; first: number; last: number; options: ClipOptions }
export interface MadeClip { request: ClipRequest; path: string; url: string; seconds: number; bytes: number }
export type ClipStage = 'sound' | 'encoder' | 'drawing' | 'finishing'
export interface ClipState {
  /** `share`: how much of the stage is done, 0 to 1. `since`: when the drawing began (ms), to tell how long is left. */
  making: { request: ClipRequest; stage: ClipStage; share: number; since: number } | null
  made: MadeClip | null
  /** Why the last one failed. */
  error: string | null
}

interface ClipBridge {
  makeLyricClip: (payload: { job: ClipJob; wav: Uint8Array }) => Promise<{ path?: string; seconds?: number; bytes?: number; canceled?: boolean; error?: string }>
  cancelLyricClip: () => Promise<void>
  saveLyricClip: (payload: { path: string; name: string }) => Promise<{ path?: string; canceled?: boolean; error?: string }>
  dragLyricClip: (path: string) => void
  onLyricClipProgress: (cb: (d: { stage: ClipStage; share: number }) => void) => () => void
  preparePlayback?: (payload: { url: string }) => Promise<{ path?: string; error?: string } | null>
}
const bridge = (): ClipBridge | null => {
  const el = typeof window === 'undefined' ? null : (window as unknown as { electron?: ClipBridge }).electron
  return el?.makeLyricClip ? el : null
}

/** Songs longer than this aren't read: decoded, they'd take too much memory. */
const LONGEST_MIN = 30
const RATE = 44100

let state: ClipState = { making: null, made: null, error: null }
const listeners = new Set<() => void>()
const put = (next: Partial<ClipState>): void => { state = { ...state, ...next }; for (const l of [...listeners]) l() }
export const lyricClipState = (): ClipState => state
export const useLyricClip = (): ClipState => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => state)

/** The dialogs showing how it's coming along: with none, a clip that's done says so. */
let watching = 0
export function watchLyricClip(): () => void {
  watching++
  return () => { watching-- }
}

/** The song playing, if it's this one. A file goes by its title: it has no id to go by. */
export function playingAs(song: ClipSong): Track | null {
  const { currentTrack, radioFmActive } = useStore.getState()
  if (!currentTrack || radioFmActive) return null
  const id = trackIdToSongId(currentTrack.id)
  return (song.songId != null ? id === song.songId : id == null && currentTrack.title === song.title) ? currentTrack : null
}

/** Whether a clip can be made of it: on the desktop, with lyrics timed to a song that can be read here. */
export const canClip = (song: ClipSong): boolean => !!bridge() && isLrcFormat(song.rawLyrics) && (song.songId != null || !!playingAs(song))

/** The lines a clip can be cut from, in their note colors. Timed as the lyrics have them: the listener's lyrics offset is for their
 *  own speakers' delay, which a file doesn't have. */
export function clipLinesOf(song: ClipSong): TimedLine[] {
  const parsed = parseLrc(song.rawLyrics)
  const { notes } = peekSongAnnotations(song.songId)
  const colors = notes.length ? noteColorSpans(lyricLinesOf(song.rawLyrics, null), notes) : null
  return singable(timedFromLines(parsed.map((l, i) => paintLine(l, colors?.get(i))), 0).lines)
}

/** Where line `index` of the lyrics (lyricLinesOf) is among a clip's lines; a background line goes with its lead. */
export function clipLineAt(song: ClipSong, lines: readonly TimedLine[], index: number): number {
  const parsed = parseLrc(song.rawLyrics)
  let at = Math.min(Math.max(index, 0), parsed.length - 1)
  while (at > 0 && parsed[at].background) at--
  if (!parsed[at]) return 0
  const { time, text } = parsed[at]
  const same = lines.findIndex((l) => Math.abs(l.time - time) < 0.01 && l.text === text)
  return same >= 0 ? same : Math.max(lines.findIndex((l, i) => l.time <= time + 0.01 && !(lines[i + 1]?.time <= time + 0.01)), 0)
}

export const sameClip = (a: ClipRequest, b: ClipRequest): boolean => a.first === b.first && a.last === b.last && a.song.rawLyrics === b.song.rawLyrics
  && a.song.title === b.song.title && a.options.scene === b.options.scene && a.options.info === b.options.info

async function soundOf(song: ClipSong, signal: AbortSignal): Promise<AudioBuffer> {
  const track = playingAs(song) ?? (song.songId != null ? songToTrack(await getSongById(song.songId, signal)) : null)
  if (!track || (!track.path && !track.streamUrl)) throw new Error('This song has no audio to make a clip with')
  if (track.duration > LONGEST_MIN * 60) throw new Error(`Clips can only be cut from songs under ${LONGEST_MIN} minutes`)
  const read = async (url: string): Promise<AudioBuffer> => {
    const res = await fetch(url, { signal })
    if (!res.ok) throw new Error("The song's audio couldn't be loaded")
    const data = await res.arrayBuffer()
    signal.throwIfAborted()
    return new OfflineAudioContext(2, 1, RATE).decodeAudioData(data)
  }
  const offline = useStore.getState().offlineTracks[track.id]
  if (offline && !isOfflineCopyUnreadable(track.id, offline)) {
    try { return await read(toFileUrl(offline.localPath)) } catch { signal.throwIfAborted() /* from the site, then */ }
  }
  const url = isDonorStreamUrl(track.streamUrl) ? await ensureDonorUrl(track.streamUrl) : track.streamUrl ?? toFileUrl(track.path)
  try {
    return await read(url)
  } catch (e) {
    signal.throwIfAborted()
    // ALAC doesn't decode here; the main process turns it into FLAC, as for playing it.
    const flac = await bridge()?.preparePlayback?.({ url }).catch(() => null)
    if (flac?.path) return read(toFileUrl(flac.path))
    throw e instanceof DOMException ? new Error("The song's audio couldn't be read") : e
  }
}

/** The song from `from` to `to`, in seconds. */
function cut(sound: AudioBuffer, from: number, to: number): AudioBuffer {
  const at = Math.round(from * sound.sampleRate), length = Math.max(Math.round((to - from) * sound.sampleRate), 1)
  const out = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: sound.sampleRate })
  for (let c = 0; c < 2; c++) out.copyToChannel(sound.getChannelData(Math.min(c, sound.numberOfChannels - 1)).subarray(at, at + length), c)
  return out
}

/** The cover small enough to hand over, as a data URL; null if it can't be had. */
async function coverOf(url: string | null | undefined): Promise<string | null> {
  if (!url) return null
  try {
    const img = new Image()
    img.src = /^(data|blob):/.test(url) ? url : await fetchImageDataUrl(url)
    await img.decode()
    const side = Math.min(Math.max(img.naturalWidth, img.naturalHeight), 1080), k = side / Math.max(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * k)
    canvas.height = Math.round(img.naturalHeight * k)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    return null
  }
}

let stopping: AbortController | null = null

/** Makes a clip; null when it was canceled. Throws what went wrong. */
export async function makeLyricClip(request: ClipRequest): Promise<MadeClip | null> {
  const el = bridge()
  if (!el) throw new Error('Lyric clips are made in the desktop app')
  if (state.making) throw new Error('Another clip is still being made')
  const { song, first, last, options } = request
  const lines = clipLinesOf(song)
  if (!lines[first] || !lines[last] || last < first) throw new Error('Pick the lines for the clip first')
  const stop = stopping = new AbortController()
  const begin = Date.now()
  put({ making: { request, stage: 'sound', share: 0, since: begin }, made: null, error: null })
  const unlisten = el.onLyricClipProgress(({ stage, share }) => {
    if (state.making) put({ making: { ...state.making, stage, share, since: stage !== state.making.stage ? Date.now() : state.making.since } })
  })
  try {
    const { desktop: { lyrics }, reduceEffects } = useStore.getState(), viz = useVizStore.getState()
    const [sound, cover, colors, palette] = await Promise.all([
      soundOf(song, stop.signal), coverOf(song.imageUrl), song.imageUrl ? albumColorsFor(song.imageUrl).catch(() => null) : null,
      song.imageUrl && options.scene ? paletteOf(song.imageUrl).catch(() => null) : null,
    ])
    stop.signal.throwIfAborted()
    const { from, to } = clipSpan(lines, first, last, sound.duration)
    if (to - from > CLIP_MOST + 1) throw new Error(`A clip can be ${CLIP_MOST} seconds at most`)
    const lead = Math.min(from, RUN_UP), heard = cut(sound, from - lead, to)
    const job: ClipJob = {
      title: song.title, artist: song.artist, cover, info: options.info,
      scene: options.scene ? {
        mode: viz.activeMode === 'none' ? 'aurora' : viz.activeMode, quality: viz.vizQuality, usePalette: viz.vizUseArtwork, palette,
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      } : null,
      lines: clipLines(lines, first, last), colors, face: lyricFontFor(lyrics.fonts, 'fisheye'), lens: lyrics.lens, effects: lyrics.effects,
      from, to, lead, sound: { rate: RATE, left: heard.getChannelData(0), right: heard.getChannelData(1) },
      ...CLIP_SIZE, fps: effectsReduced(reduceEffects) ? 30 : 60,
    }
    const wav = new Uint8Array(await wavOf(cut(sound, from, to)).arrayBuffer())
    stop.signal.throwIfAborted()
    const made = await el.makeLyricClip({ job, wav })
    if (made.error) throw new Error(made.error)
    if (!made.path) { put({ making: null }); return null }
    const clip: MadeClip = { request, path: made.path, url: toFileUrl(made.path), seconds: made.seconds ?? to - from, bytes: made.bytes ?? 0 }
    put({ making: null, made: clip })
    if (!watching) showAppToast(`Your clip of "${song.title}" is ready.`, { tone: 'info', action: { label: 'Open', onClick: () => { void openMadeClip() } } })
    return clip
  } catch (e) {
    if (stop.signal.aborted) { put({ making: null }); return null }
    const text = e instanceof Error && e.message ? e.message : 'The clip could not be made'
    put({ making: null, error: text })
    if (!watching) showAppToast(`The clip of "${song.title}" failed: ${text}`)
    throw new Error(text)
  } finally {
    unlisten()
    if (stopping === stop) stopping = null
  }
}

export function cancelLyricClip(): void {
  stopping?.abort()
  void bridge()?.cancelLyricClip()
}

/** Asks where to, and copies the clip there. Where it went, or null when that was canceled. */
export async function saveLyricClip(clip: MadeClip): Promise<string | null> {
  const saved = await bridge()?.saveLyricClip({ path: clip.path, name: `${clip.request.song.title} lyric clip` })
  if (saved?.error) throw new Error(saved.error)
  return saved?.path ?? null
}

/** Out of the window as a file, from a dragstart. */
export const dragLyricClip = (clip: MadeClip): void => bridge()?.dragLyricClip(clip.path)

/** The dialog on the song playing, or why it can't be. For quick open. */
export async function openClipOfPlaying(): Promise<void> {
  const [{ lyricLineNow }, { openLyricLineDialog }] = await Promise.all([import('./desktopBridge'), import('./lyricLineMenu')])
  const now = lyricLineNow()
  if (now && canClip(now)) openLyricLineDialog('clip', now)
  else showAppToast('Play a song with synced lyrics first, then make a clip of it', { tone: 'info' })
}

/** The dialog again, on the clip that's made or being made. */
export async function openMadeClip(): Promise<boolean> {
  const request = state.making?.request ?? state.made?.request
  if (!request) return false
  const { openLyricLineDialog } = await import('./lyricLineMenu')
  openLyricLineDialog('clip', { x: 0, y: 0, ...request.song })
  return true
}
