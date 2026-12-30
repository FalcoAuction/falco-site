// CRM calls through FALCO's Twilio business number, and the AI call log.
//
// Pure logic only: no "@/" runtime imports, so the tests load this file
// directly. The server wiring (Supabase, Twilio, OpenAI) lives in
// crm-calls-server.ts and is passed in as CallDeps.
//
// Outbound is a bridge: Twilio rings the operator's own phone, then dials
// the owner with the business number as caller ID. Inbound calls to the
// business number forward to the operator. Every connected call plays the
// recording notice before the parties are connected, and is recorded.

import { createHmac, timingSafeEqual } from "node:crypto"
import type { DialerChannel, DialerNextAction, DialerOutcome, DialerStatus } from "@/lib/dialer-types"

// Always played. There is deliberately no switch to turn it off.
export const RECORDING_NOTICE = "This call may be recorded."
export const RECORDING_RETENTION_DAYS = 30
export const AI_CREATED_BY = "falco_ai"
export const AI_NOTE_PREFIX = "[AI call log]"
export const CALL_TZ = "America/Chicago"

/** A text asking us to stop: a keyword first, or a plain request anywhere. */
export const OPTOUT_RE =
  /^\s*(stop|unsubscribe|optout|opt out|quit|cancel|end|remove|do not (text|contact|message))\b|\b(stop|quit) (texting|messaging|contacting|calling|bothering)\b|\b(do not|don['\u2019]?t) (text|contact|message|call) (me|us|this)\b/i

// The outcomes a phone call can have: the dialer's own values, minus the
// internal note. Typed against DialerOutcome so a rename breaks the build.
export const CALL_OUTCOMES = [
  "connected", "voicemail_left", "no_answer", "wrong_number", "hung_up",
  "booked", "callback_requested", "not_interested", "do_not_call",
] as const satisfies readonly DialerOutcome[]
export const NEXT_ACTIONS = ["call", "text", "wait_callback", "hand_to_auction", "drop", "none"] as const satisfies readonly DialerNextAction[]
export const REACHED = ["owner", "spouse", "relative", "tenant", "wrong_person", "no_one"] as const
export const WANTS_TO_SELL = ["yes", "no", "undecided", "not_discussed"] as const

export type CallOutcome = (typeof CALL_OUTCOMES)[number]

// ─────────────────────────────── TwiML ───────────────────────────────

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>'
const XML_ESC: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }
export function xml(s: string): string {
  return String(s).replace(/[<>&"']/g, (c) => XML_ESC[c])
}
const hook = (base: string, step: string, callId: string, extra = "") =>
  `${base}/api/voice/${step}?c=${encodeURIComponent(callId)}${extra}`

/** Operator leg of an outbound bridge: tell him who he is about to reach,
 *  then dial the owner from the business number. The owner hears the
 *  recording notice (Number whisper) after answering and before the two
 *  are connected; the operator hears it at the start of his leg. */
export function bridgeTwiml(o: { label: string; ownerE164: string; callerId: string; base: string; callId: string }): string {
  return `${HEAD}<Response><Say>${xml(`Connecting to ${o.label}. ${RECORDING_NOTICE}`)}</Say>` +
    `<Dial callerId="${xml(o.callerId)}" timeout="30" record="record-from-answer-dual"` +
    ` recordingStatusCallback="${xml(hook(o.base, "recording", o.callId))}" recordingStatusCallbackEvent="completed"` +
    ` action="${xml(hook(o.base, "dial-done", o.callId))}">` +
    `<Number url="${xml(hook(o.base, "whisper", o.callId))}">${xml(o.ownerE164)}</Number></Dial></Response>`
}

/** The recorded greeting a caller to the business number hears: a welcome,
 *  that they are being connected, and the recording notice. Only the caller
 *  hears it; the operator leg plays nothing. */
export function greetingPlay(base: string): string {
  return `<Play>${xml(`${base}/media/falco-greeting.mp3`)}</Play>`
}

/** Inbound call to the business number: the caller hears the recorded
 *  greeting, then the operator is rung with no message on their end and the
 *  two are connected and recorded. A missed call falls through to voicemail
 *  via the Dial action. */
export function inboundTwiml(o: { operatorE164: string; callerId?: string; base: string; callId: string }): string {
  return `${HEAD}<Response>${greetingPlay(o.base)}` +
    `<Dial${o.callerId ? ` callerId="${xml(o.callerId)}"` : ""} timeout="20" record="record-from-answer-dual"` +
    ` recordingStatusCallback="${xml(hook(o.base, "recording", o.callId))}" recordingStatusCallbackEvent="completed"` +
    ` action="${xml(hook(o.base, "dial-done", o.callId))}">` +
    `<Number>${xml(o.operatorE164)}</Number></Dial></Response>`
}

export function voicemailTwiml(o: { base: string; callId: string }): string {
  return `${HEAD}<Response><Play>${xml(`${o.base}/media/falco-voicemail.mp3`)}</Play>` +
    `<Record maxLength="180" playBeep="true" action="${xml(`${o.base}/api/voice/hangup`)}"` +
    ` recordingStatusCallback="${xml(hook(o.base, "recording", o.callId))}" recordingStatusCallbackEvent="completed absent"/></Response>`
}

export function sayTwiml(text: string): string {
  return `${HEAD}<Response><Say>${xml(text)}</Say></Response>`
}

export const HANGUP_TWIML = `${HEAD}<Response><Hangup/></Response>`


// ───────────────────────── Twilio signatures ─────────────────────────

/** X-Twilio-Signature: HMAC-SHA1 (auth token) over the full URL, query
 *  string included, followed by each POST param name+value in sorted
 *  order, base64. Same algorithm as the SMS webhook. */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  let data = url
  for (const k of Object.keys(params).sort()) data += k + (params[k] ?? "")
  return createHmac("sha1", authToken).update(data).digest("base64")
}

export function validTwilioSignature(authToken: string, signature: string | null, url: string, params: Record<string, string>): boolean {
  if (!authToken || !signature) return false
  const expected = Buffer.from(twilioSignature(authToken, url, params))
  const got = Buffer.from(signature)
  return expected.length === got.length && timingSafeEqual(expected, got)
}

// ───────────────────────────── Call gate ─────────────────────────────

export function digits10(raw: unknown): string {
  const d = String(raw ?? "").replace(/\D/g, "")
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d
}

export function toE164(raw: unknown): string | null {
  const d = digits10(raw)
  return d.length === 10 ? `+1${d}` : null
}

const flagged = (v: unknown) => v === true || /^(true|dnc)$/i.test(String(v ?? "").trim())
const objOf = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Why the dialed number may not be called, or null. Reads the same flags
 *  the SMS send paths honor (phone_metadata.dnc / dnc_status), BatchData's
 *  registry flags on the primary and per-number candidates, per-number dnc
 *  on alternate phones, and any do_not_call outcome logged on the lead. */
export function dncReason(o: { dialed: string; primary: string | null; metadata: unknown[]; alternatePhones: unknown; doNotCallLogged: boolean }): string | null {
  const dialed = digits10(o.dialed)
  if (o.doNotCallLogged) return "A call on this lead was logged as do not call."
  for (const raw of o.metadata) {
    const pm = objOf(raw)
    if (flagged(pm.dnc) || flagged(pm.dnc_status)) return "This lead is flagged do not call."
    const bd = objOf(pm.batchdata_skip_trace)
    if (bd.primary_dnc === true && o.primary && digits10(o.primary) === dialed) return "This number is on the Do Not Call registry."
    for (const p of Array.isArray(bd.all_phones) ? bd.all_phones : []) {
      const r = objOf(p)
      if (r.dnc === true && digits10(r.phone ?? r.number) === dialed) return "This number is on the Do Not Call registry."
    }
  }
  for (const p of Array.isArray(o.alternatePhones) ? o.alternatePhones : []) {
    const r = objOf(p)
    if (flagged(r.dnc) && digits10(r.number ?? r.phone) === dialed) return "This number is flagged do not call."
  }
  return null
}

/** The number to dial: the one asked for, only if it is one of the lead's
 *  own numbers; else the first. Null when it is not on the lead. */
export function pickLeadPhone(phones: string[], requested: unknown): string | null {
  if (requested === undefined || requested === null || requested === "") return phones[0] ?? null
  const want = digits10(requested)
  return phones.find((p) => digits10(p) === want) ?? null
}

/** Approving a draft advances the campaign drip only for campaign drafts;
 *  a call follow-up is not a scheduled touch. */
export function draftAdvancesDrip(draft: { angle?: unknown; escalation_reason?: unknown }, linkedToCall: boolean): boolean {
  return !linkedToCall && draft.angle !== "call_follow_up" && draft.escalation_reason !== "call_follow_up"
}

/** How a logged call settles the lead's text drip, like an inbound reply:
 *  a live conversation or an owner's voicemail retires it as replied, a
 *  do-not-contact request as opted out. Null leaves it alone. */
export function dripSettlement(o: { outcome: DialerOutcome; dnc: boolean; direction: "outbound" | "inbound"; reached: string }): "replied" | "opted_out" | null {
  if (o.dnc) return "opted_out"
  if (o.reached === "wrong_person" || o.outcome === "wrong_number") return null
  if (["connected", "booked", "callback_requested", "not_interested"].includes(o.outcome)) return "replied"
  return o.direction === "inbound" ? "replied" : null
}

export type CallEnv = { sid: string; token: string; from: string; operator: string }

export function callEnv(env: Record<string, string | undefined>): CallEnv {
  const v = (k: string) => (env[k] || "").trim()
  return { sid: v("TWILIO_ACCOUNT_SID"), token: v("TWILIO_AUTH_TOKEN"), from: v("TWILIO_FROM_NUMBER"), operator: v("FALCO_OPERATOR_PHONE") }
}

/** TCPA calling window, in the owner's (Central) time: 8am to 9pm. */
export function quietHours(now: Date): boolean {
  const h = chicagoParts(now).hour
  return h < 8 || h >= 21
}

/** The refusal for a click-to-call, or null when the call may go out.
 *  Messages never contain a phone number. */
export function envRefusal(env: CallEnv): { status: number; error: string } | null {
  const missing = [["TWILIO_ACCOUNT_SID", env.sid], ["TWILIO_AUTH_TOKEN", env.token], ["TWILIO_FROM_NUMBER", env.from], ["FALCO_OPERATOR_PHONE", env.operator]]
    .filter(([, v]) => !v).map(([k]) => k)
  if (missing.length) return { status: 503, error: `Calling is not set up: ${missing.join(", ")} missing.` }
  if (!toE164(env.from) || !toE164(env.operator)) return { status: 503, error: "Calling is not set up: TWILIO_FROM_NUMBER or FALCO_OPERATOR_PHONE is not a US number." }
  return null
}

export function callRefusal(g: { env: CallEnv; slug: string | null; holdReason: string | null; phone: string | null; dnc: string | null; quiet: boolean; needsSlug?: boolean }): { status: number; error: string } | null {
  const env = envRefusal(g.env)
  if (env) return env
  if (!g.slug && g.needsSlug !== false) return { status: 409, error: "This lead has no pipeline key, so a call cannot be logged against it." }
  if (g.holdReason) return { status: 409, error: `Owner contact is on hold: ${g.holdReason}` }
  if (!g.phone || !toE164(g.phone)) return { status: 409, error: "No phone on file for this lead." }
  if (g.dnc) return { status: 403, error: `Do not call. ${g.dnc}` }
  if (g.quiet) return { status: 403, error: "Outside calling hours (8am to 9pm Central)." }
  return null
}

// ─────────────────────────── Central time ────────────────────────────

export function chicagoParts(d: Date): { year: number; month: number; day: number; hour: number; minute: number; weekday: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CALL_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "long", hourCycle: "h23",
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  return { year: +get("year"), month: +get("month"), day: +get("day"), hour: +get("hour") % 24, minute: +get("minute"), weekday: get("weekday") }
}

export function chicagoDate(d: Date): string {
  const p = chicagoParts(d)
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`
}

/** Wall-clock date + time in Central to the UTC instant (DST aware). */
export function chicagoToUtc(date: string, time: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  if (!dm || !tm) return null
  const [y, m, d, hh, mm] = [+dm[1], +dm[2], +dm[3], +tm[1], +tm[2]]
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  const check = new Date(guess)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null
  let ts = guess
  for (let i = 0; i < 3; i++) {
    const p = chicagoParts(new Date(ts))
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    if (shown === guess) break
    ts += guess - shown
  }
  return new Date(ts)
}

export type Callback = { date: string | null; time: string | null; said: string | null }

/** The agreed callback as an instant, or null when none was agreed. A
 *  date the model gives before the call day, or more than a year out, is
 *  dropped rather than trusted. A date without an agreed time is set to
 *  9:00 Central and says so. */
export function resolveCallback(cb: Callback | null | undefined, callAt: Date): { at: string; timeAgreed: boolean } | null {
  if (!cb || !cb.date) return null
  const callDay = chicagoDate(callAt)
  if (cb.date < callDay) return null
  const at = chicagoToUtc(cb.date, cb.time || "09:00")
  if (!at || at.getTime() - callAt.getTime() > 366 * 86400000) return null
  return { at: at.toISOString(), timeAgreed: !!cb.time }
}

// ───────────────────────── Summary schema ────────────────────────────

export type CallSummary = {
  outcome: CallOutcome
  summary: string
  reached: (typeof REACHED)[number]
  wants_to_sell: (typeof WANTS_TO_SELL)[number]
  other_signers: string[]
  owner_stated_debt: string | null
  objections: string[]
  callback: Callback
  next_action: DialerNextAction
  suggested_next_step: string
  do_not_contact: boolean
  follow_up_text: string | null
  follow_up_email_subject: string | null
  follow_up_email_body: string | null
}

const nullableString = { type: ["string", "null"] }
const stringList = { type: "array", items: { type: "string" } }
export const CALL_SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["outcome", "summary", "reached", "wants_to_sell", "other_signers", "owner_stated_debt", "objections", "callback",
    "next_action", "suggested_next_step", "do_not_contact", "follow_up_text", "follow_up_email_subject", "follow_up_email_body"],
  properties: {
    outcome: { type: "string", enum: [...CALL_OUTCOMES] },
    summary: { type: "string" },
    reached: { type: "string", enum: [...REACHED] },
    wants_to_sell: { type: "string", enum: [...WANTS_TO_SELL] },
    other_signers: stringList,
    owner_stated_debt: nullableString,
    objections: stringList,
    callback: {
      type: "object", additionalProperties: false, required: ["date", "time", "said"],
      properties: { date: nullableString, time: nullableString, said: nullableString },
    },
    next_action: { type: "string", enum: [...NEXT_ACTIONS] },
    suggested_next_step: { type: "string" },
    do_not_contact: { type: "boolean" },
    follow_up_text: nullableString,
    follow_up_email_subject: nullableString,
    follow_up_email_body: nullableString,
  },
} as const

const KEYS = CALL_SUMMARY_SCHEMA.required as readonly string[]
const isStr = (v: unknown, max: number, min = 0) => typeof v === "string" && v.trim().length >= min && v.length <= max
const isNullStr = (v: unknown, max: number) => v === null || isStr(v, max)
const isList = (v: unknown) => Array.isArray(v) && v.length <= 20 && v.every((s) => isStr(s, 300, 1))

/** Strict check of the model's output against CALL_SUMMARY_SCHEMA plus the
 *  rules a JSON schema cannot say (date and time formats, lengths). */
export function validateCallSummary(raw: unknown): { ok: true; value: CallSummary } | { ok: false; errors: string[] } {
  let v: unknown = raw
  if (typeof raw === "string") {
    try { v = JSON.parse(raw) } catch { return { ok: false, errors: ["not valid JSON"] } }
  }
  const o = objOf(v)
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, errors: ["not a JSON object"] }
  const errors: string[] = []
  for (const k of KEYS) if (!(k in o)) errors.push(`missing ${k}`)
  for (const k of Object.keys(o)) if (!KEYS.includes(k)) errors.push(`unexpected ${k}`)
  if (!(CALL_OUTCOMES as readonly unknown[]).includes(o.outcome)) errors.push("outcome is not a dialer outcome")
  if (!isStr(o.summary, 700, 1)) errors.push("summary must be 1-700 characters")
  if (!(REACHED as readonly unknown[]).includes(o.reached)) errors.push("reached is invalid")
  if (!(WANTS_TO_SELL as readonly unknown[]).includes(o.wants_to_sell)) errors.push("wants_to_sell is invalid")
  if (!isList(o.other_signers)) errors.push("other_signers must be a short list of strings")
  if (!isNullStr(o.owner_stated_debt, 300)) errors.push("owner_stated_debt must be a string or null")
  if (!isList(o.objections)) errors.push("objections must be a short list of strings")
  const cb = objOf(o.callback)
  if (!o.callback || typeof o.callback !== "object" || Object.keys(cb).sort().join() !== "date,said,time") errors.push("callback must have date, time and said")
  else {
    if (!(cb.date === null || (typeof cb.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cb.date)))) errors.push("callback.date must be YYYY-MM-DD or null")
    if (!(cb.time === null || (typeof cb.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(cb.time)))) errors.push("callback.time must be HH:MM (24h) or null")
    if (cb.date === null && cb.time !== null) errors.push("callback.time without a date")
    if (!isNullStr(cb.said, 300)) errors.push("callback.said must be a string or null")
  }
  if (!(NEXT_ACTIONS as readonly unknown[]).includes(o.next_action)) errors.push("next_action is invalid")
  if (!isStr(o.suggested_next_step, 400)) errors.push("suggested_next_step must be a string")
  if (typeof o.do_not_contact !== "boolean") errors.push("do_not_contact must be true or false")
  if (!isNullStr(o.follow_up_text, 480)) errors.push("follow_up_text must be at most 480 characters or null")
  if (!isNullStr(o.follow_up_email_subject, 150)) errors.push("follow_up_email_subject must be a string or null")
  if (!isNullStr(o.follow_up_email_body, 2000)) errors.push("follow_up_email_body must be a string or null")
  return errors.length ? { ok: false, errors } : { ok: true, value: v as CallSummary }
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string }
export type LeadFacts = {
  owner: string | null
  address: string | null
  situation: string | null
  saleDate: string | null
  firstCallQuestion: string | null
  email: string | null
}

const SYSTEM_PROMPT = `You keep the CRM for FALCO, which routes distressed Tennessee properties to licensed auction firms at no cost to the seller. You read the transcript of one phone call and return the call log as JSON matching the schema.

Rules you never break:
- Use only what was said on the call. Never invent facts, names, figures or dates.
- outcome: the single best fit. "connected" means a live conversation with someone. "voicemail_left" means FALCO left a voicemail. If the transcript is a voicemail the caller left for FALCO, use "callback_requested" unless they asked not to be contacted. "booked" only when a call with the auction firm was actually scheduled.
- summary: exactly two plain-English sentences.
- owner_stated_debt: any payoff, balance or debt amount the owner said, quoted as they said it, or null. It is the owner's statement, never a verified payoff.
- callback: only when a callback day was actually agreed. Resolve it against the call date given (Central time). date as YYYY-MM-DD, time as 24h HH:MM or null when no time was agreed, said = the words used. When nothing was agreed, all three are null. Never guess one.
- do_not_contact: true when the person asked FALCO not to call, text or contact them again.
- follow_up_text: a short, warm text from Patrick at FALCO that follows up on this call, under 300 characters, or null when a text would not fit (wrong person, asked not to be contacted, hostile). Mention that FALCO costs the owner nothing when it fits naturally. No values, price estimates, promises, legal or tax advice. Never use em dashes or en dashes.
- follow_up_email_subject and follow_up_email_body: the same follow-up as a short email, or null. Same rules.
- Respond with the JSON object only.`

export function summaryMessages(o: { transcript: string; facts: LeadFacts | null; direction: "outbound" | "inbound"; voicemail: boolean; callAt: Date }): ChatMessage[] {
  const p = chicagoParts(o.callAt)
  const when = `${p.weekday} ${chicagoDate(o.callAt)} ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")} Central`
  const kind = o.voicemail ? "Voicemail left for FALCO by the caller" : o.direction === "outbound" ? "FALCO called the owner" : "The caller called FALCO"
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: JSON.stringify({ call: { kind, date_and_time: when }, known_facts: o.facts ?? "Caller not matched to a lead", transcript: o.transcript }) },
  ]
}

