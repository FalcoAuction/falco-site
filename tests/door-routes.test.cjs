// node --test tests/door-routes.test.cjs   (invented owners and addresses; no network, no database)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(file, imports = {}, globals = {}) {
  const mod = { exports: {} }
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'exports', 'module', ...Object.keys(globals), js)((k) => imports[k] ?? (k === 'server-only' ? {} : require(k)), mod.exports, mod, ...Object.values(globals))
  return mod.exports
}
const lib = load('src/lib/door-routes.ts')
const pt = (lat, lng, id) => ({ lat, lng, id })
const ids = (l) => l.map((x) => x.id).join('')

// ── Ordering, clustering, legs ──
test('straight-line miles match a known distance', () => {
  // One degree of latitude is about 69.1 miles.
  assert.ok(Math.abs(lib.miles(pt(36, -86), pt(37, -86)) - 69.1) < 0.2)
  assert.equal(lib.miles(pt(36, -86), pt(36, -86)), 0)
})

test('a line of stops is driven end to end, from the start when there is one', () => {
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => pt(36 + i / 100, -86, 'abcd'[i]))
  assert.match(ids(lib.orderStops([c, a, d, b])), /^(abcd|dcba)$/)
  assert.equal(ids(lib.orderStops([c, a, d, b], pt(36.05, -86))), 'dcba')
  assert.equal(ids(lib.orderStops([c, a, d, b], pt(35.9, -86))), 'abcd')
  assert.deepEqual(lib.orderStops([]), []); assert.equal(ids(lib.orderStops([a])), 'a')
})

test('the order is never longer than nearest neighbour or the input, and close to the best possible', () => {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const perms = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((p) => [x, ...p])))
  for (let round = 0; round < 20; round++) {
    const stops = Array.from({ length: 6 }, (_, i) => pt(36 + rnd() / 5, -86 + rnd() / 5, 'abcdef'[i])), start = round % 2 ? pt(36.1, -85.9) : null
    const got = lib.orderStops(stops, start)
    assert.equal([...ids(got)].sort().join(''), 'abcdef', 'every stop once')
    const best = Math.min(...perms(stops).map((p) => lib.pathMiles(p, start)))
    assert.ok(lib.pathMiles(got, start) <= lib.pathMiles(stops, start) + 1e-9)
    assert.ok(lib.pathMiles(got, start) <= best * 1.15, `round ${round}`)
  }
})

test('the group is good leads near each other, not the best leads miles apart', () => {
  const near = [1, 2, 3].map((i) => pt(36 + i / 200, -86, `n${i}`))
  const leads = [pt(35, -89, 'far1'), near[0], pt(36, -82, 'far2'), near[1], near[2]]
  assert.deepEqual(lib.pickCluster(leads, 3).map((l) => l.id).sort(), ['n1', 'n2', 'n3'])
  assert.deepEqual(lib.pickCluster(leads, 1, pt(35, -89)).map((l) => l.id), ['far1'])
  assert.equal(lib.pickCluster(leads, 9).length, 5)
})

test('directions links hold three stops between, start where the last one ended, and skip none', () => {
  const stops = Array.from({ length: 10 }, (_, i) => `${i + 1} Example St, Nashville, TN 37000`)
  for (const [start, max] of [[null, 3], ['9 Start Rd, Nashville, TN', 3], [null, 9]]) {
    const legs = lib.splitLegs(stops, start, max), driven = []
    legs.forEach((l, i) => {
      const q = new URL(l.url).searchParams, via = q.get('waypoints')?.split('|') ?? []
      assert.equal(q.get('api'), '1'); assert.equal(q.get('travelmode'), 'driving')
      assert.ok(via.length <= max); assert.ok(l.url.length <= 2048)
      assert.equal(q.get('origin'), i ? driven[driven.length - 1] : start)
      driven.push(...via, q.get('destination'))
      assert.equal(driven.length, l.to)
    })
    assert.deepEqual(driven, stops)
  }
  assert.equal(lib.splitLegs(stops, null, lib.PHONE_WAYPOINTS).length, 3)
  const long = stops.map((s) => 'x'.repeat(400) + s)
  assert.ok(lib.splitLegs(long, null, 9).every((l) => l.url.length <= 2048))
  assert.deepEqual(lib.splitLegs([], null, 3), [])
  assert.equal(lib.withState('4 Oak St, Nashville'), '4 Oak St, Nashville, TN')
  for (const a of ['4 Oak St, Nashville, TN', '4 Oak St, Nashville, TN 37000', '4 Oak St, Nashville 37000']) assert.equal(lib.withState(a), a)
})

