// An estimate of what is owed on the loan being foreclosed, worked out from
// the original deed of trust when no balance is on file. Pure: it reads only
// fields the lead already holds and makes no lookup.
//
// Rules this file enforces:
//   - A band (low, likely, high), never one figure, with every assumption named.
//   - It refuses rather than guesses. No amount, no date, a date in the future,
//     more than one open loan, a loan past its term, a credit line, or an
//     amount that does not fit the value: each returns "unknown" with the reason.
//   - A loan in foreclosure has missed payments, so every figure in the band
//     is at or above the on-schedule balance.
//   - It never replaces a balance that is on file. The caller decides that.

// ---- The assumptions, all in one place --------------------------------------

/** The national average rate on a 30-year fixed loan for each year, in percent.
 *  ASSUMPTION, not a fact about any one loan. The figures are the Freddie Mac
 *  Primary Mortgage Market Survey annual averages, copied from the table the
 *  bots already use (falco-distress-bots src/enrichment/lien_stack.py). They
 *  were not fetched again for this file. Years from 2024 on are left out on
 *  purpose: the bots hold a guess for them, so those years get WIDE_RATE. */
export const YEAR_AVG_30Y: Record<number, number> = {
  1995: 7.93, 1996: 7.81, 1997: 7.6, 1998: 6.94, 1999: 7.44, 2000: 8.05, 2001: 6.97, 2002: 6.54, 2003: 5.83, 2004: 5.84,
  2005: 5.87, 2006: 6.41, 2007: 6.34, 2008: 6.03, 2009: 5.04, 2010: 4.69, 2011: 4.45, 2012: 3.66, 2013: 3.98, 2014: 4.17,
  2015: 3.85, 2016: 3.65, 2017: 3.99, 2018: 4.54, 2019: 3.94, 2020: 3.11, 2021: 2.96, 2022: 5.34, 2023: 6.81,
}
/** Points below and above the yearly average. ASSUMPTION with no data behind
 *  it: one loan can sit well off the average (points paid, credit, loan type,
 *  the month it closed), and loans that end in foreclosure lean high. */
export const RATE_BELOW = 1
export const RATE_ABOVE = 1.5
/** Used when no yearly average is held. ASSUMPTION, deliberately wide, not sourced. */
export const WIDE_RATE = { low: 5, likely: 7, high: 9 }
/** A recorded rate outside this range is treated as a bad read and not used. */
export const RATE_SANE = { min: 1, max: 20 }
/** Assumed when the term is not on file. */
export const DEFAULT_TERM_MONTHS = 360
/** Months of payments assumed missed. ASSUMPTION. The low end is the 120 days
 *  a borrower must be behind before a servicer may start a foreclosure
 *  (12 CFR 1024.41(f)). The middle matches the 12 months the bots assume. */
export const MISSED_MONTHS = { low: 4, likely: 12, high: 24 }
/** Late charges and the lender's legal costs, as a share of the balance.
 *  ASSUMPTION. The middle matches the 5% the bots assume. */
export const DEFAULT_COSTS = { low: 0, likely: 0.05, high: 0.1 }
/** Under this many months old a loan cannot yet be in foreclosure, so the
 *  date on file is not the date of the loan. */
export const MIN_AGE_MONTHS = MISSED_MONTHS.low
/** An original amount under this, or under MIN_VALUE_SHARE of the value, is a
 *  small lien and not the loan behind a foreclosure (the bots' own floors). */
export const MIN_AMOUNT = 10_000
export const MIN_VALUE_SHARE = 0.05
/** An original loan above this share of today's value does not fit the house. */
export const MAX_VALUE_SHARE = 1.5
/** Two records are the same loan when the amounts are this close and the dates
 *  are within SAME_LOAN_DAYS (a signing date and a recording date differ). */
export const SAME_LOAN_AMOUNT = 0.01
export const SAME_LOAN_DAYS = 60

// ---- Types -----------------------------------------------------------------

export type LoanRecord = {
  amount: number
  /** ISO day the loan was signed or recorded. Null when none is on file. */
  date: string | null
  /** Where it was read, in plain words. */
  source: string
  /** Percent, only when the record itself carries one. */
  ratePct?: number | null
  termMonths?: number | null
  loanType?: string | null
  lender?: string | null
  /** A release is recorded against it. */
  released?: boolean
}
export type LoanEstimate =
  | { status: "estimated"; low: number; likely: number; high: number
      /** The on-schedule balance today at the middle rate, before missed payments. */
      scheduled: number
      original: { amount: number; date: string; source: string }
      ratePct: { low: number; likely: number; high: number; recorded: boolean }
      termMonths: number
      /** One sentence on what the estimate is built from. No full stop at the end. */
      basis: string
      assumptions: string[] }
  | { status: "unknown"; reason: string; original: { amount: number; date: string | null; source: string } | null }

