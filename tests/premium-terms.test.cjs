// node --test tests/premium-terms.test.cjs
// Reading an auction's stated buyer's premium terms, keeping them with a sale,
// and letting them stand in for the estimate made from prices once a firm has
// enough of them. Every firm, price and line of terms text here is invented.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(path, imports = {}) {
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', output)(mod.exports, (k) => imports[k] ?? require(k), mod)
  return mod.exports
}
const lib = { 'server-only': {} }
const terms = lib['@/lib/auction-firms/premium-terms'] = load('src/lib/auction-firms/premium-terms.ts')
const pb = lib['@/lib/auction-firms/premium-basis'] = load('src/lib/auction-firms/premium-basis.ts')
const sb = lib['@/lib/auction-firms/scoreboard'] = load('src/lib/auction-firms/scoreboard.ts')
lib['@/lib/pilot-review'] = load('src/lib/pilot-review.ts')
lib['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', lib)
lib['@/lib/loan-estimate'] = load('src/lib/loan-estimate.ts')
const net = load('src/lib/net-to-seller.ts', lib)

const read = (text) => { const t = terms.parsePremiumTerms(text); return [t.premiumPct, t.structure, t.basis] }
const NOTHING = [null, 'not_stated', 'unknown']

// ---- The parser --------------------------------------------------------------

test('a flat premium the terms put inside the contract price: percent and "contract"', () => {
  for (const text of [
    "A 10% buyer's premium will be added to the high bid to determine the contract price.",
    'A ten percent (10%) buyer\u2019s premium will be added to the final bid to arrive at the total purchase price.',
    'Ten percent buyers premium added to the winning bid to establish the contract sales price',
    "TERMS: 15% down day of sale, balance in 30 days. A 10% Buyer's Premium will be added to the highest bid amount to determine the final sales price.",
    "The high bid plus the 10% buyer's premium equals the total contract price.",
    "The 10% buyer's premium is included in the sold price.",
    "Sold price includes the 10% buyer's premium.",
  ]) assert.deepEqual(read(text), [10, 'flat', 'contract'], text)
  assert.deepEqual(read("An 8.5 percent buyers' premium shall be added to the last bid to make up the purchase price."), [8.5, 'flat', 'contract'])
})

test('a percent with nothing said about how it is applied: the percent, basis unknown', () => {
  for (const text of [
    "a ten percent (10%) buyer's premium",
    "10% Buyer's Premium",
    "Buyer's Premium: 10%",
    "There will be a buyer's premium of ten percent.",
    "10% (ten percent) buyer premium applies to all purchases",
    // Added to the bid, but the text never says that makes the contract or sale price.
    "A 10% buyer's premium will be added to the final bid.",
    // Added to the purchase price: then the purchase price is not the total. Not clear either way.
    "A 10% buyer's premium will be added to the purchase price.",
  ]) assert.deepEqual(read(text), [10, 'flat', 'unknown'], text)
})

test('no buyer\'s premium: zero, and the price is the bid', () => {
  for (const text of ["No buyer's premium.", "There is no buyer\u2019s premium at this auction", "Sold without a buyer's premium", "0% buyer's premium", "Buyer's premium: none", "Buyers Premium - 0%", "A buyer's premium does not apply"]) {
    assert.deepEqual(read(text), [0, 'none', 'bid'], text)
  }
  // "No ... refunds" is not "no premium", and 10% is not 0%.
  assert.deepEqual(read("No buyer's premium refunds. 10% buyer's premium."), [10, 'flat', 'unknown'])
  assert.deepEqual(read("10% buyer's premium"), [10, 'flat', 'unknown'])
})

test('what a published price is, said on its own', () => {
  assert.deepEqual(read("Sold price includes buyer's premium."), [null, 'not_stated', 'contract'])
  assert.deepEqual(read("Sale prices shown are inclusive of the buyer's premium"), [null, 'not_stated', 'contract'])
  assert.deepEqual(read("Sold prices shown do not include the 10% buyer's premium."), [10, 'flat', 'bid'])
  assert.deepEqual(read("Sale price excluding buyer's premium"), [null, 'not_stated', 'bid'])
  assert.deepEqual(read("Prices shown are the high bid, and a buyer's premium of 10% is charged on top."), [10, 'flat', 'bid'])
})

