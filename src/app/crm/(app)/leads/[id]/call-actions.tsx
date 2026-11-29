"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { NEXT_ACTION_LABELS, type DialerNextAction } from "@/lib/dialer-types"
import { Icon } from "@/app/crm/icons"

/** Bridge call: Twilio rings Patrick's phone, then dials the owner from the
 *  business number. No phone number ever reaches the browser. */
export function CallButton({ id, phone, label, link, inbox }: {
  id?: string; phone?: string; label?: string; link?: boolean; inbox?: { kind: string; id: string }
}) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function call() {
    setBusy(true); setMsg(null)
    try {
      const body = inbox ? { kind: inbox.kind, inboxId: inbox.id } : { id, ...(phone ? { phone } : {}) }
      const res = await fetch("/api/crm/calls", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      setMsg(res.ok ? { ok: true, text: j.message || "Calling your phone." } : { ok: false, text: j.error || "Call failed." })
    } catch {
      setMsg({ ok: false, text: "Call failed." })
    } finally {
      setBusy(false)
    }
  }
  const note = msg ? <div style={{ flexBasis: "100%", fontSize: 12.5, color: msg.ok ? "var(--muted)" : "var(--red)" }}>{msg.text}</div> : null
  if (link) {
    return (
      <>
        <button type="button" disabled={busy} onClick={call} title="Call from the business number"
          style={{ background: "none", border: 0, padding: 0, font: "inherit", color: "var(--accent)", cursor: "pointer", textDecoration: "underline" }}>{label}</button>
        {note}
      </>
    )
  }
  return (
    <>
      <button className="crm-btn primary" type="button" disabled={busy} onClick={call}><Icon name="calls" />{busy ? "Calling" : label ?? "Call"}</button>
      {note}
    </>
  )
}

const toLocalInput = (iso: string | null) => {
  if (!iso) return ""
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

/** Edit and Undo on one AI call-log entry. */
export function CallEntryActions({ callId, summary, nextAction, nextActionAt, canUndo }: {
  callId: string; summary: string; nextAction: DialerNextAction | null; nextActionAt: string | null; canUndo: boolean
}) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(summary)
  const [action, setAction] = useState<DialerNextAction | "">(nextAction ?? "")
  const [when, setWhen] = useState(toLocalInput(nextActionAt))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function send(method: "PATCH" | "POST", body: Record<string, unknown>) {
    setBusy(true); setErr(null)
    try {
      const res = await fetch(`/api/crm/calls/${callId}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      setEditing(false)
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
      {editing ? (
        <>
          <textarea className="crm-textarea" value={text} onChange={(e) => setText(e.target.value)} aria-label="Summary" />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select className="crm-select" value={action} onChange={(e) => setAction(e.target.value as DialerNextAction)} aria-label="Next action">
              <option value="">Next action unchanged</option>
              {(Object.keys(NEXT_ACTION_LABELS) as DialerNextAction[]).map((a) => <option key={a} value={a}>{NEXT_ACTION_LABELS[a]}</option>)}
            </select>
            <input className="crm-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Next action date" />
            <button className="crm-btn primary" type="button" disabled={busy} onClick={() => send("PATCH", {
              ...(text.trim() && text.trim() !== summary ? { summary: text.trim() } : {}),
              ...(action ? { nextAction: action } : {}),
              ...(when !== toLocalInput(nextActionAt) ? { nextActionAt: when ? new Date(when).toISOString() : null } : {}),
            })}>{busy ? "Saving" : "Save"}</button>
            <button className="crm-btn ghost" type="button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <div style={{ display: "flex", gap: 8 }}>
          <button className="crm-btn" type="button" disabled={busy} onClick={() => setEditing(true)}>Edit</button>
          {canUndo ? <button className="crm-btn ghost" type="button" disabled={busy}
            onClick={() => { if (confirm("Undo this AI entry? The status and next action go back to what they were before the call.")) send("POST", { action: "undo" }) }}>Undo</button> : null}
        </div>
      )}
      {err ? <span style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</span> : null}
    </div>
  )
}