/** One model call, validated; one retry on invalid output; otherwise the
 *  errors (the caller logs the call as needs review). */
export async function summarizeCall(complete: (m: ChatMessage[]) => Promise<string>, messages: ChatMessage[]): Promise<{ ok: true; value: CallSummary; attempts: number } | { ok: false; errors: string[]; attempts: number }> {
  let msgs = messages
  let errors: string[] = []
  for (let attempt = 1; attempt <= 2; attempt++) {
    let raw = ""
    try {
      raw = await complete(msgs)
    } catch {
      errors = ["model request failed"]
      continue
    }
    const v = validateCallSummary(raw)
    if (v.ok) return { ok: true, value: v.value, attempts: attempt }
    errors = v.errors
    msgs = [...messages, { role: "assistant", content: raw.slice(0, 6000) },
      { role: "user", content: `That JSON was invalid: ${errors.join("; ")}. Return the corrected JSON object only.` }]
  }
  return { ok: false, errors, attempts: 2 }
}

// ───────────────────────────── Audio ─────────────────────────────────

export type Segment = { start: number; text: string }

/** One speaker-labeled transcript from per-channel segments. */
export function mergeTranscript(channels: { label: string; segments: Segment[] }[]): string {
  const all = channels.flatMap((c) => c.segments.map((s) => ({ ...s, label: c.label })))
    .filter((s) => s.text.trim())
    .sort((a, b) => a.start - b.start)
  const lines: string[] = []
  let last = ""
  for (const s of all) {
    if (s.label === last) lines[lines.length - 1] += " " + s.text.trim()
    else lines.push(`${s.label}: ${s.text.trim()}`)
    last = s.label
  }
  return lines.join("\n")
}