test('openers lead with no cost and name no notice, amount, fee or dash', () => {
  for (const l of ['Foreclosure sale', 'Estate', 'Tax sale', 'Court sale', 'Code violation', 'Other']) {
    assert.match(lib.opener(l), /costs you nothing/)
    assert.doesNotMatch(lib.opener(l), /foreclos|trustee|\$|%|commission|premium|[\u2013\u2014]/i)
  }
})

// ── Geocoder ──
const match = (over = {}) => ({ coordinates: { x: -86.7, y: 36.1 }, addressComponents: { state: 'TN' }, geographies: { Counties: [{ BASENAME: over.county ?? 'Davidson' }] }, ...over })
const geo = (fetch) => load('src/lib/geocode.ts', {}, { fetch })
const answer = (matches) => async () => ({ ok: true, json: async () => ({ result: { addressMatches: matches } }) })
test('an address is placed only when it is certain, and the answer is cached for 30 days', async () => {
  const signal = AbortSignal.timeout(1000)
  let opts
  const g = geo(async (u, o) => { opts = o; return answer([match()])() })
  assert.deepEqual(await g.geocode('4 Oak St, Nashville, TN', 'davidson', signal), { ok: true, lat: 36.1, lng: -86.7, county: 'Davidson' })
  assert.equal(opts.next.revalidate, 2592000)
  for (const [f, why] of [[answer([]), /could not find/], [answer([match({ county: 'Shelby' })]), /Shelby County, not the one/], [answer([match({ addressComponents: { state: 'KY' } })]), /could not find/],
    [answer([match(), match({ coordinates: { x: -86.2, y: 36.1 } })]), /more than one place/], [async () => ({ ok: false }), /did not answer/], [async () => { throw Error('down') }, /did not answer/],
    [async () => ({ ok: true, json: async () => { throw Error('html') } }), /did not answer/]]) {
    const r = await geo(f).geocode('4 Oak St, Nashville, TN', 'davidson', signal)
    assert.equal(r.ok, false); assert.match(r.reason, why)
  }
  assert.equal(g.countyKey('De Kalb County'), g.countyKey('dekalb'))
})

// ── Exclusions and failing closed, through the real hold rules ──
const DAY = '2026-12-23', NOW = '2026-12-23T16:00:00Z'
class Clock extends Date { constructor(...a) { super(...(a.length ? a : [NOW])) } static now() { return Date.parse(NOW) } }
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const staged = (n, over = {}) => ({ id: uuid(n), bot_source: 'example_notices', staging_status: 'pending', pipeline_lead_key: `key${n}`, property_address: `${n}00 Example St, Nashville, TN 37000`, county: 'davidson',
  full_name: null, owner_name_records: 'DOE JANE', phone: null, alternate_phones: null, trustee_sale_date: '2027-01-20', distress_type: 'PRE_FORECLOSURE', raw_payload: {}, mackie_notice_hold: null,
  herald_elapsed_sale_date: null, dnc: null, dnc_status: null, review: null, flag: null, stack: null, traced: null, ...over })
const rankedRow = (s, i) => ({ rank: i + 1, staging_id: s.id, bot_source: s.bot_source, distress_type: s.distress_type, county: 'davidson', property_address: s.property_address, owner_name: null, property_value: 200000,
  expected_fee: 0, fit_label: s.fit_label ?? 'Foreclosure', score: 1, sale_date: s.trustee_sale_date, contact: null, captured_on: DAY })

