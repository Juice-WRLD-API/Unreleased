const http = require('http')
const crypto = require('crypto')

const CALLBACK_HOST = '127.0.0.1'
const CALLBACK_PORT = 47614
const CALLBACK_PATH = '/auth/token'
const WAIT_MS = 10 * 60 * 1000

// The website answers with a one-time code, never a token: a URL stays in the
// browser's history. The code only works together with `verifier`, which never
// leaves the app; the website gets its hash, `challenge`, to tie the code to.
function createVerifier() {
  const verifier = crypto.randomBytes(32).toString('base64url')
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }
}

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f0f12;color:#e8e8ec;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:340px;padding:24px;text-align:center}h1{font-size:18px;margin:0 0 8px}p{margin:0;color:#a0a0aa}</style>
</head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`
}

function createWebsiteLogin({ openExternal, onDone = (_result) => {}, port = CALLBACK_PORT, waitMs = WAIT_MS }) {
  /** @type {{ server: any, nonce: string, verifier: string, resolve: ((r: any) => void) | null, timer: any, result: any } | null} */
  let pending = null

  function finish(result) {
    if (!pending) return
    const p = pending
    pending = null
    clearTimeout(p.timer)
    p.server.close()
    if (typeof p.server.closeAllConnections === 'function') setImmediate(() => p.server.closeAllConnections())
    if (p.resolve) p.resolve(result)
    else p.result = result
    if (result?.code || result?.cancelled) onDone(result)
  }

  function handle(p, req, res) {
    const send = (status, title, body) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' })
      res.end(page(title, body))
    }
    let url
    try { url = new URL(req.url || '/', `http://${CALLBACK_HOST}:${port}`) } catch { return send(400, 'Bad request', '') }
    if (req.method !== 'GET' || url.pathname !== CALLBACK_PATH) return send(404, 'Not found', '')
    const nonce = url.searchParams.get('nonce')
    if (pending !== p || !p.nonce || nonce !== p.nonce) {
      return send(400, 'This sign-in link has expired', 'Start again from Unreleased.')
    }
    if (url.searchParams.get('error') || url.searchParams.get('cancelled')) {
      send(200, 'Sign-in cancelled', 'You can close this tab and go back to Unreleased.')
      return finish({ cancelled: true })
    }
    const code = url.searchParams.get('code')
    if (!code) return send(400, 'Something went wrong', 'No sign-in code arrived. Start again from Unreleased.')
    send(200, 'Go back to Unreleased', 'The app is finishing your sign-in. You can close this tab.')
    finish({ code, verifier: p.verifier })
  }

  function start() {
    cancel()
    return new Promise((resolve) => {
      const { verifier, challenge } = createVerifier()
      /** @type {{ server: any, nonce: string, verifier: string, resolve: ((r: any) => void) | null, timer: any, result: any }} */
      const p = { server: null, nonce: crypto.randomBytes(16).toString('hex'), verifier, resolve: null, timer: null, result: undefined }
      const server = http.createServer((req, res) => handle(p, req, res))
      p.server = server
      server.once('error', () => resolve(null))
      server.listen(port, CALLBACK_HOST, () => {
        pending = p
        p.timer = setTimeout(() => finish({ expired: true }), waitMs)
        resolve({ port, nonce: p.nonce, challenge })
      })
    })
  }

  async function wait(targetUrl) {
    const p = pending
    if (!p) return null
    let parsed
    try { parsed = new URL(String(targetUrl || '')) } catch { finish(null); return null }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') { finish(null); return null }
    const result = new Promise((resolve) => {
      if (p.result !== undefined) resolve(p.result)
      else p.resolve = resolve
    })
    try {
      await openExternal(parsed.toString())
    } catch {
      finish({ failed: true })
    }
    return result
  }

  function cancel() {
    finish(null)
  }

  return { start, wait, cancel, port }
}

module.exports = { createWebsiteLogin, createVerifier, CALLBACK_PORT, CALLBACK_PATH }
