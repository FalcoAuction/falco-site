import Link from "next/link"
import { readMissingOutcomes } from "@/lib/missing-outcomes"
import { relTime } from "@/app/crm/ui"

/** A nudge on Today: recent calls whose outcome never got logged. */
export async function MissingOutcomes() {
  const calls = await readMissingOutcomes()
  if (!calls) return <p className="crm-faint" style={{ margin: 0 }}>Calls missing an outcome could not be checked right now.</p>
  if (!calls.length) return null
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>Calls with no outcome logged</h2><span className="spacer" /><span className="crm-faint">{calls.length} in 7 days</span></div>
      <ul className="crm-list">
        {calls.slice(0, 8).map((c) => (
          <li key={c.id}>
            <Link href={c.staging_id ? `/crm/leads/${c.staging_id}` : `/crm/l/${encodeURIComponent(c.listing_slug)}`}>
              <div className="grow">
                <div className="title">{c.owner_label || "Lead"}</div>
                <div className="meta">{c.direction === "outbound" ? "You called" : "They called"} {relTime(c.created_at)}. Log what happened.</div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>Calls through the business number only.</div>
    </section>
  )
}
