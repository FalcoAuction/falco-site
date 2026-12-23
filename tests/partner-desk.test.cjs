// node --test tests/partner-desk.test.cjs   (invented firms, people, ids and addresses)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const crypto = require('node:crypto')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { NextRequest } = require('next/server')
process.env.FALCO_SESSION_SECRET = 'synthetic-session-key-for-tests-only-000'

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', out)(mod.exports, (id) => (id in stubs ? stubs[id] : require(id)), mod)
  return mod.exports
}

// An in-memory PostgREST: real filters, real conditional updates, and a table
// or column can be made to fail.
function fakeDb(tables, fail = {}) {
  const calls = []
  return { calls, tables, fail, rpc: async () => fail.rpc ? { data: null, error: {} } : { data: { allowed: !fail.limited, retry_after: 60 }, error: null },
    from(name) {
      const f = []; let op = 'select', patch = null, lo = 0, hi = Infinity, one = false
      const run = () => {
        calls.push([name, op])
        if (fail[name]) return { data: null, error: { code: fail[name], message: 'failed' } }
        const t = tables[name] ??= []
        if (op === 'insert') { const row = { id: crypto.randomUUID(), ...patch }; t.push(row); return { data: one ? row : [row], error: null } }
        if (op === 'upsert') { const at = t.findIndex((r) => r.firm_slug === patch.firm_slug); if (at < 0) t.push(patch); else Object.assign(t[at], patch); return { data: null, error: null } }
        const hit = t.filter((r) => f.every((x) => x(r)))
        if (op === 'update') hit.forEach((r) => Object.assign(r, patch))
        const rows = structuredClone(hit.slice(lo, hi))
        return { data: one ? rows[0] ?? null : rows, error: null }
      }
      const q = { select() { return q }, insert(p) { op = 'insert'; patch = p; return q }, update(p) { op = 'update'; patch = p; return q }, upsert(p) { op = 'upsert'; patch = p; return q },
        eq(k, v) { f.push((r) => r[k] === v); return q }, in(k, v) { f.push((r) => v.includes(r[k])); return q }, is(k, v) { f.push((r) => (r[k] ?? null) === v); return q },
        not(k, _o, v) { f.push((r) => (r[k] ?? null) !== v); return q }, order() { return q }, limit(n) { hi = n; return q }, range(a, b) { lo = a; hi = b + 1; return q },
        maybeSingle() { one = true; return q }, single() { one = true; return q }, then(a, b) { return Promise.resolve().then(run).then(a, b) } }
      return q
    } }
}

