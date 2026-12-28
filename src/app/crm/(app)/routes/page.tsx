// Door routes: pick a county or a starting address and get the best ranked
// leads near each other, in driving order. Rules: src/lib/door-routes.ts;
// reads and holds: src/lib/door-routes-server.ts. If any hold cannot be
// checked the page shows the error and no stops.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { COUNTIES } from "@/app/foreclosure/county-list"
import { MAX_STOPS, POOL, ROUTE_TYPES, RouteError, planRoute, type RoutePlan } from "@/lib/door-routes-server"
import { Head, titleCase } from "@/app/crm/ui"
import { DoorReminders, LegLinks, StopList } from "@/app/crm/route-sheet"

export const dynamic = "force-dynamic"
export const maxDuration = 60

export default async function RoutesPage({ searchParams }: { searchParams: Promise<{ county?: string; start?: string; type?: string; n?: string }> }) {
  await requireCrmSession()
  const sp = await searchParams
  const county = COUNTIES.find((c) => c.county.toLowerCase() === sp.county)?.county.toLowerCase() ?? null
  const start = (sp.start ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || null
  const type = ROUTE_TYPES.find((t) => t.key === sp.type)?.key ?? "all"
  const n = /^\d{1,2}$/.test(sp.n ?? "") ? Math.max(2, Math.min(MAX_STOPS, Number(sp.n))) : 8

  let plan: RoutePlan | null = null, error: string | null = null
  if (county || start) {
    try { plan = await planRoute({ county, start, type, stops: n }) } catch (e) {
      error = e instanceof RouteError ? e.message : "The route could not be checked, so no stops are shown. Try again in a minute."
    }
  }
  const run = plan?.stops.length ? `/crm/routes/run?${new URLSearchParams({ stops: plan.stops.map((s) => s.id).join(","), ...(start ? { start } : {}) })}` : null

  return (
    <>
      <Head title="Door routes" sub="Ranked leads near each other, in driving order" />
      <div className="crm-body crm-narrow" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <form action="/crm/routes" method="get" className="crm-card">
          <div className="crm-card-body" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
            <label>County<br /><select className="crm-select" name="county" defaultValue={county ?? ""}>
              <option value="">From my starting address</option>
              {[...COUNTIES].sort((a, b) => a.county.localeCompare(b.county)).map((c) => <option key={c.slug} value={c.county.toLowerCase()}>{c.county}</option>)}
            </select></label>
            <label style={{ flex: "1 1 220px" }}>Starting address (optional)<br /><input className="crm-input" style={{ width: "100%" }} name="start" defaultValue={start ?? ""} maxLength={160} placeholder="Street, city, TN" /></label>
            <label>Lead type<br /><select className="crm-select" name="type" defaultValue={type}>{ROUTE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></label>
            <label>Stops<br /><input className="crm-input" style={{ width: 70 }} type="number" name="n" min={2} max={MAX_STOPS} defaultValue={n} /></label>
            <button className="crm-btn primary" type="submit">Build route</button>
          </div>
        </form>
        <DoorReminders />
        {error ? <div className="crm-error" role="alert">{error}</div> : null}

        {plan ? <>
          <section className="crm-card">
            <div className="crm-card-head">
              <h2>{plan.stops.length ? `${plan.stops.length} ${plan.stops.length === 1 ? "stop" : "stops"}, ${titleCase(plan.county)} County` : `No stops in ${titleCase(plan.county)} County`}</h2>
              <span className="spacer" />
              {run ? <Link className="crm-btn primary" href={run}>Open run sheet</Link> : null}
            </div>
            <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {plan.stops.length ? <>
                <div className="crm-muted">About {plan.miles.toFixed(1)} miles in a straight line{start ? " from your start" : ""}. Roads are longer, and this is not a drive time. Open the run sheet before you leave: it keeps this order.</div>
                <LegLinks phoneLegs={plan.phoneLegs} computerLegs={plan.computerLegs} />
                <StopList stops={plan.stops.map((stop) => ({ ok: true as const, stop }))} />
              </> : <div>{plan.looked ? "No ranked lead of this type is both clear to visit and placed on the map." : "No ranked leads of this type here."}</div>}
            </div>
          </section>

          {plan.unplaced.length ? (
            <section className="crm-card">
              <div className="crm-card-head"><h2>Clear to visit, but not on the map</h2><span className="spacer" /><span className="crm-faint">{plan.unplaced.length}</span></div>
              <ul className="crm-list">
                {plan.unplaced.map((u) => <li key={u.id}><Link href={`/crm/leads/${u.id}`}><div className="grow"><div className="title">{u.address}</div><div className="meta" style={{ whiteSpace: "normal" }}>{u.reason}</div></div></Link></li>)}
              </ul>
            </section>
          ) : null}

          <section className="crm-card">
            <div className="crm-card-head"><h2>Left out</h2></div>
            <div className="crm-card-body crm-muted">
              Looked at {plan.looked === POOL ? `the top ${POOL}` : plan.looked} ranked leads.
              {plan.notPicked ? ` ${plan.notPicked} more are clear but lower ranked or further away.` : ""}
              {plan.excluded.map((x) => <div key={x.reason}>{x.n}: {x.reason}</div>)}
            </div>
          </section>
        </> : null}
      </div>
    </>
  )
}
