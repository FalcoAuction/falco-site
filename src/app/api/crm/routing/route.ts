// /api/crm/routing: record that a lead was handed to an auction firm, and
// the firm's answer later. Rows go to lead_partner_routings; the dialer
// workflow and its status are left alone. Admin only.
//   POST  { id, firm_slug, note }                    route a lead to a firm
//   PATCH { routing_id, outcome, outcome_note }      accepted / declined / no_response (null reopens)

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { AUCTION_FIRMS } from "@/lib/auction-firms"
import { parseOutcomeInput, parseRouteInput } from "@/lib/partner-routing"

export const dynamic = "force-dynamic"

// The CRM has one operator and its session carries no name, so rows are
// signed the way /api/crm/contents signs its writes.
const OPERATOR = "patrick"

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured." }, { status: 500 })
  let body: unknown
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const parsed = parseRouteInput(body, AUCTION_FIRMS.map((f) => f.slug))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { stagingId, firmSlug, note } = parsed.value

  const lead = await supabaseAdmin.from("homeowner_requests_staging").select("id,pipeline_lead_key").eq("id", stagingId).maybeSingle()
  if (lead.error) return NextResponse.json({ error: lead.error.message }, { status: 500 })
  if (!lead.data) return NextResponse.json({ error: "Lead not found." }, { status: 404 })

  const firm = AUCTION_FIRMS.find((f) => f.slug === firmSlug)!
  const ins = await supabaseAdmin.from("lead_partner_routings").insert({
    staging_id: stagingId, listing_slug: lead.data.pipeline_lead_key ?? null, firm_slug: firm.slug, firm_name: firm.name,
    note, routed_by: OPERATOR,
  }).select("id").single()
  // 23505: the open-routing unique index. The lead is already with this firm.
  if (ins.error?.code === "23505") return NextResponse.json({ error: `This lead is already routed to ${firm.name} and waiting on an answer.` }, { status: 409 })
  if (ins.error) return NextResponse.json({ error: ins.error.message }, { status: 500 })
  return NextResponse.json({ ok: true, id: ins.data.id })
}

export async function PATCH(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured." }, { status: 500 })
  let body: unknown
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const parsed = parseOutcomeInput(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { routingId, outcome, note } = parsed.value
  const now = new Date().toISOString()
  const up = await supabaseAdmin.from("lead_partner_routings").update({
    outcome, outcome_note: note, outcome_by: outcome ? OPERATOR : null, outcome_at: outcome ? now : null, updated_at: now,
  }).eq("id", routingId).select("id")
  // 23505: reopening would make a second open routing to the same firm.
  if (up.error?.code === "23505") return NextResponse.json({ error: "A newer routing to this firm is still open." }, { status: 409 })
  if (up.error) return NextResponse.json({ error: up.error.message }, { status: 500 })
  if (!up.data?.length) return NextResponse.json({ error: "Routing not found." }, { status: 404 })
  return NextResponse.json({ ok: true })
}
