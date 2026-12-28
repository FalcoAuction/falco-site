const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
function load(path, imports = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: (k) => imports[k] ?? require(k), Intl, Date, Math, Map, Set, console })
  return exports
}
const lib = load('src/lib/sale-results.ts', { '@/lib/same-property': load('src/lib/same-property.ts') })
const event = (over = {}) => ({ staging_id: 'a', kind: 'moved', old_date: '2026-12-03', new_date: '2027-01-07', source: 'mackie_wolf_trustee', seen_at: '2026-12-20T03:00:00+00:00', ...over })
const result = (over = {}) => ({ staging_id: 'a', bot_source: 'memphis_daily_news', county: 'Shelby', first_sale_date: '2026-12-03', sale_date: '2026-12-03', moved_count: 0,
  first_seen_on: '2026-11-13', best_rank: 40, outcome: 'unknown', reason: 'no_deed_yet', buyer: null, price: null, deed_date: null, recorded_on: null, evidence_source: null,
  evidence_ref: null, last_checked_on: null, next_check_on: null, open: true, ...over })

test('a listing that left a list never reads as cancelled', () => {
  assert.equal(lib.eventText(event({ kind: 'not_listed', new_date: null })), 'Dec 3, 2026 sale: no longer listed, not confirmed')
  assert.equal(lib.eventText(event()), 'Sale moved from Dec 3, 2026 to Jan 7, 2027')
  assert.match(lib.eventText(event({ kind: 'cancelled', new_date: null })), /^A notice says the Dec 3, 2026 sale is cancelled$/)
  assert.equal(lib.seenDay('2026-12-20T03:00:00+00:00'), 'Dec 19')
})
test('two records of one house reporting one change are one line, and rejected records drop', () => {
  const leads = [{ id: 'a', property_address: '4 Oak Street, Memphis, TN 38104', county: 'Shelby' }, { id: 'b', property_address: '4 OAK ST', county: 'shelby' }]
  const out = lib.saleChanges([event({ staging_id: 'b', seen_at: '2026-12-21T03:00:00+00:00' }), event(), event({ staging_id: 'gone' }),
    event({ old_date: '2027-01-07', new_date: '2027-02-04', seen_at: '2026-12-22T03:00:00+00:00' })], leads)
  assert.deepEqual([...out.map((c) => [c.staging_id, c.new_date].join())], ['a,2027-02-04', 'a,2027-01-07'])
})
test('a result says what the record says and no more', () => {
  const sold = result({ outcome: 'sold_third_party', buyer: 'SAMPLE HOMES LLC', price: 150000, recorded_on: '2026-12-10', evidence_source: 'County', evidence_ref: 'instrument 1' })
  assert.equal(lib.resultText(sold), 'Sold at foreclosure to a third party: to SAMPLE HOMES LLC, for $150,000, recorded Dec 10, 2026. County, instrument 1.')
  assert.match(lib.resultText({ ...sold, outcome: 'ownership_changed' }), /does not say it was a foreclosure deed/)
  assert.match(lib.resultText(result()), /unknown: no later deed in the county record yet/)
  assert.equal(lib.resultText(result({ outcome: 'pending' })), null)
})
test('scorecard: passed sales only, one sale per deed, unknown counted', () => {
  const rows = [result({ staging_id: '1', outcome: 'sold_lender', evidence_ref: 'x', first_seen_on: '2026-11-23' }),
    result({ staging_id: '2', bot_source: 'mackie_wolf_trustee', outcome: 'sold_lender', evidence_ref: 'x', best_rank: 300 }),
    result({ staging_id: '3', best_rank: 150 }), result({ staging_id: '4', first_sale_date: '2026-12-23', outcome: 'pending' }),
    result({ staging_id: '5', outcome: 'moved', sale_date: '2027-01-07', best_rank: 201, first_seen_on: null })]
  const s = lib.scorecard(rows, '2026-12-23')
  assert.deepEqual([s.total.leads, s.total.lender, s.total.moved, s.total.unknown, s.total.notice], [3, 1, 1, 1, 20])
  assert.deepEqual([...s.bands.map((b) => b.leads)], [1, 1, 1])
  assert.deepEqual([...s.sources.map((b) => `${b.label}:${b.leads}`)].sort(), ['Mackie wolf trustee:1', 'Memphis daily news:2'])
  assert.equal(s.unknownWhy[0].join(), 'no later deed in the county record yet,1')
  assert.equal(lib.share(1, 9), '1'); assert.equal(lib.share(3, 12), '3 (25%)')
})
test('no sale recorded: its own wording and its own column, never a sale and never a cause', () => {
  const none = result({ outcome: 'no_sale_recorded', reason: 'no_deed_found', open: false, last_checked_on: '2027-04-02' })
  const text = lib.resultText(none)
  assert.equal(text, 'No completed sale on record after the Dec 3, 2026 sale date. The county record showed no deed when last checked Apr 2, 2027. The record does not say why.')
  assert.doesNotMatch(text, /\u2014|sold|cancel|postpon|reinstat|unknown/i)
  assert.equal(lib.resultText({ ...none, last_checked_on: null }), 'No completed sale on record after the Dec 3, 2026 sale date. The county record showed no deed. The record does not say why.')
  // The reason the bots add when a later deed proves nothing has plain words too.
  assert.match(lib.resultText(result({ reason: 'later_deed_unclear' })), /unknown: a later deed is on record but does not show a sale\./)
  const s = lib.scorecard([none, result({ staging_id: '2', outcome: 'sold_lender', evidence_ref: 'x' }), result({ staging_id: '3' })], '2027-04-10')
  assert.deepEqual([s.total.leads, s.total.noSale, s.total.lender, s.total.thirdParty, s.total.soldUnclear, s.total.changed, s.total.moved, s.total.unknown], [3, 1, 1, 0, 0, 0, 0, 1])
  assert.deepEqual([...s.unknownWhy.map((w) => w.join())], ['no later deed in the county record yet,1'])
  assert.equal(lib.NO_SALE, 'no_sale_recorded')
})
test('cards: data, stale check, and before the migration', async () => {
  const render = async (name, server, props = {}) => {
    const ui = load('src/app/crm/ui.tsx', { '@/lib/dialer-types': { STATUS_LABELS: {} } })
    const m = load('src/app/crm/sale-results.tsx', { '@/app/crm/ui': ui, '@/lib/sale-results': lib, '@/lib/sale-results-server': server,
      'next/link': { default: ({ href, children }) => React.createElement('a', { href }, children) } })
    return renderToStaticMarkup(React.createElement(React.Fragment, null, await m[name](props)))
  }
  const none = { leadSaleHistory: async () => null, recentSaleChanges: async () => null, scorecardRows: async () => null }
  assert.match(await render('SaleHistory', none, { id: 'a', saleDate: '2026-12-03' }), /not available yet/)
  assert.match(await render('SaleChanges', none), /not available yet/)
  assert.match(await render('ForeclosureScorecard', none), /not available yet/)
  const change = lib.saleChanges([event()], [{ id: 'a', property_address: '4 Oak St', county: 'shelby' }])
  const today = await render('SaleChanges', { recentSaleChanges: async () => ({ changes: change, more: false, checkedAt: '2026-01-05T18:00:00Z' }) })
  assert.match(today, /href="\/crm\/leads\/a"/); assert.match(today, /not checked since Jan 5/)
  const lead = await render('SaleHistory', { leadSaleHistory: async () => ({ result: null, events: [event({ kind: 'not_listed', new_date: null })],
    tracking: { last_seen_by: 'mackie_wolf_trustee', last_seen_at: '2026-12-22T18:00:00Z' } }) }, { id: 'a', saleDate: null })
  assert.match(lead, /no longer listed, not confirmed/); assert.match(lead, /Listed again Dec 22/)
  const card = await render('ForeclosureScorecard', { scorecardRows: async () => ({ results: [result()], deeds: [{ county: 'shelby', recorded_on: '2026-12-10', lead_check: 'missed' }] }) })
  assert.match(card, /Unknown/); assert.match(card, /<th class="num">No sale on record<\/th>/); assert.match(card, /1 trustee&#x27;s deeds recorded since Dec 10, 2026/)
})
