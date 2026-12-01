// node --test tests/security-boundaries.test.cjs
// Synthetic credentials only. All database/provider access is mocked; fetch fails closed.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const crypto = require('node:crypto')
const ts = require('typescript')
const { NextRequest, NextResponse } = require('next/server')

const ORIGIN = 'https://falco.llc'
const SECRET = 'synthetic-session-signing-secret-for-tests'
const PHONE = '+16155550111'
const code = new Map()
function load(file, { env = {}, stubs = {}, effects = [] } = {}) {
  if (!code.has(file)) code.set(file, ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText)
  const blocked = (name) => () => { effects.push(name); throw new Error(`Unexpected side effect: ${name}`) }
  const mod = { exports: {} }
  const req = (id) => {
    if (id in stubs) return stubs[id]
    if (id === 'server-only') return {}
    if (id === 'next/server') return { NextRequest, NextResponse, after: blocked('after') }
    if (id === 'node:crypto') return crypto
    if (id === '@/lib/supabase-admin') return { supabaseAdmin: { from: blocked('database read/write'), rpc: blocked('database RPC') } }
    if (id.startsWith('@/') || id === 'resend') return new Proxy({}, { get: (_, key) => blocked(`${id}.${String(key)}`) })
    throw new Error(`Unmocked import: ${id}`)
  }
  vm.runInNewContext(code.get(file), {
    exports: mod.exports, module: mod, require: req,
    process: { env: { NODE_ENV: 'production', ...env } },
    Buffer, URL, URLSearchParams, Headers, Response, Request, AbortSignal, Blob, FormData,
    console: { info() {}, warn() {}, error() {}, log() {} }, setTimeout,
    fetch: blocked('fetch'),
  }, { filename: file })
  return mod.exports
}
function request(path, { method = 'POST', body, headers = {}, origin = ORIGIN, cookie } = {}) {
  return new NextRequest(`${ORIGIN}${path}`, {
    method, headers: { host: 'falco.llc', ...(origin === null ? {} : { origin }), ...(cookie ? { cookie } : {}), ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
}
function auth(env = {}) {
  env = { FALCO_SESSION_SECRET: SECRET, ...env }
  const signing = load('src/lib/session-signing.ts', { env })
  const guard = load('src/lib/public-form-guard.ts', { env })
  const admin = load('src/lib/admin-session.ts', { env, stubs: { '@/lib/session-signing': signing, '@/lib/public-form-guard': guard } })
  const dialer = load('src/lib/dialer-session.ts', { env, stubs: { '@/lib/session-signing': signing, '@/lib/public-form-guard': guard } })
  const token = (kind) => signing.signSessionPayload({ kind, nonce: 'synthetic', caller: 'test', exp: Math.floor(Date.now() / 1000) + 300 })
  return { admin, dialer, guard, signing, cookie: `falco_admin_session=${token('admin')}`, dialerCookie: `falco_dialer_session=${token('dialer')}`, operatorCookie: `falco_operator_session=${token('operator')}` }
}

const crons = ['auto-promote-staging', 'sale-date-sync', 'sunday-call-sheet', 'sms-digest', 'sms-campaign', 'inbound-digest', 'refresh-dialer', 'call-recordings', 'outreach-signals', 'partner-digest']
for (const name of crons) test(`cron ${name}: missing/blank configuration, invalid bearer and query-only credentials never run work`, async () => {
  for (const [secret, headers, query] of [[undefined, {}, ''], ['   ', { authorization: 'Bearer ' }, ''], ['test-cron', {}, ''], ['test-cron', { authorization: 'Bearer wrong' }, ''], ['test-cron', {}, '?secret=test-cron']]) {
    const effects = []
    const route = load(`src/app/api/cron/${name}/route.ts`, { env: { CRON_SECRET: secret }, effects, stubs: { '@/lib/admin-session': { getAdminSession: () => null } } })
    const result = await route.GET(request(`/api/cron/${name}${query}`, { method: 'GET', headers }))
    assert.equal(result.status, 401, `${name}: unauthorized cron must fail closed`)
    assert.deepEqual(effects, [])
  }
})

test('authorized paid refresh remains parked with no reads, writes or provider requests', async () => {
  for (const flag of [undefined, '0', 'true']) {
    const effects = []
    const route = load('src/app/api/cron/refresh-dialer/route.ts', { env: { CRON_SECRET: 'test-cron', FALCO_PAID_DATA_ENABLED: flag }, effects })
    const result = await route.GET(request('/api/cron/refresh-dialer', { method: 'GET', headers: { authorization: 'Bearer test-cron' } }))
    assert.equal(result.status, 200)
    assert.match((await result.json()).reason, /paid data parked/)
    assert.deepEqual(effects, [])
  }
})

test('valid cron bearer reaches the handler; cookie-only GET cannot generate outreach drafts', async () => {
  let runs = 0
  const route = load('src/app/api/cron/inbound-digest/route.ts', { env: { CRON_SECRET: 'test-cron' }, stubs: { '@/lib/inbound-digest': { sendInboundDigest: async () => { runs++; return { ok: true } } } } })
  assert.equal((await route.GET(request('/api/cron/inbound-digest', { method: 'GET', headers: { authorization: 'Bearer test-cron' } }))).status, 200)
  assert.equal(runs, 1)
  const a = auth(), effects = []
  const signals = load('src/app/api/cron/outreach-signals/route.ts', { effects, stubs: { '@/lib/admin-session': a.admin } })
  assert.equal((await signals.GET(request('/api/cron/outreach-signals', { method: 'GET', cookie: a.cookie }))).status, 401)
  assert.deepEqual(effects, [])
})

test('admin, dialer and operator cookies reject cross-origin mutations but allow same-origin and read-only requests', () => {
  const a = auth()
  for (const [cookie, verify] of [[a.cookie, a.admin.getAdminSession], [a.dialerCookie, a.dialer.getDialerOrOperatorSession], [a.operatorCookie, a.dialer.getDialerOrOperatorSession]]) {
    for (const method of ['POST', 'PATCH', 'DELETE', 'PUT']) {
      for (const origin of [null, 'null', 'https://evil.test', 'https://sibling.falco.llc', 'https://any-project.vercel.app', `${ORIGIN}/path`]) {
        assert.equal(verify(request('/api/crm/calls', { method, cookie, origin })), null, `${method} ${origin}`)
      }
      assert.ok(verify(request('/api/crm/calls', { method, cookie })))
    }
    assert.ok(verify(request('/api/crm/calls/id/recording', { method: 'GET', cookie, origin: null })))
  }
  assert.equal(a.admin.getAdminSession(request('/api/crm/calls', { cookie: a.dialerCookie })), null)
  assert.equal(a.admin.getAdminSession(request('/api/crm/calls', { cookie: a.cookie.replace(/.$/, 'x') })), null)
})

test('every CRM mutation stops before data access for missing auth and forged origins', async () => {
  const a = auth()
  const files = fs.readdirSync('src/app/api/crm', { recursive: true }).filter((p) => /route\.ts$/.test(p) && !/^(login|logout)[\\/]/.test(p))
  for (const file of files) {
    const effects = []
    const route = load(`src/app/api/crm/${file}`, { effects, stubs: { '@/lib/admin-session': a.admin } })
    for (const method of ['POST', 'PATCH', 'DELETE', 'PUT'].filter((m) => route[m])) {
      for (const cookie of [undefined, a.cookie]) {
        const result = await route[method](request('/api/crm/test', { method, cookie, origin: 'https://evil.test', body: {} }), { params: Promise.resolve({ id: '1', kind: 'homeowner' }) })
        assert.equal(result.status, 401, `${file} ${method}`)
        assert.deepEqual(effects, [], file)
      }
    }
  }
})

test('login and logout reject unrelated Vercel origins; login validates JSON shape', async () => {
  const a = auth({ FALCO_ADMIN_PASSWORD: 'synthetic-password' })
  const stubs = { '@/lib/admin-session': a.admin, '@/lib/public-form-guard': a.guard }
  const login = load('src/app/api/crm/login/route.ts', { env: { FALCO_ADMIN_PASSWORD: 'synthetic-password' }, stubs })
  const logout = load('src/app/api/crm/logout/route.ts', { stubs })
  for (const route of [login, logout]) {
    const r = await route.POST(request('/api/crm/login', { origin: 'https://unrelated.vercel.app', body: { password: 'synthetic-password' } }))
    assert.equal(r.status, 403)
    assert.equal(r.headers.get('set-cookie'), null)
  }
  for (const body of [null, [], { password: 123 }, { password: {} }]) {
    assert.equal((await login.POST(request('/api/crm/login', { body }))).status, 400)
  }
  const signedIn = await login.POST(request('/api/crm/login', { body: { password: 'synthetic-password' } }))
  assert.equal(signedIn.status, 200)
  for (const attribute of ['HttpOnly', 'Secure', 'SameSite=lax']) assert.ok(signedIn.headers.get('set-cookie').includes(attribute), attribute)
  const signedOut = await logout.POST(request('/api/crm/logout'))
  assert.equal(signedOut.status, 303)
  assert.match(signedOut.headers.get('set-cookie'), /Max-Age=0/i)
})

function webhookRequest(path, fields, { signed = false, signPath = path } = {}) {
  const raw = new URLSearchParams(fields).toString()
  const data = `${ORIGIN}${signPath}` + Object.keys(fields).sort().map((k) => k + fields[k]).join('')
  const signature = crypto.createHmac('sha1', 'synthetic-twilio-token').update(data).digest('base64')
  return request(path, { body: raw, headers: signed ? { 'x-twilio-signature': signature } : {} })
}
for (const name of ['twilio-webhook', 'twilio-status']) test(`${name}: no unsigned effects, even self-notify or disabled-validation requests`, async () => {
  const path = `/api/sms/${name}`
  const fields = { From: PHONE, To: '+16155550100', Body: 'Synthetic message', MessageSid: 'SMtest', MessageStatus: 'delivered' }
  for (const flag of [undefined, '0']) {
    const effects = []
    const route = load(`src/app/api/sms/${name}/route.ts`, { effects, env: { TWILIO_AUTH_TOKEN: 'synthetic-twilio-token', FALCO_NOTIFY_PHONE: PHONE, TWILIO_VALIDATE_SIGNATURES: flag } })
    assert.equal((await route.POST(webhookRequest(path, fields))).status, 403)
    assert.deepEqual(effects, [])
  }
  const route = load(`src/app/api/sms/${name}/route.ts`, { env: { TWILIO_AUTH_TOKEN: 'synthetic-twilio-token' }, stubs: { '@/lib/supabase-admin': { supabaseAdmin: null } } })
  assert.equal((await route.POST(webhookRequest(`${path}?tag=1`, fields, { signed: true }))).status, name === 'twilio-webhook' ? 200 : 503)
  assert.equal((await route.POST(webhookRequest(`${path}?tag=2`, fields, { signed: true, signPath: `${path}?tag=1` }))).status, 403)
})

test('legacy direct SMS cannot override the carrier registration gate', async () => {
  const effects = []
  const route = load('src/app/api/sms/twilio-send/route.ts', { effects, env: { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'synthetic', TWILIO_FROM_NUMBER: '+16155550100', TWILIO_A2P_REGISTERED: '0' }, stubs: { '@/lib/dialer-session': { getDialerOrOperatorSession: () => ({ caller: 'test' }) } } })
  const r = await route.POST(request('/api/sms/twilio-send', { body: { slug: 'test', to_phone: PHONE, body: 'Synthetic', override_quiet_hours: true } }))
  assert.equal(r.status, 451)
  assert.deepEqual(effects, [])
})

// Supabase promise-like queries: reads return synthetic rows, writes/provider sends trip a barrier.
function fakeDb(read, effects) {
  return { from(table) {
    const filters = {}; let columns
    const q = {
      select(c) { columns = c; return q }, eq(k, v) { filters[k] = v; return q },
      gte() { return q }, not() { return q }, limit() { return q }, order() { return q },
      maybeSingle() { return q },
      insert() { effects.push('insert'); throw new Error('Unexpected write') },
      update() { effects.push('update'); throw new Error('Unexpected write') },
      then(resolve, reject) { return Promise.resolve(read(table, filters, columns)).then(resolve, reject) },
    }
    return q
  } }
}
test('outreach sends stop on suppression/history/count failures before claiming or sending', async () => {
  for (const draft of [false, true]) for (const failed of draft ? ['suppression', 'recent', 'today'] : ['today']) {
    const effects = []
    const db = fakeDb((table, filters) => {
      if (table === 'outreach_campaigns') return { data: { id: 'c1', daily_cap: 25 }, error: null }
      if (table === 'outreach_drafts') return { data: { id: 'd1', signal: 'probate_notice', status: 'approved', to_email: 'test@example.test', contact_id: 'k1', subject: 'Test', body_text: 'Test' }, error: null }
      const slot = table === 'outreach_suppressions' ? 'suppression' : filters.to_email ? 'recent' : 'today'
      return slot === failed ? { data: null, count: null, error: { message: 'Synthetic failure' } } : { data: table === 'outreach_suppressions' ? null : [], count: 0, error: null }
    }, effects)
    const route = load(draft ? 'src/app/api/crm/outreach/drafts/[id]/send/route.ts' : 'src/app/api/crm/outreach/send/route.ts', { effects, env: { RESEND_API_KEY: 'synthetic' }, stubs: {
      '@/lib/admin-session': { getAdminSession: () => ({}) }, '@/lib/supabase-admin': { supabaseAdmin: db },
      '@/lib/estate-draft-review': { estateDraftBlock: async () => null },
      '@/lib/outreach': { sendGate: () => ({ send: true, reasons: [] }), remainingToday: () => 1, buildEmail: () => ({ subject: 'Test', text: 'Test' }) },
    } })
    const res = await route.POST(request('/api/crm/outreach/send', { body: { campaign_slug: 'test', dry_run: false } }), { params: Promise.resolve({ id: 'd1' }) })
    assert.equal(res.status, 503, `${draft ? 'draft' : 'campaign'} ${failed}`)
    assert.deepEqual(effects, [])
  }
})

test('healthy outreach checks still allow dry-run previews without sending', async () => {
  for (const draft of [false, true]) {
    const effects = []
    const db = fakeDb((table) => {
      if (table === 'outreach_campaigns') return { data: { id: 'c1', daily_cap: 25 }, error: null }
      if (table === 'outreach_drafts') return { data: { id: 'd1', signal: 'probate_notice', status: 'approved', to_email: 'test@example.test', contact_id: 'k1', subject: 'Test', body_text: 'Test' }, error: null }
      return { data: table === 'outreach_suppressions' && draft ? null : [], count: 0, error: null }
    }, effects)
    const route = load(draft ? 'src/app/api/crm/outreach/drafts/[id]/send/route.ts' : 'src/app/api/crm/outreach/send/route.ts', { effects, stubs: {
      '@/lib/admin-session': { getAdminSession: () => ({}) }, '@/lib/supabase-admin': { supabaseAdmin: db },
      '@/lib/estate-draft-review': { estateDraftBlock: async () => null },
      '@/lib/outreach': { sendGate: () => ({ send: true, reasons: [] }), remainingToday: () => 1, buildEmail: () => ({ subject: 'Test', text: 'Test' }) },
    } })
    const res = await route.POST(request('/api/crm/outreach/send', { body: { campaign_slug: 'test' } }), { params: Promise.resolve({ id: 'd1' }) })
    assert.equal(res.status, 200)
    assert.equal((await res.json()).dry_run, true)
    assert.deepEqual(effects, [])
  }
})

test('pipeline leads cannot use the inbox call path to skip research and logged DNC holds', async () => {
  const effects = []
  const calls = load('src/lib/crm-calls.ts')
  const db = fakeDb((table, filters) => ({ data: filters.source === 'form' ? null : { phone: PHONE, full_name: 'Synthetic', source: 'bot', phone_metadata: {} }, error: null }), effects)
  const route = load('src/app/api/crm/calls/route.ts', { effects, env: { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'synthetic', TWILIO_FROM_NUMBER: '+16155550100', FALCO_OPERATOR_PHONE: '+16155550122' }, stubs: {
    '@/lib/admin-session': { getAdminSession: () => ({}) }, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/crm-calls': { ...calls, quietHours: () => false },
    '@/lib/crm-calls-server': { ownerLabel: () => 'Synthetic', insertCall: async () => { effects.push('insert call'); return null } },
  } })
  const res = await route.POST(request('/api/crm/calls', { body: { kind: 'homeowner', inboxId: 'a1b2' } }))
  assert.equal(res.status, 404)
  assert.deepEqual(effects, [])
})

test('legitimate inbox calls still reach the mocked bridge after form-source and DNC checks', async () => {
  for (const kind of ['homeowner', 'buyer', 'partner', 'inquiry']) for (const dnc of [false, true]) {
    const effects = [], queries = [], placed = []
    const calls = load('src/lib/crm-calls.ts')
    const db = fakeDb((table, filters) => {
      queries.push({ table, filters })
      return { data: { phone: PHONE, full_name: 'Synthetic', phone_metadata: { dnc } }, error: null }
    }, effects)
    const a = auth()
    const route = load('src/app/api/crm/calls/route.ts', { effects, env: { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'synthetic', TWILIO_FROM_NUMBER: '+16155550100', FALCO_OPERATOR_PHONE: '+16155550122' }, stubs: {
      '@/lib/admin-session': a.admin, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/crm-calls': { ...calls, quietHours: () => false },
      '@/lib/crm-calls-server': { ownerLabel: () => 'Synthetic', insertCall: async () => 'synthetic-call', siteBase: () => ORIGIN,
        placeBridgeCall: async (o) => { placed.push(o); return { ok: true, sid: 'CAsynthetic' } }, updateCall: async () => {} },
    } })
    const res = await route.POST(request('/api/crm/calls', { cookie: a.cookie, body: { kind, inboxId: 'a1b2' } }))
    assert.equal(res.status, dnc ? 403 : 200)
    assert.equal(placed.length, dnc ? 0 : 1)
    assert.equal(queries[0].filters.source, kind === 'homeowner' ? 'form' : undefined)
    assert.deepEqual(effects, [])
  }
})

test('signed self-notify callbacks log exactly once without paid or outbound work', async () => {
  const effects = [], logged = []
  const route = load('src/app/api/sms/twilio-webhook/route.ts', { effects, env: { TWILIO_AUTH_TOKEN: 'synthetic-twilio-token', FALCO_NOTIFY_PHONE: PHONE }, stubs: {
    '@/lib/supabase-admin': { supabaseAdmin: { from(table) {
      assert.equal(table, 'sms_messages')
      return { insert: async (row) => { logged.push(row); return { error: null } } }
    } } },
  } })
  const r = await route.POST(webhookRequest('/api/sms/twilio-webhook', { From: PHONE, To: '+16155550100', Body: 'Synthetic message', MessageSid: 'SMtest' }, { signed: true }))
  assert.equal(r.status, 200)
  assert.equal(logged.length, 1)
  assert.equal(logged[0].twilio_sid, 'SMtest')
  assert.deepEqual(effects, [])
})

test('session verification rejects expired, forged and wrong-kind cookies', () => {
  const a = auth()
  const expired = a.signing.signSessionPayload({ kind: 'admin', exp: 1 })
  for (const cookie of [`falco_admin_session=${expired}`, 'falco_admin_session=bad.bad', a.cookie.replace(/.$/, '!'), a.dialerCookie]) {
    assert.equal(a.admin.getAdminSession(request('/api/crm/calls', { cookie })), null)
  }
  const output = new NextResponse()
  a.admin.setAdminSession(output)
  const sessionCookie = output.headers.get('set-cookie').split(';')[0]
  assert.ok(a.admin.getAdminSession(request('/api/crm/calls', { cookie: sessionCookie })))
})
