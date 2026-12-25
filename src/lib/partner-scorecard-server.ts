import "server-only"
// Reads for the firm scorecard. Every read is bounded: routings for one firm
// inside one date window (index lead_partner_routings_firm_idx), then sale
// records and places by the staging ids those rows name, in chunks. Any read
// that fails returns null so the page can say "not available right now"; it
// never comes back as an empty list, which would print as zeros.

import { supabaseAdmin } from "@/lib/supabase-admin"
import type { Routing } from "@/lib/partner-routing"
import { WINDOW_COLS, toRouting, type RoutingRow } from "@/lib/partner-routing-server"
import type { LeadPlace, SaleFacts } from "@/lib/partner-scorecard"

const PAGE = 1000
/** Far more than one firm is sent in six months. Past it the page says the count is cut short. */
const MAX_PAGES = 5
const CHUNK = 80
const EVENT_CAP = 1000

const chunks = (ids: string[]): string[][] => {
  const all = [...new Set(ids)], out: string[][] = []
  for (let i = 0; i < all.length; i += CHUNK) out.push(all.slice(i, i + CHUNK))
  return out
}

/** A firm's routings sent from `from` up to, not including, `to`. */
export async function firmRoutings(firmSlug: string, from: string, to: string): Promise<{ rows: Routing[]; capped: boolean } | null> {
  if (!supabaseAdmin) return null
  try {
    const rows: Routing[] = []
    for (let p = 0; p < MAX_PAGES; p++) {
      const r = await supabaseAdmin.from("lead_partner_routings").select(WINDOW_COLS).eq("firm_slug", firmSlug).gte("routed_at", from).lt("routed_at", to)
        .order("routed_at", { ascending: false }).order("id").range(p * PAGE, p * PAGE + PAGE - 1)
      if (r.error) return null
      const page = (r.data ?? []) as unknown as RoutingRow[]
      rows.push(...page.map(toRouting))
      if (page.length < PAGE) return { rows, capped: false }
    }
    return { rows, capped: true }
  } catch { return null }
}

/** Sale notices and county results for these leads. Null when any chunk
 *  fails or comes back full, since a cut-off list could hide a later notice. */
export async function saleFacts(stagingIds: string[]): Promise<SaleFacts | null> {
  if (!supabaseAdmin) return null
  try {
    const out: SaleFacts = { events: [], results: [] }
    for (const ids of chunks(stagingIds)) {
      const [events, results] = await Promise.all([
        supabaseAdmin.from("sale_date_events").select("staging_id,kind,seen_at").in("staging_id", ids).order("seen_at", { ascending: false }).limit(EVENT_CAP),
        supabaseAdmin.from("foreclosure_results").select("staging_id,outcome").in("staging_id", ids).limit(CHUNK),
      ])
      if (events.error || results.error || (events.data ?? []).length >= EVENT_CAP) return null
      out.events.push(...((events.data ?? []) as SaleFacts["events"]))
      out.results.push(...((results.data ?? []) as SaleFacts["results"]))
    }
    return out
  } catch { return null }
}

/** Address and county of these leads, for the city and county list. No owner or contact field is read. */
export async function leadPlaces(stagingIds: string[]): Promise<LeadPlace[] | null> {
  if (!supabaseAdmin) return null
  try {
    const out: LeadPlace[] = []
    for (const ids of chunks(stagingIds)) {
      const r = await supabaseAdmin.from("homeowner_requests_staging").select("id,property_address,county").in("id", ids).limit(CHUNK)
      if (r.error) return null
      out.push(...((r.data ?? []) as LeadPlace[]))
    }
    return out
  } catch { return null }
}

/** Whether the firm's desk is switched on. Null when it cannot be read. */
export async function deskIsOn(firmSlug: string): Promise<boolean | null> {
  if (!supabaseAdmin) return null
  try {
    const r = await supabaseAdmin.from("partner_desk_firms").select("enabled").eq("firm_slug", firmSlug).maybeSingle()
    return r.error ? null : (r.data as { enabled: boolean } | null)?.enabled === true
  } catch { return null }
}
