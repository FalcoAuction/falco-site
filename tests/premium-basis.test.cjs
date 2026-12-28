// node --test tests/premium-basis.test.cjs
// Whether a firm's recorded deed prices are the bid or the bid plus the buyer's
// premium, and what the scoreboard and the net-to-seller card do about it.
// Every firm and price here is invented, except the last test, which runs the
// detector over the track record already in the repo and prints nothing.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(path, imports = {}) {
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', output)(mod.exports, (k) => imports[k] ?? require(k), mod)
  return mod.exports
}
const lib = { 'server-only': {} }
const pb = lib['@/lib/auction-firms/premium-basis'] = load('src/lib/auction-firms/premium-basis.ts')
const sb = lib['@/lib/auction-firms/scoreboard'] = load('src/lib/auction-firms/scoreboard.ts')
lib['@/lib/pilot-review'] = load('src/lib/pilot-review.ts')
lib['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', lib)
lib['@/lib/loan-estimate'] = load('src/lib/loan-estimate.ts')
const net = load('src/lib/net-to-seller.ts', lib)

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`)
// A repeatable stream of numbers from 0 to 1, so a failure can be run again.
function stream(seed) { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296 } }
// Bids the way they are called: thousands, between $60,000 and $600,000.
const bids = (n, seed, step = 1000) => { const r = stream(seed); return Array.from({ length: n }, () => Math.round((60000 + r() * 540000) / step) * step) }
const deeds = (prices) => prices.map((deed_price) => ({ deed_price }))
const verdict = (b) => [b.verdict, b.premium, b.evidence, b.reason]

test('the nulls: how often a price is round by accident', () => {
  assert.deepEqual([pb.isRound(250000), pb.isRound(250500), pb.isRound(250250), pb.isRound(250000.4), pb.isRound(250001)], [true, true, false, true, false])
  // $275,000 is 1.10 x $250,000: round both ways. $195,250 is round only after removing 10%.
  assert.deepEqual([pb.isRoundAfter(275000, 10), pb.isRoundAfter(195250, 10), pb.isRound(195250), pb.isRoundAfter(250000, 10)], [true, true, false, false])
  // A round bid is round again after removing p once in the numerator of 1 + p; the null used is double that.
  assert.deepEqual(pb.PLAUSIBLE_PREMIUMS.map((p) => Math.round(2 / pb.fingerprintNull(p))), [21, 27, 11, 28, 23])
  // Counted, not assumed: of the 2,000 round bids up to $1,000,000, 1 in 11 is round after removing 10%.
  const round = Array.from({ length: 2000 }, (_, i) => (i + 1) * 500)
  assert.equal(round.filter((v) => pb.isRoundAfter(v, 10)).length, Math.floor(2000 / 11))
  assert.ok(round.filter((v) => pb.isRoundAfter(v, 10)).length / 2000 < pb.fingerprintNull(10))
  // The exact binomial tail.
  near(pb.binomialTail(2, 3, 0.5), 0.5)
  near(pb.binomialTail(0, 9, 0.2), 1)
  near(pb.binomialTail(3, 3, 0.1), 0.001)
  assert.equal(pb.binomialTail(4, 3, 0.5), 0)
})

test('recorded prices that are bid plus premium: includes, with the premium and the counts', () => {
  for (const pct of pb.PLAUSIBLE_PREMIUMS) {
    const b = pb.detectPremiumBasis(deeds(bids(40, 7 + pct).map((v) => Math.round(v * (1 + pct / 100)))))
    assert.deepEqual(verdict(b), ['includes', pct / 100, 'fingerprint', null], `${pct}%`)
    assert.deepEqual([b.n, b.roundAfter, b.bestPct], [40, 40, pct])
    assert.ok(b.pValue < 1e-6)
  }
  // A few deeds that do not fit (a private sale, a second parcel) do not undo it.
  const mostly = [...bids(34, 3).map((v) => Math.round(v * 1.1)), 201337, 88421, 143009, 512777, 96113, 330101]
  const b = pb.detectPremiumBasis(deeds(mostly))
  assert.deepEqual([...verdict(b), b.roundAfter, b.n], ['includes', 0.1, 'fingerprint', null, 34, 40])
  assert.match(pb.basisLine(b), /^Recorded prices appear to include a 10% buyer's premium: 34 of 40 recorded prices are a round bid once a 10% premium is removed, \d+ of them round only that way, against \d+ round only as recorded\. Round means a multiple of \$500\.$/)
})

test('recorded prices that are the bid: excludes', () => {
  const b = pb.detectPremiumBasis(deeds(bids(40, 11)))
  assert.deepEqual(verdict(b), ['excludes', null, 'fingerprint', null])
  assert.equal(b.roundAsRecorded, 40)
  assert.ok(b.roundAfter <= 10)
  assert.match(pb.basisLine(b), /^Recorded prices appear to be the bid, with no buyer's premium in them: 40 of 40 recorded prices are a round bid as recorded, and \d+ come out round after removing a premium\. Round means a multiple of \$500\.$/)
})

test('round both ways is not called the bid: 1.10 times bids in steps of $5,000 are all multiples of $500', () => {
  const b = pb.detectPremiumBasis(deeds(bids(40, 5, 5000).map((v) => v * 1.1)))
  assert.equal(b.roundAsRecorded, 40)
  assert.deepEqual(verdict(b), ['includes', 0.1, 'fingerprint', null])
})

test('the published result beside the deed: a premium on top is found from a few pairs, equal pairs prove nothing', () => {
  // Odd online bids ($82,001), so nothing is round: only the pairs can say.
  const odd = bids(12, 21).map((v) => v + 1)
  const paired = pb.detectPremiumBasis(odd.map((v, i) => ({ published_result: v, deed_price: i < 10 ? Math.round(v * 1.1) : v })))
  assert.deepEqual(verdict(paired), ['includes', 0.1, 'pairs', null])
  assert.deepEqual([paired.pairs, paired.pairsAtPremium, paired.pairsEqual], [12, 10, 2])
  assert.equal(pb.basisLine(paired), "Recorded prices appear to include a 10% buyer's premium: 10 of 12 recorded prices that have a published result beside them are 10% above it.")
  // Deed equals published, and both are bid plus premium: the pairs say "same number", the prices say which.
  const contract = bids(30, 9).map((v) => Math.round(v * 1.1))
  const same = pb.detectPremiumBasis(contract.map((v) => ({ published_result: v, deed_price: v })))
  assert.deepEqual([...verdict(same), same.pairsEqual], ['includes', 0.1, 'fingerprint', null, 30])
  assert.match(pb.basisLine(same), /The firm's published results are the same figures \(30 of 30\), so they hold the premium too\.$/)
  // Deed equals published and neither shows a pattern: equal pairs alone are not "excludes".
  const blank = bids(30, 13).map((v) => v + 137)
  assert.deepEqual(verdict(pb.detectPremiumBasis(blank.map((v) => ({ published_result: v, deed_price: v })))), ['cannot_tell', null, 'none', 'no clear pattern'])
  // The pairs say 10% on top but the recorded prices are plainly round bids: the checks disagree.
  const clash = pb.detectPremiumBasis(bids(30, 17).map((v) => ({ deed_price: v, published_result: v / 1.1 })))
  assert.deepEqual(verdict(clash), ['cannot_tell', null, 'none', 'the checks disagree'])
})

test('the minimum sample: under 20 recorded prices and under 8 pairs is never a verdict', () => {
  const few = pb.detectPremiumBasis(deeds(bids(19, 3).map((v) => Math.round(v * 1.1))))
  assert.deepEqual([...verdict(few), few.roundAfter], ['cannot_tell', null, 'none', 'too few sales', 19])
  assert.equal(pb.basisLine(few), "Cannot tell from 19 sales whether the recorded prices include a buyer's premium (20 are needed).")
  assert.equal(pb.detectPremiumBasis(deeds(bids(20, 3).map((v) => Math.round(v * 1.1)))).verdict, 'includes')
  assert.equal(pb.detectPremiumBasis(deeds(bids(19, 3))).verdict, 'cannot_tell')
  const pairs = (n) => pb.detectPremiumBasis(bids(n, 4).map((v) => ({ published_result: v + 1, deed_price: Math.round((v + 1) * 1.1) })))
  assert.deepEqual([pairs(7).verdict, pairs(8).verdict], ['cannot_tell', 'includes'])
  // Nothing, zeros and blanks.
  assert.deepEqual(verdict(pb.detectPremiumBasis([])), ['cannot_tell', null, 'none', 'too few sales'])
  assert.equal(pb.detectPremiumBasis([{ deed_price: 0 }, { deed_price: null }, {}, { deed_price: NaN, published_result: 5 }]).n, 0)
})

test('the multiple-testing guard: prices with no pattern never get a verdict', () => {
  let confident = 0, bestStray = 0
  for (let seed = 1; seed <= 300; seed++) {
    const r = stream(seed * 7919)
    const n = 20 + Math.floor(r() * 180)
    // Whole dollars, hundreds, and a mix of both: none is a bid pattern.
    const prices = Array.from({ length: n }, () => { const v = 40000 + r() * 900000; return seed % 3 === 0 ? Math.round(v) : seed % 3 === 1 ? Math.round(v / 100) * 100 : r() < 0.5 ? Math.round(v / 250) * 250 : Math.round(v) })
    const b = pb.detectPremiumBasis(prices.map((v) => ({ deed_price: v, published_result: Math.round(v * (0.9 + r() * 0.2)) })))
    if (b.verdict !== 'cannot_tell') confident++
    bestStray = Math.max(bestStray, b.roundAfter / b.n)
    assert.equal(b.reason, 'no clear pattern')
  }
  assert.equal(confident, 0)
  // Five premiums were tried on each: the best of them still fits only a small share.
  assert.ok(bestStray < 0.25, String(bestStray))
  // A mixed firm (half its deeds hold the premium) is not "includes" however small the p-value.
  const half = [...bids(30, 1).map((v) => Math.round(v * 1.1)), ...bids(30, 2).map((v) => v + 250)]
  const mixed = pb.detectPremiumBasis(deeds(half))
  assert.ok(pb.binomialTail(mixed.roundAfter, mixed.n, pb.fingerprintNull(10)) * pb.PLAUSIBLE_PREMIUMS.length < pb.ALPHA)
  assert.deepEqual(verdict(mixed), ['cannot_tell', null, 'none', 'no clear pattern'])
})

// ---- The simulator ----------------------------------------------------------

const value = { low: 300000, best: 300000, high: 300000, confidence: 'medium', check: false, reason: 'One source only: County value on file', bestIsEstimate: false }
const PAID = { amount: 100000, status: 'recorded', basis: 'Payoff letter' }
const NO_LIENS = { amount: 0, status: 'recorded', basis: 'Title search' }
const FIRM = { name: 'Invented Auction Co', scope: 'all counties', compared: 20, median: 0.9, q1: 0.8, q3: 1 }
const run = (basis) => net.simulate({ value, loan: PAID, liens: NO_LIENS, saleDate: '2027-03-01', today: '2026-12-26', county: 'davidson', firm: basis === undefined ? FIRM : { ...FIRM, basis } })
const auction = (sim) => sim.paths.find((p) => p.key === 'auction')
const caveat = (sim) => sim.assumptions.find((a) => /recorded prices (appear|include)/.test(a.text))
const INCLUDES = pb.detectPremiumBasis(deeds(bids(40, 3).map((v) => Math.round(v * 1.1))))
const EXCLUDES = pb.detectPremiumBasis(deeds(bids(40, 11)))
const UNSURE = pb.detectPremiumBasis(deeds(bids(6, 11)))

test('simulator, recorded prices are the bid: the figures are exactly what they were', () => {
  const g = auction(run(EXCLUDES)).gross
  assert.deepEqual([g.low, g.likely, g.high], [300000 * 0.8, 300000 * 0.9, 300000 * 1])
  near(auction(run(EXCLUDES)).net.likely, 300000 * 0.9 * 0.98 - 100000)
  assert.match(caveat(run(EXCLUDES)).text, /^Invented Auction Co's recorded prices appear to be the bid, with no buyer's premium in them \(40 of 40 recorded prices are a round bid as recorded, and \d+ come out round after removing a premium\), so the ratio is used as it stands\.$/)
})

test('simulator, recorded prices include the premium: every auction figure comes back to the bid', () => {
  const sim = run(INCLUDES), g = auction(sim).gross
  near(g.low, 300000 * 0.8 / 1.1); near(g.likely, 300000 * 0.9 / 1.1); near(g.high, 300000 / 1.1)
  near(auction(sim).net.likely, 300000 * 0.9 / 1.1 * 0.98 - 100000)
  assert.match(caveat(sim).text, /^Invented Auction Co's recorded prices appear to include the buyer's premium \(40 of 40 recorded prices are a round bid once the premium is removed, \d+ of them round only that way, against 0 round only as recorded\)\. The seller's side rests on the bid, so the auction figures use the recorded prices with the premium taken out: a median 82% of the county's appraisal in place of 90%\.$/)
  // The other two paths do not move.
  assert.deepEqual(sim.paths.find((p) => p.key === 'cash'), run(EXCLUDES).paths.find((p) => p.key === 'cash'))
  assert.deepEqual(sim.paths.find((p) => p.key === 'trustee'), run(EXCLUDES).paths.find((p) => p.key === 'trustee'))
})

test('simulator, cannot tell: today\'s likely and high, a lower low, and the caveat says exactly that', () => {
  for (const basis of [UNSURE, null, undefined]) {
    const sim = run(basis), g = auction(sim).gross
    near(g.low, 300000 * 0.8 / 1.1)
    assert.deepEqual([g.likely, g.high], [300000 * 0.9, 300000])
    near(auction(sim).net.low, 300000 * 0.8 / 1.1 * 0.97 - 100000)
    assert.match(caveat(sim).text, /The likely and high auction figures use them as recorded\. The low figure is cut by 9% in case they do\. If they do, the likely and high figures are about 9% too high\.$/)
  }
  assert.match(caveat(run(UNSURE)).text, /^Whether Invented Auction Co's recorded prices include the buyer's premium cannot be told \(6 sales, and 20 are needed\)\./)
  assert.match(caveat(run(null)).text, /^Whether Invented Auction Co's recorded prices include the buyer's premium was not checked\./)
  // Every case names what would settle it, and none prints the size of anyone's premium on the card.
  for (const basis of [INCLUDES, EXCLUDES, UNSURE, null]) {
    assert.equal(caveat(run(basis)).replacedBy, "The firm's settlement statements, or its published bid prices beside each deed")
    assert.doesNotMatch(JSON.stringify(run(basis)), /\d+% (buyer|premium)|premium of|\u2014/)
  }
})

// ---- The board --------------------------------------------------------------

// n house sales at `ratio` of a $200,000 appraisal, the bids spread a little so the prices carry a pattern.
const houses = (n, ratio, premium = 0) => Array.from({ length: n }, (_, i) => ({ auction_date: '2026-03-10', county: 'Davidson', type: 'residential', appraised_value: 200000,
  deed_price: Math.round((200000 * ratio + ((i % 5) - 2) * 1000) * (1 + premium)) }))
const firm = (slug, sales) => ({ slug, name: slug.toUpperCase(), trackRecord: { sales } })
const board = (firms) => pb.likeWithLike((list, premiums) => sb.buildScoreboard(list, { type: sb.SCOREBOARD_TYPE }, premiums), firms)

test('the board: firms on one basis keep their order and their figures', () => {
  const both = [firm('a', houses(25, 0.85, 0.1)), firm('b', houses(25, 0.8, 0.1))]
  const out = board(both)
  assert.equal(out.adjusted, null)
  assert.deepEqual(out.rows, sb.buildScoreboard(both, { type: sb.SCOREBOARD_TYPE }))
  assert.match(out.note, /^Every ranked firm's recorded prices appear to include a 10% buyer's premium, so the ranking compares like with like\./)
  const bidsOnly = board([firm('a', houses(25, 0.85)), firm('b', houses(25, 0.8))])
  assert.deepEqual([bidsOnly.adjusted, bidsOnly.note], [null, "Every ranked firm's recorded prices appear to be the bid, so the ranking compares like with like."])
  assert.equal(board([firm('a', houses(25, 0.85, 0.1))]).adjusted, null)
})

test('the board: firms on different bases are ranked on the bid, and the page says so', () => {
  // A's deeds read 5% higher only because they hold a 10% premium; on the bid B is ahead.
  const firms = [firm('a', houses(25, 0.84, 0.1)), firm('b', houses(25, 0.88))]
  assert.deepEqual(sb.buildScoreboard(firms, { type: sb.SCOREBOARD_TYPE }).map((r) => r.slug), ['a', 'b'])
  const out = board(firms)
  assert.deepEqual(out.rows.map((r) => [r.slug, r.rank]), [['b', 1], ['a', 2]])
  assert.deepEqual(out.adjusted, { a: 0.1 })
  near(out.rows[1].median, 0.84)
  near(out.rows[0].median, 0.88)
  assert.equal(out.note, "Ranked firms record prices on different bases, so the buyer's premium was taken out before ranking for A (10%). Their shares here are of the bid, not the recorded price.")
  // The simulator picks the firm that is ahead on the bid, hands back its recorded figures and its basis.
  const picked = net.firmRatio(firms, 'Davidson')
  assert.deepEqual([picked.name, picked.basis.verdict], ['B', 'excludes'])
  const alone = net.firmRatio([firms[0]], 'Davidson')
  assert.deepEqual([alone.name, alone.basis.verdict, alone.basis.premium], ['A', 'includes', 0.1])
  near(alone.median, 0.84 * 1.1)
  // A ranked firm that cannot be told is left as recorded and named.
  const unsure = board([firm('a', houses(25, 0.84, 0.1)), firm('c', houses(6, 0.9))])
  assert.deepEqual(unsure.adjusted, { a: 0.1 })
  assert.match(unsure.note, /It cannot be told for C, shown as recorded: that figure may still hold a premium, so the order against the others is not settled\.$/)
})

// ---- The track record in the repo -------------------------------------------

test('the real track record: a verdict per firm, the ranked firms on one basis, the order unchanged', () => {
  const data = JSON.parse(fs.readFileSync('src/lib/auction-firms/track-record.json', 'utf8'))
  const firms = Object.entries(data.firms).map(([slug, t]) => ({ slug, name: slug, trackRecord: t }))
  const out = board(firms)
  for (const f of firms) {
    const b = out.bases[f.slug]
    assert.equal(b.n, f.trackRecord.sales.filter((s) => s.deed_price > 0).length)
    assert.ok(['includes', 'excludes', 'cannot_tell'].includes(b.verdict))
    if (b.n < pb.MIN_FINGERPRINT_SALES && b.pairs < pb.MIN_PAIRS) assert.equal(b.verdict, 'cannot_tell')
  }
  // Ranked firms sit on one basis today, so nothing on the board moved.
  assert.equal(out.adjusted, null)
  assert.deepEqual(out.rows, sb.buildScoreboard(firms, { type: sb.SCOREBOARD_TYPE }))
})
