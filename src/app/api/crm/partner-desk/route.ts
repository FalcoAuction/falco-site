// /api/crm/partner-desk: Patrick turns a firm's desk on or off and issues or
// revokes its private links. Admin only. Sends nothing: the link is returned
// once for Patrick to copy, and only its hash is stored.
//   POST { action: "enable" | "disable", firm_slug }
//   POST { action: "issue", firm_slug, label, days }
//   POST { action: "revoke", firm_slug, link_id }

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { AUCTION_FIRMS } from "@/lib/auction-firms"
import { parseDeskAdmin } from "@/lib/partner-desk"
import { newDeskLink, tableMissing } from "@/lib/partner-desk-server"

export const dynamic = "force-dynamic"
const OPERATOR = "patrick"

const failed = (e: { code?: string; message: string }) => tableMissing(e)
  ? NextResponse.json({ error: "The partner desk is not available yet. Its database migration has not been applied." }, { status: 503 })
  : NextResponse.json({ error: e.message }, { status: 500 })

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured." }, { status: 500 })
  let body: unknown
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const parsed = parseDeskAdmin(body, AUCTION_FIRMS.map((f) => f.slug))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const v = parsed.value, now = new Date()

  if (v.action === "enable" || v.action === "disable") {
    const sw = await supabaseAdmin.from("partner_desk_firms").upsert({ firm_slug: v.firmSlug, enabled: v.action === "enable", updated_at: now.toISOString(), updated_by: OPERATOR })
    if (sw.error) return failed(sw.error)
    if (v.action === "disable") {
      // Off means off: turning the firm on again must not bring old links back.
      const r = await supabaseAdmin.from("partner_desk_links").update({ revoked_at: now.toISOString() }).eq("firm_slug", v.firmSlug).is("revoked_at", null)
      if (r.error) return NextResponse.json({ error: "The desk is off, but its old links could not be revoked. Turn it off again before turning it back on." }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  }

  if (v.action === "revoke") {
    const r = await supabaseAdmin.from("partner_desk_links").update({ revoked_at: now.toISOString() }).eq("id", v.linkId).eq("firm_slug", v.firmSlug).is("revoked_at", null).select("id")
    if (r.error) return failed(r.error)
    return r.data?.length ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "That link is already revoked or does not exist." }, { status: 404 })
  }

  const sw = await supabaseAdmin.from("partner_desk_firms").select("enabled").eq("firm_slug", v.firmSlug).maybeSingle()
  if (sw.error) return failed(sw.error)
  if (sw.data?.enabled !== true) return NextResponse.json({ error: "Turn the desk on for this firm first." }, { status: 409 })
  const expires = new Date(now.getTime() + v.days * 86_400_000)
  const link = newDeskLink(expires)
  const ins = await supabaseAdmin.from("partner_desk_links").insert({ id: link.id, firm_slug: v.firmSlug, label: v.label, token_hash: link.tokenHash, expires_at: expires.toISOString(), created_by: OPERATOR })
  if (ins.error) return failed(ins.error)
  // The secret sits after "#", which browsers never send, so it stays out of
  // server logs, Referer headers and anything a mail scanner requests.
  return NextResponse.json({ ok: true, url: `${req.nextUrl.origin}/desk/open#${link.token}` }, { headers: { "Cache-Control": "no-store" } })
}
