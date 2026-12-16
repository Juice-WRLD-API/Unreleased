import { CSSProperties, ReactEventHandler, SyntheticEvent, useEffect, useState } from 'react'
import { coverCrossOrigin, fullCoverUrl, hasSmallCoverVariant, smallCoverUrl } from '../lib/juicewrldApi'
import { imageLoadAttrs, markImageLoaded } from '../lib/loadedImages'

interface Props {
  src: string | null | undefined
  alt?: string
  className?: string
  onError?: ReactEventHandler<HTMLImageElement>
  /** For long unwindowed grids: the <img> loads lazily, and the full copy
   *  waits until the placeholder has shown rather than preloading at once. */
  lazy?: boolean
}

// A cover drawn large enough to need the full-size image, but loaded in two
// steps: the API's degraded 128x128 variant paints almost immediately (~3KB),
// then the full ~1MB original replaces it once it arrives. The user sees art on
// the first frame after a track change instead of an empty box for as long as
// the big PNG takes.
//
// For URLs with no degraded variant (site assets, local files, data URLs) this
// is just an <img> - one load, no placeholder step.
//
// Module-level (not component state) so it survives the component unmounting
// and remounting - e.g. leaving and reentering the WRLD tab, which tears down
// this component entirely. Without it, a cover that already loaded full-res
// once would replay the low-res placeholder every time WRLD remounts, even
// though the browser already has the full image cached.
const fullyLoadedSrcs = new Set<string>()

export function ProgressiveCover(props: Props): JSX.Element | null {
  // Keyed per cover so a track change mounts a fresh element (and a fresh set
  // of failed attempts) instead of reusing one that would hold the last song's
  // art on screen until the placeholder decodes. The key is the cover, not
  // what's showing, so the placeholder→full swap within one song still reuses
  // the element.
  return <Progressive key={props.src ?? ''} {...props} />
}

function Progressive({ src: rawSrc, alt = '', className = '', onError, lazy = false }: Props): JSX.Element | null {
  // The full step goes through the size cap; the placeholder is derived from
  // the raw URL since `small` is a /files/download/ param.
  const src = fullCoverUrl(rawSrc)
  const placeholder = hasSmallCoverVariant(rawSrc) ? smallCoverUrl(rawSrc) : undefined
  const [fullLoaded, setFullLoaded] = useState(!!src && fullyLoadedSrcs.has(src))
  const [shown, setShown] = useState(!lazy)

  useEffect(() => {
    if (!src || !placeholder || fullyLoadedSrcs.has(src) || !shown) return
    // Preloading in an off-DOM Image (rather than swapping the <img> src and
    // waiting) keeps the placeholder painted until the full copy is decoded -
    // swapping src directly blanks the element while the new one loads.
    const img = new Image()
    let cancelled = false
    const swap = (): void => {
      fullyLoadedSrcs.add(src)
      markImageLoaded(src)
      if (!cancelled) setFullLoaded(true)
    }
    // Decoded before the swap, off the main thread. Swapping on load alone
    // left the decode to the paint - with decoding="sync", since the copy now
    // counts as seen - so a 1024px cover decoded mid-frame a moment after every
    // skip (a visible hitch in WRLD).
    img.decoding = 'async'
    img.crossOrigin = coverCrossOrigin(src) ?? null
    img.onload = () => { if (!cancelled) img.decode().then(swap, swap) }
    // A failed full load is not an error state: the placeholder is a perfectly
    // good cover, so leave it up and let the caller's onError stay unfired.
    img.src = src
    return () => { cancelled = true; img.onload = null }
  }, [src, placeholder, shown])

  if (!src) return null
  // The API's resize endpoints fail intermittently on covers that are fine, so
  // if what's showing errors, step through the other variants before giving up.
  return (
    <FallbackImg
      sources={fullLoaded ? [src, placeholder] : [placeholder, src]}
      alt={alt}
      className={className}
      onError={onError}
      lazy={lazy}
      onLoad={lazy ? () => setShown(true) : undefined}
    />
  )
}

/** An <img> that, when a source fails to load, moves on to the next one and
 *  only reports onError once every source has failed. Callers that hide the
 *  cover on error otherwise lose it for the whole track to one flaky 500.
 *
 *  A raw /files/download/ image is never one of the tries: it goes through the
 *  1024px cap (fullCoverUrl) like every other full-size cover, since a custom
 *  cover's original can be a 20MB+ PNG - falling back to that whenever
 *  `small=1` flaked turned a ~5KB request into the whole file. */
const COVER_RETRY_MS = 2500

function retryCoverUrl(url: string): string {
  if (!/^https?:/i.test(url)) return url
  return `${url}${url.includes('?') ? '&' : '?'}retry=1`
}

export function FallbackImg({ sources, alt = '', className, style, onError, lazy = false, onLoad, stallMs }: {
  sources: (string | null | undefined)[]
  alt?: string
  className?: string
  style?: CSSProperties
  onError?: ReactEventHandler<HTMLImageElement>
  lazy?: boolean
  onLoad?: () => void
  /** Move on to the next source when this one hasn't loaded by then. A request
   *  the API never answers fires neither load nor error, and a cover waiting
   *  on it stays blank for the whole song. Leave unset for lazy images. */
  stallMs?: number
}): JSX.Element | null {
  const [failed, setFailed] = useState<string[]>([])
  const [loaded, setLoaded] = useState<string | null>(null)
  // A busy server turns a cover away (503) when too many are being resized at
  // once, so the last source gets one more try a moment later.
  const [retried, setRetried] = useState(false)
  const sourceKey = sources.join('\n')
  useEffect(() => { setRetried(false) }, [sourceKey])
  const remaining = [...new Set(sources.map(fullCoverUrl).filter((s): s is string => !!s)
    .map((s) => (retried ? retryCoverUrl(s) : s)).filter((s) => !failed.includes(s)))]
  const showing = remaining[0]
  const hasNext = remaining.length > 1
  const canRetry = !retried && sources.some((s) => !!s && /^https?:/i.test(s))
  useEffect(() => {
    if (!stallMs || !showing || !hasNext || loaded === showing) return
    const t = setTimeout(() => setFailed((f) => (f.includes(showing) ? f : [...f, showing])), stallMs)
    return () => clearTimeout(t)
  }, [stallMs, showing, hasNext, loaded])
  useEffect(() => {
    if (showing || !canRetry) return
    const t = setTimeout(() => { setRetried(true); setFailed([]) }, COVER_RETRY_MS)
    return () => clearTimeout(t)
  }, [showing, canRetry])
  if (!showing) return null
  return (
    <img
      crossOrigin={coverCrossOrigin(showing)}
      src={showing}
      alt={alt}
      className={className}
      style={style}
      {...(lazy ? imageLoadAttrs(showing, true) : { decoding: imageLoadAttrs(showing, false).decoding })}
      onLoad={() => { markImageLoaded(showing); setLoaded(showing); onLoad?.() }}
      onError={(e: SyntheticEvent<HTMLImageElement>) => {
        if (remaining.length <= 1 && !canRetry) onError?.(e)
        setFailed((f) => [...f, showing])
      }}
    />
  )
}
