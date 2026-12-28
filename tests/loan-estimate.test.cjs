// The loan balance estimate: the math against hand-worked figures, every
// refusal, and what is read off a lead. Every figure, lender and address here is invented.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(path, imports = {}) {
  const exports = {}
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(output, { exports, require: (k) => imports[k] ?? require(k), Intl, console })
  return exports
}
const L = load('src/lib/loan-estimate.ts')
const plain = (v) => JSON.parse(JSON.stringify(v))
const near = (a, b, within = 0.01) => assert.ok(Math.abs(a - b) < within, `${a} is not ${b}`)

const TODAY = '2026-12-26'
const rec = (over = {}) => ({ amount: 200000, date: '2016-12-26', source: 'Published sale notice', ...over })
const est = (records, over = {}) => L.estimateLoan(records, { today: TODAY, ...over })
const refused = (records, over) => { const e = est(records, over); assert.equal(e.status, 'unknown', JSON.stringify(e)); assert.equal(e.low, undefined); return e.reason }

// The slow way, one month at a time: add the month's interest, take off the payment.
function byMonth(amount, ratePct, termMonths, paid) {
  const r = ratePct / 100 / 12
  const payment = amount * r / (1 - Math.pow(1 + r, -termMonths))
  let left = amount
  for (let k = 0; k < paid; k++) left = left * (1 + r) - payment
  return left
}

test('the on-schedule balance matches hand-worked figures', () => {
  // $200,000 at 6% over 30 years: the payment is $1,199.10 and $167,371.45 is left after ten years.
  near(L.scheduledBalance(200000, 6, 360, 120), 167371.45)
  near(L.scheduledBalance(200000, 6, 360, 108), 171580.34)
  near(L.scheduledBalance(200000, 6, 360, 0), 200000)
  near(L.scheduledBalance(200000, 6, 360, 360), 0)
  near(L.scheduledBalance(200000, 6, 360, 500), 0)
  // No interest: a straight line. $360,000 over 360 months loses $1,000 a month.
  near(L.scheduledBalance(360000, 0, 360, 120), 240000)
  // The formula agrees with the month by month run at other rates and terms.
  for (const [amount, rate, term, paid] of [[150000, 3.94, 360, 90], [310000, 7.31, 360, 41], [90000, 4.5, 180, 100], [240000, 2.94, 360, 200]])
    near(L.scheduledBalance(amount, rate, term, paid), byMonth(amount, rate, term, paid), 0.001)
})

test('what is owed in default: the balance at the last payment, the unpaid interest, the costs', () => {
  // 12 months missed on the loan above: $171,580.34 left at the last payment,
  // 12 months of interest at 0.5% a month (6%), costs of 5%. 171,580.34 x 1.11.
  near(L.owedInDefault(200000, 6, 360, 120, 12, 0.05), 190454.17)
  // No missed payments and no costs is the schedule itself.
  near(L.owedInDefault(200000, 6, 360, 120, 0, 0), 167371.45)
  // Never more months missed than the loan is old.
  near(L.owedInDefault(200000, 6, 360, 6, 24, 0), 200000 * 1.03)
  assert.equal(L.monthsBetween('2016-12-26', '2026-12-26'), 120)
  assert.equal(L.monthsBetween('2016-12-27', '2026-12-26'), 119)
  assert.equal(L.monthsBetween('2027-01-01', '2026-12-26'), -1)
})

