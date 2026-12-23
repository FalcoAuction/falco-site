// Partner-facing property brief for one lead: /crm/leads/[id]/brief. Sits
// outside the (app) group, like the math sheet, so it prints without the
// sidebar; it checks the CRM session itself. Property facts only: the brief
// never carries the owner's name, phone, email or mailing address (see
// src/lib/partner-brief.ts). Print to one US Letter page from the browser.

import { Fragment } from "react"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { readAdminSessionFromCookies } from "@/lib/admin-session"
import { getLead } from "@/lib/crm-data"
import { listRoutings } from "@/lib/partner-routing-server"
import { briefWithheld, loadPartnerBrief } from "@/lib/partner-brief-server"
import { PrintButton } from "./print-button"
import "./brief.css"

export const dynamic = "force-dynamic"
export const metadata = { title: "Property brief · FALCO CRM", robots: "noindex, nofollow" }

export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await readAdminSessionFromCookies())) redirect("/crm/login")
  const { id } = await params
  const data = await getLead(id)
  if (!data) notFound()
  const back = `/crm/leads/${data.lead.id}`
  if (briefWithheld(data)) {
    return <div className="brief-page"><div className="brief-bar"><Link href={back}>Back to lead</Link></div>
      <div className="brief-hold">This is a research-only record. No partner brief is made for it.</div></div>
  }
  const routing = (await listRoutings(data.lead.id)).rows[0] ?? null
  const { brief, hold } = await loadPartnerBrief(data, routing ? { firmName: routing.firmName, routedAt: routing.routedAt, outcome: routing.outcome } : null)

  return (
    <div className="brief-page">
      <div className="brief-bar">
        <Link href={back}>Back to lead</Link>
        <span className="spacer" />
        <span className="hint">Prints to one US Letter page. Owner contact is never on this brief.</span>
        <PrintButton />
      </div>
      {hold ? <div className="brief-hold">{hold}. Clear the hold on the lead record before sending this brief to a partner.</div> : null}
      <div className="brief-sheet">
        <div className="mast">
          <div className="brand">FALCO</div>
          <div className="doc"><b>Property Brief</b><span>{brief.ref} · Prepared {brief.prepared}</span></div>
        </div>
        <div className="title">
          <div><h1>{brief.street}</h1><div className="sub">{brief.sub}</div></div>
          <div className="status"><b className={brief.status.urgent ? "urgent" : undefined}>{brief.status.text}</b><span>{brief.status.sub}</span></div>
        </div>
        <div className="plate">
          {brief.figures.map((f) => (
            <div className="fig" key={f.k}><span className="k">{f.k}</span><span className={f.missing ? "v pend" : "v"}>{f.v}</span><span className="s">{f.s}</span></div>
          ))}
        </div>
        <div className="facts">
          {brief.sections.map((s) => (
            <section key={s.title}>
              <h2>{s.title}</h2>
              <dl>{s.rows.map((r) => <Fragment key={r.label}><dt>{r.label}</dt><dd className={r.tone === "estimate" ? undefined : r.tone}>{r.value}</dd></Fragment>)}</dl>
            </section>
          ))}
        </div>
        <div className="stage" aria-label="Where this brief stands">
          {brief.stage.map((s) => <div key={s.label} className={s.done ? "done" : "open"}><b>{s.label}</b><span>{s.sub}</span></div>)}
        </div>
        <footer>
          <div className="sources">Sources: {brief.sources.join("; ")}. {brief.notes.join(" ")}</div>
          <div className="sign"><b>Patrick Armour · FALCO · Licensed Tennessee Auctioneer #7622</b><span>601-213-8868 · falco@falco.llc · falco.llc</span></div>
        </footer>
      </div>
    </div>
  )
}
