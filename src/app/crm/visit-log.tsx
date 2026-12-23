"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"

const VISITS = [
  { key: "no_answer", label: "No answer", channel: "door_knock", outcome: "no_answer", notes: "Knocked on a door route. No answer." },
  { key: "talked", label: "Talked", channel: "door_knock", outcome: "connected", notes: "Knocked on a door route. Spoke with someone." },
  { key: "flyer", label: "Left flyer", channel: "flyer_left", outcome: "note_only", notes: "Left a flyer on a door route." },
  { key: "stop", label: "Asked me to stop", channel: "door_knock", outcome: "do_not_call", notes: "Asked at the door not to be contacted." },
] as const

/** Logs a visit in one tap, through the same route and holds as the log form.
 *  Only the refusal asks first, because it closes the lead. */
export function VisitLog({ slug }: { slug: string }) {
  const router = useRouter()
  const [done, setDone] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const stopped = done.includes("stop")

  async function log(v: (typeof VISITS)[number]) {
    if (v.key === "stop" && !window.confirm("Mark this owner do not contact and close the lead?")) return
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/api/crm/activity", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, channel: v.channel, outcome: v.outcome, notes: v.notes }) })
      const j = await res.json().catch(() => ({}))
      if (res.status === 401) { router.push("/crm/login"); return }
      if (!res.ok) throw new Error(j.error || "Not saved. Try again.")
      setDone((d) => [...d, v.key])
    } catch (e) {
      setErr(e instanceof TypeError ? "No connection. Not saved." : e instanceof Error ? e.message : "Not saved. Try again.")
    } finally { setBusy(false) }
  }

  return (
    <>
      {VISITS.map((v) => (
        <button key={v.key} className="crm-btn" type="button" style={{ height: 40, padding: "0 14px" }} disabled={busy || stopped || done.includes(v.key)} onClick={() => log(v)}>
          {done.includes(v.key) ? `Logged: ${v.label}` : v.label}
        </button>
      ))}
      {err ? <span role="alert" style={{ color: "var(--red)", fontSize: 12.5, alignSelf: "center" }}>{err}</span> : null}
    </>
  )
}