/** Split a two-channel WAV into two mono WAVs (same encoding), or null
 *  when the file is not two-channel. Works on PCM and mu-law alike. */
export function splitStereoWav(bytes: Uint8Array): [Uint8Array, Uint8Array] | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])
  if (bytes.length < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null
  let data: { at: number; size: number } | null = null
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = tag(at), size = dv.getUint32(at + 4, true)
    if (id === "fmt ") {
      let format = dv.getUint16(at + 8, true)
      if (format === 0xfffe && size >= 26) format = dv.getUint16(at + 8 + 24, true)
      fmt = { format, channels: dv.getUint16(at + 10, true), rate: dv.getUint32(at + 12, true), bits: dv.getUint16(at + 22, true) }
    } else if (id === "data") {
      data = { at: at + 8, size: Math.min(size, bytes.length - at - 8) }
      break
    }
    at += 8 + size + (size % 2)
  }
  if (!fmt || !data || fmt.channels !== 2 || fmt.bits % 8 !== 0 || !fmt.bits) return null
  const width = fmt.bits / 8, frames = Math.floor(data.size / (width * 2))
  const out: [Uint8Array, Uint8Array] = [new Uint8Array(46 + frames * width), new Uint8Array(46 + frames * width)]
  for (const buf of out) {
    const w = new DataView(buf.buffer)
    const put = (at: number, s: string) => { for (let i = 0; i < 4; i++) buf[at + i] = s.charCodeAt(i) }
    put(0, "RIFF"); w.setUint32(4, 38 + frames * width, true); put(8, "WAVE")
    put(12, "fmt "); w.setUint32(16, 18, true); w.setUint16(20, fmt.format, true); w.setUint16(22, 1, true)
    w.setUint32(24, fmt.rate, true); w.setUint32(28, fmt.rate * width, true); w.setUint16(32, width, true); w.setUint16(34, fmt.bits, true)
    w.setUint16(36, 0, true)
    put(38, "data"); w.setUint32(42, frames * width, true)
  }
  for (let f = 0; f < frames; f++) {
    const src = data.at + f * width * 2
    for (let b = 0; b < width; b++) {
      out[0][46 + f * width + b] = bytes[src + b]
      out[1][46 + f * width + b] = bytes[src + width + b]
    }
  }
  return out
}

