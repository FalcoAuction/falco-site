// What an auction firm did with a lead after accepting it (table
// lead_partner_events), and the answers a routing had before it was reopened
// or changed (table lead_partner_answer_history). Both from migration
// 20261227000200. Pure and client-safe: types, labels, input checks and the
// counting. Reads and the one write are in partner-events-server.ts.
//
// The log is append-only. A fix is a new row whose "corrects" names the row
// it replaces, so nothing here ever edits or drops a row: it only decides
// which rows still stand.

import { PASS_REASON_LABEL, isWindowPassed, type PassReason, type Routing, type RoutingOutcome } from "@/lib/partner-routing"

export type EventKind = "spoke_to_owner" | "agreement_signed" | "auction_scheduled" | "auction_held" | "sold" | "fell_through"
/** In the order a lead usually moves. The database check holds the same list. */
export const EVENT_LABEL: Record<EventKind, string> = {
  spoke_to_owner: "Spoke to the owner", agreement_signed: "Listing agreement signed", auction_scheduled: "Auction scheduled",
  auction_held: "Auction held", sold: "Sold", fell_through: "Fell through",
}
export const EVENT_KINDS = Object.keys(EVENT_LABEL) as EventKind[]
/** A correction that puts nothing in the place of the row it names. */
export const WITHDRAWN = "withdrawn"
export const EVENT_NOTE_MAX = 500
const AMOUNT_MAX = 999_999_999

export type PartnerEvent = {
  id: string; routingId: string; firmSlug: string; stagingId: string; kind: EventKind | typeof WITHDRAWN
  /** The day it happened, "2026-11-03". */
  eventDate: string
  /** A sale price, on "sold" only, and only when one was typed in. */
  amount: number | null
  note: string; recordedVia: "operator" | "desk"; recordedBy: string; corrects: string | null; createdAt: string
}
export type AnswerHistory = {
  id: string; routingId: string; outcome: RoutingOutcome; passReason: PassReason | null; outcomeBy: string | null; outcomeAt: string | null
  respondHours: number | null; respondBy: string | null
  /** The answer that replaced this one. Null means the routing was reopened. */
  changedTo: RoutingOutcome | null
  replacedAt: string
}

/** A read of either table. "missing" is before the migration; "down" is any other failure. Neither is an empty list. */
export type LogRead<T> = { state: "ok"; rows: T[] } | { state: "missing" } | { state: "down" }

const ZONE = "America/Chicago"
/** The Central calendar day of an instant, "2026-11-03". */
export const centralDay = (at: Date | string): string => new Date(at).toLocaleDateString("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
/** "Nov 3" for an instant, in Central. */
export const shortDay = (at: string): string => new Date(at).toLocaleDateString("en-US", { timeZone: ZONE, month: "short", day: "numeric" })
/** "Nov 3, 2026" for a stored day. The day is a calendar date, so no time zone moves it. */
export const eventDay = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })
export const priceText = (amount: number): string => `$${Math.round(amount).toLocaleString("en-US")}`

// Which rows still stand.

/** Rows that have not been corrected and are not themselves a withdrawal. */
export function liveEvents(events: PartnerEvent[]): (PartnerEvent & { kind: EventKind })[] {
  const replaced = new Set(events.map((e) => e.corrects).filter(Boolean))
  return events.filter((e): e is PartnerEvent & { kind: EventKind } => !replaced.has(e.id) && e.kind !== WITHDRAWN)
}

const later = (a: PartnerEvent, b: PartnerEvent) => a.eventDate > b.eventDate || (a.eventDate === b.eventDate && a.createdAt > b.createdAt)

/** The latest standing step of each routing: the newest day, and on the same day the one typed in last. */
export function latestSteps(events: PartnerEvent[]): Map<string, PartnerEvent & { kind: EventKind }> {
  const out = new Map<string, PartnerEvent & { kind: EventKind }>()
  for (const e of liveEvents(events)) {
    const cur = out.get(e.routingId)
    if (!cur || later(e, cur)) out.set(e.routingId, e)
  }
  return out
}

export type StepTotals = { steps: { kind: EventKind; label: string; n: number }[]; none: number; recorded: number }
/** Accepted leads counted once each, by the latest step on record. A lead with no standing step counts under none. */
export function stepTotals(accepted: Pick<Routing, "id">[], events: PartnerEvent[]): StepTotals {
  const latest = latestSteps(events)
  const steps = EVENT_KINDS.map((kind) => ({ kind, label: EVENT_LABEL[kind], n: accepted.filter((r) => latest.get(r.id)?.kind === kind).length }))
  const recorded = steps.reduce((n, s) => n + s.n, 0)
  return { steps, none: accepted.length - recorded, recorded }
}

