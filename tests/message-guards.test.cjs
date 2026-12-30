// Every provider and database call is synthetic. SQL locking is tested by the parent migration suite.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const crypto = require('node:crypto')
const ts = require('typescript')
const { NextRequest, NextResponse } = require('next/server')

const PHONE = '+16155550111', FROM = '+16155550100', NOTIFY = '+16155550199'
const SID = 'SM' + 'a'.repeat(32)
const ENV = { FALCO_OUTREACH_ENABLED: '1', FALCO_SMS_AUTO_SEND: '1', TWILIO_A2P_REGISTERED: '1',
  TWILIO_ACCOUNT_SID: 'ACsynthetic', TWILIO_AUTH_TOKEN: 'synthetic', TWILIO_FROM_NUMBER: FROM,
  FALCO_NOTIFY_PHONE: NOTIFY, OPENAI_API_KEY: 'synthetic', RESEND_API_KEY: 'synthetic' }
const cache = new Map()
function load(file, options = {}) {
  const { env = {}, db = null, stubs = {}, fetchImpl } = options
  const fail = (name) => () => { throw new Error(`Unexpected ${name}`) }
  if (!cache.has(file)) cache.set(file, ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText)
  const mod = { exports: {} }
  const req = (id) => {
    if (id in stubs) return stubs[id]
    if (id === 'next/server') return { NextRequest, NextResponse }
    if (id === 'node:crypto') return crypto
    if (id === 'server-only') return {}
    if (id === '@/lib/supabase-admin') return { supabaseAdmin: db }
    if (id === '@/lib/message-guards') return load('src/lib/message-guards.ts', options)
    if (id === '@/lib/admin-session') return { getAdminSession: () => ({}) }
    if (id === '@/lib/dialer-session') return { getDialerOrOperatorSession: () => ({}) }
    if (id.startsWith('@/')) return new Proxy({}, { get: (_, name) => fail(`${id}.${String(name)}`) })
    throw new Error(`Unmocked import ${id}`)
  }
  vm.runInNewContext(cache.get(file), { module: mod, exports: mod.exports, require: req,
    process: { env }, Buffer, URLSearchParams, URL, Response, console: { log() {}, warn() {}, info() {}, error() {} },
    Date, setTimeout, fetch: fetchImpl ?? fail('provider call'),
  }, { filename: file })
  return mod.exports
}
function request(path, body, signed = false) {
  const url = `https://falco.llc${path}`
  const headers = { host: 'falco.llc', origin: 'https://falco.llc' }
  if (signed) headers['x-twilio-signature'] = crypto.createHmac('sha1', ENV.TWILIO_AUTH_TOKEN)
    .update(url + Object.keys(body).sort().map((key) => key + body[key]).join('')).digest('base64')
  return new NextRequest(url, { method: 'POST', headers, body: signed ? new URLSearchParams(body).toString() : JSON.stringify(body) })
}
function queryDb(read, write = () => ({ error: null })) {
  return { from(table) {
    let mutation, filters = {}, columns
    const q = { select(value) { columns = value; return q }, eq(k, v) { filters[k] = v; return q },
      is(k, v) { filters[k] = v; return q }, in() { return q }, or() { return q }, gte() { return q }, not() { return q },
      order() { return q }, limit() { return q }, maybeSingle() { return q }, single() { return q },
      insert(row) { mutation = { kind: 'insert', row }; return q }, update(row) { mutation = { kind: 'update', row }; return q },
      then(resolve, reject) { return Promise.resolve().then(() => mutation ? write(table, mutation, filters) : read(table, filters, columns)).then(resolve, reject) },
    }
    return q
  } }
}

