import { useStore } from '../../store/useStore'
import { addFontFile, addInstalledFont, allFonts, FONT_ACCEPT, listCustomFonts } from '../fonts'
import { deleteFont } from '../fontActions'
import { pickLocalFile } from './pick'
import { allSkins, getSkin } from '../skins'
import { HOME_SECTIONS, isHomeSectionVisible } from '../homeSections'
import { listEras, loadEraFullNames } from '../eras'
import {
  DEFAULT_NAV_CONTROL_ORDER, DEFAULT_NAV_CONTROL_VISIBILITY, DEFAULT_NAV_ORDER, DEFAULT_NAV_VISIBILITY,
  NAV_ITEMS, orderedNavControls, orderedNavItems, sideNavLayout, isSideNavLayout,
} from '../navItems'
import { hasChatAccess } from '../chatAccess'
import { LOW_END_DEVICE, type ReduceEffectsMode } from '../reduceEffects'
import type { ViewType } from '../../types'
import { DEFAULT_JWAPI_BASE, JWAPI_BASE, getServerOverride, getRouteRules, normalizePrefix, normalizeServerUrl, setRouteRules, setServerOverride } from '../apiServers'
import cdnService from '../cdn'
import { useSandboxStore } from '../../components/Modal'
import { useChatStore } from '../../store/chatStore'
import { useVizStore, wrldEdgeLook, type VizCycle } from '../../store/vizStore'
import type { MusicVideoChoice } from '../musicVideos'
import { VISUALIZERS, type Boost, type Quality } from '../viz'
import { LOOKS } from '../../desktop/light/looks'
import { NOTIFICATION_SOUNDS, getNotificationSoundId, playNotificationSound, setNotificationSoundId } from '../notifications'
import { isTrusted, showStaffProfile, updatePrivacySettings } from '../userApi'
import type { AudioFx } from '../audioEffects'
import { IS_IOS } from '../platform'
import { debugRecordingCount, debugRecordingStartedAt, discardDebugRecording, getDebugAnonymousPref, isDebugRecording, isDebugRecordingAnonymous, setDebugAnonymousPref, startDebugRecording, stopAndDownloadDebugRecording } from '../debugRecorder'
import { describeEntry, describeLog, formatOffset, isProblem, openDebugLogBlob, openDebugLogFile, type DebugLog } from '../debugLog'
import { asJson, fail, oneLine, parseArgs, parseBool, pickByName, type TermCommand, type TermCtx } from './types'

const st = (): ReturnType<typeof useStore.getState> => useStore.getState()

interface Setting {
  key: string
  desc: string
  kind: 'bool' | 'number' | 'enum' | 'color'
  /** Number range, in the unit the user types. */
  min?: number
  max?: number
  unit?: string
  options?: () => { value: string; label: string }[]
  get: () => string | number | boolean | null
  set: (value: string | number | boolean | null) => void | Promise<void>
}

const bool = (key: string, desc: string, get: () => boolean, set: (v: boolean) => void | Promise<void>): Setting =>
  ({ key, desc, kind: 'bool', get, set: (v) => set(v as boolean) })

const num = (key: string, desc: string, min: number, max: number, get: () => number, set: (v: number) => void, unit = ''): Setting =>
  ({ key, desc, kind: 'number', min, max, unit, get, set: (v) => set(v as number) })

const choice = (key: string, desc: string, options: Setting['options'], get: () => string, set: (v: string) => void): Setting =>
  ({ key, desc, kind: 'enum', options, get, set: (v) => set(v as string) })

const color = (key: string, desc: string, get: () => string | null, set: (v: string | null) => void): Setting =>
  ({ key, desc, kind: 'color', get, set: (v) => set(v as string | null) })

// Everything in Settings that is a plain on/off, number, choice or colour. The
// values go through the same store setters the Settings screen uses, so they
// persist and sync to the account exactly the same way.
const vz = (): ReturnType<typeof useVizStore.getState> => useVizStore.getState()
const fx = (): AudioFx => st().audioFx
const setFx = (patch: Partial<AudioFx>): void => st().setAudioFx(patch)
const pills = (...values: string[]): Setting['options'] => () => values.map((v) => ({ value: v, label: v }))

// The Settings screen lists output devices from enumerateDevices(), which is
// async; keep the last answer here so the (sync) option list has something.
let audioDevices: MediaDeviceInfo[] = []
navigator.mediaDevices?.enumerateDevices().then((d) => { audioDevices = d.filter((x) => x.kind === 'audiooutput') }).catch(() => {})

type PrivacyField = 'public_play_history' | 'public_playlists' | 'public_now_playing' | 'hidden_from_community'
// Optimistic like the Settings toggles; a failed save puts the old value back.
const privacy = (key: string, desc: string, field: PrivacyField, trustedOnly = false): Setting =>
  bool(key, desc, () => !!st().account?.[field], async (v) => {
    const account = st().account ?? fail('sign in first (login)')
    if (trustedOnly && v && !isTrusted(account)) fail('only trusted accounts can turn this on')
    useStore.setState({ account: { ...account, [field]: v } })
    try {
      useStore.setState({ account: await updatePrivacySettings({ [field]: v }) })
    } catch (e) {
      useStore.setState({ account })
      throw e
    }
  })

