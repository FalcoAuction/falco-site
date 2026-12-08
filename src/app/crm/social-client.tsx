"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"

async function call(body: Record<string, unknown>): Promise<{ message?: string; path?: string; signedUrl?: string }> {
  const res = await fetch("/api/crm/social", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || "That did not work.")
  return j
}

type Msg = { ok: boolean; text: string } | null
const Note = ({ msg }: { msg: Msg }) => (msg ? <span style={{ color: msg.ok ? "var(--muted)" : "var(--red)", fontSize: 12.5 }}>{msg.text}</span> : null)

/** Upload one JPEG or video, write the caption, pick the time, queue it. */
export function PostComposer() {
  const router = useRouter()
  const [file, setFile] = useState<File | null>(null)
  const [caption, setCaption] = useState("")
  const [when, setWhen] = useState("")
  const [ig, setIg] = useState(true)
  const [fb, setFb] = useState(false)
  const [trial, setTrial] = useState(true)
  const [ai, setAi] = useState(false)
  const [busy, setBusy] = useState("")
  const [msg, setMsg] = useState<Msg>(null)

  async function submit() {
    if (!file) return
    setMsg(null)
    try {
      setBusy("Uploading")
      const up = await call({ action: "upload_url", contentType: file.type })
      const put = await fetch(up.signedUrl!, { method: "PUT", headers: { "content-type": file.type, "x-upsert": "false" }, body: file })
      if (!put.ok) throw new Error("The upload failed. Files over 50 MB are too large for storage.")
      setBusy("Queueing")
      await call({ action: "create", path: up.path, caption, scheduledAt: when ? new Date(when).toISOString() : null, toInstagram: ig, toFacebook: fb, aiGenerated: ai, trial })
      setFile(null); setCaption(""); setWhen("")
      setMsg({ ok: true, text: when ? "Queued." : "Queued for the next run. Use Publish now to post it immediately." })
      router.refresh()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "That did not work." })
    } finally { setBusy("") }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <input className="crm-input" type="file" accept="image/jpeg,video/mp4,video/quicktime" aria-label="Media file"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)} key={file ? "has" : "none"} />
      {file ? <span className="crm-faint" style={{ fontSize: 12 }}>{file.name} · {(file.size / 1048576).toFixed(1)} MB</span> : null}
      <textarea className="crm-textarea" value={caption} maxLength={2200} placeholder="Caption" aria-label="Caption" onChange={(e) => setCaption(e.target.value)} />
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={ig} onChange={(e) => setIg(e.target.checked)} />Instagram</label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={fb} onChange={(e) => setFb(e.target.checked)} />Facebook</label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={trial} onChange={(e) => setTrial(e.target.checked)} />Trial reel (videos, non-followers only)</label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} />Made with AI (label it on Instagram)</label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>Post at
          <input className="crm-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} style={{ width: "auto" }} />
        </label>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className="crm-btn primary" type="button" disabled={!file || !!busy || (!ig && !fb)} onClick={submit}>{busy || "Add to queue"}</button>
        <Note msg={msg} />
      </div>
    </div>
  )
}

export function PostActions({ id, canPublish, canCancel }: { id: string; canPublish: boolean; canCancel: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)
  async function act(action: "publish_now" | "cancel") {
    setBusy(true); setMsg(null)
    try {
      const j = await call({ action, id })
      setMsg({ ok: true, text: j.message || (action === "cancel" ? "Canceled." : "Done.") })
      router.refresh()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "That did not work." })
    } finally { setBusy(false) }
  }
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      {canPublish ? <button className="crm-btn" type="button" disabled={busy}
        onClick={() => { if (confirm("Publish this post now? It goes public immediately.")) act("publish_now") }}>{busy ? "Working" : "Publish now"}</button> : null}
      {canCancel ? <button className="crm-btn ghost" type="button" disabled={busy}
        onClick={() => { if (confirm("Cancel this post? The uploaded file is removed.")) act("cancel") }}>Cancel</button> : null}
      <Note msg={msg} />
    </div>
  )
}

export function ReplyActions({ id, draft, isDm }: { id: string; draft: string; isDm: boolean }) {
  const router = useRouter()
  const [text, setText] = useState(draft)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)
  async function act(action: "reply" | "ignore") {
    setBusy(true); setMsg(null)
    try {
      await call(action === "reply" ? { action, id, body: text } : { action, id })
      setMsg({ ok: true, text: action === "reply" ? "Sent." : "Closed. Nothing was sent." })
      router.refresh()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Not sent." })
    } finally { setBusy(false) }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <textarea className="crm-textarea" value={text} maxLength={900} placeholder={isDm ? "Write a reply" : "Write a public reply"} aria-label="Reply" onChange={(e) => setText(e.target.value)} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button className="crm-btn primary" type="button" disabled={busy || !text.trim()} onClick={() => act("reply")}>{busy ? "Sending" : isDm ? "Send reply" : "Post reply"}</button>
        <button className="crm-btn ghost" type="button" disabled={busy} onClick={() => act("ignore")}>No reply needed</button>
        <Note msg={msg} />
      </div>
    </div>
  )
}
