import { AudioEngine, listAudioInputs, type Boost } from "./audio";
import { Canvas2DRenderer, type PxRect } from "./canvas2d";
import { GLRenderer } from "./gl";
import { extractPalette, paletteFromAccent, parseColor } from "./palette";
import { QUALITY, type AudioFrame, type Quality, type RGB, type VizLayout } from "./types";

export { listAudioInputs };
export type { Boost, Quality, VizLayout };

export interface VisualizerOption {
  id: string;
  name: string;
  group: "ambient" | "spectrum" | "shader";
  engine: "2d" | "gl";
}

/** The Edge lights were visualizers of their own once, with ids of "edge-" and the light's id (desktop/light/looks.ts).
 *  They're the separate Edge light now (vizStore's vizEdgeOverlay); a saved one of these is read back as Off with that
 *  light round it. */
export const EDGE_PREFIX = "edge-";

export const VISUALIZERS: VisualizerOption[] = [
  { id: "none", name: "Off", group: "ambient", engine: "2d" },
  { id: "aurora", name: "Aurora", group: "ambient", engine: "2d" },
  { id: "bars", name: "Bars", group: "spectrum", engine: "2d" },
  { id: "mirror", name: "Mirror", group: "spectrum", engine: "2d" },
  { id: "wave", name: "Wave", group: "spectrum", engine: "2d" },
  { id: "radial", name: "Radial", group: "spectrum", engine: "2d" },
  { id: "orb", name: "Orb", group: "spectrum", engine: "2d" },
  { id: "particles", name: "Particles", group: "spectrum", engine: "2d" },
  { id: "spiral", name: "Spiral", group: "spectrum", engine: "2d" },
  { id: "notes", name: "Notes", group: "spectrum", engine: "2d" },
  { id: "lissajous", name: "Lissajous", group: "spectrum", engine: "2d" },
  { id: "nebula", name: "Nebula", group: "shader", engine: "gl" },
  { id: "silk", name: "Silk", group: "shader", engine: "gl" },
  { id: "halo", name: "Halo", group: "shader", engine: "gl" },
  { id: "corona", name: "Corona", group: "shader", engine: "gl" },
  { id: "ripples", name: "Ripples", group: "shader", engine: "gl" },
  { id: "lightning", name: "Lightning", group: "shader", engine: "gl" },
  { id: "rain", name: "Rain", group: "shader", engine: "gl" },
  { id: "storm", name: "Storm", group: "shader", engine: "gl" },
  { id: "fireworks", name: "Fireworks", group: "shader", engine: "gl" },
  { id: "sonar", name: "Sonar", group: "shader", engine: "gl" },
  { id: "embers", name: "Embers", group: "shader", engine: "gl" },
  { id: "warp", name: "Warp", group: "shader", engine: "gl" },
  { id: "lasers", name: "Lasers", group: "shader", engine: "gl" },
  { id: "synthwave", name: "Synthwave", group: "shader", engine: "gl" },
  { id: "outrun", name: "Outrun", group: "shader", engine: "gl" },
  { id: "city", name: "Neon City", group: "shader", engine: "gl" },
  { id: "terrain", name: "Terrain", group: "shader", engine: "gl" },
  { id: "tunnel", name: "Grid Tunnel", group: "shader", engine: "gl" },
  { id: "planet", name: "Retro Planet", group: "shader", engine: "gl" },
  { id: "beach", name: "Sunset Beach", group: "shader", engine: "gl" },
  { id: "vapor", name: "Vaporwave", group: "shader", engine: "gl" },
  { id: "pixel", name: "8-Bit", group: "shader", engine: "gl" },
  { id: "nightdrive", name: "Night Drive", group: "shader", engine: "gl" },
  { id: "blackhole", name: "Black Hole", group: "shader", engine: "gl" },
  { id: "vortex", name: "Vortex", group: "shader", engine: "gl" },
  { id: "gooey", name: "Gooey", group: "shader", engine: "gl" },
];

/** Whether a visualizer can only draw with WebGL. */
export const needsWebGL = (v: VisualizerOption | undefined): boolean => v?.engine === "gl";

/** Maps retired/unknown ids onto a current mode. */
export function normalizeMode(id: string): string {
  if (id === "pulse") return "aurora";
  return VISUALIZERS.some((v) => v.id === id) ? id : "aurora";
}

const LAYOUT_REFRESH_MS = 100;
const GL_RESTORE_TIMEOUT_MS = 3000;
/** Beats remembered for the beat-driven shaders (matches the u_rip array size). */
const RIPPLE_SLOTS = 8;
/** Seconds a ripple is kept; the shader has faded it out well before this. */
const RIPPLE_LIFE = 4;
/** Seconds without a beat before a softer drop falls on its own. */
const RIPPLE_LULL = 1.1;

/** Frame rate while a picker covers WRLD. */
const HELD_FPS = 30;

export class Visualizer {
  private audio = new AudioEngine();
  private c2d: Canvas2DRenderer;
  private gl: GLRenderer;