test('tiered, capped, conditional or conflicting premiums: no single percent, and no basis unless the text is clear', () => {
  for (const text of [
    "10% buyer's premium on the first $100,000 and 5% thereafter.",
    "10% buyer's premium, minimum $2,500.",
    "A 10% buyer's premium applies, capped at $25,000",
    "10% buyer's premium or $1,500, whichever is greater.",
    "10% buyer's premium (13% for credit card).",
    "10% buyer's premium for onsite bidders. 13% buyer's premium for online bidders.",
    "Buyer's premium of 10% on real estate and 15% on personal property.",
    "A 10% buyer's premium applies with a 3% discount for cash.",
    "No buyer's premium on vehicles. 10% buyer's premium on real estate.",
    "No buyer's premium if paid in cash",
    "A $2,500 buyer's premium applies",
    "A sliding scale buyer's premium applies.",
    // The words and the figure disagree.
    "A ten percent (12%) buyer's premium applies.",
    // Not a premium anyone charges.
    "A 60% buyer's premium",
  ]) assert.deepEqual(read(text), [null, 'varies', 'unknown'], text)
  // Tiered, but the text is clear the premium is inside the contract price: basis is kept, the percent is not.
  assert.deepEqual(read("10% buyer's premium on the first $100,000 and 5% thereafter, added to the high bid to determine the contract price."), [null, 'varies', 'contract'])
})

test('anything short of an outright statement is unknown, never a guess', () => {
  for (const text of [
    '', '   ', null, undefined, 42, {},
    'Three bedroom house on two acres, selling at absolute auction.',
    "A buyer's premium applies.",
    "See terms for the buyer's premium.",
    // The percent belongs to the deposit.
    "A 15% deposit and a buyer's premium apply.",
    "15% down payment day of sale plus buyer's premium",
    "The premium is 10%.",
    "The seller pays a 6% commission.",
    // Says the premium is NOT part of the contract price, and gives no percent.
    "The buyer's premium will not be added to the high bid to determine the contract price.",
  ]) assert.deepEqual(read(text), NOTHING, String(text))
  // A percent elsewhere in the sentence does not become the premium.
  assert.deepEqual(read("15% deposit due day of sale; 10% buyer's premium"), [10, 'flat', 'unknown'])
  assert.deepEqual(read("Buyer's Premium: 10%\nDeposit: 15% day of sale\nTaxes prorated"), [10, 'flat', 'unknown'])
  assert.deepEqual(read("The house sold for 110% of its appraisal with a 10% buyer's premium."), [10, 'flat', 'unknown'])
  // Says both things: unknown.
  assert.deepEqual(read("Sold price includes the 10% buyer's premium. Sold prices shown do not include the buyer's premium.")[2], 'unknown')
  // "Not" beside the added-to-bid wording blocks "contract".
  assert.deepEqual(read("A 10% buyer's premium is not added to the high bid to determine the contract price."), [10, 'flat', 'unknown'])
})

test('the phrase is only the matched terms: short, and nothing else from the page', () => {
  const page = "Estate of Invented Person, 12 Sample Hollow Rd. Call Pat Example at 555-0100 or pat@example.org. A ten percent (10%) buyer's premium will be added to the high bid to determine the contract price, and the Example family thanks you. Closing within 30 days."
  const t = terms.parsePremiumTerms(page)
  assert.deepEqual([t.premiumPct, t.basis], [10, 'contract'])
  assert.equal(t.phrase, "ten percent (10%) buyer's premium will be added to the high bid to determine the contract price")
  assert.doesNotMatch(t.phrase, /Invented|Sample|Pat|555|@|family/)
  assert.equal(terms.parsePremiumTerms("There is no buyer's premium.").phrase, "no buyer's premium")
  assert.equal(terms.parsePremiumTerms("Buyer's Premium: 10%\nDeposit: 15%").phrase, "Buyer's Premium: 10%")
  // Two sentences that each say something are joined, and the whole is capped.
  const two = terms.parsePremiumTerms("10% buyer's premium. Sold price includes buyer's premium.")
  assert.deepEqual([two.premiumPct, two.basis, two.phrase], [10, 'contract', "10% buyer's premium ... Sold price includes buyer's premium"])
  const long = terms.parsePremiumTerms(Array.from({ length: 12 }, (_, i) => `A ${i + 3}% buyer's premium will be added to the high bid to determine the contract price.`).join(' '))
  assert.ok(long.phrase.length <= terms.PHRASE_MAX)
  assert.equal(terms.PHRASE_MAX, 160)
  // A phrase that somehow holds a phone number or an email address is dropped; the facts stay.
  const odd = terms.parsePremiumTerms("Sold price includes the 555 0100 buyer's premium")
  assert.deepEqual([odd.basis, odd.phrase], ['contract', null])
  // A huge page is read without trouble, and typographic quotes are understood.
  assert.deepEqual(read('x '.repeat(50000) + "10% buyer's premium"), NOTHING, 'only the first 20,000 characters are read')
  assert.deepEqual(read('\u201CA 10% buyer\u2019s premium\u201D\u00A0applies'), [10, 'flat', 'unknown'])
})

