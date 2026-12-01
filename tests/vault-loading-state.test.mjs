// node --test tests/vault-loading-state.test.mjs
// Controlled network promises; no real API access or React test dependencies.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = ts.transpileModule(fs.readFileSync('src/app/vault/[slug]/page.tsx', 'utf8') +
  '\nexport const testAccess = { createVaultRequests, useVaultRead, VaultListingContent };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
const tick = () => new Promise((resolve) => setImmediate(resolve))
function network() {
  const calls = []
  return { calls, fetch(url, init) {
    const pending = deferred()
    const call = { url, init, ...pending, reply(data, status = 200) {
      pending.resolve({ ok: status >= 200 && status < 300, status, json: async () => data })
    } }
    calls.push(call)
    // Deliberately ignore abort: the response identity guard must still work.
    return pending.promise
  }, last(part) { return calls.filter((c) => c.url.includes(part)).at(-1) } }
}

// A deterministic hook scheduler runs the real page and effect callbacks.
// Cleanup/replay, state commits and fetch completions are controlled separately.
function harness(net, component = 'VaultListingContent', initialProps = { slug: 'synthetic' }) {
  const slots = [], effects = []
  let index = 0, dirty = true, mounted = true, rendering = false, props = initialProps, output, lateWrites = 0
  const changed = (a, b) => !a || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))
  const React = {
    useState(initial) {
      const i = index++
      if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial }
      return [slots[i].value, (next) => {
        if (!mounted) { lateWrites++; return }
        const value = typeof next === 'function' ? next(slots[i].value) : next
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true }
      }]
    },
    useMemo(fn, deps) {
      const i = index++
      if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { deps, value: fn() }
      return slots[i].value
    },
    useEffect(fn, deps) {
      const i = index++
      if (!slots[i]) slots[i] = { effect: true }
      if (changed(slots[i].deps, deps)) { slots[i].deps = deps; effects.push(() => { slots[i].cleanup?.(); slots[i].fn = fn; slots[i].cleanup = fn() }) }
    },
    useEffectEvent(fn) {
      const i = index++
      if (!slots[i]) slots[i] = { callback: (...args) => slots[i].fn(...args) }
      slots[i].fn = fn
      return slots[i].callback
    },
  }
  const jsx = (type, p, key) => ({ type, props: p, key })
  const mod = { exports: {} }
  vm.runInNewContext(source, { exports: mod.exports, module: mod, AbortController, Map, fetch: net.fetch, console,
    require(id) {
      if (id === 'react') return React
      if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx }
      if (id === 'next/link') return { default: 'a' }
      if (id === 'next/navigation') return { useRouter: () => ({ replace() {}, refresh() {} }), useParams: () => props }
      throw new Error(`Unmocked import: ${id}`)
    },
  })
  const api = mod.exports.testAccess
  function render() {
    assert.equal(rendering, false)
    rendering = true; index = 0; dirty = false
    output = typeof component === 'function' ? component(api, props) : api[component](props)
    rendering = false
    for (const effect of effects.splice(0)) effect()
    return output
  }
  function nodes(node = output) {
    if (!node || typeof node !== 'object') return []
    if (Array.isArray(node)) return node.flatMap((n) => nodes(n))
    return [node, ...(node.props?.children === undefined ? [] : nodes(node.props.children))]
  }
  return { api, render, nodes, get output() { return output }, get lateWrites() { return lateWrites },
    async flush() { for (let i = 0; i < 8; i++) { await tick(); if (dirty) render() } },
    props(next) { props = next; return render() },
    unmount() { mounted = false; for (const s of slots) s?.cleanup?.() },
    replay() { for (const s of slots) s?.cleanup?.(); for (const s of slots) if (s?.effect) s.cleanup = s.fn() },
    click(name) { const node = nodes().find((n) => n.props?.onClick?.name === name); assert.ok(node, name); return node.props.onClick() },
  }
}

