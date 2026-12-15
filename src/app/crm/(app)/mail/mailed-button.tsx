"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"

/** Logs the letter as mailed on the lead. Asks first: the log is what stops
 *  the same letter from being printed twice. */
export function MailedButton({ id, template, page, county, q }: { id: string; template: string; page: number; county: string; q: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function mark() {
    if (!window.confirm("Log this letter as mailed?")) return
    setBusy(true); setErr(null)
    const res = await fetch("/api/crm/mail", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, template, page, county, q }) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setErr(j.error || "Could not save."); return }
    router.refresh()
  }

  return (
    <>
      <button className="crm-btn" type="button" disabled={busy} onClick={mark}>{busy ? "Saving" : "Mark mailed"}</button>
      {err ? <span style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</span> : null}
    </>
  )
}
