// Bundles one of the renderer's modules for a node test: Studio's engine files import each
// other, and the tests run the real ones.
import { build } from 'esbuild'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..', process.env.STUDIO_SRC ?? 'src/renderer/src')
let dir = ''

/** Stand-ins for what a test of the project's own functions doesn't need. */
export const HEADLESS = {
  '/useStore': 'export const useStore = { getState: () => ({}) }', '/live': 'export class LiveMix {}; export const loadMixer = async () => {}',
  './juicewrldApi': 'export const apiFetch = null, buildStreamUrl = null, parseBrowseEntries = null', './persist': 'export const ls = { get: () => null, set() {}, remove() {} }',
  './nativeSession': 'export const hasNativeSession = () => false, NativeSessionTransport = null, renderNativeSession = null', './vstPlugins': 'export const vstApi = () => null',
}

/** `path` under src/renderer/src; `stubs` replaces modules by the end of their import path. */
export async function studioModule(path, stubs = {}) {
  if (!dir) {
    const made = dir = mkdtempSync(join(tmpdir(), 'studio-test-'))
    process.on('exit', () => rmSync(made, { recursive: true, force: true }))
  }
  const { outputFiles } = await build({
    entryPoints: [join(src, path)], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error',
    define: { 'import.meta.env': '{}' }, loader: { '.css': 'empty' },
    plugins: [{
      name: 'stubs', setup(b) {
        const names = Object.keys(stubs)
        if (!names.length) return
        b.onResolve({ filter: /.*/ }, (a) => { const hit = names.find((n) => a.path.endsWith(n)); return hit && a.importer ? { path: hit, namespace: 'stub' } : null })
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' }))
      },
    }],
  })
  const file = join(dir, `${path.replace(/[^\w]/g, '_')}_${Object.keys(stubs).length}.mjs`)
  writeFileSync(file, outputFiles[0].text)
  return import(pathToFileURL(file).href)
}
