// The Synced lyrics dialog (src/renderer/src/components/LyricsGenModal.tsx)
// keeps the song its Sync draft was timed to, so opening it again brings back
// both, whatever is playing by then. Runs the real component on a small
// stand-in for React's hooks.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const test = require('node:test')

const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText
const run = (code, deps, globals = {}) => {
  const mod = { exports: {} }
  vm.runInNewContext(code, { module: mod, exports: mod.exports, URLSearchParams, URL, AbortController, console, window: globalThis, require: deps, ...globals })
  return mod.exports
}
/** A module of which only the names asked for matter: each is a component or a do-nothing function. */
const blank = (known = {}) => new Proxy(known, { get: (o, k) => (k in o ? o[k] : k === '__esModule' ? true : () => undefined) })

const LIB = 'src/renderer/src/lib/'
const background = run(compile(`${LIB}lyricBackground.ts`), () => ({}))
const synced = run(compile(`${LIB}syncedLyrics.ts`), p => (p === './lyricBackground' ? background : {}))
const trackIdToSongId = id => (/^jw-\d+$/.test(id) ? Number(id.slice(3)) : null)
const genApi = run(compile(`${LIB}lyricsGenApi.ts`), p => blank({
  './apiServers': { routeUrl: r => `https://example.test${r}` },
  './userApi': { trackIdToSongId },
  './juicewrldApi': { buildStreamUrl: p => `https://example.test/files/download/?path=${encodeURIComponent(p)}` },
  './donorFilesApi': { DONOR_ALLOWED_EXTENSIONS: ['mp3'], extensionOf: n => n.split('.').pop().toLowerCase() },
  './donorPlayback': { isDonorStreamUrl: () => false },
}[p]))
const dialogCode = compile('src/renderer/src/components/LyricsGenModal.tsx')

const song = (id, title) => ({
  id: `jw-${id}`, title, artist: 'Juice WRLD', path: `Compilation/${title}.mp3`, imageUrl: 'data:image/png;base64,AAAA',
  streamUrl: `https://example.test/files/download/?path=${encodeURIComponent(`Compilation/${title}.mp3`)}`,
})
const MORNING = song(1, 'Morning Again')
const CHROME = song(2, 'Chrome')

/** Opens the dialog; `saved` is the device's storage, shared between openings. */
function open(saved, target, currentTrack) {
  const slots = []
  let at = 0
  let dirty = true
  let effects = []
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
  const slot = make => { const i = at++; if (!(i in slots)) slots[i] = make(); return slots[i] }
  const useMemo = (make, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.value = make(); s.deps = deps } return s.value }
  const react = {
    __esModule: true,
    useState: init => {
      const s = slot(() => ({ value: typeof init === 'function' ? init() : init }))
      s.set ??= next => { const v = typeof next === 'function' ? next(s.value) : next; if (!Object.is(v, s.value)) { s.value = v; dirty = true } }
      return [s.value, s.set]
    },
    useRef: v => slot(() => ({ current: v })),
    useMemo,
    useCallback: (f, deps) => useMemo(() => f, deps),
    useEffect: (f, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.deps = deps; effects.push(f) } },
  }
  const el = (type, props) => ({ type, props })
  const store = { lyricsGenModal: target, currentTrack, currentTrackFull: null, account: null, channels: [], activeChannel: '', closeLyricsGen() {}, setShowUserAuth() {} }
  const deps = {
    react, 'react/jsx-runtime': { jsx: el, jsxs: el, Fragment: 'fragment' },
    '../store/useStore': { useStore: pick => pick(store) },
    '../lib/lyricsGenApi': genApi,
    '../lib/syncedLyrics': synced,
    '../lib/userApi': blank({ trackIdToSongId, isChannelEditor: () => false }),
    '../lib/donorPlayback': { isDonorStreamUrl: () => false },
    '../lib/persist': { ls: { get: k => (k in saved ? JSON.parse(saved[k]) : null), set: (k, v) => { saved[k] = JSON.stringify(v) }, remove: k => { delete saved[k] } } },
    './LyricsSyncTab': { __esModule: true, default: function LyricsSyncTab() {} },
    './SyncedLyricsTool': { useSyncMode: () => ['words', () => {}], useAudioClock: src => ({ clock: { src }, element: null }) },
    '../hooks/useSlidingIndicator': blank({ useSlidingIndicator: () => ({ containerRef: {}, indicatorRef: {} }) }),
  }
  const host = run(dialogCode, p => deps[p] ?? blank()).default()
  let tree
  const settle = () => {
    for (let n = 0; dirty; n++) {
      assert.ok(n < 25, 'the dialog keeps re-rendering')
      dirty = false
      at = 0
      effects = []
      // The dialog frame takes its contents as a function.
      tree = host.type(host.props).props.children({})
      effects.forEach(f => f())
    }
  }
  const find = (node, hit) => {
    if (Array.isArray(node)) { for (const x of node) { const r = find(x, hit); if (r) return r } return null }
    if (!node || typeof node !== 'object') return null
    return hit(node) ? node : find(node.props?.children, hit)
  }
  settle()
  const sync = () => find(tree, n => n.type?.name === 'LyricsSyncTab').props
  const text = node => (Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props?.children) : typeof node === 'string' ? node : '')
  return {
    /** What the box at the top of Sync says. */
    box: () => text(sync().audioField),
    src: () => sync().clock.src,
    lines: () => sync().lines.filter(l => !l.hidden).map(l => l.text),
    edit: lrc => { sync().onLines(lrc); settle() },
    press: label => {
      const b = find(sync().audioField, n => n.type === 'button' && (text(n).trim() === label || n.props.title === label))
      assert.ok(b, `no button "${label}"`)
      b.props.onClick()
      settle()
    },
  }
}

