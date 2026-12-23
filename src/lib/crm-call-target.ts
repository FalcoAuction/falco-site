import "server-only"
// Who a click to call on a CRM lead would reach, and every reason it may not.
// Out of the /api/crm/calls route so the daily safety check (gate-check.ts)
// runs this same code without being able to place a call.

import { getLead } from "@/lib/crm-data"
import { rankedCodeCaseIds } from "@/lib/chattanooga-research"
import { contactHoldReason, leadPhones } from "@/lib/lead-contact"
import { dncReason, pickLeadPhone } from "@/lib/crm-calls"
import { houseRefusal } from "@/lib/house-opt-outs"
import { dncInputs, ownerLabel, textedStop } from "@/lib/crm-calls-server"

export type CallTarget = { slug: string | null; stagingId: string | null; phone: string | null; holdReason: string | null; dnc: string | null; label: string; needsSlug: boolean; inbox?: { kind: string; id: string } }
export type CallFailure = { error: string; status: number }
export const STOP_REASON = "This number texted us to stop."

/** A CRM lead: the requested number must be one of the lead's own, and the
 *  hold and do-not-call checks run for that number. */
export async function leadTarget(id: string, requested: unknown): Promise<CallTarget | CallFailure> {
  const data = await getLead(id)
  if (!data) return { error: "Lead not found.", status: 404 }
  const slug = data.lead.pipeline_lead_key
  let holdReason: string | null
  try { holdReason = contactHoldReason(data, await rankedCodeCaseIds()) } catch { return { error: "Unable to verify research holds.", status: 503 } }
  const phones = leadPhones(data)
  const phone = pickLeadPhone(phones, requested)
  if (!phone && phones.length && requested) return { error: "That number is not on this lead.", status: 400 }
  let dnc: string | null = null
  if (slug && phone && !holdReason) {
    try {
      const inputs = await dncInputs(slug)
      dnc = dncReason({ dialed: phone, primary: data.lead.phone, metadata: inputs.metadata, alternatePhones: data.lead.alternate_phones, doNotCallLogged: inputs.doNotCallLogged })
        ?? (await textedStop(phone) ? STOP_REASON : null) ?? await houseRefusal(slug)
    } catch {
      return { error: "Could not verify do-not-call flags.", status: 503 }
    }
  }
  return { slug, stagingId: data.lead.id, phone, holdReason, dnc, label: ownerLabel(data.lead.owner_name_records || data.lead.full_name, data.lead.property_address), needsSlug: true }
}
