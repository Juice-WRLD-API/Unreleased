// The released app's policy (index.html, style-src 'self') drops every <style> a
// component writes. The dev server allows them, so they look fine until then.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const SRC = path.join(__dirname, '../src/renderer/src')

test('no component writes a <style> of its own', () => {
  const found = fs.readdirSync(SRC, { recursive: true })
    .filter((f) => /\.tsx?$/.test(f))
    .filter((f) => {
      const code = fs.readFileSync(path.join(SRC, f), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')
      return /createElement\('style'\)/.test(code) || (f.endsWith('.tsx') && /^\s*<style[\s>]/m.test(code))
    })
  assert.deepEqual(found, [], 'put these rules in index.css')
})
