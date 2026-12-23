// GET /api/cron/pipeline-watch
//
// Daily. Emails when the lead pipeline has stopped or its own alerts did not
// go out. It runs on Vercel with the site's email key, so it does not share
// GitHub's schedule or the pipeline's key. The row it writes lets the pipeline
// notice if this check stops (src/bots/_alert.py, "watcher").
//
// Auth: Authorization: Bearer <CRON_SECRET>, like the other crons.

import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { Resend } from "resend"
import { readPipelineProblems } from "@/lib/pipeline-watch"
import { supabaseAdmin } from "@/lib/supabase-admin"

export const dynamic = "force-dynamic"
export const maxDuration = 60

async function send(problems: string[]): Promise<boolean> {
  const key = (process.env.RESEND_API_KEY || "").trim()
  if (!key) return false
  try {
    const result = await new Resend(key).emails.send({
      from: process.env.FALCO_FROM_EMAIL?.trim() || "FALCO <falco@falco.llc>",
      to: [process.env.FALCO_DIGEST_EMAIL || "yuriarmour@gmail.com"],
      subject: `FALCO pipeline needs a look: ${problems.length} problem${problems.length === 1 ? "" : "s"}`,
      text: [...problems.map((p) => `- ${p}`), "", "Runs: github.com/FalcoAuction/falco-distress-bots/actions", "CRM: falco.llc/crm"].join("\n"),
    })
    return !result.error
  } catch {
    return false
  }
}

export async function GET(req: NextRequest) {
  const secret = (process.env.CRON_SECRET || "").trim()
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const started = new Date().toISOString()
  const problems = await readPipelineProblems()
  const delivered = problems.length === 0 || await send(problems)
  const saved = await supabaseAdmin?.from("bot_run_health").insert({
    bot_source: "pipeline_watch", run_id: randomUUID(), started_at: started, finished_at: new Date().toISOString(),
    status: delivered ? "ok" : "failed", fetched_count: problems.length, parsed_count: problems.length, staged_count: 0, duplicate_count: 0,
    error_message: delivered ? null : "the site's warning email was not delivered", notes: { problems },
  })
  const recorded = Boolean(saved && !saved.error)
  return NextResponse.json({ ok: delivered && recorded, problems, delivered, recorded }, { status: delivered && recorded ? 200 : 500 })
}
