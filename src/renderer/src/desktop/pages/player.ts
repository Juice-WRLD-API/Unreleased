// The desktop player: the queue as a row of glass cards curving away to both sides of the song playing - played
// songs to the left, what's next to the right - with a glass control bar beneath. Clicking a card plays it, the queue
// kept, and the song playing's opens its lyrics; scrolling turns the cards and, after a quiet moment, they turn back to the song playing; hovering lifts a card.
// The lyrics open beside the playing card, in the iJWA style picked; search lays the catalog's songs and eras over the
// cards, an era opening into its own page. Every press goes to the app, which does it as its own buttons do.
import './base.css'
import '../cards/cards.css'
import './player.css'
import { CardStack, cardMetrics, lyricsLayout, metricsStyle, placements, type Card, type CardMetrics } from '../cards/ring'
import { Aura } from '../cards/aura'
import { noteSpotOnRow } from '../lyrics/noteSpot'
import { LyricStage, type StageSong } from '../lyrics/stage'
import { lyricFontFor } from '../lyrics/looks'
import { clockTime } from '../lyrics/scene'
import { DEFAULT_LIGHT, hsbToRgb, type HSB } from '../light/engine'
import { IN_WRLD, Live, page, seeThrough, dragToMove, menuOnRightClick, frosted, justDragged, escapeText, clockText, type DesktopTrack, type LyricNoteSpot } from './page'
import { icons } from './icons'

const live = new Live()

document.body.innerHTML = `<div id="player" data-clear>
  <div id="carousel" data-clear><div id="aura" class="dk-aura"></div><div id="stage" class="dk-stage" data-clear></div>
    <div id="empty" class="gone">Play a song, and your queue shows up here</div></div>
  <div id="lyrics" class="gone" data-clear><div class="lyric-host"></div><button id="lyric-note" class="away" aria-label="Read the note on this line"></button><div class="quiet gone"><div class="quiet-icon"></div><div class="quiet-text"></div></div></div>
  <div id="search-grid" class="gone"><div class="glass"></div><div class="scroll"><div class="content"></div></div><div class="note"></div></div>
  <div id="tools" data-clear>
    <div id="notice-slot" data-clear></div>
    <div class="dock"><div class="bar-glass dock-glass"></div>
      <button class="tool gone" data-tool="lyricsCard" aria-label="Hide the card"></button><span class="dock-rule"></span>
      <button class="tool away" data-tool="videos" data-menu-button aria-label="Videos" title="Videos: the song's music video, visualizer or lyric video"></button>
      <button class="tool" data-tool="fm" aria-label="999 FM"></button>
      <button class="tool away" data-tool="versions" data-menu-button aria-label="Other versions" title="Other versions"></button>
      <button class="tool" data-tool="more" data-menu-button aria-label="More options" title="More options"></button>
      <span class="dock-rule"></span>
      <div id="searchbar" class="tool"><span class="mag"></span><input type="text" placeholder="Search songs and eras" spellcheck="false" aria-label="Search"><span class="spin"></span><button class="clear" aria-label="Clear"></button></div>
      <button class="tool" data-tool="mini" aria-label="Make the player small" title="Make the player small"></button>
    </div>
  </div>
  <div id="bar"></div>
  <div id="mini" class="gone"></div>
  <div id="menu" class="hidden"></div>
</div>`

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T => root.querySelector(selector) as T

// ---- measurements ----

interface PlayerMetrics extends CardMetrics { barWidth: number; toolsTop: number; barTop: number; edge: number }

function metricsNow(): PlayerMetrics {
  const p = live.settings?.player
  const s = (0.8 + 0.45 * (p?.size ?? 0.45)) * live.fit
  const m = cardMetrics(s, p?.glassBrightness ?? 0.6) as PlayerMetrics
  m.barWidth = 690 * s
  m.edge = 40 * s
  m.toolsTop = m.edge + m.carouselHeight + 10 * s
  m.barTop = m.toolsTop + 42 * s + 8 * s
  return m
}

let m = metricsNow()
function applyMetrics(): void {
  m = metricsNow()
  const root = document.documentElement.style
  for (const [name, value] of Object.entries(metricsStyle(m))) root.setProperty(name, value)
  const px = (v: number): string => `${v}px`
  root.setProperty('--player-width', px(Math.round(900 * m.s)))
  root.setProperty('--player-height', px(Math.round(m.barTop + 64 * m.s + m.edge)))
  root.setProperty('--carousel-height', px(m.carouselHeight))
  root.setProperty('--bar-width', px(m.barWidth))
  root.setProperty('--tools-top', px(m.toolsTop))
  root.setProperty('--bar-top', px(m.barTop))
  const lyricsPlace = lyricsLayout(m)
  root.setProperty('--lyrics-x', px(lyricsPlace.wordsX))
  root.setProperty('--lyrics-width', px(lyricsPlace.width))
  root.setProperty('--card-x', px(lyricsPlace.cardX))
}

// ---- small helpers ----

const button = (name: string, size: number, { quiet = false, label = '' } = {}): string =>
  `<button class="bar-button${quiet ? ' quiet' : ''}" data-action="${name}" data-size="${size}" aria-label="${escapeText(label || name)}"><span class="disc"></span><span class="glyph"></span></button>`
/** Sizes as data, then set through the page's own styles: the CSP lets no style attribute through. */
function sizeButtons(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-size]')) el.style.setProperty('--size', el.dataset.size ?? '16')
}

/** A title too long to fit runs along on its own, twice over with a gap, while the song plays. */
function marquee(box: HTMLElement): void {
  const span = box.firstElementChild as HTMLElement | null
  if (!span) return
  box.querySelectorAll('.copy').forEach((c) => c.remove())
  box.classList.remove('overflowing')
  if (span.scrollWidth - box.clientWidth <= 1) return
  const copy = span.cloneNode(true) as HTMLElement
  copy.classList.add('copy')
  box.appendChild(copy)
  box.classList.add('overflowing')
  box.style.setProperty('--travel', `${span.scrollWidth + 40}px`)
  box.style.setProperty('--duration', `${(span.scrollWidth + 40) / 30}s`)
}

function coverImage(url: string | null | undefined, empty = icons.note): HTMLElement {
  if (!url) return Object.assign(document.createElement('span'), { className: 'no-art', innerHTML: empty })
  const img = document.createElement('img')
  img.src = url
  img.draggable = false
  img.decoding = 'async'
  img.onerror = () => { img.replaceWith(Object.assign(document.createElement('span'), { className: 'no-art', innerHTML: empty })) }
  return img
}

/** The light's two colors: the cover's, or the user's own. */
function lightColors(): [HSB, HSB] {
  const light = { ...DEFAULT_LIGHT, ...(live.settings?.light ?? {}) }
  const album = light.useArtworkColors ? live.state.colors : null
  const first = album?.primary ?? light.primary
  const second = light.twoColors ? (album?.secondary ?? light.secondary) : first
  return [first, second]
}

/** The heart's color: the song's own, bright enough to read on the glass; white while it isn't known. */
function likeTint(): string {
  const c = live.state.colors?.primary
  if (!c) return '#fff'
  const rgb = hsbToRgb({ hue: c.hue, saturation: Math.min(c.saturation, 0.85), brightness: Math.max(c.brightness, 0.92) })
  return `rgb(${rgb.map((v) => Math.round(v * 255)).join(', ')})`
}

