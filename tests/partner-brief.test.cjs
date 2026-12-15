// node --test tests/partner-brief.test.cjs   (synthetic leads only)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const mod = { exports: {} }
  const req = (id) => (id in stubs ? stubs[id] : require(id))
  new Function('exports', 'require', 'module', out)(mod.exports, req, mod)
  return mod.exports
}
const lib = load('src/lib/partner-brief.ts', { '@/lib/pilot-review': load('src/lib/pilot-review.ts') })
const now = new Date('2026-12-15T18:00:00Z')
const src = (label, date) => ({ label, url: 'https://example.test/record', date })

const OWNER = 'EXAMPLETON MARGARET Q', PHONE = '(615) 555-0142', EMAIL = 'margaret.q@example.test', MAILING = '900 Faraway Ct, Tampa, FL 33601'
function lead(over = {}) {
  return {
    id: '49f8e46c-1111-4222-8333-444444444444', bot_source: 'trustee_notices', staged_at: '2026-11-30T12:00:00Z',
    property_address: '12 Sample Ln, Nashville, TN 37209', county: 'davidson', property_value: 400000, property_value_source: 'metro_parcel',
    property_value_as_of: '2026-01-01', mortgage_balance: 250000, distress_type: 'TRUSTEE_NOTICE', year_built: 1998,
    owner_name_records: OWNER, full_name: 'Margaret Exampleton',
    // Contact data the brief must never show, wherever it sits on the lead.
    phone: PHONE, email: EMAIL, alternate_phones: ['6155550143'], admin_notes: `Call ${PHONE}`,
    raw_payload: { metro_parcel: { land_use: 'SINGLE FAMILY', owner: OWNER, mailing_address: MAILING, parcel_id: '103-06-0-077.00' },
      property_lane: { lane: 'land', acres: 0.16, mailing: MAILING, phones: ['6155550144'], email: EMAIL } },
    ...over,
  }
}
const card = (over = {}) => ({ pilot_review: {
  version: 'pilot-review-1', lane: 'pre_foreclosure', route: 'first_trace_review', route_reason: 'Advertised sale.',
  event: { what: `Trustee sale advertised against ${OWNER}, call ${PHONE}`, status: 'active', checked_on: '2026-12-10', source: src('Trustee sale list', '2026-12-10') },
  asset: { description: 'Home', parcel: '075042 00012', address: '12 Sample Ln, Nashville, TN 37209', tie: 'Deed of trust', source: src('County parcel record', '2026-12-01') },
  decider: { name: OWNER, role: 'owner of record', basis: 'tax bill', verified: true, source: src('County tax bill', '2026-12-01') },
  economics: { deadline: '2027-01-06', deadline_kind: 'trustee sale', value: 210000, value_basis: 'assessment divided by class ratio', value_is_estimate: true,
    value_source: src('County tax bill', '2026-12-01'),
    known_debt: [{ kind: 'mortgage_original', amount: 150000, as_of: '2018-05-01', source: src('Deed of trust', '2018-05-01'), note: '' },
      { kind: 'delinquent_tax', amount: 4200.5, as_of: '2026-11-01', source: src('County trustee', '2026-11-01'), note: '' }], unknowns: ['payoff'] },
  availability: { evidence: 'No transfer found', checked_on: '2026-12-10', conflicts: [], first_call_question: '', verify_next: [] },
  reviewed_by: 'lane_bot', reviewed_at: '2026-12-10T20:00:00+00:00', ...over } })
const rowOf = (b, section, label) => b.sections.find((s) => s.title === section).rows.find((r) => r.label === label)
const fig = (b, k) => b.figures.find((f) => f.k === k)

test('no owner contact data reaches the brief', () => {
  for (const l of [lead(), lead({ raw_payload: { ...lead().raw_payload, ...card() } })]) {
    const text = JSON.stringify(lib.buildPartnerBrief(l, { saleDate: '2027-01-06', now, mortgage: { signal: { lender: `Example Bank ${PHONE}`, source: 'hmda_match' } } }))
    for (const secret of [PHONE, EMAIL, MAILING, 'Faraway', '5550142', '5550143', '5550144', 'EXAMPLETON', 'Exampleton', 'MARGARET', 'Margaret']) {
      assert.ok(!text.includes(secret), `brief leaked ${secret}`)
    }
  }
  const b = lib.buildPartnerBrief(lead(), { saleDate: null, now })
  assert.equal(rowOf(b, 'Owner', 'Owner contact').value, lib.WITHHELD)
  assert.equal(rowOf(b, 'Owner', 'Owner of record').value, `On file. ${lib.WITHHELD}`)
  assert.deepEqual(b.sections.flatMap((s) => s.rows).filter((r) => /phone|mobile|email|mailing/i.test(r.label)), [])
})

