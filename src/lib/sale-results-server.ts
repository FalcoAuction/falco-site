import "server-only"
// Reads for sale_date_events, foreclosure_results and trustee_deeds. The
// tables exist once migration 20261224000100 is applied; until then, and on
// any failed read, these return null so the page can say so.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { saleChanges, type DeedRow, type SaleChange, type SaleEvent, type SaleResult } from "@/lib/sale-results"

const EVENT = "staging_id,kind,old_date,new_date,source,seen_at"
const RESULT = "staging_id,bot_source,county,first_sale_date,sale_date,moved_count,first_seen_on,best_rank,outcome,reason,buyer,price,deed_date,recorded_on,evidence_source,evidence_ref,last_checked_on,next_check_on,open"
const PAGE = 1000

export async function leadSaleHistory(id: string): Promise<{ events: SaleEvent[]; result: SaleResult | null; tracking: { last_seen_at?: string; last_seen_by?: string } | null } | null> {
  if (!supabaseAdmin) return null
  const [events, result, lead] = await Promise.all([
    supabaseAdmin.from("sale_date_events").select(EVENT).eq("staging_id", id).order("seen_at", { ascending: false }).limit(20),
    supabaseAdmin.from("foreclosure_results").select(RESULT).eq("staging_id", id).limit(1),
    supabaseAdmin.from("homeowner_requests_staging").select("tracking:phone_metadata->notice_tracking").eq("id", id).limit(1),
  ])
  if (events.error || result.error) return null
  return { events: (events.data ?? []) as SaleEvent[], result: ((result.data ?? []) as SaleResult[])[0] ?? null,
    tracking: (lead.data?.[0] as { tracking?: { last_seen_at?: string; last_seen_by?: string } } | undefined)?.tracking ?? null }
}

/** Changes seen in the last 7 days, and when the daily check last finished. */
export async function recentSaleChanges(): Promise<{ changes: SaleChange[]; more: boolean; checkedAt: string | null } | null> {
  if (!supabaseAdmin) return null
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const [found, health] = await Promise.all([
    supabaseAdmin.from("sale_date_events").select(EVENT).gte("seen_at", since).order("seen_at", { ascending: false }).limit(400),
    supabaseAdmin.from("bot_run_health").select("started_at").eq("bot_source", "sale_date_watch").in("status", ["ok", "all_dupes"])
      .order("started_at", { ascending: false }).limit(1),
  ])
  if (found.error) return null
  const events = (found.data ?? []) as SaleEvent[]
  const ids = [...new Set(events.map((e) => e.staging_id))]
  const leads: { id: string; property_address: string | null; county: string | null }[] = []
  for (let i = 0; i < ids.length; i += 80) {
    const r = await supabaseAdmin.from("homeowner_requests_staging").select("id,property_address,county").in("id", ids.slice(i, i + 80)).neq("staging_status", "rejected")
    if (r.error) return null
    leads.push(...((r.data ?? []) as typeof leads))
  }
  return { changes: saleChanges(events, leads), more: events.length === 400, checkedAt: (health.data?.[0] as { started_at: string } | undefined)?.started_at ?? null }
}

/** Every result and listed deed of the last year, in pages. */
export async function scorecardRows(): Promise<{ results: SaleResult[]; deeds: DeedRow[] } | null> {
  if (!supabaseAdmin) return null
  const db = supabaseAdmin
  const since = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10)
  const results: SaleResult[] = [], deeds: DeedRow[] = []
  for (let from = 0; ; from += PAGE) {
    const r = await db.from("foreclosure_results").select(RESULT).gte("last_ranked_on", since).order("staging_id").range(from, from + PAGE - 1)
    if (r.error) return null
    results.push(...((r.data ?? []) as SaleResult[]))
    if ((r.data ?? []).length < PAGE) break
  }
  for (let from = 0; ; from += PAGE) {
    const r = await db.from("trustee_deeds").select("county,recorded_on,lead_check").gte("recorded_on", since).order("county").order("instrument").range(from, from + PAGE - 1)
    if (r.error) return null
    deeds.push(...((r.data ?? []) as DeedRow[]))
    if ((r.data ?? []).length < PAGE) break
  }
  return { results, deeds }
}
