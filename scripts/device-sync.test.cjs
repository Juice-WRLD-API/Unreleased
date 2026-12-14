// Playback across one account's devices, end to end: several copies of the
// real queue, socket and sync code, each with its own pretend player, joined
// through a pretend server (juicewrld/playback_devices.py in the backend) on
// a clock the test moves. `DEVICE_SRC` points it at another checkout's
// src/renderer/src.
const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const esbuild = require('esbuild')

const SRC = path.resolve(process.env.DEVICE_SRC || path.join(__dirname, '../src/renderer/src'))

const STUBS = {
  'components/Player': `
    import { create } from 'zustand'
    import { useStore } from '../store/useStore'
    import { automatically, notePlayerSeek } from '../lib/playerIntent'
    import { remotePlayer, takeResumeHere } from '../lib/remotePlayback'
    export const usePlayerLoading = create(() => ({ on: false }))
    const el = { id: null, pos: 0, dur: 0, readyAt: 0 }
    export const heard = () => el.id && useStore.getState().isPlaying && !remotePlayer() ? el.id : null
    export const seekAudio = (t) => {
      if (remotePlayer()) { remotePlayer().seek(t); return }
      el.pos = t; useStore.setState({ currentTime: t }); notePlayerSeek()
    }
    export const getAudioDuration = () => remotePlayer()?.duration() ?? el.dur
    export const getAudioCurrentTime = () => remotePlayer()?.position() ?? el.pos
    export const getAudioTrackId = () => remotePlayer() ? useStore.getState().currentTrack?.id ?? null : el.id
    export const command = (cmd) => {
      const s = useStore.getState()
      if (remotePlayer()) { remotePlayer().skip(cmd); return }
      if (cmd === 'next') s.nextTrack()
      else if (el.pos > 3) seekAudio(0)
      else s.prevTrack()
    }
    globalThis.__command = command
    export const runPlayerCommand = command
    const ended = () => {
      const s = useStore.getState()
      if (s.repeat === 'one') { el.pos = 0; notePlayerSeek(); return }
      if (!s.nextTrack()) s.setIsPlaying(false)
    }
    // The load effect runs a moment after the store moved on.
    export const step = (seconds, now) => {
      const s = useStore.getState()
      if (remotePlayer()) { Object.assign(el, { id: null, pos: 0, dur: 0 }); return }
      if ((s.currentTrack?.id ?? null) !== el.id) {
        Object.assign(el, { id: s.currentTrack?.id ?? null, pos: 0, dur: s.currentTrack?.duration ?? 0, readyAt: now + 100 })
        if (el.id && takeResumeHere(el.id)) el.pos = s.currentTime
      }
      const loading = !!el.id && s.isPlaying && now < el.readyAt
      if (usePlayerLoading.getState().on !== loading) usePlayerLoading.setState({ on: loading })
      if (!s.isPlaying || loading || !el.id || s.radioFmActive) return
      el.pos = Math.min(el.dur, el.pos + seconds)
      useStore.setState({ currentTime: el.pos, progress: el.pos / el.dur })
      if (el.pos >= el.dur) automatically('ended', ended)
    }
  `,
  'store/useStore': `
    import { create } from 'zustand'
    import { createQueueSlice } from './queueSlice'
    export const IS_FLOAT_WINDOW = false
    export const useStore = create((set, get, api) => ({
      ...createQueueSlice(set, get, api),
      account: { id: 1 }, connectDevices: true, currentTrackFull: null, radioFmActive: false, playbackSpeed: 1, preferOgVersion: false,
      volume: globalThis.__volume, sleepTimerEnd: null,
      setVolume: (volume) => { set({ volume }); globalThis.__ls.set('volume', volume) },
      setSleepTimer: (sleepTimerEnd) => set({ sleepTimerEnd }),
      setRadioFmActive: (radioFmActive) => set(radioFmActive ? { radioFmActive, isPlaying: false } : { radioFmActive }),
    }))
  `,
  'store/partyStore': "import { create } from 'zustand'; export const usePartyStore = create(() => ({ party: null }))",
  'lib/windowSync': 'export const runPlayerCommand = (cmd) => globalThis.__command(cmd)',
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
  'lib/appToast': 'export const showAppToast = (text, options) => { globalThis.__toasts.push({ text, ...options }) }',
  'lib/userApi': "export const getToken = () => 'token'; export const trackIdToSongId = (id) => /^jw-\\d+$/.test(id) ? Number(id.slice(3)) : null",
  'lib/apiClient': "export const authedRequest = async () => ({ ticket: 't' })",
  'lib/apiServers': "export const routeUrl = (p) => 'https://api.test/juicewrld' + p",
  'lib/platform': `
    export const shareOrigin = () => 'https://player.test'
    export const IS_ELECTRON = globalThis.__electron
    export const IS_IOS = false
    export const IS_ANDROID = false
  `,
  'lib/versionsApi': 'export const getOwnVersionMeta = async () => null; export const getVersionGroup = async () => []',
  'lib/songPrefs': 'export const hasAnyDefaultVersion = () => false; export const hasAnyExcludedVersion = () => false; export const peekSongPref = () => undefined',
  'lib/versionPrefs': 'export const groupPreferredVersions = () => new Set(); export const groupExcludedVersions = () => new Set(); export const isExcludedVersion = () => false; export const hasVersionLabelIn = () => false',
  'lib/compactGroups': 'export const groupPlaylistBySong = async () => []; export const pickSongVersions = async () => []',
  'lib/persist': 'export const ls = { get: () => undefined, set: (k, v) => globalThis.__ls.set(k, v) }',
  'lib/sessionEditsApi': 'export const hasPlayableSessionEdit = async () => true',
  'store/queuePersistence': 'export const clearQueueSession = () => {}; export const loadQueueSession = () => null; export const watchQueueSession = () => {}',
}

