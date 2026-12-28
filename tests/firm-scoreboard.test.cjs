// node --test tests/firm-scoreboard.test.cjs   (invented firms, addresses and prices)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', out)(mod.exports, (id) => (id in stubs ? stubs[id] : require(id)), mod)
  return mod.exports
}

const sb = load('src/lib/auction-firms/scoreboard.ts')
const pb = load('src/lib/auction-firms/premium-basis.ts')
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`)

// A sale at `ratio` of a $200,000 county appraisal.
const sale = (ratio, over = {}) => ({ auction_date: '2026-03-10', county: 'Davidson', type: 'residential', deed_price: Math.round(ratio * 200000), appraised_value: 200000, days: 30, ...over })
const firm = (slug, ratios, over = {}) => ({ slug, name: slug.toUpperCase(), trackRecord: { built_on: '2026-11-30', sales: ratios.map((r) => (typeof r === 'number' ? sale(r) : r)) }, ...over })
const many = (n, ratio) => Array.from({ length: n }, () => ratio)

test('median and percentiles: odd, even, one sale, none', () => {
  assert.equal(sb.median([3, 1, 2]), 2)
  assert.equal(sb.median([4, 1, 3, 2]), 2.5)
  assert.equal(sb.median([7]), 7)
  assert.equal(sb.median([]), null)
  assert.equal(sb.percentile([1, 2, 3, 4, 5], 0.25), 2)
  assert.equal(sb.percentile([1, 2, 3, 4], 0.25), 1.75)
  assert.equal(sb.percentile([1, 2, 3, 4], 0.75), 3.25)
  assert.equal(sb.percentile([9], 0.25), 9)
  // Not-a-number and infinity are dropped, never counted as 0.
  assert.equal(sb.median([1, NaN, 3, Infinity]), 2)
  // The input is not reordered.
  const xs = [3, 1, 2]; sb.median(xs); assert.deepEqual(xs, [3, 1, 2])
})

test('a sale with a zero, negative or missing appraisal or price is counted but never compared', () => {
  for (const s of [{ appraised_value: 0 }, { appraised_value: null }, { appraised_value: undefined }, { appraised_value: -5 }, { appraised_value: NaN },
    { deed_price: 0 }, { deed_price: null }, { deed_price: -1 }]) assert.equal(sb.priceToAppraisal(sale(0.9, s)), null, JSON.stringify(s))
  near(sb.priceToAppraisal(sale(0.9)), 0.9)
  const st = sb.statsFor([sale(0.8), sale(1.0), sale(0.9, { appraised_value: 0 }), sale(0.9, { appraised_value: null })])
  assert.deepEqual([st.sales, st.compared], [4, 2])
  near(st.median, 0.9)
  // Only two could be compared: no middle half is made up for them.
  assert.deepEqual([st.q1, st.q3], [null, null])
  assert.equal(st.confidence, 'too few to rank')
})

test('stats: one sale, no sales, missing days and dates', () => {
  const one = sb.statsFor([sale(0.85, { days: 12, auction_date: '2026-02-01' })])
  near(one.median, 0.85)
  assert.deepEqual([one.sales, one.compared, one.q1, one.q3, one.medianDays, one.from, one.to, one.confidence], [1, 1, null, null, 12, '2026-02-01', '2026-02-01', 'too few to rank'])
  const none = sb.statsFor([])
  assert.deepEqual(none, { sales: 0, compared: 0, median: null, q1: null, q3: null, medianDays: null, from: null, to: null, confidence: 'no sales' })
  const gaps = sb.statsFor([sale(0.9, { days: null, auction_date: null }), sale(0.9, { days: undefined, auction_date: 'last spring' }), sale(0.9, { days: 20, auction_date: '2025-06-30' }), sale(0.9, { days: 40, auction_date: '2024-01-15' })])
  assert.deepEqual([gaps.medianDays, gaps.from, gaps.to], [30, '2024-01-15', '2025-06-30'])
  assert.equal(sb.statsFor([sale(0.9, { days: null })]).medianDays, null)
  // Sales exist but none can be compared: still not "no sales".
  assert.equal(sb.statsFor([sale(0.9, { appraised_value: 0 })]).confidence, 'too few to rank')
})

test('one wild sale moves neither the median nor the middle half much', () => {
  const calm = sb.statsFor([0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1].map((r) => sale(r)))
  const wild = sb.statsFor([0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 69.3].map((r) => sale(r)))
  near(calm.median, 0.95); near(wild.median, 0.95)
  near(wild.q1, calm.q1)
  assert.ok(wild.q3 < 1.1)
})

test('confidence words follow the thresholds kept in one place', () => {
  assert.deepEqual([sb.MIN_SALES_TO_RANK, sb.SOLID_SALES], [5, 15])
  assert.deepEqual([0, 1, 4, 5, 14, 15, 200].map(sb.confidenceFor), ['no sales', 'too few to rank', 'too few to rank', 'thin', 'thin', 'solid', 'solid'])
  assert.match(sb.RULES, /Under 5 sales is too few to rank, 5 to 14 is thin, 15 or more is solid/)
})

test('ranking: a small sample never goes above a real one, whatever its median', () => {
  const rows = sb.buildScoreboard([
    firm('lucky', many(4, 1.6)),            // best median, 4 sales
    firm('steady', many(20, 0.9)),
    firm('nothing', []),
    firm('better', many(6, 0.97)),
    { slug: 'unpulled', name: 'UNPULLED' }, // no track record at all
  ])
  assert.deepEqual(rows.map((r) => [r.slug, r.rank, r.confidence]), [
    ['steady', 1, 'solid'], ['better', 2, 'thin'], ['lucky', null, 'too few to rank'], ['nothing', null, 'no sales'], ['unpulled', null, 'no sales'],
  ])
  near(rows[2].median, 1.6) // still shown, just not ranked
  assert.equal(rows[4].median, null)
})

test('ranking: equal medians share a rank and are marked tied; the next rank skips', () => {
  const rows = sb.buildScoreboard([firm('c', many(5, 0.8)), firm('a', many(5, 0.9)), firm('b', many(9, 0.9))])
  assert.deepEqual(rows.map((r) => [r.slug, r.rank, r.tied]), [['b', 1, true], ['a', 1, true], ['c', 3, false]])
  assert.match(sb.standingLine(rows, 'a'), /^Tied for 1st of 3 ranked firms/)
  assert.match(sb.standingLine(rows, 'c'), /^3rd of 3 ranked firms: houses sold for a median 80% of the county's appraisal over 5 house sales \(thin sample\)/)
})

test('the board can rank on houses while still showing every property type', () => {
  const mixed = firm('mixed', [...many(6, 0.75), ...many(5, 1.4).map((r) => sale(r, { type: 'commercial' }))])
  const houses = firm('houses', many(16, 0.9))
  const landOnly = firm('land', many(7, 1.1).map((r) => sale(r, { type: 'land' })))
  const all = sb.buildScoreboard([mixed, houses, landOnly])
  assert.deepEqual(all.map((r) => r.slug), ['houses', 'land', 'mixed'])
  const res = sb.buildScoreboard([mixed, houses, landOnly], { type: 'residential' })
  assert.deepEqual(res.map((r) => [r.slug, r.rank, r.compared, r.all.compared]), [['houses', 1, 16, 16], ['mixed', 2, 6, 11], ['land', null, 0, 7]])
  assert.match(sb.standingLine(res, 'land'), /^Not ranked: no house sales that can be compared\. 7 deed-checked sales of other property types\./)
  assert.match(sb.standingLine(sb.buildScoreboard([firm('x', [])]), 'x'), /^Not ranked: no deed-checked sales yet\.$/)
  assert.match(sb.standingLine(sb.buildScoreboard([firm('x', many(2, 0.8))]), 'x'), /^Not ranked: 2 house sales checked against a deed, too few to rank \(under 5\)\. Median 80%/)
  assert.match(sb.standingLine(sb.buildScoreboard([firm('x', many(5, 0.8)), firm('y', [])]), 'x'), /^The only firm with enough house sales to rank/)
  assert.equal(sb.standingLine(res, 'missing'), null)
})

test('county helper: says so when there is nothing to compare, and never names a winner from a thin county', () => {
  const inCounty = (county, n, ratio, over = {}) => many(n, ratio).map((r) => sale(r, { county, ...over }))
  const firms = [
    firm('big', [...inCounty('Rutherford', 20, 0.92), ...inCounty('Davidson', 6, 0.88), ...inCounty('Cannon', 3, 1.2)]),
    firm('small', [...inCounty('Davidson', 5, 0.95), ...inCounty('Rutherford', 1, 2.0)]),
    firm('none', []),
  ]
  const dav = sb.compareFirmsInCounty(firms, 'davidson county')
  assert.equal(dav.county, 'davidson County')
  assert.deepEqual(dav.ranked.map((r) => [r.slug, r.rank, r.confidence]), [['small', 1, 'thin'], ['big', 2, 'thin']])
  assert.equal(dav.comparable, true)
  assert.match(dav.note, /2 firms have 5 or more comparable sales in davidson County; 2 of those samples are thin/)
  const ruth = sb.compareFirmsInCounty(firms, 'Rutherford')
  assert.deepEqual(ruth.firms.map((r) => [r.slug, r.rank]), [['big', 1], ['small', null]])
  assert.equal(ruth.comparable, false)
  assert.match(ruth.note, /Only BIG has 5 or more comparable sales in Rutherford County, so there is no firm to compare it with/)
  const cannon = sb.compareFirmsInCounty(firms, 'Cannon')
  assert.deepEqual([cannon.firms.length, cannon.ranked.length, cannon.comparable], [1, 0, false])
  assert.match(cannon.note, /nothing to rank/)
  const shelby = sb.compareFirmsInCounty(firms, 'Shelby')
  assert.deepEqual([shelby.firms.length, shelby.comparable], [0, false])
  assert.match(shelby.note, /No firm has a deed-checked sale in Shelby County/)
})

test('county helper: a price band is a band of county appraisal, and sales with no appraisal fall out of it', () => {
  const at = (appraised, ratio, over = {}) => sale(ratio, { appraised_value: appraised, deed_price: Math.round(appraised * ratio), ...over })
  const firms = [firm('a', [...Array.from({ length: 6 }, () => at(150000, 0.8)), ...Array.from({ length: 6 }, () => at(600000, 1.1)), at(0, 0.9), at(null, 0.9)])]
  const low = sb.compareFirmsInCounty(firms, 'Davidson', { min: 100000, max: 250000 })
  assert.deepEqual([low.firms[0].sales, low.firms[0].compared], [6, 6])
  near(low.firms[0].median, 0.8)
  assert.deepEqual(low.band, { min: 100000, max: 250000 })
  near(sb.compareFirmsInCounty(firms, 'Davidson', { min: 500000 }).firms[0].median, 1.1)
  // No band: the two sales with no appraisal are counted as sales, not compared.
  const open = sb.compareFirmsInCounty(firms, 'Davidson')
  assert.deepEqual([open.firms[0].sales, open.firms[0].compared, open.band], [14, 12, null])
  // Houses by default; another type on request.
  assert.equal(sb.compareFirmsInCounty([firm('l', [sale(1, { type: 'land' })])], 'Davidson').firms.length, 0)
  assert.equal(sb.compareFirmsInCounty([firm('l', [sale(1, { type: 'land' })])], 'Davidson', null, 'land').firms.length, 1)
})

// ---- The section on /crm/firms and the line on a firm page -------------------

function screen(firms) {
  const link = { __esModule: true, default: ({ href, children, className }) => React.createElement('a', { href, className }, children) }
  return load('src/app/crm/(app)/firms/scoreboard.tsx', {
    'next/link': link, '@/lib/auction-firms': { AUCTION_FIRMS: firms }, '@/lib/auction-firms/scoreboard': sb, '@/lib/auction-firms/premium-basis': pb,
    '@/app/crm/row-link': { RowLink: ({ href, children }) => React.createElement('tr', { 'data-href': href }, children) },
  })
}

test('the scoreboard section renders one linked row per firm, best first, with the weakness stated', () => {
  const firms = [
    firm('lucky', many(4, 1.6), { name: 'Lucky Four Auctions' }),
    firm('steady', [...many(19, 0.9), sale(0.9, { appraised_value: 0 })], { name: 'Steady Auction Co' }),
    firm('better', [0.9, 0.95, 0.97, 0.97, 1.0, 1.1].map((r) => sale(r, { auction_date: '2025-04-02', days: 21 })), { name: 'Better Auctions', callNotes: { on: '2026-01-01', notes: ['Said he would do a 20% split.'] } }),
    { slug: 'unpulled', name: 'Unpulled Realty' },
  ]
  const { FirmScoreboard, FirmStanding } = screen(firms)
  const html = renderToStaticMarkup(React.createElement(FirmScoreboard))
  const order = [...html.matchAll(/<tr data-href="\/crm\/firms\/([a-z]+)"/g)].map((m) => m[1])
  assert.deepEqual(order, ['steady', 'better', 'lucky', 'unpulled'])
  assert.match(html, /<a href="\/crm\/firms\/better" class="primary-cell">2\. Better Auctions<\/a>/)
  assert.match(html, /<a href="\/crm\/firms\/lucky" class="primary-cell">Lucky Four Auctions<\/a><div class="secondary">Not ranked<\/div>/)
  assert.match(html, /1\. Steady Auction Co[^]*?<td class="num">19<div class="secondary">1 more with no appraisal<\/div><\/td><td class="num ">90%<\/td>/)
  assert.match(html, /97%<\/td><td class="num hide-sm ">96% to 99%<\/td><td class="num hide-sm ">21 days<\/td><td class="hide-md crm-muted">Apr 2025 to Apr 2025<\/td>/)
  assert.match(html, /pill amber">Thin</)
  assert.match(html, /pill green">Solid</)
  assert.match(html, /pill ">Too few to rank</)
  assert.match(html, /pill ">No deed-checked sales</)
  assert.match(html, /county&#x27;s current appraisal, not the value on the auction date, so this compares firms with each other and does not say what a seller will net/)
  assert.match(html, /Under 5 sales is too few to rank, 5 to 14 is thin, 15 or more is solid/)
  assert.match(html, /Deed checks built Nov 30, 2026/)
  // Nothing about money owed to anyone, nothing that reads as a signed deal, no em dashes.
  // "premium" left this list when the board began saying whether recorded prices hold the buyer's premium.
  assert.doesNotMatch(html, /\bfee\b|commission|split|partner|signed|\u2014/i)

  const line = (slug) => renderToStaticMarkup(React.createElement(FirmStanding, { slug }))
  assert.match(line('better'), /Scoreboard\. 2nd of 2 ranked firms: houses sold for a median 97% of the county&#x27;s appraisal over 6 house sales \(thin sample\)\. <a href="\/crm\/firms">See all firms<\/a>/)
  assert.match(line('better'), /not the value on the auction date/)
  assert.match(line('lucky'), /Not ranked: 4 house sales checked against a deed, too few to rank/)
  assert.match(line('unpulled'), /Not ranked: no deed-checked sales yet\./)
  assert.equal(line('nobody'), '')
  for (const slug of ['better', 'lucky', 'unpulled']) assert.doesNotMatch(line(slug), /\bfee\b|commission|split|partner|\u2014/i)
})

test('the firms page puts the scoreboard above the contact table', async () => {
  const firms = [firm('steady', many(15, 0.9), { name: 'Steady Auction Co', contact: { name: 'Pat Example', phone: '(615) 555-0100' }, research: null, sales: null })]
  const scoreboard = screen(firms)
  const page = load('src/app/crm/(app)/firms/page.tsx', {
    'next/link': { __esModule: true, default: ({ href, children }) => React.createElement('a', { href }, children) },
    '@/lib/supabase-admin': { supabaseAdmin: null },
    '@/lib/auction-firms': { AUCTION_FIRMS: firms, PARTNER_CONTACT_SOURCE: 'partner_contact', telHref: (p) => 'tel:' + p.replace(/\D/g, '') },
    '@/lib/crm-session': { requireCrmSession: async () => {} }, '@/app/crm/ui': { Head: ({ title, sub }) => React.createElement('header', null, title, ' ', sub) }, './scoreboard': scoreboard,
  })
  const html = renderToStaticMarkup(await page.default())
  assert.ok(html.indexOf('Scoreboard: houses sold at auction') > 0)
  assert.ok(html.indexOf('Scoreboard: houses sold at auction') < html.indexOf('>Contacts<'))
  assert.ok(html.indexOf('>Contacts<') < html.indexOf('Pat Example'))
  assert.match(html, /No terms signed with any firm/)
})

test('the real track record builds a board without throwing and keeps its rule', () => {
  const data = JSON.parse(fs.readFileSync('src/lib/auction-firms/track-record.json', 'utf8'))
  const firms = Object.entries(data.firms).map(([slug, t]) => ({ slug, name: slug, trackRecord: t }))
  const rows = sb.buildScoreboard(firms, { type: sb.SCOREBOARD_TYPE })
  assert.equal(rows.length, firms.length)
  const firstUnranked = rows.findIndex((r) => r.rank == null)
  if (firstUnranked >= 0) assert.ok(rows.slice(firstUnranked).every((r) => r.rank == null))
  for (const r of rows) {
    assert.equal(r.rank != null, r.compared >= sb.MIN_SALES_TO_RANK)
    assert.ok(r.compared <= r.sales && r.sales <= r.all.sales)
    if (r.q1 != null) assert.ok(r.q1 <= r.median && r.median <= r.q3)
  }
  assert.match(data.meta.method, /current total appraisal, not the value on the auction date/)
})

// ---- The refresh script ------------------------------------------------------

const refresh = require('../scripts/refresh-firm-track-record.cjs')
const SCRIPT = path.join(__dirname, '..', 'scripts', 'refresh-firm-track-record.cjs')
const META = { method: 'Invented method.', sources: [], page_url: 'https://example.org/page', csv_file: 'example.csv' }
const existing = (counts) => ({ meta: META, firms: Object.fromEntries(Object.entries(counts).map(([slug, n]) => [slug, { sales_used: n }])) })
const cell = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v))
// A date that is not real (used by the bad-row cases) is passed through as it is.
const addDays = (iso, n) => { const t = Date.parse(iso + 'T00:00:00Z'); return Number.isNaN(t) ? iso : new Date(t + n * 86400000).toISOString().slice(0, 10) }

// One counted sale: an invented street, a deed 20 days after the auction.
function sold(i, over = {}) {
  const auction = over.auction_date ?? addDays('2026-01-05', i * 7)
  return { firm: 'Parks Auction & Realty', auction_date: auction, auction_title: `Auction ${i}`, address: `${100 + i} Example Hollow Rd, Sampletown, TN 37000`, county: 'Rutherford',
    property_type: 'residential', property_type_note: '', match_status: 'deed matched', recorded_sale_price: 180000 + i * 1000, deed_date: addDays(auction, 20), days_auction_to_deed: 20,
    deed_reference: `Book ${i} Page 1`, deed_instrument_or_qualification: '', parcel_id: `000-${i}`, parcel_land_use: '', appraised_value: 200000, price_to_appraisal: '',
    published_result: 180000 + i * 1000, price_check: 'equals published result', confidence: 'high', in_summary: 'yes', multi_tract_or_multi_parcel: '',
    listing_url: `https://example.org/auction/${i}`, deed_source: 'TN Comptroller TPAD (assessment.cot.tn.gov)', deed_source_url: '', ...over }
}
const unsold = (i, reason, over = {}) => sold(i, { match_status: reason, in_summary: 'no', recorded_sale_price: '', deed_date: '', days_auction_to_deed: '', appraised_value: '', published_result: '', price_check: '', confidence: '', deed_source: '', address: '', ...over })
const csv = (rows, columns = refresh.COLUMNS) => [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c] ?? '')).join(','))].join('\r\n') + '\r\n'
const build = (rows, counts = { parks: rows.filter((r) => r.in_summary === 'yes').length }, opts = {}) => refresh.buildTrackRecord(csv(rows), existing(counts), { builtOn: '2026-12-25', ...opts })

