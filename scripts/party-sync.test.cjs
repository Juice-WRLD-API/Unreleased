// Listening parties end to end: several copies of the real queue, party socket
// and party sync code, each with its own pretend player, joined through a
// pretend server on a clock the test moves. `PARTY_SRC` points it at another
// checkout's src/renderer/src.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const esbuild = require('esbuild')

const SRC = path.resolve(process.env.PARTY_SRC || path.join(__dirname, '../src/renderer/src'))
const has = (file) => fs.existsSync(path.join(SRC, file))
const intent = has('lib/playerIntent.ts')

const STUBS = {
  'components/Player': `
    import { create } from 'zustand'
    import { useStore } from '../store/useStore'
    ${intent ? "import { automatically, notePlayerSeek } from '../lib/playerIntent'" : 'const automatically = (_, f) => f(); const notePlayerSeek = () => {}'}
    export const usePlayerLoading = create(() => ({ on: false }))
    const el = { id: null, pos: 0, dur: 0, readyAt: 0 }
    export const seekAudio = (t) => { el.pos = t; notePlayerSeek() }
    export const getAudioDuration = () => el.dur
    export const getAudioCurrentTime = () => el.pos
    export const getAudioTrackId = () => el.id
    const ended = () => {
      const s = useStore.getState()
      if (!s.isPlaying) return
      if (s.repeat === 'one') { el.pos = 0; notePlayerSeek(); return }
      if (!s.nextTrack()) s.setIsPlaying(false)
    }
    // The load effect runs a moment after the store moved on.
    export const step = (seconds, now) => {
      const s = useStore.getState()
      if (s.currentTrack && s.currentTrack.id !== el.id) {
        Object.assign(el, { id: s.currentTrack.id, pos: 0, dur: s.currentTrack.duration + (globalThis.__lengthOff || 0), readyAt: now + globalThis.__loadMs })
      }
      const loading = !!s.currentTrack && s.isPlaying && now < el.readyAt
      if (usePlayerLoading.getState().on !== loading) usePlayerLoading.setState({ on: loading })
      if (!s.isPlaying || loading || !el.id) return
      el.pos = Math.min(el.dur, el.pos + seconds)
      if (el.pos >= el.dur) automatically('ended', ended)
    }
  `,
  'store/useStore': `
    import { create } from 'zustand'
    import { createQueueSlice } from './queueSlice'
    export const IS_FLOAT_WINDOW = false
    export const useStore = create((set, get, api) => ({
      ...createQueueSlice(set, get, api),
      account: { id: globalThis.__me }, currentTrackFull: null, radioFmActive: false, playbackSpeed: 1, preferOgVersion: false,
    }))
  `,
  'lib/juicewrldApi': `
    export const apiFileIdToRef = () => null
    export const apiFilePathToTrack = () => { throw new Error('not used') }
    export const buildImageUrl = (u) => u || undefined
    export const overrideCoverUrl = () => undefined
    export const buildStreamUrl = (p) => 'https://api.test/files/download/?path=' + encodeURIComponent(p)
    export const apiFetch = () => new Promise(() => {})
    export const getSongById = async (id) => ({ id })
    export const songToTrack = (s) => ({ ...globalThis.__song(s.id), genre: 'unreleased' })
  `,
  'lib/appToast': 'export const showAppToast = (t) => { globalThis.__toasts.push(t) }',
  'lib/partyEq': 'export const partySoundToSend = () => undefined',
  'lib/userApi': "export const getToken = () => 'token'; export const trackIdToSongId = (id) => Number(id.slice(3))",
  'lib/apiClient': "export const authedRequest = async () => ({ ticket: 't' })",
  'lib/apiServers': "export const routeUrl = (p) => 'https://api.test/juicewrld' + p",
  'lib/platform': "export const shareOrigin = () => 'https://player.test'",
  'lib/versionsApi': 'export const getOwnVersionMeta = async () => null; export const getVersionGroup = async () => []',
  'lib/songPrefs': 'export const hasAnyDefaultVersion = () => false; export const hasAnyExcludedVersion = () => false; export const peekSongPref = () => undefined',
  'lib/versionPrefs': 'export const groupPreferredVersions = () => new Set(); export const groupExcludedVersions = () => new Set(); export const isExcludedVersion = () => false; export const hasVersionLabelIn = () => false',
  'lib/compactGroups': 'export const groupPlaylistBySong = async () => []; export const pickSongVersions = async () => []',
  'lib/persist': 'export const ls = { get: () => undefined, set() {} }',
  'lib/sessionEditsApi': 'export const hasPlayableSessionEdit = async () => true',
  'store/queuePersistence': 'export const clearQueueSession = () => {}; export const loadQueueSession = () => null; export const watchQueueSession = () => {}',
}

