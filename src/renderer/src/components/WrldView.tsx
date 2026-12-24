import { SwapIcon } from './PlayerMotion'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, memo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Music, Radio, Search, X, ChevronDown, ChevronLeft, Play, Pause, SkipBack, SkipForward as SkipFwd, Shuffle, Repeat, Repeat1, Volume2, VolumeX, MoreHorizontal, Info, Heart, ListMusic, GripVertical, Trash2, Download, History, SlidersHorizontal, RefreshCw, TextQuote, Loader2, Settings2, Star, Ban } from 'lucide-react'
import { useWrldCollapseOut, useWrldExpandIn } from '../lib/wrldExpand'
import { lazyOverlay } from '../lib/lazyView'
import { ModalOverlay, LockToggle } from './Modal'
import CoverEditor from './CoverEditor'
import { useStore, useStorePick } from '../store/useStore'
import { SungLineNote } from './LyricAnnotations'
import { notesOnLine, useNoteColors, usePlacedAnnotations } from '../hooks/useSongAnnotations'
import { lyricLinesOf } from '../lib/annotationAnchors'
import { useShallow } from 'zustand/react/shallow'
import { getCurrentLineIndex, getHeldLines, sameHeldLines, downloadSyncedLyrics, lyricRuns, plainLineRuns, useLyricsVisible, lyricsLoading } from '../lib/lyrics'
import { formatDuration } from '../lib/format'
import { setEqAnchor } from '../lib/eqAnchor'
import { DevicesPlainButton } from './DevicesBarButton'
import { seekAudio, getAudioDuration, usePlayerLoading } from './Player'
import { getSongById, songToTrack, playlistCoverUrl, smallCoverUrl, fullCoverUrl, loadAllSongs } from '../lib/juicewrldApi'
import type { JWApiSong } from '../lib/juicewrldApi'
import * as albumsApi from '../lib/albumsApi'
import type { Album as WrldAlbum } from '../lib/albumsApi'
import { EFFECTS_SUPPORTED, fxInUse } from '../lib/audioEffects'
import { useVersionPrefToggles } from '../hooks/useVersionPrefToggles'
import { useSongVersions } from '../hooks/useSongVersions'
import { useSongFieldSearch } from '../hooks/useSongFieldSearch'
import { usePresence } from '../hooks/usePresence'
import { addSongsInBackground } from '../lib/optimisticPlaylist'
import * as userApi from '../lib/userApi'
// Next goes through Player's handler, like the bottom bar, tray and hotkey:
// repeat-one restarts, crossfade is cancelled, and an empty queue offers radio.
import { runHotkeyAction } from '../lib/hotkeys'
import { useCanEdit } from '../hooks/useChannelRoles'
import { AlbumArtThumbnail } from './AlbumArtThumbnail'
import { FallbackImg, ProgressiveCover } from './ProgressiveCover'
import SongContextMenu from './SongContextMenu'
import { SearchHelpButton } from './SearchHelpPopover'
import ContextMenu from './ContextMenu'
import RadioChatPanel from './RadioChatPanel'
import RadioFmControls from './RadioFmControls'
import WrldFmWidget from './WrldFmWidget'
import WrldPartyWidget from './WrldPartyWidget'
import WrldCommentsWidget from './WrldCommentsWidget'
import { getSkin } from '../lib/skins'
import WrldVisualizer from './WrldVisualizer'
import WrldWidgets from './WrldWidgets'
import LyricStageView from './LyricStageView'
import { lyricLineOfTarget, openLyricLineMenu, plainLineAtPoint } from '../lib/lyricLineMenu'
import { playingSeconds } from '../desktop/playClock'
import WordLyricLine, { BackingLyricLines, LyricRunsText } from './WordLyricLine'
import LyricsControls from './LyricsControls'
import { useVizStore } from '../store/vizStore'
import { setTermFullscreen } from '../lib/terminal/fullscreenStore'
import {
  useWrldArt, useArtTextContrast, useWrldLyricsSource, useWrldNowPlaying,
  usePlayVersion,
} from '../hooks/useWrldCore'

// Pulls in html-to-image for the export - only worth downloading once opened.
import { SHARE_LYRICS_EVENT } from '../lib/desktopBridge'
const ShareLyricsModal = lazyOverlay(() => import('./ShareLyricsModal'))

// What the desktop side panel is showing. The exit times are kept in sync with
// the wrld-panel-out and wrld-view-out durations in index.css.
type PanelView = 'queue' | 'lyrics' | 'radio'
const PANEL_EXIT_MS = 360
const VIEW_EXIT_MS = 220
const SPLIT_GLIDE_MS = 650
// The album index WRLD last built. WRLD remounts on every visit; starting from
// the last one (and the last album list) means the refresh on mount finds
// nothing new and doesn't re-render the whole page.
let albumSongIndexMemo: Map<string, JWApiSong> | null = null

// One view in the desktop side panel (lyrics, queue, FM radio). Its entrance
// plays only when it replaces another view in an already-open panel - when the
// whole panel is sliding in, a second motion stacked inside it is just more to
// composite, and reads busier. Decided each time it's shown, since the queue
// stays mounted and is only hidden in between.
function WrldPanelLayer({ visible = true, exiting, animateIn, className, children }: {
  visible?: boolean
  exiting: boolean
  animateIn: boolean
  className: string
  children: React.ReactNode
}): JSX.Element {
  const [enter, setEnter] = useState(animateIn)
  const [wasVisible, setWasVisible] = useState(visible)
  if (visible !== wasVisible) {
    setWasVisible(visible)
    if (visible) setEnter(animateIn)
  }
  return (
    <div
      className={`${className} ${exiting ? 'animate-wrld-view-out' : enter ? 'animate-wrld-view-in' : ''}`}
      style={visible ? undefined : { display: 'none' }}
    >
      {children}
    </div>
  )
}