const OWN = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
const LEAD = '33333333-3333-4333-8333-333333333333', LEAD2 = '44444444-4444-4444-8444-444444444444'
const OWNER = 'KIM LEE', PHONE = '(615) 555-0142', MAILING = '900 Faraway Ct, Tampa, FL 33601'
const FIRMS = [{ slug: 'alpha', name: 'Alpha Auctions' }, { slug: 'beta', name: 'Beta Auctions' }]
const src = (label) => ({ label, url: 'https://example.test/r', date: '2026-12-01' })
const leadData = (over = {}, top = {}) => ({ metroDisposition: null, noticeHold: null, workflow: null, activities: [], opp: { sale_date: '2099-01-06', property_value: 210000, expected_fee: 4321, score: 87, rank: 12 }, ...top,
  lead: { id: LEAD, bot_source: 'trustee_notices', staged_at: '2026-11-30T12:00:00Z', staging_status: 'staged', pipeline_lead_key: 'slug-1', property_address: '12 Sample Ln, Nashville, TN 37209', county: 'davidson',
    full_name: 'Kim Lee', owner_name_records: OWNER, email: 'kim@example.test', phone: PHONE, alternate_phones: [], property_value: 400000, property_value_source: 'metro_parcel', mortgage_balance: 250000,
    trustee_sale_date: '2099-01-06', distress_type: 'FORECLOSURE', year_built: 1998, admin_notes: 'Spoke with Kim, call back Tuesday',
    raw_payload: { metro_parcel: { land_use: 'SINGLE FAMILY', owner: OWNER, mailing_address: MAILING, parcel_id: '000-00-0-001.00' },
      pilot_review: { version: 'pilot-review-1', lane: 'pre_foreclosure', route: 'first_trace_review', route_reason: 'x',
        event: { what: `Sale advertised against KIM LEE and her brother Bo Oh, ${PHONE}`, status: 'active', checked_on: '2026-12-10', source: src('Estate file of Bo Oh') },
        asset: { description: 'Home of Bo Oh', address: '12 Sample Ln, Nashville, TN 37209', tie: '', source: src('Deed to Bo Oh') },
        decider: { name: OWNER, role: 'sister of Bo Oh', basis: '', verified: true, source: src('Bo Oh will') },
        economics: { deadline: '2099-01-06', deadline_kind: 'trustee sale of Bo Oh home', value: 210000, value_basis: 'Bo Oh told us', value_is_estimate: true, value_source: src('Bo Oh'),
          known_debt: [{ kind: 'mortgage_original', amount: 150000, as_of: '2018-05-01', source: src('Bo Oh deed'), note: 'Bo Oh' }], unknowns: [] },
        availability: { evidence: '', conflicts: [], verify_next: [] }, reviewed_by: 'x' } }, ...over } })

const routing = (id, firm, staging, over = {}) => ({ id, staging_id: staging, firm_slug: firm, firm_name: FIRMS.find((f) => f.slug === firm).name, note: 'PRIVATE: Dale owes me a call', routed_by: 'patrick',
  routed_at: '2026-12-23T12:00:00Z', outcome: null, outcome_note: '', outcome_by: null, outcome_at: null, respond_hours: 24, respond_by: new Date(Date.now() + 5 * 3600e3).toISOString(), pass_reason: null, ...over })