test('calls switch turns on calls alone: texts and email stay refused', async () => {
  const db = { rpc() { assert.fail('No RPC while outreach is off') }, from() { assert.fail('No read while outreach is off') } }
  for (const flag of [undefined, '', '0', 'true', ' 1 ', '01']) {
    const off = load('src/lib/message-guards.ts', { env: { ...ENV, FALCO_OUTREACH_ENABLED: undefined, FALCO_CALLS_ENABLED: flag }, db })
    assert.equal(off.callsEnabled(), false, String(flag))
  }
  assert.equal(load('src/lib/message-guards.ts', { env: { ...ENV }, db }).callsEnabled(), true, 'outreach on turns calls on too')
  const env = { ...ENV, FALCO_OUTREACH_ENABLED: undefined, FALCO_CALLS_ENABLED: '1' }
  const guard = load('src/lib/message-guards.ts', { env, db })
  assert.equal(guard.callsEnabled(), true)
  assert.equal(guard.outreachEnabled(), false)
  assert.equal((await guard.reserveSmsAttempt()).reason, 'outreach_disabled')
  assert.equal((await guard.reserveOutreachSend({ campaignId: 'c', contactId: 'k', email: 'x@example.test' })).reason, 'outreach_disabled')
  assert.equal((await load('src/lib/sms-outreach.ts', { env, db }).sendTwilioSms(PHONE, 'Synthetic')).ok, false)
  const stubs = { resend: { Resend: class { constructor() { assert.fail('Provider constructed while outreach is off') } } } }
  for (const route of ['src/app/api/sms/twilio-send/route.ts', 'src/app/api/sms/approve-draft/route.ts',
    'src/app/api/crm/outreach/send/route.ts', 'src/app/api/crm/outreach/drafts/[id]/send/route.ts']) {
    const res = await load(route, { env, db, stubs }).POST(request('/api/test', { id: 1, action: 'approve', dry_run: false }), { params: Promise.resolve({ id: 'd' }) })
    assert.equal(res.status, 409, route)
  }
  // Past the switch: the call route moves on to its own setup check, which this loader leaves unstubbed.
  await assert.rejects(load('src/app/api/crm/calls/route.ts', { env, db, stubs }).POST(request('/api/test', { id: 1 })), /Unexpected @\/lib\/crm-calls\.callEnv/)
  const off = await load('src/app/api/crm/calls/route.ts', { env: { ...env, FALCO_CALLS_ENABLED: '0' }, db, stubs }).POST(request('/api/test', { id: 1 }))
  assert.equal(off.status, 409)
})

test('global switch accepts only the exact string 1, before RPC/provider work', async () => {
  for (const flag of [undefined, '', '0', 'true', 'yes', ' 1 ', '01']) {
    const env = { ...ENV, FALCO_OUTREACH_ENABLED: flag }
    const db = { rpc() { assert.fail('No RPC while disabled') }, from() { assert.fail('No read while disabled') } }
    const guard = load('src/lib/message-guards.ts', { env, db })
    assert.equal(guard.outreachEnabled(), false)
    assert.equal((await guard.claimSmsWebhook(SID, {})).reason, 'outreach_disabled')
    assert.equal((await guard.reserveSmsAttempt()).reason, 'outreach_disabled')
    assert.equal((await guard.reserveOutreachSend({ campaignId: 'c', contactId: 'k', email: 'x@example.test' })).reason, 'outreach_disabled')
    assert.equal((await load('src/lib/sms-outreach.ts', { env, db }).sendTwilioSms(PHONE, 'Synthetic')).ok, false)
    for (const route of ['src/app/api/crm/calls/route.ts', 'src/app/api/sms/twilio-send/route.ts',
      'src/app/api/sms/approve-draft/route.ts', 'src/app/api/crm/outreach/send/route.ts', 'src/app/api/crm/outreach/drafts/[id]/send/route.ts']) {
      const stubs = { resend: { Resend: class { constructor() { assert.fail('Provider constructed while disabled') } } } }
      const res = await load(route, { env, db, stubs }).POST(request('/api/test', { id: 1, action: 'approve', dry_run: false }), { params: Promise.resolve({ id: 'd' }) })
      assert.equal(res.status, 409, route)
    }
    for (const mode of ['crm', 'legacy']) {
      const deps = load('src/lib/sms-draft-approval-server.ts', { env, db }).approvalDeps({ host: 'falco.llc', mode })
      assert.equal((await deps.leadBlock('slug', PHONE)).status, 409)
      assert.equal(deps.noLeadRefusal().status, 409)
      assert.equal(await deps.claim(1, 'Synthetic'), false)
    }
  }
})

