import "server-only"
// Runs both halves of the daily safety check: the site's gates against
// invented leads in memory, and the database's own gates inside a function
// that always rolls back (migration 20261224000200). A half that cannot run
// is reported as a problem.

import { checkGates } from "@/lib/gate-check"
import { supabaseAdmin } from "@/lib/supabase-admin"

/** How many database checks the function makes. Fewer means some were skipped. */
export const DATABASE_CHECKS = 19

async function databaseProblems(): Promise<string[]> {
  if (!supabaseAdmin) return ["Database rules: this check could not run (the database is not configured)."]
  const { data, error } = await supabaseAdmin.rpc("check_safety_gates").abortSignal(AbortSignal.timeout(20_000))
  if (error?.code === "PGRST202") return ["Database rules: this check is not installed yet (migration 20261224000200)."]
  const r = data as { ran?: unknown; failures?: unknown; error?: unknown; left_behind?: unknown } | null
  if (error || !r || typeof r !== "object") return [`Database rules: this check could not run (${error?.code || "no answer"}).`]
  const out: string[] = []
  if (r.left_behind !== false) out.push("Database rules: the check could not confirm that its test leads were removed.")
  if (r.error || !Array.isArray(r.failures)) out.push(`Database rules: this check could not run (${String(r.error ?? "unreadable answer")}).`)
  else if (r.ran !== DATABASE_CHECKS) out.push(`Database rules: ${String(r.ran)} of ${DATABASE_CHECKS} checks ran.`)
  else out.push(...r.failures.map((f) => `Database rules: ${String(f)}`))
  return out
}

const guarded = async (name: string, work: () => Promise<string[]>): Promise<string[]> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<string[]>((done) => { timer = setTimeout(() => done([`${name}: this check did not finish in time.`]), 25_000) })
  try { return await Promise.race([work(), late]) } catch { return [`${name}: this check could not run.`] } finally { clearTimeout(timer) }
}

export async function runGateChecks(): Promise<string[]> {
  return (await Promise.all([guarded("Site rules", () => checkGates()), guarded("Database rules", databaseProblems)])).flat()
}
