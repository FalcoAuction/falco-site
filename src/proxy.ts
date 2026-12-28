// Gate for the CRM. Every path under /crm except the login page needs the
// CRM session, checked here before any page or layout renders.
//
// The (app) layout also redirects a signed-out visitor, but a layout and its
// page render together: the page's content was already being streamed into
// the response that carried the redirect. A browser followed the redirect and
// never showed it, but the body held the page. Checking here means a
// signed-out request never reaches a CRM page at all. The layout and page
// checks stay as a second line.

import { NextResponse, type NextRequest } from "next/server"
import { verifySessionPayload } from "@/lib/session-signing"

// Same name as ADMIN_SESSION_COOKIE in admin-session.ts (tests/crm-proxy.test.cjs holds them together).
const COOKIE = "falco_admin_session"

function signedIn(req: NextRequest): boolean {
  const value = req.cookies.get(COOKIE)?.value?.trim()
  if (!value) return false
  try {
    const session = verifySessionPayload<{ kind: string; exp: number }>(value)
    return !!session && session.kind === "admin"
  } catch {
    // A missing signing secret or a malformed cookie is "not signed in".
    return false
  }
}

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname
  if (path === "/crm/login" || path.startsWith("/crm/login/")) return NextResponse.next()
  if (signedIn(req)) return NextResponse.next()
  return NextResponse.redirect(new URL("/crm/login", req.url), 307)
}

export const config = { matcher: ["/crm", "/crm/:path*"] }