const SETTINGS: Setting[] = [
  choice('theme', 'Colour theme', () => allSkins().map((s) => ({ value: s.id, label: s.name })), () => st().theme, (v) => st().setTheme(v)),
  color('accent', 'Accent colour (#rrggbb)', () => st().accentColor, (v) => { if (v) st().setAccentColor(v) }),
  choice('sidebar', 'Where the navigation sits', () => ['left', 'right', 'top', 'bottom'].map((v) => ({ value: v, label: v })), () => st().sidebarPosition, (v) => st().setSidebarPosition(v as 'left' | 'right' | 'top' | 'bottom')),
  choice('nav-style', 'Navigation style (classic or floating pill)', () => ['classic', 'pill'].map((v) => ({ value: v, label: v })), () => st().navStyle, (v) => st().setNavStyle(v as 'classic' | 'pill')),
  bool('auto-hide-nav', 'Hide the navigation until you reach for it', () => st().autoHideNav, (v) => st().setAutoHideNav(v)),
  bool('flat-nav', 'Old flat menu docked to the window edge (classic style only)', () => st().flatNav, (v) => st().setFlatNav(v)),
  num('auto-hide-nav-zone', 'Width of the edge strip that reveals the hidden navigation', 4, 120, () => st().autoHideNavZone, (v) => st().setAutoHideNavZone(v), 'px'),
  bool('lyrics-override', 'Use your own lyrics colours over the theme', () => st().lyricsOverride, (v) => st().setLyricsOverride(v)),
  num('text-scale', 'App-wide text size', 0.75, 1.5, () => st().appTextScale, (v) => st().setAppTextScale(v), 'x'),
  choice('font', 'App font (add your own with the fonts command)', () => allFonts().map((f) => ({ value: f.id, label: f.custom ? f.name : f.id })), () => st().appFont, (v) => st().setAppFont(v)),
  choice('lyrics-font', 'Lyrics font (add your own with the fonts command)', () => allFonts().map((f) => ({ value: f.id, label: f.custom ? f.name : f.id })), () => st().lyricsFont, (v) => st().setLyricsFont(v)),
  num('lyrics-scale', 'Lyrics text size', 0.5, 2, () => st().lyricsScale, (v) => st().setLyricsScale(v), 'x'),
  choice('lyrics-align', 'Lyrics alignment', () => [{ value: 'left', label: 'left' }, { value: 'center', label: 'center' }], () => st().lyricsAlign, (v) => st().setLyricsAlign(v as 'left' | 'center')),
  bool('lyrics-blur', 'Blur the lines that are not playing', () => st().lyricsBlur, (v) => st().setLyricsBlur(v)),
  num('lyrics-blur-amount', 'How strong that blur is', 0, 3, () => st().lyricsBlurAmount, (v) => st().setLyricsBlurAmount(v), 'x'),
  num('lyrics-offset', 'Shift synced lyrics later (+) or earlier (-)', -10, 10, () => st().lyricsOffset, (v) => st().setLyricsOffset(v), 's'),
  color('lyrics-color-active', 'Colour of the line being sung (or auto)', () => st().lyricsColorActive, (v) => st().setLyricsColorActive(v)),
  color('lyrics-color-inactive', 'Colour of the other lines (or auto)', () => st().lyricsColorInactive, (v) => st().setLyricsColorInactive(v)),
  bool('gradients', 'Accent gradients on the shell', () => st().gradientsEnabled, (v) => st().setGradientsEnabled(v)),
  bool('surface-gradients', 'Gradients on small surfaces too', () => st().surfaceGradientsEnabled, (v) => st().setSurfaceGradientsEnabled(v)),
  bool('glass-refraction', 'Player bar and pill nav bend what is behind their edges, like glass (Chromium only)', () => st().glassRefraction, (v) => st().setGlassRefraction(v)),
  choice('reduce-effects', `No blurs, glass bending or moving backdrop, for slower computers (auto is ${LOW_END_DEVICE ? 'on' : 'off'} here)`, pills('auto', 'on', 'off'), () => st().reduceEffects, (v) => st().setReduceEffects(v as ReduceEffectsMode)),
  bool('wrld-theme-bg', 'WRLD tab uses the theme instead of the cover', () => st().wrldThemeBackground, (v) => st().setWrldThemeBackground(v)),
  bool('full-era-names', 'Show full era names', () => st().fullEraNames, (v) => st().setFullEraNames(v)),
  bool('row-ratings', 'Show star ratings on Discography rows and song cards', () => st().showRowRatings, (v) => st().setShowRowRatings(v)),
  bool('rate-prompts', 'Ask to rate a song after hearing most of it', () => st().ratePrompts, (v) => st().setRatePrompts(v)),
  bool('prefer-og', 'Play the OG version when one is linked', () => st().preferOgVersion, (v) => st().setPreferOgVersion(v)),
  bool('rotate-covers', 'Rotate suggested covers on each play', () => st().rotateSuggestedCovers, (v) => st().setRotateSuggestedCovers(v)),
  bool('all-comp-covers', 'Suggest and pick covers from every comp, not just the main one', () => st().coversFromAllComps, (v) => st().setCoversFromAllComps(v)),
  num('volume', 'Volume', 0, 100, () => Math.round(st().volume * 100), (v) => st().setVolume(v / 100), '%'),
  num('speed', 'Playback speed', 0.5, 2, () => st().playbackSpeed, (v) => st().setPlaybackSpeed(v), 'x'),
  bool('crossfade', 'Crossfade between tracks', () => st().crossfadeEnabled, (v) => st().setCrossfade(v, st().crossfadeDuration)),
  num('crossfade-seconds', 'Crossfade length', 1, 12, () => st().crossfadeDuration, (v) => st().setCrossfade(st().crossfadeEnabled, v), 's'),
  // Not offered on iOS: Safari ignores <audio>.volume, so the fade can't run.
  ...(IS_IOS ? [] : [bool('pause-fade', 'Fade out on pause', () => st().pauseFadeEnabled, (v) => st().setPauseFade(v))]),
  bool('waveform-seek', 'Show the seek bar as a waveform', () => st().waveformSeek, (v) => st().setWaveformSeek(v)),
  bool('seek-comments', 'Show timed comments above the seek bar', () => st().seekBarComments, (v) => st().setSeekBarComments(v)),
  bool('comment-popups', 'Pop up timed comments as the song reaches them (wider screens)', () => st().commentPopups, (v) => st().setCommentPopups(v)),
  bool('connect-devices', 'Show and control what your other devices play, and let them control this one', () => st().connectDevices, (v) => st().setConnectDevices(v)),
  bool('remember-queue', 'Restore the queue, current track and position on this device (paused)', () => st().rememberQueue, (v) => st().setRememberQueue(v)),
  bool('skip-silence', 'Skip silence', () => st().skipSilence, (v) => st().setSkipSilence(v)),
  bool('eq', 'Equalizer on', () => st().eqEnabled, (v) => st().setEqEnabled(v)),
  bool('mono', 'Mono output', () => st().eqMono, (v) => st().setEqMono(v)),
  num('balance', 'Left/right balance', -100, 100, () => Math.round(st().eqBalance * 100), (v) => st().setEqBalance(v / 100)),
  num('boost', 'Volume boost', 100, 200, () => Math.round(st().eqBoost * 100), (v) => st().setEqBoost(v / 100), '%'),
  bool('reverb', 'Reverb on', () => st().reverbEnabled, (v) => st().setReverbEnabled(v)),
  num('reverb-mix', 'Reverb amount', 0, 100, () => Math.round(st().reverbMix * 100), (v) => st().setReverbMix(v / 100), '%'),
  num('reverb-decay', 'Reverb tail length', 1, 8, () => st().reverbDecay, (v) => st().setReverbDecay(v), 's'),
  bool('pitch-shift', 'Let pitch follow the speed', () => st().pitchShift, (v) => st().setPitchShift(v)),
  num('preamp', 'Equalizer preamp (level into the bands)', -12, 12, () => fx().preamp, (v) => setFx({ preamp: v }), 'dB'),
  num('width', 'Stereo width (0 = mono, 100 = as mixed)', 0, 200, () => Math.round(fx().width * 100), (v) => setFx({ width: v / 100 }), '%'),
  num('saturation', 'Saturation drive', 0, 100, () => Math.round(fx().drive * 100), (v) => setFx({ drive: v / 100 }), '%'),
  bool('echo', 'Echo on', () => fx().echo, (v) => setFx({ echo: v })),
  num('echo-time', 'Gap between echo repeats', 50, 1500, () => Math.round(fx().echoTime * 1000), (v) => setFx({ echoTime: v / 1000 }), 'ms'),
  num('echo-feedback', 'Echo feedback (how many repeats)', 0, 90, () => Math.round(fx().echoFeedback * 100), (v) => setFx({ echoFeedback: v / 100 }), '%'),
  num('echo-level', 'Echo level', 0, 100, () => Math.round(fx().echoMix * 100), (v) => setFx({ echoMix: v / 100 }), '%'),
  bool('8d', '8D audio (sound circles around your head)', () => fx().autoPan, (v) => setFx({ autoPan: v })),
  num('8d-rotation', 'Seconds per 8D sweep', 1, 20, () => fx().autoPanPeriod, (v) => setFx({ autoPanPeriod: v }), 's'),
  num('8d-depth', 'How far the 8D sweep swings', 0, 100, () => Math.round(fx().autoPanDepth * 100), (v) => setFx({ autoPanDepth: v / 100 }), '%'),
  bool('compressor', 'Compressor on', () => fx().compressor, (v) => setFx({ compressor: v })),
  num('comp-threshold', 'Compressor threshold', -60, 0, () => fx().compThreshold, (v) => setFx({ compThreshold: v }), 'dB'),
  num('comp-ratio', 'Compressor ratio', 1, 20, () => fx().compRatio, (v) => setFx({ compRatio: v }), ':1'),
  num('comp-attack', 'Compressor attack', 1, 200, () => Math.round(fx().compAttack * 1000), (v) => setFx({ compAttack: v / 1000 }), 'ms'),
  num('comp-release', 'Compressor release', 50, 1000, () => Math.round(fx().compRelease * 1000), (v) => setFx({ compRelease: v / 1000 }), 'ms'),
  num('vocals', 'Vocals: 0 = full mix, 1 = remove vocals (beat only), 2 = vocals only', 0, 2, () => fx().vocals, (v) => setFx({ vocals: Math.round(v) })),
  num('vocals-strength', 'How far the vocal remover / isolator goes', 0, 100, () => Math.round(fx().vocalsAmount * 100), (v) => setFx({ vocalsAmount: v / 100 }), '%'),
  bool('filter', 'Low/high cut filter on', () => fx().filter, (v) => setFx({ filter: v })),
  num('low-cut', 'Filter: cut everything below', 20, 2000, () => fx().lowCut, (v) => setFx({ lowCut: v }), 'Hz'),
  num('high-cut', 'Filter: cut everything above', 1000, 20000, () => fx().highCut, (v) => setFx({ highCut: v }), 'Hz'),
  num('filter-resonance', 'Filter emphasis at the cut points', 0, 15, () => fx().filterResonance, (v) => setFx({ filterResonance: v }), 'dB'),
  num('hotkey-seek', 'Seconds the skip shortcuts jump', 1, 120, () => st().hotkeySeekSeconds, (v) => st().setHotkeySeekSeconds(v), 's'),
  bool('global-hotkeys', 'OS-wide keyboard shortcuts (desktop app)', () => st().globalHotkeysEnabled, (v) => st().setGlobalHotkeysEnabled(v)),
  bool('media-overlay', 'Windows media overlay (desktop app)', () => st().mediaOverlayEnabled, (v) => st().setMediaOverlayEnabled(v)),
  bool('sandbox', 'Dock modals into a collapsible pill instead of a centered popup', () => useSandboxStore.getState().sandboxEnabled, (v) => useSandboxStore.getState().setSandboxEnabled(v)),
  bool('playlist-hero', 'Blurred cover art behind a playlist header (for the active light/dark skin)', () => (getSkin(st().theme).dark ? st().playlistHeroEnabledDark : st().playlistHeroEnabledLight), (v) => st().setPlaylistHeroEnabled(v)),
  choice('viz', 'WRLD visualizer', () => VISUALIZERS.map((v) => ({ value: v.id, label: v.name })), () => vz().vizMode, (v) => vz().selectMode(v, true)),
  choice('viz-edge', 'Edge light round the WRLD visualizer (on its own with the visualizer off); a look picked is the screen light\'s too', () => [{ value: 'none', label: 'none' }, ...LOOKS.map((l) => ({ value: l.id, label: l.title }))], () => wrldEdgeLook() ?? 'none', (v) => vz().setVizEdgeOverlay(v === 'none' ? null : v)),
  choice('viz-quality','Visualizer quality', pills('low', 'medium', 'high', 'ultra'), () => vz().vizQuality, (v) => vz().setVizQuality(v as Quality)),
  choice('viz-boost', 'Visualizer input boost', pills('off', 'auto', '2', '4', '8'), () => vz().vizBoost, (v) => vz().setVizBoost(v as Boost)),
  choice('viz-cycle', 'Switch visualizer automatically', pills('off', 'track', 'album'), () => vz().vizCycle, (v) => vz().setVizCycle(v as VizCycle)),
  choice('wrld-videos', 'A released song’s video from Files in place of the WRLD visualizer: off, music videos (a visualizer when a song has none), or lyric videos too', pills('off', 'music', 'all'), () => vz().wrldVideos, (v) => vz().setWrldVideos(v as MusicVideoChoice)),
  bool('wrld-footage', 'Footage of Juice, picked by the team, in place of the WRLD visualizer while a song has no video of its own (footage lists it)', () => vz().wrldFootage, (v) => vz().setWrldFootage(v)),
  bool('wrld-widgets', 'WRLD shows the desktop player, playlist and clock instead of its own player', () => vz().wrldWidgets, (v) => vz().setWrldWidgets(v)),
  bool('wrld-fm', 'The 999 FM card (votes, suggestions, chat) in WRLD’s widgets while 999 FM is on, or opened without it', () => vz().wrldFm, (v) => vz().setWrldFm(v)),
  bool('wrld-fm-sound', 'Play the notification sound for new 999 FM chat lines and votes in WRLD’s 999 FM card', () => vz().wrldFmSound, (v) => vz().setWrldFmSound(v)),
  bool('wrld-fm-open', 'Keep the 999 FM card up in WRLD’s widgets without tuning in', () => vz().wrldFmOpen, (v) => vz().setWrldFmOpen(v)),
  bool('wrld-party', 'The listening party card in WRLD (what’s playing, who’s in, the chat) while in a party, or opened from WRLD’s toolbar', () => vz().wrldParty, (v) => vz().setWrldParty(v)),
  bool('wrld-party-open', 'Keep the listening party card up in WRLD outside a party, to start or join one', () => vz().wrldPartyOpen, (v) => vz().setWrldPartyOpen(v)),
  bool('wrld-comments', 'The comments card in WRLD (the playing song’s comments), opened from WRLD’s toolbar', () => vz().wrldComments, (v) => vz().setWrldComments(v)),
  bool('wrld-comments-open', 'Show the comments card in WRLD', () => vz().wrldCommentsOpen, (v) => vz().setWrldCommentsOpen(v)),
  bool('viz-artwork', 'WRLD background and visualizer use colours from the artwork', () => vz().vizUseArtwork, (v) => vz().setVizUseArtwork(v)),
  choice('audio-output', 'Audio output device (default = system)', () => [{ value: 'default', label: 'system default' }, ...audioDevices.map((d) => ({ value: d.deviceId, label: d.label || `Device ${d.deviceId.slice(0, 6)}` }))], () => st().audioOutput || 'default', (v) => st().setAudioOutput(v === 'default' ? '' : v)),
  choice('notification-sound', 'Sound for chat and news notifications', () => NOTIFICATION_SOUNDS.map((x) => ({ value: x.id, label: x.label })), () => getNotificationSoundId(), (v) => { setNotificationSoundId(v); playNotificationSound(v) }),
  bool('lastfm', 'Last.fm scrobbling (connect it in Settings first)', () => st().lastfmEnabled, (v) => { if (!st().lastfmUser) fail('connect Last.fm in Settings > Playback first'); st().setLastfmEnabled(v) }),
  privacy('public-history', 'Show your listening history on your profile', 'public_play_history'),
  privacy('public-playlists', 'Show your public playlists on your profile', 'public_playlists'),
  privacy('public-now-playing', 'Show what you are listening to on your profile', 'public_now_playing'),
  privacy('hide-from-community', 'Trusted accounts: stay off the Contribute page (contributors board, pending-edit authors)', 'hidden_from_community', true),
  bool('chat-presence', 'Request and show who is online', () => useChatStore.getState().presenceEnabled, (v) => useChatStore.getState().setPresenceEnabled(v)),
  bool('chat-read-receipts', 'Send read receipts', () => useChatStore.getState().readEnabled, (v) => useChatStore.getState().setReadEnabled(v)),
  bool('cdn', 'Distributed CDN downloads (off always uses the origin server)', () => cdnService.enabled, (v) => cdnService.setEnabled(v)),
  bool('download-song-info', 'Write name, artist, album, cover and lyrics into downloaded MP3s', () => st().embedSongInfoOnDownload, (v) => st().setEmbedSongInfoOnDownload(v)),
  bool('auto-report-errors', 'Send crash reports automatically', () => st().autoReportErrors, (v) => st().setAutoReportErrors(v)),
  bool('developer-mode', 'Developer tab in Settings', () => st().developerMode, (v) => st().setDeveloperMode(v)),
]

