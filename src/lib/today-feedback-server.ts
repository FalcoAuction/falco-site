import "server-only"
// Reads and the one write for the verdicts on Today's five (migration
// 20261228000100). Every read is keyed by day or by lead key, newest first,
// and capped, so it uses an index and stays small. A read that fails says so:
// "missing" before the migration is applied, "down" for anything else. Neither
// ever comes back as an empty list. Nothing here sends, dials or mails, and a
// verdict is never an input to a hold or to the ranking.

import { MAX_PICKS, cardFacts, centralDay, daysBetween, nextStep, type ActionKey, type CardFacts } from "@/lib/autopilot"
import { callGate, todaysFive } from "@/lib/autopilot-server"
import { databaseStore } from "@/lib/today-snapshot-server"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { COUNT_DAYS, type Feedback, type FeedbackInput, type FeedbackRead, type Verdict, type WrongReason } from "@/lib/today-feedback"

const TABLE = "crm_today_feedback"
/** One page from PostgREST. Rows come newest first, so a full page cuts the oldest. */
const CAP = 1000
/** Far more than one day of taps on five cards. */
const DAY_CAP = 200
const COLS = "lead_id,pipeline_lead_key,day,verdict,reason,note,card_position,created_at"
const SNAPSHOT = "card_position,lead_rank,ranked_day,days_to_sale,sale_window,proof,value_flag,next_action"
const DAY = 86_400_000

const notThere = (e: { code?: string } | null | undefined): boolean => e?.code === "42P01" || e?.code === "PGRST205"

type Row = { lead_id: string; pipeline_lead_key: string; day: string; verdict: Verdict; reason: WrongReason | null; note: string | null; card_position: number; created_at: string }
type Snapshot = { card_position: number; lead_rank: number; ranked_day: string | null; days_to_sale: number | null
  sale_window: CardFacts["saleWindow"]; proof: CardFacts["proof"]; value_flag: CardFacts["value"]; next_action: ActionKey }
const toFeedback = (r: Row): Feedback => ({ leadId: r.lead_id, leadKey: r.pipeline_lead_key, day: String(r.day).slice(0, 10), verdict: r.verdict, reason: r.reason, note: r.note ?? "",
  position: r.card_position, createdAt: r.created_at })

async function read(run: () => PromiseLike<{ data: unknown; error: { code?: string } | null }>, cap: number): Promise<FeedbackRead> {
  if (!supabaseAdmin) return { state: "down" }
  try {
    const r = await run()
    if (r.error) return { state: notThere(r.error) ? "missing" : "down" }
    if (!Array.isArray(r.data)) return { state: "down" }
    return { state: "ok", rows: (r.data as Row[]).map(toFeedback), capped: r.data.length >= cap }
  } catch { return { state: "down" } }
}

/** Every verdict row of the last `days` Central days, today included, newest first. One read, for the cards and the footer line. */
export function recentFeedback(now = new Date(), days = COUNT_DAYS): Promise<FeedbackRead> {
  const from = centralDay(new Date(now.getTime() - (days - 1) * DAY))
  return read(() => supabaseAdmin!.from(TABLE).select(COLS).gte("day", from).order("created_at", { ascending: false }).limit(CAP), CAP)
}

/** The verdict rows for these pipeline lead keys, newest first, for another
 *  module that wants to weigh a signal against the operator's judgment. Give it
 *  the keys you already hold: there is no read of the whole table. */
export async function feedbackByLeadKey(keys: string[]): Promise<FeedbackRead> {
  const wanted = [...new Set(keys.filter(Boolean))]
  const rows: Feedback[] = []
  let capped = false
  for (let i = 0; i < wanted.length; i += 80) {
    const part = wanted.slice(i, i + 80)
    const r = await read(() => supabaseAdmin!.from(TABLE).select(COLS).in("pipeline_lead_key", part).order("created_at", { ascending: false }).limit(CAP), CAP)
    if (r.state !== "ok") return r
    rows.push(...r.rows); capped ||= r.capped
  }
  return { state: "ok", rows, capped }
}

export type AddResult = { status: 200; recorded: Pick<Feedback, "verdict" | "reason" | "note"> } | { status: 409 | 500 | 503; error: string }
const NOT_YET = { status: 503 as const, error: "Verdicts are not available yet. Their database migration has not been applied." }

/** Adds one verdict row. The lead must be on today's list: either this day
 *  already holds a verdict for it (which was checked when it was given), or it
 *  is among today's kept candidates (today-snapshot.ts). Only when no list is
 *  kept is the list worked out again here. Where the lead stood and what
 *  decided it come from that, never from the request.
 *
 *  From the kept list, the place recorded is the lead's place among the kept
 *  candidates not marked wrong today, at most MAX_PICKS. It can be later than
 *  the place the page showed when a lead above it was dropped by a check made
 *  on that load. */