test('what is kept with a sale: four fields, or nothing at all', () => {
  assert.deepEqual(terms.statedSaleTerms("A 10% buyer's premium will be added to the high bid to determine the contract price.", '2026-12-28'),
    { stated_premium_pct: 10, stated_price_basis: 'contract', stated_terms_phrase: "10% buyer's premium will be added to the high bid to determine the contract price", stated_terms_read_on: '2026-12-28' })
  assert.deepEqual(terms.statedSaleTerms("No buyer's premium", '2026-12-28'), { stated_premium_pct: 0, stated_price_basis: 'bid', stated_terms_phrase: "No buyer's premium", stated_terms_read_on: '2026-12-28' })
  // Tiered: recorded as stated (the phrase), with no percent.
  const tiered = terms.statedSaleTerms("10% buyer's premium on the first $100,000 and 5% thereafter.", '2026-12-28')
  assert.deepEqual([tiered.stated_premium_pct, tiered.stated_price_basis], [null, 'unknown'])
  assert.match(tiered.stated_terms_phrase, /^10% buyer's premium/)
  assert.equal(terms.statedSaleTerms('Selling absolute, rain or shine.', '2026-12-28'), null)
  assert.equal(terms.statedSaleTerms("A buyer's premium applies.", '2026-12-28'), null)
  // The line under a sale on the firm page.
  assert.equal(terms.statedTermsLabel({}), '')
  assert.equal(terms.statedTermsLabel({ stated_premium_pct: 10, stated_price_basis: 'contract', stated_terms_read_on: '2026-12-28' }), "Terms: 10% buyer's premium, in the sale price")
  assert.equal(terms.statedTermsLabel({ stated_premium_pct: 10, stated_price_basis: 'unknown', stated_terms_read_on: '2026-12-28' }), "Terms: 10% buyer's premium")
  assert.equal(terms.statedTermsLabel({ stated_premium_pct: 10, stated_price_basis: 'bid', stated_terms_read_on: '2026-12-28' }), "Terms: 10% buyer's premium, not in the price shown")
  assert.equal(terms.statedTermsLabel({ stated_premium_pct: 0, stated_price_basis: 'bid', stated_terms_read_on: '2026-12-28' }), "Terms: no buyer's premium")
  assert.equal(terms.statedTermsLabel({ stated_premium_pct: null, stated_price_basis: 'unknown', stated_terms_read_on: '2026-12-28' }), "Terms: buyer's premium stated, not as one flat percent")
})

// ---- Stated terms in the verdict ---------------------------------------------

function stream(seed) { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296 } }
const bids = (n, seed, step = 1000) => { const r = stream(seed); return Array.from({ length: n }, () => Math.round((60000 + r() * 540000) / step) * step) }
// Prices with no pattern at all, so the prices alone cannot tell.
const plain = (n, seed) => { const r = stream(seed); return Array.from({ length: n }, () => 60137 + Math.floor(r() * 540000)) }
const IN = { stated_premium_pct: 10, stated_price_basis: 'contract' }
const NONE = { stated_premium_pct: 0, stated_price_basis: 'bid' }
// The first `k` sales carry `terms`; the rest carry none.
const sales = (prices, k, t) => prices.map((deed_price, i) => ({ deed_price, ...(i < k ? t : {}) }))
const verdict = (b) => [b.verdict, b.premium, b.evidence, b.reason]

