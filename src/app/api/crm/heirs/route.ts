// PATCH /api/crm/heirs: save the relatives Patrick accepted from obituary text
// he pasted, into raw_payload.operator_heirs on the staging row (next to
// operator_contents, which works the same way). Names and relationships only:
// no phone, no email, no lookup, and no change to any contact hold. The pasted
// text itself is not stored. Admin only.

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { recordActivity } from "@/lib/dialer-data"
import { HEIRS_KEY, cleanHeirs, isEstateLead, type SavedHeirs } from "@/lib/estate-signers"

export async function PATCH(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured." }, { status: 500 })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON." }, { status: 400 })
  const id = String(body.id ?? "")
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid id." }, { status: 400 })
  const clean = cleanHeirs(body.people)
  if ("error" in clean) return NextResponse.json({ error: clean.error }, { status: 400 })
  const source = String(body.source ?? "").replace(/\s+/g, " ").trim().slice(0, 200)

  const cur = await supabaseAdmin.from("homeowner_requests_staging").select("distress_type,pipeline_lead_key").eq("id", id).maybeSingle()
  if (cur.error) return NextResponse.json({ error: cur.error.message }, { status: 500 })
  if (!cur.data) return NextResponse.json({ error: "Lead not found." }, { status: 404 })
  if (!isEstateLead(cur.data)) return NextResponse.json({ error: "Relatives are saved on estate leads only." }, { status: 409 })

  const saved: SavedHeirs = { people: clean.people, source, updated_at: new Date().toISOString(), updated_by: "patrick" }
  // Merges this one key inside the database, so a bot writing the same row is not overwritten.
  const up = await supabaseAdmin.rpc("apply_staging_enrichment", { p_rows: [{ id, raw_patch: { [HEIRS_KEY]: saved } }] })
  if (up.error) return NextResponse.json({ error: up.error.message }, { status: 500 })
  if (up.data !== 1) return NextResponse.json({ error: "Nothing was saved. Reload and try again." }, { status: 409 })

  const slug = cur.data.pipeline_lead_key as string | null
  if (slug) {
    const lines = clean.people.map((p) => `${p.name}: ${p.relation}${p.deceased ? ", deceased" : ""}${p.minor ? ", under 18" : ""}`)
    await recordActivity({
      listingSlug: slug, channel: "note", outcome: "note_only",
      notes: `Relatives from an obituary (research only, not proof of who inherits)\n${lines.join("\n") || "List cleared."}${source ? `\nFrom: ${source}` : ""}`.slice(0, 4000),
      // nextAction / nextActionAt left out on purpose: passing null clears a scheduled follow-up.
      createdBy: "patrick",
    })
  }
  return NextResponse.json({ ok: true, saved: clean.people.length })
}
