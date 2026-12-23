// POST /api/crm/talk-log: turn the operator's own memo into activity form
// values. Body is either the recorded audio itself (audio/webm, audio/mp4)
// or JSON { text }. GET answers whether it can run, so he does not talk into
// a button that is switched off.
//
// Writes nothing: no activity, no lead change, no message. The audio lives in
// this request's memory only and is never stored or logged; the transcript
// goes back to his browser and nowhere else. Uses the call log's own provider
// and key, behind the same paid-data switch.
//
// Auth: CRM admin session.

import { createHash } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { paidDataEnabled } from "@/lib/paid-data"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { complete, transcribe } from "@/lib/crm-calls-server"
import { MAX_MEMO_BYTES, MAX_MEMO_CHARS, MAX_MEMO_SECONDS, MIN_MEMO_BYTES, memoContainer } from "@/lib/talk-log"
import { MEMO_SCHEMA, extractMemo } from "@/lib/talk-log-extract"

export const dynamic = "force-dynamic"
export const maxDuration = 120

const PER_HOUR = 40
const OFF = "The AI is switched off (paid data is off). Type the note, or use the microphone on your phone's keyboard."

const fail = (status: number, error: string, extra: object = {}) => NextResponse.json({ error, ...extra }, { status })

async function notReady(): Promise<string | null> {
  if (!(process.env.OPENAI_API_KEY || "").trim()) return "The AI is not set up. Type the note instead."
  return (await paidDataEnabled()) ? null : OFF
}

/** True when this request fits the hourly limit. A limiter that cannot answer refuses. */
async function withinLimit(): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin!.rpc("consume_request_limit", {
      p_key: createHash("sha256").update("crm-talk-log-hourly-v1").digest("hex"), p_limit: PER_HOUR, p_window_seconds: 3600,
    })
    return !error && data?.allowed === true
  } catch { return false }
}

export async function GET(req: NextRequest) {
  if (!getAdminSession(req)) return fail(401, "Not authenticated.")
  const reason = await notReady()
  return NextResponse.json({ ready: !reason, reason })
}

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return fail(401, "Not authenticated.")
  const kind = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()
  const isText = kind === "application/json"
  if (!isText && !/^(audio|video)\/(webm|mp4|ogg|x-m4a)$/.test(kind)) return fail(415, "That is not a recording this page makes.")
  const tooLong = `Keep it under ${MAX_MEMO_SECONDS / 60} minutes.`
  if (Number(req.headers.get("content-length") ?? 0) > MAX_MEMO_BYTES) return fail(413, `The recording is too large. ${tooLong}`)
  // A courtesy check on the page's own clock; the size limit is the real one.
  if (Number(req.headers.get("x-memo-seconds") ?? 0) > MAX_MEMO_SECONDS + 5) return fail(413, `The recording is too long. ${tooLong}`)

  let memo = ""
  let audio: Uint8Array | null = null
  if (isText) {
    try { memo = String(((await req.json()) as { text?: unknown }).text ?? "").trim() } catch { return fail(400, "Invalid JSON.") }
    if (!memo) return fail(400, "Type or dictate the note first.")
    if (memo.length > MAX_MEMO_CHARS) return fail(413, `Keep the note under ${MAX_MEMO_CHARS.toLocaleString("en-US")} characters.`)
  } else {
    audio = new Uint8Array(await req.arrayBuffer())
    if (audio.length > MAX_MEMO_BYTES) return fail(413, `The recording is too large. ${tooLong}`)
    if (audio.length < MIN_MEMO_BYTES) return fail(400, "Nothing was recorded. Try again.")
  }
  const container = audio ? memoContainer(audio) : null
  if (audio && !container) return fail(415, "That is not a recording this page makes.")

  const off = await notReady()
  if (off) return fail(503, off)
  if (!(await withinLimit())) return fail(429, "Too many notes this hour, or the limit could not be checked. Type the note instead.")

  if (audio && container) {
    try {
      memo = (await transcribe(audio, container.name, container.type, 45_000)).map((s) => s.text.trim()).filter(Boolean).join(" ").trim().slice(0, MAX_MEMO_CHARS)
    } catch {
      return fail(502, "The recording could not be turned into text. Try again, or type the note.")
    } finally { audio = null }
    if (memo.split(/\s+/).filter(Boolean).length < 2) return fail(422, "No words were heard. Try again, or type the note.")
  }
  const fill = await extractMemo((m) => complete(m, { name: "talk_log", schema: MEMO_SCHEMA }, 30_000), memo, new Date())
  if (!fill) return fail(502, "The form could not be filled in. Your words are in the note; pick the rest yourself.", { transcript: memo })
  return NextResponse.json({ transcript: memo, fill })
}
