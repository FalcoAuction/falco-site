import "server-only"
// Server wiring for draft approval (sms-draft-approval.ts): Supabase reads
// and writes, the Twilio send (sendTwilioSms, business number as sender)
// and the lead checks.
//
// Two reviewers, one path. "legacy" is /api/sms/approve-draft exactly as it
// was, plus the opt-outs of the whole address, a registry flag on the number and the owner-contact hold. "crm" is the CRM review (lead page call card, /crm/drafts) and is
// stricter, never looser: Central quiet hours plus its existing earlier
// winter cutoff, and the lead check reads every do-not-call signal the click
// to call reads (live and staging flags, registry flags on the number, a
// logged do_not_call), the drip's opted_out state, trustee notice holds and
// the lead page's owner-contact hold.
//
// Never logs message bodies or phone numbers.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { trusteeNoticeHold } from "@/lib/trustee-notice"
import { sendTwilioSms } from "@/lib/sms-outreach"
import { outreachEnabled, OUTREACH_DISABLED } from "@/lib/message-guards"
import { getLead } from "@/lib/crm-data"
import { contactHoldReason } from "@/lib/lead-contact"
import { rankedCodeCaseIds } from "@/lib/chattanooga-research"
import { digits10, dncReason, quietHours } from "@/lib/crm-calls"
import { houseRefusal } from "@/lib/house-opt-outs"
import { dncInputs, textedStop, isCallFollowUpDraft } from "@/lib/crm-calls-server"
import type { ApprovalDeps, DraftRow, Refusal, SequenceRow } from "@/lib/sms-draft-approval"

/** The legacy approval route uses the same DST-aware Central window. */
export function legacyQuietHourCT(now = new Date()): boolean {
  return quietHours(now)
}

/** The original approve-draft lead check, plus every opt-out at the address. */
export async function legacyLeadBlock(slug: string, toPhone: string): Promise<Refusal | null> {
  if (!supabaseAdmin) return { status: 503, error: "db not configured" }
  const { data: lead, error } = await supabaseAdmin
    .from("homeowner_requests")
    .select("phone_metadata")
    .eq("source", "bot")
    .eq("pipeline_lead_key", slug)
    .maybeSingle()
  if (error || !lead) return { status: 409, error: "Could not verify lead before sending." }
  const hold = trusteeNoticeHold(lead.phone_metadata)
  if (hold) return { status: 409, error: `Trustee notice on hold (${hold}).` }
  const pm = (lead?.phone_metadata ?? {}) as Record<string, unknown>
  if (pm["dnc"] === true || pm["dnc"] === "true") return { status: 403, error: "Lead is DNC-flagged. Not sending." }
  // Never looser than the contact gate: a registry flag on this number, and the lead page's owner-contact hold.
  const more = await numberOrHoldBlock(slug, toPhone)
  if (more) return more
  return houseBlock(slug, toPhone)
}

// About one number, not the lead: the lead's own flags are each path's own check.
const NUMBER_ONLY = ["This number is on the Do Not Call registry.", "This number is flagged do not call."]
type StagedRow = { id: string; phone: string | null; alternate_phones: unknown; staging_status: string | null }

/** The staged records of a lead key, as the number and hold checks read them. */
async function stagedRows(slug: string): Promise<StagedRow[] | null> {
  const stage = await supabaseAdmin!.from("homeowner_requests_staging").select("id,phone,alternate_phones,staging_status").eq("pipeline_lead_key", slug).limit(20)
  return stage.error ? null : (stage.data ?? []) as StagedRow[]
}
/** Why this number may not be texted, from every flag a click to call reads. `primary` is the lead's main number when it is the one texted. */
const numberDnc = (rows: StagedRow[], toPhone: string, inputs: Awaited<ReturnType<typeof dncInputs>>) => dncReason({ dialed: toPhone,
  primary: rows.map((r) => r.phone).find((p) => p && digits10(p) === digits10(toPhone)) ?? null, metadata: inputs.metadata,
  alternatePhones: rows.flatMap((r) => (Array.isArray(r.alternate_phones) ? r.alternate_phones : [])), doNotCallLogged: inputs.doNotCallLogged })

/** The lead page's owner-contact hold on the staged record, when there is one. */
async function contactHoldBlock(rows: StagedRow[]): Promise<Refusal | null> {
  const staging = rows.find((r) => r.staging_status !== "rejected") ?? rows[0]
  if (!staging) return null
  const data = await getLead(staging.id)
  if (!data) return null
  let hold: string | null
  try { hold = contactHoldReason(data, await rankedCodeCaseIds()) } catch { return { status: 503, error: "Unable to verify research holds." } }
  if (hold) return { status: 409, error: `Owner contact is on hold: ${hold}` }
  return null
}

