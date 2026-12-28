// The CRM session check a page makes for itself, as its first statement.
//
// src/proxy.ts turns a signed-out request away before any page runs, and the
// (app) layout checks again. This is the third line: a page and its layout
// render together, so a page that leans on the layout alone reads the database
// for a signed-out visitor whenever the first two are skipped or changed.
// tests/crm-smoke.test.cjs fails for a page under (app) that does not start
// with it.

import { redirect } from "next/navigation"
import { readAdminSessionFromCookies } from "@/lib/admin-session"

/** Sends a visitor with no valid CRM session to the sign-in page. Call it before anything is read. */
export async function requireCrmSession(): Promise<void> {
  if (!(await readAdminSessionFromCookies())) redirect("/crm/login")
}