let noticeTimer = 0
/** A word over the bar for a while. */
function notice(title: string, detail: string): void {
  const slot = $('#notice-slot')
  slot.innerHTML = `<div class="notice"><div class="note">${icons.list}</div><div class="text"><b>${escapeText(title)}</b><span>${escapeText(detail)}</span></div></div>`
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => {
    slot.firstElementChild?.classList.add('leaving')
    window.setTimeout(() => { if (slot.querySelector('.leaving')) slot.innerHTML = '' }, 350)
  }, 3400)
}

// ---- the bar ----

class Bar {
  host: HTMLElement
  title: HTMLElement
  subtitle: HTMLElement
  cover: HTMLElement
  timeAt: HTMLElement
  timeLeft: HTMLElement
  progress: HTMLElement
  fill: HTMLElement
  slider: HTMLInputElement
  heart: HTMLElement
  strip: HTMLElement
  hovered = false
  scrub: number | null = null
  volumeOpen = false
  volumeTouched = false
  pendingVolume = 0
  ticker = 0
  shownTitle = ''
  shownCover: string | null | undefined = undefined
  wasLiked = false
  waveRest: HTMLCanvasElement
  wavePlayed: HTMLCanvasElement
  /** What the waveform was last drawn from: its key, whether it had bars, and the line's size. */
  waveDrawn = ''

  constructor(host: HTMLElement) {
    this.host = host
    host.innerHTML = `
      <div class="bar-glass"></div>
      <div class="bar-left">${button('shuffle', 13, { quiet: true, label: 'Shuffle' })}${button('previous', 16)}${button('toggle', 22)}${button('next', 16)}${button('repeat', 13, { quiet: true })}</div>
      <div class="strip">
        <button class="cover-button" data-action="open" aria-label="Open Unreleased"><span class="cover-art"></span><span class="cover-arrow">${icons.arrowOut}</span></button>
        <div class="lcd">
          <div class="lcd-row"><div class="marquee title"><span></span></div>
            <div class="lcd-actions"><button class="heart" data-action="like" aria-label="Like">${icons.heart}${icons.heartFill}</button><button class="more" data-action="more" data-menu-button aria-label="More options" title="More options">${icons.ellipsis}</button></div></div>
          <div class="lcd-row"><span class="time-at"></span><div class="marquee subtitle"><span></span></div><span class="time-left"></span></div>
          <div class="progress"><div class="rail"></div><div class="fill"></div><canvas class="wave rest"></canvas><canvas class="wave played"></canvas></div>
        </div>
      </div>
      <div class="bar-right">${button('equalizer', 15, { label: 'Equalizer' })}${button('lyrics', 15, { label: 'Lyrics' })}${button('clear', 14, { label: 'Clear the desk' })}<div class="volume"><input type="range" min="0" max="1" step="0.01" value="0.5" aria-label="Volume">${button('volume', 15, { label: 'Volume' })}</div></div>`
    sizeButtons(host)
    const glyph = (action: string): HTMLElement => $(`[data-action="${action}"] .glyph`, host)
    glyph('shuffle').innerHTML = icons.shuffle
    glyph('previous').innerHTML = icons.backward
    glyph('next').innerHTML = icons.forward
    glyph('equalizer').innerHTML = icons.equalizer
    glyph('lyrics').innerHTML = icons.lyrics
    glyph('clear').innerHTML = icons.moon
    glyph('volume').innerHTML = icons.speaker2
    this.title = $('.marquee.title', host)
    this.subtitle = $('.marquee.subtitle', host)
    this.cover = $('.cover-art', host)
    this.timeAt = $('.time-at', host)
    this.timeLeft = $('.time-left', host)
    this.progress = $('.progress', host)
    this.fill = $('.fill', host)
    this.slider = $('.volume input', host)
    this.heart = $('.heart', host)
    this.waveRest = $('.wave.rest', host)
    this.wavePlayed = $('.wave.played', host)
    new ResizeObserver(() => this.drawWave()).observe(this.progress)
    frosted($('.bar-glass', host), live, () => live.settings?.player.frost ?? 0.35)

    host.addEventListener('click', (event) => {
      const target = (event.target as Element).closest<HTMLElement>('[data-action]')
      if (!target || justDragged()) return
      const action = target.dataset.action
      if (action === 'lyrics') { page.command('set', { player: { lyricsOpen: !live.settings?.player.lyricsOpen } }); return }
      if (action === 'volume') { this.toggleVolume(); return }
      if (action === 'clear') { page.command('clear'); return }
      if (action === 'open') { if (!live.inTab) page.command('open-app'); return }
      if (action === 'more') { if (songMenuOpen()) closeMenu(); else if (!appSongMenu(target)) void openSongMenu(); return }
      // Where the button is, for the WRLD tab to open the equalizer beside it; on the desktop it gets its own window.
      if (action === 'equalizer') {
        const r = target.getBoundingClientRect()
        page.command('equalizer', { x: r.left, y: r.top, width: r.width, height: r.height })
        return
      }
      page.command(action ?? '')
    })
    this.slider.addEventListener('input', () => {
      this.volumeTouched = true
      this.paintVolume(Number(this.slider.value))
      window.clearTimeout(this.pendingVolume)
      // Held only while it's being moved: once the change is sent and has come back, the slider follows the
      // app's volume again, so a change from the player bar or a hotkey shows here too.
      this.pendingVolume = window.setTimeout(() => {
        page.command('volume', Number(this.slider.value))
        this.pendingVolume = window.setTimeout(() => { this.volumeTouched = false }, 400)
      }, 80)
    })
    const strip = this.strip = $('.strip', host)
    strip.addEventListener('pointerenter', () => { this.hovered = true; this.paintTime(); this.showTimes(true) })
    strip.addEventListener('pointerleave', () => { this.hovered = false; if (this.scrub == null) this.showTimes(false) })
    this.progress.addEventListener('pointerdown', (event) => {
      if (!((live.state.track?.duration ?? 0) > 0)) return
      event.stopPropagation()
      this.progress.setPointerCapture(event.pointerId)
      this.dragTo(event)
    })
    this.progress.addEventListener('pointermove', (event) => { if (this.scrub != null) this.dragTo(event) })
    this.progress.addEventListener('pointerup', () => {
      if (this.scrub == null) return
      const fraction = this.scrub
      this.scrub = null
      page.command('seek', fraction)
      if (!this.hovered) this.showTimes(false)
      this.paintTime()
    })
    // A drag the window lost (a cancelled pointer) leaves the song where it was; without this the line stayed
    // stuck on the scrub.
    this.progress.addEventListener('lostpointercapture', () => {
      if (this.scrub == null) return
      this.scrub = null
      if (!this.hovered) this.showTimes(false)
      this.restartLine()
      this.paintTime()
    })
    window.setInterval(() => { if (this.hovered || this.scrub != null) this.paintTime() }, 1000)
  }

  /** The display hovered or scrubbed: the times at the line's ends, the line thicker. */
  showTimes(on: boolean): void {
    this.strip.classList.toggle('hot', on)
    this.progress.classList.toggle('thick', on)
  }

  dragTo(event: PointerEvent): void {
    const r = this.progress.getBoundingClientRect()
    this.scrub = Math.min(Math.max((event.clientX - r.left) / Math.max(r.width, 1), 0), 1)
    this.placeLine()
    this.paintTime()
  }

