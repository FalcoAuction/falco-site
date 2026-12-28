// Net to the owner on three paths for one house in foreclosure: the trustee
// sale, a cash investor offer, and an auction before the sale. Pure: the lead
// page card loads the rows. Internal estimate only.
//
// Rules this file enforces:
//   - Ranges, never one number. Every figure that is not on file is an
//     assumption, named as one, with what would replace it.
//   - What is owed not on file: no path shows a net, only the price before
//     debts and "depends on what is owed".
//   - A trustee sale surplus is never shown as likely. With clear equity the
//     likely figure is "not known", otherwise $0.
//   - The buyer's premium is paid by the buyer on top of the bid, so it is
//     never taken off the seller's side. Nobody's charges are shown here.
//   - The firm ratio is price against the county's appraisal (scoreboard.ts).
//     Its caveat is always shown, and a thin sample gives no auction figure.
//   - Recorded prices may be the bid or the bid plus the buyer's premium
//     (premium-basis.ts). Where they include it, it is taken out; where that
//     cannot be told, the low end is widened and the card says so.
//   - A sale date that has passed is said. Nothing is inferred from it.
//   - Nothing here changes a stored value, the ranking or the math sheet.
//   - A balance on file always wins. With none, the loan may be estimated from
//     the original deed of trust (loan-estimate.ts): that band already holds
//     the missed payments, it is labelled an estimate wherever it shows, and
//     when it cannot be worked out safely the debt stays unknown.

import { MIN_SALES_TO_RANK, SCOREBOARD_TYPE, SOLID_SALES, WEAKNESS, buildScoreboard, countyKey, pct, type ScoreFirm, type ScoreRow } from "@/lib/auction-firms/scoreboard"
import { basisCounts, likeWithLike, type PremiumBasis } from "@/lib/auction-firms/premium-basis"
import { loanEstimateFor } from "@/lib/loan-estimate"
import { loanFact, type BriefLead } from "@/lib/partner-brief"
import { PILOT_DEBT_LABEL, pilotReview } from "@/lib/pilot-review"

// ---- The assumptions, all in one place --------------------------------------

type Three = { low: number; likely: number; high: number }
/** Cash investors offer no more than this share of the fixed-up value, minus repairs. */
export const CASH_RULE = 0.7
/** Repairs are not on file: assumed as a share of the value. */
export const REPAIR_BAND: Three = { low: 0.05, likely: 0.1, high: 0.2 }
/** Ordinary seller closing costs (title, deed, tax proration) as a share of the price. */
export const CLOSING_BAND: Three = { low: 0.01, likely: 0.02, high: 0.03 }
/** A payoff in foreclosure runs above the scheduled balance (missed payments,
 *  late charges, the lender's legal costs). Applied to an estimated balance only. */
export const PAYOFF_OVER: Three = { low: 0, likely: 0.05, high: 0.1 }
/** Equity is "clear" when the worst case still leaves this share of the low
 *  value: about what the low end of an auction plus closing costs takes. */
export const CLEAR_EQUITY_SHARE = 0.2
/** Under this many decided local trustee sales there is no local picture,
 *  the same floor sale-results.ts uses before it shows a percentage. */
export const MIN_LOCAL_SALES = 10
/** An auction needs time to advertise. Under this many days it is said. */
export const CAMPAIGN_DAYS = 30

export const INTERNAL_NOTE = "Internal estimate for FALCO's own use. Ranges, not a quote, and not a figure to promise an owner."
export const TRUSTEE_PLAIN = "Most trustee sales produce no surplus for the owner. When the lender takes the house back, the owner receives nothing."
export const TRUSTEE_MECHANICS = "The owner is paid only if the winning bid is more than what is owed plus the trustee's sale costs."
export const DEPENDS = "Depends on what is owed"
export const NO_VALUE = "No value on file"
export const PREMIUM_NOTE = "The buyer pays the buyer's premium on top of the bid, so nothing is taken out of the seller's price for it."
/** Added to the verdict when what is owed is worked out from the original loan. */
export const LOAN_ESTIMATE_NOTE = "The loan balance here is an estimate worked out from the original loan, not a balance on file."
/** The premium allowed for at the low end when it cannot be told whether a
 *  firm's recorded prices include one. 10% is the common figure in this market. */
export const POSSIBLE_PREMIUM = 0.1
/** What the firm's recorded prices are taken to be, and what was done about
 *  it. The size of a premium is not printed here (nobody's charges are shown
 *  on this card): the effect on the figures is, and the firm page has the rest. */
