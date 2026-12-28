// Repeats in the sync tool's model (src/renderer/src/lib/syncedLyrics.ts):
// a section that repeats an earlier one is filled in from its first stamp, and
// one line's word spacing can be pasted on another.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const test = require('node:test')

const load = (file, deps = {}) => {
  const mod = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: p => deps[p] ?? {} })
  return mod.exports
}
const sync = load('src/renderer/src/lib/syncedLyrics.ts', { './lyricBackground': load('src/renderer/src/lib/lyricBackground.ts') })
const starts = l => JSON.parse(JSON.stringify(sync.wordsOf(l).map(w => w.start)))
const parse = (...l) => sync.parseSyncedLyrics(l.join('\n'))

const CHORUS = ['[0:10.00] <0:10.00>All <0:10.50>girls', '[0:12.00] <0:12.00>are <0:12.40>the <0:12.90>same<0:13.50>']
const VERSE = '[0:20.00] <0:20.00>Verse'

test('stamping the first word of a repeated section fills the rest with the same spacing', () => {
  const lines = parse(...CHORUS, VERSE, 'all girls,', 'Are the same', 'Something else')
  const r = sync.stampAndFill(lines, { line: 3, word: 0 }, 30.2, 'words')
  assert.equal(r.filled, 2)
  assert.deepEqual(starts(r.lines[3]), [30.2, 30.7])
  assert.deepEqual(starts(r.lines[4]), [32.2, 32.6, 33.1])
  assert.equal(r.lines[4].start, 32.2)
  assert.equal(r.lines[4].end, 33.7)
  assert.equal(r.lines[4].text, 'Are the same')
  assert.deepEqual(starts(r.lines[5]), [null, null])
  // Nothing happens on any other word, or with filling off.
  assert.equal(sync.stampAndFill(lines, { line: 3, word: 1 }, 30.2, 'words').filled, 0)
  assert.equal(sync.stampAndFill(lines, { line: 3, word: 0 }, 30.2, 'words', false).filled, 0)
})

test('a repeat timed somewhere else altogether is filled in over its old times', () => {
  // A model lost its place: the second chorus sits minutes later, with an adlib the first doesn't have.
  const stray = ['[3:54.00] <3:54.00>All <3:55.00>girls <3:56.00>(yeah)', '[4:12.00] <4:12.00>are <4:12.00>the <4:12.10>same<4:13.00>']
  const lines = parse(...CHORUS, VERSE, ...stray, '[4:12.20] <4:12.20>After')
  const r = sync.stampAndFill(lines, { line: 3, word: 0 }, 30, 'words')
  assert.equal(r.filled, 2)
  assert.equal(r.to, 4)
  assert.deepEqual(starts(r.lines[3]), [30, 30.5, null])
  assert.equal(r.lines[3].start, 30)
  assert.deepEqual(starts(r.lines[4]), [32, 32.4, 32.9])
  assert.deepEqual([r.lines[4].start, r.lines[4].end], [32, 33.5])
  assert.deepEqual(starts(r.lines[5]), [252.2])
  // Off: only the word moves.
  assert.deepEqual(starts(sync.stampAndFill(lines, { line: 3, word: 0 }, 30, 'words', false).lines[4]), [252, 252, 252.1])
  // Moved a little, it is the listener's own timing.
  assert.equal(sync.stampAndFill(lines, { line: 3, word: 0 }, 233, 'words').filled, 0)
  // A line already timed about where the repeat puts it stays as it is.
  const near = sync.stampAndFill(parse(...CHORUS, VERSE, stray[0], '[0:32.50] <0:32.50>are <0:32.80>the <0:33.00>same'), { line: 3, word: 0 }, 30, 'words')
  assert.equal(near.filled, 1)
  assert.deepEqual(starts(near.lines[4]), [32.5, 32.8, 33])
  // Lines mode moves the lines whole.
  const whole = sync.stampAndFill(lines, { line: 3, word: null }, 30, 'lines')
  assert.deepEqual([whole.lines[3].start, whole.lines[4].start], [30, 32])
  assert.deepEqual(starts(whole.lines[4]), [32, 32, 32.1])
})

test('one matching line alone fills its words, and an untimed section has nothing to give', () => {
  const one = sync.stampAndFill(parse(...CHORUS, VERSE, 'All girls', 'Nope'), { line: 3, word: 0 }, 30, 'words')
  assert.equal(one.filled, 1)
  assert.deepEqual(starts(one.lines[3]), [30, 30.5])
  assert.deepEqual(starts(one.lines[4]), [null])
  // In lines mode there is nothing in the line to fill.
  assert.equal(sync.stampAndFill(parse(...CHORUS, VERSE, 'All girls', 'Nope'), { line: 3, word: null }, 30, 'lines').filled, 0)
  assert.equal(sync.stampAndFill(parse('All girls', 'are the same', VERSE, 'All girls', 'are the same'), { line: 3, word: 0 }, 30, 'words').filled, 0)
})

