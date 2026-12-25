// How fast each source reaches the CRM: wording and order for the table on
// /crm/health. The numbers come from one small summary the bots save each day
// (bot_run_health row "source_timing"); nothing here reads the database.
//
// Days are whole calendar days in Central time. A source is only given a
// figure when at least `min_sample` leads were timed; below that one odd
// record would decide the answer.

export type TimingSource = {
  event?: string | null
  n?: number; none?: number; skipped?: number
  p50?: number | null; p90?: number | null
  rn?: number; r50?: number | null; r90?: number | null
}
export type TimingSummary = {
  window?: { days?: number; from?: string; to?: string }
  min_sample?: number
  sources?: Record<string, TimingSource>
  no_event_date?: string[]
  ranked_days?: number
}
export type TimingRow = {
  source: string
  /** What starts the clock, in plain words. */
  clock: string
  /** Typical days from the public event to staging; "" when there is no figure. */
  usual: string
  /** Nine in ten leads arrived within this; "" when there is no figure. */
  slow: string
  /** Why there is no figure, or how many leads the figure rests on. */
  sample: string
  /** Staged to first showing on the ranked list. */
  ranked: string
}

const OVER_A_YEAR = 366
const STALE_HOURS = 36
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null)
const leads = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "lead" : "leads"}`

export function dayCount(n: number): string {
  if (n >= OVER_A_YEAR) return "over a year"
  if (n <= 0) return "same day"
  return n === 1 ? "1 day" : `${n} days`
}

/** Slowest first. Sources with a figure lead, then those with too few leads
 *  to say, then those with nothing timed, then those that record no event date.
 *  `known` adds sources the page already lists that the summary never saw. */
export function timingRows(summary: TimingSummary, known: string[] = []): TimingRow[] {
  const min = num(summary.min_sample) || 5
  const sources = summary.sources && typeof summary.sources === "object" ? summary.sources : {}
  const undated = new Set(Array.isArray(summary.no_event_date) ? summary.no_event_date : [])
  const names = [...new Set([...Object.keys(sources), ...known.filter((k) => typeof k === "string" && k)])]
  const built = names.map((source) => {
    const s = sources[source] ?? {}
    const n = num(s.n), none = num(s.none) + num(s.skipped), p50 = whole(s.p50), p90 = whole(s.p90)
    const event = typeof s.event === "string" && s.event ? s.event : null
    const hasFigure = n >= min && p50 != null && p90 != null
    const noDate = !event && (source in sources || undated.has(source))
    let group = 2, sample = "Nothing new timed in this window"
    if (hasFigure) { group = 0; sample = leads(n) + (none ? `, ${none.toLocaleString("en-US")} more with no usable date` : "") }
    else if (noDate) { group = 3; sample = "No event date recorded" + (none ? ` (${leads(none)})` : "") }
    else if (n > 0) { group = 1; sample = `Too few to say (${leads(n)})` }
    else if (none > 0) sample = `No usable date on ${leads(none)}`
    const rn = num(s.rn), r50 = whole(s.r50), r90 = whole(s.r90)
    const ranked = rn >= min && r50 != null && r90 != null
      ? `Usually ${dayCount(r50)}, 9 in 10 within ${dayCount(r90)} (${leads(rn)})`
      : rn > 0 ? `Too few to say (${leads(rn)})` : "None newly ranked"
    const row: TimingRow = {
      source, clock: event ? event[0].toUpperCase() + event.slice(1) : noDate ? "No event date recorded" : "",
      usual: hasFigure ? dayCount(p50 as number) : "", slow: hasFigure ? dayCount(p90 as number) : "", sample, ranked,
    }
    return { row, group, p50: p50 ?? 0, p90: p90 ?? 0, n }
  })
  built.sort((a, b) => a.group - b.group
    || (a.group === 0 ? b.p50 - a.p50 || b.p90 - a.p90 : 0)
    || b.n - a.n || a.row.source.localeCompare(b.row.source))
  return built.map((b) => b.row)
}

/** One line above the table: the window and when it was measured. An old
 *  summary says so instead of passing for today's. */
export function timingHeading(summary: TimingSummary, measuredAt: string | null, now: Date): string {
  const at = measuredAt ? new Date(measuredAt) : null
  const when = at && !Number.isNaN(at.getTime())
    ? at.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " Central"
    : null
  const days = num(summary.window?.days) || 30
  if (!when || !at) return `Leads staged in the last ${days} days.`
  if ((now.getTime() - at.getTime()) / 3_600_000 > STALE_HOURS) return `Not measured since ${when}. The figures below are from then.`
  return `Leads staged in the last ${days} days. Measured ${when}.`
}
