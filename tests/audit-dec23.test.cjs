const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const load = (file, stubs) => {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const m = { exports: {} }
  vm.runInNewContext(code, { module: m, exports: m.exports, require: (id) => id in stubs ? stubs[id] : new Proxy({}, { get: (_, k) => () => { throw Error(`${id}.${String(k)}`) } }),
    process: { env: { CRON_SECRET: 's', RESEND_API_KEY: 'k' } }, console: { log() {}, warn() {}, error() {}, info() {} }, Date, URL, Intl, setTimeout, fetch: () => { throw Error('network') } }, { filename: file })
  return m.exports
}
// A small in-memory table store that honors the filters these reads use.
const store = (tables, opts = {}) => {
  const log = []
  const db = { log, rpc: async (name, args) => { log.push({ rpc: name, args }); return { error: null } }, from(table) {
    let rows = [...(tables[table] ?? [])], write = null, one = false
    const q = { select: () => q, order: () => q, not: () => q, gte: () => q, lte: () => q, gt: () => q, ilike: () => q,
      or: (f) => { if (f.includes('source.neq.bot')) rows = rows.filter((r) => r.source !== 'bot'); return q },
      eq: (k, v) => { rows = rows.filter((r) => r[k] === undefined || r[k] === v); return q },
      in: (k, v) => { rows = rows.filter((r) => v.includes(r[k])); return q },
      limit: (n) => { rows = rows.slice(0, Math.min(n, 1000)); return q }, range: (a, b) => { rows = rows.slice(a, Math.min(b + 1, a + 1000)); return q },
      maybeSingle: () => { one = true; return q }, single: () => { one = true; return q },
      insert: (row) => { write = { table, insert: row }; return q }, update: (row) => { write = { table, update: row }; return q }, upsert: (row) => { write = { table, upsert: row }; return q },
      then: (ok, no) => Promise.resolve().then(() => {
        if (opts.fail?.(table, write)) return { data: null, error: { message: 'down', code: '500' } }
        if (write) { log.push(write); return { data: { id: 'a1', ...(write.insert ?? write.upsert ?? {}) }, error: null } }
        return { data: one ? rows[0] ?? null : rows, count: rows.length, error: null }
      }).then(ok, no) }
    return q
  } }
  return db
}
const dialer = (db) => load('src/lib/dialer-data.ts', { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/dialer-types': {} })
const wf = (over) => ({ listing_slug: 's', status: 'rpc_made', next_action: 'call', next_action_at: null, attempt_count: 7, rpc_count: 2, summary_notes: 'history', ...over })
const act = { listingSlug: 's', channel: 'call', outcome: 'connected', createdBy: 'patrick', nextActionAt: null }

test('a failed workflow read writes nothing instead of resetting the lead', async () => {
  const db = store({ dialer_lead_workflow: [wf()] }, { fail: (t, w) => t === 'dialer_lead_workflow' && !w })
  assert.equal(await dialer(db).upsertWorkflow('s', { status: 'closed_lost', updatedBy: 'patrick' }), null)
  assert.equal(await dialer(db).recordActivity(act), null)
  assert.equal(db.log.length, 0)
})
test('a finished follow-up leaves the due list; a future or unanswered one stays', async () => {
  for (const [at, outcome, cleared] of [['2020-01-01T00:00:00Z', 'connected', true], ['2099-01-01T00:00:00Z', 'connected', false], ['2020-01-01T00:00:00Z', 'no_answer', false]]) {
    const db = store({ dialer_lead_workflow: [wf({ next_action_at: at })] })
    await dialer(db).recordActivity({ ...act, outcome })
    assert.equal(db.log.some((w) => w.update && 'next_action_at' in w.update && w.update.next_action_at === null), cleared, `${at} ${outcome}`)
  }
})
test('plain requests to stop count as opt-outs; ordinary replies do not', () => {
  const { OPTOUT_RE } = load('src/lib/crm-calls.ts', {})
  for (const t of ['STOP', ' stop please', 'Please stop texting me', "don't text me again", 'Do not contact us', 'quit calling']) assert.ok(OPTOUT_RE.test(t), t)
  for (const t of ['Yes call me', 'when can you stop by?', "I don't know", 'The bank will not stop the sale', 'who is this']) assert.ok(!OPTOUT_RE.test(t), t)
})
test('an opt-out holds for the number itself, in any stored format', async () => {
  const { OPTOUT_RE, digits10 } = load('src/lib/crm-calls.ts', {})
  const server = (db) => load('src/lib/crm-calls-server.ts', { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/crm-calls': { OPTOUT_RE, digits10 } })
  const db = store({ sms_messages: [{ direction: 'in', from_phone: '+16155550123', body: 'STOP' }, { direction: 'in', from_phone: '+16155550124', body: 'ok' }] })
  assert.equal(await server(db).textedStop('(615) 555-0123'), true)
  assert.equal(await server(db).textedStop('6155550124'), false)
  await assert.rejects(server(store({}, { fail: () => true })).textedStop('6155550123'))
})
test('form submissions are not pushed out by bot rows, and a failed read is not an empty inbox', async () => {
  const rows = [...Array.from({ length: 900 }, (_, i) => ({ id: `b${i}`, source: 'bot', submitted_at: '2026-12-23' })), { id: 'form', source: 'form', submitted_at: '2026-12-01' }]
  const leads = (db) => load('src/lib/admin-leads.ts', { '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/trustee-notice': { trusteeNoticeHold: () => null }, './admin-lead-types': { LEAD_STATUSES: ['new'] } })
  const bundle = await leads(store({ homeowner_requests: rows })).fetchAllLeads(200)
  assert.equal(bundle.homeowners.length, 1); assert.equal(bundle.pipeline.length, 0)
  await assert.rejects(leads(store({}, { fail: () => true })).fetchLast24hLeads(), /Unable to read site leads/)
})
test('the Sunday call sheet leaves out do-not-call and closed leads', async () => {
  const sale = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)
  const lead = (k) => ({ distress_type: 'PRE_FORECLOSURE', pipeline_lead_key: k, full_name: `Owner ${k}`, property_address: `${k} Main St`, property_value: 300000, mortgage_balance: 100000, trustee_sale_date: sale, sale_date_last_seen_at: new Date().toISOString(), phone: '6155550100', alternate_phones: [], phone_metadata: {} })
  let sent
  const run = async (opts) => {
    const db = store({ homeowner_requests: ['ok', 'refused', 'closed'].map(lead), homeowner_requests_staging: [], dialer_activities: [{ listing_slug: 'refused', outcome: 'do_not_call' }], dialer_lead_workflow: [{ listing_slug: 'closed', status: 'closed_lost' }] }, opts)
    const stubs = { '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/trustee-notice': { trusteeNoticeHold: () => null } }
    stubs['@/lib/house-opt-outs'] = load('src/lib/house-opt-outs.ts', { ...stubs, 'server-only': {}, '@/lib/crm-calls': load('src/lib/crm-calls.ts', {}), '@/lib/same-property': load('src/lib/same-property.ts', {}) })
    // The sheet asks the contact gate last. None of these leads has a staged record, so there is no hold to read.
    const calls = load('src/lib/crm-calls.ts', {})
    Object.assign(stubs, { 'server-only': {}, '@/lib/crm-calls': calls, '@/lib/crm-data': { getLead: async () => null }, '@/lib/chattanooga-research': { rankedCodeCaseIds: async () => new Set() }, '@/lib/lead-contact': { contactHoldReason: () => null } })
    stubs['@/lib/contact-gate'] = load('src/lib/contact-gate.ts', { ...stubs, '@/lib/crm-call-target': {} })
    const route = load('src/app/api/cron/sunday-call-sheet/route.ts', { ...stubs, 'next/server': { NextResponse: { json: (b, i) => ({ body: b, status: i?.status ?? 200 }) } }, '@/lib/call-sheet': load('src/lib/call-sheet.ts', stubs),
      resend: { Resend: class { emails = { send: async (m) => { sent = m; return { data: { id: 'x' }, error: null } } } } } })
    return route.GET({ headers: { get: () => 'Bearer s' }, nextUrl: new URL('https://falco.llc/api') })
  }
  await run().catch((e) => { throw e })
  assert.match(sent.html, /ok Main St/); assert.doesNotMatch(sent.html, /refused Main St|closed Main St/)
  sent = null
  assert.equal((await run({ fail: (t) => t === 'dialer_activities' })).status, 500); assert.equal(sent, null)
})
