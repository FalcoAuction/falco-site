import { createHash, randomUUID } from "node:crypto"
import { supabaseAdmin } from "@/lib/supabase-admin"

/** A separate opt-in from carrier registration, campaign and licensing gates. */
export function outreachEnabled(): boolean {
  return process.env.FALCO_OUTREACH_ENABLED === "1"
}

export const OUTREACH_DISABLED = "Outreach is disabled. Nothing was sent."

/** Calls alone: on with outreach, or by their own switch while texts and email stay off. */
export function callsEnabled(): boolean {
  return outreachEnabled() || process.env.FALCO_CALLS_ENABLED === "1"
}

export const CALLS_DISABLED = "Calling is disabled. Nothing was dialed."

type Refused = { ok: false; reason: string }
type Claim = { ok: true } | Refused
type Reservation = { ok: true; id: string; reserved_subject: string | null; reserved_body_text: string } | Refused

/** One shared UTC-day cap across replies, notifications, manual and campaign SMS. */
export function smsDailyCap(): number {
  const configured = (process.env.FALCO_SMS_DAILY_CAP ?? "").trim()
  const value = configured ? Number(configured) : NaN
  return Number.isFinite(value) ? Math.min(500, Math.max(1, Math.floor(value))) : 75
}

/** Reserve immediately before each provider attempt, including each multipart
 * message and operator notification. Never release a failed/uncertain attempt. */
export async function reserveSmsAttempt(): Promise<{ ok: true; id: string } | Refused> {
  if (!outreachEnabled()) return { ok: false, reason: "outreach_disabled" }
  if (!supabaseAdmin) return { ok: false, reason: "unavailable" }
  try {
    const { data, error } = await supabaseAdmin.rpc("reserve_outbound_attempt", {
      p_channel: "sms", p_key: randomUUID(), p_limit: smsDailyCap(),
    })
    if (error || !data || typeof data.ok !== "boolean") return { ok: false, reason: "unavailable" }
    if (data.ok !== true) return { ok: false, reason: typeof data.reason === "string" ? data.reason : "unavailable" }
    if (typeof data.id !== "string" || !data.id) return { ok: false, reason: "unavailable" }
    return { ok: true, id: data.id }
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}

/** Only a SID and digest enter the claim table, never the message or phone. */
export async function claimSmsWebhook(sid: string, fields: Record<string, string>): Promise<Claim> {
  if (!outreachEnabled()) return { ok: false, reason: "outreach_disabled" }
  if (!sid) return { ok: false, reason: "missing_sid" }
  if (!supabaseAdmin) return { ok: false, reason: "unavailable" }
  const digest = createHash("sha256").update(JSON.stringify(Object.keys(fields).sort().map((key) => [key, fields[key]]))).digest("hex")
  try {
    const { data, error } = await supabaseAdmin.rpc("claim_sms_webhook", { p_sid: sid, p_digest: digest })
    if (error || !data || typeof data.ok !== "boolean") return { ok: false, reason: "unavailable" }
    return data.ok === true ? { ok: true } : { ok: false, reason: typeof data.reason === "string" ? data.reason : "unavailable" }
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}

/** The RPC locks budget and recipient checks and leaves an irrevocable claim.
 * A timeout or malformed result is never permission to call the provider. */
export async function reserveOutreachSend(args: {
  campaignId: string; contactId: string; email: string; draftId?: string
}): Promise<Reservation> {
  if (!outreachEnabled()) return { ok: false, reason: "outreach_disabled" }
  if (!supabaseAdmin) return { ok: false, reason: "unavailable" }
  try {
    const { data, error } = await supabaseAdmin.rpc("reserve_outreach_send", {
      p_campaign_id: args.campaignId, p_contact_id: args.contactId,
      p_to_email: args.email.trim().toLowerCase(), p_draft_id: args.draftId ?? null,
    })
    if (error || !data || typeof data.ok !== "boolean") return { ok: false, reason: "unavailable" }
    if (data.ok !== true) return { ok: false, reason: typeof data.reason === "string" ? data.reason : "unavailable" }
    if (typeof data.id !== "string" || !data.id || typeof data.reserved_body_text !== "string"
        || !(data.reserved_subject === null || typeof data.reserved_subject === "string")) return { ok: false, reason: "unavailable" }
    return { ok: true, id: data.id, reserved_subject: data.reserved_subject, reserved_body_text: data.reserved_body_text }
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}
