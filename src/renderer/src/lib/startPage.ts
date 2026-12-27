import { ls } from './persist'
import type { ViewType } from '../types'

interface Bridge {
  startView?: string
  getAppSettings?: () => Promise<{ startupView?: string }>
  setAppSetting?: (key: string, value: unknown) => Promise<unknown>
}
const electron = (window as unknown as { electron?: Bridge }).electron

/** What "Start on" offers (Settings -> App, terminal `set start-page`). */
export const START_PAGES: { value: ViewType | 'last'; label: string }[] = [
  { value: 'api-tracker', label: 'Discography' },
  { value: 'home', label: 'Home' },
  { value: 'wrld', label: 'WRLD' },
  { value: 'library', label: 'Library' },
  { value: 'playlists', label: 'Playlists' },
  { value: 'liked', label: 'Liked Songs' },
  { value: 'api-files', label: 'Files' },
  { value: 'last', label: 'Where you left off' },
]

// These show one thing that is only known while the app is open (a song, a
// person, a draft), or need an account that isn't loaded yet.
const NOT_KEPT: ViewType[] = ['track', 'public-profile', 'shared-playlist', 'local-editor', 'editor', 'contributor', 'admin', 'not-found']

// Read once: the page the app closed on, before this run writes its own.
const closedOn = ls.get<ViewType>('lastView')

/** The page to open on. The setting lives with the app's own settings in the main process, which hands it over at launch. */
export function startPage(setting = electron?.startView): ViewType {
  if (setting === 'last') return closedOn && !NOT_KEPT.includes(closedOn) ? closedOn : 'api-tracker'
  return START_PAGES.some((p) => p.value === setting) ? setting as ViewType : 'api-tracker'
}

/** Keeps the page for "Where you left off". */
export function rememberPage(view: ViewType): void {
  if (!NOT_KEPT.includes(view)) ls.set('lastView', view)
}

let known = electron?.startView
const refresh = (): void => { electron?.getAppSettings?.().then((s) => { known = s.startupView }).catch(() => {}) }

/** The setting as it stands. Settings may have changed it in its own window, so the next call is told of that. */
export function startPageSetting(): string {
  refresh()
  return known || 'api-tracker'
}

export function setStartPage(value: string): void {
  known = value
  void electron?.setAppSetting?.('startupView', value)
}