test('filling never replaces a time, and stops where the section already has some', () => {
  const lines = parse(...CHORUS, '[0:14.00] <0:14.00>End', VERSE, 'All girls', '[0:33.00] <0:33.00>are the same', 'End')
  const r = sync.stampAndFill(lines, { line: 4, word: 0 }, 30, 'words')
  assert.equal(r.filled, 1)
  assert.deepEqual(starts(r.lines[5]), [33, null, null])
  assert.deepEqual(starts(r.lines[6]), [null])
  // A line that only has a line time keeps it, and its words follow from there.
  const timed = sync.stampAndFill(parse(...CHORUS, VERSE, 'All girls', '[0:32.30] are the same'), { line: 3, word: 0 }, 30, 'words')
  assert.equal(timed.lines[4].start, 32.3)
  assert.deepEqual(starts(timed.lines[4]), [32.3, 32.7, 33.2])
})

test('adlibs do not affect the match, and are only filled where they are the same', () => {
  const lines = parse(
    '[0:10.00] <0:10.00>All <0:10.50>girls <0:10.80>(yeah)', '[0:11.00] <0:11.00>(ooh)', CHORUS[1], VERSE,
    'All girls (what)', '(ooh)', 'are the same', VERSE.replaceAll('20', '40'),
    'All girls (yeah)', 'are the same')
  const a = sync.stampAndFill(lines, { line: 4, word: 0 }, 30, 'words')
  assert.deepEqual(starts(a.lines[4]), [30, 30.5, null])
  assert.deepEqual(starts(a.lines[5]), [31])
  assert.deepEqual(starts(a.lines[6]), [32, 32.4, 32.9])
  const b = sync.stampAndFill(lines, { line: 8, word: 0 }, 50, 'words')
  assert.deepEqual(starts(b.lines[8]), [50, 50.5, 50.8])
  assert.deepEqual(starts(b.lines[9]), [52, 52.4, 52.9])
})

test('lines mode fills line times', () => {
  const r = sync.stampAndFill(parse('[0:10.00] A', '[0:12.00] B', '[0:20.00] C', 'A', 'B'), { line: 3, word: null }, 30, 'lines')
  assert.equal(r.filled, 2)
  assert.deepEqual([r.lines[3].start, r.lines[4].start], [30, 32])
  assert.equal(r.lines[4].words, null)
})

test('stamping a filled line again moves the rest of the fill with it, and nothing timed by hand', () => {
  const lines = parse(...CHORUS, '[0:14.00] <0:14.00>End <0:14.50>it', VERSE, 'All girls', 'are the same', 'End it', '[0:50.00] <0:50.00>After')
  const filled = sync.stampAndFill(lines, { line: 4, word: 0 }, 30, 'words').lines
  // The tool reads its lines back from the LRC and puts the marks back on.
  const back = sync.withCopied(sync.parseSyncedLyrics(sync.serializeSyncedLyrics(filled)), sync.copiedKeys(filled))
  const r = sync.stampAndFill(back, { line: 5, word: 0 }, 32.2, 'words').lines
  assert.deepEqual(starts(r[4]), [30, 30.5])
  assert.deepEqual(starts(r[5]), [32.2, 32.6, 33.1])
  assert.equal(r[5].start, 32.2)
  assert.equal(r[5].end, 33.7)
  assert.deepEqual(starts(r[6]), [34.2, 34.7])
  assert.deepEqual(starts(r[7]), [50])
  // A word put right by hand stays where it was put.
  const fixed = sync.stampAndFill(back, { line: 6, word: 1 }, 35, 'words').lines
  assert.deepEqual(starts(sync.stampAndFill(fixed, { line: 5, word: 0 }, 32.2, 'words').lines[6]), [34.2, 35])
  // Without the marks, stamping moves only the word.
  assert.deepEqual(starts(sync.stampAndFill(lines, { line: 0, word: 0 }, 10.1, 'words').lines[0]), [10.1, 10.5])
})

