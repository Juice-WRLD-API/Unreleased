import type { CSSProperties, InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'min' | 'max' | 'value'> & {
  min: number
  max: number
  value: number
  /** Where the filled part starts, for one that goes both ways (balance, speed). Defaults to `min`. */
  from?: number
}

// The app's slider for a setting: the handle always shows and the track is
// filled up to it. A bare <input type="range"> draws only a faint line until
// it's pointed at (index.css), which suits a seek bar and nothing else.
export default function Slider({ min, max, value, from = min, className = '', style, ...rest }: Props): JSX.Element {
  const at = (v: number): number => (max > min ? Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100)) : 0)
  const a = at(from), b = at(value)
  return (
    <input
      {...rest}
      type="range" min={min} max={max} value={value}
      className={`slider ${className}`}
      style={{ ...style, '--lo': `${Math.min(a, b)}%`, '--hi': `${Math.max(a, b)}%` } as CSSProperties}
    />
  )
}
