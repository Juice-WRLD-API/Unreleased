// Settings → App → Fix black flashing (Windows, electron/platform.js steadyFullscreen). It is read as the app starts.

import { askFirst } from './askFirst'

interface SteadyApi {
  getAppSettings: () => Promise<{ steadyFullscreen?: boolean }>
  setAppSetting: (key: string, value: unknown) => Promise<unknown>
  relaunchApp: () => Promise<void>
}

function api(): SteadyApi {
  const e = (window as unknown as { electron?: Partial<SteadyApi> }).electron
  if (!e?.setAppSetting || !e.getAppSettings || !e.relaunchApp) throw new Error('This is only in the Windows app')
  return e as SteadyApi
}

export async function isSteadyFullscreen(): Promise<boolean> {
  return !!(await api().getAppSettings()).steadyFullscreen
}

/** Saves it, then offers the restart it needs. Later is fine: the next start has it. */
export async function setSteadyFullscreen(on: boolean): Promise<void> {
  await api().setAppSetting('steadyFullscreen', on)
  const now = await askFirst({
    title: 'Restart Unreleased now?',
    text: 'The change applies the next time the app starts.',
    action: 'Restart',
    cancel: 'Later',
  })
  if (now) await api().relaunchApp()
}
