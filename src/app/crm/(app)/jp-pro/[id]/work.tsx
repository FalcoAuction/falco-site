"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { RESULTS, STAGES, type Result, type Stage } from "@/lib/jp-pro"

function useSave(id: string) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function save(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/api/crm/jp-pro", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ...body }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      return true
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
      return false
    } finally {
      setBusy(false)
      router.refresh()
    }
  }
  return { busy, err, save }
}

const BUTTONS: Result[] = ["no_answer", "voicemail", "texted", "mailed", "talked", "meeting", "not_a_fit", "stop"]

export function LogCard({ id, stage, nextOn }: { id: string; stage: Stage; nextOn: string | null }) {
  const { busy, err, save } = useSave(id)
  const [note, setNote] = useState("")
  const [saved, setSaved] = useState("")
  async function go(body: Record<string, unknown>, done: string) {
    setSaved("")
    if (await save(body)) { setSaved(done); if ("note" in body) setNote("") }
  }
  const press = (r: Result) => {
    if (r === "stop" && !window.confirm("Mark this lead Do not contact? Its numbers will be hidden.")) return
    void go({ action: "result", result: r, note }, `Saved: ${RESULTS[r].label}`)
  }
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>What happened?</h2><span className="spacer" /><span className="crm-muted" role="status">{busy ? "Saving" : saved}</span></div>
      <div className="crm-card-body" style={{ display: "grid", gap: 12 }}>
        <textarea className="crm-textarea" style={{ minHeight: 56 }} aria-label="Note" placeholder="Note (optional). Write it first, then pick a result." maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="jp-results">
          {BUTTONS.map((r) => <button key={r} type="button" disabled={busy} className="crm-btn" data-tone={r === "talked" || r === "meeting" ? "good" : r === "stop" ? "bad" : undefined} onClick={() => press(r)}>{RESULTS[r].label}</button>)}
          {note.trim() ? <button type="button" disabled={busy} className="crm-btn primary" onClick={() => go({ action: "note", note }, "Note saved")}>Save note only</button> : null}
        </div>
        <div className="jp-controls">
          <label>Stage
            <select className="crm-select" value={stage} disabled={busy} onChange={(e) => go({ action: "stage", stage: e.target.value }, "Stage saved")}>
              {(Object.keys(STAGES) as Stage[]).map((s) => <option key={s} value={s}>{STAGES[s].label}</option>)}
            </select>
          </label>
          <label>Follow up
            <input key={nextOn ?? "none"} className="crm-input" type="date" defaultValue={nextOn ?? ""} disabled={busy} onChange={(e) => { if (e.target.value !== (nextOn ?? "")) void go({ action: "follow_up", next_on: e.target.value || null }, "Date saved") }} />
          </label>
        </div>
        {err ? <div role="alert" className="crm-error">{err}</div> : null}
      </div>
    </section>
  )
}

export function CheckedButton({ id, checked }: { id: string; checked: boolean }) {
  const { busy, err, save } = useSave(id)
  return (
    <>
      <button type="button" className={checked ? "crm-btn ghost" : "crm-btn"} disabled={busy} onClick={() => save({ action: "checked", checked: !checked })}>{checked ? "Undo the check" : "I checked, it's clear"}</button>
      {err ? <div role="alert" style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</div> : null}
    </>
  )
}
