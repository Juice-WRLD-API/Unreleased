import { AudioEngine, listAudioInputs, packFrame, PACKED_LENGTH, type Boost } from "./audio";
import { VizCore, frameCap, type VizCoreCall, type VizCoreHost } from "./core";
import { EDGE_PREFIX, VISUALIZERS, needsWebGL, normalizeMode, type VisualizerOption } from "./modes";
import { extractPalette, glowColors, paletteFromAccent, parseColor, shadesOf } from "./palette";
import type { Quality, RGB, VizLayout } from "./types";
import type { FromWorker, ToWorker } from "./worker";

export { listAudioInputs, EDGE_PREFIX, VISUALIZERS, needsWebGL, normalizeMode };
export type { Boost, Quality, VizLayout, VisualizerOption };

const LAYOUT_REFRESH_MS = 100;

export interface VisualizerOptions {
  /**
   * Draw in a worker on OffscreenCanvases, so the scene keeps moving while the
   * page's main thread is busy (a view mounting froze it for ~70 ms on every
   * page switch under the WRLD skin). Where that can't run, it draws here.
   */
  offThread?: boolean;
}

const OFF_THREAD_OK =
  typeof Worker !== "undefined" &&
  typeof OffscreenCanvas !== "undefined" &&
  typeof HTMLCanvasElement !== "undefined" &&
  "transferControlToOffscreen" in HTMLCanvasElement.prototype;

/** Calls whose last arguments are the core's state, replayed if the worker has to be dropped. */
const STATE_CALLS = new Set<VizCoreCall>([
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
]);

let glProbe: boolean | null = null;
/** Whether WebGL works at all here, for a worker that hasn't said yet. */
function probeGl(): boolean {
  if (glProbe !== null) return glProbe;
  try {
    const gl = new OffscreenCanvas(1, 1).getContext("webgl");
    glProbe = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    glProbe = false;
  }
  return glProbe;
}

/**
 * The visualizer as the page sees it. It owns what needs the page (the audio
 * taps, the layout, the canvases' box, artwork sampling, the accent) and
 * passes the results to the drawing core (core.ts), which runs here or in a
 * worker (`offThread`).
 */
export class Visualizer {
  private audio = new AudioEngine();
  private core: VizCore | null = null;
  private worker: Worker | null = null;
  /** What the worker's GL context said, once it has. */
  private workerGl: boolean | null = null;
  private coreHost: VizCoreHost = {
    showEngine: (engine) => this.showEngine(engine),
    freshGlCanvas: () => this.freshGlCanvas(),
  };
  private last = new Map<VizCoreCall, unknown[]>();
  private glowHeard: ((colors: string[]) => void) | null = null;

  private mode = "aurora";
  private quality: Quality = "medium";
  private held = false;
  private playing = false;
  private running = false;
  private raf = 0;
  private lastAnalysed = 0;
  private packed = new Float32Array(PACKED_LENGTH);

  private layoutProvider: (() => VizLayout) | null = null;
  private layoutAt = 0;
  private freshLayout = false;
  private size = { w: 0, h: 0 };
  private dpr = 1;
  /**
   * The canvases' size, told by a ResizeObserver, and their box, read with the
   * layout. Reading either every frame forced the page to lay itself out early
   * whenever something else had changed it.
   */
  private sizer: ResizeObserver | null = null;
  private artToken = 0;

