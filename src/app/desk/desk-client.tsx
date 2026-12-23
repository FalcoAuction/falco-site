"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { DESK_NOTE_MAX, timeLeft } from "@/lib/partner-desk"
import { PASS_REASONS, PASS_REASON_LABEL } from "@/lib/partner-routing"

export function Countdown({ respondBy, initial }: { respondBy: string | null; initial: string }) {
  const [text, setText] = useState(initial)
  useEffect(() => {
    const t = setInterval(() => setText(timeLeft(respondBy)), 15_000)
    return () => clearInterval(t)
  }, [respondBy])
  return <b className={text === "Window passed" ? "loss" : undefined}>{text}</b>
}

export function AnswerForm({ id }: { id: string }) {
  const router = useRouter()
  const [answer, setAnswer] = useState<"accept" | "pass" | null>(null)
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function submit() {
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/desk/answer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ routing_id: id, answer, reason: answer === "pass" ? reason : undefined, note }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Could not save. Try again.")
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save. Try again.")
      setBusy(false)
    }
  }

  return (
    <div className="answer">
      <div className="choices">
        <button type="button" aria-pressed={answer === "accept"} onClick={() => setAnswer("accept")}>Accept this lead</button>
        <button type="button" aria-pressed={answer === "pass"} onClick={() => setAnswer("pass")}>Pass</button>
      </div>
      {answer ? <>
        {answer === "pass" ? <label>Why are you passing?
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Pick a reason</option>
            {PASS_REASONS.map((r) => <option key={r} value={r}>{PASS_REASON_LABEL[r]}</option>)}
          </select>
        </label> : null}
        <label>{answer === "pass" && reason === "other" ? "Note" : "Note (optional)"}
          <textarea rows={3} maxLength={DESK_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button className="primary" type="button" disabled={busy || (answer === "pass" && (!reason || (reason === "other" && !note.trim())))} onClick={submit}>{busy ? "Saving" : answer === "accept" ? "Confirm accept" : "Confirm pass"}</button>
        <p>You can answer once. Only Patrick can reopen it.</p>
      </> : null}
      {err ? <p className="loss" role="alert">{err}</p> : null}
    </div>
  )
}
