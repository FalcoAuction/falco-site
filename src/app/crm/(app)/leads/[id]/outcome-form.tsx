"use client"

// Add one step to an accepted routing, or correct an entry already there.
// Saved through /api/crm/partner-events, which checks everything again.

import { useState } from "react"
import { useRouter } from "next/navigation"
import { EVENT_KINDS, EVENT_LABEL, EVENT_NOTE_MAX, WITHDRAWN } from "@/lib/partner-events"

export function OutcomeForm({ routingId, firmName, today, sentOn, entries }: { routingId: string; firmName: string; today: string; sentOn: string; entries: { id: string; label: string }[] }) {
  const router = useRouter()
  const [corrects, setCorrects] = useState("")
  const [kind, setKind] = useState("")
  const [day, setDay] = useState(today)
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const removing = kind === WITHDRAWN

  async function save() {
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/api/crm/partner-events", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ routing_id: routingId, kind, event_date: day, amount: kind === "sold" ? amount : "", note, corrects: corrects || null }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      setCorrects(""); setKind(""); setAmount(""); setNote(""); setDay(today)
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {entries.length ? (
          <select className="crm-select" aria-label={`New step or correction for ${firmName}`} value={corrects} onChange={(e) => { setCorrects(e.target.value); if (!e.target.value && removing) setKind("") }}>
            <option value="">Add a new step</option>
            {entries.map((x) => <option key={x.id} value={x.id}>Correct: {x.label}</option>)}
          </select>
        ) : null}
        <select className="crm-select" aria-label={`What ${firmName} did`} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">What happened</option>
          {EVENT_KINDS.map((k) => <option key={k} value={k}>{EVENT_LABEL[k]}</option>)}
          {corrects ? <option value={WITHDRAWN}>Entered by mistake, remove it</option> : null}
        </select>
        {removing ? null : <input className="crm-input" type="date" aria-label="Day it happened" min={sentOn} max={today} value={day} onChange={(e) => setDay(e.target.value)} />}
        {kind === "sold" ? <input className="crm-input" style={{ width: 150 }} inputMode="decimal" aria-label="Sale price, optional" placeholder="Sale price (optional)" value={amount} onChange={(e) => setAmount(e.target.value)} /> : null}
        <input className="crm-input" style={{ flex: 1, minWidth: 180 }} aria-label="Note" maxLength={EVENT_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)}
          placeholder={kind === "fell_through" ? "Why it fell through" : kind === "auction_scheduled" ? "Note: the auction day and place" : "Note (optional)"} />
        <button className="crm-btn primary" type="button" disabled={busy || !kind || (!removing && !day) || (kind === "fell_through" && !note.trim())} onClick={save}>{busy ? "Saving" : corrects ? "Save correction" : "Add step"}</button>
      </div>
      {corrects ? <div className="crm-faint" style={{ fontSize: 12.5 }}>The entry you are correcting stays in the database. This one replaces it everywhere it is shown.</div> : null}
      {err ? <div role="alert" style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</div> : null}
    </div>
  )
}
