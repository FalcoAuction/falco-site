// Monthly scorecard for one auction firm: what FALCO sent it, how it answered
// and how fast, by calendar month in Central time. Pure and client-safe; the
// reads are in partner-scorecard-server.ts.
//
// Every number is a count of rows in lead_partner_routings, or of sale notices
// and county results recorded for the leads the firm accepted. Nothing is
// worked out from a missing row or from how old a row is: a lead with no sale
// record counts as "No sale record", and a read that failed gives null, which
// the page shows as "not available right now".

import { deskStats } from "@/lib/partner-desk"
import { isDeskAnswer, isWindowPassed, type Routing } from "@/lib/partner-routing"
import type { SaleEvent, SaleResult } from "@/lib/sale-results"

// Calendar months in Central time. A month is written "2026-11".

const ZONE = "America/Chicago"
const STAMP = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

function central(at: Date): string {
  const p: Record<string, string> = {}
  for (const x of STAMP.formatToParts(at)) p[x.type] = x.value
  return `${p.year}-${p.month}-${p.day} ${p.hour}`
}

/** The Central calendar month an instant falls in, or "" when it is not a date. */
export function monthOf(at: string | Date): string {
  const d = typeof at === "string" ? new Date(at) : at
  return Number.isFinite(d.getTime()) ? central(d).slice(0, 7) : ""
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number)
  const i = y * 12 + (m - 1) + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`
}

/** The instant a Central month begins. Central is five or six hours behind
 *  UTC depending on daylight saving, so both are tried and the one that lands
 *  on midnight of the 1st is kept. */
export function monthStart(month: string): string {
  const [y, m] = month.split("-").map(Number)
  for (const hours of [5, 6]) {
    const at = new Date(Date.UTC(y, m - 1, 1, hours))
    if (central(at) === `${month}-01 00`) return at.toISOString()
  }
  return new Date(Date.UTC(y, m - 1, 1, 6)).toISOString()
}

export const monthLabel = (month: string): string => {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" })
}
export const lastFullMonth = (now: Date): string => addMonths(monthOf(now), -1)
/** This month and the twelve before it, newest first. */
export const monthChoices = (now: Date): string[] => Array.from({ length: 13 }, (_, i) => addMonths(monthOf(now), -i))
/** The month asked for, if it is one of the choices; otherwise the last full month. */
export function pickMonth(asked: unknown, now: Date): string {
  return typeof asked === "string" && MONTH.test(asked) && monthChoices(now).includes(asked) ? asked : lastFullMonth(now)
}
/** The months the page reads: the picked month and the five before it, oldest first. */
export const PERIOD_MONTHS = 6
export const periodMonths = (month: string): string[] => Array.from({ length: PERIOD_MONTHS }, (_, i) => addMonths(month, i - (PERIOD_MONTHS - 1)))

// What is on record about a lead after the firm accepted it.

export type SinceKey = "sold" | "ownership_changed" | "cancelled" | "no_sale_recorded" | "passed_unknown" | "postponed" | "moved" | "not_listed" | "open" | "none"
export const SINCE_LABEL: Record<SinceKey, string> = {
  sold: "Sold at the trustee sale",
  ownership_changed: "Ownership changed after the sale date, not confirmed as a foreclosure deed",
  cancelled: "A notice says the sale is cancelled",
  no_sale_recorded: "No completed sale on record after the sale date",
  passed_unknown: "Sale date passed, result not on record",
  postponed: "Sale postponed",
  moved: "Sale date moved",
  not_listed: "No longer on the sale list, not confirmed",
  open: "Sale still ahead at the last check",
  none: "No sale record",
}
const SINCE_KEYS = Object.keys(SINCE_LABEL) as SinceKey[]

export type SaleFacts = { events: Pick<SaleEvent, "staging_id" | "kind" | "seen_at">[]; results: Pick<SaleResult, "staging_id" | "outcome">[] }

/** One line per accepted lead: the county result if a deed is recorded, else
 *  the newest notice seen after the firm accepted, else where the sale stands.
 *  A listing that left a list stays "not confirmed", as on the lead page. */
export function sinceAccepted(row: Routing, sale: SaleFacts): SinceKey {
  const result = sale.results.find((r) => r.staging_id === row.stagingId)?.outcome
  if (result?.startsWith("sold_")) return "sold"
  if (result === "ownership_changed") return "ownership_changed"
  const from = Date.parse(row.outcomeAt ?? row.routedAt)
  let latest: SaleFacts["events"][number] | null = null
  for (const e of sale.events) {
    if (e.staging_id !== row.stagingId || !(Date.parse(e.seen_at) >= from)) continue
    if (!latest || Date.parse(e.seen_at) > Date.parse(latest.seen_at)) latest = e
  }
  if (latest?.kind === "cancelled") return "cancelled"
  // The county check runs after the date it tracks, so it is newer than a move to that date.
  // Never a sale: the county record was read after the last check and showed no deed.
  if (result === "no_sale_recorded") return "no_sale_recorded"
  if (result === "unknown") return "passed_unknown"
  if (latest) return latest.kind
  if (result === "moved") return "moved"
  return result === "pending" ? "open" : "none"
}

export type ScoreMonth = {
  month: string; label: string
  /** The month has not ended yet. */
  partial: boolean
  sent: number; accepted: number; passed: number
  /** Closed by hand as "no response". */
  closedNoAnswer: number
  /** No answer, and the window has ended. */
  windowPassed: number
  /** No answer yet, window still running. */
  waiting: number
  /** No answer yet and no time limit was set. */
  waitingNoLimit: number
  /** Accepted or passed. */
  answered: number
  /** Answered, and the answer was on record before the window ended. */
  inWindow: number
  /** Answered on the desk after the window ended. */
  lateOnDesk: number
  /** Typed in by hand after the window ended, or no window: when the firm answered is not known. */
  timingUnknown: number
  byHand: number; reopened: number
  reasons: { label: string; n: number }[]
  medianMinutes: number | null; timed: number
  /** Null when the sale records could not be read. */
  since: { key: SinceKey; label: string; n: number }[] | null
  summary: string; limits: string[]
}

const answered = (r: Routing) => r.outcome === "accepted" || r.outcome === "declined"
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
/** Reopening restarts the window, so its start no longer matches the day the lead was sent. */
const reopened = (r: Routing) => !!r.respondBy && !!r.respondHours && Date.parse(r.respondBy) - r.respondHours * 3_600_000 - Date.parse(r.routedAt) > 60_000

function card(firmName: string, month: string, label: string, when: string, partial: boolean, rows: Routing[], sale: SaleFacts | null, now: Date): ScoreMonth {
  // deskStats already counts answers, pass reasons and the desk-only median; windowPassed is set here so "now" is the caller's.
  const s = deskStats(rows.map((r) => ({ ...r, windowPassed: isWindowPassed(r, now) })))
  const done = rows.filter(answered)
  const before = (r: Routing) => !!r.outcomeAt && !!r.respondBy && Date.parse(r.outcomeAt) <= Date.parse(r.respondBy)
  const inWindow = done.filter(before).length
  const lateOnDesk = done.filter((r) => !before(r) && isDeskAnswer(r.outcomeBy) && !!r.respondBy && !!r.outcomeAt).length
  const c = {
    sent: s.routed, accepted: s.accepted, passed: s.passed, closedNoAnswer: rows.filter((r) => r.outcome === "no_response").length,
    windowPassed: s.windowPassed, waiting: rows.filter((r) => !r.outcome && !!r.respondBy && !isWindowPassed(r, now)).length,
    waitingNoLimit: rows.filter((r) => !r.outcome && !r.respondBy).length,
    answered: done.length, inWindow, lateOnDesk, timingUnknown: done.length - inWindow - lateOnDesk,
    byHand: done.filter((r) => !isDeskAnswer(r.outcomeBy)).length, reopened: rows.filter(reopened).length,
  }
  const accepted = rows.filter((r) => r.outcome === "accepted")
  const since = sale ? SINCE_KEYS.map((key) => ({ key, label: SINCE_LABEL[key], n: accepted.filter((r) => sinceAccepted(r, sale) === key).length })) : null

  const parts = [
    c.accepted ? `${c.accepted} accepted` : "", c.passed ? `${c.passed} passed` : "",
    c.windowPassed ? `${c.windowPassed} not answered before the window ended` : "", c.closedNoAnswer ? `${c.closedNoAnswer} closed with no answer` : "",
    c.waiting ? `${c.waiting} still inside the window` : "", c.waitingNoLimit ? `${c.waitingNoLimit} waiting with no time limit` : "",
  ].filter(Boolean)
  const summary = c.sent
    ? `${many(c.sent, "lead")} ${partial ? (c.sent === 1 ? "has been" : "have been") : c.sent === 1 ? "was" : "were"} sent to ${firmName} ${when}: ${parts.join(", ")}.`
    : `Nothing ${partial ? "has been" : "was"} sent to ${firmName} ${when}.`

  const limits = [
    c.byHand ? `${c.byHand} of ${many(c.answered, "answer was", "answers were")} typed in by hand, so answer time covers ${s.timed}.` : "",
    c.timingUnknown ? `${many(c.timingUnknown, "answer", "answers")} had no window or ${c.timingUnknown === 1 ? "was" : "were"} typed in by hand after it ended. When the firm gave ${c.timingUnknown === 1 ? "it" : "them"} is not on record.` : "",
    c.reopened ? `${many(c.reopened, "lead was", "leads were")} reopened with a new window. The counts use the latest answer, and time is counted from the new window.` : "",
    since === null && c.accepted ? "Sale records for the accepted leads are not available right now." : "",
  ].filter(Boolean)
  return { month, label, partial, ...c, reasons: s.reasons, medianMinutes: s.medianMinutes, timed: s.timed, since, summary, limits }
}

export type Scorecard = { months: ScoreMonth[]; total: ScoreMonth }

/** One card per month, oldest first, and one for the whole period. A lead
 *  belongs to the month it was sent in, whenever it was answered. Rows sent
 *  outside the listed months are left out. */
export function scorecard(input: { firmName: string; rows: Routing[]; sale: SaleFacts | null; months: string[]; now: Date }): Scorecard {
  const { firmName, sale, months, now } = input
  const current = monthOf(now)
  const by = new Map<string, Routing[]>(months.map((m) => [m, []]))
  for (const r of input.rows) by.get(monthOf(r.routedAt))?.push(r)
  const cards = months.map((m) => card(firmName, m, monthLabel(m), `${m >= current ? "so far in" : "in"} ${monthLabel(m)}`, m >= current, by.get(m) ?? [], sale, now))
  const first = months[0], last = months[months.length - 1]
  const span = first === last ? monthLabel(first) : `${monthLabel(first)} through ${monthLabel(last)}`
  const total = card(firmName, `${first}:${last}`, span, first === last ? `in ${span}` : `from ${span}`, last >= current, months.flatMap((m) => by.get(m) ?? []), sale, now)
  return { months: cards, total }
}

// Where the leads were, without saying which houses.

export type LeadPlace = { id: string; property_address: string | null; county: string | null }
const tidy = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase())

/** The city in "12 Sample Ln, Nashville, TN 37209". Empty unless a state
 *  follows it, so a unit or a second street line is never shown as a city. */
export function cityOf(address: string | null | undefined): string {
  const parts = (address ?? "").split(",").map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) return ""
  const tail = parts[parts.length - 1].match(/^(?:(.*\D)\s+)?[A-Za-z]{2}\.?(?:\s+\d{5}(?:-\d{4})?)?$/)
  if (!tail) return ""
  const city = (tail[1] ?? (parts.length >= 3 ? parts[parts.length - 2] : "")).trim()
  return city && !/\d/.test(city) ? tidy(city) : ""
}
export function placeOf(lead: LeadPlace | undefined): string {
  if (!lead) return "Place not on file"
  const county = lead.county?.trim() ? `${tidy(lead.county.trim().replace(/\s+county$/i, ""))} County` : ""
  return [cityOf(lead.property_address), county].filter(Boolean).join(", ") || "Place not on file"
}

export function leadStatus(r: Routing, now: Date): string {
  if (r.outcome === "accepted") return "Accepted"
  if (r.outcome === "declined") return "Passed"
  if (r.outcome === "no_response") return "Closed with no answer"
  return isWindowPassed(r, now) ? "Window ended, no answer" : "Waiting"
}

export type PlaceCount = { place: string; sent: number; accepted: number; passed: number }
/** Counts by city and county, most leads first. */
export function placeCounts(rows: Routing[], leads: LeadPlace[]): PlaceCount[] {
  const byId = new Map(leads.map((l) => [l.id, l]))
  const out = new Map<string, PlaceCount>()
  for (const r of rows) {
    const place = placeOf(byId.get(r.stagingId))
    const c = out.get(place) ?? { place, sent: 0, accepted: 0, passed: 0 }
    c.sent++
    if (r.outcome === "accepted") c.accepted++
    if (r.outcome === "declined") c.passed++
    out.set(place, c)
  }
  return [...out.values()].sort((a, b) => b.sent - a.sent || a.place.localeCompare(b.place))
}

export type LeadLine = { id: string; street: string; place: string; sentOn: string; status: string }
/** The optional address list, oldest first. Street and place only: never a person. */
export function leadLines(rows: Routing[], leads: LeadPlace[], now: Date): LeadLine[] {
  const byId = new Map(leads.map((l) => [l.id, l]))
  return [...rows].sort((a, b) => a.routedAt.localeCompare(b.routedAt)).map((r) => {
    const lead = byId.get(r.stagingId)
    return { id: r.id, street: (lead?.property_address ?? "").split(",")[0].trim() || "Address not on file", place: placeOf(lead),
      sentOn: new Date(r.routedAt).toLocaleDateString("en-US", { timeZone: ZONE, month: "short", day: "numeric" }), status: leadStatus(r, now) }
  })
}
