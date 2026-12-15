import { useEffect, useState } from 'react'
import { creditPieces, getPersonNames, peekPersonNames, type PersonNames } from '../lib/discoveryApi'
import { openPerson } from '../lib/peopleNav'

// A credit string ("Nick Mira, DT & Taz Taylor") with each name that has a
// person page as a link to it. Names are matched the way the backend's people
// index matches them (lib/discoveryApi personKey), from one cached name list,
// so a song page costs no extra request per song. Names with no page stay text.

export function usePersonNames(): PersonNames | null {
  const [names, setNames] = useState<PersonNames | null>(peekPersonNames)
  useEffect(() => {
    let live = true
    getPersonNames().then((n) => { if (live) setNames(n) }, () => {})
    return () => { live = false }
  }, [])
  return names
}

export default function CreditNames({ value, className = '', onOpen }: {
  value: string
  className?: string
  /** Runs before the person page opens (close a dialog, say). */
  onOpen?: () => void
}): JSX.Element {
  const names = usePersonNames()
  return (
    <span className={className}>
      {creditPieces(value, names).map((p, i) => (p.slug ? (
        <button
          key={i}
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpen?.(); openPerson(p.slug as string) }}
          title={`${names?.people[p.slug] ?? p.text.trim()}: songs and credits`}
          className="text-inherit hover:text-[var(--accent)] hover:underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          {p.text}
        </button>
      ) : <span key={i}>{p.text}</span>))}
    </span>
  )
}
