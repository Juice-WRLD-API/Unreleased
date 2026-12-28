// Lyric clips: a few lines of a song as a vertical video in JWA Lyrics. The main window sends what goes in one
// (src/renderer/src/lib/lyricClip.ts); a hidden window draws it (desktop/pages/clip.ts), stepped on a frame at a time
// from here, each one pictured and handed to ffmpeg with the sound. So it comes out whole on any computer, only sooner
// on a fast one. One at a time.
const { BrowserWindow, dialog, ipcMain } = require('electron')
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')

/** The most a clip may be: a page that asks for more is wrong. */
const MOST = { seconds: 65, width: 2160, height: 3840, fps: 60 }
/** A page that hasn't come up, gone through its rehearsal or drawn a frame in this long never will. */
const LOAD_MS = 30000, REHEARSE_MS = 180000, FRAME_MS = 20000
/** The rows under the picture where the page marks each frame: all red, all green or all blue in turn (pages/clip.ts). */
const MARK_ROWS = 2
/** A frame that's pictured before it's drawn is pictured again, this often at most. */
const TRIES = 60
/** How much of the bar the rehearsal takes; the frames are the rest. */
const REHEARSAL = 0.15
/** A clip left behind by a run that ended badly goes after this long. */
const STALE_MS = 24 * 60 * 60 * 1000

/** What's wrong with a job, or null. */
function badJob(job, wav) {
  if (!job || typeof job !== 'object' || !(wav instanceof Uint8Array) || !wav.length) return 'Nothing to make a clip of'
  const { from, to, width, height, fps } = job
  if (![from, to, width, height, fps].every(Number.isFinite) || !(to > from) || to - from > MOST.seconds) return 'That stretch of the song is no good'
  if (width < 2 || height < 2 || width % 2 || height % 2 || width > MOST.width || height > MOST.height || fps < 1 || fps > MOST.fps) return 'That size is no good'
  return null
}

/** ffmpeg's arguments for frames piped in as raw pictures and the sound from a file. The sound comes in and goes out
 *  over a moment, as it's cut out of the middle of a song. */
function encoderArgs({ width, height, fps, seconds, wav, out }) {
  const fade = Math.min(0.6, seconds / 4)
  return ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0',
    '-i', wav,
    '-map', '0:v', '-map', '1:a',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-maxrate', '14M', '-bufsize', '28M',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-af', `afade=t=in:d=0.12,afade=t=out:st=${(seconds - fade).toFixed(3)}:d=${fade.toFixed(3)}`,
    '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out]
}

/** A file name the disk takes. */
function clipFileName(name) {
  const clean = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120)
  return `${clean || 'Lyric clip'}.mp4`
}

/** Which mark a picture wears: 0 for red, 1 for green, 2 for blue. `raw` is its BGRA bytes, mark and all. */
function markOf(raw, width, height) {
  const at = (width * height + (width >> 1)) * 4, rgb = [raw[at + 2], raw[at + 1], raw[at]]
  return rgb.indexOf(Math.max(...rgb))
}

/** `work`, or an error saying `what` once it has taken `ms`. */
function within(work, ms, what) {
  let timer
  const late = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(what)), ms) })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * @param {{ pageUrl: () => string, tempDir: () => string, videosDir: () => string,
 *   ffmpeg: (onProgress: (percent: number) => void) => Promise<string>, log: (...args: unknown[]) => void }} options
 */
