const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(path, imports = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, { exports, require: key => imports[key] ?? require(key), URL, URLSearchParams, console })
  return exports
}
const policy = load('src/lib/colorado-research.ts')

test('Colorado holds survive missing or conflicting payloads without holding Tennessee Jefferson', () => {
  for (const source of policy.CO_SOURCES) {
    for (const payload of [null, [], {}, { state: 'TN' }, { pilot_review: { route: 'first_trace_review', manual: true } }]) {
      assert.equal(policy.coloradoRecord(source, payload), true)
    }
  }
  assert.equal(policy.coloradoRecord('other', { state: 'CO', co_public_report: true }), true)
  assert.equal(policy.coloradoRecord('tn_legal', { state: 'TN', county: 'jefferson' }), false)
  assert.equal(policy.coloradoRecord('tn_legal', { state: 'TN', co_public_report: true }), false)
  assert.equal(policy.coloradoRecord('tn_legal', { state: 'CO', co_public_report: 'true' }), false)
})

test('county and page input are bounded and unsafe source links are discarded', () => {
  for (const page of ['0', '-1', 'NaN', '1e5', '10000', '2;select']) assert.equal(policy.coloradoFilters({ page }).page, 1)
  assert.equal(policy.coloradoFilters({ page: '2', county: 'jefferson' }).page, 2)
  assert.equal(policy.coloradoFilters({ county: 'jefferson,or(state.eq.TN)' }).county, '')
  for (const url of ['javascript:alert(1)', 'data:text/html,hello', '//host/path', null]) assert.equal(policy.publicSourceUrl(url), null)
})

test('research query is explicitly state/source scoped, reads only 51 light rows, and hides sentinel row', async () => {
  const calls = []
  const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i), county: 'jefferson', case_number: `CASE-${i}`, reported_owner: 'Published party', property_address: '1 Example St', original_sale: '2000-01-01' }))
  const query = {}
  for (const method of ['select', 'in', 'eq', 'ilike', 'order', 'range']) query[method] = (...args) => { calls.push([method, ...args]); return query }
  query.then = callback => Promise.resolve({ data: rows }).then(callback)
  const imports = { '@/lib/colorado-research': policy, '@/lib/supabase-admin': { supabaseAdmin: { from: name => { assert.equal(name, 'homeowner_requests_staging'); return query } } },
    'next/link': { default: ({ href, children }) => React.createElement('a', { href }, children) },
    '@/app/crm/ui': { Head: ({ title, sub, children }) => React.createElement('header', null, title, sub, children), titleCase: value => value } }
  const page = load('src/app/crm/(app)/leads/research/colorado/page.tsx', imports).default
  const html = renderToStaticMarkup(await page({ searchParams: Promise.resolve({ county: 'jefferson', page: '2' }) }))
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'raw_payload->>state' && c[2] === 'CO'))
  assert.ok(calls.some(c => c[0] === 'eq' && c[1] === 'raw_payload->>co_public_report' && c[2] === 'true'))
  assert.ok(calls.some(c => c[0] === 'in' && c[1] === 'bot_source' && JSON.stringify(c[2]) === JSON.stringify(policy.CO_SOURCES)))
  assert.ok(calls.some(c => c[0] === 'ilike' && c[1] === 'county' && c[2] === 'jefferson'))
  assert.deepEqual(calls.find(c => c[0] === 'range'), ['range', 50, 100])
  assert.doesNotMatch(calls.find(c => c[0] === 'select')[1], /\*|(?:^|,)raw_payload(?:,|$)|phone|email/)
  assert.match(html, /CASE-49/)
  assert.doesNotMatch(html, /CASE-50/)
  assert.match(html, /page=3/)
  assert.match(html, /Current status unknown/)
  assert.doesNotMatch(html, /href="(?:tel|sms|mailto):/)
})

test('published record shows unknown current status and no contact controls even with invalid review', () => {
  const imports = { '@/lib/colorado-research': policy, '@/app/crm/ui': { money: value => `$${value}` }, '@/app/crm/pilot-review-card': { PilotReviewCard: () => React.createElement('div', null, 'Dated review evidence') } }
  const { ColoradoRecord } = load('src/app/crm/colorado-record.tsx', imports)
  const html = renderToStaticMarkup(React.createElement(ColoradoRecord, { raw: { original_sale_date: '2027-02-03' }, sourceUrl: 'javascript:alert(1)', review: null }))
  assert.match(html, /Research hold/)
  assert.match(html, /current payoff/)
  assert.match(html, /Current case and sale status are unknown/)
  assert.match(html, /Original advertised sale: .*2027-02-03/)
  assert.match(html, /missing or invalid/)
  assert.doesNotMatch(html, /href=|<button|<form|\$0/)
})

