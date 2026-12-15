// Partner-facing property brief for one lead: /crm/leads/[id]/brief. Sits
// outside the (app) group, like the math sheet, so it prints without the
// sidebar; it checks the CRM session itself. Property facts only: the brief
// never carries the owner's name, phone, email or mailing address (see
// src/lib/partner-brief.ts). Print to one US Letter page from the browser.

import { Fragment } from "react"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { readAdminSessionFromCookies } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { getLead } from "@/lib/crm-data"
import { isOwnerContactHeld } from "@/lib/lead-contact"
import { churchRecord } from "@/app/crm/closure-receiver-record"
import { rankedCodeCaseSources } from "@/lib/chattanooga-research"
import { landEvidence } from "@/lib/land-evidence"
import { listRoutings } from "@/lib/partner-routing-server"
import { buildPartnerBrief } from "@/lib/partner-brief"
import { PrintButton } from "./print-button"
import "./brief.css"

export const dynamic = "force-dynamic"
export const metadata = { title: "Property brief · FALCO CRM", robots: "noindex, nofollow" }

export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await readAdminSessionFromCookies())) redirect("/crm/login")
  const { id } = await params
  const data = await getLead(id)
  if (!data) notFound()
  const { lead, opp, workflow } = data
  const back = `/crm/leads/${lead.id}`
  // Research-only records have no lead page to work from, so they get no brief.
  if (churchRecord(lead) || lead.bot_source === "hud_reo" || (lead.bot_source === "hamilton_county_herald" && lead.herald_elapsed_sale_date)) {
    return <div className="brief-page"><div className="brief-bar"><Link href={back}>Back to lead</Link></div>
      <div className="brief-hold">This is a research-only record. No partner brief is made for it.</div></div>
  }

  // Same holds the lead record applies before it shows a sale date or a Call button.
  const land = landEvidence(lead, { origin: lead.raw_payload?.source, lane: lead.raw_payload?.property_lane, land: lead.raw_payload?.land, roll: lead.raw_payload?.comptroller_parcel })
  const codeCase = rankedCodeCaseSources.includes(lead.bot_source)
  const hold = isOwnerContactHeld(data) ? "Owner contact or sale date is under review on the lead record"
    : land !== null && !land.corroborated ? "Land ownership is still in research" : null
  const saleDate = codeCase || hold ? null : lead.trustee_sale_date || opp?.sale_date || null

  // Where a stored loan figure came from. Read by primary key; a failed read
  // leaves the basis as "source not recorded".
  const extra = supabaseAdmin ? await supabaseAdmin.from("homeowner_requests_staging")
    .select("property_value_as_of,signal:phone_metadata->mortgage_signal,amortized:phone_metadata->mortgage_balance_amortized,rod:phone_metadata->rod_lookup")
    .eq("id", lead.id).maybeSingle() : { data: null }
  const meta = (extra.data ?? null) as { property_value_as_of: string | null; signal: unknown; amortized: unknown; rod: unknown } | null
  const routing = (await listRoutings(lead.id)).rows[0] ?? null

  // Named fields only: the lead's phone, email and notes never reach the builder.
  const brief = buildPartnerBrief({
    id: lead.id, bot_source: lead.bot_source, staged_at: lead.staged_at, property_address: lead.property_address, county: lead.county,
    property_value: lead.property_value ?? opp?.property_value ?? null, property_value_source: lead.property_value_source,
    property_value_as_of: meta?.property_value_as_of ?? null, mortgage_balance: lead.mortgage_balance, distress_type: lead.distress_type,
    year_built: lead.year_built, owner_name_records: lead.owner_name_records, full_name: lead.full_name, raw_payload: lead.raw_payload,
  }, {
    saleDate, hold, mortgage: meta ?? undefined, workflowStatus: workflow?.status ?? null,
    routing: routing ? { firmName: routing.firmName, routedAt: routing.routedAt, outcome: routing.outcome } : null,
  })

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
