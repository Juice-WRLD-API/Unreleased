// "Open the song editor on this field": a song page's missing facts link
// straight to the box that fills them in. The field waits here until the
// editor has loaded the song, then the editor scrolls to it and focuses it.
// Editor rows carry `data-edit-field="<api field name>"`.

let pending: { field: string; songId: number } | null = null

/** Ask the editor to focus `field` once it has `songId` loaded (null clears). */
export function requestEditorField(field: string | null, songId: number): void {
  pending = field ? { field, songId } : null
}

/** The field waiting for this song, once; null when there is none. */
export function takeEditorField(songId: number): string | null {
  if (!pending || pending.songId !== songId) return null
  const { field } = pending
  pending = null
  return field
}

/** Scroll to the field's box and put the cursor in it. False when it isn't on the page. */
export function focusEditorFieldBox(field: string, root: ParentNode = document): boolean {
  const box = root.querySelector<HTMLElement>(`[data-edit-field="${CSS.escape(field)}"]`)
  if (!box) return false
  const input = box.matches('textarea, input') ? box : box.querySelector<HTMLElement>('textarea, input')
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  box.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  input?.focus({ preventScroll: true })
  return true
}
