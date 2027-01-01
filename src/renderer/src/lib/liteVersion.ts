// Unreleased Lite, the small native player that can open in place of this app
// on Windows. electron/liteVersion.js starts it and passes the sign-in on.

import { useEffect, useState } from 'react'
import { askFirst } from './askFirst'
import { errorMessage } from './format'
import { createAppLoginCode, getToken } from './userApi'

interface LiteApi {
  liteAvailable: () => Promise<boolean>
  liteChallenge: () => Promise<string>
  liteSwitch: (code: string | null) => Promise<{ ok: boolean; error?: string }>
}

function liteApi(): LiteApi | null {
  const e = typeof window !== 'undefined' ? (window as unknown as { electron?: Partial<LiteApi> }).electron : undefined
  return e?.liteSwitch ? (e as LiteApi) : null
}

/** Whether this install has Lite: Windows only. */
export async function liteAvailable(): Promise<boolean> {
  return await liteApi()?.liteAvailable().catch(() => false) ?? false
}

export function useLiteAvailable(): boolean {
  const [available, setAvailable] = useState(false)
  useEffect(() => { void liteAvailable().then(setAvailable) }, [])
  return available
}

export const LITE_QUESTION = {
  title: 'Switch to Unreleased Lite?',
  text: 'Unreleased closes, and Lite opens in its place from now on. It is a beta: songs, files, albums, playlists, lyrics and 999 FM, without the rest.\n\nYour account comes along. Downloads, playlists on this device, the queue and your settings stay here. Lite’s settings have a button to switch back.',
  action: 'Switch',
}

/** Starts Lite, signed in to the same account, and closes this app. False when
 *  they decided against it; throws when Lite doesn't start. */
export async function switchToLite(): Promise<boolean> {
  const api = liteApi()
  if (!api) throw new Error('The Lite version is only in the Windows app')
  let code: string | null = null
  if (getToken()) {
    try {
      code = (await createAppLoginCode(await api.liteChallenge())).code
    } catch (e) {
      const go = await askFirst({
        title: 'Switch without your account?',
        text: `Lite couldn’t be signed in (${errorMessage(e, 'no connection')}). You can sign in from its settings later.`,
        action: 'Switch',
      })
      if (!go) return false
    }
  }
  const { ok, error } = await api.liteSwitch(code)
  if (!ok) throw new Error(error || 'The Lite version didn’t start')
  return true
}
