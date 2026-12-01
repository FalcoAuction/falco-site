import { NextRequest, NextResponse } from "next/server"
import { isValidAdminPassword, setAdminSession } from "@/lib/admin-session"
import { guardPublicForm, isSameOriginRequest } from "@/lib/public-form-guard"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ ok: false, error: "Forbidden — invalid origin." }, { status: 403 })
  // Same-site only, and at most 10 attempts per IP per 10 minutes.
  const guard = await guardPublicForm(req, "crm-login", { maxPerWindow: 10 })
  if (guard) return guard
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 })
  }
  if (!body || typeof body !== "object" || !("password" in body) || typeof body.password !== "string") {
    return NextResponse.json({ ok: false, error: "Password required." }, { status: 400 })
  }
  const password = body.password.trim()
  if (!password) {
    return NextResponse.json({ ok: false, error: "Password required." }, { status: 400 })
  }
  // If no admin password is configured server-side, say so explicitly
  // instead of claiming "wrong password" for every submission. Much easier
  // to diagnose than a silent 401 loop.
  const configured = process.env.FALCO_ADMIN_PASSWORD?.trim()
  if (!configured) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Admin password not configured on the server. Set FALCO_ADMIN_PASSWORD in Vercel env vars, then redeploy.",
      },
      { status: 500 }
    )
  }
  if (!isValidAdminPassword(password)) {
    // Constant-ish delay so password timing isn't a side-channel
    await new Promise((r) => setTimeout(r, 250))
    return NextResponse.json({ ok: false, error: "Wrong password." }, { status: 401 })
  }
  const res = NextResponse.json({ ok: true })
  setAdminSession(res)
  return res
}
