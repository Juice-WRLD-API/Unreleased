import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  RotateCcw, PictureInPicture2, X, Save, Trash2, Power,
  Waves, Repeat2, Orbit, Gauge, Filter, FastForward,
} from 'lucide-react'
import {
  EQ_BANDS, EQ_GAIN_LIMIT, EQ_BOOST_MAX, EQ_PRESETS, EFFECTS_SUPPORTED,
  DEFAULT_FX, FX_RANGES, USER_PRESET_PREFIX, USER_PRESET_NAME_MAX, type AudioFx,
  VOCALS_OFF, VOCALS_REMOVE, VOCALS_ONLY,
} from '../lib/audioEffects'
import { GlassSegmented } from './GlassSegmented'
import { formatDuration } from '../lib/format'
import { useStore } from '../store/useStore'
import { bandLabel, useEqualizerPanelData } from '../hooks/useEqualizerPanelData'
import { useContentMotion } from '../hooks/useContentMotion'
import ThemedSelect from './ThemedSelect'
import { useHostSound } from '../lib/partyEq'
import { setUseHostEq } from '../store/partyStore'
import { RowSwitchId } from './SettingsRow'
import Slider from './Slider'
import { outputChoices, outputInUse } from '../lib/audioOutputs'

function Toggle({ on, onClick, title }: { on: boolean; onClick: () => void; title?: string }): JSX.Element {
  const id = useContext(RowSwitchId)
  return (
    <button
      id={id}
      onClick={onClick}
      title={title}
      role="switch"
      aria-checked={on}
      className={`relative w-10 h-5 rounded-full shrink-0 transition-colors appearance-none border-0 p-0 leading-none ${on ? 'bg-accent' : 'bg-[var(--fill-strong)]'}`}
    >
      <span className={`absolute inset-y-0 my-auto w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  )
}

const ms = (s: number): string => `${Math.round(s * 1000)} ms`
const percent = (v: number): string => `${Math.round(v * 100)}%`
const hz = (v: number): string => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)} kHz` : `${Math.round(v)} Hz`)
const db = (v: number): string => `${v > 0 ? '+' : ''}${v} dB`

// One labelled horizontal slider. `log` maps the track logarithmically - for
// frequencies, where a linear 1k–20k track would spend most of its length
// on the top octave.
function SliderRow({ label, value, min, max, step, onChange, reset, format, title, log = false }: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  reset: number
  format: (v: number) => string
  title: string
  log?: boolean
}): JSX.Element {
  const LOG_STEPS = 1000
  const toPos = (v: number): number => (log ? Math.round((Math.log(v / min) / Math.log(max / min)) * LOG_STEPS) : v)
  const fromPos = (p: number): number => {
    if (!log) return p
    const v = min * Math.pow(max / min, p / LOG_STEPS)
    return Math.max(min, Math.min(max, Math.round(v / step) * step))
  }
  return (
    <div className="flex items-center gap-3 px-4 py-1.5">
      <span className="text-xs text-text-secondary w-24 shrink-0">{label}</span>
      <Slider
        from={Math.max(log ? 0 : min, toPos(reset))}
        aria-label={label} aria-valuetext={format(value)}
        min={log ? 0 : min} max={log ? LOG_STEPS : max} step={log ? 1 : step}
        value={toPos(value)}
        onChange={(e) => onChange(fromPos(parseFloat(e.target.value)))}
        onDoubleClick={() => onChange(reset)}
        className="flex-1 min-w-0"
        title={`${title} - double-click to reset`}
      />
      <span className="text-xs text-text-muted tabular-nums w-14 text-right shrink-0">{format(value)}</span>
    </div>
  )
}

// A row with a title, a one-line explanation and a control on the right.
function Row({ title, sub, children, accentSub = false }: {
  title: string
  sub: ReactNode
  children: ReactNode
  accentSub?: boolean
}): JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <label htmlFor={id} className="min-w-0">
        <span className="block text-xs text-text-secondary">{title}</span>
        <span className={`block text-[10px] truncate ${accentSub ? 'text-accent font-medium' : 'text-text-muted'}`}>{sub}</span>
      </label>
      <RowSwitchId.Provider value={id}><div className="flex items-center gap-2 shrink-0">{children}</div></RowSwitchId.Provider>
    </div>
  )
}

const Divider = (): JSX.Element => <div className="border-t border-[var(--border)] mx-4 my-1" />

