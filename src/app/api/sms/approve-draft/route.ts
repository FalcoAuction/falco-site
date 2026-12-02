// POST /api/sms/approve-draft
//
// Patrick's review actions on pending_approval drafts (campaign dry
// runs, brain escalations, low-confidence holds).
//
// Body:
//   { id: number, action: "approve" | "reject", body?: string }
//
// approve → send the draft (optionally edited) via Twilio, mark the
//   message manually_sent, log the activity, and advance the lead's
//   campaign sequence (step+1, humanized next touch) so an approved
//   opener flows straight into the normal drip.
// reject → mark failed with escalation_reason rejected_by_reviewer.
//   If the sequence was paused on this draft, it stays paused —
//   rejection is a human "not this lead / not this message" signal.
//
// Same hard rails as every send path: A2P gate, DNC check, quiet
// hours. Auth: dialer or operator session.
//
// The logic lives in src/lib/sms-draft-approval.ts, shared with the CRM
// review (/api/crm/drafts/[id]); this route runs it in "legacy" mode, with
// the same checks and drip behavior it always had.

import { NextRequest, NextResponse } from "next/server"
import { getDialerOrOperatorSession } from "@/lib/dialer-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { approveDraft, rejectDraft } from "@/lib/sms-draft-approval"
import { approvalDeps } from "@/lib/sms-draft-approval-server"
import { outreachEnabled, OUTREACH_DISABLED } from "@/lib/message-guards"

export const dynamic = "force-dynamic"
export const maxDuration = 60

export async function POST(req: NextRequest) {
  const session = getDialerOrOperatorSession(req)
  if (!session) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  }
  if (!supabaseAdmin) {
    return NextResponse.json({ error: "db not configured" }, { status: 503 })
  }

  let body: { id?: number; action?: string; body?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  }
  const id = body.id
  const action = (body.action || "").trim()
  if (!id || !["approve", "reject"].includes(action)) {
    return NextResponse.json({ error: "id + action (approve|reject) required." }, { status: 400 })
  }

  if (action === "approve" && !outreachEnabled()) return NextResponse.json({ error: OUTREACH_DISABLED }, { status: 409 })

  const deps = approvalDeps({ host: req.headers.get("host") || "falco.llc", mode: "legacy" })
  const actor = session.caller || "reviewer"
  const result = action === "reject"
    ? await rejectDraft(deps, { id, actor })
    : await approveDraft(deps, { id, body: body.body, actor })

  if (!result.ok) {
    return NextResponse.json(
      result.opted_out === undefined ? { error: result.error } : { error: result.error, opted_out: result.opted_out },
      { status: result.status }
    )
  }
  if (result.action === "rejected") return NextResponse.json({ ok: true, action: "rejected" })
  return NextResponse.json({ ok: true, action: "sent", sid: result.sid, parts: result.parts })
}
