import "server-only"
// The one read and the one write of the kept list behind Today's five
// (crm_today_snapshot, migration 20261229000100). The read is one row by its
// key. Neither ever throws or shows an error: before the migration, or when
// the table cannot be reached, the read says "no list" and the page works the
// list out again, as it did before there was a kept list.
//
// The write replaces the whole row for the day in one statement, so two loads
// that work the list out at the same moment leave one complete list, never a
// mix. It then deletes rows older than SNAPSHOT_KEEP_DAYS days.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { SNAPSHOT_COLS, SNAPSHOT_KEEP_DAYS, dayBefore, fromRow, toRow, type SnapshotStore } from "@/lib/today-snapshot"

const TABLE = "crm_today_snapshot"
const notThere = (e: { code?: string } | null | undefined): boolean => e?.code === "42P01" || e?.code === "PGRST205"
const say = (what: string, e: { code?: string } | null | undefined) => { if (!notThere(e)) console.error(`today's five: the kept list could not be ${what}`, e?.code ?? "") }

export const databaseStore: SnapshotStore = {
  async read(day) {
    if (!supabaseAdmin) return null
    try {
      const r = await supabaseAdmin.from(TABLE).select(SNAPSHOT_COLS).eq("day", day).limit(1)
      if (r.error || !Array.isArray(r.data)) { say("read", r.error); return null }
      return r.data.length ? fromRow(r.data[0]) : null
    } catch { say("read", null); return null }
  },
  async write(list) {
    if (!supabaseAdmin) return
    try {
      const w = await supabaseAdmin.from(TABLE).upsert(toRow(list), { onConflict: "day" })
      if (w.error) { say("kept", w.error); return }
      const d = await supabaseAdmin.from(TABLE).delete().lt("day", dayBefore(list.day, SNAPSHOT_KEEP_DAYS))
      if (d.error) say("trimmed", d.error)
    } catch { say("kept", null) }
  },
}
