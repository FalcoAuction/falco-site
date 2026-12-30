import "server-only"
// Server wiring for CRM calls: Supabase (crm_calls, dialer tables, drafts),
// Twilio REST (bridge calls, recording media, deletion) and OpenAI
// (transcription, structured summary). The decisions live in crm-calls.ts.
//
// Never logs transcripts, phone numbers or recording URLs.

import type { NextRequest } from "next/server"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { paidDataEnabled } from "@/lib/paid-data"
import { callsEnabled, CALLS_DISABLED } from "@/lib/message-guards"
import { readWorkflow, recordActivity, upsertWorkflow } from "@/lib/dialer-data"
import { activityRefusal } from "@/lib/crm-activity-guard"
import { getLead } from "@/lib/crm-data"
import { contactHoldReason } from "@/lib/lead-contact"
import { rankedCodeCaseIds } from "@/lib/chattanooga-research"
import { pilotReview } from "@/lib/pilot-review"
import { distressTypeLabel } from "@/lib/dialer-types"
import { trusteeNoticeHold } from "@/lib/trustee-notice"
import { humanizeDraft, settleSequenceOnInbound } from "@/lib/sms-outreach"
import {
  CALL_SUMMARY_SCHEMA, OPTOUT_RE, digits10, validTwilioSignature,
  type CallDeps, type CallRow, type ChatMessage, type LeadFacts, type Segment, type UndoDeps, type WorkflowSnap,
} from "@/lib/crm-calls"

const DEFAULT_MODEL = "gpt-5-mini"
const DEFAULT_TRANSCRIBE_MODEL = "whisper-1"
const MAX_AUDIO_BYTES = 25 * 1024 * 1024
const TWILIO_API = "https://api.twilio.com/2010-04-01"

// ─────────────────────────── Twilio plumbing ─────────────────────────

/** The exact URL Twilio requested (and signed), query string included. */
export function webhookUrl(req: NextRequest): string {
  return `https://${req.headers.get("host") || "falco.llc"}${req.nextUrl.pathname}${req.nextUrl.search}`
}

/** Strict: no opt-out switch on the voice routes, and no token means no pass. */
export function verifyTwilio(req: NextRequest, params: Record<string, string>): boolean {
  return validTwilioSignature((process.env.TWILIO_AUTH_TOKEN || "").trim(), req.headers.get("x-twilio-signature"), webhookUrl(req), params)
}

export function siteBase(req: NextRequest): string {
  return `https://${req.headers.get("host") || "falco.llc"}`
}

function twilioAuth(media = false): string {
  const keySid = (process.env.TWILIO_API_KEY_SID || "").trim()
  const keySecret = (process.env.TWILIO_API_KEY_SECRET || "").trim()
  const user = media && keySid && keySecret ? keySid : (process.env.TWILIO_ACCOUNT_SID || "").trim()
  const pass = media && keySid && keySecret ? keySecret : (process.env.TWILIO_AUTH_TOKEN || "").trim()
  return `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`
}
const recordingBase = (recordingSid: string) =>
  `${TWILIO_API}/Accounts/${(process.env.TWILIO_ACCOUNT_SID || "").trim()}/Recordings/${encodeURIComponent(recordingSid)}`

/** Ask Twilio to ring the operator; the bridge TwiML then dials the owner. */
export async function placeBridgeCall(o: { operator: string; from: string; base: string; callId: string }): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  if (!callsEnabled()) return { ok: false, error: CALLS_DISABLED }
  const sid = (process.env.TWILIO_ACCOUNT_SID || "").trim()
  const q = `c=${encodeURIComponent(o.callId)}`
  try {
    const res = await fetch(`${TWILIO_API}/Accounts/${sid}/Calls.json`, {
      method: "POST",
      headers: { Authorization: twilioAuth(), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        To: o.operator, From: o.from, Url: `${o.base}/api/voice/bridge?${q}`,
        StatusCallback: `${o.base}/api/voice/status?${q}`, StatusCallbackEvent: "completed", Timeout: "25",
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    })
    const j = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string }
    if (!res.ok || !j.sid) return { ok: false, error: `Twilio ${res.status}${j.code ? ` (${j.code})` : ""}: ${j.message || "call not placed"}` }
    return { ok: true, sid: j.sid }
  } catch {
    return { ok: false, error: "Twilio did not respond." }
  }
}

