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
import { supabaseAdmin } from "@/lib/supabase-admin"
import { outreachEnabled, OUTREACH_DISABLED } from "@/lib/message-guards"
import { callEnv, callRefusal, digits10, dncReason, envRefusal, pickLeadPhone, quietHours, toE164 } from "@/lib/crm-calls"
import { dncInputs, textedStop, insertCall, ownerLabel, placeBridgeCall, siteBase, updateCall } from "@/lib/crm-calls-server"

export const dynamic = "force-dynamic"
export const maxDuration = 30

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  if (!outreachEnabled()) return NextResponse.json({ error: OUTREACH_DISABLED }, { status: 409 })
  let body: { id?: unknown; phone?: unknown; kind?: unknown; inboxId?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }

  const env = callEnv(process.env)
  const notSetUp = envRefusal(env)
  if (notSetUp) return NextResponse.json({ error: notSetUp.error }, { status: notSetUp.status })

  const target = body.kind ? await inboxTarget(String(body.kind), String(body.inboxId ?? "")) : await leadTarget(String(body.id ?? "").trim(), body.phone)
  if ("error" in target) return NextResponse.json({ error: target.error }, { status: target.status })
  const refusal = callRefusal({ env, slug: target.slug, holdReason: target.holdReason, phone: target.phone, dnc: target.dnc, quiet: quietHours(new Date()), needsSlug: target.needsSlug })
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status })

  const callId = await insertCall({
    direction: "outbound", listing_slug: target.slug, staging_id: target.stagingId, to_phone: toE164(target.phone), from_phone: toE164(env.from),
    owner_label: target.label, call_status: "queued", ...(target.inbox ? { inbox_kind: target.inbox.kind, inbox_id: target.inbox.id } : {}),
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

type Target = { slug: string | null; stagingId: string | null; phone: string | null; holdReason: string | null; dnc: string | null; label: string; needsSlug: boolean; inbox?: { kind: string; id: string } }
type Failure = { error: string; status: number }
const STOP_REASON = "This number texted us to stop."

/** A CRM lead: the requested number must be one of the lead's own, and the
 *  hold and do-not-call checks run for that number. */
async function leadTarget(id: string, requested: unknown): Promise<Target | Failure> {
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
        ?? (await textedStop(phone) ? STOP_REASON : null)
    } catch {
      return { error: "Could not verify do-not-call flags.", status: 503 }
    }
  }
  return { slug, stagingId: data.lead.id, phone, holdReason, dnc, label: ownerLabel(data.lead.owner_name_records || data.lead.full_name, data.lead.property_address), needsSlug: true }
}

const INBOX_TABLE: Record<string, string> = { homeowner: "homeowner_requests", buyer: "buyer_registrations", partner: "partner_inquiries", inquiry: "general_inquiries" }

/** A site-form contact from the CRM inbox. Not a pipeline lead, so the
 *  call is logged on its own (unmatched); the do-not-call flags a homeowner
 *  request carries still apply. */
async function inboxTarget(kind: string, id: string): Promise<Target | Failure> {
  const table = INBOX_TABLE[kind]
  if (!table || !/^[0-9a-f-]{1,36}$/i.test(id)) return { error: "Inbox record not found.", status: 404 }
  if (!supabaseAdmin) return { error: "Database unavailable.", status: 503 }
  const cols = kind === "homeowner" ? "phone,full_name,phone_metadata" : "phone,full_name"
  const query = supabaseAdmin.from(table).select(cols).eq("id", id)
  // Bot leads must go through leadTarget's research and call-history gates.
  if (kind === "homeowner") query.eq("source", "form")
  const { data, error } = await query.maybeSingle()
  if (error || !data) return { error: "Inbox record not found.", status: 404 }
  const row = data as unknown as { phone: string | null; full_name: string | null; phone_metadata?: unknown }
  const phone = row.phone ? digits10(row.phone) : null
  let dnc = phone ? dncReason({ dialed: phone, primary: phone, metadata: [row.phone_metadata], alternatePhones: [], doNotCallLogged: false }) : null
  try { if (phone && !dnc && await textedStop(phone)) dnc = STOP_REASON } catch { return { error: "Could not verify do-not-call flags.", status: 503 } }
  return { slug: null, stagingId: null, phone, holdReason: null, dnc, label: ownerLabel(row.full_name, null), needsSlug: false, inbox: { kind, id } }
}
