import "server-only"
// Reads and the one write for the partner outcome log (migration
// 20261227000200). Every read names one firm, so it uses the firm index, and
// is capped. A read that fails says so: "missing" before the migration is
// applied, "down" for anything else. Neither ever comes back as an empty
// list, which would print as "nothing recorded".

import { supabaseAdmin } from "@/lib/supabase-admin"
import { missingColumn } from "@/lib/partner-routing-server"
import { WITHDRAWN, centralDay, type AnswerHistory, type EventInput, type LogRead, type PartnerEvent } from "@/lib/partner-events"

/** Far more than one firm's leads gather in six months. A full page is treated as a failed read, since a cut list could hide a correction. */
const CAP = 1000
const EVENT_COLS = "id,routing_id,firm_slug,staging_id,kind,event_date,amount,note,recorded_via,recorded_by,corrects,created_at"
// The note typed with an answer is left unread: the scorecard never shows it.
const HISTORY_COLS = "id,routing_id,outcome,pass_reason,outcome_by,outcome_at,respond_hours,respond_by,changed_to,replaced_at"

const notThere = (e: { code?: string } | null | undefined): boolean => missingColumn(e) || e?.code === "42P01" || e?.code === "PGRST205"

type EventRow = { id: string; routing_id: string; firm_slug: string; staging_id: string; kind: PartnerEvent["kind"]; event_date: string; amount: number | string | null
  note: string | null; recorded_via: PartnerEvent["recordedVia"]; recorded_by: string; corrects: string | null; created_at: string }
const toEvent = (r: EventRow): PartnerEvent => ({ id: r.id, routingId: r.routing_id, firmSlug: r.firm_slug, stagingId: r.staging_id, kind: r.kind, eventDate: String(r.event_date).slice(0, 10),
  amount: r.amount === null || r.amount === undefined || !Number.isFinite(Number(r.amount)) ? null : Number(r.amount), note: r.note ?? "", recordedVia: r.recorded_via, recordedBy: r.recorded_by, corrects: r.corrects, createdAt: r.created_at })

type HistoryRow = { id: string; routing_id: string; outcome: AnswerHistory["outcome"]; pass_reason: AnswerHistory["passReason"]; outcome_by: string | null; outcome_at: string | null
  respond_hours: number | null; respond_by: string | null; changed_to: AnswerHistory["changedTo"]; replaced_at: string }
const toHistory = (r: HistoryRow): AnswerHistory => ({ id: r.id, routingId: r.routing_id, outcome: r.outcome, passReason: r.pass_reason, outcomeBy: r.outcome_by, outcomeAt: r.outcome_at,
  respondHours: r.respond_hours, respondBy: r.respond_by, changedTo: r.changed_to, replacedAt: r.replaced_at })

async function read<Row, T>(run: () => PromiseLike<{ data: unknown; error: { code?: string } | null }>, map: (r: Row) => T): Promise<LogRead<T>> {
  if (!supabaseAdmin) return { state: "down" }
  try {
    const r = await run()
    if (r.error) return { state: notThere(r.error) ? "missing" : "down" }
    const rows = (r.data ?? []) as Row[]
    return rows.length >= CAP ? { state: "down" } : { state: "ok", rows: rows.map(map) }
  } catch { return { state: "down" } }
}

/** Every entry on one routing, corrections included, oldest first. */
export const routingEvents = (firmSlug: string, routingId: string): Promise<LogRead<PartnerEvent>> =>
  read(() => supabaseAdmin!.from("lead_partner_events").select(EVENT_COLS).eq("firm_slug", firmSlug).eq("routing_id", routingId).order("created_at", { ascending: true }).limit(CAP), toEvent)

/** A firm's entries typed in since `from`. An entry is always newer than the day its lead was sent, so this covers every lead sent since then. */
export const firmEvents = (firmSlug: string, from: string): Promise<LogRead<PartnerEvent>> =>
  read(() => supabaseAdmin!.from("lead_partner_events").select(EVENT_COLS).eq("firm_slug", firmSlug).gte("created_at", from).order("created_at", { ascending: true }).limit(CAP), toEvent)

/** A firm's replaced answers since `from`. */
export const firmAnswerHistory = (firmSlug: string, from: string): Promise<LogRead<AnswerHistory>> =>
  read(() => supabaseAdmin!.from("lead_partner_answer_history").select(HISTORY_COLS).eq("firm_slug", firmSlug).gte("replaced_at", from).order("replaced_at", { ascending: true }).limit(CAP), toHistory)

export type AddResult = { status: 200; id: string } | { status: 400 | 404 | 409 | 500 | 503; error: string }
const NOT_YET = { status: 503 as const, error: "The outcome log is not available yet. Its database migration has not been applied." }

/** Adds one entry. The routing must exist and be accepted right now; the firm
 *  and the lead are copied from the routing, never from the request. */
export async function addPartnerEvent(v: EventInput, recordedBy: string): Promise<AddResult> {
  if (!supabaseAdmin) return { status: 500, error: "Database not configured." }
  const db = supabaseAdmin
  const routing = await db.from("lead_partner_routings").select("id,firm_slug,staging_id,outcome,routed_at").eq("id", v.routingId).maybeSingle()
  if (routing.error) return { status: 500, error: "The routing could not be read. Try again shortly." }
  const row = routing.data as { id: string; firm_slug: string; staging_id: string; outcome: string | null; routed_at: string } | null
  if (!row) return { status: 404, error: "Routing not found." }
  if (row.outcome !== "accepted") return { status: 409, error: "A step can be added only while the firm's answer is Accepted." }
  if (v.kind !== WITHDRAWN && v.eventDate < centralDay(row.routed_at)) return { status: 400, error: "That day is before the lead was sent to the firm." }

  if (v.corrects) {
    const old = await db.from("lead_partner_events").select("id,routing_id,kind").eq("id", v.corrects).maybeSingle()
    if (old.error) return notThere(old.error) ? NOT_YET : { status: 500, error: "The entry to correct could not be read. Try again shortly." }
    const prev = old.data as { id: string; routing_id: string; kind: string } | null
    if (!prev || prev.routing_id !== row.id) return { status: 404, error: "The entry to correct was not found." }
    if (prev.kind === WITHDRAWN) return { status: 409, error: "That entry was already removed." }
  }

  const ins = await db.from("lead_partner_events").insert({ routing_id: row.id, firm_slug: row.firm_slug, staging_id: row.staging_id, kind: v.kind, event_date: v.eventDate,
    amount: v.amount, note: v.note, recorded_via: "operator", recorded_by: recordedBy, corrects: v.corrects }).select("id").single()
  if (notThere(ins.error)) return NOT_YET
  // 23505: the one-correction-per-entry index. Someone, or a second click, got there first.
  if (ins.error?.code === "23505") return { status: 409, error: "That entry was already corrected. Reload the page and correct the newer one." }
  if (ins.error) return { status: 500, error: "Could not save. Try again shortly." }
  return { status: 200, id: (ins.data as { id: string }).id }
}
