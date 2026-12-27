// The picks behind "Start a mix" and Autoplay (lib/songMix.ts), where the queue
// keeps them (lib/autoQueued.ts), and which song a title means.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const LIB = path.join(__dirname, '../src/renderer/src/lib')
const compile = (source) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
function load(file, globals = {}) {
  const exports = {}
  vm.runInNewContext(compile(fs.readFileSync(path.join(LIB, file), 'utf8')), { exports, Math, Date, ...globals })
  return exports
}
const { pickMix, mixTitle, tempoGap, keyFit } = load('songMix.ts')

const { planMixes, dayRandom } = load('mixPlans.ts', { require: () => load('songMix.ts') })

const song = (id, more = {}) => ({
  id, title: `song ${id}`, era: 'WOD', category: 'unreleased', producers: [], tempo: null, key: null, day: null, surfaced: null, rating: null, ratings: 0, ...more,
})
const steady = () => 0.5

test('a title without its version, features and tags', () => {
  assert.equal(mixTitle('Bandit (v1)'), 'bandit')
  assert.equal(mixTitle('Lucid Dreams (Remix) [feat. Lil Uzi Vert] {v2}'), 'lucid dreams')
  assert.equal(mixTitle('Hide feat. Seezyn'), 'hide')
  assert.equal(mixTitle('(Intro)'), 'intro')
  assert.equal(mixTitle('Café del Mar'), 'cafe del mar')
})

test('tempo counts double and half time as the same pulse', () => {
  assert.equal(tempoGap(150, 75), 0)
  assert.equal(tempoGap(75, 150), 0)
  assert.ok(tempoGap(150, 153) < 0.03)
  assert.ok(tempoGap(150, 110) > 0.2)
  assert.equal(tempoGap(null, 150), null)
})

test('keys that sit well together', () => {
  assert.equal(keyFit('A minor', 'A minor'), 1)
  assert.equal(keyFit('A minor', 'C major'), 0.8)
  assert.equal(keyFit('A minor', 'E minor'), 0.7)
  assert.equal(keyFit('Ab minor', 'G# minor'), 1)
  assert.equal(keyFit('A minor', 'Bb minor'), 0)
  assert.equal(keyFit('A minor', null), 0)
})

test('one version of each song, and never the song itself', () => {
  const seed = song(1, { title: 'bandit' })
  const pool = [seed, song(2, { title: 'bandit' }), song(3, { title: 'hide' }), song(4, { title: 'hide' }), song(5)]
  const mix = pickMix([seed], pool, 10, { random: steady })
  assert.deepEqual([...mix.map((s) => s.title)].sort(), ['hide', 'song 5'])
})

test('songs that share more come first, ones heard lately last', () => {
  const seed = song(1, { producers: ['nickmira'], tempo: 160, key: 'A minor', day: 17500 })
  const near = song(2, { producers: ['nickmira'], tempo: 160, key: 'A minor', day: 17501 })
  const far = song(3, { era: 'ND', tempo: 100, key: 'Bb minor', day: 15000 })
  assert.deepEqual([...pickMix([seed], [far, near], 2, { random: steady }).map((s) => s.id)], [2, 3])
  assert.deepEqual([...pickMix([seed], [far, near], 2, { random: steady, recent: new Set([2]) }).map((s) => s.id)], [3, 2])
  assert.deepEqual([...pickMix([seed], [far, near], 2, { random: steady, skip: new Set([2]) }).map((s) => s.id)], [3])
  // What other listeners played after it outweighs a different sound.
  assert.equal(pickMix([seed], [far, song(4, { era: 'ND' })], 1, { random: steady, alsoPlayed: [4] })[0].id, 4)
})

test('nothing to go by gives nothing', () => {
  assert.equal(pickMix([], [song(1)], 5).length, 0)
  assert.equal(pickMix([song(1)], [], 5).length, 0)
})

// ── Home's mixes ──
const DAY = 86_400_000
const now = Date.UTC(2026, 11, 26, 12)
const played = (id, daysAgo, times = 1) => Array.from({ length: times }, (_, i) => ({ song: id, at: now - daysAgo * DAY - i * 60_000 }))
const pool = Array.from({ length: 120 }, (_, i) => song(i + 1, {
  era: i < 60 ? 'WOD' : 'ND', producers: i % 3 === 0 ? ['nickmira'] : ['other' + i],
  rating: i >= 90 ? 4.8 : 3, ratings: 10, surfaced: i >= 100 ? now / DAY - (i - 99) : null,
}))
const plan = (facts, day = 'a') => planMixes(pool, { plays: [], liked: new Set(), now, ...facts }, day, 25)
const kinds = (plans) => [...plans.map((p) => p.kind)]

test("with nothing played yet there are still songs to find", () => {
  assert.deepEqual(kinds(plan({})), ['new', 'surfaced'])
})

