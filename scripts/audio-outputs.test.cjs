const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const file = path.join(__dirname, '../src/renderer/src/lib/audioOutputs.ts')
const context = { module: { exports: {} } }
context.exports = context.module.exports
vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, context)
const { namedOutputs, outputChoices, outputInUse } = context.module.exports
const plain = (v) => JSON.parse(JSON.stringify(v))

const out = (deviceId, label) => ({ kind: 'audiooutput', deviceId, label })
const DEVICES = [
  { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' },
  out('default', 'Default - Headphones (Kraken) (1532:0527)'),
  out('communications', 'Communications - Speakers'),
  out('aaa', 'Headphones (Kraken) (1532:0527)'),
  out('bbbbbbbbb', ''),
]

test('lists the outputs by name, without the default\'s stand-in', () => {
  assert.deepEqual(plain(namedOutputs(DEVICES)), [
    { id: 'communications', label: 'Communications - Speakers' }, { id: 'aaa', label: 'Headphones (Kraken)' }, { id: 'bbbbbbbbb', label: 'Output bbbbbb' },
  ])
})

test('a page that may not name devices has nothing to offer', () => {
  assert.deepEqual(plain(namedOutputs([out('', '')])), [])
})

test('the choices start with the default and keep a pick that is unplugged', () => {
  const outputs = namedOutputs(DEVICES)
  assert.deepEqual(plain(outputChoices(outputs, '')).map((o) => o.value), ['', 'aaa', 'bbbbbbbbb'])
  assert.deepEqual(plain(outputChoices(outputs, 'default')).map((o) => o.value), ['', 'aaa', 'bbbbbbbbb'])
  assert.deepEqual(plain(outputChoices(outputs, 'communications')).map((o) => o.value), ['', 'communications', 'aaa', 'bbbbbbbbb'])
  assert.deepEqual(plain(outputChoices(outputs, 'gone')).at(-1), { value: 'gone', label: 'Not connected' })
  assert.equal(outputInUse('default'), '')
})