function setup({ data = leadData(), dnc = {}, stop = false, others = [], fail = {}, enabled = true } = {}) {
  const db = fakeDb({ lead_partner_routings: [routing(OWN, 'alpha', LEAD), routing(OTHER, 'beta', LEAD2)], partner_desk_links: [], partner_desk_firms: enabled ? [{ firm_slug: 'alpha', enabled: true }, { firm_slug: 'beta', enabled: true }] : [] }, fail)
  const state = { data, dnc, stop, others }
  const s = { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/auction-firms': { AUCTION_FIRMS: FIRMS, findFirm: (x) => FIRMS.find((f) => f.slug === x) ?? null } }
  s['@/lib/session-signing'] = load('src/lib/session-signing.ts')
  s['@/lib/pilot-review'] = load('src/lib/pilot-review.ts')
  s['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', s)
  s['@/lib/dialer-types'] = load('src/lib/dialer-types.ts')
  s['@/lib/trustee-notice'] = load('src/lib/trustee-notice.ts')
  s['@/lib/door-routes'] = load('src/lib/door-routes.ts')
  s['@/lib/partner-routing'] = load('src/lib/partner-routing.ts')
  s['@/lib/partner-routing-server'] = load('src/lib/partner-routing-server.ts', s)
  s['@/lib/partner-desk'] = load('src/lib/partner-desk.ts', s)
  s['@/lib/crm-data'] = { getLead: async () => { if (state.data === 'throw') throw Error('read failed'); return state.data }, otherRecords: async () => state.others }
  s['@/lib/crm-calls-server'] = { dncInputs: async (slug) => { if (state.dnc === 'throw') throw Error('read failed'); return state.dnc[slug] ?? { metadata: [{}], doNotCallLogged: false } }, textedStop: async () => state.stop }
  Object.assign(s, { '@/app/crm/closure-receiver-record': { churchRecord: () => null }, '@/lib/land-evidence': { landEvidence: () => null },
    '@/lib/chattanooga-research': { rankedCodeCaseSources: ['memphis_codes'], chattanoogaParcel: () => null, researchHeld: () => false }, '@/lib/estate-trustee-notices': { probateNotice: () => null },
    '@/lib/warn-evidence': { warnAsset: () => null }, '@/lib/aircraft-evidence': { aircraftAsset: () => ({ pp: null }) } })
  s['@/lib/lead-contact'] = load('src/lib/lead-contact.ts', s)
  s['@/lib/partner-brief-server'] = load('src/lib/partner-brief-server.ts', s)
  s['@/lib/public-form-guard'] = load('src/lib/public-form-guard.ts', s)
  s['@/lib/admin-session'] = load('src/lib/admin-session.ts', s)
  s['@/lib/partner-desk-server'] = load('src/lib/partner-desk-server.ts', s)
  const admin = s['@/lib/session-signing'].signSessionPayload({ kind: 'admin', nonce: 'x', exp: Math.floor(Date.now() / 1000) + 600 })
  const call = async (file, path, body, cookie, origin = 'https://falco.llc') => load(file, s).POST(new NextRequest('https://falco.llc' + path, { method: 'POST', headers: { origin, 'x-forwarded-for': '192.0.2.1', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }))
  const env = { s, db, state, desk: s['@/lib/partner-desk-server'],
    admin: (body, cookie = `falco_admin_session=${admin}`) => call('src/app/api/crm/partner-desk/route.ts', '/api/crm/partner-desk', body, cookie),
    open: (token, origin) => call('src/app/desk/open/route.ts', '/desk/open', { token }, null, origin),
    answer: (body, cookie, origin) => call('src/app/desk/answer/route.ts', '/desk/answer', body, cookie, origin),
    route: (method, body) => load('src/app/api/crm/routing/route.ts', s)[method](new NextRequest('https://falco.llc/api/crm/routing', { method, headers: { origin: 'https://falco.llc', cookie: `falco_admin_session=${admin}` }, body: JSON.stringify(body) })),
    async signIn(firm) {
      const res = await env.admin({ action: 'issue', firm_slug: firm, label: 'Pat Example', days: 7 })
      const url = (await res.json()).url
      const opened = await env.open(url.split('#')[1])
      return { url, token: url.split('#')[1], cookie: opened.headers.get('set-cookie').split(';')[0], setCookie: opened.headers.get('set-cookie') }
    },
    async page(cookie, search = {}) {
      const stubs = { ...s, './desk.css': {}, 'next/headers': { cookies: async () => ({ get: () => (cookie ? { value: cookie.split('=').slice(1).join('=') } : undefined) }) },
        'next/link': { __esModule: true, default: ({ href, children }) => React.createElement('a', { href }, children) },
        './desk-client': { Countdown: ({ initial }) => React.createElement('b', null, initial), AnswerForm: () => React.createElement('form') } }
      const resolve = async (node) => {
        if (Array.isArray(node)) return Promise.all(node.map(resolve))
        if (!React.isValidElement(node)) return node
        if (typeof node.type === 'function') return resolve(await node.type(node.props))
        return React.cloneElement(node, { key: node.key ?? undefined }, ...[await resolve(node.props.children)].flat())
      }
      return renderToStaticMarkup(await resolve(await load('src/app/desk/page.tsx', stubs).default({ searchParams: Promise.resolve(search) })))
    } }
  return env
}
const row = (env, id = OWN) => env.db.tables.lead_partner_routings.find((r) => r.id === id)

test('every firm starts off, and only an admin can turn one on or make a link', async () => {
  const env = setup({ enabled: false })
  assert.equal((await env.admin({ action: 'enable', firm_slug: 'alpha' }, null)).status, 401)
  assert.equal((await env.admin({ action: 'issue', firm_slug: 'alpha', label: 'Pat', days: 7 })).status, 409)
  assert.equal(env.db.tables.partner_desk_links.length, 0)
  assert.equal((await env.admin({ action: 'enable', firm_slug: 'nobody' })).status, 400)
  assert.equal((await env.admin({ action: 'enable', firm_slug: 'alpha' })).status, 200)
  assert.equal((await env.admin({ action: 'issue', firm_slug: 'alpha', label: 'Pat', days: 365 })).status, 400)
  assert.ok((await env.signIn('alpha')).cookie)
})

test('the database holds only a hash, and the link carries its secret after the #', async () => {
  const env = setup(), { url, token, setCookie } = await env.signIn('alpha')
  const stored = JSON.stringify(env.db.tables.partner_desk_links)
  assert.ok(!stored.includes(token) && !stored.includes(token.split('.')[0]) && !stored.includes(token.split('.')[1]))
  assert.equal(env.db.tables.partner_desk_links[0].token_hash, crypto.createHash('sha256').update(token).digest('hex'))
  assert.equal(new URL(url).pathname + new URL(url).search, '/desk/open')
  assert.match(setCookie, /HttpOnly/i); assert.match(setCookie, /Path=\/desk/); assert.match(setCookie, /SameSite=lax/i)
  assert.ok(!setCookie.includes(token))
})

test('opening the link by GET touches nothing, and the link still works after many opens', async () => {
  const env = setup(), { token } = await env.signIn('alpha')
  const before = env.db.calls.length
  for (let i = 0; i < 3; i++) {
    const res = load('src/app/desk/open/route.ts', env.s).GET()
    assert.equal(res.status, 200); assert.equal(res.headers.get('set-cookie'), null)
    assert.equal(res.headers.get('cache-control'), 'no-store'); assert.match(res.headers.get('x-robots-tag'), /noindex/)
    assert.doesNotMatch(await res.text(), /googletagmanager|https?:\/\//)
  }
  assert.equal(env.db.calls.length, before)
  assert.equal(row(env).outcome, null)
  assert.equal((await env.open(token)).status, 200)
  assert.equal((await env.open(token)).status, 200)
  assert.equal(load('src/app/desk/answer/route.ts', env.s).GET, undefined)
})

test('forged, altered, expired and wrong-kind tokens are refused', async () => {
  const env = setup(), { token, cookie } = await env.signIn('alpha')
  const sign = env.s['@/lib/session-signing'].signSessionPayload, link = env.db.tables.partner_desk_links[0], exp = Math.floor(Date.now() / 1000) + 600
  for (const bad of [undefined, '', 'x.y', token.slice(0, -2) + 'zz', cookie.split('=').slice(1).join('='), sign({ kind: 'partner_desk_link', id: link.id, nonce: 'guess', exp }), 'a'.repeat(5000)]) assert.equal((await env.open(bad)).status, 401)
  assert.equal((await env.open(token, 'https://evil.example')).status, 403)
  assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, `falco_partner_desk=${token}`)).status, 401)
  assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, `falco_partner_desk=${sign({ kind: 'admin', id: link.id, exp })}`)).status, 401)
  link.expires_at = new Date(Date.now() - 1000).toISOString()
  assert.equal((await env.open(token)).status, 401)
  assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 401)
  assert.equal(row(env).outcome, null)
})

