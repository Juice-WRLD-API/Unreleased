// What right-clicking the app's taskbar icon offers (Windows). Each entry
// starts the exe again with `--task=<name>`; the copy already running gets
// that through 'second-instance' and does it (runTask in main.js).

const TASKS = [
  { name: 'play-pause', title: 'Play or pause', description: 'Play or pause the song that is on' },
  { name: 'next', title: 'Next song', description: 'Skip to the next song' },
  { name: 'previous', title: 'Previous song', description: 'Go back a song' },
  { name: 'quick-open', title: 'Search', description: 'Find a song, a page or a setting' },
  { name: 'mini-player', title: 'Mini player', description: 'Open the mini player' },
]

/** The entries as app.setUserTasks takes them. */
function userTasks(exe) {
  return TASKS.map(({ name, title, description }) => ({
    program: exe, arguments: `--task=${name}`, iconPath: exe, iconIndex: 0, title, description,
  }))
}

/** The task a command line asks for, or null. Any program can start the exe, so only the names above count. */
function taskFrom(argv) {
  for (const arg of Array.isArray(argv) ? argv : []) {
    const m = /^--task=([a-z-]+)$/.exec(String(arg))
    if (m && TASKS.some((t) => t.name === m[1])) return m[1]
  }
  return null
}

module.exports = { TASKS, userTasks, taskFrom }