test('webhook claim uses stable digest and sends no raw phone or message to RPC', async () => {
  const calls = []
  const guard = load('src/lib/message-guards.ts', { env: ENV, db: { rpc: async (...args) => { calls.push(args); return { data: { ok: true }, error: null } } } })
  assert.equal((await guard.claimSmsWebhook(SID, { From: PHONE, Body: 'Synthetic private message' })).ok, true)
  await guard.claimSmsWebhook(SID, { Body: 'Synthetic private message', From: PHONE })
  assert.equal(calls[0][0], 'claim_sms_webhook')
  assert.deepEqual(Object.keys(calls[0][1]).sort(), ['p_digest', 'p_sid'])
  assert.equal(calls[0][1].p_sid, SID)
  assert.match(calls[0][1].p_digest, /^[0-9a-f]{64}$/)
  assert.equal(calls[0][1].p_digest, calls[1][1].p_digest)
  assert.ok(!JSON.stringify(calls).includes(PHONE))
})

test('RPC errors, exceptions, missing or ambiguous payloads fail closed', async () => {
  for (const result of [null, {}, { data: null }, { data: { ok: 'true' } }, { data: { ok: false } },
    { data: { ok: true }, error: { message: 'SQL failed' } }, new Error('transport')]) {
    const guard = load('src/lib/message-guards.ts', { env: ENV, db: { rpc: async () => { if (result instanceof Error) throw result; return result } } })
    assert.equal((await guard.claimSmsWebhook(SID, {})).ok, false)
    assert.equal((await guard.reserveSmsAttempt()).ok, false)
    assert.equal((await guard.reserveOutreachSend({ campaignId: 'c', contactId: 'k', email: 'x@example.test' })).ok, false)
  }
  for (const data of [{ ok: true }, { ok: true, id: 'id' }, { ok: true, id: 'id', reserved_subject: 1, reserved_body_text: 'body' }]) {
    const guard = load('src/lib/message-guards.ts', { env: ENV, db: { rpc: async () => ({ data }) } })
    assert.equal((await guard.reserveOutreachSend({ campaignId: 'c', contactId: 'k', email: 'x@example.test' })).ok, false)
  }
})

function emailWorld({ draft = false, result, flag = '1', throws = false, preview = false } = {}) {
  const w = { rpc: [], providers: [], writes: [] }
  const campaign = { id: 'campaign', daily_cap: 10, subject: 'Subject', body_text: 'Body' }
  const db = queryDb((table) => {
    if (table === 'outreach_campaigns') return { data: campaign }
    if (table === 'outreach_contacts') return { data: [{ id: 'contact', email: 'owner@example.test' }] }
    if (table === 'outreach_drafts') return { data: { id: 'draft', signal: 'probate_notice', status: 'approved', contact_id: 'contact', to_email: 'owner@example.test', subject: 'Subject', body_text: 'Body' } }
    return { data: table === 'outreach_suppressions' && draft ? null : [], count: 0, error: null }
  }, (table, mutation) => { w.writes.push({ table, ...mutation }); return { error: null } })
  db.rpc = async (name, args) => { w.rpc.push({ name, args }); if (result instanceof Error) throw result; return result ?? { data: { ok: true, id: 'reservation', reserved_subject: 'Subject', reserved_body_text: 'Body' } } }
  const route = load(draft ? 'src/app/api/crm/outreach/drafts/[id]/send/route.ts' : 'src/app/api/crm/outreach/send/route.ts', {
    env: { ...ENV, FALCO_OUTREACH_ENABLED: flag }, db, stubs: {
      '@/lib/outreach': { sendGate: () => ({ send: true, reasons: [] }), remainingToday: () => 1, buildEmail: () => ({ subject: 'Rendered subject', text: 'Rendered body' }) },
      '@/lib/estate-draft-review': { estateDraftBlock: async () => null },
      resend: { Resend: class { emails = { send: async (...args) => { w.providers.push(args); if (throws) throw new Error('Uncertain provider result'); return { data: { id: 'provider' } } } } } },
    },
  })
  w.run = () => route.POST(request('/api/test', { campaign_slug: 'c', dry_run: preview }), { params: Promise.resolve({ id: 'draft' }) })
  return w
}

