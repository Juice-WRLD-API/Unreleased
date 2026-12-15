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
