// GET /api/cron/call-recordings (daily, Vercel cron)
//
// 1. Deletes call recordings from Twilio RECORDING_RETENTION_DAYS after the
//    call. The transcript and the AI summary stay in crm_calls.
// 2. Marks calls whose AI log never finished (no recording arrived, or a
//    run died mid-way) as needs review, so nothing waits silently.
//
// Auth: Authorization: Bearer <CRON_SECRET>, like the other crons.

import { NextRequest, NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { RECORDING_RETENTION_DAYS } from "@/lib/crm-calls"
import { deleteRecording } from "@/lib/crm-calls-server"

export const dynamic = "force-dynamic"
export const maxDuration = 120

const BATCH = 100
const STUCK_HOURS = 2

export async function GET(req: NextRequest) {
  const cronSecret = (process.env.CRON_SECRET || "").trim()
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!supabaseAdmin) return NextResponse.json({ error: "Database unavailable." }, { status: 503 })

  const cutoff = new Date(Date.now() - RECORDING_RETENTION_DAYS * 86400000).toISOString()
  const { data, error } = await supabaseAdmin.from("crm_calls").select("id,recording_sid")
    .not("recording_sid", "is", null).is("recording_deleted_at", null).lt("created_at", cutoff).order("created_at").limit(BATCH)
  if (error) return NextResponse.json({ error: "Could not read calls." }, { status: 503 })
  let deleted = 0, failed = 0
  for (const row of (data ?? []) as { id: string; recording_sid: string }[]) {
    const gone = await deleteRecording(row.recording_sid).catch(() => false)
    if (!gone) { failed++; continue }
    await supabaseAdmin.from("crm_calls").update({ recording_deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", row.id)
    deleted++
  }

  const stuckBefore = new Date(Date.now() - STUCK_HOURS * 3600000).toISOString()
  const stuck = await supabaseAdmin.from("crm_calls")
    .update({ ai_status: "needs_review", ai_error: "no AI log: the recording never arrived or processing stopped", updated_at: new Date().toISOString() })
    .in("ai_status", ["pending", "processing"]).lt("updated_at", stuckBefore).is("activity_id", null).select("id")

  return NextResponse.json({ ok: true, retentionDays: RECORDING_RETENTION_DAYS, deleted, failed, markedForReview: stuck.data?.length ?? 0 })
}