test('both email paths reserve before send and use the reservation as provider idempotency key', async () => {
  for (const draft of [false, true]) {
    const w = emailWorld({ draft })
    assert.equal((await w.run()).status, 200)
    assert.equal(w.rpc.length, 1)
    assert.equal(w.rpc[0].name, 'reserve_outreach_send')
    assert.equal(w.rpc[0].args.p_draft_id, draft ? 'draft' : null)
    assert.equal(w.providers.length, 1)
    assert.equal(w.providers[0][1].idempotencyKey, 'outreach/reservation')
    assert.equal(w.writes.filter((x) => x.kind === 'insert').length, 0, 'no non-atomic queued insert')
  }
})

test('both email routes refuse provider work on database errors and business denials', async () => {
  for (const draft of [false, true]) for (const result of [new Error('transport'), { error: { message: 'db' } }, { data: { ok: true } },
    ...['outreach_disabled', 'suppressed', 'daily_cap', 'duplicate', 'draft_changed', 'recipient_recent'].map((reason) => ({ data: { ok: false, reason } }))]) {
    const w = emailWorld({ draft, result })
    const res = await w.run()
    assert.equal(w.providers.length, 0)
    assert.ok([200, 409, 503].includes(res.status))
    assert.equal(w.writes.length, 0)
  }
})

test('changed content after preview is not sent; reservation remains consumed', async () => {
  for (const draft of [false, true]) for (const field of ['reserved_subject', 'reserved_body_text']) {
    const w = emailWorld({ draft, result: { data: { ok: true, id: 'reservation', reserved_subject: 'Subject', reserved_body_text: 'Body', [field]: 'Changed' } } })
    await w.run()
    assert.equal(w.providers.length, 0)
    assert.equal(w.writes.length, 0)
  }
})

test('uncertain provider failure never releases reservation for automated retry', async () => {
  for (const draft of [false, true]) {
    const w = emailWorld({ draft, throws: true })
    const res = await w.run()
    assert.equal(res.status, 502)
    assert.match((await res.json()).error, /unknown.*retained/)
    assert.equal(w.providers.length, 1)
    assert.equal(w.writes.length, 0)
  }
})

test('email previews work when outreach is disabled and never reserve', async () => {
  for (const draft of [false, true]) {
    const w = emailWorld({ draft, flag: '0', preview: true })
    const res = await w.run()
    assert.equal(res.status, 200)
    assert.equal(w.rpc.length, 0)
    assert.equal(w.providers.length, 0)
  }
})

function webhookWorld({ enabled = '1', status = false, rpcResult, stopFailure = false, logFailure = false, budgetResult, unknown = false, paid = true } = {}) {
  const w = { providers: [], writes: [], claims: [], budgets: [], settled: [], stopFailure }
  const lead = { pipeline_lead_key: 'slug', phone: PHONE, phone_metadata: {}, trustee_sale_date: null }
  const claimed = new Set()
  const db = queryDb((table) => ({ data: table === 'homeowner_requests' ? (unknown ? null : lead) : [] }), (table, mutation) => {
    w.writes.push({ table, ...mutation })
    if (table === 'sms_messages' && logFailure) return { error: { message: 'temporary log failure' } }
    if (table === 'homeowner_requests' && w.stopFailure) { w.stopFailure = false; return { error: { message: 'temporary failure' } } }
    return { error: null }
  })
  db.rpc = async (name, args) => {
    if (name === 'reserve_outbound_attempt') {
      w.budgets.push(args)
      if (budgetResult instanceof Error) throw budgetResult
      if (typeof budgetResult === 'function') return budgetResult(w.budgets.length)
      return budgetResult ?? { data: { ok: true, id: `reservation-${w.budgets.length}` } }
    }
    w.claims.push({ name, args })
    if (rpcResult) { if (rpcResult instanceof Error) throw rpcResult; return rpcResult }
    if (claimed.has(args.p_sid)) return { data: { ok: false, reason: 'duplicate' } }
    claimed.add(args.p_sid)
    return { data: { ok: true } }
  }
  w.run = async (body = 'Thanks', extra = {}) => {
    // New module instance per delivery, shared persistence: no process-local dedupe.
    const path = `/api/sms/${status ? 'twilio-status' : 'twilio-webhook'}`
    const route = load(`src/app${path}/route.ts`, { env: { ...ENV, FALCO_OUTREACH_ENABLED: enabled }, db,
      stubs: {
        '@/lib/sms-outreach': { settleSequenceOnInbound: async (...args) => w.settled.push(args) },
        '@/lib/paid-data': { paidDataEnabled: async () => paid },
        '@/lib/house-opt-outs': { houseRefusal: async (...args) => { w.house = args; return w.houseAnswer ? w.houseAnswer() : null } },
        '@/lib/crm-calls': { OPTOUT_RE: /^\s*stop\b/i, dncReason: () => null, quietHours: () => false },
        '@/lib/trustee-notice': { trusteeNoticeHold: () => null },
        '@/lib/falco-sales-brain': { buildLeadContext: () => ({}), buildComposeUserMessage: () => 'Synthetic', FALCO_SALES_BRAIN_SYSTEM_PROMPT: 'Synthetic' },
      }, fetchImpl: async (url, init) => {
        w.providers.push(url.includes('openai') ? 'ai' : new URLSearchParams(init.body).get('To'))
        return url.includes('openai') ? Response.json({ choices: [{ message: { content: JSON.stringify({ draft: 'Synthetic reply', confidence: 1, suggested_action: 'reply' }) } }] }) : Response.json({ sid: 'SMout', status: 'queued' })
      },
    })
    return route.POST(request(path, { From: PHONE, To: status ? PHONE : FROM, Body: body, MessageSid: SID, MessageStatus: status ? 'failed' : 'received', ...extra }, true))
  }
  return w
}

