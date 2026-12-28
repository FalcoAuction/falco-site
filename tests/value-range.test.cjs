// The value range: which figures are independent, the confidence word, the
// plain reason, the lead page line and the lead list marker.
// Every figure and address here is invented.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(path, imports = {}) {
  const exports = {}
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(output, { exports, require: (k) => imports[k] ?? require(k), URL, URLSearchParams, Intl, console: { ...console, error() {} } })
  return exports
}
const lib = { 'server-only': {} }
lib['@/lib/pilot-review'] = load('src/lib/pilot-review.ts')
lib['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', lib)
const consensus = lib['@/lib/property-value-consensus'] = load('src/lib/property-value-consensus.ts')
const vr = lib['@/lib/value-range'] = load('src/lib/value-range.ts', lib)
lib['@/lib/dialer-types'] = load('src/lib/dialer-types.ts')
lib['@/lib/crm-session'] = { requireCrmSession: async () => {} }
lib['@/app/crm/ui'] = load('src/app/crm/ui.tsx', { ...lib, 'next/link': { default: () => null } })

const lead = (over = {}) => ({ property_value: null, property_value_source: null, raw_payload: {}, ...over })
const run = (l = lead(), meta = {}, more = {}) => vr.valueRange({ lead: l, meta, year: 2026, ...more })
const labels = (r) => r.figures.map((f) => f.label)

test('no value, a zero and a blank all say there is no value', () => {
  for (const v of [null, undefined, 0, '0', '', -5]) {
    const r = run(lead({ property_value: v }))
    assert.deepEqual([r.low, r.high, r.best, r.sources, r.confidence, r.check], [null, null, null, 0, 'none', false], String(v))
    assert.equal(r.reason, 'No value on file')
  }
  assert.equal(run(lead({ raw_payload: { metro_parcel: { total_appraisal: 0 }, comptroller_parcel: { appraisal: null } } })).confidence, 'none')
})

test('one county figure copied into several fields is one source', () => {
  const r = run(lead({ property_value: 300000, property_value_source: 'metro_nashville_parcels',
    raw_payload: { metro_parcel: { total_appraisal: 300000 }, comptroller_parcel: { appraisal: 300900, method: 'address' }, padctn: { appraised: '300,000' } } }),
    { davidson_assessor: { appraised_value: 300000, appraisal_year: 2025 }, assessor_lookup: { appraised: 300000 } })
  assert.equal(r.sources, 1)
  assert.deepEqual([r.low, r.high, r.best, r.bestIsEstimate], [300000, 300000, 300000, false])
  assert.equal(r.confidence, 'medium')
  assert.equal(r.reason, 'One source only: County value on file')
  assert.ok(r.figures[0].also.includes('Metro Nashville parcel file') && r.figures[0].also.includes('State Comptroller parcel file') && r.figures[0].also.includes('Davidson Assessor'))
  assert.equal(r.check, false)
})

test('an estimate copied from a county figure does not make a second source', () => {
  const r = run(lead({ property_value: 300000, property_value_source: 'xref_avm_enricher', raw_payload: { metro_parcel: { total_appraisal: 300000 } } }))
  assert.deepEqual([r.sources, r.figures[0].kind, r.figures[0].label], [1, 'county', 'Metro Nashville parcel file'])
  // Two county figures further apart than rounding are two figures.
  const two = run(lead({ raw_payload: { metro_parcel: { total_appraisal: 300000 }, comptroller_parcel: { appraisal: 320000, method: 'address' } } }))
  assert.equal(two.sources, 2)
  assert.equal(two.reason, '2 county figures within 6%')
})

test('a parcel found by owner name is not counted', () => {
  const r = run(lead({ raw_payload: { metro_parcel: { total_appraisal: 300000 }, comptroller_parcel: { appraisal: 900000, method: 'owner_name' } } }))
  assert.deepEqual([r.sources, r.high, r.check], [1, 300000, false])
})

test('a single estimate reads as an estimate with low confidence', () => {
  const r = run(lead({ property_value: 250000, property_value_source: 'xref_avm_enricher' }))
  assert.deepEqual([r.sources, r.low, r.high, r.confidence, r.bestIsEstimate], [1, 250000, 250000, 'low', true])
  assert.equal(r.reason, 'One source only: Estimate on file')
  // A value with no source recorded cannot pass as a county figure.
  assert.match(run(lead({ property_value: 250000 })).reason, /Estimate on file/)
  assert.match(run(lead(), { batchdata_skip_trace: { estimated_value: 250000 } }).reason, /One source only: BatchData estimate/)
})