function createLyricClips({ pageUrl, tempDir, videosDir, ffmpeg, log }) {
  /** @typedef {{ sender: Electron.WebContents, job: any, win: Electron.BrowserWindow | null, child: import('child_process').ChildProcess | null, stopped: boolean, stop: () => void, onRehearsed: (share: number) => void }} Turn */
  /** @type {Turn | null} */
  let making = null
  /** The clips made since the start, still in the temp folder, each with a small picture of itself to be dragged by. */
  /** @type {Map<string, Electron.NativeImage>} */
  const made = new Map()
  let swept = false

  const dir = () => {
    const d = path.join(tempDir(), 'unreleased-lyric-clips')
    fs.mkdirSync(d, { recursive: true })
    return d
  }
  const remove = (file) => { try { fs.unlinkSync(file) } catch { /* gone, or still open somewhere: the next sweep */ } made.delete(file) }
  /** Ours alone, left by a run that never got to. */
  function sweep(folder) {
    if (swept) return
    swept = true
    for (const name of fs.readdirSync(folder)) {
      if (!/^clip-\d+\.(mp4|wav)$/.test(name)) continue
      const file = path.join(folder, name)
      try { if (Date.now() - fs.statSync(file).mtimeMs > STALE_MS) fs.unlinkSync(file) } catch { /* another time */ }
    }
  }

  function openPage(job) {
    const win = new BrowserWindow({
      show: false, width: job.width, height: job.height + MARK_ROWS, useContentSize: true, frame: false, skipTaskbar: true, enableLargerThanScreen: true, backgroundColor: '#000000',
      webPreferences: {
        // Drawn at its own size whatever the screen's scale is, and with no window to be seen in.
        offscreen: /** @type {any} */ ({ deviceScaleFactor: 1 }), backgroundThrottling: false,
        preload: path.join(__dirname, 'clipPreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      },
    })
    // A window is made no bigger than the screen; asked again, it is.
    win.setContentSize(job.width, job.height + MARK_ROWS)
    win.webContents.setAudioMuted(true)
    win.webContents.setFrameRate(240)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    return win
  }

  async function make(turn, job, wav, tell) {
    const encoder = await ffmpeg((percent) => tell('encoder', Math.min(Math.max(percent || 0, 0), 100) / 100))
    if (turn.stopped) return null
    const folder = dir()
    sweep(folder)
    // The last one made goes: it was saved, or it wasn't wanted.
    for (const file of made.keys()) remove(file)
    const stem = path.join(folder, `clip-${Date.now()}`), sound = `${stem}.wav`, out = `${stem}.mp4`
    const seconds = job.to - job.from
    fs.writeFileSync(sound, wav)
    let whole = false
    try {
      const win = turn.win = openPage(job)
      const page = win.webContents
      const gone = new Promise((_, fail) => {
        page.once('render-process-gone', (_event, details) => fail(new Error(`The clip's page stopped (${details.reason})`)))
        win.once('closed', () => fail(new Error('The clip was stopped')))
      })
      gone.catch(() => {})
      const wait = (work, ms, what) => within(Promise.race([work, gone]), ms, what)
      tell('drawing', 0)
      await wait(win.loadURL(pageUrl()), LOAD_MS, 'The clip\'s page didn\'t open')
      // The page's own clock moves everything on, so the browser's stands still; and a clip moves, whatever this
      // computer is set to.
      page.debugger.attach('1.3')
      await page.debugger.sendCommand('Animation.enable')
      await page.debugger.sendCommand('Animation.setPlaybackRate', { playbackRate: 0 })
      await page.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
      turn.onRehearsed = (share) => tell('drawing', REHEARSAL * share)
      const frames = await wait(page.executeJavaScript('lyricClip.ready()'), REHEARSE_MS, 'The clip took too long to set out')

      const child = turn.child = spawn(encoder, encoderArgs({ ...job, seconds, wav: sound, out }), { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
      let said = '', /** @type {number | null} */ code = null
      /** @type {Electron.NativeImage | null} */
      let icon = null
      child.stderr.on('data', (d) => { said = (said + d).slice(-4000) })
      const ended = new Promise((done) => {
        child.once('error', (e) => { said ||= e.message; code = -1; done(null) })
        child.once('close', (c) => { code = c ?? -1; done(null) })
      })
      child.stdin.on('error', () => {})
      const { width, height } = job, bytes = width * height * 4, marked = width * (height + MARK_ROWS) * 4
      for (let i = 0; i < frames && code == null && !turn.stopped; i++) {
        const mark = await wait(page.executeJavaScript('lyricClip.next()'), FRAME_MS, 'A frame took too long to draw')
        /** @type {Electron.NativeImage} */
        let picture
        /** @type {Buffer} */
        let raw
        for (let n = 0; ; n++) {
          picture = await wait(page.capturePage(), FRAME_MS, 'A frame took too long to draw')
          raw = picture.toBitmap()
          if (raw.length !== marked) raw = picture.resize({ width, height: height + MARK_ROWS, quality: 'best' }).toBitmap()
          if (raw.length !== marked) throw new Error('A frame came out the wrong size')
          if (markOf(raw, width, height) === mark || n >= TRIES) break
          await new Promise((go) => setTimeout(go, 4))
        }
        if (i === frames >> 1) icon = picture.resize({ width: 72 })
        // Waits for ffmpeg when it's behind, rather than piling the frames up.
        if (!child.stdin.write(raw.subarray(0, bytes))) await Promise.race([new Promise((go) => child.stdin.once('drain', go)), ended])
        tell('drawing', REHEARSAL + (1 - REHEARSAL) * ((i + 1) / frames))
      }
      if (turn.stopped) return null
      child.stdin.end()
      tell('finishing', 1)
      await ended
      if (code !== 0) throw new Error(said.trim().split('\n').pop() || `ffmpeg exited with ${code}`)
      whole = true
      if (icon) made.set(out, icon)
      return { path: out, seconds, bytes: fs.statSync(out).size }
    } finally {
      const { win, child } = turn
      turn.win = turn.child = null
      if (child && child.exitCode == null) {
        // The file can only go once ffmpeg has let go of it.
        await new Promise((done) => { child.once('close', done); child.kill(); setTimeout(done, 3000) })
      }
      if (win && !win.isDestroyed()) win.destroy()
      try { fs.unlinkSync(sound) } catch { /* the next sweep */ }
      if (!whole) remove(out)
    }
  }

  ipcMain.handle('lyric-clip:job', (event) => (making?.win && event.sender === making.win.webContents ? making.job : null))
  ipcMain.on('lyric-clip:rehearsed', (event, share) => { if (making?.win && event.sender === making.win.webContents) making.onRehearsed(Math.min(Math.max(Number(share) || 0, 0), 1)) })

  ipcMain.handle('lyric-clip-make', async (event, { job, wav } = {}) => {
    const bad = badJob(job, wav)
    if (bad) return { error: bad }
    if (making) return { error: 'Another clip is still being made' }
    const { sender } = event
    /** @type {Turn} */
    const turn = {
      sender, job, win: null, child: null, stopped: false, onRehearsed: () => {},
      stop: () => {
        turn.stopped = true
        if (turn.win && !turn.win.isDestroyed()) turn.win.destroy()
        turn.child?.kill()
      },
    }
    making = turn
    sender.once('destroyed', turn.stop)
    let last = ''
    const tell = (stage, share) => {
      const now = `${stage} ${Math.floor(share * 200)}`
      if (now === last || turn.stopped || sender.isDestroyed()) return
      last = now
      sender.send('lyric-clip-progress', { stage, share })
    }
    try {
      return (await make(turn, job, wav, tell)) ?? { canceled: true }
    } catch (e) {
      if (turn.stopped) return { canceled: true }
      log('Lyric clip failed:', e.message)
      return { error: e.message || 'The clip could not be made' }
    } finally {
      if (!sender.isDestroyed()) sender.removeListener('destroyed', turn.stop)
      making = null
    }
  })
  ipcMain.handle('lyric-clip-cancel', (event) => { if (making?.sender === event.sender) making.stop() })

  /** Copies the clip out of the temp folder: to `to`, or where the reader picks. */
  ipcMain.handle('lyric-clip-save', async (event, { path: from, name } = {}) => {
    if (!made.has(from)) return { error: 'That clip is gone. Make it again.' }
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = { title: 'Save lyric clip', defaultPath: path.join(videosDir(), clipFileName(name)), filters: [{ name: 'MP4 video', extensions: ['mp4'] }] }
    const picked = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options))
    if (picked.canceled || !picked.filePath) return { canceled: true }
    try {
      await fs.promises.copyFile(from, picked.filePath)
      return { path: picked.filePath }
    } catch (e) {
      return { error: `Could not save the clip: ${e.message}` }
    }
  })
  /** Dragged out of the app: into a chat, a folder, an editor. */
  ipcMain.on('lyric-clip-drag', (event, file) => {
    const icon = made.get(file)
    if (icon) event.sender.startDrag({ file, icon })
  })

  return {
    /** The app is closing: nothing goes on being made, and nothing is left behind. */
    end: () => { making?.stop(); for (const file of made.keys()) remove(file) },
  }
}

module.exports = { createLyricClips, encoderArgs, clipFileName, badJob, markOf }