test('webhook redeliveries across fresh handlers run AI and notifications only once', async () => {
  const w = webhookWorld()
  const responses = await Promise.all([w.run(), w.run(), w.run()])
  assert.ok(responses.every((r) => r.status === 200))
  assert.deepEqual(w.providers, ['ai', PHONE, NOTIFY])
  assert.equal(w.claims.length, 3)
  assert.equal(w.budgets.length, 2, 'owner reply and operator notification each consume one SMS attempt')
})

test('callback status remains logged while notifications are disabled or deduplicated', async () => {
  for (const enabled of ['0', '1']) {
    const w = webhookWorld({ enabled, status: true })
    await w.run(); await w.run(); await w.run('Thanks', { MessageStatus: 'undelivered' })
    assert.equal(w.writes.length, 3)
    assert.deepEqual(w.providers, enabled === '1' ? [NOTIFY] : [])
    assert.equal(w.budgets.length, enabled === '1' ? 1 : 0)
  }
})

test('an opt-out at the address, or one that cannot be read, stops the automatic reply and the direct text', async () => {
  for (const answer of [() => 'Someone at this address asked not to be contacted.', () => { throw new Error('down') }]) {
    const w = webhookWorld()
    w.houseAnswer = answer
    assert.equal((await w.run()).status, 200)
    assert.deepEqual(w.providers, ['ai', NOTIFY], 'Patrick still hears about the message; the owner gets nothing')
    assert.equal(w.house[1], PHONE)
    const db = queryDb(() => ({ data: { phone_metadata: {} } }))
    db.rpc = async () => assert.fail('No send may be reserved')
    const route = load('src/app/api/sms/twilio-send/route.ts', { env: ENV, db, stubs: { '@/lib/trustee-notice': { trusteeNoticeHold: () => null },
      '@/lib/crm-calls': { quietHours: () => false }, '@/lib/house-opt-outs': { houseRefusal: async () => answer() } } })
    const res = await route.POST(request('/api/sms/twilio-send', { slug: 'slug', to_phone: PHONE, body: 'Synthetic' }))
    assert.ok([403, 503].includes(res.status))
  }
})

test('webhook RPC refusal or failure blocks AI, sends, drafts and notifications', async () => {
  for (const status of [false, true]) for (const rpcResult of [new Error('transport'), { error: { message: 'SQL' } },
    { data: { ok: false, reason: 'outreach_disabled' } }, { data: { ok: false, reason: 'duplicate' } }, { data: null }]) {
    const w = webhookWorld({ status, rpcResult })
    await w.run()
    assert.deepEqual(w.providers, [])
    assert.equal(w.writes.filter((x) => x.row.direction === 'out').length, 0)
  }
})

