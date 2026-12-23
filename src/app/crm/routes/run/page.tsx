// The run sheet for one door route: /crm/routes/run?stops=id,id,... Sits
// outside the (app) group, like the property brief, so it prints without the
// sidebar; it checks the CRM session itself. The order is fixed by the link.
// Every hold is checked again on each load, so a stop that is no longer clear
// says to skip it. Always light, for paper and for sunlight.

import Link from "next/link"
import { redirect } from "next/navigation"
import { readAdminSessionFromCookies } from "@/lib/admin-session"
import { RouteError, legsFor, loadRun, type RunStop } from "@/lib/door-routes-server"
import { DoorReminders, LegLinks, StopList } from "@/app/crm/route-sheet"
import { PrintButton } from "@/app/crm/leads/[id]/brief/print-button"
import "@/app/crm/crm.css"

export const dynamic = "force-dynamic"
export const maxDuration = 60
export const metadata = { title: "Run sheet · FALCO CRM", robots: "noindex, nofollow" }

export default async function RunSheetPage({ searchParams }: { searchParams: Promise<{ stops?: string; start?: string }> }) {
  if (!(await readAdminSessionFromCookies())) redirect("/crm/login")
  const sp = await searchParams
  const start = (sp.start ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || null
  let stops: RunStop[] = [], error: string | null = null
  try { stops = await loadRun((sp.stops ?? "").slice(0, 2000).split(",")) } catch (e) {
    error = e instanceof RouteError ? e.message : "The route could not be checked, so no stops are shown. Try again in a minute."
  }
  const clear = stops.flatMap((s) => (s.ok ? [s.stop] : []))
  const when = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
  return (
    <div className="crm" data-theme="light">
      <div style={{ maxWidth: 760, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="print:hidden" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Link className="crm-btn" href="/crm/routes">Back to routes</Link><span style={{ flex: 1 }} /><PrintButton className="crm-btn" />
        </div>
        <div><h1 style={{ fontSize: 20 }}>Door route, {stops.length} {stops.length === 1 ? "stop" : "stops"}</h1><div className="crm-muted">Holds checked {when} Central. Reload before you start.</div></div>
        <DoorReminders />
        {error ? <div className="crm-error" role="alert">{error}</div> : !stops.length ? <div>No stops on this link. <Link href="/crm/routes" style={{ textDecoration: "underline" }}>Build a route</Link>.</div> : <>
          {clear.length ? <LegLinks {...legsFor(clear, start)} /> : null}
          {clear.length < stops.length ? <div className="crm-muted print:hidden">The directions leave out the stops marked skip, so their numbers count only the clear stops.</div> : null}
          <StopList stops={stops} />
        </>}
      </div>
    </div>
  )
}
