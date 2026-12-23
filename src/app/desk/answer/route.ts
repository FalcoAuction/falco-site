// POST /desk/answer { routing_id, answer: "accept" | "pass", reason, note }
// The firm's one answer on a lead routed to it. The firm comes from the desk
// session, never from the request.

import { NextRequest, NextResponse } from "next/server"
import { guardPublicForm, isSameOriginRequest } from "@/lib/public-form-guard"
import { parseDeskAnswer } from "@/lib/partner-desk"
import { DESK_COOKIE, accessFromCookie, saveDeskAnswer } from "@/lib/partner-desk-server"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  const reply = (status: number, body: object) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } })
  if (!isSameOriginRequest(req)) return reply(403, { error: "Forbidden." })
  const guard = await guardPublicForm(req, "partner-desk-answer", { maxPerWindow: 40 })
  if (guard) return guard
  const session = await accessFromCookie(req.cookies.get(DESK_COOKIE)?.value)
  if (session.state === "unavailable") return reply(503, { error: "The desk is not available right now. Try again shortly." })
  if (session.state === "none") return reply(401, { error: "Your desk session has ended. Open your link again." })
  let body: unknown
  try { body = await req.json() } catch { return reply(400, { error: "Invalid request." }) }
  const parsed = parseDeskAnswer(body)
  if (!parsed.ok) return reply(400, { error: parsed.error })
  const r = await saveDeskAnswer(session.access, parsed.value)
  return r.status === 200 ? reply(200, { ok: true }) : reply(r.status, { error: r.error })
}
