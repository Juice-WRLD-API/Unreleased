// Swells, echoes and where they land on the timeline.
import test from 'node:test'
import assert from 'node:assert/strict'
import { studioModule, HEADLESS } from './studio-load.mjs'

const T = await studioModule('lib/studio/throws.ts', HEADLESS), sr = 48000
const db = (x) => 20 * Math.log10(x + 1e-9), rms = (x, a, b) => { let s = 0; a = Math.round(a * sr); b = Math.round(b * sr); for (let i = a; i < b; i++) s += (x[i] ?? 0) ** 2; return Math.sqrt(s / (b - a)) }
/** Words at the given times: [from, to, Hz]. */
const say = (secs, words) => { const d = new Float32Array(secs * sr); for (const [a, b, f] of words) for (let i = Math.round(a * sr); i < b * sr; i++) d[i] = 0.5 * Math.sin(2 * Math.PI * f * i / sr) * Math.min(1, (i / sr - a) * 200, (b - i / sr) * 200); return { ch: [d], sr } }

test('a swell gets louder all the way and stops where the voice begins', () => {
  const { sound, onset } = T.swellOf(say(3, [[0.25, 1, 300], [1.1, 2.4, 340]]), 2), [L, R] = sound.ch
  assert.ok(Math.abs(onset - 0.25) < 0.005, String(onset)); assert.equal(L.length, 2 * sr)
  const steps = [0.2, 0.6, 1, 1.4, 1.8].map((t) => db(rms(L, t, t + 0.2)))
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1] + 1, steps.map((x) => x.toFixed(1)).join(' '))
  assert.ok(Math.abs(L[0]) < 1e-4 && Math.abs(L.at(-1)) < 0.02, 'no clicks at its ends')
  let peak = 0; for (const x of [L, R]) for (const v of x) peak = Math.max(peak, Math.abs(v))
  assert.ok(Math.abs(peak - 0.3) < 0.01, `peak ${peak}`)
  assert.equal(T.swellOf(say(1, []), 1), null, 'silence makes none')
})

test('the last word is found behind a gap, and echoes come on the beat', () => {
  const s = say(4, [[0.2, 1.4, 300], [1.7, 2.6, 300], [2.8, 3.2, 440]]), w = T.lastWord(s, 1.5)
  assert.ok(Math.abs(w.from / sr - 2.8) < 0.03 && Math.abs(w.to / sr - 3.2) < 0.01, `${w.from / sr} ${w.to / sr}`)
  const e = T.echoesOf({ ch: [s.ch[0].slice(w.from, w.to)], sr }, 0.6), at = (c, k) => db(rms(e.ch[c], k * 0.6, k * 0.6 + 0.4)), gap = db(rms(e.ch[0], 0.45, 0.58))
  assert.ok(gap < -60, `between echoes ${gap}`)
  assert.ok(at(0, 0) > at(1, 0) + 8 && at(1, 1) > at(0, 1) + 8, 'they swap sides')
  assert.ok(at(0, 0) - at(0, 2) > 9 && at(0, 0) - at(0, 2) < 13, `${at(0, 0) - at(0, 2)}`)
})

test('it goes on the same track when there is room, else on one like it', () => {
  const c = (id, start, length) => ({ id, takeId: id, start, offset: 0, length, gain: 1, fadeIn: 0, fadeOut: 0 })
  const p = { tracks: [{ id: 'a', name: 'Lead', gain: 0.8, folder: 'f', rack: [{ id: 'r', type: 'eq' }], clips: [c('x', 4, 3), c('y', 9, 2)] }, { id: 'b', name: 'Beat', gain: 1, role: 'beat', clips: [] }] }
  const swell = T.besideClip(p, 'a', c('s', 2, 2.1), 'x').project
  assert.deepEqual(swell.tracks.map((t) => t.clips.map((k) => k.id)), [['s', 'x', 'y'], []])
  const echo = T.besideClip(p, 'a', c('e', 6.8, 5), 'x').project
  assert.deepEqual(echo.tracks.map((t) => [t.name, t.folder, t.gain, t.clips.map((k) => k.id)]), [['Lead', 'f', 0.8, ['x', 'y']], ['Lead extras', 'f', 0.8, ['e']], ['Beat', undefined, 1, []]])
  assert.notEqual(echo.tracks[1].rack[0].id, 'r')
  const again = T.besideClip(echo, 'a', c('e2', 20, 5), 'y').project
  assert.equal(again.tracks.length, 3); assert.deepEqual(again.tracks[0].clips.map((k) => k.id), ['e2', 'x', 'y'])
  assert.deepEqual(T.besideClip(again, 'a', c('e3', 13, 4), 'zz').project.tracks[0].clips.length, 4)
  const third = T.besideClip(echo, 'a', c('e4', 2.5, 4), 'zz').project
  assert.deepEqual(third.tracks[1].clips.map((k) => k.id), ['e4', 'e'], 'the extra track is used again')
})
