"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { NEXT_ACTION_LABELS, OUTCOME_LABELS, STATUS_LABELS, type DialerNextAction, type DialerOutcome, type DialerStatus } from "@/lib/dialer-types"
import { LOG_CHANNELS, centralLabel, outcomesFor, stopWords, type LogChannel, type MemoFill } from "@/lib/talk-log"
import { TalkToLog } from "./talk-to-log"

export function LogForm({ slug, status }: { slug: string; status: DialerStatus }) {
  const router = useRouter()
  // Blank only after a memo that did not say: he picks, the form never guesses.
  const [channel, setChannel] = useState<LogChannel | "">("call")
  const [outcome, setOutcome] = useState<DialerOutcome | "">("connected")
  const [notes, setNotes] = useState("")
  const [nextStep, setNextStep] = useState<DialerNextAction | "">("")
  const [followUp, setFollowUp] = useState("")
  const [memo, setMemo] = useState<{ words: string; checks: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function post(body: Record<string, unknown>) {
    setBusy(true); setErr(null)
    try {
      const res = await fetch("/api/crm/activity", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, ...body }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || "Save failed.")
      setNotes(""); setFollowUp(""); setNextStep(""); setMemo(null)
      if (body.channel) { setChannel("call"); setOutcome("connected") }
      router.refresh()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed.")
    } finally {
      setBusy(false)
    }
  }

  function pickChannel(c: LogChannel) {
    setChannel(c)
    // A refusal stays picked when he corrects the channel.
    if (outcome === "do_not_call" && outcomesFor(c).includes(outcome)) return
    setOutcome(outcomesFor(c)[0])
  }

  function fillFrom(f: MemoFill, words: string) {
    setChannel(f.channel); setOutcome(f.outcome); setNotes(f.notes); setNextStep(f.nextAction); setFollowUp(f.followUp)
    setMemo({ words, checks: f.checks })
  }
  /** The words came through but the form values did not. */
  function keepWords(words: string) {
    setNotes(words)
    if (stopWords(words)) { setOutcome("do_not_call"); setNextStep("none"); setFollowUp(""); if (channel === "note") setChannel("") }
  }

  const heard = stopWords(`${notes}\n${memo?.words ?? ""}`)
  const stop = outcome === "do_not_call" || heard !== null
  const outcomes = outcomesFor(channel)

  return (
    <section className="crm-card">
      <div className="crm-card-head">
        <h2>Log activity</h2>
        <span className="spacer" />
        <label className="crm-muted" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5 }}>
          Status
          <select className="crm-select" value={status} disabled={busy} onChange={(e) => post({ status: e.target.value })}>
            {(Object.keys(STATUS_LABELS) as DialerStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </label>
      </div>
      <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <TalkToLog disabled={busy} onFill={fillFrom} onWords={keepWords} />
        {stop ? (
          <div role="alert" className="crm-error" style={{ border: "2px solid var(--red)", fontWeight: 600 }}>
            {outcome === "do_not_call" ? "Do not contact. Saving this closes the lead and marks it do not call. If that is wrong, change the outcome."
              : `This note sounds like a request to stop: "${heard}". Pick Do not call if so.`}
          </div>
        ) : null}
        {memo ? (
          <div className="crm-note" style={{ fontSize: 12.5 }}>
            <strong>Filled in from your note. Nothing is saved until you press Save.</strong>
            {memo.checks.map((c) => <div key={c} style={{ color: "var(--amber)" }}>{c}</div>)}
            <details><summary>What you said</summary><div style={{ whiteSpace: "pre-wrap" }}>{memo.words}</div></details>
          </div>
        ) : null}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <div className="crm-seg" role="group" aria-label="Channel">
            {LOG_CHANNELS.map((c) => (
              <button key={c.key} type="button" aria-pressed={channel === c.key} onClick={() => pickChannel(c.key)}>{c.label}</button>
            ))}
          </div>
          {outcomes.length > 1 ? (
            <select className="crm-select" value={outcome} onChange={(e) => setOutcome(e.target.value as DialerOutcome | "")} aria-label="Outcome">
              {outcome ? null : <option value="">Pick an outcome</option>}
              {outcomes.map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
            </select>
          ) : null}
        </div>
        <textarea className="crm-textarea" placeholder="What happened?" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <label className="crm-muted" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5 }}>
            Next step
            <select className="crm-select" value={nextStep} onChange={(e) => setNextStep(e.target.value as DialerNextAction | "")}>
              <option value="">Not set</option>
              {(Object.keys(NEXT_ACTION_LABELS) as DialerNextAction[]).map((a) => <option key={a} value={a}>{NEXT_ACTION_LABELS[a]}</option>)}
            </select>
          </label>
          <label className="crm-muted" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5 }}>
            Follow up (Central)
            <input className="crm-input" type="datetime-local" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          </label>
          <span style={{ flex: 1 }} />
          {err ? <span style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</span> : null}
          <button className="crm-btn primary" type="button" disabled={busy || !channel || !outcome || (channel === "note" && !notes.trim())}
            onClick={() => post({ channel, outcome, notes, nextAction: nextStep || (followUp ? (channel === "text" ? "text" : "call") : null),
              nextActionLocal: followUp || null })}>
            {busy ? "Saving" : !channel ? "Pick a channel" : !outcome ? "Pick an outcome" : "Save"}
          </button>
        </div>
        {followUp ? <div style={{ fontSize: 13 }}>Follow up: <strong>{centralLabel(followUp)}</strong></div> : null}
      </div>
    </section>
  )
}
