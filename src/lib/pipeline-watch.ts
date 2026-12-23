// Is the lead pipeline running, did its alerts reach a person, and did the
// daily safety check (gate-check.ts) find every contact hold working? Read from
// bot_run_health by the daily cron (which emails) and by CRM Today (which
// shows a banner), so a dead email key cannot hide a dead pipeline.

import "server-only"
import { supabaseAdmin } from "@/lib/supabase-admin"

type Run = { status: string; started_at: string; notes?: { alerts?: Record<string, string[]>; gates?: string[] } | null }

// Longest real gap Nov 25 to Dec 23 2026: 24.6 hours for the pipeline, 32.2 for the brief.
const PIPELINE_HOURS = 30
const BRIEF_HOURS = 36
const GATE_HOURS = 30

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

/** The safety check's findings, from the daily cron's latest row. No finding
 *  is only good news when the check ran, and ran recently. */
export function gateProblems(watch: Run | null, now: Date): string[] {
  const found = watch?.notes?.gates
  if (!watch || !Array.isArray(found)) return ["The daily safety check of do-not-call and other holds has not run yet."]
  if (ago(watch.started_at, now) > GATE_HOURS) return [`The daily safety check last ran ${Math.round(ago(watch.started_at, now))} hours ago.`, ...found]
  return found
}

async function latest(source: string): Promise<Run | null> {
  const { data, error } = await supabaseAdmin!.from("bot_run_health").select("status,started_at,notes").eq("bot_source", source)
    .neq("status", "running").order("started_at", { ascending: false }).limit(1)
  if (error) throw new Error("bot_run_health could not be read")
  return (data?.[0] as Run | undefined) ?? null
}

/** `gates` is what the safety check found just now; without it the last saved
 *  result is read. */
export async function readPipelineProblems(now = new Date(), gates?: string[]): Promise<string[]> {
  if (!supabaseAdmin) return [...(gates ?? []), "The database is not configured."]
  try {
    const [pipeline, brief, alert, watch] = await Promise.all([latest("bot_health_monitor"), latest("morning_brief"), latest("pipeline_alert"), gates ? null : latest("pipeline_watch")])
    return [...(gates ?? gateProblems(watch, now)), ...pipelineProblems(pipeline, brief, alert, now)]
  } catch {
    return [...(gates ?? []), "The pipeline's run history could not be read."]
  }
}