  update(): void {
    const state = live.state
    const t = state.track
    $('[data-action="toggle"] .glyph', this.host).innerHTML = state.playing ? icons.pause : icons.play
    $('[data-action="repeat"] .glyph', this.host).innerHTML = state.repeat === 'one' ? icons.repeatOne : icons.repeat
    $('[data-action="repeat"]', this.host).classList.toggle('active', !!state.repeat && state.repeat !== 'none')
    const shuffle = $('[data-action="shuffle"]', this.host)
    shuffle.classList.toggle('active', !!state.shuffle)
    shuffle.title = state.shuffle ? 'Shuffle on' : 'Shuffle'
    $('[data-action="equalizer"]', this.host).classList.toggle('active', !!state.eq)
    const clear = $('[data-action="clear"]', this.host)
    clear.classList.toggle('active', live.isClear)
    clear.title = live.isClear ? 'Bring everything back' : 'Clear the desk'
    $('[data-action="lyrics"]', this.host).classList.toggle('active', !!live.settings?.player.lyricsOpen)
    const title = t?.title || 'Not Playing'
    const subtitle = !t ? 'Play something in Unreleased' : t.album && t.album !== t.artist ? `${t.artist} — ${t.album}` : t.artist
    if (`${title}\n${subtitle}` !== this.shownTitle) {
      this.shownTitle = `${title}\n${subtitle}`
      ;(this.title.firstElementChild as HTMLElement).textContent = title
      ;(this.subtitle.firstElementChild as HTMLElement).textContent = subtitle
      requestAnimationFrame(() => { marquee(this.title); marquee(this.subtitle) })
    }
    this.title.classList.toggle('running', !!state.playing)
    this.subtitle.classList.toggle('running', !!state.playing)
    if (t?.cover !== this.shownCover) {
      this.shownCover = t?.cover
      this.cover.replaceChildren(coverImage(t?.cover))
    }
    this.host.style.setProperty('--like', likeTint())
    // The heart: there where the song can be liked, beating once as it fills.
    this.heart.classList.toggle('shown', !!state.canLike)
    this.heart.classList.toggle('liked', !!state.liked)
    this.heart.title = state.liked ? 'Liked' : 'Like'
    if (state.liked && !this.wasLiked) { this.heart.classList.remove('beat'); void this.heart.offsetWidth; this.heart.classList.add('beat') }
    this.wasLiked = !!state.liked
    // The song's menu: there while something plays.
    $('[data-action="more"]', this.host).classList.toggle('gone', !t)
    if (!this.volumeTouched && typeof state.volume === 'number') { this.slider.value = String(state.volume); this.paintVolume(state.volume) }
    // The waveform takes the line's place: its taller box as soon as the song has one, the bars once they're in.
    this.host.classList.toggle('has-wave', !!state.waveform)
    this.drawWave()
    this.restartLine()
  }

  /** The song's bars, as the app's waveform seek bar draws them: the played part a brighter copy, clipped. */
  drawWave(): void {
    const wf = live.state.waveform
    const bars = wf?.bars
    const width = this.progress.clientWidth
    const height = this.progress.clientHeight
    const key = `${wf?.key ?? ''}|${!!bars}|${width}x${height}`
    if (key === this.waveDrawn) return
    this.waveDrawn = key
    this.progress.classList.toggle('drawn', !!bars?.length && width > 0)
    if (!bars?.length || !width || !height) return
    const dpr = Math.max(1, Math.min(3, devicePixelRatio || 1))
    const w = Math.max(1, Math.round(width * dpr))
    const h = Math.max(1, Math.round(height * dpr))
    const s = live.fit * (0.8 + 0.45 * (live.settings?.player.size ?? 0.45))
    const barW = Math.max(1, 2 * s * dpr)
    const step = barW + Math.max(1, s * dpr)
    const count = Math.max(1, Math.floor((w + step - barW) / step))
    const minH = Math.max(1, 2 * s * dpr)
    for (const canvas of [this.waveRest, this.wavePlayed]) {
      canvas.width = w
      canvas.height = h
      const g = canvas.getContext('2d')
      if (!g) continue
      g.clearRect(0, 0, w, h)
      g.fillStyle = '#fff'
      for (let i = 0; i < count; i++) {
        // Each drawn bar is the loudest of the server bars it covers.
        const lo = Math.floor((i / count) * bars.length)
        const hi = Math.max(lo + 1, Math.floor(((i + 1) / count) * bars.length))
        let v = 0
        for (let j = lo; j < hi && j < bars.length; j++) if (bars[j] > v) v = bars[j]
        const bh = Math.max(minH, (v / 255) * h)
        g.beginPath()
        if (g.roundRect) g.roundRect(i * step, (h - bh) / 2, barW, bh, barW / 2)
        else g.rect(i * step, (h - bh) / 2, barW, bh)
        g.fill()
      }
    }
    this.placeLine()
  }

  toggleVolume(): void {
    this.volumeOpen = !this.volumeOpen
    $('.volume', this.host).classList.toggle('open', this.volumeOpen)
    $('[data-action="volume"]', this.host).classList.toggle('active', this.volumeOpen)
    if (this.volumeOpen) {
      this.volumeTouched = false
      const v = live.state.volume ?? 0.8
      this.slider.value = String(v)
      this.paintVolume(v)
    }
  }

  paintVolume(value: number): void {
    $('[data-action="volume"] .glyph', this.host).innerHTML = value < 0.01 ? icons.speaker0 : value < 0.5 ? icons.speaker1 : icons.speaker2
    this.slider.style.setProperty('--fill', `${value * 100}%`)
  }

  fraction(): number {
    const duration = live.state.track?.duration || 0
    if (this.scrub != null) return this.scrub
    const clock = live.state.clock
    return duration > 0 && clock ? Math.min(Math.max(clockTime(clock) / duration, 0), 1) : 0
  }

  placeLine(): number {
    const f = this.fraction()
    this.fill.style.transform = `scaleX(${Math.max(f, 0.0001)})`
    this.wavePlayed.style.clipPath = `inset(0 ${((1 - f) * 100).toFixed(3)}% 0 0)`
    return f
  }

  /** The line only moves when it would move by a whole pixel (every 0.25 to 1 s), and stops while paused. */
  restartLine(): void {
    window.clearTimeout(this.ticker)
    if (this.scrub != null) return
    const fraction = this.placeLine()
    const duration = live.state.track?.duration || 0
    if (!live.state.clock?.running || !(duration > 0) || fraction >= 1 || live.unseen) return
    const pixels = Math.max(this.progress.clientWidth * devicePixelRatio, 1)
    const interval = Math.min(Math.max(duration / pixels, 0.25), 1) * 1000
    const tick = (): void => { if (this.placeLine() < 1) this.ticker = window.setTimeout(tick, interval) }
    this.ticker = window.setTimeout(tick, interval)
  }

  paintTime(): void {
    const duration = live.state.track?.duration || 0
    if (!(duration > 0)) { this.timeAt.textContent = ''; this.timeLeft.textContent = '--:--'; return }
    const clock = live.state.clock
    const at = Math.min(Math.max(this.scrub != null ? this.scrub * duration : clock ? clockTime(clock) : 0, 0), duration)
    this.timeAt.textContent = clockText(at)
    this.timeLeft.textContent = '-' + clockText(duration - at)
    this.strip.classList.toggle('scrubbing', this.scrub != null)
  }
}

/** The player made small: the song's cover, its name and artist, back, play and forward, on one capsule of glass;
 *  the arrows at its end bring the whole player back. */
class MiniBar {
  host: HTMLElement
  shown = ''

  constructor(host: HTMLElement) {
    this.host = host
    host.innerHTML = `<div class="bar-glass"></div>
      <div class="mini-art"></div>
      <div class="mini-texts"><div class="marquee title"><span></span></div><div class="marquee subtitle"><span></span></div></div>
      <div class="mini-buttons">${button('previous', 13)}${button('toggle', 17)}${button('next', 13)}</div>
      ${button('expand', 12, { quiet: true, label: 'Make the player big again' })}`
    sizeButtons(host)
    $('[data-action="previous"] .glyph', host).innerHTML = icons.backward
    $('[data-action="next"] .glyph', host).innerHTML = icons.forward
    $('[data-action="expand"] .glyph', host).innerHTML = icons.expand
    frosted($('.bar-glass', host), live, () => live.settings?.player.frost ?? 0.35)
    host.addEventListener('click', (event) => {
      const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action
      if (!action || justDragged()) return
      if (action === 'expand') page.command('set', { player: { mini: false } })
      else page.command(action)
    })
  }

