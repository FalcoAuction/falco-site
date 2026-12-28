// CRM access log: the pure parts. What one request becomes as a row, which
// requests are worth a write, and the words on the Data health card. The
// write itself is in crm-access-log.ts and the table and its hard limits in
// supabase/migrations/20261230000100_crm_access_log.sql.

import { createHmac } from "node:crypto"

export type AccessOutcome = "allowed" | "signed_out" | "bad_cookie"
export type AccessKind = "page" | "data" | "prefetch" | "api"
export type AccessEntry = { path: string; method: string; outcome: AccessOutcome; kind: AccessKind; session: string | null; client: string; ua: string }

export const PATH_MAX = 120
export const UA_MAX = 60
// The same numbers the database enforces across every server. Here they only save a pointless call.
export const REPEAT_MS = 60_000
export const REFUSED_PER_MINUTE = 30

/** The path as stored: never the query string, ids kept, control characters dropped, cut to a short length. */
export function cleanPath(pathname: string): string {
  const path = (pathname.split(/[?#]/)[0] ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, PATH_MAX)
  return path || "/"
}

/** The sign-in page and the sign-in call are open to everyone and are not recorded. */
export const isLoginPath = (path: string) => path === "/crm/login" || path.startsWith("/crm/login/") || path === "/api/crm/login"
export const isApiPath = (path: string) => path === "/api/crm" || path.startsWith("/api/crm/")

type HeaderBag = { get(name: string): string | null }

/** A page a person opened, the data the router fetches for one, a link prefetch, or an API call. */
export function requestKind(path: string, headers: HeaderBag): AccessKind {
  if (isApiPath(path)) return "api"
  if (headers.get("next-router-prefetch") || /prefetch/i.test(headers.get("purpose") ?? "") || /prefetch/i.test(headers.get("sec-purpose") ?? "")) return "prefetch"
  return headers.get("rsc") ? "data" : "page"
}

/** Twelve hex characters of a keyed hash. The key is the session signing secret, so
 *  the same input gives the same mark on every server and the mark cannot be turned
 *  back into the input without that secret. The label keeps the two uses apart. */
export function mark(secret: string, label: "session" | "client", value: string): string {
  return createHmac("sha256", secret).update(`crm-access-log:v1:${label}:${value}`).digest("hex").slice(0, 12)
}

export const clientAddress = (headers: HeaderBag) => headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || ""

/** One request as a row, or null when there is no secret to key the hashes with. */
export function accessEntry(input: { path: string; method: string; headers: HeaderBag; outcome: AccessOutcome; nonce: string | null; secret: string | null | undefined }): AccessEntry | null {
  const secret = input.secret?.trim()
  if (!secret) return null
  const path = cleanPath(input.path)
  const address = clientAddress(input.headers)
  const session = input.outcome === "allowed" ? mark(secret, "session", input.nonce || "no-nonce") : null
  return {
    path, method: (input.method || "GET").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8) || "GET", outcome: input.outcome, kind: requestKind(path, input.headers), session,
    client: address ? mark(secret, "client", address) : "none",
    ua: (input.headers.get("user-agent") ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, UA_MAX),
  }
}

/** Remembers, on one server, what was just written. A signed-in session gets one
 *  row per path and method per minute, and one row per minute for all its link
 *  prefetches. Every refused request passes until the minute is full. */
export function accessLimiter(max = 2000) {
  const seen = new Map<string, number>()
  let minute = 0, refused = 0
  return (e: AccessEntry, now: number): boolean => {
    if (e.outcome !== "allowed") {
      const m = Math.floor(now / 60_000)
      if (m !== minute) { minute = m; refused = 0 }
      return ++refused <= REFUSED_PER_MINUTE
    }
    const key = e.kind === "prefetch" ? `${e.session}|prefetch` : `${e.session}|${e.method}|${e.path}`
    const last = seen.get(key)
    if (last !== undefined && now - last < REPEAT_MS) return false
    if (seen.size >= max) seen.clear()
    seen.set(key, now)
    return true
  }
}

export type AccessSummary = {
  since: string | null; refused_24h: number; refused_7d: number; clients_24h: number; clients_7d: number; last_refused_at: string | null
  top_paths: { path: string; n: number }[]; sign_ins: string[]; signed_in_clients_7d: number; refused_day_cap: number
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0
const isTime = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v))

/** The answer of crm_access_summary(), or null when it is not the shape the card can trust. */
export function readAccessSummary(data: unknown): AccessSummary | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null
  const d = data as Record<string, unknown>
  if (![d.refused_24h, d.refused_7d, d.clients_24h, d.clients_7d, d.signed_in_clients_7d, d.refused_day_cap].every(isCount)) return null
  if (!Array.isArray(d.top_paths) || !Array.isArray(d.sign_ins) || !d.sign_ins.every(isTime)) return null
  if (!d.top_paths.every((p) => p && typeof p === "object" && typeof (p as { path: unknown }).path === "string" && isCount((p as { n: unknown }).n))) return null
  if ((d.since != null && !isTime(d.since)) || (d.last_refused_at != null && !isTime(d.last_refused_at))) return null
  return { ...(d as AccessSummary), since: (d.since as string | null) ?? null, last_refused_at: (d.last_refused_at as string | null) ?? null }
}

const central = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
const centralDay = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })
export const centralTime = (iso: string) => central.format(new Date(iso)).replace(/\u202f/g, " ")
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`

/** The card, line by line. Null (a failed read) never reads as "nothing was refused". */
export function accessLines(s: AccessSummary | null): string[] {
  if (!s) return ["Not available yet."]
  if (!s.since) return ["Nothing recorded yet."]
  const lines = [`Refused requests: ${s.refused_24h.toLocaleString("en-US")} in the last 24 hours, ${s.refused_7d.toLocaleString("en-US")} in the last 7 days.`]
  if (s.refused_7d) {
    lines.push(`From ${plural(s.clients_24h, "client", "different clients")} in 24 hours, ${plural(s.clients_7d, "client", "different clients")} in 7 days.${s.last_refused_at ? ` Last one ${centralTime(s.last_refused_at)}.` : ""}`)
    if (s.top_paths.length) lines.push(`Most refused, 7 days: ${s.top_paths.map((p) => `${p.path} (${p.n.toLocaleString("en-US")})`).join(", ")}.`)
  }
  if (s.refused_24h >= s.refused_day_cap) lines.push(`The limit of ${s.refused_day_cap.toLocaleString("en-US")} a day was reached, so more were refused than are counted here.`)
  lines.push(s.sign_ins.length
    ? `Last sign-ins: ${s.sign_ins.map(centralTime).join("; ")}. ${plural(s.signed_in_clients_7d, "client", "different clients")} signed in over 7 days.`
    : "No sign-in recorded in the last 30 days.")
  lines.push(`Recording since ${centralDay.format(new Date(s.since))}. Times are Central. A visit after your own sign-in runs out counts as refused.`)
  return lines
}