test('revoking a link or turning the firm off ends open sessions at once, and turning it on again does not revive them', async () => {
  for (const how of ['revoke', 'disable']) {
    const env = setup(), { token, cookie } = await env.signIn('alpha')
    assert.match(await env.page(cookie), /12 Sample Ln/)
    const link_id = env.db.tables.partner_desk_links[0].id
    assert.equal((await env.admin({ action: 'revoke', firm_slug: 'beta', link_id })).status, 404)
    assert.equal((await env.admin({ action: how, firm_slug: 'alpha', link_id })).status, 200)
    assert.doesNotMatch(await env.page(cookie), /12 Sample Ln/)
    assert.equal((await env.open(token)).status, 401)
    assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 401)
    await env.admin({ action: 'enable', firm_slug: 'alpha' })
    assert.equal((await env.open(token)).status, 401)
    assert.equal(row(env).outcome, null)
  }
})

test('access revoked while the holds are being read still stops the answer', async () => {
  const env = setup(), { cookie } = await env.signIn('alpha')
  env.s['@/lib/crm-data'].getLead = async () => { env.db.tables.partner_desk_links[0].revoked_at = 'now'; return leadData() }
  assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 404)
  assert.equal(row(env).outcome, null)
})

test('a firm cannot see or answer another firm\'s routing by guessing its id', async () => {
  const env = setup(), { cookie } = await env.signIn('alpha')
  const guessed = await env.page(cookie, { lead: OTHER }), missing = await env.page(cookie, { lead: '99999999-9999-4999-8999-999999999999' })
  assert.match(guessed, /Lead not found/); assert.equal(guessed, missing)
  assert.match(await env.page(cookie, { lead: "' or 1=1" }), /Lead not found/)
  const a = await env.answer({ routing_id: OTHER, answer: 'accept', firm_slug: 'beta' }, cookie), b = await env.answer({ routing_id: '99999999-9999-4999-8999-999999999999', answer: 'accept' }, cookie)
  assert.equal(a.status, 404); assert.deepEqual(await a.json(), await b.json())
  assert.equal(row(env, OTHER).outcome, null)
  const list = await env.page(cookie)
  assert.ok(list.includes(OWN) && !list.includes(OTHER) && !list.includes('Beta'))
})

