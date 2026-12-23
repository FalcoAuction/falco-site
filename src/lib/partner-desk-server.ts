import "server-only"
// Links, sessions, reads and the one write behind the partner desk.
//
// Access: Patrick issues a private link for one firm. The link is signed like
// every other FALCO session (session-signing.ts) and carries a random part;
// the database keeps only its SHA-256. Opening it sets a short signed cookie.
// Every later request reads the link row and the firm's switch again, so a
// revoked link or a firm turned off stops working on the next request.
// The firm always comes from the link row, never from the browser.

import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { getSessionSigningSecret, signSessionPayload, verifySessionPayload } from "@/lib/session-signing"
import { findFirm } from "@/lib/auction-firms"
import { getLead, otherRecords } from "@/lib/crm-data"
import { contactHoldReason, leadPhones, type LeadData } from "@/lib/lead-contact"
import { dncInputs, textedStop } from "@/lib/crm-calls-server"
import { trusteeNoticeHold } from "@/lib/trustee-notice"
import { isBankruptcy } from "@/lib/door-routes"
import { pilotReview } from "@/lib/pilot-review"
import { scrubContact } from "@/lib/partner-brief"
import { briefHold, briefWithheld, loadPartnerBrief } from "@/lib/partner-brief-server"
import { distressTypeLabel } from "@/lib/dialer-types"
import { DESK_BY, type Routing } from "@/lib/partner-routing"
import { WINDOW_COLS, missingColumn, toRouting, type RoutingRow } from "@/lib/partner-routing-server"
import { deskBrief, type DeskAnswer, type DeskBrief } from "@/lib/partner-desk"

export const DESK_COOKIE = "falco_partner_desk"
export const DESK_COOKIE_PATH = "/desk"
export const DESK_SESSION_HOURS = 12
/** Waiting or answered leads on one page. Each one reads its lead record and holds, so it stays small. */
export const DESK_PAGE_SIZE = 8

type LinkRow = { id: string; firm_slug: string; label: string; token_hash: string; expires_at: string; revoked_at: string | null }
type LinkToken = { kind: "partner_desk_link"; id: string; nonce: string; exp: number }
type DeskSession = { kind: "partner_desk"; id: string; exp: number }
export type DeskAccess = { linkId: string; firmSlug: string; firmName: string; label: string; expiresAt: string }
export type AccessResult = { state: "ok"; access: DeskAccess } | { state: "none" } | { state: "unavailable" }

const hash = (token: string) => createHash("sha256").update(token).digest("hex")

/** The link's id, its secret token and the only thing the database stores of it. */
export function newDeskLink(expiresAt: Date): { id: string; token: string; tokenHash: string } {
  const id = randomUUID()
  const token = signSessionPayload({ kind: "partner_desk_link", id, nonce: randomBytes(32).toString("base64url"), exp: Math.floor(expiresAt.getTime() / 1000) })
  return { id, token, tokenHash: hash(token) }
}

async function readAccess(linkId: string, tokenHash?: string): Promise<AccessResult> {
  if (!supabaseAdmin) return { state: "unavailable" }
  const link = await supabaseAdmin.from("partner_desk_links").select("id,firm_slug,label,token_hash,expires_at,revoked_at").eq("id", linkId).maybeSingle()
  if (link.error) return { state: "unavailable" }
  const row = link.data as LinkRow | null
  if (!row || row.revoked_at || !(Date.parse(row.expires_at) > Date.now())) return { state: "none" }
  if (tokenHash !== undefined) {
    const a = Buffer.from(row.token_hash), b = Buffer.from(tokenHash)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { state: "none" }
  }
  const firm = findFirm(row.firm_slug)
  const sw = await supabaseAdmin.from("partner_desk_firms").select("enabled").eq("firm_slug", row.firm_slug).maybeSingle()
  if (sw.error) return { state: "unavailable" }
  if (!firm || (sw.data as { enabled: boolean } | null)?.enabled !== true) return { state: "none" }
  return { state: "ok", access: { linkId: row.id, firmSlug: firm.slug, firmName: firm.name, label: row.label, expiresAt: row.expires_at } }
}

/** Checks a private link. It can be used again until it expires or is revoked. */
export async function accessFromLink(token: unknown): Promise<AccessResult> {
  if (typeof token !== "string" || token.length > 1000) return { state: "none" }
  let p: LinkToken | null
  try { p = verifySessionPayload<LinkToken>(token) } catch { return { state: "unavailable" } }
  if (!p || p.kind !== "partner_desk_link" || typeof p.id !== "string") return { state: "none" }
  const r = await readAccess(p.id, hash(token.trim()))
  // For Patrick's list only; a failed stamp does not lock the firm out.
  if (r.state === "ok") await supabaseAdmin!.from("partner_desk_links").update({ last_opened_at: new Date().toISOString() }).eq("id", p.id)
  return r
}