export function deedPriceNote(name: string, median: number, basis: PremiumBasis | null | undefined): string {
  if (basis?.verdict === "includes" && basis.premium) return `${name}'s recorded prices appear to include the buyer's premium (${basisCounts(basis, false)}). The seller's side rests on the bid, so the auction figures use the recorded prices with the premium taken out: a median ${pct(median / (1 + basis.premium))} of the county's appraisal in place of ${pct(median)}.`
  if (basis?.verdict === "excludes") return `${name}'s recorded prices appear to be the bid, with no buyer's premium in them (${basisCounts(basis, false)}), so the ratio is used as it stands.`
  const why = basis ? `cannot be told (${basisCounts(basis, false)})` : "was not checked"
  const cut = share(1 - 1 / (1 + POSSIBLE_PREMIUM))
  return `Whether ${name}'s recorded prices include the buyer's premium ${why}. The likely and high auction figures use them as recorded. The low figure is cut by ${cut} in case they do. If they do, the likely and high figures are about ${cut} too high.`
}

// ---- Types -----------------------------------------------------------------

export type Known = "recorded" | "estimated" | "unknown"
export type Debt = {
  amount: number | null; status: Known; basis: string
  /** Set only when the loan was worked out from the original deed of trust.
   *  The band already holds the missed payments, so PAYOFF_OVER is not added. */
  band?: { low: number; likely: number; high: number }
  /** The assumptions behind that band, each a full sentence. */
  assumptions?: string[]
}
export type SimValue = {
  low: number | null; best: number | null; high: number | null
  confidence: "high" | "medium" | "low" | "none"
  check?: boolean; reason?: string
  /** False only when every figure behind the range is a county record. */
  bestIsEstimate?: boolean
}
export type FirmRatio = {
  name: string
  /** Where the sales are: "Davidson County" or "all counties". */
  scope: string
  /** House sales with a recorded price and a county appraisal. */
  compared: number
  median: number | null; q1: number | null; q3: number | null
  /** What the firm's recorded prices are, from every sale it has on file.
   *  Missing is treated as "cannot tell". The figures above are as recorded. */
  basis?: PremiumBasis | null
}
/** Decided trustee sales in the county from foreclosure_results. */
export type LocalSales = { lender: number; thirdParty: number; unclear: number }
export type SimInput = {
  value: SimValue
  loan: Debt
  /** Liens other than the loan. "unknown" means none is on file, which is not a title search. */
  liens: Debt
  /** The sale date the lead page shows: null when there is none or it is held. */
  saleDate: string | null
  /** The Central calendar day. */
  today: string
  county: string | null
  firm: FirmRatio | null
  /** null: the read failed or the table is not there yet. */
  localSales?: LocalSales | null
}

/** likely is null when it cannot be said. Nets can be negative: the price would not cover what is owed. */
export type Band = { low: number; likely: number | null; high: number }
export type PathKey = "trustee" | "cash" | "auction"
export type SimPath = {
  key: PathKey; title: string
  /** The price before debts and costs. Null when there is no figure to give. */
  gross: Band | null
  net: Band | null
  /** Shown in place of the net when there is none. */
  instead: string | null
  notes: string[]
}
export type Assumption = { text: string; kind: "recorded" | "estimate" | "assumption" | "sales"; replacedBy: string | null }
export type VerdictKey = "clear" | "thin" | "underwater" | "cannot_tell"
export const VERDICT: Record<VerdictKey, string> = {
  clear: "Clear equity: the figures on file put the value well above what is owed.",
  thin: "Thin equity: the figures on file leave little or nothing after what is owed and the cost of selling.",
  underwater: "Likely underwater: what is owed is likely more than the house would sell for.",
  cannot_tell: "Cannot tell: the figures on file do not settle whether there is equity.",
}
export type Simulation = {
  paths: SimPath[]
  owed: Band | null
  verdict: { key: VerdictKey; text: string }
  /** True when what is owed rests on a loan worked out from the original deed of trust. */
  loanWorkedOut: boolean
  weakest: string
  assumptions: Assumption[]
  /** Lines about the sale date. */
  timing: string[]
}

// ---- Small helpers ---------------------------------------------------------

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {})
const pos = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null)
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US")
const share = (v: number) => Math.round(v * 100) + "%"
const DAY = 86_400_000
const isoDay = (v: string | null | undefined) => (/^\d{4}-\d{2}-\d{2}/.test(v ?? "") ? v!.slice(0, 10) : null)
const longDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })

