// Approving, editing and discarding pending_approval SMS drafts (campaign
// dry runs, brain escalations, low-confidence holds, AI call follow-ups).
//
// One path for every reviewer: /api/sms/approve-draft (dialer or operator
// session) and /api/crm/drafts/[id] (CRM admin session) both call
// approveDraft / rejectDraft. The database, Twilio and the clock are passed
// in as ApprovalDeps (server wiring in sms-draft-approval-server.ts), so the
// tests run this file with stubs.
//
// Order of the rails, unchanged from the original approve-draft route:
// draft still pending, A2P gate, quiet hours, lead check (do not call,
// trustee notice hold), then the send through sendTwilioSms from the
// business number, split for human rhythm. A carrier opt-out (21610) fails
// the send and leaves the draft pending. After a send: the row is marked
// manually_sent with the final body, the activity is logged, and the drip
// advances only for campaign drafts (never for a call follow-up).
//
// No double sends: right before Twilio, the draft is claimed with one
// conditional update (id + status pending_approval → manually_sent with
// twilio_status "sending", sent_at null). Only the reviewer whose update
// returned exactly one row sends; any other gets 409. Both values are ones
// every sms_messages reader already handles (the digest counts "sending"
// as in flight). A send that fails before anything went out returns the
// draft to pending_approval; once a part has gone out it is never released,
// so a retry cannot repeat it. A crash mid-send leaves the claim in place:
// the safe side, it is never sent twice.

import { draftAdvancesDrip } from "@/lib/crm-calls"
import { humanNextSendAt, jitterMs, splitForHumanRhythm, type TwilioSendResult } from "@/lib/sms-outreach"

export type DraftRow = {
  id: number
  listing_slug: string | null
  to_phone: string
  body: string
  angle?: string | null
  escalation_reason?: string | null
  [k: string]: unknown
}

export type SequenceRow = { id: string | number; status: string; step: number; max_steps: number; angles_used: string[] | null }

export type Refusal = { status: number; error: string }

export type ApprovalDeps = {
  /** The draft, only while it is still pending_approval. */
  getPendingDraft(id: number): Promise<DraftRow | null>
  a2pRegistered(): boolean
  quietHours(): boolean
  /** Why this lead may not be texted at this number, or null. */
  leadBlock(slug: string, toPhone: string): Promise<Refusal | null>
  /** Draft without a lead key: a refusal, or null to send anyway. */
  noLeadRefusal(): Refusal | null
  /** Atomic claim: pending_approval → manually_sent + twilio_status
   *  "sending", conditioned on id and status. True only when exactly one
   *  row changed. */
  claim(id: number, body: string): Promise<boolean>
  /** Undo a claim when nothing was sent (only while still "sending"). */
  release(id: number, originalBody: string): Promise<void>
  send(toPhone: string, body: string): Promise<TwilioSendResult>
  pause(ms: number): Promise<void>
  markSent(id: number, patch: Record<string, unknown>): Promise<void>
  markRejected(id: number, reason: string): Promise<void>
  logActivity(a: { listing_slug: string; channel: "text"; outcome: "note_only"; notes: string; created_by: string; occurred_at: string }): Promise<void>
  isCallFollowUp(id: number): Promise<boolean>
  getSequence(slug: string): Promise<SequenceRow | null>
  updateSequence(id: SequenceRow["id"], patch: Record<string, unknown>): Promise<void>
  now(): Date
}

export type ApprovalResult =
  | { ok: true; action: "sent"; sid: string; parts: number; advancedDrip: boolean }
  | { ok: true; action: "rejected" }
  | { ok: false; status: number; error: string; opted_out?: boolean }

const NOT_FOUND: ApprovalResult = { ok: false, status: 404, error: "Draft not found or already handled." }

export const MAX_DRAFT_CHARS = 1000

export async function rejectDraft(deps: ApprovalDeps, o: { id: number; actor: string }): Promise<ApprovalResult> {
  const draft = await deps.getPendingDraft(o.id)
  if (!draft) return NOT_FOUND
  await deps.markRejected(o.id, `rejected_by_${o.actor || "reviewer"}`)
  return { ok: true, action: "rejected" }
}

