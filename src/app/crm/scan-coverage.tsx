// Data health: how far each rotating scanner has read through the staged
// leads. The scanners live in the bots repo; this only reads the position
// each one saves with its run.

import { coverageRows } from "@/lib/scan-coverage"
import { recentScanRuns } from "@/lib/scan-coverage-server"

export async function ScanCoverage() {
  const runs = await recentScanRuns().catch(() => null)
  const rows = runs ? coverageRows(runs, new Date()) : []
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>How far each scanner has read</h2><span className="spacer" /><span className="crm-faint">times in Central</span></div>
      {!runs ? <div className="crm-empty">Scanner progress is not available yet.</div> : <>
        <div style={{ overflowX: "auto" }}>
          <table className="crm-table">
            <thead><tr><th>Scanner</th><th className="num">Through the leads</th><th>Last run</th><th>In that run</th><th className="hide-sm">Pace</th><th className="hide-sm">Left in this pass</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.scanner} style={{ cursor: "default" }}>
                  <td className="primary-cell">{r.scanner}</td>
                  <td className="num">{r.position}</td>
                  <td style={r.stale ? { color: "var(--red)" } : undefined}>{r.lastRun}</td>
                  <td className="crm-muted">{r.lastWork}</td>
                  <td className="hide-sm crm-muted">{r.pace}</td>
                  <td className="hide-sm crm-muted">{r.left}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>
          Each scanner reads part of the staged leads a run and picks up where it stopped. The percentage is an estimate until a scanner has finished one whole pass.
        </div>
      </>}
    </section>
  )
}