const bundle = esbuild.build({
  stdin: {
    contents: `
      export { useStore } from './store/useStore'
      export { usePartyStore } from './store/partyStore'
      export * from './lib/partySocket'
      export * from './lib/partySync'
      export { step, seekAudio, getAudioCurrentTime } from './components/Player'
    `,
    resolveDir: SRC, loader: 'ts',
  },
  bundle: true, write: false, format: 'cjs', platform: 'neutral', mainFields: ['module', 'main'], conditions: ['import'],
  nodePaths: [path.join(__dirname, '../node_modules')],
  define: { 'import.meta.env': '{}', 'import.meta.env.MODE': '"production"', 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'stubs',
    setup(build) {
      build.onResolve({ filter: /^\.\.?\// }, (args) => {
        const name = path.relative(SRC, path.resolve(args.resolveDir, args.path)).replace(/\\/g, '/')
        return STUBS[name] ? { path: name, namespace: 'stub' } : undefined
      })
      build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
        contents: STUBS[args.path], loader: 'js', resolveDir: path.join(SRC, path.dirname(args.path)),
      }))
    },
  }],
}).then((r) => r.outputFiles[0].text)

const LENGTH = 30
const song = (n) => ({
  id: `jw-${n}`, path: `Compilation/${n}.mp3`, streamUrl: `https://api.test/files/download/?path=${encodeURIComponent(`Compilation/${n}.mp3`)}`,
  title: `Song ${n}`, artist: 'Juice WRLD', album: 'A', albumArtist: 'Juice WRLD', year: null, trackNumber: null, duration: LENGTH, genre: 'unreleased', hasAlbumArt: false,
})
const songs = (...ns) => ns.map(song)

class World {
  constructor({ queues = true, latency = 40 } = {}) {
    this.now = 1_700_000_000_000
    this.timers = new Map()
    this.ids = 0
    this.latency = latency
    this.queues = queues
    this.clients = []
    this.party = { code: 'ABCDEF', host_id: 1, everyone_controls: true, locked: false, state: null, queue: null, created_at: 0, lastAt: 0, members: [], sockets: new Map() }
  }

  after(fn, ms, every) {
    const id = ++this.ids
    this.timers.set(id, { at: this.now + Math.max(0, ms || 0), fn, every })
    return id
  }

