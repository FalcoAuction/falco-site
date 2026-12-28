// Sale date changes and foreclosure results: wording, one line per change,
// and the scorecard numbers. Pure; reads are in sale-results-server.ts.
// Rows are written by the bots repo (sale_date_watch, foreclosure_results)
// and the database trigger staging_sale_date_moved.

import { propertyKey } from "@/lib/same-property"

export type SaleEvent = { staging_id: string; kind: "moved" | "postponed" | "cancelled" | "not_listed"
  old_date: string | null; new_date: string | null; source: string; seen_at: string }
export type SaleResult = { staging_id: string; bot_source: string; county: string | null; first_sale_date: string; sale_date: string
  moved_count: number; first_seen_on: string | null; best_rank: number; outcome: string; reason: string | null; buyer: string | null
  price: number | null; deed_date: string | null; recorded_on: string | null; evidence_source: string | null; evidence_ref: string | null
  last_checked_on: string | null; next_check_on: string | null; open: boolean }
export type DeedRow = { county: string; recorded_on: string; lead_check: "had" | "missed" | "unclear" }

export const saleDay = (iso: string | null | undefined) => iso
  ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) : ""
/** The Central calendar day of a timestamp. */
export const seenDay = (stamp: string) => new Date(stamp).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })
export const sourceName = (s: string) => {
  const t = s.replaceAll("_", " ")
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export function eventText(e: SaleEvent): string {
  const was = saleDay(e.old_date)
  if (e.kind === "moved") return `Sale moved from ${was} to ${saleDay(e.new_date)}`
  if (e.kind === "postponed") return e.new_date
    ? `The sale calendar shows ${was} postponed to ${saleDay(e.new_date)}. Confirm with the trustee.`
    : `A notice says the ${was ? `${was} ` : ""}sale is postponed. No new date read.`
  if (e.kind === "cancelled") return `A notice says the ${was ? `${was} ` : ""}sale is cancelled`
  return `${was ? `${was} sale: no` : "No"} longer listed, not confirmed`
}

export type SaleChange = SaleEvent & { address: string | null; county: string | null }

/** One line per change, newest first. Two records of one house that report
 *  the same change are one line, shown under the first record that saw it. */
export function saleChanges(events: SaleEvent[], leads: { id: string; property_address: string | null; county: string | null }[]): SaleChange[] {
  const byId = new Map(leads.map((l) => [l.id, l]))
  const seen = new Map<string, SaleChange>()
  for (const e of [...events].sort((a, b) => a.seen_at.localeCompare(b.seen_at))) {
    const lead = byId.get(e.staging_id)
    if (!lead) continue // rejected or removed since
    const key = [propertyKey(lead.property_address, lead.county) ?? e.staging_id, e.kind, e.old_date, e.new_date].join("|")
    if (!seen.has(key)) seen.set(key, { ...e, address: lead.property_address, county: lead.county })
  }
  return [...seen.values()].reverse()
}

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US")

/** What the county record says about a sale that has passed, or null while
 *  there is nothing to say. */
export function resultText(r: SaleResult): string | null {
  const facts = [r.buyer ? `to ${r.buyer}` : "", r.price ? `for ${money(r.price)}` : "",
    r.recorded_on ? `recorded ${saleDay(r.recorded_on)}` : r.deed_date ? `deed dated ${saleDay(r.deed_date)}` : ""].filter(Boolean).join(", ")
  const proof = [r.evidence_source, r.evidence_ref].filter(Boolean).join(", ")
  const tail = `${facts ? ` ${facts}` : ""}${proof ? `. ${proof}` : ""}.`
  if (r.outcome === "sold_lender") return `Sold at foreclosure to a lender or association${facts ? ":" : ""}${tail}`
  if (r.outcome === "sold_third_party") return `Sold at foreclosure to a third party${facts ? ":" : ""}${tail}`
  if (r.outcome === "sold_buyer_unclear") return `Sold at foreclosure, buyer type unclear${facts ? ":" : ""}${tail}`
  if (r.outcome === "ownership_changed") return `Ownership changed after the sale date${facts ? ":" : ""}${tail} The record does not say it was a foreclosure deed.`
  // What the record shows, not why: postponed, cancelled, reinstated or not recorded yet all read the same.
  if (r.outcome === NO_SALE) return `No completed sale on record after the ${saleDay(r.sale_date)} sale date. The county record showed no deed${r.last_checked_on ? ` when last checked ${saleDay(r.last_checked_on)}` : ""}. The record does not say why.`
  if (r.outcome !== "unknown") return null
  const asked = r.last_checked_on ? ` Last checked ${saleDay(r.last_checked_on)}.` : ""
  const next = r.open && r.next_check_on ? ` Next check from ${saleDay(r.next_check_on)}.` : ""
  return `Result of the ${saleDay(r.sale_date)} sale is unknown: ${REASONS[r.reason ?? ""] ?? "not checked yet"}.${asked}${next}`
}

/** Written by the bots once the last county check has read the record and it
 *  holds no deed from the sale date on. Never a sale, and never a cause. */
export const NO_SALE = "no_sale_recorded"

export const REASONS: Record<string, string> = {
  not_checked: "not checked yet", source_not_read: "the county record could not be read", no_deed_yet: "no later deed in the county record yet",
  no_deed_found: "no later deed found in about 120 days", no_current_county_source: "no current county record we can read",
  parcel_not_matched: "no exact parcel match", several_parcels: "more than one parcel matches", no_usable_address: "the lead has no exact street address",
  lead_record_gone: "the lead record is gone", later_deed_unclear: "a later deed is on record but does not show a sale",
}

export type ScoreRow = { label: string; leads: number; notice: number | null; lender: number; thirdParty: number; soldUnclear: number
  changed: number; moved: number; noSale: number; unknown: number }

const DAY = 86_400_000
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)
function median(values: number[]): number | null {
  if (!values.length) return null
  const v = [...values].sort((a, b) => a - b)
  const mid = v.length >> 1
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2)
}

