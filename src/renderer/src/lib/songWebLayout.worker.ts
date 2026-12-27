// Lays out the song web (SongWebView) off the main thread. Each era gets a disc
// sized by its songs, and the discs are packed side by side in rough order of
// time. Inside its disc a force layout pulls linked songs together and pushes
// near ones apart. Three links in four run between eras (a shared key or tempo
// says little), so those barely pull: at full strength they drag every era into
// one ball. Deterministic for one graph, so a cached layout (by the graph's
// hash) matches a fresh one.

export interface LayoutRequest {
  /** Era index per node (-1 for none). */
  eras: Int16Array
  eraCount: number
  /** Flat [a, b, a, b, ...] node indexes. */
  links: Uint32Array
  weights: Float32Array
  iterations?: number
}

export type LayoutMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; positions: Float32Array }

const ctx = self as unknown as {
  postMessage: (m: LayoutMessage, transfer?: Transferable[]) => void
  onmessage: ((e: MessageEvent<LayoutRequest>) => void) | null
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Room for `songs` songs at the spacing the repulsion settles at. */
const discRadius = (songs: number): number => 16 + Math.sqrt(songs) * 9.4

// Discs in the order of the eras, left to right, pulled into a wide pack (the
// map's box is wide) and pushed off each other. LABEL leaves room for a name
// between neighbours.
const LABEL = 26
function packEras(size: Int32Array): { x: Float32Array; y: Float32Array; r: Float32Array } {
  const all = [...size.keys()].filter((e) => size[e] > 0)
  const x = new Float32Array(size.length), y = new Float32Array(size.length), r = new Float32Array(size.length)
  all.forEach((e, i) => {
    r[e] = discRadius(size[e])
    x[e] = (i / Math.max(1, all.length - 1) - 0.5) * 2000
    y[e] = (i % 2 ? 1 : -1) * 160
  })
  const rounds = 900
  for (let it = 0; it < rounds; it++) {
    const pull = it < rounds - 200 ? 1 : 0
    for (const e of all) { x[e] *= 1 - 0.006 * pull; y[e] *= 1 - 0.022 * pull }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j]
        const dx = x[b] - x[a], dy = y[b] - y[a]
        const d = Math.sqrt(dx * dx + dy * dy) || 1
        const over = r[a] + r[b] + LABEL - d
        if (over <= 0) continue
        // The bigger disc gives way less.
        const share = (r[b] * r[b]) / (r[a] * r[a] + r[b] * r[b])
        const ux = dx / d, uy = dy / d
        x[a] -= ux * over * share * 0.6; y[a] -= uy * over * share * 0.6
        x[b] += ux * over * (1 - share) * 0.6; y[b] += uy * over * (1 - share) * 0.6
      }
    }
  }
  return { x, y, r }
}