// ---- Small helpers ---------------------------------------------------------

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {})
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : [])
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "")
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[$,\s]/g, "")) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US")
const pct = (n: number) => `${Math.round(n * 100) / 100}%`
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
const iso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return y >= 1900 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null
}

/** A day as the bots write it: 2019-10-03, 10/3/2019 or October 3, 2019. A bare year is not a day. */
export function loanDay(v: unknown): string | null {
  const s = str(v)
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s)
  if (m) return iso(+m[3], +m[1], +m[2])
  m = /^([A-Za-z]+)\.? (\d{1,2}),? (\d{4})$/.exec(s)
  const month = m ? MONTHS.findIndex((name) => name.startsWith(m![1].toLowerCase()) && m![1].length >= 3) : -1
  return m && month >= 0 ? iso(+m[3], month + 1, +m[2]) : null
}
const shortDay = (day: string) => `${MONTHS[+day.slice(5, 7) - 1].replace(/^./, (c) => c.toUpperCase()).slice(0, 3)} ${+day.slice(8, 10)}, ${day.slice(0, 4)}`
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000
/** Whole months from one day to another. Negative when the second is earlier. */
export function monthsBetween(from: string, to: string): number {
  const months = (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7))
  return +to.slice(8, 10) < +from.slice(8, 10) ? months - 1 : months
}

// ---- The math --------------------------------------------------------------

/** What is left on a fixed-rate loan after a number of monthly payments made on time. */
export function scheduledBalance(amount: number, ratePct: number, termMonths: number, paidMonths: number): number {
  const paid = Math.min(Math.max(0, Math.floor(paidMonths)), termMonths)
  const r = ratePct / 100 / 12
  if (r === 0) return amount * (1 - paid / termMonths)
  const all = Math.pow(1 + r, termMonths), sofar = Math.pow(1 + r, paid)
  const payment = (amount * r * all) / (all - 1)
  return Math.max(0, amount * sofar - (payment * (sofar - 1)) / r)
}

/** What is owed once payments stopped: the balance at the last payment made,
 *  the interest that has built up since, and the lender's costs. */
export function owedInDefault(amount: number, ratePct: number, termMonths: number, elapsedMonths: number, missedMonths: number, costs: number): number {
  const missed = Math.min(missedMonths, elapsedMonths)
  const balance = scheduledBalance(amount, ratePct, termMonths, elapsedMonths - missed)
  return balance * (1 + (ratePct / 100 / 12) * missed + costs)
}

/** The assumed rate band for a loan made in a year. */
export function rateBand(year: number): { low: number; likely: number; high: number; sourced: boolean } {
  const avg = YEAR_AVG_30Y[year]
  return avg == null ? { ...WIDE_RATE, sourced: false }
    : { low: Math.max(RATE_SANE.min, Math.round((avg - RATE_BELOW) * 100) / 100), likely: avg, high: Math.round((avg + RATE_ABOVE) * 100) / 100, sourced: true }
}

// ---- Reading the loans a lead already holds --------------------------------

/** True when only a statistical loan match is on file (a federal disclosure
 *  record matched by area, year and size). That is not a deed of trust. */
export function onlyStatisticalMatch(meta: unknown): boolean {
  return str(obj(obj(meta).mortgage_signal).source) === "hmda_match"
}

/** Every original loan the lead holds, as the bots wrote it. Nothing is
 *  filtered here except entries with no amount. */
