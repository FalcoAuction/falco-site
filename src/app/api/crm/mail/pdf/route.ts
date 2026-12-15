// GET /api/crm/mail/pdf?t=first&page=0[&county=][&q=][&id=][&dl=1]
// The print-ready letters for one page of /crm/mail: every lead the page
// shows as ready, or just `id`. Built from the same mailQueue read as the
// page, so a held or opted-out lead never reaches the printer. Admin only.

import { NextRequest, NextResponse } from "next/server"
import { getAdminSession } from "@/lib/admin-session"
import { isTemplateKey, type Letter } from "@/lib/mail-letters"
import { mailQueue } from "@/lib/mail-letters-server"
import { buildLettersPdf } from "@/lib/mail-pdf"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  if (!getAdminSession(req)) return NextResponse.json({ error: "Not authenticated." }, { status: 401 })
  const sp = req.nextUrl.searchParams
  const template = sp.get("t")
  if (!isTemplateKey(template)) return NextResponse.json({ error: "Unknown letter." }, { status: 400 })
  const id = sp.get("id")
  let letters: Letter[]
  try {
    const { rows } = await mailQueue({ template, page: Number(sp.get("page")) || 0, county: sp.get("county")?.slice(0, 60) || undefined, q: sp.get("q")?.slice(0, 120) || undefined })
    const picked = id ? rows.filter((r) => r.id === id) : rows
    if (id && picked[0] && !picked[0].result.ok) return NextResponse.json({ error: picked[0].result.reason }, { status: 409 })
    letters = picked.flatMap((r) => (r.result.ok ? [r.result.letter] : []))
  } catch {
    return NextResponse.json({ error: "Unable to read leads." }, { status: 503 })
  }
  if (!letters.length) return NextResponse.json({ error: "No letter is ready on this page." }, { status: 404 })
  let pdf: Buffer
  try { pdf = await buildLettersPdf(letters) } catch { return NextResponse.json({ error: "Could not build the PDF." }, { status: 500 }) }
  const name = `letters-${template}-${new Date().toISOString().slice(0, 10)}${id ? "" : `-${letters.length}`}.pdf`
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${sp.get("dl") === "1" ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  })
}