async function numberOrHoldBlock(slug: string, toPhone: string): Promise<Refusal | null> {
  let inputs: Awaited<ReturnType<typeof dncInputs>>
  try { inputs = await dncInputs(slug) } catch { return { status: 503, error: "Could not verify do-not-call flags." } }
  const rows = await stagedRows(slug)
  if (!rows) return { status: 503, error: "Could not verify do-not-call flags." }
  const dnc = numberDnc(rows, toPhone, inputs)
  if (dnc && NUMBER_ONLY.includes(dnc)) return { status: 403, error: `Do not contact. ${dnc}` }
  return contactHoldBlock(rows)
}

/** An opt-out under any record of the address. Unreadable means refused. */
async function houseBlock(slug: string, toPhone: string): Promise<Refusal | null> {
  try {
    const refusal = await houseRefusal(slug, toPhone)
    return refusal ? { status: 403, error: refusal } : null
  } catch { return { status: 503, error: "Could not verify do-not-call flags." } }
}

/** Every signal that says this owner must not be texted at this number. */
export async function crmLeadBlock(slug: string, toPhone: string): Promise<Refusal | null> {
  if (!supabaseAdmin) return { status: 503, error: "Database unavailable." }
  let inputs: Awaited<ReturnType<typeof dncInputs>>
  try { inputs = await dncInputs(slug) } catch { return { status: 503, error: "Could not verify do-not-call flags." } }
  if (!inputs.metadata.length) return { status: 409, error: "Could not verify lead before sending." }
  for (const pm of inputs.metadata) {
    const hold = trusteeNoticeHold(pm)
    if (hold) return { status: 409, error: `Trustee notice on hold (${hold}).` }
  }
  const [rows, seq] = await Promise.all([
    stagedRows(slug),
    supabaseAdmin.from("sms_outreach_state").select("status").eq("listing_slug", slug).limit(5),
  ])
  if (!rows || seq.error) return { status: 503, error: "Could not verify do-not-call flags." }
  // The registry flag on the lead's main number counts when that is the number texted, as it does on a call.
  const dnc = numberDnc(rows, toPhone, inputs)
  if (dnc) return { status: 403, error: `Do not contact. ${dnc}` }
  try { if (await textedStop(toPhone)) return { status: 403, error: "This number texted us to stop." } } catch { return { status: 503, error: "Could not verify do-not-call flags." } }
  if (((seq.data ?? []) as { status: string }[]).some((s) => s.status === "opted_out")) return { status: 403, error: "This owner opted out of texts." }
  const house = await houseBlock(slug, toPhone)
  if (house) return house
  return contactHoldBlock(rows)
}

export function approvalDeps(o: { host: string; mode: "legacy" | "crm" }): ApprovalDeps {
  const db = supabaseAdmin
  if (!db) throw new Error("Database unavailable")
  return {
    getPendingDraft: async (id) => {
      const { data } = await db.from("sms_messages").select("*").eq("id", id).eq("status", "pending_approval").maybeSingle()
      return (data as DraftRow | null) ?? null
    },
    a2pRegistered: () => (process.env.TWILIO_A2P_REGISTERED || "").trim() === "1",
    quietHours: () => {
      const now = new Date()
      // Preserve CRM's existing 02:00 UTC cutoff (20:00 CST / 21:00 CDT).
      // The shared clock covers the rest of the night and the 08:00 opening.
      return quietHours(now) || (o.mode === "crm" && now.getUTCHours() === 2)
    },
    leadBlock: async (slug, toPhone) => !outreachEnabled()
      ? { status: 409, error: OUTREACH_DISABLED }
      : (o.mode === "crm" ? crmLeadBlock(slug, toPhone) : legacyLeadBlock(slug, toPhone)),
    noLeadRefusal: () => !outreachEnabled() ? { status: 409, error: OUTREACH_DISABLED }
      : (o.mode === "crm" ? { status: 409, error: "This draft is not tied to a lead, so do-not-call cannot be verified. Not sending." } : null),
    claim: async (id, body) => {
      if (!outreachEnabled()) return false
      const { data, error } = await db.from("sms_messages")
        .update({ status: "manually_sent", twilio_status: "sending", sent_at: null, body })
        .eq("id", id).eq("status", "pending_approval").select("id")
      return !error && (data ?? []).length === 1
    },
    release: async (id, originalBody) => {
      await db.from("sms_messages").update({ status: "pending_approval", twilio_status: null, body: originalBody })
        .eq("id", id).eq("status", "manually_sent").eq("twilio_status", "sending")
    },
    // The shared provider hook reserves one SMS slot per part. Do not
    // reserve again here, or approvals would consume twice their budget.
    send: (toPhone, body) => sendTwilioSms(toPhone, body, o.host),
    pause: (ms) => new Promise((r) => setTimeout(r, ms)),
    markSent: async (id, patch) => { await db.from("sms_messages").update(patch).eq("id", id) },
    markRejected: async (id, reason) => { await db.from("sms_messages").update({ status: "failed", escalation_reason: reason }).eq("id", id) },
    logActivity: async (a) => { await db.from("dialer_activities").insert(a) },
    isCallFollowUp: (id) => isCallFollowUpDraft(id),
    getSequence: async (slug) => {
      const { data } = await db.from("sms_outreach_state").select("*").eq("listing_slug", slug).maybeSingle()
      return (data as SequenceRow | null) ?? null
    },
    updateSequence: async (id, patch) => { await db.from("sms_outreach_state").update(patch).eq("id", id) },
    now: () => new Date(),
  }
}

