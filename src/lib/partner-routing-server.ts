import "server-only"
// Reads and writes for lead_partner_routings. Every read is by staging id or
// a short newest-first page, and a failed read (the table does not exist
// until migration 20261215000100 is applied) returns nothing instead of
// breaking the lead lists.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { isWindowPassed, latestByLead, type PassReason, type RoutedTag, type Routing, type RoutingOutcome } from "@/lib/partner-routing"

const COLS = "id,staging_id,firm_slug,firm_name,note,routed_by,routed_at,outcome,outcome_note,outcome_by,outcome_at"
// Added by migration 20261224000500. Until it is applied the reads below fall
// back to the older columns, so routing history never disappears.
export const WINDOW_COLS = `${COLS},respond_hours,respond_by,pass_reason`
export const missingColumn = (e: { code?: string } | null | undefined): boolean => e?.code === "42703" || e?.code === "PGRST204"
export type RoutingRow = { id: string; staging_id: string; firm_slug: string; firm_name: string; note: string | null; routed_by: string; routed_at: string
  outcome: RoutingOutcome | null; outcome_note: string | null; outcome_by: string | null; outcome_at: string | null
  respond_hours?: number | null; respond_by?: string | null; pass_reason?: PassReason | null }
export const toRouting = (r: RoutingRow): Routing => ({ id: r.id, stagingId: r.staging_id, firmSlug: r.firm_slug, firmName: r.firm_name, note: r.note ?? "",
  routedBy: r.routed_by, routedAt: r.routed_at, outcome: r.outcome, outcomeNote: r.outcome_note ?? "", outcomeBy: r.outcome_by, outcomeAt: r.outcome_at,
  respondHours: r.respond_hours ?? null, respondBy: r.respond_by ?? null, passReason: r.pass_reason ?? null,
  windowPassed: isWindowPassed({ outcome: r.outcome, respondBy: r.respond_by }, new Date()) })

/** Routing history for one lead, newest first. ready is false when the read
 *  failed, so the lead record can say so instead of showing an empty history. */
export async function listRoutings(stagingId: string): Promise<{ ready: boolean; rows: Routing[] }> {
  if (!supabaseAdmin) return { ready: false, rows: [] }
  const db = supabaseAdmin
  const read = (cols: string) => db.from("lead_partner_routings").select(cols).eq("staging_id", stagingId).order("routed_at", { ascending: false }).limit(50)
  let r = await read(WINDOW_COLS)
  if (missingColumn(r.error)) r = await read(COLS)
  if (r.error) return { ready: false, rows: [] }
  return { ready: true, rows: ((r.data ?? []) as unknown as RoutingRow[]).map(toRouting) }
}

/** Latest routing for each of a page of leads, for the list badge. */
export async function routedTags(stagingIds: string[]): Promise<Map<string, RoutedTag>> {
  const rows: Routing[] = []
  const ids = [...new Set(stagingIds)]
  const db = supabaseAdmin
  let cols = WINDOW_COLS
  for (let i = 0; db && i < ids.length; i += 80) {
    const read = () => db.from("lead_partner_routings").select(cols).in("staging_id", ids.slice(i, i + 80)).order("routed_at", { ascending: false }).limit(500)
    let r = await read()
    if (missingColumn(r.error)) { cols = COLS; r = await read() }
    if (r.error) return new Map()
    rows.push(...((r.data ?? []) as unknown as RoutingRow[]).map(toRouting))
  }
  return latestByLead(rows)
}

/** Lead ids with a routing, newest first, for the Routed view. */
export async function routedLeadIds(limit = 300): Promise<string[]> {
  if (!supabaseAdmin) return []
  const r = await supabaseAdmin.from("lead_partner_routings").select("staging_id").order("routed_at", { ascending: false }).limit(limit)
  if (r.error) return []
  return [...new Set(((r.data ?? []) as { staging_id: string }[]).map((x) => x.staging_id))]
}