  private mode = "aurora";
  private quality: Quality = "medium";
  private playing = false;
  private running = false;
  /**
   * Covered (a picker open over WRLD): still moving under the dialog's blur,
   * but at HELD_FPS, so the picker's own screens get most of the GPU.
   */
  private held = false;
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
  private artToken = 0;

  private layoutProvider: (() => VizLayout) | null = null;
  private layout: VizLayout = { focus: null, protect: [], intensity: 1 };
  private layoutAt = 0;
  /**
   * The canvases' box: where it is, read with the layout, and its size, told by
   * a ResizeObserver. Reading either every frame forced the page to lay itself
   * out early whenever something else had changed it.
   */
  private box: DOMRect | null = null;
  private size = { w: 0, h: 0 };
  private sizer: ResizeObserver | null = null;

  private prevBeat = 0;
  private drops: { born: number; angle: number; dist: number; strength: number }[] = [];
  private ripples = new Float32Array(RIPPLE_SLOTS * 4);

  constructor(canvas2d: HTMLCanvasElement, canvasGl: HTMLCanvasElement) {
    this.c2d = new Canvas2DRenderer(canvas2d);
    this.gl = new GLRenderer(canvasGl);
    this.showEngine(null);
    // Both canvases fill the host.
    const host = canvas2d.parentElement;
    if (host) {
      this.size = { w: host.clientWidth, h: host.clientHeight };
      this.sizer = new ResizeObserver(([entry]) => {
        this.size = { w: entry.contentRect.width, h: entry.contentRect.height };
        this.box = null;
      });
      this.sizer.observe(host);
    }
  }

  get glSupported(): boolean {
    return this.gl.ok;
  }

  get audioActive(): boolean {
    return this.audio.active;
  }

  get level(): number {
    return this.audio.level;
  }

  /** Boost currently applied to quiet input (1 = none). */
  get gain(): number {
    return this.audio.gain;
  }

  setBoost(boost: Boost) {
    this.audio.boost = boost;
  }

  /**
   * Runs audio analysis without drawing. The render loop only runs while
   * fullscreen is open, so without this the settings meter and boost readout
   * would freeze at whatever they were last time.
   */
  pumpAudio(dt: number) {
    if (this.running && !document.hidden && this.mode !== "none") return; // loop is doing it
    if (this.audio.active) this.audio.analyze(dt, this.playing);
  }

  enableAudio(deviceId = "loopback"): Promise<boolean> {
    return this.audio.enable(deviceId);
  }

  /** Analyses a node in the host's own graph instead of capturing (see AudioEngine.enableNode). */
  enableAudioNode(ctx: AudioContext, node: AudioNode): boolean {
    return this.audio.enableNode(ctx, node);
  }

  disableAudio() {
    this.audio.disable();
  }

