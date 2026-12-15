// The footage reel WRLD shows while the song has no video of its own: a random stretch of one of the clips
// administrators picked (lib/wrldFootageApi), muted, then a cross-fade to a stretch of another. Two <video> elements
// take turns: the next stretch loads and seeks in the hidden one while the shown one plays.
//
// The reel lives at module level, not in a component. WRLD remounts on every visit and on every fullscreen toggle
// (see WrldMusicVideo), and starting over each time would mean a few seconds of loading and seeking with no picture.
import { buildStreamUrl } from './juicewrldApi'
import type { WrldFootageClip } from './wrldFootageApi'

/** How long one stretch plays, in seconds: picked at random between these. */
const STRETCH_MIN = 14
const STRETCH_MAX = 24
/** The next stretch starts loading this many seconds before the shown one runs out. */
const LOAD_AHEAD = 6
const LOAD_TIMEOUT_MS = 15_000
const CROSSFADE_MS = 1200
/** A reel nobody attaches again is let go after this. */
const RELEASE_MS = 2 * 60 * 1000

interface Slot {
  el: HTMLVideoElement
  clip: WrldFootageClip | null
  /** Where in the file the stretch ends. */
  stop: number
  /** Bumped whenever the slot takes a new stretch, so a late cleanup leaves the new one alone. */
  turn: number
}

function newVideo(): HTMLVideoElement {
  const el = document.createElement('video')
  el.className = 'absolute inset-0 w-full h-full object-cover'
  el.muted = true
  el.defaultMuted = true
  el.playsInline = true
  el.preload = 'auto'
  el.disablePictureInPicture = true
  el.setAttribute('disableremoteplayback', '')
  el.style.opacity = '0'
  return el
}

function emptyVideo(el: HTMLVideoElement): void {
  el.pause()
  el.removeAttribute('src')
  el.load()
}

const abortError = (): DOMException => new DOMException('Aborted', 'AbortError')

/** Loads a random stretch of `clip` into `el`, inside the clip's range. Resolves with where the stretch ends, once the
 *  frame it starts on is ready to show. */
function loadStretch(el: HTMLVideoElement, clip: WrldFootageClip, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    let stop = 0
    let seeking = false
    const finish = (fn: () => void): void => {
      window.clearTimeout(timer)
      el.removeEventListener('loadedmetadata', onMeta)
      el.removeEventListener('seeked', onSeeked)
      el.removeEventListener('error', onError)
      signal.removeEventListener('abort', onAbort)
      fn()
    }
    const onMeta = (): void => {
      const length = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : clip.end ?? 0
      const from = Math.max(0, clip.start ?? 0)
      const to = Math.min(clip.end ?? length, length)
      if (!(to - from > 1)) { finish(() => reject(new Error(`nothing to show in ${clip.path}`))); return }
      const span = Math.min(to - from, STRETCH_MIN + Math.random() * (STRETCH_MAX - STRETCH_MIN))
      const at = from + Math.random() * (to - from - span)
      stop = at + span
      seeking = true
      el.currentTime = at
    }
    const onSeeked = (): void => { if (seeking) finish(() => resolve(stop)) }
    const onError = (): void => finish(() => reject(el.error ?? new Error(`could not load ${clip.path}`)))
    const onAbort = (): void => finish(() => reject(abortError()))
    const timer = window.setTimeout(() => finish(() => reject(new Error(`timed out loading ${clip.path}`))), LOAD_TIMEOUT_MS)
    el.addEventListener('loadedmetadata', onMeta)
    el.addEventListener('seeked', onSeeked)
    el.addEventListener('error', onError)
    signal.addEventListener('abort', onAbort)
    el.src = buildStreamUrl(clip.path)
    el.load()
  })
}

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