function world({ rows, listed = rows, tables = {}, fail = null, listFails = null, places } = {}) {
  const all = { homeowner_requests_staging: rows, crm_visible_opportunities: rows.map(rankedRow), lead_opportunities: [{ captured_on: DAY }], homeowner_requests: [], dialer_activities: [], dialer_lead_workflow: [], sms_outreach_state: [], sms_messages: [], ...tables }
  const db = { from(t) {
    let out = all[t] ?? assert.fail(`unexpected table ${t}`), columns = ''
    const q = { select(c) { columns = c; return q }, eq(k, v) { if (k !== 'source' && k !== 'direction') out = out.filter((r) => r[k] === v); return q }, in(k, v) { out = out.filter((r) => v.includes(r[k])); return q }, order: () => q,
      limit(n) { out = out.slice(0, n); return q }, range(a, b) { out = out.slice(a, b + 1); return q }, then: (ok) => Promise.resolve(fail === t || fail === `${t}:${columns}` ? { data: null, error: { message: 'down' } } : { data: out, error: null }).then(ok) }
    return q
  } }
  const im = { '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/door-routes': lib, '@/app/crm/closure-receiver-record': { churchRecord: () => null } }
  for (const m of ['crm-calls', 'chattanooga-research', 'nashville-codes', 'land-evidence', 'warn-evidence', 'aircraft-evidence', 'estate-trustee-notices', 'mail-letters', 'pilot-review', 'same-property', 'trustee-notice', 'lead-contact'])
    im[`@/lib/${m}`] = load(`src/lib/${m}.ts`, im, { Date: Clock })
  im['@/lib/crm-data'] = { FL_COUNTIES: ['orange', 'lee'], latestOpportunityDay: async () => DAY,
    listLeads: async () => { if (listFails === 'throw') throw Error('down'); return { day: DAY, rows: listed.map((s) => ({ ...rankedRow(s, rows.indexOf(s)), slug: s.pipeline_lead_key, others: [] })), ...(listFails ? { error: 'down' } : {}) } } }
  im['@/lib/geocode'] = { geocode: async () => ({ ok: true, lat: 36, lng: -86, county: 'Davidson' }),
    geocodeAll: async (items) => items.map((it, i) => places?.[i] ?? { ok: true, lat: 36 + i / 100, lng: -86, county: 'Davidson' }) }
  return load('src/lib/door-routes-server.ts', im, { Date: Clock })
}
const plan = (o, q = {}) => world(o).planRoute({ county: 'davidson', start: null, type: 'all', stops: 8, ...q })

test('a clear lead is on the route with what he needs at the door', async () => {
  const p = await plan({ rows: [staged(1, { raw_payload: { mailing_address: '100 EXAMPLE STREET, NASHVILLE, TN 37000' } }), staged(2, { raw_payload: { mailing_address: 'PO BOX 9, DALLAS, TX 75001' } })] })
  assert.equal(p.stops.length, 2); assert.deepEqual(p.excluded, [])
  const s = p.stops.find((x) => x.id === uuid(1))
  assert.equal(s.saleDate, '2027-01-20'); assert.match(s.why, /Foreclosure, valued at \$200,000/); assert.match(s.livesThere, /Likely yes/)
  assert.match(p.stops.find((x) => x.id === uuid(2)).livesThere, /Likely no.*Dallas, TX/)
  assert.equal(p.phoneLegs.length, 1)
})

const refuse = (slug) => ({ dialer_activities: [{ listing_slug: slug, outcome: 'do_not_call' }] })
const live = (over) => ({ homeowner_requests: [{ pipeline_lead_key: 'key2', phone: null, alternate_phones: null, dnc: null, dnc_status: null, review: null, flag: null, stack: null, ...over }] })
const review = (route) => ({ raw_payload: { pilot_review: { version: 'pilot-review-1', lane: 'tax', route } } })
const CASES = [
  ['do-not-contact flag', { dnc: true }, {}, /Asked not/], ['dnc_status', { dnc_status: 'dnc' }, {}, /Asked not/], ['flag on the promoted lead', {}, live({ dnc: 'true' }), /Asked not/],
  ['logged do not call', {}, refuse('key2'), /Asked not/], ['opted out of texts', {}, { sms_outreach_state: [{ listing_slug: 'key2', status: 'opted_out' }] }, /Asked not/],
  ['texted STOP from a second phone', { alternate_phones: [{ number: '(615) 555-0142' }] }, { sms_messages: [{ from_phone: '+16155550142', body: 'Stop' }] }, /Asked not/],
  ['closed lost', {}, { dialer_lead_workflow: [{ listing_slug: 'key2', status: 'closed_lost' }] }, /^Closed/], ['closed won', {}, { dialer_lead_workflow: [{ listing_slug: 'key2', status: 'closed_won' }] }, /^Closed/],
  ['bankruptcy', { distress_type: 'BANKRUPTCY' }, {}, /Bankruptcy/], ['dismissed bankruptcy', { distress_type: 'BK_DISMISSED' }, {}, /Bankruptcy/],
  ['bankruptcy found at the address', { stack: { signal_types: ['BANKRUPTCY', 'TAX_LIEN'] } }, {}, /Bankruptcy/], ['bankruptcy on the promoted lead', {}, live({ stack: { signal_types: ['BK_STAY_RELIEF'] } }), /Bankruptcy/],
  ['Florida county', { county: 'Orange County' }, {}, /Florida/], ['Florida address', { property_address: '200 Example St, Orlando, FL 32801' }, {}, /Florida/],
  ['probate hold', { raw_payload: { probate_review: { contact_hold: true } } }, {}, /probate/], ['research hold', review('research_hold'), {}, /research hold/], ['removed', review('removed'), {}, /removed/],
  ['professional only', review('professional_relationship'), {}, /professional/], ['unreadable review card', review('something_new'), {}, /could not be read/],
  ['trustee notice hold', { mackie_notice_hold: 'stale_notice' }, {}, /trustee notice/], ['sale called off on the promoted lead', {}, live({ flag: { status: 'cancelled' } }), /trustee notice/],
  ['Herald date elapsed', { herald_elapsed_sale_date: '2026-10-01' }, {}, /elapsed/], ['sale date passed', { trustee_sale_date: '2026-12-22' }, {}, /has passed/],
  ['rejected record', { staging_status: 'rejected' }, {}, /rejected/], ['closed Metro case', { bot_source: 'nashville_codes', nashville_code_disposition: 'done' }, {}, /held on the lead/],
  ['city research source', { bot_source: 'hud_reo' }, {}, /held on the lead/], ['land in research', { distress_type: 'ABSENTEE_LAND' }, {}, /land ownership/],
  ['no house number', { property_address: '0 Example St, Nashville, TN' }, {}, /house number/], ['no key', { pipeline_lead_key: null }, {}, /pipeline key/],
]
for (const [name, over, tables, why] of CASES) test(`left out: ${name}`, async () => {
  const p = await plan({ rows: [staged(1), staged(2, over)], tables })
  assert.deepEqual(p.stops.map((s) => s.id), [uuid(1)])
  assert.equal(p.excluded.length, 1); assert.match(p.excluded[0].reason, why)
})

