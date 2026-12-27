// Studio's help: the basics in six pictures, and every key and mouse move with a search.
import React, { useMemo, useState } from 'react'
import { CircleHelp, Search } from 'lucide-react'
import { fold } from '../../lib/quickSearch'
import { GlassSegmented } from '../GlassSegmented'
import { StudioDialog } from './Dialog'
import { TRACK_COLORS } from './ui'

interface Row { does: string; keys: string[][]; also?: string }
const k = (does: string, keys: string, also?: string): Row => ({ does, keys: keys.split(' / ').map((c) => c.split('+').map((x) => (x === 'plus' ? '+' : x))), also })

const KEYS: { title: string; rows: Row[] }[] = [
  { title: 'Playing', rows: [
    k('Play or pause', 'Space'), k('Go to the start', 'Home'), k('Go to the end', 'End'), k('Move the playhead by a beat', '\u2190 / \u2192', 'with no clip picked'), k('Move it by a bar', 'Shift+\u2190 / Shift+\u2192'), k('Loop on or off', 'L'), k('Loop the picked clips', 'Ctrl+L'), k('Set the loop', 'Drag', 'across the ruler'), k('Play from here', 'Double-click', 'on the ruler'),
    k('Previous or next section', ', / .'), k('Your mix or the original', 'R'), k('Metronome', 'N'), k('Tap the tempo', 'T'),
  ] },
  { title: 'Getting takes in', rows: [
    k('Put a take where it was recorded', 'Double-click', 'in the list'), k('Put the picked takes down', 'Enter'), k('Place a take anywhere', 'Drag', 'onto a track'), k('Swap a clip for another take', '[ / ]'), k('Rename a take', 'F2'),
  ] },
  { title: 'Editing clips', rows: [
    k('Split at the playhead', 'S'), k('Split every track', 'Shift+S'), k('Join', 'Ctrl+J'), k('Duplicate', 'Ctrl+D'), k('Copy, cut, paste', 'Ctrl+C / Ctrl+X / Ctrl+V', 'also into another project'),
    k('Move by a grid step', '\u2190 / \u2192'), k('Move by a bar', 'Shift+\u2190 / Shift+\u2192'), k('Move by 10 ms', 'Ctrl+Shift+\u2190 / Ctrl+Shift+\u2192'), k('Move to another track', '\u2191 / \u2193'), k('Line up with the grid', 'Q'), k('Crossfade the picked clips', 'Shift+X'), k('Mute', 'M'), k('Group', 'Ctrl+G'), k('Ungroup', 'Ctrl+Shift+G'),
    k('Delete', 'Del'), k('Delete and close the gap', 'Shift+Del'), k('Pick all', 'Ctrl+A'), k('Pick several', 'Shift+Click'), k('Pick the others instead', 'Ctrl+I'), k('Pick what you draw around', 'Drag', 'on an empty spot'), k('Only this take here', 'C'),
  ] },
  { title: 'Shaping a clip', rows: [
    k('Trim', 'Drag', 'by an edge; all the picked ones at once'), k('Stretch without changing the pitch', 'Ctrl+Drag', 'by an edge'), k('Fade', 'Drag', 'by a top corner'), k('Bend a fade', 'Drag', 'by the dot on it'), k('Clip volume', 'Drag', 'by the handle at the bottom'), k('Open every setting', 'Double-click', 'of a clip'), k('Ignore the grid', 'Alt', 'while dragging'),
  ] },
  { title: 'Tools', rows: [k('Select', '1'), k('Cut', '2'), k('Slip', '3'), k('Swipe comp', '4 / K'), k('Mute', '5'), k('Erase', '6'), k('Draw', '7', 'the take or clip picked last')] },
  { title: 'Getting around', rows: [
    k('Zoom', '- / plus'), k('Zoom at the pointer', 'Ctrl+Wheel'), k('Track height', 'Alt+Wheel'), k('Move sideways', 'Shift+Wheel'), k('Push the timeline around', 'Middle-drag'), k('Fit the whole song', 'F'), k('Fit what’s picked', 'Shift+F'),
  ] },
  { title: 'Tracks and sound', rows: [
    k('Mixer', 'X'), k('Auto mix', 'Shift+A'), k('Reorder tracks', 'Alt+\u2191 / Alt+\u2193', 'or drag their names'), k('Pick several tracks', 'Ctrl+Click'), k('Fine moves on a knob or fader', 'Shift+Drag'), k('Put a knob or fader back', 'Double-click'),
    k('Add a point', 'Click', 'on an automation lane'), k('Bend a line between points', 'Ctrl+Drag'),
  ] },
  { title: 'Project', rows: [k('Undo', 'Ctrl+Z'), k('Redo', 'Ctrl+Shift+Z'), k('History and versions', 'H'), k('Add a marker', 'Shift+M'), k('Export', 'Ctrl+E'), k('This help', '?'), k('Close a window, drop the selection', 'Esc')] },
]