test('request identity rejects old JSON completions and old cleanup cannot abort a replacement', async () => {
  const net = network(), h = harness(net), scope = h.api.createVaultRequests()
  const old = scope.start('listing', '/old'), body = deferred()
  net.calls[0].resolve({ status: 200, ok: true, json: () => body.promise })
  await tick()
  const latest = scope.start('listing', '/new')
  old.cancel()
  assert.equal(net.calls[0].init.signal.aborted, true)
  assert.equal(net.calls[1].init.signal.aborted, false)
  net.calls[1].reply({ ok: true }); await latest.result
  body.resolve({ ok: true, listing: { slug: 'old' } }); await old.result
  assert.equal(old.current(), false)
  assert.equal(latest.current(), true)
  scope.cancelAll()
  assert.equal(latest.current(), false)
})

test('network and JSON failures settle safely while preserving authorization status', async () => {
  const net = network(), h = harness(net), scope = h.api.createVaultRequests()
  const failed = scope.start('listing', '/listing')
  net.calls[0].reject(new Error('Synthetic network failure'))
  assert.equal((await failed.result).ok, false)
  const denied = scope.start('listing', '/listing')
  net.calls[1].resolve({ ok: false, status: 401, json: async () => { throw new Error('Invalid JSON') } })
  assert.equal((await denied.result).status, 401)
})

test('read loading follows the newest refresh, not an older success or failure', async () => {
  const net = network(), received = []
  let scope
  const h = harness(net, (api, p) => {
    scope ??= api.createVaultRequests()
    return api.useVaultRead(scope, 'listing', p.url, p.enabled, (r) => received.push(r.data.message))
  }, { url: '/one', enabled: true })
  assert.equal(h.render().loading, true)
  h.output.reload(); h.render()
  assert.equal(net.calls[0].init.signal.aborted, true)
  net.calls[0].reply({ ok: true, message: 'stale' }); await h.flush()
  assert.equal(h.output.loading, true)
  assert.deepEqual(received, [])
  net.calls[1].reply({ ok: true, message: 'latest' }); await h.flush()
  assert.equal(h.output.loading, false)
  assert.deepEqual(received, ['latest'])
  h.props({ url: '/two', enabled: true })
  assert.equal(h.output.loading, true)
  h.props({ url: '/three', enabled: true })
  net.calls[2].reply({ ok: true, message: 'old slug' }); await h.flush()
  assert.deepEqual(received, ['latest'])
  assert.equal(h.output.loading, true)
  h.unmount()
  net.calls[3].reply({ ok: true, message: 'unmounted' }); await tick()
  assert.deepEqual(received, ['latest'])
  assert.equal(h.lateWrites, 0)
})

test('disabled/re-enabled reads and Strict Mode cleanup start fresh and ignore retired responses', async () => {
  const net = network(), received = []
  let scope
  const h = harness(net, (api, p) => {
    scope ??= api.createVaultRequests()
    return api.useVaultRead(scope, 'listing', '/listing', p.enabled, (r) => received.push(r.data.message))
  }, { enabled: true })
  h.render(); h.replay()
  assert.equal(net.calls[0].init.signal.aborted, true)
  net.calls[1].reply({ ok: true, message: 'current' }); await h.flush()
  h.props({ enabled: false }); assert.equal(h.output.loading, false)
  h.props({ enabled: true }); assert.equal(h.output.loading, true)
  net.calls[0].reply({ ok: true, message: 'replay-stale' })
  net.calls[2].reply({ ok: true, message: 're-enabled' }); await h.flush()
  assert.deepEqual(received, ['current', 're-enabled'])
})

async function approvedPage() {
  const net = network(), h = harness(net)
  h.render()
  net.last('/api/access/session').reply({ ok: true, approved: true, email: 'test@example.test' })
  await h.flush()
  return { net, h }
}

test('session rejection ends initial loading and never fetches protected resources', async () => {
  const net = network(), h = harness(net)
  h.render(); net.calls[0].reject(new Error('Synthetic failure')); await h.flush()
  assert.equal(net.calls.length, 1)
  assert.doesNotMatch(JSON.stringify(h.output), /Loading listing/)
  assert.match(JSON.stringify(h.output), /Listing not found/)
})

