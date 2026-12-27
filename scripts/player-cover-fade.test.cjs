const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname,
  '../src/renderer/src/components/PlayerMotion.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX },
}).outputText

const FallbackImg = () => null
const modules = {
  '../lib/juicewrldApi': { smallCoverUrl: src => `${src}?small=1` },
  './ProgressiveCover': { FallbackImg },
}

// Hook and image-event host: exercise cached images without opening a browser.
function mount(src, cached = new Set()) {
  const slots = []
  const effects = new Map()
  let cursor = 0, dirty = false, writes = 0, tree
  const react = {
    useState(initial) {
      const i = cursor++
      slots[i] ??= { value: initial }
      return [slots[i].value, next => {
        const value = typeof next === 'function' ? next(slots[i].value) : next
        if (Object.is(value, slots[i].value)) return
        slots[i].value = value
        writes++
        dirty = true
      }]
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial } },
    // Only holds the old cover back on a timer: nothing here waits for it.
    useEffect() { cursor++ },
    useLayoutEffect(fn, deps) {
      const i = cursor++
      if (slots[i]?.deps.every((d, j) => Object.is(d, deps[j]))) return
      slots[i] = { deps }
      effects.set(i, fn)
    },
  }
  const module = { exports: {} }
  const jsx = (type, props, key) => ({ type, props, key })
  vm.runInNewContext(compiled, {
    module, exports: module.exports, window: { matchMedia: () => ({ matches: false }) },
    require: name => name === 'react' ? react : name === 'react/jsx-runtime' ? { jsx, jsxs: jsx }
      : modules[name] ?? require(name),
  })
  const render = (next = src) => {
    src = next
    let passes = 0
    do {
      assert.ok(++passes < 20, 'cover updates must settle')
      dirty = false
      cursor = 0
      tree = module.exports.CoverFade({ src })
      if (dirty) continue
      tree.props.ref.current = { querySelectorAll: () => tree.props.children.map(layer => {
        const cover = layer.props['data-cover'], has = cached.has(cover)
        return { dataset: { cover }, querySelector: () => ({ complete: has, naturalWidth: has ? 100 : 0 }) }
      }) }
      const pending = [...effects.values()]
      effects.clear()
      pending.forEach(fn => fn())
    } while (dirty)
  }
  render()
  return {
    render,
    // Each layer is a span (which hears the fade end) around its FallbackImg.
    images: () => tree.props.children.map(layer => {
      const img = layer.props.children
      assert.equal(img.type, FallbackImg)
      return { props: {
        src: layer.props['data-cover'], sources: img.props.sources, style: img.props.style,
        onLoad: img.props.onLoad, onTransitionEnd: layer.props.onTransitionEnd,
      } }
    }),
    writes: () => writes,
    event(img, name) { img.props[name](); render() },
  }
}

test('a cached cover returning before the replacement loads becomes visible without a load event', () => {
  const cover = mount('a', new Set(['a']))
  cover.render('b')
  assert.equal(cover.images().at(-1).props.style.opacity, 0)
  cover.render('a')
  assert.equal(cover.images().length, 1)
  assert.equal(cover.images()[0].props.src, 'a')
  assert.equal(cover.images()[0].props.style.opacity, 1)
  const settled = cover.writes()
  for (let i = 0; i < 100; i++) cover.render()
  assert.equal(cover.writes(), settled)
})

test('load and transition events are idempotent, including events from removed layers', () => {
  const cover = mount('a')
  const a = cover.images()[0]
  cover.event(a, 'onLoad')
  assert.equal(cover.images()[0].props.style.opacity, 1)
  let settled = cover.writes()
  cover.event(a, 'onLoad')
  assert.equal(cover.writes(), settled)
  cover.render('b')
  const b = cover.images().at(-1)
  cover.event(b, 'onLoad')
  cover.event(a, 'onTransitionEnd')
  assert.equal(cover.images().length, 1)
  assert.equal(cover.images()[0].props.src, 'b')
  assert.equal(cover.images()[0].props.style.opacity, 1)
  settled = cover.writes()
  cover.event(a, 'onTransitionEnd')
  cover.event(a, 'onLoad')
  cover.event(b, 'onTransitionEnd')
  assert.equal(cover.writes(), settled)
})