test('an accept or a pass lands in the CRM outcome fields and cannot be changed by the firm; Patrick can reopen it', async () => {
  const env = setup(), { cookie } = await env.signIn('alpha')
  assert.equal((await env.answer({ routing_id: OWN, answer: 'pass' }, cookie)).status, 400)
  assert.equal((await env.answer({ routing_id: OWN, answer: 'pass', reason: 'other' }, cookie)).status, 400)
  assert.equal((await env.answer({ routing_id: OWN, answer: 'pass', reason: 'value', note: ' Too small for us. ' }, cookie, 'https://evil.example')).status, 403)
  assert.equal(row(env).outcome, null)
  assert.equal((await env.answer({ routing_id: OWN, answer: 'pass', reason: 'value', note: ' Too small for us. ' }, cookie)).status, 200)
  const r = row(env)
  assert.deepEqual([r.outcome, r.pass_reason, r.outcome_note, r.outcome_by], ['declined', 'value', 'Too small for us.', 'desk:Pat Example'])
  assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 409)
  assert.equal(row(env).outcome, 'declined')
  assert.match(await env.page(cookie, { lead: OWN }), /Passed.*Value too low\. Too small for us\./)
  r.respond_by = '2020-01-01T00:00:00Z'; r.respond_hours = 48
  assert.equal((await env.route('PATCH', { routing_id: OWN, outcome: null, outcome_note: '' })).status, 200)
  assert.deepEqual([r.outcome, r.pass_reason, r.outcome_by], [null, null, null])
  assert.ok(Math.abs(Date.parse(r.respond_by) - Date.now() - 48 * 3600e3) < 60000)
  assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 200)
})

test('two answers at the same moment: one is saved, one is refused', async () => {
  const env = setup(), { cookie } = await env.signIn('alpha')
  const got = await Promise.all([env.answer({ routing_id: OWN, answer: 'accept' }, cookie), env.answer({ routing_id: OWN, answer: 'pass', reason: 'area' }, cookie)])
  assert.deepEqual(got.map((r) => r.status).sort(), [200, 409])
})

