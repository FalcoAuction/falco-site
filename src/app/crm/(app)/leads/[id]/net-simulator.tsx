// One card on a foreclosure lead: what the owner would likely walk away with
// at the trustee sale, from a cash investor, and from an auction before the
// sale. Internal estimate. Reads this one lead only (its own phone_metadata by
// primary key and the other records of the same property, as the value range
// line does) plus one small read of decided trustee sales in the county. A
// failed read is said on the card and never breaks the page.

import { Suspense } from "react"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { otherRecords } from "@/lib/crm-data"
import type { LeadData } from "@/lib/lead-contact"
import { valueRange } from "@/lib/value-range"
import { AUCTION_FIRMS } from "@/lib/auction-firms"
import { INTERNAL_NOTE, appliesTo, countyName, debtsFor, firmRatio, localSales, simulate, type Band, type LocalSales, type SimPath, type Simulation, type VerdictKey } from "@/lib/net-to-seller"

const SOLD = ["sold_lender", "sold_third_party", "sold_buyer_unclear"]
/** The most decided sales read for one county. */
const LOCAL_LIMIT = 500
const TONE: Record<VerdictKey, string> = { clear: "green", thin: "amber", underwater: "red", cannot_tell: "" }
const LABEL: Record<VerdictKey, string> = { clear: "Clear equity", thin: "Thin equity", underwater: "Likely underwater", cannot_tell: "Cannot tell" }

// To the nearest $1,000: these are ranges, and a figure to the dollar would read as exact.
const round = (n: number) => Math.round(n / 1000) * 1000
const money = (n: number) => "$" + round(n).toLocaleString("en-US")
const net = (n: number) => (round(n) < 0 ? `short by ${money(-n)}` : money(n))
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function Figures({ band, label, signed }: { band: Band; label: string; signed: boolean }) {
  const show = signed ? net : money
  return (
    <div>
      <div className="crm-faint" style={{ fontSize: 11 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600 }}>{band.likely == null ? "Not known" : cap(show(band.likely))}</div>
      {round(band.low) === round(band.high) ? null : <div className="crm-muted" style={{ fontSize: 12 }}>Range {show(band.low)} to {show(band.high)}</div>}
    </div>
  )
}

function Path({ path }: { path: SimPath }) {
  return (
    <div style={{ display: "grid", gap: 6, alignContent: "start", minWidth: 0 }}>
      <div className="crm-section-label">{path.title}</div>
      {path.net ? <Figures band={path.net} label="Would likely leave the owner" signed /> : <div style={{ fontSize: 15, fontWeight: 600 }}>{path.instead}</div>}
      {!path.net && path.gross ? <Figures band={path.gross} label="Price before what is owed" signed={false} /> : null}
      {path.net && path.gross ? <div className="crm-faint" style={{ fontSize: 12 }}>Price before what is owed: {money(path.gross.low)} to {money(path.gross.high)}</div> : null}
      {path.notes.map((n) => <div key={n} className="crm-faint" style={{ fontSize: 12, lineHeight: 1.45 }}>{n}</div>)}
    </div>
  )
}

export function NetSimulatorCard({ sim }: { sim: Simulation }) {
  const owed = sim.owed
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>Net to the owner, three paths</h2><span className="spacer" />{sim.loanWorkedOut ? <span className="pill">Loan balance estimated</span> : null}<span className={`pill ${TONE[sim.verdict.key]}`}>{LABEL[sim.verdict.key]}</span></div>
      <div className="crm-card-body" style={{ display: "grid", gap: 12, fontSize: 13 }}>
        <div className="crm-muted">{INTERNAL_NOTE}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 }}>
          {sim.paths.map((p) => <Path key={p.key} path={p} />)}
        </div>
        <div>{sim.verdict.text}</div>
        <div><strong>Owed:</strong> {owed ? (round(owed.low) === round(owed.high) ? money(owed.low) : `${money(owed.low)} to ${money(owed.high)}`) : "not on file"}{sim.loanWorkedOut ? " (an estimate from the original loan, not a balance on file)" : ""}. <strong>Weakest input:</strong> {sim.weakest}</div>
        {sim.timing.map((t) => <div key={t} className="crm-muted">{t}</div>)}
        <div style={{ display: "grid", gap: 4 }}>
          <div className="crm-section-label">What this rests on</div>
          {sim.assumptions.map((a) => (
            <div key={a.text} className="crm-faint" style={{ fontSize: 12, lineHeight: 1.45 }} title={a.replacedBy ? `Better with: ${a.replacedBy}` : undefined}>
              <strong>{a.kind === "recorded" ? "On record" : a.kind === "estimate" ? "Estimate" : a.kind === "sales" ? "Sales data" : "Assumption"}:</strong> {a.text}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/** null means the read failed. */
async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try { return await read() } catch (e) { console.error("net simulator:", e instanceof Error ? e.message : e); return null }
}

export async function NetSimulatorBody({ data, sale }: { data: LeadData; sale: string | null }) {
  const { lead, opp } = data
  if (!appliesTo(lead.distress_type)) return null
  const db = supabaseAdmin
  const county = countyName(lead.county)
  const [meta, others, local] = await Promise.all([
    attempt(async (): Promise<Record<string, unknown>> => {
      if (!db) throw new Error("Database not configured.")
      const r = await db.from("homeowner_requests_staging").select("phone_metadata").eq("id", lead.id).maybeSingle()
      if (r.error) throw new Error(r.error.message)
      return ((r.data as { phone_metadata: Record<string, unknown> | null } | null)?.phone_metadata) ?? {}
    }),
    attempt(() => otherRecords(lead.id)),
    // Outcomes only, one county, capped. The table exists once migration
    // 20261224000100 is applied; until then this reads as not available.
    attempt(async (): Promise<LocalSales> => {
      if (!db) throw new Error("Database not configured.")
      if (!county) return { lender: 0, thirdParty: 0, unclear: 0 }
      const r = await db.from("foreclosure_results").select("staging_id,outcome,evidence_ref").ilike("county", `${county.replace(/ County$/, "")}%`).in("outcome", SOLD).limit(LOCAL_LIMIT)
      if (r.error) throw new Error(r.error.message)
      return localSales((r.data ?? []) as { staging_id: string; outcome: string; evidence_ref: string | null }[])
    }),
  ])
  const range = valueRange({
    // The same figure the page shows when the staged row has none of its own.
    lead: { property_value: lead.property_value ?? opp?.property_value ?? null, property_value_source: lead.property_value_source, raw_payload: lead.raw_payload },
    meta, others: (others ?? []).map((o) => o.property_value), othersUnread: others === null,
  })
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date())
  const sim = simulate({
    value: range, ...debtsFor(lead, meta, { today, value: range.best }), saleDate: sale, county: lead.county, today,
    firm: firmRatio(AUCTION_FIRMS, lead.county), localSales: local,
  })
  return <NetSimulatorCard sim={sim} />
}

export function NetSimulator({ data, sale }: { data: LeadData; sale: string | null }) {
  return <Suspense fallback={null}><NetSimulatorBody data={data} sale={sale} /></Suspense>
}
