// Today's five: which leads are most worth the operator's time today, why,
// what is weakest about each, and the one next step. Pure: the reads are in
// autopilot-server.ts, which feeds these functions the ranked rows the lead
// list already loads and the facts the lead page already shows.
//
// Rules this file enforces:
//   - A record that is rejected, held, research only, elapsed, in bankruptcy,
//     closed, opted out, or past its sale date is never picked. Neither is a
//     record whose checks could not be read.
//   - One entry per house. A hold on one record of a house holds every record
//     of that house. Opt-outs are asked per house (house-opt-outs.ts) for the
//     leads about to be shown, just before the call gate is asked.
//   - A check that cannot be read stops the page. It never shortens the list.
//   - The list is never padded. Fewer than five says why, by count.
//   - A lead the operator marked a wrong pick today is set aside for the rest
//     of that day and the next lead that clears every check takes its place.
//     It still has to clear every check to be shown as set aside.
//   - The candidates that clear the slow checks are worked out once a day and
//     kept (today-snapshot.ts). A lead read back from there is shown only
//     after its record, its holds, the opt-outs and the call gate are read
//     again on that page load. Nothing kept ever clears a lead.
//   - Every sentence is built from fixed phrases and facts on file. Nothing
//     here is written by a model, and nothing here sends, dials or mails.

import { debtsFor, firmRatio, simulate } from "@/lib/net-to-seller"
import { SCOREBOARD_TYPE, buildScoreboard, compareFirmsInCounty, standingLine, type ScoreFirm } from "@/lib/auction-firms/scoreboard"
import { likeWithLike } from "@/lib/auction-firms/premium-basis"
import type { Fact } from "@/lib/lead-proof"
import type { BriefLead } from "@/lib/partner-brief"
import type { ValueRange } from "@/lib/value-range"

// ---- The thresholds, all in one place ---------------------------------------

/** How many leads the page shows at most. */
export const MAX_PICKS = 5
/** How many ranked candidates get their details read. Bounds the page's reads. */
export const POOL_SIZE = 40
/** The window a sale date is best worked in, in days from today. Under the
 *  low end there is too little time left to reach the owner, hand the house to
 *  a firm and advertise an auction. Past the high end the date is far enough
 *  off that it often moves and the owner is rarely ready to decide. */
export const ACT_MIN_DAYS = 10
export const ACT_MAX_DAYS = 60
/** A lead with a logged call or note this recently is left alone, unless its
 *  follow-up date has come. */
export const WORKED_DAYS = 7
/** A notice not seen on its source for longer than this is worth pulling again.
 *  The same age the Sunday call sheet calls stale. */
export const NOTICE_SEEN_DAYS = 14
/** How many leads at a time are asked about opt-outs. That read searches every
 *  record of each address, so it is made only for the leads next in line. */
export const OPT_OUT_BATCH = 10

// ---- Types -----------------------------------------------------------------

export type Reason = "rejected" | "opt_out" | "hold" | "research" | "elapsed" | "bankruptcy" | "sale_passed" | "closed" | "worked" | "wrong_pick"
  | "same_house" | "unchecked" | "not_reached" | "lower"
/** In the order the page lists them. */
export const REASON_LABEL: Record<Reason, string> = {
  opt_out: "Opted out or do not contact",
  hold: "On hold",
  research: "Research only",
  bankruptcy: "Bankruptcy: owner contact is held",
  rejected: "Rejected record",
  elapsed: "Advertised sale date elapsed",
  sale_passed: "Sale date has passed",
  closed: "Already closed",
  worked: "Worked in the last " + WORKED_DAYS + " days, or its follow-up date has not come",
  wrong_pick: "Marked a wrong pick today",
  same_house: "Another record of a house already counted",
  unchecked: "Could not be checked right now",
  not_reached: "Not checked today: below the first " + POOL_SIZE + " candidates",
  lower: "Cleared the hold and proof checks, not needed today",
}

export type OwnerBasis = "county" | "notice" | "unconfirmed" | "missing"
export type ValueFacts = Pick<ValueRange, "low" | "high" | "best" | "sources" | "check" | "reason">

