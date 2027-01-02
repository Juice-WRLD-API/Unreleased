// What the parts of the Studio editor share: the engine, the project as it is right now,
// and the ways to change it. Its identity never changes, so reading it never re-renders;
// a part that shows the project takes it as a prop.
import { createContext, useContext } from 'react'
import type { SessionEngine, SmPlugin, SmProject } from '../../lib/sessionMaker'
import type { ContextMenuEntry } from '../ContextMenu'
import type { PluginHost } from './LaneFx'

export interface StudioMenu { x: number; y: number; title?: string; subtitle?: string; items: ContextMenuEntry[] }

export interface StudioApi {
  engine: SessionEngine
  get: () => SmProject
  /** One change, one undo step. `what` names it in the history. */
  commit: (next: SmProject, what?: string) => void
  /** A change that's part of a longer move; `settle` (or a pause) ends the step. */
  live: (next: SmProject, what?: string) => void
  settle: () => void
  menu: (m: StudioMenu) => void
  /** Opens an effect's window, or brings it to the front. */
  openFx: (fxId: string) => void
  closeFx: (fxId: string) => void
  /** The list of effects to add to a strip, beside `at`. */
  pickFx: (host: string, at: DOMRect, index?: number) => void
  /** Shows a control's automation on the timeline. */
  automate: (host: string, to: string) => void
  /** VST3 plug-ins, where they run. */
  plugins: () => PluginHost | null
  addPlugin: (lane: string, pl: SmPlugin) => void
}

export const StudioContext = createContext<StudioApi | null>(null)
export function useStudio(): StudioApi {
  const api = useContext(StudioContext)
  if (!api) throw new Error('Outside the Studio editor')
  return api
}