// ─── The basics, drawn ───────────────────────────────────────────────────────

const [VIOLET, BLUE, GREEN, AMBER] = TRACK_COLORS
const wave = (x: number, y: number, w: number, amp: number, seed: number): string => {
  let d = '', q = seed
  for (let i = 0; i <= w; i += 3) { q = (q * 48271) % 2147483647; const h = Math.max(0.6, amp * (0.25 + 0.75 * (q / 2147483647)) * (0.55 + 0.45 * Math.sin((i / w) * Math.PI * 3 + seed))); d += `M${x + i} ${y - h}V${y + h}` }
  return d
}
const Clip = ({ x, y, w, c, dim, n = 7 }: { x: number; y: number; w: number; c: string; dim?: boolean; n?: number }): JSX.Element => (
  <g opacity={dim ? 0.3 : 1}><rect x={x} y={y} width={w} height={20} rx={3.5} fill={c} fillOpacity={0.24} stroke={c} strokeOpacity={0.8} /><path d={wave(x + 4, y + 10.5, w - 8, 6.5, n)} stroke={c} strokeWidth={1.6} strokeLinecap="round" /></g>
)
const Hand = ({ x, y }: { x: number; y: number }): JSX.Element => <path d={`M${x} ${y}l0 13 3.4-3 2.2 5 2.4-1.1-2.2-4.9 4.6-.3z`} fill="var(--text-primary)" stroke="#000" strokeOpacity={0.5} strokeWidth={0.8} />
const label = { fontSize: 8.5, fill: 'var(--text-secondary)' }

const BASICS: { title: string; text: React.ReactNode; art: JSX.Element }[] = [
  { title: 'Put the takes over the beat', text: <>Double-click a take and it lands where it was recorded. Or drag it to a track, or place every take at once.</>, art: <>
    <Clip x={70} y={12} w={160} c={VIOLET} n={3} />
    <rect x={8} y={44} width={48} height={22} rx={5} fill="var(--fill-strong)" /><path d={wave(14, 55, 36, 5, 21)} stroke="var(--text-secondary)" strokeWidth={1.6} strokeLinecap="round" />
    <path d="M60 55h40" stroke="var(--text-muted)" strokeDasharray="3 3" /><Clip x={104} y={45} w={74} c={BLUE} n={21} /><Hand x={138} y={54} />
  </> },
  { title: 'Cut and shape', text: <>Drag an edge to trim and a top corner to fade. <b>S</b> splits at the playhead. Double-click a clip for pitch, speed and the rest.</>, art: <>
    <Clip x={20} y={30} w={86} c={GREEN} n={5} /><Clip x={118} y={30} w={104} c={GREEN} n={9} />
    <path d="M118 50 Q124 34 146 30 L118 30z" fill="#000" fillOpacity={0.45} /><circle cx={146} cy={30} r={3.2} fill="var(--text-primary)" />
    <path d="M112 14v50" stroke="var(--text-primary)" strokeWidth={1.2} /><path d="M108 12h8l-4 6z" fill="var(--text-primary)" />
  </> },
  { title: 'Keep the best of each take', text: <>Stack takes of the same part in a folder, press <b>K</b> and swipe over the words you like. Only those play.</>, art: <>
    <Clip x={16} y={6} w={208} c={BLUE} dim n={5} /><Clip x={16} y={30} w={208} c={AMBER} dim n={8} /><Clip x={16} y={54} w={208} c={GREEN} dim n={13} />
    <Clip x={16} y={6} w={74} c={BLUE} n={5} /><Clip x={90} y={54} w={58} c={GREEN} n={13} /><Clip x={148} y={30} w={76} c={AMBER} n={8} /><Hand x={204} y={40} />
  </> },
  { title: 'Make it sound right', text: <><b>FX</b> on a track opens its effects, <b>X</b> the mixer. <b>Auto mix</b> does a whole mix for you, or matches the original’s.</>, art: <>
    {[[30, 0.62, VIOLET], [62, 0.8, BLUE], [94, 0.5, GREEN], [126, 0.42, AMBER]].map(([x, v, c]) => <g key={x as number}><rect x={x as number} y={10} width={5} height={60} rx={2.5} fill="var(--fill-strong)" /><rect x={x as number} y={70 - 60 * (v as number)} width={5} height={60 * (v as number)} rx={2.5} fill={c as string} /><rect x={(x as number) - 6} y={66 - 60 * (v as number)} width={17} height={7} rx={2} fill="var(--text-primary)" /></g>)}
    <path d="M156 52C168 52 170 26 182 26S196 46 206 42s10-22 20-22" fill="none" stroke="var(--text-primary)" strokeWidth={1.8} /><circle cx={182} cy={26} r={3} fill={BLUE} /><circle cx={206} cy={42} r={3} fill={BLUE} />
  </> },
  { title: 'Check it against the original', text: <>If the session has a finished version, <b>R</b> switches between it and yours without losing your place.</>, art: <>
    <path d={wave(16, 24, 208, 10, 31)} stroke="var(--text-muted)" strokeWidth={1.8} strokeLinecap="round" /><path d={wave(16, 57, 208, 10, 44)} stroke={BLUE} strokeWidth={1.8} strokeLinecap="round" />
    <path d="M120 6v68" stroke="var(--text-primary)" strokeWidth={1.2} /><text x={20} y={10} {...label}>Original</text><text x={20} y={78} {...label}>Yours</text>
  </> },
  { title: 'Take it with you', text: <>Everything is saved as you go. <b>Ctrl+E</b> exports the song or each track by itself, and <b>H</b> has every step you made.</>, art: <>
    {['WAV', 'MP3', 'Stems'].map((n, i) => <g key={n}><rect x={22 + i * 70} y={18} width={56} height={44} rx={8} fill="var(--fill)" stroke="var(--border)" /><path d={wave(32 + i * 70, 34, 36, 6, 9 + i * 7)} stroke={[VIOLET, BLUE, GREEN][i]} strokeWidth={1.6} strokeLinecap="round" /><text x={50 + i * 70} y={54} textAnchor="middle" {...label}>{n}</text></g>)}
  </> },
]

