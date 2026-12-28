// node --test tests/public-id-boundary.test.cjs
// What a lead id, staging id, pipeline lead key, listing slug or routing id is
// worth to someone with no session: nothing. These tests pin that.
//
//   1. Every route file in the site is in the register below with the check
//      it relies on. A new route file fails here until someone decides what
//      guards it.
//   2. Every handler under src/app/api/crm checks the CRM session first, in
//      the source and when called.
//   3. Every handler outside the CRM that takes an identifier answers a
//      signed-out caller before it reads or writes anything.
//
// Synthetic values only. Database and provider access throws if reached.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const ts = require('typescript')
const { NextRequest, NextResponse } = require('next/server')

const ORIGIN = 'https://falco.llc'
const SECRET = 'synthetic-session-signing-secret-for-tests'
const LEAD_KEY = 'a'.repeat(40) // shaped like a pipeline lead key
const STAGING_ID = '00000000-0000-4000-8000-000000000001'
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']

const code = new Map()
function load(file, { env = {}, stubs = {}, effects = [] } = {}) {
  if (!code.has(file)) code.set(file, ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText)
  const blocked = (name) => () => { effects.push(name); throw new Error(`Unexpected side effect: ${name}`) }
  const mod = { exports: {} }
  const req = (id) => {
    if (id in stubs) return stubs[id]
    if (id === 'server-only') return {}
    if (id === 'next/server') return { NextRequest, NextResponse, after: blocked('after') }
    if (id === 'node:crypto' || id === 'crypto') return crypto
    if (id === 'path' || id === 'node:path') return path
    if (id === '@/lib/supabase-admin') return { supabaseAdmin: { from: blocked('database read/write'), rpc: blocked('database RPC') } }
    if (id.startsWith('@/') || id.startsWith('./') || id.startsWith('../') || id === 'resend' || id.startsWith('next/') || id.startsWith('node:') || ['fs', 'fs/promises'].includes(id)) {
      return new Proxy({}, { get: (_, key) => blocked(`${id}.${String(key)}`) })
    }
    throw new Error(`Unmocked import: ${id}`)
  }
  vm.runInNewContext(code.get(file), {
    exports: mod.exports, module: mod, require: req,
    process: { env: { NODE_ENV: 'production', ...env }, cwd: () => process.cwd() },
    Buffer, URL, URLSearchParams, Headers, Response, Request, AbortSignal, Blob, FormData, Uint8Array, Map, Set,
    console: { info() {}, warn() {}, error() {}, log() {} }, setTimeout,
    fetch: blocked('fetch'),
  }, { filename: file })
  return mod.exports
}
function request(url, { method = 'GET', body, headers = {}, origin = ORIGIN, cookie } = {}) {
  const hasBody = body !== undefined && !['GET', 'HEAD'].includes(method)
  return new NextRequest(`${ORIGIN}${url}`, {
    method, headers: { host: 'falco.llc', ...(origin === null ? {} : { origin }), ...(cookie ? { cookie } : {}), ...(hasBody ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(hasBody ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })
}
function auth() {
  const env = { FALCO_SESSION_SECRET: SECRET }
  const signing = load('src/lib/session-signing.ts', { env })
  const guard = load('src/lib/public-form-guard.ts', { env, stubs: {
    '@/lib/supabase-admin': { supabaseAdmin: { rpc: async () => ({ data: { allowed: true, retry_after: 600 }, error: null }) } },
  } })
  const stubs = { '@/lib/session-signing': signing, '@/lib/public-form-guard': guard }
  const admin = load('src/lib/admin-session.ts', { env, stubs })
  const dialer = load('src/lib/dialer-session.ts', { env, stubs })
  const operator = load('src/lib/operator-access-session.ts', { env, stubs })
  const token = (kind, exp = Math.floor(Date.now() / 1000) + 300) => signing.signSessionPayload({ kind, nonce: 'synthetic', caller: 'test', exp })
  return { env, admin, dialer, operator, guard, signing, token,
    cookie: `falco_admin_session=${token('admin')}`,
    // Every way of holding a cookie that is not a CRM session.
    notAdmin: [
      undefined, 'falco_admin_session=', 'falco_admin_session=garbage', `falco_admin_session=${token('dialer')}`, `falco_admin_session=${token('operator')}`,
      `falco_admin_session=${token('partner_desk')}`, `falco_admin_session=${token('admin', Math.floor(Date.now() / 1000) - 5)}`,
      `falco_admin_session=${token('admin').replace(/.$/, (c) => (c === 'x' ? 'y' : 'x'))}`,
      `falco_dialer_session=${token('dialer')}`, `falco_operator_session=${token('operator')}`, `falco_partner_desk=${token('partner_desk')}`,
    ] }
}
const routeFiles = () => fs.readdirSync('src/app', { recursive: true }).map((p) => p.split(path.sep).join('/')).filter((p) => /(^|\/)route\.tsx?$/.test(p)).sort()
const params = { params: Promise.resolve({ id: STAGING_ID, kind: 'homeowner', slug: LEAD_KEY, step: 'inbound', key: LEAD_KEY }) }

// ---- 1. the register -------------------------------------------------------
// Each route file, and the text that must be in it: the call that turns away a
// caller who has no right to be there. "open" entries take no lead identifier.
const ADMIN = /if \(!getAdminSession\(req\)\)/
const CRON = /CRON_SECRET[\s\S]*authorization[\s\S]*Bearer/
const APPROVAL_SECRET = /secret !== adminApprovalSecret/
const VAULT = /await getVaultApprovalSession\(req\)/
const FORM = /await guardPublicForm\(req, /
const REGISTER = {
  // Operator pages of the old console: the approval secret in the request body.
  'api/access/approve/route.ts': APPROVAL_SECRET, 'api/access/queue/route.ts': APPROVAL_SECRET,
  'api/operator/intake/route.ts': APPROVAL_SECRET, 'api/operator/report/route.ts': APPROVAL_SECRET, 'api/operator/tasks/route.ts': APPROVAL_SECRET,
  'api/operator/validation/route.ts': APPROVAL_SECRET, 'api/operator/vault/route.ts': APPROVAL_SECRET, 'api/operator/workspace/route.ts': APPROVAL_SECRET,
  'api/outreach/report/route.ts': APPROVAL_SECRET, 'api/vault/pursuit/admin/route.ts': APPROVAL_SECRET, 'api/vault/readiness/route.ts': APPROVAL_SECRET,
  'api/operator/packet/route.ts': /if \(!hasOperatorSession\(req\)\)/,
  // Approved partner (vault) session.
  'api/access/logout/route.ts': VAULT, 'api/access/session/route.ts': VAULT, 'api/vault/accept/route.ts': VAULT, 'api/vault/acceptance/route.ts': VAULT,
  'api/vault/feedback/route.ts': VAULT, 'api/vault/listing/route.ts': VAULT, 'api/vault/listings/route.ts': VAULT, 'api/vault/packet/route.ts': VAULT,
  'api/vault/pursuit/route.ts': VAULT,
  // Signed tokens and provider signatures.
  'api/access/verify/route.ts': /verifyVaultLoginLinkToken\(token\)/,
  'api/outreach/unsubscribe/route.ts': /verifyUnsubscribeToken\(token, process\.env\)/,
  'api/outreach/resend-webhook/route.ts': /verifySvix\(/,
  'api/sms/twilio-status/route.ts': /verifyTwilioSignature\(/, 'api/sms/twilio-webhook/route.ts': /verifyTwilioSignature\(/,
  'api/voice/[step]/route.ts': /if \(!verifyTwilio\(req, form\)\) return new NextResponse\("Forbidden", \{ status: 403 \}\)/,
  'api/social/webhook/route.ts': /if \(!validMetaSignature\(raw, /,
  'api/social/growth/route.ts': /SOCIAL_GROWTH_TOKEN[\s\S]*if \(!authorized\(req\)\)/,
  'api/sms/approve-draft/route.ts': /getDialerOrOperatorSession\(req\)/, 'api/sms/twilio-send/route.ts': /getDialerOrOperatorSession\(req\)/,
  // The partner desk: the firm comes from the desk session, never the request.
  'desk/answer/route.ts': /accessFromCookie\(req\.cookies\.get\(DESK_COOKIE\)/, 'desk/open/route.ts': /accessFromLink\(/,
  // The math PDF takes a pipeline lead key, so it needs the CRM session.
  'm/[slug]/route.ts': ADMIN,
  // CRM sign-in and sign-out.
  'api/crm/login/route.ts': /isSameOriginRequest\(req\)/, 'api/crm/logout/route.ts': /isSameOriginRequest\(req\)/,
  // Open on purpose. Public forms create a new record and take no lead
  // identifier; the house check takes a typed address behind its own limits
  // and an off switch; the share card takes a page key and reads no lead.
  'api/access/check/route.ts': FORM, 'api/access/request/route.ts': FORM, 'api/agents/signup/route.ts': FORM, 'api/buyers/register/route.ts': FORM,
  'api/chat/route.ts': FORM, 'api/homeowners/request/route.ts': FORM, 'api/inquiry/route.ts': FORM, 'api/partners/inquiry/route.ts': FORM,
  'api/professionals/file/route.ts': FORM, 'api/sms/consent/route.ts': FORM, 'api/social/visit/route.ts': FORM,
  'api/foreclosure/check/route.ts': /if \(!houseLookupEnabled\(\)\) return off\(\)[\s\S]*await guardHouseLookup\(req\)/,
  'og/[key]/route.tsx': /const c = card\(key\)\s+if \(!c\) return new Response\("Not found", \{ status: 404 \}\)/,
}
const OPEN_WITHOUT_DATA = ['og/[key]/route.tsx']

test('every route file is in the register with the check it relies on; a new one must be added on purpose', () => {
  for (const file of routeFiles()) {
    const src = fs.readFileSync(`src/app/${file}`, 'utf8')
    if (file.startsWith('api/crm/') && !(file in REGISTER)) { assert.match(src, ADMIN, `${file}: CRM handler without the session check`); continue }
    if (file.startsWith('api/cron/')) { assert.match(src, CRON, `${file}: cron without the bearer check`); continue }
    assert.ok(file in REGISTER, `${file} is a new route: decide what guards it and add it to REGISTER in this test`)
    assert.match(src, REGISTER[file], `${file}: the check it is registered with is gone`)
  }
  for (const file of Object.keys(REGISTER)) assert.ok(fs.existsSync(`src/app/${file}`), `${file} is registered but no longer exists: remove it`)
  // The one route that reads no session and no token must not read the database either.
  for (const file of OPEN_WITHOUT_DATA) assert.doesNotMatch(fs.readFileSync(`src/app/${file}`, 'utf8'), /supabase|homeowner_requests/, file)
})

test('outside the CRM, only the known addresses take a value from the path, and nothing uses server actions', () => {
  const all = fs.readdirSync('src/app', { recursive: true }).map((p) => p.split(path.sep).join('/'))
  const dynamic = all.filter((p) => /\]$/.test(p) && !p.startsWith('crm/') && !p.startsWith('api/crm/') && !p.startsWith('api/cron/')).sort()
  // m/[slug] needs the CRM session; og/[key] and situations/[slug] are fixed
  // public pages; vault/[slug] is a shell whose data comes from /api/vault.
  assert.deepEqual(dynamic, ['api/voice/[step]', 'm/[slug]', 'og/[key]', 'situations/[slug]', 'vault/[slug]'])
  const situations = fs.readFileSync('src/app/situations/[slug]/page.tsx', 'utf8')
  assert.doesNotMatch(situations, /supabase|homeowner_requests/, 'situation pages are static copy')
  assert.match(fs.readFileSync('src/app/vault/[slug]/page.tsx', 'utf8'), /^'use client'/, 'the vault listing page renders no lead data on the server')
  // A server action is a public POST endpoint. There are none; one added later needs its own session check and a test.
  const actions = all.filter((p) => /\.tsx?$/.test(p)).filter((p) => /^\s*["']use server["']/m.test(fs.readFileSync(`src/app/${p}`, 'utf8')))
  assert.deepEqual(actions, [])
})

test('old addresses that carry an id or a lead key forward only into /crm, which the gate covers', () => {
  const config = fs.readFileSync('next.config.ts', 'utf8')
  const redirects = [...config.matchAll(/\{ source: [`"]([^`"]+)[`"], destination: [`"]([^`"]+)[`"]/g)].map((m) => ({ source: m[1], destination: m[2] }))
  assert.ok(redirects.length >= 12, 'redirect list was read')
  for (const r of redirects.filter((x) => /^\/(admin|dialer|operator\/dialer|team\/dialer)/.test(x.source))) {
    assert.match(r.destination, /^\/crm(\/|$)/, `${r.source} -> ${r.destination}`)
  }
  assert.ok(redirects.some((r) => r.source === '/dialer/:slug/:rest*' && r.destination === '/crm/l/:slug'))
  assert.ok(redirects.some((r) => r.source === '/admin/math-sheet/:id' && r.destination === '/crm/math-sheet/:id'))
  // The gate must cover /crm and everything under it. It may match more (the access log also watches /api/crm).
  const matcher = [...load('src/proxy.ts', { stubs: { '@/lib/session-signing': {}, '@/lib/crm-access': {}, '@/lib/crm-access-log': {} } }).config.matcher]
  for (const m of ['/crm', '/crm/:path*']) assert.ok(matcher.includes(m), m)
})

// ---- 2. CRM handlers -------------------------------------------------------
const crmFiles = () => routeFiles().filter((p) => p.startsWith('api/crm/') && !/^api\/crm\/(login|logout)\//.test(p))

test('in the source, every CRM handler checks the session as its first statement', () => {
  const files = crmFiles()
  assert.ok(files.length >= 20, 'CRM route files were found')
  for (const file of files) {
    const src = fs.readFileSync(`src/app/${file}`, 'utf8').replace(/\r\n/g, '\n')
    // Handlers are declared as functions; a re-export or a const would dodge the check below.
    assert.doesNotMatch(src, /export\s+(const|let|var)\s+(GET|HEAD|POST|PUT|PATCH|DELETE)\b|export\s*\{[^}]*\b(GET|HEAD|POST|PUT|PATCH|DELETE)\b/, `${file}: declare handlers as functions`)
    const handlers = [...src.matchAll(/^export (?:async )?function (GET|HEAD|POST|PUT|PATCH|DELETE)\b/gm)]
    assert.ok(handlers.length > 0, `${file}: no handler found`)
    for (const h of handlers) {
      const open = src.indexOf(') {\n', h.index)
      assert.ok(open > 0, `${file} ${h[1]}`)
      const first = src.slice(open + 4).replace(/^(\s*\/\/[^\n]*\n)+/, '').trimStart() // comment lines aside
      assert.ok(first.startsWith('if (!getAdminSession(req))'), `${file} ${h[1]}: the session check must be the first statement`)
    }
  }
})

test('called without a CRM session, every CRM handler answers 401 and touches nothing, whatever id is sent', async () => {
  const a = auth()
  for (const file of crmFiles()) {
    const effects = []
    const route = load(`src/app/${file}`, { effects, stubs: { '@/lib/admin-session': a.admin } })
    const methods = METHODS.filter((m) => route[m])
    assert.ok(methods.length > 0, file)
    for (const method of methods) {
      for (const cookie of a.notAdmin) {
        const res = await route[method](request(`/api/crm/x?id=${STAGING_ID}&lead_key=${LEAD_KEY}&t=notice`, { method, cookie, body: { id: STAGING_ID, staging_id: STAGING_ID, lead_key: LEAD_KEY, routing_id: STAGING_ID } }), params)
        assert.equal(res.status, 401, `${file} ${method} ${String(cookie).slice(0, 32)}`)
        assert.deepEqual(effects, [], `${file} ${method}`)
      }
    }
  }
})

// ---- 3. identifiers outside the CRM ---------------------------------------
test('the math PDF: a lead key alone gets the same 404 as a made-up one, before anything is read', async () => {
  const a = auth()
  const effects = []
  const route = load('src/app/m/[slug]/route.ts', { effects, stubs: { '@/lib/admin-session': a.admin, '@/lib/public-form-guard': a.guard } })
  const bodies = new Set()
  for (const slug of [LEAD_KEY, 'b'.repeat(40), 'short', STAGING_ID]) {
    for (const cookie of a.notAdmin) {
      const res = await route.GET(request(`/m/${slug}`, { cookie }), { params: Promise.resolve({ slug }) })
      assert.equal(res.status, 404, `${slug} ${String(cookie).slice(0, 32)}`)
      assert.equal(res.headers.get('cache-control'), 'private, no-store')
      bodies.add(await res.text())
    }
  }
  assert.equal(bodies.size, 1, 'one answer for every slug: nothing says whether a key exists')
  assert.deepEqual(effects, [])
})

test('the math PDF still opens for the signed-in operator and is never cached', async () => {
  const a = auth()
  const seen = []
  const row = { property_address: '100 Invented Way, Nowhere, TN', property_value: 200000 }
  const query = { select: () => query, eq: (col, v) => { seen.push([col, v]); return query }, maybeSingle: async () => ({ data: row }) }
  const route = load('src/app/m/[slug]/route.ts', { stubs: {
    '@/lib/admin-session': a.admin, '@/lib/public-form-guard': a.guard,
    '@/lib/supabase-admin': { supabaseAdmin: { from: () => query } },
    '@/lib/dialer-inventory': { findDialerInventoryLead: async () => null },
    '@/lib/math-pdf': { buildMathPdf: async (input) => Buffer.from(`pdf for ${input.address}`) },
  } })
  const res = await route.GET(request(`/m/${LEAD_KEY}`, { cookie: a.cookie }), { params: Promise.resolve({ slug: LEAD_KEY }) })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/pdf')
  assert.equal(res.headers.get('cache-control'), 'private, no-store')
  assert.ok(seen.some(([col, v]) => col === 'pipeline_lead_key' && v === LEAD_KEY))
})

test('partner, operator and text handlers: a slug, lead key or draft id with no session is refused before any read or write', async () => {
  const a = auth()
  const none = { '@/lib/vault-access-session': { getVaultApprovalSession: async () => null, clearVaultApprovalSession: () => {} },
    '@/lib/operator-access-session': a.operator, '@/lib/dialer-session': a.dialer, '@/lib/public-form-guard': a.guard,
    '@/lib/admin-approval-secret': { getAdminApprovalSecret: () => 'synthetic-approval-secret-000000000000' } }
  const body = { slug: LEAD_KEY, listingSlug: LEAD_KEY, leadKey: LEAD_KEY, requestId: STAGING_ID, taskId: 't', id: 1, action: 'record', decision: 'promote', outcome: 'dead_lead', to: '+16155550100', lead_key: LEAD_KEY }
  const cases = [
    ['api/vault/listing/route.ts', 'GET'], ['api/vault/listings/route.ts', 'GET'], ['api/vault/packet/route.ts', 'GET'], ['api/vault/acceptance/route.ts', 'GET'],
    ['api/vault/pursuit/route.ts', 'GET'], ['api/vault/pursuit/route.ts', 'POST'], ['api/vault/feedback/route.ts', 'GET'], ['api/vault/feedback/route.ts', 'POST'],
    ['api/vault/accept/route.ts', 'POST'], ['api/operator/packet/route.ts', 'GET'],
    ['api/operator/intake/route.ts', 'POST'], ['api/operator/vault/route.ts', 'POST'], ['api/operator/validation/route.ts', 'POST'], ['api/operator/tasks/route.ts', 'POST'],
    ['api/vault/pursuit/admin/route.ts', 'POST'], ['api/access/approve/route.ts', 'POST'],
    ['api/sms/approve-draft/route.ts', 'POST'], ['api/sms/twilio-send/route.ts', 'POST'],
  ]
  for (const [file, method] of cases) {
    // No secret, a wrong secret, and the lead key offered as the secret.
    for (const secret of [undefined, 'wrong', LEAD_KEY]) {
      const effects = []
      const route = load(`src/app/${file}`, { effects, env: a.env, stubs: none })
      assert.ok(route[method], `${file} ${method}`)
      const res = await route[method](request(`/${file}?slug=${LEAD_KEY}`, { method, body: { ...body, secret }, cookie: `falco_admin_session=${a.token('partner_desk')}` }), params)
      // 400 is a handler that rejects the shape of the request before it looks
      // at the session. Never 404 (that would say a slug exists or not), never 2xx.
      assert.ok(res.status === 401 || res.status === 400, `${file} ${method}: ${res.status}`)
      assert.deepEqual(effects, [], `${file} ${method}`)
    }
  }
})

test('the partner desk answer: a routing id with no desk session is refused and nothing is saved', async () => {
  const a = auth()
  const effects = []
  const route = load('src/app/desk/answer/route.ts', { effects, stubs: {
    '@/lib/public-form-guard': a.guard,
    '@/lib/partner-desk-server': { DESK_COOKIE: 'falco_partner_desk', accessFromCookie: async (v) => { assert.equal(v, undefined); return { state: 'none' } },
      saveDeskAnswer: async () => { effects.push('saved'); return { status: 200 } } },
  } })
  const res = await route.POST(request('/desk/answer', { method: 'POST', body: { routing_id: STAGING_ID, answer: 'accept' } }))
  assert.equal(res.status, 401)
  const crossSite = await route.POST(request('/desk/answer', { method: 'POST', origin: 'https://evil.test', body: { routing_id: STAGING_ID, answer: 'accept' } }))
  assert.equal(crossSite.status, 403)
  assert.deepEqual(effects, [])
})

test('unsubscribe: a token is tied to one email by the signing key, and a forged or borrowed one changes nothing', async () => {
  const effects = []
  const env = { OUTREACH_UNSUBSCRIBE_SECRET: 'synthetic-unsubscribe-secret-0000000000000000', FALCO_SESSION_SECRET: SECRET, FALCO_APPROVAL_SECRET: 'synthetic-approval-secret-000000000000' }
  const outreach = load('src/lib/outreach.ts', { env })
  const good = outreach.unsubscribeToken('person@example.test', env)
  assert.equal(outreach.verifyUnsubscribeToken(good, env), 'person@example.test')
  const other = Buffer.from('someone-else@example.test', 'utf8').toString('base64url')
  const forged = [`${other}.${good.split('.')[1]}`, `${other}.`, other, LEAD_KEY, STAGING_ID, '', null]
  for (const t of forged) assert.equal(outreach.verifyUnsubscribeToken(t, env), null, String(t).slice(0, 24))
  const route = load('src/app/api/outreach/unsubscribe/route.ts', { effects, env, stubs: { '@/lib/outreach': outreach } })
  for (const t of forged.filter(Boolean)) {
    const res = await route.POST(request(`/api/outreach/unsubscribe?t=${encodeURIComponent(t)}`, { method: 'POST' }))
    assert.equal(res.status, 400)
  }
  assert.deepEqual(effects, [])
})
