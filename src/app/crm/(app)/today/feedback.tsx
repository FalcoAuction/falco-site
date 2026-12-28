"use client"

// The verdict on one of Today's five: one tap for a good pick, two for a wrong
// one (the verdict, then why). Saved through /api/crm/today-feedback, which
// checks the lead against today's list itself. Nothing here sends or dials.

import { useState } from "react"
import { NOTE_MAX, VERDICT_LABEL, WRONG_REASONS, WRONG_REASON_LABEL, verdictText, type Feedback, type Verdict, type WrongReason } from "@/lib/today-feedback"

type Recorded = Pick<Feedback, "verdict" | "reason" | "note">

export function TodayFeedback({ leadId, label, recorded, aside = false }: { leadId: string; label: string; recorded: Recorded | null; aside?: boolean }) {
  const [saved, setSaved] = useState<Recorded | null>(recorded)
  const [open, setOpen] = useState(!recorded)
  const [why, setWhy] = useState(false)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function save(verdict: Verdict, reason: WrongReason | null) {
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/api/crm/today-feedback", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ lead_id: leadId, verdict, reason, note: verdict === "wrong" ? note : "" }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      setSaved(j.recorded ?? { verdict, reason, note: "" }); setOpen(false); setWhy(false); setNote("")
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setBusy(false)
    }
  }

  // The page is not reloaded after a save, so say what the next load will do.
  const next = !saved ? "" : saved.verdict === "wrong" && !aside ? " It leaves today's list the next time this page loads." : saved.verdict !== "wrong" && aside ? " It can return to today's list the next time this page loads." : ""
  return (
    <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
      {saved ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span>Your verdict: <strong>{verdictText(saved)}</strong>.{saved.note ? ` ${saved.note}` : ""}<span className="crm-faint">{next}</span></span>
          {open ? null : <button className="crm-btn ghost crm-today-noprint" type="button" onClick={() => { setOpen(true); setErr(null) }}>Change</button>}
        </div>
      ) : null}
      {open ? (
        <div className="crm-today-noprint" style={{ display: "grid", gap: 6 }}>
          <div role="group" aria-label={`Verdict on ${label}`} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {saved ? null : <span className="crm-muted">Was this a good pick?</span>}
            <button className="crm-btn" type="button" disabled={busy} onClick={() => save("worked", null)}>{VERDICT_LABEL.worked}</button>
            <button className="crm-btn" type="button" disabled={busy} onClick={() => save("no_time", null)}>{VERDICT_LABEL.no_time}</button>
            <button className="crm-btn" type="button" disabled={busy} aria-expanded={why} onClick={() => setWhy(!why)}>{VERDICT_LABEL.wrong}</button>
            {saved ? <button className="crm-btn ghost" type="button" disabled={busy} onClick={() => { setOpen(false); setWhy(false); setErr(null) }}>Cancel</button> : null}
          </div>
          {why ? (
            <div role="group" aria-label={`Why ${label} was a wrong pick`} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input className="crm-input" style={{ flex: 1, minWidth: 180 }} aria-label="Note, optional" placeholder="Note (optional), then pick why" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
              {WRONG_REASONS.map((r) => <button key={r} className="crm-btn" type="button" disabled={busy} onClick={() => save("wrong", r)}>{WRONG_REASON_LABEL[r]}</button>)}
            </div>
          ) : null}
        </div>
      ) : null}
      {err ? <div role="alert" className="crm-today-noprint" style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</div> : null}
    </div>
  )
}
