// The firm page's partner desk section: the on/off switch, private links and
// how the firm has answered. Loads its own data so the page adds one line.

import { DESK_COOKIE_PATH, deskAdmin } from "@/lib/partner-desk-server"
import { deskStats, duration } from "@/lib/partner-desk"
import { DeskControls } from "./desk-controls"

export async function DeskPanel({ slug }: { slug: string }) {
  const d = await deskAdmin(slug)
  const s = deskStats(d.rows)
  const facts: [string, string][] = [
    ["Waiting", String(s.waiting)], ["Window passed", String(s.windowPassed)], ["Accepted", String(s.accepted)], ["Passed", String(s.passed)],
    ["Median time to answer", s.medianMinutes == null ? "No desk answers yet" : `${duration(s.medianMinutes)} (${s.timed} answered on the desk)`],
  ]
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>Partner desk</h2><span className={`pill ${d.enabled ? "green" : ""}`}>{d.enabled ? "On" : d.ready ? "Off" : "Not available yet"}</span></div>
      <div className="crm-card-body" style={{ display: "grid", gap: 14 }}>
        {!d.ready ? <div className="crm-faint">The partner desk could not be read. Its database migration may not be applied yet.</div> : <>
          <DeskControls slug={slug} enabled={d.enabled} links={d.links} path={DESK_COOKIE_PATH} />
          {s.routed ? <div>
            <div className="crm-section-label">Answers on the last {s.routed} routed</div>
            <dl className="crm-props">{facts.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}
              {s.reasons.length ? <><dt>Why they passed</dt><dd>{s.reasons.map((r) => <div key={r.label}>{r.label}: {r.n}</div>)}</dd></> : null}
            </dl>
          </div> : <div className="crm-faint">No leads routed to this firm yet.</div>}
        </>}
      </div>
    </section>
  )
}
