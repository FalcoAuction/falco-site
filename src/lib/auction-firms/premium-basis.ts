// What a firm's recorded deed prices are: the winning bid, or the winning bid
// plus the buyer's premium (the contract price). Pure: no imports, no data
// loading. It reads only the two prices already stored with each sale.
//
// Why it matters: the scoreboard and the net-to-seller card set recorded
// prices against county appraisals. The seller's side of a sale rests on the
// bid. If the deed records bid plus a 10% premium, every figure built on it
// runs 1 - 1/1.10 = about 9% high.
//
// Two kinds of evidence, strongest first.
//
// A. Pairs. Sales with both a recorded price and the firm's published result.
//    - Recorded = published x (1 + p), to within PAIR_TOLERANCE, for most
//      pairs: the deed carries a premium of p on top of the published figure.
//    - Recorded = published says only that the two are the same number. It
//      does NOT say that number is the bid: a firm can publish its contract
//      prices. So equal pairs prove nothing alone and the question passes to B.
//    Null: the source keeps a deed only when it is within 10% of the published
//    result, so a ratio can fall anywhere in a band 0.20 wide. The window for
//    one p is 2 x PAIR_TOLERANCE = 0.004 wide, a 2% chance. PAIR_NULL is set
//    at 5% to stay on the safe side.
//
// B. The arithmetic fingerprint. Bids are called in round steps, so a bid is
//    a multiple of ROUND_STEP. A price is "round as recorded" when it is such
//    a multiple, and "round after removing p" when price / (1 + p) is.
//    Nulls, per sale:
//      - a price with no pattern is a multiple of 500 one time in 500, and of
//        1,000 one time in 1,000;
//      - a price that IS a round bid comes out round after removing p only
//        when it is also a multiple of the numerator of 1 + p in lowest terms:
//        1.10 = 11/10, one time in 11; 1.05 = 21/20, one in 21; 1.08 = 27/25,
//        one in 27; 1.12 = 28/25, one in 28; 1.15 = 23/20, one in 23. That is
//        the worst case for a false "includes", and it is doubled here in case
//        prices bunch (fingerprintNull).
//    A price can be round both ways: 1.10 x a multiple of 5,000 is itself a
//    multiple of 500. So "round as recorded" cannot prove the bid alone.
//    "Excludes" needs most prices round as recorded AND few round after
//    removing any premium tried, which a contract price would not show.
//
// Rules for both: a minimum number of sales, a fixed short list of premiums,
// a one-sided exact binomial test with the error rate split across the
// premiums tried (Bonferroni), and a clear majority (MAJORITY) on top, because
// a firm whose deeds are mixed is not "includes" however small the p-value.
// The two kinds of evidence must not contradict each other. Anything short of
// that is "cannot tell": a wrong confident answer is worse than none.
//
// C. Stated terms. A sale can carry what its own auction terms said
//    (premium-terms.ts reads them when the sale is recorded): the premium as a
//    percent, and whether the sale price is the bid or the bid plus the
//    premium. That is read, not inferred, so it goes first when there is
//    enough of it. A sale counts as stated only when its terms settle the
//    question: "no buyer's premium" (the price is the bid), or one flat
//    percent that the terms say is part of the contract or sale price. A bare
//    "10% buyer's premium", a tiered or capped premium, or a note that the
//    published figure leaves the premium out does not count either way.
//    The threshold, and why:
//      - MIN_STATED_SALES (8): the same floor as the pairs, the other direct
//        evidence. Fewer could all be one unusual month.
//      - STATED_SHARE (half of the recorded prices): the answer is applied to
//        the firm's median over every sale, and a median is set by the
//        majority. Terms read on a few recent sales say nothing about the
//        older ones the median still rests on.
//      - STATED_AGREE (9 in 10 the same): terms are read, so they do not
//        scatter by chance. Less agreement means the firm really sells on
//        mixed terms and no one answer fits.
//    The terms say what the contract price is; that the deed records the
//    contract price is still an assumption. So when the prices themselves
//    give a confident answer that differs, the result is "cannot tell", not
//    the stated one. With no stated terms on any sale nothing here changes.
//
// Limits: the detector sees every property type together and gives one answer
// per firm; a premium that is not on the list is never found; and the source
// drops deeds more than 10% from the published result, so a premium above 10%
// cannot show up in the pairs at all.