  update(): void {
    const t = live.state.track
    $('[data-action="toggle"] .glyph', this.host).innerHTML = live.state.playing ? icons.pause : icons.play
    const key = `${t?.title}|${t?.artist}|${t?.cover}`
    if (key !== this.shown) {
      this.shown = key
      $('.mini-art', this.host).replaceChildren(coverImage(t?.cover))
      const title = $('.marquee.title', this.host), subtitle = $('.marquee.subtitle', this.host)
      ;(title.firstElementChild as HTMLElement).textContent = t?.title || 'Not Playing'
      ;(subtitle.firstElementChild as HTMLElement).textContent = t?.artist || ''
      requestAnimationFrame(() => { marquee(title); marquee(subtitle) })
    }
    for (const el of this.host.querySelectorAll('.marquee')) el.classList.toggle('running', !!live.state.playing)
  }
}

// ---- search, and an era's page ----

interface SearchAnswer { songs: DesktopTrack[]; eras: { name: string; cover: string | null; count: number }[] }
interface EraAnswer { name: string; about: string; cover: string | null; songs: DesktopTrack[] }

class Search {
  bar: HTMLElement
  input: HTMLInputElement
  grid: HTMLElement
  content: HTMLElement
  note: HTMLElement
  isOpen = false
  query = ''
  turn = 0
  timer = 0
  answer: SearchAnswer | null = null
  era: EraAnswer | null = null

  constructor() {
    this.bar = $('#searchbar')
    this.input = $('input', this.bar)
    this.grid = $('#search-grid')
    this.content = $('.content', this.grid)
    this.note = $('.note', this.grid)
    $('.mag', this.bar).innerHTML = icons.search
    $('.clear', this.bar).innerHTML = icons.clear
    frosted($('.glass', this.grid), live, () => live.settings?.player.frost ?? 0.35)
    this.bar.addEventListener('click', (event) => {
      if ((event.target as Element).closest('.clear')) {
        if (this.input.value) { this.input.value = ''; this.typed(); this.input.focus() } else this.close()
        return
      }
      if (!this.isOpen) this.open()
    })
    this.input.addEventListener('input', () => this.typed())
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (this.era) this.showAnswer(); else this.close() }
      if (event.key === 'Enter') { const first = this.answer?.songs[0]; if (first) play(first, this.answer!.songs) }
    })
    this.content.addEventListener('click', (event) => this.clicked(event))
    this.content.addEventListener('contextmenu', (event) => {
      const row = (event.target as Element).closest<HTMLElement>('[data-song]')
      if (!row) return
      event.preventDefault()
      const song = this.songOf(row)
      if (song) openMenu(event.clientX, event.clientY, song, this.list(row))
    })
  }

  get showsGrid(): boolean { return this.isOpen && (this.query.length > 0 || !!this.era) }

  open(): void {
    this.isOpen = true
    this.bar.classList.add('open')
    $('#tools').classList.add('searching')
    page.keys(true)
    window.setTimeout(() => this.input.focus(), 60)
    render()
  }

  /** `keepMenu` when a press elsewhere closes it: the menu open by then is the one that press opened. */
  close(keepMenu = false): void {
    this.isOpen = false
    this.query = ''
    this.input.value = ''
    this.answer = null
    this.era = null
    this.turn++
    this.bar.classList.remove('open', 'busy')
    $('#tools').classList.remove('searching')
    page.keys(false)
    if (!keepMenu) closeMenu()
    render()
  }

  typed(): void {
    this.query = this.input.value.trim()
    this.era = null
    window.clearTimeout(this.timer)
    if (!this.query) { this.answer = null; this.paint(); render(); return }
    // Once the typing stops for a moment: a word typed asks once, not once a letter.
    this.timer = window.setTimeout(() => void this.ask(this.query), 350)
    render()
  }

  async ask(query: string): Promise<void> {
    const turn = ++this.turn
    this.bar.classList.add('busy')
    const answer = await page.request<SearchAnswer>('search', query)
    if (turn !== this.turn) return
    this.bar.classList.remove('busy')
    this.answer = answer ?? { songs: [], eras: [] }
    this.paint()
  }

  async openEra(name: string): Promise<void> {
    const turn = ++this.turn
    this.bar.classList.add('busy')
    const era = await page.request<EraAnswer>('era', name)
    if (turn !== this.turn) return
    this.bar.classList.remove('busy')
    if (!era) { notice('Couldn’t open that era', name); return }
    this.era = era
    this.paint()
    render()
  }

  showAnswer(): void {
    this.era = null
    this.paint()
    render()
  }

  row(song: DesktopTrack, index: number, playingId: string | undefined): string {
    return `<div class="result row${song.id === playingId ? ' playing' : ''}" data-song="${index}">
      <div class="art"><span class="cover-slot" data-cover="${escapeText(song.cover ?? '')}"></span><span class="play">${icons.playSmall}</span></div>
      <div class="words"><b>${escapeText(song.title)}</b><span>${escapeText(song.artist || song.album)}</span></div>
      <span class="time">${song.duration ? clockText(song.duration) : ''}</span></div>`
  }

  paint(): void {
    const playingId = live.state.track?.id
    this.content.replaceChildren()
    this.note.classList.remove('shown')
    if (this.era) {
      const era = this.era
      this.content.innerHTML = `<div class="era-head"><button class="back" data-back aria-label="Back">${icons.arrowOut}</button>
        <div class="era-art"><span class="cover-slot" data-cover="${escapeText(era.cover ?? '')}"></span></div>
        <div class="era-words"><b>${escapeText(era.name)}</b><span>${escapeText(era.about || `${era.songs.length} songs`)}</span>
          <div class="era-buttons"><button class="pill" data-era-play>${icons.playSmall}Play</button><button class="pill ghost" data-era-shuffle>Shuffle</button></div></div></div>
        <div class="songs one">${era.songs.map((s, i) => this.row(s, i, playingId)).join('')}</div>`
    } else if (this.answer) {
      const { songs, eras } = this.answer
      if (!songs.length && !eras.length) { this.note.textContent = `Nothing found for “${this.query}”`; this.note.classList.add('shown'); return }
      this.content.innerHTML = `${songs.length ? `<div class="section">Songs</div><div class="songs">${songs.slice(0, 16).map((s, i) => this.row(s, i, playingId)).join('')}</div>` : ''}
        ${eras.length ? `<div class="section">Eras</div><div class="tiles">${eras.map((e) => `<div class="result tile" data-era="${escapeText(e.name)}">
          <div class="art"><span class="cover-slot" data-cover="${escapeText(e.cover ?? '')}"></span></div><div class="words"><b>${escapeText(e.name)}</b><span>${e.count} ${e.count === 1 ? 'song' : 'songs'}</span></div></div>`).join('')}</div>` : ''}`
    } else if (this.query) {
      this.note.textContent = 'Searching…'
      this.note.classList.add('shown')
    }
    // Covers and the results' rise, set through the page's own styles (the CSP lets no style attribute through).
    this.content.querySelectorAll<HTMLElement>('.cover-slot').forEach((slot) => { const url = slot.dataset.cover; slot.replaceWith(coverImage(url || null)) })
    this.content.querySelectorAll<HTMLElement>('.result').forEach((el, i) => el.style.setProperty('--delay', `${Math.min(i, 20) * 0.025}s`))
  }

  list(row: HTMLElement): DesktopTrack[] {
    return row.closest('.songs.one') && this.era ? this.era.songs : this.answer?.songs ?? []
  }

  songOf(row: HTMLElement): DesktopTrack | undefined {
    return this.list(row)[Number(row.dataset.song)]
  }

  clicked(event: MouseEvent): void {
    const target = event.target as Element
    if (target.closest('[data-back]')) { this.showAnswer(); return }
    if (target.closest('[data-era-play]') && this.era) { page.command('play-era', { name: this.era.name, shuffle: false }); return }
    if (target.closest('[data-era-shuffle]') && this.era) { page.command('play-era', { name: this.era.name, shuffle: true }); return }
    const eraTile = target.closest<HTMLElement>('[data-era]')
    if (eraTile) { void this.openEra(eraTile.dataset.era ?? ''); return }
    const row = target.closest<HTMLElement>('[data-song]')
    if (row) { const song = this.songOf(row); if (song) play(song, this.list(row)) }
  }
}