test('refresh: a clean file becomes the same shape the pages read', () => {
  const rows = [
    sold(1), sold(2, { property_type: 'land', appraised_value: '' }), sold(3, { appraised_value: 0, published_result: '', price_check: 'no published result to compare', confidence: 'medium' }),
    sold(4, { in_summary: 'no', confidence: 'low', price_check: 'differs from published result by -59% (possible partial tract)' }),
    unsold(5, 'no parcel found at listed address'), unsold(6, 'no parcel found at listed address'), unsold(7, 'county unknown'),
    sold(8, { firm: 'Homes by Huber', auction_title: 'Estate, "as is", with barn' }),
  ]
  const res = build(rows, { parks: 3 })
  assert.deepEqual(res.errors, [])
  assert.equal(res.ok, true)
  assert.deepEqual(Object.keys(res.data.firms), ['parks', 'homes-by-huber'])
  assert.equal(res.data.meta, META)
  const p = res.data.firms.parks
  assert.deepEqual([p.built_on, p.auctions_checked, p.deeds_found, p.sales_used, p.left_out_low_confidence, p.matches_published_result], ['2026-12-25', 7, 4, 3, 1, 2])
  assert.deepEqual(p.not_matched, [{ reason: 'no parcel found at listed address', auctions: 2 }, { reason: 'county unknown', auctions: 1 }])
  // Newest first; street part of the address only; blank or 0 appraisal stays empty.
  assert.deepEqual(p.sales.map((s) => [s.address, s.appraised_value, s.published_result]), [['103 Example Hollow Rd', null, null], ['102 Example Hollow Rd', null, 182000], ['101 Example Hollow Rd', 200000, 181000]])
  assert.deepEqual(Object.keys(p.sales[0]), ['auction_date', 'address', 'county', 'type', 'deed_price', 'deed_date', 'days', 'published_result', 'appraised_value', 'deed_reference', 'source', 'listing_url'])
  assert.equal(p.sales[0].source, 'TN Comptroller TPAD')
  const [res1, land] = p.by_type
  assert.deepEqual([res1.type, res1.sales, res1.median_price, res1.min_price, res1.max_price, res1.with_appraisal, res1.median_price_to_appraisal, res1.median_days_to_deed], ['residential', 2, 182000, 181000, 183000, 1, 0.905, 20])
  assert.deepEqual([land.type, land.with_appraisal, land.median_price_to_appraisal], ['land', 0, null])
  assert.deepEqual(res1.counties, [{ county: 'Rutherford', sales: 2 }])
  assert.match(res.summary[0], /^parks: 3 deed-checked sales of 7 auctions \(was 3\), 2 with no county appraisal$/)
  assert.match(res.summary[1], /homes-by-huber: 1 deed-checked sales of 1 auctions \(new firm\)/)
  // The scoreboard reads what the script writes.
  const board = sb.buildScoreboard([{ slug: 'parks', name: 'P', trackRecord: JSON.parse(refresh.serialize(res.data)).firms.parks }])
  assert.deepEqual([board[0].sales, board[0].compared], [3, 1])
})