/** Speaker labels by channel. Dial dual-channel recordings put the parent
 *  call on channel 1: the operator's leg on an outbound bridge, the
 *  caller's leg on an inbound call. */
export function channelLabels(direction: "outbound" | "inbound"): [string, string] {
  return direction === "outbound" ? ["FALCO", "Owner side"] : ["Caller", "FALCO"]
}

// ─────────────────────── Recording to record ─────────────────────────

export type WorkflowSnap = { status: DialerStatus; nextAction: DialerNextAction; nextActionAt: string | null }

export type CallRow = {
  id: string
  call_sid: string | null
  listing_slug: string | null
  staging_id: string | null
  direction: "outbound" | "inbound"
  to_phone: string | null
  from_phone: string | null
  owner_label: string | null
  voicemail: boolean
  duration_seconds: number | null
  recording_sid: string | null
  ai_status: string
  ai_result: CallSummary | null
  activity_id: string | null
  prior_workflow: WorkflowSnap | null
  applied_workflow: WorkflowSnap | null
  sms_draft_id: number | null
  undone_at: string | null
  created_at: string
  call_status?: string | null
  dial_status?: string | null
  transcript?: string | null
  ai_error?: string | null
  log_note?: string | null
  email_draft?: { to: string; subject: string; body: string } | null
  recording_deleted_at?: string | null
  inbox_kind?: string | null
  inbox_id?: string | null
}

