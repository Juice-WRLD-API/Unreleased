import { AudioEngine } from "./audio";
import { Canvas2DRenderer, type PxRect } from "./canvas2d";
import { GLRenderer } from "./gl";
import { VISUALIZERS, normalizeMode } from "./modes";
import { paletteFromAccent } from "./palette";
import { QUALITY, type AudioFrame, type Quality, type RGB, type VizLayout } from "./types";

// The drawing half of the visualizer: the frame loop, both renderers, the
// palette fade, ripples and the layout easing. It touches no page: the
// Visualizer (index.ts) measures the layout, owns the audio taps and samples
// artwork, and hands this the results, either directly or from a worker
// (worker.ts), where the scene keeps moving while the page's main thread is
// busy mounting a view.

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/** The canvases' box in client px. */
export interface VizBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The core's methods the page calls, directly or posted to the worker. */
export type VizCoreCall =
  | "setMode"
  | "setQuality"
  | "setPlaying"
  | "setHeld"
  | "setHidden"
  | "setUsePalette"
  | "setAccentPalette"
  | "setArtPalette"
  | "setLayout"
  | "setBox"
  | "setSize"
  | "feedAudio"
  | "hit"
  | "surge"
  | "dim"
  | "pace"
  | "tint"
  | "start"
  | "stop"
  | "dispose";

export const VIZ_CORE_CALLS: readonly VizCoreCall[] = [
  "setMode",
  "setQuality",
  "setPlaying",
  "setHeld",
  "setHidden",
  "setUsePalette",
  "setAccentPalette",
  "setArtPalette",
  "setLayout",
  "setBox",
  "setSize",
  "feedAudio",
  "hit",
  "surge",
  "dim",
  "pace",
  "tint",
  "start",
  "stop",
  "dispose",
];

/** What the core asks of the page that shows it. */
export interface VizCoreHost {
  /** Show this engine's canvas and hide the other (null hides both). */
  showEngine(engine: "2d" | "gl" | null): void;
  /** The GL context is gone for good: hand setGlCanvas a fresh canvas. */
  freshGlCanvas(): void;
}

const GL_RESTORE_TIMEOUT_MS = 3000;
/** Beats remembered for the beat-driven shaders (matches the u_rip array size). */
const RIPPLE_SLOTS = 8;
/** Seconds a ripple is kept; the shader has faded it out well before this. */
const RIPPLE_LIFE = 4;
/** Seconds without a beat before a softer drop falls on its own. */
const RIPPLE_LULL = 1.1;

/** Frame rate while a picker covers WRLD. */
const HELD_FPS = 30;
/**
 * How fast the drawn layout follows the measured one (per second, exponential).
 * The layout is only read every LAYOUT_REFRESH_MS (index.ts), and it jumps when
 * a new provider takes over (the WRLD skin's backdrop handing the scene to
 * WRLD), so the focus and intensity glide to it rather than step: about half a
 * second.
 */
const LAYOUT_EASE = 7;
/** Seconds the protected areas take to fade in after the provider changes. */
const PROTECT_FADE_S = 0.5;

/** The frame cap for a quality, held or not (0 = the display's rate). */
export function frameCap(quality: Quality, held: boolean): number {
  const q = QUALITY[quality];
  return held ? Math.min(q.fps || HELD_FPS, HELD_FPS) : q.fps;
}

export class VizCore {
  private c2d: Canvas2DRenderer;
  private gl: GLRenderer<AnyCanvas>;
  /** Waiting for setGlCanvas after asking for a fresh canvas. */
  private glPending = false;
  private shown: "2d" | "gl" | null | undefined = undefined;

  private mode = "aurora";
  private quality: Quality = "medium";
  private playing = false;
  private running = false;
  /**
   * Covered (a picker open over WRLD): still moving under the dialog's blur,
   * but at HELD_FPS, so the picker's own screens get most of the GPU.
   */
  private held = false;
  private hidden = false;
  private raf = 0;
  private lastFrame = 0;
  private time = 0;
  /**
   * A clock that runs faster when the music is louder. Shaders only see one
   * frame, so a speed that follows the audio has to be integrated here:
   * scaling time by the energy instead would jump things back and forth.
   */
  private flow = 0;

  private accentPal: RGB[] = paletteFromAccent({ r: 224, g: 89, b: 47 });
  private artPal: RGB[] | null = null;
  private usePalette = true;
  private pal: RGB[] = this.accentPal.map((c) => ({ ...c }));