export function loansOnFile(rawPayload: unknown, meta: unknown): LoanRecord[] {
  const raw = obj(rawPayload), m = obj(meta), out: LoanRecord[] = []
  const add = (amount: unknown, date: unknown, source: string, more: Partial<LoanRecord> = {}) => {
    const a = num(amount)
    if (a != null) out.push({ amount: a, date: loanDay(date), source, ...more })
  }
  // The reviewed card. Only an entry read from the Register carries the date
  // of the loan: a notice entry is dated the day the notice was published.
  for (const d of list(obj(obj(raw.pilot_review).economics).known_debt)) {
    if (str(d.kind) !== "mortgage_original") continue
    const label = str(obj(d.source).label)
    add(d.amount, /deed of trust|register of deeds/i.test(label) && !/notice/i.test(label) ? d.as_of : null, label || "Reviewed card")
  }
  const loan = obj(raw.loan)
  add(loan.original_amount, loan.loan_date, "Register of Deeds index")
  add(obj(raw.extracted).original_principal, obj(raw.structured).trust_date, "Published sale notice")
  const details = obj(raw.mortgage_details)
  add(details.original_principal_value, details.dot_date, "Published sale notice", { lender: str(details.lender) || null })
  add(raw.original_principal, raw.trust_date, "Published sale notice")
  for (const l of list(obj(obj(raw.lien_check).stack).liens)) {
    const type = str(l.type)
    if (type !== "DOT" && type !== "HELOC") continue
    add(l.original_amount, l.recorded, "Register of Deeds index", { loanType: type === "HELOC" ? "credit line" : null, lender: str(l.lender) || null, released: str(l.status) === "released" })
  }
  // The rate stored beside a Register lookup is the bots' own assumed average, so it is not read as recorded.
  const rod = obj(m.rod_lookup)
  add(rod.original_principal, rod.document_date, "Register of Deeds record", { lender: str(rod.lender) || null })
  const sig = obj(m.mortgage_signal)
  if (str(sig.source) !== "hmda_match") add(sig.original_principal, sig.document_date ?? sig.dot_date, str(sig.source) === "ustitlesearch_rod" ? "Register of Deeds record" : "Published sale notice")
  const vendor = obj(m.realestateapi_property)
  for (const l of str(vendor.outcome) === "hit" ? list(vendor.loans) : []) {
    const recorded = loanDay(l.recorded), matures = loanDay(l.maturity), term = num(l.term), unit = str(l.term_type)
    const termMonths = term != null && /year/i.test(unit) ? term * 12 : term != null && /month/i.test(unit) ? term
      : recorded && matures ? monthsBetween(recorded, matures) : null
    add(l.amount, l.recorded, "Property data record of the recorded loan", { ratePct: num(l.rate_pct), termMonths, loanType: str(l.loan_type) || null, lender: str(l.lender) || null })
  }
  return out
}

const sameLoan = (a: LoanRecord, b: LoanRecord) => Math.abs(a.amount - b.amount) <= SAME_LOAN_AMOUNT * Math.max(a.amount, b.amount)
  && (!a.date || !b.date || Math.abs(dayNumber(a.date) - dayNumber(b.date)) <= SAME_LOAN_DAYS)

/** The same loan read from two places becomes one record, keeping every detail either holds. */
export function distinctLoans(records: LoanRecord[]): LoanRecord[] {
  const out: LoanRecord[] = []
  // Dated records first, so an undated copy joins the dated one.
  for (const r of [...records].sort((a, b) => Number(!a.date) - Number(!b.date))) {
    const i = out.findIndex((o) => sameLoan(o, r))
    if (i < 0) { out.push({ ...r }); continue }
    const o = out[i]
    out[i] = { ...o, date: o.date ?? r.date, ratePct: o.ratePct ?? r.ratePct, termMonths: o.termMonths ?? r.termMonths, loanType: o.loanType ?? r.loanType,
      lender: o.lender ?? r.lender, released: o.released || r.released }
  }
  return out
}

// ---- The estimate ----------------------------------------------------------

const NO_SCHEDULE = /heloc|line of credit|credit line|revolving|reverse|construction|balloon|interest.only/i

/** The estimate, or "unknown" with the reason. `value` is the house's likely
 *  value when one is on file: it is used only to refuse an amount that does not fit. */
