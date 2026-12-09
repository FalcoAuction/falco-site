// GET /api/cron/social (Vercel cron, seven times a day: 8am, 10am, noon, 2pm, 4pm, 6pm, 8pm Central)
//
// 1. Publishes every queued post whose time has come (Instagram + Facebook).
// 2. Pulls new comments on posts from the last 14 days.
// 3. Sorts new comments and DMs: fixed thank-you replies for the simple
//    ones when SOCIAL_AUTO_REPLY=1, everything else to /crm/social.
// 4. Snapshots today's account and post metrics.
//
// Does nothing until the META_* env vars are set.
// Auth: Authorization: Bearer <CRON_SECRET>, like the other crons.

import { NextRequest, NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { metaConfig } from "@/lib/meta"
import { pollComments, publishDue, syncMetrics, triage } from "@/lib/social"

export const dynamic = "force-dynamic"
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const cronSecret = (process.env.CRON_SECRET || "").trim()
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!supabaseAdmin) return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  if (!metaConfig()) return NextResponse.json({ ok: true, skipped: "Meta is not connected." })

  const publish = await publishDue(5, 120_000)
  const newComments = await pollComments().catch(() => 0)
  const replies = await triage().catch(() => ({ auto: 0, queued: 0 }))
  const metrics = await syncMetrics().catch(() => ({ posts: 0, errors: 1 }))
  return NextResponse.json({ ok: true, publish, newComments, replies, metrics })
}