// ─────────────────────────── Review lists ────────────────────────────

export type PendingDraft = {
  id: number
  listing_slug: string | null
  to_phone: string
  body: string
  angle: string | null
  escalation_reason: string | null
  bot_rationale: string | null
  created_at: string
}

const DRAFT_COLS = "id,listing_slug,to_phone,body,angle,escalation_reason,bot_rationale,created_at"

/** Drafts awaiting approval, newest first (uses sms_messages_status_idx). */
export async function listPendingDrafts(limit = 100): Promise<PendingDraft[]> {
  if (!supabaseAdmin) return []
  const { data, error } = await supabaseAdmin.from("sms_messages").select(DRAFT_COLS).eq("status", "pending_approval")
    .order("created_at", { ascending: false }).limit(limit)
  if (error) return []
  return (data ?? []) as PendingDraft[]
}

/** How many drafts are waiting on Patrick (head count, no rows read). */
export async function countPendingDrafts(): Promise<number> {
  if (!supabaseAdmin) return 0
  const { count, error } = await supabaseAdmin.from("sms_messages").select("id", { count: "exact", head: true }).eq("status", "pending_approval")
  return error ? 0 : count ?? 0
}

/** The drafts behind a set of call cards, by id, whatever their status. */
export async function draftsByIds(ids: number[]): Promise<Map<number, PendingDraft & { status: string }>> {
  const out = new Map<number, PendingDraft & { status: string }>()
  if (!supabaseAdmin || !ids.length) return out
  const { data, error } = await supabaseAdmin.from("sms_messages").select(`${DRAFT_COLS},status`).in("id", ids)
  if (error) return out
  for (const r of (data ?? []) as (PendingDraft & { status: string })[]) out.set(r.id, r)
  return out
}

/** Which of these drafts the AI call log wrote (crm_calls.sms_draft_id). */
export async function callFollowUpDraftIds(ids: number[]): Promise<Map<number, { callId: string }>> {
  const out = new Map<number, { callId: string }>()
  if (!supabaseAdmin || !ids.length) return out
  const { data, error } = await supabaseAdmin.from("crm_calls").select("id,sms_draft_id").in("sms_draft_id", ids)
  if (error) return out
  for (const r of (data ?? []) as { id: string; sms_draft_id: number }[]) out.set(Number(r.sms_draft_id), { callId: r.id })
  return out
}

const titleCase = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).trim()

/** Owner name and street per lead key, for the review list: staging rows
 *  first (the lead page is keyed by them), then promoted bot leads. */
export async function draftLeadLabels(slugs: string[]): Promise<Map<string, { owner: string | null; street: string | null; stagingId: string | null }>> {
  const out = new Map<string, { owner: string | null; street: string | null; stagingId: string | null }>()
  const keys = [...new Set(slugs.filter(Boolean))].slice(0, 200)
  if (!supabaseAdmin || !keys.length) return out
  type Row = { id?: string; pipeline_lead_key: string; owner_name_records: string | null; full_name: string | null; property_address: string | null; staging_status?: string | null }
  const label = (r: Row, stagingId: string | null) => ({
    owner: titleCase(r.owner_name_records || r.full_name) || null,
    street: titleCase((r.property_address ?? "").split(",")[0]) || null,
    stagingId,
  })
  const stage = await supabaseAdmin.from("homeowner_requests_staging").select("id,pipeline_lead_key,owner_name_records,full_name,property_address,staging_status").in("pipeline_lead_key", keys)
  for (const r of (stage.error ? [] : stage.data ?? []) as Row[]) {
    const prev = out.get(r.pipeline_lead_key)
    if (!prev || (r.staging_status !== "rejected" && !prev.stagingId)) out.set(r.pipeline_lead_key, label(r, r.id ?? null))
  }
  const missing = keys.filter((k) => !out.has(k))
  if (missing.length) {
    const live = await supabaseAdmin.from("homeowner_requests").select("pipeline_lead_key,owner_name_records,full_name,property_address").eq("source", "bot").in("pipeline_lead_key", missing)
    for (const r of (live.error ? [] : live.data ?? []) as Row[]) if (!out.has(r.pipeline_lead_key)) out.set(r.pipeline_lead_key, label(r, null))
  }
  return out
}