export type ActivityWrite = {
  listingSlug: string
  channel: DialerChannel
  outcome: DialerOutcome
  notes: string
  nextAction?: DialerNextAction | null
  nextActionAt?: string | null
  createdBy: string
  occurredAt?: string
}

export type CallDeps = {
  store: {
    /** Atomically move a pending call to processing (and attach the
     *  recording). Null when another delivery already claimed it. */
    claim(callId: string, recordingSid: string | null): Promise<CallRow | null>
    update(callId: string, patch: Record<string, unknown>): Promise<void>
  }
  audio: { fetch(recordingSid: string): Promise<Uint8Array> }
  ai: { transcribe(wav: Uint8Array, name: string): Promise<Segment[]>; complete(m: ChatMessage[]): Promise<string> }
  crm: {
    /** Lead facts for the model plus any owner-contact hold reason. */
    facts(call: CallRow): Promise<{ facts: LeadFacts; holdReason: string | null }>
    /** The manual activity route's own rules; a refusal message or null. */
    guard(slug: string, noteOnly: boolean): Promise<string | null>
    getWorkflow(slug: string): Promise<WorkflowSnap>
    recordActivity(a: ActivityWrite): Promise<{ id: string } | null>
    setDoNotCall(slug: string): Promise<void>
    leadDnc(slug: string): Promise<boolean>
    insertSmsDraft(d: { slug: string; toPhone: string; body: string; callId: string }): Promise<number | null>
    /** The inbound-reply drip settlement (sms-outreach settleSequenceOnInbound). */
    settleSequence(slug: string, kind: "replied" | "opted_out"): Promise<void>
  }
  humanize(s: string): string
}

