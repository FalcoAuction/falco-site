// What the firm did after it accepted this lead: the entries on record and a
// small form to add one. Shows only when a routing on this lead is Accepted.
// Loads its own data so the lead page adds one line. Nothing here is sent to
// anyone, and the firm's desk does not show or take these entries.

import { listRoutings } from "@/lib/partner-routing-server"
import { routingEvents } from "@/lib/partner-events-server"
import { EVENT_LABEL, centralDay, eventDay, liveEvents, priceText } from "@/lib/partner-events"
import { OutcomeForm } from "./outcome-form"

export async function OutcomeLog({ id }: { id: string }) {
  const routings = await listRoutings(id)
  const accepted = routings.rows.filter((r) => r.outcome === "accepted")
  // The routing card above already says when routing history cannot be read.
  if (!routings.ready || !accepted.length) return null
  const reads = await Promise.all(accepted.map((r) => routingEvents(r.firmSlug, r.id)))
  const today = centralDay(new Date())

  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>After the firm accepted</h2></div>
      <div className="crm-card-body" style={{ display: "grid", gap: 14 }}>
        {accepted.map((r, i) => {
          const read = reads[i]
          const live = read.state === "ok" ? liveEvents(read.rows).sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.createdAt.localeCompare(a.createdAt)) : []
          // Entries that a later row replaced or removed; the removal row itself is not one of them.
          const corrected = read.state === "ok" ? new Set(read.rows.map((e) => e.corrects).filter(Boolean)).size : 0
          return (
            <div key={r.id} style={{ display: "grid", gap: 8 }}>
              <div className="crm-section-label">{r.firmName}</div>
              {read.state === "missing" ? <div className="crm-faint" role="status">Not available yet. The database migration for the outcome log has not been applied, so nothing can be saved or shown here.</div>
                : read.state === "down" ? <div className="crm-faint" role="status">The outcome log could not be read right now. This does not mean nothing is recorded. Try again in a few minutes.</div>
                : <>
                  {live.length ? (
                    <ul className="crm-list">{live.map((e) => (
                      <li key={e.id}><div className="row"><div className="grow">
                        <div className="title">{EVENT_LABEL[e.kind]}{e.amount !== null ? ` for ${priceText(e.amount)}` : ""}</div>
                        <div className="meta">{eventDay(e.eventDate)} · typed in {eventDay(centralDay(e.createdAt))} by {e.recordedBy}</div>
                        {e.note ? <div className="crm-muted" style={{ whiteSpace: "pre-wrap" }}>{e.note}</div> : null}
                      </div></div></li>
                    ))}</ul>
                  ) : <div className="crm-faint" style={{ fontSize: 12.5 }}>Nothing recorded yet.</div>}
                  {corrected ? <div className="crm-faint" style={{ fontSize: 12.5 }}>{corrected} earlier {corrected === 1 ? "entry was" : "entries were"} corrected or removed. {corrected === 1 ? "It stays" : "They stay"} in the database.</div> : null}
                  <OutcomeForm routingId={r.id} firmName={r.firmName} today={today} sentOn={centralDay(r.routedAt)}
                    entries={live.map((e) => ({ id: e.id, label: `${EVENT_LABEL[e.kind]}, ${eventDay(e.eventDate)}` }))} />
                </>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
