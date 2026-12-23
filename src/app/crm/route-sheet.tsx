import Link from "next/link"
import { SalePill, shortDate, titleCase } from "@/app/crm/ui"
import { mapsPlace, withState, type Leg } from "@/lib/door-routes"
import type { RunStop } from "@/lib/door-routes-server"
import { VisitLog } from "@/app/crm/visit-log"

const big = { height: 40, padding: "0 14px" }

/** The Google Maps links for the whole trip, one per leg. */
export function LegLinks({ phoneLegs, computerLegs }: { phoneLegs: Leg[]; computerLegs: Leg[] }) {
  const name = (l: Leg, all: Leg[]) => (all.length === 1 ? "Whole route" : l.from === l.to ? `Stop ${l.from}` : `Stops ${l.from} to ${l.to}`)
  const links = (all: Leg[]) => all.map((l) => <a key={l.from} className="crm-btn" style={big} href={l.url} target="_blank" rel="noreferrer">{name(l, all)}</a>)
  return (
    <div className="print:hidden" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div><strong>Directions on your phone</strong></div>
      <div className="crm-actions">{links(phoneLegs)}</div>
      {phoneLegs.length > 1 ? <div className="crm-faint" style={{ fontSize: 12.5 }}>Google Maps takes four stops a link on a phone. Finish one, then open the next.</div> : null}
      {phoneLegs.length > 1 ? <details><summary>On a computer</summary><div className="crm-actions" style={{ marginTop: 6 }}>{links(computerLegs)}</div></details> : null}
    </div>
  )
}

/** The stops in order, on the plan and on the printed run sheet alike. */
export function StopList({ stops }: { stops: RunStop[] }) {
  return (
    <ol className="crm-timeline" style={{ display: "flex", flexDirection: "column" }}>
      {stops.map((s, i) => (
        <li key={s.ok ? s.stop.id : s.id} style={{ breakInside: "avoid" }}>
          <span className="ico" style={{ fontSize: 11.5, fontWeight: 600, color: "var(--ink)" }}>{i + 1}</span>
          {!s.ok ? (
            <div><strong style={{ color: "var(--red)" }}>Skip this stop.</strong> {s.address ?? "This lead"}. {s.reason}.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <Link href={`/crm/leads/${s.stop.id}`} style={{ fontWeight: 600, fontSize: 15 }}>{s.stop.address}</Link>
                {s.stop.saleDate ? <><SalePill date={s.stop.saleDate} /><span className="crm-muted">{shortDate(s.stop.saleDate)}</span></> : <span className="crm-faint">No sale date on file</span>}
              </div>
              <div>{titleCase(s.stop.owner) || "Owner unknown"}. {s.stop.why}.</div>
              {s.stop.saleNote ? <div style={{ color: "var(--amber)" }}>{s.stop.saleNote}</div> : null}
              <div className="crm-muted">Owner lives there: {s.stop.livesThere}</div>
              <div className="crm-muted">Open with: &quot;{s.stop.opener}&quot;</div>
              {s.stop.lastContact ? <div className="crm-faint">Last contact {shortDate(s.stop.lastContact)}</div> : null}
              <div className="print:hidden" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                <a className="crm-btn" style={big} href={mapsPlace(withState(s.stop.address))} target="_blank" rel="noreferrer">Google Maps</a>
                <VisitLog slug={s.stop.slug} />
              </div>
              <div className="hidden print:block" style={{ marginTop: 6 }}>Result: ______________________________________________</div>
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}

export function DoorReminders() {
  return (
    <div className="crm-note">
      Skip any property posted no soliciting or no trespassing. Check the local solicitation permit rules before you knock.
      Say why you came only to the owner.
    </div>
  )
}
