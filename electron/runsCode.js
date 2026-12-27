// Which files run code of their own when they're opened with their default app. The renderer may ask for any file to be
// opened (the Local Files browser), and must not get one of these started: it could have written the file itself.
const path = require('node:path')

const RUNS_CODE = new Set([
  // Windows
  '.exe', '.com', '.scr', '.pif', '.cpl', '.bat', '.cmd', '.msi', '.msp', '.mst', '.msix', '.msixbundle', '.appx',
  '.appxbundle', '.appinstaller', '.application', '.appref-ms', '.gadget', '.ps1', '.ps1xml', '.psm1', '.psd1', '.psc1',
  '.vb', '.vbs', '.vbe', '.js', '.jse', '.ws', '.wsf', '.wsh', '.wsc', '.sct', '.hta', '.chm', '.hlp', '.msc', '.inf',
  '.reg', '.lnk', '.url', '.scf', '.settingcontent-ms', '.library-ms', '.search-ms', '.searchconnector-ms', '.diagcab',
  // macOS and Linux
  '.sh', '.bash', '.zsh', '.csh', '.command', '.tool', '.terminal', '.app', '.pkg', '.mpkg', '.dmg', '.workflow',
  '.action', '.scpt', '.applescript', '.fileloc', '.inetloc', '.desktop', '.appimage', '.run', '.deb', '.rpm', '.apk',
  '.flatpakref', '.snap',
  // Anywhere
  '.jar', '.jnlp', '.py', '.pyw', '.pyz', '.pl', '.rb',
])

/** @param {unknown} file */
function runsCode(file) {
  // Windows drops dots and spaces off a name's end and reads "name:stream" as the file itself, so "x.exe." and
  // "x.exe::$DATA" both open x.exe.
  const name = path.win32.basename(String(file)).replace(/:.*$/, '').replace(/[. ]+$/, '')
  return RUNS_CODE.has(path.win32.extname(name).toLowerCase())
}

module.exports = { runsCode }