export async function approveDraft(deps: ApprovalDeps, o: { id: number; body?: string | null; actor: string }): Promise<ApprovalResult> {
  const draft = await deps.getPendingDraft(o.id)
  if (!draft) return NOT_FOUND

  if (!deps.a2pRegistered()) {
    return {
      ok: false, status: 451,
      error: "A2P 10DLC not registered, carriers will drop the message. Draft left pending; approve again once TWILIO_A2P_REGISTERED=1.",
    }
  }
  if (deps.quietHours()) {
    return { ok: false, status: 403, error: "Quiet hours (9pm-8am CT). Draft left pending, approve during the day." }
  }

  // Do-not-call and hold re-check at the moment of send
  if (draft.listing_slug) {
    const block = await deps.leadBlock(draft.listing_slug, draft.to_phone)
    if (block) return { ok: false, ...block }
  } else {
    const refusal = deps.noLeadRefusal()
    if (refusal) return { ok: false, ...refusal }
  }

  const finalBody = (o.body || "").trim() || draft.body
  const parts = splitForHumanRhythm(finalBody)

  if (!(await deps.claim(o.id, finalBody))) {
    return { ok: false, status: 409, error: "This draft is already being sent or was handled. Nothing was sent again." }
  }

  let firstSid = ""
  let sentParts = 0
  let failure: ApprovalResult | null = null
  for (let i = 0; i < parts.length; i++) {
    const send = await deps.send(draft.to_phone, parts[i])
    if (!send.ok) {
      failure = { ok: false, status: 502, error: `Twilio: ${send.code ?? ""} ${send.error}`, opted_out: send.optedOut }
      break
    }
    if (i === 0) firstSid = send.sid
    sentParts++
    if (i < parts.length - 1) await deps.pause(jitterMs(5, 12))
  }
  if (failure && sentParts === 0) {
    await deps.release(o.id, draft.body)
    return failure
  }

  const sentAt = deps.now().toISOString()
  const sentBody = failure ? parts.slice(0, sentParts).join(" ") : finalBody
  await deps.markSent(o.id, {
    status: "manually_sent",
    body: sentBody,
    twilio_sid: firstSid,
    twilio_status: "queued",
    sent_at: sentAt,
    escalation_reason: failure ? "partial_send" : null,
  })
  if (failure) {
    // Part of the text went out: logged as sent so it is never repeated.
    if (draft.listing_slug) {
      await deps.logActivity({
        listing_slug: draft.listing_slug, channel: "text", outcome: "note_only",
        notes: `[OUT] [approved draft, partly sent] ${sentBody}`.slice(0, 900), created_by: o.actor || "reviewer", occurred_at: sentAt,
      })
    }
    return { ...failure, error: `Only part of the text was sent. ${failure.error}` } as ApprovalResult
  }

  let advancedDrip = false
  if (draft.listing_slug) {
    await deps.logActivity({
      listing_slug: draft.listing_slug,
      channel: "text",
      outcome: "note_only",
      notes: `[OUT] [approved draft] ${finalBody}`.slice(0, 900),
      created_by: o.actor || "reviewer",
      occurred_at: sentAt,
    })

    // An approved campaign draft counts as the scheduled touch it was
    // drafted for. A call follow-up (drafted by the AI call log) is not a
    // campaign touch and never advances the drip.
    const advances = draftAdvancesDrip(draft, await deps.isCallFollowUp(o.id))
    const seq = advances ? await deps.getSequence(draft.listing_slug) : null
    if (seq && ["active", "paused"].includes(seq.status)) {
      const newStep = seq.step + 1
      const done = newStep >= seq.max_steps
      await deps.updateSequence(seq.id, {
        step: newStep,
        status: done ? "exhausted" : "active",
        last_sent_at: sentAt,
        next_send_at: done ? null : humanNextSendAt(2.5 + Math.random() * 1.5).toISOString(),
        angles_used: [...(seq.angles_used || []), (draft.angle as string) || "unknown"],
        updated_at: sentAt,
      })
      advancedDrip = true
    }
  }

  return { ok: true, action: "sent", sid: firstSid, parts: parts.length, advancedDrip }
}

// ─────────────────────────── Review lists ────────────────────────────

export type DraftKind = "call_follow_up" | "campaign" | "reply"

/** What kind of draft this is, for the review list. */
export function draftKind(d: { angle?: unknown; escalation_reason?: unknown }, linkedToCall: boolean): DraftKind {
  if (!draftAdvancesDrip(d, linkedToCall)) return "call_follow_up"
  return String(d.escalation_reason ?? "").startsWith("campaign_") ? "campaign" : "reply"
}
