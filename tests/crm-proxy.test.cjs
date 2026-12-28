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
const gate = load('src/proxy.ts', { '@/lib/session-signing': signing })
const soon = () => Math.floor(Date.now() / 1000) + 3600
const cookie = (payload) => `falco_admin_session=${signing.signSessionPayload(payload)}`
const ask = (url, headers = {}) => gate.proxy(new NextRequest(`https://site.example${url}`, { headers }))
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
  assert.deepEqual(gate.config.matcher, ['/crm', '/crm/:path*'])
  const session = fs.readFileSync('src/lib/admin-session.ts', 'utf8')
  assert.match(session, /ADMIN_SESSION_COOKIE = "falco_admin_session"/)
  assert.match(fs.readFileSync('src/proxy.ts', 'utf8'), /const COOKIE = "falco_admin_session"/)
  assert.ok(fs.existsSync(path.join('src', 'proxy.ts')) && fs.existsSync(path.join('src', 'app')), 'proxy.ts beside app/')
  assert.ok(!fs.existsSync('src/middleware.ts') && !fs.existsSync('middleware.ts') && !fs.existsSync('proxy.ts'), 'one gate file only')
})