test('refresh: every kind of bad row refuses the whole file and names the line', () => {
  const bad = (over, pattern) => {
    const res = build([sold(1), sold(2, over)])
    assert.equal(res.ok, false, JSON.stringify(over))
    assert.equal(res.data, null)
    assert.match(res.errors.join('\n'), pattern, JSON.stringify(over))
    assert.match(res.errors[0], /^line 3: /)
  }
  bad({ firm: 'Parks Auction and Realty' }, /unknown firm/)
  bad({ auction_date: '2026-02-30' }, /auction_date "2026-02-30" is not a real/)
  bad({ auction_date: '3/4/2026' }, /auction_date/)
  bad({ property_type: 'condo' }, /property_type "condo"/)
  bad({ match_status: '' }, /match_status is blank/)
  bad({ in_summary: 'y' }, /in_summary "y" must be yes or no/)
  bad({ match_status: 'county unknown' }, /counted as a sale but match_status/)
  bad({ address: ' ' }, /address is blank/)
  bad({ county: '' }, /county is blank/)
  bad({ recorded_sale_price: 0 }, /recorded_sale_price "0" must be a number above 0/)
  bad({ recorded_sale_price: '$180,000' }, /recorded_sale_price/)
  bad({ recorded_sale_price: '' }, /recorded_sale_price/)
  bad({ deed_date: 'soon' }, /deed_date "soon"/)
  bad({ days_auction_to_deed: 21 }, /does not match the two dates \(20\)/)
  bad({ days_auction_to_deed: 2.5 }, /must be a whole number/)
  bad({ deed_date: addDays('2026-01-19', 200), days_auction_to_deed: 200 }, /outside -3 to 150/)
  bad({ appraised_value: 'n/a' }, /appraised_value "n\/a" must be blank or a number/)
  bad({ appraised_value: -1 }, /appraised_value/)
  bad({ published_result: 'sold' }, /published_result/)
  bad({ confidence: 'low' }, /confidence is "low"/)
  bad({ price_check: 'differs from published result by -59% (possible partial tract)' }, /differs from the published result/)
  bad({ listing_url: 'see file' }, /listing_url/)
  bad({ auction_date: sold(1).auction_date, deed_date: sold(1).deed_date, address: sold(1).address.toUpperCase() }, /same firm, auction date and address as line 2/)
  // A row that is not counted as a sale may leave the sale columns blank.
  assert.equal(build([sold(1), unsold(2, 'county unknown')]).ok, true)
})