test('a recorded rate and term: one rate, and the band comes from missed payments and costs', () => {
  const e = est([rec({ ratePct: 6, termMonths: 360 })])
  assert.equal(e.status, 'estimated')
  near(e.scheduled, 167371.45)
  // Low: 4 months missed, no costs. 168,802.49 x 1.02.
  near(e.low, 172178.54)
  // Likely: 12 months missed, 5% costs. 171,580.34 x 1.11.
  near(e.likely, 190454.17)
  // High: 24 months missed, 10% costs. 175,544.71 x 1.22.
  near(e.high, 214164.54)
  // Every figure is at or above the on-schedule balance.
  assert.ok(e.scheduled <= e.low && e.low <= e.likely && e.likely <= e.high)
  assert.deepEqual(plain(e.ratePct), { low: 6, likely: 6, high: 6, recorded: true })
  assert.equal(e.basis, 'Worked out from the original loan of $200,000 dated Dec 26, 2016 (Published sale notice). Not a payoff')
  assert.deepEqual(plain(e.assumptions), [
    'Interest rate 6%, as the loan record gives it.',
    'A 30-year term, as the loan record gives it, at a fixed rate with level monthly payments.',
    'Missed payments are not on file. Assumed 4 to 24 months unpaid, 12 in the middle, with the unpaid interest added.',
    "Late charges and the lender's legal costs are assumed at 0% to 10% of the balance, 5% in the middle.",
    'No loan modification, later loan or release was looked for beyond what is on file. Any of them would change what is owed.',
  ])
})

test('no rate on file: an assumed band for the year, named as an assumption', () => {
  const e = est([rec({ date: '2019-06-15' })])
  assert.equal(e.status, 'estimated')
  // 2019 average 3.94%: 2.94% to 5.44%. 90 whole months have passed.
  assert.deepEqual(plain(e.ratePct), { low: 2.94, likely: 3.94, high: 5.44, recorded: false })
  assert.equal(e.termMonths, 360)
  near(e.scheduled, byMonth(200000, 3.94, 360, 90), 0.001)
  near(e.low, byMonth(200000, 2.94, 360, 86) * (1 + (2.94 / 1200) * 4), 0.001)
  near(e.likely, byMonth(200000, 3.94, 360, 78) * (1 + (3.94 / 1200) * 12 + 0.05), 0.001)
  near(e.high, byMonth(200000, 5.44, 360, 66) * (1 + (5.44 / 1200) * 24 + 0.1), 0.001)
  assert.equal(e.assumptions[0], 'Interest rate not on file. Assumed 2.94% to 5.44%, 3.94% in the middle: the national average 30-year rate for 2019, less 1 point to plus 1.5 points.')
  assert.equal(e.assumptions[1], 'Term not on file. A 30-year loan at a fixed rate is assumed. A shorter term would mean less is owed, and an adjustable rate could mean more or less.')
  // A rate that cannot be right is not used.
  for (const bad of [0.4, 45, null]) assert.equal(est([rec({ date: '2019-06-15', ratePct: bad })]).ratePct.recorded, false, String(bad))
  // A term that cannot be right is not used either.
  assert.equal(est([rec({ termMonths: 6 })]).termMonths, 360)
  assert.equal(est([rec({ termMonths: 180, ratePct: 5 })]).termMonths, 180)
})

test('a year with no average held gets a wide band and says so', () => {
  assert.deepEqual(plain(L.rateBand(2021)), { low: 1.96, likely: 2.96, high: 4.46, sourced: true })
  assert.deepEqual(plain(L.rateBand(2025)), { low: 5, likely: 7, high: 9, sourced: false })
  const e = est([rec({ date: '2025-03-01', amount: 300000 })])
  assert.deepEqual(plain(e.ratePct), { low: 5, likely: 7, high: 9, recorded: false })
  assert.equal(e.assumptions[0], 'Interest rate not on file, and no yearly average is held for 2025. A wide band of 5% to 9% is assumed.')
  // The table holds only years with a published average behind them, and every band has room on both sides.
  const years = Object.keys(L.YEAR_AVG_30Y).map(Number)
  assert.deepEqual([Math.min(...years), Math.max(...years), years.length], [1995, 2023, 29])
  for (const y of years) { const b = L.rateBand(y); assert.ok(b.low < b.likely && b.likely < b.high && b.high - b.low >= 2, String(y)) }
  const src = fs.readFileSync('src/lib/loan-estimate.ts', 'utf8')
  assert.match(src, /ASSUMPTION, not a fact about any one loan[^]*Freddie Mac[^]*export const YEAR_AVG_30Y/)
})