test('scrubContact removes emails, phones and name tokens but keeps entity words', () => {
  assert.equal(lib.scrubContact('Reach jo@example.test or 615-555-0100 or +1 (615) 555-0101'), 'Reach [withheld] or [withheld] or [withheld]')
  assert.equal(lib.scrubContact('Estate of Vida L Reedman, Reedman Family Trust', ['REEDMAN VIDA L']), 'Estate of [owner] L [owner] Family Trust')
  assert.equal(lib.scrubContact('Parcel 103-06-0-077.00, book 6895 page 577'), 'Parcel 103-06-0-077.00, book 6895 page 577')
})

test('title block, reference and runway', () => {
  const b = lib.buildPartnerBrief(lead(), { saleDate: '2027-01-06', now })
  assert.equal(b.ref, 'FAL-49F8E46C')
  assert.equal(b.prepared, 'Dec 15, 2026')
  assert.equal(b.street, '12 Sample Ln')
  assert.equal(b.sub, 'Nashville, TN 37209 · Davidson County · Parcel 103-06-0-077.00')
  assert.deepEqual(b.status, { text: 'Sale date Jan 6, 2027', sub: '22 days', urgent: true })
  assert.equal(rowOf(b, 'Distress', 'Date source').value, 'Public notice in FALCO pipeline (trustee notices)')
})

test('county value is labelled as the county figure; stored loan is always an estimate with its basis', () => {
  const b = lib.buildPartnerBrief(lead(), { saleDate: null, now, mortgage: { amortized: { current_balance: 250000, original_principal: 300000 } } })
  assert.deepEqual(fig(b, 'County value'), { k: 'County value', v: '$400,000', s: 'County assessor appraisal', missing: false })
  assert.equal(fig(b, 'Loan balance').s, 'Estimate, not a payoff')
  assert.equal(rowOf(b, 'Debt and liens', 'Balance basis').value, 'Estimate. Amortized from the recorded original loan. Not a payoff')
  assert.equal(rowOf(b, 'Debt and liens', 'Original loan').value, '$300,000 · Loan record match')
  assert.deepEqual(fig(b, 'Equity'), { k: 'Equity', v: '$150,000', s: 'Estimate. Value less estimated loan', missing: false })
  assert.deepEqual(fig(b, "Buyer's premium"), { k: "Buyer's premium", v: '$40,000', s: '10% at county value', missing: false })
  const unknown = lib.buildPartnerBrief(lead(), { saleDate: null, now })
  assert.equal(rowOf(unknown, 'Debt and liens', 'Balance basis').value, 'Estimate. Source not recorded. Not a payoff')
})

test('an automated or unlabelled value is an estimate with its basis', () => {
  const avm = lib.valueFact(lead({ property_value_source: 'xref_avm_enricher' }))
  assert.deepEqual([avm.label, avm.estimate, avm.basis], ['Estimated value', true, 'Estimate. Automated value from property data'])
  const none = lib.valueFact(lead({ property_value_source: null }))
  assert.deepEqual([none.label, none.estimate, none.basis], ['Estimated value', true, 'Estimate. Source not recorded'])
  const shelby = lib.valueFact(lead({ property_value_source: 'shelby_trustee_assessment_estimate' }))
  assert.deepEqual([shelby.estimate, shelby.basis], [true, 'Estimate. Derived from the county tax assessment'])
  const b = lib.buildPartnerBrief(lead({ property_value_source: 'batchdata' }), { saleDate: null, now })
  assert.equal(fig(b, "Buyer's premium").s, 'Estimate. 10% at estimated value')
})

test('a reviewed card supplies value basis, tax balance, original loan and the deadline with its source', () => {
  const b = lib.buildPartnerBrief(lead({ mortgage_balance: null, raw_payload: card() }), { saleDate: null, now })
  assert.equal(fig(b, 'Estimated value').v, '$210,000')
  assert.equal(fig(b, 'Estimated value').s, 'Estimate. Assessment divided by class ratio')
  assert.deepEqual(fig(b, 'Taxes owed'), { k: 'Taxes owed', v: '$4,201', s: 'As of Nov 1, 2026', missing: false })
  // An original loan amount is not a balance: no balance, so no equity.
  assert.equal(fig(b, 'Loan balance').missing, true)
  assert.equal(fig(b, 'Equity').v, lib.NOT_ON_FILE)
  assert.equal(rowOf(b, 'Debt and liens', 'Original loan').value, '$150,000 · Deed of trust, May 1, 2018')
  assert.equal(b.status.text, 'Trustee sale Jan 6, 2027')
  assert.equal(rowOf(b, 'Distress', 'Date source').value, 'Trustee sale list, Dec 10, 2026')
  assert.equal(rowOf(b, 'Distress', 'Event').value, 'Trustee sale advertised against [owner] Q, call [withheld]')
  assert.ok(b.sub.endsWith('Parcel 075042 00012'))
  assert.ok(b.sources.includes('Trustee sale list (Dec 10, 2026)'))
})