const Keys = ({ keys }: { keys: string[][] }): JSX.Element => (
  <span className="flex items-center gap-1.5 shrink-0">
    {keys.map((combo, i) => (
      <span key={i} className="flex items-center gap-0.5">
        {combo.map((x) => <kbd key={x} className="min-w-[22px] h-[21px] px-1.5 inline-flex items-center justify-center rounded-md bg-[var(--fill)] border border-[var(--border)] text-text-primary text-[11px] font-sans">{x}</kbd>)}
      </span>
    ))}
  </span>
)

export function GuideDialog({ first, onClose }: { first: 'basics' | 'keys'; onClose: () => void }): JSX.Element {
  const [tab, setTab] = useState(first), [query, setQuery] = useState('')
  const shown = useMemo(() => {
    const words = fold(query).split(' ').filter(Boolean)
    return KEYS.map((g) => ({ ...g, rows: g.rows.filter((r) => { const s = fold(`${g.title} ${r.does} ${r.also ?? ''} ${r.keys.flat().join(' ')}`); return words.every((w) => s.includes(w)) }) })).filter((g) => g.rows.length)
  }, [query])
  return (
    <StudioDialog icon={CircleHelp} title="How Studio works" width="md:max-w-[880px]" height="h-[640px]" onClose={onClose}>
      <div className="shrink-0 flex items-center gap-3 px-5 pt-4">
        <GlassSegmented value={tab} onChange={(v) => { setTab(v); setQuery('') }} options={[{ value: 'basics', label: 'The basics' }, { value: 'keys', label: 'Keys and mouse' }]} />
        {tab === 'keys' && (
          <label className="ml-auto flex items-center gap-2 h-8 w-[240px] px-3 rounded-full bg-[var(--fill)] animate-fade-in">
            <Search size={13} className="text-text-muted shrink-0" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a key" aria-label="Find a key" spellCheck={false} className="flex-1 min-w-0 bg-transparent text-text-primary text-xs placeholder:text-text-muted outline-none" />
          </label>
        )}
      </div>
      {tab === 'basics' ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-5 grid md:grid-cols-3 gap-x-5 gap-y-6 content-start">
          {BASICS.map((b) => (
            <section key={b.title}>
              <svg viewBox="0 0 240 80" className="w-full rounded-xl bg-black/[0.05] dark:bg-black/25 mb-3" aria-hidden>{b.art}</svg>
              <h3 className="text-[13px] font-semibold text-text-primary">{b.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary [&_b]:font-medium [&_b]:text-text-primary">{b.text}</p>
            </section>
          ))}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4"><div className={query.trim() ? '' : 'md:columns-2 gap-x-8'}>
          {shown.map((g) => (
            <section key={g.title} className="mb-5">
              <h3 className="pb-1.5 break-after-avoid text-[11px] font-medium text-text-muted">{g.title}</h3>
              {g.rows.map((r) => (
                <div key={r.does} className="flex items-center gap-3 min-h-[30px] py-1 break-inside-avoid border-b border-[var(--border)] last:border-b-0">
                  <span className="flex-1 min-w-0 text-text-secondary text-[13px] leading-snug">{r.does}{r.also && <span className="text-text-muted"> {r.also}</span>}</span>
                  <Keys keys={r.keys} />
                </div>
              ))}
            </section>
          ))}
          {!shown.length && <p className="py-10 text-center text-text-muted text-sm [column-span:all]">Nothing matches “{query.trim()}”.</p>}
        </div></div>
      )}
    </StudioDialog>
  )
}
