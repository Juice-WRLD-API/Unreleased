// Builds Unreleased Lite (r-released, Rust) into build/lite/r-released.exe, which
// win.extraResources ships. Needs Rust and the Visual Studio C++ tools. Windows only.
//
//   node scripts/build-lite.mjs

import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TARGET = 'x86_64-pc-windows-msvc'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'r-released')
const out = join(root, 'build', 'lite')

if (process.platform !== 'win32') {
  console.log('lite: Unreleased Lite is a Windows app - skipping.')
  process.exit(0)
}

// The target is named so the result doesn't depend on which toolchain is the
// default: .cargo/config.toml links the C runtime in for this one.
try {
  execFileSync('cargo', ['build', '--release', '--locked', '--target', TARGET], { cwd: source, stdio: 'inherit' })
} catch (e) {
  if (e.code !== 'ENOENT') throw e
  console.error('lite: cargo not found. Install Rust from https://rustup.rs and try again.')
  process.exit(1)
}
mkdirSync(out, { recursive: true })
copyFileSync(join(source, 'target', TARGET, 'release', 'r-released.exe'), join(out, 'r-released.exe'))
console.log('lite: built build/lite/r-released.exe')