export default function WrldView(): JSX.Element {
  const {
    currentTrack, currentTrackFull, account, theme,
    radioFmActive, setRadioFmActive, radioFmIsLive, radioFmNowPlaying,
    radioFmMatchedSong,
    playlists,
    playTrack,
    isPlaying, setIsPlaying, volume, setVolume,
    shuffle, repeat, toggleShuffle, toggleRepeat,
    showQueue, setShowQueue,
    audioOutput, setAudioOutput,
    wrldThemeBackground,
    gradientsEnabled,
    toggleEqPanel, eqFxActive,
    lyricsOverride,
  } = useStore(useShallow(s => ({
    currentTrack: s.currentTrack,
    currentTrackFull: s.currentTrackFull,
    account: s.account,
    theme: s.theme,
    radioFmActive: s.radioFmActive,
    setRadioFmActive: s.setRadioFmActive,
    radioFmIsLive: s.radioFmIsLive,
    radioFmNowPlaying: s.radioFmNowPlaying,
    radioFmMatchedSong: s.radioFmMatchedSong,
    playlists: s.playlists,
    playTrack: s.playTrack,
    isPlaying: s.isPlaying,
    setIsPlaying: s.setIsPlaying,
    volume: s.volume,
    setVolume: s.setVolume,
    shuffle: s.shuffle,
    repeat: s.repeat,
    toggleShuffle: s.toggleShuffle,
    toggleRepeat: s.toggleRepeat,
    showQueue: s.showQueue,
    setShowQueue: s.setShowQueue,
    audioOutput: s.audioOutput,
    setAudioOutput: s.setAudioOutput,
    wrldThemeBackground: s.wrldThemeBackground,
    gradientsEnabled: s.gradientsEnabled,
    toggleEqPanel: s.toggleEqPanel,
    // Same "anything non-neutral" indicator as the player bar's EQ button.
    eqFxActive: s.eqEnabled || s.playbackSpeed !== 1 || s.eqBalance !== 0 || s.eqMono || s.eqBoost !== 1 || s.skipSilence || s.reverbEnabled || fxInUse(s.audioFx, s.eqEnabled),
    lyricsOverride: s.lyricsOverride,
  })))

  // Skins beyond the classic pair mean `theme === 'dark'` no longer covers
  // "is this a dark look" - Ocean, Mocha, etc. need the dark treatment too.
  const isDarkSkin = getSkin(theme).dark
  const vizUseArtwork = useVizStore(s => s.vizUseArtwork)
  const useThemeBackground = wrldThemeBackground || !vizUseArtwork

  const [showShareLyrics, setShowShareLyrics] = useState(false)
  const openShareLyrics = useCallback(() => setShowShareLyrics(true), [])
  // The Widgets layout hides the song menu this is normally opened from; its own menus send the same ask.
  useEffect(() => {
    window.addEventListener(SHARE_LYRICS_EVENT, openShareLyrics)
    return () => window.removeEventListener(SHARE_LYRICS_EVENT, openShareLyrics)
  }, [openShareLyrics])
  const [showLyricsSettings, setShowLyricsSettings] = useState(false)

  const { artSrc, artError, setArtError, coverSongId } = useWrldArt(
    radioFmActive, radioFmMatchedSong, radioFmNowPlaying, currentTrackFull, currentTrack,
  )

  // Right-click the cover for the same "Change cover" picker the mobile
  // long-press opens (see WrldView.mobile.tsx) - reached directly instead of
  // via Song info, so a plain local modal rather than the global infoSongId
  // host, which would pull in the rest of Song info around it.
  const [coverPickerSong, setCoverPickerSong] = useState<JWApiSong | null>(null)
  const [showCoverPicker, setShowCoverPicker] = useState(false)
  const openCoverPicker = (e: React.MouseEvent): void => {
    e.preventDefault()
    if (coverSongId == null) return
    setCoverPickerSong(null)
    setShowCoverPicker(true)
    getSongById(coverSongId)
      .then(song => setCoverPickerSong(song))
      .catch(() => setShowCoverPicker(false))
  }

  // Remember the volume before muting so unmuting restores it, instead of
  // jumping to a hardcoded level (mirrors the Player bar's toggleMute).
  const prevVolumeRef = useRef(volume || 0.8)
  useEffect(() => { if (volume > 0) prevVolumeRef.current = volume }, [volume])
  const toggleMute = (): void => setVolume(volume === 0 ? (prevVolumeRef.current || 0.8) : 0)

  // Audio output device picker - mirrors the Player bar's (the bottom bar is
  // hidden on this page, so WRLD needs its own copy of this control instead
  // of inheriting it for free).
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([])
  const [showOutputPicker, setShowOutputPicker] = useState(false)
  const outputBtnRef = useRef<HTMLButtonElement>(null)
  const [outputRect, setOutputRect] = useState<{ left: number; top: number; bottom: number } | null>(null)

  useEffect(() => {
    // Absent in some iOS Safari contexts - see Player.tsx's equivalent effect.
    if (!navigator.mediaDevices) return
    const enumerate = async (): Promise<void> => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        setOutputDevices(devices.filter((d) => d.kind === 'audiooutput'))
      } catch { /* ignore */ }
    }
    enumerate()
    navigator.mediaDevices.addEventListener('devicechange', enumerate)
    return () => navigator.mediaDevices.removeEventListener('devicechange', enumerate)
  }, [])

  const openOutputPicker = (): void => {
    if (!outputBtnRef.current) return
    const r = outputBtnRef.current.getBoundingClientRect()
    setOutputRect({ left: r.left, top: r.top, bottom: r.bottom })
    setShowOutputPicker((v) => !v)
  }

  // Keep the queue panel mounted after its first open instead of unmounting
  // it on close - same reasoning as the app-wide QueuePanel in App.tsx:
  // unmounting destroys every cover <img>, so reopening the queue made them
  // all reload/re-decode from scratch instead of just reappearing.
  const [queueEverOpened, setQueueEverOpened] = useState(showQueue)
  useEffect(() => { if (showQueue) setQueueEverOpened(true) }, [showQueue])

  const [fmTab, setFmTab] = useState<'radio' | 'chat' | 'lyrics'>('radio')
  // Fullscreen renders the page through a portal (covers the sidebar/other
  // chrome) AND requests real OS/browser-level fullscreen - the portal alone
  // only fills the app window, not the actual screen.
  const [fullscreen, setFullscreen] = useState(false)
  const fullscreenRef = useRef(false)
  fullscreenRef.current = fullscreen
  // The portal root, so the Escape handler below can tell "the fullscreen view
  // is the top layer" from "a modal/popover is stacked on top of it".
  const fsOverlayRef = useRef<HTMLDivElement>(null)
  // The page itself, in the tab or inside the fullscreen portal - where the
  // visualizer measures its layout from.
  const pageRef = useRef<HTMLDivElement>(null)
  // Slides up from the player bar when opened from it (lib/wrldExpand.ts).
  useWrldExpandIn(pageRef)
  useWrldCollapseOut(pageRef)

  const isElectronApp = navigator.userAgent.includes('Electron')
  const elFullscreen = (window as any).electron

  const enterFullscreen = (): void => {
    if (isElectronApp) elFullscreen?.setFullscreen?.(true)
    else document.documentElement.requestFullscreen?.().catch(() => {})
    setFullscreen(true)
  }
  const exitFullscreen = (): void => {
    if (isElectronApp) elFullscreen?.setFullscreen?.(false)
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    setFullscreen(false)
  }

  // Keep React state in sync when fullscreen is entered/exited by something
  // other than our own button - F11 (Electron, see main.js), OS window-manager
  // gestures, or the browser's native Escape-exits-fullscreen behavior (web).
  useEffect(() => {
    if (isElectronApp) {
      let pending = true
      const off = elFullscreen?.onFullscreenChange?.((v: boolean) => {
        pending = false
        setFullscreen(v)
      })
      // The terminal can hand back a window that's already fullscreen.
      void elFullscreen?.isFullscreen?.().then((v: boolean) => {
        if (pending) setFullscreen(v)
      }).catch(() => {})
      return () => { pending = false; off?.() }
    }
    const onChange = (): void => setFullscreen(!!document.fullscreenElement)
    onChange()
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [isElectronApp])

  // The web Fullscreen API exits on Escape by itself (caught by the listener
  // above). Electron's setFullScreen has no built-in Escape binding though,
  // so handle it ourselves there.
  useEffect(() => {
    if (!fullscreen || !isElectronApp) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      // Don't yank the whole view out from under an overlay that's stacked on
      // top of it - Escape belongs to whatever is frontmost. Every overlay in
      // the app lays down a full-screen backdrop, so "is something else on
      // top" is just "what's painted at the centre of the screen".
      const top = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
      if (top && fsOverlayRef.current && !fsOverlayRef.current.contains(top)) return
      exitFullscreen()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreen, isElectronApp])

  // The terminal takes over fullscreen; other destinations leave it.
  useEffect(() => () => {
    if (!fullscreenRef.current) return
    if (useStore.getState().activeView === 'terminal') {
      setTermFullscreen(true)
      return
    }
    if (isElectronApp) elFullscreen?.setFullscreen?.(false)
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
  }, [])

  // Mirror fullscreen into the global store so App.tsx can hide the
  // frameless-window title bar controls (minimize/maximize/close) - they'd
  // otherwise float over this immersive view regardless of how fullscreen
  // was entered/exited (button, F11, Escape, or unmount).
  const setWrldFullscreen = useStore(s => s.setWrldFullscreen)
  useEffect(() => {
    setWrldFullscreen(fullscreen)
    return () => setWrldFullscreen(false)
  }, [fullscreen, setWrldFullscreen])

  // The Widgets layout puts the desktop's player, playlist and clock in place of WRLD's own player and lyrics, in or
  // out of fullscreen. Those are hidden with display rather than unmounted, so switching back doesn't restart the
  // lyric scroll or refetch anything.
  const wrldWidgets = useVizStore(s => s.wrldWidgets)
  const hideForViz = wrldWidgets ? { display: 'none' } : undefined

  const textIsDark = useArtTextContrast(artSrc, artError, isDarkSkin, radioFmActive, useThemeBackground ? !isDarkSkin : null)

  // ── Albums state ─────────────────────────────────────────────────────────────
  // Album objects carry track paths, not full song metadata, so a
  // path→song lookup built from the whole catalog resolves each track's
  // name/art/id for display and playback - same ?all=true fetch the
  // versions table uses, and it shares that fetch's cache.
  const [wrldAlbums, setWrldAlbums] = useState<WrldAlbum[]>(() => albumsApi.lastFetchedAlbums() ?? [])
  const [albumSongIndex, setAlbumSongIndex] = useState<Map<string, JWApiSong>>(() => albumSongIndexMemo ?? new Map())
  const [selectedAlbumId, setSelectedAlbumId] = useState<number | null>(null)
  const [playingAlbumSongPath, setPlayingAlbumSongPath] = useState<string | null>(null)

  useEffect(() => {
    albumsApi.fetchAlbums().then(setWrldAlbums).catch(() => {})
    loadAllSongs()
      .then(list => setAlbumSongIndex(albumSongIndexMemo = albumsApi.indexSongsByPath(list)))
      .catch(() => {})
  }, [])

  // Subscribed rather than peeked so a cover/name personalized while the
  // notch is open shows up without a reload.
  const songPrefs = useStore(s => s.songPrefs)

  const handlePlayAlbumSong = (path: string) => {
    const song = albumSongIndex.get(path)
    if (!song) return
    setPlayingAlbumSongPath(path)
    playTrack(songToTrack(song))
    setPlayingAlbumSongPath(null)
  }

  // ─────────────────────────────────────────────────────────────────────────────

  // Sibling versions of the currently playing song (v1/v2/TV Mix/etc, linked
  // via juicewrldapi's /versions/ table - see versionsApi.ts), shown as
  // a single notch menu next to the cover art, each with the same prefer
  // (star) / exclude (ban) toggles as the Change-version menu - and the same
  // list and cache (useSongVersions). This notch just labels each by its
  // version alone, since the song itself is already on screen. The menu
  // lists the song playing first (marked, not playable from there) so its own
  // version can be starred or banned too.
  const versionSongId = !radioFmActive && currentTrack ? userApi.trackIdToSongId(currentTrack.id) : null
  const { versions: songVersionOptions, current: songVersionCurrent, members: songVersionMembers } = useSongVersions(versionSongId)
  const songVersions = useMemo(
    () => (songVersionOptions ?? []).map(v => ({ songId: v.song.id, label: v.version ?? v.versionTitle, version: v.version, current: false })),
    [songVersionOptions]
  )
  const songVersionRows = useMemo(
    () => (songVersionCurrent
      ? [{ songId: songVersionCurrent.song.id, label: songVersionCurrent.version ?? songVersionCurrent.versionTitle, version: songVersionCurrent.version, current: true }, ...songVersions]
      : songVersions),
    [songVersionCurrent, songVersions]
  )
  const [songVersionMenuOpen, setSongVersionMenuOpen] = useState(false)
  // Portaled + measured rather than anchored inline: the menu is anchored to
  // the cover art, which lives inside the (overflow-y-auto) left column, and
  // an absolutely positioned child counts toward its scroll box. A song with
  // enough versions therefore grew the column hundreds of px of phantom
  // scrollable height, so the whole interface half scrolled off under a big
  // empty gap even though the controls fit fine. Same reason the output-device
  // picker below is portaled.
  const songVersionBtnRef = useRef<HTMLButtonElement>(null)
  const songVersionMenuRef = useRef<HTMLDivElement>(null)
  const [songVersionMenuPos, setSongVersionMenuPos] = useState({ top: 0, right: 0 })

  // Keep the portaled version menu pinned beside its button: vertically
  // centred on the notch, then clamped so a long version list can't run off
  // the top or bottom of the window (it scrolls internally past that).
  useLayoutEffect(() => {
    if (!songVersionMenuOpen) return
    const place = (): void => {
      const btn = songVersionBtnRef.current
      const el = songVersionMenuRef.current
      if (!btn || !el) return
      const b = btn.getBoundingClientRect()
      const h = el.offsetHeight
      setSongVersionMenuPos({
        top: Math.min(Math.max(12, b.top + b.height / 2 - h / 2), Math.max(12, window.innerHeight - 12 - h)),
        right: Math.max(12, window.innerWidth - b.left + 12),
      })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [songVersionMenuOpen, songVersionRows])

  const handlePlayVersion = usePlayVersion()
  const songVersionPrefs = useVersionPrefToggles(songVersionMembers)

  const { rawLyrics, isSynced, isEditor, syncedLines } = useWrldLyricsSource(
    radioFmActive, radioFmMatchedSong, currentTrackFull, account,
  )
  // FM's Radio/Lyrics tabs stand on their own regardless of lyrics
  // availability, so the manual override only applies to normal playback -
  // same scope as the auto-collapse behavior it's overriding.
  // currentTrackFull is null (or still the previous song's) for a beat after
  // every track change - that counts as pending too, or with lyrics toggled
  // off (override on) the empty lyrics flipped the column open until they loaded.
  const lyricsVisible = useLyricsVisible(!!rawLyrics, lyricsOverride, !radioFmActive && lyricsLoading(currentTrack, currentTrackFull))
  // FM's column is on by default and the override turns it off; otherwise the
  // override is XORed against whether lyrics exist.
  const showLyricsColumn = radioFmActive ? !lyricsOverride : showQueue || lyricsVisible
  const lyricsShown = !radioFmActive && !showQueue && lyricsVisible
  // Lyrics show when the held has-lyrics value !== override, so these pick the
  // override that shows or hides them for the current track. From the queue
  // it switches straight to lyrics rather than closing the column.
  const toggleLyricsPanel = (): void => {
    const s = useStore.getState()
    const hasLyrics = lyricsVisible !== lyricsOverride
    if (showQueue) { s.setShowQueue(false); s.setLyricsOverride(!hasLyrics) }
    else s.setLyricsOverride(lyricsVisible ? hasLyrics : !hasLyrics)
  }

  // Desktop panel animation. The column outlives showLyricsColumn by its exit
  // animation, still showing whatever view it had (the stores have already
  // moved on - closing from the queue flips showQueue off, which would swap
  // lyrics in on the way out). Views inside crossfade the same way. While the
  // column is fully closed no view counts as shown, so reopening straight to
  // the queue doesn't play the lyrics' exit on the way in.
  const panelView: PanelView | null = !showLyricsColumn ? null
    : radioFmActive ? (fmTab === 'lyrics' ? 'lyrics' : 'radio')
    : showQueue ? 'queue' : 'lyrics'
  const panelPresence = usePresence(showLyricsColumn, PANEL_EXIT_MS)
  const lastPanelView = useRef<PanelView>('lyrics')
  if (panelView) lastPanelView.current = panelView
  const shownView = panelView ?? (panelPresence.exiting ? lastPanelView.current : null)
  const queuePresence = usePresence(shownView === 'queue', VIEW_EXIT_MS)
  const lyricsPresence = usePresence(shownView === 'lyrics', VIEW_EXIT_MS)
  // The fisheye throws things out past the lyrics' half (headlights, smoke, the flash off a gun): only the page's own
  // edge cuts them off. The left half stands over them (z-[1]).
  const lyricsSpill = useStore(s => s.desktop.lyrics.look === 'fisheye') && lyricsPresence.mounted
  const radioPresence = usePresence(shownView === 'radio', VIEW_EXIT_MS)
  // Whether a view arriving now is replacing another in an already-open panel
  // (it crossfades in) or arriving with the panel itself (the panel's slide is
  // the whole entrance) - see WrldPanelLayer.
  const panelWasOpen = useRef(showLyricsColumn)
  const viewCrossfade = panelWasOpen.current && showLyricsColumn
  useEffect(() => { panelWasOpen.current = showLyricsColumn })

  // The cover and controls glide between centred and the left half as the
  // panel opens or closes. The column's width snaps to its new size and a
  // transform carries its content over from where it was. This used to be a
  // width transition, which re-laid out and repainted the column - and the
  // 60px-blurred backdrop behind it - on every frame; a transform stays on
  // the compositor. Starts from wherever a still-running glide has it, so a
  // quick double toggle doesn't jump.
  const splitColRef = useRef<HTMLDivElement>(null)
  const splitWasOpen = useRef(showLyricsColumn)
  useLayoutEffect(() => {
    if (splitWasOpen.current === showLyricsColumn) return
    splitWasOpen.current = showLyricsColumn
    const col = splitColRef.current
    const width = col?.parentElement?.clientWidth ?? 0
    if (!col || !width || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // The column is max(50%, 320px) wide with the panel open, the full width
    // without, and centres its content - so the content moves by half the
    // difference.
    const half = Math.max(width / 2, 320)
    const full = Math.max(width, 320)
    const t = getComputedStyle(col).transform
    const inFlight = t && t !== 'none' ? new DOMMatrixReadOnly(t).m41 : 0
    col.getAnimations().forEach(a => a.cancel())
    const from = (showLyricsColumn ? full - half : half - full) / 2 + inFlight
    col.animate(
      [{ transform: `translateX(${from}px)` }, { transform: 'translateX(0)' }],
      { duration: SPLIT_GLIDE_MS, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    )
  }, [showLyricsColumn])

  // On the theme background these come from the skin's own text vars, so the
  // tab matches the rest of the app (and follows a skin change live) instead
  // of the fixed black/white pair the art treatment picks between. The two
  // faintest steps stay alpha-based - there's no theme var that dim, and
  // fading the primary color keeps them right on any skin.
  const txtPri   = useThemeBackground ? 'var(--text-primary)'   : textIsDark ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,1)'
  const txtSec   = useThemeBackground ? 'var(--text-secondary)' : textIsDark ? 'rgba(0,0,0,0.5)'  : 'rgba(255,255,255,0.5)'
  const txtTer   = useThemeBackground ? 'var(--text-muted)'     : textIsDark ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.3)'
  const txtFaint = textIsDark ? 'rgba(0,0,0,0.22)'  : 'rgba(255,255,255,0.2)'
  // Unplayed part of the progress/volume troughs. It used to be a hardcoded
  // white wash, which is invisible on a light surface - now it follows the
  // same polarity as the text.
  const trackBg  = textIsDark ? 'rgba(0,0,0,0.15)'  : 'rgba(255,255,255,0.18)'

  const handleAddToPlaylist = (playlistId: number): void => {
    const songId = currentTrack ? userApi.trackIdToSongId(currentTrack.id) : null
    if (songId != null) void addSongsInBackground(playlistId, [songId])
  }

  type NotchCategory = 'albums' | 'mixtapes' | 'unreleased' | 'playlists'
  const [notchCategory, setNotchCategory] = useState<NotchCategory>('albums')
  const [notchDropdownOpen, setNotchDropdownOpen] = useState(false)
  const NOTCH_LABELS: Record<NotchCategory, string> = { albums: 'Released Albums', mixtapes: 'Mixtapes & Singles', unreleased: 'Unreleased', playlists: 'Playlists' }
  const NOTCH_OPTIONS: { value: NotchCategory; label: string }[] = [
    { value: 'albums', label: 'Released Albums' },
    { value: 'mixtapes', label: 'Mixtapes & Singles' },
    { value: 'unreleased', label: 'Unreleased' },
    { value: 'playlists', label: 'Playlists' },
  ]

  const fmLabel    = radioFmActive
    ? (radioFmIsLive ? '999 FM · LIVE' : '999 FM · OFF')
    : radioFmIsLive === false ? '999 FM · OFF' : '999 FM'

  const { displayTitle, displayArtist, displayAlbum, fmDisabled, noTrack, toggleFm } = useWrldNowPlaying(
    radioFmActive, radioFmIsLive, radioFmNowPlaying, currentTrack,
  )

  // ArtBox / FmRadioPanel / AlbumsGrid / AlbumDetail are rendered via plain
  // function calls, NOT <JSX/> element syntax: they're (re)defined on every
  // WrldView render, so as JSX components React would see a brand-new type
  // each time and unmount/remount their whole subtree - album art re-decoded
  // and flickered, and any internal DOM/menu state was lost on every parent
  // re-render. As plain calls they're just part of this component's own tree.
  // (Corollary: they must not contain hooks of their own.)
  const ArtBox = ({ mobile }: { mobile: boolean }) => (
    <div
      className={mobile
        ? 'w-14 h-14 rounded-xl overflow-hidden shrink-0 shadow-lg'
        : 'rounded-3xl overflow-hidden shadow-[0_32px_80px_rgba(0,0,0,0.8)] w-full'}
      style={mobile ? {} : { aspectRatio: '1' }}
      data-viz={mobile ? undefined : 'cover'}
      // Right-click → "Change cover", same as mobile's long-press. Only on
      // the big desktop art, not the small header thumbnail (mobile=true) -
      // mirrors mobile only wiring this to its one large cover.
      onContextMenu={!mobile && coverSongId != null ? openCoverPicker : undefined}
    >
      {artSrc && !artError ? (
        // The mobile box is 56px, so the degraded cover is all it ever needs;
        // the desktop box is the biggest cover in the app and loads the full
        // one behind a degraded first paint.
        mobile
          // Keyed for the same reason as ProgressiveCover: reusing the element
          // across a track change leaves the old cover painted until the new
          // one decodes.
          ? <FallbackImg key={artSrc} sources={[smallCoverUrl(artSrc), fullCoverUrl(artSrc), artSrc]} alt="Album art" className="w-full h-full object-cover" onError={() => setArtError(true)} />
          : <ProgressiveCover src={artSrc} alt="Album art" className="w-full h-full object-cover" onError={() => setArtError(true)} />
      ) : radioFmActive ? (
        <div className="w-full h-full bg-gradient-to-br from-red-900/60 to-black flex flex-col items-center justify-center gap-2">
          <Radio className={`text-red-400 opacity-70 ${mobile ? 'w-6 h-6' : 'w-16 h-16'}`} />
          {!mobile && <span className="text-red-300/70 text-2xl font-bold tracking-widest">999 FM</span>}
        </div>
      ) : (
        <div className="w-full h-full bg-white/10 flex items-center justify-center">
          <Music className={`text-white/20 ${mobile ? 'w-6 h-6' : 'w-16 h-16'}`} />
        </div>
      )}
    </div>
  )

  const FmRadioPanel = () => <RadioFmControls />

  // LyricsPanel is now a module-level component (see below WrldView) - call via JSX.

  // ── Albums notch content ──────────────────────────────────────────────────────

  const AlbumsGrid = () => (
    <div className="grid grid-cols-2 gap-2.5 pb-2">
      {albumsApi.defaultAlbums(wrldAlbums).map(album => {
        const coverUrl = albumsApi.albumCoverUrl(album, albumSongIndex, songPrefs)
        return (
          <button
            key={album.id}
            onClick={() => setSelectedAlbumId(album.id)}
            className="flex flex-col gap-1.5 text-left group/album"
          >
            <div className="relative w-full aspect-square rounded-xl overflow-hidden shadow-lg ring-1 ring-white/[0.06] group-hover/album:ring-white/25 transition-all duration-200 bg-white/[0.04]">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={album.title}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover/album:scale-[1.04]"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Music size={20} className="text-white/20" />
                </div>
              )}
              {/* Play overlay */}
              <div className="absolute inset-0 bg-black/0 group-hover/album:bg-black/30 transition-colors duration-200 flex items-center justify-center">
                <div className="w-8 h-8 rounded-full bg-white/0 group-hover/album:bg-white flex items-center justify-center transition-all duration-200 opacity-0 group-hover/album:opacity-100 shadow-xl translate-y-1 group-hover/album:translate-y-0">
                  <Play size={10} className="text-black ml-0.5" fill="black" />
                </div>
              </div>
            </div>
            <div className="px-0.5">
              <p className="text-white/85 text-[10px] font-semibold leading-tight line-clamp-2">{album.title}</p>
              <p className="text-white/35 text-[9px] mt-0.5 tabular-nums">{album.release_date?.slice(0, 4) ?? ''}</p>
            </div>
          </button>
        )
      })}
    </div>
  )

  const AlbumDetail = ({ albumId }: { albumId: number }): JSX.Element | null => {
    const album = wrldAlbums.find(a => a.id === albumId)
    if (!album) return null
    const tracks = albumsApi.albumTracks(album)
    const coverUrl = albumsApi.albumCoverUrl(album, albumSongIndex, songPrefs)

    return (
      <div className="flex flex-col gap-3">
        {/* Back button */}
        <button
          onClick={() => setSelectedAlbumId(null)}
          className="flex items-center gap-1.5 text-[10px] text-white/40 hover:text-white/75 transition-colors -ml-0.5 self-start"
        >
          <ChevronLeft size={11} />
          <span>Albums</span>
        </button>

        {/* Cover art */}
        <div className="w-full aspect-square rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/10 bg-white/[0.04]">
          {coverUrl ? (
            <img src={coverUrl} alt={album.title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Music size={28} className="text-white/20" />
            </div>
          )}
        </div>

        {/* Album info */}
        <div>
          <p className="text-white/95 text-xs font-bold leading-snug">{album.title}</p>
          <p className="text-white/40 text-[10px] mt-0.5">
            {album.artist?.name ?? 'Juice WRLD'}{album.release_date ? ` · ${album.release_date.slice(0, 4)}` : ''}
          </p>
        </div>

        {/* Divider */}
        <div className="h-px bg-white/[0.07]" />

        {/* Track list */}
        <div className="flex flex-col -mx-1.5">
          {tracks.map((track, idx) => {
            const song = albumSongIndex.get(track.path)
            const isActive = !!song && currentTrack?.id === `jw-${song.id}`
            const isLoading = playingAlbumSongPath === track.path

            return (
              <button
                key={`${track.path}-${idx}`}
                onClick={() => handlePlayAlbumSong(track.path)}
                disabled={!song}
                className="flex items-center gap-2 px-2 py-[5px] rounded-lg hover:bg-white/[0.07] active:bg-white/10 transition-colors group/song text-left disabled:opacity-40"
              >
                {/* Track number / playing indicator */}
                <div className="w-5 shrink-0 flex items-center justify-center">
                  {isLoading ? (
                    <div className="w-2.5 h-2.5 rounded-full border border-white/30 border-t-white/80 animate-spin" />
                  ) : isActive ? (
                    <span className="text-[var(--accent)] text-[9px]">▶</span>
                  ) : (
                    <>
                      <span className="text-white/25 text-[10px] tabular-nums group-hover/song:hidden">{idx + 1}</span>
                      <Play size={9} className="text-white/50 hidden group-hover/song:block" fill="currentColor" />
                    </>
                  )}
                </div>

                {/* Song name */}
                <span
                  className={`text-[11px] truncate transition-colors leading-tight ${
                    isActive
                      ? 'text-[var(--accent)] font-semibold'
                      : 'text-white/70 group-hover/song:text-white/95'
                  }`}
                  title={(song && songPrefs[song.id]?.name) || song?.name || track.path}
                >
                  {(song && songPrefs[song.id]?.name) || song?.name || track.path.split('/').pop()}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  // The WRLD skin already draws this background, and the visualizer over it,
  // behind every page (AmbientBackdrop, WrldSkinBackdrop). In the tab WRLD
  // leaves its own out and lets that show through, so the scene carries on
  // unbroken as you switch in and out. Fullscreen's portal covers the
  // backdrop, so it keeps its own there. data-wrld-clear tells the entrance
  // (lib/wrldExpand) to fade out the page left under it, which would
  // otherwise show through.
  const seeThrough = getSkin(theme).backdrop === 'wrld' && !fullscreen

  const inner = (
    // --wrld-top: room for the classic top nav bar, which floats over WRLD
    // (App.tsx --nav-dock). Fullscreen WRLD covers the bar, so none there.
    <div ref={pageRef} data-wrld-clear={seeThrough ? '' : undefined} className="relative flex flex-col md:flex-row flex-1 h-full w-full overflow-hidden"
      style={{
        '--wrld-top': fullscreen ? '0px' : 'var(--nav-dock, 0px)',
        // A docked side sidebar floats over WRLD too (App.tsx sideOverlay).
        '--wrld-left': fullscreen ? '0px' : 'var(--nav-side-l, 0px)',
        '--wrld-right': fullscreen ? '0px' : 'var(--nav-side-r, 0px)',
      } as React.CSSProperties}>

      {/* Lets the OS window be dragged from the top of the fullscreen overlay,
          since it now covers the normal draggable title-bar strip underneath. */}
      {fullscreen && isElectronApp && (
        <div className="absolute top-0 left-0 right-0 h-7 z-20 select-none mr-[132px]" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties} />
      )}

      <>
          {/* Background - the cover's blurred art, or (artwork colors off / Settings ▸ Appearance)
              the app's own surface color, which also skips the darkening wash
              on top of it since there's no art there to pull text off of. Gets
              the same accent radials as `html.gradients .app-shell` (index.css)
              rather than that class itself - this page suppresses the app
              shell underneath it, so the class's own selector never applies
              here, and unlike the shell this surface is full-bleed with no
              sidebar/player strips to leave uncovered, so both radials are
              centered on it instead of pinned to the shell's corners. */}
          {/* bg-black base: none of the layers below is opaque to its own
              edges - blur(60px) fades the cover out well before scale(1.2)
              pushes it off-screen, worst at the corners where two edges
              compound, and the radio fallback starts at from-red-950/60. That
              needs something solid behind it here, because unlike mobile this
              page renders over a still-mounted bgView (App.tsx), so the page
              you came from bled through those corners. */}
          {!seeThrough && <div className="absolute inset-0 overflow-hidden bg-black">
            {useThemeBackground ? (
              <div
                className="absolute inset-0 bg-surface"
                style={gradientsEnabled ? {
                  backgroundImage: `radial-gradient(120% 90% at 100% 0%, rgb(var(--accent-rgb) / 0.16), transparent 55%),
                                     radial-gradient(100% 85% at 0% 100%, rgb(var(--accent-rgb) / 0.10), transparent 55%)`,
                } : undefined}
              />
            ) : artSrc && !artError ? (
              // Blurred to 60px, so resolution is meaningless here - always the
              // degraded copy, which also gets the backdrop up on the first frame.
              <FallbackImg key={artSrc} sources={[smallCoverUrl(artSrc), fullCoverUrl(artSrc), artSrc]}
                className="absolute inset-0 w-full h-full object-cover"
                style={{ filter: `blur(60px) brightness(${isDarkSkin ? 0.22 : 0.45}) saturate(${isDarkSkin ? 2.4 : 1.8})`, transform: 'scale(1.2)' }}
                onError={() => setArtError(true)}
              />
            ) : (
              <div className={`absolute inset-0 ${radioFmActive ? 'bg-gradient-to-br from-red-950/60 to-black dark:from-red-950/60 dark:to-black' : 'bg-gradient-to-br from-gray-200 to-gray-100 dark:from-gray-900 dark:to-black'}`} />
            )}
            {!useThemeBackground && (
              <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/20 dark:from-black/40 dark:via-transparent dark:to-black/70" />
            )}
          </div>}

          <WrldVisualizer
              rootRef={pageRef}
              fullscreen={fullscreen}
              artUrl={artSrc && !artError ? artSrc : null}
              trackKey={radioFmActive ? (radioFmNowPlaying?.title ?? null) : (currentTrack?.id ?? null)}
              albumKey={displayAlbum ?? null}
              // The held value, not !!rawLyrics: the toolbar derives its own
              // panel state from this, so the raw one flashed its icon/OSD
              // to "Lyrics" on every track change while lyrics were off.
              hasLyrics={lyricsVisible !== lyricsOverride}
              fm={{ active: radioFmActive, live: radioFmIsLive === true, label: fmLabel, disabled: fmDisabled, toggle: toggleFm, tab: fmTab, setTab: setFmTab }}
              onEnter={enterFullscreen}
              onExit={exitFullscreen}
              onPopOutMini={isElectronApp ? () => elFullscreen?.openFloatWindow?.('mini-player') : undefined}
            />

          {wrldWidgets && <WrldWidgets />}
          {wrldWidgets && <WrldFmWidget />}
          <WrldPartyWidget />
          <WrldCommentsWidget />

          {/* Mobile layout */}
          <div className="md:hidden relative z-10 flex flex-col h-full min-h-0" style={hideForViz}>

            <div className={showLyricsColumn ? 'contents' : 'flex-1 flex flex-col justify-center'}>
              {/* Header: art + title */}
              <div className="flex items-center gap-3 px-4 pt-12 pb-3 shrink-0">
                {ArtBox({ mobile: true })}
                <div className="flex-1 min-w-0">
                  {displayTitle  && <p className="font-bold text-sm leading-tight truncate" style={{ color: txtPri }} title={displayTitle}>{displayTitle}</p>}
                  {displayArtist && <p className="text-xs mt-0.5 truncate" style={{ color: txtSec }}>{displayArtist}</p>}
                  {displayAlbum  && <p className="text-xs mt-0.5 truncate" style={{ color: txtTer }}>{displayAlbum}</p>}
                  {radioFmActive && !radioFmNowPlaying && <p className="text-xs mt-0.5" style={{ color: txtTer }}>Tuning in…</p>}
                </div>
                {!radioFmActive && rawLyrics && (
                  <button
                    onClick={toggleLyricsPanel}
                    title="Lyrics"
                    aria-pressed={lyricsShown}
                    className="p-1.5 rounded-full transition-colors hover:bg-white/10"
                    style={{ color: lyricsShown ? 'var(--accent)' : (textIsDark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)') }}
                  >
                    <TextQuote size={18} />
                  </button>
                )}
                {!radioFmActive && (
                  <button
                    onClick={() => setShowQueue(!showQueue)}
                    title="Playing Next"
                    className="p-1.5 rounded-full transition-colors hover:bg-white/10"
                    style={{ color: showQueue ? 'var(--accent)' : (textIsDark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)') }}
                  >
                    <ListMusic size={18} />
                  </button>
                )}
                {rawLyrics && (
                  <button
                    onClick={() => setShowLyricsSettings(true)}
                    title="Customize lyrics"
                    className="p-1.5 rounded-full transition-colors hover:bg-white/10"
                    style={{ color: textIsDark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)' }}
                  >
                    <Settings2 size={16} />
                  </button>
                )}
                <FmLikeButton light={textIsDark} />
                <SongMenu light={textIsDark} onShareLyrics={rawLyrics ? openShareLyrics : undefined} />
              </div>
            </div>

            {/* Tab bar (FM mode) or divider line */}
            {showLyricsColumn && (radioFmActive ? (
              <div className="flex items-center gap-1 px-4 pb-2 shrink-0 border-b border-white/5">
                {(['radio', 'chat', 'lyrics'] as const).map(tab => (
                  <button key={tab} onClick={() => setFmTab(tab)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors capitalize ${
                      fmTab === tab ? 'bg-white/10 text-white/90' : 'text-white/35 hover:text-white/65 hover:bg-white/5'
                    }`}>
                    {tab === 'radio' ? 'Radio' : tab === 'chat' ? 'Chat' : 'Lyrics'}
                  </button>
                ))}
              </div>
            ) : (
              <div className="mx-4 h-px bg-white/10 shrink-0" />
            ))}

            {/* Content - keyed by view so it rises in again on each switch */}
            {showLyricsColumn && (
              <div key={radioFmActive ? fmTab : 'lyrics'} className="flex-1 min-h-0 flex flex-col animate-wrld-view-in">
                {radioFmActive && fmTab === 'radio'
                  ? FmRadioPanel()
                  : radioFmActive && fmTab === 'chat'
                  ? <RadioChatPanel />
                  : <LyricsPanel rawLyrics={rawLyrics} isSynced={isSynced} syncedLines={syncedLines} radioFmActive={radioFmActive} currentTrack={currentTrack} isEditor={isEditor} txtPri={txtPri} txtSec={txtSec} txtTer={txtTer} txtFaint={txtFaint} textIsDark={textIsDark} artUrl={artSrc} />}
              </div>
            )}

            {/* Mobile playback bar - the bottom Player bar is hidden on this
                page, and the mobile layout never had its own controls, so
                this is the only way to control playback here. FM has no
                local play/pause/seek, so that mode is volume-only. */}
            <div className="shrink-0 px-4 pt-2" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}>
              {radioFmActive && <FmProgressBar txtPri={txtPri} txtTer={txtTer} trackBg={trackBg} />}
              {!radioFmActive && (
                <>
                  <ProgressBar txtPri={txtPri} txtTer={txtTer} trackBg={trackBg} />
                  <div className={`flex items-center justify-between mt-2 mb-1 transition-opacity ${noTrack ? 'opacity-35 pointer-events-none' : ''}`}>
                    <button
                      onClick={toggleShuffle}
                      disabled={noTrack}
                      title={shuffle ? 'Shuffle on' : 'Shuffle off'}
                      className="p-2 rounded-full transition-colors"
                      style={{ color: shuffle ? txtPri : txtTer, opacity: shuffle ? 1 : 0.6 }}
                    >
                      <Shuffle size={16} />
                    </button>
                    <button
                      onClick={() => runHotkeyAction('previous')}
                      disabled={noTrack}
                      className="p-2 rounded-full transition-opacity hover:opacity-70"
                      style={{ color: txtPri }}
                      title="Previous"
                    >
                      <SkipBack size={24} fill="currentColor" />
                    </button>
                    <button
                      onClick={() => setIsPlaying(!isPlaying)}
                      disabled={noTrack}
                      className="w-12 h-12 rounded-full flex items-center justify-center shadow-xl transition-opacity hover:opacity-80 active:scale-95"
                      style={{ background: txtPri, color: textIsDark ? 'white' : 'black' }}
                    >
                      <SwapIcon swapKey={isPlaying}>
                        {isPlaying
                          ? <Pause size={20} fill="currentColor" />
                          : <Play  size={20} fill="currentColor" className="ml-0.5" />}
                      </SwapIcon>
                    </button>
                    <button
                      onClick={() => runHotkeyAction('next')}
                      disabled={noTrack}
                      className="p-2 rounded-full transition-opacity hover:opacity-70"
                      style={{ color: txtPri }}
                      title="Next"
                    >
                      <SkipFwd size={24} fill="currentColor" />
                    </button>
                    <button
                      onClick={toggleRepeat}
                      disabled={noTrack}
                      title={repeat === 'none' ? 'No repeat' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
                      className="p-2 rounded-full transition-colors"
                      style={{ color: repeat !== 'none' ? txtPri : txtTer, opacity: repeat !== 'none' ? 1 : 0.6 }}
                    >
                      {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
                    </button>
                  </div>
                </>
              )}
              <div className="flex items-center gap-2.5">
                {EFFECTS_SUPPORTED && (
                  <button
                    onClick={(e) => { setEqAnchor(e.currentTarget); toggleEqPanel() }}
                    title="Equalizer"
                    className="shrink-0 transition-opacity hover:opacity-70"
                    style={{ color: eqFxActive ? 'var(--accent)' : txtTer }}
                  >
                    <SlidersHorizontal size={16} />
                  </button>
                )}
                <DevicesPlainButton size={16} color={txtTer} />
                <button
                  onClick={toggleMute}
                  title={volume === 0 ? 'Unmute' : 'Mute'}
                  className="shrink-0 transition-opacity hover:opacity-70"
                  style={{ color: txtTer }}
                >
                  {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
                <div className="relative flex-1 h-1 rounded-full cursor-pointer group/vol"
                  style={{ background: trackBg }}
                  onMouseDown={e => {
                    const track = e.currentTarget
                    const compute = (clientX: number) => {
                      const rect = track.getBoundingClientRect()
                      setVolume(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)))
                    }
                    compute(e.clientX)
                    const onMove = (ev: MouseEvent) => compute(ev.clientX)
                    const onUp = () => {
                      document.removeEventListener('mousemove', onMove)
                      document.removeEventListener('mouseup', onUp)
                    }
                    document.addEventListener('mousemove', onMove)
                    document.addEventListener('mouseup', onUp)
                  }}
                  onTouchStart={e => {
                    const track = e.currentTarget
                    const compute = (clientX: number) => {
                      const rect = track.getBoundingClientRect()
                      setVolume(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)))
                    }
                    compute(e.touches[0].clientX)
                    const onMove = (ev: TouchEvent) => compute(ev.touches[0].clientX)
                    const onEnd = () => {
                      document.removeEventListener('touchmove', onMove)
                      document.removeEventListener('touchend', onEnd)
                      document.removeEventListener('touchcancel', onEnd)
                    }
                    document.addEventListener('touchmove', onMove)
                    document.addEventListener('touchend', onEnd)
                    // A system gesture cancels the touch and never sends touchend.
                    document.addEventListener('touchcancel', onEnd)
                  }}
                >
                  <div className="h-full rounded-full" style={{ width: `${volume * 100}%`, background: txtTer }} />
                  <div
                    className="absolute top-1/2 w-3 h-3 rounded-full shadow-lg opacity-0 group-hover/vol:opacity-100 transition-opacity pointer-events-none"
                    style={{ left: `${volume * 100}%`, transform: 'translate(-50%, -50%)', background: txtPri }}
                  />
                </div>
                <span className="shrink-0 text-sm font-semibold tabular-nums w-10 text-right" style={{ color: txtTer }}>
                  {Math.round(volume * 100)}%
                </span>
              </div>
            </div>
          </div>

          {/* Desktop layout */}
          {/* Starts below a floating classic top bar (--wrld-top); the
              backdrop, video and visualizer above still run up behind it. */}
          <div className={`hidden md:flex relative z-10 flex-1 ${lyricsSpill ? '' : 'overflow-hidden'}`}
            style={{ marginTop: 'var(--wrld-top)', height: 'calc(100% - var(--wrld-top))', marginLeft: 'var(--wrld-left)', marginRight: 'var(--wrld-right)', ...hideForViz }}>

            {/* Left column - Apple Music style. A true 50/50 split with the
                lyrics column, not a narrow fixed-width sidebar next to a huge
                mostly-empty lyrics pane. */}
            {/* overflow-x-hidden is required here, not just tidy: per the CSS
                overflow spec, when one axis is 'auto' the other's computed
                value is promoted from 'visible' to 'auto' too - so without
                this, the version menu popping out past this column's edge
                was making the browser grow a horizontal scrollbar, which
                shifted the whole column up by its height. */}
            {/* splitColRef: the glide between centred and the left half (see
                its layout effect). z-[1] so mid-glide the cover passes over
                the panel fading out beside it rather than under its lyrics. */}
            <div ref={splitColRef} className="relative z-[1] flex flex-col items-center justify-center shrink-0 px-8 xl:px-12 gap-5 overflow-y-auto overflow-x-hidden"
              style={{ width: showLyricsColumn ? '50%' : '100%', minWidth: 320 }}>

              {/* Album art */}
              <div className="relative w-full" style={{ maxWidth: 320 }}>
                {ArtBox({ mobile: false })}
                {!radioFmActive && songVersions.length > 0 && (
                  <div className="absolute right-full top-1/2 -translate-y-1/2 z-20">
                    {/* Flush against the art's left edge rather than centered
                        on it - only the half that pokes out past the cover is
                        drawn (rounded-l-full, flat edge against the art),
                        instead of a full pill floating half on top of it. */}
                    <button
                      ref={songVersionBtnRef}
                      onClick={() => setSongVersionMenuOpen(o => !o)}
                      title="Other versions"
                      className={`w-4 h-9 flex items-center justify-center rounded-l-full bg-white/15 dark:bg-white/[0.08] backdrop-blur-xl backdrop-saturate-150 border-y border-l shadow-lg transition-colors ${
                        songVersionMenuOpen ? 'border-white/40 dark:border-white/15' : 'border-white/20 dark:border-white/10'
                      }`}
                    >
                      <span className="w-[2px] h-4 bg-white/60" />
                    </button>
                  </div>
                )}
              </div>

              {/* Title + artist */}
              <div className="w-full px-1" style={{ maxWidth: 320 }} data-viz="meta">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    {displayTitle  && <p className="font-bold text-xl leading-tight truncate" style={{ color: txtPri }} title={displayTitle}>{displayTitle}</p>}
                    {displayArtist && <p className="text-sm mt-0.5 truncate" style={{ color: txtSec }}>{displayArtist}</p>}
                    {radioFmActive && !radioFmNowPlaying && <p className="text-sm mt-0.5" style={{ color: txtTer }}>Tuning in…</p>}
                  </div>
                  {!radioFmActive && rawLyrics && (
                    <button
                      onClick={toggleLyricsPanel}
                      title="Lyrics"
                      aria-pressed={lyricsShown}
                      className="p-1.5 rounded-full transition-colors hover:bg-white/10"
                      style={{ color: lyricsShown ? 'var(--accent)' : (textIsDark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)') }}
                    >
                      <TextQuote size={16} />
                    </button>
                  )}
                  {!radioFmActive && (
                    <button
                      onClick={() => setShowQueue(!showQueue)}
                      title="Playing Next"
                      aria-pressed={showQueue}
                      className="p-1.5 rounded-full transition-colors hover:bg-white/10"
                      style={{ color: showQueue ? 'var(--accent)' : (textIsDark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)') }}
                    >
                      <ListMusic size={16} />
                    </button>
                  )}
                  <FmLikeButton light={textIsDark} />
                  <SongMenu light={textIsDark} onShareLyrics={rawLyrics ? openShareLyrics : undefined} />
                </div>
              </div>

              {/* Progress bar - FM gets a read-only version (no scrubbing on live radio) */}
              <div className="w-full" style={{ maxWidth: 320 }} data-viz="meta">
                {radioFmActive
                  ? <FmProgressBar txtPri={txtPri} txtTer={txtTer} trackBg={trackBg} />
                  : <ProgressBar txtPri={txtPri} txtTer={txtTer} trackBg={trackBg} />}
              </div>

              {/* Playback controls */}
              <div className="w-full flex flex-col gap-4" style={{ maxWidth: 320 }} data-viz="meta">
                {/* Main controls row - hidden during 999FM; it's a live stream,
                    nothing here to locally play/pause/seek. Voting to skip
                    lives in the FM panel itself instead of a repurposed button. */}
                {!radioFmActive && (
                <div className={`flex items-center justify-between transition-opacity ${noTrack ? 'opacity-35 pointer-events-none' : ''}`}>
                  {/* Shuffle */}
                  <button
                    onClick={toggleShuffle}
                    disabled={noTrack}
                    title={shuffle ? 'Shuffle on' : 'Shuffle off'}
                    className="p-2 rounded-full transition-colors"
                    style={{ color: shuffle ? txtPri : txtTer, opacity: shuffle ? 1 : 0.6 }}
                  >
                    <Shuffle size={16} />
                  </button>

                  {/* Prev */}
                  <button
                    onClick={() => runHotkeyAction('previous')}
                    disabled={noTrack}
                    className="p-2 rounded-full transition-opacity hover:opacity-70"
                    style={{ color: txtPri }}
                    title="Previous"
                  >
                    <SkipBack size={26} fill="currentColor" />
                  </button>

                  {/* Play / Pause */}
                  <button
                    onClick={() => setIsPlaying(!isPlaying)}
                    disabled={noTrack}
                    className="w-14 h-14 rounded-full flex items-center justify-center shadow-xl transition-opacity hover:opacity-80 active:scale-95"
                    style={{ background: txtPri, color: textIsDark ? 'white' : 'black' }}
                  >
                    <SwapIcon swapKey={isPlaying}>
                      {isPlaying
                        ? <Pause size={24} fill="currentColor" />
                        : <Play  size={24} fill="currentColor" className="ml-0.5" />}
                    </SwapIcon>
                  </button>

                  {/* Next */}
                  <button
                    onClick={() => runHotkeyAction('next')}
                    disabled={noTrack}
                    className="p-2 rounded-full transition-opacity hover:opacity-70"
                    style={{ color: txtPri }}
                    title="Next"
                  >
                    <SkipFwd size={26} fill="currentColor" />
                  </button>

                  {/* Repeat */}
                  <button
                    onClick={toggleRepeat}
                    disabled={noTrack}
                    title={repeat === 'none' ? 'No repeat' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
                    className="p-2 rounded-full transition-colors"
                    style={{ color: repeat !== 'none' ? txtPri : txtTer, opacity: repeat !== 'none' ? 1 : 0.6 }}
                  >
                    {repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}
                  </button>
                </div>
                )}

                {/* Volume row */}
                <div className="flex items-center gap-2.5">
                  {EFFECTS_SUPPORTED && (
                    <button
                      onClick={(e) => { setEqAnchor(e.currentTarget); toggleEqPanel() }}
                      title="Equalizer"
                      className="shrink-0 transition-opacity hover:opacity-70"
                      style={{ color: eqFxActive ? 'var(--accent)' : txtTer }}
                    >
                      <SlidersHorizontal size={14} />
                    </button>
                  )}
                  <DevicesPlainButton size={14} color={txtTer} />
                  {/* Right-click picks the output device. */}
                  <button
                    ref={outputBtnRef}
                    onClick={() => { setShowOutputPicker(false); toggleMute() }}
                    onContextMenu={outputDevices.length > 1 ? (e) => { e.preventDefault(); openOutputPicker() } : undefined}
                    title={outputDevices.length > 1 ? `${volume === 0 ? 'Unmute' : 'Mute'} · right-click for audio output` : volume === 0 ? 'Unmute' : 'Mute'}
                    className="shrink-0 transition-opacity hover:opacity-70"
                    style={{ color: txtTer }}
                  >
                    {volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </button>
                  <div className="relative flex-1 h-1 rounded-full cursor-pointer group/vol"
                    style={{ background: trackBg }}
                    onMouseDown={e => {
                      const track = e.currentTarget
                      const compute = (clientX: number) => {
                        const rect = track.getBoundingClientRect()
                        setVolume(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)))
                      }
                      compute(e.clientX)
                      const onMove = (ev: MouseEvent) => compute(ev.clientX)
                      const onUp = () => {
                        document.removeEventListener('mousemove', onMove)
                        document.removeEventListener('mouseup', onUp)
                      }
                      document.addEventListener('mousemove', onMove)
                      document.addEventListener('mouseup', onUp)
                    }}
                  >
                    <div className="h-full rounded-full" style={{ width: `${volume * 100}%`, background: txtTer }} />
                    <div
                      className="absolute top-1/2 w-2.5 h-2.5 rounded-full opacity-0 group-hover/vol:opacity-100 transition-opacity pointer-events-none"
                      style={{ left: `${volume * 100}%`, transform: 'translate(-50%, -50%)', background: txtPri }}
                    />
                    <span
                      className="absolute -top-9 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-black/80 text-white text-sm font-semibold tabular-nums opacity-0 group-hover/vol:opacity-100 transition-opacity pointer-events-none"
                      style={{ left: `${volume * 100}%` }}
                    >
                      {Math.round(volume * 100)}%
                    </span>
                  </div>
                </div>
              </div>

            </div>

            {/* Version menu - portaled (see songVersionMenuPos above): kept
                mounted so it still fades/scales in, but out of the left
                column's scroll box. */}
            {!radioFmActive && songVersions.length > 0 && createPortal(
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setSongVersionMenuOpen(false)}
                  style={{ pointerEvents: songVersionMenuOpen ? 'auto' : 'none' }}
                />
                <div
                  ref={songVersionMenuRef}
                  className={`fixed z-50 min-w-[120px] max-h-[70vh] overflow-y-auto origin-right bg-black/95 backdrop-blur-xl rounded-lg border border-white/10 py-1 shadow-2xl transition-[opacity,transform] duration-200 ease-out ${
                    songVersionMenuOpen
                      ? 'opacity-100 scale-100 translate-x-0'
                      : 'opacity-0 scale-90 translate-x-2 pointer-events-none'
                  }`}
                  style={{ top: songVersionMenuPos.top, right: songVersionMenuPos.right, scrollbarWidth: 'thin' }}
                >
                  {songVersionRows.map((v, i) => {
                    const preferred = songVersionPrefs.isPreferred(v.version)
                    const excluded = songVersionPrefs.isExcluded(v.version)
                    return (
                      <div key={v.songId} className={`flex items-center pr-1 ${v.current ? '' : 'hover:bg-white/[0.08] transition-colors'}`}>
                        {v.current ? (
                          <div className={`flex-1 min-w-0 flex items-center gap-1.5 pl-3 pr-2 py-1.5 text-[10px] font-medium text-white/95 whitespace-nowrap ${excluded ? 'opacity-50' : ''}`}>
                            {v.label ?? `Version ${i + 1}`}
                            <span className="text-[9px] font-semibold text-accent">Playing</span>
                          </div>
                        ) : (
                          <button
                            onClick={() => { setSongVersionMenuOpen(false); handlePlayVersion(v.songId) }}
                            className={`flex-1 min-w-0 pl-3 pr-2 py-1.5 text-left text-[10px] font-medium text-white/70 hover:text-white/95 transition-colors whitespace-nowrap ${excluded ? 'opacity-50' : ''}`}
                          >
                            {v.label ?? `Version ${i + 1}`}
                          </button>
                        )}
                        {v.version && (
                          <>
                            <button
                              onClick={() => songVersionPrefs.togglePreferred({ songId: v.songId, version: v.version })}
                              title={preferred ? 'Preferred - click to unset' : `Prefer "${v.version}" for this song (several preferred = one picked at random)`}
                              aria-pressed={preferred}
                              className={`shrink-0 w-6 h-6 rounded-md flex items-center justify-center transition-colors ${preferred ? 'text-accent' : 'text-white/40 hover:text-white/90'}`}
                            >
                              <Star size={11} fill={preferred ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              onClick={() => songVersionPrefs.toggleExcluded({ songId: v.songId, version: v.version })}
                              title={excluded ? 'Excluded - click to allow again' : `Never auto-pick "${v.version}" for this song`}
                              aria-pressed={excluded}
                              className={`shrink-0 w-6 h-6 rounded-md flex items-center justify-center transition-colors ${excluded ? 'text-red-400' : 'text-white/40 hover:text-white/90'}`}
                            >
                              <Ban size={11} />
                            </button>
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              </>,
              document.body
            )}

            {/* Output device popover - portaled so it isn't clipped by the
                (overflow-hidden) column it's anchored to. */}
            {showOutputPicker && outputRect && (
          <ContextMenu
            x={outputRect.left}
            y={outputRect.bottom + 2}
            anchor={outputRect}
            ignoreRef={outputBtnRef}
            title="Audio Output"
            onClose={() => setShowOutputPicker(false)}
            className="min-w-[220px]"
            checkColumn="auto"
            items={[
              { label: 'System default', checked: audioOutput === '', onSelect: () => setAudioOutput('') },
              ...outputDevices.map((d) => ({
                label: d.label || `Output ${d.deviceId.slice(0, 8)}`,
                checked: audioOutput === d.deviceId,
                onSelect: () => setAudioOutput(d.deviceId),
              })),
            ]}
          />
        )}

            {/* Right column - swaps to the queue when toggled (replacing
                lyrics entirely, rather than floating a queue popup over the
                left column) so it gets the full column's height instead of
                a cramped 300px-capped overlay. */}
            {/* Pinned to its final spot (the half the left column gives up)
                rather than a flex-1 sibling: as a sibling it would be squeezed
                along with the left column's width transition, rewrapping every
                lyric line each frame, and would have no room left to animate
                out in. Stays mounted (display:none) once opened so the queue
                inside keeps its covers - see below. */}
            {(panelPresence.mounted || queueEverOpened) && (
            <div
              className={`absolute inset-y-0 right-0 ${lyricsSpill ? '' : 'overflow-hidden'} ${panelPresence.exiting ? 'animate-wrld-panel-out' : 'animate-wrld-panel-in'}`}
              style={{ left: 'max(50%, 320px)', ...(panelPresence.mounted ? null : { display: 'none' }) }}
              data-viz="panel"
            >
              {/* Divider - FM only */}
              {radioFmActive && <div className="absolute left-0 top-10 bottom-10 w-px bg-white/10" />}
              {/* Kept mounted (hidden via CSS) once opened rather than
                  unmounted on close - same reasoning as the app-wide
                  QueuePanel: unmounting destroyed every cover <img>, forcing
                  a visible reload/re-decode of the whole list on reopen. */}
              {/* pt-24 clears WrldVisualizer's toolbar (top-10 under Electron,
                  ~48px tall) in the top-right corner - with py-7 the panel's
                  header (and its Clear/close buttons) slid underneath it and
                  its settings popup. */}
              {queueEverOpened && (
                <WrldPanelLayer
                  visible={queuePresence.mounted && !radioFmActive}
                  exiting={queuePresence.exiting}
                  animateIn={viewCrossfade}
                  className="absolute inset-0 flex items-stretch justify-center px-6 xl:px-10 pt-24 pb-7"
                >
                  <div className="w-full max-w-[440px] h-full">
                    <WrldQueuePanel variant="panel" onClose={() => setShowQueue(false)} />
                  </div>
                </WrldPanelLayer>
              )}
              {radioPresence.mounted && (
                // Same frame as the queue above: pt-24 clears the visualizer
                // toolbar, and a narrow centered column keeps the search box's
                // help button off the window edge.
                <WrldPanelLayer exiting={radioPresence.exiting} animateIn={viewCrossfade} className="absolute inset-0 flex justify-center px-6 xl:px-10 pt-24 pb-7">
                  <div className="w-full max-w-[360px] h-full flex flex-col">
                    {/* Radio and Chat share this layer; Lyrics is its own. */}
                    <div className="flex items-center gap-1 pb-4 shrink-0">
                      {(['radio', 'chat'] as const).map(tab => (
                        <button key={tab} onClick={() => setFmTab(tab)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            fmTab === tab ? 'bg-white/10 text-white/90' : 'text-white/35 hover:text-white/65 hover:bg-white/5'
                          }`}>
                          {tab === 'radio' ? 'Radio' : 'Chat'}
                        </button>
                      ))}
                    </div>
                    <div key={fmTab} className="flex-1 min-h-0 flex flex-col animate-wrld-view-in">
                      {fmTab === 'chat' ? <RadioChatPanel /> : FmRadioPanel()}
                    </div>
                  </div>
                </WrldPanelLayer>
              )}
              {lyricsPresence.mounted && (
                <WrldPanelLayer exiting={lyricsPresence.exiting} animateIn={viewCrossfade} className="absolute inset-0 flex flex-col">
                  <LyricsPanel padded rawLyrics={rawLyrics} isSynced={isSynced} syncedLines={syncedLines} radioFmActive={radioFmActive} currentTrack={currentTrack} isEditor={isEditor} txtPri={txtPri} txtSec={txtSec} txtTer={txtTer} txtFaint={txtFaint} textIsDark={textIsDark} artUrl={artSrc} />
                </WrldPanelLayer>
              )}
            </div>
            )}
          </div>

      </>

      {/* ── Notch menu ── */}
      <div className="group absolute right-0 top-0 bottom-0 z-20 flex items-center" style={hideForViz}>

        {/* Expanded panel - slides in on hover */}
        {/* Clip width is in rem (17rem = 272px at scale 1) so it grows together
            with the rem-based `w-64` panel inside - a fixed px clamp here chopped
            off the right column of album covers at UI scales above normal. */}
        <div className="overflow-hidden max-w-0 group-hover:max-w-[17rem] transition-[max-width] duration-200 ease-out">
          <div
            className="w-64 opacity-0 group-hover:opacity-100 transition-opacity duration-150 delay-75
              bg-black/85 backdrop-blur-2xl rounded-l-2xl border-l border-t border-b border-white/[0.07]
              flex flex-col overflow-hidden"
            style={{ height: 'calc(100vh - 180px)', maxHeight: 560 }}
          >

            {/* Category selector */}
            <div className="relative px-3 pt-3 pb-2 shrink-0">
              <button
                onClick={() => setNotchDropdownOpen(o => !o)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] transition-colors"
              >
                <span className="text-white/60 text-[10px] font-semibold tracking-wide truncate leading-none">
                  {NOTCH_LABELS[notchCategory]}
                </span>
                <ChevronDown size={10} className={`text-white/30 shrink-0 transition-transform duration-150 ${notchDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {notchDropdownOpen && (
                <div className="absolute top-full left-3 right-3 mt-1 z-10 bg-black/95 backdrop-blur-xl rounded-xl border border-white/10 overflow-hidden py-1 shadow-2xl">
                  {(account ? NOTCH_OPTIONS : NOTCH_OPTIONS.filter(o => o.value !== 'playlists')).map(opt => (
                    <button key={opt.value}
                      onClick={() => {
                        setNotchCategory(opt.value)
                        setNotchDropdownOpen(false)
                        setSelectedAlbumId(null)
                      }}
                      className={`w-full px-3 py-2 text-left text-[10px] font-medium transition-colors ${
                        notchCategory === opt.value
                          ? 'text-white/90 bg-white/[0.08]'
                          : 'text-white/45 hover:text-white/80 hover:bg-white/[0.05]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Thin separator */}
            <div className="h-px bg-white/[0.06] mx-3 shrink-0" />

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto px-3 py-3" style={{ scrollbarWidth: 'none' }}>

              {/* ── Albums ── */}
              {notchCategory === 'albums' ? (
                selectedAlbumId !== null
                  ? AlbumDetail({ albumId: selectedAlbumId })
                  : AlbumsGrid()

              /* ── Playlists ── */
              ) : notchCategory === 'playlists' && account && playlists.length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {playlists.slice(0, 6).map(pl => (
                    <button key={pl.id} onClick={() => handleAddToPlaylist(pl.id)} title={pl.name}
                      className="flex flex-col gap-1.5 text-left group/pl">
                      <div className="w-full aspect-square rounded-xl overflow-hidden ring-1 ring-white/[0.06] group-hover/pl:ring-white/25 transition-all shadow-md">
                        {playlistCoverUrl(pl)
                          ? <img src={playlistCoverUrl(pl)} className="w-full h-full object-cover" />
                          : <div className="w-full h-full bg-white/[0.06] flex items-center justify-center">
                              <Music size={18} className="text-white/15" />
                            </div>}
                      </div>
                      <p className="text-white/55 text-[9px] font-medium truncate px-0.5">{pl.name}</p>
                    </button>
                  ))}
                </div>

              ) : (
                <div className="flex flex-col items-center justify-center h-full gap-2 py-8">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.04] flex items-center justify-center">
                    <Music size={16} className="text-white/15" />
                  </div>
                  <p className="text-white/20 text-[10px] text-center">Coming soon</p>
                </div>
              )}

            </div>
          </div>
        </div>

        {/* Notch handle - pill tab */}
        <div className="w-[5px] group-hover:w-[3px] h-16 group-hover:h-24 rounded-l-full bg-white/20 group-hover:bg-white/50 transition-all duration-200 ease-out shrink-0" />
      </div>

      {/* Mobile queue - full-screen sheet (there's no side-by-side room for
          an inline drawer like the desktop layout gets). Hidden during 999FM,
          a live stream with nothing to queue/reorder. */}
      {queueEverOpened && (
        <div className="md:hidden" style={showQueue && !radioFmActive ? undefined : { display: 'none' }}>
          <WrldQueuePanel variant="sheet" onClose={() => setShowQueue(false)} />
        </div>
      )}

      {showShareLyrics && rawLyrics && (
        <ShareLyricsModal
          title={displayTitle || 'Lyrics'}
          artist={displayArtist || ''}
          imageUrl={artSrc}
          rawLyrics={rawLyrics}
          songId={!radioFmActive && currentTrack ? userApi.trackIdToSongId(currentTrack.id) : null}
          onClose={() => setShowShareLyrics(false)}
        />
      )}

      {showLyricsSettings && (
        <LyricsSettingsModal onClose={() => setShowLyricsSettings(false)} />
      )}

      {showCoverPicker && (
        <ModalOverlay
          onClose={() => setShowCoverPicker(false)}
          zIndexClassName="z-[170]"
          panelClassName="bg-surface border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-sm max-h-[85svh]"
          minWidth={340} minHeight={360}
        >
          {({ onHandleMouseDown, locked, toggleLock, canLock }) => (
            <div className="bg-surface w-full h-full flex flex-col min-h-0">
              <div
                className={`flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0`}
                onMouseDown={onHandleMouseDown}
              >
                <h2 className="text-text-primary text-sm font-semibold">Change cover</h2>
                <div className="flex items-center gap-1">
                  {canLock && <LockToggle locked={locked} onClick={toggleLock} />}
                  <button onClick={() => setShowCoverPicker(false)} className="text-text-muted hover:text-text-primary transition-colors">
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                <div className="px-5 py-4">
                  {coverPickerSong ? (
                    <CoverEditor
                      songId={coverPickerSong.id}
                      apiTitle={coverPickerSong.name}
                      ownImageRaw={coverPickerSong.image_url}
                      altTitles={(coverPickerSong.track_titles ?? []).filter(t => t && t !== coverPickerSong.name)}
                      onPicked={() => setShowCoverPicker(false)}
                    />
                  ) : (
                    <div className="flex items-center justify-center gap-2 text-text-muted text-xs py-6">
                      <Loader2 size={13} className="animate-spin" /> Loading…
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </ModalOverlay>
      )}
    </div>
  )

  if (fullscreen) {
    // Portaled to <body> so it covers the sidebar/nav instead of being
    // squeezed into the normal content column. z-30 is deliberately LOW: the
    // portal only has to out-stack the app chrome (nothing there goes above
    // z-20), and every overlay in the app - the EQ popover, Settings,
    // pickers, context menus, modals - sits at z-40 or higher. Parking this
    // at z-[150] like it used to meant all of those opened *behind* the
    // fullscreen view and looked broken. The view's own internal z-indexes
    // are unaffected: the positioned portal root is their stacking context.
    return createPortal(
      <div ref={fsOverlayRef} className="fixed inset-0 z-30 bg-black">{inner}</div>,
      document.body,
    )
  }
  return inner
}

// ── ProgressBar - module-level so currentTime ticks don't re-render WrldView ──

// One-click "like" for the 999 FM now-playing track. FM is server-driven and
// only hands us title/artist, so the likeable target is the resolved song id
// (stream metadata's song_id, or RadioFmPlayer's title-search fallback match).
// Reuses the same `jw-<id>` track id / toggleLike path as every other API song,
// so it lands in Liked Songs identically. Rendered in the WRLD header next to
// SongMenu; self-hides off FM or until the broadcast resolves to a known song.
const FmLikeButton = memo(function FmLikeButton({ light }: { light: boolean }): JSX.Element {
  const { radioFmActive, radioFmNowPlaying, radioFmMatchedSong, likedTrackIds, toggleLike } = useStore(useShallow(s => ({
    radioFmActive: s.radioFmActive,
    radioFmNowPlaying: s.radioFmNowPlaying,
    radioFmMatchedSong: s.radioFmMatchedSong,
    likedTrackIds: s.likedTrackIds,
    toggleLike: s.toggleLike,
  })))

  const fmSongId = radioFmActive ? (radioFmNowPlaying?.song_id ?? radioFmMatchedSong?.songId ?? null) : null
  if (fmSongId == null) return <></>

  const liked = likedTrackIds.includes(`jw-${fmSongId}`)
  return (
    <button
      onClick={() => toggleLike(`jw-${fmSongId}`)}
      title={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
      aria-label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
      aria-pressed={liked}
      className="p-1.5 rounded-full transition-colors hover:bg-white/10 shrink-0"
      style={{ color: liked ? 'var(--accent)' : (light ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)') }}
    >
      <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
    </button>
  )
})

// Apple Music-style "···" context menu for the current track. Module-level
// (like LyricsPanel/FmProgressBar) so it reads the store directly instead of
// drilling props from WrldView.
const SongMenu = memo(function SongMenu({ light, onShareLyrics }: { light: boolean; onShareLyrics?: () => void }): JSX.Element {
  const { currentTrack, radioFmActive, radioFmNowPlaying, radioFmMatchedSong, likedTrackIds, toggleLike, playNext } = useStore(useShallow(s => ({
    currentTrack: s.currentTrack,
    radioFmActive: s.radioFmActive,
    radioFmNowPlaying: s.radioFmNowPlaying,
    radioFmMatchedSong: s.radioFmMatchedSong,
    likedTrackIds: s.likedTrackIds,
    toggleLike: s.toggleLike,
    playNext: s.playNext,
  })))
  const canEdit = useCanEdit()

  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  const currentSongId = !radioFmActive && currentTrack ? userApi.trackIdToSongId(currentTrack.id) : null
  // Stream metadata's song_id is sometimes missing; RadioFmPlayer's title-search
  // fallback resolves the actual song separately, so fall back to that match.
  const fmSongId = radioFmActive ? (radioFmNowPlaying?.song_id ?? radioFmMatchedSong?.songId ?? null) : null
  const hasTarget = radioFmActive ? fmSongId != null : !!currentTrack

  // Global infoSongId (not local state) so the info panel survives switching
  // to another tab, which unmounts this view.
  const openInfo = (songId: number): void => {
    setOpen(false)
    useStore.getState().setInfoSongId(songId)
  }

  if (!hasTarget) return <></>

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        // Stop the mousedown from reaching SongContextMenu's document-level
        // outside-click listener - otherwise clicking this button while the
        // menu is open closes it (mousedown) and then reopens it (click),
        // so it never appears to toggle shut.
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => setOpen(v => !v)}
        title="More options"
        className="p-1.5 rounded-full transition-colors hover:bg-white/10"
        style={{ color: light ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.55)' }}
      >
        <MoreHorizontal size={18} />
      </button>

      {/* FM radio is server-driven - Play/Play next/Add to queue/version
          switching don't make sense mid-broadcast, so those are left off,
          but Song info and Add to playlist still apply to the now-playing
          track. Synthesize a minimal Track since FM only gives us title/
          artist/album, not a full local/API track object. */}
      {open && radioFmActive && fmSongId != null && createPortal(
        <SongContextMenu
          state={{
            track: {
              id: `fm-${fmSongId}`,
              path: '',
              title: radioFmNowPlaying?.title ?? '',
              artist: radioFmNowPlaying?.artist ?? '',
              album: radioFmNowPlaying?.album ?? '',
              albumArtist: '',
              year: null,
              trackNumber: null,
              duration: 0,
              genre: '',
              hasAlbumArt: false,
            },
            songId: fmSongId,
            x: (btnRef.current?.getBoundingClientRect().right ?? 208) - 208,
            y: (btnRef.current?.getBoundingClientRect().bottom ?? 0) + 6,
          }}
          onClose={() => setOpen(false)}
          canEdit={canEdit}
          onInfo={() => openInfo(fmSongId)}
          liked={likedTrackIds.includes(`jw-${fmSongId}`)}
          onToggleLike={() => toggleLike(`jw-${fmSongId}`)}
          disableChangeVersion
          onShareLyrics={onShareLyrics}
        />,
        document.body
      )}

      {open && !radioFmActive && currentTrack && createPortal(
        <SongContextMenu
          state={{
            track: currentTrack,
            songId: currentSongId,
            x: (btnRef.current?.getBoundingClientRect().right ?? 208) - 208,
            y: (btnRef.current?.getBoundingClientRect().bottom ?? 0) + 6,
          }}
          onClose={() => setOpen(false)}
          canEdit={canEdit}
          onInfo={() => currentSongId != null && openInfo(currentSongId)}
          onPlayNext={() => playNext(currentTrack)}
          liked={likedTrackIds.includes(currentTrack.id)}
          onToggleLike={() => toggleLike(currentTrack.id)}
          onShareLyrics={onShareLyrics}
        />,
        document.body
      )}
    </div>
  )
})

// Apple Music-style "Up Next" queue panel for the WRLD tab - a dark glass
// panel matching the rest of the page instead of the app-wide QueuePanel's
// light theme (which App.tsx suppresses while this page is active, mirroring
// how it already suppresses the standalone NowPlaying panel here).
const WRLD_MAX_HISTORY_SHOWN = 10 // matches QueuePanel's MAX_HISTORY_SHOWN
const WrldQueuePanel = memo(function WrldQueuePanel({ onClose, variant }: {
  onClose: () => void
  // 'inline' pops up directly under the interface column on desktop (the
  // Apple Music behavior this is modeled on); 'sheet' is a full-screen
  // overlay, used on mobile where there's no side-by-side room for it;
  // 'panel' fills the desktop right column in place of the lyrics view.
  variant: 'inline' | 'sheet' | 'panel'
}): JSX.Element {
  const { queue, queueIndex, currentTrack, isPlaying, shuffle, radioMode, playHistory, playFromHistory, playTrack, jumpToTrack, removeFromQueue, clearQueue, reorderQueue, reshuffleQueue, lightSkin } = useStore(useShallow(s => ({
    queue: s.queue,
    queueIndex: s.queueIndex,
    currentTrack: s.currentTrack,
    isPlaying: s.isPlaying,
    shuffle: s.shuffle,
    radioMode: s.radioMode,
    playTrack: s.playTrack,
    jumpToTrack: s.jumpToTrack,
    playHistory: s.playHistory,
    playFromHistory: s.playFromHistory,
    removeFromQueue: s.removeFromQueue,
    clearQueue: s.clearQueue,
    reorderQueue: s.reorderQueue,
    reshuffleQueue: s.reshuffleQueue,
    // Every label in here is hardcoded white, which only works over something
    // dark. The art background always is (it's dimmed to 0.22/0.45 brightness),
    // but the theme background is whatever the skin's surface is - so on a
    // light skin the glass has to darken instead of brighten, leaving a dark
    // card on a light page, the same way the notch drawer already looks.
    lightSkin: !getSkin(s.theme).dark,
  })))
  const wrldThemeBackground = useStore(s => s.wrldThemeBackground)
  const vizUseArtwork = useVizStore(s => s.vizUseArtwork)
  const onLightBackdrop = lightSkin && (wrldThemeBackground || !vizUseArtwork)

  const history = playHistory // what was actually played, newest first - see QueuePanel
  const upcoming = queue.slice(queueIndex + 1)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)
  const [search, setSearch] = useState('')

  const query = search.trim().toLowerCase()
  // Plain words match title/artist; field:"value" tokens (Tracker syntax) are
  // checked against the catalogue by song id - see useSongFieldSearch.
  const fieldSearch = useSongFieldSearch(search)
  const matchesQuery = (track: Track): boolean => {
    const q = fieldSearch.freeText
    return (!q || track.title.toLowerCase().includes(q) || track.artist.toLowerCase().includes(q))
      && fieldSearch.matchesFields(userApi.trackIdToSongId(track.id))
  }
  // Pair each track with its original absolute index so onPlay/onRemove keep
  // working correctly after filtering shrinks the array.
  const upcomingIndexed = upcoming.map((track, i) => ({ track, i }))
  const filteredUpcoming = query ? upcomingIndexed.filter(({ track }) => matchesQuery(track)) : upcomingIndexed

  const handleDrop = (idx: number): void => {
    if (dragIdx !== null && dragIdx !== idx) reorderQueue(dragIdx, idx)
    setDragIdx(null); setDragOverIdx(null)
  }

  return (
    <div
      className={`relative flex flex-col overflow-hidden ${
        variant === 'sheet' ? 'fixed inset-0 z-40'
          : variant === 'panel' ? 'w-full h-full rounded-2xl ring-1 ring-white/[0.09] shadow-[0_28px_80px_-12px_rgba(0,0,0,0.7)]'
          : 'w-full mt-2 rounded-2xl shadow-2xl'
      }`}
      style={variant === 'inline' ? { maxHeight: 300 } : undefined}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Glassy frosted panel - blurs and lifts whatever's actually behind it
          (brightness/saturate on the backdrop-filter itself, not a flat black
          tint) so it reads as a distinct elevated card. A plain blur() alone
          over this page's already-dark art background just looked like more
          flat black with no glass effect. */}
      <div
        className="absolute inset-0"
        style={{
          backdropFilter: `blur(40px) saturate(1.8) brightness(${onLightBackdrop ? 0.55 : 1.4})`,
          WebkitBackdropFilter: `blur(40px) saturate(1.8) brightness(${onLightBackdrop ? 0.55 : 1.4})`,
        }}
      />
      <div className={`absolute inset-0 ${onLightBackdrop ? 'bg-black/30' : 'bg-white/[0.06]'}`} />
      {/* Soft top sheen - reads as light catching the top edge of the glass. */}
      <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-white/[0.07] to-transparent pointer-events-none" />

      <div className="relative z-10 flex items-center justify-between px-4 pt-4 pb-3 shrink-0 border-b border-white/10">
        <div className="flex items-center gap-2">
          <ListMusic size={14} className="text-white/60" />
          <h2 className="text-white/90 font-semibold text-xs uppercase tracking-widest">Playing Next</h2>
        </div>
        <div className="flex items-center gap-3">
          {upcoming.length > 0 && (
            <button onClick={clearQueue} className="text-white/60 hover:text-red-400 transition-colors text-xs flex items-center gap-1">
              <Trash2 size={12} /> Clear
            </button>
          )}
          <button onClick={onClose} title="Close" className="text-white/60 hover:text-white/90 transition-colors">
            <X size={16} />
          </button>
        </div>
      </div>

      {queue.length > 0 && (
        <div className="relative z-10 px-3 pt-3 shrink-0">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.07] focus-within:ring-1 focus-within:ring-accent/50 transition-shadow">
            <Search size={13} className="text-white/50 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search queue"
              className="flex-1 min-w-0 bg-transparent text-xs text-white/90 placeholder:text-white/40 outline-none"
            />
            {search && (
              <button onClick={() => setSearch('')} className="text-white/50 hover:text-white/90 transition-colors shrink-0">
                <X size={12} />
              </button>
            )}
            <SearchHelpButton
              size={12}
              className={(open) => `flex transition-colors ${open ? 'text-white/90' : 'text-white/50 hover:text-white/90'}`}
            />
          </div>
        </div>
      )}

      <div className="relative z-10 flex-1 overflow-y-auto wrld-queue-scroll" style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.2) transparent' }}>
        <style>{`
          .wrld-queue-scroll::-webkit-scrollbar { width: 6px; }
          .wrld-queue-scroll::-webkit-scrollbar-track { background: transparent; }
          .wrld-queue-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.2); border-radius: 3px; }
          .wrld-queue-scroll::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.35); }
        `}</style>
        {/* ── History ── (collapsible, above now playing - same behavior as
            the app-wide QueuePanel's history section, restyled for this
            panel's glass theme). During radio the queue holds *only* played
            history, so without this the panel looked empty in radio mode. */}
        {history.length > 0 && (
          <div className="px-3 pt-3 pb-1">
            <button
              onClick={() => setHistoryOpen((o) => !o)}
              className="flex items-center gap-1.5 px-1 mb-1 text-white/50 hover:text-white/80 transition-colors w-full text-left"
            >
              <History size={11} />
              <span className="text-[10px] uppercase tracking-widest flex-1 font-semibold">
                History · {history.length}
              </span>
              <ChevronDown size={12} className={`transition-transform ${historyOpen ? 'rotate-180' : ''}`} />
            </button>
            {historyOpen && (() => {
              const filtered = query ? history.filter(matchesQuery) : history
              const shown = query ? filtered : filtered.slice(0, WRLD_MAX_HISTORY_SHOWN)
              return (
                <div className="opacity-60">
                  {shown.map((track) => (
                    <WrldQueueRow
                      key={`hist-${track.id}`}
                      track={track}
                      isActive={false}
                      isPlaying={false}
                      onPlay={() => playFromHistory(track)}
                    />
                  ))}
                  {!query && filtered.length > WRLD_MAX_HISTORY_SHOWN && (
                    <p className="text-white/40 text-[10px] text-center py-1">
                      +{filtered.length - WRLD_MAX_HISTORY_SHOWN} older
                    </p>
                  )}
                  {query && shown.length === 0 && (
                    <p className="text-white/40 text-[10px] text-center py-1">No matches</p>
                  )}
                </div>
              )
            })()}
          </div>
        )}

        {currentTrack ? (
          !query && (
            <div className="px-3 py-3">
              <p className="text-white/50 text-[10px] uppercase tracking-widest px-1 mb-2 font-semibold">Now Playing</p>
              <WrldQueueRow track={currentTrack} isActive isPlaying={isPlaying} />
            </div>
          )
        ) : (
          <div className="flex flex-col items-center justify-center h-40 gap-2 text-center px-8">
            <ListMusic className="text-white/30 w-8 h-8" />
            <p className="text-white/60 text-sm">Queue is empty</p>
          </div>
        )}

        {!query && currentTrack && <div className="mx-3 border-t border-white/10" />}

        {filteredUpcoming.length > 0 ? (
          <div className="px-3 pt-3 pb-6">
            <p className="text-white/50 text-[10px] uppercase tracking-widest px-1 mb-2 font-semibold flex items-center gap-1.5">
              <span>{query ? 'Results' : shuffle ? 'Shuffle' : 'Up Next'} · {filteredUpcoming.length}</span>
              {!query && shuffle && (
                <button
                  onClick={reshuffleQueue}
                  title="Reshuffle"
                  className="ml-auto p-1 -m-1 rounded text-white/50 hover:text-white/90 transition-colors"
                >
                  <RefreshCw size={11} />
                </button>
              )}
            </p>
            {filteredUpcoming.map(({ track, i }) => (
              <div
                key={`${track.id}-${queueIndex + 1 + i}`}
                draggable={!query}
                onDragStart={() => setDragIdx(i)}
                onDragOver={(e) => { e.preventDefault(); setDragOverIdx(i) }}
                onDrop={() => handleDrop(i)}
                onDragEnd={() => { setDragIdx(null); setDragOverIdx(null) }}
                className={`wrld-q-row transition-transform ${dragOverIdx === i && dragIdx !== i ? 'translate-y-0.5 opacity-70' : ''} ${dragIdx === i ? 'opacity-30' : ''}`}
              >
                <WrldQueueRow
                  track={track}
                  isActive={false}
                  isPlaying={false}
                  showDrag={!query}
                  onPlay={() => playTrack(track, queue.slice(queueIndex + 1 + i))}
                  onRemove={() => removeFromQueue(queueIndex + 1 + i)}
                />
              </div>
            ))}
          </div>
        ) : query ? (
          <p className="text-white/50 text-xs text-center py-4">No matches</p>
        ) : currentTrack ? (
          <p className="text-white/50 text-xs text-center py-4">Nothing up next</p>
        ) : null}
      </div>
    </div>
  )
})

function WrldQueueRow({ track, isActive, isPlaying, showDrag, onPlay, onRemove }: {
  track: Track
  isActive: boolean
  isPlaying: boolean
  showDrag?: boolean
  onPlay?: () => void
  onRemove?: () => void
}): JSX.Element {
  return (
    <div
      className={`flex items-center gap-2 px-1 py-1.5 rounded-lg group transition-colors ${isActive ? 'bg-white/10' : 'hover:bg-white/[0.06]'} ${onPlay && !isActive ? 'cursor-pointer' : ''}`}
      onDoubleClick={onPlay}
    >
      {showDrag ? (
        <div className="text-white/40 opacity-0 group-hover:opacity-100 cursor-grab active:cursor-grabbing shrink-0 transition-opacity">
          <GripVertical size={13} />
        </div>
      ) : (
        <div className="w-3.5 shrink-0" />
      )}
      <div className="w-9 h-9 rounded shrink-0 overflow-hidden bg-white/[0.06]">
        <AlbumArtThumbnail track={track} size={36} fill className="w-full h-full" shimmer={false} eager />
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-xs font-medium truncate leading-tight ${isActive ? 'text-accent' : 'text-white/85'}`} title={track.title}>{track.title}</p>
        <p className="text-[10px] text-white/40 truncate mt-0.5">{track.artist}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {!isPlaying && (
          <span className="text-white/40 text-[10px] tabular-nums">{track.duration ? formatDuration(track.duration) : ''}</span>
        )}
        {isPlaying && (
          <span className="flex gap-0.5 items-end h-3">
            {[0.4, 0.7, 1, 0.6].map((h, i) => (
              <span key={i} className="w-0.5 bg-accent rounded-full animate-pulse" style={{ height: `${h * 100}%`, animationDelay: `${i * 0.15}s` }} />
            ))}
          </span>
        )}
        {onRemove && (
          <button onClick={(e) => { e.stopPropagation(); onRemove() }} className="opacity-0 group-hover:opacity-100 text-white/40 hover:text-red-400 transition-all ml-1 p-0.5">
            <X size={11} />
          </button>
        )}
      </div>
    </div>
  )
}

// Read-only playback bar for 999FM - it's a live stream, so no scrubbing,
// but elapsed/duration are still known (from the radio WS) and ticked
// locally between updates the same way the bottom Player bar does.
const FmProgressBar = memo(function FmProgressBar({ txtPri, txtTer, trackBg }: { txtPri: string; txtTer: string; trackBg: string }) {
  const radioFmNowPlaying = useStore(s => s.radioFmNowPlaying)
  const [elapsedMs, setElapsedMs] = useState(0)
  const baseRef = useRef<{ elapsed: number; at: number }>({ elapsed: 0, at: 0 })
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const elapsed = radioFmNowPlaying?.elapsed_ms

  // Keyed on elapsed_ms, not the whole now-playing object - that object changes
  // on every metadata broadcast, so the interval was rebuilt before it could
  // ever reach its own 500ms tick.
  useEffect(() => {
    if (!elapsed) {
      if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null }
      setElapsedMs(0)
      return
    }
    baseRef.current = { elapsed, at: Date.now() }
    setElapsedMs(elapsed)
    if (!tickRef.current) {
      tickRef.current = setInterval(() => {
        const base = baseRef.current
        setElapsedMs(base.elapsed + (Date.now() - base.at))
      }, 500)
    }
  }, [elapsed])
  useEffect(() => () => { if (tickRef.current) clearInterval(tickRef.current) }, [])

  const durationMs = radioFmNowPlaying?.duration_ms ?? 0
  const pct = durationMs > 0 ? Math.min(100, (elapsedMs / durationMs) * 100) : 0

  return (
    <div className="w-full flex flex-col gap-1.5 select-none">
      <div className="relative h-1 rounded-full" style={{ background: trackBg }}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: txtPri }} />
      </div>
      <div className="flex justify-between">
        <span className="text-[10px] tabular-nums" style={{ color: txtTer }}>{formatDuration(elapsedMs / 1000)}</span>
        <span className="text-[10px] tabular-nums" style={{ color: txtTer }}>{durationMs > 0 ? formatDuration(durationMs / 1000) : '-∞'}</span>
      </div>
    </div>
  )
})

const ProgressBar = memo(function ProgressBar({ txtPri, txtTer, trackBg }: { txtPri: string; txtTer: string; trackBg: string }) {
  const { progress, currentTime } = useStore(useShallow(s => ({ progress: s.progress, currentTime: s.currentTime })))
  const loading = usePlayerLoading(s => s.on)
  const barRef = useRef<HTMLDivElement>(null)
  // Buffer the scrub position visually while dragging - only call seekAudio
  // on release, since seeking on every mousemove makes playback glitch/stutter.
  const [dragPct, setDragPct] = useState<number | null>(null)
  // The right-hand time flips between time left and the song's length; the choice sticks.
  const [showLeft, setShowLeft] = useState(() => {
    try { return localStorage.getItem('wrldTimeLeft') !== '0' } catch { return true }
  })
  const toggleTimeEnd = useCallback(() => {
    setShowLeft((v) => {
      try { localStorage.setItem('wrldTimeLeft', v ? '0' : '1') } catch { /* private mode */ }
      return !v
    })
  }, [])

  const pctFromClientX = useCallback((clientX: number): number | null => {
    const bar = barRef.current
    if (!bar) return null
    const rect = bar.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }, [])

  const duration    = getAudioDuration()
  const displayTime = dragPct !== null && duration > 0 ? dragPct * duration : currentTime
  const remaining   = duration > 0 ? duration - displayTime : 0
  const pct         = Math.min(100, (dragPct !== null ? dragPct : (progress || 0)) * 100)

  return (
    <div className="w-full flex flex-col gap-1.5 select-none">
      <div
        ref={barRef}
        // touch-none: without touch-action:none the browser claims the drag as
        // a scroll/pan gesture and the bar never gets to scrub (why dragging to
        // seek did nothing on mobile). Paired with the onTouchStart handler.
        className="relative h-1 rounded-full cursor-pointer group/bar touch-none"
        style={{ background: trackBg }}
        onMouseDown={e => {
          const startPct = pctFromClientX(e.clientX)
          if (startPct !== null) setDragPct(startPct)
          const onMove = (ev: MouseEvent) => {
            const p = pctFromClientX(ev.clientX)
            if (p !== null) setDragPct(p)
          }
          const onUp = (ev: MouseEvent) => {
            const p = pctFromClientX(ev.clientX)
            const dur = getAudioDuration()
            if (p !== null && dur > 0) seekAudio(p * dur)
            setDragPct(null)
            document.removeEventListener('mousemove', onMove)
            document.removeEventListener('mouseup', onUp)
          }
          document.addEventListener('mousemove', onMove)
          document.addEventListener('mouseup', onUp)
        }}
        onTouchStart={e => {
          const startPct = pctFromClientX(e.touches[0].clientX)
          if (startPct !== null) setDragPct(startPct)
          const onMove = (ev: TouchEvent): void => {
            const p = pctFromClientX(ev.touches[0].clientX)
            if (p !== null) setDragPct(p)
          }
          const detach = (): void => {
            document.removeEventListener('touchmove', onMove)
            document.removeEventListener('touchend', onEnd)
            document.removeEventListener('touchcancel', onCancel)
          }
          const onEnd = (ev: TouchEvent): void => {
            const p = pctFromClientX(ev.changedTouches[0]?.clientX ?? 0)
            const dur = getAudioDuration()
            if (p !== null && dur > 0) seekAudio(p * dur)
            setDragPct(null)
            detach()
          }
          // A cancelled touch (a system gesture) never sends touchend: let go without seeking.
          const onCancel = (): void => { setDragPct(null); detach() }
          document.addEventListener('touchmove', onMove, { passive: true })
          document.addEventListener('touchend', onEnd)
          document.addEventListener('touchcancel', onCancel)
        }}
      >
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: txtPri }} />
        {/* Same sweep as the player bars, in this screen's text color. */}
        <span
          className={`player-loading rounded-full ${loading ? 'on' : ''}`}
          style={{ '--sweep': `color-mix(in srgb, ${txtPri} 70%, transparent)` } as React.CSSProperties}
        />
        <div
          className="absolute top-1/2 w-3 h-3 rounded-full shadow-lg opacity-0 group-hover/bar:opacity-100 transition-opacity pointer-events-none"
          style={{ left: `${pct}%`, transform: 'translate(-50%, -50%)', background: txtPri }}
        />
      </div>
      <div className="flex justify-between">
        <span className="text-[10px] tabular-nums" style={{ color: txtTer }}>{formatDuration(displayTime)}</span>
        <button
          type="button"
          onClick={toggleTimeEnd}
          title={showLeft ? 'Show song length' : 'Show time left'}
          className="text-[10px] tabular-nums rounded px-1 -mx-1 transition-opacity hover:opacity-70 active:opacity-50"
          style={{ color: txtTer }}
        >{duration > 0 ? (showLeft ? `-${formatDuration(remaining)}` : formatDuration(duration)) : '--:--'}</button>
      </div>
    </div>
  )
})

// ── LyricsPanel - module-level component so it has its own Zustand selector ──

import type { SyncedLyricLine, Track } from '../types'

interface LyricsPanelProps {
  rawLyrics: string | null
  isSynced: boolean
  syncedLines: SyncedLyricLine[]
  padded?: boolean
  radioFmActive: boolean
  currentTrack: Track | null
  isEditor: boolean | null | undefined
  txtPri: string; txtSec: string; txtTer: string; txtFaint: string
  /** The tab's text is dark (light art or a light skin). Picks the halo color. */
  textIsDark: boolean
  /** The cover shown, for the iJWA lyric styles' colors. */
  artUrl?: string | null
}

/** Whether a hex or rgb() color is dark; null for anything else (a CSS variable). */
function cssColorIsDark(value: string): boolean | null {
  const v = value.trim()
  let r: number, g: number, b: number
  const rgb = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i)
  if (rgb) { r = +rgb[1]; g = +rgb[2]; b = +rgb[3] }
  else {
    const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i)?.[1]
    if (!hex) return null
    const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex
    r = parseInt(full.slice(0, 2), 16); g = parseInt(full.slice(2, 4), 16); b = parseInt(full.slice(4, 6), 16)
  }
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128
}

/**
 * Text shadows that keep lyric lines readable over whatever WRLD draws behind
 * them. The tab's text color is picked from the cover, but the visualizer can
 * put a bright shape (a sun, a flash) right behind the column, and a faded
 * white line on a pale background disappears. A tight halo in the opposite
 * tone outlines the glyphs without darkening the panel as a box would; on a
 * background that already contrasts it doesn't show.
 *
 * The halo sits inside the line's own opacity, so the dimmer lines get a
 * dimmer halo too: it is stacked to near-solid so it still carries at 0.25.
 */
function lyricHalo(textDark: boolean): { active: string; inactive: string } {
  const h = textDark ? '255,255,255' : '0,0,0'
  return {
    active: textDark
      ? `0 0 2px rgba(${h},0.45), 0 1px 6px rgba(${h},0.35)`
      : `0 0 2px rgba(${h},0.35), 0 1px 6px rgba(${h},0.3), 0 0 30px rgba(255,255,255,0.12)`,
    inactive: `0 0 1px rgba(${h},0.9), 0 0 3px rgba(${h},0.8), 0 1px 10px rgba(${h},0.6)`,
  }
}

const LyricsPanel = memo(function LyricsPanel({
  rawLyrics, isSynced, syncedLines, padded,
  radioFmActive, currentTrack, isEditor,
  txtPri, txtSec, txtTer, textIsDark, artUrl,
}: LyricsPanelProps) {
  // Settings > Desktop > Lyric style: 'classic' is this list, anything else an iJWA style.
  const lyricLook = useStore(s => s.desktop.lyrics.look)
  const viewportRef = useRef<HTMLDivElement>(null)
  const linesRef    = useRef<HTMLDivElement>(null)
  const activeRef   = useRef<HTMLDivElement>(null)
  const lyricsOffset = useStore(s => s.lyricsOffset)
  const { lyricsScale, lyricsAlign, lyricsBlur, lyricsBlurAmount, lyricsColorActive, lyricsColorInactive } =
    useStorePick('lyricsScale', 'lyricsAlign', 'lyricsBlur', 'lyricsBlurAmount', 'lyricsColorActive', 'lyricsColorInactive')
  // null = auto, i.e. the art-derived text colors this tab already picks.
  const activeColor   = lyricsColorActive ?? txtPri
  const inactiveColor = lyricsColorInactive ?? txtSec
  // A picked color decides its own halo; the auto colors follow the tab's.
  const halo = useMemo(
    () => lyricHalo(lyricsColorInactive ? (cssColorIsDark(lyricsColorInactive) ?? textIsDark) : textIsDark),
    [lyricsColorInactive, textIsDark],
  )

  // Driven by requestAnimationFrame against the LIVE audio.currentTime rather
  // than the Zustand-stored value (which only updates on the native
  // 'timeupdate' event, ~4x/sec) - that throttling is what made the active
  // line snap every ~250ms instead of transitioning smoothly.
  // Lazily computed from the live audio position (not just -1) so that a
  // remount - e.g. entering/exiting fullscreen re-parents this panel through
  // a portal, which fully unmounts and remounts it - doesn't momentarily
  // render with no active line (translateY snaps to 0 / the first line)
  // before the next rAf tick corrects it. That produced a visible "jump to
  // the top, then glide back down" flash on every fullscreen toggle.
  const [currentLineIdx, setCurrentLineIdx] = useState(() =>
    isSynced && syncedLines.length > 0
      ? getCurrentLineIndex(syncedLines, playingSeconds() - lyricsOffset)
      : -1
  )
  const lineIdxRef = useRef(currentLineIdx)
  // Lines above the current one that are still being sung over it.
  const [heldLines, setHeldLines] = useState<readonly number[]>([])
  const heldRef = useRef(heldLines)

  // Lyric notes (docs/32-lyric-annotations.md): a button on the sung line only.
  // Not over 999 FM's lyrics, which aren't the playing song's.
  const noteSongId = !radioFmActive && currentTrack && isSynced ? userApi.trackIdToSongId(currentTrack.id) : null
  const lineTexts = useMemo(() => syncedLines.map((l) => l.text), [syncedLines])
  const placedNotes = usePlacedAnnotations(noteSongId, lineTexts)
  // Note colors for plain lyrics (synced lines come painted from useWrldLyricsSource).
  const colorSongId = !radioFmActive && currentTrack ? userApi.trackIdToSongId(currentTrack.id) : null
  const plainLines = useMemo(() => (rawLyrics && !isSynced ? lyricLinesOf(rawLyrics, null) : []), [rawLyrics, isSynced])
  const plainColors = useNoteColors(colorSongId, plainLines)
  // Half the list's height, measured below. 0 while the list isn't on screen: an iJWA style is
  // drawing instead, or WRLD's layout is hidden (the Widgets layout, or the phone layout on a
  // wide window), and then nothing follows the song here.
  const [vpHalf, setVpHalf] = useState(0)
  const inSight = vpHalf > 0
  const classicList = !!rawLyrics && isSynced && syncedLines.length > 0 && (lyricLook === 'classic' || !currentTrack)

  useEffect(() => {
    if (!isSynced || syncedLines.length === 0) {
      setCurrentLineIdx(-1)
      lineIdxRef.current = -1
      heldRef.current = []
      setHeldLines(heldRef.current)
      return
    }
    if (!inSight) return
    let raf = 0
    const tick = (): void => {
      const now = playingSeconds() - lyricsOffset
      const idx = getCurrentLineIndex(syncedLines, now)
      const held = getHeldLines(syncedLines, idx, now)
      if (!sameHeldLines(held, heldRef.current)) {
        heldRef.current = held
        setHeldLines(held)
      }
      if (idx !== lineIdxRef.current) {
        lineIdxRef.current = idx
        setCurrentLineIdx(idx)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isSynced, syncedLines, lyricsOffset, inSight])

  // Center the active line by translating the whole lyric column rather than
  // using native `scrollIntoView({behavior:'smooth'})`. Native smooth-scroll
  // steps in discrete chunks and visibly fights the active line's font-size
  // reflow, which read as a choppy, low-fps animation. A GPU-composited
  // transform with a CSS transition glides at the display's full refresh rate.
  const [translateY, setTranslateY] = useState(0)

  // Manual-scroll override - the lyric column isn't a native scroll container
  // (its position is driven by a `transform`, not `scrollTop`), so a plain
  // wheel/touch drag would otherwise do nothing. When the user scrolls
  // manually we take over `translateY` here and stop auto-centering the
  // active line until they opt back in via the "Resume" button.
  const [autoFollow, setAutoFollow] = useState(true)
  const [manualTranslateY, setManualTranslateY] = useState(0)
  const dragRef = useRef<{ startY: number; startTranslate: number } | null>(null)

  const clampTranslate = (v: number): number => {
    const vp = viewportRef.current
    const lines = linesRef.current
    if (!vp || !lines) return Math.max(v, 0)
    const max = Math.max(0, lines.scrollHeight - vp.clientHeight)
    return Math.min(Math.max(v, 0), max)
  }

  const handleWheel = (e: React.WheelEvent): void => {
    if (!isSynced || syncedLines.length === 0) return
    e.preventDefault()
    const base = autoFollow ? translateY : manualTranslateY
    setManualTranslateY(clampTranslate(base + e.deltaY))
    if (autoFollow) setAutoFollow(false)
  }

  const handleTouchStart = (e: React.TouchEvent): void => {
    if (!isSynced || syncedLines.length === 0) return
    dragRef.current = { startY: e.touches[0].clientY, startTranslate: autoFollow ? translateY : manualTranslateY }
  }

  const handleTouchMove = (e: React.TouchEvent): void => {
    if (!dragRef.current) return
    const dy = dragRef.current.startY - e.touches[0].clientY
    setManualTranslateY(clampTranslate(dragRef.current.startTranslate + dy))
    if (autoFollow) setAutoFollow(false)
  }

  const handleTouchEnd = (): void => { dragRef.current = null }

  useLayoutEffect(() => {
    const vp = viewportRef.current
    if (!vp) { setVpHalf(0); return }
    const measure = (): void => setVpHalf(vp.clientHeight / 2)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(vp)
    return () => ro.disconnect()
  }, [classicList, syncedLines.length])

  useLayoutEffect(() => {
    if (currentLineIdx < 0) { setTranslateY(0); return }
    const active = activeRef.current
    if (!active) return
    // offsetTop is relative to linesRef (position: relative), unaffected by the
    // transform - so this stays correct mid-animation. lyricsScale is a dep
    // because changing the text size reflows every line's offsetTop.
    setTranslateY(active.offsetTop + active.offsetHeight / 2 - vpHalf)
  }, [currentLineIdx, vpHalf, lyricsScale])

  // No glide until the first centring has landed. translateY starts at 0, so
  // every mount - opening the WRLD panel, switching back from the queue -
  // scrolled the whole song past from the top down to the current line,
  // repainting every (blurred) line on the way while the panel slid in.
  // Waits for a measured viewport: a panel mounted hidden has none yet, and
  // snaps into place once it's shown.
  const [placed, setPlaced] = useState(false)
  useEffect(() => {
    if (placed || vpHalf === 0) return
    const raf = requestAnimationFrame(() => setPlaced(true))
    return () => cancelAnimationFrame(raf)
  }, [placed, vpHalf])

  // Right-click a line: the lyric line menu (add a note, share lyrics), with
  // "Download synced lyrics" under it for LRC-format lyrics (the .lrc file
  // needs the timestamps). Over 999 FM, whose song isn't the playing track,
  // only the download, as before.
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null)
  const handleContextMenu = (e: React.MouseEvent<HTMLElement>, stageLine?: { index: number | null; text: string | null } | null): void => {
    if (!rawLyrics) return
    if (radioFmActive || !currentTrack) {
      if (!isSynced) return
      e.preventDefault()
      setMenuPos({ x: e.clientX, y: e.clientY })
      return
    }
    e.preventDefault()
    const track = currentTrack
    const hit = stageLine !== undefined ? stageLine : lyricLineOfTarget(e.target)
    openLyricLineMenu({
      x: e.clientX,
      y: e.clientY,
      songId: userApi.trackIdToSongId(track.id),
      title: track.title,
      artist: track.artist,
      imageUrl: artUrl,
      rawLyrics,
      lineIndex: hit ? hit.index : isSynced || stageLine !== undefined ? null : plainLineAtPoint(e.currentTarget, e.clientX, e.clientY),
      lineText: hit?.text,
      extra: isSynced ? [{
        icon: Download,
        label: 'Download synced lyrics',
        onSelect: () => downloadSyncedLyrics(track.title, track.artist, rawLyrics),
      }] : undefined,
    })
  }
  const downloadMenu = menuPos && rawLyrics && (
    <ContextMenu
      x={menuPos.x}
      y={menuPos.y}
      onClose={() => setMenuPos(null)}
      items={[{
        icon: Download,
        label: 'Download synced lyrics',
        onSelect: () => downloadSyncedLyrics(currentTrack?.title ?? 'lyrics', currentTrack?.artist ?? '', rawLyrics),
      }]}
    />
  )

  if (!rawLyrics) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 px-8">
        {!radioFmActive && !currentTrack
          ? <p className="text-sm text-center" style={{ color: txtTer }}>No track playing</p>
          : radioFmActive
            ? <p className="text-sm text-center" style={{ color: txtTer }}>No lyrics found for this track</p>
            : <>
                <div className="text-5xl opacity-10">♪</div>
                <p className="text-sm text-center" style={{ color: txtTer }}>No lyrics available</p>
                {isEditor && <p className="text-xs text-center mt-1" style={{ color: txtTer }}>Open the editor to add lyrics</p>}
              </>
        }
      </div>
    )
  }

  if (lyricLook !== 'classic' && currentTrack) {
    return (
      <LyricStageView
        look={lyricLook}
        trackId={currentTrack.id}
        title={currentTrack.title}
        artist={currentTrack.artist}
        duration={currentTrack.duration}
        rawLyrics={rawLyrics}
        isSynced={isSynced}
        syncedLines={syncedLines}
        noteSongId={colorSongId}
        artUrl={artUrl}
        onLineMenu={handleContextMenu}
      />
    )
  }

  if (isSynced && syncedLines.length > 0) {
    // Edge fade is done with a mask on the lines themselves, not an opaque
    // overlay - painting flat rgba(0,0,0,0.55) bands on top added darkness
    // confined to this panel's box, creating a visible "aura" rectangle that
    // didn't match the rest of the tab's background. A mask instead fades the
    // text to transparent, letting the page's own blurred-art background
    // show through underneath, exactly like the rest of the tab.
    const edgeMask = 'linear-gradient(to bottom, transparent, black 80px, black calc(100% - 80px), transparent)'
    const displayTranslateY = autoFollow ? translateY : manualTranslateY
    return (
      <div
        ref={viewportRef}
        className="relative flex-1 min-h-0 overflow-hidden"
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onContextMenu={handleContextMenu}
      >
        <div
          ref={linesRef}
          className={`relative flex flex-col ${padded ? 'gap-5 px-10' : 'gap-4 px-5 md:px-8'}`}
          style={{
            transform: `translateY(${-displayTranslateY}px)`,
            transition: autoFollow && placed ? 'transform 0.6s cubic-bezier(0.22,1,0.36,1)' : 'none',
            willChange: 'transform',
            WebkitMaskImage: edgeMask,
            maskImage: edgeMask,
          }}
        >
          {/* Half-viewport spacers so the first and last lines can sit at center. */}
          <div style={{ height: vpHalf }} />
          {syncedLines.map((line, i) => {
            if (!line.text) return <div key={i} className="h-3" />
            // Shown under the line it's sung over.
            if (line.background) return null
            const isActive = i === currentLineIdx
            const isLit    = isActive || heldLines.includes(i)
            const dist     = Math.abs(i - currentLineIdx)
            // The active line grows via `transform: scale()`, not a literal
            // font-size change. font-size is a layout property - animating it
            // keeps reflowing this line's box (and shifting every line below
            // it) for the whole 0.4s, which raced the translateY centering
            // calculation above: that math runs once off the pre-growth
            // offsetTop/offsetHeight, so the line kept growing for a few more
            // frames after the scroll settled, reading as a sudden late pop.
            // A transform never affects layout/offsetHeight, so the centering
            // stays correct for the whole transition with no second jump.
            const baseFontSize = `${(padded ? 1.4 : 1.15) * lyricsScale}rem`
            const scale = isLit ? (padded ? 1.25 : 1.217) : 1
            return (
              <div
                key={i}
                ref={isActive ? activeRef : undefined}
                data-viz-active={isActive || undefined}
                data-lyric-line={i}
                // A line is active once currentTime - lyricsOffset reaches its
                // time, so that's where to land - seeking to the bare time
                // left the previous line highlighted for `offset` seconds.
                onClick={() => seekAudio(Math.max(0, line.time + lyricsOffset))}
                className={`relative cursor-pointer select-none ${lyricsAlign === 'center' ? 'origin-center mx-auto text-center' : 'origin-left'}`}
                style={{
                  // The active line grows via `scale()`, anchored at its left
                  // edge (`origin-left`) so it doesn't jump around - but scale
                  // is purely visual and doesn't reflow layout, so a line
                  // already near the container's full width would have its
                  // right edge pushed past the viewport once scaled up, and
                  // get clipped by this panel's overflow-hidden. Capping each
                  // line's own width to 1/maxScale leaves enough headroom
                  // that even the largest growth (the active state) still
                  // fits.
                  maxWidth:   padded ? '80%' : '82%',
                  fontFamily: 'var(--font-lyrics)',
                  fontSize:   baseFontSize,
                  // Bold weight is the active line's CSS class only - not
                  // animated. Most fonts (including this app's system-font
                  // stack) aren't variable fonts, so `font-weight` can't
                  // actually interpolate between steps like 400→800; the
                  // browser just snaps partway through the transition,
                  // reading as the text suddenly going bold once the (truly
                  // smooth) scale/opacity/color animation appears to settle.
                  fontWeight: isLit ? 800 : 500,
                  lineHeight: 1.25,
                  color:      isLit ? activeColor : inactiveColor,
                  opacity:    isLit ? 1 : dist === 1 ? 0.6 : dist === 2 ? 0.42 : 0.28,
                  // Every line except the ones being sung - played and
                  // upcoming alike - so only those are sharp.
                  filter:     (!isLit && lyricsBlur) ? `blur(${(0.6 * lyricsBlurAmount).toFixed(2)}px)` : 'none',
                  transform:  `scale(${scale})`,
                  transition: 'opacity 0.4s cubic-bezier(0.4,0,0.2,1), color 0.4s cubic-bezier(0.4,0,0.2,1), transform 0.4s cubic-bezier(0.4,0,0.2,1), filter 0.4s cubic-bezier(0.4,0,0.2,1)',
                  textShadow: isLit ? halo.active : halo.inactive,
                }}
              >
                {line.words ? (
                  <WordLyricLine words={line.words} active={isLit} getTime={playingSeconds} offset={lyricsOffset} lyricsUntil={line.lyricsUntil} />
                ) : <LyricRunsText runs={lyricRuns(line.text, line.colors)} />}
                {placedNotes && (
                  <SungLineNote notes={notesOnLine(placedNotes, i, line.backing)} active={isActive} size={Math.round(13 * lyricsScale)} />
                )}
                <BackingLyricLines
                  lines={syncedLines}
                  backing={line.backing}
                  active={isLit}
                  getTime={playingSeconds}
                  offset={lyricsOffset}
                  onSeek={(t) => seekAudio(Math.max(0, t + lyricsOffset))}
                />
              </div>
            )
          })}
          <div style={{ height: vpHalf }} />
        </div>

        {!autoFollow && (
          <button
            onClick={() => setAutoFollow(true)}
            className="absolute left-1/2 -translate-x-1/2 bottom-4 z-10 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-white/85 text-xs font-medium hover:bg-black/75 transition-colors"
          >
            <ChevronDown size={13} />
            Resume
          </button>
        )}
        {downloadMenu}
      </div>
    )
  }

  return (
    <div className={`flex-1 min-h-0 overflow-y-auto ${padded ? 'py-16 pr-16 pl-8' : 'py-4 px-4 md:py-8 md:pr-12 md:pl-6'}`} style={{ scrollbarWidth: 'none' }}>
      <pre
        className="text-xs md:text-sm leading-6 md:leading-7 whitespace-pre-wrap"
        onContextMenu={handleContextMenu}
        style={{
          // Unsynced lyrics have no "sung yet" state, so they follow the
          // upcoming/played color.
          color: inactiveColor,
          fontFamily: 'var(--font-lyrics)',
          textAlign: lyricsAlign,
          // Only override the responsive size classes when the user actually
          // changed the size; unitless line-height keeps spacing proportional.
          ...(lyricsScale !== 1 ? { fontSize: `${0.875 * lyricsScale}rem`, lineHeight: 1.9 } : {}),
        }}
      ><LyricRunsText runs={plainLineRuns(rawLyrics, plainColors)} /></pre>
    </div>
  )
})

// ── Lyrics customize modal - desktop equivalent of the mobile lyrics
// screen's settings sheet (WrldView.mobile.tsx's LyricsSettingsSheet). Lets
// text size/alignment/blur/colors be tweaked right from the lyrics view
// instead of leaving the song to dig through Settings. ──────────────────────


function LyricsSettingsModal({ onClose }: { onClose: () => void }): JSX.Element {
  return (
    <ModalOverlay
      onClose={onClose}
      standalone
      zIndexClassName="z-50"
      panelClassName="bg-surface border border-[var(--border)] rounded-2xl shadow-2xl w-full max-w-sm max-h-[85svh]"
      minWidth={340} minHeight={380}
    >
      {() => (
        <div className="flex flex-col h-full">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0">
            <h2 className="text-text-primary text-sm font-semibold">Customize lyrics</h2>
            <button onClick={onClose} title="Close" className="text-text-muted hover:text-text-primary transition-colors">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
            <LyricsControls />
          </div>
        </div>
      )}
    </ModalOverlay>
  )
}