  async run(seconds) {
    const end = this.now + seconds * 1000
    while (this.now < end) {
      this.now += 10
      for (const [id, t] of [...this.timers].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at > this.now || !this.timers.has(id)) continue
        if (t.every) t.at = this.now + t.every
        else this.timers.delete(id)
        t.fn()
      }
      if (this.now % 50 === 0) for (const c of this.clients) c.step(0.05, this.now)
      await new Promise(setImmediate)
    }
  }

  send(socket, frame) {
    this.after(() => socket.onmessage?.({ data: JSON.stringify(frame) }), this.latency)
  }

  others(socket, frame) {
    for (const s of this.party.sockets.values()) if (s !== socket) this.send(s, frame)
  }

  receive(socket, frame) {
    if (socket.user === this.silent) return
    const p = this.party
    const stamp = () => { p.lastAt = Math.max(this.now, p.lastAt + 1); return p.lastAt }
    const members = () => p.members.map((id) => ({ id, name: `user${id}`, avatar: '', away: !p.sockets.has(id) }))
    switch (frame.type) {
      case 'ping': this.send(socket, { type: 'pong', t: frame.t, server: this.now }); break
      case 'auth': this.send(socket, { type: 'authenticated', user: { id: socket.user, name: `user${socket.user}`, avatar: '' } }); break
      case 'create':
      case 'join': {
        if (!p.members.includes(socket.user)) p.members.push(socket.user)
        p.sockets.set(socket.user, socket)
        const { code, host_id, everyone_controls, locked, state, queue, created_at } = p
        this.send(socket, { type: 'party', party: { code, host_id, everyone_controls, locked, state, ...(this.queues ? { queue } : {}), created_at, messages: [], members: members() } })
        this.others(socket, { type: 'members', host_id, members: members() })
        break
      }
      case 'state':
        p.state = { track: frame.track, playing: frame.playing, position: frame.position, eq: null, at: stamp(), by: socket.user }
        this.others(socket, { type: 'state', state: p.state })
        this.send(socket, { type: 'state.ok', at: p.state.at })
        break
      case 'queue':
        if (!this.queues) break
        p.queue = { tracks: frame.tracks, more: frame.more, at: stamp(), by: socket.user }
        this.others(socket, { type: 'queue', queue: p.queue })
        this.send(socket, { type: 'queue.ok', at: p.queue.at })
        break
      case 'sync':
        this.send(socket, { type: 'state', state: p.state })
        if (this.queues && p.queue) this.send(socket, { type: 'queue', queue: p.queue })
        break
    }
  }

  /** `lengthOff`: how much longer this client's copy of every song runs. */
  async client(user, { loadMs = 100, lengthOff = 0 } = {}) {
    const world = this
    const storage = new Map()
    class FakeDate extends Date { static now() { return world.now } }
    class FakeSocket {
      static OPEN = 1; static CLOSED = 3
      constructor() { this.user = user; this.readyState = 0; world.after(() => { this.readyState = 1; this.onopen?.() }, world.latency) }
      send(text) { const frame = JSON.parse(text); world.after(() => world.receive(this, frame), world.latency) }
      close() { this.readyState = 3; world.party.sockets.delete(user) }
    }
    const env = {
      console, URL, URLSearchParams, Math, JSON, queueMicrotask, AbortController, navigator: {}, crypto: globalThis.crypto, Date: FakeDate, WebSocket: FakeSocket,
      setTimeout: (fn, ms) => world.after(fn, ms), clearTimeout: (id) => world.timers.delete(id),
      setInterval: (fn, ms) => world.after(fn, ms, ms), clearInterval: (id) => world.timers.delete(id),
      localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
      module: { exports: {} }, __me: user, __loadMs: loadMs, __lengthOff: lengthOff, __toasts: [],
      __song: (n) => song(n),
    }
    env.exports = env.module.exports
    vm.runInNewContext(await bundle, env)
    const api = env.module.exports
    const c = {
      ...api, toasts: env.__toasts,
      get s() { return api.useStore.getState() },
      get playing() { return this.s.isPlaying ? this.s.currentTrack?.id : `paused ${this.s.currentTrack?.id}` },
      get upNext() { return this.s.queue.slice(this.s.queueIndex + 1).map((t) => Number(t.id.slice(3))) },
      get pos() { return api.getAudioCurrentTime() },
    }
    c.startPartySync()
    void c.joinParty('ABCDEF').catch((e) => { throw e })
    this.clients.push(c)
    await this.run(1.5)
    assert.ok(c.usePartyStore.getState().party, 'joined')
    return c
  }
}

function together(...clients) {
  for (const c of clients.slice(1)) {
    assert.equal(c.playing, clients[0].playing)
    assert.ok(Math.abs(c.pos - clients[0].pos) < 1.2, `${c.pos} vs ${clients[0].pos}`)
  }
}

for (const [who, lengthOff] of [['a moment before', -0.6], ['a moment after', 0.6], ['at the same time as', 0]]) {
  test(`the queue carries on when a guest's copy ends ${who} the host's`, async () => {
    const w = new World()
    const host = await w.client(1)
    const guest = await w.client(2, { lengthOff })
    host.s.playTrack(song(1), songs(1, 2, 3, 4), null, 'playlist')
    await w.run(5)
    together(host, guest)
    for (const [n, rest] of [[2, [3, 4]], [3, [4]], [4, []]]) {
      await w.run(LENGTH)
      assert.equal(host.playing, `jw-${n}`)
      together(host, guest)
      assert.deepEqual([...host.upNext], rest)
      assert.deepEqual([...guest.upNext], rest)
    }
    await w.run(LENGTH)
    assert.equal(host.playing, 'paused jw-4')
    assert.equal(guest.playing, 'paused jw-4')
  })
}

test('everyone sees the queue, late joiners too, and edits by anyone', async () => {
  const w = new World()
  const host = await w.client(1)
  const guest = await w.client(2)
  host.s.playTrack(song(1), songs(1, 2, 3), null, 'tracker')
  await w.run(1)
  assert.deepEqual([...guest.upNext], [2, 3])
  guest.s.addToQueue(song(9))
  await w.run(1)
  assert.deepEqual([...host.upNext], [2, 3, 9])
  host.s.removeFromQueue(host.s.queueIndex + 1)
  await w.run(1)
  const late = await w.client(3)
  await w.run(3)
  assert.deepEqual([...late.upNext], [3, 9])
  together(host, guest, late)
})

