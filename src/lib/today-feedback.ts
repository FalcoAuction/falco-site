// The operator's verdict on each of Today's five (table crm_today_feedback,
// migration 20261228000100). Pure and client-safe: the lists, the input check
// and the counting. The reads and the one write are in today-feedback-server.ts.
//
// The table is append-only. A changed mind is a new row, and the newest row
// for a lead on a day is the one that counts. A verdict is a note about the
// pick. It never holds, hides or re-ranks a lead, with one exception that
// lives in autopilot.ts: a lead marked a wrong pick is set aside for the rest
// of that same day.

export type Verdict = "worked" | "no_time" | "wrong"
/** The database check holds the same list. */
export const VERDICT_LABEL: Record<Verdict, string> = { worked: "Good pick, worked it", no_time: "Good pick, no time", wrong: "Wrong pick" }
export const VERDICTS = Object.keys(VERDICT_LABEL) as Verdict[]

export type WrongReason = "already_handled" | "bad_value" | "owner_unreachable" | "not_an_opportunity" | "wrong_record" | "other"
/** Why a pick was wrong. Asked only with "Wrong pick". The database check holds the same list. */
export const WRONG_REASON_LABEL: Record<WrongReason, string> = {
  already_handled: "Already handled", bad_value: "Bad value", owner_unreachable: "Owner not reachable",
  not_an_opportunity: "Not a real opportunity", wrong_record: "Wrong house or record", other: "Other",
}
export const WRONG_REASONS = Object.keys(WRONG_REASON_LABEL) as WrongReason[]
export const NOTE_MAX = 280
/** How far back the footer line counts. */
export const COUNT_DAYS = 30

export type FeedbackInput = { leadId: string; verdict: Verdict; reason: WrongReason | null; note: string }
/** One stored verdict, as the page and other modules read it. */
export type Feedback = {
  leadId: string; leadKey: string
  /** The Central calendar day it was given on, "2026-12-28". */
  day: string
  verdict: Verdict; reason: WrongReason | null; note: string
  /** Where the lead stood on the page, 1 to 5. */
  position: number
  createdAt: string
}
/** "missing" is before the migration; "down" is any other failure. Neither is an empty list. */
export type FeedbackRead = { state: "ok"; rows: Feedback[]; capped: boolean } | { state: "missing" } | { state: "down" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FIELDS = ["lead_id", "verdict", "reason", "note"]

/** POST body: { lead_id, verdict, reason, note }. Nothing else is accepted: where the lead stood and what decided it are worked out on the server. */
export function parseFeedbackInput(body: unknown): { ok: true; value: FeedbackInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Invalid request." }
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !FIELDS.includes(k))) return { ok: false, error: "Invalid request." }
  if (typeof b.lead_id !== "string" || !UUID.test(b.lead_id)) return { ok: false, error: "Invalid lead id." }
  if (typeof b.verdict !== "string" || !VERDICTS.includes(b.verdict as Verdict)) return { ok: false, error: "Pick a verdict from the list." }
  const verdict = b.verdict as Verdict
  const given = b.reason === undefined || b.reason === null || b.reason === "" ? null : b.reason
  if (verdict === "wrong" && (typeof given !== "string" || !WRONG_REASONS.includes(given as WrongReason))) return { ok: false, error: "Pick why it was a wrong pick." }
  if (verdict !== "wrong" && given !== null) return { ok: false, error: "A reason goes only with Wrong pick." }
  if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return { ok: false, error: "Invalid note." }
  // Line breaks and tabs become spaces: the note is one line everywhere it is shown.
  const note = (typeof b.note === "string" ? b.note : "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  if (note.length > NOTE_MAX) return { ok: false, error: `Keep the note under ${NOTE_MAX} characters.` }
  return { ok: true, value: { leadId: b.lead_id.toLowerCase(), verdict, reason: verdict === "wrong" ? (given as WrongReason) : null, note } }
}

/** The verdict that counts for each lead on each day: the newest row. */
export function latestVerdicts(rows: Feedback[]): Feedback[] {
  const out = new Map<string, Feedback>()
  for (const r of rows) {
    const key = `${r.day}|${r.leadId}`, cur = out.get(key)
    if (!cur || r.createdAt > cur.createdAt) out.set(key, r)
  }
  return [...out.values()]
}

/** The verdicts that count for one day, by lead id. */
export function verdictsOn(rows: Feedback[], day: string): Map<string, Feedback> {
  return new Map(latestVerdicts(rows.filter((r) => r.day === day)).map((r) => [r.leadId, r]))
}

/** The leads whose verdict for `day`, as it stands now, is "Wrong pick". */
export function wrongPicksOn(rows: Feedback[], day: string): Set<string> {
  return new Set([...verdictsOn(rows, day).values()].filter((r) => r.verdict === "wrong").map((r) => r.leadId))
}

export type FeedbackCounts = { total: number; verdicts: { verdict: Verdict; label: string; n: number }[]; reasons: { reason: WrongReason; label: string; n: number }[] }
/** Each lead counted once a day, under the verdict that stands. */
export function feedbackCounts(rows: Feedback[]): FeedbackCounts {
  const latest = latestVerdicts(rows)
  return {
    total: latest.length,
    verdicts: VERDICTS.map((verdict) => ({ verdict, label: VERDICT_LABEL[verdict], n: latest.filter((r) => r.verdict === verdict).length })),
    reasons: WRONG_REASONS.map((reason) => ({ reason, label: WRONG_REASON_LABEL[reason], n: latest.filter((r) => r.verdict === "wrong" && r.reason === reason).length })).filter((r) => r.n > 0),
  }
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** "Wrong pick: bad value" or "Good pick, no time". */
export function verdictText(f: Pick<Feedback, "verdict" | "reason">): string {
  return VERDICT_LABEL[f.verdict] + (f.verdict === "wrong" && f.reason ? `: ${lower(WRONG_REASON_LABEL[f.reason])}` : "")
}

/** The footer line. `capped` means the read stopped at its limit, so the counts are a floor. */
export function countsLine(c: FeedbackCounts, capped = false): string {
  if (!c.total) return `No verdicts recorded in the last ${COUNT_DAYS} days.`
  const parts = c.verdicts.map((v) => {
    const why = v.verdict === "wrong" && c.reasons.length ? ` (${c.reasons.map((r) => `${r.n} ${lower(r.label)}`).join(", ")})` : ""
    return `${v.n} ${lower(v.label)}${why}`
  })
  return `Your verdicts, last ${COUNT_DAYS} days: ${parts.join("; ")}.${capped ? " Older ones may be missing from these counts." : ""}`
}
