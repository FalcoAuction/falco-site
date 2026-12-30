// Twilio voice webhooks for the business number. Every request must carry a
// valid X-Twilio-Signature (auth token, full URL with query string); there
// is no opt-out switch here.
//
//   bridge     operator answered an outbound bridge: announce, dial the owner
//   whisper    played to the called party before connecting (the notice)
//   inbound    a call TO the business number: notice, forward to operator
//   dial-done  Dial action: logs an unanswered owner, or sends a missed
//              inbound call to voicemail
//   status     parent call status (outbound bridge)
//   recording  recording ready: transcribe, summarize, apply to the CRM
//   hangup     end of voicemail
//
// Configure in the Twilio console (business number, Voice):
//   A call comes in  -> https://falco.llc/api/voice/inbound (POST)
// The outbound bridge passes its own URLs when the call is placed.

import { NextRequest, NextResponse, after } from "next/server"
import { callsEnabled } from "@/lib/message-guards"
import {
  HANGUP_TWIML, RECORDING_NOTICE, bridgeTwiml, digits10, greetingPlay, inboundTwiml, sayTwiml, toE164, voicemailTwiml,
  processRecording, processUnanswered,
} from "@/lib/crm-calls"
import {
  callDeps, findLeadByPhone, getCall, siteBase, updateCall, upsertInboundCall, verifyTwilio,
} from "@/lib/crm-calls-server"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const twiml = (xml: string) => new NextResponse(xml, { status: 200, headers: { "Content-Type": "text/xml" } })
const UNANSWERED = new Set(["no-answer", "busy", "failed", "canceled"])

export async function POST(req: NextRequest, { params }: { params: Promise<{ step: string }> }) {
  const step = (await params).step
  const form = Object.fromEntries(new URLSearchParams(await req.text()))
  if (!verifyTwilio(req, form)) return new NextResponse("Forbidden", { status: 403 })
  // No bridge leg, recording/AI work or paid forwarding while the release is parked.
  // Continue accepting terminal status callbacks so existing call records settle.
  if (!callsEnabled() && step !== "status") return twiml(HANGUP_TWIML)

  const callId = req.nextUrl.searchParams.get("c") || ""
  const base = siteBase(req)
  const from = toE164(process.env.TWILIO_FROM_NUMBER) || ""
  const operator = toE164(process.env.FALCO_OPERATOR_PHONE) || ""

  if (step === "hangup") return twiml(HANGUP_TWIML)

  if (step === "inbound") {
    const caller = form.From || ""
    if (!operator || !form.CallSid) return twiml(sayTwiml("Sorry, no one is available. Please call back later."))
    if (digits10(caller) === digits10(operator)) return twiml(sayTwiml("This is the FALCO line."))
    const lead = await findLeadByPhone(caller).catch(() => null)
    const id = await upsertInboundCall({
      call_sid: form.CallSid, direction: "inbound", from_phone: toE164(caller), to_phone: toE164(form.To),
      listing_slug: lead?.slug ?? null, staging_id: lead?.stagingId ?? null, owner_label: lead?.label ?? null, call_status: "ringing",
    })
    // The forwarded leg shows the business number, so the operator can tell a FALCO call from a personal one
    // before answering. The operator leg plays nothing; the CRM names the caller.
    // Without a row the call still connects, with the notice, unrecorded.
    if (!id) return twiml(`<?xml version="1.0" encoding="UTF-8"?><Response>${greetingPlay(base)}<Dial${from ? ` callerId="${from}"` : ""} timeout="20"><Number>${operator}</Number></Dial></Response>`)
    return twiml(inboundTwiml({ operatorE164: operator, callerId: from, base, callId: id }))
  }

  const call = await getCall(callId)
  if (!call) return step === "status" || step === "recording" ? new NextResponse("", { status: 200 }) : twiml(HANGUP_TWIML)

  if (step === "bridge") {
    if (call.direction !== "outbound" || !call.to_phone || !from) return twiml(HANGUP_TWIML)
    if (!call.call_sid && form.CallSid) await updateCall(call.id, { call_sid: form.CallSid })
    await updateCall(call.id, { call_status: "in-progress" })
    return twiml(bridgeTwiml({ label: call.owner_label || "the owner", ownerE164: call.to_phone, callerId: from, base, callId: call.id }))
  }

  if (step === "whisper") {
    // Outbound only: the owner hears the notice. Inbound legs carry no whisper.
    return twiml(call.direction === "outbound" ? sayTwiml(RECORDING_NOTICE) : `<?xml version="1.0" encoding="UTF-8"?><Response/>`)
  }

  if (step === "dial-done") {
    const dialStatus = form.DialCallStatus || ""
    const duration = Number(form.DialCallDuration) || null
    await updateCall(call.id, { dial_status: dialStatus, ...(duration ? { duration_seconds: duration } : {}) })
    if (!UNANSWERED.has(dialStatus)) return twiml(HANGUP_TWIML)
    if (call.direction === "inbound") {
      await updateCall(call.id, { voicemail: true })
      return twiml(voicemailTwiml({ base, callId: call.id }))
    }
    after(async () => { await processUnanswered(callDeps(), { callId: call.id, dialStatus }).catch(() => console.error("unanswered call log failed")) })
    return twiml(HANGUP_TWIML)
  }

  if (step === "status") {
    const status = form.CallStatus || ""
    const patch: Record<string, unknown> = { call_status: status }
    // The operator never picked up his own leg: the owner was never dialed.
    if (call.direction === "outbound" && UNANSWERED.has(status) && !call.dial_status && call.ai_status === "pending") {
      Object.assign(patch, { ai_status: "applied", log_note: "You did not answer, so the owner was not dialed." })
    }
    await updateCall(call.id, patch)
    return new NextResponse("", { status: 200 })
  }

  if (step === "recording") {
    const status = form.RecordingStatus || ""
    const recordingSid = form.RecordingSid || ""
    if ((status === "completed" && recordingSid) || status === "absent") {
      await updateCall(call.id, {
        ...(Number(form.RecordingDuration) ? { recording_duration: Number(form.RecordingDuration) } : {}),
        ...(Number(form.RecordingChannels) ? { recording_channels: Number(form.RecordingChannels) } : {}),
        ...(call.voicemail && Number(form.RecordingDuration) ? { duration_seconds: Number(form.RecordingDuration) } : {}),
      })
      after(async () => {
        await processRecording(callDeps(), { callId: call.id, recordingSid, status }).catch(() => console.error("call recording processing failed"))
      })
    }
    return new NextResponse("", { status: 200 })
  }

  return new NextResponse("Not found", { status: 404 })
}

export async function GET() {
  return new NextResponse("FALCO voice webhook OK", { status: 200 })
}