function play(song: DesktopTrack, list: DesktopTrack[]): void {
  page.command('play-track', { track: song.track, context: list.map((s) => s.track) })
}

// ---- a song's menu ----

/** Which menu is open: a search result's, the song's other versions, or the song playing's own (the ⋯). */
type MenuKind = 'result' | 'versions' | 'song' | 'videos'
let menuKind: MenuKind | null = null
/** Goes up as the ⋯ menu is asked for or any menu closes: an answer for a menu since closed is dropped. */
let songMenuTurn = 0
/** The song a result's menu is for; `place` when it's a card, played where it is in the queue. */
let menuFor: { song: DesktopTrack; list: DesktopTrack[]; place?: number } | null = null
const menuOpen = (kind: MenuKind): boolean => menuKind === kind

/** The menu filled and shown as `kind`: the result's at the pointer, the others over their buttons. */
function showMenu(kind: MenuKind, html: string, at: { x: number; y: number } | HTMLElement): void {
  const menu = $('#menu')
  menuKind = kind
  menu.classList.toggle('listing', kind !== 'result')
  menu.innerHTML = html
  menu.classList.remove('hidden')
  // Kept to the player: the clear room round it may hang off the screen.
  const r = menu.getBoundingClientRect(), all = $('#player').getBoundingClientRect()
  if (at instanceof HTMLElement) {
    // Above the button, its right edge on the button's; below it if there's no room.
    const b = at.getBoundingClientRect()
    menu.style.left = `${Math.min(Math.max(b.right - r.width, all.left + 8), all.right - r.width - 8)}px`
    menu.style.top = `${b.top - r.height - 8 >= all.top + 8 ? b.top - r.height - 8 : b.bottom + 8}px`
  } else {
    menu.style.left = `${Math.min(at.x, all.right - r.width - 8)}px`
    menu.style.top = `${Math.min(at.y, all.bottom - r.height - 8)}px`
  }
}

function openMenu(x: number, y: number, song: DesktopTrack, list: DesktopTrack[], place?: number): void {
  menuFor = { song, list, place }
  showMenu('result', `${place != null ? `<div class="menu-title">${escapeText(song.title)}</div>` : ''}<button data-menu="play">Play</button><button data-menu="next">Play next</button><button data-menu="queue">Add to queue</button>`, { x, y })
}
function closeMenu(): void { $('#menu').classList.add('hidden'); menuKind = null; menuFor = null; songMenuTurn++ }

// ---- the song's other versions: WRLD's version notch, as a menu over the versions button ----

const versionsOpen = (): boolean => menuOpen('versions')
/** The menu's rows: the song playing first, so its own version can be starred or banned too, then the others. */
const versionRows = (): { songId: number; label: string | null; version: string | null; current: boolean }[] => [
  ...(live.state.currentVersion ? [{ ...live.state.currentVersion, current: true }] : []),
  ...(live.state.versions ?? []).map(v => ({ ...v, current: false })),
]
function openVersions(): void {
  if (!live.state.versions?.length) return
  menuFor = null
  showMenu('versions', `<div class="menu-title">Versions</div>${versionRows().map((v, i) => {
    const label = escapeText(v.label ?? `Version ${i + 1}`)
    // The song playing has nothing to switch to.
    const name = v.current ? `<span class="version-now"><span>${label}</span><em>Playing</em></span>` : `<button data-version="${v.songId}">${label}</button>`
    return `<div class="version-row">${name}${v.version ? `
      <button class="version-pref" data-pref="prefer" data-song="${v.songId}">${icons.star}</button>
      <button class="version-pref" data-pref="exclude" data-song="${v.songId}">${icons.ban}</button>` : ''}</div>`
  }).join('')}`, $<HTMLElement>('[data-tool="versions"]'))
  paintVersionPrefs()
}

function paintVersionPrefs(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('#menu [data-pref]')) {
    const version = versionRows().find(v => v.songId === Number(button.dataset.song))?.version
    const prefer = button.dataset.pref === 'prefer'
    const active = !!version && !!live.state.versionPrefs?.[prefer ? 'preferred' : 'excluded'].includes(version.trim().toLowerCase())
    button.setAttribute('aria-pressed', String(active))
    button.title = active ? (prefer ? 'Preferred - click to unset' : 'Excluded - click to allow again')
      : (prefer ? `Prefer "${version}" (several preferred = one picked at random)` : `Never auto-pick "${version}"`)
    button.setAttribute('aria-label', button.title)
  }
}

// ---- WRLD's videos for the song: which plays in place of the visualizer ----

const videosOpen = (): boolean => menuOpen('videos')
function openVideos(): void {
  const v = live.state.videos
  if (!v || v.list.length < 2) return
  menuFor = null
  const row = (value: string, label: string, note: string): string =>
    `<button class="video-row${note ? ' chosen' : ''}" data-video="${escapeText(value)}"><span>${escapeText(label)}</span>${note ? `<em>${escapeText(note)}</em>` : ''}</button>`
  showMenu('videos', `<div class="menu-title">Video</div>${[
    row('auto', 'Automatic', v.pick === null ? (v.active ? 'On' : 'On, none lines up') : ''),
    ...v.list.map((x) => row(x.path, x.label, v.active === x.path ? 'Playing' : v.pick === x.path ? 'Doesn’t line up' : v.serverDefault === x.path ? 'Default' : '')),
    row('none', 'Visualizer', v.pick === 'none' ? 'On' : v.serverDefault === '' ? 'Default' : ''),
  ].join('')}`, $<HTMLElement>('[data-tool="videos"]'))
}

// ---- the song playing's own menu (the ⋯ by the heart): what of the app's song menu a widget can do ----

interface SongMenu { title: string; info: boolean; link: boolean; download: boolean; edit: boolean; lyrics: boolean; files: boolean; playlists: { id: number; name: string }[] | null }
let songMenu: SongMenu | null = null
const songMenuOpen = (): boolean => menuOpen('song')

/** Where the ⋯ menu opens: over its button, or at the pointer (the playing card right-clicked on the desktop). */
let songMenuAnchor: HTMLElement | { x: number; y: number } | null = null

async function openSongMenu(anchor: HTMLElement | { x: number; y: number } | null = null): Promise<void> {
  songMenuAnchor = anchor
  const turn = ++songMenuTurn
  const answer = await page.request<SongMenu>('song-menu')
  if (turn !== songMenuTurn || !answer) return
  songMenu = answer
  paintSongMenu(false)
}

