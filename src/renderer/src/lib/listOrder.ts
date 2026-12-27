// Moving and putting back things in a list that is kept as ids. Imports nothing.

/** `moving` (in the order they stand now) goes next to `target`: after it or before it. */
export function moveIds<T>(ids: T[], moving: ReadonlySet<T>, target: T, after: boolean): T[] {
  if (moving.has(target) || !ids.includes(target)) return ids
  const rest = ids.filter((id) => !moving.has(id))
  rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, ...ids.filter((id) => moving.has(id)))
  return rest.every((id, i) => id === ids[i]) ? ids : rest
}

/** Puts `gone` back into `now` where each stood in `before`, whatever has happened to the list since. */
export function putBack<T>(now: T[], before: T[], gone: ReadonlySet<T>): T[] {
  const next = [...now]
  before.forEach((id, i) => {
    if (!gone.has(id) || next.includes(id)) return
    // Behind the nearest one ahead of it that is still there.
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const k = next.indexOf(before[j])
      if (k >= 0) { at = k + 1; break }
    }
    next.splice(at, 0, id)
  })
  return next
}
