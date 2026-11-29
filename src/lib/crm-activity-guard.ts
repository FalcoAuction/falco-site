import "server-only"
// The rules /api/crm/activity applies before logging anything on a lead,
// shared with the AI call log so an automatic entry obeys the same holds.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { rankedCodeCaseIds } from "@/lib/chattanooga-research"

/** Null when the entry may be written, else the refusal. `researchNote` is
 *  a plain note that changes no status or next action. */
export async function activityRefusal(slug: string, researchNote: boolean): Promise<{ status: number; error: string } | null> {
  if (!supabaseAdmin) return { status: 503, error: "Database unavailable." }
  const hearing = await supabaseAdmin.from("homeowner_requests_staging").select("id")
    .eq("pipeline_lead_key", slug).eq("bot_source", "knoxville_poh").limit(20)
  if (hearing.error) return { status: 503, error: "Unable to verify lead source." }
  if (hearing.data?.length) {
    // A hearing record on the current ranked snapshot is a serious case and can be worked.
    let ranked: Set<string>
    try { ranked = await rankedCodeCaseIds() } catch { return { status: 503, error: "Unable to verify lead source." } }
    if (!hearing.data.some(row => ranked.has(row.id))) return { status: 409, error: "Knoxville hearing records are research only." }
  }
  if (!researchNote) {
    const herald = await supabaseAdmin.from("homeowner_requests_staging").select("id")
      .eq("pipeline_lead_key", slug).eq("bot_source", "hamilton_county_herald")
      .not("herald_elapsed_sale_date", "is", null).limit(1)
    if (herald.error) return { status: 503, error: "Unable to verify notice date." }
    if (herald.data?.length) return { status: 409, error: "Herald advertised sale date elapsed." }
  }
  return null
}