test('same owner and parcel strings across Tennessee and Colorado never merge', () => {
  const { dedupeWorklist } = load('src/lib/pilot-review.ts')
  const cards = ['tn', 'co'].map(state => ({ id: state, county: 'jefferson', review: {
    ownerGroupKey: `${state}|jefferson|P:DOE J`, propertyKey: `${state}|jefferson|p:123456`, lane: 'pre_foreclosure', economics: { deadline: null },
  } }))
  assert.equal(dedupeWorklist(cards).length, 2)
})

test('assessment evidence keeps actual and taxable values separate and never displays an unmatched candidate as the owner', () => {
  const imports = { '@/lib/colorado-research': policy, '@/app/crm/ui': { money: value => `$${value}` }, '@/app/crm/pilot-review-card': { PilotReviewCard: () => null } }
  const { ColoradoRecord } = load('src/app/crm/colorado-record.tsx', imports)
  const raw = { co_ned: { current_owner: 'NED Owner', address: '1 Example St', reported_current_amount: 184000, amount_as_of: '2026-11-01' }, co_assessor: {
    status: 'matched', checked_on: '2026-12-02', match: { parcel_id: '123456', owner_of_record: ['Assessment Owner'], assessor_actual_value: 400000, tax_assessed_value: 26000, value_vintage: 'unknown' },
  } }
  const render = () => renderToStaticMarkup(React.createElement(ColoradoRecord, { raw, sourceUrl: null, review: null }))
  const matched = render()
  assert.match(matched, /County actual value<\/dt><dd>\$400000/)
  assert.match(matched, /Tax assessed value<\/dt><dd>\$26000/)
  assert.match(matched, /Assessment Owner/)
  assert.match(matched, /as of 2026-11-01; not a payoff/)
  raw.co_assessor.status = 'ambiguous'
  assert.doesNotMatch(render(), /Assessment Owner|\$400000|\$26000/)
})

test('research source holds defeat a stale ranked snapshot and the call guard rejects Colorado', () => {
  const imports = { 'server-only': {}, '@/lib/supabase-admin': {}, '@/lib/colorado-research': policy,
    '@/app/crm/closure-receiver-record': { churchRecord: () => null }, '@/lib/estate-trustee-notices': { probateNotice: () => null },
    '@/lib/warn-evidence': { warnAsset: () => null }, '@/lib/aircraft-evidence': { aircraftAsset: () => ({ pp: null }) } }
  const research = load('src/lib/chattanooga-research.ts', imports)
  imports['@/lib/chattanooga-research'] = research
  const { contactHoldReason } = load('src/lib/lead-contact.ts', imports)
  for (const source of policy.CO_SOURCES) {
    assert.equal(research.researchHeld(source, 'ranked', new Set(['ranked'])), true)
    assert.ok(contactHoldReason({ lead: { id: 'ranked', bot_source: source, raw_payload: null }, opp: { rank: 1 } }, new Set(['ranked'])))
  }
  assert.ok(contactHoldReason({ lead: { id: 'new-source', bot_source: 'other', raw_payload: { state: 'CO', co_public_report: true } } }, new Set()))
  assert.equal(contactHoldReason({ lead: { id: 'tn', bot_source: 'tn_legal', raw_payload: { state: 'TN', county: 'jefferson' } } }, new Set()), null)
})

test('activity API refuses Colorado workflow changes but still permits a plain research note', async () => {
  let calls = 0
  const db = { from: () => {
    const q = { select: () => q, eq: () => q, limit: () => q, or: condition => { assert.match(condition, /co_arapahoe_ned/); calls++; return q },
      then: callback => Promise.resolve({ data: calls ? [{ id: 'co' }] : [] }).then(callback) }
    return q
  } }
  const { activityRefusal } = load('src/lib/crm-activity-guard.ts', { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: db },
    '@/lib/colorado-research': policy, '@/lib/chattanooga-research': { rankedCodeCaseIds: async () => new Set() } })
  assert.equal(await activityRefusal('co-key', true), null)
  const refusal = await activityRefusal('co-key', false)
  assert.equal(refusal.status, 409)
})
