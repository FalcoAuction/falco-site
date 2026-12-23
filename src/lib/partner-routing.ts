// A lead routed to an auction firm (table lead_partner_routings, migration
// 20261215000100). Client-safe types, labels and input validation; the
// reads and writes are in partner-routing-server.ts. Routing is a record
// beside the dialer workflow, not a workflow status.

export type RoutingOutcome = "accepted" | "declined" | "no_response"
export const ROUTING_OUTCOMES: RoutingOutcome[] = ["accepted", "declined", "no_response"]
export const ROUTING_OUTCOME_LABEL: Record<RoutingOutcome, string> = {
  accepted: "Accepted", declined: "Declined", no_response: "No response",
}
export const ROUTING_OUTCOME_TONE: Record<RoutingOutcome, string> = { accepted: "green", declined: "", no_response: "amber" }

export type Routing = {
  id: string; stagingId: string; firmSlug: string; firmName: string; note: string; routedBy: string; routedAt: string
  outcome: RoutingOutcome | null; outcomeNote: string; outcomeBy: string | null; outcomeAt: string | null
  /** Response window (migration 20261224000500). Null on hand-offs made without one. */
  respondHours?: number | null; respondBy?: string | null; passReason?: PassReason | null
  /** No answer yet and the window has lapsed. A label only: nothing is declined or re-routed. */
  windowPassed?: boolean
}
/** What a list row shows: the latest routing on the lead. */
export type RoutedTag = { firmName: string; outcome: RoutingOutcome | null; routedAt: string; windowPassed?: boolean }

export const WINDOW_HOURS = [12, 24, 48, 72, 168] as const
export const DEFAULT_WINDOW_HOURS = 24
export type PassReason = "area" | "property_type" | "value" | "equity" | "timing" | "condition" | "capacity" | "other"
export const PASS_REASON_LABEL: Record<PassReason, string> = {
  area: "Outside our area", property_type: "Not a property type we sell", value: "Value too low", equity: "Not enough equity",
  timing: "Sale date too close", condition: "Condition or title concern", capacity: "No room on our calendar", other: "Other",
}
export const PASS_REASONS = Object.keys(PASS_REASON_LABEL) as PassReason[]

/** POST body window_hours. Missing means the default; anything off the list is refused. */
export function parseWindowHours(body: unknown): number | null {
  const v = (body && typeof body === "object" ? (body as Record<string, unknown>).window_hours : undefined)
  if (v === undefined || v === null) return DEFAULT_WINDOW_HOURS
  return WINDOW_HOURS.includes(v as (typeof WINDOW_HOURS)[number]) ? (v as number) : null
}
export const windowEnd = (from: Date, hours: number): string => new Date(from.getTime() + hours * 3_600_000).toISOString()
export const isWindowPassed = (r: { outcome: string | null; respondBy?: string | null }, now: Date): boolean =>
  !r.outcome && !!r.respondBy && Date.parse(r.respondBy) <= now.getTime()

// An answer the firm gave on its own desk is signed "desk:<link label>".
export const DESK_BY = "desk:"
export const isDeskAnswer = (by: string | null | undefined): boolean => !!by?.startsWith(DESK_BY)
export const answeredBy = (by: string | null | undefined): string =>
  !by ? "" : isDeskAnswer(by) ? `the firm on its desk${by.length > DESK_BY.length ? ` (${by.slice(DESK_BY.length)})` : ""}` : by

export const NOTE_MAX = 2000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const note = (v: unknown): string | null => {
  if (v === undefined || v === null) return ""
  if (typeof v !== "string") return null
  const s = v.trim()
  return s.length <= NOTE_MAX ? s : null
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

/** POST body: route a lead to one of the firms on /crm/firms. */
export function parseRouteInput(body: unknown, firmSlugs: readonly string[]): Parsed<{ stagingId: string; firmSlug: string; note: string }> {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>
  const id = typeof b.id === "string" ? b.id : ""
  if (!UUID.test(id)) return { ok: false, error: "Invalid lead id." }
  const firm = typeof b.firm_slug === "string" ? b.firm_slug : ""
  if (!firm || !firmSlugs.includes(firm)) return { ok: false, error: "Pick a firm from the auction firms list." }
  const n = note(b.note)
  if (n === null) return { ok: false, error: `Note must be text, ${NOTE_MAX} characters or fewer.` }
  return { ok: true, value: { stagingId: id.toLowerCase(), firmSlug: firm, note: n } }
}

/** PATCH body: record the firm's answer. A null outcome reopens the routing. */
export function parseOutcomeInput(body: unknown): Parsed<{ routingId: string; outcome: RoutingOutcome | null; note: string }> {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>
  const id = typeof b.routing_id === "string" ? b.routing_id : ""
  if (!UUID.test(id)) return { ok: false, error: "Invalid routing id." }
  const outcome = b.outcome === null || b.outcome === "" ? null : b.outcome
  if (outcome !== null && !ROUTING_OUTCOMES.includes(outcome as RoutingOutcome)) return { ok: false, error: "Outcome must be accepted, declined or no response." }
  const n = note(b.outcome_note)
  if (n === null) return { ok: false, error: `Note must be text, ${NOTE_MAX} characters or fewer.` }
  return { ok: true, value: { routingId: id.toLowerCase(), outcome: outcome as RoutingOutcome | null, note: n } }
}

/** Newest routing per lead, for list badges. Rows may arrive in any order. */
export function latestByLead(rows: Routing[]): Map<string, RoutedTag> {
  const out = new Map<string, RoutedTag>()
  for (const r of rows) {
    const cur = out.get(r.stagingId)
    if (!cur || r.routedAt > cur.routedAt) out.set(r.stagingId, { firmName: r.firmName, outcome: r.outcome, routedAt: r.routedAt, ...(r.windowPassed ? { windowPassed: true } : {}) })
  }
  return out
}

export const routedLabel = (t: RoutedTag): string =>
  t.outcome ? `${t.firmName}: ${ROUTING_OUTCOME_LABEL[t.outcome].toLowerCase()}` : `Routed to ${t.firmName}${t.windowPassed ? " · window passed" : ""}`
