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
function load(file, { env = {}, stubs = {}, effects = [], now, fetchImpl } = {}) {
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
    if (id === '@/lib/message-guards') return load('src/lib/message-guards.ts', { env, stubs, effects, now, fetchImpl })
    if (id === '@/lib/supabase-admin') return { supabaseAdmin: { from: blocked('database read/write'), rpc: blocked('database RPC') } }
    if (id.startsWith('@/') || id === 'resend') return new Proxy({}, { get: (_, key) => blocked(`${id}.${String(key)}`) })
    throw new Error(`Unmocked import: ${id}`)
  }
  vm.runInNewContext(code.get(file), {
    exports: mod.exports, module: mod, require: req,
    process: { env: { NODE_ENV: 'production', ...env } },
    Buffer, URL, URLSearchParams, Headers, Response, Request, AbortSignal, Blob, FormData,
    console: { info() {}, warn() {}, error() {}, log() {} }, setTimeout,
    Date: now ? class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])) }
      static now() { return new Date(now).getTime() }
    } : Date,
    fetch: fetchImpl ?? blocked('fetch'),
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
  const guard = load('src/lib/public-form-guard.ts', { env, stubs: {
    '@/lib/supabase-admin': { supabaseAdmin: { rpc: async () => ({ data: { allowed: true, retry_after: 600 }, error: null }) } },
  } })
  const admin = load('src/lib/admin-session.ts', { env, stubs: { '@/lib/session-signing': signing, '@/lib/public-form-guard': guard } })
  const dialer = load('src/lib/dialer-session.ts', { env, stubs: { '@/lib/session-signing': signing, '@/lib/public-form-guard': guard } })
  const token = (kind) => signing.signSessionPayload({ kind, nonce: 'synthetic', caller: 'test', exp: Math.floor(Date.now() / 1000) + 300 })
  return { admin, dialer, guard, signing, cookie: `falco_admin_session=${token('admin')}`, dialerCookie: `falco_dialer_session=${token('dialer')}`, operatorCookie: `falco_operator_session=${token('operator')}` }
}

const crons = ['auto-promote-staging', 'sale-date-sync', 'sunday-call-sheet', 'sms-digest', 'sms-campaign', 'inbound-digest', 'refresh-dialer', 'call-recordings', 'outreach-signals', 'partner-digest', 'pipeline-watch']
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
  assert.equal((await route.POST(webhookRequest(`${path}?tag=1`, fields, { signed: true }))).status, 503)
  assert.equal((await route.POST(webhookRequest(`${path}?tag=2`, fields, { signed: true, signPath: `${path}?tag=1` }))).status, 403)
})

