import { VizCore, VIZ_CORE_CALLS, type VizCoreCall } from "./core";

// The visualizer's drawing, off the page's main thread (see Visualizer in
// index.ts, which starts this and feeds it). Both canvases arrive as
// OffscreenCanvases; what each frame needs (audio frames, layout, palette)
// comes in as messages, and the scene keeps drawing from the last of each
// while the page is busy.

export type ToWorker =
  | { t: "init"; c2d: OffscreenCanvas; gl: OffscreenCanvas }
  | { t: "call"; fn: VizCoreCall; args: unknown[] }
  | { t: "gl"; canvas: OffscreenCanvas };

export type FromWorker =
  | { t: "ready"; gl: boolean }
  | { t: "engine"; engine: "2d" | "gl" | null }
  | { t: "fresh-gl" };

const scope = self as unknown as {
  postMessage(m: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

const allowed = new Set<string>(VIZ_CORE_CALLS);
let core: VizCore | null = null;

scope.onmessage = (e) => {
  const m = e.data;
  if (m.t === "init") {
    core = new VizCore(m.c2d, m.gl, {
      showEngine: (engine) => scope.postMessage({ t: "engine", engine }),
      freshGlCanvas: () => scope.postMessage({ t: "fresh-gl" }),
    });
    scope.postMessage({ t: "ready", gl: core.glOk });
  } else if (m.t === "gl") {
    core?.setGlCanvas(m.canvas);
  } else if (m.t === "call" && core && allowed.has(m.fn)) {
    (core[m.fn] as (...a: unknown[]) => void)(...m.args);
  }
};
