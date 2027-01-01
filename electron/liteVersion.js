// Unreleased Lite (r-released/): a small native player for Windows, shipped as
// resources/r-released.exe and built into build/lite by scripts/build-lite.mjs.
//
// With the Lite version on (appSettings.liteVersion), main.js starts it in
// place of the app's own window at every launch and quits. Unreleased stays what
// the shortcuts open, so updates still arrive through it. Lite gets back with
// `Unreleased.exe --full-version`, which turns the setting off.

const childProcess = require('child_process')
const fs = require('fs')
const path = require('path')
const { createVerifier } = require('./websiteLogin')

const EXE = 'r-released.exe'
const FULL_VERSION = '--full-version'
/** Still running after this long counts as started. */
const STAYS_UP_MS = 1500
/** How long Lite may take to read its sign-in code, or to answer --activate. */
const ANSWER_MS = 10 * 1000

/** Lite asks for the full app this way. */
function asksForFull(argv) {
  return Array.isArray(argv) && argv.includes(FULL_VERSION)
}

/**
 * @param {{
 *   exe: string | null, appPath?: string | null,
 *   spawn?: (command: string, args: string[], options: import('child_process').SpawnOptions) => import('child_process').ChildProcess,
 *   exists?: (path: string) => boolean,
 *   staysUpMs?: number, answerMs?: number,
 * }} options `appPath` is the exe Lite goes back to; without one it offers no way back (a dev run).
 */
function createLite({ exe, appPath = null, spawn = childProcess.spawn, exists = fs.existsSync, staysUpMs = STAYS_UP_MS, answerMs = ANSWER_MS }) {
  /** @type {string | null} */
  let verifier = null

  const available = () => !!exe && exists(exe)

  /** What the server ties a one-time sign-in code to. The secret half stays here until start(). */
  function challenge() {
    const made = createVerifier()
    verifier = made.verifier
    return made.challenge
  }

  /** True when Lite was already running and came forward. */
  function bringForward() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), answerMs)
      const done = (found) => { clearTimeout(timer); resolve(found) }
      try {
        const child = spawn(String(exe), ['--activate'], { stdio: 'ignore' })
        child.once('error', () => done(false))
        child.once('exit', (code) => done(code === 0))
      } catch { done(false) }
    })
  }

  /**
   * Starts Lite, signed in when there is a `code` for the last challenge().
   * Resolves once it is up and has the code; rejects when it doesn't start.
   * @param {string | null} [code]
   * @returns {Promise<void>}
   */
  function start(code = null) {
    const login = code && verifier ? JSON.stringify({ code, verifier }) : null
    verifier = null
    return new Promise((resolve, reject) => {
      if (!available()) return reject(new Error('The Lite version is missing from this install'))
      const args = [...(appPath ? [`--unreleased=${appPath}`] : []), ...(login ? ['--handoff'] : [])]
      const child = spawn(String(exe), args, {
        cwd: path.dirname(String(exe)),
        detached: true,
        stdio: [login ? 'pipe' : 'ignore', 'ignore', 'ignore'],
      })
      /** @type {NodeJS.Timeout[]} */
      const timers = []
      const settle = (error) => {
        timers.forEach(clearTimeout)
        child.removeAllListeners('exit')
        if (error) reject(error)
        else { child.unref(); resolve() }
      }
      child.once('error', settle)
      // 0 is a copy that found another one running and brought that forward.
      child.once('exit', (exitCode) => settle(exitCode === 0 ? null : new Error(`The Lite version closed right away (${exitCode})`)))
      const up = new Promise((done) => { timers.push(setTimeout(done, staysUpMs)) })
      // Over stdin, not as an argument: those show in any task manager. Quitting
      // before it is read would take the code away with the pipe.
      const handedOver = new Promise((done) => {
        if (!login || !child.stdin) return done(undefined)
        timers.push(setTimeout(done, answerMs))
        child.stdin.on('error', done)
        child.stdin.end(login, () => done(undefined))
      })
      void Promise.all([up, handedOver]).then(() => settle(null))
    })
  }

  return { available, challenge, bringForward, start }
}

/** Where this copy of the app keeps Lite; null where there is none to keep. */
function litePath({ platform = process.platform, packaged, resources, root }) {
  if (platform !== 'win32') return null
  return packaged ? path.join(resources, EXE) : path.join(root, 'build', 'lite', EXE)
}

module.exports = { createLite, litePath, asksForFull, FULL_VERSION }
