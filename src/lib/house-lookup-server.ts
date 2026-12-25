import "server-only"
// The database side of the public foreclosure sale check. Reads only; the one
// write is a daily count of numbers. See src/lib/house-lookup.ts for the rules
// and src/app/api/foreclosure/check/route.ts for what must be decided before
// it is switched on.
//
// Every lookup makes the same three small reads whether or not the house is
// on file, so the time it takes says little. Nothing here logs, and nothing
// is stored against a lead: that holds for every house, so a house that asked
// not to be contacted needs no separate rule.

import { createHmac } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { getClientIp, guardPublicForm } from "@/lib/public-form-guard"
import { NOTICE_SOURCES, answer, noticesOf, showable, type Answer, type HoldRow, type NoticeRow, type PromotedRow, type Query } from "@/lib/house-lookup"

// Lookups allowed: per client per 10 minutes and per hour, and for everyone
// together per day. The client is a keyed hash; no address is stored.
const PER_TEN_MINUTES = 4
const PER_HOUR = 6
const PER_DAY_ALL = 300
/** Records sharing one house number, statewide. More than this and the
 *  lookup refuses instead of answering from part of the list. */
const MAX_ROWS = 500
/** Records of one house. More is a data problem: answer as not found. */
const MAX_NOTICES = 12
/** Every answer takes at least this long, found or not. */
const FLOOR_MS = 1500
const NO_ID = "00000000-0000-0000-0000-000000000000"

const refuse = (status: number, error: string, headers?: Record<string, string>) => NextResponse.json({ ok: false, error }, { status, headers })

/** Origin check plus the three limits. A response means stop. Fails closed. */
export async function guardHouseLookup(req: NextRequest): Promise<NextResponse | null> {
  const first = await guardPublicForm(req, "house-lookup", { maxPerWindow: PER_TEN_MINUTES })
  if (first) return first
  const secret = process.env.FALCO_SESSION_SECRET?.trim() || process.env.FALCO_APPROVAL_SECRET?.trim()
  const unavailable = () => refuse(503, "Request verification unavailable. Try again shortly.")
  if (!supabaseAdmin || !secret) return unavailable()
  // The client's own limit first, so one blocked client cannot use up the day.
  for (const [name, limit, seconds] of [[`house-lookup-hour:${getClientIp(req) || "unknown"}`, PER_HOUR, 3600], ["house-lookup-day:all", PER_DAY_ALL, 86_400]] as const) {
    try {
      const { data, error } = await supabaseAdmin.rpc("consume_request_limit", { p_key: createHmac("sha256", secret).update(name).digest("hex"), p_limit: limit, p_window_seconds: seconds })
      if (error || typeof data?.allowed !== "boolean" || !Number.isInteger(data?.retry_after) || data.retry_after < 1) return unavailable()
      if (!data.allowed) return refuse(429, "Too many checks. Try again later.", { "Retry-After": String(data.retry_after) })
    } catch { return unavailable() }
  }
  return null
}

/** Today in Central time, as the CRM counts it. */
export const centralToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date())

/** The answer for one address. Throws when any read fails: the caller must
 *  then say "not available", never "not found". */
export async function lookUpHouse(query: Query): Promise<Answer> {
  if (!supabaseAdmin) throw new Error("Database unavailable")
  const db = supabaseAdmin
  // Served by the address-prefix index: every notice record with this house number.
  const near = await db.from("homeowner_requests_staging")
    .select("id,bot_source,distress_type,staging_status,property_address,county,trustee_sale_date,pipeline_lead_key,sale_status:phone_metadata->sale_status,notice_review:phone_metadata->trustee_notice_review")
    .in("bot_source", Object.keys(NOTICE_SOURCES)).ilike("property_address", `${query.number} %`).order("id").range(0, MAX_ROWS)
  if (near.error || !Array.isArray(near.data) || near.data.length > MAX_ROWS) throw new Error("Unable to read notices")
  const notices = noticesOf(query, near.data as unknown as NoticeRow[])
  const few = notices.length <= MAX_NOTICES ? notices : []
  const keys = few.map((n) => n.pipeline_lead_key).filter((k): k is string => Boolean(k))
  // Both reads run even with no house on file, against an id that does not exist.
  const [holds, promoted] = await Promise.all([
    db.from("homeowner_requests_staging").select("id,mackie_notice_hold,herald_elapsed_sale_date").in("id", few.length ? few.map((n) => n.id) : [NO_ID]).limit(MAX_NOTICES),
    db.from("homeowner_requests").select("pipeline_lead_key,trustee_sale_date,sale_status:phone_metadata->sale_status,notice_review:phone_metadata->trustee_notice_review")
      .eq("source", "bot").in("pipeline_lead_key", keys.length ? keys : [NO_ID]).limit(50),
  ])
  if (holds.error || promoted.error || !Array.isArray(holds.data) || !Array.isArray(promoted.data) || promoted.data.length >= 50) throw new Error("Unable to read notice holds")
  return answer(query, few.length ? showable(few, holds.data as unknown as HoldRow[], promoted.data as unknown as PromotedRow[], centralToday()) : null)
}

/** One row a day: how many lookups and how many found a notice. Numbers
 *  only. Before its migration is applied this fails quietly and changes nothing. */
export async function countLookup(found: boolean): Promise<void> {
  try { await supabaseAdmin?.rpc("bump_house_lookup", { p_found: found }) } catch { /* the count is a convenience, never a reason to fail */ }
}

/** Wait out the rest of the floor so a quick answer and a slow one look alike. */
export async function settle(startedAt: number): Promise<void> {
  const left = FLOOR_MS - (Date.now() - startedAt)
  if (left > 0) await new Promise((done) => setTimeout(done, left))
}