test('every estimate is labelled an estimate', () => {
  const r = run(lead({ property_value: 250000, property_value_source: 'attom', raw_payload: { trustee_list_parcel: { value: 262000, value_basis: 'Assessment divided by the class ratio' },
    pilot_review: { version: 'pilot-review-1', lane: 'tax', route: 'research_hold', economics: { value: 270000, value_is_estimate: true } } } }),
    { batchdata_skip_trace: { estimated_value: 281000, last_sale_price: 200000, last_sale_date: '2022-05-01' }, attom_lookup: { avm_value: 291000 },
      mortgage_signal: { kind: 'hmda_origination', anchor_property_value: 305000 } })
  const estimates = r.figures.filter((f) => f.kind === 'estimate')
  assert.equal(estimates.length, 7)
  for (const f of estimates) assert.match(f.label, /estimate/i, f.label)
  assert.equal(r.bestIsEstimate, true)
})

test('figures that agree give a range and say how close they are', () => {
  const r = run(lead({ property_value: 300000, property_value_source: 'davidson_assessor' }), { batchdata_skip_trace: { estimated_value: 320000 }, attom_lookup: { avm_value: 310000 } })
  assert.deepEqual([r.sources, r.low, r.high, r.confidence, r.check], [3, 300000, 320000, 'high', false])
  assert.equal(r.reason, '3 county and estimate figures within 6%')
  assert.ok(r.best > 300000 && r.best < 320000)
  // The spread and tier are the consensus module's own.
  const c = consensus.consensusOf([{ key: 'assessor_generic', label: 'a', value: 300000, asOf: null, confidence: 0.9 }, { key: 'batchdata_avm', label: 'b', value: 320000, asOf: null, confidence: 0.75 }, { key: 'attom_avm', label: 'c', value: 310000, asOf: null, confidence: 0.55 }])
  assert.deepEqual([r.best, r.spreadPct], [c.consensus, c.spreadPct])
})

test('estimates alone never reach high confidence', () => {
  const r = run(lead(), { batchdata_skip_trace: { estimated_value: 300000 }, attom_lookup: { avm_value: 310000 } })
  assert.deepEqual([r.sources, r.confidence], [2, 'medium'])
  assert.equal(r.reason, '2 estimates within 3%')
})

test('a middling gap is medium, a wide gap says to check before quoting', () => {
  const mid = run(lead({ property_value: 300000, property_value_source: 'davidson_assessor' }), { batchdata_skip_trace: { estimated_value: 370000 } })
  assert.deepEqual([mid.confidence, mid.check], ['medium', false])
  assert.equal(mid.reason, '2 county and estimate figures, 21% apart')
  const wide = run(lead({ property_value: 300000, property_value_source: 'davidson_assessor' }), { batchdata_skip_trace: { estimated_value: 450000 } })
  assert.deepEqual([wide.low, wide.high, wide.confidence, wide.check], [300000, 450000, 'low', true])
  assert.equal(wide.reason, 'Sources disagree by 41%: check before quoting')
  assert.ok(wide.spreadPct >= consensus.SPREAD_LOW)
})

test('an old county figure is counted as recorded, called out, and caps the confidence', () => {
  const meta = (year) => ({ davidson_assessor: { appraised_value: 300000, appraisal_year: year }, batchdata_skip_trace: { estimated_value: 310000 } })
  const old = run(lead(), meta(2021))
  // Not the figure brought forward for time (which would be 444,000).
  assert.deepEqual([old.low, old.high, old.confidence], [300000, 310000, 'medium'])
  assert.equal(old.reason, '2 county and estimate figures within 3%. Oldest county figure is from 2021')
  assert.equal(old.figures[0].year, 2021)
  const fresh = run(lead(), meta(2025))
  assert.equal(fresh.confidence, 'high')
  assert.doesNotMatch(fresh.reason, /Oldest/)
  assert.match(run(lead(), { davidson_assessor: { appraised_value: 300000, appraisal_year: 2023 } }).reason, /^One source only: Davidson Assessor\. Oldest county figure is from 2023$/)
})

