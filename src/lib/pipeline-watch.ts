// Is the lead pipeline running, did its alerts reach a person, is the weekly
// database backup recent, and did the daily safety check (gate-check.ts) find
// every contact hold working? Read from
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

// The weekly database backup (bots repo, src/bots/db_backup.py) writes one
// db_backup row a run. "ok" and "partial" runs passed their restore check and
// were stored; "failed" and "skipped" runs stored nothing.
export type BackupRun = { status: string; started_at: string; notes?: { tables?: number; rows?: number; bytes?: number; drill?: string; skipped?: string[] } | null }
// It runs on Sundays; nine days allows one late or slow run before anyone is told.
const BACKUP_DAYS = 9
const stored = (r: BackupRun) => r.status === "ok" || r.status === "partial"
const centralDay = (at: string) => new Date(at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function backupTrouble(run: BackupRun): string {
  if (run.status === "skipped") return "The last run did nothing because it is not set up yet."
  if (run.status === "partial") return `The last run left out ${plural(run.notes?.skipped?.length ?? 0, "table")}.`
  return run.notes?.drill === "failed" ? "The last run failed its restore check, so nothing was stored." : "The last run did not finish, so nothing was stored."
}

/** `runs` are the finished db_backup rows, newest first. Nothing is reported
 *  until a first row exists: before the backup's first Sunday there is nothing
 *  to be late. After that, an old, failed, skipped or incomplete backup is. */
export function backupProblems(runs: BackupRun[], now: Date): string[] {
  const last = runs[0]
  if (!last) return []
  const good = runs.find(stored)
  if (!good) return [`No database backup has been stored yet. ${backupTrouble(last)}`]
  const days = Math.floor(ago(good.started_at, now) / 24)
  if (last !== good) return [`The last database backup is ${plural(days, "day")} old. ${backupTrouble(last)}`]
  if (days > BACKUP_DAYS) return [`The last database backup is ${plural(days, "day")} old. It should run every Sunday.`]
  return last.status === "partial" ? [`The last database backup is incomplete. ${backupTrouble(last)}`] : []
}

/** One plain line for the data health page. */
export function backupLine(runs: BackupRun[]): string {
  const last = runs[0], good = runs.find(stored)
  if (!last) return "No backup has run yet."
  if (!good) return `No backup has been stored yet. ${backupTrouble(last)}`
  const n = good.notes ?? {}
  const size = n.bytes == null ? "size not recorded" : n.bytes >= 1_048_576 ? `${Math.round(n.bytes / 1_048_576)} MB` : `${Math.max(1, Math.round(n.bytes / 1024))} KB`
  const line = `Last backup ${centralDay(good.started_at)}: ${plural(n.tables ?? 0, "table")}, ${size}, restore check ${n.drill === "passed" ? "passed" : "not recorded"}.`
  return last === good && last.status === "ok" ? line : `${line} ${backupTrouble(last)}`
}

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

export async function readBackupRuns(): Promise<BackupRun[]> {
  const { data, error } = await supabaseAdmin!.from("bot_run_health").select("status,started_at,notes").eq("bot_source", "db_backup")
    .neq("status", "running").order("started_at", { ascending: false }).limit(8)
  if (error) throw new Error("bot_run_health could not be read")
  return ((data ?? []) as (BackupRun | null)[]).filter((r): r is BackupRun => Boolean(r))
}

/** `gates` is what the safety check found just now; without it the last saved
 *  result is read. */
export async function readPipelineProblems(now = new Date(), gates?: string[]): Promise<string[]> {
  if (!supabaseAdmin) return [...(gates ?? []), "The database is not configured."]
  try {
    const [pipeline, brief, alert, watch, backups] = await Promise.all([latest("bot_health_monitor"), latest("morning_brief"), latest("pipeline_alert"), gates ? null : latest("pipeline_watch"), readBackupRuns()])
    return [...(gates ?? gateProblems(watch, now)), ...pipelineProblems(pipeline, brief, alert, now), ...backupProblems(backups, now)]
  } catch {
    return [...(gates ?? []), "The pipeline's run history could not be read."]
  }
}
