// lib/sessionEditOverrides.ts: the files people link to session songs.
// Run: node --test scripts/session-links.test.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/sessionEditOverrides.ts'), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

let now = 1000
/** A device of its own; `kept` is what its storage starts with. */
function device(kept) {
  const store = new Map(kept ? [['sessionEditOverrides', JSON.stringify(kept)]] : [])
  const listeners = []
  const open = () => {
    const mod = { exports: {} }
    const ls = {
      get: (k) => (store.has(k) ? JSON.parse(store.get(k)) : null),
      set: (k, v) => { store.set(k, JSON.stringify(v)) },
    }
    vm.runInNewContext(compiled, {
      module: mod, exports: mod.exports, Date: { now: () => ++now },
      window: { addEventListener: (_, fn) => listeners.push(fn) },
      require: (id) => { assert.equal(id, './persist'); return { ls } },
    })
    return mod.exports
  }
  return { ...open(), open, tell: () => listeners.forEach((fn) => fn({ key: 'unreleased:sessionEditOverrides' })) }
}
const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))
const file = (p, channel) => ({ path: p, duration: '3:00', ...(channel === undefined ? {} : { channel }) })

test('a link stays when another comp is switched on', () => {
  const d = device()
  d.setSessionEditOverride(7, '', file('Session Edits/a.mp3', ''))
  assert.deepEqual(plain(d.peekSessionEditOverride(7, 'legacy')), { path: 'Session Edits/a.mp3', duration: '3:00', channel: '' })
})

test("the comp's own link goes before another comp's", () => {
  const d = device()
  d.setSessionEditOverride(7, 'legacy', file('old.mp3', 'legacy'))
  d.setSessionEditOverride(7, '', file('new.mp3', ''))
  assert.equal(d.peekSessionEditOverride(7, 'legacy').path, 'old.mp3')
  assert.equal(d.peekSessionEditOverride(7, 'redemptionz').path, 'new.mp3')
})

test('links from before there were dates still play, from the comp they were filed under', () => {
  const d = device({ legacy: { 7: { path: 'a.mp3', duration: null } } })
  assert.equal(d.peekSessionEditOverride(7, '').channel, 'legacy')
})

test('a link made on the computer reaches the phone, and taking it off does too', () => {
  const pc = device()
  const phone = device()
  pc.setSessionEditOverride(7, '', file('a.mp3', ''))
  phone.mergeSessionLinkRows(plain(pc.sessionLinkRows()))
  assert.equal(phone.peekSessionEditOverride(7, '').path, 'a.mp3')
  phone.setSessionEditOverride(7, '', null)
  pc.mergeSessionLinkRows(plain(phone.sessionLinkRows()))
  assert.equal(pc.peekSessionEditOverride(7, ''), undefined)
  // An older copy of the account's settings doesn't bring it back.
  pc.mergeSessionLinkRows([['', 7, 'a.mp3', '', null, 5]])
  assert.equal(pc.peekSessionEditOverride(7, ''), undefined)
})

test('what was taken in goes back up the same, so two devices settle', () => {
  const pc = device({ '': { 1: { path: 'x.mp3', duration: null } } })
  pc.setSessionEditOverride(7, 'legacy', file('a.mp3', 'legacy'))
  const phone = device()
  phone.mergeSessionLinkRows(plain(pc.sessionLinkRows()))
  assert.deepEqual(plain(phone.sessionLinkRows()), plain(pc.sessionLinkRows()))
})

test("two tabs don't save over each other's links", () => {
  const a = device()
  const b = a.open()
  a.setSessionEditOverride(1, '', file('one.mp3', ''))
  b.setSessionEditOverride(2, '', file('two.mp3', ''))
  a.tell()
  assert.equal(a.peekSessionEditOverride(2, '').path, 'two.mp3')
  assert.equal(a.open().peekSessionEditOverride(1, '').path, 'one.mp3')
})

test('the list sent up is cut to size, newest kept, and nonsense is ignored', () => {
  const d = device()
  for (let i = 1; i <= 400; i++) d.setSessionEditOverride(i, '', file(`Session Edits/1. JUICED UP THE EP (Sessions)/Song ${i}.mp3`, ''))
  const rows = d.sessionLinkRows()
  assert.ok(JSON.stringify(rows).length <= 15100)
  assert.equal(rows[0][1], 400)
  d.mergeSessionLinkRows([null, 5, ['', 'x', 1], {}])
  d.mergeSessionLinkRows('no')
  assert.equal(d.peekSessionEditOverride(1, '').path.endsWith('Song 1.mp3'), true)
})
