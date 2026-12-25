import "server-only"
// The "Check value" marker on the lead list. One bounded read for the rows on
// screen: by primary key, named JSON paths only, 80 ids a request. It changes
// nothing and never feeds the ranking.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { VALUE_LIST_SELECT, valueListInput, valueRange } from "@/lib/value-range"

type Listed = { staging_id: string; others?: { property_value: number | null }[] }

/** staging_id -> why the value needs a look, for the rows whose figures
 *  disagree widely. A failed read marks nothing and is logged: a row without
 *  the marker was either fine or not checked, so the marker is a prompt to
 *  look, never a clearance. */
export async function valueChecks(rows: Listed[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const db = supabaseAdmin
  if (!db || !rows.length) return out
  const others = new Map(rows.map((r) => [r.staging_id, (r.others ?? []).map((o) => o.property_value)]))
  const ids = [...others.keys()]
  try {
    for (let i = 0; i < ids.length; i += 80) {
      const { data, error } = await db.from("homeowner_requests_staging").select(VALUE_LIST_SELECT).in("id", ids.slice(i, i + 80))
      if (error) throw new Error(error.message)
      for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
        const range = valueRange({ ...valueListInput(row), others: others.get(String(row.id)) })
        if (range.check) out.set(String(row.id), range.reason)
      }
    }
  } catch (e) {
    console.error("value check:", e instanceof Error ? e.message : e)
  }
  return out
}
