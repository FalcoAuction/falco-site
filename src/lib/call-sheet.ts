import "server-only"
// Who goes on the Sunday call sheet. Out of the cron route, which emails the
// result, so the daily safety check runs this same code without an email.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { trusteeNoticeHold } from "@/lib/trustee-notice"
import { houseOptOuts } from "@/lib/house-opt-outs"

const FORECLOSURE_DISTRESS = [
  "PRE_FORECLOSURE",
  "PREFORECLOSURE",
  "TRUSTEE_NOTICE",
  "LIS_PENDENS",
  "SOT",
  "SUBSTITUTION_OF_TRUSTEE",
  "NOD",
  "NOTICE_OF_DEFAULT",
  "FORECLOSURE",
]

type LeadRow = {
  full_name: string | null
  owner_name_records: string | null
  property_address: string | null
  county: string | null
  property_value: number | null
  mortgage_balance: number | null
  trustee_sale_date: string | null
  sale_date_last_seen_at: string | null
  phone: string | null
  alternate_phones: unknown
  phone_metadata: Record<string, unknown> | null
  pipeline_lead_key: string | null
}

/** Every lead that clears the bar, and those left after the call history. */
export async function callSheet() {
  if (!supabaseAdmin) return { error: "Supabase unavailable" }
  const today = new Date().toISOString().slice(0, 10)
  const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)

  // ── Candidate leads ──────────────────────────────────────────────
  const { data: rows, error } = await supabaseAdmin
    .from("homeowner_requests")
    .select(
      "full_name, owner_name_records, property_address, county, property_value, mortgage_balance, trustee_sale_date, sale_date_last_seen_at, phone, alternate_phones, phone_metadata, pipeline_lead_key"
    )
    .eq("source", "bot")
    .in("distress_type", FORECLOSURE_DISTRESS)
    .gte("trustee_sale_date", today)
    .lte("trustee_sale_date", in30)
    .gt("property_value", 0)
    .gt("mortgage_balance", 0)
    .not("phone", "is", null)

  if (error) {
    return { error: error.message }
  }

  const now = Date.now()
  const candidates = ((rows || []) as LeadRow[])
    .map((r) => {
      const equity = (r.property_value || 0) - (r.mortgage_balance || 0)
      const equityPct = r.property_value
        ? Math.round((100 * equity) / r.property_value)
        : 0
      const daysToSale = r.trustee_sale_date
        ? Math.ceil((new Date(r.trustee_sale_date).getTime() - now) / 86400000)
        : null
      const seenDaysAgo = r.sale_date_last_seen_at
        ? Math.floor((now - new Date(r.sale_date_last_seen_at).getTime()) / 86400000)
        : null
      const fresh = seenDaysAgo !== null && seenDaysAgo <= 14
      const pm = (r.phone_metadata || {}) as Record<string, unknown>
      const noticeHold = trusteeNoticeHold(pm)
      const dncFlag = pm["dnc"] === true || pm["dnc"] === "true"
      // Skiptrace match quality: name-verified numbers connect to the
      // actual owner far more often than address-associated ones.
      const trace = (pm["batchdata_skip_trace"] as Record<string, unknown> | undefined) || {}
      const nameVerified = trace["primary_match_mode"] === "owner_name_verified"
      return {
        ...r,
        equity,
        equityPct,
        daysToSale,
        seenDaysAgo,
        fresh,
        noticeHold,
        dncFlag,
        nameVerified,
      }
    })
    .filter(
      (l) =>
        l.equity > 25000 &&
        !l.dncFlag &&
        !l.noticeHold &&
        (l.phone || "").replace(/\D/g, "").length >= 10
    )
    .sort((a, b) => {
      if (a.fresh !== b.fresh) return a.fresh ? -1 : 1
      if (a.daysToSale !== b.daysToSale)
        return (a.daysToSale ?? 99) - (b.daysToSale ?? 99)
      // Same sale day: dial owner-verified numbers before
      // address-associated ones — they connect to the actual owner
      // far more often.
      if (a.nameVerified !== b.nameVerified) return a.nameVerified ? -1 : 1
      return b.equity - a.equity
    })

  // Outcomes logged in the CRM live in the call history, not on the lead.
  const slugs = candidates.map((l) => l.pipeline_lead_key).filter(Boolean) as string[]
  const finished = new Set<string>()
  for (let i = 0; i < slugs.length; i += 80) {
    const part = slugs.slice(i, i + 80)
    const [refused, closed] = await Promise.all([
      supabaseAdmin.from("dialer_activities").select("listing_slug").eq("outcome", "do_not_call").in("listing_slug", part),
      supabaseAdmin.from("dialer_lead_workflow").select("listing_slug").in("status", ["closed_lost", "closed_won"]).in("listing_slug", part),
    ])
    if (refused.error || closed.error) {
      return { error: "Could not verify call history." }
    }
    for (const r of [...(refused.data ?? []), ...(closed.data ?? [])]) finished.add(r.listing_slug as string)
  }
  // Do-not-call flags, logged refusals and STOP texts under any record of the address.
  let optedOut: Map<string, string>
  try { optedOut = await houseOptOuts(slugs) } catch { return { error: "Could not verify opt-outs." } }
  // A lead with no key cannot be checked, so it is left off.
  const callable = candidates.filter((l) => l.pipeline_lead_key && !finished.has(l.pipeline_lead_key) && !optedOut.has(l.pipeline_lead_key))
  return { candidates, callable }
}