class FootageReel {
  private slots: [Slot, Slot] | null = null
  /** The slot on screen, or -1 before the first stretch is up. */
  private front = -1
  /** The other slot holds the next stretch, ready to cut to. */
  private nextReady = false
  /** The shown stretch ran out before the next was ready: cut as soon as it is. */
  private overdue = false
  private loading: AbortController | null = null
  private clips: WrldFootageClip[] = []
  /** Clip ids still to come before any repeats. */
  private bag: number[] = []
  /** Clips that failed to load, skipped until every clip has. */
  private failed = new Set<number>()
  private failuresInRow = 0
  private retryTimer = 0
  private releaseTimer = 0
  private host: HTMLElement | null = null
  private playing = false
  private onShown: ((shown: boolean) => void) | null = null
  shown = false

  private ensureSlots(): [Slot, Slot] {
    if (!this.slots) {
      this.slots = [0, 1].map((i) => {
        const slot: Slot = { el: newVideo(), clip: null, stop: 0, turn: 0 }
        slot.el.addEventListener('timeupdate', () => this.tick(i))
        slot.el.addEventListener('ended', () => { if (this.front === i) this.runOut() })
        return slot
      }) as [Slot, Slot]
    }
    return this.slots
  }

  attach(host: HTMLElement, onShown: (shown: boolean) => void): void {
    window.clearTimeout(this.releaseTimer)
    const slots = this.ensureSlots()
    this.host = host
    this.onShown = onShown
    for (const s of slots) host.appendChild(s.el)
    if (this.front < 0 || !this.nextReady) this.loadNext()
    this.applyPlaying()
  }

  detach(host: HTMLElement): void {
    if (this.host !== host) return
    this.host = null
    this.onShown = null
    this.loading?.abort()
    this.loading = null
    window.clearTimeout(this.retryTimer)
    for (const s of this.slots ?? []) s.el.pause()
    window.clearTimeout(this.releaseTimer)
    this.releaseTimer = window.setTimeout(() => this.release(), RELEASE_MS)
  }

  setClips(clips: WrldFootageClip[]): void {
    const ids = new Set(clips.map((c) => c.id))
    this.clips = clips
    this.bag = this.bag.filter((id) => ids.has(id))
    this.failed = new Set([...this.failed].filter((id) => ids.has(id)))
    // A clip taken out (or narrowed) while it's on screen plays out its stretch; the next pick follows the new list.
    if (this.host && this.front < 0 && !this.loading) this.loadNext()
  }

  setPlaying(playing: boolean): void {
    this.playing = playing
    this.applyPlaying()
  }

  private applyPlaying(): void {
    const slot = this.front >= 0 ? this.slots?.[this.front] : null
    if (!slot) return
    if (this.playing && this.host) slot.el.play().catch(() => {})
    else slot.el.pause()
  }