  private layout: VizLayout = { focus: null, protect: [], intensity: 1 };
  /** The focus and intensity actually drawn, easing toward `layout` (client px). */
  private eased: { x: number; y: number; r: number; intensity: number } | null = null;
  /** 0..1 on the protected areas' strength, after a provider change. */
  private protectGain = 1;
  private box: VizBox | null = null;
  private size = { w: 0, h: 0 };
  private dpr = 1;

  /** A hit from outside the music, falling away as a beat does, and the ripple it is still to drop. */
  private struck = 0;
  private struckDrop = 0;
  /** 1 as the song drops, falling to 0: how much brighter, whiter and faster the scene is. */
  private flash = 0;
  /** How far the lights are down (0 to 1), and until when. */
  private gloom = 0;
  private gloomUntil = 0;
  /** Real seconds, for what's timed; `time` runs faster and slower with the scene's pace. */
  private clock = 0;
  /** How fast the scene goes (1: as usual), what it's easing to, and until when. */
  private speed = 1;
  private speedTo = 1;
  private speedUntil = 0;
  private tintPal: RGB[] | null = null;
  private tintUntil = 0;

  private prevBeat = 0;
  private drops: { born: number; angle: number; dist: number; strength: number }[] = [];
  private ripples = new Float32Array(RIPPLE_SLOTS * 4);

  constructor(
    canvas2d: AnyCanvas,
    canvasGl: AnyCanvas,
    private host: VizCoreHost,
    /** Analysed here (the page's own taps) or fed frames analysed on the page (feedAudio). */
    readonly audio: AudioEngine = new AudioEngine(),
  ) {
    this.c2d = new Canvas2DRenderer(canvas2d);
    this.gl = new GLRenderer<AnyCanvas>(canvasGl);
    this.showEngine(null);
  }

  get glOk(): boolean {
    return this.gl.ok;
  }

  setMode(mode: string) {
    this.mode = normalizeMode(mode);
    this.c2d.reset();
  }

  setQuality(q: Quality) {
    if (QUALITY[q]) this.quality = q;
  }

  setPlaying(playing: boolean) {
    this.playing = playing;
  }

  setHeld(held: boolean) {
    this.held = held;
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden;
  }

  setUsePalette(on: boolean) {
    this.usePalette = on;
  }

  setAccentPalette(pal: RGB[]) {
    this.accentPal = pal;
  }

  setArtPalette(pal: RGB[] | null) {
    this.artPal = pal;
  }

  /** The measured layout; `fresh` when a new provider took over, so its text areas fade in instead of cutting in. */
  setLayout(layout: VizLayout, fresh = false) {
    this.layout = layout;
    if (fresh) this.protectGain = 0;
  }

  setBox(box: VizBox) {
    this.box = box;
  }

  setSize(w: number, h: number, dpr: number) {
    this.size = { w, h };
    this.dpr = dpr || 1;
  }

  feedAudio(packed: Float32Array) {
    this.audio.feed(packed);
  }

  /** Makes the scene jump as a beat does, with a ripple of its own: a lyric slammed in. Not kept for later. */
  hit(strength: number) {
    if (!this.running || this.hidden || this.mode === "none") return;
    this.struck = Math.max(this.struck, Math.min(1, strength));
    this.struckDrop = this.struck;
  }

  /** The song dropping, from quiet to loud at once: the scene flashes, surges on, and three ripples fall together. */
  surge() {
    if (!this.running || this.hidden || this.mode === "none") return;
    this.struck = 1;
    this.flash = 1;
    for (let i = 0; i < 3; i++) {
      this.drops.push({ born: this.time + i * 0.09, angle: Math.random() * Math.PI * 2, dist: 0.3 + 0.5 * i, strength: 1.3 });
    }
    while (this.drops.length > RIPPLE_SLOTS) this.drops.shift();
  }

  /** Takes the lights down for `seconds`, then lets them come back up; 0 lets them now. */
  dim(seconds: number) {
    if (!this.running || this.hidden || this.mode === "none") return;
    this.gloomUntil = seconds > 0 ? this.clock + seconds : 0;
  }

  /** Has the scene go `rate` times as fast for `seconds`, then as it usually does. It still hears the music as it is, but
   *  for a rate of 0, which stops it dead: what's drawn stays up. */
  pace(rate: number, seconds: number) {
    if (!this.running || this.hidden || this.mode === "none") return;
    this.speedTo = rate;
    this.speedUntil = this.clock + seconds;
  }

