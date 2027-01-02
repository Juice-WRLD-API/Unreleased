// Dates as text for lists. `toLocaleDateString` with options builds a new
// formatter on every call (about 45 µs, 15 times a kept one's cost), which
// a grid of cards feels while it scrolls. This keeps one per set of options.

const kept = new Map<string, Intl.DateTimeFormat>()

export function dateText(at: Date | number | string, options: Intl.DateTimeFormatOptions, locale?: string): string {
  const key = `${locale ?? ''}|${JSON.stringify(options)}`
  let format = kept.get(key)
  if (!format) kept.set(key, format = new Intl.DateTimeFormat(locale, options))
  const date = at instanceof Date ? at : new Date(at)
  return Number.isNaN(date.getTime()) ? '' : format.format(date)
}

/** "Dec 26, 2026" */
export const dayText = (at: Date | number | string, locale?: string): string => dateText(at, { year: 'numeric', month: 'short', day: 'numeric' }, locale)
