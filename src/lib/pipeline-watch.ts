// Is the lead pipeline running, and did its alerts reach a person? Read from
// bot_run_health by the daily cron (which emails) and by CRM Today (which
// shows a banner), so a dead email key cannot hide a dead pipeline.

import "server-only"
import { supabaseAdmin } from "@/lib/supabase-admin"

type Run = { status: string; started_at: string; notes?: { alerts?: Record<string, string[]> } | null }

// Longest real gap Nov 25 to Dec 23 2026: 24.6 hours for the pipeline, 32.2 for the brief.
const PIPELINE_HOURS = 30
const BRIEF_HOURS = 36

const ago = (at: string, now: Date) => (now.getTime() - Date.parse(at)) / 3_600_000

/** Each argument is the source's latest finished run, or null if it has none. */
export function pipelineProblems(pipeline: Run | null, brief: Run | null, alert: Run | null, now: Date): string[] {
  const out: string[] = []
  if (!pipeline) out.push("The lead pipeline has no finished run on record.")
  else if (ago(pipeline.started_at, now) > PIPELINE_HOURS) out.push(`The lead pipeline last ran ${Math.round(ago(pipeline.started_at, now))} hours ago. It should run twice a day.`)
  if (!brief || ago(brief.started_at, now) > BRIEF_HOURS) out.push("The morning brief has not run in the last day and a half.")
  else if (brief.status !== "ok") out.push("The last morning brief was not delivered.")
  if (alert && alert.status !== "ok") {
    const n = Object.values(alert.notes?.alerts ?? {}).reduce((s, x) => s + x.length, 0)
    out.push(`The last pipeline alert email was not delivered${n ? ` (${n} alert${n === 1 ? "" : "s"})` : ""}.`)
  }
  return out
}

async function latest(source: string): Promise<Run | null> {
  const { data, error } = await supabaseAdmin!.from("bot_run_health").select("status,started_at,notes").eq("bot_source", source)
    .neq("status", "running").order("started_at", { ascending: false }).limit(1)
  if (error) throw new Error("bot_run_health could not be read")
  return (data?.[0] as Run | undefined) ?? null
}

export async function readPipelineProblems(now = new Date()): Promise<string[]> {
  if (!supabaseAdmin) return ["The database is not configured."]
  try {
    return pipelineProblems(...await Promise.all([latest("bot_health_monitor"), latest("morning_brief"), latest("pipeline_alert")]), now)
  } catch {
    return ["The pipeline's run history could not be read."]
  }
}