/** Its rows, or (`playlists`) the playlists to add the song to. */
function paintSongMenu(playlists: boolean): void {
  const m = songMenu
  if (!m) return
  menuFor = null
  const row = (what: string, label: string): string => `<button data-more="${what}">${label}</button>`
  let html: string
  if (playlists && m.playlists) {
    html = `<button class="menu-title back" data-more="back">‹ Add to playlist</button>${m.playlists.length
      ? m.playlists.map((p) => `<button data-playlist="${p.id}">${escapeText(p.name)}</button>`).join('')
      : '<div class="menu-note">No playlists yet</div>'}`
  } else {
    const rows = [m.info && row('info', 'Song info'), m.playlists && row('playlists', 'Add to playlist…'), m.lyrics && live.inTab && row('share-lyrics', 'Share lyrics'), m.link && row('link', 'Copy link'),
      m.files && row('files', 'Show in Files'), m.download && row('download', 'Download'), m.edit && row('edit', 'Edit')].filter(Boolean).join('')
    html = `<div class="menu-title">${escapeText(m.title)}</div>${rows || '<div class="menu-note">Nothing more for this song</div>'}`
  }
  showMenu('song', html, songMenuAnchor ?? $<HTMLElement>('[data-action="more"]'))
}

/** A row picked. The quick ones show done at once, and say so if the app couldn't. */
function songMenuPick(what: string): void {
  const title = songMenu?.title ?? ''
  if (what === 'back' || what === 'playlists') { paintSongMenu(what === 'playlists'); return }
  closeMenu()
  if (what === 'info') page.command('song-info')
  if (what === 'edit') page.command('edit-song')
  if (what === 'files') page.command('show-in-files')
  if (what === 'share-lyrics') page.command('share-lyrics')
  if (what === 'download') { page.command('download-song'); notice('Downloading', title) }
  if (what === 'link') {
    notice('Link copied', title)
    void page.request<boolean>('copy-link').then((ok) => { if (!ok) notice('Couldn’t copy the link', title) })
  }
}

function addToPlaylist(id: number): void {
  const name = songMenu?.playlists?.find((p) => p.id === id)?.name ?? 'Playlist'
  closeMenu()
  notice('Added to playlist', name)
  void page.request<boolean>('add-to-playlist', id).then((ok) => { if (!ok) notice('Couldn’t add to playlist', name) })
}

$('#menu').addEventListener('click', (event) => {
  const target = event.target as Element
  const pref = target.closest<HTMLButtonElement>('[data-pref]')
  if (pref) { page.command(`${pref.dataset.pref}-version`, Number(pref.dataset.song)); return }
  const more = target.closest<HTMLElement>('[data-more]')?.dataset.more
  if (more) { songMenuPick(more); return }
  const playlist = target.closest<HTMLElement>('[data-playlist]')?.dataset.playlist
  if (playlist) { addToPlaylist(Number(playlist)); return }
  const video = target.closest<HTMLElement>('[data-video]')?.dataset.video
  if (video) { closeMenu(); page.command('pick-video', video === 'auto' ? null : video); return }
  const version = target.closest<HTMLElement>('[data-version]')?.dataset.version
  if (version) { closeMenu(); page.command('play-version', Number(version)); return }
  const what = target.closest<HTMLElement>('[data-menu]')?.dataset.menu
  const chosen = menuFor
  closeMenu()
  if (!what || !chosen) return
  if (what === 'play') { if (chosen.place != null) page.command('jump', chosen.place); else play(chosen.song, chosen.list) }
  if (what === 'next') { page.command('play-next', chosen.song.track); notice('Playing next', chosen.song.title) }
  if (what === 'queue') { page.command('add-to-queue', chosen.song.track); notice('Added to queue', chosen.song.title) }
})
// The versions button and the ⋯ toggle their own menus, so a press on one is left to its click.
window.addEventListener('pointerdown', (event) => { if (!(event.target as Element).closest('#menu, [data-menu-button]')) closeMenu() }, true)

// ---- the lyrics ----

const lyricHost = $('#lyrics .lyric-host')
const stage = new LyricStage(lyricHost)
/** The song as the stage is shown it, made once per lyrics: a new one each render would set the scene afresh. */
let stageSong: { from: unknown; title: string; song: StageSong } | null = null
function songForStage(): StageSong | null {
  const lyrics = live.state.lyrics
  const track = live.state.track
  if (!lyrics || !track) return null
  if (stageSong?.from !== lyrics || stageSong.title !== track.title) {
    stageSong = { from: lyrics, title: track.title, song: { id: lyrics.id, title: track.title, artist: track.artist, lyrics: { lines: lyrics.lines, isSynced: true } } }
  }
  return stageSong.song
}

function drawLyrics(open: boolean): void {
  const box = $('#lyrics')
  box.classList.toggle('gone', !open)
  const quiet = $('#lyrics .quiet')
  const track = live.state.track
  const lyrics = live.state.lyrics
  const has = open && !!track && lyrics?.id === track.id && lyrics.lines.length > 0
  if (!has) {
    stage.stop()
    quiet.classList.toggle('gone', !open)
    $('.quiet-icon', quiet).innerHTML = icons.lyrics
    $('.quiet-text', quiet).textContent = track ? 'No lyrics for this song' : 'Nothing playing'
    return
  }
  quiet.classList.add('gone')
  const look = live.settings?.lyrics.look && live.settings.lyrics.look !== 'classic' ? live.settings.lyrics.look : 'fisheye'
  stage.use(look)
  const song = songForStage()
  if (!song) return
  watchNotes()
  // The app's Reduce effects, where the lyric styles look for it.
  document.documentElement.classList.toggle('reduce-effects', !!live.state.lightEffects)
  stage.show(song, { clock: live.state.clock ?? null, isSeen: !live.unseen, colors: live.state.colors ?? null, face: lyricFontFor(live.settings?.lyrics.fonts, stage.look), scale: m.s, tune: live.state.lyricTune, meter: () => live.meter,
    lens: live.settings?.lyrics.lens, effects: live.settings?.lyrics.effects,
    cue: IN_WRLD ? (cue) => page.command('lyric-cue', cue) : undefined,
    glow: IN_WRLD ? live.state.sceneGlow : null,
    room: 'frame',
    seek: live.state.fm ? undefined : seekToLine })
}
function seekToLine(seconds: number): void { page.command('seek-to', seconds) }
// The wheel on a line scrolls the lyrics (between the lines, it's the carousel's, which passes it on).
$('#lyrics').addEventListener('wheel', (event) => stage.scrollBy(event.deltaY), { passive: true })

/** The lyrics are drawn at this point: words (or the note between them, or "No lyrics") in sight there. The lyrics
 *  take no pointer themselves, so what's under them is what's hit; this says the point is theirs all the same. */
function onLyrics(x: number, y: number): boolean {
  if ($('#lyrics').classList.contains('gone')) return false
  const over = (el: Element): boolean => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  }
  const quiet = $('#lyrics .quiet')
  if (!quiet.classList.contains('gone')) return [...quiet.children].some(over)
  // Only what's drawn: a picture, letters or a painted box, not an empty box round them; and not faded out.
  const drawn = (el: Element): boolean => el instanceof HTMLCanvasElement || el instanceof SVGElement || !!el.textContent?.trim()
    || getComputedStyle(el).backgroundImage !== 'none'
  const seen = (el: Element): boolean => {
    let opacity = 1
    for (let at: Element | null = el; at && at !== lyricHost; at = at.parentElement) {
      const style = getComputedStyle(at)
      if (style.visibility === 'hidden' || style.display === 'none') return false
      opacity *= Number(style.opacity)
    }
    return opacity > 0.05
  }
  for (const el of lyricHost.querySelectorAll('*')) {
    if (el.childElementCount || !over(el)) continue
    if (drawn(el) && seen(el)) return true
  }
  return false
}

