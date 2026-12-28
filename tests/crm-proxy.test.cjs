// node --test tests/crm-proxy.test.cjs
// The CRM gate: a signed-out request never reaches a CRM page.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const { NextRequest } = require('next/server')
process.env.FALCO_SESSION_SECRET = 'synthetic-session-key-for-tests-only-000'

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', out)(mod.exports, (id) => (id in stubs ? stubs[id] : require(id)), mod)
  return mod.exports
}
const signing = load('src/lib/session-signing.ts')
const access = load('src/lib/crm-access.ts')
// The access log's writer is replaced: `written` holds what the gate handed it, `writer.fail` makes it throw.
const written = [], writer = { fail: false }
const gate = load('src/proxy.ts', { '@/lib/session-signing': signing, '@/lib/crm-access': access,
  '@/lib/crm-access-log': { recordCrmAccess: (entry, keep) => { if (writer.fail) throw new Error('writer down'); written.push({ entry, keep }) } } })
const soon = () => Math.floor(Date.now() / 1000) + 3600
const cookie = (payload) => `falco_admin_session=${signing.signSessionPayload(payload)}`
const ask = (url, headers = {}, init = {}, event) => gate.proxy(new NextRequest(`https://site.example${url}`, { headers, ...init }), event)
const passes = (res) => res.headers.get('x-middleware-next') === '1'
const sentToLogin = (res) => res.status === 307 && new URL(res.headers.get('location')).pathname === '/crm/login'

const PAGES = ['/crm', '/crm/today', '/crm/leads', '/crm/leads/00000000-0000-4000-8000-000000000001', '/crm/leads/pilot', '/crm/firms/some-firm/scorecard',
  '/crm/health', '/crm/social', '/crm/math-sheet/abc', '/crm/routes/run', '/crm/leads/00000000-0000-4000-8000-000000000001/brief', '/crm/anything/new/later']

test('signed out: every CRM path is sent to the login page before a page can render', () => {
  for (const p of PAGES) {
    assert.ok(sentToLogin(ask(p)), p)
    assert.ok(sentToLogin(ask(p, { RSC: '1' })), `${p} as a navigation request`)
    assert.ok(sentToLogin(ask(`${p}?_rsc=abc`, { RSC: '1', 'Next-Router-Prefetch': '1' })), `${p} as a prefetch`)
  }
})

test('the login page is always reachable', () => {
  assert.ok(passes(ask('/crm/login')))
  assert.ok(passes(ask('/crm/login', { cookie: 'falco_admin_session=garbage' })))
})

test('signed in: the request goes through', () => {
  const c = cookie({ kind: 'admin', nonce: 'n', exp: soon() })
  for (const p of PAGES) assert.ok(passes(ask(p, { cookie: c })), p)
})

test('a bad cookie is signed out: forged, tampered, expired, another kind of session, or empty', () => {
  const good = signing.signSessionPayload({ kind: 'admin', nonce: 'n', exp: soon() })
  const [body, sig] = good.split('.')
  const forgedBody = Buffer.from(JSON.stringify({ kind: 'admin', nonce: 'x', exp: soon() + 99 }), 'utf8').toString('base64url')
  const bad = [
    'falco_admin_session=', 'falco_admin_session=garbage', 'falco_admin_session=a.b', `falco_admin_session=${forgedBody}.${sig}`,
    `falco_admin_session=${body}.${sig.slice(0, -2)}xx`, `falco_admin_session=${body}`,
    cookie({ kind: 'admin', nonce: 'n', exp: Math.floor(Date.now() / 1000) - 5 }),
    cookie({ kind: 'dialer', nonce: 'n', exp: soon() }), cookie({ kind: 'vault', nonce: 'n', exp: soon() }),
    `some_other_cookie=${good}`,
  ]
  for (const c of bad) assert.ok(sentToLogin(ask('/crm/leads', { cookie: c })), c.slice(0, 40))
})

test('a missing signing secret fails closed', () => {
  const saved = process.env.FALCO_SESSION_SECRET
  const c = cookie({ kind: 'admin', nonce: 'n', exp: soon() })
  delete process.env.FALCO_SESSION_SECRET
  try { assert.ok(sentToLogin(ask('/crm/leads', { cookie: c }))) } finally { process.env.FALCO_SESSION_SECRET = saved }
})

test('the gate covers /crm and everything under it, uses the session cookie name, and sits where Next looks for it', () => {
  assert.deepEqual(gate.config.matcher, ['/crm', '/crm/:path*', '/api/crm/:path*'])
  const session = fs.readFileSync('src/lib/admin-session.ts', 'utf8')
  assert.match(session, /ADMIN_SESSION_COOKIE = "falco_admin_session"/)
  assert.match(fs.readFileSync('src/proxy.ts', 'utf8'), /const COOKIE = "falco_admin_session"/)
  assert.ok(fs.existsSync(path.join('src', 'proxy.ts')) && fs.existsSync(path.join('src', 'app')), 'proxy.ts beside app/')
  assert.ok(!fs.existsSync('src/middleware.ts') && !fs.existsSync('middleware.ts') && !fs.existsSync('proxy.ts'), 'one gate file only')
})

// The access log. The gate hands one small entry to the writer after it has decided.
const last = (work) => { written.length = 0; const res = work(); return { res, rows: written.map((w) => w.entry), kept: written.map((w) => w.keep) } }
const API_ROUTES = fs.readdirSync('src/app/api/crm', { recursive: true }).map(String).filter((f) => /route\.ts$/.test(f)).map((f) => f.replace(/\\/g, '/'))