test('a loan amount is never a value', () => {
  const r = run(lead({ mortgage_balance: 90000 }), { mortgage_signal: { source: 'hmda_match', amount: 120000 }, rod_lookup: { original_principal: 150000 }, mortgage_balance_amortized: { original_principal: 150000, current_balance: 140000 } })
  assert.deepEqual([r.sources, r.confidence, r.reason], [0, 'none', 'No value on file'])
  const anchored = run(lead(), { mortgage_signal: { kind: 'hmda_origination', anchor_property_value: 400000, amount: 320000 } })
  assert.deepEqual([anchored.sources, anchored.confidence], [1, 'low'])
  assert.equal(anchored.reason, 'One source only: Estimate from a loan record')
  assert.match(run(lead({ property_value: 400000, property_value_source: 'shelby_loan_hpi_estimate' })).reason, /Estimate from a loan record/)
})

test('a figure set by hand or confirmed by the homeowner pins the range', () => {
  const r = run(lead({ property_value: 300000, property_value_source: 'davidson_assessor' }), { property_value_override: { amount: 355000, source: 'homeowner_verbal' }, batchdata_skip_trace: { estimated_value: 500000 } })
  assert.deepEqual([r.low, r.high, r.best, r.confidence, r.check, r.reason], [355000, 355000, 355000, 'high', false, 'Confirmed by the homeowner'])
  assert.equal(run(lead(), { property_value_override: { amount: 355000 } }).reason, 'Set by hand')
})

test('a reviewed card and an older stored figure are two figures', () => {
  const r = run(lead({ property_value: 400000, property_value_source: 'xref_avm_enricher', raw_payload: { pilot_review: { version: 'pilot-review-1', lane: 'tax', route: 'research_hold', economics: { value: 280000, value_is_estimate: false } } } }))
  assert.deepEqual([...labels(r)], ['Reviewed county value', 'Estimate on file'])
  assert.equal(r.check, true)
})

test('another record of the same house counts once, and only when it says something else', () => {
  const county = lead({ property_value: 300000, property_value_source: 'davidson_assessor' })
  assert.equal(run(county, {}, { others: [300000, 300000, null, 0] }).sources, 1)
  const r = run(county, {}, { others: [200000] })
  assert.deepEqual([r.sources, r.check], [2, true])
  assert.match(r.reason, /^Sources disagree by \d+%: check before quoting$/)
  assert.equal(run(county, {}, { others: [310000] }).reason, '2 figures on file within 3%')
})

test('a read that failed is said, and is never high confidence', () => {
  const l = lead({ property_value: 300000, property_value_source: 'davidson_assessor', raw_payload: { trustee_list_parcel: { value: 310000, value_basis: 'Assessment divided by the class ratio' } } })
  assert.equal(run(l).confidence, 'high')
  const r = vr.valueRange({ lead: l, meta: null, othersUnread: true, year: 2026 })
  assert.equal(r.confidence, 'medium')
  assert.equal(r.reason, '2 county and estimate figures within 3%. Some value sources could not be read. Other records of this property could not be checked')
  assert.match(vr.valueRange({ lead: lead(), meta: null }).reason, /^No value on file\. Some value sources could not be read$/)
})

test('no reason carries an em dash or a fee', () => {
  const cases = [run(), run(lead({ property_value: 1 })), run(lead({ property_value: 300000, property_value_source: 'davidson_assessor' }), { batchdata_skip_trace: { estimated_value: 900000 } })]
  for (const r of cases) assert.doesNotMatch(r.reason + labels(r).join(' '), /\u2014|fee|commission|premium/i)
})

test('the list read names its JSON paths and rebuilds what the range reads', () => {
  const cols = vr.VALUE_LIST_SELECT.split(',')
  assert.deepEqual(cols.slice(0, 3), ['id', 'property_value', 'property_value_source'])
  for (const c of cols.slice(3)) assert.match(c, /^v\d+:(raw_payload|phone_metadata)->[a-z_]+->[a-z_>-]+$/, c)
  assert.ok(vr.VALUE_LIST_SELECT.length < 1500)
  assert.doesNotMatch(vr.VALUE_LIST_SELECT.replaceAll('phone_metadata->', ''), /phone|owner|name|mailing|address/)
  const at = (path) => 'v' + cols.slice(3).findIndex((c) => c.endsWith(':' + path))
  const row = { id: 'a', property_value: 300000, property_value_source: 'davidson_assessor', [at('raw_payload->metro_parcel->total_appraisal')]: 300000,
    [at('phone_metadata->batchdata_skip_trace->estimated_value')]: 450000, [at('raw_payload->comptroller_parcel->appraisal')]: 900000, [at('raw_payload->comptroller_parcel->method')]: 'owner_name' }
  const input = vr.valueListInput(row)
  assert.equal(input.lead.raw_payload.metro_parcel.total_appraisal, 300000)
  const r = vr.valueRange({ ...input, year: 2026 })
  assert.deepEqual([r.sources, r.low, r.high, r.check], [2, 300000, 450000, true])
  const card = vr.valueListInput({ id: 'b', property_value: 400000, property_value_source: null, [at('raw_payload->pilot_review->version')]: 'pilot-review-1', [at('raw_payload->pilot_review->lane')]: 'tax',
    [at('raw_payload->pilot_review->route')]: 'research_hold', [at('raw_payload->pilot_review->economics->value')]: 280000, [at('raw_payload->pilot_review->economics->value_is_estimate')]: false })
  assert.equal(vr.valueRange({ ...card, year: 2026 }).check, true)
  assert.equal(vr.valueRange({ ...vr.valueListInput({ id: 'c', property_value: null }), year: 2026 }).confidence, 'none')
})

