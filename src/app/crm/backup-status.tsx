// The weekly database backup, as one line on the data health page. The run
// itself lives in the bots repo; this only reads the row it leaves behind.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { backupLine, readBackupRuns } from "@/lib/pipeline-watch"

export async function BackupStatus() {
  let line = "Not available yet."
  if (supabaseAdmin) {
    try {
      line = backupLine(await readBackupRuns())
    } catch {
      // A failed read must not read as "no backup" or as a good one.
    }
  }
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>Database backup</h2><span className="spacer" /><span className="crm-faint">weekly, Sundays 2am Central</span></div>
      <div className="crm-card-body">{line}</div>
    </section>
  )
}