test('with no stated terms the verdict is the one the prices give, field for field', () => {
  for (const prices of [bids(40, 3).map((v) => Math.round(v * 1.1)), bids(40, 11), bids(6, 11), plain(30, 5), []]) {
    const b = pb.detectPremiumBasis(prices.map((deed_price) => ({ deed_price })))
    assert.deepEqual([b.stated, b.statedAgree, b.statedClash], [0, 0, false])
    assert.notEqual(b.evidence, 'stated')
    // Fields that say nothing leave it exactly as it was.
    const blank = pb.detectPremiumBasis(prices.map((deed_price) => ({ deed_price, stated_premium_pct: null, stated_price_basis: null })))
    assert.deepEqual(blank, b)
  }
  assert.match(pb.basisSource(pb.detectPremiumBasis(bids(40, 11).map((deed_price) => ({ deed_price })))), /^Estimated from prices\. No sale has its auction terms on file\.$/)
  assert.match(pb.basisSource(pb.detectPremiumBasis(bids(6, 11).map((deed_price) => ({ deed_price })))), /^Not settled by the prices\. No sale has its auction terms on file\.$/)
})

test('the threshold: at least 8 stated sales, at least half the recorded prices, 9 in 10 agreeing', () => {
  assert.deepEqual([pb.MIN_STATED_SALES, pb.STATED_SHARE, pb.STATED_AGREE], [8, 0.5, 0.9])
  // 12 sales the prices cannot settle (too few). 7 stated: not yet. 8 stated: used.
  const twelve = plain(12, 9)
  const seven = pb.detectPremiumBasis(sales(twelve, 7, IN))
  assert.deepEqual(verdict(seven), ['cannot_tell', null, 'none', 'too few sales'])
  assert.equal(pb.basisSource(seven), 'Not settled by the prices. Auction terms are stated on 7 of 12 sales; 8 are needed before they are used.')
  const eight = pb.detectPremiumBasis(sales(twelve, 8, IN))
  assert.deepEqual(verdict(eight), ['includes', 0.1, 'stated', null])
  assert.equal(pb.basisSource(eight), 'Stated on 8 of 12 sales.')
  assert.equal(pb.basisLine(eight), "Recorded prices are taken to include a 10% buyer's premium: the auction terms stated on 8 of 12 sales say a 10% buyer's premium is part of the sale price.")
  assert.equal(pb.basisCounts(eight, false), "the auction terms stated on 8 of 12 sales say the buyer's premium is part of the sale price")
  // 30 sales: 8 is no longer half. 14 is not, 15 is.
  const thirty = plain(30, 21)
  assert.equal(pb.detectPremiumBasis(sales(thirty, 14, IN)).evidence, 'none')
  assert.equal(pb.basisSource(pb.detectPremiumBasis(sales(thirty, 14, IN))), 'Not settled by the prices. Auction terms are stated on 14 of 30 sales; 15 are needed before they are used.')
  assert.deepEqual(verdict(pb.detectPremiumBasis(sales(thirty, 15, IN))), ['includes', 0.1, 'stated', null])
  // No premium stated: the price is the bid.
  const bid = pb.detectPremiumBasis(sales(twelve, 9, NONE))
  assert.deepEqual(verdict(bid), ['excludes', null, 'stated', null])
  assert.equal(pb.basisLine(bid), "Recorded prices are taken to be the bid, with no buyer's premium in them: the auction terms stated on 9 of 12 sales say there is no buyer's premium.")
  // A premium that is not on the list the price test tries is still read as stated.
  assert.deepEqual(verdict(pb.detectPremiumBasis(sales(twelve, 10, { stated_premium_pct: 7, stated_price_basis: 'contract' }))), ['includes', 0.07, 'stated', null])
  // Mixed terms: 8 of 10 the same is under 9 in 10, so they are not used.
  const mixed = pb.detectPremiumBasis(twelve.map((deed_price, i) => ({ deed_price, ...(i < 8 ? IN : i < 10 ? NONE : {}) })))
  assert.equal(mixed.evidence, 'none')
  assert.equal(pb.basisSource(mixed), 'Not settled by the prices. Auction terms are stated on 10 of 12 sales, but only 8 say the same thing, so they are not used.')
  // 9 of 10 is enough.
  assert.equal(pb.detectPremiumBasis(twelve.map((deed_price, i) => ({ deed_price, ...(i < 9 ? IN : i < 10 ? NONE : {}) }))).evidence, 'stated')
})

