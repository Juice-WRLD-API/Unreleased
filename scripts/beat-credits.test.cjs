// lib/beatCredits.ts against real `instrumentals` / `file_names` values from
// /songs/?all=true (2026-12-02). Run: node --test scripts/beat-credits.test.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/src/lib/beatCredits.ts'), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const mod = { exports: {} }
vm.runInNewContext(compiled, { module: mod, exports: mod.exports, require })
const {
  parseBeatCredits, parseFileNames, bpmInText, songTempo, parseNumberRange, keyMode, beatDisplayName, beatKey,
} = mod.exports

// The module runs in its own realm; compare by value.
const plain = (v) => JSON.parse(JSON.stringify(v))

test('labelled lines, one per label', () => {
  const c = parseBeatCredits('Instrumental: NM - Sans 160BPM\nLoop: Run Right Past You - Acoustic Bridge\nBeat Pack: Nick Mira - March 18')
  assert.deepEqual(plain(c), {
    instrumental: ['NM - Sans 160BPM'], midi: [], loop: ['Run Right Past You - Acoustic Bridge'],
    loopStems: [], loopKit: [], beatPack: ['Nick Mira - March 18'],
  })
})

test('the plan example, every label', () => {
  const c = parseBeatCredits('Instrumental: NM - Cite 150BPM\nMIDI: Fleet\nLoop Stems: Nick Mira - Skies\nLoop Kit: Nick Mira - Bolt\nBeat Pack: juice december: late december')
  assert.deepEqual(plain(c.instrumental), ['NM - Cite 150BPM'])
  assert.deepEqual(plain(c.midi), ['Fleet'])
  assert.deepEqual(plain(c.loopStems), ['Nick Mira - Skies'])
  assert.deepEqual(plain(c.loop), ['Nick Mira - Skies'])
  assert.deepEqual(plain(c.loopKit), ['Nick Mira - Bolt'])
  // A colon inside a value that isn't a label stays in the value.
  assert.deepEqual(plain(c.beatPack), ['juice december: late december'])
})

test('labels run together on one line', () => {
  const c = parseBeatCredits('Instrumental: NM x DT - Heavy 161BPM Loop: NM - Pale 140BPM MIDI: nm - tales Loop Kit: Nick Mira - Phantom')
  assert.deepEqual(plain(c.instrumental), ['NM x DT - Heavy 161BPM'])
  assert.deepEqual(plain(c.loop), ['NM - Pale 140BPM'])
  assert.deepEqual(plain(c.midi), ['nm - tales'])
  assert.deepEqual(plain(c.loopKit), ['Nick Mira - Phantom'])
})

test('a label glued onto the previous word', () => {
  const c = parseBeatCredits('Instrumental: Wasted intrumental prod by CbmixLoop: rgdtfyrgdtfyjgkrse (Piano V2)Instrumental Stems: rgdtfyrgdtfyjgkrse')
  assert.deepEqual(plain(c.instrumental), ['Wasted intrumental prod by Cbmix', 'rgdtfyrgdtfyjgkrse'])
  assert.deepEqual(plain(c.loop), ['rgdtfyrgdtfyjgkrse (Piano V2)'])
})

test('numbered labels and several lines per label', () => {
  const c = parseBeatCredits('Instrumental (1): Plug Up \nInstrumental (2): "Plug Up" - (2017) Playboi Carti / Lil Uzi Vert / Pierre Bourne Type Beat')
  assert.deepEqual(plain(c.instrumental), ['Plug Up', '"Plug Up" - (2017) Playboi Carti / Lil Uzi Vert / Pierre Bourne Type Beat'])
  const d = parseBeatCredits('Loop (1): a\nLoop (2): b\nLoop (3): a')
  assert.deepEqual(plain(d.loop), ['a', 'b'])
})

test('no label means the beat name; N/A and empty mean nothing', () => {
  assert.deepEqual(plain(parseBeatCredits('Take A Daytrip - Sonic Fries [inst demo 2]').instrumental), ['Take A Daytrip - Sonic Fries [inst demo 2]'])
  assert.deepEqual(plain(parseBeatCredits('N/A')), { instrumental: [], midi: [], loop: [], loopStems: [], loopKit: [], beatPack: [] })
  assert.deepEqual(plain(parseBeatCredits('')).instrumental, [])
  assert.deepEqual(plain(parseBeatCredits(null)).instrumental, [])
  assert.deepEqual(plain(parseBeatCredits('Open Verse File: rich - SLIDE with open verse').instrumental), ['rich - SLIDE with open verse'])
  assert.deepEqual(plain(parseBeatCredits('MIDI: NM_Avatar').midi), ['NM_Avatar'])
})

