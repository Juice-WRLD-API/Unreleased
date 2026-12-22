// Where the lyric note button goes on a Karaoke row. Shared by WRLD (LyricStageView) and the player widget.

const GAP = 4

/** The button's top left inside `box`: just after the row's last word or, when that would run past the edge, in the
 *  gap under the row's right end. Never over the words: the row's own box is as wide as the column, not the text. */
export function noteSpotOnRow(row: HTMLElement, box: DOMRect, bw: number, bh: number): { x: number; y: number } {
  const r = row.getBoundingClientRect()
  // The row is drawn scaled; its numbers are in its own unscaled pixels.
  const scale = row.offsetWidth ? r.width / row.offsetWidth : 1
  const at = (name: string): number => (Number(row.dataset[name]) || 0) * scale
  const left = r.left - box.left, top = r.top - box.top
  const x = left + at('textEnd') + GAP, most = box.width - bw - GAP
  if (x <= most) return { x, y: top + at('lastRow') - bh / 2 }
  return { x: most, y: top + at('rowGap') - bh / 2 }
}
