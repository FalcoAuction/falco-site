// Gate for the CRM. Every path under /crm except the login page needs the
// CRM session, checked here before any page or layout renders.
//
// The (app) layout also redirects a signed-out visitor, but a layout and its
// page render together: the page's content was already being streamed into
// the response that carried the redirect. A browser followed the redirect and
// never showed it, but the body held the page. Checking here means a
// signed-out request never reaches a CRM page at all. The layout and page
// checks stay as a second line.
//
// It also keeps the access log (crm-access.ts): one small row for a request
// to a CRM page or an /api/crm route, written after the decision and never
// waited for. /api/crm is matched only to be recorded: those routes check
// the session themselves and answer 401, so they always pass through here
// untouched.

import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server"
import { verifySessionPayload } from "@/lib/session-signing"
import { accessEntry, isApiPath, isLoginPath, type AccessOutcome } from "@/lib/crm-access"
import { recordCrmAccess } from "@/lib/crm-access-log"

// Same name as ADMIN_SESSION_COOKIE in admin-session.ts (tests/crm-proxy.test.cjs holds them together).
const COOKIE = "falco_admin_session"

function sessionOf(req: NextRequest): { outcome: AccessOutcome; nonce: string | null } {
  const value = req.cookies.get(COOKIE)?.value?.trim()
  if (!value) return { outcome: "signed_out", nonce: null }
  try {
    const session = verifySessionPayload<{ kind: string; exp: number; nonce?: unknown }>(value)
    if (session && session.kind === "admin") return { outcome: "allowed", nonce: typeof session.nonce === "string" ? session.nonce : null }
  } catch {
    // A missing signing secret or a malformed cookie is "not signed in".
  }
  return { outcome: "bad_cookie", nonce: null }
}

// Never awaited and never allowed to throw: the log must not change what a request gets.
function note(req: NextRequest, event: NextFetchEvent | undefined, path: string, session: { outcome: AccessOutcome; nonce: string | null }) {
  try {
    const entry = accessEntry({ path, method: req.method, headers: req.headers, outcome: session.outcome, nonce: session.nonce, secret: process.env.FALCO_SESSION_SECRET })
    recordCrmAccess(entry, event ? (work) => event.waitUntil(work) : undefined)
  } catch {
    // Not recorded.
  }
}

export function proxy(req: NextRequest, event?: NextFetchEvent) {
  const path = req.nextUrl.pathname
  if (isLoginPath(path)) return NextResponse.next()
  const session = sessionOf(req)
  note(req, event, path, session)
  if (isApiPath(path)) return NextResponse.next()
  if (session.outcome === "allowed") return NextResponse.next()
  return NextResponse.redirect(new URL("/crm/login", req.url), 307)
}

export const config = { matcher: ["/crm", "/crm/:path*", "/api/crm/:path*"] }