  /** Draws to frames analysed elsewhere (packFrame) rather than any audio of its own (see AudioEngine.feed). */
  feedAudio(packed: Float32Array) {
    this.audio.feed(packed);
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

  setLayoutProvider(fn: () => VizLayout) {
    this.layoutProvider = fn;
  }

  setUsePalette(on: boolean) {
    this.usePalette = on;
  }

  /** Follows the live --accent (used when artwork colours are off/unavailable), or the accent given. */
  syncAccent(v = getComputedStyle(document.documentElement).getPropertyValue("--accent")) {
    if (v) this.accentPal = paletteFromAccent(parseColor(v));
  }

  /** Extracts a palette from new artwork; stale results for old tracks are dropped. */
  async setArtwork(url: string) {
    const token = ++this.artToken;
    const pal = url ? await extractPalette(url) : null;
    if (token === this.artToken) this.artPal = pal;
  }

  /** A palette worked out ahead of time, for artwork the page can't sample. */
  setArtworkPalette(pal: RGB[] | null) {
    ++this.artToken; // a setArtwork still in flight is for the previous track
    this.artPal = pal;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.layoutAt = 0;
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Slows the picture down while something covers it, and lets it go at full rate again. */
  setHeld(held: boolean) {
    this.held = held;
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.c2d.clear();
    this.gl.clear();
    this.showEngine(null);
  }

  /** Stops rendering and releases the audio taps and GL context. Unusable afterwards. */
  dispose() {
    this.stop();
    this.audio.disable();
    this.layoutProvider = null;
    this.sizer?.disconnect();
    this.gl.dispose();
  }

  private recreateGl() {
    const old = this.gl.canvas;
    const fresh = old.cloneNode(false) as HTMLCanvasElement;
    old.replaceWith(fresh);
    this.gl = new GLRenderer(fresh);
    console.warn("[viz] WebGL context not restored, recreated canvas");
  }

  private showEngine(engine: "2d" | "gl" | null) {
    this.c2d.canvas.style.display = engine === "2d" ? "block" : "none";
    this.gl.canvas.style.display = engine === "gl" ? "block" : "none";
  }

  /** Cross-fade toward the target palette so track changes melt, not snap. */
  private stepPalette(dt: number) {
    const target = this.usePalette && this.artPal ? this.artPal : this.accentPal;
    const k = 1 - Math.exp(-dt * 2.5);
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

    const q = QUALITY[this.quality];
    const fps = this.held ? Math.min(q.fps || HELD_FPS, HELD_FPS) : q.fps;
    const elapsed = now - this.lastFrame;
    if (fps > 0 && elapsed < 1000 / fps - 1) return; // frame cap
    this.lastFrame = now;
    if (document.hidden || this.mode === "none") return;

    const dt = Math.min(0.05, elapsed / 1000); // clamp after stalls
    this.time += dt;
    const frame = this.audio.analyze(dt, this.playing);
    this.flow += dt * (0.4 + frame.energy * 1.1 + frame.beat * 0.8);
    this.trackRipples(frame);
    this.stepPalette(dt);

    const host = this.c2d.canvas.parentElement;
    if (!host) return;
    if (now - this.layoutAt > LAYOUT_REFRESH_MS) {
      if (this.layoutProvider) this.layout = this.layoutProvider();
      this.box = host.getBoundingClientRect();
      this.layoutAt = now;
    }
    const box = (this.box ??= host.getBoundingClientRect());

    const opt = VISUALIZERS.find((v) => v.id === this.mode)!;
    // If the browser hasn't restored a lost context, replace the canvas: a
    // lost context is dead for good, but a fresh <canvas> gets a new one.
    if (this.gl.lostAt && now - this.gl.lostAt > GL_RESTORE_TIMEOUT_MS) this.recreateGl();
    const program = opt.engine === "gl" ? this.gl.status(this.mode) : "failed";
    // A shader still building: the last frame stays up until it can draw,
    // rather than a fallback flashing in for a moment.
    if (program === "building") return;
    // One that failed draws Aurora instead (below).
    const useGl = program === "ready";
    const dpr = window.devicePixelRatio || 1;

    if (useGl) {
      this.showEngine("gl");
      const scale = Math.min(dpr, 2) * q.glScale;
      if (!this.gl.resize(this.size.w, this.size.h, scale)) return;
      const H = this.gl.canvas.height;
      const focus = this.focusPx(box, scale, this.gl.canvas.width, H);
      this.gl.render({
        mode: this.mode,
        frame,
        pal: this.pal,
        time: this.time,
        flow: this.flow,
        focus: { x: focus.x, y: H - focus.y, r: focus.r }, // GL origin is bottom-left
        protect: this.rectsPx(box, scale).map((r) => ({
          rect: [r.x, H - (r.y + r.h), r.x + r.w, H - r.y],
          strength: r.strength,
        })),
        feather: 110 * scale,
        intensity: this.layout.intensity,
        octaves: q.octaves,
        ripples: this.ripples,
      });
    } else {
      this.showEngine("2d");
      const scale = Math.min(dpr, q.dpr);
      if (!this.c2d.resize(this.size.w, this.size.h, scale)) return;
      this.c2d.render({
        // A shader mode whose program failed falls back to something that works.
        mode: opt.engine === "gl" ? "aurora" : this.mode,
        frame,
        pal: this.pal,
        focus: this.focusPx(box, scale, this.c2d.canvas.width, this.c2d.canvas.height),
        protect: this.rectsPx(box, scale),
        feather: 90 * scale,
        intensity: this.layout.intensity,
        q,
        time: this.time,
        dt,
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
    const onset = frame.beat > this.prevBeat + 0.3;
    // Beats only come from bass onsets, so an intro or breakdown with no low
    // end would leave the pond still. After a pause a softer drop falls anyway.
    const last = this.drops.length ? this.drops[this.drops.length - 1].born : -Infinity;
    if (onset || (this.playing && this.time - last > RIPPLE_LULL)) {
      this.drops.push({
        born: this.time,
        angle: Math.random() * Math.PI * 2,
        dist: 0.9 + Math.random() * 0.5,
        strength: onset ? Math.min(1.3, 0.45 + frame.bass * 0.9) : 0.3 + frame.energy * 0.6,
      });
      if (this.drops.length > RIPPLE_SLOTS) this.drops.shift();
    }
    this.prevBeat = frame.beat;
    while (this.drops.length && this.time - this.drops[0].born > RIPPLE_LIFE) this.drops.shift();
    this.ripples.fill(0); // unused slots have zero strength
    this.drops.forEach((d, i) => this.ripples.set([d.angle, d.dist, this.time - d.born, d.strength], i * 4));
  }

  /** Cover centre in canvas px, or screen centre when there's no artwork shown. */
  private focusPx(box: DOMRect, scale: number, w: number, h: number) {
    const f = this.layout.focus;
    if (!f) return { x: w / 2, y: h / 2, r: Math.min(w, h) * 0.17 };
    return { x: (f.x - box.left) * scale, y: (f.y - box.top) * scale, r: f.r * scale };
  }

  private rectsPx(box: DOMRect, scale: number): PxRect[] {
    return this.layout.protect.map((r) => ({
      x: (r.x - box.left) * scale,
      y: (r.y - box.top) * scale,
      w: r.w * scale,
      h: r.h * scale,
      strength: r.strength,
    }));
  }
}