/** What the ranked list row says. Enough to decide who gets a closer look. */
export type RowFacts = {
  id: string; rank: number
  /** The property key (same-property.ts), or null when the address has no house number. */
  houseKey: string | null
  fitLabel: string; distressType: string | null
  /** The sale date the lead page would show. Null for a code case, which has none. */
  saleDate: string | null
  status: string | null
  /** The latest logged call or note. */
  lastWorkedAt: string | null
  followUpAt: string | null
}
/** What the closer look found. */
export type Detail = {
  rejected: boolean
  /** Why owner contact is on hold, or null. */
  hold: string | null
  research: boolean
  elapsed: boolean
  owner: OwnerBasis
  addressConfirmed: boolean
  /** Why the sale date needs the notice pulled, or null. */
  saleDoubt: string | null
  value: ValueFacts
  loanOnFile: boolean
  hasPhone: boolean
  routed: { firmName: string; outcome: string | null } | null
}
export type Candidate = RowFacts & { detail: Detail | null }
export type Passed = { id: string; reason: Reason }
export type Qualified = Candidate & { detail: Detail; days: number | null; followUpDue: boolean }

export type ActionKey = "confirm_owner" | "confirm_address" | "pull_notice" | "check_value" | "follow_firm" | "call_owner" | "route_firm"
export const ACTION_LABEL: Record<ActionKey, string> = {
  confirm_owner: "Confirm the owner",
  confirm_address: "Confirm the address",
  pull_notice: "Pull the notice",
  check_value: "Check the value",
  follow_firm: "Follow up with the firm",
  call_owner: "Call the owner",
  route_firm: "Route to a firm",
}
/** What the opt-out records and the call gate (crm-call-target.ts) said about a lead that cleared every other check. */
export type CallCheck =
  /** `now`: the lead as it stands on this load, when it was read back from the kept list and read again. */
  | { ok: true; canCall: boolean; now?: Qualified }
  | { ok: false; reason: Reason }
/** What decided a card, in buckets, so a verdict on the pick (today-feedback.ts) can be read later without working them out again. */
export const SALE_WINDOWS = ["in_window", "later", "none", "too_close"] as const
export const PROOF_LEVELS = ["owner_and_address", "owner_only", "address_only", "neither"] as const
export const VALUE_FLAGS = ["sound", "flagged", "none"] as const
export type CardFacts = { saleWindow: (typeof SALE_WINDOWS)[number]; proof: (typeof PROOF_LEVELS)[number]; value: (typeof VALUE_FLAGS)[number] }
export type Pick_ = { id: string; rank: number; days: number | null; reason: string; weakest: string; action: ActionKey; actionLabel: string; canCall: boolean; facts: CardFacts }

// ---- Dates -----------------------------------------------------------------