test('refusals: no amount, no date, a date in the future', () => {
  assert.equal(refused([]), 'no original loan amount is on file')
  assert.equal(refused([], { statisticalOnly: true }), 'only a statistical loan match is on file, not a recorded deed of trust')
  assert.equal(refused([rec({ date: null })]), 'the date of the loan is not on file')
  assert.equal(refused([rec({ date: '2027-02-01' })]), 'the loan date on file, Feb 1, 2027, is in the future')
  assert.equal(refused([rec()], { today: '' }), "today's date was not given")
  // The loan is still named so the card can say what was on file.
  assert.deepEqual(plain(est([rec({ date: null })]).original), { amount: 200000, date: null, source: 'Published sale notice' })
})

test('refusals: a date that cannot be the loan in foreclosure', () => {
  // Three months old: a servicer cannot start a foreclosure until the borrower is 120 days behind.
  assert.equal(refused([rec({ date: '2026-09-20' })]), 'the loan date on file, Sep 20, 2026, is too recent for that loan to be in foreclosure')
  assert.equal(est([rec({ date: '2026-08-26' })]).status, 'estimated')
  // Past its term: it looks paid off.
  assert.equal(refused([rec({ date: '1996-05-01' })]), 'the loan on file, dated May 1, 1996, is past its 30-year term and looks paid off, so it is likely not the loan being foreclosed')
  assert.match(refused([rec({ date: '2010-01-05', termMonths: 180 })]), /is past its 15-year term and looks paid off/)
})

test('refusals: an amount that does not fit the house', () => {
  assert.equal(refused([rec({ amount: 9000 })]), 'the original amount on file, $9,000, is too small to be the loan behind a foreclosure')
  assert.equal(refused([rec({ amount: 14000 })], { value: 300000 }), 'the original amount on file, $14,000, is under 5% of the value, so it is likely a small lien and not the main loan')
  assert.equal(refused([rec({ amount: 500000 })], { value: 300000 }), 'the original amount on file, $500,000, is more than 150% of the value, so the loan or the value may belong to another property')
  // At the edges, and with no value to check against, it stands.
  for (const [amount, value] of [[15000, 300000], [450000, 300000], [500000, null], [500000, undefined], [500000, 0]]) assert.equal(est([rec({ amount })], { value }).status, 'estimated', `${amount} ${value}`)
})

test('refusals: not clearly the loan being foreclosed', () => {
  // An older loan and a newer one: which is in foreclosure, and whether the older was paid, is not on file.
  assert.equal(refused([rec({ date: '2004-03-01', amount: 120000 }), rec({ date: '2019-06-15', amount: 210000 })]),
    '2 different loans are on file and the records do not say which one is being foreclosed or whether the others were paid off')
  // Same amount, years apart, is two loans too.
  assert.match(refused([rec(), rec({ date: '2020-01-10' })]), /^2 different loans/)
  // An undated amount that matches nothing is another loan.
  assert.match(refused([rec(), rec({ amount: 60000, date: null })]), /^2 different loans/)
  // A credit line or a reverse mortgage has no schedule to run.
  assert.equal(refused([rec({ loanType: 'Credit Line' })]), 'the loan on file is a credit line, which has no fixed payment schedule')
  for (const loanType of ['HELOC', 'Reverse Mortgage', 'Construction', 'Revolving']) assert.match(refused([rec({ loanType })]), /no fixed payment schedule/, loanType)
  assert.equal(est([rec({ loanType: 'Conventional' })]).status, 'estimated')
  // The only loan on file has a recorded release.
  assert.equal(refused([rec({ released: true })]), 'a release is recorded against the only loan on file')
})

test('the same loan read from two places is one loan, and a released loan is left out and said', () => {
  // A signing date and a recording date a few days apart, a few dollars apart, and an undated copy.
  const e = est([rec({ date: null, source: 'Trustee sale notice, invented_bot' }), rec({ date: '2016-12-26' }), rec({ date: '2017-01-09', amount: 200000.4, ratePct: 6 })])
  assert.equal(e.status, 'estimated')
  assert.deepEqual(plain(e.original), { amount: 200000, date: '2016-12-26', source: 'Published sale notice' })
  // The rate one copy carries is kept.
  assert.equal(e.ratePct.recorded, true)
  assert.equal(L.distinctLoans([rec(), rec({ date: '2017-03-01' })]).length, 2)
  assert.equal(L.distinctLoans([rec(), rec({ amount: 203000 })]).length, 2)
  // A released older loan does not block the open one.
  const two = est([rec({ date: '2008-02-01', amount: 150000, released: true }), rec()])
  assert.equal(two.status, 'estimated')
  assert.equal(two.original.date, '2016-12-26')
  assert.equal(two.assumptions.at(-1), 'Another loan on file has a recorded release and is left out.')
})

