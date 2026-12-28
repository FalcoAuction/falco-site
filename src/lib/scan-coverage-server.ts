import "server-only"
// The last runs of the five rotating scanners with the position each saved
// (bot_run_health notes.scan). One small read by bot name; the staging table
// is not touched. null when it cannot be read.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { SCANNER_NAMES, type ScanRun } from "@/lib/scan-coverage"

export async function recentScanRuns(): Promise<ScanRun[] | null> {
  if (!supabaseAdmin) return null
  const { data, error } = await supabaseAdmin.from("bot_run_health").select("bot_source,started_at,finished_at,scan:notes->scan")
    .in("bot_source", SCANNER_NAMES).neq("status", "running").order("started_at", { ascending: false }).limit(80)
  if (error) return null
  return ((data ?? []) as unknown as (ScanRun | null)[]).filter((r): r is ScanRun => Boolean(r))
}