export async function fetchRecordingMedia(recordingSid: string, ext: "wav" | "mp3", dual: boolean): Promise<Response> {
  return fetch(`${recordingBase(recordingSid)}.${ext}${dual ? "?RequestedChannels=2" : ""}`, {
    headers: { Authorization: twilioAuth(true) }, signal: AbortSignal.timeout(60_000),
  })
}

async function fetchRecordingWav(recordingSid: string): Promise<Uint8Array> {
  let res = await fetchRecordingMedia(recordingSid, "wav", true)
  // A <Record> voicemail is single channel and refuses RequestedChannels=2.
  if (res.status === 400) res = await fetchRecordingMedia(recordingSid, "wav", false)
  if (!res.ok) throw new Error(`recording fetch ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}

/** True when Twilio no longer holds the recording (deleted now or before). */
export async function deleteRecording(recordingSid: string): Promise<boolean> {
  const res = await fetch(`${recordingBase(recordingSid)}.json`, { method: "DELETE", headers: { Authorization: twilioAuth() }, signal: AbortSignal.timeout(15_000) })
  return res.status === 204 || res.status === 404
}

// ─────────────────────────────── OpenAI ──────────────────────────────

export async function transcribe(wav: Uint8Array, name: string, type = "audio/wav", timeoutMs = 120_000): Promise<Segment[]> {
  if (!await paidDataEnabled()) throw new Error("Paid APIs are disabled")
  if (wav.length > MAX_AUDIO_BYTES) throw new Error("audio too long")
  const apiKey = (process.env.OPENAI_API_KEY || "").trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY not set")
  const model = (process.env.FALCO_AI_TRANSCRIBE_MODEL || DEFAULT_TRANSCRIBE_MODEL).trim()
  const timed = model === "whisper-1"
  const form = new FormData()
  form.append("file", new Blob([wav as BlobPart], { type }), name)
  form.append("model", model)
  form.append("language", "en")
  // whisper-1 returns timed segments, which interleave the two channels into
  // one conversation; the gpt-4o transcribe models return plain json text.
  form.append("response_format", timed ? "verbose_json" : "json")
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`OpenAI transcription ${res.status}`)
  const j = (await res.json()) as { text?: string; segments?: { start: number; text: string }[] }
  return timed && Array.isArray(j.segments) ? j.segments.map((s) => ({ start: Number(s.start) || 0, text: String(s.text ?? "") })) : [{ start: 0, text: j.text ?? "" }]
}

export async function complete(messages: ChatMessage[], format: { name: string; schema: object } = { name: "call_log", schema: CALL_SUMMARY_SCHEMA }, timeoutMs = 60_000): Promise<string> {
  if (!await paidDataEnabled()) throw new Error("Paid APIs are disabled")
  const apiKey = (process.env.OPENAI_API_KEY || "").trim()
  if (!apiKey) throw new Error("OPENAI_API_KEY not set")
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.FALCO_AI_CALL_MODEL || process.env.FALCO_AI_COMPOSE_MODEL || DEFAULT_MODEL,
      messages,
      response_format: { type: "json_schema", json_schema: { name: format.name, strict: true, schema: format.schema } },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`OpenAI ${res.status}`)
  const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
  return j.choices?.[0]?.message?.content || ""
}

// ──────────────────────────── crm_calls store ────────────────────────

const STALE_MS = 15 * 60 * 1000

export async function getCall(id: string): Promise<CallRow | null> {
  if (!supabaseAdmin || !/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await supabaseAdmin.from("crm_calls").select("*").eq("id", id).maybeSingle()
  return (data as CallRow | null) ?? null
}

export async function updateCall(id: string, patch: Record<string, unknown>): Promise<void> {
  if (!supabaseAdmin) return
  const { error } = await supabaseAdmin.from("crm_calls").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id)
  if (error) console.error("crm_calls update failed:", error.code)
}

const OPTIONAL_CALL_COLS = ["inbox_kind", "inbox_id"]

export async function insertCall(row: Record<string, unknown>): Promise<string | null> {
  if (!supabaseAdmin) return null
  let { data, error } = await supabaseAdmin.from("crm_calls").insert(row).select("id").single()
  // Columns from a migration not applied yet: log the call without them.
  if (error && (error.code === "PGRST204" || error.code === "42703") && OPTIONAL_CALL_COLS.some((k) => k in row)) {
    const rest = Object.fromEntries(Object.entries(row).filter(([k]) => !OPTIONAL_CALL_COLS.includes(k)))
    ;({ data, error } = await supabaseAdmin.from("crm_calls").insert(rest).select("id").single())
  }
  if (error) { console.error("crm_calls insert failed:", error.code); return null }
  return (data as { id: string }).id
}

/** Inbound: one row per Twilio CallSid, however often the webhook fires. */
export async function upsertInboundCall(row: Record<string, unknown> & { call_sid: string }): Promise<string | null> {
  if (!supabaseAdmin) return null
  const existing = await supabaseAdmin.from("crm_calls").select("id").eq("call_sid", row.call_sid).maybeSingle()
  if (existing.data) return (existing.data as { id: string }).id
  const id = await insertCall(row)
  if (id) return id
  const again = await supabaseAdmin.from("crm_calls").select("id").eq("call_sid", row.call_sid).maybeSingle()
  return (again.data as { id: string } | null)?.id ?? null
}

async function claim(callId: string, recordingSid: string | null): Promise<CallRow | null> {
  if (!supabaseAdmin) return null
  const stale = new Date(Date.now() - STALE_MS).toISOString()
  const patch: Record<string, unknown> = { ai_status: "processing", updated_at: new Date().toISOString() }
  if (recordingSid) patch.recording_sid = recordingSid
  const { data, error } = await supabaseAdmin.from("crm_calls").update(patch).eq("id", callId).is("activity_id", null)
    .or(`ai_status.eq.pending,and(ai_status.eq.processing,updated_at.lt."${stale}")`).select("*")
  if (error) { console.error("crm_calls claim failed:", error.code); return null }
  return ((data ?? [])[0] as CallRow | undefined) ?? null
}

// ─────────────────────────────── Leads ───────────────────────────────

const titleCase = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).trim()

/** What the operator hears: the owner's name, else the street. */
export function ownerLabel(name: string | null | undefined, address: string | null | undefined): string {
  return titleCase(name) || titleCase((address ?? "").split(",")[0]) || "the owner"
}

async function phoneMetadata(slug: string): Promise<unknown[]> {
  if (!supabaseAdmin) throw new Error("Database unavailable")
  const [live, stage] = await Promise.all([
    supabaseAdmin.from("homeowner_requests").select("phone_metadata").eq("source", "bot").eq("pipeline_lead_key", slug).limit(5),
    supabaseAdmin.from("homeowner_requests_staging").select("phone_metadata").eq("pipeline_lead_key", slug).limit(20),
  ])
  if (live.error || stage.error) throw new Error("Unable to read phone flags")
  return [...(live.data ?? []), ...(stage.data ?? [])].map((r) => (r as { phone_metadata: unknown }).phone_metadata)
}

/** Every stored DNC signal for a lead: metadata flags plus logged outcomes. */
export async function dncInputs(slug: string): Promise<{ metadata: unknown[]; doNotCallLogged: boolean }> {
  if (!supabaseAdmin) throw new Error("Database unavailable")
  const [metadata, logged] = await Promise.all([
    phoneMetadata(slug),
    supabaseAdmin.from("dialer_activities").select("id").eq("listing_slug", slug).eq("outcome", "do_not_call").limit(1),
  ])
  if (logged.error) throw new Error("Unable to read call history")
  return { metadata, doNotCallLogged: (logged.data ?? []).length > 0 }
}

/** dncInputs for several leads in three requests instead of three each. The same
 *  flags and the same logged outcomes, read whole (paged) rather than the first
 *  few rows per lead, so it can only find more, never less. Throws when a read fails. */
export async function dncInputsFor(slugs: string[]): Promise<Map<string, { metadata: unknown[]; doNotCallLogged: boolean }>> {
  if (!supabaseAdmin) throw new Error("Database unavailable")
  const db = supabaseAdmin, keys = [...new Set(slugs.filter(Boolean))]
  const out = new Map(keys.map((k) => [k, { metadata: [] as unknown[], doNotCallLogged: false }]))
  const all = async <T,>(what: string, page: (part: string[], from: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => {
    const rows: T[] = []
    for (let i = 0; i < keys.length; i += 80) for (let from = 0; ; from += 1000) {   // the API returns at most 1,000 rows a request
      const { data, error } = await page(keys.slice(i, i + 80), from)
      if (error || !Array.isArray(data)) throw new Error(what)
      rows.push(...(data as T[]))
      if (data.length < 1000) break
    }
    return rows
  }
  type Flags = { pipeline_lead_key: string; phone_metadata: unknown }
  const [live, stage, logged] = await Promise.all([
    all<Flags>("Unable to read phone flags", (part, from) => db.from("homeowner_requests").select("pipeline_lead_key,phone_metadata").eq("source", "bot").in("pipeline_lead_key", part).order("id").range(from, from + 999)),
    all<Flags>("Unable to read phone flags", (part, from) => db.from("homeowner_requests_staging").select("pipeline_lead_key,phone_metadata").in("pipeline_lead_key", part).order("id").range(from, from + 999)),
    all<{ listing_slug: string }>("Unable to read call history", (part, from) => db.from("dialer_activities").select("listing_slug").in("listing_slug", part).eq("outcome", "do_not_call").order("id").range(from, from + 999)),
  ])
  for (const r of [...live, ...stage]) out.get(r.pipeline_lead_key)?.metadata.push(r.phone_metadata)
  for (const r of logged) { const o = out.get(r.listing_slug); if (o) o.doNotCallLogged = true }
  return out
}

/** True when this number ever texted an opt-out. The STOP handler flags one
 *  lead by its main phone; this covers a second phone, a second lead on the
 *  same number, and a lead that was not promoted yet. */
export async function textedStop(phone: string): Promise<boolean> {
  const d = digits10(phone)
  if (!supabaseAdmin) throw new Error("Database unavailable")
  if (d.length !== 10) return false
  const { data, error } = await supabaseAdmin.from("sms_messages").select("body").eq("direction", "in")
    .in("from_phone", [`+1${d}`, `1${d}`, d]).limit(1000)
  if (error) throw new Error("Unable to read text history")
  return ((data ?? []) as { body: string | null }[]).some((m) => OPTOUT_RE.test(m.body ?? ""))
}

const isDnc = (pm: unknown) => {
  const m = (pm ?? {}) as Record<string, unknown>
  return m.dnc === true || m.dnc === "true" || m.dnc === "dnc" || m.dnc_status === "dnc" || m.dnc_status === true
}

/** Same shape the SMS STOP handler writes, so every send path honors it. */
async function setDoNotCall(slug: string): Promise<void> {
  if (!supabaseAdmin) throw new Error("Database unavailable")
  const flag = { dnc: true, dnc_at: new Date().toISOString(), dnc_reason: "Asked on a call (AI call log)" }
  const live = await supabaseAdmin.from("homeowner_requests").select("id,phone_metadata").eq("source", "bot").eq("pipeline_lead_key", slug).limit(5)
  // Any failure throws: the caller records the request as applied only after this returns.
  if (live.error) throw new Error("Unable to read the lead's do-not-call flag")
  const rows = (live.data ?? []) as { id: string; phone_metadata: Record<string, unknown> | null }[]
  if (rows.length) {
    for (const r of rows) {
      const { error } = await supabaseAdmin.from("homeowner_requests").update({ phone_metadata: { ...(r.phone_metadata ?? {}), ...flag } }).eq("id", r.id)
      if (error) throw new Error("Unable to save the do-not-call flag")
    }
    return
  }
  const stage = await supabaseAdmin.from("homeowner_requests_staging").select("id,phone_metadata").eq("pipeline_lead_key", slug).limit(20)
  if (stage.error) throw new Error("Unable to read the lead's do-not-call flag")
  for (const r of (stage.data ?? []) as { id: string; phone_metadata: Record<string, unknown> | null }[]) {
    const { error } = await supabaseAdmin.from("homeowner_requests_staging").update({ phone_metadata: { ...(r.phone_metadata ?? {}), ...flag } }).eq("id", r.id)
    if (error) throw new Error("Unable to save the do-not-call flag")
  }
}

/** Inbound caller lookup by phone: staging rows first (the lead page is
 *  keyed by them), then promoted bot leads. */
export async function findLeadByPhone(raw: string): Promise<{ slug: string; stagingId: string | null; label: string } | null> {
  const d = digits10(raw)
  if (!supabaseAdmin || d.length !== 10) return null
  const filter = `phone.eq.+1${d},phone.eq.${d},phone.eq.1${d}`
  const stage = await supabaseAdmin.from("homeowner_requests_staging").select("id,pipeline_lead_key,owner_name_records,full_name,property_address,staging_status")
    .or(filter).not("pipeline_lead_key", "is", null).limit(5)
  const rows = (stage.data ?? []) as { id: string; pipeline_lead_key: string; owner_name_records: string | null; full_name: string | null; property_address: string | null; staging_status: string }[]
  const hit = rows.find((r) => r.staging_status !== "rejected") ?? rows[0]
  if (hit) return { slug: hit.pipeline_lead_key, stagingId: hit.id, label: ownerLabel(hit.owner_name_records || hit.full_name, hit.property_address) }
  const live = await supabaseAdmin.from("homeowner_requests").select("pipeline_lead_key,owner_name_records,full_name,property_address")
    .eq("source", "bot").or(filter).limit(1).maybeSingle()
  const l = live.data as { pipeline_lead_key: string; owner_name_records: string | null; full_name: string | null; property_address: string | null } | null
  return l?.pipeline_lead_key ? { slug: l.pipeline_lead_key, stagingId: null, label: ownerLabel(l.owner_name_records || l.full_name, l.property_address) } : null
}

async function leadFacts(call: CallRow): Promise<{ facts: LeadFacts; holdReason: string | null }> {
  const empty: LeadFacts = { owner: null, address: null, situation: null, saleDate: null, firstCallQuestion: null, email: null }
  if (call.staging_id) {
    const data = await getLead(call.staging_id)
    if (data) {
      let ranked: ReadonlySet<string>
      let holdReason: string | null
      try { ranked = await rankedCodeCaseIds(); holdReason = contactHoldReason(data, ranked) } catch { holdReason = "unable to verify research holds." }
      const { lead, opp } = data
      const pilot = pilotReview(lead.raw_payload)
      return {
        holdReason,
        facts: {
          owner: titleCase(lead.owner_name_records || lead.full_name) || null,
          address: lead.property_address,
          situation: opp?.fit_label ?? distressTypeLabel(lead.distress_type).label,
          saleDate: data.noticeHold ? null : lead.trustee_sale_date || opp?.sale_date || null,
          firstCallQuestion: pilot?.route !== "removed" ? pilot?.availability.firstCallQuestion ?? null : null,
          email: lead.email,
        },
      }
    }
  }
  if (!call.listing_slug || !supabaseAdmin) return { facts: empty, holdReason: null }
  const { data } = await supabaseAdmin.from("homeowner_requests").select("owner_name_records,full_name,property_address,distress_type,trustee_sale_date,email,phone_metadata")
    .eq("source", "bot").eq("pipeline_lead_key", call.listing_slug).limit(1).maybeSingle()
  const r = data as { owner_name_records: string | null; full_name: string | null; property_address: string | null; distress_type: string | null; trustee_sale_date: string | null; email: string | null; phone_metadata: unknown } | null
  if (!r) return { facts: empty, holdReason: null }
  const hold = trusteeNoticeHold(r.phone_metadata)
  return {
    holdReason: hold ? `trustee notice ${hold}.` : null,
    facts: { owner: titleCase(r.owner_name_records || r.full_name) || null, address: r.property_address, situation: distressTypeLabel(r.distress_type).label,
      saleDate: hold ? null : r.trustee_sale_date, firstCallQuestion: null, email: r.email },
  }
}

const snap = (w: { status: WorkflowSnap["status"]; nextAction: WorkflowSnap["nextAction"]; nextActionAt?: string | null }): WorkflowSnap =>
  ({ status: w.status, nextAction: w.nextAction, nextActionAt: w.nextActionAt ?? null })

// ───────────────────────────── Dependencies ──────────────────────────

export function callDeps(): CallDeps {
  return {
    store: { claim, update: updateCall },
    audio: { fetch: fetchRecordingWav },
    ai: { transcribe: (wav, name) => transcribe(wav, name), complete: (m) => complete(m) },
    crm: {
      facts: leadFacts,
      guard: async (slug, noteOnly) => (await activityRefusal(slug, noteOnly))?.error ?? null,
      getWorkflow: async (slug) => snap(await readWorkflow(slug)),
      recordActivity: async (a) => {
        const row = await recordActivity(a)
        return row ? { id: row.id } : null
      },
      setDoNotCall,
      leadDnc: async (slug) => (await phoneMetadata(slug)).some(isDnc),
      insertSmsDraft: async ({ slug, toPhone, body, callId }) => {
        if (!supabaseAdmin) return null
        const { data, error } = await supabaseAdmin.from("sms_messages").insert({
          listing_slug: slug, direction: "out", from_phone: (process.env.TWILIO_FROM_NUMBER || "").trim() || "(not configured)", to_phone: toPhone,
          body, status: "pending_approval", bot_rationale: `Follow-up drafted from the AI call log (call ${callId}).`,
          escalation_reason: "call_follow_up", angle: "call_follow_up",
        }).select("id").single()
        if (error) { console.error("call follow-up draft insert failed:", error.code); return null }
        return (data as { id: number }).id
      },
      settleSequence: (slug, kind) => settleSequenceOnInbound(slug, kind),
    },
    humanize: (s) => humanizeDraft(s),
  }
}

/** True when the sms_messages draft was written by the AI call log. */
export async function isCallFollowUpDraft(draftId: number): Promise<boolean> {
  if (!supabaseAdmin) return false
  const { data, error } = await supabaseAdmin.from("crm_calls").select("id").eq("sms_draft_id", draftId).limit(1)
  return !error && (data ?? []).length > 0
}

export function undoDeps(): UndoDeps {
  return {
    get: getCall,
    update: updateCall,
    getWorkflow: async (slug) => snap(await readWorkflow(slug)),
    restoreWorkflow: async (slug, w) => !!(await upsertWorkflow(slug, { status: w.status, nextAction: w.nextAction, nextActionAt: w.nextActionAt, updatedBy: "patrick" })),
    markActivityUndone: async (id) => {
      if (!supabaseAdmin) return
      const { data } = await supabaseAdmin.from("dialer_activities").select("notes").eq("id", id).maybeSingle()
      const notes = String((data as { notes?: string } | null)?.notes ?? "")
      if (!notes.startsWith("[Undone]")) await supabaseAdmin.from("dialer_activities").update({ notes: `[Undone] ${notes}`.slice(0, 4000) }).eq("id", id)
    },
    withdrawSmsDraft: async (id) => {
      if (!supabaseAdmin) return
      await supabaseAdmin.from("sms_messages").update({ status: "failed", escalation_reason: "withdrawn_ai_call_log_undone" }).eq("id", id).eq("status", "pending_approval")
    },
  }
}

/** Calls for a lead page, newest first. */
export async function listCalls(slug: string, limit = 20): Promise<CallRow[]> {
  if (!supabaseAdmin) return []
  const { data, error } = await supabaseAdmin.from("crm_calls").select("*").eq("listing_slug", slug).order("created_at", { ascending: false }).limit(limit)
  if (error) return [] // table not migrated yet: no calls to show
  return (data ?? []) as CallRow[]
}

export const CALLS_PAGE_SIZE = 25

/** Every recent call, newest first, one page at a time (one extra row read
 *  to know whether there is a next page). */
export async function listRecentCalls(o: { page: number; needsReview: boolean }): Promise<{ calls: CallRow[]; more: boolean; error: boolean }> {
  if (!supabaseAdmin) return { calls: [], more: false, error: true }
  const from = Math.max(0, o.page - 1) * CALLS_PAGE_SIZE
  let q = supabaseAdmin.from("crm_calls")
    .select("id,call_sid,listing_slug,staging_id,direction,to_phone,from_phone,owner_label,voicemail,duration_seconds,ai_status,ai_result,ai_error,log_note,call_status,dial_status,sms_draft_id,created_at")
  if (o.needsReview) q = q.eq("ai_status", "needs_review")
  const { data, error } = await q.order("created_at", { ascending: false }).range(from, from + CALLS_PAGE_SIZE)
  if (error) return { calls: [], more: false, error: true }
  const rows = (data ?? []) as unknown as CallRow[]
  const inbox = await inboxRefs(rows.filter((r) => !r.listing_slug).map((r) => r.id))
  for (const r of rows) Object.assign(r, inbox.get(r.id) ?? {})
  return { calls: rows.slice(0, CALLS_PAGE_SIZE), more: rows.length > CALLS_PAGE_SIZE, error: false }
}

/** inbox_kind / inbox_id when that migration is applied; empty otherwise. */
async function inboxRefs(ids: string[]): Promise<Map<string, { inbox_kind: string | null; inbox_id: string | null }>> {
  const out = new Map<string, { inbox_kind: string | null; inbox_id: string | null }>()
  if (!supabaseAdmin || !ids.length) return out
  const { data, error } = await supabaseAdmin.from("crm_calls").select("id,inbox_kind,inbox_id").in("id", ids)
  if (error) return out
  for (const r of (data ?? []) as { id: string; inbox_kind: string | null; inbox_id: string | null }[]) out.set(r.id, { inbox_kind: r.inbox_kind, inbox_id: r.inbox_id })
  return out
}
