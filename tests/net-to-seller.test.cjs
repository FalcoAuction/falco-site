// The net to the owner on three paths: the math, the wording, the inputs read
// off a lead, and the lead page card. Every figure, firm and address here is invented.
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
const estimate = lib['@/lib/loan-estimate'] = load('src/lib/loan-estimate.ts')
lib['@/lib/property-value-consensus'] = load('src/lib/property-value-consensus.ts')
lib['@/lib/value-range'] = load('src/lib/value-range.ts', lib)
const board = lib['@/lib/auction-firms/scoreboard'] = load('src/lib/auction-firms/scoreboard.ts')
const basis = lib['@/lib/auction-firms/premium-basis'] = load('src/lib/auction-firms/premium-basis.ts')
const net = lib['@/lib/net-to-seller'] = load('src/lib/net-to-seller.ts', lib)

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`)
const band = (b, low, likely, high) => { near(b.low, low); likely == null ? assert.equal(b.likely, null) : near(b.likely, likely); near(b.high, high) }
const value = (best, over = {}) => ({ low: best, best, high: best, confidence: 'medium', check: false, reason: 'One source only: County value on file', bestIsEstimate: false, ...over })
const loan = (amount, status = 'estimated') => ({ amount, status, basis: status === 'unknown' ? 'No loan balance on file' : 'Estimate. Source not recorded. Not a payoff' })
const NO_LIENS = { amount: null, status: 'unknown', basis: 'None on file. That is not a title search' }
// Recorded prices that are plainly the bid (round, and not round after removing any premium), so the
// figures below are the ratio as it stands. The other two cases are in tests/premium-basis.test.cjs.
const BID_BASIS = basis.detectPremiumBasis(Array.from({ length: 20 }, (_, i) => ({ deed_price: 180000 + (i % 5) * 1000 })))
const FIRM = { name: 'Invented Auction Co', scope: 'all counties', compared: 20, median: 0.9, q1: 0.8, q3: 1, basis: BID_BASIS }
const run = (over = {}) => net.simulate({ value: value(300000), loan: loan(150000), liens: NO_LIENS, saleDate: '2027-03-01', today: '2026-12-26', county: 'davidson', firm: FIRM, ...over })
const path = (sim, key) => sim.paths.find((p) => p.key === key)
const words = (sim) => JSON.stringify(sim)

test('clear equity: each path gives a low, a likely and a high', () => {
  const sim = run()
  band(sim.owed, 150000, 157500, 165000)
  // Trustee sale: never a likely surplus figure, and the high is a ceiling.
  band(path(sim, 'trustee').net, 0, null, 150000)
  assert.match(path(sim, 'trustee').notes.join(' '), /Most trustee sales produce no surplus for the owner\. When the lender takes the house back, the owner receives nothing\./)
  assert.match(path(sim, 'trustee').notes.join(' '), /ceiling.*A surplus is possible here, but its size depends on who bids/)
  // Cash: 70% of the value less 20%, 10% and 5% for repairs, then the loans.
  band(path(sim, 'cash').gross, 150000, 180000, 195000)
  band(path(sim, 'cash').net, -15000, 22500, 45000)
  // Auction: value times the firm's quartiles and median, less 3%, 2%, 1% closing, then the loans.
  band(path(sim, 'auction').gross, 240000, 270000, 300000)
  band(path(sim, 'auction').net, 67800, 107100, 147000)
  assert.equal(sim.verdict.key, 'clear')
  assert.equal(sim.verdict.text, net.VERDICT.clear)
  assert.equal(sim.weakest, 'What is owed: the loan balance is an estimate, not a payoff.')
  assert.match(sim.timing[0], /^65 days to the sale date on file, Mar 1, 2027\.$/)
})

test('the buyer pays the premium: nothing but closing costs and debts leaves the seller side', () => {
  const sim = run({ loan: loan(100000, 'recorded'), liens: { amount: 0, status: 'recorded', basis: 'Title search' } })
  // A recorded payoff gets no band.
  band(sim.owed, 100000, 100000, 100000)
  near(path(sim, 'auction').net.likely, 300000 * 0.9 * 0.98 - 100000)
  assert.match(path(sim, 'auction').notes.join(' '), /The buyer pays the buyer's premium on top of the bid/)
})

test('a value range widens every path, low end against the high debt', () => {
  const sim = run({ value: value(300000, { low: 250000, high: 340000 }) })
  band(path(sim, 'auction').gross, 250000 * 0.8, 270000, 340000)
  near(path(sim, 'auction').net.low, 250000 * 0.8 * 0.97 - 165000)
  near(path(sim, 'cash').net.high, 340000 * 0.65 - 150000)
  near(path(sim, 'trustee').net.high, 340000 - 150000)
  assert.equal(sim.verdict.key, 'clear')
})

test('recorded liens are added to what is owed', () => {
  const sim = run({ liens: { amount: 20000, status: 'recorded', basis: 'From the reviewed card: delinquent taxes' } })
  band(sim.owed, 170000, 177500, 185000)
  assert.ok(sim.assumptions.some((a) => a.kind === 'recorded' && /^Other liens \$20,000\./.test(a.text)))
  assert.equal(sim.weakest, 'What is owed: the loan balance is an estimate, not a payoff.')
})

test('zero equity is thin, with no likely trustee surplus', () => {
  const sim = run({ loan: loan(300000, 'recorded') })
  assert.equal(sim.verdict.key, 'thin')
  band(path(sim, 'trustee').net, 0, 0, 0)
  assert.match(path(sim, 'trustee').notes.join(' '), /Even a bid at the full high value would not cover what is owed/)
  assert.ok(path(sim, 'auction').net.likely < 0)
  assert.match(path(sim, 'auction').notes.join(' '), /could not close unless the lender agreed to take less/)
})

test('thin equity never shows a likely trustee surplus', () => {
  const sim = run({ loan: loan(250000) })
  assert.equal(sim.verdict.key, 'thin')
  band(path(sim, 'trustee').net, 0, 0, 50000)
  assert.doesNotMatch(path(sim, 'trustee').notes.join(' '), /A surplus is possible/)
})

test('negative equity is likely underwater and every net is short', () => {
  const sim = run({ loan: loan(400000) })
  assert.equal(sim.verdict.key, 'underwater')
  assert.equal(sim.verdict.text, net.VERDICT.underwater)
  band(path(sim, 'trustee').net, 0, 0, 0)
  for (const key of ['cash', 'auction']) {
    const n = path(sim, key).net
    assert.ok(n.low < 0 && n.likely < 0 && n.high < 0, key)
  }
  near(path(sim, 'auction').net.likely, 300000 * 0.9 * 0.98 - 420000)
})

test('unknown debt: no path shows a net, only the price before debts', () => {
  const sim = run({ loan: loan(null, 'unknown') })
  assert.equal(sim.owed, null)
  for (const p of sim.paths) { assert.equal(p.net, null, p.key); assert.equal(p.instead, 'Depends on what is owed', p.key) }
  band(path(sim, 'cash').gross, 150000, 180000, 195000)
  band(path(sim, 'auction').gross, 240000, 270000, 300000)
  assert.equal(path(sim, 'trustee').gross, null)
  assert.equal(sim.verdict.key, 'cannot_tell')
  assert.equal(sim.weakest, 'What is owed: no loan balance is on file.')
  // A lien figure alone is not what is owed.
  const liensOnly = run({ loan: loan(null, 'unknown'), liens: { amount: 9000, status: 'recorded', basis: 'x' } })
  assert.ok(liensOnly.paths.every((p) => p.net === null))
  // A stray amount beside an unknown status is not used.
  assert.equal(run({ loan: { amount: 150000, status: 'unknown', basis: 'x' } }).owed, null)
})

test('a loan worked out from the original deed of trust: its own band, labelled, and named as the weakest input', () => {
  const worked = { amount: 190000, status: 'estimated', basis: 'Worked out from the original loan of $200,000 dated Dec 26, 2016 (Published sale notice). Not a payoff',
    band: { low: 172000, likely: 190000, high: 214000 }, assumptions: ['Interest rate not on file. Assumed 2.65% to 5.15%.', 'Missed payments are not on file. Assumed 4 to 24 months unpaid.'] }
  const sim = run({ loan: worked })
  // The band already holds the missed payments: nothing is added on top.
  band(sim.owed, 172000, 190000, 214000)
  band(path(sim, 'cash').net, 150000 - 214000, 180000 - 190000, 195000 - 172000)
  near(path(sim, 'auction').net.low, 240000 * 0.97 - 214000)
  assert.equal(sim.loanWorkedOut, true)
  // $300,000 less the high $214,000 leaves $86,000, over the 20% that counts as clear.
  assert.equal(sim.verdict.key, 'clear')
  assert.equal(sim.verdict.text, `${net.VERDICT.clear} ${net.LOAN_ESTIMATE_NOTE}`)
  assert.equal(run({ loan: { ...worked, band: { ...worked.band, high: 250000 } } }).verdict.key, 'thin')
  assert.equal(net.LOAN_ESTIMATE_NOTE, 'The loan balance here is an estimate worked out from the original loan, not a balance on file.')
  assert.equal(sim.weakest, 'What is owed: the loan balance is an estimate worked out from the original loan, with an assumed rate and assumed missed payments.')
  const loanLine = sim.assumptions.find((a) => /^Loan balance/.test(a.text))
  assert.deepEqual([loanLine.kind, loanLine.text], ['estimate', 'Loan balance estimated at $172,000 to $214,000, most likely $190,000. Worked out from the original loan of $200,000 dated Dec 26, 2016 (Published sale notice). Not a payoff.'])
  for (const text of worked.assumptions) assert.ok(sim.assumptions.some((a) => a.kind === 'assumption' && a.text === text && a.replacedBy), text)
  assert.ok(!sim.assumptions.some((a) => /The payoff is assumed to run/.test(a.text)))
  // Liens still add to every figure.
  band(run({ loan: worked, liens: { amount: 10000, status: 'recorded', basis: 'x' } }).owed, 182000, 200000, 224000)
  // It outranks a passed sale date and a thin sample as the weakest input, but not a missing value.
  assert.match(run({ loan: worked, saleDate: '2026-12-01', firm: null }).weakest, /^What is owed: the loan balance is an estimate worked out/)
  assert.equal(run({ loan: worked, value: { low: null, best: null, high: null, confidence: 'none' } }).weakest, 'The value: none is on file.')
  // A stored balance keeps the old meaning: no band, the 0% to 10% payoff margin, the old weakest input.
  const stored = run()
  assert.deepEqual([stored.loanWorkedOut, stored.verdict.text, stored.weakest], [false, net.VERDICT.clear, 'What is owed: the loan balance is an estimate, not a payoff.'])
  assert.equal(run({ loan: loan(100000, 'recorded') }).loanWorkedOut, false)
  // A band beside a recorded or unknown status is not used.
  band(run({ loan: { ...worked, status: 'recorded' } }).owed, 190000, 190000, 190000)
  assert.equal(run({ loan: { ...worked, status: 'unknown' } }).owed, null)
})

test('a thin firm sample gives no auction figure and says why', () => {
  const sim = run({ firm: { ...FIRM, compared: 4, q1: 0.7, q3: 0.95 } })
  const a = path(sim, 'auction')
  assert.deepEqual([a.gross, a.net, a.instead], [null, null, 'Sample too thin'])
  assert.match(a.notes[0], /^Invented Auction Co has 4 comparable house sales, under the 5 needed for a range\.$/)
  assert.equal(sim.weakest, 'The auction price: there are too few firm house sales to give a range.')
  // The other two paths still stand.
  band(path(sim, 'cash').net, -15000, 22500, 45000)
  const none = path(run({ firm: null }), 'auction')
  assert.deepEqual([none.net, none.instead], [null, 'No firm sales to go on'])
  // Five to fourteen sales give a range, marked thin.
  const some = run({ firm: { ...FIRM, compared: 9 }, loan: loan(150000, 'recorded'), liens: { amount: 0, status: 'recorded', basis: 'Title search' } })
  assert.ok(path(some, 'auction').net)
  assert.equal(some.weakest, "The auction price: the firm's sample of house sales is thin.")
  assert.ok(some.assumptions.some((x) => /over 9 sales \(thin sample\)/.test(x.text)))
})

test('the county appraisal caveat and the deed price caveat are always with the ratio', () => {
  const sim = run()
  const ratio = sim.assumptions.find((a) => a.kind === 'sales')
  assert.match(ratio.text, /^Invented Auction Co house sales, all counties: recorded price at a median 90% of the county's appraisal, middle half 80% to 100%, over 20 sales\. /)
  assert.ok(ratio.text.endsWith(board.WEAKNESS))
  assert.equal(BID_BASIS.verdict, 'excludes')
  assert.ok(sim.assumptions.some((a) => /^Invented Auction Co's recorded prices appear to be the bid, with no buyer's premium in them \(20 of 20 recorded prices are a round bid as recorded, and \d+ come out round after removing a premium\), so the ratio is used as it stands\.$/.test(a.text)))
  assert.ok(!sim.assumptions.some((a) => /not all county figures/.test(a.text)))
  assert.ok(run({ value: value(300000, { bestIsEstimate: true }) }).assumptions.some((a) => /not all county figures/.test(a.text)))
  // Every assumption that is not a record says what would replace it.
  for (const a of sim.assumptions) if (a.kind !== 'recorded') assert.ok(a.replacedBy, a.text)
})

test('no value on file: no figures anywhere', () => {
  const sim = run({ value: { low: null, best: null, high: null, confidence: 'none', reason: 'No value on file' } })
  for (const p of sim.paths) assert.deepEqual([p.gross, p.net, p.instead], [null, null, 'No value on file'], p.key)
  assert.equal(sim.verdict.key, 'cannot_tell')
  assert.equal(sim.weakest, 'The value: none is on file.')
})

test('figures that disagree cannot settle the verdict', () => {
  const shaky = value(300000, { low: 200000, high: 420000, confidence: 'low', check: true, reason: 'Sources disagree by 73%: check before quoting' })
  const sim = run({ value: shaky, loan: loan(200000) })
  assert.equal(sim.verdict.key, 'cannot_tell')
  assert.equal(sim.weakest, 'The value: the figures on file disagree (Sources disagree by 73%: check before quoting).')
  // Wide figures never read as clear equity, however small the loan.
  assert.equal(run({ value: shaky, loan: loan(20000) }).verdict.key, 'thin')
})

test('a sale date already past is said, and nothing is inferred from it', () => {
  const sim = run({ saleDate: '2026-12-01' })
  assert.match(sim.timing[0], /^The sale date on file, Dec 1, 2026, has passed\. What happened is not recorded here\. These figures apply only if the sale has not been held\.$/)
  assert.equal(sim.weakest, 'The sale date: the date on file has passed and what happened is not recorded.')
  assert.doesNotMatch(words(sim), /cancel|was sold|was held\b/i)
  assert.ok(path(sim, 'auction').net)
  assert.match(run({ saleDate: '2027-01-05' }).timing[0], /^10 days to the sale date on file, Jan 5, 2027\. An auction needs time to advertise/)
  assert.match(run({ saleDate: '2026-12-26' }).timing[0], /^0 days to the sale date/)
  assert.deepEqual([...run({ saleDate: null }).timing], ['No sale date is shown for this lead.'])
})

test('local trustee sales: counted when there are enough, never a surplus figure', () => {
  const notes = (localSales) => path(run({ localSales }), 'trustee').notes.join(' ')
  assert.match(notes({ lender: 9, thirdParty: 3, unclear: 1 }), /Of 13 Davidson County trustee sales checked against a deed, 9 went to the lender or an association and 3 to another bidder, 1 unclear\. Whether any paid the owner a surplus is not recorded\./)
  assert.match(notes({ lender: 2, thirdParty: 1, unclear: 0 }), /No local data yet on how Davidson County trustee sales end \(3 checked against a deed so far\)\./)
  assert.match(notes(null), /How local trustee sales ended: not available right now\./)
  // Enough local sales still never make a surplus likely.
  band(path(run({ loan: loan(250000), localSales: { lender: 1, thirdParty: 30, unclear: 0 } }), 'trustee').net, 0, 0, 50000)
  // Two records proven by one deed are one sale.
  assert.deepEqual({ ...net.localSales([{ staging_id: 'a', outcome: 'sold_lender', evidence_ref: 'D1' }, { staging_id: 'b', outcome: 'sold_lender', evidence_ref: 'D1' },
    { staging_id: 'c', outcome: 'sold_third_party', evidence_ref: null }]) }, { lender: 1, thirdParty: 1, unclear: 0 })
  // No completed sale on record is not a sale to anyone, and neither is unknown.
  assert.deepEqual({ ...net.localSales([{ staging_id: 'a', outcome: 'no_sale_recorded', evidence_ref: null }, { staging_id: 'b', outcome: 'unknown', evidence_ref: null },
    { staging_id: 'c', outcome: 'sold_lender', evidence_ref: 'D1' }]) }, { lender: 1, thirdParty: 0, unclear: 0 })
})

test('wording: no em dash, nobody\'s charges, no promises, no firm called a partner', () => {
  const worked = net.debtsFor(lead({ raw_payload: { extracted: { original_principal: 200000 }, structured: { trust_date: '12/26/2016' } } }), {}, { today: '2026-12-26', value: 300000 }).loan
  assert.equal(worked.status, 'estimated')
  const all = [run(), run({ loan: worked }), run({ loan: loan(null, 'unknown') }), run({ loan: loan(400000) }), run({ firm: null }), run({ saleDate: '2026-12-01' }),
    run({ value: { low: null, best: null, high: null, confidence: 'none' } }), run({ localSales: { lender: 9, thirdParty: 3, unclear: 0 } })]
    .map(words).join(' ') + Object.values(net.VERDICT).join(' ') + net.INTERNAL_NOTE
  assert.doesNotMatch(all, /\u2014|\u2013/)
  assert.doesNotMatch(all, /\bfees?\b|commission|\bsplit\b|partner|FALCO fee|premium of|\d+% (buyer|premium)|guarantee|\b(owner|you) will\b|\bwill (get|receive|walk)|advice|you should/i)
  assert.match(net.INTERNAL_NOTE, /^Internal estimate/)
  for (const file of ['src/lib/net-to-seller.ts', 'src/lib/loan-estimate.ts', 'src/app/crm/(app)/leads/[id]/net-simulator.tsx']) {
    const strings = fs.readFileSync(file, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    assert.doesNotMatch(strings, /\u2014|\u2013/, file)
    assert.doesNotMatch(strings, /expected_fee|AUCTION_REALIZATION/, file)
  }
})

test('the card applies to foreclosure leads only', () => {
  for (const t of ['TRUSTEE_NOTICE', 'FORECLOSURE', 'Foreclosure', 'PRE_FORECLOSURE', 'LIS_PENDENS', 'SUBSTITUTION_OF_TRUSTEE', 'SOT', 'NOD']) assert.equal(net.appliesTo(t), true, t)
  for (const t of ['PROBATE', 'TAX_LIEN', 'CODE_VIOLATION', 'BANKRUPTCY', 'BK_DISMISSED', 'FSBO', '', null]) assert.equal(net.appliesTo(t), false, String(t))
})

// ─── Inputs read off a lead ────────────────────────────────────────────

const lead = (over = {}) => ({ id: 'x', bot_source: 'mackie_wolf_trustee', staged_at: null, property_address: '12 Invented Way', county: 'Davidson', property_value: 300000,
  property_value_source: 'davidson_assessor', mortgage_balance: null, distress_type: 'TRUSTEE_NOTICE', year_built: null, raw_payload: {}, ...over })

test('what is owed: a stored balance is an estimate, an original loan is not a balance', () => {
  const est = net.debtsFor(lead({ mortgage_balance: 150000 }), { mortgage_balance_amortized: { current_balance: 150000 } })
  assert.deepEqual([est.loan.amount, est.loan.status], [150000, 'estimated'])
  assert.match(est.loan.basis, /Amortized from the recorded original loan\. Not a payoff/)
  assert.deepEqual([est.liens.amount, est.liens.status, est.liens.basis], [null, 'unknown', 'None on file. That is not a title search'])
  const orig = net.debtsFor(lead(), { rod_lookup: { original_principal: 210000 } })
  assert.deepEqual([orig.loan.amount, orig.loan.status], [null, 'unknown'])
  assert.match(orig.loan.basis, /The original loan was \$210,000 \(Register of Deeds record\)\. That is what was borrowed, not what is owed/)
  // A failed metadata read still reads the stored column.
  assert.equal(net.debtsFor(lead({ mortgage_balance: 90000 }), null).loan.status, 'estimated')
  assert.equal(net.debtsFor(lead(), null).loan.status, 'unknown')
})

test('what is owed: with no balance on file the loan is worked out from the original deed of trust, or refused', () => {
  const AT = { today: '2026-12-26', value: 300000 }
  const notice = { extracted: { original_principal: 200000 }, structured: { trust_date: '12/26/2016' } }
  const worked = net.debtsFor(lead({ raw_payload: notice }), {}, AT).loan
  const direct = estimate.loanEstimateFor(notice, {}, AT)
  assert.equal(worked.status, 'estimated')
  assert.deepEqual([worked.amount, worked.band.low, worked.band.likely, worked.band.high], [direct.likely, direct.low, direct.likely, direct.high])
  assert.equal(worked.basis, 'Worked out from the original loan of $200,000 dated Dec 26, 2016 (Published sale notice). Not a payoff')
  assert.equal(worked.assumptions.length, 5)
  // A balance on file always wins: the stored column, and the reviewed card's own estimate.
  const stored = net.debtsFor(lead({ raw_payload: notice, mortgage_balance: 150000 }), {}, AT).loan
  assert.deepEqual([stored.amount, stored.status, stored.band, stored.assumptions], [150000, 'estimated', undefined, undefined])
  assert.deepEqual({ ...stored }, { ...net.debtsFor(lead({ raw_payload: notice, mortgage_balance: 150000 }), {}).loan })
  const carded = net.debtsFor(lead({ raw_payload: { ...notice, pilot_review: { version: 'pilot-review-1', lane: 'pre_foreclosure', route: 'first_trace_review',
    economics: { known_debt: [{ kind: 'mortgage_estimate', amount: 140000, source: { label: 'Invented source' } }] } } } }), {}, AT).loan
  assert.deepEqual([carded.amount, carded.band], [140000, undefined])
  // Without today's date nothing is worked out, as before.
  assert.equal(net.debtsFor(lead({ raw_payload: notice }), {}).loan.status, 'unknown')
  // A refusal leaves the debt unknown and says why.
  const undated = net.debtsFor(lead({ raw_payload: { extracted: { original_principal: 200000 } } }), {}, AT).loan
  assert.deepEqual([undated.amount, undated.status, undated.band], [null, 'unknown', undefined])
  assert.equal(undated.basis, 'No loan balance on file. No estimate was made: the date of the loan is not on file')
  const tooBig = net.debtsFor(lead({ raw_payload: notice }), {}, { today: '2026-12-26', value: 100000 }).loan
  assert.match(tooBig.basis, /No estimate was made: the original amount on file, \$200,000, is more than 150% of the value/)
  // Nothing to work from: the old words exactly.
  assert.equal(net.debtsFor(lead(), {}, AT).loan.basis, 'No loan balance on file')
  const sim = run({ loan: undated })
  assert.deepEqual([sim.owed, sim.verdict.key, sim.loanWorkedOut, sim.weakest], [null, 'cannot_tell', false, 'What is owed: no loan balance is on file.'])
  assert.ok(sim.assumptions.some((a) => a.text === 'What is owed on the loan: not on file. No loan balance on file. No estimate was made: the date of the loan is not on file.'))
})

test('firm ratio: the top-ranked firm, in the county only when that sample is solid', () => {
  const sales = (n, county, ratio) => Array.from({ length: n }, (_, i) => ({ auction_date: '2026-01-01', county, type: 'residential', deed_price: 100000 * (ratio + (i % 3 - 1) * 0.1), appraised_value: 100000 }))
  const firms = [
    { slug: 'big', name: 'Big Invented Auctions', trackRecord: { sales: [...sales(15, 'Rutherford', 0.9), ...sales(6, 'Davidson', 0.8), { county: 'Davidson', type: 'land', deed_price: 900000, appraised_value: 100000 }] } },
    { slug: 'small', name: 'Small Invented Auctions', trackRecord: { sales: sales(3, 'Davidson', 1.4) } },
  ]
  const solid = net.firmRatio(firms, 'rutherford county')
  assert.deepEqual([solid.name, solid.scope, solid.compared], ['Big Invented Auctions', 'Rutherford County', 15])
  near(solid.median, 0.9)
  // Six Davidson sales are not a solid sample, so every county is used. Land is left out.
  const wide = net.firmRatio(firms, 'Davidson')
  assert.deepEqual([wide.name, wide.scope, wide.compared], ['Big Invented Auctions', 'all counties', 21])
  assert.deepEqual([net.firmRatio(firms, null).scope, net.firmRatio([], 'Davidson')], ['all counties', null])
  // Nobody ranked: the firm with the most sales is named so the card can say the sample is thin.
  const thin = net.firmRatio([firms[1]], 'Davidson')
  assert.deepEqual([thin.name, thin.compared, thin.q1], ['Small Invented Auctions', 3, null])
  assert.equal(path(run({ firm: thin }), 'auction').instead, 'Sample too thin')
})

// ─── Rendering ─────────────────────────────────────────────────────────

const ID = '00000000-0000-4000-8000-000000000001'
function fakeDb(tables, { fail = [] } = {}) {
  const calls = []
  return { calls, from(name) {
    const call = { table: name }
    calls.push(call)
    let rows = tables[name] ?? []
    const q = { select(c) { call.select = c; return q }, eq(k, v) { call.eq = [k, v]; rows = rows.filter((r) => r[k] === v); return q },
      ilike(k, v) { call.ilike = [k, v]; rows = rows.filter((r) => new RegExp('^' + v.replace('%', '.*') + '$', 'i').test(r[k] ?? '')); return q },
      in(k, v) { call.in = [k, v]; rows = rows.filter((r) => v.includes(r[k])); return q }, limit(n) { call.limit = n; rows = rows.slice(0, n); return q },
      maybeSingle() { return Promise.resolve(fail.includes(name) ? { data: null, error: { message: 'down' } } : { data: rows[0] ?? null, error: null }) },
      then(done) { return Promise.resolve(fail.includes(name) ? { data: null, error: { message: 'down' } } : { data: rows, error: null }).then(done) } }
    return q
  } }
}
const firmSales = Array.from({ length: 20 }, (_, i) => ({ auction_date: '2026-02-01', county: 'Rutherford', type: 'residential', deed_price: 80000 + (i % 5) * 5000, appraised_value: 100000 }))
function card(db, others = async () => []) {
  return load('src/app/crm/(app)/leads/[id]/net-simulator.tsx', { ...lib, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/crm-data': { otherRecords: others }, '@/lib/lead-contact': {},
    '@/lib/auction-firms': { AUCTION_FIRMS: [{ slug: 'inv', name: 'Invented Auction Co', trackRecord: { sales: firmSales } }] } })
}
const results = (n, outcome) => Array.from({ length: n }, (_, i) => ({ staging_id: `${outcome}${i}`, county: 'Davidson', outcome, evidence_ref: null }))
const render = async (db, leadOver = {}, sale = '2099-03-01', others) => {
  const out = await card(db, others).NetSimulatorBody({ data: { lead: lead({ id: ID, ...leadOver }), opp: null }, sale })
  return out ? renderToStaticMarkup(out) : null
}

test('the card shows three paths with ranges, the verdict, the weakest input and what it rests on', async () => {
  const db = fakeDb({ homeowner_requests_staging: [{ id: ID, phone_metadata: {} }],
    foreclosure_results: [...results(8, 'sold_lender'), ...results(3, 'sold_third_party'), ...results(4, 'unknown'), ...results(5, 'no_sale_recorded'), { staging_id: 'z', county: 'Shelby', outcome: 'sold_lender', evidence_ref: null }] })
  const html = await render(db, { mortgage_balance: 150000 })
  assert.match(html, /<h2>Net to the owner, three paths<\/h2>.*<span class="pill green">Clear equity<\/span>/)
  assert.match(html, /Internal estimate for FALCO&#x27;s own use\. Ranges, not a quote/)
  const [trustee, cash, auction] = [html.indexOf('>Trustee sale<'), html.indexOf('>Cash investor offer<'), html.indexOf('>Auction before the sale<')]
  assert.ok(trustee > 0 && cash > trustee && auction > cash)
  assert.match(html.slice(trustee, cash), /Would likely leave the owner<\/div><div[^>]*>Not known<\/div><div[^>]*>Range \$0 to \$150,000</)
  assert.match(html.slice(trustee, cash), /Of 11 Davidson County trustee sales checked against a deed, 8 went to the lender or an association and 3 to another bidder\./)
  // Cash: 60% of $300,000 less a $157,500 payoff, to the nearest thousand.
  assert.match(html.slice(cash, auction), />\$23,000<\/div><div[^>]*>Range short by \$15,000 to \$45,000</)
  // Auction: median 90% of $300,000, less 2%, less the payoff.
  assert.match(html.slice(auction), />\$107,000<\/div><div[^>]*>Range \$[\d,]+ to \$[\d,]+</)
  assert.match(html, /<strong>Owed:<\/strong> \$150,000 to \$165,000\. <strong>Weakest input:<\/strong> What is owed: the loan balance is an estimate, not a payoff\./)
  assert.match(html, /<strong>Sales data:<\/strong> Invented Auction Co house sales, all counties: recorded price at a median 90% of the county&#x27;s appraisal/)
  assert.match(html, /does not say what a seller will net/)
  assert.match(html, /title="Better with: A payoff letter from the lender"/)
  assert.doesNotMatch(html, /\u2014|\u2013|\bfees?\b|commission|partner/i)
  // Reads: this lead's own metadata by primary key, and one capped county read of decided sales.
  assert.deepEqual(db.calls.map((c) => c.table), ['homeowner_requests_staging', 'foreclosure_results'])
  assert.deepEqual([db.calls[0].select, db.calls[0].eq], ['phone_metadata', ['id', ID]])
  const local = db.calls[1]
  assert.deepEqual([local.select, local.ilike, local.limit], ['staging_id,outcome,evidence_ref', ['county', 'Davidson%'], 500])
  assert.deepEqual([...local.in[1]], ['sold_lender', 'sold_third_party', 'sold_buyer_unclear'])
})

test('unknown debt on the card: gross figures only', async () => {
  const html = await render(fakeDb({ homeowner_requests_staging: [{ id: ID, phone_metadata: {} }] }))
  assert.equal(html.match(/Depends on what is owed/g).length, 3)
  assert.doesNotMatch(html, /Would likely leave the owner/)
  assert.equal(html.match(/Price before what is owed/g).length, 2)
  assert.match(html, /<span class="pill ">Cannot tell<\/span>/)
  assert.match(html, /<strong>Owed:<\/strong> not on file\./)
  assert.match(html, /No local data yet on how Davidson County trustee sales end \(0 checked against a deed so far\)/)
})

test('an estimated loan on the card: labelled an estimate, with its assumptions', async () => {
  const notice = { extracted: { original_principal: 200000 }, structured: { trust_date: '12/26/2016' } }
  const html = await render(fakeDb({ homeowner_requests_staging: [{ id: ID, phone_metadata: {} }] }), { raw_payload: notice })
  assert.match(html, /<span class="pill">Loan balance estimated<\/span><span class="pill [a-z]*">(Clear|Thin) equity<\/span>/)
  assert.match(html, /The loan balance here is an estimate worked out from the original loan, not a balance on file\./)
  assert.match(html, /<strong>Owed:<\/strong> \$[\d,]+ to \$[\d,]+ \(an estimate from the original loan, not a balance on file\)\. <strong>Weakest input:<\/strong> What is owed: the loan balance is an estimate worked out from the original loan, with an assumed rate and assumed missed payments\./)
  assert.match(html, /<strong>Estimate:<\/strong> Loan balance estimated at \$[\d,]+ to \$[\d,]+, most likely \$[\d,]+\. Worked out from the original loan of \$200,000 dated Dec 26, 2016 \(Published sale notice\)\. Not a payoff\./)
  assert.match(html, /<strong>Assumption:<\/strong> Interest rate not on file\. Assumed 2\.65% to 5\.15%, 3\.65% in the middle/)
  assert.match(html, /<strong>Assumption:<\/strong> Missed payments are not on file\. Assumed 4 to 24 months unpaid/)
  assert.equal(html.match(/Would likely leave the owner/g).length, 3)
  assert.doesNotMatch(html, /\u2014|\u2013|\bfees?\b|commission|partner/i)
  // A balance on file: no estimate label anywhere.
  const stored = await render(fakeDb({ homeowner_requests_staging: [{ id: ID, phone_metadata: {} }] }), { raw_payload: notice, mortgage_balance: 150000 })
  assert.doesNotMatch(stored, /Loan balance estimated|worked out from the original loan|an estimate from the original loan/)
  assert.match(stored, /<strong>Owed:<\/strong> \$150,000 to \$165,000\. <strong>Weakest input:<\/strong>/)
  // A refusal: still "cannot tell", with the reason under what it rests on.
  const refused = await render(fakeDb({ homeowner_requests_staging: [{ id: ID, phone_metadata: {} }] }), { raw_payload: { extracted: { original_principal: 200000 } } })
  assert.match(refused, /<span class="pill ">Cannot tell<\/span>/)
  assert.doesNotMatch(refused, /Loan balance estimated/)
  assert.match(refused, /No estimate was made: the date of the loan is not on file\./)
})

test('an underwater lead reads short, and a held or missing sale date says so', async () => {
  const html = await render(fakeDb({ homeowner_requests_staging: [{ id: ID, phone_metadata: {} }] }), { mortgage_balance: 400000 }, null)
  assert.match(html, /<span class="pill red">Likely underwater<\/span>/)
  assert.match(html, />Short by \$[\d,]+<\/div>/)
  assert.match(html, /No sale date is shown for this lead\./)
})

test('failed reads are said on the card and never throw', async () => {
  const down = await render(fakeDb({}, { fail: ['homeowner_requests_staging', 'foreclosure_results'] }), { mortgage_balance: 150000 }, '2099-03-01', async () => { throw new Error('ranked list down') })
  assert.match(down, /How local trustee sales ended: not available right now\./)
  assert.match(down, /Some value sources could not be read/)
  assert.match(down, />Trustee sale<.*>Auction before the sale</)
  const off = await render(null, { mortgage_balance: 150000 })
  assert.match(off, /not available right now/)
})

test('no card on a lead that is not a foreclosure', async () => {
  const db = fakeDb({})
  assert.equal(await render(db, { distress_type: 'PROBATE' }), null)
  assert.equal(db.calls.length, 0)
})

test('the lead page adds the card with one import and one line', () => {
  const page = fs.readFileSync('src/app/crm/(app)/leads/[id]/page.tsx', 'utf8')
  assert.equal(page.match(/NetSimulator/g).length, 2)
  assert.match(page, /import \{ NetSimulator \} from "\.\/net-simulator"/)
  assert.match(page, /<NetSimulator data=\{data\} sale=\{sale\} \/>/)
})
