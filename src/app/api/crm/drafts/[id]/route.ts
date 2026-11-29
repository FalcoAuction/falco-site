// POST /api/crm/drafts/[id]: review a pending text draft from the CRM.
//   { action: "approve" }              send the draft as written
//   { action: "edit", body: string }   send the edited text instead
//   { action: "discard" }              send nothing, mark it rejected
//
// Same path as /api/sms/approve-draft (src/lib/sms-draft-approval.ts):
// sendTwilioSms from the business number, A2P gate, quiet hours, the lead's
// do-not-call, opt-out and hold checks, the sms_messages status update and
// the activity log. Run in "crm" mode, which is stricter (see
// sms-draft-approval-server.ts). A call follow-up never advances the
// campaign drip; a campaign draft does, exactly as in the old route.
// The response never contains a phone number.
//
// Auth: CRM admin session.

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { humanizeDraft } from "@/lib/sms-outreach"
import { MAX_DRAFT_CHARS, approveDraft, rejectDraft } from "@/lib/sms-draft-approval"
import { approvalDeps } from "@/lib/sms-draft-approval-server"

export const dynamic = "force-dynamic"
export const maxDuration = 60

const ACTOR = "patrick"

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  if (!supabaseAdmin) return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  const raw = (await params).id
  const id = /^\d{1,15}$/.test(raw) ? Number(raw) : 0
  if (!id) return NextResponse.json({ error: "Draft not found." }, { status: 404 })
  let body: { action?: unknown; body?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const action = String(body.action ?? "")
  if (!["approve", "edit", "discard"].includes(action)) return NextResponse.json({ error: "Unknown action." }, { status: 400 })

  let text: string | null = null
  if (action === "edit") {
    // The no-dash rule holds for hand edits too.
    text = typeof body.body === "string" ? humanizeDraft(body.body) : ""
    if (!text) return NextResponse.json({ error: "The edited text is empty." }, { status: 400 })
    if (text.length > MAX_DRAFT_CHARS) return NextResponse.json({ error: `Keep the text under ${MAX_DRAFT_CHARS} characters.` }, { status: 400 })
  }

  const deps = approvalDeps({ host: req.headers.get("host") || "falco.llc", mode: "crm" })
  const result = action === "discard"
    ? await rejectDraft(deps, { id, actor: ACTOR })
    : await approveDraft(deps, { id, body: text, actor: ACTOR })
  if (!result.ok) {
    const error = result.opted_out ? "The carrier reports this number opted out (STOP). Not sent; discard the draft."
      : result.error.replace(/\+?\d[\d\s().-]{5,}\d/g, "[number]")
    return NextResponse.json({ error }, { status: result.status })
  }
  return NextResponse.json(result.action === "sent"
    ? { ok: true, action: "sent", parts: result.parts }
    : { ok: true, action: "discarded" })
}