const LRC = "[0:13.23] <0:13.23>Let's <0:13.60>go"
const timed = () => {
  const saved = {}
  open(saved, { track: MORNING, songId: 1, tab: 'sync' }, CHROME).edit(LRC)
  return saved
}

test('opened again, the dialog has the song the lyrics were timed to, not the one playing', () => {
  const saved = timed()
  assert.equal(JSON.parse(saved['syncedLyrics:draftSong']).title, 'Morning Again')
  // An embedded cover is not worth the space.
  assert.ok(!saved['syncedLyrics:draftSong'].includes('data:'))
  const again = open(saved, {}, CHROME)
  assert.deepEqual([...again.lines()], ["Let's go"])
  assert.match(again.box(), /Morning Again/)
  assert.ok(!again.box().includes('Drop a song here'))
  assert.match(again.src(), /Morning%20Again\.mp3/)
  // Taken off, it is still the one on offer.
  again.press('Remove')
  assert.match(again.box(), /Use Morning Again/)
  assert.ok(!again.box().includes('Chrome'))
})

test('another song only takes the lyrics over once they are changed on it', () => {
  const saved = timed()
  const other = open(saved, { track: CHROME, songId: 2, tab: 'sync' }, CHROME)
  assert.match(other.box(), /Chrome/)
  assert.match(open(saved, {}, CHROME).box(), /Morning Again/)
  other.edit(LRC.replace('13.60', '13.70'))
  assert.match(open(saved, {}, MORNING).box(), /Chrome/)
})

test('starting over lets go of the song, and a draft without one offers what is playing', () => {
  const saved = timed()
  open(saved, {}, CHROME).edit('')
  assert.deepEqual(Object.keys(saved).filter(k => k.startsWith('syncedLyrics:draft')), [])
  assert.match(open(saved, {}, CHROME).box(), /Use Chrome/)
  // As left by a version that didn't keep the song: the first one loaded is taken.
  const old = { 'syncedLyrics:draft': JSON.stringify(LRC) }
  assert.match(open(old, {}, CHROME).box(), /Use Chrome/)
  open(old, { track: MORNING, songId: 1, tab: 'sync' }, CHROME)
  assert.match(open(old, {}, CHROME).box(), /Morning Again/)
})
