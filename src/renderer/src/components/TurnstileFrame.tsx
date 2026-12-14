import { useEffect, useRef } from 'react'
import { signupChallengeUrl } from '../lib/userApi'

interface Props {
  // null when the check expired or failed: the form waits for a new token.
  onToken: (token: string | null) => void
}

// The Cloudflare check runs on a page of the API's own origin (backend
// accounts/turnstile.py), framed here because the app itself is served from
// file:// or another origin. The page posts its token back to this window.
export default function TurnstileFrame({ onToken }: Props): JSX.Element {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const onTokenRef = useRef(onToken)
  onTokenRef.current = onToken
  const src = signupChallengeUrl()

  useEffect(() => {
    const origin = new URL(src, window.location.href).origin
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== origin || event.source !== frameRef.current?.contentWindow) return
      const data = event.data as { type?: string; token?: unknown } | null
      if (!data || data.type !== 'turnstile') return
      onTokenRef.current(typeof data.token === 'string' && data.token ? data.token : null)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [src])

  return (
    <iframe
      ref={frameRef}
      src={src}
      title="Security check"
      className="block w-full h-[72px] border-0 rounded-lg"
      sandbox="allow-scripts allow-same-origin"
    />
  )
}
