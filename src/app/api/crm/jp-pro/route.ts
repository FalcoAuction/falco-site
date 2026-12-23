// /api/crm/jp-pro: Patrick's own notes on the JP Pro leads. Admin only, sends nothing.
//   POST { id, action: "result", result, note? }   what happened on a touch
//   POST { id, action: "stage", stage }
//   POST { id, action: "follow_up", next_on }      a date, or null to clear it
//   POST { id, action: "checked", checked }        the do-not-call check
//   POST { id, action: "note", note }

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { RESULTS, STAGES, afterResult, isOpen, isResult, isStage, todayCentral, type Stage } from "@/lib/jp-pro"

export const dynamic = "force-dynamic"
const OPERATOR = "patrick"
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return bad("Not authenticated.", 401)
  if (!supabaseAdmin) return bad("Database not configured.", 500)
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return bad("Invalid JSON.") }
  if (!b || typeof b !== "object" || typeof b.id !== "string") return bad("Which lead?")
  const note = typeof b.note === "string" ? b.note.trim() : ""
  if (note.length > 2000) return bad("Keep the note under 2,000 characters.")

  const cur = await supabaseAdmin.from("contractor_leads").select("id,stage").eq("id", b.id).maybeSingle()
  if (cur.error) return bad(cur.error.message, 500)
  if (!cur.data) return bad("Lead not found.", 404)

  const today = todayCentral(), now = new Date().toISOString()
  let what: string, change: Record<string, unknown> = {}
  if (b.action === "result" && isResult(b.result)) {
    what = RESULTS[b.result].label
    change = { ...afterResult(cur.data.stage as Stage, b.result, today), last_touch_at: now }
  } else if (b.action === "stage" && isStage(b.stage)) {
    what = `Moved to ${STAGES[b.stage].label}`
    change = isOpen(b.stage) ? { stage: b.stage } : { stage: b.stage, next_on: null }
  } else if (b.action === "follow_up" && (b.next_on === null || (typeof b.next_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.next_on) && !Number.isNaN(Date.parse(b.next_on))))) {
    what = b.next_on ? `Follow up set for ${b.next_on}` : "Follow up cleared"
    change = { next_on: b.next_on }
  } else if (b.action === "checked" && typeof b.checked === "boolean") {
    what = b.checked ? "Checked the do-not-call lists: clear" : "Do-not-call check removed"
    change = { dnc_checked_on: b.checked ? today : null }
  } else if (b.action === "note" && note) {
    what = "Note"
  } else return bad("Nothing to save.")

  // The change first: if it fails, the history must not claim it happened.
  if (Object.keys(change).length) {
    const up = await supabaseAdmin.from("contractor_leads").update({ ...change, updated_at: now }).eq("id", b.id)
    if (up.error) return bad(up.error.message, 500)
  }
  const log = await supabaseAdmin.from("contractor_lead_log").insert({ lead_id: b.id, what, note, created_by: OPERATOR })
  if (log.error) return bad(what === "Note" ? "The note was not saved. Try again." : "Saved, but the history line was not added.", 500)
  return NextResponse.json({ ok: true })
}