test('STOP persists suppression while off, retries failures, and repeated STOP never resends confirmation', async () => {
  for (const enabled of ['0', '1']) {
    const w = webhookWorld({ enabled, stopFailure: true })
    assert.equal((await w.run('STOP')).status, 503)
    assert.equal(w.claims.length, 0, 'failed suppression is not claimed')
    const success = await w.run('STOP')
    assert.equal(success.status, 200)
    assert.equal((await success.text()).includes('<Message>'), enabled === '1')
    assert.doesNotMatch(await (await w.run('STOP')).text(), /<Message>/)
    assert.equal(w.writes.filter((x) => x.table === 'homeowner_requests' && x.row.phone_metadata.dnc === true).length, 3)
    assert.equal(w.writes.filter((x) => x.table === 'sms_outreach_state' && x.row.status === 'opted_out').length, 2)
    assert.deepEqual(w.providers, [])
  }
})

test('inbound logging errors prevent claims and providers but do not prevent STOP writes', async () => {
  for (const enabled of ['0', '1']) for (const body of ['STOP', 'Thanks']) {
    const w = webhookWorld({ enabled, logFailure: true })
    assert.equal((await w.run(body)).status, 503)
    assert.deepEqual(w.providers, [])
    assert.deepEqual(w.claims, [])
    assert.equal(w.writes.filter((x) => x.table === 'homeowner_requests' && x.row.phone_metadata.dnc === true).length, body === 'STOP' ? 1 : 0)
  }
})

test('reserved drafts cannot be edited and unclaimed edits use a conditional update', async () => {
  for (const reserved of [false, true]) {
    const writes = []
    const db = queryDb(() => ({ data: { id: 'draft', status: 'approved', send_id: reserved ? 'reserved' : null } }), (table, mutation, filters) => {
      writes.push({ table, ...mutation, filters }); return { data: mutation.row, error: null }
    })
    const route = load('src/app/api/crm/outreach/drafts/[id]/route.ts', { db })
    const result = await route.PATCH(request('/api/test', { subject: 'New subject' }), { params: Promise.resolve({ id: 'draft' }) })
    assert.equal(result.status, reserved ? 409 : 200)
    assert.equal(writes.length, reserved ? 0 : 1)
    if (!reserved) assert.equal(writes[0].filters.send_id, null)
  }
})

