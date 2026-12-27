// The sound devices there are to pick from (Settings, the equalizer, the mute
// button's right-click, the terminal). The main window asks for them and the
// others get its list (`audioOutputs` in the store): the system names devices
// only to a page that may use the microphone, which a pop-out can't. Imports
// nothing, so the tests can run it.

export interface AudioOutput { id: string; label: string }

/** What enumerateDevices gave, without the stand-in for the system's default, which is in every list already. */
export function namedOutputs(devices: readonly { kind: string; deviceId: string; label: string }[]): AudioOutput[] {
  return devices
    .filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default')
    // "Speakers (Razer Kraken) (1532:0527)": the numbers say nothing to anyone.
    .map((d) => ({ id: d.deviceId, label: d.label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '') || `Output ${d.deviceId.slice(0, 6)}` }))
}

/** The one in use, as the lists know it. */
export const outputInUse = (saved: string): string => (saved === 'default' ? '' : saved)

/** The rows of a list of outputs: the system's default first, and the one
 *  picked even while it isn't connected. */
export function outputChoices(outputs: readonly AudioOutput[], saved: string): { value: string; label: string }[] {
  const chosen = outputInUse(saved)
  return [
    { value: '', label: 'System default' },
    // Windows' own pick for calls is one of the others under a second name.
    ...outputs.filter((o) => o.id !== 'communications' || o.id === chosen).map((o) => ({ value: o.id, label: o.label })),
    ...(chosen && !outputs.some((o) => o.id === chosen) ? [{ value: chosen, label: 'Not connected' }] : []),
  ]
}