test('the page carries no owner, contact, note, rank, score, fee or other firm, even when written text names people', async () => {
  const env = setup(), { cookie } = await env.signIn('alpha')
  row(env).firm_name = 'Alpha Auctions'
  const html = await env.page(cookie) + await env.page(cookie, { lead: OWN })
  assert.match(html, /12 Sample Ln/); assert.match(html, /Single family/); assert.match(html, /Sale date Jan 6, 2099/); assert.match(html, /\$210,000/)
  for (const secret of ['KIM', 'Kim', 'LEE', 'Bo Oh', '555', 'example.test', 'Faraway', 'Spoke', 'PRIVATE', 'Dale', 'Beta', '4,321', '4321', 'score', 'rank', 'remium', 'ommission', 'slug-1', LEAD]) assert.ok(!html.includes(secret), `desk leaked ${secret}`)
  assert.ok(!html.includes('\u2014'))
  assert.match(html, /ga-disable-G-PYSVEK735L/)
  assert.match(fs.readFileSync('src/app/layout.tsx', 'utf8'), /GA_ID = "G-PYSVEK735L"/)
})

test('a note Patrick typed on a hand-recorded answer stays private', async () => {
  const env = setup(), { cookie } = await env.signIn('alpha')
  Object.assign(row(env), { outcome: 'declined', outcome_by: 'patrick', outcome_note: 'Dale is being difficult', outcome_at: '2026-12-23T14:00:00Z' })
  const html = await env.page(cookie, { lead: OWN })
  assert.match(html, /Passed/); assert.doesNotMatch(html, /difficult/)
})

test('every kind of hold shows only "On hold" and blocks the answer', async () => {
  const raw = leadData().lead.raw_payload, held = { metadata: [{ dnc: true }], doNotCallLogged: false }
  const cases = { notice: { data: leadData({}, { noticeHold: 'cancelled' }) }, metro: { data: leadData({}, { metroDisposition: 'done' }) }, rejected: { data: leadData({ staging_status: 'rejected' }) },
    probate: { data: leadData({ raw_payload: { ...raw, probate_review: { contact_hold: true } } }) }, research: { data: leadData({ raw_payload: { ...raw, pilot_review: { ...raw.pilot_review, route: 'research_hold' } } }) },
    bankruptcy: { data: leadData({ distress_type: 'BANKRUPTCY' }) }, bankruptcyDismissed: { data: leadData({ distress_type: 'BK_DISMISSED' }) },
    bankruptcyAtAddress: { dnc: { 'slug-1': { metadata: [{ distress_stack: { signal_types: ['FORECLOSURE', 'BANKRUPTCY'] } }], doNotCallLogged: false } } },
    remove: { data: leadData({ raw_payload: { ...raw, pretrace_check: { queue: 'remove' } } }) }, dnc: { dnc: { 'slug-1': held } }, logged: { dnc: { 'slug-1': { metadata: [], doNotCallLogged: true } } },
    dncOnTwin: { others: [{ slug: 'slug-2' }], dnc: { 'slug-2': held } }, stop: { stop: true }, cancelled: { dnc: { 'slug-1': { metadata: [{ sale_status: { status: 'cancelled' } }], doNotCallLogged: false } } }, hud: { data: leadData({ bot_source: 'hud_reo' }) } }
  for (const [name, over] of Object.entries(cases)) {
    const env = setup(over), { cookie } = await env.signIn('alpha')
    for (const html of [await env.page(cookie), await env.page(cookie, { lead: OWN })]) {
      assert.match(html, /On hold/, name); assert.doesNotMatch(html, /12 Sample Ln|cancelled|do not call|dnc|probate|research/i, name)
    }
    assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 409, name)
    assert.equal(row(env).outcome, null, name)
  }
  for (const table of ['dialer_lead_workflow', 'sms_outreach_state']) {
    const env = setup(), { cookie } = await env.signIn('alpha')
    env.db.tables[table] = [{ listing_slug: 'slug-1', status: table === 'sms_outreach_state' ? 'opted_out' : 'closed_lost' }]
    assert.match(await env.page(cookie), /On hold/)
  }
})

