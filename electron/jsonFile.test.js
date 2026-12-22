const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { createJsonFile } = require('./jsonFile')

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unreleased-json-file-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'local-playlists.json')
  const errors = []
  const open = () => createJsonFile(file, { empty: () => [], isValid: Array.isArray, onError: (e, aside) => errors.push({ e, aside }) })
  return { dir, file, errors, open }
}

test('a missing file is empty and can be saved', (t) => {
  const { dir, file, errors, open } = setup(t)
  const json = open()
  assert.deepEqual(json.read(), [])
  assert.equal(json.save([{ id: 'lp-1' }]), true)
  assert.deepEqual(open().read(), [{ id: 'lp-1' }])
  // No temporary file left behind.
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)])
  assert.equal(errors.length, 0)
})

test('a damaged file is kept next to the new one', (t) => {
  const { dir, file, errors, open } = setup(t)
  const broken = '[{"id":"lp-1","name":"Mine","trackIds":["a"'
  fs.writeFileSync(file, broken)
  const json = open()
  assert.deepEqual(json.read(), [])
  assert.equal(json.save([{ id: 'lp-2' }]), true)
  assert.deepEqual(open().read(), [{ id: 'lp-2' }])
  const kept = fs.readdirSync(dir).filter((name) => /^local-playlists\.unreadable-.*\.json$/.test(name))
  assert.equal(kept.length, 1)
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), broken)
  assert.equal(path.basename(errors[0].aside), kept[0])
})

test('readable JSON of the wrong kind is kept too', (t) => {
  const { dir, file, open } = setup(t)
  fs.writeFileSync(file, '{"not":"a list"}')
  assert.deepEqual(open().read(), [])
  assert.equal(fs.readdirSync(dir).filter((name) => name.includes('.unreadable-')).length, 1)
})

test('a file that could not be opened is not saved over', (t) => {
  const { file, errors, open } = setup(t)
  const saved = '[{"id":"lp-1"}]'
  fs.writeFileSync(file, saved)
  const json = open()
  const locked = t.mock.method(fs, 'readFileSync', () => { throw Object.assign(new Error('locked'), { code: 'EBUSY' }) })
  assert.throws(() => json.read(), /locked/)
  assert.deepEqual(json.readOrEmpty(), [])
  assert.equal(json.save([]), false)
  locked.mock.restore()
  assert.equal(fs.readFileSync(file, 'utf8'), saved)
  assert.ok(errors.length >= 3)
  // Once a read works, saving does too.
  assert.deepEqual(json.read(), [{ id: 'lp-1' }])
  assert.equal(json.save([{ id: 'lp-1' }, { id: 'lp-2' }]), true)
})

test('a save that fails partway leaves the previous version', (t) => {
  const { dir, file, open } = setup(t)
  const json = open()
  json.save([{ id: 'lp-1' }])
  const full = t.mock.method(fs, 'writeFileSync', () => { throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }) })
  assert.equal(json.save([{ id: 'lp-2' }]), false)
  full.mock.restore()
  assert.deepEqual(open().read(), [{ id: 'lp-1' }])
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)])
})

test('a file another program holds open is still updated', (t) => {
  const { dir, file, open } = setup(t)
  const json = open()
  json.save([{ id: 'lp-1' }])
  const held = t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('in use'), { code: 'EPERM' }) })
  assert.equal(json.save([{ id: 'lp-2' }]), true)
  held.mock.restore()
  assert.deepEqual(open().read(), [{ id: 'lp-2' }])
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)])
})