export function countyName(county: string | null | undefined): string | null {
  const words = (county ?? "").replace(/\bcounty\b/gi, "").trim().toLowerCase()
  return words ? `${words.replace(/\b[a-z]/g, (m) => m.toUpperCase())} County` : null
}

/** The card is for houses in foreclosure. Tax sales, probate and code cases run on other rules. */
export function appliesTo(distressType: string | null | undefined): boolean {
  return /FORECLOS|TRUSTEE|LIS_PENDENS|^SOT$|^NOD$|NOTICE_OF_DEFAULT/i.test((distressType ?? "").trim())
}

// ---- Inputs from what the lead page already holds --------------------------

/** What is owed, from the same loan reading the proof card uses. A stored
 *  balance is always an estimate; an original loan amount is never a balance.
 *  With no balance on file and `at` given, the loan is worked out from the
 *  original deed of trust when that can be done safely. `at.value` is the
 *  likely value, used only to refuse an amount that does not fit the house. */
export function debtsFor(lead: BriefLead, meta: Record<string, unknown> | null, at?: { today: string; value?: number | null }): { loan: Debt; liens: Debt } {
  const m = meta ?? {}
  const fact = loanFact(lead, { mortgage: { signal: obj(m.mortgage_signal), amortized: obj(m.mortgage_balance_amortized), rod: obj(m.rod_lookup) } })
  const worked = !fact.balance && at ? loanEstimateFor(lead.raw_payload, m, at) : null
  const nothing = fact.original
    ? `No balance on file. The original loan was ${money(fact.original.amount)} (${fact.original.basis}). That is what was borrowed, not what is owed`
    : "No loan balance on file"
  const loan: Debt = fact.balance
    ? { amount: fact.balance.amount, status: "estimated", basis: fact.balance.basis }
    : worked?.status === "estimated"
      ? { amount: worked.likely, status: "estimated", basis: worked.basis, band: { low: worked.low, likely: worked.likely, high: worked.high }, assumptions: worked.assumptions }
      // A refusal is said only when there was a loan to work from.
      : { amount: null, status: "unknown", basis: worked?.status === "unknown" && worked.original ? `${nothing}. No estimate was made: ${worked.reason}` : nothing }
  const other = (pilotReview(lead.raw_payload)?.economics.knownDebt ?? []).filter((d) => !/^mortgage_/.test(d.kind))
  const priced = other.filter((d) => d.amount != null && d.amount > 0), blank = other.length - priced.length
  const names = [...new Set(priced.map((d) => (PILOT_DEBT_LABEL[d.kind] ?? "Other debt").toLowerCase()))].join(", ")
  const tail = `${blank ? `. ${blank} more listed with no amount` : ""}. That is not a title search`
  const liens: Debt = priced.length
    ? { amount: priced.reduce((n, d) => n + d.amount!, 0), status: priced.every((d) => d.source) ? "recorded" : "estimated", basis: `From the reviewed card: ${names}${tail}` }
    : { amount: null, status: "unknown", basis: `None on file${tail}` }
  return { loan, liens }
}

/** The firm ratio the auction path uses: the top-ranked firm on the houses
 *  board. Its sales in the lead's county when that sample is solid, otherwise
 *  its sales in every county. Null when no firm has a comparable house sale.
 *  Firms are put in order on one price basis; the figures returned are the
 *  recorded ones, with the basis beside them for simulate() to apply. */
export function firmRatio(firms: ScoreFirm[], county: string | null | undefined): FirmRatio | null {
  let bases: Record<string, PremiumBasis> = {}
  const board = (c?: string) => {
    const filter = { type: SCOREBOARD_TYPE, county: c ?? null }
    const plain = buildScoreboard(firms, filter)
    const fair = likeWithLike((list: ScoreFirm[], premiums) => buildScoreboard(list, filter, premiums), firms)
    bases = fair.bases
    return fair.rows.map((r) => plain.find((p) => p.slug === r.slug) ?? r)
  }
  const pick = (r: ScoreRow, scope: string): FirmRatio => ({ name: r.name, scope, compared: r.compared, median: r.median, q1: r.q1, q3: r.q3, basis: bases[r.slug] ?? null })
  const where = countyName(county)
  const local = where && countyKey(county) ? board(county!).find((r) => r.rank != null && r.compared >= SOLID_SALES) : null
  if (local) return pick(local, where!)
  const all = board()
  const top = all.find((r) => r.rank != null) ?? all.find((r) => r.compared > 0)
  return top ? pick(top, "all counties") : null
}

