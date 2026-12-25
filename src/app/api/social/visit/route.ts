// POST /api/social/visit  { v: "<video code>" }
//
// Sent once per visit by src/app/v2/video-visit.tsx when someone opens the
// page from a video's comment reply. Adds 1 to that post's count for today
// (one row per post per day). Nothing about the visitor is stored: the body is
// only the code, and the code names a post.
//
// Behind the same guard as the public forms (our own origin only, and a
// per-address limit kept as a keyed hash, never the raw address). A malformed
// or unknown code gets the same quiet answer as a good one and writes nothing.

import { NextRequest, NextResponse } from "next/server"
import { guardPublicForm } from "@/lib/public-form-guard"
import { countVideoVisit } from "@/lib/video-leads-server"
import { parseVideoCode } from "@/lib/video-leads"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  const guard = await guardPublicForm(req, "video-visit")
  if (guard) return guard
  const body = (await req.json().catch(() => null)) as { v?: unknown } | null
  const code = parseVideoCode(body && typeof body === "object" ? body.v : null)
  if (code) await countVideoVisit(code)
  return NextResponse.json({ ok: true })
}