test('a hold that cannot be read is never shown as a clear lead', async () => {
  for (const over of [{ data: 'throw' }, { data: null }, { dnc: 'throw' }, { fail: { dialer_lead_workflow: 'XX000' } }, { fail: { sms_outreach_state: 'XX000' } }]) {
    const env = setup(over), { cookie } = await env.signIn('alpha')
    const log = console.error; console.error = () => {}
    try {
      assert.doesNotMatch(await env.page(cookie), /12 Sample Ln/)
      assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 503)
      assert.equal(row(env).outcome, null)
    } finally { console.error = log }
  }
})

test('a lapsed window is a label: nothing is declined, and a late answer is still taken', async () => {
  const env = setup(), { cookie } = await env.signIn('alpha')
  row(env).respond_by = '2026-12-01T15:30:00Z'
  const html = await env.page(cookie)
  assert.match(html, /Window passed/); assert.match(html, /Dec 1, 9:30 AM Central/)
  assert.equal(row(env).outcome, null)
  const hist = await env.s['@/lib/partner-routing-server'].listRoutings(LEAD)
  assert.equal(hist.rows[0].windowPassed, true)
  const tag = env.s['@/lib/partner-routing'].latestByLead(hist.rows).get(LEAD)
  assert.equal(env.s['@/lib/partner-routing'].routedLabel(tag), 'Routed to Alpha Auctions · window passed')
  assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, 200)
})

test('time left and duration read plainly', () => {
  const d = setup().s['@/lib/partner-desk'], at = Date.parse('2026-12-23T12:00:00Z'), t = (min) => d.timeLeft(new Date(at + min * 60000).toISOString(), at)
  assert.deepEqual([t(1440), t(312), t(9), t(3060), t(0), d.timeLeft(null, at)], ['1 day 0 h left', '5 h 12 min left', '9 min left', '2 days 3 h left', 'Window passed', 'No time limit set'])
  assert.deepEqual([d.duration(12), d.duration(90), d.duration(4320)], ['12 min', '1.5 hours', '3.0 days'])
})

test('firm page stats: reasons counted, median from desk answers only, reopened leads timed from the new window', () => {
  const env = setup(), { deskStats } = env.s['@/lib/partner-desk'], to = env.s['@/lib/partner-routing-server'].toRouting
  const r = (over) => to(routing(OWN, 'alpha', LEAD, { respond_by: '2026-12-24T12:00:00Z', ...over }))
  const s = deskStats([r({ outcome: 'declined', outcome_by: 'desk:Pat', pass_reason: 'value', outcome_at: '2026-12-23T13:00:00Z' }), r({ outcome: 'declined', outcome_by: 'desk:Pat', pass_reason: 'value', outcome_at: '2026-12-23T15:00:00Z' }),
    r({ outcome: 'declined', outcome_by: 'patrick', outcome_at: '2026-12-30T12:00:00Z' }), r({ outcome: 'accepted', outcome_by: 'desk:Pat', outcome_at: '2026-12-25T14:00:00Z', respond_by: '2026-12-26T12:00:00Z' }), r({ respond_by: '2020-01-01T00:00:00Z' })])
  assert.deepEqual(s, { routed: 5, waiting: 1, windowPassed: 1, accepted: 1, passed: 3, reasons: [{ label: 'Value too low', n: 2 }, { label: 'No reason recorded', n: 1 }], medianMinutes: 120, timed: 3 })
})

test('routing a lead stores a 24 hour window by default and refuses one off the list', async () => {
  const env = setup()
  env.db.tables.homeowner_requests_staging = [{ id: LEAD2, pipeline_lead_key: 'slug-9' }]
  assert.equal((await env.route('POST', { id: LEAD2, firm_slug: 'alpha', window_hours: 5 })).status, 400)
  assert.equal((await env.route('POST', { id: LEAD2, firm_slug: 'alpha' })).status, 200)
  const r = env.db.tables.lead_partner_routings.at(-1)
  assert.equal(r.respond_hours, 24); assert.equal(Date.parse(r.respond_by) - Date.parse(r.routed_at), 24 * 3600e3)
})