/** Decided trustee sales from foreclosure_results rows. Two records proven by
 *  the same deed are one sale, as on the scorecard. Only the three sold
 *  outcomes count: "no_sale_recorded" and "unknown" are not sales to anyone. */
export function localSales(rows: { staging_id: string; outcome: string; evidence_ref: string | null }[]): LocalSales {
  const seen = new Map<string, string>()
  for (const r of rows) seen.set(r.evidence_ref || r.staging_id, r.outcome)
  const n = (o: string) => [...seen.values()].filter((x) => x === o).length
  return { lender: n("sold_lender"), thirdParty: n("sold_third_party"), unclear: n("sold_buyer_unclear") }
}

// ---- The simulation --------------------------------------------------------

export function simulate(input: SimInput): Simulation {
  const best = pos(input.value.best) ?? pos(input.value.low) ?? pos(input.value.high)
  const value = best == null ? null : { low: Math.min(pos(input.value.low) ?? best, best), likely: best, high: Math.max(pos(input.value.high) ?? best, best) }
  const where = countyName(input.county)
  const assumptions: Assumption[] = []
  const assume = (text: string, kind: Assumption["kind"], replacedBy: string | null = null) => { assumptions.push({ text, kind, replacedBy }) }

  // What is owed. Without a loan figure there is no net anywhere.
  const loanAmount = input.loan.status === "unknown" ? null : pos(input.loan.amount)
  const lienAmount = input.liens.status === "unknown" ? 0 : pos(input.liens.amount) ?? 0
  const over = input.loan.status === "estimated" ? PAYOFF_OVER : { low: 0, likely: 0, high: 0 }
  // A loan worked out from the original deed of trust brings its own band.
  const worked = loanAmount != null && input.loan.status === "estimated" && input.loan.band && pos(input.loan.band.low) && pos(input.loan.band.high) ? input.loan.band : null
  const owed: Three | null = loanAmount == null ? null
    : worked ? { low: worked.low + lienAmount, likely: loanAmount + lienAmount, high: worked.high + lienAmount }
    : { low: loanAmount * (1 + over.low) + lienAmount, likely: loanAmount * (1 + over.likely) + lienAmount, high: loanAmount * (1 + over.high) + lienAmount }

  if (value) {
    const span = value.high > value.low ? `${money(value.low)} to ${money(value.high)}, most likely ${money(value.likely)}` : money(value.likely)
    assume(`Value ${span}. ${input.value.reason || "Source not recorded"}.`, input.value.bestIsEstimate === false ? "recorded" : "estimate", "A recent appraisal or a broker's price opinion")
  } else assume(`${NO_VALUE}.`, "assumption", "A county appraisal or any value source")
  if (loanAmount == null) assume(`What is owed on the loan: not on file. ${input.loan.basis}.`, "assumption", "A payoff letter from the lender, or the amount printed in the sale notice")
  else if (worked) {
    assume(`Loan balance estimated at ${money(worked.low)} to ${money(worked.high)}, most likely ${money(loanAmount)}. ${input.loan.basis}.`, "estimate", "A payoff letter from the lender")
    for (const text of input.loan.assumptions ?? []) assume(text, "assumption", "A payoff letter from the lender, or the amount printed in the sale notice")
  } else if (input.loan.status === "estimated") {
    assume(`Loan balance ${money(loanAmount)}. ${input.loan.basis}.`, "estimate", "A payoff letter from the lender")
    assume(`The payoff is assumed to run ${share(PAYOFF_OVER.low)} to ${share(PAYOFF_OVER.high)} above that balance for missed payments and the lender's costs.`, "assumption", "A payoff letter from the lender")
  } else assume(`Loan payoff ${money(loanAmount)}. ${input.loan.basis}.`, "recorded")
  if (input.liens.status === "unknown") assume(`Other liens: ${input.liens.basis}. Any lien comes out of every figure here.`, "assumption", "A title search")
  else assume(`Other liens ${money(lienAmount)}. ${input.liens.basis}.`, input.liens.status === "recorded" ? "recorded" : "estimate", "A title search")

  // The sale date.
  const sale = isoDay(input.saleDate)
  const daysLeft = sale ? Math.round((Date.parse(`${sale}T00:00:00Z`) - Date.parse(`${input.today}T00:00:00Z`)) / DAY) : null
  const past = daysLeft != null && daysLeft < 0
  const timing = !sale ? ["No sale date is shown for this lead."]
    : past ? [`The sale date on file, ${longDay(sale)}, has passed. What happened is not recorded here. These figures apply only if the sale has not been held.`]
    : daysLeft! < CAMPAIGN_DAYS ? [`${daysLeft} day${daysLeft === 1 ? "" : "s"} to the sale date on file, ${longDay(sale)}. An auction needs time to advertise, so the sale would likely have to be postponed first.`]
    : [`${daysLeft} days to the sale date on file, ${longDay(sale)}.`]

  // Equity, from the value and what is owed only.
  const equity = value && owed ? { low: value.low - owed.high, likely: value.likely - owed.likely, high: value.high - owed.low } : null
  const shaky = input.value.check === true || input.value.confidence === "low"
  const key: VerdictKey = !equity ? "cannot_tell"
    : equity.likely < 0 ? "underwater"
    : equity.low >= CLEAR_EQUITY_SHARE * value!.low && !shaky ? "clear"
    : equity.low < 0 && shaky ? "cannot_tell"
    : "thin"

  // 1. Trustee sale.
  const local = input.localSales
  const decided = local ? local.lender + local.thirdParty + local.unclear : 0
  const localLine = local === undefined ? null
    : local === null ? "How local trustee sales ended: not available right now."
    : decided >= MIN_LOCAL_SALES ? `Of ${decided} ${where ?? "local"} trustee sales checked against a deed, ${local.lender} went to the lender or an association and ${local.thirdParty} to another bidder${local.unclear ? `, ${local.unclear} unclear` : ""}. Whether any paid the owner a surplus is not recorded.`
    : `No local data yet on how ${where ?? "local"} trustee sales end (${decided} checked against a deed so far).`
  const trustee: SimPath = { key: "trustee", title: "Trustee sale", gross: null, net: null, instead: null, notes: [TRUSTEE_PLAIN, TRUSTEE_MECHANICS] }
  if (!value) trustee.instead = NO_VALUE
  else if (!owed) { trustee.instead = DEPENDS; trustee.notes.push("The winning bid is not known in advance.") }
  else {
    const ceiling = Math.max(0, equity!.high)
    trustee.net = { low: 0, likely: key === "clear" ? null : 0, high: ceiling }
    trustee.notes.push(ceiling > 0
      ? `The high figure is a ceiling: a bidder paying the full high value, before the trustee's sale costs, which are not on file.${key === "clear" ? " A surplus is possible here, but its size depends on who bids." : ""}`
      : "Even a bid at the full high value would not cover what is owed.")
  }
  if (localLine) trustee.notes.push(localLine)
  assume("Trustee sale: the winning bid and the trustee's sale costs are not known in advance.", "assumption", "Recorded trustee sale prices set against the debt on each, which the results table does not hold yet")

  // 2. Cash investor offer.
  const cash: SimPath = { key: "cash", title: "Cash investor offer", gross: null, net: null, instead: null, notes: [] }
  if (!value) cash.instead = NO_VALUE
  else {
    cash.gross = { low: value.low * (CASH_RULE - REPAIR_BAND.high), likely: value.likely * (CASH_RULE - REPAIR_BAND.likely), high: value.high * (CASH_RULE - REPAIR_BAND.low) }
    cash.notes.push(`Cash investors usually offer no more than ${share(CASH_RULE)} of the fixed-up value, minus repairs.`, "The owner still pays off the loans out of the offer.")
    if (owed) cash.net = { low: cash.gross.low - owed.high, likely: cash.gross.likely! - owed.likely, high: cash.gross.high - owed.low }
    else cash.instead = DEPENDS
  }
  assume(`Repairs are not known. Assumed at ${share(REPAIR_BAND.low)} to ${share(REPAIR_BAND.high)} of the value, ${share(REPAIR_BAND.likely)} in the middle.`, "assumption", "A walkthrough or a contractor's bid")
  assume("The value on file stands in for the fixed-up value, and the investor is assumed to pay the closing costs.", "assumption", "A fixed-up value from nearby sales, or a written offer")

  // 3. Auction before the sale.
  const firm = input.firm
  const usable = !!firm && firm.compared >= MIN_SALES_TO_RANK && firm.median != null && firm.q1 != null && firm.q3 != null
  const auction: SimPath = { key: "auction", title: "Auction before the sale", gross: null, net: null, instead: null, notes: [] }
  if (!value) auction.instead = NO_VALUE
  else if (!usable) {
    auction.instead = firm && firm.compared > 0 ? "Sample too thin" : "No firm sales to go on"
    auction.notes.push(firm && firm.compared > 0
      ? `${firm.name} has ${firm.compared} comparable house sale${firm.compared === 1 ? "" : "s"}, under the ${MIN_SALES_TO_RANK} needed for a range.`
      : "No auction firm has a house sale checked against a deed.")
  } else {
    const f = firm!
    // Prices that include the premium are brought back to the bid. When that
    // cannot be told, only the low end allows for it. "Excludes" divides by 1.
    const off = 1 + (f.basis?.verdict === "includes" && f.basis.premium ? f.basis.premium : 0)
    const maybe = !f.basis || f.basis.verdict === "cannot_tell" ? 1 + POSSIBLE_PREMIUM : 1
    auction.gross = { low: value.low * f.q1! / off / maybe, likely: value.likely * f.median! / off, high: value.high * f.q3! / off }
    const after = { low: auction.gross.low * (1 - CLOSING_BAND.high), likely: auction.gross.likely! * (1 - CLOSING_BAND.likely), high: auction.gross.high * (1 - CLOSING_BAND.low) }
    if (owed) auction.net = { low: after.low - owed.high, likely: after.likely - owed.likely, high: after.high - owed.low }
    else auction.instead = DEPENDS
    auction.notes.push(PREMIUM_NOTE)
  }
  if (firm && firm.compared > 0 && firm.median != null) {
    const thin = firm.compared < SOLID_SALES
    assume(`${firm.name} house sales, ${firm.scope}: recorded price at a median ${pct(firm.median)} of the county's appraisal${firm.q1 != null && firm.q3 != null ? `, middle half ${pct(firm.q1)} to ${pct(firm.q3)}` : ""}, over ${firm.compared} sale${firm.compared === 1 ? "" : "s"}${thin ? " (thin sample)" : ""}. ${WEAKNESS}`, "sales",
      where && firm.scope !== where ? `${SOLID_SALES} or more deed-checked house sales by the firm in ${where}` : "More deed-checked sales, with the appraisal as of each auction date")
    if (usable) {
      assume(deedPriceNote(firm.name, firm.median, firm.basis), "assumption", "The firm's settlement statements, or its published bid prices beside each deed")
      if (input.value.bestIsEstimate !== false) assume("The ratio is measured against county appraisals. The value here is not all county figures, so the fit is looser.", "assumption", "The county's current appraisal for this parcel")
    }
  } else assume("No auction firm has a house sale checked against a deed, so there is no ratio to apply.", "assumption", "Deed-checked house sales for a firm")
  if (usable && value) assume(`Seller closing costs assumed at ${share(CLOSING_BAND.low)} to ${share(CLOSING_BAND.high)} of the price, ${share(CLOSING_BAND.likely)} in the middle.`, "assumption", "A title company's estimate")

  for (const p of [cash, auction]) if (p.net && p.net.likely != null && p.net.likely < 0) p.notes.push("The price would likely not cover what is owed, so this could not close unless the lender agreed to take less.")

  // The single weakest input, worst first.
  const weakest = !value ? "The value: none is on file."
    : !owed ? "What is owed: no loan balance is on file."
    : worked ? "What is owed: the loan balance is an estimate worked out from the original loan, with an assumed rate and assumed missed payments."
    : past ? "The sale date: the date on file has passed and what happened is not recorded."
    : shaky ? `The value: ${input.value.check ? "the figures on file disagree" : "low confidence"}${input.value.reason ? ` (${input.value.reason})` : ""}.`
    : !usable ? "The auction price: there are too few firm house sales to give a range."
    : input.loan.status === "estimated" ? "What is owed: the loan balance is an estimate, not a payoff."
    : input.liens.status === "unknown" ? "Other liens: none is on file, which is not the same as a title search."
    : firm!.compared < SOLID_SALES ? "The auction price: the firm's sample of house sales is thin."
    : "Repairs: the condition of the house is not on file."

  return { paths: [trustee, cash, auction], owed, verdict: { key, text: worked ? `${VERDICT[key]} ${LOAN_ESTIMATE_NOTE}` : VERDICT[key] }, loanWorkedOut: !!worked, weakest, assumptions, timing }
}
