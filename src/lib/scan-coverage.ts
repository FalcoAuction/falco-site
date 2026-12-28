// How far each rotating scanner has read through the staged leads: wording
// and arithmetic for the card on /crm/health. Five bots read the staging
// table a window at a time and pick up where they stopped; each saves where
// it stands with its run (bot_run_health notes.scan: ids and counts only).
// Nothing here reads the database, and nothing counts the table.
//
// Position comes from the scanner's own count once it has walked one whole
// pass (rows passed this pass over rows in the last pass). Until then it is
// read off the id the scanner stopped at: staging ids are random UUIDs, so
// an id a third of the way through the id range is about a third of the way
// through the table.

export type ScanNote = {
  after?: string | null; at_end?: boolean
  read?: number; passed?: number; written?: number
  cycle_rows?: number | null; last_cycle_rows?: number | null
  new_read?: number; new_passed?: number
}
export type ScanRun = { bot_source: string; started_at: string; finished_at: string | null; scan: ScanNote | null }
export type CoverageRow = {
  scanner: string
  /** "62%", "Finished a pass" or "Not known yet". */
  position: string
  /** Central time of the last run, or "Not run since Dec 26". */
  lastRun: string
  stale: boolean
  /** Rows checked and written in the last run. */
  lastWork: string
  /** Runs one whole pass takes at the recent pace. */
  pace: string
  /** Days until this pass is finished at the recent pace. */
  left: string
}

export const SCANNERS: [string, string][] = [
  ["mortgage_estimator", "Loan estimate"],
  ["owner_classifier", "Owner type"],
  ["skip_trace_enricher", "Absentee owner check"],
  ["phone_resolver", "Phone numbers in notices"],
  ["stale_regrade", "Old grades sent back"],
]
export const SCANNER_NAMES = SCANNERS.map(([name]) => name)

const STALE_HOURS = 36
const RECENT_RUNS = 14
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const rows = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "row" : "rows"}`
const when = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
const dayOnly = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })

/** 0 at the start of the table, 1 when a pass has just finished, null when
 *  the note does not say. */
export function position(scan: ScanNote | null | undefined): number | null {
  if (!scan || typeof scan !== "object") return null
  if (scan.at_end === true) return 1
  const total = count(scan.last_cycle_rows)
  if (total && typeof scan.cycle_rows === "number" && scan.cycle_rows >= 0) return Math.min(scan.cycle_rows / total, 0.99)
  if (scan.after == null) return scan.at_end === false ? 0 : null
  return typeof scan.after === "string" && UUID.test(scan.after) ? parseInt(scan.after.slice(0, 8), 16) / 2 ** 32 : null
}

// 0.8 / 0.2 is 4.000000000000001 in floating point: not a fifth run.
const up = (n: number) => Math.ceil(n - 1e-9)
const middle = (values: number[]): number | null => {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b), m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** One row a scanner, in the order of SCANNERS. A scanner with no saved
 *  position still gets a row, so a scanner that stopped is not just absent. */
export function coverageRows(runs: ScanRun[], now: Date): CoverageRow[] {
  return SCANNERS.map(([name, label]) => {
    const mine = runs.filter((r) => r && r.bot_source === name && r.scan && typeof r.scan === "object" && Number.isFinite(Date.parse(r.finished_at ?? r.started_at)))
      .map((r) => ({ at: Date.parse(r.finished_at ?? r.started_at), scan: r.scan as ScanNote, p: position(r.scan) }))
      .sort((a, b) => b.at - a.at).slice(0, RECENT_RUNS)
    const last = mine[0]
    if (!last) return { scanner: label, position: "Not known yet", lastRun: "No run recorded yet", stale: false, lastWork: "", pace: "", left: "" }
    const stale = now.getTime() - last.at > STALE_HOURS * 3_600_000
    const checked = count(last.scan.passed) + count(last.scan.new_passed), fresh = count(last.scan.new_passed)
    const lastWork = `${rows(checked)} checked, ${count(last.scan.written).toLocaleString("en-US")} written`
      + (fresh ? `, ${fresh.toLocaleString("en-US")} of them new leads` : "")
    // How far each run moved, oldest pair first. A run that starts a new pass
    // moved from where the last one stood to the end, then on from the start.
    const steps: number[] = [], gaps: number[] = []
    for (let i = mine.length - 1; i > 0; i--) {
      const before = mine[i], after = mine[i - 1]
      gaps.push((after.at - before.at) / 3_600_000)
      if (before.p == null || after.p == null) continue
      steps.push(after.p >= before.p ? after.p - before.p : 1 - before.p + after.p)
    }
    const step = steps.length ? steps.reduce((a, b) => a + b, 0) / steps.length : 0
    const gap = middle(gaps)
    let pace = "Not known until two runs are recorded", left = ""
    if (steps.length && step <= 0) pace = "No movement in the last runs"
    else if (steps.length) {
      const perPass = Math.max(1, up(1 / step))
      pace = `about ${perPass.toLocaleString("en-US")} ${perPass === 1 ? "run" : "runs"} a pass`
      if (last.p != null && last.p < 1 && gap != null && gap > 0) {
        const days = (up((1 - last.p) / step) * gap) / 24
        left = days < 1 ? "under a day" : `about ${up(days).toLocaleString("en-US")} ${up(days) === 1 ? "day" : "days"}`
      }
    }
    return {
      scanner: label,
      position: last.p == null ? "Not known yet" : last.p >= 1 ? "Finished a pass" : `${Math.min(99, Math.round(last.p * 100))}%`,
      lastRun: stale ? `Not run since ${dayOnly.format(new Date(last.at))}` : when.format(new Date(last.at)),
      stale, lastWork, pace, left: stale ? "" : left,
    }
  })
}