// ---- The rules, all in one place -------------------------------------------

/** Premiums tried, in percent. Fixed, so the number of tests is known. */
export const PLAUSIBLE_PREMIUMS = [5, 8, 10, 12, 15]
/** Bids are taken to be multiples of this many dollars. */
export const ROUND_STEP = 500
/** Fewer recorded prices than this: the fingerprint gives no answer. */
export const MIN_FINGERPRINT_SALES = 20
/** Fewer pairs than this: the pairs give no answer. */
export const MIN_PAIRS = 8
/** Chance of a wrong confident answer accepted per kind of evidence, before
 *  it is split across the premiums tried. */
export const ALPHA = 0.01
/** The share of sales that must fit before a verdict is given. */
export const MAJORITY = 0.75
/** "Excludes" also needs no premium to fit more than this share of sales. */
export const STRAY = 0.25
/** How close recorded / published must be to 1 + p, or to 1. */
export const PAIR_TOLERANCE = 0.002
/** Chance that a pair lands in one premium's window with no pattern behind it. */
export const PAIR_NULL = 0.05
/** Dollars of slack: a contract price is rounded to the dollar. */
const SLACK = 0.5

// ---- Types -----------------------------------------------------------------

/** Fewer sales with stated terms than this: the stated terms give no answer. */
export const MIN_STATED_SALES = 8
/** Stated sales must also be this share of the sales with a recorded price. */
export const STATED_SHARE = 0.5
/** And this share of them must say the same thing. */
export const STATED_AGREE = 0.9

export type BasisSale = {
  deed_price?: number | null; published_result?: number | null
  /** What the sale's own terms said, when they were read (premium-terms.ts). */
  stated_premium_pct?: number | null; stated_price_basis?: string | null
}
export type BasisVerdict = "includes" | "excludes" | "cannot_tell"
export type BasisEvidence = "stated" | "pairs" | "fingerprint" | "none"

export type PremiumBasis = {
  verdict: BasisVerdict
  /** The premium as a fraction (0.1), only when the verdict is "includes". */
  premium: number | null
  evidence: BasisEvidence
  /** Why there is no verdict. Null when there is one. */
  reason: "too few sales" | "no clear pattern" | "the checks disagree" | null
  /** Sales with a recorded price above $0. */
  n: number
  /** Of n: multiples of ROUND_STEP as recorded. */
  roundAsRecorded: number
  /** The premium (percent) that best fits the recorded prices, and its counts. */
  bestPct: number
  /** Of n: round after removing bestPct. */
  roundAfter: number
  /** Of n: round after removing bestPct and not as recorded. */
  onlyAfter: number
  /** Of n: round as recorded and not after removing bestPct. */
  onlyAsRecorded: number
  /** Sales with both a recorded price and a published result. */
  pairs: number
  /** Of pairs: recorded equals published. */
  pairsEqual: number
  /** The premium (percent) most pairs sit at, and how many. */
  pairPct: number
  pairsAtPremium: number
  /** The binomial p-value behind the verdict, after the Bonferroni split. Null with no verdict, and for stated terms. */
  pValue: number | null
  /** Of n: sales whose own terms settle the question. */
  stated: number
  /** Of stated: sales that say the most common thing. */
  statedAgree: number
  /** How many stated sales it takes for this firm before they are used. */
  statedNeeded: number
  /** What most stated sales say: the premium in percent, 0 for "the price is the bid". */
  statedPct: number
  /** Stated terms were enough to use, and the prices confidently said otherwise. */
  statedClash: boolean
}