test('a hold on any record of the house keeps the whole house off, even one the ranked list hides', async () => {
  const twin = (over) => staged(2, { property_address: '100 Example Street, Nashville', ...over })
  for (const [over, tables, why] of [[{ dnc: true }, {}, /Asked not/], [{}, refuse('key2'), /Asked not/], [{ mackie_notice_hold: 'stale_notice' }, {}, /trustee notice/], [{ distress_type: 'BK_DISMISSED' }, {}, /Bankruptcy/],
    [{}, { dialer_lead_workflow: [{ listing_slug: 'key2', status: 'closed_lost' }] }, /Closed/]]) {
    const rows = [staged(1), twin(over)]
    const p = await plan({ rows, listed: [rows[0]], tables })
    assert.deepEqual(p.stops, []); assert.match(p.excluded[0].reason, why)
  }
  const rows = [staged(1, { trustee_sale_date: '2026-12-01' }), twin({})]
  const p = await plan({ rows, listed: [rows[0]] })
  assert.equal(p.stops[0].saleDate, '2027-01-20'); assert.match(p.stops[0].saleNote, /different sale dates/)
})

test('sale today still counts; yesterday does not', async () => {
  assert.equal((await plan({ rows: [staged(1, { trustee_sale_date: DAY })] })).stops.length, 1)
})

test('any failed hold lookup stops the route, on the plan and on the run sheet', async () => {
  const tables = { sms_messages: [] }
  for (const fail of ['homeowner_requests_staging', 'crm_visible_opportunities', 'homeowner_requests', 'dialer_activities', 'dialer_lead_workflow', 'sms_outreach_state', 'sms_messages', 'lead_opportunities']) {
    const o = { rows: [staged(1, { phone: '6155550142' })], tables, fail }
    await assert.rejects(plan(o), (e) => /No stops|no stops|could not be read/.test(e.message), fail)
    await assert.rejects(world(o).loadRun([uuid(1)]), undefined, fail)
  }
  for (const listFails of ['throw', 'error']) await assert.rejects(plan({ rows: [staged(1)], listFails }))
  // A Metro disposition that cannot be read holds the lead instead of clearing it.
  const metro = await plan({ rows: [staged(1, { bot_source: 'nashville_codes' })] })
  assert.deepEqual(metro.stops, [])
  // A reply as long as the API allows may be cut short, so it is not trusted.
  await assert.rejects(plan({ rows: [staged(1, { phone: '6155550142' })], tables: { sms_messages: Array.from({ length: 1000 }, () => ({ from_phone: '6155550142', body: 'ok' })) } }), /hold lookup failed/)
})

test('a lead that cannot be placed is listed, not dropped', async () => {
  const p = await plan({ rows: [staged(1), staged(2)], places: [{ ok: false, reason: 'The free geocoder could not find this address.' }] })
  assert.deepEqual(p.stops.map((s) => s.id), [uuid(2)])
  assert.deepEqual(p.unplaced.map((u) => u.id), [uuid(1)])
})

