// CRM access log: the write. One call to log_crm_access, never awaited by the
// request that caused it. It cannot slow or break a page: nothing here throws,
// the call gives up after a short time, and any failure (the migration not
// applied yet, the database down, no configuration) is swallowed and pauses
// further tries for a minute.

import { accessLimiter, type AccessEntry } from "@/lib/crm-access"

export const WRITE_TIMEOUT_MS = 1500
export const PAUSE_MS = 60_000

type Deps = { fetch: typeof fetch; now: () => number; env: Record<string, string | undefined> }

/** A writer with its own memory of what it wrote and of the last failure. */
export function accessWriter(deps: Partial<Deps> = {}) {
  const admit = accessLimiter()
  let pausedUntil = 0
  /** `keep` is the request's waitUntil, so the call can finish after the response has gone. */
  return (entry: AccessEntry | null, keep?: (work: Promise<unknown>) => void): "sent" | "skipped" => {
    try {
      const now = (deps.now ?? Date.now)(), env = deps.env ?? process.env
      const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim(), key = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
      if (!entry || !url || !key || now < pausedUntil || !admit(entry, now)) return "skipped"
      const pause = () => { pausedUntil = (deps.now ?? Date.now)() + PAUSE_MS }
      const work = (deps.fetch ?? fetch)(`${url}/rest/v1/rpc/log_crm_access`, {
        method: "POST", cache: "no-store", signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
        headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ p_path: entry.path, p_method: entry.method, p_outcome: entry.outcome, p_kind: entry.kind, p_session: entry.session, p_client: entry.client, p_ua: entry.ua }),
      }).then((res) => { if (!res.ok) pause(); return res.body?.cancel() }).catch(pause)
      if (keep) keep(work)
      return "sent"
    } catch {
      return "skipped"
    }
  }
}

export const recordCrmAccess = accessWriter()