const fmtDur = (s: number | null) => (s && s > 0 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : null)

export function describeCall(call: Pick<CallRow, "direction" | "voicemail" | "duration_seconds">): string {
  const kind = call.voicemail ? "Voicemail from caller" : call.direction === "outbound" ? "Outbound call" : "Inbound call"
  const d = fmtDur(call.duration_seconds)
  return d ? `${kind}, ${d}` : kind
}

/** The dialer_activities note an AI entry writes. */
export function activityNote(call: CallRow, s: CallSummary, cb: { at: string; timeAgreed: boolean } | null, extra: string[]): string {
  const parts = [`${AI_NOTE_PREFIX} ${describeCall(call)}.`, s.summary.trim()]
  if (s.owner_stated_debt) parts.push(`Owner stated (unverified): "${s.owner_stated_debt}".`)
  if (cb) {
    const p = chicagoParts(new Date(cb.at))
    parts.push(`Callback ${chicagoDate(new Date(cb.at))}${cb.timeAgreed ? ` ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")} Central` : " (no time agreed, set 9:00 Central)"}.`)
  }
  if (s.suggested_next_step.trim()) parts.push(`Next: ${s.suggested_next_step.trim()}`)
  return [...parts, ...extra].join(" ").slice(0, 3900)
}

type ProcessResult = { result: "duplicate" | "applied" | "needs_review" | "unmatched" | "missed" }

async function reviewNote(deps: CallDeps, call: CallRow, why: string): Promise<string | null> {
  if (!call.listing_slug) return null
  if (await deps.crm.guard(call.listing_slug, true)) return null
  const a = await deps.crm.recordActivity({
    listingSlug: call.listing_slug, channel: "note", outcome: "note_only", createdBy: AI_CREATED_BY, occurredAt: call.created_at,
    notes: `${AI_NOTE_PREFIX} Needs review. ${describeCall(call)}. ${why}`,
  })
  return a?.id ?? null
}

/** Twilio's recording status callback, end to end. Safe to call twice for
 *  the same recording: only the first claim does anything. */
export async function processRecording(deps: CallDeps, input: { callId: string; recordingSid: string; status: string }): Promise<ProcessResult> {
  const call = await deps.store.claim(input.callId, input.status === "completed" ? input.recordingSid : null)
  if (!call) return { result: "duplicate" }

  if (input.status !== "completed") {
    // Voicemail with nothing recorded: the caller hung up.
    const id = call.listing_slug && !(await deps.crm.guard(call.listing_slug, true))
      ? (await deps.crm.recordActivity({ listingSlug: call.listing_slug, channel: "note", outcome: "note_only", createdBy: AI_CREATED_BY,
          occurredAt: call.created_at, notes: `${AI_NOTE_PREFIX} Missed inbound call. No voicemail left.` }))?.id ?? null
      : null
    await deps.store.update(call.id, { ai_status: call.listing_slug ? "applied" : "unmatched", activity_id: id, log_note: "Missed inbound call. No voicemail left." })
    return { result: "missed" }
  }

  let transcript = ""
  try {
    const audio = await deps.audio.fetch(input.recordingSid)
    const split = splitStereoWav(audio)
    if (split) {
      const labels = channelLabels(call.direction)
      const [a, b] = await Promise.all([deps.ai.transcribe(split[0], "ch1.wav"), deps.ai.transcribe(split[1], "ch2.wav")])
      transcript = mergeTranscript([{ label: labels[0], segments: a }, { label: labels[1], segments: b }])
    } else {
      transcript = mergeTranscript([{ label: call.voicemail ? "Caller" : "Call", segments: await deps.ai.transcribe(audio, "call.wav") }])
    }
  } catch (e) {
    // Keep the cause (switch off, provider status, recording fetch status): none of these messages carry a secret.
    const why = (e instanceof Error ? e.message : String(e)).slice(0, 120)
    console.error("call transcription failed:", why)
    const activityId = await reviewNote(deps, call, "The recording was saved but could not be transcribed.")
    await deps.store.update(call.id, { ai_status: "needs_review", ai_error: `transcription failed: ${why}`, activity_id: activityId })
    return { result: "needs_review" }
  }
  await deps.store.update(call.id, { transcript })

  const { facts, holdReason } = await deps.crm.facts(call)
  const summary = transcript.trim()
    ? await summarizeCall(deps.ai.complete, summaryMessages({ transcript, facts: call.listing_slug ? facts : null, direction: call.direction, voicemail: call.voicemail, callAt: new Date(call.created_at) }))
    : { ok: false as const, errors: ["empty transcript"], attempts: 0 }

  if (!call.listing_slug) {
    await deps.store.update(call.id, { ai_status: "unmatched", ai_result: summary.ok ? summary.value : null, ai_error: summary.ok ? null : summary.errors.join("; ").slice(0, 500) })
    return { result: "unmatched" }
  }
  if (!summary.ok) {
    const activityId = await reviewNote(deps, call, "The AI summary did not pass validation. The transcript is on the call card.")
    await deps.store.update(call.id, { ai_status: "needs_review", ai_error: summary.errors.join("; ").slice(0, 500), activity_id: activityId })
    return { result: "needs_review" }
  }
  return applySummary(deps, call, summary.value, facts, holdReason)
}

async function applySummary(deps: CallDeps, call: CallRow, raw: CallSummary, facts: LeadFacts, holdReason: string | null): Promise<ProcessResult> {
  const slug = call.listing_slug as string
  const s: CallSummary = { ...raw }
  const dnc = s.do_not_contact || s.outcome === "do_not_call"
  if (dnc) {
    // Applied first and unconditionally: an owner who asked not to be
    // contacted is flagged even if everything below fails.
    s.outcome = "do_not_call"
    s.do_not_contact = true
    await deps.crm.setDoNotCall(slug)
  }
  const extra: string[] = []
  let outcome: DialerOutcome = s.outcome
  if (outcome === "booked") {
    // Booking emails the auction partner; that stays a human action.
    outcome = "connected"
    extra.push("The AI heard an auction call booked. Log it as Booked to notify the auction partner.")
  }
  // A real conversation retires the automated drip, held lead or not.
  const settle = dripSettlement({ outcome, dnc, direction: call.direction, reached: s.reached })
  if (settle) await deps.crm.settleSequence(slug, settle)
  const cb = dnc ? null : resolveCallback(s.callback, new Date(call.created_at))
  if (s.callback.date && !cb && !dnc) extra.push("A callback date was mentioned but could not be scheduled; check the transcript.")
  const nextAction: DialerNextAction | undefined = dnc ? "none" : cb ? "call" : s.next_action
  const nextActionAt: string | null | undefined = dnc ? null : cb ? cb.at : undefined

  const refusal = holdReason ?? (await deps.crm.guard(slug, false))
  if (refusal) {
    const noteRefused = await deps.crm.guard(slug, true)
    const a = noteRefused ? null : await deps.crm.recordActivity({
      listingSlug: slug, channel: "note", outcome: "note_only", createdBy: AI_CREATED_BY, occurredAt: call.created_at,
      notes: activityNote(call, s, cb, [...extra, `Status and next action not changed: ${refusal}`]),
    })
    await deps.store.update(call.id, { ai_status: "needs_review", ai_result: s, ai_error: `not applied: ${refusal}`.slice(0, 500), activity_id: a?.id ?? null, dnc_applied: dnc })
    return { result: "needs_review" }
  }

  const prior = await deps.crm.getWorkflow(slug)
  const activity = await deps.crm.recordActivity({
    listingSlug: slug, channel: call.voicemail ? "voicemail" : "call", outcome, createdBy: AI_CREATED_BY, occurredAt: call.created_at,
    notes: activityNote(call, s, cb, extra), nextAction, nextActionAt,
  })
  if (!activity) {
    await deps.store.update(call.id, { ai_status: "needs_review", ai_result: s, ai_error: "could not write the activity", dnc_applied: dnc })
    return { result: "needs_review" }
  }
  // Saved at once so a crashed run can never be reclaimed into a second entry.
  await deps.store.update(call.id, { activity_id: activity.id, prior_workflow: prior, dnc_applied: dnc })
  const applied = await deps.crm.getWorkflow(slug)

  let smsDraftId: number | null = null
  let emailDraft: { to: string; subject: string; body: string } | null = null
  const toPhone = call.direction === "outbound" ? call.to_phone : call.from_phone
  if (!dnc && outcome !== "wrong_number" && s.reached !== "wrong_person" && !(await deps.crm.leadDnc(slug))) {
    const text = s.follow_up_text ? deps.humanize(s.follow_up_text) : ""
    if (text && toPhone) smsDraftId = await deps.crm.insertSmsDraft({ slug, toPhone, body: text, callId: call.id })
    if (facts.email && s.follow_up_email_subject && s.follow_up_email_body) {
      emailDraft = { to: facts.email, subject: deps.humanize(s.follow_up_email_subject), body: deps.humanize(s.follow_up_email_body) }
    }
  }
  await deps.store.update(call.id, {
    ai_status: "applied", ai_result: { ...s, outcome }, ai_error: null, applied_workflow: applied, sms_draft_id: smsDraftId, email_draft: emailDraft,
  })
  return { result: "applied" }
}

/** Outbound bridge where the owner never picked up: logged without AI,
 *  through the same claim so a retried Dial action logs once. */
export async function processUnanswered(deps: CallDeps, input: { callId: string; dialStatus: string }): Promise<ProcessResult> {
  const call = await deps.store.claim(input.callId, null)
  if (!call) return { result: "duplicate" }
  const slug = call.listing_slug
  if (!slug) {
    await deps.store.update(call.id, { ai_status: "unmatched" })
    return { result: "unmatched" }
  }
  const failed = input.dialStatus === "failed"
  const note = failed ? "The call failed to connect." : `No answer (${input.dialStatus.replace(/-/g, " ")}).`
  if (failed || (await deps.crm.guard(slug, false))) {
    const a = (await deps.crm.guard(slug, true)) ? null
      : await deps.crm.recordActivity({ listingSlug: slug, channel: "note", outcome: "note_only", createdBy: AI_CREATED_BY, occurredAt: call.created_at, notes: `${AI_NOTE_PREFIX} Outbound call. ${note}` })
    await deps.store.update(call.id, { ai_status: "applied", activity_id: a?.id ?? null, log_note: note })
    return { result: "applied" }
  }
  const prior = await deps.crm.getWorkflow(slug)
  const a = await deps.crm.recordActivity({ listingSlug: slug, channel: "call", outcome: "no_answer", createdBy: AI_CREATED_BY, occurredAt: call.created_at, notes: `${AI_NOTE_PREFIX} Outbound call. ${note}` })
  if (a) await deps.store.update(call.id, { activity_id: a.id, prior_workflow: prior })
  await deps.store.update(call.id, { ai_status: a ? "applied" : "needs_review", applied_workflow: a ? await deps.crm.getWorkflow(slug) : null, log_note: note })
  return { result: a ? "applied" : "needs_review" }
}

// ──────────────────────────── Edit and undo ──────────────────────────

const sameInstant = (a: string | null | undefined, b: string | null | undefined) =>
  (!a && !b) || (!!a && !!b && new Date(a).getTime() === new Date(b).getTime())
export function sameWorkflow(a: WorkflowSnap | null, b: WorkflowSnap | null): boolean {
  return !!a && !!b && a.status === b.status && a.nextAction === b.nextAction && sameInstant(a.nextActionAt, b.nextActionAt)
}

export type UndoDeps = {
  get(callId: string): Promise<CallRow | null>
  update(callId: string, patch: Record<string, unknown>): Promise<void>
  getWorkflow(slug: string): Promise<WorkflowSnap>
  restoreWorkflow(slug: string, w: WorkflowSnap): Promise<boolean>
  markActivityUndone(activityId: string): Promise<void>
  withdrawSmsDraft(id: number): Promise<void>
}

/** Restore the status and next action from before an AI entry. Refuses
 *  when the lead changed since, so a later manual entry is never undone.
 *  Nothing is deleted: the activity is marked undone, a pending draft is
 *  withdrawn. A do-not-call flag stays set. */
export async function undoCallLog(deps: UndoDeps, callId: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const call = await deps.get(callId)
  if (!call || !call.listing_slug || call.ai_status !== "applied" || call.undone_at || !call.prior_workflow || !call.applied_workflow) {
    return { ok: false, status: 409, error: "Nothing to undo on this call." }
  }
  const current = await deps.getWorkflow(call.listing_slug)
  if (!sameWorkflow(current, call.applied_workflow)) {
    return { ok: false, status: 409, error: "The lead changed after the AI entry. Adjust it with Log activity instead." }
  }
  if (!(await deps.restoreWorkflow(call.listing_slug, call.prior_workflow))) return { ok: false, status: 500, error: "Could not restore the status." }
  if (call.activity_id) await deps.markActivityUndone(call.activity_id)
  if (call.sms_draft_id) await deps.withdrawSmsDraft(call.sms_draft_id)
  await deps.update(call.id, { ai_status: "undone", undone_at: new Date().toISOString() })
  return { ok: true }
}

// ──────────────────────────── Calls list ─────────────────────────────

/** The last four digits only, for any list a phone number would appear in. */
export function maskPhone(raw: unknown): string {
  const d = String(raw ?? "").replace(/\D/g, "")
  return d.length >= 4 ? `ending ${d.slice(-4)}` : "number unknown"
}

export const INBOX_TABS: Record<string, string> = { homeowner: "homeowners", buyer: "buyers", partner: "partners", inquiry: "inquiries" }

/** Who a call was with, for the CRM calls list: the lead (linked), the
 *  inbox contact (linked when the call recorded which one), or an unknown
 *  caller shown by the last four digits only. */
export function callWho(c: Pick<CallRow, "direction" | "listing_slug" | "staging_id" | "owner_label" | "to_phone" | "from_phone" | "inbox_kind" | "inbox_id">): { kind: "lead" | "inbox" | "unknown"; label: string; href: string | null } {
  const other = c.direction === "outbound" ? c.to_phone : c.from_phone
  if (c.staging_id) return { kind: "lead", label: c.owner_label || "Lead", href: `/crm/leads/${encodeURIComponent(c.staging_id)}` }
  if (c.listing_slug) return { kind: "lead", label: c.owner_label || "Lead", href: `/crm/l/${encodeURIComponent(c.listing_slug)}` }
  const tab = c.inbox_kind ? INBOX_TABS[c.inbox_kind] : undefined
  if (tab && c.inbox_id) return { kind: "inbox", label: c.owner_label || "Inbox contact", href: `/crm/inbox?tab=${tab}#${c.inbox_kind}-${encodeURIComponent(c.inbox_id)}` }
  if (c.direction === "outbound" && c.owner_label) return { kind: "inbox", label: `${c.owner_label} (inbox), ${maskPhone(other)}`, href: null }
  return { kind: "unknown", label: `Unknown caller, ${maskPhone(other)}`, href: null }
}

export const CALL_STATE_LABELS: Record<string, string> = {
  pending: "Waiting for the recording", processing: "AI is logging this call", applied: "Logged by AI",
  needs_review: "Needs review", unmatched: "Not matched to a lead", undone: "AI entry undone",
}
