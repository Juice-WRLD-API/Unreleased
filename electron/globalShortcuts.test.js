const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { GLOBAL_SHORTCUT_IDS, isAccelerator } = require('./globalShortcuts')

test('modifiers go with named keys as well as with characters', () => {
  for (const a of ['Ctrl+Right', 'Ctrl+Alt+Up', 'Alt+Space', 'Ctrl+Shift+F9', 'CommandOrControl+PageUp', 'Alt+num1', 'Ctrl+M', 'Ctrl+\\', 'Shift++', 'F13', 'MediaPlayPause', 'x']) {
    assert.ok(isAccelerator(a), a)
  }
  for (const a of ['', 'Ctrl', 'Ctrl+', '+M', 'Ctrl+F25', 'Ctrl+Nope', '/', 'Ctrl+M\nx', null, 5]) assert.ok(!isAccelerator(a), String(a))
})

// A hotkey missing from the list is refused without a word in the app.
test('every hotkey the app offers is one main accepts', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'src', 'lib', 'hotkeys.ts'), 'utf8')
  const ids = [...source.matchAll(/\{\s*id: '([a-z0-9-]+)'/g)].map((m) => m[1])
  assert.ok(ids.length > 30, `found ${ids.length}`)
  assert.deepEqual(ids.filter((id) => !GLOBAL_SHORTCUT_IDS.has(id)), [])
})