test('dates are read the ways the bots write them, and a bare year is not a date', () => {
  for (const [given, day] of [['2019-10-03', '2019-10-03'], ['2019-10-03T00:00:00Z', '2019-10-03'], ['10/3/2019', '2019-10-03'], ['October 3, 2019', '2019-10-03'], ['Oct 3 2019', '2019-10-03'],
    ['2019', null], [2019, null], ['', null], [null, null], ['13/40/2019', null], ['2019-02-30', null], ['Smarch 3, 2019', null], ['3rd of October', null]]) assert.equal(L.loanDay(given), day, String(given))
})

test('the loans a lead holds: every field the bots write, and nothing else', () => {
  const none = L.loansOnFile(null, null)
  assert.equal(none.length, 0)
  assert.equal(L.loansOnFile({ property_value: 300000, extracted: { lender: 'Invented Bank' }, structured: { trust_date: '10/3/2019' } }, { mortgage_estimate: { current_balance_estimated: 150000 } }).length, 0)
  const read = (raw, meta) => plain(L.loansOnFile(raw, meta ?? {}))
  // A published notice: the amount beside the date of the deed of trust.
  assert.deepEqual(read({ extracted: { original_principal: 210000 }, structured: { trust_date: '10/3/2019' } }), [{ amount: 210000, date: '2019-10-03', source: 'Published sale notice' }])
  assert.deepEqual(read({ mortgage_details: { original_principal_value: 210000, dot_date: 'October 3, 2019', lender: 'Invented Bank' } }), [{ amount: 210000, date: '2019-10-03', source: 'Published sale notice', lender: 'Invented Bank' }])
  // A notice with the amount and no date.
  assert.deepEqual(read({ original_principal: '$210,000.00' }), [{ amount: 210000, date: null, source: 'Published sale notice' }])
  // The Register's index.
  assert.deepEqual(read({ loan: { original_amount: 180000, loan_date: '2018-04-02' } }), [{ amount: 180000, date: '2018-04-02', source: 'Register of Deeds index' }])
  const stack = read({ lien_check: { stack: { liens: [{ type: 'DOT', original_amount: 180000, recorded: '2018-04-02', status: 'released', lender: 'Invented Bank' }, { type: 'HELOC', original_amount: 40000, recorded: '2020-01-06', status: 'open' },
    { type: 'JUDGMENT', original_amount: 7000, recorded: '2021-01-06', status: 'open' }] } } })
  assert.deepEqual(stack.map((s) => [s.amount, s.released, s.loanType]), [[180000, true, null], [40000, false, 'credit line']])
  // The reviewed card: a Register entry carries the loan date, a notice entry is dated the day it was published.
  const card = (label, as_of) => ({ pilot_review: { economics: { known_debt: [{ kind: 'mortgage_original', amount: 180000, as_of, source: { label } }, { kind: 'delinquent_tax', amount: 2100, as_of }] } } })
  assert.deepEqual(read(card('Invented County Register of Deeds index, deed of trust instrument 18000001', '2018-04-02')), [{ amount: 180000, date: '2018-04-02', source: 'Invented County Register of Deeds index, deed of trust instrument 18000001' }])
  assert.deepEqual(read(card('Trustee sale notice, invented_bot', '2026-11-30')), [{ amount: 180000, date: null, source: 'Trustee sale notice, invented_bot' }])
  assert.equal(read(card('Notice of sale under deed of trust', '2026-11-30'))[0].date, null)
  // Stored beside the lead: a Register lookup (its stored rate is an assumed average and is not read), and a property data record.
  assert.deepEqual(read({}, { rod_lookup: { original_principal: 180000, document_date: '2018-04-02', lender: 'Invented Bank', rate_pct: 4.54 } }), [{ amount: 180000, date: '2018-04-02', source: 'Register of Deeds record', lender: 'Invented Bank' }])
  assert.deepEqual(read({}, { mortgage_signal: { source: 'notice_enricher', kind: 'original_principal', amount: 160000, original_principal: 180000, dot_date: 'April 2, 2018' } }), [{ amount: 180000, date: '2018-04-02', source: 'Published sale notice' }])
  const vendor = (loans, outcome = 'hit') => read({}, { realestateapi_property: { outcome, loans } })
  assert.deepEqual(vendor([{ amount: 180000, recorded: '2018-04-02', lender: 'Invented Bank', loan_type: 'Conventional', rate_pct: 4.25, term: 30, term_type: 'Year' }]),
    [{ amount: 180000, date: '2018-04-02', source: 'Property data record of the recorded loan', ratePct: 4.25, termMonths: 360, loanType: 'Conventional', lender: 'Invented Bank' }])
  assert.equal(vendor([{ amount: 180000, recorded: '2018-04-02', term: 180, term_type: 'Month' }])[0].termMonths, 180)
  assert.equal(vendor([{ amount: 180000, recorded: '2018-04-02', maturity: '2033-04-02' }])[0].termMonths, 180)
  assert.equal(vendor([{ amount: 180000, recorded: '2018-04-02', term: 30 }])[0].termMonths, null)
  assert.equal(vendor([{ amount: 180000, recorded: '2018-04-02' }], 'address_mismatch').length, 0)
  // A statistical match is never read as a loan, and the refusal says why.
  const hmda = { mortgage_signal: { source: 'hmda_match', kind: 'original_principal', amount: 180000, match_year: 2018, interest_rate: 4.5, loan_term: 360 } }
  assert.equal(read({}, hmda).length, 0)
  assert.equal(L.loanEstimateFor({}, hmda, { today: TODAY }).reason, 'only a statistical loan match is on file, not a recorded deed of trust')
})