test('terms that do not settle the question are not counted as stated', () => {
  const twelve = plain(12, 9)
  for (const t of [
    { stated_premium_pct: 10, stated_price_basis: 'unknown' }, // a bare percent
    { stated_premium_pct: 10, stated_price_basis: 'bid' },     // the published figure leaves it out; the deed may not
    { stated_premium_pct: null, stated_price_basis: 'contract' }, // tiered, or no percent given
    { stated_premium_pct: 0, stated_price_basis: 'contract' },    // contradicts itself
    { stated_premium_pct: -5, stated_price_basis: 'contract' }, { stated_premium_pct: '10', stated_price_basis: 'contract' }, { stated_premium_pct: NaN, stated_price_basis: 'contract' },
  ]) {
    const b = pb.detectPremiumBasis(sales(twelve, 12, t))
    assert.deepEqual([b.stated, b.evidence], [0, 'none'], JSON.stringify(t))
  }
  // A stated sale with no recorded price is not a sale the verdict covers.
  const noPrice = pb.detectPremiumBasis([...sales(twelve, 7, IN), { deed_price: null, ...IN }, { deed_price: 0, ...IN }])
  assert.deepEqual([noPrice.n, noPrice.stated, noPrice.evidence], [12, 7, 'none'])
})

test('stated terms and the prices: agreement is used, a confident disagreement is "cannot tell"', () => {
  const withPremium = bids(40, 3).map((v) => Math.round(v * 1.1)), asBid = bids(40, 11)
  // The prices say 10% and so do the terms.
  const agree = pb.detectPremiumBasis(sales(withPremium, 20, IN))
  assert.deepEqual(verdict(agree), ['includes', 0.1, 'stated', null])
  assert.deepEqual(verdict(pb.detectPremiumBasis(sales(asBid, 20, NONE))), ['excludes', null, 'stated', null])
  // The terms say the premium is in the contract price; the recorded prices are plainly round bids.
  const clash = pb.detectPremiumBasis(sales(asBid, 20, IN))
  assert.deepEqual(verdict(clash), ['cannot_tell', null, 'none', 'the checks disagree'])
  assert.equal(clash.statedClash, true)
  assert.equal(pb.basisSource(clash), 'Stated on 20 of 40 sales, and the prices disagree, so neither is used.')
  assert.equal(pb.basisLine(clash), "Cannot tell whether the recorded prices include a buyer's premium: the auction terms stated on 20 of 40 sales say a 10% buyer's premium is part of the sale price, but the recorded prices themselves point the other way.")
  assert.equal(pb.basisCounts(clash, false), "the auction terms stated on 20 of 40 sales say the buyer's premium is part of the sale price, but the recorded prices themselves point the other way")
  // Same verdict, different percent: also a disagreement.
  assert.equal(pb.detectPremiumBasis(sales(withPremium, 20, { stated_premium_pct: 5, stated_price_basis: 'contract' })).reason, 'the checks disagree')
  assert.equal(pb.detectPremiumBasis(sales(withPremium, 20, NONE)).reason, 'the checks disagree')
  // Too few stated sales never touch a verdict the prices gave.
  const few = pb.detectPremiumBasis(sales(asBid, 19, IN)), none = pb.detectPremiumBasis(sales(asBid, 0, IN))
  assert.deepEqual({ ...few, stated: 0, statedAgree: 0, statedPct: 0 }, none)
  assert.equal(pb.basisSource(few), 'Estimated from prices. Auction terms are stated on 19 of 40 sales; 20 are needed before they are used.')
})

// ---- The simulator and the board --------------------------------------------