  /** Turns the scene these colours for `seconds`, then lets it melt back to its own. */
  tint(pal: RGB[], seconds: number) {
    if (!this.running || this.hidden || this.mode === "none") return;
    this.tintPal = pal;
    this.tintUntil = this.clock + seconds;
  }

  setGlCanvas(canvas: AnyCanvas) {
    this.gl.dispose();
    this.gl = new GLRenderer<AnyCanvas>(canvas);
    this.glPending = false;
    this.shown = undefined; // the fresh canvas starts shown
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.c2d.clear();
    this.gl.clear();
    this.showEngine(null);
  }

  /** Stops rendering and releases the GL context. Unusable afterwards. */
  dispose() {
    this.stop();
    this.gl.dispose();
  }

  private showEngine(engine: "2d" | "gl" | null) {
    if (engine === this.shown) return;
    this.shown = engine;
    this.host.showEngine(engine);
  }

  /** Cross-fade toward the target palette so track changes melt, not snap. */
  private stepPalette(dt: number) {
    if (this.clock >= this.tintUntil) this.tintPal = null;
    const target = this.tintPal ?? (this.usePalette && this.artPal ? this.artPal : this.accentPal);
    const k = 1 - Math.exp(-dt * (this.tintPal ? 6 : 2.5));
    for (let i = 0; i < this.pal.length; i++) {
      const t = target[i % target.length];
      const c = this.pal[i];
      c.r += (t.r - c.r) * k;
      c.g += (t.g - c.g) * k;
      c.b += (t.b - c.b) * k;
    }
  }