// ─── The list marker read ──────────────────────────────────────────────

function fakeDb(rows, { fail = false } = {}) {
  const calls = []
  return { calls, from(table) {
    const call = { table, select: null, ids: null, eq: null }
    calls.push(call)
    const q = { select(c) { call.select = c; return q }, in(k, v) { call.ids = v; return q }, eq(k, v) { call.eq = [k, v]; return q },
      maybeSingle() { return Promise.resolve(fail ? { data: null, error: { message: 'down' } } : { data: rows.find((r) => r.id === call.eq[1]) ?? null, error: null }) },
      then(done) { return Promise.resolve(fail ? { data: null, error: { message: 'down' } } : { data: rows.filter((r) => call.ids.includes(r.id)), error: null }).then(done) } }
    return q
  } }
}

test('the list marker flags only wide disagreement, in bounded reads by id', async () => {
  const cols = vr.VALUE_LIST_SELECT.split(',').slice(3)
  const at = (path) => 'v' + cols.findIndex((c) => c.endsWith(':' + path))
  const staged = Array.from({ length: 170 }, (_, i) => ({ id: 'id' + i, property_value: 300000, property_value_source: 'davidson_assessor' }))
  staged[3][at('phone_metadata->batchdata_skip_trace->estimated_value')] = 450000
  staged[9][at('phone_metadata->batchdata_skip_trace->estimated_value')] = 320000
  const db = fakeDb(staged)
  const server = load('src/lib/value-range-server.ts', { ...lib, '@/lib/supabase-admin': { supabaseAdmin: db } })
  const listed = staged.map((s) => ({ staging_id: s.id }))
  listed[20].others = [{ property_value: 150000 }]
  const checks = await server.valueChecks(listed)
  assert.deepEqual([...checks.keys()].sort(), ['id20', 'id3'])
  assert.match(checks.get('id3'), /^Sources disagree by 41%: check before quoting$/)
  assert.equal(db.calls.length, 3)
  for (const c of db.calls) {
    assert.equal(c.table, 'homeowner_requests_staging')
    assert.equal(c.select, vr.VALUE_LIST_SELECT)
    assert.ok(c.ids.length <= 80)
    assert.doesNotMatch(c.select, /(^|,)(raw_payload|phone_metadata)(,|$)|\*/)
  }
  // No rows, no read. A failed read marks nothing and does not throw.
  assert.equal((await server.valueChecks([])).size, 0)
  assert.equal(db.calls.length, 3)
  const down = load('src/lib/value-range-server.ts', { ...lib, '@/lib/supabase-admin': { supabaseAdmin: fakeDb(staged, { fail: true }) } })
  assert.equal((await down.valueChecks(listed)).size, 0)
  const off = load('src/lib/value-range-server.ts', { ...lib, '@/lib/supabase-admin': { supabaseAdmin: null } })
  assert.equal((await off.valueChecks(listed)).size, 0)
})

// ─── Rendering ─────────────────────────────────────────────────────────