test('a repeat of a section timed this session fills over times that were only read in', () => {
  // A model's guesses everywhere; the listener stamps the first chorus word by word.
  const guess = ['[0:10.10] <0:10.10>All <0:10.70>girls', '[0:12.10] <0:12.10>are <0:12.30>the <0:12.60>same<0:13.00>']
  const read = parse(...guess, VERSE, '[0:30.10] <0:30.10>All <0:30.90>girls', '[0:32.30] <0:32.30>are <0:32.50>the <0:32.70>same<0:33.20>', '[0:40.00] <0:40.00>After')
  let lines = read
  ;[[0, 0, 10], [0, 1, 10.5], [1, 0, 12], [1, 1, 12.4], [1, 2, 12.9]].forEach(([line, word, at]) => {
    const r = sync.stampAndFill(lines, { line, word }, at, 'words')
    assert.equal(r.filled, 0)
    // The tool reads its lines back from the LRC and puts the marks back on.
    lines = sync.withCopied(sync.parseSyncedLyrics(sync.serializeSyncedLyrics(r.lines)), sync.copiedKeys(r.lines))
  })
  const r = sync.stampAndFill(lines, { line: 3, word: 0 }, 30.2, 'words')
  assert.equal(r.filled, 2)
  assert.equal(r.to, 4)
  assert.deepEqual(starts(r.lines[3]), [30.2, 30.7])
  assert.deepEqual(starts(r.lines[4]), [32.2, 32.6, 33.1])
  assert.equal(r.lines[4].start, 32.2)
  assert.equal(r.lines[4].end, 33.2)
  assert.deepEqual(starts(r.lines[5]), [40])
  // Times made this session stay, and the fill stops at them.
  const own = sync.stampAndFill(lines, { line: 4, word: 1 }, 32.55, 'words').lines
  assert.deepEqual(starts(sync.stampAndFill(own, { line: 3, word: 0 }, 30.2, 'words').lines[4]), [32.3, 32.55, 32.7])
  // Nothing made this session to copy: read-in times stay.
  assert.equal(sync.stampAndFill(read, { line: 3, word: 0 }, 30.2, 'words').filled, 0)
  // Lines mode moves the read-in line whole.
  let lm = read
  for (const [line, at] of [[0, 10], [1, 12]]) lm = sync.stampAndFill(lm, { line, word: null }, at, 'lines').lines
  const whole = sync.stampAndFill(lm, { line: 3, word: null }, 30.2, 'lines')
  assert.deepEqual([whole.lines[3].start, whole.lines[4].start], [30.2, 32.2])
})

/** Stamps words of a line one by one, reading the lines back from the LRC as the tool does. */
const reread = ls => sync.withCopied(sync.parseSyncedLyrics(sync.serializeSyncedLyrics(ls)), sync.copiedKeys(ls))
const tap = (ls, line, times) => times.reduce((l, at, word) => reread(sync.stampAndFill(l, { line, word }, at, 'words').lines), ls)
const HOOK = at => `[0:${at}.00] <0:${at}.00>I'll <0:${at}.40>fuck <0:${at}.90>her <0:${at + 1}.50>(Morning)`

test('a chorus timed before the lyrics were opened again still fills in its repeats', () => {
  // As a model writes them; the lines timed in the tool are written its way.
  const model = ['[00:10.10]<00:10.10>All <00:10.70>girls', '[00:12.10]<00:12.10>are <00:12.30>the <00:12.60>same<00:13.00>']
  const rest = ['[00:20.00]<00:20.00>Verse', '[00:30.10]<00:30.10>All <00:30.90>girls', '[00:32.30]<00:32.30>are <00:32.50>the <00:32.70>same<00:33.20>']
  const reopen = ls => { const read = sync.parseSyncedLyrics(sync.serializeSyncedLyrics(ls)); return sync.withCopied(read, sync.handTimed(read)) }
  const chorus = tap(tap(parse(...model, ...rest), 0, [10, 10.5]), 1, [12, 12.4, 12.9])
  // The verse was only begun, so it isn't taken for done.
  const begun = reopen(tap(chorus, 2, [20.1]))
  assert.deepEqual([...sync.copiedKeys(begun)].sort(), ['h0', 'h0.0', 'h0.1', 'h1', 'h1.0', 'h1.1', 'h1.2'])
  const r = sync.stampAndFill(begun, { line: 3, word: 0 }, 30.2, 'words')
  assert.equal(r.filled, 2)
  assert.deepEqual(starts(r.lines[3]), [30.2, 30.7])
  assert.deepEqual(starts(r.lines[4]), [32.2, 32.6, 33.1])
  // Lyrics all written one way don't tell which times are whose.
  assert.equal(sync.handTimed(parse(...model, ...rest)).size, 0)
  assert.equal(sync.handTimed(parse(...CHORUS, VERSE)).size, 0)
})