/** The cookie value and its life in seconds, never longer than the link itself. */
export function deskSession(access: DeskAccess): { value: string; maxAge: number } {
  const maxAge = Math.max(1, Math.min(DESK_SESSION_HOURS * 3600, Math.floor((Date.parse(access.expiresAt) - Date.now()) / 1000)))
  return { value: signSessionPayload({ kind: "partner_desk", id: access.linkId, exp: Math.floor(Date.now() / 1000) + maxAge }), maxAge }
}

export async function accessFromCookie(value: string | null | undefined): Promise<AccessResult> {
  if (!value) return { state: "none" }
  let p: DeskSession | null
  try { p = verifySessionPayload<DeskSession>(value) } catch { return { state: "unavailable" } }
  return !p || p.kind !== "partner_desk" || typeof p.id !== "string" ? { state: "none" } : readAccess(p.id)
}

/** Shared request limit for page views, keyed by link. Unreadable means refused, as in public-form-guard. */
export async function deskViewAllowed(linkId: string): Promise<boolean> {
  if (!supabaseAdmin) return false
  try {
    const key = createHmac("sha256", getSessionSigningSecret()).update(`partner-desk-view:${linkId}`).digest("hex")
    const { data, error } = await supabaseAdmin.rpc("consume_request_limit", { p_key: key, p_limit: 120, p_window_seconds: 600 })
    return !error && data?.allowed === true
  } catch { return false }
}

/** One page of a firm's own routings. Null when they cannot be read. */
export async function deskRoutings(firmSlug: string, view: "waiting" | "answered", page: number): Promise<{ rows: Routing[]; more: boolean } | null> {
  if (!supabaseAdmin) return null
  const q = supabaseAdmin.from("lead_partner_routings").select(WINDOW_COLS).eq("firm_slug", firmSlug)
  const from = page * DESK_PAGE_SIZE
  const r = await (view === "waiting" ? q.is("outcome", null).order("respond_by", { ascending: true, nullsFirst: false }) : q.not("outcome", "is", null).order("outcome_at", { ascending: false }))
    .order("id").range(from, from + DESK_PAGE_SIZE)
  if (r.error) return null
  const rows = ((r.data ?? []) as unknown as RoutingRow[]).map(toRouting)
  return { rows: rows.slice(0, DESK_PAGE_SIZE), more: rows.length > DESK_PAGE_SIZE }
}

/** One routing, only if it belongs to this firm. A guessed id reads the same as a missing one. */
export async function deskRouting(firmSlug: string, id: string): Promise<{ row: Routing | null; failed: boolean }> {
  if (!supabaseAdmin) return { row: null, failed: true }
  const r = await supabaseAdmin.from("lead_partner_routings").select(WINDOW_COLS).eq("id", id).eq("firm_slug", firmSlug).maybeSingle()
  return r.error ? { row: null, failed: true } : { row: r.data ? toRouting(r.data as unknown as RoutingRow) : null, failed: false }
}

const flagged = (v: unknown) => v === true || /^(true|dnc)$/i.test(String(v ?? ""))

/** Any reason this lead must not move right now: the lead page's holds, a
 *  rejected or removed review, a closed file, and do not call or STOP on any
 *  record of the property. Throws when one of them cannot be read. */
export async function deskHeld(data: LeadData): Promise<boolean> {
  const { lead } = data
  // A ranked city case is the only kind with an opportunity row, so the row itself says it is ranked.
  if (briefWithheld(data) || briefHold(data) || contactHoldReason(data, new Set(data.opp ? [lead.id] : []))) return true
  const route = pilotReview(lead.raw_payload)?.route
  const check = (lead.raw_payload?.pretrace_check ?? {}) as { queue?: unknown }
  if (lead.staging_status === "rejected" || route === "research_hold" || route === "removed" || check.queue === "remove") return true
  // A bankruptcy holds by itself, dismissed ones included, as on a door route.
  if (isBankruptcy({ ...lead, fit_label: data.opp?.fit_label, raw: lead.raw_payload })) return true
  const slugs = [...new Set([lead.pipeline_lead_key, ...(await otherRecords(lead.id)).map((o) => o.slug)].filter((s): s is string => !!s))]
  if (slugs.length) {
    const [work, texts] = await Promise.all([
      supabaseAdmin!.from("dialer_lead_workflow").select("listing_slug").in("listing_slug", slugs).eq("status", "closed_lost").limit(1),
      supabaseAdmin!.from("sms_outreach_state").select("listing_slug").in("listing_slug", slugs).eq("status", "opted_out").limit(1),
    ])
    if (work.error || texts.error) throw new Error("Unable to read contact holds")
    if (work.data?.length || texts.data?.length) return true
  }
  for (const slug of slugs) {
    const { metadata, doNotCallLogged } = await dncInputs(slug)
    if (doNotCallLogged || metadata.some((pm) => {
      const m = (pm ?? {}) as Record<string, unknown>
      return flagged(m.dnc) || flagged(m.dnc_status) || isBankruptcy({ stack: m.distress_stack }) || (slug === lead.pipeline_lead_key && !!trusteeNoticeHold(m))
    })) return true
  }
  for (const phone of leadPhones(data)) if (await textedStop(phone)) return true
  return false
}