// The answers a routing had before.

const ANSWER: Record<RoutingOutcome, string> = { accepted: "accepted", declined: "passed", no_response: "closed with no answer" }

/** "First passed on Nov 3: value too low. Sent again Nov 10, accepted." Empty when the routing has no earlier answer.
 *  Only the firm's short-list reason is used; a typed note never is. */
export function historyLine(current: Routing, history: AnswerHistory[], now: Date): string {
  const mine = history.filter((h) => h.routingId === current.id).sort((a, b) => a.replacedAt.localeCompare(b.replacedAt))
  if (!mine.length) return ""
  const parts = mine.map((h, i) => `${i ? "Then" : "First"} ${ANSWER[h.outcome] ?? "answered"}${h.outcomeAt ? ` on ${shortDay(h.outcomeAt)}` : ""}${
    h.outcome === "declined" && h.passReason && PASS_REASON_LABEL[h.passReason] ? `: ${PASS_REASON_LABEL[h.passReason].toLowerCase()}` : ""}.`)
  const last = mine[mine.length - 1]
  const status = current.outcome ? ANSWER[current.outcome] : isWindowPassed(current, now) ? "window ended with no answer" : "waiting on an answer"
  parts.push(last.changedTo ? `Changed to ${status} on ${shortDay(last.replacedAt)}.` : `Sent again ${shortDay(last.replacedAt)}, ${status}.`)
  return parts.join(" ")
}

// The entry form.

export type EventInput = { routingId: string; kind: EventKind | typeof WITHDRAWN; eventDate: string; amount: number | null; note: string; corrects: string | null }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const realDay = (s: string): boolean => {
  const m = s.match(DAY)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

/** POST body: one step on an accepted routing, or a correction of an earlier entry.
 *  The day may be today in Central time or earlier, never later. A price is optional and belongs to "sold" only. */
export function parseEventInput(body: unknown, now: Date): { ok: true; value: EventInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>
  const bad = (error: string) => ({ ok: false as const, error })
  if (typeof b.routing_id !== "string" || !UUID.test(b.routing_id)) return bad("Invalid routing id.")
  const blank = (v: unknown) => v === undefined || v === null || v === ""
  if (!blank(b.corrects) && (typeof b.corrects !== "string" || !UUID.test(b.corrects))) return bad("The entry to correct was not found.")
  const corrects = blank(b.corrects) ? null : (b.corrects as string).toLowerCase()
  const today = centralDay(now)
  if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return bad("The note must be text.")
  const note = ((b.note as string | null | undefined) ?? "").trim()
  if (note.length > EVENT_NOTE_MAX) return bad(`Keep the note under ${EVENT_NOTE_MAX} characters.`)
  const routingId = b.routing_id.toLowerCase()

  if (b.kind === WITHDRAWN) {
    if (!corrects) return bad("Pick the entry that was a mistake.")
    // Removing an entry happens today; it has no day or price of its own.
    return { ok: true, value: { routingId, kind: WITHDRAWN, eventDate: today, amount: null, note, corrects } }
  }
  if (!EVENT_KINDS.includes(b.kind as EventKind)) return bad("Pick a step from the list.")
  const kind = b.kind as EventKind
  if (typeof b.event_date !== "string" || !realDay(b.event_date)) return bad("Enter the day it happened.")
  if (b.event_date > today) return bad("The day cannot be after today.")

  let amount: number | null = null
  if (!blank(b.amount)) {
    if (kind !== "sold") return bad("A price goes only with Sold.")
    const text = typeof b.amount === "number" ? String(b.amount) : typeof b.amount === "string" ? b.amount.replace(/[$,\s]/g, "") : ""
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return bad("Enter the sale price as a number, or leave it empty.")
    amount = Number(text)
    if (!(amount > 0) || amount > AMOUNT_MAX) return bad("Enter the sale price as a number, or leave it empty.")
  }
  if (kind === "fell_through" && !note) return bad("Add a short note saying why it fell through.")
  return { ok: true, value: { routingId, kind, eventDate: b.event_date, amount, note, corrects } }
}