  private loop = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);

    const fps = frameCap(this.quality, this.held);
    const elapsed = now - this.lastFrame;
    if (fps > 0 && elapsed < 1000 / fps - 1) return; // frame cap
    this.lastFrame = now;
    if (this.hidden || this.mode === "none") return;

    const dt = Math.min(0.05, elapsed / 1000); // clamp after stalls
    this.clock += dt;
    this.speed += ((this.clock < this.speedUntil ? this.speedTo : 1) - this.speed) * (1 - Math.exp(-dt / (this.speedTo ? 0.16 : 0.02)));
    const step = dt * this.speed;
    this.time += step;
    const frame = this.audio.analyze(dt, this.playing);
    frame.beat = Math.max(frame.beat, this.struck);
    this.struck = Math.max(0, this.struck - dt * 3.6);
    this.flash = Math.max(0, this.flash - dt * 1.4);
    this.gloom += ((this.clock < this.gloomUntil ? 1 : 0) - this.gloom) * (1 - Math.exp(-dt / 0.3));
    this.flow += step * (0.4 + frame.energy * 1.1 + frame.beat * 0.8 + this.flash * 2.5);
    this.trackRipples(frame);
    this.stepPalette(dt);

    const box = this.box;
    if (!box) return;
    if (!this.speedTo && this.clock < this.speedUntil && this.speed < 0.05) return;
    this.easeLayout(box, dt);

    const lit = this.flash * this.flash;
    const pal = lit ? this.pal.map((c) => ({ r: c.r + (255 - c.r) * 0.45 * lit, g: c.g + (255 - c.g) * 0.45 * lit, b: c.b + (255 - c.b) * 0.45 * lit })) : this.pal;
    const intensity = this.eased!.intensity * (1 + 0.6 * lit) * (1 - 0.75 * this.gloom);

    const q = QUALITY[this.quality];
    const opt = VISUALIZERS.find((v) => v.id === this.mode)!;
    // If the browser hasn't restored a lost context, replace the canvas: a
    // lost context is dead for good, but a fresh <canvas> gets a new one.
    if (this.gl.lostAt && now - this.gl.lostAt > GL_RESTORE_TIMEOUT_MS && !this.glPending) {
      this.glPending = true;
      console.warn("[viz] WebGL context not restored, recreating the canvas");
      this.host.freshGlCanvas();
    }
    const program = opt.engine === "gl" ? this.gl.status(this.mode) : "failed";
    // A shader still building: the last frame stays up until it can draw,
    // rather than a fallback flashing in for a moment.
    if (program === "building") return;
    // One that failed draws Aurora instead (below).
    const useGl = program === "ready";

    if (useGl) {
      this.showEngine("gl");
      const scale = Math.min(this.dpr, 2) * q.glScale;
      if (!this.gl.resize(this.size.w, this.size.h, scale)) return;
      const H = this.gl.canvas.height;
      const focus = this.focusPx(box, scale);
      this.gl.render({
        mode: this.mode,
        frame,
        pal,
        time: this.time,
        flow: this.flow,
        focus: { x: focus.x, y: H - focus.y, r: focus.r }, // GL origin is bottom-left
        protect: this.rectsPx(box, scale).map((r) => ({
          rect: [r.x, H - (r.y + r.h), r.x + r.w, H - r.y],
          strength: r.strength,
        })),
        feather: 110 * scale,
        intensity,
        octaves: q.octaves,
        ripples: this.ripples,
      });
    } else {
      this.showEngine("2d");
      const scale = Math.min(this.dpr, q.dpr);
      if (!this.c2d.resize(this.size.w, this.size.h, scale)) return;
      this.c2d.render({
        // A shader mode whose program failed falls back to something that works.
        mode: opt.engine === "gl" ? "aurora" : this.mode,
        frame,
        pal,
        focus: this.focusPx(box, scale),
        protect: this.rectsPx(box, scale),
        feather: 90 * scale,
        intensity,
        q,
        time: this.time,
        dt: step,
        px: scale,
      });
    }
  };

  /**
   * Remembers recent beats for Ripples, Lightning, Storm, Fireworks and Sonar, which only see
   * the current frame. Each onset drops a ring at a random spot around the focus; spots are
   * kept relative to it (angle, distance in focus radii) so rings follow the
   * layout if it moves.
   */
  private trackRipples(frame: AudioFrame) {
    // beat jumps to 1 on an onset and decays after, so a jump marks a new one.
    const onset = frame.beat > this.prevBeat + 0.3 || this.struckDrop > 0;
    // Beats only come from bass onsets, so an intro or breakdown with no low
    // end would leave the pond still. After a pause a softer drop falls anyway.
    const last = this.drops.length ? this.drops[this.drops.length - 1].born : -Infinity;
    if (onset || (this.playing && this.time - last > RIPPLE_LULL)) {
      this.drops.push({
        born: this.time,
        angle: Math.random() * Math.PI * 2,
        dist: 0.9 + Math.random() * 0.5,
        strength: onset ? Math.min(1.3, Math.max(0.45 + frame.bass * 0.9, this.struckDrop * 1.3)) : 0.3 + frame.energy * 0.6,
      });
      this.struckDrop = 0;
      if (this.drops.length > RIPPLE_SLOTS) this.drops.shift();
    }
    this.prevBeat = frame.beat;
    while (this.drops.length && this.time - this.drops[0].born > RIPPLE_LIFE) this.drops.shift();
    this.ripples.fill(0); // unused slots have zero strength
    this.drops.forEach((d, i) => this.ripples.set([d.angle, d.dist, Math.max(0, this.time - d.born), d.strength], i * 4));
  }

  /**
   * Moves the drawn focus and intensity toward the measured layout: the cover's
   * centre, or the box's centre when there's no artwork shown. Snaps on the
   * first frame, so a fresh engine doesn't glide in from a corner.
   */
  private easeLayout(box: VizBox, dt: number) {
    const f = this.layout.focus ?? {
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
      r: Math.min(box.width, box.height) * 0.17,
    };
    const target = { x: f.x, y: f.y, r: f.r, intensity: this.layout.intensity };
    if (!this.eased) {
      this.eased = target;
    } else {
      const k = 1 - Math.exp(-dt * LAYOUT_EASE);
      const e = this.eased;
      e.x += (target.x - e.x) * k;
      e.y += (target.y - e.y) * k;
      e.r += (target.r - e.r) * k;
      e.intensity += (target.intensity - e.intensity) * k;
    }
    this.protectGain = Math.min(1, this.protectGain + dt / PROTECT_FADE_S);
  }

  /** The eased focus in canvas px. */
  private focusPx(box: VizBox, scale: number) {
    const f = this.eased!;
    return { x: (f.x - box.left) * scale, y: (f.y - box.top) * scale, r: f.r * scale };
  }

  private rectsPx(box: VizBox, scale: number): PxRect[] {
    return this.layout.protect.map((r) => ({
      x: (r.x - box.left) * scale,
      y: (r.y - box.top) * scale,
      w: r.w * scale,
      h: r.h * scale,
      strength: r.strength * this.protectGain,
    }));
  }
}
