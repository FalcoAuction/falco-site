// /desk: the private page of one auction firm. Lists the leads Patrick routed
// to it with the time left, opens one at a time, and takes its answer. Shows
// brief content only (src/lib/partner-desk.ts); a lead on hold says just that.

import { Fragment } from "react"
import Link from "next/link"
import { cookies } from "next/headers"
import { answerLine, centralTime, isUuid, timeLeft } from "@/lib/partner-desk"
import { DESK_COOKIE, accessFromCookie, deskLead, deskRouting, deskRoutings, deskViewAllowed, type DeskAccess, type DeskLead } from "@/lib/partner-desk-server"
import type { Routing } from "@/lib/partner-routing"
import { AnswerForm, Countdown } from "./desk-client"
import "./desk.css"

export const dynamic = "force-dynamic"
export const metadata = { title: "Partner desk | FALCO", robots: { index: false, follow: false } }

function Shell({ firm, children }: { firm?: string; children: React.ReactNode }) {
  return (
    <main className="desk">
      {/* This page is private to one firm, so the site's analytics stay off here. */}
      <script dangerouslySetInnerHTML={{ __html: "window['ga-disable-G-PYSVEK735L']=true" }} />
      <header><b className="brand">FALCO</b><span>{firm ? `Partner desk for ${firm}` : "Partner desk"}</span></header>
      {children}
      <footer>Property facts from public records. Figures marked Estimate are not appraisals, payoffs or title findings. Questions: Patrick Armour, 601-213-8868.</footer>
    </main>
  )
}
const Message = ({ children }: { children: React.ReactNode }) => <section className="card"><p>{children}</p></section>

type Search = { view?: string; page?: string; lead?: string }

export default async function DeskPage({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await accessFromCookie((await cookies()).get(DESK_COOKIE)?.value)
  if (session.state === "unavailable") return <Shell><Message>The desk is not available right now. Try again shortly.</Message></Shell>
  if (session.state === "none") return <Shell><Message>Open the private link Patrick gave you to see your leads. If it no longer works, ask him for a new one.</Message></Shell>
  const { access } = session
  if (!(await deskViewAllowed(access.linkId))) return <Shell firm={access.firmName}><Message>Too many page views in a short time. Try again in a few minutes.</Message></Shell>
  const q = await searchParams
  return <Shell firm={access.firmName}>{q.lead ? <OneLead access={access} id={q.lead} /> : <List access={access} q={q} />}</Shell>
}

async function List({ access, q }: { access: DeskAccess; q: Search }) {
  const view = q.view === "answered" ? "answered" : "waiting"
  const page = /^\d{1,3}$/.test(q.page ?? "") ? Number(q.page) : 0
  const list = await deskRoutings(access.firmSlug, view, page)
  const leads: DeskLead[] = []
  // Two at a time: each lead reads its record and its holds.
  for (let i = 0; i < (list?.rows.length ?? 0); i += 2) leads.push(...await Promise.all(list!.rows.slice(i, i + 2).map(deskLead)))
  const tab = (key: string, label: string) => <Link prefetch={false} href={key === "waiting" ? "/desk" : "/desk?view=answered"} aria-current={view === key ? "page" : undefined}>{label}</Link>
  return (
    <>
      <nav>{tab("waiting", "Waiting on you")}{tab("answered", "Answered")}</nav>
      {!list ? <Message>Your leads could not be read. Try again shortly.</Message>
        : !list.rows.length ? <Message>{view === "waiting" ? "Nothing is waiting on you." : "No answers yet."}</Message>
        : list.rows.map((r, i) => <Row key={r.id} r={r} lead={leads[i]} />)}
      {page > 0 || list?.more ? <nav className="pages">
        {page > 0 ? <Link prefetch={false} href={`/desk?view=${view}&page=${page - 1}`}>Previous</Link> : null}
        {list?.more ? <Link prefetch={false} href={`/desk?view=${view}&page=${page + 1}`}>Next</Link> : null}
      </nav> : null}
    </>
  )
}

function Row({ r, lead }: { r: Routing; lead: DeskLead }) {
  const ok = lead.state === "ok" ? lead.brief : null
  return (
    <section className="card row">
      <div>
        <h2>{ok ? <Link prefetch={false} href={`/desk?lead=${r.id}`}>{ok.street}</Link> : lead.state === "held" ? "On hold" : "Not available right now"}</h2>
        <p>{ok ? ok.sub : lead.state === "held" ? "FALCO has paused this lead. No answer is needed right now." : "This lead could not be read. Try again shortly."}</p>
        {ok ? <p className={ok.status.urgent ? "loss" : undefined}>{ok.status.text}{ok.status.sub ? `, ${ok.status.sub.toLowerCase()}` : ""}</p> : null}
      </div>
      <div className="time">{r.outcome ? answerLine(r) : lead.state === "held" ? null : <><Countdown respondBy={r.respondBy ?? null} initial={timeLeft(r.respondBy)} />{r.respondBy ? <span>{r.windowPassed ? "Ended" : "Answer by"} {centralTime(r.respondBy)}</span> : null}</>}</div>
    </section>
  )
}

async function OneLead({ access, id }: { access: DeskAccess; id: string }) {
  const { row, failed } = isUuid(id) ? await deskRouting(access.firmSlug, id.toLowerCase()) : { row: null, failed: false }
  const back = <nav><Link prefetch={false} href="/desk">Back to your leads</Link></nav>
  if (failed) return <>{back}<Message>This lead could not be read. Try again shortly.</Message></>
  if (!row) return <>{back}<Message>Lead not found.</Message></>
  const lead = await deskLead(row)
  if (lead.state !== "ok") return <>{back}<Message>{lead.state === "held" ? "On hold. FALCO has paused this lead, so no answer is needed right now." : "This lead could not be read. Try again shortly."}</Message></>
  const b = lead.brief
  return (
    <>
      {back}
      <section className="card">
        <div className="row">
          <div><h1>{b.street}</h1><p>{b.sub}</p><p>{b.ref}</p></div>
          <div className="time"><b className={b.status.urgent ? "loss" : undefined}>{b.status.text}</b><span>{b.status.sub}</span></div>
        </div>
        <div className="figures">{b.figures.map((f) => <div key={f.k}><span>{f.k}</span><b className={f.missing ? "missing" : undefined}>{f.v}</b><span>{f.s}</span></div>)}</div>
        <div className="facts">{b.sections.map((s) => (
          <div key={s.title}><h2>{s.title}</h2><dl>{s.rows.map((r) => <Fragment key={r.label}><dt>{r.label}</dt><dd className={r.tone === "estimate" ? undefined : r.tone}>{r.value}</dd></Fragment>)}</dl></div>
        ))}</div>
      </section>
      <section className="card">
        {row.outcome ? <><h2>Your answer</h2><p>{answerLine(row)}</p><p>To change it, call Patrick.</p></> : <>
          <div className="row"><h2>Your answer</h2><div className="time"><Countdown respondBy={row.respondBy ?? null} initial={timeLeft(row.respondBy)} />{row.respondBy ? <span>{row.windowPassed ? "Ended" : "Answer by"} {centralTime(row.respondBy)}</span> : null}</div></div>
          {row.windowPassed ? <p>The window passed. You can still answer, but this lead may no longer be available.</p> : null}
          <AnswerForm id={row.id} />
        </>}
      </section>
    </>
  )
}
