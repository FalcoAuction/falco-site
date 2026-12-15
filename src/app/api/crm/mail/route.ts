// POST /api/crm/mail: log that a printed letter went in the mail. One
// activity on the lead through recordActivity, the same log the lead page
// reads. The lead is looked up again through mailQueue first, so a letter
// that is held, opted out or already logged cannot be marked mailed.
// Admin only.

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { activityRefusal } from "@/lib/crm-activity-guard"
import { recordActivity } from "@/lib/dialer-data"
import { isTemplateKey, mailedNote } from "@/lib/mail-letters"
import { mailQueue } from "@/lib/mail-letters-server"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) }
  const template = body.template
  const id = String(body.id ?? "")
  if (!isTemplateKey(template) || !id) return NextResponse.json({ error: "id and template required." }, { status: 400 })

  let row
  try {
    const { rows } = await mailQueue({ template, page: Number(body.page) || 0, county: String(body.county ?? "").slice(0, 60) || undefined, q: String(body.q ?? "").slice(0, 120) || undefined })
    row = rows.find((r) => r.id === id)
  } catch {
    return NextResponse.json({ error: "Unable to read leads." }, { status: 503 })
  }
  if (!row || !row.slug) return NextResponse.json({ error: "Lead is not in the letter queue." }, { status: 404 })
  if (!row.result.ok) return NextResponse.json({ error: row.result.reason }, { status: 409 })
  const refusal = await activityRefusal(row.slug, false)
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status })

  const entry = { listingSlug: row.slug, outcome: "note_only" as const, notes: mailedNote(template, row.result.letter), createdBy: "patrick" }
  // dialer_activities.channel takes "mail" once migration
  // 20261215000200_mail_activity_channel.sql is applied. Until then the
  // insert is refused by the check constraint and the letter is logged as a
  // note with the same text, which the queue reads the same way.
  const created = (await recordActivity({ ...entry, channel: "mail" })) ?? (await recordActivity({ ...entry, channel: "note" }))
  if (!created) return NextResponse.json({ error: "Could not save the activity." }, { status: 500 })
  return NextResponse.json({ ok: true })
}
