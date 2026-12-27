// Two cards for the lead page: where each key fact came from, and (on estate
// leads) who can sign. Reads this one lead only: its own row, its own field
// history, and the few other records of the same property. Any failed read is
// said on the card and never breaks the page.

import Link from "next/link"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { otherRecords } from "@/lib/crm-data"
import { isOwnerContactHeld, type LeadData } from "@/lib/lead-contact"
import { computePropertyValueConsensus } from "@/lib/property-value-consensus"
import { PROOF_BASIS_LABEL, leadProof, unread, type Evidence, type OtherProof, type ProofBasis, type ProvenanceRow } from "@/lib/lead-proof"
import { estateFile, type EstateFile } from "@/lib/estate-signers"
import { fullDate } from "@/lib/pilot-review"
import { HeirsForm } from "./heirs-form"

const FIELDS = ["property_value", "mortgage_balance", "mortgage_estimate", "owner_name_records", "phone"]
const TONE: Record<ProofBasis, string> = { notice: "blue", county: "green", estimate: "amber", people_search: "amber", not_recorded: "" }

/** null means the read failed. An empty list means there was nothing. */
async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try { return await read() } catch (e) { console.error("proof card:", e instanceof Error ? e.message : e); return null }
}

async function loadProof(id: string, slug: string | null) {
  const db = supabaseAdmin
  if (!db) return { row: null, provenance: null, others: null }
  const [row, provenance, others] = await Promise.all([
    attempt(async () => {
      const r = await db.from("homeowner_requests_staging").select("property_value_as_of,phone_metadata").eq("id", id).maybeSingle()
      if (r.error) throw new Error(r.error.message)
      return r.data as { property_value_as_of: string | null; phone_metadata: Record<string, unknown> | null } | null
    }),
    // The history is keyed to the promoted copy of the lead, which shares the pipeline key.
    attempt(async (): Promise<ProvenanceRow[]> => {
      if (!slug) return []
      const live = await db.from("homeowner_requests").select("id").eq("pipeline_lead_key", slug).eq("source", "bot").limit(5)
      if (live.error) throw new Error(live.error.message)
      const ids = ((live.data ?? []) as { id: string }[]).map((x) => x.id)
      if (!ids.length) return []
      const r = await db.from("lead_field_provenance").select("field_name,value,source,fetched_at").in("lead_id", ids).in("field_name", FIELDS).order("fetched_at", { ascending: false }).limit(200)
      if (r.error) throw new Error(r.error.message)
      return (r.data ?? []) as ProvenanceRow[]
    }),
    attempt(async (): Promise<OtherProof[]> => {
      const ids = (await otherRecords(id)).map((o) => o.staging_id).slice(0, 10)
      if (!ids.length) return []
      const r = await db.from("homeowner_requests_staging").select("id,bot_source,property_address,owner_name_records,property_value,property_value_source,trustee_sale_date").in("id", ids).limit(10)
      if (r.error) throw new Error(r.error.message)
      return (r.data ?? []) as OtherProof[]
    }),
  ])
  return { row, provenance, others }
}

function SourceLine({ e, showValue }: { e: Evidence; showValue?: boolean }) {
  return (
    <div style={{ display: "grid", gap: 2 }}>
      <div>
        {showValue ? <strong>{e.value} </strong> : null}
        {e.url?.startsWith("/") ? <Link href={e.url}>{e.source}</Link> : e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.source}</a> : e.source}
        <span className="crm-faint"> · {PROOF_BASIS_LABEL[e.basis]} · {e.readOn ? `read ${fullDate(e.readOn)}` : "read date not recorded"}</span>
      </div>
      {e.excerpt ? <blockquote className="crm-muted" style={{ margin: 0, paddingLeft: 8, borderLeft: "2px solid var(--line)", overflowWrap: "anywhere" }}>{e.excerpt}</blockquote> : null}
      {e.note ? <div className="crm-faint">{e.note.replace(/\.?$/, ".")}</div> : null}
    </div>
  )
}