export async function addFeedback(v: FeedbackInput, recordedBy: string, now = new Date()): Promise<AddResult> {
  if (!supabaseAdmin) return { status: 500, error: "Database not configured." }
  const db = supabaseAdmin
  const day = centralDay(now)
  let today: { data: unknown; error: { code?: string } | null }
  try {
    today = await db.from(TABLE).select(`lead_id,pipeline_lead_key,verdict,created_at,${SNAPSHOT}`).eq("day", day).order("created_at", { ascending: false }).limit(DAY_CAP)
  } catch { return { status: 500, error: "Today's verdicts could not be read. Try again shortly." } }
  if (today.error) return notThere(today.error) ? NOT_YET : { status: 500, error: "Today's verdicts could not be read. Try again shortly." }
  if (!Array.isArray(today.data)) return { status: 500, error: "Today's verdicts could not be read. Try again shortly." }
  type Earlier = Snapshot & { lead_id: string; pipeline_lead_key: string; verdict: Verdict }
  // Newest first, so the first row seen for a lead is the verdict that stands.
  const standing = new Map<string, Earlier>()
  for (const r of today.data as Earlier[]) if (!standing.has(r.lead_id)) standing.set(r.lead_id, r)

  let leadKey: string, snapshot: Snapshot
  const wrong = new Set([...standing.values()].filter((r) => r.verdict === "wrong").map((r) => r.lead_id))
  const earlier = standing.get(v.leadId)
  const kept = earlier ? null : await databaseStore.read(day)
  if (earlier) {
    // A change of mind keeps the card as it stood when the first verdict was given.
    leadKey = earlier.pipeline_lead_key
    snapshot = { card_position: earlier.card_position, lead_rank: earlier.lead_rank, ranked_day: earlier.ranked_day, days_to_sale: earlier.days_to_sale,
      sale_window: earlier.sale_window, proof: earlier.proof, value_flag: earlier.value_flag, next_action: earlier.next_action }
  } else if (kept) {
    const at = kept.pool.findIndex((l) => l.facts.id === v.leadId)
    if (at < 0) return { status: 409, error: "That lead is not on today's list. Reload the page." }
    const l = kept.pool[at], days = daysBetween(day, l.facts.saleDate), facts = cardFacts(l.detail, days)
    // "Call the owner" is shown only on the call gate's yes, so the gate is asked for this one lead when the action turns on it.
    let action = nextStep(l.detail, true).action
    if (action === "call_owner") {
      try { const gate = await callGate(v.leadId); action = nextStep(l.detail, gate.ok && gate.canCall).action }
      catch { return { status: 503, error: "Today's list could not be checked right now, so nothing was saved. Try again in a few minutes." } }
    }
    leadKey = l.leadKey
    snapshot = { card_position: Math.min(MAX_PICKS, 1 + kept.pool.slice(0, at).filter((x) => !wrong.has(x.facts.id)).length), lead_rank: l.facts.rank, ranked_day: kept.rankedDay, days_to_sale: days,
      sale_window: facts.saleWindow, proof: facts.proof, value_flag: facts.value, next_action: action }
  } else {
    const list = await todaysFive(now, { setAside: wrong })
    if (!list.ok) return { status: 503, error: "Today's list could not be checked right now, so nothing was saved. Try again in a few minutes." }
    const at = list.picks.findIndex((p) => p.id === v.leadId)
    if (at < 0) return { status: 409, error: "That lead is not on today's list. Reload the page." }
    const p = list.picks[at]
    leadKey = p.leadKey
    snapshot = { card_position: at + 1, lead_rank: p.rank, ranked_day: list.day, days_to_sale: p.days, sale_window: p.facts.saleWindow, proof: p.facts.proof, value_flag: p.facts.value, next_action: p.action }
  }

  let ins: { error: { code?: string } | null }
  try {
    ins = await db.from(TABLE).insert({ recorded_by: recordedBy, day, lead_id: v.leadId, pipeline_lead_key: leadKey, verdict: v.verdict, reason: v.reason, note: v.note, ...snapshot })
  } catch { return { status: 500, error: "Could not save. Try again shortly." } }
  if (notThere(ins.error)) return NOT_YET
  if (ins.error) return { status: 500, error: "Could not save. Try again shortly." }
  return { status: 200, recorded: { verdict: v.verdict, reason: v.reason, note: v.note } }
}
