// Which videos bring enquiries (/crm/social). Per video, last 60 days:
// comments that were just the keyword, visits from the reply's link, and
// forms sent from those visits. A read-out only: it does not rank, reorder or
// message anything. Loads its own data so the Social page needs one line.

import { keywordReply } from "@/lib/social"
import { rateLabel } from "@/lib/video-leads"
import { videoLeadTable } from "@/lib/video-leads-server"

const day = (iso: string | null) => iso
  ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })
  : ""
const SHOWN = 25

export async function VideoLeads() {
  const t = await videoLeadTable((body) => keywordReply(body) !== null)
  const rows = t.ready ? t.rows.slice(0, SHOWN) : []
  return (
    <div>
      <div className="crm-section-label">Videos that bring enquiries</div>
      <section className="crm-card">
        {!t.ready ? <div className="crm-empty">Not available yet. Apply migration 20261226000400_video_leads.sql.</div>
          : rows.length === 0 ? <div className="crm-empty">No keyword comments, visits or forms from a video in the last {t.days} days.</div> : (
            <div style={{ overflowX: "auto" }}>
              <table className="crm-table">
                <thead><tr><th>Video</th><th className="num">Keyword comments</th><th className="num">Visits</th><th className="num">Forms</th><th className="num">Forms per comment</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} style={{ cursor: "default" }}>
                      <td><div className="primary-cell">{r.label}</div><div className="secondary">{day(r.publishedAt)}</div></td>
                      <td className="num">{r.comments}</td>
                      <td className="num">{t.visitsReady ? r.visits : ""}</td>
                      <td className="num">{r.forms}</td>
                      <td className="num">{rateLabel(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        {t.ready ? (
          <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>
            Last {t.days} days, {t.videos} videos posted{t.rows.length > SHOWN ? `, top ${SHOWN} shown` : ""}. A form counts only when the person opened the link in our reply and sent the form in that same visit, so these are low counts, not totals. People who type the address or use the link in the bio are not counted.
            {t.visitsReady ? "" : " Visits are not available yet."}
            {t.capped ? " Comment counts cover the newest 5,000 comments only." : ""}
          </div>
        ) : null}
      </section>
    </div>
  )
}