const ID = '00000000-0000-4000-8000-000000000001'
function line(db, others = async () => []) {
  return load('src/app/crm/(app)/leads/[id]/value-range-line.tsx', { ...lib, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/crm-data': { otherRecords: others }, '@/lib/lead-contact': {} })
}
const data = (over = {}, opp = null) => ({ lead: { id: ID, property_value: 300000, property_value_source: 'davidson_assessor', raw_payload: {}, ...over }, opp })

test('the lead page line shows the range, the confidence and the reason', async () => {
  const db = fakeDb([{ id: ID, phone_metadata: { batchdata_skip_trace: { estimated_value: 320000, primary_phone: '6155550142' } } }])
  const html = renderToStaticMarkup(await line(db).ValueRangeBody({ data: data() }))
  assert.match(html, /Value range \$300,000 to \$320,000 · High confidence · 2 county and estimate figures within 6%/)
  assert.doesNotMatch(html, /Check value|6155550142/)
  assert.match(html, /title="County value on file: \$300,000\nBatchData estimate: \$320,000"/)
  assert.deepEqual([db.calls.length, db.calls[0].select, db.calls[0].eq], [1, 'phone_metadata', ['id', ID]])
})

test('the lead page line flags a wide gap, a lone source and a missing value', async () => {
  const wide = renderToStaticMarkup(await line(fakeDb([{ id: ID, phone_metadata: null }]), async () => [{ staging_id: 'x', property_value: 500000 }]).ValueRangeBody({ data: data() }))
  assert.match(wide, /<span class="pill amber">Check value<\/span> Value range \$300,000 to \$500,000 · Low confidence · Sources disagree by \d+%: check before quoting/)
  const one = renderToStaticMarkup(await line(fakeDb([{ id: ID, phone_metadata: {} }])).ValueRangeBody({ data: data() }))
  assert.match(one, />Medium confidence · One source only: County value on file</)
  assert.doesNotMatch(one, /Value range|Check value/)
  const none = renderToStaticMarkup(await line(fakeDb([])).ValueRangeBody({ data: data({ property_value: null, property_value_source: null }) }))
  assert.match(none, />No value on file</)
  // The ranked figure stands in when the staged row has none, as on the page.
  const ranked = renderToStaticMarkup(await line(fakeDb([])).ValueRangeBody({ data: data({ property_value: null, property_value_source: null }, { property_value: 210000 }) }))
  assert.match(ranked, /Low confidence · One source only: Estimate on file/)
})

test('a failed read is said on the line and does not throw', async () => {
  const html = renderToStaticMarkup(await line(fakeDb([], { fail: true }), async () => { throw new Error('ranked list down') }).ValueRangeBody({ data: data() }))
  assert.match(html, /One source only: County value on file\. Some value sources could not be read\. Other records of this property could not be checked/)
  const off = renderToStaticMarkup(await line(null).ValueRangeBody({ data: data() }))
  assert.match(off, /Some value sources could not be read/)
})

test('the lead list shows the marker beside the value of a flagged row only', async () => {
  const row = (id, address) => ({ staging_id: id, property_address: address, owner_name: 'Invented Owner', county: 'davidson', fit_label: 'Foreclosure', status: null, sale_date: null,
    property_value: 300000, expected_fee: 0, has_phone: false, last_contact_at: null, routed: null })
  const rows = [row('a', '1 Invented Way'), row('b', '2 Invented Way')]
  const seen = []
  const page = load('src/app/crm/(app)/leads/page.tsx', { ...lib,
    'next/link': { default: ({ href, children }) => React.createElement('a', { href }, children) },
    '@/lib/crm-data': { BUCKETS: [], VIEWS: [{ key: 'all', label: 'All ranked' }], PP_LANE_LABEL: {}, LAND_REVIEW_PAGE_SIZE: 50, bucketCounts: async () => ({}), latestOpportunityDay: async () => '2026-12-24',
      listBucket: async () => null, listLeads: async () => ({ day: '2026-12-24', rows }), viewCounts: async () => ({ all: 2 }) },
    '@/app/crm/icons': { Icon: () => null }, '@/app/crm/row-link': { RowLink: ({ children }) => React.createElement('tr', null, children) },
    '@/lib/partner-routing': { ROUTING_OUTCOME_TONE: {}, routedLabel: () => '' },
    '@/lib/value-range-server': { valueChecks: async (r) => { seen.push(r); return new Map([['b', 'Sources disagree by 41%: check before quoting']]) } } })
  const html = renderToStaticMarkup(await page.default({ searchParams: Promise.resolve({}) }))
  assert.equal(seen.length, 1)
  assert.equal(seen[0], rows)
  assert.equal(html.match(/Check value/g).length, 1)
  const [first, second] = html.split('2 Invented Way')
  assert.doesNotMatch(first, /Check value/)
  assert.match(second, /\$300k<div><span class="pill amber" title="Sources disagree by 41%: check before quoting">Check value<\/span><\/div>/)
})