test('a guest skipping moves the host along their own queue', async () => {
  const w = new World()
  const host = await w.client(1)
  const guest = await w.client(2)
  host.s.playTrack(song(1), songs(1, 2, 3, 4))
  await w.run(5)
  guest.s.nextTrack()
  await w.run(0.4)
  assert.equal(host.playing, 'jw-2')
  assert.deepEqual([...host.upNext], [3, 4])
  guest.s.prevTrack()
  await w.run(0.6)
  assert.equal(host.playing, 'jw-1')
  assert.deepEqual([...host.upNext], [2, 3, 4])
  // The guest drives now; the party still moves on by itself.
  await w.run(LENGTH + 1)
  assert.equal(host.playing, 'jw-2')
  together(host, guest)
})

test('quick skips and skips at the same moment end on one song', async () => {
  const w = new World({ latency: 120 })
  const host = await w.client(1)
  const guest = await w.client(2)
  host.s.playTrack(song(1), songs(1, 2, 3, 4, 5, 6, 7, 8))
  await w.run(4)
  for (let i = 0; i < 4; i++) { host.s.nextTrack(); await w.run(0.12) }
  await w.run(2)
  assert.equal(host.playing, 'jw-5')
  together(host, guest)
  host.s.nextTrack()
  guest.s.prevTrack()
  await w.run(3)
  together(host, guest)
  assert.deepEqual([...host.upNext], [...guest.upNext])
})

test('only the host controls: guests follow, and their queue edits are undone', async () => {
  const w = new World()
  w.party.everyone_controls = false
  const host = await w.client(1)
  const guest = await w.client(2, { lengthOff: -0.6 })
  host.s.playTrack(song(1), songs(1, 2, 3))
  await w.run(2)
  guest.s.addToQueue(song(9))
  await w.run(1)
  assert.deepEqual([...guest.upNext], [2, 3])
  assert.deepEqual([...host.upNext], [2, 3])
  assert.match(guest.toasts.at(-1), /Only user1/)
  await w.run(LENGTH)
  together(host, guest)
  assert.equal(host.playing, 'jw-2')
  guest.s.setIsPlaying(false)
  await w.run(6)
  assert.equal(guest.usePartyStore.getState().following, false)
  assert.equal(host.playing, 'jw-2')
})

test('pausing, resuming and seeking reach the others', async () => {
  const w = new World()
  const host = await w.client(1)
  const guest = await w.client(2)
  host.s.playTrack(song(1), songs(1, 2))
  await w.run(5)
  guest.s.setIsPlaying(false)
  await w.run(0.3)
  assert.equal(host.playing, 'paused jw-1')
  host.s.setIsPlaying(true)
  await w.run(0.3)
  assert.equal(guest.playing, 'jw-1')
  host.seekAudio(20)
  await w.run(0.4)
  assert.ok(guest.pos > 19, String(guest.pos))
})

test('another controller moves the party on when the driver goes silent', async () => {
  const w = new World()
  const host = await w.client(1)
  const guest = await w.client(2)
  const third = await w.client(3)
  host.s.playTrack(song(1), songs(1, 2, 3))
  await w.run(3)
  guest.s.nextTrack()
  await w.run(2)
  w.silent = 2
  await w.run(LENGTH + 10)
  assert.equal(host.playing, 'jw-3')
  together(host, third)
})

test('a looped song loops for everyone', async () => {
  const w = new World()
  const host = await w.client(1)
  const guest = await w.client(2)
  host.s.playTrack(song(1), songs(1, 2, 3))
  host.s.setRepeat('one')
  await w.run(LENGTH + 5)
  assert.equal(host.playing, 'jw-1')
  together(host, guest)
})

test('a server without queues still leaves the host’s queue alone', async () => {
  const w = new World({ queues: false })
  const host = await w.client(1)
  const guest = await w.client(2, { lengthOff: -0.6 })
  host.s.playTrack(song(1), songs(1, 2, 3))
  await w.run(LENGTH + 3)
  assert.equal(host.playing, 'jw-2')
  assert.deepEqual([...host.upNext], [3])
  together(host, guest)
})

test('an older app reporting its own ending does not stop the party', async () => {
  const w = new World()
  const host = await w.client(1)
  const old = { user: 2, onmessage() {} }
  w.party.members.push(2)
  w.party.sockets.set(2, old)
  host.s.playTrack(song(1), songs(1, 2, 3))
  await w.run(LENGTH + 1)
  const { state } = w.party
  w.receive(old, { type: 'state', track: { ...state.track, song_id: 1, path: 'Compilation/1.mp3' }, playing: false, position: LENGTH })
  await w.run(1)
  assert.equal(host.playing, 'jw-2')
  assert.deepEqual([...host.upNext], [3])
  assert.equal(w.party.state.by, 1)
  assert.equal(w.party.state.track.song_id, 2)
})
