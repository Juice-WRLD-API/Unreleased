// Lays out the song web (SongWebView) off the main thread: a force layout
// seeded by era clusters. Eras start on a ring, each song near its era, then
// links pull related songs together, nearby songs push apart (only within a
// grid cell's reach, so it stays fast at ~2,800 songs), and a pull toward the
// song's own era keeps the clusters readable. Deterministic for one graph, so
// a cached layout (by the graph's hash) matches a fresh one.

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

function layout(req: LayoutRequest): Float32Array {
  const n = req.eras.length
  const iterations = req.iterations ?? 260
  const pos = new Float32Array(n * 2)
  const vel = new Float32Array(n * 2)
  const rand = rng(n * 7919 + req.links.length)

  // Era centres on a ring (a spiral past 12 eras, so neighbours don't crowd).
  const eraCount = Math.max(1, req.eraCount)
  const size = new Int32Array(eraCount + 1)
  for (let i = 0; i < n; i++) size[req.eras[i] < 0 ? eraCount : req.eras[i]]++
  const centres = new Float32Array((eraCount + 1) * 2)
  for (let e = 0; e <= eraCount; e++) {
    const a = (e / (eraCount + 1)) * Math.PI * 2 - Math.PI / 2
    const r = 520 + (e % 2) * 140
    centres[e * 2] = Math.cos(a) * r
    centres[e * 2 + 1] = Math.sin(a) * r
  }
  const eraOf = (i: number): number => (req.eras[i] < 0 ? eraCount : req.eras[i])
  for (let i = 0; i < n; i++) {
    const e = eraOf(i)
    const spread = 30 + Math.sqrt(size[e]) * 6
    const a = rand() * Math.PI * 2
    const r = Math.sqrt(rand()) * spread
    pos[i * 2] = centres[e * 2] + Math.cos(a) * r
    pos[i * 2 + 1] = centres[e * 2 + 1] + Math.sin(a) * r
  }

  const reach = 34 // repulsion only within this distance
  const cell = reach
  const linkLen = 26
  const links = req.links
  const weights = req.weights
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
      const ddx = pos[b * 2] - pos[a * 2], ddy = pos[b * 2 + 1] - pos[a * 2 + 1]
      const d = Math.sqrt(ddx * ddx + ddy * ddy) || 1
      const f = ((d - linkLen) / d) * 0.012 * (0.4 + weights[l])
      vel[a * 2] += ddx * f; vel[a * 2 + 1] += ddy * f
      vel[b * 2] -= ddx * f; vel[b * 2 + 1] -= ddy * f
    }
    // Pull toward the era centre keeps clusters apart.
    for (let i = 0; i < n; i++) {
      const e = eraOf(i)
      vel[i * 2] += (centres[e * 2] - pos[i * 2]) * 0.006
      vel[i * 2 + 1] += (centres[e * 2 + 1] - pos[i * 2 + 1]) * 0.006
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