test('legacy direct SMS cannot override the carrier registration gate', async () => {
  const effects = []
  const route = load('src/app/api/sms/twilio-send/route.ts', { effects, env: { FALCO_OUTREACH_ENABLED: '1', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'synthetic', TWILIO_FROM_NUMBER: '+16155550100', TWILIO_A2P_REGISTERED: '0' }, stubs: { '@/lib/dialer-session': { getDialerOrOperatorSession: () => ({ caller: 'test' }) } } })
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
    const route = load(draft ? 'src/app/api/crm/outreach/drafts/[id]/send/route.ts' : 'src/app/api/crm/outreach/send/route.ts', { effects, env: { FALCO_OUTREACH_ENABLED: '1', RESEND_API_KEY: 'synthetic' }, stubs: {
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
  const route = load('src/app/api/crm/calls/route.ts', { effects, env: { FALCO_OUTREACH_ENABLED: '1', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'synthetic', TWILIO_FROM_NUMBER: '+16155550100', FALCO_OPERATOR_PHONE: '+16155550122' }, stubs: {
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
    const route = load('src/app/api/crm/calls/route.ts', { effects, env: { FALCO_OUTREACH_ENABLED: '1', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'synthetic', TWILIO_FROM_NUMBER: '+16155550100', FALCO_OPERATOR_PHONE: '+16155550122' }, stubs: {
      '@/lib/admin-session': a.admin, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/crm-calls': { ...calls, quietHours: () => false },
      // The route's decision is the contact gate's: the real one, which reads nothing for an inbox contact.
      '@/lib/contact-gate': load('src/lib/contact-gate.ts', { effects, stubs: { '@/lib/crm-calls': calls, '@/lib/crm-call-target': {}, '@/lib/lead-contact': {} } }),
      '@/lib/crm-calls-server': { ownerLabel: () => 'Synthetic', insertCall: async () => 'synthetic-call', textedStop: async () => false, siteBase: () => ORIGIN,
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

const smsEnv = { FALCO_OUTREACH_ENABLED: '1', TWILIO_AUTH_TOKEN: 'synthetic-twilio-token', TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_FROM_NUMBER: '+16155550100', TWILIO_A2P_REGISTERED: '1', FALCO_NOTIFY_PHONE: '+16155550199', OPENAI_API_KEY: 'synthetic' }
const smsCalls = load('src/lib/crm-calls.ts')
function inboundWorld(o = {}) {
  const w = { writes: [], settled: [], providers: [], effects: [], freshReads: 0 }
  const lead = { pipeline_lead_key: 'synthetic-lead', phone: PHONE, phone_metadata: o.metadata ?? {}, trustee_sale_date: null }
  const db = { rpc: async () => ({ data: { ok: true, id: 'synthetic-reservation' } }), from(table) {
    let columns, write
    const q = {
      in() { return q }, select(c) { columns = c; return q }, eq() { return q }, or() { return q }, limit() { return q }, order() { return q }, maybeSingle() { return q },
      insert(row) { write = { table, kind: 'insert', row }; return q }, update(row) { write = { table, kind: 'update', row }; return q },
      then(resolve, reject) {
        if (write) { w.writes.push(write); return Promise.resolve({ error: null }).then(resolve, reject) }
        let data
        if (table === 'homeowner_requests') {
          if (columns.includes('pipeline_lead_key')) data = o.unknown ? null : lead
          else { w.freshReads++; data = { ...lead, phone_metadata: o.freshMetadata ?? lead.phone_metadata } }
        } else if (table === 'dialer_activities') data = [{ notes: '[IN] Previous message', occurred_at: '2026-12-01T15:00:00Z' }]
        else throw new Error(`Unexpected table: ${table}`)
        return Promise.resolve({ data, error: w.freshReads && o.freshError ? { message: 'Synthetic failure' } : null }).then(resolve, reject)
      },
    }
    return q
  } }
  w.route = load('src/app/api/sms/twilio-webhook/route.ts', {
    env: { ...smsEnv, FALCO_SMS_AUTO_SEND: o.flag }, now: o.now ?? '2026-12-01T17:00:00Z', effects: w.effects,
    stubs: {
      '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/crm-calls': smsCalls,
      '@/lib/trustee-notice': { trusteeNoticeHold: (pm) => pm?.hold || null },
      '@/lib/sms-outreach': { settleSequenceOnInbound: async (...args) => w.settled.push(args) },
      '@/lib/house-opt-outs': { houseRefusal: async () => null },
      '@/lib/paid-data': { paidDataEnabled: async () => true },
      '@/lib/falco-sales-brain': { FALCO_SALES_BRAIN_SYSTEM_PROMPT: 'Synthetic', buildLeadContext: () => ({}), buildComposeUserMessage: () => 'Synthetic' },
    },
    fetchImpl: async (url, init) => {
      if (url === 'https://api.openai.com/v1/chat/completions') {
        w.providers.push('ai')
        return Response.json({ choices: [{ message: { content: JSON.stringify({ draft: 'Synthetic reply', confidence: 0.99, suggested_action: 'reply' }) } }] })
      }
      assert.match(url, /^https:\/\/api\.twilio\.com\//)
      const to = new URLSearchParams(init.body).get('To')
      assert.ok([PHONE, smsEnv.FALCO_NOTIFY_PHONE].includes(to))
      w.providers.push(to === PHONE ? 'owner' : 'notify')
      return Response.json({ sid: 'SMsynthetic', status: 'queued' })
    },
  })
  w.run = async (body = 'Thanks for the information') => {
    const res = await w.route.POST(webhookRequest('/api/sms/twilio-webhook', { From: PHONE, To: smsEnv.TWILIO_FROM_NUMBER, Body: body, MessageSid: 'SMsynthetic' }, { signed: true }))
    assert.equal(res.status, 200)
    assert.deepEqual(w.effects, [])
    return res.text()
  }
  return w
}

test('SMS automation requires exact opt-in before AI, notifications or drafts, including unknown and held leads', async () => {
  for (const flag of [undefined, '', '0', 'true', 'false', ' 1 ']) for (const lead of [{}, { unknown: true }, { metadata: { hold: 'cancelled' } }]) {
    const w = inboundWorld({ flag, ...lead })
    assert.doesNotMatch(await w.run(), /<Message>/)
    assert.deepEqual(w.providers, [])
    assert.equal(w.writes.filter((x) => x.table === 'sms_messages' && x.row.direction === 'in').length, 1)
    assert.equal(w.writes.filter((x) => x.row.direction === 'out').length, 0)
    assert.equal(w.settled.length, lead.unknown ? 0 : 1)
  }
})

test('disabled outbound still records STOP and retires the drip without TwiML sends', async () => {
  for (const flag of [undefined, '0', '1']) {
    const w = inboundWorld({ flag })
    assert.equal((await w.run('STOP')).includes('<Message>'), flag === '1')
    assert.deepEqual(w.providers, [])
    assert.deepEqual(w.settled, [])
    assert.equal(w.writes.find((x) => x.table === 'sms_outreach_state').row.status, 'opted_out')
    assert.equal(w.writes.find((x) => x.kind === 'update').row.phone_metadata.dnc, true)
  }
})

const blockedSmsMetadata = [{ dnc: true }, { dnc: 'true' }, { dnc: 'dnc' }, { dnc_status: true }, { dnc_status: 'true' },
  { dnc: false, dnc_status: ' DNC ' }, { batchdata_skip_trace: { primary_dnc: true } },
  { batchdata_skip_trace: { all_phones: [{ number: PHONE, dnc: true }] } }]
test('initial DNC representations stop AI and provider work even with explicit opt-in', async () => {
  for (const metadata of blockedSmsMetadata) {
    const w = inboundWorld({ flag: '1', metadata })
    await w.run()
    assert.deepEqual(w.providers, [], JSON.stringify(metadata))
    assert.equal(w.freshReads, 0)
  }
})

test('DNC added during drafting and failed fresh reads block the provider send', async () => {
  for (const state of [...blockedSmsMetadata.map((freshMetadata) => ({ freshMetadata })), { freshError: true }]) {
    const w = inboundWorld({ flag: '1', ...state })
    await w.run()
    assert.deepEqual(w.providers, ['ai'], JSON.stringify(state))
    assert.equal(w.freshReads, 1)
    assert.equal(w.writes.filter((x) => x.row.direction === 'out').length, 0)
  }
})

const smsWindows = [
  ['2026-12-01T13:59:00Z', true, true], ['2026-12-01T14:00:00Z', false, false],
  ['2026-12-02T01:59:00Z', false, false], ['2026-12-02T02:00:00Z', false, true],
  ['2026-12-02T02:59:00Z', false, true], ['2026-12-02T03:00:00Z', true, true],
  ['2026-07-01T12:59:00Z', true, true], ['2026-07-01T13:00:00Z', false, false],
  ['2026-07-02T01:59:00Z', false, false], ['2026-07-02T02:00:00Z', true, true],
  ['2026-03-08T07:59:00Z', true, true], ['2026-03-08T08:00:00Z', true, true],
  ['2026-11-01T06:59:00Z', true, true], ['2026-11-01T07:00:00Z', true, true],
]
test('opted-in webhook sends or queues at real Central winter, summer and DST boundaries', async () => {
  for (const [now, quiet] of smsWindows) {
    const w = inboundWorld({ flag: '1', now })
    await w.run()
    assert.deepEqual(w.providers, quiet ? ['ai', 'notify'] : ['ai', 'owner', 'notify'], now)
    const out = w.writes.find((x) => x.table === 'sms_messages' && x.row.direction === 'out')
    assert.equal(out.row.status, quiet ? 'pending_approval' : 'auto_sent', now)
    if (quiet) assert.equal(out.row.escalation_reason, 'quiet_hours')
  }
})

test('direct SMS uses Central quiet hours and cannot bypass them with override_quiet_hours', async () => {
  for (const [now, quiet] of smsWindows) for (const override of [false, true]) {
    const effects = []
    let reads = 0
    const route = load('src/app/api/sms/twilio-send/route.ts', { now, effects, env: smsEnv, stubs: {
      '@/lib/crm-calls': smsCalls, '@/lib/dialer-session': { getDialerOrOperatorSession: () => ({}) },
      '@/lib/supabase-admin': { supabaseAdmin: fakeDb(() => { reads++; return { data: null, error: null } }, effects) },
    } })
    const res = await route.POST(request('/api/sms/twilio-send', { body: { slug: 'test', to_phone: PHONE, body: 'Synthetic', override_quiet_hours: override } }))
    assert.equal(res.status, quiet ? 403 : 409, `${now}, override=${override}`)
    assert.equal(reads, quiet ? 0 : 1)
    assert.deepEqual(effects, [])
  }
})

test('approval clocks retain the stricter CRM winter cutoff before claims or sends', async () => {
  const approve = load('src/lib/sms-draft-approval.ts')
  for (const [now, legacyQuiet, crmQuiet] of smsWindows) for (const mode of ['legacy', 'crm']) {
    const effects = []
    const server = load('src/lib/sms-draft-approval-server.ts', { now, effects, env: smsEnv, stubs: { '@/lib/crm-calls': smsCalls } })
    const deps = server.approvalDeps({ host: 'falco.llc', mode })
    const quiet = mode === 'crm' ? crmQuiet : legacyQuiet
    assert.equal(deps.quietHours(), quiet, `${mode} ${now}`)
    assert.equal(server.legacyQuietHourCT(), legacyQuiet)
    let checks = 0
    const res = await approve.approveDraft({ ...deps,
      getPendingDraft: async () => ({ id: 1, listing_slug: 'test', to_phone: PHONE, body: 'Synthetic' }),
      leadBlock: async () => { checks++; return { status: 409, error: 'Synthetic boundary' } },
    }, { id: 1, actor: 'test' })
    assert.equal(res.status, quiet ? 403 : 409)
    assert.equal(checks, quiet ? 0 : 1)
    assert.deepEqual(effects, [])
  }
})
