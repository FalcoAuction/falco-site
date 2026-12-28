// The CRM access log, as a short card on the data health page: who was
// turned away and when the CRM was last signed in to. One call to
// crm_access_summary(); the rows are written by src/proxy.ts.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { accessLines, readAccessSummary } from "@/lib/crm-access"

export async function AccessLogCard() {
  let lines = accessLines(null)
  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin.rpc("crm_access_summary")
      // A failed read must not read as "nothing was refused".
      if (!error) lines = accessLines(readAccessSummary(data))
    } catch {
      // Not available yet.
    }
  }
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>CRM access</h2><span className="spacer" /><span className="crm-faint">refusals kept 90 days, sign-ins 30</span></div>
      <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {lines.map((line) => <div key={line}>{line}</div>)}
      </div>
    </section>
  )
}
