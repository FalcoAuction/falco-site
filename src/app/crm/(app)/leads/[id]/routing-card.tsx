"use client"

// Route this lead to an auction firm, see every earlier hand-off, and record
// the firm's answer. Saved through /api/crm/routing.

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DEFAULT_WINDOW_HOURS, PASS_REASON_LABEL, ROUTING_OUTCOMES, ROUTING_OUTCOME_LABEL, WINDOW_HOURS, answeredBy, isDeskAnswer, ROUTING_OUTCOME_TONE, type Routing, type RoutingOutcome } from "@/lib/partner-routing"

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })

export function RoutingCard({ id, firms, history, ready }: { id: string; firms: { slug: string; name: string }[]; history: Routing[]; ready: boolean }) {
  const router = useRouter()
  const [firm, setFirm] = useState("")
  const [note, setNote] = useState("")
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>) {
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/api/crm/routing", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      if (method === "POST") { setFirm(""); setNote("") }
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="crm-card">
      <div className="crm-card-head">
        <h2>Route to partner</h2>
        <span className="spacer" />
        <Link className="crm-btn ghost" href={`/crm/leads/${id}/brief`}>Property brief</Link>
      </div>
      <div className="crm-card-body" style={{ display: "grid", gap: 10 }}>
        {!ready ? <div className="crm-faint" style={{ fontSize: 12.5 }}>Routing history could not be read. The routing table may not be set up yet.</div> : null}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select className="crm-select" aria-label="Auction firm" value={firm} onChange={(e) => setFirm(e.target.value)}>
            <option value="">Pick a firm</option>
            {firms.map((f) => <option key={f.slug} value={f.slug}>{f.name}</option>)}
          </select>
          <input className="crm-input" style={{ flex: 1, minWidth: 180 }} aria-label="Routing note" placeholder="Note: what was sent, who you spoke with" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          <select className="crm-select" aria-label="Time to answer" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {WINDOW_HOURS.map((h) => <option key={h} value={h}>{h > 72 ? `${h / 24} days` : `${h} hours`} to answer</option>)}
          </select>
          <button className="crm-btn primary" type="button" disabled={busy || !firm} onClick={() => send("POST", { id, firm_slug: firm, note, window_hours: hours })}>{busy ? "Saving" : "Route lead"}</button>
        </div>
        {err ? <div style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</div> : null}
        {history.length ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {history.map((r) => (
              <li key={r.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 8, display: "grid", gap: 4 }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <Link href={`/crm/firms/${r.firmSlug}`} style={{ fontWeight: 500 }}>{r.firmName}</Link>
                  <span className={`pill ${r.outcome ? ROUTING_OUTCOME_TONE[r.outcome] : "blue"}`}>{r.outcome ? ROUTING_OUTCOME_LABEL[r.outcome] : "Waiting on answer"}</span>
                  {r.windowPassed ? <span className="pill amber">Window passed</span> : null}
                  <span className="crm-faint" style={{ fontSize: 12.5 }}>Routed {when(r.routedAt)} by {r.routedBy}{r.outcomeAt ? ` · answered ${when(r.outcomeAt)}${isDeskAnswer(r.outcomeBy) ? ` by ${answeredBy(r.outcomeBy)}` : ""}${r.respondBy && r.outcomeAt > r.respondBy ? ", after the window" : ""}` : r.respondBy ? ` · ${r.windowPassed ? "window ended" : "answer by"} ${when(r.respondBy)} Central` : ""}</span>
                  <span style={{ flex: 1 }} />
                  <select className="crm-select" aria-label={`Outcome for ${r.firmName}`} value={r.outcome ?? ""} disabled={busy}
                    onChange={(e) => send("PATCH", { routing_id: r.id, outcome: (e.target.value || null) as RoutingOutcome | null, outcome_note: isDeskAnswer(r.outcomeBy) ? "" : r.outcomeNote })}>
                    <option value="">Waiting on answer</option>
                    {ROUTING_OUTCOMES.map((o) => <option key={o} value={o}>{ROUTING_OUTCOME_LABEL[o]}</option>)}
                  </select>
                </div>
                {isDeskAnswer(r.outcomeBy) && (r.passReason || r.outcomeNote) ? <div style={{ whiteSpace: "pre-wrap" }}>{[r.passReason ? PASS_REASON_LABEL[r.passReason] : "", r.outcomeNote].filter(Boolean).join(". ")}</div> : null}
                {r.note ? <div className="crm-muted" style={{ whiteSpace: "pre-wrap" }}>{r.note}</div> : null}
              </li>
            ))}
          </ul>
        ) : ready ? <div className="crm-faint" style={{ fontSize: 12.5 }}>Not routed to a firm yet.</div> : null}
      </div>
    </section>
  )
}