// ---- Arithmetic ------------------------------------------------------------

const price = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null)

/** A multiple of `step`, within half a dollar. */
export function isRound(amount: number, step = ROUND_STEP): boolean {
  return Math.abs(amount - Math.round(amount / step) * step) <= SLACK
}
/** Round once a premium of `pct` percent is taken out. */
export function isRoundAfter(amount: number, pct: number, step = ROUND_STEP): boolean {
  return isRound((amount * 100) / (100 + pct), step)
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
/** How often a round bid comes out round after removing `pct` by accident:
 *  one over the numerator of (100 + pct) / 100 in lowest terms, doubled. */
export function fingerprintNull(pct: number): number {
  return Math.min(1, 2 / ((100 + pct) / gcd(100 + pct, 100)))
}

/** P(X >= k) for X ~ Binomial(n, q): the chance of k or more hits when each
 *  sale hits with probability q. Exact, summed in logs. */
export function binomialTail(k: number, n: number, q: number): number {
  if (k <= 0) return 1
  if (k > n || q <= 0) return 0
  if (q >= 1) return 1
  let logChoose = 0 // log C(n, 0)
  let total = 0
  for (let i = 0; i <= n; i++) {
    if (i >= k) total += Math.exp(logChoose + i * Math.log(q) + (n - i) * Math.log(1 - q))
    logChoose += Math.log(n - i) - Math.log(i + 1)
  }
  return Math.min(1, total)
}

// ---- The detector ----------------------------------------------------------

type Side = { verdict: BasisVerdict; pct: number; pValue: number | null }
const NOTHING: Side = { verdict: "cannot_tell", pct: 0, pValue: null }

export function detectPremiumBasis(sales: BasisSale[]): PremiumBasis {
  const tests = PLAUSIBLE_PREMIUMS.length
  const recorded = sales.map((s) => price(s.deed_price)).filter((v): v is number => v != null)
  const n = recorded.length
  const count = (fits: (v: number) => boolean) => recorded.filter(fits).length

  // B. The fingerprint. The best premium is the one most prices fit.
  const after = PLAUSIBLE_PREMIUMS.map((pct) => ({ pct, hits: count((v) => isRoundAfter(v, pct)) })).sort((a, b) => b.hits - a.hits)
  const best = after[0], next = after[1]
  const roundAsRecorded = count((v) => isRound(v))
  const both = count((v) => isRound(v) && isRoundAfter(v, best.pct))
  let print: Side = NOTHING
  if (n >= MIN_FINGERPRINT_SALES) {
    const pIncl = Math.min(1, binomialTail(best.hits, n, fingerprintNull(best.pct)) * tests)
    // Against "no pattern": a multiple of ROUND_STEP one time in ROUND_STEP.
    const pExcl = binomialTail(roundAsRecorded, n, 1 / ROUND_STEP)
    if (best.hits >= MAJORITY * n && pIncl <= ALPHA && next.hits <= STRAY * n) print = { verdict: "includes", pct: best.pct, pValue: pIncl }
    else if (roundAsRecorded >= MAJORITY * n && pExcl <= ALPHA && best.hits <= STRAY * n) print = { verdict: "excludes", pct: 0, pValue: pExcl }
  }

  // A. The pairs.
  const ratios = sales.map((s) => { const d = price(s.deed_price), p = price(s.published_result); return d != null && p != null ? d / p : null }).filter((v): v is number => v != null)
  const at = (target: number) => ratios.filter((r) => Math.abs(r - target) <= PAIR_TOLERANCE).length
  const pairsEqual = at(1)
  const pairBest = PLAUSIBLE_PREMIUMS.map((pct) => ({ pct, hits: at(1 + pct / 100) })).sort((a, b) => b.hits - a.hits)[0]
  let pair: Side = NOTHING
  if (ratios.length >= MIN_PAIRS && pairBest.hits >= MAJORITY * ratios.length) {
    const p = Math.min(1, binomialTail(pairBest.hits, ratios.length, PAIR_NULL) * tests)
    if (p <= ALPHA) pair = { verdict: "includes", pct: pairBest.pct, pValue: p }
  }

  // Together. Pairs at a premium win unless the fingerprint says otherwise;
  // with no such pairs the fingerprint decides alone.
  const clash = pair.verdict === "includes" && (print.verdict === "excludes" || (print.verdict === "includes" && print.pct !== pair.pct))
  const won: Side & { evidence: BasisEvidence } = clash ? { ...NOTHING, evidence: "none" }
    : pair.verdict === "includes" ? { ...pair, evidence: "pairs" }
    : print.verdict !== "cannot_tell" ? { ...print, evidence: "fingerprint" }
    : { ...NOTHING, evidence: "none" }
  const enough = n >= MIN_FINGERPRINT_SALES || ratios.length >= MIN_PAIRS
  const shared = {
    n, roundAsRecorded, bestPct: best.pct, roundAfter: best.hits, onlyAfter: best.hits - both, onlyAsRecorded: roundAsRecorded - both,
    pairs: ratios.length, pairsEqual, pairPct: pairBest.pct, pairsAtPremium: pairBest.hits,
  }

  // C. Stated terms, sale by sale. Only sales with a recorded price count.
  const votes = new Map<number, number>() // premium in percent (0: the price is the bid) -> sales
  for (const sale of sales) {
    if (price(sale.deed_price) == null) continue
    const pct = sale.stated_premium_pct
    if (typeof pct !== "number" || !Number.isFinite(pct) || pct < 0) continue
    if (pct === 0 ? sale.stated_price_basis === "contract" : sale.stated_price_basis !== "contract") continue
    votes.set(pct, (votes.get(pct) ?? 0) + 1)
  }
  const stated = [...votes.values()].reduce((a, b) => a + b, 0)
  const top = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [0, 0]
  const counts = { stated, statedAgree: top[1], statedNeeded: Math.max(MIN_STATED_SALES, Math.ceil(STATED_SHARE * n)), statedPct: top[0] }
  if (stated >= counts.statedNeeded && top[1] >= STATED_AGREE * stated) {
    const said: Side = top[0] > 0 ? { verdict: "includes", pct: top[0], pValue: null } : { verdict: "excludes", pct: 0, pValue: null }
    // The prices are still looked at. A confident answer from them that differs is not overruled.
    const differs = won.verdict !== "cannot_tell" && (won.verdict !== said.verdict || won.pct !== said.pct)
    return {
      verdict: differs ? "cannot_tell" : said.verdict,
      premium: !differs && said.verdict === "includes" ? said.pct / 100 : null,
      evidence: differs ? "none" : "stated",
      reason: differs ? "the checks disagree" : null,
      ...shared, pValue: null, ...counts, statedClash: differs,
    }
  }

  return {
    verdict: won.verdict,
    premium: won.verdict === "includes" ? won.pct / 100 : null,
    evidence: won.evidence,
    reason: won.verdict !== "cannot_tell" ? null : clash ? "the checks disagree" : enough ? "no clear pattern" : "too few sales",
    ...shared, pValue: won.pValue, ...counts, statedClash: false,
  }
}

// ---- Wording shared by the board, the firm page and the card ----------------

const s = (count: number) => (count === 1 ? "" : "s")
const dollars = (v: number) => "$" + v.toLocaleString("en-US")

/** The counts behind a verdict, as a clause with no capital and no full stop.
 *  `rate` false leaves the premium's size out: the lead card shows nobody's
 *  charges, so there the counts are given without it. */
export function basisCounts(b: PremiumBasis, rate = true): string {
  const pct = Math.round((b.premium ?? 0) * 100)
  const a = (p: number) => (rate ? `a ${p}% premium` : "the premium")
  const terms = `the auction terms stated on ${b.statedAgree} of ${b.n} sale${s(b.n)} say`
  const inPrice = (p: number) => (p > 0 ? `${rate ? `a ${p}% buyer's premium` : "the buyer's premium"} is part of the sale price` : "there is no buyer's premium")
  if (b.evidence === "stated") return `${terms} ${inPrice(pct)}`
  if (b.statedClash) return `${terms} ${inPrice(b.statedPct)}, but the recorded prices themselves point the other way`
  if (b.verdict === "includes" && b.evidence === "pairs") return `${b.pairsAtPremium} of ${b.pairs} recorded prices that have a published result beside them are ${rate ? `${pct}%` : "the same share"} above it`
  if (b.verdict === "includes") return `${b.roundAfter} of ${b.n} recorded prices are a round bid once ${a(pct)} is removed, ${b.onlyAfter} of them round only that way, against ${b.onlyAsRecorded} round only as recorded`
  if (b.verdict === "excludes") return `${b.roundAsRecorded} of ${b.n} recorded prices are a round bid as recorded, and ${b.roundAfter} come out round after removing a premium`
  if (b.reason === "too few sales") return `${b.n} sale${s(b.n)}, and ${MIN_FINGERPRINT_SALES} are needed`
  if (b.reason === "the checks disagree") return `${b.pairsAtPremium} of ${b.pairs} recorded prices sit ${rate ? `${b.pairPct}%` : "one share"} above the published result, but the ${b.n} recorded prices do not fit that`
  return `of ${b.n} sale${s(b.n)}, ${b.roundAsRecorded} are a round bid as recorded and ${b.roundAfter} are round after removing ${a(b.bestPct)}, and neither is enough`
}

/** One plain line for the firm page and the board. */
export function basisLine(b: PremiumBasis): string {
  const pct = Math.round((b.premium ?? 0) * 100)
  const step = `Round means a multiple of ${dollars(ROUND_STEP)}.`
  if (b.evidence === "stated") return b.verdict === "includes"
    ? `Recorded prices are taken to include a ${pct}% buyer's premium: ${basisCounts(b)}.`
    : `Recorded prices are taken to be the bid, with no buyer's premium in them: ${basisCounts(b)}.`
  if (b.verdict === "includes") {
    // Equal pairs beside a premium in the prices: the firm publishes the same figure.
    const same = b.evidence === "fingerprint" && b.pairs > 0 && b.pairsEqual >= MAJORITY * b.pairs ? ` The firm's published results are the same figures (${b.pairsEqual} of ${b.pairs}), so they hold the premium too.` : ""
    return `Recorded prices appear to include a ${pct}% buyer's premium: ${basisCounts(b)}.${b.evidence === "fingerprint" ? ` ${step}` : ""}${same}`
  }
  if (b.verdict === "excludes") return `Recorded prices appear to be the bid, with no buyer's premium in them: ${basisCounts(b)}. ${step}`
  if (b.reason === "too few sales") return `Cannot tell from ${b.n} sale${s(b.n)} whether the recorded prices include a buyer's premium (${MIN_FINGERPRINT_SALES} are needed).`
  return `Cannot tell whether the recorded prices include a buyer's premium: ${basisCounts(b)}.`
}

/** Which evidence the verdict rests on, for the firm page and the board:
 *  "Stated on N of M sales." or "Estimated from prices.", with how far the
 *  stated terms are from being used. */
export function basisSource(b: PremiumBasis): string {
  const of = `${b.n} sale${s(b.n)}`
  if (b.evidence === "stated") return `Stated on ${b.statedAgree} of ${of}.`
  if (b.statedClash) return `Stated on ${b.statedAgree} of ${of}, and the prices disagree, so neither is used.`
  const from = b.verdict === "cannot_tell" ? "Not settled by the prices." : "Estimated from prices."
  if (!b.stated) return `${from} No sale has its auction terms on file.`
  if (b.stated < b.statedNeeded) return `${from} Auction terms are stated on ${b.stated} of ${of}; ${b.statedNeeded} are needed before they are used.`
  return `${from} Auction terms are stated on ${b.stated} of ${of}, but only ${b.statedAgree} say the same thing, so they are not used.`
}

// ---- Comparing firms like with like -----------------------------------------

export type BasisFirm = { slug: string; name: string; trackRecord?: { sales: BasisSale[] } | null }

/** One verdict per firm that has a track record, over every sale it holds. */
export function firmBases(firms: BasisFirm[]): Record<string, PremiumBasis> {
  const out: Record<string, PremiumBasis> = {}
  for (const f of firms) if (f.trackRecord?.sales?.length) out[f.slug] = detectPremiumBasis(f.trackRecord.sales)
  return out
}

export type BasisBoard<Row> = {
  rows: Row[]
  /** slug -> premium taken out of that firm's prices before ranking. Null: nothing was changed. */
  adjusted: Record<string, number> | null
  /** What was done, or why nothing was. Always shown with the board. */
  note: string
  bases: Record<string, PremiumBasis>
}

/** The board with ranked firms on one basis. `build` is the scoreboard's own
 *  builder (passed in so this file imports nothing). Ranked firms that all sit
 *  on the same basis are left exactly as they are. When they differ, the firms
 *  whose prices include a premium are ranked on price / (1 + premium), and the
 *  note says so. A ranked firm that cannot be told is left as recorded and named. */
export function likeWithLike<F extends BasisFirm, Row extends { slug: string; name: string; rank: number | null }>(
  build: (firms: F[], premiums?: Record<string, number>) => Row[], firms: F[],
): BasisBoard<Row> {
  const bases = firmBases(firms)
  const plain = build(firms)
  const ranked = plain.filter((r) => r.rank != null)
  const kinds = new Set(ranked.map((r) => { const b = bases[r.slug]; return !b || b.verdict === "cannot_tell" ? "?" : b.verdict === "includes" ? `+${b.premium}` : "bid" }))
  if (ranked.length < 2) return { rows: plain, adjusted: null, note: "Fewer than two firms are ranked, so no two bases are being compared.", bases }
  if (kinds.size === 1) {
    const b = bases[ranked[0].slug]
    const note = !b || b.verdict === "cannot_tell" ? "Whether recorded prices include the buyer's premium cannot be told for any ranked firm, so the ranking compares them as recorded."
      : b.verdict === "includes" ? `Every ranked firm's recorded prices appear to include a ${Math.round(b.premium! * 100)}% buyer's premium, so the ranking compares like with like. The shares shown are of recorded prices, so each is that much above the bid.`
      : "Every ranked firm's recorded prices appear to be the bid, so the ranking compares like with like."
    return { rows: plain, adjusted: null, note, bases }
  }
  const adjusted: Record<string, number> = {}
  for (const r of ranked) { const b = bases[r.slug]; if (b?.verdict === "includes" && b.premium) adjusted[r.slug] = b.premium }
  const unknown = ranked.filter((r) => !bases[r.slug] || bases[r.slug].verdict === "cannot_tell").map((r) => r.name)
  const names = ranked.filter((r) => adjusted[r.slug]).map((r) => `${r.name} (${Math.round(adjusted[r.slug] * 100)}%)`)
  const note = (names.length ? `Ranked firms record prices on different bases, so the buyer's premium was taken out before ranking for ${names.join(", ")}. Their shares here are of the bid, not the recorded price.` : "Ranked firms may record prices on different bases.")
    + (unknown.length ? ` It cannot be told for ${unknown.join(", ")}, shown as recorded: that figure may still hold a premium, so the order against the others is not settled.` : "")
  return { rows: names.length ? build(firms, adjusted) : plain, adjusted: names.length ? adjusted : null, note, bases }
}
