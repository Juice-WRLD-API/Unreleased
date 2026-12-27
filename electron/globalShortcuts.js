// The app's hotkey actions (src/renderer/src/lib/hotkeys.ts) a global shortcut
// may be set for. Add a new action here too, or main refuses its shortcut.
const GLOBAL_SHORTCUT_IDS = new Set([
  'play-pause', 'play', 'pause', 'next', 'previous', 'seek-forward', 'seek-backward',
  'speed-up', 'speed-down', 'shuffle', 'loop', 'clear-queue', 'like', 'song-info',
  'edit-song', 'equalizer', 'ab-loop', 'crossfade', 'smooth-playback', 'prefer-og',
  'sleep-timer', 'stop-after-song', 'seek-0', 'seek-10', 'seek-20', 'seek-30', 'seek-40', 'seek-50',
  'seek-60', 'seek-70', 'seek-80', 'seek-90', 'volume-up', 'volume-down', 'mute',
  'view-tracker', 'view-playlists', 'view-library', 'view-wrld', 'view-admin', 'nav-back', 'nav-forward',
  'open-settings', 'open-diagnostics', 'open-terminal', 'toggle-queue', 'toggle-lyrics', 'focus-search', 'quick-open', 'shortcuts', 'mini-player',
  'close-float-windows', 'restart-app', 'rescan-library', 'discord-status', 'toggle-devtools',
  'desktop-light', 'desktop-widgets', 'clear-desk', 'next-light', 'next-lyric-style', 'wrld-widgets',
])

const MODIFIER = '(?:Cmd|Command|Ctrl|Control|CommandOrControl|CmdOrCtrl|Alt|Option|AltGr|Shift|Super|Meta)'
const NAMED_KEY = '(?:F(?:[1-9]|1[0-9]|2[0-4])|num[0-9]|Plus|Space|Tab|Backspace|Delete|Insert|Return|Enter|Up|Down|Left|Right|Home|End|PageUp|PageDown|Escape|VolumeUp|VolumeDown|VolumeMute|MediaNextTrack|MediaPreviousTrack|MediaStop|MediaPlayPause|PrintScreen)'
const CHARACTER = '[A-Za-z0-9`~!@#$%^&*()\\-=_+[\\]{}\\\\|;:\'",.<>/?]'
// Electron's accelerator grammar: modifiers and a key, or a letter, digit or
// named key by itself.
const ACCELERATOR = new RegExp(`^(?:${MODIFIER}\\+)+(?:${CHARACTER}|${NAMED_KEY})$|^(?:[A-Za-z0-9]|${NAMED_KEY})$`)

/** @param {unknown} accelerator */
function isAccelerator(accelerator) {
  return typeof accelerator === 'string' && ACCELERATOR.test(accelerator)
}

module.exports = { GLOBAL_SHORTCUT_IDS, isAccelerator }
