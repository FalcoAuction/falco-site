import "server-only"
// Loads the partner brief for one lead: the reads and holds shared by Patrick's
// brief page (/crm/leads/[id]/brief) and the partner desk (/desk).

import { supabaseAdmin } from "@/lib/supabase-admin"
import { churchRecord } from "@/app/crm/closure-receiver-record"
import { isOwnerContactHeld, type LeadData } from "@/lib/lead-contact"
import { rankedCodeCaseSources } from "@/lib/chattanooga-research"
import { landEvidence } from "@/lib/land-evidence"
import { buildPartnerBrief, type BriefContext, type PartnerBrief } from "@/lib/partner-brief"

/** Research-only records have no lead page to work from, so they get no brief. */
export function briefWithheld({ lead }: LeadData): boolean {
  return !!churchRecord(lead) || lead.bot_source === "hud_reo" || (lead.bot_source === "hamilton_county_herald" && !!lead.herald_elapsed_sale_date)
}

/** The same holds the lead record applies before it shows a sale date or a Call button. */
export function briefHold(data: LeadData): string | null {
  const { lead } = data
  const land = landEvidence(lead, { origin: lead.raw_payload?.source, lane: lead.raw_payload?.property_lane, land: lead.raw_payload?.land, roll: lead.raw_payload?.comptroller_parcel })
  return isOwnerContactHeld(data) ? "Owner contact or sale date is under review on the lead record"
    : land !== null && !land.corroborated ? "Land ownership is still in research" : null
}

export async function loadPartnerBrief(data: LeadData, routing: BriefContext["routing"]): Promise<{ brief: PartnerBrief; hold: string | null }> {
  const { lead, opp, workflow } = data
  const hold = briefHold(data)
  const codeCase = rankedCodeCaseSources.includes(lead.bot_source)
  const saleDate = codeCase || hold ? null : lead.trustee_sale_date || opp?.sale_date || null

  // Where a stored loan figure came from. Read by primary key; a failed read
  // leaves the basis as "source not recorded".
  const extra = supabaseAdmin ? await supabaseAdmin.from("homeowner_requests_staging")
    .select("property_value_as_of,signal:phone_metadata->mortgage_signal,amortized:phone_metadata->mortgage_balance_amortized,rod:phone_metadata->rod_lookup")
    .eq("id", lead.id).maybeSingle() : { data: null }
  const meta = (extra.data ?? null) as { property_value_as_of: string | null; signal: unknown; amortized: unknown; rod: unknown } | null

  // Named fields only: the lead's phone, email and notes never reach the builder.
  const brief = buildPartnerBrief({
    id: lead.id, bot_source: lead.bot_source, staged_at: lead.staged_at, property_address: lead.property_address, county: lead.county,
    property_value: lead.property_value ?? opp?.property_value ?? null, property_value_source: lead.property_value_source,
    property_value_as_of: meta?.property_value_as_of ?? null, mortgage_balance: lead.mortgage_balance, distress_type: lead.distress_type,
    year_built: lead.year_built, owner_name_records: lead.owner_name_records, full_name: lead.full_name, raw_payload: lead.raw_payload,
  }, { saleDate, hold, mortgage: meta ?? undefined, workflowStatus: workflow?.status ?? null, routing })
  return { brief, hold }
}
