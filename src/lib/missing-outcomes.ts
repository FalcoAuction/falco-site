import "server-only"
// Calls from the last week with no outcome on the lead, for CRM Today. Two
// small keyed reads: crm_calls by its created_at index, then the activity of
// the leads in hand. Only calls through the business number are in crm_calls;
// one dialed straight from a phone leaves no record to find.

import { supabaseAdmin } from "@/lib/supabase-admin"

export type MissingCall = { id: string; listing_slug: string; staging_id: string | null; owner_label: string | null; direction: string; created_at: string }
type Logged = { listing_slug: string; occurred_at: string }

const DAYS = 7
/** The recording and the AI log get this long before a call counts as missed. */
const SETTLE_MS = 30 * 60_000
const LIMIT = 100

/** The calls with nothing logged on their lead at or after the call. */
export function withoutOutcome(calls: MissingCall[], logged: Logged[]): MissingCall[] {
  return calls.filter((c) => !logged.some((a) => a.listing_slug === c.listing_slug && Date.parse(a.occurred_at) >= Date.parse(c.created_at)))
}

/** Null when it could not be read, which must not look like nothing missing. */
export async function readMissingOutcomes(now: Date = new Date()): Promise<MissingCall[] | null> {
  if (!supabaseAdmin) return null
  try {
    // applied, undone and unmatched calls are settled; these three never got an outcome.
    const calls = await supabaseAdmin.from("crm_calls").select("id,listing_slug,staging_id,owner_label,direction,created_at")
      .in("ai_status", ["pending", "processing", "needs_review"]).not("listing_slug", "is", null)
      .gte("created_at", new Date(now.getTime() - DAYS * 86_400_000).toISOString()).lte("created_at", new Date(now.getTime() - SETTLE_MS).toISOString())
      .order("created_at", { ascending: false }).limit(LIMIT)
    if (calls.error) return null
    const rows = (calls.data ?? []) as MissingCall[]
    if (!rows.length) return []
    const oldest = rows[rows.length - 1].created_at
    // A note is not an outcome, and the AI's own "needs review" entry is a note.
    const logged = await supabaseAdmin.from("dialer_activities").select("listing_slug,occurred_at")
      .in("listing_slug", [...new Set(rows.map((r) => r.listing_slug))]).neq("outcome", "note_only").gte("occurred_at", oldest)
      .order("occurred_at", { ascending: false }).limit(1000)
    if (logged.error) return null
    return withoutOutcome(rows, (logged.data ?? []) as Logged[])
  } catch { return null }
}
