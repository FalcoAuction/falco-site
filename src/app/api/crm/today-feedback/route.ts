// /api/crm/today-feedback: Patrick's verdict on one of Today's five. Rows go
// to crm_today_feedback and are never edited: a changed mind is a new row.
// Admin only. Sends nothing, and holds or re-ranks nothing.
//   POST { lead_id, verdict, reason, note }

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { parseFeedbackInput } from "@/lib/today-feedback"
import { addFeedback } from "@/lib/today-feedback-server"

export const dynamic = "force-dynamic"

// The CRM has one operator and its session carries no name, so rows are
// signed the way /api/crm/partner-events signs its writes.
const OPERATOR = "patrick"

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  let body: unknown
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const parsed = parseFeedbackInput(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const r = await addFeedback(parsed.value, OPERATOR)
  return r.status === 200 ? NextResponse.json({ ok: true, recorded: r.recorded }) : NextResponse.json({ error: r.error }, { status: r.status })
}
