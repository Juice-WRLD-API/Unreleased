const test = require('node:test')
const assert = require('node:assert')
const { existsSync, readFileSync, statSync } = require('node:fs')
const { dirname, join, relative, resolve } = require('node:path')

// What loads before the first page shows is everything main.tsx reaches through
// plain imports. One import of a small helper from a big module puts all of it
// there, so the big ones that belong behind an import() are named here.
const SRC = join(__dirname, '../src/renderer/src')
const LATER = ['lib/sessionMaker.ts', 'lib/studio/dsp/effects.ts', 'components/SessionMakerView.tsx', 'components/Markdown.tsx', 'components/WrldView.tsx', 'components/AdminPage.tsx']

const file = (from, spec) => {
  const base = resolve(dirname(from), spec)
  return ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => base + end).find((p) => existsSync(p) && statSync(p).isFile())
}

function loadedAtStart() {
  const start = join(SRC, 'main.tsx')
  const from = new Map([[start, null]])
  for (const at of from.keys()) {
    if (!/\.tsx?$/.test(at)) continue
    const code = readFileSync(at, 'utf8')
    for (const m of code.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"](\.[^'"]+)['"]|^\s*import\s+['"](\.[^'"]+)['"]/gm)) {
      const next = file(at, m[1] ?? m[2])
      if (next && !from.has(next)) from.set(next, at)
    }
  }
  return from
}

test('the big modules stay out of the startup bundle', () => {
  const from = loadedAtStart()
  assert.ok(from.size > 200, 'the import graph was read')
  for (const name of LATER) {
    let at = join(SRC, name)
    assert.ok(existsSync(at), `${name} moved: update this list`)
    if (!from.has(at)) continue
    const chain = []
    for (; at; at = from.get(at)) chain.push(relative(SRC, at))
    assert.fail(`${name} loads at startup: ${chain.reverse().join(' > ')}`)
  }
})

test("the download manager knows a Studio session's row", () => {
  const prefix = (path, name) => new RegExp(`${name} = '([^']+)'`).exec(readFileSync(join(SRC, path), 'utf8'))?.[1]
  assert.equal(prefix('components/DownloadManager.tsx', 'SESSION_ROW'), prefix('lib/sessionMaker.ts', 'MGR_PREFIX'))
})