test('words left as they were in a line gone over still count, and a start stamped before fills in later', () => {
  // Moment: a chorus with rough times for every word, where only the wrong ones were stamped again.
  const at = (m, s) => `[${m}:${s.toFixed(2)}] <${m}:${s.toFixed(2)}>`
  const chorus = (m, s) => [
    `${at(m, s)}It's <${m}:${(s + 0.1).toFixed(2)}>not <${m}:${(s + 0.3).toFixed(2)}>in <${m}:${(s + 0.4).toFixed(2)}>plans`,
    `${at(m, s + 1)}But <${m}:${(s + 1.2).toFixed(2)}>me`,
    `${at(m, s + 2)}Rockstar <${m}:${(s + 2.5).toFixed(2)}>boy`]
  const lines = parse(...chorus(0, 20), '[0:30.00] <0:30.00>Verse', ...chorus(1, 10))
  const stamp = (ls, line, word, t) => sync.stampAndFill(ls, { line, word }, t, 'words')
  // The repeat's start comes first, with nothing to fill it in from yet.
  let r = stamp(lines, 4, 0, 70.05)
  assert.equal(r.filled, 0)
  // "not" and "in" were right, and so was the whole second line.
  for (const [l, w, t] of [[0, 0, 20.02], [0, 3, 20.8], [2, 0, 22.1], [2, 1, 22.7]]) r = stamp(r.lines, l, w, t)
  const done = r.lines
  r = stamp(done, 4, 0, 70.02)
  assert.equal(r.filled, 3)
  assert.equal(r.to, 6)
  assert.deepEqual(starts(r.lines[4]), [70.02, 70.1, 70.3, 70.8])
  assert.deepEqual(starts(r.lines[5]), [71, 71.2])
  assert.deepEqual(starts(r.lines[6]), [72.1, 72.7])
  // A start alone gives nothing: the line may be only just begun.
  assert.equal(stamp(stamp(lines, 0, 0, 20.02).lines, 4, 0, 70.02).filled, 0)
  // Nor does a repeat that was worked on itself get filled over.
  const worked = stamp(done, 4, 2, 70.4).lines
  assert.deepEqual(starts(stamp(worked, 4, 0, 70.02).lines[4]), [70.02, 70.1, 70.4, 70.4])
  // A line left alone that is somewhere else altogether isn't passed on.
  const lost = done.map((l, i) => (i === 1 ? { ...l, start: 200, words: l.words.map((w, j) => ({ ...w, start: 200 + j })) } : l))
  r = stamp(lost, 4, 0, 70.02)
  assert.equal(r.filled, 1)
  assert.deepEqual(starts(r.lines[4]), [70.02, 70.1, 70.3, 70.8])
  assert.deepEqual(starts(r.lines[5]), [71, 71.2])
})

test('a line sung twice in a row fills over read-in times once the first is timed this session', () => {
  const read = parse(HOOK(46), HOOK(50), '[0:54.00] <0:54.00>Dead <0:54.50>presidents')
  const at = { line: 1, word: 0 }
  // Read-in times alone have nothing to say about each other.
  assert.equal(sync.stampAndFill(read, at, 50.1, 'words').filled, 0)
  const whole = sync.stampAndFill(tap(read, 0, [46, 46.2, 46.5, 47]), at, 50.1, 'words')
  assert.equal(whole.filled, 1)
  assert.equal(whole.to, 1)
  assert.deepEqual(starts(whole.lines[1]), [50.1, 50.3, 50.6, 51.1])
  assert.deepEqual(starts(whole.lines[2]), [54, 54.5])
  // An adlib not timed in the first keeps the time it had in the second.
  assert.deepEqual(starts(sync.stampAndFill(tap(read, 0, [46, 46.2, 46.5]), at, 50.1, 'words').lines[1]), [50.1, 50.3, 50.6, 51.5])
  // A word already put right by hand is never filled over.
  const own = sync.stampAndFill(tap(read, 0, [46, 46.2, 46.5, 47]), { line: 1, word: 2 }, 50.8, 'words').lines
  assert.deepEqual(starts(sync.stampAndFill(reread(own), at, 50.1, 'words').lines[1]), [50.1, 50.4, 50.8, 51.5])
})

test('a longer repeat timed somewhere else is still filled in whole', () => {
  // Only the first line of the first chorus was timed this session; the second chorus is minutes off.
  const lines = tap(parse(...CHORUS, VERSE, '[3:54.00] <3:54.00>All <3:55.00>girls', '[4:12.00] <4:12.00>are <4:12.10>the <4:12.20>same'), 0, [10, 10.4])
  const r = sync.stampAndFill(lines, { line: 3, word: 0 }, 30, 'words')
  assert.equal(r.filled, 2)
  assert.deepEqual(starts(r.lines[4]), [32, 32.4, 32.9])
})

test('a pasted line can be filled from in turn', () => {
  const lines = tap(parse(HOOK(10), VERSE, HOOK(46), HOOK(50)), 0, [10, 10.2, 10.5, 11])
  const pasted = reread(sync.pasteTiming(lines, 2, lines[0], null).lines)
  assert.deepEqual(starts(pasted[2]), [46, 46.2, 46.5, 47])
  const only = pasted.slice(1)
  const r = sync.stampAndFill(only, { line: 2, word: 0 }, 50.1, 'words')
  assert.equal(r.filled, 1)
  assert.deepEqual(starts(r.lines[2]), [50.1, 50.3, 50.6, 51.1])
})

