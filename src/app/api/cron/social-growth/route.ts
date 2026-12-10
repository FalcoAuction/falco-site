// GET /api/cron/social-growth (Vercel cron, daily at 11:00 UTC, 5am Central,
// before the 8am post)
//
// Scores the posted videos, reorders the queued posts so the likeliest winners
// go first, and saves the day's report (see src/lib/social-growth.ts). A Claude
// routine then reads it from /api/social/growth and writes back suggested
// videos. ?dry=1 returns the report without moving posts or saving.
// Auth: Authorization: Bearer <CRON_SECRET>, like the other crons.

import { NextRequest, NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { runGrowth } from "@/lib/social-growth"

export const dynamic = "force-dynamic"
export const maxDuration = 120

export async function GET(req: NextRequest) {
  const cronSecret = (process.env.CRON_SECRET || "").trim()
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!supabaseAdmin) return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  try {
    const report = await runGrowth({ apply: req.nextUrl.searchParams.get("dry") !== "1" })
    return NextResponse.json({ ok: true, day: report.day, scored: report.scored, queueAhead: report.queueAhead, moved: report.reorder.moved, applied: report.reorder.applied })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 })
  }
}