test('approval starts each read once; acceptance gates feedback and 401 cancels sibling successes', async () => {
  const { net, h } = await approvedPage()
  assert.equal(net.calls.length, 4)
  assert.equal(net.calls.filter((c) => c.url.includes('/feedback')).length, 0)
  net.last('/listing?').reply({}, 401); await h.flush()
  assert.equal(net.last('/acceptance?').init.signal.aborted, true)
  net.last('/acceptance?').reply({ ok: true, accepted: true })
  net.last('/pursuit?').reply({ ok: true, routingState: 'open' }); await h.flush()
  assert.equal(net.calls.length, 4)
  assert.match(JSON.stringify(h.output), /Listing not found/)
})

test('unmount retires all protected reads and prevents late state writes', async () => {
  const { net, h } = await approvedPage()
  h.unmount()
  for (const call of net.calls.slice(1)) {
    assert.equal(call.init.signal.aborted, true)
    call.reply({ ok: true, accepted: true, listing: {} })
  }
  await tick(); await tick()
  assert.equal(h.lateWrites, 0)
  assert.equal(net.calls.length, 4)
})

test('feedback requires accepted access and a 403 keeps it closed', async () => {
  const { net, h } = await approvedPage()
  net.last('/listing?').reply({ ok: true, listing: { slug: 'synthetic', title: 'Synthetic listing', status: 'active' } })
  net.last('/pursuit?').reply({ ok: true, routingState: 'open' })
  net.last('/acceptance?').reply({ ok: true, accepted: true }); await h.flush()
  assert.equal(net.calls.filter((c) => c.url.includes('/feedback')).length, 1)
  net.last('/feedback?').reply({}, 403); await h.flush()
  assert.ok(h.nodes().some((n) => n.props?.onClick?.name === 'handleAccept'))
  assert.equal(net.calls.filter((c) => c.url.includes('/feedback')).length, 1)
})

test('acceptance mutation revalidates once and cannot start feedback before fresh acceptance', async () => {
  const { net, h } = await approvedPage()
  net.last('/listing?').reply({ ok: true, listing: { slug: 'synthetic', title: 'Synthetic listing', status: 'active' } })
  net.last('/pursuit?').reply({ ok: true, routingState: 'open' })
  net.last('/acceptance?').reply({ ok: true, accepted: false }); await h.flush()
  const name = h.nodes().find((n) => n.type === 'input' && n.props.placeholder === 'Your full legal name')
  assert.ok(name)
  name.props.onChange({ target: { value: 'Synthetic Reviewer' } })
  for (const input of h.nodes().filter((n) => n.type === 'input' && n.props.type === 'checkbox')) input.props.onChange({ target: { checked: true } })
  await h.flush()
  const action = h.click('handleAccept')
  net.last('/api/vault/accept').reply({ ok: true }); await action; await h.flush()
  assert.equal(net.calls.filter((c) => c.url.includes('/acceptance?')).length, 2)
  assert.equal(net.calls.filter((c) => c.url.includes('/pursuit?')).length, 2)
  assert.equal(net.calls.filter((c) => c.url.includes('/feedback?')).length, 0)
  net.last('/acceptance?').reply({ ok: true, accepted: true })
  net.last('/pursuit?').reply({ ok: true, routingState: 'open' }); await h.flush()
  assert.equal(net.calls.filter((c) => c.url.includes('/feedback?')).length, 1)
})

test('a late mutation response cannot write state after unmount', async () => {
  const { net, h } = await approvedPage()
  net.last('/listing?').reply({ ok: true, listing: { slug: 'synthetic', title: 'Synthetic listing', status: 'active' } })
  net.last('/pursuit?').reply({ ok: true, routingState: 'open' })
  net.last('/acceptance?').reply({ ok: true, accepted: true }); await h.flush()
  net.last('/feedback?').reply({ ok: true, record: null }); await h.flush()
  const action = h.click('handlePursuitRequest')
  const post = net.calls.at(-1)
  assert.equal(post.init.method, 'POST')
  h.unmount()
  assert.equal(post.init.signal.aborted, true)
  post.reply({ ok: true }); await action; await tick()
  assert.equal(h.lateWrites, 0)
  assert.equal(net.calls.filter((c) => c.url.includes('/pursuit?')).length, 1)
})