test('pasting gives a line another one\'s spacing, from its own start or the playhead', () => {
  const lines = parse(...CHORUS, 'Are the same', '[0:40.00] are the same', '[0:45.00] <0:45.00>are <0:46.00>the <0:47.00>same', 'too short', 'not those words')
  const src = lines[1]
  const at = sync.pasteTiming(lines, 2, src, 30)
  assert.deepEqual(starts(at.lines[2]), [30, 30.4, 30.9])
  assert.equal(at.lines[2].end, 31.5)
  assert.equal(at.lines[2].text, 'Are the same')
  assert.deepEqual(starts(sync.pasteTiming(lines, 3, src, 30).lines[3]), [40, 40.4, 40.9])
  assert.deepEqual(starts(sync.pasteTiming(lines, 4, src, 30).lines[4]), [45, 45.4, 45.9])
  // Other words are fine when there are as many of them.
  assert.equal(sync.pasteTiming(lines, 5, src, 30).error, 'words')
  assert.deepEqual(starts(sync.pasteTiming(lines, 6, src, 30).lines[6]), [30, 30.4, 30.9])
  assert.equal(sync.pasteTiming(lines, 2, src, null).error, 'start')
})

test('pasting skips adlibs that differ', () => {
  const lines = parse('[0:10.00] <0:10.00>I <0:10.30>know <0:10.60>(yeah)', 'I know (what the)', 'I know')
  assert.deepEqual(starts(sync.pasteTiming(lines, 1, lines[0], 20).lines[1]), [20, 20.3, null, null])
  assert.deepEqual(starts(sync.pasteTiming(lines, 2, lines[0], 20).lines[2]), [20, 20.3])
})

test('editing a line\'s words keeps their times', () => {
  const lines = parse('[1:23.24] <1:23.24>throwing <1:23.80>dead <1:24.20>presis\', <1:24.90>mournin\'<1:25.60>')
  const words = text => starts(sync.setLineText(lines, 0, text)[0])
  // A word changed in place keeps its time, and so does the closing stamp.
  assert.deepEqual(words('throwing dead presidents, mournin\''), [83.24, 83.8, 84.2, 84.9])
  assert.equal(sync.setLineText(lines, 0, 'throwing dead presidents, mournin\'')[0].end, 85.6)
  assert.deepEqual(words('Throwing dead presis\', mourning'), [83.24, 83.8, 84.2, 84.9])
  // A word taken out takes its time with it; the rest keep theirs.
  assert.deepEqual(words('throwing presis\', mournin\''), [83.24, 84.2, 84.9])
  // A word put in has none yet.
  assert.deepEqual(words('throwing them dead presis\', mournin\''), [83.24, null, 83.8, 84.2, 84.9])
  // Split in two: the first part keeps the time.
  assert.deepEqual(words('throwing dead pre sis\', mournin\''), [83.24, 83.8, 84.2, null, 84.9])
})

test('the lyric box stays on the lyrics while an adlib in the line gets its own', () => {
  // "(yeah)" comes in while "morning" is still being sung.
  const [l] = parse('[1:00.00] <1:00.00>In <1:00.40>the <1:00.80>morning <1:01.10>(yeah <1:01.30>yeah) <1:02.00>again<1:03.00>')
  const at = t => [sync.wordAt(l, t, 'lead'), sync.wordAt(l, t, 'adlibs')]
  assert.deepEqual(at(60.9), [2, -1])
  assert.deepEqual(at(61.15), [2, 3])
  assert.deepEqual(at(61.35), [2, 4])
  // An adlib goes out once it's sung, though the lyric is still going.
  assert.deepEqual(at(61.9), [2, -1])
  assert.deepEqual(at(62.1), [5, -1])
  // An adlib at the end of the line runs to the closing stamp.
  const [end] = parse('[1:00.00] <1:00.00>Morning <1:00.50>(again)<1:02.00>')
  assert.deepEqual([sync.wordAt(end, 61.8, 'lead'), sync.wordAt(end, 61.8, 'adlibs')], [0, 1])
  // A line wholly in brackets is its own lyrics.
  const [bg] = parse('[1:00.00] <1:00.00>(What <1:00.40>are <1:00.80>we?)')
  assert.deepEqual([sync.wordAt(bg, 60.5, 'lead'), sync.wordAt(bg, 60.5, 'adlibs')], [1, -1])
  // An untimed lyric word lights with the lyric before it, not with an adlib.
  const [gap] = parse('[1:00.00] <1:00.00>One <1:00.50>(two) three <1:01.50>four')
  assert.equal(sync.wordAt(gap, 60.2, 'lead'), 2)
})

test('adlibs are never out of order, and never put the lyrics out of order', () => {
  const lines = parse(
    '[1:24.23] <1:24.23>giving <1:24.80>aliens <1:25.20>penis <1:24.00>(Uh-huh)',
    '[1:29.14] <1:29.14>peein\' <1:30.48>(Uh-huh)',
    '[1:30.00] <1:30.00>(Yeah)',
    '[1:30.20] <1:30.20>Your <1:30.60>thot',
    '[1:29.50] <1:29.50>Too <1:31.00>early')
  // Only the lyric stamped before a lyric above it.
  assert.deepEqual([...sync.outOfOrder(lines)].sort(), ['4', '4.0'])
})