const value = { low: 300000, best: 300000, high: 300000, confidence: 'medium', check: false, reason: 'One source only: County value on file', bestIsEstimate: false }
const PAID = { amount: 100000, status: 'recorded', basis: 'Payoff letter' }
const NO_LIENS = { amount: 0, status: 'recorded', basis: 'Title search' }
const FIRM = { name: 'Invented Auction Co', scope: 'all counties', compared: 20, median: 0.9, q1: 0.8, q3: 1 }
const run = (basis) => net.simulate({ value, loan: PAID, liens: NO_LIENS, saleDate: '2027-03-01', today: '2026-12-26', county: 'davidson', firm: { ...FIRM, basis } })
const auction = (sim) => sim.paths.find((p) => p.key === 'auction')
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`)

test('simulator: a stated verdict moves the figures exactly as the same verdict from prices does', () => {
  const twelve = plain(12, 9)
  const stated = pb.detectPremiumBasis(sales(twelve, 9, IN)), priced = pb.detectPremiumBasis(bids(40, 3).map((v) => ({ deed_price: Math.round(v * 1.1) })))
  assert.deepEqual([stated.evidence, priced.evidence], ['stated', 'fingerprint'])
  assert.deepEqual(auction(run(stated)).gross, auction(run(priced)).gross)
  near(auction(run(stated)).gross.likely, 300000 * 0.9 / 1.1)
  const statedBid = pb.detectPremiumBasis(sales(twelve, 9, NONE)), pricedBid = pb.detectPremiumBasis(bids(40, 11).map((deed_price) => ({ deed_price })))
  assert.deepEqual(auction(run(statedBid)).gross, auction(run(pricedBid)).gross)
  assert.deepEqual(auction(run(statedBid)).gross.likely, 300000 * 0.9)
  // A disagreement is handled as any other "cannot tell": likely and high as recorded, the low end cut.
  const clash = pb.detectPremiumBasis(sales(bids(40, 11), 20, IN))
  assert.deepEqual(auction(run(clash)).gross, auction(run(pb.detectPremiumBasis(bids(6, 11).map((deed_price) => ({ deed_price }))))).gross)
  // The card names the source and never prints the size of a premium, or a dash.
  const note = (sim) => sim.assumptions.find((a) => /recorded prices/.test(a.text)).text
  assert.match(note(run(stated)), /^Invented Auction Co's recorded prices appear to include the buyer's premium \(the auction terms stated on 9 of 12 sales say the buyer's premium is part of the sale price\)\./)
  assert.match(note(run(statedBid)), /\(the auction terms stated on 9 of 12 sales say there is no buyer's premium\), so the ratio is used as it stands\.$/)
  for (const b of [stated, statedBid, clash]) assert.doesNotMatch(JSON.stringify(run(b)), /\d+% (buyer|premium)|premium of|\u2014/)
})

test('the board: a firm settled by stated terms is ranked on the bid beside one settled by prices', () => {
  const houses = (n, ratio, premium = 0, t = {}) => Array.from({ length: n }, (_, i) => ({ auction_date: '2026-03-10', county: 'Davidson', type: 'residential', appraised_value: 200000,
    deed_price: Math.round((200000 * ratio + ((i % 5) - 2) * 1000) * (1 + premium)) + (t.odd ? 137 : 0), ...(t.terms ?? {}) }))
  const firm = (slug, list) => ({ slug, name: slug.toUpperCase(), trackRecord: { sales: list } })
  const board = (firms) => pb.likeWithLike((list, premiums) => sb.buildScoreboard(list, { type: sb.SCOREBOARD_TYPE }, premiums), firms)
  // A's prices carry no pattern (odd dollars), so only its stated terms say they hold 10%.
  const firms = [firm('a', houses(25, 0.84, 0.1, { odd: true, terms: IN })), firm('b', houses(25, 0.88))]
  const out = board(firms)
  assert.deepEqual([out.bases.a.evidence, out.bases.b.evidence], ['stated', 'fingerprint'])
  assert.deepEqual(out.adjusted, { a: 0.1 })
  assert.deepEqual(out.rows.map((r) => r.slug), ['b', 'a'])
  // Without the terms A cannot be told and the board says so, as before.
  const before = board([firm('a', houses(25, 0.84, 0.1, { odd: true })), firm('b', houses(25, 0.88))])
  assert.equal(before.bases.a.verdict, 'cannot_tell')
  assert.match(before.note, /It cannot be told for A/)
})

test('the firms board and the line on a firm page say which evidence is in use', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const houses = (n, odd, t = {}) => Array.from({ length: n }, (_, i) => ({ auction_date: '2026-03-10', deed_date: '2026-04-01', days: 22, county: 'Davidson', type: 'residential', appraised_value: 200000, deed_price: 180000 + i * 1000 + odd, ...t }))
  const firms = [
    { slug: 'stated', name: 'Stated Terms Auctions', trackRecord: { built_on: '2026-12-28', sales: houses(20, 137, IN) } },
    { slug: 'priced', name: 'Round Bid Auctions', trackRecord: { built_on: '2026-12-28', sales: houses(20, 0) } },
    { slug: 'partly', name: 'Partly Stated Auctions', trackRecord: { built_on: '2026-12-28', sales: [...houses(3, 0, NONE), ...houses(17, 0).map((x, i) => ({ ...x, deed_price: x.deed_price + 3000 + i }))] } },
  ]
  const link = { __esModule: true, default: ({ href, children, className }) => React.createElement('a', { href, className }, children) }
  const { FirmScoreboard, FirmStanding } = load('src/app/crm/(app)/firms/scoreboard.tsx', {
    'next/link': link, '@/lib/auction-firms': { AUCTION_FIRMS: firms }, '@/lib/auction-firms/scoreboard': sb, '@/lib/auction-firms/premium-basis': pb,
    '@/app/crm/row-link': { RowLink: ({ href, children }) => React.createElement('tr', { 'data-href': href }, children) },
  })
  const html = renderToStaticMarkup(React.createElement(FirmScoreboard))
  assert.match(html, /Stated Terms Auctions: Recorded prices are taken to include a 10% buyer&#x27;s premium: the auction terms stated on 20 of 20 sales say a 10% buyer&#x27;s premium is part of the sale price\. Stated on 20 of 20 sales\./)
  assert.match(html, /Round Bid Auctions: Recorded prices appear to be the bid[^<]*Estimated from prices\. No sale has its auction terms on file\./)
  assert.match(html, /Partly Stated Auctions: [^<]*Auction terms are stated on 3 of 20 sales; 10 are needed before they are used\./)
  const line = (slug) => renderToStaticMarkup(React.createElement(FirmStanding, { slug }))
  assert.match(line('stated'), /Stated on 20 of 20 sales\./)
  assert.match(line('priced'), /Estimated from prices\./)
  assert.doesNotMatch(html + line('stated') + line('priced'), /\bfee\b|commission|split|\u2014/i)
})

test('the track record in the repo: no stated terms yet, so every verdict still comes from prices', () => {
  const data = JSON.parse(fs.readFileSync('src/lib/auction-firms/track-record.json', 'utf8'))
  for (const t of Object.values(data.firms)) {
    const b = pb.detectPremiumBasis(t.sales)
    assert.deepEqual([b.stated, b.statedClash, b.evidence === 'stated'], [0, false, false])
    assert.match(pb.basisSource(b), /No sale has its auction terms on file\.$/)
    for (const s of t.sales) for (const k of Object.keys(s)) assert.doesNotMatch(k, /^stated_/, 'nothing was backfilled')
  }
})

// ---- The refresh script ------------------------------------------------------

const refresh = require('../scripts/refresh-firm-track-record.cjs')
const META = { method: 'Invented method.', sources: [], page_url: 'https://example.org/page', csv_file: 'example.csv' }
const cell = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v))
function sold(i, over = {}) {
  return { firm: 'Parks Auction & Realty', auction_date: `2026-01-${String(i + 4).padStart(2, '0')}`, auction_title: `Auction ${i}`, address: `${100 + i} Example Hollow Rd, Sampletown, TN 37000`, county: 'Rutherford',
    property_type: 'residential', property_type_note: '', match_status: 'deed matched', recorded_sale_price: 180000 + i * 1000, deed_date: `2026-02-${String(i + 4).padStart(2, '0')}`, days_auction_to_deed: 31,
    deed_reference: `Book ${i} Page 1`, deed_instrument_or_qualification: '', parcel_id: `000-${i}`, parcel_land_use: '', appraised_value: 200000, price_to_appraisal: '',
    published_result: 180000 + i * 1000, price_check: 'equals published result', confidence: 'high', in_summary: 'yes', multi_tract_or_multi_parcel: '',
    listing_url: `https://example.org/auction/${i}`, deed_source: 'TN Comptroller TPAD (assessment.cot.tn.gov)', deed_source_url: '', ...over }
}
const csv = (rows, columns) => [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c] ?? '')).join(','))].join('\r\n') + '\r\n'
const WITH = [...refresh.COLUMNS, ...refresh.TERMS_COLUMNS]
const build = (rows, columns = WITH) => refresh.buildTrackRecord(csv(rows, columns), { meta: META, firms: { parks: { sales_used: rows.length } } }, { builtOn: '2026-12-28' })

