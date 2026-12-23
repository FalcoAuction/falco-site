"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { LINK_DAYS, centralTime } from "@/lib/partner-desk"

type LinkInfo = { id: string; label: string; createdAt: string; expiresAt: string; lastOpenedAt: string | null; revokedAt: string | null; active: boolean }

export function DeskControls({ slug, enabled, links, path }: { slug: string; enabled: boolean; links: LinkInfo[]; path: string }) {
  const router = useRouter()
  const [label, setLabel] = useState("")
  const [days, setDays] = useState<number>(14)
  const [url, setUrl] = useState("")
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function send(body: Record<string, unknown>) {
    setBusy(true); setErr(null); setUrl(""); setCopied(false)
    try {
      const res = await fetch("/api/crm/partner-desk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ firm_slug: slug, ...body }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      if (j.url) { setUrl(j.url); setLabel("") }
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setBusy(false)
    }
  }
  const toggle = () => {
    const ask = enabled ? "Turn the desk off? Every link for this firm stops working now."
      : "Turn the desk on? Anyone at the firm with a link you make will see every lead routed to it. Do this only once terms are signed."
    if (window.confirm(ask)) void send({ action: enabled ? "disable" : "enable" })
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button className="crm-btn" type="button" disabled={busy} onClick={toggle}>{enabled ? "Turn off" : "Turn on"}</button>
        <span className="crm-muted">{enabled ? `The firm sees its routed leads at ${path}, without owner contact details.` : "Off. Nobody at this firm can see anything."}</span>
      </div>
      {enabled ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input className="crm-input" aria-label="Who the link is for" placeholder="Who the link is for" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
        <select className="crm-select" aria-label="Link lasts" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {LINK_DAYS.map((d) => <option key={d} value={d}>Lasts {d} day{d === 1 ? "" : "s"}</option>)}
        </select>
        <button className="crm-btn primary" type="button" disabled={busy || !label.trim()} onClick={() => send({ action: "issue", label, days })}>Make link</button>
      </div> : null}
      {url ? <div className="crm-note" style={{ display: "grid", gap: 8 }}>
        <div>Copy this link now. It is shown once and FALCO does not send it for you.</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="crm-input" style={{ flex: 1, minWidth: 0 }} aria-label="Private link" readOnly value={url} onFocus={(e) => e.target.select()} />
          <button className="crm-btn" type="button" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setErr("Could not copy. Select the link and copy it."))}>{copied ? "Copied" : "Copy"}</button>
        </div>
      </div> : null}
      {err ? <div role="alert" style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</div> : null}
      {links.length ? <ul className="crm-list">{links.map((l) => (
        <li key={l.id}><div className="row"><div className="grow">
          <div className="title">{l.label}</div>
          <div className="meta">{l.revokedAt ? `Revoked ${centralTime(l.revokedAt)}` : `${l.active ? "Expires" : "Expired"} ${centralTime(l.expiresAt)}`} · {l.lastOpenedAt ? `last opened ${centralTime(l.lastOpenedAt)}` : "never opened"}</div>
        </div>{l.active ? <button className="crm-btn" type="button" disabled={busy} onClick={() => send({ action: "revoke", link_id: l.id })}>Revoke</button> : null}</div></li>
      ))}</ul> : null}
    </div>
  )
}