test('one lead end to end: the notice, the card and the lookup agree, so there is one loan', () => {
  const raw = { extracted: { original_principal: 200000 }, structured: { trust_date: '12/26/2016' },
    pilot_review: { economics: { known_debt: [{ kind: 'mortgage_original', amount: 200000, as_of: '2026-11-30', source: { label: 'Trustee sale notice, invented_bot' } }] } } }
  const e = L.loanEstimateFor(raw, { mortgage_signal: { source: 'notice_enricher', original_principal: 200000, dot_date: 'December 26, 2016' } }, { today: TODAY, value: 320000 })
  assert.equal(e.status, 'estimated')
  // 2016 average 3.65%: 2.65% to 5.15%.
  assert.deepEqual(plain(e.ratePct), { low: 2.65, likely: 3.65, high: 5.15, recorded: false })
  near(e.likely, byMonth(200000, 3.65, 360, 108) * (1 + (3.65 / 1200) * 12 + 0.05), 0.001)
  // A second, different loan from a lookup: refused.
  assert.equal(L.loanEstimateFor(raw, { rod_lookup: { original_principal: 240000, document_date: '2021-03-01' } }, { today: TODAY }).status, 'unknown')
})

test('wording and shape: no em dash, no charges named for anyone, no network or database', () => {
  const src = fs.readFileSync('src/lib/loan-estimate.ts', 'utf8')
  assert.doesNotMatch(src, /\u2014|\u2013/)
  assert.doesNotMatch(src, /\bimport\b|\bfetch\(|supabase|process\.env|Date\.now\(|new Date\(\)/)
  const said = [est([rec()]), est([rec({ ratePct: 6, termMonths: 360 })]), est([rec({ date: '2025-03-01' })]), est([rec({ date: null })]), est([rec(), rec({ amount: 90000 })])].map((e) => JSON.stringify(e)).join(' ')
  assert.doesNotMatch(said, /\bfees?\b|commission|\bsplit\b|partner|guarantee|\bwill (get|receive|walk)|advice|you should/i)
})
