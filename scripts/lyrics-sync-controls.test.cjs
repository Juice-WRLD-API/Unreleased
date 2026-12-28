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
    lit: { line: -1, word: -1, bg: -1, bgWord: -1 }, follow: false, centred: [],
    setFollow: on => { state.follow = on }, centre: line => state.centred.push(line),
    keyOwners: ['tool'], me: { current: 'tool' }, keyHandler: {},
    isTyping: () => false, flashOn: () => {}, useRef: current => ({ current }), showAppToast: () => {},
    history: { current: { undo: [], redo: [], group: null, at: 0 } }, expectedLrc: { current: '' },
    shifted: 0, setShifted: n => { state.shifted = n }, setEditing: () => {}, HISTORY_MAX: 300, GROUP_MS: 1200,
    kept: { current: { lrc: '', keys: new Set() } }, fillOn: true, clip: null, setClip: l => { state.clip = l },
    selectingText: () => false, toasts: [], editText: true, early: 0,
    saved: {}, ls: { get: k => (k in state.saved ? JSON.parse(state.saved[k]) : null), set: (k, v) => { state.saved[k] = JSON.stringify(v) } },
  }
  state.clock = {
    ready: true, playing: true, rate: 1, now: () => state.time,
    seek: t => state.seeks.push(t), setPlaying: on => state.toggles.push(on),
  }
  // As in React, a key press sees the lines it started with to its end.
  let changed = null
  state.onChange = lines => { changed = lines }
  state.setRawSel = next => { state.sel = typeof next === 'function' ? next(state.sel) : next }
  state.setLastStamped = next => { state.lastStamped = next }
  state.setStampFinished = next => { state.stampFinished = next }
  const context = vm.createContext(state)
  vm.runInContext(compile([
    block('const MARKS_KEY =', '/** The most a tap'),
    block('const setSel =', '  const [lit,'),
    block('const hear =', '  const pick ='),
    block('const change =', '  const stamp ='),
    block('const stamp =', '  // A nudge'),
    block('const copyLine =', '  const toggleFill ='),
    block('function untimedAfter', '/** A line\'s number'),
  ].join('\n')), context)
  state.showAppToast = text => state.toasts.push(text)
  const render = () => vm.runInContext(compile([
    'var rawSel = sel; var lrcNow = serializeSyncedLyrics(lines)',
    block('const cursor =', '  const order =').replaceAll('const ', 'var '),
    block('keyHandler.current =', '  useEffect(() => {\n    const id = me.current'),
  ].join('\n')), context)
  const key = (key, extra = {}) => {
    render()
    state.keyHandler.current({ key, preventDefault() {}, stopImmediatePropagation() {}, ...extra })
    if (changed) state.lines = changed
    changed = null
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

test('Shift+R replays the whole line of the last stamp, and tapping carries on', () => {
  const { state, key } = controls('words', 'One two three\nFour')
  for (const t of [1, 2, 3]) { state.time = t; key(' ') }
  key('R', { shiftKey: true })
  assert.equal(state.seeks.at(-1), 1)
  // Caps Lock types a capital too, but only Shift means the line.
  key('R')
  assert.equal(state.seeks.at(-1), 3)
  assert.deepEqual({ ...state.sel }, { line: 1, word: 0 })
})

test('Shift+R with nothing picked replays the line being sung', () => {
  const { state, key } = controls('words', 'One two')
  key('R', { shiftKey: true })
  assert.equal(state.seeks.length, 0)
  state.time = 2
  key(' ')
  key('Escape')
  state.lit = { line: 0, word: 0, bg: -1, bgWord: -1 }
  key('R', { shiftKey: true })
  assert.equal(state.seeks.at(-1), 2)
})

test('C picks what is being sung without seeking', () => {
  const { state, key, pick } = controls('words', 'One two three\n(yeah yeah)')
  pick({ line: 1, word: 0 })
  key('c')
  assert.deepEqual({ ...state.sel }, { line: 1, word: 0 })
  state.lit = { line: 0, word: 2, bg: 1, bgWord: 1 }
  key('c')
  assert.deepEqual({ ...state.sel }, { line: 0, word: 2 })
  assert.equal(state.follow, true)
  assert.deepEqual(state.centred, [0])
  state.syncPass = 'adlibs'
  key('c')
  assert.deepEqual({ ...state.sel }, { line: 1, word: 1 })
  assert.equal(state.seeks.length, 0)
  // Copying still works.
  state.sel = null
  key('c', { ctrlKey: true })
  assert.equal(state.sel, null)
  const inLines = controls('lines', 'One two three')
  inLines.state.lit = { line: 0, word: -1, bg: -1, bgWord: -1 }
  inLines.key('c')
  assert.deepEqual({ ...inLines.state.sel }, { line: 0, word: null })
})

test('Tap early sets stamps before the tap, by less when slowed down and not while paused', () => {
  const { state, key } = controls('lines', ['One', 'Two', 'Three', 'Four'].join('\n'))
  state.early = 100
  state.time = 60
  key(' ')
  assert.equal(state.serializeSyncedLyrics([state.lines[0]]), '[0:59.90] One')
  state.clock.rate = 0.5
  state.time = 70
  key(' ')
  assert.ok(Math.abs(state.lines[1].start - 69.95) < 0.001)
  state.clock.playing = false
  state.time = 80
  key(' ')
  assert.equal(state.lines[2].start, 80)
  // Never before the song starts.
  state.clock.playing = true
  state.sel = { line: 0, word: null }
  state.time = 0.01
  key('Enter')
  assert.equal(state.lines[0].start, 0)
})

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

test('tapping the start of a repeated chorus fills it and carries on after it', () => {
  const { state, key } = controls('words', ['All girls', 'are the same', 'Verse', 'All girls', 'are the same', 'Outro'].join('\n'))
  for (const t of [10, 10.5, 12, 12.4, 12.9, 20, 30]) { state.time = t; key(' ') }
  assert.deepEqual([...state.lines[4].words.map(w => w.start)], [32, 32.4, 32.9])
  assert.deepEqual({ ...state.sel }, { line: 5, word: 0 })
  assert.equal(state.toasts.length, 1)
  // The marks outlive the LRC the dialog keeps.
  assert.equal(state.kept.current.keys.has('4.1'), true)
  // Opened again on the same lyrics, the tool still knows which times were made here.
  const lrc = state.serializeSyncedLyrics(state.lines)
  const again = state.loadMarks(state.parseSyncedLyrics(lrc), lrc)
  assert.deepEqual([...again.keys], [...state.copiedKeys(state.lines)])
  assert.equal(again.keys.has('h0.0'), true)
  // On any others those marks mean nothing.
  assert.equal(state.loadMarks(state.parseSyncedLyrics('[0:01.00] Other'), '[0:01.00] Other').keys.size, 0)
  key('z', { ctrlKey: true })
  assert.equal(state.lines[3].words, null)
  assert.equal(state.lines[4].words, null)
})

test('Ctrl+C copies a line\'s spacing and Ctrl+V gives it to the next lines', () => {
  const { state, key, pick } = controls('words', ['Woah woah', 'Woah woah', 'Woah woah', 'End'].join('\n'))
  for (const t of [1, 1.6]) { state.time = t; key(' ') }
  pick({ line: 0, word: 1 })
  key('c', { ctrlKey: true })
  assert.equal(state.clip.text, 'Woah woah')
  key('Escape')
  for (const t of [5, 9]) { state.time = t; key('v', { ctrlKey: true }) }
  assert.deepEqual([...state.lines[1].words.map(w => w.start)], [5, 5.6])
  assert.deepEqual([...state.lines[2].words.map(w => w.start)], [9, 9.6])
  assert.deepEqual({ ...state.sel }, { line: 3, word: 0 })
  // Text picked out on the page is copied the normal way.
  state.selectingText = () => true
  state.clip = null
  pick({ line: 1, word: 0 })
  key('c', { ctrlKey: true })
  assert.equal(state.clip, null)
})

test('a chorus with rough times later is timed along, and tapping goes past it', () => {
  const { state, key, pick } = controls('words', '')
  // Two lines in the part, or it wouldn't be sure enough of it.
  state.lines = state.parseSyncedLyrics([
    '[00:10.00]<00:10.00>All <00:10.50>girls', '[00:12.00]<00:12.00>the <00:12.50>same', '[00:20.00]<00:20.00>Verse',
    '[00:30.00]<00:30.00>All <00:30.60>girls', '[00:32.00]<00:32.00>the <00:32.50>same', '[00:40.00]<00:40.00>After'].join('\n'))
  pick({ line: 0, word: 0 })
  for (const t of [10.1, 10.8, 12.1, 12.9, 20.1]) { state.time = t; key(' ') }
  const at = i => state.wordsOf(state.lines[i]).map(w => w.start)
  assert.ok(Math.abs(at(3)[1] - at(3)[0] - 0.7) < 0.011 && Math.abs(at(4)[1] - at(4)[0] - 0.8) < 0.011)
  assert.equal(state.toasts.filter(t => /sung again/.test(t)).length, 1)
  // On to the line after the second chorus.
  assert.deepEqual({ ...state.sel }, { line: 5, word: 0 })
  // Picked and stamped, the second chorus moves there whole.
  pick({ line: 3, word: 0 })
  state.time = 30.4
  key(' ')
  assert.ok(Math.abs(at(4)[0] - 32.4) < 0.011)
  assert.deepEqual({ ...state.sel }, { line: 5, word: 0 })
  // Off, nothing follows.
  const off = controls('words', '')
  off.state.fillOn = false
  off.state.lines = off.state.parseSyncedLyrics('[00:10.00]<00:10.00>All <00:10.50>girls\n[00:12.00]<00:12.00>the <00:12.50>same\n[00:30.00]<00:30.00>All <00:30.60>girls\n[00:32.00]<00:32.00>the <00:32.50>same')
  off.pick({ line: 0, word: 1 })
  off.state.time = 10.9
  off.key(' ')
  assert.equal(off.state.wordsOf(off.state.lines[2])[1].start, 30.6)
})

test('on the adlibs pass repeats are filled in, and tapping goes past them', () => {
  const text = ['One two (yeah)', '(uh huh)', 'Verse (ooh)', 'One two (yeah)', '(uh huh)', 'Outro (bye)'].join('\n')
  const start = () => {
    const c = controls('words', text)
    c.state.syncPass = 'lead'
    for (const t of [10, 10.5, 20, 30, 40]) { c.state.time = t; c.key(' ') }
    c.state.syncPass = 'adlibs'
    c.state.stampFinished = false
    c.pick({ line: 0, word: 2 })
    return c
  }
  const { state, key } = start()
  const at = i => state.wordsOf(state.lines[i]).map(w => w.start)
  for (const t of [10.8, 11, 11.3, 20.5]) { state.time = t; key(' ') }
  assert.deepEqual([...at(3)], [30, 30.5, 30.8])
  assert.deepEqual([...at(4)], [31, 31.3])
  assert.deepEqual({ ...state.sel }, { line: 5, word: 1 })
  assert.equal(state.toasts.filter(t => /same adlib/.test(t)).length, 1)
  // One stamp is one step to undo, with what it filled in.
  key('z', { ctrlKey: true })
  key('z', { ctrlKey: true })
  assert.deepEqual([...at(4)], [31, null])
  // Off, every adlib is tapped by hand.
  const off = start()
  off.state.fillOn = false
  for (const t of [10.8, 11, 11.3, 20.5]) { off.state.time = t; off.key(' ') }
  assert.deepEqual({ ...off.state.sel }, { line: 3, word: 2 })
  assert.equal(off.state.wordsOf(off.state.lines[3])[2].start, null)
})

test('adlibs written above their lyric move under it in the repeats too', () => {
  const { state, key, pick } = controls('words', ['Before', '(uh huh)', 'One two', 'Verse', 'Before', '(uh huh)', 'One two'].join('\n'))
  state.fillOn = false
  state.syncPass = 'lead'
  for (const t of [8, 10, 10.5, 20, 28, 30, 30.5]) { state.time = t; key(' ') }
  state.fillOn = true
  state.syncPass = 'adlibs'
  state.stampFinished = false
  pick({ line: 1, word: 0 })
  for (const t of [10.6, 10.9]) { state.time = t; key(' ') }
  assert.deepEqual([...state.lines.map(l => l.text)], ['Before', 'One two', '(uh huh)', 'Verse', 'Before', 'One two', '(uh huh)'])
  assert.deepEqual([...state.wordsOf(state.lines[6]).map(w => w.start)], [30.6, 30.9])
  assert.equal(state.stampFinished, true)
})
