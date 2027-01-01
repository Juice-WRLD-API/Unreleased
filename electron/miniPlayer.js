// The mini player's sizes, and where its window goes. Kept apart from main.js so they can be tested.

// Its control bar alone. Must match .mini-dock's height in the renderer's index.css.
const COMPACT_HEIGHT = 160
// With the lyrics or the queue above the bar.
const EXPANDED_HEIGHT = 480
const EXPANDED_MIN_HEIGHT = 360

const clamp = (n, min, max) => Math.max(min, Math.min(max, n))

/** `bounds` moved as little as it takes to be all on `area` (a display's work area).
 *  @param {{ x: number, y: number, width: number, height: number }} bounds
 *  @param {{ x: number, y: number, width: number, height: number }} area */
function keepOn(bounds, area) {
  const width = Math.min(bounds.width, area.width), height = Math.min(bounds.height, area.height)
  return {
    x: Math.round(clamp(bounds.x, area.x, area.x + area.width - width)),
    y: Math.round(clamp(bounds.y, area.y, area.y + area.height - height)),
    width, height,
  }
}

/** The height it opens its lyrics or queue at: the one it was last left at, else the standard one.
 *  @param {{ expandedHeight?: unknown } | null | undefined} saved */
function expandedHeight(saved) {
  const h = saved?.expandedHeight
  return typeof h === 'number' && Number.isFinite(h) ? Math.max(Math.round(h), EXPANDED_MIN_HEIGHT) : EXPANDED_HEIGHT
}

/** The window's bounds as what's above the bar opens or closes. The bar is at the bottom and stays where it is
 *  on the screen, unless there isn't the room above it.
 *  @param {{ x: number, y: number, width: number, height: number }} bounds
 *  @param {number} height
 *  @param {{ x: number, y: number, width: number, height: number }} area */
function resized(bounds, height, area) {
  return keepOn({ ...bounds, y: bounds.y + bounds.height - height, height }, area)
}

module.exports = { COMPACT_HEIGHT, EXPANDED_HEIGHT, EXPANDED_MIN_HEIGHT, keepOn, expandedHeight, resized }