test('refresh: terms text in the file is read once, and only the stated facts and the short phrase are kept', () => {
  const rows = [
    sold(1, { terms_text: "Estate of Invented Person. A 10% buyer's premium will be added to the high bid to determine the contract price. Call 555-0100.", terms_read_on: '2026-12-20' }),
    sold(2, { terms_text: "No buyer's premium.", terms_read_on: '2026-12-21' }),
    sold(3, { terms_text: 'Selling absolute, rain or shine.', terms_read_on: '2026-12-21' }),
    sold(4),
  ]
  const res = build(rows)
  assert.deepEqual(res.errors, [])
  const by = Object.fromEntries(res.data.firms.parks.sales.map((s) => [s.deed_reference, s]))
  assert.deepEqual([by['Book 1 Page 1'].stated_premium_pct, by['Book 1 Page 1'].stated_price_basis, by['Book 1 Page 1'].stated_terms_phrase, by['Book 1 Page 1'].stated_terms_read_on],
    [10, 'contract', "10% buyer's premium will be added to the high bid to determine the contract price", '2026-12-20'])
  assert.deepEqual([by['Book 2 Page 1'].stated_premium_pct, by['Book 2 Page 1'].stated_price_basis], [0, 'bid'])
  // Text that states nothing, and a row with no text, add no fields at all.
  for (const ref of ['Book 3 Page 1', 'Book 4 Page 1']) assert.deepEqual(Object.keys(by[ref]).filter((k) => /^stated_|terms/.test(k)), [])
  // The whole text is never stored.
  assert.doesNotMatch(refresh.serialize(res.data), /Invented Person|555-0100|terms_text|rain or shine/)
  assert.ok(res.summary.includes("parks: terms text on 3 sales, 2 state something about the buyer's premium, 1 state nothing usable and were left blank"))
  // What the script stores is what the verdict reads.
  assert.equal(pb.detectPremiumBasis(res.data.firms.parks.sales).stated, 2)
})

