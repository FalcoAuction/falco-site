"use client"

import { useEffect, useRef, useState } from "react"
import { MAX_MEMO_BYTES, MAX_MEMO_SECONDS, memoType, type MemoFill } from "@/lib/talk-log"

type Answer = { transcript?: string; fill?: MemoFill; error?: string }
type Phase = "idle" | "starting" | "recording" | "working"

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

/** Record a memo, or paste one, and hand the form values up. Saves nothing.
 *  `onWords` gets the plain transcript when only the form filling failed. */
export function TalkToLog({ disabled, onFill, onWords }: { disabled: boolean; onFill: (f: MemoFill, words: string) => void; onWords: (words: string) => void }) {
  const [phase, setPhase] = useState<Phase>("idle")
  const [seconds, setSeconds] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState("")
  // Kept in this page only, so a dropped connection does not cost him the memo.
  const [unsent, setUnsent] = useState<{ blob: Blob; seconds: number } | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const discard = useRef(false)
  const gone = useRef(false)

  // Leaving the page turns the microphone off and drops the recording.
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      discard.current = true
      const r = recorder.current
      if (r && r.state !== "inactive") r.stop()
      r?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])

  useEffect(() => {
    if (phase !== "recording") return
    const from = Date.now()
    const tick = setInterval(() => {
      const s = Math.floor((Date.now() - from) / 1000)
      setSeconds(Math.min(s, MAX_MEMO_SECONDS))
      if (s >= MAX_MEMO_SECONDS && recorder.current?.state === "recording") recorder.current.stop()
    }, 250)
    return () => clearInterval(tick)
  }, [phase])

  async function ask(body: BodyInit, headers: Record<string, string>): Promise<boolean> {
    setPhase("working"); setErr(null)
    try {
      const res = await fetch("/api/crm/talk-log", { method: "POST", headers, body, signal: AbortSignal.timeout(115_000) })
      const j = (await res.json().catch(() => ({}))) as Answer
      if (gone.current) return true
      if (res.ok && j.fill) { onFill(j.fill, j.transcript ?? ""); return true }
      setErr(j.error || "That did not work. Type the note below.")
      if (j.transcript) { onWords(j.transcript); return true }
      return false
    } catch {
      if (!gone.current) setErr("No answer from the server. Try again, or type the note below.")
      return false
    } finally {
      if (!gone.current) setPhase("idle")
    }
  }

  async function send(blob: Blob, secs: number) {
    if (blob.size > MAX_MEMO_BYTES) { setPhase("idle"); setErr("The recording is too large. Record a shorter one."); return }
    const done = await ask(blob, { "content-type": blob.type.split(";")[0] || "audio/mp4", "x-memo-seconds": String(secs) })
    if (!gone.current) setUnsent(done ? null : { blob, seconds: secs })
  }

  async function start() {
    setPhase("starting"); setErr(null); setUnsent(null); setSeconds(0)
    const stay = (message: string) => { if (!gone.current) { setPhase("idle"); setErr(message); setTyping(true) } }
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return stay("This browser cannot record. Type the note, or use the microphone on the keyboard.")
    try {
      const res = await fetch("/api/crm/talk-log", { signal: AbortSignal.timeout(10_000) })
      const j = (await res.json().catch(() => ({}))) as { ready?: boolean; reason?: string; error?: string }
      if (!j.ready) return stay(j.reason || j.error || "Not available right now. Type the note below.")
    } catch { return stay("No connection. Type the note below.") }

    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch {
      return stay("The microphone is blocked. Allow it for this site in the browser's settings, reload, and try again. Or type the note.")
    }
    if (gone.current) { stream.getTracks().forEach((t) => t.stop()); return }
    try {
      const type = memoType((t) => MediaRecorder.isTypeSupported(t), /apple/i.test(navigator.vendor))
      const r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 })
      const parts: Blob[] = []
      const from = Date.now()
      discard.current = false
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        if (discard.current || gone.current) { if (!gone.current) setPhase("idle"); return }
        void send(new Blob(parts, { type: r.mimeType || type || "audio/mp4" }), Math.min(MAX_MEMO_SECONDS, Math.round((Date.now() - from) / 1000)))
      }
      // A phone call or a locked screen ends the microphone: keep what was said.
      stream.getAudioTracks().forEach((t) => { t.onended = () => { if (r.state !== "inactive") r.stop() } })
      recorder.current = r
      // One piece, no time slices: Safari's sliced mp4 does not always play back.
      r.start()
      setPhase("recording")
    } catch {
      stream.getTracks().forEach((t) => t.stop())
      stay("Recording did not start. Type the note below.")
    }
  }

  const stop = (drop: boolean) => { discard.current = drop; if (recorder.current?.state !== "inactive") recorder.current?.stop() }
  const big = { height: 40, padding: "0 16px" }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {phase === "recording" ? <>
          <button className="crm-btn primary" type="button" style={big} onClick={() => stop(false)}>Done talking</button>
          <button className="crm-btn ghost" type="button" style={big} onClick={() => stop(true)}>Cancel</button>
          <span role="status" style={{ color: "var(--red)", fontVariantNumeric: "tabular-nums" }}>Recording {clock(seconds)} of {clock(MAX_MEMO_SECONDS)}</span>
        </> : <>
          <button className="crm-btn" type="button" style={big} disabled={disabled || phase !== "idle"} onClick={start}>
            {phase === "working" ? "Filling in the form" : phase === "starting" ? "Starting" : "Talk to log"}
          </button>
          {unsent && phase === "idle" ? <button className="crm-btn" type="button" style={big} disabled={disabled} onClick={() => send(unsent.blob, unsent.seconds)}>Send that recording again</button> : null}
          {phase === "idle" ? <button className="crm-btn ghost" type="button" style={big} aria-expanded={typing} onClick={() => setTyping(!typing)}>Paste or dictate instead</button> : null}
        </>}
      </div>
      {phase === "recording" ? <div className="crm-faint" style={{ fontSize: 12.5 }}>Your own note only. Do not record the owner.</div> : null}
      {err ? <div role="alert" style={{ color: "var(--red)", fontSize: 12.5 }}>{err}</div> : null}
      {typing && (phase === "idle" || phase === "working") ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <textarea className="crm-textarea" aria-label="Note to fill the form from" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
            placeholder="Knocked, talked to her about two minutes, she wants a call Tuesday after lunch" />
          <button className="crm-btn" type="button" style={{ alignSelf: "flex-start" }} disabled={disabled || phase !== "idle" || !text.trim()}
            onClick={async () => { if (await ask(JSON.stringify({ text }), { "content-type": "application/json" })) { setText(""); setTyping(false) } else onWords(text) }}>
            Fill in the form
          </button>
        </div>
      ) : null}
    </div>
  )
}
