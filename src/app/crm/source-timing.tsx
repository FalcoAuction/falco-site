// Data health: how many days each source loses between the public event (a
// notice printed, a deed recorded, a case filed) and the lead being staged,
// and between staging and the ranked list. Reads one small saved summary.

import { timingHeading, timingRows } from "@/lib/source-timing"
import { latestSourceTiming } from "@/lib/source-timing-server"

export async function SourceTiming({ sources = [] }: { sources?: string[] }) {
  const data = await latestSourceTiming().catch(() => null)
  const summary = data?.summary ?? null
  const rows = summary ? timingRows(summary, sources) : []
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>How fast each source reaches you</h2></div>
      {!data ? <div className="crm-empty">Source timing is not available yet.</div>
        : !summary ? <div className="crm-empty">Not measured yet. The first figures show after the next two pipeline runs.</div> : <>
          <div className="crm-card-body">{timingHeading(summary, data.measuredAt, new Date())} Slowest first.</div>
          {rows.length ? (
            <div style={{ overflowX: "auto" }}>
              <table className="crm-table">
                <thead><tr><th>Source</th><th>Clock starts when</th><th className="num">Usually reaches you in</th><th className="num">9 in 10 within</th><th>Based on</th><th className="hide-sm">Staged to ranked list</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.source} style={{ cursor: "default" }}>
                      <td className="primary-cell">{r.source}</td>
                      <td className="crm-muted">{r.clock}</td>
                      <td className="num">{r.usual}</td>
                      <td className="num">{r.slow}</td>
                      <td className="crm-muted">{r.sample}</td>
                      <td className="hide-sm crm-muted">{r.ranked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="crm-empty">Nothing measured yet. Figures show once new leads are staged.</div>}
          <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>
            <p>Days are whole calendar days in Central time, counted from the public event to the day the lead was staged. A sale date is never used as the event. A source needs {summary.min_sample ?? 5} timed leads before it gets a figure.</p>
            <p>Where the clock starts at the issue the notice was read from, an earlier printing may exist, so the true wait can be longer. Staged to ranked list counts leads that were new on the list that day; a lead that left the list and came back counts again, and leads that never rank are not counted.</p>
          </div>
        </>}
    </section>
  )
}
