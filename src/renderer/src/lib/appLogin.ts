import * as userApi from './userApi'

// Signing the desktop app in from the website. The app opens this site with
// ?app_port=&app_nonce=&app_challenge= and waits on a loopback server. Once the
// person agrees (components/AppLoginPrompt), the browser goes back to it with a
// one-time code that only that app can trade for a session of its own.

export interface AppLoginRequest {
  port: string
  nonce: string
  /** Missing from app versions that still expect a token in the URL. */
  challenge: string | null
}

const KEY = 'app_login'
const STARTED_KEY = 'app_login_started'
// How long the app keeps waiting (electron/websiteLogin.js).
const MAX_AGE_MS = 10 * 60 * 1000

/** The sign-in the app asked for, if any. Read from the address once and kept
 *  for this tab, because signing in with Discord leaves the page and comes back. */
export function readAppLogin(): AppLoginRequest | null {
  try {
    const params = new URLSearchParams(window.location.search)
    const port = params.get('app_port')
    const nonce = params.get('app_nonce')
    if (port && nonce && /^\d{2,5}$/.test(port)) {
      const request: AppLoginRequest = { port, nonce, challenge: params.get('app_challenge') }
      sessionStorage.setItem(KEY, JSON.stringify({ ...request, at: Date.now() }))
      sessionStorage.removeItem(STARTED_KEY)
      return request
    }
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null') as (AppLoginRequest & { at: number }) | null
    if (!saved || Date.now() - saved.at > MAX_AGE_MS) return null
    return { port: saved.port, nonce: saved.nonce, challenge: saved.challenge }
  } catch {
    return null
  }
}

export function clearAppLogin(): void {
  try {
    sessionStorage.removeItem(KEY)
    sessionStorage.removeItem(STARTED_KEY)
  } catch {}
}

/** True the first time it's asked for a request, so a failed Discord sign-in isn't started again by itself. */
export function claimAppLoginStart(): boolean {
  try {
    if (sessionStorage.getItem(STARTED_KEY)) return false
    sessionStorage.setItem(STARTED_KEY, '1')
  } catch {}
  return true
}

function callbackUrl(request: AppLoginRequest, params: Record<string, string>): string {
  const url = new URL(`http://127.0.0.1:${request.port}/auth/token`)
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  url.searchParams.set('nonce', request.nonce)
  return url.toString()
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Where to send the browser once the person agreed. */
export async function approveAppLogin(request: AppLoginRequest): Promise<string> {
  if (request.challenge) {
    const { code } = await userApi.createAppLoginCode(request.challenge)
    return callbackUrl(request, { code })
  }
  // An app from before codes only understands a token. Trade a code for a new
  // one here, so it at least isn't this browser's own session. Remove this once
  // those versions are gone.
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const { code } = await userApi.createAppLoginCode(base64Url(new Uint8Array(digest)))
  const { token } = await userApi.exchangeAppLogin(code, verifier)
  return callbackUrl(request, { token })
}

/** Where to send the browser when they said no: the app stops waiting. */
export function cancelAppLogin(request: AppLoginRequest): string {
  return callbackUrl(request, { cancelled: '1' })
}