test('refresh: wrong shape of file is refused before any row is read', () => {
  const ex = existing({ parks: 1 })
  const run = (text) => refresh.buildTrackRecord(text, ex, { builtOn: '2026-12-25' })
  assert.match(run('').errors[0], /empty/)
  assert.match(run(refresh.COLUMNS.join(',') + '\n').errors[0], /no rows/)
  assert.match(run(csv([sold(1)], refresh.COLUMNS.filter((c) => c !== 'appraised_value'))).errors[0], /missing: appraised_value/)
  assert.match(run(csv([sold(1)], [...refresh.COLUMNS, 'notes'])).errors[0], /not expected: notes/)
  assert.match(run(csv([sold(1)], [...refresh.COLUMNS].reverse())).errors[0], /different order/)
  assert.match(run(csv([sold(1)]) + 'Parks Auction & Realty,2026-01-01\n').errors[0], /^line 3: 2 columns, expected 25/)
  assert.match(run(csv([sold(1)]).replace('Auction 1', '"Auction 1')).errors[0], /not a readable CSV/)
  assert.match(refresh.buildTrackRecord(csv([sold(1)]), null, {}).errors[0], /nothing to compare against/)
  assert.match(refresh.buildTrackRecord(csv([sold(1)]), ex, { builtOn: 'today' }).errors[0], /--built-on/)
  // A byte order mark and quoted commas, quotes and line breaks are read correctly.
  assert.deepEqual(refresh.parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n'), [['a', 'b'], ['x, "y"\nz', '2']])
})

test('refresh: a file that cuts a firm by more than half is refused unless the flag is given', () => {
  const rows = Array.from({ length: 4 }, (_, i) => sold(i + 1))
  const cut = build(rows, { parks: 10 })
  assert.equal(cut.ok, false)
  assert.match(cut.errors[0], /parks: deed-checked sales would drop from 10 to 4, more than half.*--allow-shrink/)
  const allowed = build(rows, { parks: 10 }, { allowShrink: true })
  assert.equal(allowed.ok, true)
  assert.match(allowed.warnings[0], /drop from 10 to 4/)
  // Exactly half, or growth, is fine without the flag.
  assert.equal(build(rows, { parks: 8 }).ok, true)
  assert.equal(build(rows, { parks: 2 }).ok, true)
  // Rows present but none counted is a cut to zero.
  assert.equal(build([unsold(1, 'county unknown')], { parks: 3 }).ok, false)
  // A firm that vanished from the file is refused even with the flag.
  const gone = build(rows, { parks: 4, mclemore: 13 }, { allowShrink: true })
  assert.equal(gone.ok, false)
  assert.match(gone.errors[0], /mclemore: no rows in this file/)
})

test('refresh: the command writes only where told, and writes nothing when refused or checking', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'firm-refresh-'))
  try {
    const out = path.join(dir, 'out.json'), good = path.join(dir, 'good.csv'), bad = path.join(dir, 'bad.csv')
    const before = fs.readFileSync('src/lib/auction-firms/track-record.json')
    const current = JSON.parse(before)
    const names = Object.fromEntries(Object.entries(refresh.FIRM_SLUGS).map(([name, slug]) => [slug, name]))
    // Enough invented rows per firm to stay above half of today's real counts.
    const rows = Object.entries(current.firms).flatMap(([slug, f], k) => Array.from({ length: f.sales_used }, (_, i) => sold(k * 1000 + i, { firm: names[slug], auction_date: addDays('2025-01-01', i) })))
    fs.writeFileSync(good, csv(rows))
    fs.writeFileSync(bad, csv(rows.slice(0, 3)))
    const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })

    const refused = run(bad, '--out=' + out)
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, /Refused: \d+ problems?\. Nothing was written\./)
    assert.equal(fs.existsSync(out), false)

    const checked = run(good, '--check', '--out=' + out)
    assert.equal(checked.status, 0, checked.stderr)
    assert.match(checked.stdout, /Check passed\. Nothing was written/)
    assert.equal(fs.existsSync(out), false)

    const wrote = run(good, '--out=' + out, '--built-on=2026-12-25')
    assert.equal(wrote.status, 0, wrote.stderr)
    const made = JSON.parse(fs.readFileSync(out, 'utf8'))
    assert.deepEqual(Object.keys(made.firms), Object.keys(current.firms))
    assert.deepEqual(made.meta, current.meta)
    for (const slug of Object.keys(current.firms)) assert.equal(made.firms[slug].sales_used, current.firms[slug].sales_used)
    // No names, phones or logs: the summary prints counts only.
    assert.doesNotMatch(wrote.stdout, /Example Hollow/)

    for (const args of [[], [good, bad], [good, '--force'], ['https://example.org/sales.csv']]) assert.equal(run(...args).status, 2, args.join(' '))
    assert.equal(run(path.join(dir, 'missing.csv')).status, 1)
    assert.ok(before.equals(fs.readFileSync('src/lib/auction-firms/track-record.json')), 'the real data file was not touched')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('the script reads one local file and has no network or database code', () => {
  const code = fs.readFileSync(SCRIPT, 'utf8')
  assert.doesNotMatch(code, /require\(["'](?:node:)?(?:https?|net|dns|child_process)["']\)|\bfetch\(|supabase|process\.env/)
})

test('a solid sample always sorts above a thin one, whatever the medians', () => {
  const rows = sb.buildScoreboard([firm('thin', many(6, 1.2)), firm('solid', many(20, 0.9)), firm('solid2', many(15, 0.95))])
  assert.deepEqual(rows.map((r) => [r.slug, r.rank]), [['solid2', 1], ['solid', 2], ['thin', 3]])
})
