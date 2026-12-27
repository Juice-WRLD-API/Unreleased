const assert = require('node:assert/strict')
const test = require('node:test')
const { runsCode } = require('./runsCode')

test('programs, scripts and shortcuts are refused', () => {
  for (const f of ['C:\\x\\a.exe', 'a.HTA', 'a.pif', 'a.cpl', 'a.msc', 'a.url', 'a.scf', 'a.appref-ms', '/home/me/a.desktop', '/tmp/run.sh', 'song.mp3.exe']) {
    assert.equal(runsCode(f), true, f)
  }
})

test('the ways Windows reads one of them under another name are refused too', () => {
  for (const f of ['C:\\x\\a.exe.', 'C:\\x\\a.exe ', 'C:\\x\\a.hta. .', 'C:\\x\\a.exe::$DATA', 'C:/x/a.BAT..']) assert.equal(runsCode(f), true, f)
})

test('what the browser is for still opens', () => {
  for (const f of ['C:\\Music\\a.mp3', 'C:\\Music\\Mr. exe.flac', '/music/v1.2/cover.png', 'notes.txt', 'session.ptx', 'archive.zip', 'folder', 'C:\\Music\\Vol. 1']) assert.equal(runsCode(f), false, f)
})