test('plays and likes each bring a mix of their own', () => {
  const plans = plan({
    plays: [...played(1, 1, 3), ...played(4, 2, 1), ...Array.from({ length: 12 }, (_, i) => played(61 + i, 50, 2)).flat()],
    liked: new Set([1, 2, 3]),
  })
  assert.deepEqual(kinds(plans), ['song', 'likes', 'era', 'producer', 'again', 'new', 'surfaced'])
  const by = Object.fromEntries(plans.map((p) => [p.kind, p]))
  assert.equal(by.song.about, '1')
  assert.equal(by.song.songs[0].id, 1, 'starts with the song it is about')
  assert.equal(by.era.about, 'ND')
  assert.ok(by.era.songs.every((s) => s.era === 'ND'))
  assert.equal(by.producer.about, 'nickmira')
  assert.ok(by.producer.songs.every((s) => s.producers.includes('nickmira')))
  assert.ok(by.again.songs.every((s) => s.id >= 61 && s.id <= 72))
  assert.ok(by.new.songs.every((s) => s.rating >= 4.4))
  for (const p of plans) {
    assert.ok(p.songs.length <= 25)
    assert.equal(new Set(p.songs.map((s) => s.id)).size, p.songs.length, p.kind + ' repeats a song')
  }
})

test('songs already played are not new, in any version', () => {
  const twin = [...pool, song(999, { title: 'song 95', rating: 5, ratings: 20 })]
  const plans = planMixes(twin, { plays: played(95, 1), liked: new Set(), now }, 'a', 40)
  const ids = plans.find((p) => p.kind === 'new').songs.map((s) => s.id)
  assert.ok(!ids.includes(95) && !ids.includes(999))
})

test('the same all day, and others on another day', () => {
  const ids = (plans) => JSON.stringify(plans.map((p) => p.songs.map((s) => s.id)))
  assert.equal(ids(plan({}, 'monday')), ids(plan({}, 'monday')))
  assert.notEqual(ids(plan({}, 'monday')), ids(plan({}, 'tuesday')))
  const next = dayRandom('x')
  for (let i = 0; i < 100; i++) { const n = next(); assert.ok(n >= 0 && n < 1) }
})

const t = (id) => ({ id })
const ids = (list) => [...list.map((x) => x.id)]

test('a song queued by hand goes ahead of the ones Autoplay added', () => {
  const { markAutoQueued, withOwnSongs, endOfOwnSongs, isAutoQueued } = load('autoQueued.ts')
  const queue = ['a', 'b', 'x', 'y'].map(t)
  markAutoQueued([t('x'), t('y')])
  assert.equal(endOfOwnSongs(queue, 1), 2)
  const next = withOwnSongs({ queue, queueIndex: 0, queueOriginal: queue }, [t('c')])
  assert.deepEqual(ids(next.queue), ['a', 'b', 'c', 'x', 'y'])
  assert.deepEqual(ids(next.queueOriginal), ['a', 'b', 'c', 'x', 'y'])
  // One that Autoplay had picked moves up, in both lists, and counts as theirs.
  const moved = withOwnSongs({ ...next, queueIndex: 0 }, [t('y')])
  assert.deepEqual(ids(moved.queue), ['a', 'b', 'c', 'y', 'x'])
  assert.deepEqual(ids(moved.queueOriginal), ['a', 'b', 'c', 'y', 'x'])
  assert.equal(isAutoQueued(t('y')), false)
})

test('with no Autoplay songs, queueing adds to the end', () => {
  const { withOwnSongs } = load('autoQueued.ts')
  const queue = ['a', 'b'].map(t)
  const next = withOwnSongs({ queue, queueIndex: 1, queueOriginal: null }, [t('c'), t('d')])
  assert.deepEqual(ids(next.queue), ['a', 'b', 'c', 'd'])
  assert.equal(next.queueOriginal, null)
})

test('one that already played keeps its place when it is queued again', () => {
  const { markAutoQueued, withOwnSongs } = load('autoQueued.ts')
  markAutoQueued([t('x'), t('y')])
  const next = withOwnSongs({ queue: ['x', 'a', 'y'].map(t), queueIndex: 1, queueOriginal: null }, [t('x')])
  assert.deepEqual(ids(next.queue), ['x', 'a', 'x', 'y'])
})

test('a title finds the song called that before one that only lists it', async () => {
  const source = fs.readFileSync(path.join(LIB, 'juicewrldApi.ts'), 'utf8')
  const ast = ts.createSourceFile('api.ts', source, ts.ScriptTarget.Latest, true)
  const wanted = ['resolveTitleToSong', 'normalizeSongTitle', 'normalizeSongTitleLoose', 'stripFileTitleCruft', 'cleanTitleForSearch']
  const body = ast.statements.filter((n) => ts.isFunctionDeclaration(n) && wanted.includes(n.name?.text)).map((n) => n.getText(ast)).join('\n')
  const exports = {}
  const results = [
    { id: 1, name: 'lucid dreams (forget me)', category: 'released', track_titles: ['lucid dreams (forget me)', 'Lucid Dreams'] },
    { id: 2, name: 'Lucid Dreams', category: 'released', track_titles: ['Lucid Dreams'] },
  ]
  vm.runInNewContext(compile(body), { exports, apiFetch: async () => ({ results }) })
  assert.equal((await exports.resolveTitleToSong('lucid dreams')).id, 2)
  assert.equal((await exports.resolveTitleToSong('03 - Lucid Dreams.mp3')).id, 2)
  assert.equal((await exports.resolveTitleToSong('Lucid Dreams (forget me)')).id, 1)
})