// A stamp or nudge as the tool makes it: the later repeats follow.
const tapAlong = (lines, line, word, time) => {
  const r = sync.stampAndFill(lines, { line, word }, time, 'words')
  return sync.followRepeats(lines, r.lines, line, 'words')
}
const near = (a, b) => { assert.equal(a.length, b.length); a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 0.011, `${a} is not ${b}`)) }

test('a repeat with rough times follows the part it repeats, with no stamp of its own', () => {
  // The second chorus comes 30 s later; a model guessed both a little off.
  const lines = parse(...CHORUS, VERSE, '[0:40.00] <0:40.00>All <0:40.70>girls', '[0:42.00] <0:42.00>are <0:42.40>the <0:42.80>same', '[0:50.00] <0:50.00>After')
  let r = tapAlong(lines, 0, 1, 10.62)
  assert.equal(r.followed, 1)
  near(starts(r.lines[3]), [40, 40.62])
  assert.ok(sync.isFollowed(r.lines[3]))
  // Nothing in its second line was touched yet.
  assert.deepEqual(starts(r.lines[4]), [42, 42.4, 42.8])
  r = tapAlong(r.lines, 1, 2, 13.1)
  assert.equal(r.followed, 1)
  near(starts(r.lines[4]), [42, 42.4, 43.1])
  near([r.lines[4].start, r.lines[4].end], [42, 43.5])
  // It keeps following, and stays where it is.
  r = tapAlong(r.lines, 0, 1, 10.55)
  assert.equal(r.followed, 0)
  near(starts(r.lines[3]), [40, 40.55])
  r = tapAlong(r.lines, 0, 0, 10.1)
  near(starts(r.lines[3]), [40.1, 40.55])
  assert.deepEqual(starts(r.lines[5]), [50])
  // The marks come back on the same lyrics.
  const again = sync.withCopied(sync.parseSyncedLyrics(sync.serializeSyncedLyrics(r.lines)), sync.copiedKeys(r.lines))
  assert.ok(sync.isFollowed(again[3]) && sync.isFollowed(again[4]) && !sync.isFollowed(again[0]))
  near(starts(tapAlong(again, 1, 1, 12.5).lines[4]), [42, 42.5, 43.1])
})

test('stamping the start of a repeat that followed moves all of it there', () => {
  const lines = parse(...CHORUS, VERSE, '[0:40.00] <0:40.00>All <0:40.70>girls', '[0:42.00] <0:42.00>are <0:42.40>the <0:42.80>same')
  let r = tapAlong(tapAlong(lines, 0, 1, 10.6).lines, 1, 2, 13)
  const s = sync.stampAndFill(r.lines, { line: 3, word: 0 }, 40.5, 'words')
  assert.deepEqual([s.filled, s.to], [2, 4])
  near(starts(s.lines[3]), [40.5, 41.1])
  near(starts(s.lines[4]), [42.5, 42.9, 43.5])
  // It's the listener's now, so the first part no longer moves it.
  assert.ok(!sync.isFollowed(s.lines[3]))
  near(starts(tapAlong(s.lines, 0, 1, 10.8).lines[3]), [40.5, 41.1])
})

test('a repeat keeps what was timed by hand, and only follows a place its times agree on', () => {
  // Gone over by hand: left alone.
  const twice = parse(...CHORUS, VERSE, '[0:40.00] <0:40.00>All <0:40.70>girls', '[0:42.00] <0:42.00>are <0:42.40>the <0:42.80>same')
  const hand = tapAlong(twice, 3, 1, 40.9)
  assert.equal(hand.followed, 0)
  assert.deepEqual(starts(tapAlong(hand.lines, 0, 1, 10.6).lines[3]), [40, 40.9])
  // Only its start was stamped: the words go from there.
  const begun = tapAlong(twice, 3, 0, 40.3)
  near(starts(tapAlong(begun.lines, 0, 1, 10.6).lines[3]), [40.3, 40.9])
  // No times at all: there's nothing to say where it is.
  assert.equal(tapAlong(parse(...CHORUS, VERSE, 'All girls', 'are the same'), 0, 1, 10.6).followed, 0)
  // All over the place: left for a stamp.
  const lost = parse(...CHORUS, VERSE, '[0:30.00] <0:30.00>All <0:36.00>girls', '[0:48.00] <0:48.00>are <0:54.00>the <1:02.00>same')
  assert.equal(tapAlong(lost, 0, 1, 10.6).followed, 0)
})

test('a line that repeats on its own follows only when it is sung alike', () => {
  const one = second => parse('[0:10.00] <0:10.00>I <0:10.30>still <0:10.70>see', VERSE, second)
  near(starts(tapAlong(one('[0:40.00] <0:40.00>I <0:40.40>still <0:40.60>see'), 0, 2, 10.9).lines[2]), [40, 40.3, 40.9])
  assert.equal(tapAlong(one('[0:40.00] <0:40.00>I <0:41.40>still <0:43.60>see'), 0, 2, 10.9).followed, 0)
  // With only a line time, its words go from that.
  near(starts(tapAlong(one('[0:40.00] I still see'), 0, 2, 10.9).lines[2]), [40, 40.3, 40.9])
})