  private pickClip(avoid: number | null): WrldFootageClip | null {
    let usable = this.clips.filter((c) => !this.failed.has(c.id))
    if (!usable.length && this.clips.length) {
      // Every clip failed: the network may be back, so try them all again.
      this.failed.clear()
      usable = this.clips
    }
    if (!usable.length) return null
    let ids = this.bag.filter((id) => usable.some((c) => c.id === id))
    if (!ids.length) {
      ids = usable.map((c) => c.id)
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[ids[i], ids[j]] = [ids[j], ids[i]]
      }
      // A fresh shuffle doesn't open on the clip that's showing.
      if (ids.length > 1 && ids[ids.length - 1] === avoid) ids.unshift(ids.pop()!)
    }
    // The next clip comes from another video when it can: one video cut into several clips shouldn't run twice in a row.
    const pathOf = (id: number): string | undefined => usable.find((c) => c.id === id)?.path
    const avoidPath = avoid === null ? undefined : this.clips.find((c) => c.id === avoid)?.path
    if (avoidPath !== undefined && pathOf(ids[ids.length - 1]) === avoidPath) {
      for (let i = ids.length - 2; i >= 0; i--) {
        if (pathOf(ids[i]) !== avoidPath) { [ids[i], ids[ids.length - 1]] = [ids[ids.length - 1], ids[i]]; break }
      }
    }
    const id = ids.pop()!
    this.bag = ids
    return usable.find((c) => c.id === id) ?? null
  }

  private loadNext(): void {
    if (this.loading || !this.host) return
    const slots = this.ensureSlots()
    const showing = this.front >= 0 ? slots[this.front] : null
    const clip = this.pickClip(showing?.clip?.id ?? null)
    if (!clip) return
    const index = this.front < 0 ? 0 : 1 - this.front
    const slot = slots[index]
    slot.turn++
    const turn = slot.turn
    const ac = new AbortController()
    this.loading = ac
    this.nextReady = false
    loadStretch(slot.el, clip, ac.signal).then((stop) => {
      if (ac.signal.aborted || slot.turn !== turn) return
      this.loading = null
      this.failuresInRow = 0
      slot.clip = clip
      slot.stop = stop
      this.nextReady = true
      if (this.front < 0 || this.overdue) this.cut()
    }, (err) => {
      if (ac.signal.aborted || (err as Error)?.name === 'AbortError') return
      console.warn('[wrldFootage]', err)
      this.loading = null
      this.failed.add(clip.id)
      this.failuresInRow++
      // Wait longer each time, so a dead connection doesn't keep firing requests.
      window.clearTimeout(this.retryTimer)
      this.retryTimer = window.setTimeout(() => this.loadNext(), Math.min(30_000, 500 * 2 ** this.failuresInRow))
    })
  }

  private tick(index: number): void {
    if (index !== this.front || !this.slots) return
    const slot = this.slots[index]
    const t = slot.el.currentTime
    if (!this.nextReady && t >= slot.stop - LOAD_AHEAD) this.loadNext()
    if (t >= slot.stop) this.runOut()
  }

  private runOut(): void {
    if (this.nextReady) this.cut()
    else {
      // Keeps playing past its stretch (or holds its last frame) until the next is ready.
      this.overdue = true
      this.loadNext()
    }
  }

  /** Cross-fades to the stretch waiting in the hidden slot. */
  private cut(): void {
    const slots = this.slots
    if (!slots || !this.nextReady) return
    const nextIndex = this.front < 0 ? 0 : 1 - this.front
    const next = slots[nextIndex]
    const prev = this.front >= 0 ? slots[this.front] : null
    const fade = reducedMotion() || !prev ? 0 : CROSSFADE_MS
    this.front = nextIndex
    this.nextReady = false
    this.overdue = false
    next.el.style.transition = fade ? `opacity ${fade}ms cubic-bezier(0.4,0,0.2,1)` : ''
    next.el.style.zIndex = '1'
    next.el.style.opacity = '1'
    this.applyPlaying()
    if (prev) {
      prev.el.style.zIndex = '0'
      const turn = prev.turn
      window.setTimeout(() => {
        if (prev.turn !== turn) return
        prev.el.style.opacity = '0'
        // Stops the old file downloading while it waits for its next stretch.
        emptyVideo(prev.el)
      }, fade)
    }
    if (!this.shown) {
      this.shown = true
      this.onShown?.(true)
    }
  }

  private release(): void {
    this.loading?.abort()
    this.loading = null
    window.clearTimeout(this.retryTimer)
    for (const s of this.slots ?? []) { emptyVideo(s.el); s.el.remove() }
    this.slots = null
    this.front = -1
    this.nextReady = false
    this.overdue = false
    this.shown = false
  }
}

let reel: FootageReel | null = null
const theReel = (): FootageReel => (reel ??= new FootageReel())

/** Puts the reel in `host` and starts it, or picks it up where it was. `onShown` hears when its first frame is up.
 *  Returns the detach, which pauses it and keeps it a while in case it's attached again. */
export function attachFootage(host: HTMLElement, onShown: (shown: boolean) => void): () => void {
  theReel().attach(host, onShown)
  return () => reel?.detach(host)
}

export function setFootageClips(clips: WrldFootageClip[]): void { theReel().setClips(clips) }

export function setFootagePlaying(playing: boolean): void { theReel().setPlaying(playing) }

/** A frame is up already: an attach shows it at once. */
export function footageShown(): boolean { return !!reel?.shown }