export function estimateLoan(records: LoanRecord[], at: { today: string; value?: number | null; statisticalOnly?: boolean }): LoanEstimate {
  const refuse = (reason: string, r: LoanRecord | null = null): LoanEstimate => ({ status: "unknown", reason, original: r ? { amount: r.amount, date: r.date, source: r.source } : null })
  const all = distinctLoans(records)
  const open = all.filter((r) => !r.released)
  if (!all.length) return refuse(at.statisticalOnly ? "only a statistical loan match is on file, not a recorded deed of trust" : "no original loan amount is on file")
  if (!open.length) return refuse("a release is recorded against the only loan on file", all[0])
  if (open.length > 1) return refuse(`${open.length} different loans are on file and the records do not say which one is being foreclosed or whether the others were paid off`)
  const loan = open[0]
  if (!loan.date) return refuse("the date of the loan is not on file", loan)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(at.today)) return refuse("today's date was not given", loan)
  if (loan.date > at.today) return refuse(`the loan date on file, ${shortDay(loan.date)}, is in the future`, loan)
  if (loan.loanType && NO_SCHEDULE.test(loan.loanType)) return refuse(`the loan on file is a ${loan.loanType.toLowerCase()}, which has no fixed payment schedule`, loan)
  const elapsed = monthsBetween(loan.date, at.today)
  if (elapsed < MIN_AGE_MONTHS) return refuse(`the loan date on file, ${shortDay(loan.date)}, is too recent for that loan to be in foreclosure`, loan)
  const term = loan.termMonths != null && loan.termMonths >= 60 && loan.termMonths <= 480 ? Math.round(loan.termMonths) : null
  const termMonths = term ?? DEFAULT_TERM_MONTHS
  if (elapsed >= termMonths) return refuse(`the loan on file, dated ${shortDay(loan.date)}, is past its ${termMonths / 12}-year term and looks paid off, so it is likely not the loan being foreclosed`, loan)
  if (loan.amount < MIN_AMOUNT) return refuse(`the original amount on file, ${money(loan.amount)}, is too small to be the loan behind a foreclosure`, loan)
  const value = typeof at.value === "number" && Number.isFinite(at.value) && at.value > 0 ? at.value : null
  if (value != null && loan.amount < MIN_VALUE_SHARE * value) return refuse(`the original amount on file, ${money(loan.amount)}, is under ${MIN_VALUE_SHARE * 100}% of the value, so it is likely a small lien and not the main loan`, loan)
  if (value != null && loan.amount > MAX_VALUE_SHARE * value) return refuse(`the original amount on file, ${money(loan.amount)}, is more than ${MAX_VALUE_SHARE * 100}% of the value, so the loan or the value may belong to another property`, loan)

  const year = +loan.date.slice(0, 4)
  const recorded = loan.ratePct != null && loan.ratePct >= RATE_SANE.min && loan.ratePct <= RATE_SANE.max ? loan.ratePct : null
  const band = rateBand(year)
  const rate = recorded != null ? { low: recorded, likely: recorded, high: recorded, recorded: true } : { low: band.low, likely: band.likely, high: band.high, recorded: false }
  const owed = (k: "low" | "likely" | "high") => owedInDefault(loan.amount, rate[k], termMonths, elapsed, MISSED_MONTHS[k], DEFAULT_COSTS[k])
  const figures = [owed("low"), owed("likely"), owed("high")].sort((a, b) => a - b)

  const assumptions = [
    recorded != null ? `Interest rate ${pct(recorded)}, as the loan record gives it.`
      : band.sourced ? `Interest rate not on file. Assumed ${pct(rate.low)} to ${pct(rate.high)}, ${pct(rate.likely)} in the middle: the national average 30-year rate for ${year}, less ${RATE_BELOW} point to plus ${RATE_ABOVE} points.`
      : `Interest rate not on file, and no yearly average is held for ${year}. A wide band of ${pct(rate.low)} to ${pct(rate.high)} is assumed.`,
    term != null ? `A ${Math.round((termMonths / 12) * 10) / 10}-year term, as the loan record gives it, at a fixed rate with level monthly payments.`
      : `Term not on file. A ${DEFAULT_TERM_MONTHS / 12}-year loan at a fixed rate is assumed. A shorter term would mean less is owed, and an adjustable rate could mean more or less.`,
    `Missed payments are not on file. Assumed ${MISSED_MONTHS.low} to ${MISSED_MONTHS.high} months unpaid, ${MISSED_MONTHS.likely} in the middle, with the unpaid interest added.`,
    `Late charges and the lender's legal costs are assumed at ${DEFAULT_COSTS.low * 100}% to ${DEFAULT_COSTS.high * 100}% of the balance, ${DEFAULT_COSTS.likely * 100}% in the middle.`,
    "No loan modification, later loan or release was looked for beyond what is on file. Any of them would change what is owed.",
    ...(all.length > open.length ? ["Another loan on file has a recorded release and is left out."] : []),
  ]
  return {
    status: "estimated", low: figures[0], likely: figures[1], high: figures[2],
    scheduled: scheduledBalance(loan.amount, rate.likely, termMonths, elapsed),
    original: { amount: loan.amount, date: loan.date, source: loan.source }, ratePct: rate, termMonths,
    basis: `Worked out from the original loan of ${money(loan.amount)} dated ${shortDay(loan.date)} (${loan.source}). Not a payoff`,
    assumptions,
  }
}

/** The whole reading for one lead. */
export function loanEstimateFor(rawPayload: unknown, meta: unknown, at: { today: string; value?: number | null }): LoanEstimate {
  return estimateLoan(loansOnFile(rawPayload, meta), { ...at, statisticalOnly: onlyStatisticalMatch(meta) })
}