// Small pill buttons for picking one of a few common values.
function Chips<T extends number>({ values, value, onPick, format, title }: {
  values: T[]
  value: T | null
  onPick: (v: T) => void
  format: (v: T) => string
  title?: (v: T) => string
}): JSX.Element {
  return (
    <div className="flex flex-wrap gap-1.5 px-4 pb-1.5">
      {values.map((v) => {
        const on = v === value
        return (
          <button
            key={v}
            onClick={() => onPick(v)}
            title={title?.(v)}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium tabular-nums transition-colors ${
              on ? 'bg-accent/15 text-accent' : 'bg-[var(--surface-overlay)] text-text-secondary hover:text-text-primary'
            }`}
          >
            {format(v)}
          </button>
        )
      })}
    </div>
  )
}

// Click once to arm, again within 3s to run - for the actions that throw
// work away (resetting every knob, deleting a saved preset).
function useConfirmClick(): [boolean, (run: () => void) => void, () => void] {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const id = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(id)
  }, [armed])
  return [armed, (run) => { if (armed) { setArmed(false); run() } else setArmed(true) }, () => setArmed(false)]
}

// Smooth curve through the band gains, drawn behind the band sliders so the
// shape of the EQ reads at a glance. Coordinates are in a 100 x 96 box that
// the SVG stretches over the slider row; y follows the slider thumb's travel
// (about 6 px in from each end of the 96 px rotated track).
const CURVE_H = 96
const gainY = (g: number): number => 6 + (1 - (g + EQ_GAIN_LIMIT) / (EQ_GAIN_LIMIT * 2)) * (CURVE_H - 12)
function curvePath(gains: number[]): string {
  const n = gains.length
  const pts: [number, number][] = gains.map((g, i) => [(i + 0.5) * (100 / n), gainY(g)])
  const all: [number, number][] = [[0, pts[0][1]], ...pts, [100, pts[n - 1][1]]]
  let d = `M${all[0][0]},${all[0][1]}`
  // Catmull-Rom through every point, written as cubic beziers.
  for (let i = 0; i < all.length - 1; i++) {
    const p0 = all[i - 1] ?? all[i]
    const p1 = all[i]
    const p2 = all[i + 1]
    const p3 = all[i + 2] ?? p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0].toFixed(2)},${c1[1].toFixed(2)} ${c2[0].toFixed(2)},${c2[1].toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`
  }
  return d
}

function EqCurve({ gains }: { gains: number[] }): JSX.Element {
  const id = useId()
  const line = curvePath(gains)
  const zero = gainY(0)
  return (
    <svg
      aria-hidden
      viewBox={`0 0 100 ${CURVE_H}`}
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-none"
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
          <stop offset="50%" stopColor="var(--accent)" stopOpacity="0.06" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.28" />
        </linearGradient>
      </defs>
      <line x1="0" x2="100" y1={zero} y2={zero} stroke="var(--border)" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
      <path d={`${line} L100,${zero} L0,${zero} Z`} fill={`url(#${id}-fill)`} />
      <path d={line} fill="none" stroke="var(--accent)" strokeOpacity="0.75" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

type Tab = 'eq' | 'mix' | 'fx' | 'play' | 'edits'
const TAB_KEY = 'unreleased:eqPanelTab'
const TABS: Tab[] = ['eq', 'mix', 'fx', 'play', 'edits']
function initialTab(): Tab {
  try {
    const saved = localStorage.getItem(TAB_KEY) as Tab | null
    if (saved && TABS.includes(saved)) return saved
  } catch { /* storage unavailable */ }
  return 'eq'
}

type FxId = 'reverb' | 'echo' | 'autoPan' | 'compressor' | 'filter' | 'skipSilence'

// The equalizer popover's contents. Positioning (portal + backdrop) is owned
// by the caller (Player), matching how the output-device picker works.
// `floating` = rendered as its own pop-out window (FloatApp) — hides the
// pop-out button since it's already popped out, and fills the window.
//
// Too much lives here for one column, so it is split into tabs: the bands,
// the stereo mix, switchable effects, playback, and community edits. The
// header and tabs stay put while the body scrolls.
export default function EqualizerPanel({ floating = false }: { floating?: boolean }): JSX.Element {
  // In a listening party the host's EQ plays in place of these settings.
  const hostSound = useHostSound()
  const {
    eqEnabled, setEqEnabled,
    eqGains, setEqBand,
    eqPreset, setEqPreset,
    eqBalance, setEqBalance,
    eqMono, setEqMono,
    eqBoost, setEqBoost,
    audioFx, setAudioFx,
    eqUserPresets, saveEqUserPreset, deleteEqUserPreset, resetSoundEffects,
    skipSilence, setSkipSilence,
    playbackSpeed, setPlaybackSpeed,
    pitchShift, setPitchShift,
    reverbEnabled, setReverbEnabled,
    reverbMix, setReverbMix,
    reverbDecay, setReverbDecay,
    communityEdits, playCommunityEdit,
    abLoopStart, abLoopEnd, setAbLoopPoint, clearAbLoop,
    preferOgVersion, setPreferOgVersion,
    sleepTimerEnd, setSleepTimer, sleepAfterSong, setSleepAfterSong,
    audioOutput, setAudioOutput,
    radioFmActive, currentTrack,
    balanceLabel, audioOutputs,
    instrumentalsSong, instrumentals, playInstrumental,
  } = useEqualizerPanelData()
  const setShowEqPanel = useStore((s) => s.setShowEqPanel)

  const [tab, setTabState] = useState<Tab>(initialTab)
  const setTab = (t: Tab): void => {
    setTabState(t)
    try { localStorage.setItem(TAB_KEY, t) } catch { /* storage unavailable */ }
  }
  const bodyRef = useRef<HTMLDivElement>(null)
  useContentMotion(bodyRef, tab)
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }) }, [tab])

  // Shorthand for the AudioFx knobs: range + reset value straight from the
  // shared tables, so the panel can't drift from what the terminal accepts.
  const fxSlider = (key: keyof typeof FX_RANGES, label: string, format: (v: number) => string, title: string, log = false): JSX.Element => (
    <SliderRow
      label={label} title={title} format={format} log={log}
      value={audioFx[key]} reset={DEFAULT_FX[key]}
      min={FX_RANGES[key].min} max={FX_RANGES[key].max} step={FX_RANGES[key].step}
      onChange={(v) => setAudioFx({ [key]: v } as Partial<AudioFx>)}
    />
  )

  const userPreset = eqUserPresets.find((p) => p.id === eqPreset)
  // Non-null while the save-preset name field is open.
  const [presetName, setPresetName] = useState<string | null>(null)
  const savePreset = (): void => {
    if (!presetName?.trim()) return
    saveEqUserPreset(presetName)
    setPresetName(null)
  }
  const [deleteArmed, confirmDelete, disarmDelete] = useConfirmClick()
  const [resetArmed, confirmReset] = useConfirmClick()
  // A different preset selected = a different delete target; don't carry
  // the armed state over to it.
  useEffect(() => { disarmDelete() }, [eqPreset]) // eslint-disable-line react-hooks/exhaustive-deps

  // Switchable effects, shown as tiles; the picked one's knobs sit below.
  const effects: { id: FxId; name: string; sub: string; icon: ReactNode; on: boolean; toggle: () => void; summary: string; knobs?: ReactNode }[] = [
    {
      id: 'reverb', name: 'Reverb', sub: 'Add space around the sound', icon: <Waves size={16} />,
      on: reverbEnabled, toggle: () => setReverbEnabled(!reverbEnabled),
      summary: `${percent(reverbMix)} · ${reverbDecay.toFixed(1)} s`,
      knobs: (
        <>
          <SliderRow
            label="Amount" title="Reverb amount (dry/wet mix)" format={percent}
            value={reverbMix} reset={0.4} min={0} max={1} step={0.05}
            onChange={setReverbMix}
          />
          <SliderRow
            label="Decay" title="Reverb tail length" format={(v) => `${v.toFixed(1)} s`}
            value={reverbDecay} reset={3} min={1} max={8} step={0.5}
            onChange={setReverbDecay}
          />
        </>
      ),
    },
    {
      id: 'echo', name: 'Echo', sub: 'Repeats that trail off behind the music', icon: <Repeat2 size={16} />,
      on: audioFx.echo, toggle: () => setAudioFx({ echo: !audioFx.echo }),
      summary: audioFx.echoTime >= 1 ? `${audioFx.echoTime.toFixed(2)} s` : ms(audioFx.echoTime),
      knobs: (
        <>
          {fxSlider('echoTime', 'Time', (v) => (v >= 1 ? `${v.toFixed(2)} s` : ms(v)), 'Gap between repeats')}
          {fxSlider('echoFeedback', 'Feedback', percent, 'How many repeats - higher trails on longer')}
          {fxSlider('echoMix', 'Level', percent, 'How loud the repeats are')}
        </>
      ),
    },
    {
      id: 'autoPan', name: '8D audio', sub: 'Sound circles around your head', icon: <Orbit size={16} />,
      on: audioFx.autoPan, toggle: () => setAudioFx({ autoPan: !audioFx.autoPan }),
      summary: `${audioFx.autoPanPeriod.toFixed(1)} s loop`,
      knobs: (
        <>
          {fxSlider('autoPanPeriod', 'Rotation', (v) => `${v.toFixed(1)} s`, 'Seconds per full sweep - lower is faster')}
          {fxSlider('autoPanDepth', 'Depth', percent, 'How far to each side it swings')}
        </>
      ),
    },
    {
      id: 'compressor', name: 'Compressor', sub: 'Even out loud and quiet parts', icon: <Gauge size={16} />,
      on: audioFx.compressor, toggle: () => setAudioFx({ compressor: !audioFx.compressor }),
      summary: `${audioFx.compRatio}:1`,
      knobs: (
        <>
          {fxSlider('compThreshold', 'Threshold', db, 'Level above which compression starts - lower squeezes more')}
          {fxSlider('compRatio', 'Ratio', (v) => `${v}:1`, 'How hard levels above the threshold are pulled down')}
          {fxSlider('compAttack', 'Attack', ms, 'How fast it reacts to a loud hit')}
          {fxSlider('compRelease', 'Release', ms, 'How fast it lets go afterwards')}
        </>
      ),
    },
    {
      id: 'filter', name: 'Filter', sub: 'Cut lows and highs - lo-fi, muffled, radio', icon: <Filter size={16} />,
      on: audioFx.filter, toggle: () => setAudioFx({ filter: !audioFx.filter }),
      summary: `${hz(audioFx.lowCut)}–${hz(audioFx.highCut)}`,
      knobs: (
        <>
          {fxSlider('lowCut', 'Low cut', hz, 'Removes everything below this frequency', true)}
          {fxSlider('highCut', 'High cut', hz, 'Removes everything above this frequency', true)}
          {fxSlider('filterResonance', 'Resonance', (v) => `${v} dB`, 'Emphasis right at the cut points')}
        </>
      ),
    },
    {
      id: 'skipSilence', name: 'Skip silence', sub: 'Jump over silent parts of a song', icon: <FastForward size={16} />,
      on: skipSilence, toggle: () => setSkipSilence(!skipSilence),
      summary: 'On',
    },
  ]
  const [fxPick, setFxPick] = useState<FxId>(() => effects.find((e) => e.on)?.id ?? 'reverb')
  const picked = effects.find((e) => e.id === fxPick) ?? effects[0]

  // Dots on the tabs that hold something switched away from neutral, so
  // a changed setting is never hidden behind a tab you didn't open.
  const changed: Record<Tab, boolean> = {
    eq: eqEnabled && (eqGains.some((g) => g !== 0) || audioFx.preamp !== 0) || eqBoost !== 1,
    mix: eqBalance !== 0 || eqMono || audioFx.width !== DEFAULT_FX.width || audioFx.drive !== 0 || audioFx.vocals !== VOCALS_OFF,
    fx: effects.some((e) => e.on),
    play: playbackSpeed !== 1 || abLoopStart != null || sleepTimerEnd != null || sleepAfterSong || preferOgVersion,
    edits: false,
  }
  const editCount = (instrumentals?.length ?? 0) + communityEdits.length
  const tabLabel = (t: Tab, text: string): ReactNode => (
    <span className="relative">
      {text}
      {t === 'edits' && editCount > 0 && (
        <span className="ml-1 text-[10px] text-text-muted tabular-nums">{editCount}</span>
      )}
      {changed[t] && <span aria-hidden className="absolute -top-0.5 -right-2 w-1.5 h-1.5 rounded-full bg-accent" />}
    </span>
  )

  // Graph-dependent controls (bands, mix, effects) all route through the Web
  // Audio chain, which is off on iOS so music keeps playing in the background.
  const graphGate = !EFFECTS_SUPPORTED ? 'opacity-40 pointer-events-none' : ''

  return (
    <div className={`${floating ? 'w-full max-w-[560px]' : 'w-[380px]'} flex flex-col min-h-0 max-h-full select-none`}>
      {/* Header: title + reset + pop-out */}
      <div className="shrink-0 flex items-center justify-between px-4 pt-3 pb-2">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">Equalizer</p>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => confirmReset(resetSoundEffects)}
            title={resetArmed ? 'Click again to reset every effect' : 'Reset all effects to their defaults'}
            className={`flex items-center gap-1 text-[10px] font-medium transition-colors ${resetArmed ? 'text-red-400' : 'text-text-muted hover:text-text-primary'}`}
          >
            <RotateCcw size={12} />
            {resetArmed && 'Reset all?'}
          </button>
          {!floating && (window as any).electron?.openFloatWindow && (
            <button
              // Detach: the pop-out replaces this in-app copy (the
              // float-windows broadcast closes it too, but do it here so the
              // panel disappears on click rather than on the round trip).
              onClick={() => { (window as any).electron.openFloatWindow('equalizer'); setShowEqPanel(false) }}
              title="Pop out equalizer"
              className="text-text-muted hover:text-text-primary transition-colors"
            >
              <PictureInPicture2 size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="shrink-0 px-3 pb-2 flex justify-center">
        <GlassSegmented
          ariaLabel="Equalizer section"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'eq', label: tabLabel('eq', 'EQ'), title: 'Bands, presets and level' },
            { value: 'mix', label: tabLabel('mix', 'Mix'), title: 'Vocals, balance, stereo width' },
            { value: 'fx', label: tabLabel('fx', 'Effects'), title: 'Reverb, echo, 8D and more' },
            { value: 'play', label: tabLabel('play', 'Playback'), title: 'Speed, loop, sleep timer, output' },
            { value: 'edits', label: tabLabel('edits', 'Edits'), title: 'Instrumentals and community edits' },
          ]}
        />
      </div>
      <div className="shrink-0 border-t border-[var(--border)]" />

      <div
        ref={bodyRef}
        className="flex-1 min-h-0 overflow-y-auto slim-scroll py-2"
        // Keeps the popover from jumping in size between short and tall tabs.
        style={{ minHeight: 'min(300px, 45vh)' }}
      >
        {!EFFECTS_SUPPORTED && tab !== 'play' && tab !== 'edits' && (
          <p className="mx-4 mb-2 text-[11px] text-text-muted bg-[var(--surface-overlay)] border border-[var(--border)] rounded-lg px-3 py-2">
            Equalizer & sound effects are off on iOS so music keeps playing when you leave the app.
          </p>
        )}

        {hostSound && EFFECTS_SUPPORTED && (tab === 'eq' || tab === 'mix' || tab === 'fx') && (
          <div className="mx-4 mb-2 flex items-center gap-2 text-[11px] text-text-muted bg-[var(--fill)] rounded-lg px-3 py-2">
            <p className="flex-1 min-w-0">You’re hearing the host’s EQ and effects in the party. Yours come back when you leave.</p>
            <button
              onClick={() => setUseHostEq(false)}
              className="shrink-0 px-2 py-1 rounded-md text-text-secondary hover:text-text-primary bg-[var(--fill)] hover:bg-[var(--fill-strong)] transition-colors"
            >
              Use mine
            </button>
          </div>
        )}

        {tab === 'eq' && (
          <div className={graphGate}>
            {/* Preset picker, plus saving the current bands as a named preset
                of your own (listed under the built-ins) and deleting one. The
                switch turns the bands (and preamp) on or off. */}
            <div className="px-4 pb-3 pt-1">
              {presetName != null ? (
                <form
                  onSubmit={(e) => { e.preventDefault(); savePreset() }}
                  className="flex items-center gap-2"
                >
                  <input
                    autoFocus
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPresetName(null) } }}
                    maxLength={USER_PRESET_NAME_MAX}
                    placeholder="Preset name"
                    className="flex-1 min-w-0 bg-[var(--surface-overlay)] text-text-primary text-xs rounded-lg px-2 py-1.5 border border-[var(--border)] outline-none focus:border-[var(--accent)] select-text"
                  />
                  <button
                    type="submit"
                    disabled={!presetName.trim()}
                    title={eqUserPresets.some((p) => p.name.toLowerCase() === presetName.trim().toLowerCase()) ? 'Replace the saved preset with this name' : 'Save these bands as a preset'}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-accent/15 text-accent hover:bg-accent/25 disabled:opacity-40 transition-colors"
                  >
                    Save
                  </button>
                  <button type="button" onClick={() => setPresetName(null)} title="Cancel" className="text-text-muted hover:text-text-primary transition-colors">
                    <X size={14} />
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <Toggle
                    on={eqEnabled && EFFECTS_SUPPORTED}
                    onClick={() => { if (EFFECTS_SUPPORTED) setEqEnabled(!eqEnabled) }}
                    title={eqEnabled ? 'Turn the equalizer off' : 'Turn the equalizer on'}
                  />
                  <ThemedSelect
                    value={eqPreset}
                    onChange={setEqPreset}
                    disabled={!eqEnabled}
                    options={[
                      ...(eqPreset === 'custom' ? [{ value: 'custom', label: 'Custom' }] : []),
                      ...EQ_PRESETS.map((p) => ({ value: p.id, label: p.name })),
                      ...(eqUserPresets.length > 0
                        ? [{ value: `${USER_PRESET_PREFIX}__heading`, label: 'Your presets', disabled: true }, ...eqUserPresets.map((p) => ({ value: p.id, label: p.name }))]
                        : []),
                    ]}
                    className="flex-1 min-w-0 bg-[var(--surface-overlay)] text-text-primary text-xs rounded-lg px-2 py-1.5 border border-[var(--border)] disabled:opacity-50"
                  />
                  <button
                    onClick={() => setPresetName(userPreset?.name ?? '')}
                    disabled={!eqEnabled}
                    title="Save these bands as a preset"
                    className="text-text-muted hover:text-text-primary disabled:opacity-40 disabled:hover:text-text-muted transition-colors"
                  >
                    <Save size={14} />
                  </button>
                  {userPreset && (
                    <button
                      onClick={() => confirmDelete(() => deleteEqUserPreset(userPreset.id))}
                      disabled={!eqEnabled}
                      title={deleteArmed ? `Click again to delete "${userPreset.name}"` : `Delete "${userPreset.name}"`}
                      className={`flex items-center gap-1 text-[10px] font-medium disabled:opacity-40 transition-colors ${deleteArmed ? 'text-red-400' : 'text-text-muted hover:text-text-primary'}`}
                    >
                      <Trash2 size={14} />
                      {deleteArmed && 'Delete?'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Band sliders over the response curve */}
            <div className={`px-4 pb-1 transition-opacity ${eqEnabled ? '' : 'opacity-40 pointer-events-none'}`}>
              <div className="grid" style={{ gridTemplateColumns: `repeat(${EQ_BANDS.length}, minmax(0, 1fr))` }}>
                {EQ_BANDS.map((freq, i) => {
                  const gain = eqGains[i] ?? 0
                  return (
                    <span key={freq} className={`text-center text-[9px] tabular-nums h-3 ${gain !== 0 ? 'text-accent font-semibold' : 'text-text-muted'}`}>
                      {gain > 0 ? `+${gain}` : gain}
                    </span>
                  )
                })}
              </div>
              <div className="relative h-24 my-1">
                <EqCurve gains={EQ_BANDS.map((_, i) => eqGains[i] ?? 0)} />
                <div className="relative grid h-full" style={{ gridTemplateColumns: `repeat(${EQ_BANDS.length}, minmax(0, 1fr))` }}>
                  {EQ_BANDS.map((freq, i) => {
                    const gain = eqGains[i] ?? 0
                    // Track fill runs from the 0 dB center out to the current
                    // gain. The input is rotated -90°, so its own 0–100% axis
                    // reads bottom-to-top on screen.
                    const pct = ((gain + EQ_GAIN_LIMIT) / (EQ_GAIN_LIMIT * 2)) * 100
                    return (
                      <div key={freq} className="eq-band relative h-24 flex items-center justify-center">
                        <input
                          type="range"
                          aria-label={`${bandLabel(freq)} Hz`} aria-valuetext={`${gain} dB`}
                          min={-EQ_GAIN_LIMIT} max={EQ_GAIN_LIMIT} step={0.5}
                          value={gain}
                          onChange={(e) => setEqBand(i, parseFloat(e.target.value))}
                          onDoubleClick={() => setEqBand(i, 0)}
                          disabled={!eqEnabled}
                          className="absolute w-24 accent-[var(--accent)]"
                          style={{
                            transform: 'rotate(-90deg)',
                            '--lo': `${Math.min(pct, 50)}%`,
                            '--hi': `${Math.max(pct, 50)}%`,
                          } as React.CSSProperties}
                          title={`${bandLabel(freq)} Hz: ${gain > 0 ? '+' : ''}${gain} dB - double-click to reset`}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
              <div className="grid" style={{ gridTemplateColumns: `repeat(${EQ_BANDS.length}, minmax(0, 1fr))` }}>
                {EQ_BANDS.map((freq) => (
                  <span key={freq} className="text-center text-[9px] text-text-muted">{bandLabel(freq)}</span>
                ))}
              </div>
              {/* Preamp: level into the bands - pull it down when a curve
                  boosts a lot (so the limiter isn't working all the time), or
                  up when it mostly cuts. */}
              <div className="-mx-4 pt-2">
                {fxSlider('preamp', 'Preamp', db, 'Level going into the bands')}
              </div>
            </div>

            {/* Volume boost - makeup gain above the element's own 0..100%
                range, for tracks that are just quiet. Runs through the same
                limiter as everything else in the chain so it clamps loud
                peaks instead of clipping them. Works with the bands off. */}
            <SliderRow
              label="Volume boost" title="Boost volume up to 200%" format={percent}
              value={eqBoost} reset={1} min={1} max={EQ_BOOST_MAX} step={0.05}
              onChange={setEqBoost}
            />
          </div>
        )}

        {tab === 'mix' && (
          <div className={graphGate}>
            {/* Vocals - strip the vocal to hear just the beat, or the beat to
                hear just the vocal. Works on what's panned to the centre of a
                stereo mix (public/audio/stems-worklet.js), so a mono file
                can't be split. */}
            <div className="px-4 pt-1 pb-2">
              <p className="text-xs text-text-secondary">Vocals</p>
              <p className="text-[10px] text-text-muted mb-2">Strip the vocals to hear the beat, or the beat to hear the vocals</p>
              <GlassSegmented
                ariaLabel="Vocals"
                value={String(audioFx.vocals)}
                onChange={(v) => setAudioFx({ vocals: Number(v) })}
                options={[
                  { value: String(VOCALS_OFF), label: 'Full mix' },
                  { value: String(VOCALS_REMOVE), label: 'Beat only', title: 'Take the vocals out' },
                  { value: String(VOCALS_ONLY), label: 'Vocals only', title: 'Take the beat out' },
                ]}
              />
            </div>
            {audioFx.vocals !== VOCALS_OFF && (
              fxSlider('vocalsAmount', 'Strength', percent, audioFx.vocals === VOCALS_REMOVE ? 'How much of the vocal to take out' : 'How much of the beat to take out')
            )}

            <Divider />

            {/* Balance */}
            <div className="flex items-center gap-3 px-4 py-2">
              <span className="text-xs text-text-secondary w-24 shrink-0">Balance</span>
              <span className="text-[10px] text-text-muted">L</span>
              <Slider
                from={0} min={-1} max={1} step={0.05}
                aria-label="Left/right balance"
                value={eqBalance}
                onChange={(e) => setEqBalance(parseFloat(e.target.value))}
                onDoubleClick={() => setEqBalance(0)}
                className="flex-1 min-w-0"
                title="Left/right balance - double-click to center"
              />
              <span className="text-[10px] text-text-muted">R</span>
              <span className="text-xs text-text-muted tabular-nums w-8 text-right">{balanceLabel}</span>
            </div>

            {/* Stereo width - 0% folds to mono, 100% is the mix as released,
                above that pushes what's panned out further to the sides. */}
            <div className={`transition-opacity ${eqMono ? 'opacity-40 pointer-events-none' : ''}`}>
              {fxSlider('width', 'Stereo width', percent, eqMono ? 'No effect while mono audio is on' : 'Narrow toward mono or widen past the original mix')}
            </div>

            <Row title="Mono audio" sub="Play both channels as one">
              <Toggle on={eqMono} onClick={() => setEqMono(!eqMono)} />
            </Row>

            <Divider />

            {/* Saturation - soft clipping for warmth/grit; 0% is off. */}
            {fxSlider('drive', 'Saturation', percent, 'Warm, gritty drive - rounds off peaks and thickens the sound')}
          </div>
        )}

        {tab === 'fx' && (
          <div className={graphGate}>
            <div className="grid grid-cols-3 gap-2 px-4 pt-1 pb-3">
              {effects.map((e) => {
                const sel = e.id === picked.id
                return (
                  <div
                    key={e.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setFxPick(e.id)}
                    onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setFxPick(e.id) } }}
                    onDoubleClick={e.toggle}
                    title={`${e.name} - double-click to turn ${e.on ? 'off' : 'on'}`}
                    className={`relative rounded-xl px-2.5 pt-2 pb-2 cursor-pointer border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      e.on ? 'bg-accent/15' : 'bg-[var(--surface-overlay)]'
                    } ${sel ? 'border-[var(--accent)]' : 'border-transparent hover:border-[var(--border)]'}`}
                  >
                    <div className="flex items-start justify-between">
                      <span className={e.on ? 'text-accent' : 'text-text-muted'}>{e.icon}</span>
                      <button
                        onClick={(ev) => { ev.stopPropagation(); e.toggle(); setFxPick(e.id) }}
                        onDoubleClick={(ev) => ev.stopPropagation()}
                        title={e.on ? `Turn ${e.name} off` : `Turn ${e.name} on`}
                        aria-pressed={e.on}
                        className={`-mr-1 -mt-0.5 p-1 rounded-full transition-colors ${e.on ? 'text-accent hover:bg-accent/20' : 'text-text-muted hover:text-text-primary hover:bg-[var(--fill)]'}`}
                      >
                        <Power size={12} />
                      </button>
                    </div>
                    <p className={`mt-1 text-xs font-medium truncate ${e.on ? 'text-text-primary' : 'text-text-secondary'}`}>{e.name}</p>
                    <p className={`text-[10px] truncate tabular-nums ${e.on ? 'text-accent' : 'text-text-muted'}`}>{e.on ? e.summary : 'Off'}</p>
                  </div>
                )
              })}
            </div>

            <Divider />
            <Row title={picked.name} sub={picked.sub}>
              <Toggle on={picked.on} onClick={picked.toggle} />
            </Row>
            {picked.knobs && (
              <div className={`transition-opacity ${picked.on ? '' : 'opacity-40 pointer-events-none'}`}>
                {picked.knobs}
              </div>
            )}
          </div>
        )}

        {tab === 'play' && (
          <>
            {/* Speed - one control for slowed AND sped-up; with pitch shift
                on, below 1x is the slowed feel, above 1x goes nightcore.
                Hidden during FM: a live stream has no meaningful rate. No
                on/off toggle: 1x already *is* off. */}
            {radioFmActive ? (
              <p className="mx-4 mb-2 text-[11px] text-text-muted bg-[var(--surface-overlay)] border border-[var(--border)] rounded-lg px-3 py-2">
                Speed and A-B loop aren&apos;t available while 999 FM is live.
              </p>
            ) : (
              <>
                <div className="flex items-center gap-3 px-4 pt-1 pb-1.5">
                  <span className="text-xs text-text-secondary w-24 shrink-0">Speed</span>
                  <Slider
                    from={1} min={0.5} max={2} step={0.05}
                    aria-label="Playback speed" aria-valuetext={`${playbackSpeed.toFixed(2)}x`}
                    value={playbackSpeed}
                    onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
                    onDoubleClick={() => setPlaybackSpeed(1)}
                    className="flex-1 min-w-0"
                    title="Playback speed - double-click to reset"
                  />
                  <span className="text-xs text-text-muted tabular-nums w-12 text-right shrink-0">{playbackSpeed.toFixed(2)}x</span>
                </div>
                <Chips
                  values={[0.8, 0.9, 1, 1.1, 1.25, 1.5]}
                  value={[0.8, 0.9, 1, 1.1, 1.25, 1.5].find((v) => Math.abs(v - playbackSpeed) < 0.001) ?? null}
                  onPick={setPlaybackSpeed}
                  format={(v) => `${v}x`}
                  title={(v) => (v === 1 ? 'Normal speed' : v < 1 ? 'Slowed' : 'Sped up')}
                />
                <Row title="Pitch shift" sub="Pitch follows speed - slowed below 1x, nightcore above">
                  <Toggle on={pitchShift} onClick={() => setPitchShift(!pitchShift)} />
                </Row>

                <Divider />

                {/* A-B loop - repeats a marked portion of the current track.
                    Pure audio.currentTime manipulation (no Web Audio graph),
                    so it works even where EFFECTS_SUPPORTED is false. One
                    button cycles Set A → Set B → Looping → clear. */}
                <Row
                  title="A-B loop"
                  sub={abLoopStart == null
                    ? 'Repeat a portion of this song'
                    : abLoopEnd == null
                      ? `Point A at ${formatDuration(abLoopStart)} - pick point B`
                      : `Looping ${formatDuration(abLoopStart)}–${formatDuration(abLoopEnd)}`}
                >
                  <button
                    onClick={setAbLoopPoint}
                    title={abLoopStart == null ? 'Mark the start of the loop' : abLoopEnd == null ? 'Mark the end of the loop' : 'Click again to clear'}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      abLoopEnd != null
                        ? 'bg-accent/15 text-accent hover:bg-accent/25'
                        : 'bg-[var(--surface-overlay)] text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {abLoopStart == null ? 'Set A' : abLoopEnd == null ? 'Set B' : 'Looping'}
                  </button>
                  {abLoopStart != null && (
                    <button onClick={clearAbLoop} title="Clear loop" className="text-text-muted hover:text-text-primary transition-colors">
                      <X size={14} />
                    </button>
                  )}
                </Row>
              </>
            )}

            {/* Prefer OG version - a playback preference rather than an effect. */}
            <Row title="Prefer OG file" sub="Play a song's OG version when it has one">
              <Toggle on={preferOgVersion} onClick={() => setPreferOgVersion(!preferOgVersion)} />
            </Row>

            <Divider />

            {/* Sleep timer - a chip starts it straight away. */}
            <Row
              title="Sleep timer"
              accentSub={!!sleepTimerEnd || sleepAfterSong}
              sub={sleepTimerEnd
                ? `${Math.max(0, Math.ceil((sleepTimerEnd - Date.now()) / 60000))} min left`
                : sleepAfterSong ? 'Stops after this song' : 'Pause playback after a delay'}
            >
              {(sleepTimerEnd || sleepAfterSong) && (
                <button
                  onClick={() => setSleepTimer(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 text-red-400 hover:bg-red-500/25 transition-colors"
                >
                  Cancel
                </button>
              )}
            </Row>
            {!sleepTimerEnd && !sleepAfterSong && (
              <Chips
                values={[0, 15, 30, 45, 60, 90]}
                value={null}
                onPick={(m) => (m ? setSleepTimer(Date.now() + m * 60 * 1000) : setSleepAfterSong(true))}
                format={(m) => (m ? `${m}m` : 'This song')}
                title={(m) => (m ? `Pause in ${m} minutes` : 'Pause when this song ends')}
              />
            )}

            {/* Output device */}
            {audioOutputs.length > 0 && (
              <>
                <Divider />
                <div className="flex items-center justify-between gap-3 px-4 py-2">
                  <p className="text-xs text-text-secondary shrink-0">Output</p>
                  <ThemedSelect
                    value={outputInUse(audioOutput)}
                    onChange={setAudioOutput}
                    options={outputChoices(audioOutputs, audioOutput)}
                    className="bg-[var(--surface-overlay)] text-text-primary text-xs rounded-lg px-2 py-1.5 border border-[var(--border)] min-w-0 max-w-[230px]"
                  />
                </div>
              </>
            )}
          </>
        )}

        {/* Community edits - community-made audio FILES (instrumentals,
            sped-up, remixes, …), not effect presets: clicking one plays that
            file in place of the current song, keeping the queue.
            Instrumentals come from the file tree's Instrumentals folder for
            the playing song. */}
        {tab === 'edits' && (
          <div className="px-4 pt-1">
            {instrumentalsSong && (
              <p className="text-[10px] text-text-muted pb-2 truncate">For {instrumentalsSong}</p>
            )}
            {instrumentalsSong && instrumentals == null ? (
              <p className="text-[11px] text-text-muted px-1 py-1.5">Looking for instrumentals…</p>
            ) : !instrumentals?.length && communityEdits.length === 0 ? (
              <p className="text-[11px] text-text-muted bg-[var(--surface-overlay)] border border-[var(--border)] rounded-lg px-3 py-2">
                {instrumentalsSong ? 'No instrumentals or edits for this song yet.' : 'Play a song to see its instrumentals and edits.'}
              </p>
            ) : (
              <div className="space-y-1 pb-1">
                {instrumentals?.map((inst) => {
                  const playing = currentTrack?.path === inst.path
                  return (
                    <button
                      key={inst.path}
                      onClick={() => playInstrumental(inst)}
                      title={`Play this instrumental\n${inst.path}`}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-left bg-[var(--surface-overlay)] border transition-colors ${playing ? 'border-[var(--accent)]' : 'border-[var(--border)] hover:border-[var(--accent)]'}`}
                    >
                      <span className="flex-1 min-w-0">
                        <span className={`block text-xs truncate ${playing ? 'text-accent font-semibold' : 'text-text-primary'}`}>{inst.name}</span>
                        <span className="block text-[10px] text-text-muted truncate">Instrumental · {inst.folder} · {inst.era}</span>
                      </span>
                      {inst.duration > 0 && <span className="text-[10px] text-text-muted tabular-nums shrink-0">{formatDuration(inst.duration)}</span>}
                    </button>
                  )
                })}
                {communityEdits.map((edit) => (
                  <button
                    key={edit.id}
                    onClick={() => playCommunityEdit(edit)}
                    title="Play this edit"
                    className="w-full flex items-baseline gap-2 px-3 py-1.5 rounded-lg text-left bg-[var(--surface-overlay)] border border-[var(--border)] hover:border-[var(--accent)] transition-colors"
                  >
                    <span className="text-xs text-text-primary truncate">{edit.name}</span>
                    {edit.author && <span className="text-[10px] text-text-muted truncate shrink-0">by {edit.author}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