test('access log: a refused request is recorded with its path, never its query string or cookie', () => {
  const out = last(() => ask('/crm/leads/00000000-0000-4000-8000-000000000001?phone=6155550100&_rsc=abc', { 'user-agent': 'Scraper/1.0', 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }))
  assert.ok(sentToLogin(out.res))
  assert.equal(out.rows.length, 1)
  const row = out.rows[0]
  assert.deepEqual({ ...row, client: 'x' }, { path: '/crm/leads/00000000-0000-4000-8000-000000000001', method: 'GET', outcome: 'signed_out', kind: 'page', session: null, client: 'x', ua: 'Scraper/1.0' })
  assert.match(row.client, /^[0-9a-f]{12}$/)
  assert.doesNotMatch(JSON.stringify(row), /203\.0\.113|6155550100|_rsc/)
  const bad = last(() => ask('/crm/leads', { cookie: 'falco_admin_session=garbage-secret-looking-value', RSC: '1' }))
  assert.ok(sentToLogin(bad.res))
  assert.equal(bad.rows[0].outcome, 'bad_cookie'); assert.equal(bad.rows[0].kind, 'data'); assert.equal(bad.rows[0].session, null)
  assert.doesNotMatch(JSON.stringify(bad.rows[0]), /garbage/)
  assert.equal(last(() => ask('/crm/leads?_rsc=x', { RSC: '1', 'Next-Router-Prefetch': '1' })).rows[0].kind, 'prefetch')
})

test('access log: a signed-in request is recorded with a hash of the session nonce, not the nonce or the cookie', () => {
  const token = signing.signSessionPayload({ kind: 'admin', nonce: 'nonce-kept-out-of-the-log', exp: soon() })
  const out = last(() => ask('/crm/today', { cookie: `falco_admin_session=${token}` }))
  assert.ok(passes(out.res))
  assert.equal(out.rows[0].outcome, 'allowed')
  assert.match(out.rows[0].session, /^[0-9a-f]{12}$/)
  const text = JSON.stringify(out.rows[0])
  assert.ok(!text.includes('nonce-kept-out-of-the-log') && !text.includes(token) && !text.includes(token.split('.')[1]))
  const again = last(() => ask('/crm/leads', { cookie: `falco_admin_session=${token}` }))
  assert.equal(again.rows[0].session, out.rows[0].session, 'one session, one mark')
  const other = last(() => ask('/crm/leads', { cookie: cookie({ kind: 'admin', nonce: 'another', exp: soon() }) }))
  assert.notEqual(other.rows[0].session, out.rows[0].session, 'another sign-in, another mark')
})

test('access log: /api/crm is only recorded. The gate never redirects or answers an API call', () => {
  const c = cookie({ kind: 'admin', nonce: 'n', exp: soon() })
  for (const [headers, outcome] of [[{}, 'signed_out'], [{ cookie: 'falco_admin_session=garbage' }, 'bad_cookie'], [{ cookie: c }, 'allowed']]) {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      const out = last(() => ask('/api/crm/calls/abc/recording?x=1', headers, { method }))
      assert.ok(passes(out.res), `${method} ${outcome} goes through to the route`)
      assert.deepEqual([out.rows[0].path, out.rows[0].method, out.rows[0].outcome, out.rows[0].kind], ['/api/crm/calls/abc/recording', method, outcome, 'api'])
    }
  }
  // "Refused" is true for a signed-out API call only because each route checks the session itself.
  assert.ok(API_ROUTES.length >= 20)
  for (const f of API_ROUTES) if (!/^(login|logout)\/route\.ts$/.test(f)) assert.match(fs.readFileSync(path.join('src/app/api/crm', f), 'utf8'), /getAdminSession\(/, `${f} checks the session`)
})

test('access log: the sign-in page and the sign-in call are not recorded', () => {
  for (const url of ['/crm/login', '/crm/login?next=/crm', '/api/crm/login']) {
    const out = last(() => ask(url, {}, { method: url.startsWith('/api') ? 'POST' : 'GET' }))
    assert.ok(passes(out.res), url); assert.equal(out.rows.length, 0, url)
  }
})

test('access log: the write is handed to waitUntil and is never waited for', () => {
  const held = []
  const event = { waitUntil: (p) => held.push(p) }
  const out = last(() => ask('/crm/leads', {}, {}, event))
  assert.ok(sentToLogin(out.res) && !(out.res instanceof Promise), 'the gate answers at once')
  const never = new Promise(() => {})
  out.kept[0](never)
  assert.deepEqual(held, [never], 'the writer keeps its call alive through the request event')
  assert.equal(last(() => ask('/crm/leads')).kept[0], undefined, 'no event, nothing to hold')
})

test('access log: a writer that throws, or no secret to hash with, changes nothing a request gets', () => {
  const c = cookie({ kind: 'admin', nonce: 'n', exp: soon() })
  writer.fail = true
  try {
    for (const p of PAGES) { assert.ok(sentToLogin(ask(p)), p); assert.ok(passes(ask(p, { cookie: c })), p) }
    assert.ok(passes(ask('/api/crm/calls'))); assert.ok(passes(ask('/crm/login')))
    assert.ok(sentToLogin(ask('/crm/leads', {}, {}, { waitUntil() { throw new Error('no event') } })))
  } finally { writer.fail = false }
  const saved = process.env.FALCO_SESSION_SECRET
  delete process.env.FALCO_SESSION_SECRET
  try {
    const out = last(() => ask('/crm/leads', { cookie: c }))
    assert.ok(sentToLogin(out.res)); assert.deepEqual(out.rows, [null], 'nothing to write without a key for the hashes')
  } finally { process.env.FALCO_SESSION_SECRET = saved }
})
