import { JWAPI_HOST } from './juicewrldApi'
import { ERA_TONES } from './eraPalettes'
import type { CoverTone } from './coverTone'

// The era images under the API site's /assets/ are the cover of nearly every
// song, and come without the header that lets a page read their pixels. What
// the app needs to know of them is baked in eraPalettes.ts.

/** The `/assets/...` path of an era image, or null for any other cover. */
export function eraAssetPath(url: string): string | null {
  try {
    const { hostname, pathname } = new URL(url)
    const apiHost = hostname === JWAPI_HOST || hostname.endsWith(`.${JWAPI_HOST}`)
    return apiHost && pathname.startsWith('/assets/') ? pathname : null
  } catch {
    return null
  }
}

/** The baked tone of an era image, null for a gray one or one the script hasn't
 *  seen yet; undefined when `url` isn't an era image (read its pixels instead). */
export function eraTone(url: string): CoverTone | undefined {
  const path = eraAssetPath(url)
  return path ? ERA_TONES[path] ?? null : undefined
}