test('the run sheet keeps its order and turns a stop that is no longer clear into a skip', async () => {
  const rows = [staged(1), staged(2), staged(3)]
  const w = world({ rows, tables: { ...refuse('key2'), crm_visible_opportunities: rows.slice(0, 2).map(rankedRow) } })
  const run = await w.loadRun([uuid(3), uuid(2), uuid(1), 'nonsense', uuid(1)])
  assert.deepEqual(run.map((r) => (r.ok ? r.stop.id : r.id)), [uuid(3), uuid(2), uuid(1)])
  assert.match(run[0].reason, /No longer on the ranked list/); assert.match(run[1].reason, /Asked not/); assert.equal(run[2].ok, true)
  assert.deepEqual(await w.loadRun(['nonsense']), [])
})

test('a route needs a place in Tennessee', async () => {
  await assert.rejects(plan({ rows: [] }, { county: null }), /Pick a county/)
  await assert.rejects(plan({ rows: [] }, { county: 'orange' }), /Tennessee only/)
  const p = await plan({ rows: [staged(1)] }, { county: null, start: '9 Start Rd, Nashville' })
  assert.equal(p.county, 'davidson')
  assert.equal(new URL(p.phoneLegs[0].url).searchParams.get('origin'), '9 Start Rd, Nashville, TN')
})

// ── The pages ──
test('the plan page shows the error and no stops when a hold cannot be checked; the run sheet prints the stops', async () => {
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
  const im = { 'next/link': { default: ({ href, children }) => React.createElement('a', { href }, children) }, 'next/navigation': { redirect: () => { throw Error('login') } }, '@/lib/door-routes': lib, '@/lib/dialer-types': load('src/lib/dialer-types.ts'),
    '@/app/crm/visit-log': { VisitLog: ({ slug }) => React.createElement('i', null, slug) }, '@/app/foreclosure/county-list': { COUNTIES: [{ slug: 'davidson-county', county: 'Davidson' }] },
    '@/app/crm/leads/[id]/brief/print-button': { PrintButton: () => React.createElement('b', null, 'Print') }, '@/app/crm/crm.css': {}, '@/lib/admin-session': { readAdminSessionFromCookies: async () => im.session }, session: {} }
  im['@/lib/crm-session'] = { requireCrmSession: async () => {} }
  im['@/app/crm/ui'] = load('src/app/crm/ui.tsx', im)
  im['@/app/crm/route-sheet'] = load('src/app/crm/route-sheet.tsx', im)
  const page = async (file, w, searchParams) => renderToStaticMarkup(await load(file, { ...im, '@/lib/door-routes-server': w }).default({ searchParams: Promise.resolve(searchParams) }))
  const PLAN = 'src/app/crm/(app)/routes/page.tsx', RUN = 'src/app/crm/routes/run/page.tsx', rows = [staged(1), staged(2, { dnc: true })]
  const bad = await page(PLAN, world({ rows, fail: 'dialer_activities' }), { county: 'davidson' })
  assert.match(bad, /role="alert">A hold lookup failed, so no stops are shown/); assert.doesNotMatch(bad, /Example St|google/)
  const good = await page(PLAN, world({ rows }), { county: 'davidson' })
  assert.match(good, /100 Example St/); assert.doesNotMatch(good, /200 Example St/); assert.match(good, /1: Asked not to be contacted/); assert.match(good, /straight line/); assert.match(good, /no soliciting or no trespassing/)
  const run = await page(RUN, world({ rows }), { stops: rows.map((r) => r.id).join(',') })
  assert.match(run, /<i>key1<\/i>/); assert.doesNotMatch(run, /<i>key2<\/i>/); assert.match(run, /Skip this stop\.<\/strong> 200 Example St/); assert.match(run, /Result: ___/)
  assert.match(await page(RUN, world({ rows, fail: 'sms_outreach_state' }), { stops: rows[0].id }), /role="alert"/)
  im.session = null
  await assert.rejects(page(RUN, world({ rows }), { stops: rows[0].id }), /login/)
})

test('a visit is logged through the activity route with channels it accepts', () => {
  const src = fs.readFileSync('src/app/crm/visit-log.tsx', 'utf8'), route = fs.readFileSync('src/app/api/crm/activity/route.ts', 'utf8')
  assert.match(src, /\/api\/crm\/activity/)
  for (const [, v] of src.matchAll(/(?:channel|outcome): "([a-z_]+)"/g)) assert.ok(route.includes(`"${v}"`), v)
})