const DAY = 86_400_000
const central = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" })
/** The Central calendar day of an instant. A plain date stays as it is. */
export function centralDay(v: Date | string): string {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const t = typeof v === "string" ? new Date(v) : v
  return Number.isNaN(t.getTime()) ? "" : central.format(t)
}
/** Whole days from one calendar day to another. Null when either is not a date. */
export function daysBetween(from: string, to: string | null): number | null {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`), b = Date.parse(`${(to ?? "").slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((b - a) / DAY)
}

// ---- Who is left out --------------------------------------------------------

/** 0: a sale inside the window. 1: a sale further off. 2: no sale date on
 *  file. 3: a sale too close to act on. Lower is worked first. */
export function saleTier(days: number | null): 0 | 1 | 2 | 3 {
  if (days == null) return 2
  if (days < ACT_MIN_DAYS) return 3
  return days <= ACT_MAX_DAYS ? 0 : 1
}

const bankruptcy = (r: Pick<RowFacts, "fitLabel" | "distressType">) => /^bankruptcy/i.test(r.fitLabel.trim()) || /^(BANKRUPTCY|BK_)/i.test((r.distressType ?? "").trim())

/** True when a follow-up date is on file and it is today or earlier. */
export function followUpDue(r: Pick<RowFacts, "followUpAt">, today: string): boolean {
  const due = r.followUpAt ? centralDay(r.followUpAt) : ""
  return !!due && due <= today
}

/** Why the list row alone rules a lead out, or null. */
export function rowExclusion(r: RowFacts, today: string, now: Date): Reason | null {
  if (bankruptcy(r)) return "bankruptcy"
  const days = daysBetween(today, r.saleDate)
  if (days != null && days < 0) return "sale_passed"
  if (r.status === "closed_lost" || r.status === "closed_won") return "closed"
  // A follow-up date decides alone: out until that day, back in from it.
  if (r.followUpAt && centralDay(r.followUpAt)) return followUpDue(r, today) ? null : "worked"
  const worked = r.lastWorkedAt ? Date.parse(r.lastWorkedAt) : NaN
  if (!Number.isNaN(worked) && now.getTime() - worked < WORKED_DAYS * DAY) return "worked"
  return null
}

/** Why the closer look rules a lead out, or null. */
export function detailExclusion(d: Detail): Reason | null {
  if (d.rejected) return "rejected"
  if (d.elapsed) return "elapsed"
  if (d.research) return "research"
  if (d.hold) return "hold"
  return null
}

/** Why a candidate may not be picked, or null: the closer look first, then the list row. */
export function exclusion(c: Candidate, today: string, now: Date): Reason | null {
  return !c.detail ? "unchecked" : detailExclusion(c.detail) ?? rowExclusion(c, today, now)
}

/** The candidates worth a closer look: everyone the row does not rule out,
 *  sale window first and then rank, cut at `size`. */
export function shortlist<T extends RowFacts>(rows: T[], today: string, now: Date, size = POOL_SIZE): { pool: T[]; passed: Passed[] } {
  const passed: Passed[] = [], keep: T[] = []
  for (const r of rows) {
    const why = rowExclusion(r, today, now)
    if (why) passed.push({ id: r.id, reason: why }); else keep.push(r)
  }
  const tier = (r: T) => saleTier(daysBetween(today, r.saleDate))
  keep.sort((a, b) => tier(a) - tier(b) || a.rank - b.rank || a.id.localeCompare(b.id))
  for (const r of keep.slice(size)) passed.push({ id: r.id, reason: "not_reached" })
  return { pool: keep.slice(0, size), passed }
}

const proven = (d: Detail) => d.owner === "county" && d.addressConfirmed
const valueSound = (d: Detail) => d.value.sources > 0 && !d.value.check

/** The three things the order below turns on, as buckets. */
export function cardFacts(d: Detail, days: number | null): CardFacts {
  const owner = d.owner === "county"
  return {
    saleWindow: SALE_WINDOWS[saleTier(days)],
    proof: owner && d.addressConfirmed ? "owner_and_address" : owner ? "owner_only" : d.addressConfirmed ? "address_only" : "neither",
    value: !d.value.sources ? "none" : d.value.check ? "flagged" : "sound",
  }
}

/** Everyone who clears every check, best first, one per house. The order:
 *  sale window, then proof (owner and address confirmed), then a value that is
 *  on file and not flagged, then rank. */
export function rankPool(pool: Candidate[], today: string, now: Date): { qualified: Qualified[]; passed: Passed[] } {
  const passed: Passed[] = [], clear: Qualified[] = []
  const held = new Map<string, Reason>()
  for (const c of pool) {
    const why = exclusion(c, today, now)
    if (why) {
      passed.push({ id: c.id, reason: why })
      if (c.houseKey && why === "hold") held.set(c.houseKey, why)
    } else clear.push({ ...c, detail: c.detail!, days: daysBetween(today, c.saleDate), followUpDue: followUpDue(c, today) })
  }
  clear.sort((a, b) => saleTier(a.days) - saleTier(b.days) || Number(proven(b.detail)) - Number(proven(a.detail))
    || Number(valueSound(b.detail)) - Number(valueSound(a.detail)) || a.rank - b.rank || a.id.localeCompare(b.id))
  const seen = new Set<string>(), qualified: Qualified[] = []
  for (const c of clear) {
    const other = c.houseKey ? held.get(c.houseKey) : undefined
    if (other) passed.push({ id: c.id, reason: other })
    else if (c.houseKey && seen.has(c.houseKey)) passed.push({ id: c.id, reason: "same_house" })
    else { if (c.houseKey) seen.add(c.houseKey); qualified.push(c) }
  }
  return { qualified, passed }
}

// ---- The words on each card -------------------------------------------------

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US")
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function valuePhrase(v: ValueFacts): string {
  if (!v.sources || v.best == null) return "no value on file"
  const span = v.low != null && v.high != null && v.high > v.low ? `${money(v.low)} to ${money(v.high)}` : money(v.best)
  return `value ${span} from ${plural(v.sources, "source")}${v.check ? " that disagree" : ""}`
}
const OWNER_PHRASE: Record<OwnerBasis, string> = {
  county: "owner confirmed by county record", notice: "owner named in the notice only", unconfirmed: "owner not confirmed", missing: "no owner on file",
}
const OWNER_WEAK: Record<Exclude<OwnerBasis, "county">, string> = {
  notice: "The owner's name comes from the notice only. No county record confirms it.",
  unconfirmed: "No county record confirms the owner.",
  missing: "No owner is on file.",
}

/** One sentence: why this lead, from fixed phrases and the facts on file. */
export function reasonLine(q: Qualified): string {
  const sale = q.days == null ? "no sale date on file" : q.days === 0 ? "sale today" : q.days === 1 ? "sale tomorrow" : `sale in ${q.days} days`
  const text = [q.followUpDue ? "follow-up due" : "", sale, OWNER_PHRASE[q.detail.owner], valuePhrase(q.detail.value)].filter(Boolean).join(", ")
  return text.charAt(0).toUpperCase() + text.slice(1) + "."
}

/** The weakest fact and the one next step, chosen by what is missing. The
 *  first gap wins: owner, address, sale date, value. With no gap the step is
 *  the firm follow-up, the call (only when the call gate allows it), or routing. */
export function nextStep(d: Detail, canCall: boolean): { weakest: string; action: ActionKey } {
  if (d.owner !== "county") return { weakest: OWNER_WEAK[d.owner], action: "confirm_owner" }
  if (!d.addressConfirmed) return { weakest: "The address is not backed by the notice text or a county record.", action: "confirm_address" }
  if (d.saleDoubt) return { weakest: d.saleDoubt, action: "pull_notice" }
  if (!d.value.sources) return { weakest: "No value is on file.", action: "check_value" }
  if (d.value.check) return { weakest: `The value figures disagree. ${d.value.reason}.`, action: "check_value" }
  const soft = d.value.sources === 1 ? "The value rests on one source."
    : !d.loanOnFile ? "No loan balance is on file, so equity is unknown."
    : !d.hasPhone ? "No phone is on file."
    : "The loan balance is an estimate, not a payoff."
  if (d.routed && (d.routed.outcome == null || d.routed.outcome === "accepted")) return { weakest: soft, action: "follow_firm" }
  return { weakest: soft, action: canCall ? "call_owner" : "route_firm" }
}

/** Walks the qualified list in order and asks `verify` (opt-outs, then the call
 *  gate) about each one until `max` stand. A lead it holds is dropped and the
 *  next one takes its place. A `verify` that throws stops the whole walk: the
 *  caller must then show nothing.
 *  A lead in `setAside` (marked a wrong pick today) goes through the same
 *  `verify` and then to `aside`, not to the picks, so the next lead in line
 *  takes its place. It never counts toward `max`. */
export async function pickVerified(qualified: Qualified[], verify: (id: string) => Promise<CallCheck>, max = MAX_PICKS, setAside: ReadonlySet<string> = new Set()): Promise<{ picks: Pick_[]; aside: Pick_[]; passed: Passed[] }> {
  const picks: Pick_[] = [], aside: Pick_[] = [], passed: Passed[] = []
  for (const q of qualified) {
    const wrong = setAside.has(q.id)
    if (!wrong && picks.length >= max) { passed.push({ id: q.id, reason: "lower" }); continue }
    const check = await verify(q.id)
    if (!check.ok) { passed.push({ id: q.id, reason: check.reason }); continue }
    const live = check.now ?? q
    const step = nextStep(live.detail, check.canCall)
    const pick: Pick_ = { id: q.id, rank: q.rank, days: live.days, reason: reasonLine(live), weakest: step.weakest, action: step.action, actionLabel: ACTION_LABEL[step.action], canCall: check.canCall, facts: cardFacts(live.detail, live.days) }
    if (wrong) { aside.push(pick); passed.push({ id: q.id, reason: "wrong_pick" }) } else picks.push(pick)
  }
  return { picks, aside, passed }
}

/** "Passed over today", by reason, in the order of REASON_LABEL. */
export function tally(passed: Passed[]): { reason: Reason; label: string; count: number }[] {
  return (Object.keys(REASON_LABEL) as Reason[]).map((reason) => ({ reason, label: REASON_LABEL[reason], count: passed.filter((p) => p.reason === reason).length }))
    .filter((t) => t.count > 0)
}

// ---- Reading the proof card -------------------------------------------------

const BY_NAME = /same name|searching the (owner's )?name/i

/** What the proof card (lead-proof.ts) settles about the owner, the address,
 *  the sale date and the loan. A county record found by searching a name is
 *  not a confirmation: it may be another person or another property. */
export function proofSummary(facts: Fact[]): { owner: OwnerBasis; addressConfirmed: boolean; saleConflict: boolean; saleSourced: boolean; loanOnFile: boolean } {
  const fact = (key: Fact["key"]) => facts.find((f) => f.key === key)
  const backing = (f: Fact | undefined) => (f ? [f, ...f.agreeing] : [])
  const owner = fact("owner"), address = fact("address"), sale = fact("sale_date"), loan = fact("loan")
  const named = backing(owner)
  const ownerBasis: OwnerBasis = !owner || owner.value === "Not on file" ? "missing"
    : named.some((e) => e.basis === "county" && !BY_NAME.test(e.note ?? "")) ? "county"
    : named.some((e) => e.basis === "notice") ? "notice" : "unconfirmed"
  return {
    owner: ownerBasis,
    addressConfirmed: backing(address).some((e) => (e.basis === "notice" || e.basis === "county") && !BY_NAME.test(e.note ?? "")),
    saleConflict: !!sale && sale.competing.some((e) => !/^Earlier date/i.test(e.note ?? "")),
    saleSourced: !!sale && sale.basis !== "not_recorded",
    loanOnFile: !!loan && loan.value !== "Not on file",
  }
}

/** Why the notice should be pulled again, or null. `change` is the latest
 *  cancelled, postponed or no-longer-listed line for the lead, already in words. */
export function saleDoubt(o: { hasSale: boolean; conflict: boolean; sourced: boolean; change: string | null; seenDaysAgo: number | null }): string | null {
  if (!o.hasSale) return null
  if (o.change) return o.change.replace(/\.?$/, ".")
  if (o.conflict) return "The records on file give different sale dates."
  if (!o.sourced) return "Nothing on file says where the sale date came from."
  if (o.seenDaysAgo != null && o.seenDaysAgo > NOTICE_SEEN_DAYS) return `The notice was last seen on its source ${o.seenDaysAgo} days ago.`
  return null
}

// ---- The money line ---------------------------------------------------------

export type MoneyInput = {
  range: ValueRange
  lead: BriefLead
  /** phone_metadata of the staged row. */
  meta: Record<string, unknown> | null
  saleDate: string | null
  today: string
  county: string | null
  firms: ScoreFirm[]
}
export const EQUITY_PENDING = "Equity not estimated yet"

export function valueLine(range: Pick<ValueRange, "low" | "high" | "best" | "sources" | "check" | "confidence" | "bestIsEstimate">): string {
  if (!range.sources || range.best == null) return "No value on file"
  const span = range.low != null && range.high != null && range.high > range.low ? `${money(range.low)} to ${money(range.high)}` : money(range.best)
  return `${range.bestIsEstimate ? "Estimated value" : "Value"} ${span} from ${plural(range.sources, "source")}`
    + (range.confidence === "none" ? "" : `, ${range.confidence} confidence`) + (range.check ? ". Check value: the figures disagree" : "")
}

/** The one place the page gets its money picture from: the value range, and
 *  the verdict and weakest input from the net-to-seller simulator. */
export function moneyLine(input: MoneyInput): { value: string; equity: string } {
  const sim = simulate({ value: input.range, ...debtsFor(input.lead, input.meta, { today: input.today, value: input.range.best }), saleDate: input.saleDate, today: input.today, county: input.county, firm: firmRatio(input.firms, input.county) })
  return { value: valueLine(input.range), equity: `${sim.verdict.text} Weakest input: ${sim.weakest.replace(/\.+$/, "")}` }
}

// ---- The firm line ----------------------------------------------------------

/** Where the firm stands on the houses board (scoreboard.ts). A lead already
 *  handed to a firm shows that firm; otherwise the county comparison, whose
 *  note is always shown, and the firm at the top of the board. */
export function firmLine(firms: ScoreFirm[], county: string | null, routed: { firmName: string; outcome: string | null } | null): string {
  // The same like-with-like order the firms page shows.
  const board = likeWithLike((list: ScoreFirm[], premiums) => buildScoreboard(list, { type: SCOREBOARD_TYPE }, premiums), firms).rows
  if (routed) {
    const firm = firms.find((f) => f.name === routed.firmName)
    const line = firm ? standingLine(board, firm.slug) : null
    return `Routed to ${routed.firmName}${routed.outcome ? ` (${routed.outcome.replaceAll("_", " ")})` : ""}. ${line ?? "This firm is not on the firm board."}`
  }
  const top = board.find((r) => r.rank != null)
  const first = top ? `Top of the houses board: ${top.name}. ${standingLine(board, top.slug)}` : "No firm has enough deed-checked house sales to rank yet."
  const local = (county ?? "").trim() ? compareFirmsInCounty(firms, county!).note : "No county is on file for this lead."
  return `${local} ${first}`
}
