// PATCH /api/crm/calls/[id]: edit an AI call-log entry.
//   { summary?: string, nextAction?: DialerNextAction, nextActionAt?: ISO | null }
// The summary rewrites the AI activity's note (marked edited); the next
// action goes through upsertWorkflow like the manual log form. Undo stays
// available and still restores what the lead had before the AI entry.
// POST /api/crm/calls/[id] with { action: "undo" } undoes the entry.
// Auth: CRM admin session.

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { getWorkflow, upsertWorkflow, type DialerNextAction } from "@/lib/dialer-data"
import { activityRefusal } from "@/lib/crm-activity-guard"
import { AI_NOTE_PREFIX, NEXT_ACTIONS, describeCall, undoCallLog } from "@/lib/crm-calls"
import { getCall, undoDeps, updateCall } from "@/lib/crm-calls-server"

export const dynamic = "force-dynamic"

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  if (!supabaseAdmin) return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const call = await getCall((await params).id)
  if (!call || !call.listing_slug || call.ai_status !== "applied" || call.undone_at || !call.activity_id) {
    return NextResponse.json({ error: "This call has no AI entry to edit." }, { status: 409 })
  }
  const slug = call.listing_slug
  const summary = typeof body.summary === "string" ? body.summary.replace(/\s*[—–]\s*/g, ", ").trim().slice(0, 2000) : null
  const nextAction = body.nextAction ? String(body.nextAction) as DialerNextAction : null
  if (nextAction && !(NEXT_ACTIONS as readonly string[]).includes(nextAction)) return NextResponse.json({ error: "Invalid next action." }, { status: 400 })
  const nextActionAt = body.nextActionAt ? new Date(String(body.nextActionAt)) : null
  if (nextActionAt && Number.isNaN(nextActionAt.getTime())) return NextResponse.json({ error: "Invalid date." }, { status: 400 })
  const touchesWorkflow = !!nextAction || "nextActionAt" in body
  if (!summary && !touchesWorkflow) return NextResponse.json({ error: "Nothing to change." }, { status: 400 })

  const refusal = await activityRefusal(slug, !touchesWorkflow)
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status })

  if (summary) {
    const { error } = await supabaseAdmin.from("dialer_activities")
      .update({ notes: `${AI_NOTE_PREFIX} ${describeCall(call)}. ${summary} [Edited by patrick]`.slice(0, 4000) }).eq("id", call.activity_id)
    if (error) return NextResponse.json({ error: "Could not save the summary." }, { status: 500 })
    await updateCall(call.id, { ai_result: call.ai_result ? { ...call.ai_result, summary } : null })
  }
  if (touchesWorkflow) {
    const wf = await upsertWorkflow(slug, {
      ...(nextAction ? { nextAction } : {}),
      ...("nextActionAt" in body ? { nextActionAt: nextActionAt ? nextActionAt.toISOString() : null } : {}),
      updatedBy: "patrick",
    })
    if (!wf) return NextResponse.json({ error: "Could not update the next action." }, { status: 500 })
    // Keep undo working: it compares against the lead as this entry left it.
    const now = await getWorkflow(slug)
    await updateCall(call.id, { applied_workflow: { status: now.status, nextAction: now.nextAction, nextActionAt: now.nextActionAt ?? null } })
  }
  return NextResponse.json({ ok: true })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  let body: { action?: unknown }
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  if (body.action !== "undo") return NextResponse.json({ error: "Unknown action." }, { status: 400 })
  const call = await getCall((await params).id)
  if (call?.listing_slug) {
    const refusal = await activityRefusal(call.listing_slug, false)
    if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status })
  }
  const result = await undoCallLog(undoDeps(), (await params).id)
  return result.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: result.error }, { status: result.status })
}