test('before the migration: routing still works and the desk says it is not available', async () => {
  const env = setup(), from = env.db.from.bind(env.db)
  env.db.tables.homeowner_requests_staging = [{ id: LEAD2, pipeline_lead_key: 'slug-9' }]
  // PostgREST's answer when a new column or table does not exist yet.
  env.db.from = (name) => {
    const q = from(name), bad = { data: null, error: { code: name.startsWith('partner_desk') ? 'PGRST205' : 'PGRST204', message: 'missing' } }
    const stub = new Proxy({}, { get: (_t, k) => k === 'then' ? (a) => Promise.resolve(bad).then(a) : () => stub })
    if (name.startsWith('partner_desk')) return stub
    if (name !== 'lead_partner_routings') return q
    const guard = (method, has) => { const real = q[method]; q[method] = (arg) => (has(arg) ? stub : real(arg)) }
    guard('select', (c) => String(c).includes('respond_')); guard('insert', (p) => 'respond_by' in p); guard('update', (p) => 'pass_reason' in p)
    return q
  }
  assert.equal((await env.route('POST', { id: LEAD2, firm_slug: 'alpha' })).status, 200)
  assert.equal((await env.route('PATCH', { routing_id: OWN, outcome: 'accepted' })).status, 200)
  assert.equal((await env.route('PATCH', { routing_id: OWN, outcome: null })).status, 200)
  const hist = await env.s['@/lib/partner-routing-server'].listRoutings(LEAD)
  assert.equal(hist.ready, true); assert.equal(hist.rows.length, 1)
  assert.equal((await env.s['@/lib/partner-routing-server'].routedTags([LEAD])).size, 1)
  assert.equal((await env.desk.deskAdmin('alpha')).ready, false)
  assert.equal((await env.admin({ action: 'enable', firm_slug: 'alpha' })).status, 503)
})

test('requests over the limit, or an unreadable limit, are refused', async () => {
  for (const [fail, code] of [[{ limited: true }, 429], [{ rpc: true }, 503]]) {
    const env = setup(), { token, cookie } = await env.signIn('alpha')
    Object.assign(env.db.fail, fail)
    assert.equal((await env.open(token)).status, code)
    assert.equal((await env.answer({ routing_id: OWN, answer: 'accept' }, cookie)).status, code)
    assert.match(await env.page(cookie), /Too many page views/)
  }
})

test('migration: additive, service role only, every firm off, no secret stored; headers and crawl rules cover /desk', () => {
  const sql = fs.readFileSync('supabase/migrations/20261224000500_partner_desk.sql', 'utf8').toLowerCase(), code = sql.replace(/--.*$/gm, '')
  assert.ok(!/drop |delete |create policy|to (anon|authenticated)|insert into|update public/.test(code))
  assert.match(code, /enabled boolean not null default false/); assert.match(code, /token_hash/)
  assert.match(code, /revoke all on public\.partner_desk_firms, public\.partner_desk_links from public, anon, authenticated/)
  assert.equal((code.match(/enable row level security/g) ?? []).length, 2)
  const reasons = load('src/lib/partner-routing.ts').PASS_REASONS
  for (const r of reasons) assert.ok(code.includes(`'${r}'`))
  const cfg = fs.readFileSync('next.config.ts', 'utf8').split('source: "/desk/:path*"')[1]
  assert.match(cfg, /private, no-store/); assert.match(cfg, /noindex, nofollow/)
  assert.match(fs.readFileSync('src/app/robots.ts', 'utf8'), /"\/desk"/)
  for (const f of ['src/lib/partner-desk-server.ts', 'src/app/desk/open/route.ts', 'src/app/desk/answer/route.ts', 'src/app/api/crm/partner-desk/route.ts']) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /nodemailer|resend|twilio/i)
})
