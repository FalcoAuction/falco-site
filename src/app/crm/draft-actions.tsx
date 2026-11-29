"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"

/** Approve and send, Edit then send, or Discard one pending text draft.
 *  Runs through /api/crm/drafts/[id] (the shared approval path). */
export function DraftActions({ id, body }: { id: number; body: string }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(body)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function act(action: "approve" | "edit" | "discard") {
    setBusy(true); setMsg(null)
    try {
      const res = await fetch(`/api/crm/drafts/${id}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "edit" ? { action, body: text } : { action }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Not sent.")
      setMsg({ ok: true, text: action === "discard" ? "Discarded. Nothing was sent." : "Sent." })
      setEditing(false)
      router.refresh()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Not sent." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {editing ? (
        <textarea className="crm-textarea" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} aria-label="Text to send" />
      ) : (
        <div style={{ whiteSpace: "pre-wrap", padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 8 }}>{body}</div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {editing ? (
          <>
            <button className="crm-btn primary" type="button" disabled={busy || !text.trim()} onClick={() => act("edit")}>{busy ? "Sending" : "Send edited text"}</button>
            <button className="crm-btn ghost" type="button" disabled={busy} onClick={() => { setEditing(false); setText(body) }}>Cancel</button>
          </>
        ) : (
          <>
            <button className="crm-btn primary" type="button" disabled={busy} onClick={() => act("approve")}>{busy ? "Sending" : "Approve and send"}</button>
            <button className="crm-btn" type="button" disabled={busy} onClick={() => setEditing(true)}>Edit then send</button>
            <button className="crm-btn ghost" type="button" disabled={busy}
              onClick={() => { if (confirm("Discard this draft? Nothing will be sent.")) act("discard") }}>Discard</button>
          </>
        )}
      </div>
      {msg ? <span style={{ color: msg.ok ? "var(--muted)" : "var(--red)", fontSize: 12.5 }}>{msg.text}</span> : null}
    </div>
  )
}