  constructor(
    private canvas2d: HTMLCanvasElement,
    private canvasGl: HTMLCanvasElement,
    opts: VisualizerOptions = {},
  ) {
    this.showEngine(null);
    if (opts.offThread && OFF_THREAD_OK) this.startWorker();
    if (!this.worker) this.core = new VizCore(canvas2d, canvasGl, this.coreHost, this.audio);

    // Both canvases fill the host.
    const host = canvas2d.parentElement;
    this.dpr = window.devicePixelRatio || 1;
    if (host) {
      this.setSize(host.clientWidth, host.clientHeight);
      this.sizer = new ResizeObserver(([entry]) => this.setSize(entry.contentRect.width, entry.contentRect.height));
      this.sizer.observe(host);
    }
    this.call("setHidden", document.hidden);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  get glSupported(): boolean {
    return this.core ? this.core.glOk : (this.workerGl ?? probeGl());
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
    this.call("feedAudio", packed);
  }

  setMode(mode: string) {
    this.mode = normalizeMode(mode);
    this.call("setMode", this.mode);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.call("setQuality", q);
  }

  setPlaying(playing: boolean) {
    this.playing = playing;
    this.call("setPlaying", playing);
  }

  setLayoutProvider(fn: () => VizLayout) {
    if (fn === this.layoutProvider) return;
    // A new provider's text areas fade in instead of cutting in.
    if (this.layoutProvider) this.freshLayout = true;
    this.layoutProvider = fn;
    this.layoutAt = 0;
  }

  setUsePalette(on: boolean) {
    this.call("setUsePalette", on);
  }

  /** Follows the live --accent (used when artwork colours are off/unavailable), or the accent given. */
  syncAccent(v = getComputedStyle(document.documentElement).getPropertyValue("--accent")) {
    if (v) this.call("setAccentPalette", paletteFromAccent(parseColor(v)));
  }

  /** Extracts a palette from new artwork; stale results for old tracks are dropped. */
  async setArtwork(url: string) {
    const token = ++this.artToken;
    const pal = url ? await extractPalette(url) : null;
    if (token === this.artToken) this.call("setArtPalette", pal);
  }

  /** A palette worked out ahead of time, for artwork the page can't sample. */
  setArtworkPalette(pal: RGB[] | null) {
    ++this.artToken; // a setArtwork still in flight is for the previous track
    this.call("setArtPalette", pal);
  }

  /** A lyric slamming in: the scene jumps as on a beat. */
  hit(strength: number) {
    this.call("hit", strength);
  }

  /** The scene in one colour for a moment, then back to its own. */
  tint(color: string, seconds: number) {
    this.call("tint", shadesOf(parseColor(color)), seconds);
  }

  /** The song dropping: the scene flashes and surges, then settles. */
  surge() {
    this.call("surge");
  }

  /** The lights going down: the scene dims for `seconds`, then comes back. */
  dim(seconds: number) {
    this.call("dim", seconds);
  }

  /** The scene going `rate` times as fast for `seconds`, then as it usually does. */
  pace(rate: number, seconds: number) {
    this.call("pace", rate, seconds);
  }

  /** Tells `fn` the scene's own colours (hex, bright enough to glow), now and as they change, until the returned function is called. */
  onGlow(fn: (colors: string[]) => void): () => void {
    this.glowHeard = fn;
    fn(this.glow);
    return () => {
      if (this.glowHeard === fn) this.glowHeard = null;
    };
  }

  /** The palette the core is heading for, as its stepPalette picks it (a passing tint left out). */
  private get glow(): string[] {
    const last = (fn: VizCoreCall) => this.last.get(fn)?.[0];
    const art = last("setUsePalette") === false ? null : (last("setArtPalette") as RGB[] | null | undefined);
    const pal = art ?? (last("setAccentPalette") as RGB[] | undefined);
    return pal ? glowColors(pal) : [];
  }

  start() {
    if (this.running) return;
    this.running = true;
    // The core draws nothing until it has a box, so it gets one now.
    this.measure();
    this.layoutAt = performance.now();
    this.lastAnalysed = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    this.call("start");
  }

  /** Slows the picture down while something covers it, and lets it go at full rate again. */
  setHeld(held: boolean) {
    this.held = held;
    this.call("setHeld", held);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.call("stop");
  }

  /** Stops rendering and releases the audio taps and GL context. Unusable afterwards. */
  dispose() {
    this.stop();
    this.audio.disable();
    this.layoutProvider = null;
    this.sizer?.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    if (this.worker) {
      this.worker.terminate(); // its GL context goes with it
      this.worker = null;
    } else {
      this.core?.dispose();
    }
  }

  private onVisibility = () => this.call("setHidden", document.hidden);

  private setSize(w: number, h: number) {
    this.size = { w, h };
    this.call("setSize", w, h, this.dpr);
  }

  /** Runs a core method here, or posts it to the worker. */
  private call(fn: VizCoreCall, ...args: unknown[]) {
    if (STATE_CALLS.has(fn)) this.last.set(fn, args);
    if (this.glowHeard && (fn === "setUsePalette" || fn === "setAccentPalette" || fn === "setArtPalette")) this.glowHeard(this.glow);
    if (this.core) (this.core[fn] as (...a: unknown[]) => void)(...args);
    else this.post({ t: "call", fn, args });
  }

  private post(m: ToWorker, transfer: Transferable[] = []) {
    this.worker?.postMessage(m, transfer);
  }

  /**
   * The page's share of each frame: the layout and box every LAYOUT_REFRESH_MS,
   * and with the core in the worker, the audio analysis (the analysers live in
   * the page's audio graph) at the core's frame rate.
   */
  private tick = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    if (document.hidden || this.mode === "none") return;
    if (now - this.layoutAt > LAYOUT_REFRESH_MS) {
      this.measure();
      this.layoutAt = now;
    }
    if (!this.worker || !this.audio.active) return;
    const fps = frameCap(this.quality, this.held);
    const elapsed = now - this.lastAnalysed;
    if (fps > 0 && elapsed < 1000 / fps - 1) return;
    this.lastAnalysed = now;
    const frame = this.audio.analyze(Math.min(0.05, elapsed / 1000), this.playing);
    this.post({ t: "call", fn: "feedAudio", args: [packFrame(frame, this.packed)] });
  };