const show = (s: Setting): string => {
  const v = s.get()
  if (v === null || v === '') return 'auto'
  if (s.kind === 'bool') return v ? 'on' : 'off'
  if (s.kind === 'enum') {
    const label = s.options?.().find((o) => o.value === v)?.label
    return label && label !== v ? `${String(v)} (${label})` : String(v)
  }
  return `${v}${s.unit ?? ''}`
}

function describeRange(s: Setting): string {
  if (s.kind === 'bool') return 'on | off'
  if (s.kind === 'number') return `${s.min}-${s.max}${s.unit ?? ''}`
  if (s.kind === 'color') return '#rrggbb | auto'
  return (s.options?.() ?? []).map((o) => o.value).join(' | ')
}

function findSetting(key: string): Setting {
  const k = key.trim().toLowerCase().replace(/_/g, '-')
  return SETTINGS.find((s) => s.key === k) ?? pickByName(SETTINGS, (s) => s.key, k) ?? fail(`no setting "${key}" (try: settings)`)
}

async function applySetting(s: Setting, raw: string): Promise<void> {
  const value = raw.trim()
  if (s.kind === 'bool') {
    const b = value.toLowerCase() === 'toggle' ? !s.get() : parseBool(value)
    if (b === null) fail(`${s.key}: use on or off`)
    await s.set(b)
  } else if (s.kind === 'number') {
    const n = Number(value.replace(/[x%s]$/i, ''))
    if (!Number.isFinite(n)) fail(`${s.key}: expected a number (${describeRange(s)})`)
    if (n < (s.min ?? -Infinity) || n > (s.max ?? Infinity)) fail(`${s.key}: out of range (${describeRange(s)})`)
    await s.set(n)
  } else if (s.kind === 'color') {
    if (/^(auto|default|none)$/i.test(value)) {
      if (s.key === 'accent') fail('accent: give a colour like #7c5cff')
      await s.set(null)
    } else if (/^#[0-9a-f]{6}$/i.test(value)) await s.set(value.toLowerCase())
    else fail(`${s.key}: use a hex colour like #7c5cff${s.key === 'accent' ? '' : ' or auto'}`)
  } else {
    const options = s.options?.() ?? []
    const match = options.find((o) => o.value.toLowerCase() === value.toLowerCase())
      ?? pickByName(options, (o) => o.value, value) ?? pickByName(options, (o) => o.label, value)
    if (!match) fail(`${s.key}: choose one of ${describeRange(s)}`)
    await s.set(match!.value)
  }
}

/** Settings whose key or description mentions `q` - for the terminal's lookup. */
export function searchSettings(q: string): { key: string; value: string; desc: string }[] {
  const needle = q.trim().toLowerCase()
  return SETTINGS.filter((s) => s.key.includes(needle) || s.desc.toLowerCase().includes(needle)).map((s) => ({ key: s.key, value: show(s), desc: s.desc }))
}

// The menu's tabs and bottom buttons share one namespace for the `nav` command
// (their ids never collide), so one verb set covers both. On the docked side
// menu the tabs are its sections' rows (groups included), shown or hidden
// through sideNavHidden; on the bar and the pill they're the reorderable list.
interface NavEntry { id: string; label: string; kind: 'tab' | 'button'; visible: boolean; section?: string; always?: boolean }

const sideMenuActive = (): boolean => isSideNavLayout(st().navStyle, st().sidebarPosition)

function navEntries(): NavEntry[] {
  const s = st()
  const tabs = sideMenuActive()
    ? sideNavLayout({ includeStaff: hasChatAccess(s.account), includeStaffProfile: showStaffProfile(s.account), isElectron: false }).flatMap((sec) => sec.rows.flatMap((r): NavEntry[] => {
      const section = sec.label ?? 'Top'
      if (r.kind === 'item') return [{ id: r.item.view, label: r.item.label, kind: 'tab', section, always: !!r.item.alwaysVisible, visible: !!r.item.alwaysVisible || !s.sideNavHidden[r.item.view] }]
      const head: NavEntry = r.page
        ? { id: r.page.view, label: r.page.label, kind: 'tab', section, always: !!r.page.alwaysVisible, visible: !!r.page.alwaysVisible || !s.sideNavHidden[r.page.view] }
        : { id: r.group.id, label: r.group.label, kind: 'tab', section, visible: !s.sideNavHidden[r.group.id] }
      return [
        head,
        ...r.items.map((i): NavEntry => ({ id: i.view, label: `  ${i.label}`, kind: 'tab', section, always: !!i.alwaysVisible, visible: !!i.alwaysVisible || !s.sideNavHidden[i.view] })),
      ]
    }))
    : orderedNavItems(s.navOrder, true, true).map((i): NavEntry => ({
      id: i.view, label: i.label, kind: 'tab', always: !!i.alwaysVisible, visible: !!i.alwaysVisible || (s.navVisibility[i.view] ?? !i.defaultHidden),
    }))
  const buttons = orderedNavControls(s.navControlOrder).map((c): NavEntry => ({
    id: c.id, label: c.label, kind: 'button', visible: s.navControlVisibility[c.id] ?? !c.defaultHidden,
  }))
  return [...tabs, ...buttons]
}

function findNavEntry(name: string): NavEntry {
  const all = navEntries()
  const q = name.trim().toLowerCase()
  return all.find((e) => e.id === q) ?? pickByName(all, (e) => e.id, q) ?? pickByName(all, (e) => e.label.trim(), q) ?? fail(`no menu item "${name}" (try: nav)`)
}

function setNavVisible(e: NavEntry, visible: boolean): void {
  if (e.kind === 'tab') {
    if ((e.always || NAV_ITEMS.find((i) => i.view === e.id)?.alwaysVisible) && !visible) fail(`${e.label.trim()} can't be hidden`)
    if (sideMenuActive()) st().setSideNavHidden(e.id, !visible)
    else st().setNavItemVisible(e.id as ViewType, visible)
  } else st().setNavControlVisible(e.id, visible)
}

function moveNavEntry(e: NavEntry, to: string): void {
  const s = st()
  if (e.kind === 'tab' && sideMenuActive()) fail('the side menu keeps a fixed order; tabs reorder on the top/bottom bar and the pill')
  const group = navEntries().filter((x) => x.kind === e.kind).map((x) => x.id)
  const from = group.indexOf(e.id)
  let index: number
  if (to === 'up') index = from - 1
  else if (to === 'down') index = from + 1
  else if (to === 'top' || to === 'first') index = 0
  else if (to === 'bottom' || to === 'last') index = group.length - 1
  else {
    const n = Number(to)
    if (!Number.isInteger(n) || n < 1 || n > group.length) fail(`position: up | down | top | bottom | 1-${group.length}`)
    index = n - 1
  }
  index = Math.max(0, Math.min(group.length - 1, index))
  group.splice(from, 1)
  group.splice(index, 0, e.id)
  if (e.kind === 'tab') s.setNavOrder(group as ViewType[])
  else s.setNavControlOrder(group)
}

const NAV_VERBS = ['show', 'hide', 'toggle', 'move', 'reset']

// `api`: Settings > About's server override and route rules. The setters
// reload the page (every API module reads its base at import time), so the
// message goes up first and the change follows a moment later.
const API_SUBS = ['set', 'reset', 'rule', 'unrule']


const reloadAfter = (apply: () => void): void => { setTimeout(apply, 500) }

// `debuglog open` / `debuglog stop --view`: the log's summary, then its
// problems (or every event with --all) - the same rows the viewer lists.
function printDebugLog(ctx: TermCtx, log: DebugLog, all: boolean, json: boolean): void {
  const rows = all ? log.entries : log.entries.filter(isProblem)
  if (asJson(ctx, json, {
    file: log.fileName, startedAt: new Date(log.startedAt).toISOString(), stoppedAt: new Date(log.stoppedAt).toISOString(),
    environment: log.environment, summary: log.summary, warnings: log.warnings, entries: rows,
  })) return
  const s = log.summary
  ctx.print(`${log.fileName} - ${describeLog(log)}`)
  ctx.print(`${log.entries.length} events: ${s.requests} requests (${s.failedRequests} failed), ${s.console} console (${s.consoleErrors} errors/warnings), ${s.uncaughtErrors} uncaught errors, ${s.resources} resources, ${s.websocketEvents} websocket events`, 'dim')
  for (const w of log.warnings) ctx.print(`warning: ${w}`, 'dim')
  if (rows.length === 0) ctx.print(all ? 'no events' : 'no problems recorded', 'ok')
  else {
    if (!all) ctx.print(`${rows.length} ${rows.length === 1 ? 'problem' : 'problems'} (--all lists every event):`)
    ctx.print(rows.map((e) => {
      const d = describeEntry(e)
      return `${formatOffset(e.sinceStartMs).padEnd(11)}${d.tag.padEnd(10)}${oneLine(d.text, 80)}${d.meta ? `  ${oneLine(d.meta, 40)}` : ''}`
    }).join('\n'))
  }
  ctx.print('opened in the debug log viewer', 'dim')
}

const FONT_VERBS = ['import', 'add', 'remove']

export const SETTINGS_COMMANDS: TermCommand[] = [
  {
    name: 'fonts', aliases: ['font'], group: 'Settings', usage: 'fonts [import | add <installed font name> | remove <font>]',
    covers: ['fonts.addFontFile', 'fonts.removeCustomFont', 'fontActions.deleteFont'],
    description: 'List the fonts you can pick, add your own - import a .ttf/.otf/.woff/.woff2 file or use one installed on this computer - or remove one (same as Settings > Appearance > Custom fonts). Pick it with "set font" / "set lyrics-font"',
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return FONT_VERBS.filter((v) => v.startsWith(p))
      return before.length === 1 && before[0].toLowerCase() === 'remove' ? listCustomFonts().map((f) => f.id).filter((id) => id.toLowerCase().startsWith(p)) : []
    },
    run: async (args, ctx) => {
      const [sub = '', ...rest] = args.trim().split(/\s+/).filter(Boolean)
      const verb = sub.toLowerCase()
      if (!verb || verb === 'list') {
        ctx.print(allFonts().map((f) => `${f.id.padEnd(40)}${f.name}${st().appFont === f.id ? '  (app)' : ''}${st().lyricsFont === f.id ? '  (lyrics)' : ''}`).join('\n'))
        return
      }
      if (verb === 'import') {
        // The picker has to open straight off the keypress, before any await.
        let file: File
        try { file = await pickLocalFile(FONT_ACCEPT) } catch { ctx.print('cancelled', 'dim'); return }
        const font = await addFontFile(file).catch((e: unknown) => fail(e instanceof Error ? e.message : 'could not add that font'))
        ctx.print(`added ${font.name} (${font.id}) - set font ${font.id}`, 'ok')
        return
      }
      if (verb === 'add') {
        const name = rest.join(' ')
        if (!name) fail('usage: fonts add <installed font name>')
        let font
        try { font = addInstalledFont(name) } catch (e) { fail(e instanceof Error ? e.message : 'could not add that font') }
        ctx.print(`added ${font!.name} (${font!.id}) - set font ${font!.id}`, 'ok')
        return
      }
      if (verb === 'remove' || verb === 'rm') {
        const q = rest.join(' ')
        if (!q) fail('usage: fonts remove <font>')
        const custom = allFonts().filter((f) => f.custom)
        const font = custom.find((f) => f.id.toLowerCase() === q.toLowerCase()) ?? pickByName(custom, (f) => f.name, q) ?? fail(`no custom font "${q}" (fonts lists them)`)
        await deleteFont(font.id)
        ctx.print(`removed ${font.name}`, 'ok')
        return
      }
      fail('usage: fonts [import | add <installed font name> | remove <font>]')
    },
  },
  {
    name: 'nav', aliases: ['menu', 'navbar'], group: 'Settings', usage: 'nav [show|hide|toggle <item> | move <item> <up|down|top|bottom|n> | reset]',
    description: 'List the menu items and bottom buttons, show or hide them, reorder them (bar and pill; the side menu keeps fixed sections), or reset to the defaults (same as Settings > Menu items)',
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return NAV_VERBS.filter((v) => v.startsWith(p))
      const verb = before[0].toLowerCase()
      if (before.length === 1 && ['show', 'hide', 'toggle', 'move'].includes(verb)) return navEntries().map((e) => e.id).filter((id) => id.startsWith(p))
      if (before.length === 2 && verb === 'move') return ['up', 'down', 'top', 'bottom'].filter((v) => v.startsWith(p))
      return []
    },
    run: (args, ctx) => {
      const [verb, ...rest] = args.trim().split(/\s+/).filter(Boolean)
      if (!verb) {
        const rows = navEntries()
        const line = (e: NavEntry, i: number): string => `${String(i + 1).padStart(2)}  ${e.id.padEnd(16)}${e.label.padEnd(18)}${e.section ? e.section.padEnd(11) : ''}${e.visible ? 'shown' : 'hidden'}`
        ctx.print(`Menu tabs${sideMenuActive() ? ' (side menu)' : ''}\n${rows.filter((e) => e.kind === 'tab').map(line).join('\n')}\n\nBottom buttons\n${rows.filter((e) => e.kind === 'button').map(line).join('\n')}`)
        return
      }
      const v = verb.toLowerCase()
      if (v === 'reset') {
        const s = st()
        s.setNavOrder(DEFAULT_NAV_ORDER)
        s.resetSideNav()
        s.setNavControlOrder(DEFAULT_NAV_CONTROL_ORDER)
        for (const [id, on] of Object.entries(DEFAULT_NAV_VISIBILITY)) s.setNavItemVisible(id as ViewType, on)
        for (const [id, on] of Object.entries(DEFAULT_NAV_CONTROL_VISIBILITY)) s.setNavControlVisible(id, on)
        ctx.print('menu reset to the defaults', 'ok')
        return
      }
      if (!NAV_VERBS.includes(v)) fail(`unknown option "${verb}" (show, hide, toggle, move, reset)`)
      if (rest.length === 0) fail(`usage: nav ${v} <item>${v === 'move' ? ' <up|down|top|bottom|n>' : ''}`)
      if (v === 'move') {
        if (rest.length < 2) fail('usage: nav move <item> <up|down|top|bottom|n>')
        const e = findNavEntry(rest.slice(0, -1).join(' '))
        moveNavEntry(e, rest[rest.length - 1].toLowerCase())
        const group = navEntries().filter((x) => x.kind === e.kind)
        ctx.print(`${e.label} is now #${group.findIndex((x) => x.id === e.id) + 1} of ${group.length}`, 'ok')
        return
      }
      const e = findNavEntry(rest.join(' '))
      setNavVisible(e, v === 'toggle' ? !e.visible : v === 'show')
      ctx.print(`${e.label.trim()}: ${findNavEntry(e.id).visible ? 'shown' : 'hidden'}`, 'ok')
    },
  },
  {
    name: 'home-sections', aliases: ['homesections'], group: 'Settings', usage: 'home-sections [show|hide|toggle <section>]',
    description: 'List the Home screen sections or show/hide one (same as Settings > Home screen)',
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return ['show', 'hide', 'toggle'].filter((v) => v.startsWith(p))
      return before.length === 1 ? HOME_SECTIONS.map((x) => x.id).filter((id) => id.startsWith(p)) : []
    },
    run: (args, ctx) => {
      const [verb, ...rest] = args.trim().split(/\s+/).filter(Boolean)
      const vis = (id: string): boolean => isHomeSectionVisible(id, st().homeSectionVisibility)
      if (!verb) {
        ctx.print(HOME_SECTIONS.map((x) => `${x.id.padEnd(12)}${x.label.padEnd(24)}${vis(x.id) ? 'shown' : 'hidden'}`).join('\n'))
        return
      }
      const v = verb.toLowerCase()
      if (!['show', 'hide', 'toggle'].includes(v) || rest.length === 0) fail('usage: home-sections [show|hide|toggle <section>]')
      const name = rest.join(' ')
      const section = HOME_SECTIONS.find((x) => x.id === name.toLowerCase()) ?? pickByName(HOME_SECTIONS, (x) => x.id, name) ?? pickByName(HOME_SECTIONS, (x) => x.label, name) ?? fail(`no section "${name}" (try: home-sections)`)
      st().setHomeSectionVisible(section.id, v === 'toggle' ? !vis(section.id) : v === 'show')
      ctx.print(`${section.label}: ${vis(section.id) ? 'shown' : 'hidden'}`, 'ok')
    },
  },
  {
    name: 'era-covers', aliases: ['eracovers'], group: 'Settings', usage: 'era-covers [set <era> <url|path> | reset <era> | reset --all]',
    description: "List your era covers, or set/reset one. An era cover replaces the shared cover on that era's unreleased songs; it is saved to your account (same as Settings > Playback > Era covers)",
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return ['set', 'reset'].filter((v) => v.startsWith(p))
      return before.length === 1 ? listEras().map((e) => e.name).filter((n) => n.toLowerCase().startsWith(p)) : []
    },
    run: async (args, ctx) => {
      await loadEraFullNames().catch(() => {})
      const eras = listEras().map((e) => e.name)
      const covers = st().eraCovers
      const [verb, ...rest] = args.trim().split(/\s+/).filter(Boolean)
      if (!verb || verb === 'ls') {
        const names = eras.length ? eras : Object.keys(covers)
        ctx.print(names.map((n) => `${n.padEnd(14)}${covers[n] ?? '-'}`).join('\n'))
        ctx.print(`${Object.keys(covers).length} custom`)
        return
      }
      const findEra = (typed: string): string | null =>
        eras.find((n) => n.toLowerCase() === typed.toLowerCase()) ?? pickByName(eras, (n) => n, typed)
      if (verb === 'reset') {
        if (rest[0] === '--all') {
          const all = Object.keys(covers)
          for (const era of all) st().setEraCoverOverride(era, null)
          ctx.print(`Reset ${all.length} era cover${all.length === 1 ? '' : 's'}`, 'ok')
          return
        }
        const era = findEra(rest.join(' ')) ?? fail(`no era "${rest.join(' ')}" (try: era-covers)`)
        st().setEraCoverOverride(era, null)
        ctx.print(`${era}: default cover`, 'ok')
        return
      }
      if (verb !== 'set' || rest.length < 2) fail('usage: era-covers [set <era> <url|path> | reset <era> | reset --all]')
      // Era names and storage paths can both hold spaces: take the longest
      // leading run of words that names an era, and the rest is the cover.
      for (let i = rest.length - 1; i >= 1; i--) {
        const typed = rest.slice(0, i).join(' ')
        const era = eras.find((n) => n.toLowerCase() === typed.toLowerCase())
        if (!era) continue
        const cover = rest.slice(i).join(' ')
        st().setEraCoverOverride(era, cover)
        ctx.print(`${era}: ${cover}`, 'ok')
        return
      }
      fail(`no era named at the start of "${rest.join(' ')}" (try: era-covers)`)
    },
  },
  {
    name: 'debuglog', aliases: ['debug-log', 'record'], group: 'Settings', usage: 'debuglog [start [--anon|--no-anon]|stop [--view]|discard|open [--all] [--json]|anon [on|off]]',
    covers: ['debugLog.openDebugLogFile', 'debugLog.openDebugLogBlob'],
    description: 'Record console messages and network requests, then save them to a file to send us; open reads a saved log back - prints its summary and problems (--all: every event) and shows it in the viewer. Anonymous mode (anon on, or start --anon) leaves out device details and scrubs your username, email, IP and folder paths (same as Settings > About > Record debug log / Open log / Anonymous)',
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return ['start', 'stop', 'discard', 'open', 'anon'].filter((v) => v.startsWith(p))
      return before.length === 1 && before[0].toLowerCase() === 'anon' ? ['on', 'off'].filter((v) => v.startsWith(p)) : []
    },
    run: async (args, ctx) => {
      const { rest, bool } = parseArgs(args)
      const verb = (rest[0] ?? '').toLowerCase()
      const on = isDebugRecording()
      if (verb === 'anon' || verb === 'anonymous') {
        const want = (rest[1] ?? '').toLowerCase()
        if (want && !['on', 'off'].includes(want)) fail('usage: debuglog anon [on|off]')
        if (want) setDebugAnonymousPref(want === 'on')
        ctx.print(`anonymous mode ${getDebugAnonymousPref() ? 'on' : 'off'} for the next recording${on ? ` (this one is ${isDebugRecordingAnonymous() ? 'anonymous' : 'not anonymous'})` : ''}`, want ? 'ok' : undefined)
        return
      }
      if (verb === 'open' || verb === 'view') {
        // The picker has to open straight off the keypress, before any await.
        const log = await openDebugLogFile()
        if (!log) { ctx.print('cancelled', 'dim'); return }
        printDebugLog(ctx, log, bool.has('all'), bool.has('json'))
        return
      }
      if (!verb || verb === 'status') {
        ctx.print(on ? `recording${isDebugRecordingAnonymous() ? ' (anonymous)' : ''} - ${Math.round((Date.now() - debugRecordingStartedAt()) / 1000)}s, ${debugRecordingCount()} events (debuglog stop saves it)` : 'not recording (debuglog start)', on ? 'ok' : 'dim')
        return
      }
      if (verb === 'start') {
        if (on) { ctx.print('already recording', 'dim'); return }
        const anonymous = bool.has('anon') || bool.has('anonymous') ? true : bool.has('no-anon') ? false : undefined
        startDebugRecording({ anonymous })
        ctx.print(`recording console and network activity${isDebugRecordingAnonymous() ? ' (anonymous)' : ''} - reproduce the problem, then run debuglog stop`, 'ok')
        return
      }
      if (verb === 'stop' || verb === 'save') {
        if (!on) fail('debuglog: not recording')
        const anonymous = isDebugRecordingAnonymous()
        const { blob, filename, count } = stopAndDownloadDebugRecording()
        ctx.print(`saved ${anonymous ? 'anonymous ' : ''}debug log (${count} events) - ${filename}`, 'ok')
        if (bool.has('view') || bool.has('open')) printDebugLog(ctx, await openDebugLogBlob(blob, filename), bool.has('all'), bool.has('json'))
        return
      }
      if (verb === 'discard') {
        if (!on) fail('debuglog: not recording')
        discardDebugRecording()
        ctx.print('recording discarded', 'ok')
        return
      }
      fail('usage: debuglog [start [--anon|--no-anon]|stop [--view]|discard|open [--all] [--json]|anon [on|off]]')
    },
  },
  {
    name: 'api', group: 'Settings', usage: 'api [set <url> | reset | rule <prefix> <url> | unrule <prefix>]',
    description: 'Show or change the API base, and route path prefixes (/cdn, /chat…) to other servers (same as Settings > About). A change reloads the page',
    complete: (before, partial) => {
      const p = partial.toLowerCase()
      if (before.length === 0) return API_SUBS.filter((v) => v.startsWith(p))
      return before.length === 1 && before[0].toLowerCase() === 'unrule' ? getRouteRules().map((r) => r.prefix).filter((x) => x.startsWith(p)) : []
    },
    run: (args, ctx) => {
      const [sub = '', ...rest] = args.trim().split(/\s+/).filter(Boolean)
      const verb = sub.toLowerCase()
      if (!verb || verb === 'show') {
        const rules = getRouteRules()
        const how = getServerOverride() ? '' : ' (default)'
        ctx.print(`API ${JWAPI_BASE}${how}${rules.length ? `\n${rules.map((r) => `  ${r.prefix.padEnd(14)} -> ${r.base}`).join('\n')}` : '\nno route rules'}`)
        return
      }
      if (verb === 'set') {
        const url = normalizeServerUrl(rest[0] ?? '') ?? fail('usage: api set <url>  (a server address, e.g. staging.example.com/juicewrld; https unless it is local)')
        ctx.print(`API base -> ${url} - reloading…`, 'ok')
        reloadAfter(() => setServerOverride(url))
        return
      }
      if (verb === 'reset') {
        if (!getServerOverride() && getRouteRules().length === 0) { ctx.print(`already on the default (${DEFAULT_JWAPI_BASE})`, 'dim'); return }
        ctx.print('API base and route rules cleared - reloading…', 'ok')
        reloadAfter(() => { setRouteRules([]); setServerOverride(null) })
        return
      }
      if (verb === 'rule') {
        const prefix = normalizePrefix(rest[0] ?? '')
        const usage = 'usage: api rule <prefix> <url>  (e.g. api rule /cdn https://cdn.example.com/juicewrld)'
        if (!prefix) fail(usage)
        const base = normalizeServerUrl(rest[1] ?? '') ?? fail(usage)
        ctx.print(`${prefix} -> ${base} - reloading…`, 'ok')
        reloadAfter(() => setRouteRules([...getRouteRules().filter((r) => r.prefix !== prefix), { prefix, base }]))
        return
      }
      if (verb === 'unrule') {
        const prefix = normalizePrefix(rest[0] ?? '')
        if (!getRouteRules().some((r) => r.prefix === prefix)) fail(`unrule: ${prefix || '?'}: no such rule (api lists them)`)
        ctx.print(`removed rule ${prefix} - reloading…`, 'ok')
        reloadAfter(() => setRouteRules(getRouteRules().filter((r) => r.prefix !== prefix)))
        return
      }
      fail('usage: api [set <url> | reset | rule <prefix> <url> | unrule <prefix>]')
    },
  },
  {
    name: 'settings', group: 'Settings', usage: 'settings [filter]', description: 'List every setting you can change here with its current value',
    run: (args, ctx) => {
      const q = args.trim().toLowerCase()
      const rows = SETTINGS.filter((s) => !q || s.key.includes(q) || s.desc.toLowerCase().includes(q))
      if (rows.length === 0) { ctx.print(`no settings match "${args.trim()}"`, 'dim'); return }
      ctx.print(rows.map((s) => `${s.key.padEnd(23)}${show(s).padEnd(16)}${s.desc}`).join('\n'))
    },
  },
  {
    name: 'set', aliases: ['config'], group: 'Settings', usage: 'set <setting> [value]',
    description: 'Show or change a setting (same as the Settings screen). "set <setting>" shows its value and choices; "settings" lists them all',
    complete: (before, partial) => {
      if (before.length === 0) return SETTINGS.map((s) => s.key).filter((k) => k.startsWith(partial.toLowerCase()))
      if (before.length === 1) {
        const s = SETTINGS.find((x) => x.key === before[0].toLowerCase())
        if (!s) return []
        const options = s.kind === 'bool' ? ['on', 'off', 'toggle'] : s.kind === 'enum' ? (s.options?.() ?? []).map((o) => o.value) : s.kind === 'color' && s.key !== 'accent' ? ['auto'] : []
        return options.filter((o) => o.toLowerCase().startsWith(partial.toLowerCase()))
      }
      return []
    },
    run: async (args, ctx) => {
      const [key, ...rest] = args.trim().split(/\s+/)
      if (!key) fail('usage: set <setting> [value]  (settings lists them)')
      const setting = findSetting(key)
      if (rest.length === 0) { ctx.print(`${setting.key} = ${show(setting)}\n  ${setting.desc} · ${describeRange(setting)}`); return }
      await applySetting(setting, rest.join(' '))
      ctx.print(`${setting.key} = ${show(setting)}`, 'ok')
    },
  },
]