test('instrumental_names merges in, without repeats', () => {
  const c = parseBeatCredits('Instrumental: CHRJ WhyKIKI 150\nInstrumental Stems: CHRJ WhyKIKI', 'chrj whykiki')
  assert.deepEqual(plain(c.instrumental), ['CHRJ WhyKIKI 150', 'CHRJ WhyKIKI'])
})

test('file names: labels, numbers, bare names, unknown labels', () => {
  assert.deepEqual(plain(parseFileNames('File Name: shrrom30 v1.5 slasher less delay\nSession Title: shrrom30 v1.5 slasher.ptx\nFolder Title: shrrom30')), [
    { label: 'File Name', qualifier: '', value: 'shrrom30 v1.5 slasher less delay' },
    { label: 'Session Title', qualifier: '', value: 'shrrom30 v1.5 slasher.ptx' },
    { label: 'Folder Title', qualifier: '', value: 'shrrom30' },
  ])
  assert.deepEqual(plain(parseFileNames('File Name (1): NO SMOKE\nFile Name (2): NO SMOKE new mix')).map((e) => [e.qualifier, e.value]), [['1', 'NO SMOKE'], ['2', 'NO SMOKE new mix']])
  assert.deepEqual(plain(parseFileNames('Session TItle: NM cite juerce.ptx'))[0].label, 'Session Title')
  assert.deepEqual(plain(parseFileNames('Lightyears (Open Verse) 8.4.18')), [{ label: '', qualifier: '', value: 'Lightyears (Open Verse) 8.4.18' }])
  assert.deepEqual(plain(parseFileNames('Juice Wrld - Lean: remix v2'))[0], { label: '', qualifier: '', value: 'Juice Wrld - Lean: remix v2' })
  assert.deepEqual(plain(parseFileNames('File Name (Explicit): x')[0]), { label: 'File Name', qualifier: 'Explicit', value: 'x' })
  assert.deepEqual(plain(parseFileNames('N/A')), [])
})

test('tempo from a beat name, and the song field first', () => {
  assert.equal(bpmInText('NM - Cite 150BPM'), 150)
  assert.equal(bpmInText('TRAP FLUTE BPM137'), 137)
  assert.equal(bpmInText('Tag Only - Briss 97 BPM'), 97)
  assert.equal(bpmInText('margate 176'), null)
  assert.equal(bpmInText('9000 BPM'), null)
  const c = parseBeatCredits('Instrumental: NM - Tusk 154BPM\nBeat Pack: NM Juice 4.12')
  assert.equal(songTempo(null, c), 154)
  assert.equal(songTempo('140', c), 140)
  assert.equal(songTempo(128.5, c), 128.5)
  assert.equal(songTempo('', parseBeatCredits('popcorn daytrip')), null)
})

test('number ranges', () => {
  assert.deepEqual(plain(parseNumberRange('140-160')), { min: 140, max: 160 })
  assert.deepEqual(plain(parseNumberRange('160-140')), { min: 140, max: 160 })
  const gt = parseNumberRange('>150')
  assert.ok(gt.min > 150 && gt.max === Infinity)
  const ge = parseNumberRange('>=150')
  assert.equal(ge.min, 150)
  assert.ok(parseNumberRange('<100').max < 100)
  assert.equal(parseNumberRange('150+').min, 150)
  const one = parseNumberRange('150')
  assert.ok(one.min <= 150 && one.max >= 150 && one.max < 151)
  assert.equal(parseNumberRange('fast'), null)
})

test('key mode', () => {
  assert.equal(keyMode('A minor'), 'minor')
  assert.equal(keyMode('C#m'), 'minor')
  assert.equal(keyMode('F# Major'), 'major')
  assert.equal(keyMode('Eb'), 'major')
  assert.equal(keyMode(''), null)
  assert.equal(keyMode('lucid'), null)
})

test('beat names group without the tempo', () => {
  assert.equal(beatDisplayName('NM - Cite 150BPM'), 'NM - Cite')
  assert.equal(beatDisplayName('TRAP FLUTE BPM137'), 'TRAP FLUTE')
  assert.equal(beatKey('NM - Cite 150BPM'), beatKey('nm-cite'))
  assert.equal(beatKey("Don't Stop 140 bpm"), 'dont stop')
})