const bundle = esbuild.build({
  stdin: {
    contents: `
      export { useStore } from './store/useStore'
      export { usePartyStore } from './store/partyStore'
      export { useDevicesStore } from './store/devicesStore'
      export { useRemotePlayback } from './lib/remotePlayback'
      export * from './lib/deviceSync'
      export { step, heard, command, seekAudio, getAudioCurrentTime } from './components/Player'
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
const upTo = (n) => Array.from({ length: n }, (_, i) => song(i + 1))
const localFile = { ...song(0), id: 'local-C:/Music/mine.mp3', path: 'C:/Music/mine.mp3', streamUrl: undefined, title: 'Mine' }

class World {
  constructor({ latency = 40 } = {}) {
    this.now = 1_700_000_000_000
    this.timers = new Map()
    this.ids = 0
    this.latency = latency
    this.clients = []
    this.lastAt = 0
    this.reports = 0
    this.queuesSent = 0
    this.restart()
  }

  restart() {
    const old = [...this.devices?.values() ?? []]
    Object.assign(this, { devices: new Map(), active: null, state: null, queue: null })
    for (const d of old) d.socket?.drop()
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
    const loud = this.clients.filter((c) => c.heard())
    assert.ok(loud.length <= 1, `sound on ${loud.map((c) => c.name)}`)
  }

  send(socket, frame) {
    const data = JSON.stringify(frame)
    this.after(() => { if (socket.readyState === 1) socket.onmessage?.({ data }) }, this.latency)
  }

  tell(frame, skip) {
    for (const d of this.devices.values()) if (d.socket && d.id !== skip) this.send(d.socket, frame)
  }

  stamp() {
    this.lastAt = Math.max(this.now, this.lastAt + 1)
    return this.lastAt
  }

  list() {
    return [...this.devices.values()].map(({ id, name, kind, socket }) => ({ id, name, kind, online: !!socket }))
  }

  playback(type = 'playback') {
    return { type, devices: this.list(), active: this.active, state: this.state, queue: this.queue }
  }

  gone(id) {
    this.devices.delete(id)
    if (this.active === id) {
      Object.assign(this, { active: null, state: null, queue: null })
      this.tell(this.playback())
    } else this.tell({ type: 'devices', devices: this.list() })
  }

  dropped(socket) {
    const d = this.devices.get(socket.device)
    if (!d || d.socket !== socket) return
    d.socket = null
    d.expiry = this.after(() => { if (this.devices.get(d.id) === d && !d.socket) this.gone(d.id) }, 20_000)
    this.tell({ type: 'devices', devices: this.list() })
  }

  receive(socket, frame) {
    if (frame.type === 'ping') { this.send(socket, { type: 'pong', t: frame.t, server: this.now }); return }
    if (frame.type === 'auth') {
      const { id, name, kind } = frame.device
      const d = this.devices.get(id) ?? { id }
      this.timers.delete(d.expiry)
      Object.assign(d, { name, kind, socket })
      this.devices.set(id, d)
      socket.device = id
      this.send(socket, { ...this.playback('welcome'), you: id })
      this.tell({ type: 'devices', devices: this.list() }, id)
      return
    }
    const me = socket.device
    if (!me || !this.devices.has(me)) return
    switch (frame.type) {
      case 'report': {
        const mine = this.active === me
        if (!mine && !frame.claim) { this.send(socket, this.playback()); return }
        const { type: _t, claim: _c, queue, index, ...state } = frame
        state.at = this.stamp()
        if (queue) this.queue = queue
        else if (!mine) this.queue = null
        else if (this.queue && index >= 0 && index < this.queue.tracks.length) this.queue = { ...this.queue, index }
        state.index = this.queue?.index ?? -1
        this.reports++
        if (queue) this.queuesSent++
        this.state = state
        this.active = me
        this.tell(mine ? { type: 'report', state, ...(queue ? { queue } : {}) } : this.playback(), me)
        this.send(socket, { type: 'report.ok', active: this.active, at: state.at })
        break
      }
      case 'command': {
        const active = this.devices.get(this.active)
        if (!active || active.id === me) { this.send(socket, this.playback()); return }
        if (!active.socket) { this.send(socket, { type: 'error', code: 'away', detail: 'PC isn’t answering.' }); return }
        const { type: _t, ...command } = frame
        const at = this.stamp()
        this.send(socket, { type: 'command.ok', at })
        this.send(active.socket, { type: 'command', at, from: me, command })
        break
      }
      case 'transfer': {
        const to = this.devices.get(frame.to)
        if (!to?.socket) { this.send(socket, { type: 'error', code: 'away', detail: 'That device isn’t connected.' }); return }
        if (to.id === this.active) return
        if (!this.state?.track) { this.send(socket, { type: 'error', code: 'nothing', detail: 'Nothing is playing to move.' }); return }
        const gone = this.state.playing ? (this.now - this.state.at) / 1000 * this.state.speed : 0
        this.state = { ...this.state, position: this.state.position + gone, at: this.stamp() }
        this.active = to.id
        this.send(to.socket, this.playback('take'))
        this.tell(this.playback(), to.id)
        break
      }
      case 'leave': this.gone(me); break
    }
  }

  /** `touched` false: a web page nobody has clicked yet. `before` runs on
   *  the player before it connects. */
  async client(name, { volume = 0.8, touched = true, before } = {}) {
    const world = this
    const stores = [new Map(), new Map()]
    const storage = (m) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) })
    stores[1].set('connect:deviceName', name)
    const c = { name, offline: false }
    class FakeDate extends Date { static now() { return world.now } }
    class FakeSocket {
      static OPEN = 1
      constructor() {
        this.readyState = 0
        c.socket = this
        world.after(() => {
          if (c.offline) { this.drop(); return }
          this.readyState = 1
          this.onopen?.()
        }, world.latency)
      }
      send(text) {
        const frame = JSON.parse(text)
        world.after(() => { if (this.readyState === 1 || frame.type === 'leave') world.receive(this, frame) }, world.latency)
      }
      close() { this.readyState = 3 }
      drop() {
        if (this.readyState === 3) return
        this.readyState = 3
        world.dropped(this)
        this.onclose?.()
      }
    }
    const env = {
      console, URL, URLSearchParams, Math, JSON, queueMicrotask, AbortController, crypto: globalThis.crypto, Uint8Array, Date: FakeDate, WebSocket: FakeSocket,
      navigator: { userAgent: 'Windows Chrome/1', userActivation: { hasBeenActive: touched } },
      setTimeout: (fn, ms) => world.after(fn, ms), clearTimeout: (id) => world.timers.delete(id),
      setInterval: (fn, ms) => world.after(fn, ms, ms), clearInterval: (id) => world.timers.delete(id),
      sessionStorage: storage(stores[0]), localStorage: storage(stores[1]),
      document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
      window: { location: { search: '' }, addEventListener() {}, removeEventListener() {} },
      module: { exports: {} }, __toasts: [], __ls: new Map([['volume', volume]]), __volume: volume, __electron: name === 'PC', __song: (n) => song(n),
    }
    env.exports = env.module.exports
    vm.runInNewContext(await bundle, env)
    const api = env.module.exports
    const state = () => api.useStore.getState()
    Object.assign(c, {}, Object.fromEntries(Object.keys(api).map((k) => [k, api[k]])), { env, toasts: env.__toasts, saved: env.__ls })
    Object.defineProperties(c, {
      s: { get: state },
      d: { get: () => api.useDevicesStore.getState() },
      id: { get: () => api.useDevicesStore.getState().me },
      remote: { get: () => api.useRemotePlayback.getState().on },
      shows: { get: () => `${state().isPlaying ? '' : 'paused '}${state().currentTrack?.id}` },
      upNext: { get: () => Array.from(state().queue.slice(state().queueIndex + 1), (t) => Number(t.id.slice(3)) || t.id) },
      pos: { get: () => api.getAudioCurrentTime() },
    })
    before?.(c)
    c.stop = c.startDeviceSync()
    this.clients.push(c)
    await this.run(1)
    return c
  }
}

const near = (a, b, within = 0.35) => assert.ok(Math.abs(a - b) < within, `${a} is not near ${b}`)

async function pcAndPhone(options) {
  const w = new World(options)
  const pc = await w.client('PC', { volume: 0.8 })
  pc.s.playTrack(song(1), songs(1, 2, 3, 4), null, 'playlist')
  await w.run(5)
  const phone = await w.client('Phone', { volume: 0.3 })
  return { w, pc, phone }
}

test('opening a second device shows what the first one plays', async () => {
  const { w, pc, phone } = await pcAndPhone()
  assert.equal(phone.remote, true)
  assert.equal(phone.shows, 'jw-1')
  assert.deepEqual(phone.upNext, [2, 3, 4])
  near(phone.pos, pc.pos)
  near(phone.s.currentTime, pc.pos)
  assert.equal(phone.s.volume, 0.8)
  await w.run(10)
  near(phone.s.currentTime, pc.pos)
  assert.equal(phone.heard(), null)
  // The next song starts by itself, on both.
  await w.run(LENGTH - 10)
  assert.equal(pc.shows, 'jw-2')
  assert.equal(phone.shows, 'jw-2')
  near(phone.pos, pc.pos)
  assert.deepEqual(phone.upNext, [3, 4])
})

test('the second device pauses, seeks, skips and changes the sound of the first', async () => {
  const { w, pc, phone } = await pcAndPhone()
  phone.s.setIsPlaying(false)
  assert.equal(phone.shows, 'paused jw-1')
  await w.run(0.5)
  assert.equal(pc.shows, 'paused jw-1')
  near(phone.pos, pc.pos)
  phone.s.setIsPlaying(true)
  phone.seekAudio(20)
  near(phone.pos, 20)
  await w.run(0.5)
  assert.equal(pc.shows, 'jw-1')
  near(pc.pos, 20.4)
  near(phone.pos, pc.pos)
  phone.command('next')
  assert.equal(phone.shows, 'jw-2')
  await w.run(0.5)
  assert.equal(pc.shows, 'jw-2')
  assert.equal(phone.shows, 'jw-2')
  phone.command('previous')
  await w.run(0.5)
  assert.equal(pc.shows, 'jw-1')
  phone.s.setVolume(0.5)
  phone.s.setRepeat('all')
  await w.run(0.5)
  assert.equal(pc.s.volume, 0.5)
  assert.equal(pc.s.repeat, 'all')
  // The phone's own level is the one it keeps.
  assert.equal(phone.saved.get('volume'), 0.3)
  assert.equal(pc.heard(), 'jw-1')
})

test('playing something on the second device plays it on the first', async () => {
  const { w, pc, phone } = await pcAndPhone()
  phone.s.playTrack(song(12), songs(11, 12, 13), null, 'playlist')
  assert.equal(phone.shows, 'jw-12')
  await w.run(1)
  assert.equal(pc.heard(), 'jw-12')
  assert.equal(phone.heard(), null)
  assert.equal(phone.shows, 'jw-12')
  assert.deepEqual(pc.upNext, [13])
  assert.deepEqual(phone.upNext, [13])
  assert.equal(pc.s.queueIndex, 1)
  // Again, from the top.
  await w.run(5)
  phone.s.playTrack(song(12), songs(11, 12, 13), null, 'playlist')
  await w.run(0.5)
  assert.ok(pc.pos < 1, `${pc.pos}`)
})

test('the queue can be changed from either side', async () => {
  const { w, pc, phone } = await pcAndPhone()
  phone.s.addToQueue(song(9))
  phone.s.playNext(song(8))
  await w.run(1)
  assert.deepEqual(pc.upNext, [8, 2, 3, 4, 9])
  assert.deepEqual(phone.upNext, [8, 2, 3, 4, 9])
  pc.s.removeFromQueue(2)
  await w.run(1)
  assert.deepEqual(phone.upNext, [8, 3, 4, 9])
  phone.s.jumpToTrack(phone.s.queue[3], 3)
  await w.run(1)
  assert.equal(pc.shows, 'jw-4')
  assert.deepEqual(pc.upNext, [9])
  assert.equal(pc.s.queueIndex, 3)
  phone.s.toggleShuffle()
  await w.run(0.5)
  assert.equal(pc.s.shuffle, true)
  assert.equal(phone.s.shuffle, true)
})

test('playback moves to the second device where it was, and back', async () => {
  const { w, pc, phone } = await pcAndPhone()
  const at = pc.pos
  phone.movePlayback(phone.id)
  await w.run(1)
  assert.equal(phone.remote, false)
  assert.equal(pc.remote, true)
  assert.equal(phone.heard(), 'jw-1')
  near(phone.pos, at + 1, 0.6)
  near(pc.pos, phone.pos)
  assert.equal(phone.s.volume, 0.3)
  assert.deepEqual(phone.upNext, [2, 3, 4])
  // Sent from the device that plays, too.
  phone.movePlayback(pc.id)
  await w.run(1)
  assert.equal(pc.heard(), 'jw-1')
  assert.equal(phone.remote, true)
  assert.equal(pc.s.volume, 0.8)
  near(phone.pos, pc.pos)
})

test('a paused song moves paused', async () => {
  const { w, pc, phone } = await pcAndPhone()
  pc.s.setIsPlaying(false)
  await w.run(1)
  phone.movePlayback(phone.id)
  await w.run(1)
  assert.equal(phone.shows, 'paused jw-1')
  near(phone.pos, pc.pos)
  phone.s.setIsPlaying(true)
  await w.run(1)
  assert.equal(phone.heard(), 'jw-1')
  assert.ok(phone.pos > 5)
})

test('a long queue is sent in parts and goes on past them', async () => {
  const w = new World()
  const pc = await w.client('PC')
  pc.s.playTrack(song(1), upTo(700), null, 'playlist')
  await w.run(2)
  const phone = await w.client('Phone')
  assert.equal(phone.s.queue.length, 300)
  const before = w.queuesSent
  for (let i = 0; i < 3; i++) { phone.command('next'); await w.run(1) }
  assert.equal(pc.shows, 'jw-4')
  assert.equal(w.queuesSent, before, 'skipping within the part sends no list')
  phone.s.jumpToTrack(phone.s.queue[290], 290)
  await w.run(1)
  assert.equal(pc.shows, 'jw-291')
  assert.equal(pc.s.queue.length, 700, 'the first device kept its whole queue')
  assert.equal(phone.shows, 'jw-291')
  assert.equal(phone.upNext[0], 292)
  assert.ok(phone.upNext.length > 200)
  // Changing what's shown leaves the rest alone.
  phone.s.playNext(song(999))
  await w.run(1)
  assert.equal(pc.upNext[0], 999)
  assert.equal(pc.s.queue.length, 701)
})

test('a file only the first device has is shown, controlled, and stays there', async () => {
  const w = new World()
  const pc = await w.client('PC')
  pc.s.playTrack(localFile, [localFile, song(2)], null, 'playlist')
  await w.run(2)
  const phone = await w.client('Phone')
  assert.equal(phone.s.currentTrack.title, 'Mine')
  assert.ok(!JSON.stringify(w.queue).includes('C:/Music'), 'no path leaves the device')
  phone.s.setIsPlaying(false)
  await w.run(0.5)
  assert.equal(pc.s.isPlaying, false)
  phone.s.setIsPlaying(true)
  phone.command('next')
  await w.run(0.5)
  assert.equal(pc.heard(), 'jw-2')
  phone.command('previous')
  await w.run(0.5)
  assert.equal(pc.heard(), localFile.id)
  // The first device closes: nothing unplayable is left behind here.
  w.clients = [phone]
  pc.stop()
  await w.run(1)
  assert.equal(phone.remote, false)
  assert.deepEqual(Array.from(phone.s.queue, (t) => t.id), ['jw-2'])
})

test('a file only the second device has plays there', async () => {
  const { w, pc, phone } = await pcAndPhone()
  phone.s.playTrack(localFile, [localFile], null, 'playlist')
  await w.run(1)
  assert.equal(phone.heard(), localFile.id)
  assert.equal(pc.remote, true)
  assert.equal(pc.s.currentTrack.title, 'Mine')
})

test('quick taps on the second device settle without jumping back', async () => {
  const { w, pc, phone } = await pcAndPhone({ latency: 150 })
  const seen = []
  phone.useStore.subscribe((s, p) => { if (s.currentTrack?.id !== p.currentTrack?.id) seen.push(s.currentTrack.id) })
  for (let i = 0; i < 3; i++) { phone.command('next'); await w.run(0.1) }
  await w.run(2)
  assert.deepEqual(seen, ['jw-2', 'jw-3', 'jw-4'])
  assert.equal(pc.shows, 'jw-4')
  for (const on of [false, true, false]) { phone.s.setIsPlaying(on); await w.run(0.06) }
  await w.run(1)
  assert.equal(pc.s.isPlaying, false)
  assert.equal(phone.s.isPlaying, false)
})

test('the first device going away leaves the song here, paused', async () => {
  const { w, pc, phone } = await pcAndPhone()
  w.clients = [phone]
  pc.stop()
  await w.run(1)
  assert.equal(phone.remote, false)
  assert.equal(phone.shows, 'paused jw-1')
  const at = phone.s.currentTime
  assert.ok(at > 5)
  phone.s.setIsPlaying(true)
  await w.run(1)
  assert.equal(phone.heard(), 'jw-1')
  near(phone.pos, at + 1, 0.5)
  assert.equal(phone.d.active, phone.id)
  assert.equal(phone.s.volume, 0.3)
})

test('a dropped connection and a restarted server change nothing', async () => {
  const { w, pc, phone } = await pcAndPhone()
  phone.socket.drop()
  await w.run(4)
  assert.equal(phone.remote, true)
  near(phone.pos, pc.pos)
  pc.socket.drop()
  await w.run(4)
  assert.equal(pc.heard(), 'jw-1')
  assert.equal(phone.remote, true)
  w.restart()
  await w.run(4)
  assert.equal(pc.heard(), 'jw-1')
  assert.equal(phone.remote, true)
  assert.equal(phone.d.active, pc.id)
  near(phone.pos, pc.pos)
})

test('offline, the song on screen can carry on here', async () => {
  const { w, pc, phone } = await pcAndPhone()
  pc.s.setIsPlaying(false)
  await w.run(0.5)
  phone.offline = true
  phone.socket.drop()
  phone.movePlayback(phone.id)
  await w.run(2)
  assert.equal(phone.heard(), 'jw-1')
  phone.offline = false
  await w.run(6)
  assert.equal(phone.heard(), 'jw-1')
  assert.equal(phone.d.active, phone.id)
  assert.equal(pc.remote, true)
})

test('a page nobody clicked yet asks for a click', async () => {
  const w = new World()
  const pc = await w.client('PC')
  pc.s.playTrack(song(1), songs(1, 2), null, 'playlist')
  await w.run(2)
  const web = await w.client('Web', { touched: false })
  pc.movePlayback(web.id)
  await w.run(1)
  assert.equal(web.shows, 'paused jw-1')
  assert.equal(pc.remote, true)
  assert.equal(web.toasts.at(-1).action.label, 'Play')
  web.env.navigator.userActivation.hasBeenActive = true
  web.toasts.at(-1).action.onClick()
  await w.run(1)
  assert.equal(web.heard(), 'jw-1')
  assert.ok(web.pos > 2)
})

test('a device with a party or 999 FM on keeps to itself', async () => {
  const { w, pc, phone } = await pcAndPhone()
  phone.usePartyStore.setState({ party: { code: 'ABCDEF' } })
  await w.run(1)
  assert.equal(phone.remote, false)
  assert.equal(pc.heard(), 'jw-1')
  phone.usePartyStore.setState({ party: null })
  await w.run(1)
  assert.equal(phone.remote, true)
  phone.s.setRadioFmActive(true)
  await w.run(1)
  assert.equal(phone.remote, false)
  assert.equal(pc.s.isPlaying, false, 'the other device stops under the radio')
  phone.s.setRadioFmActive(false)
  await w.run(1)
  assert.equal(phone.remote, true)
  assert.equal(phone.shows, 'paused jw-1')
})

test('two devices already playing when they meet: the newcomer keeps playing', async () => {
  const w = new World()
  const pc = await w.client('PC')
  pc.s.playTrack(song(1), songs(1, 2), null, 'playlist')
  await w.run(2)
  const phone = await w.client('Phone', { before: (c) => c.s.playTrack(song(5), songs(5, 6), null, 'playlist') })
  await w.run(1)
  assert.equal(phone.heard(), 'jw-5')
  assert.equal(pc.remote, true)
  assert.equal(pc.shows, 'jw-5')
  assert.equal(pc.toasts.at(-1).text, 'Now playing on Phone.')
})

test('switching it off leaves the player alone', async () => {
  const { w, pc, phone } = await pcAndPhone()
  phone.useStore.setState({ connectDevices: false })
  await w.run(1)
  assert.equal(phone.remote, false)
  assert.equal(phone.shows, 'paused jw-1')
  assert.equal(phone.d.status, 'off')
  assert.equal(pc.heard(), 'jw-1')
  assert.equal(pc.d.devices.length, 1)
})

test('playing on and on sends few reports', async () => {
  const { w } = await pcAndPhone()
  const before = w.reports
  await w.run(LENGTH * 3)
  assert.ok(w.reports - before < 16, `${w.reports - before}`)
})