test('SMS cap uses the existing setting, defaults to 75 and clamps consistently to 1..500', async () => {
  for (const [configured, expected] of [[undefined, 75], ['', 75], ['garbage', 75], ['Infinity', 75],
    ['0', 1], ['-10', 1], ['0.5', 1], ['15', 15], [' 25 ', 25], ['30.8', 30], ['501', 500], ['10000', 500]]) {
    const calls = []
    const db = queryDb(() => ({ data: null, count: 0 }))
    db.rpc = async (name, args) => { calls.push({ name, args }); return { data: { ok: true, id: 'reservation' } } }
    const options = { env: { ...ENV, FALCO_SMS_DAILY_CAP: configured }, db }
    const guard = load('src/lib/message-guards.ts', options)
    assert.equal(guard.smsDailyCap(), expected)
    const preview = await load('src/lib/sms-outreach.ts', options).dailyCapRemaining()
    assert.equal(preview.cap, Math.min(15, expected), 'preview trust ramp keeps the same clamped ceiling')
    await guard.reserveSmsAttempt(); await guard.reserveSmsAttempt()
    assert.ok(calls.every((call) => call.name === 'reserve_outbound_attempt' && call.args.p_channel === 'sms' && call.args.p_limit === expected))
    assert.notEqual(calls[0].args.p_key, calls[1].args.p_key)
    assert.match(calls[0].args.p_key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.deepEqual(Object.keys(calls[0].args).sort(), ['p_channel', 'p_key', 'p_limit'])
  }
})

const deniedBudgets = [new Error('transport'), { error: { message: 'SQL failure' } }, { data: null },
  { data: { ok: true } }, { data: { ok: true, id: 12 } }, { data: { ok: 'true', id: 'x' } },
  { data: { ok: false, reason: 'daily_limit' } }, { data: { ok: false, reason: 'outreach_disabled' } }]

test('SMS helper, approval provider hook and direct route never call Twilio on reservation failure or denial', async () => {
  for (const result of deniedBudgets) for (const path of ['shared', 'approval', 'direct']) {
    let reserved = 0
    const db = queryDb(() => ({ data: { phone_metadata: {} } }))
    db.rpc = async (name) => {
      assert.equal(name, 'reserve_outbound_attempt'); reserved++
      if (result instanceof Error) throw result
      return result
    }
    const options = { env: ENV, db }
    const shared = load('src/lib/sms-outreach.ts', options)
    if (path === 'shared') assert.equal((await shared.sendTwilioSms(PHONE, 'Synthetic')).ok, false)
    else if (path === 'approval') {
      const deps = load('src/lib/sms-draft-approval-server.ts', { ...options, stubs: { '@/lib/sms-outreach': shared } }).approvalDeps({ host: 'falco.llc', mode: 'crm' })
      assert.equal((await deps.send(PHONE, 'Synthetic')).ok, false)
    } else {
      const route = load('src/app/api/sms/twilio-send/route.ts', { ...options, stubs: {
        '@/lib/trustee-notice': { trusteeNoticeHold: () => null }, '@/lib/crm-calls': { quietHours: () => false }, '@/lib/house-opt-outs': { houseRefusal: async () => null },
      } })
      const res = await route.POST(request('/api/sms/twilio-send', { slug: 'slug', to_phone: PHONE, body: 'Synthetic' }))
      assert.ok([409, 503].includes(res.status))
    }
    assert.equal(reserved, 1, path)
  }
})

test('webhook owner replies, notifications and STOP confirmations require SMS reservations', async () => {
  for (const budgetResult of deniedBudgets) for (const kind of ['owner', 'unknown', 'status', 'stop']) {
    const w = webhookWorld({ budgetResult, unknown: kind === 'unknown', status: kind === 'status' })
    const res = await w.run(kind === 'stop' ? 'STOP' : 'Thanks')
    assert.doesNotMatch(await res.text(), /<Message>/)
    assert.deepEqual(w.providers, kind === 'owner' ? ['ai'] : [], kind)
    assert.equal(w.budgets.length, 1, kind)
    if (kind === 'stop') assert.equal(w.writes.filter((x) => x.table === 'homeowner_requests' && x.row.phone_metadata.dnc).length, 1)
  }
})

test('owner SMS and operator notification share the same channel budget', async () => {
  const w = webhookWorld({ budgetResult: (n) => ({ data: n === 1 ? { ok: true, id: 'one-slot' } : { ok: false, reason: 'daily_limit' } }) })
  await w.run()
  assert.deepEqual(w.providers, ['ai', PHONE])
  assert.equal(w.budgets.length, 2)
  assert.ok(w.budgets.every((b) => b.p_channel === 'sms' && b.p_limit === 75))
})

test('each provider attempt consumes one reservation even when Twilio fails; approval hook does not reserve twice', async () => {
  for (const approved of [false, true]) for (const failure of ['http', 'timeout']) {
    const calls = [], providers = []
    const db = { rpc: async (name, args) => { calls.push({ name, args }); return { data: { ok: true, id: `attempt-${calls.length}` } } } }
    const options = { env: ENV, db, fetchImpl: async (url) => {
      assert.equal(calls.length, providers.length + 1, 'reservation exists before every provider call')
      providers.push(url)
      if (failure === 'timeout') throw new Error('Uncertain delivery')
      return Response.json({ message: 'Failed' }, { status: 502 })
    } }
    const shared = load('src/lib/sms-outreach.ts', options)
    const send = approved ? load('src/lib/sms-draft-approval-server.ts', { ...options, stubs: { '@/lib/sms-outreach': shared } })
      .approvalDeps({ host: 'falco.llc', mode: 'crm' }).send : shared.sendTwilioSms
    assert.equal((await send(PHONE, 'First part')).ok, false)
    assert.equal((await send(PHONE, 'Second independent attempt')).ok, false)
    assert.equal(calls.length, 2)
    assert.equal(providers.length, 2)
    assert.ok(calls.every((c) => c.name === 'reserve_outbound_attempt'), 'no release RPC')
  }
})

test('disabled paid data blocks webhook AI even when outreach and delivery claim are enabled', async () => {
  const w = webhookWorld({ paid: false })
  assert.equal((await w.run()).status, 200)
  assert.equal(w.claims.length, 1)
  assert.deepEqual(w.providers, [])
  assert.deepEqual(w.budgets, [])
  assert.equal(w.writes.filter((x) => x.row.direction === 'out').length, 0)
})