function score(label: string, rows: SaleResult[]): ScoreRow {
  const n = (outcome: string) => rows.filter((r) => r.outcome === outcome).length
  return { label, leads: rows.length, notice: median(rows.flatMap((r) => r.first_seen_on ? [days(r.first_seen_on, r.sale_date)] : [])),
    lender: n("sold_lender"), thirdParty: n("sold_third_party"), soldUnclear: n("sold_buyer_unclear"),
    changed: n("ownership_changed"), moved: n("moved"), noSale: n(NO_SALE), unknown: n("unknown") }
}

export const BANDS: [string, number, number][] = [["Rank 1 to 50", 1, 50], ["Rank 51 to 200", 51, 200], ["Rank 201 and up", 201, Infinity]]

/** Leads whose first sale date has passed. Two records proven by the same
 *  deed are one sale: the one we had first, at the better rank. */
export function scorecard(rows: SaleResult[], today: string) {
  const kept = new Map<string, SaleResult>()
  for (const r of rows) {
    if (r.first_sale_date >= today || r.outcome === "pending") continue
    const key = r.evidence_ref ? `${(r.county ?? "").toLowerCase()}|${r.evidence_ref}` : r.staging_id
    const other = kept.get(key)
    if (!other) { kept.set(key, r); continue }
    const first = (r.first_seen_on ?? "9") < (other.first_seen_on ?? "9") ? r : other
    kept.set(key, { ...first, best_rank: Math.min(r.best_rank, other.best_rank) })
  }
  const all = [...kept.values()]
  const sources = [...new Set(all.map((r) => r.bot_source))].map((s) => score(sourceName(s), all.filter((r) => r.bot_source === s)))
    .sort((a, b) => b.leads - a.leads)
  const why = new Map<string, number>()
  for (const r of all) if (r.outcome === "unknown") {
    const text = REASONS[r.reason ?? ""] ?? REASONS.not_checked
    why.set(text, (why.get(text) ?? 0) + 1)
  }
  return { total: score("All", all), sources, bands: BANDS.map(([label, lo, hi]) => score(label, all.filter((r) => r.best_rank >= lo && r.best_rank <= hi))),
    unknownWhy: [...why].sort((a, b) => b[1] - a[1]) }
}

/** "4 (31%)". No percentage under ten leads, where one sale swings it. */
export const share = (n: number, of: number) => of >= 10 ? `${n} (${Math.round((n / of) * 100)}%)` : String(n)

export function missedDeeds(rows: DeedRow[]) {
  return [...new Set(rows.map((r) => r.county))].sort().map((county) => {
    const mine = rows.filter((r) => r.county === county)
    const n = (s: DeedRow["lead_check"]) => mine.filter((r) => r.lead_check === s).length
    return { county, deeds: mine.length, had: n("had"), missed: n("missed"), unclear: n("unclear"), since: mine.map((r) => r.recorded_on).sort()[0] }
  })
}