test('missing fields read Not on file and are never dropped', () => {
  const bare = { id: '00000000-0000-4000-8000-000000000000', bot_source: 'x', staged_at: null, property_address: null, county: null, property_value: null,
    property_value_source: null, mortgage_balance: null, distress_type: null, year_built: null, raw_payload: null }
  const b = lib.buildPartnerBrief(bare, { saleDate: null, now })
  assert.equal(b.street, 'Address not on file')
  assert.equal(b.sub, 'County not on file · Parcel not on file')
  assert.equal(b.status.text, 'No sale date on file')
  assert.equal(b.figures.length, 5)
  assert.ok(b.figures.every((f) => f.missing && f.v === lib.NOT_ON_FILE))
  assert.deepEqual(b.sections.map((s) => [s.title, s.rows.length]), [['Property', 7], ['Owner', 5], ['Debt and liens', 7], ['Distress', 7]])
  for (const label of ['Type', 'Year built', 'Beds / baths', 'Living area', 'Lot', 'Parcel', 'County']) assert.deepEqual(rowOf(b, 'Property', label), { label, value: lib.NOT_ON_FILE, tone: 'missing' })
  for (const label of ['Loan balance', 'Balance basis', 'Original loan', 'Lender', 'Property tax owed', 'Other liens']) assert.equal(rowOf(b, 'Debt and liens', label).value, lib.NOT_ON_FILE)
  assert.equal(rowOf(b, 'Owner', 'Owner of record').value, lib.NOT_ON_FILE)
  assert.equal(rowOf(b, 'Distress', 'Sale date').value, lib.NOT_ON_FILE)
})

test('a held lead shows the hold instead of a sale date', () => {
  const b = lib.buildPartnerBrief(lead({ raw_payload: card() }), { saleDate: '2027-01-06', hold: 'Owner contact or sale date is under review', now })
  assert.equal(b.status.text, 'On hold. Verify before routing')
  assert.equal(rowOf(b, 'Distress', 'Sale date').value, lib.NOT_ON_FILE)
})

test('stage line follows workflow status and routing', () => {
  const b = lib.buildPartnerBrief(lead(), { saleDate: null, now, workflowStatus: 'rpc_made', routing: { firmName: 'Example Auction Co', routedAt: '2026-12-14T15:00:00Z', outcome: null } })
  assert.deepEqual(b.stage.map((s) => [s.label, s.done]), [['Record on file', true], ['Owner conversation', true], ['Routed to partner', true], ['Auction agreement', false]])
  assert.equal(b.stage[2].sub, 'Example Auction Co, Dec 14, 2026')
  assert.equal(lib.buildPartnerBrief(lead(), { saleDate: null, now }).stage[1].done, false)
})

test('the brief never states a FALCO fee and uses no em dashes', () => {
  const text = JSON.stringify(lib.buildPartnerBrief(lead({ raw_payload: card() }), { saleDate: null, now })) +
    fs.readFileSync('src/app/crm/leads/[id]/brief/page.tsx', 'utf8') + fs.readFileSync('src/app/crm/(app)/leads/[id]/routing-card.tsx', 'utf8')
  assert.ok(!/falco fee|expected_fee|20%/i.test(text))
  assert.ok(!text.includes('\u2014'))
})

test('apostrophes keep their case and a collateral description is not a property type', () => {
  const noUse = { ...lead().raw_payload, metro_parcel: { parcel_id: '103-06-0-077.00' }, property_lane: {} }
  const b = lib.buildPartnerBrief(lead({ raw_payload: { ...noUse, ...card({
    asset: { ...card().pilot_review.asset, description: 'Real property under the deed of trust being foreclosed' },
    decider: { ...card().pilot_review.decider, role: "owner on the county roll. The trustee's list does not name the borrower" } }) } }), { saleDate: '2027-01-06', now })
  assert.match(rowOf(b, 'Owner', 'Decision maker').value, /Trustee's List/)
  assert.doesNotMatch(JSON.stringify(b), /Deed Of Trust Being Foreclosed/)
})
