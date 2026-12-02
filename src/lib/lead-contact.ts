import "server-only"
import { coloradoRecord } from "@/lib/colorado-research"
// Who may be contacted on a CRM lead, shared by the lead page (its Call,
// Text and Email buttons) and the click-to-call route, so a hold that hides
// the buttons also refuses the call. The expressions are the lead page's own.

import { churchRecord } from "@/app/crm/closure-receiver-record"
import { probateNotice } from "@/lib/estate-trustee-notices"
import { chattanoogaParcel, rankedCodeCaseSources, researchHeld } from "@/lib/chattanooga-research"
import { warnAsset } from "@/lib/warn-evidence"
import { aircraftAsset } from "@/lib/aircraft-evidence"
import type { AircraftTag, LaneTag, getLead } from "@/lib/crm-data"

export type LeadData = NonNullable<Awaited<ReturnType<typeof getLead>>>

export function phonesOf(primary: string | null, alternates: unknown): string[] {
  const out: string[] = []
  const add = (p: unknown) => {
    const s = typeof p === "string" ? p : p && typeof p === "object" ? String((p as Record<string, unknown>).phone ?? (p as Record<string, unknown>).number ?? "") : ""
    const d = s.replace(/\D/g, "").slice(-10)
    if (d.length === 10 && !out.includes(d)) out.push(d)
  }
  add(primary)
  if (Array.isArray(alternates)) alternates.forEach(add)
  return out.slice(0, 4)
}

/** The lead page's phone list: primary, alternates, then lane-tag phones. */
export function leadPhones(data: LeadData): string[] {
  const { lead } = data
  const chatt = lead.bot_source === "chattanooga_codes"
  const laneTag = chatt || lead.bot_source === "warn_notices" ? null : (lead.raw_payload?.property_lane ?? null) as LaneTag | null
  return phonesOf(lead.phone, [...(Array.isArray(lead.alternate_phones) ? lead.alternate_phones : []), ...(laneTag?.phones ?? [])])
}

/** The lead page's ownerContactHeld. */
export function isOwnerContactHeld(data: LeadData): boolean {
  const { lead } = data
  if (coloradoRecord(lead.bot_source, lead.raw_payload)) return true
  const estate = probateNotice(lead)
  const cityCase = lead.raw_payload?.chattanooga_codes as { case_number?: string } | undefined
  const chatt = lead.bot_source === "chattanooga_codes" ? chattanoogaParcel({
    ...lead, case_number: cityCase?.case_number, parcelReview: lead.raw_payload?.chattanooga_parcel_review,
  }) : null
  const warn = warnAsset(lead, lead.raw_payload ?? {})
  const aircraft = (!warn && Array.isArray(lead.raw_payload?.aircraft) ? lead.raw_payload?.aircraft : []) as AircraftTag[]
  const pp = warn ?? aircraftAsset(lead, aircraft, lead.raw_payload?.personal_property, lead.raw_payload?.personal_property_evidence).pp
  const probate = lead.raw_payload?.probate_review as { contact_hold?: boolean } | undefined
  const metroHeld = !!data.metroDisposition && data.metroDisposition !== "open"
  const review = (lead.raw_payload?.nashville_codes_review ?? {}) as Record<string, unknown>
  return !!estate?.unverified || !!chatt || !!warn || metroHeld || (lead.bot_source === "nashville_codes" && review.owner_changed === true) || !!data.noticeHold || probate?.contact_hold === true || pp?.routable === false
}

/** Why the owner on this lead may not be called, or null. Covers the lead
 *  page's research-only pages (which show no Call button at all),
 *  researchHeld, and ownerContactHeld. */
export function contactHoldReason(data: LeadData, rankedCodeCases: ReadonlySet<string>): string | null {
  const { lead } = data
  if (churchRecord(lead)) return "church closure research record."
  if (lead.bot_source === "hamilton_county_herald" && lead.herald_elapsed_sale_date) return "Herald advertised sale date elapsed."
  if (lead.bot_source === "hud_reo") return "historical HUD record."
  if (researchHeld(lead.bot_source, lead.id, rankedCodeCases) || (rankedCodeCaseSources.includes(lead.bot_source) && !data.opp)) return "research-only record."
  if (isOwnerContactHeld(data)) return "see All details on the lead."
  return null
}
