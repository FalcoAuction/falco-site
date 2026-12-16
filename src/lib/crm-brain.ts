// The nightly CRM brain's stored output (bots: src/bots/crm_brain_worker.py,
// table crm_brain_runs). It ranks leads the pre-trace check already cleared
// and leaves a hand-check note on research the free-source worker could not
// finish. It decides nothing: these are reading aids. Parsers return null on
// a missing or malformed run so a bad row shows nothing.

export type BrainLead = { address: string | null; county: string | null; lane: string | null; deadline: string | null; daysLeft: number | null }
export type BrainRanked = BrainLead & { leadId: string; rank: number; why: string; byModel: boolean }
export type BrainRanking = {
  day: string; headline: string; ranked: BrainRanked[]; notSent: number
  firstRun: boolean; newIds: string[]; gone: number; closing: (BrainLead & { leadId: string })[]
}
export type BrainNote = {
  leadId: string; address: string | null; county: string | null; lane: string | null; hold: string | null
  missingFact: string; whereToLook: string; clearsWhen: string; evidenceMayAnswer: boolean; evidenceBasis: string
}
export type BrainRun = { day: string; output: unknown }

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

function leadOf(leads: Record<string, unknown> | null, id: string): BrainLead {
  const l = obj(leads?.[id])
  return { address: str(l?.address), county: str(l?.county), lane: str(l?.lane), deadline: str(l?.deadline),
    daysLeft: typeof l?.days_left === "number" ? l.days_left : null }
}

export function brainRanking(run: BrainRun | null): BrainRanking | null {
  const out = obj(run?.output)
  if (!run || !out || out.failed) return null
  const leads = obj(out.leads)
  const ranked: BrainRanked[] = []
  for (const item of list(out.ranked)) {
    const i = obj(item), id = str(i?.lead_id)
    if (!i || !id || typeof i.rank !== "number") continue
    ranked.push({ leadId: id, rank: i.rank, why: str(i.why) ?? "", byModel: i.by === "model", ...leadOf(leads, id) })
  }
  if (!ranked.length) return null
  ranked.sort((a, b) => a.rank - b.rank)
  const changes = obj(out.changes)
  const ids = (v: unknown) => list(v).map((x) => str(obj(x)?.lead_id)).filter((x): x is string => !!x)
  return {
    day: run.day, headline: str(out.headline) ?? "", ranked, notSent: typeof out.not_sent === "number" ? out.not_sent : 0,
    firstRun: changes?.first_run === true, newIds: ids(changes?.new), gone: list(changes?.gone).length,
    closing: ids(changes?.closing_this_week).map((id) => ({ leadId: id, ...leadOf(leads, id) })),
  }
}

export function brainNotes(run: BrainRun | null): BrainNote[] {
  const out = obj(run?.output)
  if (!run || !out || out.failed) return []
  const leads = obj(out.leads)
  const notes: BrainNote[] = []
  for (const item of list(out.notes)) {
    const n = obj(item), id = str(n?.lead_id), missing = str(n?.missing_fact)
    if (!n || !id || !missing) continue
    const l = obj(leads?.[id])
    notes.push({ leadId: id, address: str(l?.address), county: str(l?.county), lane: str(l?.lane), hold: str(l?.hold),
      missingFact: missing, whereToLook: str(n.where_to_look) ?? "", clearsWhen: str(n.clears_when) ?? "",
      evidenceMayAnswer: n.evidence_may_answer === true, evidenceBasis: str(n.evidence_basis) ?? "" })
  }
  // Notes that point at evidence already saved are the quickest to settle.
  return notes.sort((a, b) => Number(b.evidenceMayAnswer) - Number(a.evidenceMayAnswer))
}

/** Days between the run and today. A ranking older than a day is shown as old. */
export function brainAgeDays(day: string, now: Date = new Date()): number {
  const then = Date.parse(`${day}T00:00:00Z`)
  if (Number.isNaN(then)) return 999
  return Math.max(0, Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - then) / 86_400_000))
}

/** What the brain said about one lead, for its page. */
export function brainForLead(ranking: BrainRanking | null, notes: BrainNote[], leadId: string): { ranked: BrainRanked | null; of: number; note: BrainNote | null } {
  return { ranked: ranking?.ranked.find((r) => r.leadId === leadId) ?? null, of: ranking?.ranked.length ?? 0,
    note: notes.find((n) => n.leadId === leadId) ?? null }
}
