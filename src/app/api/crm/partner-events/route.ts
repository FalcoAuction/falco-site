// /api/crm/partner-events: Patrick records what a firm did with a lead after
// accepting it. Rows go to lead_partner_events and are never edited: a fix is
// a new row that names the one it replaces. Admin only. Sends nothing.
//   POST { routing_id, kind, event_date, amount, note, corrects }

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { parseEventInput } from "@/lib/partner-events"
import { addPartnerEvent } from "@/lib/partner-events-server"

export const dynamic = "force-dynamic"

// The CRM has one operator and its session carries no name, so rows are
// signed the way /api/crm/routing signs its writes.
const OPERATOR = "patrick"

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  let body: unknown
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const parsed = parseEventInput(body, new Date())
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const r = await addPartnerEvent(parsed.value, OPERATOR)
  return r.status === 200 ? NextResponse.json({ ok: true, id: r.id }) : NextResponse.json({ error: r.error }, { status: r.status })
}
