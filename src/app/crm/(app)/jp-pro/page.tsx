// JP Pro jobs: who to call today, and every lead as a card. Patrick books the
// visit, JP prices and does the work.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { KINDS, isDue, isKind, isOpen, startHere, todayCentral, type JpLead } from "@/lib/jp-pro"
import { jpLeads } from "@/lib/jp-pro-server"
import { Head } from "@/app/crm/ui"
import { JpTabs } from "./tabs"
import { LeadCard } from "./lead-card"

export const dynamic = "force-dynamic"

const SHOW = {
  open: { label: "Open", test: (l: JpLead) => isOpen(l.stage) },
  phone: { label: "Has a number", test: (l: JpLead) => isOpen(l.stage) && l.phones.length > 0 },
  mail: { label: "No number", test: (l: JpLead) => isOpen(l.stage) && l.phones.length === 0 },
  tried: { label: "Tried", test: (l: JpLead) => l.stage === "tried" },
  talking: { label: "Talking", test: (l: JpLead) => l.stage === "talking" },
  meeting: { label: "Meeting or bid", test: (l: JpLead) => l.stage === "meeting" || l.stage === "bidding" },
  won: { label: "Won", test: (l: JpLead) => l.stage === "won" },
  closed: { label: "Closed", test: (l: JpLead) => l.stage === "lost" || l.stage === "do_not_contact" },
} as const
type Show = keyof typeof SHOW

export default async function JpProPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrmSession()
  const sp = await searchParams
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) ?? ""
  const leads = await jpLeads()
  if (!leads) return <><Head title="JP Pro" /><div className="crm-body"><div className="crm-error">The JP Pro leads could not be loaded. The database table may not be set up yet.</div></div></>
  const today = todayCentral()
  const view = one("view") === "all" || isKind(one("view")) ? one("view") : "today"

  if (view === "today") {
    const due = leads.filter((l) => isDue(l, today)).sort((a, b) => a.next_on!.localeCompare(b.next_on!) || a.rank - b.rank)
    const start = startHere(leads, 6)
    const n = (s: Show) => leads.filter(SHOW[s].test).length
    const tiles: [string, number, string][] = [
      ["Due today", due.length, "/crm/jp-pro#due"], ["Tried", n("tried"), "/crm/jp-pro?view=all&show=tried"], ["Talking", n("talking"), "/crm/jp-pro?view=all&show=talking"],
      ["Meeting or bid", n("meeting"), "/crm/jp-pro?view=all&show=meeting"], ["Won", n("won"), "/crm/jp-pro?view=all&show=won"],
    ]
    return (
      <>
        <Head title="JP Pro" sub="You book the visit. JP prices the job." />
        <JpTabs on="today" leads={leads} />
        <div className="crm-body jp-page">
          <div className="crm-grid jp-tiles">
            {tiles.map(([label, value, href]) => <Link key={label} href={href} className="crm-card crm-stat"><div className="label">{label}</div><div className="value">{value}</div></Link>)}
          </div>
          <section id="due">
            <h2 className="jp-h2">Follow up today</h2>
            {due.length ? <div className="jp-cards">{due.map((l) => <LeadCard key={l.id} l={l} today={today} />)}</div>
              : <div className="crm-note">Nothing due. Start with the calls below.</div>}
          </section>
          <section>
            <h2 className="jp-h2">Call these next <span>Office numbers, best first</span></h2>
            {start.length ? <div className="jp-cards">{start.map((l) => <LeadCard key={l.id} l={l} today={today} />)}</div>
              : <div className="crm-note">Every lead with an office number has been tried.</div>}
          </section>
        </div>
      </>
    )
  }

  const show: Show = Object.hasOwn(SHOW, one("show")) ? (one("show") as Show) : "open"
  const q = one("q").trim().slice(0, 80), needle = q.toLowerCase()
  const inView = leads.filter((l) => view === "all" || l.kind === view)
  const list = inView.filter(SHOW[show].test).filter((l) => !needle || [l.name, l.place, l.ask_for, l.why, ...l.facts.map((f) => f[1])].join(" ").toLowerCase().includes(needle))
  if (view === "all") list.sort((a, b) => Object.keys(KINDS).indexOf(a.kind) - Object.keys(KINDS).indexOf(b.kind) || a.rank - b.rank)
  const href = (s: string) => `/crm/jp-pro?${new URLSearchParams({ view, show: s, ...(q ? { q } : {}) })}`
  return (
    <>
      <Head title="JP Pro" sub={`${list.length} ${list.length === 1 ? "lead" : "leads"}`} />
      <JpTabs on={view} leads={leads} />
      <div className="crm-toolbar">
        <div className="crm-seg" role="group" aria-label="Show">
          {(Object.keys(SHOW) as Show[]).map((s) => <Link key={s} href={href(s)} aria-current={s === show ? "page" : undefined}>{SHOW[s].label}</Link>)}
        </div>
        <form action="/crm/jp-pro" style={{ display: "flex", gap: 6 }}>
          <input type="hidden" name="view" value={view} /><input type="hidden" name="show" value={show} />
          <input className="crm-input" type="search" name="q" defaultValue={q} placeholder="Name, street or trade" aria-label="Search leads" />
        </form>
      </div>
      <div className="crm-body" style={{ paddingTop: 4 }}>
        {list.length ? <div className="jp-cards">{list.map((l) => <LeadCard key={l.id} l={l} today={today} />)}</div>
          : <div className="crm-empty">No leads match. <Link href={`/crm/jp-pro?view=${view}`} style={{ textDecoration: "underline" }}>Show all open leads</Link></div>}
      </div>
    </>
  )
}
