import "server-only"
// The latest source timing summary the bots saved (bot_run_health, source
// "source_timing", one small row a day). null when it cannot be read; a
// summary of null when the bots have not measured yet.

import { supabaseAdmin } from "@/lib/supabase-admin"
import type { TimingSummary } from "@/lib/source-timing"

export async function latestSourceTiming(): Promise<{ summary: TimingSummary | null; measuredAt: string | null } | null> {
  if (!supabaseAdmin) return null
  const { data, error } = await supabaseAdmin.from("bot_run_health").select("started_at,finished_at,notes")
    .eq("bot_source", "source_timing").eq("status", "ok").order("started_at", { ascending: false }).limit(1)
  if (error) return null
  const row = data?.[0] as { started_at: string; finished_at: string | null; notes: TimingSummary | null } | undefined
  const notes = row?.notes && typeof row.notes === "object" && !Array.isArray(row.notes) ? row.notes : null
  return { summary: notes, measuredAt: row ? row.finished_at ?? row.started_at : null }
}