function EstateCard({ id, file }: { id: string; file: EstateFile }) {
  const open = file.checklist.filter((c) => c.status === "open").length
  const linked = (label: string, url: string | null) => (url ? <a href={url} target="_blank" rel="noreferrer">{label}</a> : label)
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>Who can sign</h2><span className="spacer" /><span className={`pill ${open ? "amber" : "green"}`}>{open ? `${open} to check` : "All checked"}</span></div>
      <div className="crm-card-body" style={{ display: "grid", gap: 12, fontSize: 13 }}>
        <div className="crm-muted">A research checklist, not legal advice. Everyone here is research only: no lookups and no contact from this card.</div>
        {file.identityProblem ? <div className="crm-note">{file.identityProblem}</div> : null}
        <dl className="crm-props">
          <dt>Person who died</dt><dd>{file.decedent ?? "Not recorded"}{file.diedOn ? `, died ${fullDate(file.diedOn)}` : ""}</dd>
          <dt>Court</dt><dd>{file.court}{file.docket ? `, docket ${file.docket}` : ", docket not on file"}</dd>
          <dt>Named to act</dt><dd>{file.representatives.length ? file.representatives.map((r) => <div key={r.name}>{r.name} ({r.relation}) <span className="crm-faint">{linked(r.source, r.url)}</span></div>) : "Nobody named on file"}</dd>
          <dt>Letters</dt><dd>{file.letters.date ? fullDate(file.letters.date) : "Date not on file"}{file.letters.type ? `, ${file.letters.type}` : ""}</dd>
          <dt>Estate attorney</dt><dd>{file.counsel.join(", ") || "Not on file"}</dd>
          <dt>Co-owners</dt><dd>{file.coOwners.length ? file.coOwners.map((c) => <div key={c.printed}>&ldquo;{c.printed}&rdquo; <span className="crm-faint">{linked(c.source, c.url)}. {c.wording ? `Prints: ${c.wording}` : "How they hold title is not printed"}</span></div>) : "None on the county records we hold"}</dd>
          {file.others.length ? <><dt>Also named</dt><dd>{file.others.map((o) => <div key={o.name + o.relation}>{o.name} ({o.relation}) <span className="crm-faint">{linked(o.source, o.url)}</span></div>)}</dd></> : null}
        </dl>
        <div style={{ display: "grid", gap: 8 }}>
          <div className="crm-section-label">Before anyone can sign</div>
          {file.checklist.map((c) => (
            <div key={c.key} style={{ display: "grid", gap: 2 }}>
              <div><span className={`pill ${c.status === "confirmed" ? "green" : "amber"}`}>{c.status === "confirmed" ? "Confirmed" : "Open"}</span> <strong>{c.label}</strong></div>
              <div>{c.finding}</div>
              {c.source ? <div className="crm-faint">Source: {linked(c.source, c.url)}</div> : null}
              {c.where ? <div className="crm-faint">{c.status === "confirmed" ? "Read the original" : "Check"}: {c.where}</div> : null}
            </div>
          ))}
        </div>
        <div style={{ display: "grid", gap: 8 }}>
          <div className="crm-section-label">Relatives, research only</div>
          <HeirsForm id={id} saved={file.relatives} />
        </div>
      </div>
    </section>
  )
}

export async function ProofAndHeirs({ data, sale }: { data: LeadData; sale: string | null }) {
  const { lead } = data
  const { row, provenance, others } = await loadProof(lead.id, lead.pipeline_lead_key)
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date())
  const meta = row ? row.phone_metadata ?? {} : null
  const input = { lead, saleShown: sale, contactHeld: isOwnerContactHeld(data), meta, valueAsOf: row?.property_value_as_of ?? null, provenance, others, today,
    // The figure as the source gave it, before the consensus adjusts it for time.
    valueSources: computePropertyValueConsensus({ property_value: lead.property_value, property_value_source: lead.property_value_source, phone_metadata: meta }).sources
      .map((s) => /assessor/.test(s.key) ? { label: s.label, value: s.rawValue ?? s.value, asOf: s.asOf, estimate: false } : { label: s.label, value: s.value, asOf: s.asOf, estimate: true }) }
  const facts = leadProof(input), problems = unread(input), file = estateFile(lead, today)
  return (
    <>
      {file ? <EstateCard id={lead.id} file={file} /> : null}
      <section className="crm-card" id="proof">
        <div className="crm-card-head"><h2>Where each fact came from</h2></div>
        <div className="crm-card-body" style={{ display: "grid", gap: 8, fontSize: 13 }}>
          {problems.map((p) => <div key={p} className="crm-note">{p}</div>)}
          {facts.map((f) => (
            <details key={f.key}>
              <summary style={{ cursor: "pointer" }}>
                <span className="crm-muted">{f.label}: </span><strong>{f.value}</strong> <span className={`pill ${TONE[f.basis]}`}>{PROOF_BASIS_LABEL[f.basis]}</span>
                {f.competing.length ? <> <span className="pill red">{f.competing.length} {f.competing.length === 1 ? "differs" : "differ"}</span></> : null}
              </summary>
              <div style={{ display: "grid", gap: 8, padding: "8px 0 8px 14px" }}>
                <SourceLine e={f} />
                {f.agreeing.length ? <><div className="crm-section-label">Also says so</div>{f.agreeing.slice(0, 6).map((e, i) => <SourceLine key={i} e={e} />)}</> : null}
                {f.competing.length ? <><div className="crm-section-label">Says something else</div>{f.competing.slice(0, 8).map((e, i) => <SourceLine key={i} e={e} showValue />)}</> : null}
                {f.competing.length > 8 ? <div className="crm-faint">And {f.competing.length - 8} more</div> : null}
              </div>
            </details>
          ))}
        </div>
      </section>
    </>
  )
}