// ---- the note button ----
// The styles draw no marks for lyric notes, so while the line being sung has some a button floats beside it (Karaoke's
// row; the lyrics' corner in the styles without rows), as WRLD's own lyric views show one. It opens the line's notes
// in the app (the 'notes' dialog of lib/lyricLineMenu), which can show them as this page can't.

const noteButton = $<HTMLButtonElement>('#lyric-note')
noteButton.innerHTML = icons.quote
let noteSpot: LyricNoteSpot | null = null
let noteLoop = 0
noteButton.addEventListener('click', (event) => {
  event.stopPropagation()
  if (noteSpot) page.command('lyric-notes', noteSpot.index)
})

function showNote(spot: LyricNoteSpot | null): void {
  if (spot === noteSpot) return
  noteSpot = spot
  noteButton.classList.toggle('away', !spot)
  if (!spot) return
  noteButton.classList.toggle('pending', spot.pending)
  noteButton.title = spot.pending ? 'Your note (waiting for review)' : spot.count > 1 ? `${spot.count} notes on this line` : 'Read the note on this line'
}

/** Each frame while the lyrics are open and the song has notes: whether the line sung has any, and where it is. */
function followNotes(): void {
  noteLoop = 0
  const spots = live.state.lyricNotes
  const clock = live.state.clock
  const box = $('#lyrics')
  if (box.classList.contains('gone') || live.unseen || !spots?.length || !clock || live.state.lyrics?.id !== live.state.track?.id) {
    showNote(null)
    return
  }
  const by = clockTime(clock) + 0.05
  const spot = spots.find((sp) => sp.from <= by && by < sp.to) ?? null
  showNote(spot)
  if (spot) {
    const c = box.getBoundingClientRect()
    let row: HTMLElement | null = null, rowTime = -Infinity
    for (const el of lyricHost.querySelectorAll<HTMLElement>('[data-lyric-time]')) {
      const t = Number(el.dataset.lyricTime)
      if (t <= by && t > rowTime) { row = el; rowTime = t }
    }
    const bw = noteButton.offsetWidth, bh = noteButton.offsetHeight
    let x = c.width - bw - 8, y = c.height - bh - 8
    if (row) {
      ({ x, y } = noteSpotOnRow(row, c, bw, bh))
    }
    noteButton.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
  }
  noteLoop = requestAnimationFrame(followNotes)
}

/** Starts the note button's frame loop when there's something to follow; it stops itself when there isn't. */
function watchNotes(): void {
  if (!noteLoop) noteLoop = requestAnimationFrame(followNotes)
}

/** When the line at this point starts: Karaoke's rows say; the other styles only have the one being sung. */
function lyricTimeAt(x: number, y: number): number | undefined {
  for (const el of lyricHost.querySelectorAll<HTMLElement>('[data-lyric-time]')) {
    const r = el.getBoundingClientRect()
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return Number(el.dataset.lyricTime)
  }
  return undefined
}

// ---- the cards ----

const cards = new CardStack($('#stage'))
const aura = new Aura($('#aura'), { meter: () => live.meter, style: () => ({ ...DEFAULT_LIGHT, ...(live.settings?.light ?? {}) }) })
let hoveredKey: string | null = null
let browseKey: string | null = null
let returnHome = 0

// In the WRLD tab the ⋯ buttons open the app's own song menu for the song playing, as right-clicking its card does;
// on the desktop (or with no card to name) the page's own menu.
function appSongMenu(button: HTMLElement): boolean {
  const { items, home } = cardList()
  if (!page.songMenu || home < 0 || !items[home]) return false
  const r = button.getBoundingClientRect()
  page.songMenu(r.left, r.top, (live.state.cards?.from ?? 0) + home, items[home].id)
  return true
}

function cardList(): { list: Card[]; items: DesktopTrack[]; home: number } {
  const shown = live.state.cards
  const items = shown?.items ?? []
  return {
    items,
    list: items.map((t) => ({ key: t.key, title: t.title, line: t.artist || t.album || 'Unknown artist', image: t.cover })),
    home: shown && shown.current >= 0 ? shown.current - shown.from : -1,
  }
}

/** Browsed away from the song playing: after a quiet moment the cards turn back to it. */
function goHome(after = 8000): void {
  window.clearTimeout(returnHome)
  returnHome = window.setTimeout(() => { browseKey = null; render() }, after)
}

function render(): void {
  const settings = live.settings
  const p = settings?.player
  const mini = !!p?.mini
  const lyricsOut = !!p?.lyricsOpen && !mini
  const { list, home } = cardList()
  const lyricsCard = lyricsOut && home >= 0 ? list[home]?.key ?? null : null
  const folded = !!p?.hidesLyricsCard && lyricsCard != null
  const beside = !folded && lyricsCard != null

  // The versions button: there while the song has other versions.
  const hasVersions = !!live.state.versions?.length
  $('[data-tool="versions"]').classList.toggle('away', !hasVersions)
  if (!hasVersions && versionsOpen()) closeMenu()
  // The videos button: in WRLD, while the song has more than one video to pick from (a window on the desktop shows none).
  const hasVideos = IN_WRLD && (live.state.videos?.list.length ?? 0) > 1
  $('[data-tool="videos"]').classList.toggle('away', !hasVideos)
  if (!hasVideos && videosOpen()) closeMenu()
  // 999 FM: lit while it's on, and not to be tuned in while it's off the air.
  const fm = $<HTMLButtonElement>('[data-tool="fm"]')
  const offAir = live.state.fmLive === false && !live.state.fm
  fm.classList.toggle('on', !!live.state.fm)
  fm.disabled = offAir
  fm.title = live.state.fm ? 'Leave 999 FM' : offAir ? '999 FM is off the air' : 'Listen to 999 FM'

  const eye = $('[data-tool="lyricsCard"]')
  eye.classList.toggle('gone', !lyricsCard)
  eye.innerHTML = folded ? icons.eyeSlash : icons.eye
  eye.title = folded ? 'Show the card' : 'Hide the card'

  $('#lyrics').classList.toggle('beside', beside)
  $('#bar').classList.toggle('gone', mini)
  $('#mini').classList.toggle('gone', !mini)
  $('#tools').classList.toggle('gone', mini)
  const searching = search.showsGrid && !mini
  $('#search-grid').classList.toggle('gone', !searching)
  const cardsGone = mini || searching || (lyricsOut && !beside)
  $('#stage').style.pointerEvents = cardsGone ? 'none' : ''

  const browsed = browseKey ? list.findIndex((c) => c.key === browseKey) : -1
  const focus = browsed >= 0 ? browsed : home >= 0 ? home : list.length ? 0 : -1
  $('#empty').classList.toggle('gone', focus >= 0 || cardsGone)
  if (focus < 0) {
    cards.show([], { m, turn: 0, hoveredKey: null, receded: cardsGone })
    aura.update(lightColors(), false, { width: m.cardWidth, height: m.cardHeight, radius: m.cardRadius })
  } else {
    const absolute = (live.state.cards?.from ?? 0) + focus
    const entries = placements(list, focus, lyricsOut ? null : hoveredKey, p?.sideCards ?? 2, p?.tilt ?? 0.5, m)
    cards.show(entries, { m, turn: absolute, hoveredKey: lyricsOut ? null : hoveredKey, receded: cardsGone, focusedKey: lyricsCard, floating: beside && !live.unseen, folded })
    // The song playing comes alive in the middle; beside the lyrics the card only floats.
    aura.update(lightColors(), !!live.state.playing && focus === home && !cardsGone && !lyricsOut && !live.unseen,
      { width: m.cardWidth, height: m.cardHeight, radius: m.cardRadius })
  }
  drawLyrics(lyricsOut)
  bar.update()
  miniBar.update()
}

