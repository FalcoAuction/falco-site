// The kept list behind Today's five. Working out who clears the slow checks
// reads the ranked list and the details of up to forty leads, and the answer
// only changes when the nightly ranking does. So it is worked out once per
// Central day (again when a newer ranking appears) and kept in
// crm_today_snapshot (migration 20261229000100), in order.
//
// What is kept is a list of candidates, never a decision to show one. Every
// page load reads each lead it is about to show again: its record, its holds,
// the opt-outs of its house and the call gate (autopilot-server.ts). A lead
// that fails is dropped and the next kept candidate is read. More than five
// are kept so there is a next one.
//
// Pure: the database read and write are in today-snapshot-server.ts.

import { REASON_LABEL, type Detail, type Passed, type Reason, type RowFacts } from "@/lib/autopilot"

/** Raised when the kept fields change, so a row written by older code is worked out again, not misread. */
export const SNAPSHOT_SHAPE = 1
/** Rows older than this many days are deleted by the load that writes today's. */
export const SNAPSHOT_KEEP_DAYS = 14

/** One candidate that cleared the slow checks, with what its card shows. */
export type StoredLead = {
  /** The list row as it was read. Status, dates and the sale date are read again on every load. */
  facts: RowFacts
  /** The closer look as it was read. Rejected, hold, research and elapsed are read again on every load. */
  detail: Detail
  leadKey: string
  /** Every lead key of the house, this record's first. Opt-outs and notice holds are asked under all of them. */
  houseKeys: string[]
  /** The sale date the ranked list gave, used when the record itself has none. */
  listSaleDate: string | null
  address: string | null; owner: string | null; county: string | null
  money: { value: string; equity: string }
  /** Other candidates at the same address that cleared the same checks. A hold on one of them holds this lead. */
  kin: { id: string; houseKeys: string[] }[]
}
export type TodaySnapshot = {
  /** The Central day this list is for. */
  day: string
  /** The day of the nightly ranking it was built from. A newer ranking replaces the list. */
  rankedDay: string
  computedAt: string
  /** How many houses were on the ranked list. */
  ranked: number
  pool: StoredLead[]
  /** Everyone the slow checks passed over, counted by reason. */
  passed: Partial<Record<Reason, number>>
  notes: string[]
}
export type SnapshotStore = {
  /** Null when there is no list for the day, or it cannot be read. Never throws. */
  read(day: string): Promise<TodaySnapshot | null>
  /** Never throws: a list that cannot be kept is worked out again on the next load. */
  write(list: TodaySnapshot): Promise<void>
}

export function passedCounts(passed: Passed[]): Partial<Record<Reason, number>> {
  const out: Partial<Record<Reason, number>> = {}
  for (const p of passed) out[p.reason] = (out[p.reason] ?? 0) + 1
  return out
}
/** The counts back as a list, for the page's tally. */
export function passedFrom(counts: Partial<Record<Reason, number>>): Passed[] {
  return (Object.keys(counts) as Reason[]).flatMap((reason) => Array.from({ length: counts[reason] ?? 0 }, () => ({ id: "", reason })))
}

export type SnapshotRow = { day: string; ranked_day: string; computed_at: string; shape: number; ranked_count: number; pool: unknown; passed: unknown; notes: unknown }
export const SNAPSHOT_COLS = "day,ranked_day,computed_at,shape,ranked_count,pool,passed,notes"

export function toRow(s: TodaySnapshot): SnapshotRow {
  return { day: s.day, ranked_day: s.rankedDay, computed_at: s.computedAt, shape: SNAPSHOT_SHAPE, ranked_count: s.ranked, pool: s.pool, passed: s.passed, notes: s.notes }
}

const text = (v: unknown): v is string => typeof v === "string"
const textOrNull = (v: unknown): v is string | null => v === null || typeof v === "string"
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v)
const keys = (v: unknown): v is string[] => Array.isArray(v) && v.every((k) => text(k) && k.length > 0)

function storedLead(v: unknown): v is StoredLead {
  if (!record(v) || !record(v.facts) || !record(v.detail) || !record(v.money)) return false
  const f = v.facts, d = v.detail
  return text(f.id) && typeof f.rank === "number" && textOrNull(f.houseKey) && text(f.fitLabel) && textOrNull(f.saleDate)
    && typeof d.rejected === "boolean" && textOrNull(d.hold) && typeof d.research === "boolean" && typeof d.elapsed === "boolean" && text(d.owner)
    && typeof d.addressConfirmed === "boolean" && record(d.value) && typeof d.value.sources === "number"
    && text(v.leadKey) && v.leadKey.length > 0 && keys(v.houseKeys) && v.houseKeys.includes(v.leadKey) && textOrNull(v.listSaleDate)
    && textOrNull(v.address) && textOrNull(v.owner) && textOrNull(v.county) && text(v.money.value) && text(v.money.equity)
    && Array.isArray(v.kin) && v.kin.every((k) => record(k) && text(k.id) && keys(k.houseKeys))
}

/** A row as the database returned it, or null when it is not a list this code wrote. A list that cannot be trusted is worked out again. */
export function fromRow(row: unknown): TodaySnapshot | null {
  if (!record(row) || row.shape !== SNAPSHOT_SHAPE || !text(row.day) || !text(row.ranked_day) || !text(row.computed_at)) return null
  if (typeof row.ranked_count !== "number" || !Array.isArray(row.pool) || !row.pool.every(storedLead) || !record(row.passed) || !Array.isArray(row.notes) || !row.notes.every(text)) return null
  const passed: Partial<Record<Reason, number>> = {}
  for (const [reason, n] of Object.entries(row.passed)) {
    if (!(reason in REASON_LABEL) || !Number.isInteger(n) || (n as number) < 0) return null
    passed[reason as Reason] = n as number
  }
  return { day: row.day.slice(0, 10), rankedDay: row.ranked_day.slice(0, 10), computedAt: row.computed_at, ranked: row.ranked_count, pool: row.pool, passed, notes: row.notes }
}

/** The day `days` before a calendar day. */
export function dayBefore(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
}

/** A list kept in memory only, for the daily safety check and the tests. Read back through the same checks as a database row. */
export function memoryStore(): SnapshotStore & { writes: number } {
  const kept = new Map<string, string>()
  const store = {
    writes: 0,
    read: async (day: string) => (kept.has(day) ? fromRow(JSON.parse(kept.get(day)!)) : null),
    write: async (list: TodaySnapshot) => { store.writes++; kept.set(list.day, JSON.stringify(toRow(list))) },
  }
  return store
}