test('every later repeat follows the first part, not the one before it', () => {
  const at = s => [`[0:${s}.00] <0:${s}.00>All <0:${s}.70>girls`, `[0:${s + 2}.00] <0:${s + 2}.00>are <0:${s + 2}.40>the <0:${s + 2}.80>same`]
  const lines = parse(...CHORUS, VERSE, ...at(30), '[0:36.00] <0:36.00>Another', ...at(40))
  const r = tapAlong(lines, 0, 1, 10.6)
  assert.equal(r.followed, 2)
  near(starts(r.lines[3]), [30, 30.6])
  near(starts(r.lines[6]), [40, 40.6])
  // The second timed another way by hand: the third stays with the first.
  const s = tapAlong(tapAlong(r.lines, 3, 0, 30.1).lines, 3, 1, 30.9)
  near(starts(s.lines[6]), [40, 40.6])
})

test('repeats follow by the line too', () => {
  const lines = parse('[0:10.00] All girls', '[0:12.00] are the same', '[0:20.00] Verse', '[0:40.00] All girls', '[0:42.00] are the same')
  const s = sync.stampAndFill(lines, { line: 1, word: null }, 12.4, 'lines')
  const r = sync.followRepeats(lines, s.lines, 1, 'lines')
  assert.deepEqual([r.lines[3].start, r.lines[4].start], [40, 42.4])
})

test('nudging the start of a filled repeat takes the rest of the fill along', () => {
  const lines = parse(...CHORUS, VERSE, 'All girls', 'are the same', '[0:50.00] <0:50.00>After')
  const s = sync.stampAndFill(lines, { line: 3, word: 0 }, 40.7, 'words').lines
  near(starts(s[4]), [42.7, 43.1, 43.6])
  let r = s
  for (let i = 0; i < 7; i++) r = sync.nudgeAndFill(r, { line: 3, word: 0 }, -0.1).lines
  near(starts(r[3]), [40, 40.5])
  near(starts(r[4]), [42, 42.4, 42.9])
  near([r[4].start, r[4].end], [42, 43.5])
  assert.deepEqual(starts(r[5]), [50])
  // Later too, by more than the gap to the next word.
  near(starts(sync.nudgeAndFill(r, { line: 3, word: 0 }, 1).lines[3]), [41, 41.5])
  // A word inside is only itself.
  const one = sync.nudgeAndFill(r, { line: 3, word: 1 }, 0.1).lines
  near(starts(one[3]), [40, 40.6])
  near(starts(one[4]), [42, 42.4, 42.9])
})

test('a fill stamped too late settles once words timed by hand on both sides agree', () => {
  const part = ['[0:10.00] <0:10.00>She <0:10.30>is <0:10.60>gone', '[0:12.00] <0:12.00>only <0:12.40>me', '[0:14.00] <0:14.00>make <0:14.40>them <0:14.80>go']
  const lines = parse(...part, VERSE, 'She is gone', 'only me', 'make them go')
  let r = [0, 1, 2].reduce((x, i) => sync.stampTarget(x, { line: i, word: 0 }, lines[i].start), lines)
  r = sync.stampAndFill(r, { line: 4, word: 0 }, 40.7, 'words').lines
  // Put right by hand at both ends, the way it was before nudges took the fill along.
  for (const [line, word, at] of [[4, 0, 40], [4, 1, 40.32], [6, 0, 44.04], [6, 1, 44.4]]) r = sync.stampTarget(r, { line, word }, at).map((l, i) => (i === line ? { ...l, words: l.words.map((w, j) => (j === word ? { ...w, copied: false } : w)) } : l))
  const s = sync.settleRepeat(r, 6, 'words')
  near(starts(s[5]), [42.02, 42.42])
  near(starts(s[4]), [40, 40.32, 40.62])
  // With one side only, or sides that don't agree, it stays.
  assert.equal(sync.settleRepeat(sync.stampAndFill(lines, { line: 4, word: 0 }, 40.7, 'words').lines, 4, 'words').some((l, i) => i === 5 && l.words[0].start !== 42.7), false)
  const apart = [0, 1].reduce((x, w) => sync.stampTarget(x, { line: 6, word: w }, 44.5 + w * 0.4), r)
  near(starts(sync.settleRepeat(apart, 6, 'words')[5]), [42.7, 43.1])
})

// Tapped on the adlibs pass: nothing is filled in but adlibs.
const tapAdlib = (lines, line, word, time) => {
  const r = sync.stampAndFill(lines, { line, word }, time, 'words', false)
  return sync.followAdlibs(lines, r.lines, line, 'words')
}
const tapAdlibs = (lines, ...taps) => taps.reduce((ls, [line, word, time]) => reread(tapAdlib(ls, line, word, time).lines), lines)