// ---- pointer ----

const carousel = $('#carousel')
carousel.addEventListener('pointermove', (event) => {
  if (live.settings?.player.lyricsOpen) { if (hoveredKey) { hoveredKey = null; render() } return }
  const hit = cards.hit(event.clientX, event.clientY)
  if ((hit?.key ?? null) !== hoveredKey) { hoveredKey = hit?.key ?? null; render() }
  cards.lean(hit?.key ?? null, hit?.spot ?? null)
})
carousel.addEventListener('pointerleave', () => { if (hoveredKey) { hoveredKey = null; render() } cards.lean(null, null) })
carousel.addEventListener('click', (event) => {
  // A click on the lyrics themselves is theirs (their menu is a right-click), not the cards'.
  if (justDragged() || onLyrics(event.clientX, event.clientY)) return
  // The lyrics open: a click on the cards goes back to them.
  if (live.settings?.player.lyricsOpen) { page.command('set', { player: { lyricsOpen: false } }); return }
  const hit = cards.hit(event.clientX, event.clientY)
  if (!hit) return
  const { items, home } = cardList()
  const index = items.findIndex((t) => t.key === hit.key)
  if (index < 0) return
  // The song playing's card opens its lyrics (playing and pausing are the bar's).
  if (index === home) { page.command('set', { player: { lyricsOpen: true } }); browseKey = null; render(); return }
  // Played where it is in the queue: the queue is kept.
  page.command('jump', (live.state.cards?.from ?? 0) + index)
  browseKey = null
  render()
})
// A card right-clicked: its song's menu, not the player's (that's the bar's). In the WRLD tab it's the app's own song
// menu; on the desktop the page's: the ⋯ menu for the song playing, play/next/queue for the others.
carousel.addEventListener('contextmenu', (event) => {
  const { clientX: x, clientY: y } = event
  if (onLyrics(x, y) || $('#stage').style.pointerEvents === 'none') return
  const hit = cards.hit(x, y)
  if (!hit) return
  const { items, home } = cardList()
  const index = items.findIndex((t) => t.key === hit.key)
  if (index < 0) return
  event.preventDefault()
  const place = (live.state.cards?.from ?? 0) + index
  if (page.songMenu) page.songMenu(x, y, place, items[index].id)
  else if (index === home) void openSongMenu({ x, y })
  else openMenu(x, y, items[index], items, place)
})
let scrollDebt = 0
carousel.addEventListener('wheel', (event) => {
  if (live.settings?.player.lyricsOpen) { stage.scrollBy(event.deltaY); return }
  scrollDebt += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
  if (Math.abs(scrollDebt) < 60) return
  const step = scrollDebt > 0 ? 1 : -1
  scrollDebt = 0
  const { list, home } = cardList()
  const at = browseKey ? list.findIndex((c) => c.key === browseKey) : home
  const next = Math.min(Math.max((at < 0 ? 0 : at) + step, 0), list.length - 1)
  browseKey = next === home ? null : list[next]?.key ?? null
  if (browseKey) goHome()
  render()
}, { passive: true })

$('#tools').addEventListener('click', (event) => {
  const tool = (event.target as Element).closest<HTMLElement>('[data-tool]')?.dataset.tool
  if (!tool || justDragged()) return
  if (tool === 'mini') page.command('set', { player: { mini: true } })
  if (tool === 'lyricsCard') page.command('set', { player: { hidesLyricsCard: !live.settings?.player.hidesLyricsCard } })
  if (tool === 'more') { const button = $<HTMLElement>('[data-tool="more"]'); if (songMenuOpen()) closeMenu(); else if (!appSongMenu(button)) void openSongMenu(button) }
  if (tool === 'versions') { if (versionsOpen()) closeMenu(); else openVersions() }
  if (tool === 'videos') { if (videosOpen()) closeMenu(); else openVideos() }
  if (tool === 'fm') page.command('fm')
})
$('[data-tool="fm"]').innerHTML = icons.radio
$('[data-tool="versions"]').innerHTML = icons.stack
$('[data-tool="videos"]').innerHTML = icons.film
$('[data-tool="more"]').innerHTML = icons.ellipsis
$('[data-tool="mini"]').innerHTML = icons.mini
// The dock is the bar's glass, frosted the same.
frosted($('.dock-glass'), live, () => live.settings?.player.frost ?? 0.35)
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && search.isOpen) search.close() })
window.addEventListener('blur', () => { if (search.isOpen && !search.query) search.close() })
// A click anywhere else closes it. Told by where the press began, so selecting text past the bar's end doesn't, and
// not when it was a drag. Closed once the click has done its own work, as closing redraws the buttons.
const inSearch = (el: Element | null): boolean => !!el?.closest('#searchbar, #search-grid, #menu')
let pressedOutside = false
window.addEventListener('pointerdown', (event) => { pressedOutside = event.button === 0 && !inSearch(event.target as Element) }, true)
window.addEventListener('click', () => {
  const outside = pressedOutside
  pressedOutside = false
  if (outside && search.isOpen && !justDragged()) window.setTimeout(() => { if (search.isOpen) search.close(true) })
}, true)
page.on('desktop:press-outside', (at) => { if (search.isOpen && !(at && inSearch(document.elementFromPoint(at.x, at.y)))) search.close() })
page.on('desktop:open-search', () => {
  // Made small, the player has no search: it grows back first.
  if (live.settings?.player.mini) page.command('set', { player: { mini: false } })
  search.open()
  search.input.select()
})

// What takes clicks: everything drawn, but none of the clear containers round it - and the lyrics' words.
seeThrough((x, y) => {
  const el = document.elementFromPoint(x, y)
  return (!!el && el !== document.body && el !== document.documentElement && !el.hasAttribute('data-clear')) || onLyrics(x, y)
})
// The bar's and the capsule's empty glass, and the cards, move the player.
dragToMove((target) => !!target.closest('.bar-glass, .lcd, #mini, .dk-card, #empty') && !target.closest('button, input, .progress'))
// The lyrics have their own menu.
menuOnRightClick((x, y) => (onLyrics(x, y) ? 'lyrics' : null), lyricTimeAt)

const bar = new Bar($('#bar'))
const miniBar = new MiniBar($('#mini'))
const search = new Search()

live.on((what, patch) => {
  if (what === 'settings') applyMetrics()
  if (what === 'state' && patch && 'track' in patch) { browseKey = null }
  // A new song's versions: the list open was the last song's.
  if (what === 'state' && patch && ('versions' in patch || 'currentVersion' in patch) && versionsOpen()) closeMenu()
  if (what === 'state' && patch && 'versionPrefs' in patch && versionsOpen()) paintVersionPrefs()
  // Open while the pick lands or the video lines up: show it as it is now.
  if (what === 'state' && patch && 'videos' in patch && videosOpen()) openVideos()
  // And the ⋯ menu open was about the song before.
  if (what === 'state' && patch && 'track' in patch && songMenuOpen()) closeMenu()
  if (what === 'state' && search.isOpen && patch && 'track' in patch) search.paint()
  render()
})
document.addEventListener('visibilitychange', render)
page.on('desktop:notice', ({ title, detail }) => notice(title, detail))
void live.start().then(() => { applyMetrics(); render() })