test('refresh: a file without the two columns builds what it always built; half-filled terms are refused', () => {
  const rows = [sold(1), sold(2)]
  const plainFile = build(rows, refresh.COLUMNS), blankTerms = build(rows)
  assert.deepEqual(plainFile.errors, [])
  assert.deepEqual(blankTerms.data, plainFile.data)
  assert.deepEqual(plainFile.summary.length, 1)
  assert.deepEqual(Object.keys(plainFile.data.firms.parks.sales[0]), ['auction_date', 'address', 'county', 'type', 'deed_price', 'deed_date', 'days', 'published_result', 'appraised_value', 'deed_reference', 'source', 'listing_url'])
  assert.match(build([sold(1, { terms_text: "10% buyer's premium" })]).errors[0], /^line 2: terms_text is filled in but terms_read_on "" is not a real YYYY-MM-DD date$/)
  assert.match(build([sold(1, { terms_text: "10% buyer's premium", terms_read_on: '2026-02-30' })]).errors[0], /not a real YYYY-MM-DD date/)
  assert.match(build([sold(1, { terms_read_on: '2026-12-20' })]).errors[0], /^line 2: terms_read_on is filled in but terms_text is blank$/)
  // One of the two columns alone, or in the wrong place, is not the format.
  assert.match(build(rows, [...refresh.COLUMNS, 'terms_text']).errors[0], /^the header row is not the track record format/)
  assert.match(build(rows, ['terms_text', 'terms_read_on', ...refresh.COLUMNS]).errors[0], /terms_text and terms_read_on go last, both or neither/)
})

test('the parser and the script still reach no website and no database', () => {
  for (const file of ['src/lib/auction-firms/premium-terms.ts', 'scripts/refresh-firm-track-record.cjs']) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\bfetch\(|https?\.(get|request)|supabase|child_process|XMLHttpRequest/, file)
  }
  assert.doesNotMatch(fs.readFileSync('src/lib/auction-firms/premium-terms.ts', 'utf8'), /^import /m)
})
