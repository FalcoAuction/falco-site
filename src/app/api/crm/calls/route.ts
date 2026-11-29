// POST /api/crm/calls: click to call from a CRM lead page.
//
// Body: { id: "<staging lead id>" }
//
// Twilio rings the operator's own phone (FALCO_OPERATOR_PHONE). When he
// answers he hears who he is about to reach and the recording notice, then
// Twilio dials the owner with the business number (TWILIO_FROM_NUMBER) as
// caller ID; the owner hears the notice before they are connected. See
// /api/voice/[step] for the TwiML and the AI call log.
//
// Refuses when calling is not configured, the lead has no pipeline key,
// owner contact is held (the lead page's own hold logic), there is no
// phone, the number or lead is flagged do not call, or it is outside
// 8am to 9pm Central. The response never contains a phone number.
//
// Auth: CRM admin session.

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { getLead } from "@/lib/crm-data"
import { rankedCodeCaseIds } from "@/lib/chattanooga-research"
import { contactHoldReason, leadPhones } from "@/lib/lead-contact"
import { callEnv, callRefusal, dncReason, envRefusal, quietHours, toE164 } from "@/lib/crm-calls"
import { dncInputs, insertCall, ownerLabel, placeBridgeCall, siteBase, updateCall } from "@/lib/crm-calls-server"

export const dynamic = "force-dynamic"
export const maxDuration = 30

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  let body: { id?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const id = String(body.id ?? "").trim()

  const env = callEnv(process.env)
  const notSetUp = envRefusal(env)
  if (notSetUp) return NextResponse.json({ error: notSetUp.error }, { status: notSetUp.status })

  const data = await getLead(id)
  if (!data) return NextResponse.json({ error: "Lead not found." }, { status: 404 })
  const slug = data.lead.pipeline_lead_key
  let holdReason: string | null
  try { holdReason = contactHoldReason(data, await rankedCodeCaseIds()) } catch { return NextResponse.json({ error: "Unable to verify research holds." }, { status: 503 }) }
  const phone = leadPhones(data)[0] ?? null

  let dnc: string | null = null
  if (slug && phone && !holdReason) {
    try {
      const inputs = await dncInputs(slug)
      dnc = dncReason({ dialed: phone, primary: data.lead.phone, metadata: inputs.metadata, alternatePhones: data.lead.alternate_phones, doNotCallLogged: inputs.doNotCallLogged })
    } catch {
      return NextResponse.json({ error: "Could not verify do-not-call flags." }, { status: 503 })
    }
  }
  const refusal = callRefusal({ env, slug, holdReason, phone, dnc, quiet: quietHours(new Date()) })
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status })

  const callId = await insertCall({
    direction: "outbound", listing_slug: slug, staging_id: data.lead.id, to_phone: toE164(phone), from_phone: toE164(env.from),
    owner_label: ownerLabel(data.lead.owner_name_records || data.lead.full_name, data.lead.property_address), call_status: "queued",
  })
  if (!callId) return NextResponse.json({ error: "Could not start the call log." }, { status: 503 })

  const placed = await placeBridgeCall({ operator: toE164(env.operator) as string, from: toE164(env.from) as string, base: siteBase(req), callId })
  if (!placed.ok) {
    await updateCall(callId, { call_status: "failed", ai_status: "applied", log_note: "The call could not be placed." })
    return NextResponse.json({ error: placed.error }, { status: 502 })
  }
  await updateCall(callId, { call_sid: placed.sid })
  return NextResponse.json({ ok: true, callId, message: "Calling your phone. Answer it to be connected." })
}
