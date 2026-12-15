const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const test = require('node:test')

const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const load = (file, require) => {
  const mod = { exports: {} }
  vm.runInNewContext(compile(fs.readFileSync(file, 'utf8')), { module: mod, exports: mod.exports, require })
  return mod.exports
}
const background = load('src/renderer/src/lib/lyricBackground.ts')
const model = { exports: load('src/renderer/src/lib/syncedLyrics.ts', p => (p === './lyricBackground' ? background : require(p))) }
const source = fs.readFileSync('src/renderer/src/components/SyncedLyricsTool.tsx', 'utf8').replaceAll('\r\n', '\n')
const block = (start, end) => {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from)
  assert.ok(from >= 0 && to > from, `Missing control block: ${start}`)
  return source.slice(from, to)
}

function controls(mode, text) {
  const state = {
    ...model.exports, mode, lines: model.exports.linesFromPlain(text),
    sel: null, lastStamped: null, stampFinished: false, readOnly: false, syncPass: undefined,
    time: 1.38, seeks: [], toggles: [],
    keyOwners: ['tool'], me: { current: 'tool' }, keyHandler: {},
    isTyping: () => false, flashOn: () => {}, useRef: current => ({ current }), showAppToast: () => {},
    history: { current: { undo: [], redo: [], group: null, at: 0 } }, expectedLrc: { current: '' },
    shifted: 0, setShifted: n => { state.shifted = n }, setEditing: () => {}, HISTORY_MAX: 300, GROUP_MS: 1200,
  }
  state.clock = {
    ready: true, playing: true, now: () => state.time,
    seek: t => state.seeks.push(t), setPlaying: on => state.toggles.push(on),
  }
  state.onChange = lines => { state.lines = lines }
  state.setRawSel = next => { state.sel = typeof next === 'function' ? next(state.sel) : next }
  state.setLastStamped = next => { state.lastStamped = next }
  state.setStampFinished = next => { state.stampFinished = next }
  const context = vm.createContext(state)
  vm.runInContext(compile([
    block('const setSel =', '  const [lit,'),
    block('const hear =', '  const pick ='),
    block('const change =', '  const stamp ='),
    block('const stamp =', '  // A nudge'),
  ].join('\n')), context)
  const render = () => vm.runInContext(compile([
    'var rawSel = sel; var lrcNow = serializeSyncedLyrics(lines)',
    block('const cursor =', '  const order =').replaceAll('const ', 'var '),
    block('keyHandler.current =', '  useEffect(() => {\n    const id = me.current'),
  ].join('\n')), context)
  const key = (key, extra = {}) => {
    render()
    state.keyHandler.current({ key, preventDefault() {}, stopImmediatePropagation() {}, ...extra })
  }
  return { state, key, pick: target => { state.nextPick = target; vm.runInContext('setSel(nextPick)', context) } }
}

for (const mode of ['lines', 'words']) {
  test(`${mode}: final stamp stops, R replays it, and a manual pick overrides replay`, () => {
    const { state, key, pick } = controls(mode, 'First\nSecond')
    key(' ')
    key('r')
    assert.equal(state.seeks.at(-1), 1.38)
    state.time = 3
    key(' ')
    const saved = state.serializeSyncedLyrics(state.lines)
    state.time = 5
    key(' ')
    assert.equal(state.serializeSyncedLyrics(state.lines), saved)
    key('r')
    assert.equal(state.seeks.at(-1), 3)
    pick({ line: 0, word: mode === 'words' ? 0 : null })
    key('r')
    assert.equal(state.seeks.at(-1), 1.38)
    key(' ')
    assert.equal(state.lines[0].start, 5)
  })
}

test('held Space does not stamp or repeatedly toggle playback', () => {
  const { state, key } = controls('lines', 'First\nSecond')
  key(' ', { repeat: true })
  assert.equal(state.lines[0].start, null)
  key(' ', { ctrlKey: true })
  key(' ', { ctrlKey: true, repeat: true })
  assert.equal(state.toggles.length, 1)
  state.readOnly = true
  key(' ')
  key(' ', { repeat: true })
  assert.equal(state.toggles.length, 2)
})

test('Ctrl+Z undoes a stamp and picks it again; Ctrl+Y and Ctrl+Shift+Z redo', () => {
  const { state, key } = controls('lines', ['First', 'Second'].join('\n'))
  key(' ')
  state.time = 3
  key(' ')
  assert.equal(state.lines[1].start, 3)
  key('z', { ctrlKey: true })
  assert.equal(state.lines[1].start, null)
  assert.equal(state.lines[0].start, 1.38)
  assert.deepEqual({ ...state.sel }, { line: 1, word: null })
  key('z', { ctrlKey: true })
  assert.equal(state.lines[0].start, null)
  key('z', { ctrlKey: true })
  assert.equal(state.lines[0].start, null)
  key('y', { ctrlKey: true })
  assert.equal(state.lines[0].start, 1.38)
  key('Z', { ctrlKey: true, shiftKey: true })
  assert.equal(state.lines[1].start, 3)
  // A new change after an undo drops what could be redone.
  key('z', { ctrlKey: true })
  state.time = 4
  key(' ')
  key('y', { ctrlKey: true })
  assert.equal(state.lines[1].start, 4)
})
