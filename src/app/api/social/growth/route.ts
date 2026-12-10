// The daily social growth report, for the Claude routine that suggests videos.
//
//   GET  /api/social/growth   latest report (scores, rankings, queue order)
//   POST /api/social/growth   { day, suggestions }  saves the suggested videos
//                             (markdown) on that day's report for /crm/social
//
// Auth: Authorization: Bearer <SOCIAL_GROWTH_TOKEN>. That token only reaches
// this report: no leads, contacts or other tables.

import { NextRequest, NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { latestGrowth } from "@/lib/social-growth"

export const dynamic = "force-dynamic"

const MAX_SUGGESTIONS = 20_000

function authorized(req: NextRequest) {
  const token = (process.env.SOCIAL_GROWTH_TOKEN || "").trim()
  return token.length >= 32 && req.headers.get("authorization") === `Bearer ${token}`
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const row = await latestGrowth()
  if (!row) return NextResponse.json({ error: "No report yet." }, { status: 404 })
  return NextResponse.json(row)
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!supabaseAdmin) return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  const body = (await req.json().catch(() => null)) as { day?: unknown; suggestions?: unknown } | null
  const day = typeof body?.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null
  const suggestions = typeof body?.suggestions === "string" ? body.suggestions.trim() : ""
  if (!day || !suggestions) return NextResponse.json({ error: "Send { day: 'YYYY-MM-DD', suggestions: '<markdown>' }." }, { status: 400 })
  if (suggestions.length > MAX_SUGGESTIONS) return NextResponse.json({ error: `Suggestions over ${MAX_SUGGESTIONS} characters.` }, { status: 413 })
  const { data, error } = await supabaseAdmin.from("social_growth_reports")
    .update({ suggestions, suggested_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("day", day).select("day")
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: `No report for ${day}.` }, { status: 404 })
  return NextResponse.json({ ok: true, day })
}