test('adlibs match one by one, whatever the others in the line or under it are', () => {
  const lines = parse(
    '[0:10.00] <0:10.00>One <0:10.50>two <0:10.80>(yeah) <0:11.00>(ayy)', '[0:11.20] <0:11.20>(uh)', '[0:11.50] <0:11.50>(huh)', VERSE,
    'One two (what) (ayy)', '(ooh)', '(huh)', 'One (yeah) two')
  const a = sync.stampAndFill(lines, { line: 4, word: 0 }, 30, 'words').lines
  assert.deepEqual(starts(a[4]), [30, 30.5, null, 31])
  assert.deepEqual(starts(a[5]), [null])
  assert.deepEqual(starts(a[6]), [31.5])
  // The same adlib at another spot in the line is another adlib.
  assert.deepEqual(starts(sync.stampAndFill(lines, { line: 7, word: 0 }, 40, 'words').lines[7]), [40, null, 40.5])
  // Pasting goes by the same rule.
  assert.deepEqual(starts(sync.pasteTiming(lines, 4, lines[0], 30).lines[4]), [30, 30.5, null, 31])
})

test('adlibs tapped after the lyrics are timed in every later repeat', () => {
  const lines = parse(
    '[0:10.00] <0:10.00>One <0:10.50>two (yeah)', '(uh huh)', VERSE,
    '[0:30.00] <0:30.00>One <0:30.50>two (yeah)', '(uh huh)', '[0:40.00] <0:40.00>One <0:40.60>two (what)', '(uh huh)', 'One two (yeah)')
  const first = tapAdlib(lines, 0, 2, 10.8)
  assert.deepEqual([...first.filled], [3])
  const r = tapAdlibs(lines, [0, 2, 10.8], [1, 0, 11], [1, 1, 11.3])
  near(starts(r[3]), [30, 30.5, 30.8])
  near(starts(r[4]), [31, 31.3])
  near([r[4].start], [31])
  assert.deepEqual(starts(r[5]), [40, 40.6, null])
  near(starts(r[6]), [41, 41.3])
  // A lyric with no time has nowhere to put them.
  assert.deepEqual(starts(r[7]), [null, null, null])
  // It gets them with its own stamp.
  near(starts(sync.stampAndFill(r, { line: 7, word: 0 }, 50, 'words').lines[7]), [50, 50.5, 50.8])
  // Tapped again, they follow; the lyrics never move.
  const again = tapAdlibs(r, [1, 0, 11.1])
  near(starts(again[4]), [31.1, 31.3])
  near(starts(again[3]), [30, 30.5, 30.8])
})

test('an adlib timed by hand is kept, and one only begun is filled in from there', () => {
  const lines = parse('[0:10.00] <0:10.00>One <0:10.50>two', '(uh huh)', VERSE, '[0:30.00] <0:30.00>One <0:30.50>two', '(uh huh)', '[0:40.00] <0:40.00>One <0:40.50>two', '(uh huh)')
  const r = tapAdlibs(lines, [1, 0, 11], [1, 1, 11.3], [4, 0, 31.4])
  near(starts(r[4]), [31.4, 31.7])
  const own = tapAdlibs(r, [4, 1, 31.9])
  const after = tapAdlibs(own, [1, 0, 10.9], [1, 1, 11.2])
  assert.deepEqual(starts(after[4]), [31.4, 31.9])
  // The third still goes by the first, not by the one before it.
  near(starts(after[6]), [40.9, 41.2])
})

test('adlibs filled in go along when the lyric they are over is stamped again', () => {
  // Stamped here, and only read in.
  for (const ready of [tapAdlibs(parse('One two', '(uh huh)', VERSE, 'One two', '(uh huh)'), [0, 0, 10], [0, 1, 10.5], [3, 0, 30], [3, 1, 30.5]),
    parse('[0:10.00] <0:10.00>One <0:10.50>two', '(uh huh)', VERSE, '[0:30.00] <0:30.00>One <0:30.50>two', '(uh huh)')]) {
    const r = tapAdlibs(ready, [1, 0, 11], [1, 1, 11.3])
    near(starts(r[4]), [31, 31.3])
    const s = sync.stampAndFill(r, { line: 3, word: 0 }, 30.4, 'words')
    near(starts(sync.followAdlibs(r, s.lines, 3, 'words').lines[4]), [31.4, 31.7])
  }
})

test('adlib lines are timed along by the line too', () => {
  const lines = parse('[0:10.00] One two', '(uh huh)', '[0:20.00] Verse', '[0:30.00] One two', '(uh huh)')
  const s = sync.stampAndFill(lines, { line: 1, word: null }, 11, 'lines')
  assert.equal(sync.followAdlibs(lines, s.lines, 1, 'lines').lines[4].start, 31)
})
