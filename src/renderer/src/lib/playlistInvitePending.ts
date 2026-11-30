// A collaborative-playlist invite link opened signed out, kept for this tab so
// Discord sign-in (a full page redirect) can come back to it. Web only: the
// desktop app signs in without leaving the page.
const KEY = 'playlist:invite'

export function rememberPlaylistInvite(token: string): void {
  try { sessionStorage.setItem(KEY, token) } catch {}
}

/** The kept invite token ('' when there is none), forgetting it. */
export function takePlaylistInvite(): string {
  try {
    const token = sessionStorage.getItem(KEY) ?? ''
    sessionStorage.removeItem(KEY)
    return /^[A-Za-z0-9_-]{8,64}$/.test(token) ? token : ''
  } catch {
    return ''
  }
}