  private measure() {
    const host = this.canvas2d.parentElement;
    if (!host) return;
    if (this.layoutProvider) {
      this.call("setLayout", this.layoutProvider(), this.freshLayout);
      this.freshLayout = false;
    }
    const r = host.getBoundingClientRect();
    this.call("setBox", { left: r.left, top: r.top, width: r.width, height: r.height });
    const dpr = window.devicePixelRatio || 1;
    if (dpr !== this.dpr) {
      this.dpr = dpr;
      this.setSize(this.size.w, this.size.h);
    }
  }

  private showEngine(engine: "2d" | "gl" | null) {
    this.canvas2d.style.display = engine === "2d" ? "block" : "none";
    this.canvasGl.style.display = engine === "gl" ? "block" : "none";
  }

  /** A lost GL context never came back: a fresh <canvas> gets a new one. */
  private freshGlCanvas() {
    const fresh = this.replaceCanvas(this.canvasGl);
    this.canvasGl = fresh;
    if (this.core) {
      this.core.setGlCanvas(fresh);
    } else {
      const off = fresh.transferControlToOffscreen();
      this.post({ t: "gl", canvas: off }, [off]);
    }
  }

  private replaceCanvas(old: HTMLCanvasElement): HTMLCanvasElement {
    const fresh = old.cloneNode(false) as HTMLCanvasElement;
    old.replaceWith(fresh);
    return fresh;
  }

  private startWorker() {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "visualizer" });
    } catch (e) {
      console.warn("[viz] worker unavailable, drawing on the page", e);
      return;
    }
    let c2d: OffscreenCanvas;
    let gl: OffscreenCanvas;
    try {
      c2d = this.canvas2d.transferControlToOffscreen();
      gl = this.canvasGl.transferControlToOffscreen();
    } catch (e) {
      worker.terminate();
      console.warn("[viz] OffscreenCanvas unavailable, drawing on the page", e);
      return;
    }
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.t === "ready") this.workerGl = m.gl;
      else if (m.t === "engine") this.showEngine(m.engine);
      else if (m.t === "fresh-gl") this.freshGlCanvas();
    };
    // The script didn't load, or the core threw: draw on the page instead.
    worker.onerror = (e) => {
      console.warn("[viz] worker failed, drawing on the page", e.message);
      this.dropWorker();
    };
    this.worker = worker;
    this.post({ t: "init", c2d, gl }, [c2d, gl]);
  }

  /** Moves drawing back to the page: new canvases (the old ones belong to the worker) and the core's state replayed. */
  private dropWorker() {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.canvas2d = this.replaceCanvas(this.canvas2d);
    this.canvasGl = this.replaceCanvas(this.canvasGl);
    this.showEngine(null);
    const core = new VizCore(this.canvas2d, this.canvasGl, this.coreHost, this.audio);
    this.core = core;
    for (const [fn, args] of this.last) (core[fn] as (...a: unknown[]) => void)(...args);
    if (this.running) core.start();
  }
}