export type DeskLead = { state: "ok"; brief: DeskBrief } | { state: "held" } | { state: "unavailable" }

/** The desk's view of a routed lead. A hold says nothing about itself, and a
 *  failed read is never shown as a clear lead. */
export async function deskLead(routing: Routing): Promise<DeskLead> {
  try {
    const data = await getLead(routing.stagingId)
    if (!data) return { state: "unavailable" }
    if (await deskHeld(data)) return { state: "held" }
    const { brief } = await loadPartnerBrief(data, null)
    const { lead } = data
    const raw = lead.raw_payload ?? {}
    const text = (o: unknown, k: string) => { const v = (o as Record<string, unknown> | null | undefined)?.[k]; return typeof v === "string" ? v.trim() : "" }
    const names = [lead.owner_name_records, lead.full_name, pilotReview(raw)?.decider.name, text(raw.metro_parcel, "owner"), text(raw.comptroller_parcel, "owner"), text(raw.land, "owner_of_record")]
    const use = (text(raw.metro_parcel, "land_use") || text(raw.property_lane, "subtype").replace(/_/g, " ")).toLowerCase()
    const distress = lead.distress_type ? distressTypeLabel(lead.distress_type).label : ""
    return { state: "ok", brief: deskBrief(brief, { landUse: use.slice(0, 1).toUpperCase() + use.slice(1), distress, ownerWords: (s) => scrubContact(s, names) }) }
  } catch (e) {
    console.error("partner desk: lead not readable", routing.id, e instanceof Error ? e.message : "")
    return { state: "unavailable" }
  }
}

export type AnswerResult = { status: 200 } | { status: 404 | 409 | 503; error: string }

/** Records the firm's answer once. The update itself requires the firm's own
 *  slug and an empty outcome, so a second answer or another firm's id writes nothing. */
export async function saveDeskAnswer(access: DeskAccess, a: DeskAnswer): Promise<AnswerResult> {
  const unavailable = { status: 503 as const, error: "Could not save right now. Try again shortly." }
  const { row, failed } = await deskRouting(access.firmSlug, a.routingId)
  if (failed || !supabaseAdmin) return unavailable
  if (!row) return { status: 404, error: "Lead not found." }
  const done = { status: 409 as const, error: "This lead already has an answer. Call Patrick to change it." }
  if (row.outcome) return done
  const lead = await deskLead(row)
  if (lead.state === "held") return { status: 409, error: "This lead is on hold. No answer is needed right now." }
  if (lead.state !== "ok") return unavailable
  // The hold checks take a moment; access revoked meanwhile must still win.
  const still = await readAccess(access.linkId)
  if (still.state !== "ok") return still.state === "none" ? { status: 404, error: "This link is no longer active." } : unavailable
  const now = new Date().toISOString()
  const up = await supabaseAdmin.from("lead_partner_routings").update({
    outcome: a.outcome, pass_reason: a.reason, outcome_note: a.note, outcome_by: DESK_BY + access.label, outcome_at: now, updated_at: now,
  }).eq("id", row.id).eq("firm_slug", access.firmSlug).is("outcome", null).select("id")
  if (up.error) return unavailable
  return up.data?.length ? { status: 200 } : done
}

export type DeskLinkInfo = { id: string; label: string; createdAt: string; expiresAt: string; lastOpenedAt: string | null; revokedAt: string | null; active: boolean }

/** The firm page panel: switch, links and recent routings. ready is false before migration 20261224000500. */
export async function deskAdmin(firmSlug: string): Promise<{ ready: boolean; enabled: boolean; links: DeskLinkInfo[]; rows: Routing[] }> {
  const none = { ready: false, enabled: false, links: [], rows: [] }
  if (!supabaseAdmin) return none
  const [sw, links, rows] = await Promise.all([
    supabaseAdmin.from("partner_desk_firms").select("enabled").eq("firm_slug", firmSlug).maybeSingle(),
    supabaseAdmin.from("partner_desk_links").select("id,label,created_at,expires_at,last_opened_at,revoked_at").eq("firm_slug", firmSlug).order("created_at", { ascending: false }).limit(20),
    supabaseAdmin.from("lead_partner_routings").select(WINDOW_COLS).eq("firm_slug", firmSlug).order("routed_at", { ascending: false }).limit(500),
  ])
  if (sw.error || links.error || rows.error) return none
  type L = { id: string; label: string; created_at: string; expires_at: string; last_opened_at: string | null; revoked_at: string | null }
  return {
    ready: true, enabled: (sw.data as { enabled: boolean } | null)?.enabled === true, rows: ((rows.data ?? []) as unknown as RoutingRow[]).map(toRouting),
    links: ((links.data ?? []) as L[]).map((l) => ({ id: l.id, label: l.label, createdAt: l.created_at, expiresAt: l.expires_at, lastOpenedAt: l.last_opened_at, revokedAt: l.revoked_at,
      active: !l.revoked_at && Date.parse(l.expires_at) > Date.now() })),
  }
}

export const tableMissing = (e: { code?: string } | null | undefined): boolean => missingColumn(e) || e?.code === "42P01" || e?.code === "PGRST205"
