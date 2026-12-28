import { AlignLeft, AlignCenter } from 'lucide-react'
import ThemedColorPicker from './ThemedColorPicker'
import { useStore, useStorePick } from '../store/useStore'
import Slider from './Slider'
import { LENSES, WORD_EFFECTS } from '../desktop/lyrics/looks'

// Lyric display controls (size, alignment, blur, colors). Shared by the WRLD
// tab's Customize lyrics modal and the visualizer toolbar's settings popup.
// Alignment and blur belong to the Classic list; the other lyric styles take size and colors only.

const LYRIC_TEXT_SIZES: { label: string; value: number }[] = [
  { label: 'S', value: 0.85 },
  { label: 'M', value: 1 },
  { label: 'L', value: 1.2 },
  { label: 'XL', value: 1.4 },
]
const LYRIC_ACTIVE_PRESETS = ['#ffffff', '#1db954', '#a78bfa', '#60a5fa', '#f472b6', '#facc15']
const LYRIC_INACTIVE_PRESETS = ['#9ca3af', '#6b7280', '#94a3b8', '#c4b5fd', '#7dd3fc', '#fda4af']

function LyricColorRow({ label, presets, value, fallback, onChange }: {
  label: string
  presets: string[]
  value: string | null
  fallback: string
  onChange: (color: string | null) => void
}): JSX.Element {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-text-muted text-[11px] w-[86px] shrink-0">{label}</span>
      <button
        onClick={() => onChange(null)}
        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
          value === null
            ? 'bg-accent/15 text-accent border-[var(--accent)]'
            : 'text-text-muted border-[var(--border)] hover:text-text-primary hover:bg-[var(--surface-overlay)]'
        }`}
      >
        Auto
      </button>
      {presets.map((c) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          className="w-6 h-6 rounded-full border border-[var(--border)] transition-transform hover:scale-110"
          style={{ backgroundColor: c, outline: value?.toLowerCase() === c ? `2px solid ${c}` : 'none', outlineOffset: '2px' }}
          title={c}
        />
      ))}
      <ThemedColorPicker
        value={value ?? fallback}
        onChange={onChange}
        className="w-6 h-6 rounded-full"
        title="Custom color"
        pipette
      />
    </div>
  )
}

/** One of a few, in a row of buttons. */
function Choice<T extends string>({ label, sub, value, choices, onChange }: { label: string; sub: string; value: T; choices: readonly (readonly [T, string])[]; onChange: (v: T) => void }): JSX.Element {
  return (
    <div role="group" aria-label={label}>
      <p className="text-text-secondary text-xs">{label}</p>
      <p className="text-text-muted text-[11px] mb-2">{sub}</p>
      <div className="flex items-center gap-2 flex-wrap">
        {choices.map(([v, name]) => (
          <button
            key={v}
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              v === value
                ? 'bg-accent/15 text-accent border-[var(--accent)]'
                : 'text-text-muted border-[var(--border)] hover:text-text-primary hover:bg-[var(--surface-overlay)]'
            }`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function LyricsControls(): JSX.Element {
  const {
    lyricsScale, setLyricsScale,
    lyricsAlign, setLyricsAlign,
    lyricsBlur, setLyricsBlur,
    lyricsBlurAmount, setLyricsBlurAmount,
    lyricsColorActive, setLyricsColorActive,
    lyricsColorInactive, setLyricsColorInactive,
  } = useStorePick(
    'lyricsScale', 'setLyricsScale', 'lyricsAlign', 'setLyricsAlign',
    'lyricsBlur', 'setLyricsBlur', 'lyricsBlurAmount', 'setLyricsBlurAmount',
    'lyricsColorActive', 'setLyricsColorActive', 'lyricsColorInactive', 'setLyricsColorInactive',
  )

  const classic = useStore((s) => s.desktop.lyrics.look === 'classic')
  const fisheye = useStore((s) => s.desktop.lyrics.look === 'fisheye')
  const lens = useStore((s) => s.desktop.lyrics.lens)
  const effects = useStore((s) => s.desktop.lyrics.effects)
  const setDesktop = useStore((s) => s.setDesktop)

  return (
    <div className="flex flex-col gap-5">
        {!fisheye && (
        <div>
          <p className="text-text-secondary text-xs mb-2">Text size</p>
          <div className="flex items-center gap-2 flex-wrap">
            {LYRIC_TEXT_SIZES.map(({ label, value }) => {
              const active = lyricsScale === value
              return (
                <button
                  key={value}
                  onClick={() => setLyricsScale(value)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-accent/15 text-accent border-[var(--accent)]'
                      : 'text-text-muted border-[var(--border)] hover:text-text-primary hover:bg-[var(--surface-overlay)]'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>
        )}

        {classic && (
          <>
        <div>
          <p className="text-text-secondary text-xs mb-2">Alignment</p>
          <div className="flex items-center gap-2 flex-wrap">
            {([
              { value: 'left' as const, label: 'Left', icon: AlignLeft },
              { value: 'center' as const, label: 'Center', icon: AlignCenter },
            ]).map(({ value, label, icon: Icon }) => {
              const active = lyricsAlign === value
              return (
                <button
                  key={value}
                  onClick={() => setLyricsAlign(value)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-accent/15 text-accent border-[var(--accent)]'
                      : 'text-text-muted border-[var(--border)] hover:text-text-primary hover:bg-[var(--surface-overlay)]'
                  }`}
                >
                  <Icon size={14} /> {label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <p className="text-text-primary text-sm">Blur inactive lines</p>
            <button
              role="switch" aria-checked={lyricsBlur} aria-label="Blur lyrics"
              onClick={() => setLyricsBlur(!lyricsBlur)}
              className={`relative w-10 h-5 rounded-full shrink-0 transition-colors appearance-none border-0 p-0 leading-none ${lyricsBlur ? 'bg-accent' : 'bg-[var(--fill-strong)]'}`}
            >
              <span className={`absolute inset-y-0 my-auto w-4 h-4 rounded-full bg-white transition-all ${lyricsBlur ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          </div>
          {lyricsBlur && (
            <div className="flex items-center gap-2 mt-2">
              <Slider
                min={0.25} max={4} step={0.25}
                aria-label="How much to blur"
                value={lyricsBlurAmount}
                onChange={(e) => setLyricsBlurAmount(parseFloat(e.target.value))}
                className="flex-1"
              />
              <span className="text-text-muted text-xs tabular-nums w-8 text-right">{lyricsBlurAmount}×</span>
            </div>
          )}
        </div>
          </>
        )}

      {/* JWA Lyrics (id fisheye) is always in the cover's colors. */}
      {fisheye ? (
        <>
          <Choice label="Lens" sub="Auto bulges where the song is loud and stays flat where it's quiet" value={lens} choices={LENSES} onChange={(v) => setDesktop({ lyrics: { lens: v } })} />
          <Choice label="Word effects" sub="Words that act out what they say. Subtle leaves time between them" value={effects} choices={WORD_EFFECTS} onChange={(v) => setDesktop({ lyrics: { effects: v } })} />
          <p className="text-text-muted text-xs">JWA Lyrics takes its colors from the cover.</p>
        </>
      ) : (
      <div className="flex flex-col gap-3">
        <p className="text-text-secondary text-xs -mb-1">Colors</p>
        <LyricColorRow
          label="Current line"
          presets={LYRIC_ACTIVE_PRESETS}
          value={lyricsColorActive}
          fallback="#ffffff"
          onChange={setLyricsColorActive}
        />
        <LyricColorRow
          label="Other lines"
          presets={LYRIC_INACTIVE_PRESETS}
          value={lyricsColorInactive}
          fallback="#9ca3af"
          onChange={setLyricsColorInactive}
        />
      </div>
      )}
    </div>
  )
}
