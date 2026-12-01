// Lightweight defense for public POST endpoints (homeowner / buyer /
// partner / inquiry forms). Two layers:
//
// 1. Origin allowlist — reject cross-origin POSTs at the edge. Not bulletproof
//    (origin is set by the browser, not the server), but stops casual abuse
//    + most automation that doesn't bother spoofing headers.
//
// 2. Atomic database limit shared across serverless instances. Raw IPs
//    are never stored. Missing database/configuration fails closed.

import { NextRequest, NextResponse } from "next/server"
import { createHmac } from "node:crypto"
import { supabaseAdmin } from "@/lib/supabase-admin"

/** Cookie-authenticated mutations require this exact origin, not a sibling
 *  subdomain or an unrelated deployment that happens to share a hosting provider. */
export function isSameOriginRequest(req: NextRequest): boolean {
  const origin = req.headers.get("origin")
  if (!origin) return false
  try {
    const target = new URL(req.url)
    return (target.protocol === "https:" || target.protocol === "http:") && origin === target.origin
  } catch {
    return false
  }
}

const ALLOWED_ORIGINS = new Set<string>([
  "https://falco.llc",
  "https://www.falco.llc",
  "http://localhost:3000",
  "http://localhost:3001",
])

// Allow Vercel preview deployments (falco-site-XXX.vercel.app)
function isAllowedOrigin(origin: string | null, target: string): boolean {
  if (!origin) return false
  if (ALLOWED_ORIGINS.has(origin)) return true
  // Parallel worktrees each run their dev server on their own port.
  if (process.env.NODE_ENV !== "production" && /^http:\/\/localhost:\d+$/.test(origin)) return true
  try {
    const u = new URL(origin)
    if (u.origin === new URL(target).origin && u.host === process.env.VERCEL_URL && u.protocol === "https:") return true
  } catch {
    return false
  }
  return false
}

/** Extract the client IP from common proxy headers. */
export function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null
  )
}

const MAX_PER_WINDOW = 5         // 5 submissions per IP per endpoint per 10 min

/** Run before form submission processing. Returns a 4xx NextResponse if
 *  the request should be rejected, else null to continue. */
export async function guardPublicForm(
  req: NextRequest,
  endpointName: string,
  options?: { maxPerWindow?: number }
): Promise<NextResponse | null> {
  // Browsers send Origin on POST; missing Origin is suspicious for a form.
  const origin = req.headers.get("origin")
  if (!isAllowedOrigin(origin, req.url)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden — invalid origin." },
      { status: 403 }
    )
  }
  const ip = getClientIp(req) || "unknown"
  const secret = process.env.FALCO_SESSION_SECRET?.trim() || process.env.FALCO_APPROVAL_SECRET?.trim()
  const unavailable = () => NextResponse.json({ ok: false, error: "Request verification unavailable. Try again shortly." }, { status: 503 })
  if (!supabaseAdmin || !secret) return unavailable()
  let limit: { allowed: boolean; retry_after: number }
  try {
    const key = createHmac("sha256", secret).update(`${endpointName}:${ip}`).digest("hex")
    const { data, error } = await supabaseAdmin.rpc("consume_request_limit", {
      p_key: key, p_limit: options?.maxPerWindow ?? MAX_PER_WINDOW, p_window_seconds: 600,
    })
    if (error || typeof data?.allowed !== "boolean" || !Number.isInteger(data?.retry_after) || data.retry_after < 1) return unavailable()
    limit = data
  } catch { return unavailable() }
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Too many submissions. Try again in ${Math.ceil(limit.retry_after / 60)} minute(s).`,
      },
      { status: 429, headers: { "Retry-After": String(limit.retry_after) } }
    )
  }
  return null
}
