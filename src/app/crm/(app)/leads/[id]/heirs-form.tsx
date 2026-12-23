"use client"

// Paste an obituary, look over the names it proposes, keep the right ones.
// Reading happens in the browser; the text is never sent or stored. Only the
// ticked people are saved, through /api/crm/heirs. Research only.

import { useState } from "react"
import { useRouter } from "next/navigation"
import { parseObituary, OBIT_MAX, type ObitResult } from "@/lib/obituary-parse"
import type { SavedHeir, SavedHeirs } from "@/lib/estate-signers"

type Row = SavedHeir & { keep: boolean; checks: string[] }

export function HeirsForm({ id, saved }: { id: string; saved: SavedHeirs | null }) {
  const router = useRouter()
  const [text, setText] = useState("")
  const [source, setSource] = useState("")
  const [rows, setRows] = useState<Row[]>([])
  const [read, setRead] = useState<ObitResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const kept = rows.filter((r) => r.keep)
  const change = (i: number, patch: Partial<Row>) => setRows((all) => all.map((r, k) => (k === i ? { ...r, ...patch } : r)))

  function propose() {
    const result = parseObituary(text)
    setRead(result); setErr(null)
    // Nothing starts ticked: he accepts each person himself.
    setRows(result.people.map((p) => ({ name: p.name, relation: p.relation, deceased: p.deceased, minor: p.minor, quote: p.quote, checks: p.checks, keep: false })))
  }

  async function save(people: SavedHeir[], from: string) {
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/api/crm/heirs", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({
        id, source: from, people: people.map(({ name, relation, deceased, minor, quote }) => ({ name, relation, deceased, minor, quote })) }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      setRows([]); setRead(null); setText(""); setSource("")
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {saved?.people.length ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
          {saved.people.map((p) => (
            <li key={p.name + p.relation} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span>{p.name}</span><span className="crm-muted">{p.relation}</span>
              {p.deceased ? <span className="pill">Deceased</span> : null}
              {p.minor ? <span className="pill amber">Under 18</span> : null}
              <span style={{ flex: 1 }} />
              <button className="crm-btn ghost" type="button" disabled={busy} aria-label={`Remove ${p.name}`} onClick={() => save(saved.people.filter((x) => x !== p), saved.source)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : null}
      {saved?.people.length && saved.source ? <div className="crm-faint" style={{ fontSize: 12.5 }}>From: {saved.source}</div> : null}
      <details>
        <summary>Add relatives from an obituary</summary>
        <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
          <textarea className="crm-textarea" rows={5} style={{ width: "100%" }} aria-label="Obituary text" placeholder="Paste the obituary text here" maxLength={OBIT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
          <input className="crm-input" style={{ width: "100%" }} aria-label="Where the obituary was printed" placeholder="Where it was printed, and the date" maxLength={200} value={source} onChange={(e) => setSource(e.target.value)} />
          <div><button className="crm-btn" type="button" disabled={!text.trim()} onClick={propose}>Find names</button></div>
          {read && !rows.length ? <div className="crm-note">{read.found ? "The survivor wording was found, but no names could be read from it." : "No \"survived by\" or \"preceded in death by\" wording was found."}</div> : null}
          {rows.length ? <div className="crm-muted" style={{ fontSize: 12.5 }}>Tick the people who are right. Fix a name or relationship before you save it.</div> : null}
          {rows.map((r, i) => (
            <div key={i} style={{ display: "grid", gap: 4, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input type="checkbox" aria-label={`Keep ${r.name}`} checked={r.keep} onChange={(e) => change(i, { keep: e.target.checked })} />
                <input className="crm-input" style={{ flex: 1, minWidth: 140 }} aria-label="Name" maxLength={80} value={r.name} onChange={(e) => change(i, { name: e.target.value })} />
                <input className="crm-input" style={{ flex: 1, minWidth: 140 }} aria-label="Relationship" maxLength={60} value={r.relation} onChange={(e) => change(i, { relation: e.target.value })} />
                <label className="crm-muted" style={{ fontSize: 12.5 }}><input type="checkbox" checked={r.deceased} onChange={(e) => change(i, { deceased: e.target.checked })} /> Deceased</label>
                <label className="crm-muted" style={{ fontSize: 12.5 }}><input type="checkbox" checked={r.minor} onChange={(e) => change(i, { minor: e.target.checked })} /> Under 18</label>
              </div>
              {r.checks.length ? <div className="crm-muted" style={{ fontSize: 12.5 }}>{r.checks.join(". ")}.</div> : null}
              <div className="crm-faint" style={{ fontSize: 12.5 }}>&ldquo;{r.quote}&rdquo;</div>
            </div>
          ))}
          {read?.unnamed.length ? <div className="crm-faint" style={{ fontSize: 12.5 }}>Mentioned without names: {read.unnamed.join("; ")}</div> : null}
          {read?.notRead.length ? <div className="crm-faint" style={{ fontSize: 12.5 }}>Not read as a name: {read.notRead.join("; ")}</div> : null}
          {rows.length ? <div><button className="crm-btn primary" type="button" disabled={busy || !kept.length} onClick={() => save([...(saved?.people ?? []), ...kept], source.trim() || saved?.source || "")}>{busy ? "Saving" : `Save ${kept.length} ${kept.length === 1 ? "person" : "people"}`}</button></div> : null}
        </div>
      </details>
      {err ? <div style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</div> : null}
    </div>
  )
}