function layout(req: LayoutRequest): Float32Array {
  const n = req.eras.length
  const iterations = req.iterations ?? 260
  const pos = new Float32Array(n * 2)
  const vel = new Float32Array(n * 2)
  const rand = rng(n * 7919 + req.links.length)

  const eraCount = Math.max(1, req.eraCount)
  const eraOf = (i: number): number => (req.eras[i] < 0 ? eraCount : req.eras[i])
  const size = new Int32Array(eraCount + 1)
  for (let i = 0; i < n; i++) size[eraOf(i)]++
  const discs = packEras(size)
  // A sunflower fills each disc evenly to start from.
  const placed = new Int32Array(eraCount + 1)
  for (let i = 0; i < n; i++) {
    const e = eraOf(i)
    const k = placed[e]++
    const a = k * 2.39996 + rand() * 0.4
    const r = Math.sqrt((k + 0.5) / size[e]) * discs.r[e] * 0.92
    pos[i * 2] = discs.x[e] + Math.cos(a) * r
    pos[i * 2 + 1] = discs.y[e] + Math.sin(a) * r
  }

  const links = req.links
  const weights = req.weights
  // A song with many links is pulled no harder than one with few.
  const inside = new Float32Array(n), outside = new Float32Array(n)
  for (let l = 0; l < weights.length; l++) {
    const a = links[l * 2], b = links[l * 2 + 1]
    const count = eraOf(a) === eraOf(b) ? inside : outside
    count[a]++; count[b]++
  }

  const reach = 30 // repulsion only within this distance
  const cell = reach
  const linkLen = 20
  const head = new Map<number, number>()
  const next = new Int32Array(n)
  const key = (cx: number, cy: number): number => (cx + 4096) * 8192 + (cy + 4096)

  for (let it = 0; it < iterations; it++) {
    const cool = 1 - it / iterations
    const step = 0.08 + 0.9 * cool

    // Grid for neighbour lookups.
    head.clear()
    for (let i = 0; i < n; i++) {
      const k = key(Math.floor(pos[i * 2] / cell), Math.floor(pos[i * 2 + 1] / cell))
      next[i] = head.get(k) ?? -1
      head.set(k, i)
    }
    // Repulsion between nearby songs.
    for (let i = 0; i < n; i++) {
      const x = pos[i * 2], y = pos[i * 2 + 1]
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          let j = head.get(key(cx + dx, cy + dy)) ?? -1
          while (j >= 0) {
            if (j > i) {
              let ddx = x - pos[j * 2], ddy = y - pos[j * 2 + 1]
              let d2 = ddx * ddx + ddy * ddy
              if (d2 < 0.01) { ddx = rand() - 0.5; ddy = rand() - 0.5; d2 = 0.5 }
              if (d2 < reach * reach) {
                const d = Math.sqrt(d2)
                const f = ((reach - d) / reach) * 2.2
                const fx = (ddx / d) * f, fy = (ddy / d) * f
                vel[i * 2] += fx; vel[i * 2 + 1] += fy
                vel[j * 2] -= fx; vel[j * 2 + 1] -= fy
              }
            }
            j = next[j]
          }
        }
      }
    }
    // Links pull toward a resting length.
    for (let l = 0; l < weights.length; l++) {
      const a = links[l * 2], b = links[l * 2 + 1]
      const same = eraOf(a) === eraOf(b)
      const ddx = pos[b * 2] - pos[a * 2], ddy = pos[b * 2 + 1] - pos[a * 2 + 1]
      const d = Math.sqrt(ddx * ddx + ddy * ddy) || 1
      const count = same ? inside : outside
      const f = ((d - linkLen) / d) * (same ? 0.16 : 0.0012) * (0.4 + weights[l]) / Math.min(count[a], count[b])
      vel[a * 2] += ddx * f; vel[a * 2 + 1] += ddy * f
      vel[b * 2] -= ddx * f; vel[b * 2 + 1] -= ddy * f
    }
    // A light pull to the disc's middle, a firm one back over its edge.
    for (let i = 0; i < n; i++) {
      const e = eraOf(i)
      const ddx = discs.x[e] - pos[i * 2], ddy = discs.y[e] - pos[i * 2 + 1]
      const d = Math.sqrt(ddx * ddx + ddy * ddy) || 1
      const f = 0.004 + (d > discs.r[e] ? ((d - discs.r[e]) / d) * 0.25 : 0)
      vel[i * 2] += ddx * f
      vel[i * 2 + 1] += ddy * f
    }
    for (let i = 0; i < n * 2; i++) {
      const v = Math.max(-12, Math.min(12, vel[i])) * step
      pos[i] += v
      vel[i] *= 0.55
    }
    if (it % 20 === 0) ctx.postMessage({ type: 'progress', done: it, total: iterations })
  }
  return pos
}

ctx.onmessage = (e) => {
  const positions = layout(e.data)
  ctx.postMessage({ type: 'done', positions }, [positions.buffer])
}
