// A value range with a confidence word for one lead, in place of trusting a
// single figure. Pure: the lead page line and the lead list marker load the
// rows. The weights, the spread and the confidence tiers are the ones in
// property-value-consensus.ts (consensusOf); this file only decides which
// figures on a staged lead are independent of each other and says the result
// in plain words.
//
// Rules this file enforces:
//   - A figure copied into two fields counts once. County figures within 1
//     percent of each other are one county figure; any two figures equal to
//     the dollar are one figure.
//   - An estimate always reads as an estimate. Confidence is never "high"
//     without a county figure behind it.
//   - A loan amount is never read as a value. An estimate worked out from a
//     loan record says so.
//   - County figures are counted as the county recorded them, never brought
//     forward for time. An old one is called out and caps the confidence.
//   - No value on file says so. A read that failed says so.
//   - Nothing here changes a stored value or the ranking.

import { valueFact, type BriefLead } from "@/lib/partner-brief"
import {
  SOURCE_CONFIDENCE, SPREAD_HIGH, SPREAD_LOW, computePropertyValueConsensus, consensusOf,
  type ConfidenceTier, type ValuationSource, type ValuationSourceKey,
} from "@/lib/property-value-consensus"

/** county: a county record. estimate: a model or a derived figure. set: typed
 *  in by the operator or confirmed by the homeowner. other: another record of
 *  the same house, whose source is not loaded here. */
export type ValueKind = "county" | "estimate" | "set" | "other"
export type ValueFigure = {
  label: string; value: number; kind: ValueKind
  /** The year the county dated its figure, when the record carries one. */
  year: number | null
  /** Labels of the fields that repeat this same figure. */
  also: string[]
}
export type ValueRange = {
  low: number | null; high: number | null
  /** The weighted consensus of the independent figures, or the single figure. */
  best: number | null
  /** False only when every independent figure is a county record or was set by hand. */
  bestIsEstimate: boolean
  /** How many independent figures are behind the range. */
  sources: number
  confidence: ConfidenceTier
  /** (high - low) / best, when two or more figures are independent. */
  spreadPct: number | null
  reason: string
  /** True when the figures disagree by the consensus module's low-confidence spread or more. */
  check: boolean
  figures: ValueFigure[]
}
export type ValueRangeInput = {
  lead: Pick<BriefLead, "property_value" | "property_value_source" | "raw_payload">
  /** phone_metadata of this one row. Null when it could not be read. */
  meta: Record<string, unknown> | null
  /** Values of the other records of the same property. */
  others?: (number | null | undefined)[]
  /** True when the other records could not be read. */
  othersUnread?: boolean
  /** The current year, for calling a county figure old. */
  year?: number
}

/** A county figure dated this many years back or more is called old. */
export const STALE_YEARS = 3

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {})
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[$,]/g, "")) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "")

type Counted = ValueFigure & { key: ValuationSourceKey; weight: number }
const ORDER: ValueKind[] = ["set", "county", "estimate", "other"]

/** Every figure on file for the lead, before repeats are folded together. */
function gather(input: ValueRangeInput): Counted[] {
  const out: Counted[] = []
  const add = (value: unknown, kind: ValueKind, label: string, key: ValuationSourceKey = kind === "county" ? "assessor_generic" : "figure_on_file", year: number | null = null) => {
    const v = num(value)
    if (v != null) out.push({ label, value: v, kind, year, also: [], key, weight: SOURCE_CONFIDENCE[key] })
  }
  const lead = input.lead as BriefLead, raw = obj(lead.raw_payload)

  // The stored column, and the reviewed card when it says something else.
  // valueFact decides which of them is a county figure and which an estimate.
  const stored = valueFact({ ...lead, raw_payload: null }), shown = valueFact(lead)
  const loan = /loan|hmda|mortgage/i.test(lead.property_value_source ?? "")
  if (shown && (!stored || shown.amount !== stored.amount || shown.estimate !== stored.estimate)) add(shown.amount, shown.estimate ? "estimate" : "county", shown.estimate ? "Reviewed estimate" : "Reviewed county value")
  if (stored) add(stored.amount, stored.estimate ? "estimate" : "county", !stored.estimate ? "County value on file" : loan ? "Estimate from a loan record" : "Estimate on file")

  // County records the bots keep beside the stored column.
  const metro = obj(raw.metro_parcel), state = obj(raw.comptroller_parcel), trustee = obj(raw.trustee_list_parcel)
  add(metro.total_appraisal, "county", "Metro Nashville parcel file")
  // A parcel found by searching the owner's name may be another property.
  if (str(state.method) !== "owner_name") add(state.appraisal, "county", "State Comptroller parcel file")
  const billEstimate = /estimate|divided|assessment/i.test(str(trustee.value_basis))
  add(trustee.value, billEstimate ? "estimate" : "county", billEstimate ? "Estimate from the county tax bill" : "County parcel record")
  add(obj(obj(raw.probate_asset_check).roll).value, "county", "County assessor roll")
  add(obj(raw.padctn).appraised, "county", "Davidson County assessor")

  // The figures the consensus module reads off phone_metadata. The stored
  // column is left out of this call: it is already counted above.
  for (const s of computePropertyValueConsensus({ phone_metadata: input.meta }).sources) {
    const year = /^\d{4}/.test(s.asOf ?? "") ? Number(s.asOf!.slice(0, 4)) : null
    if (s.key === "manual_override") add(s.value, "set", "Set by hand", s.key)
    else if (s.key === "homeowner_confirmed") add(s.value, "set", "Confirmed by the homeowner", s.key)
    // As the county recorded it, the way the proof card shows it.
    else if (/assessor/.test(s.key)) add(s.rawValue ?? s.value, "county", s.label, s.key, year)
    else if (s.key === "last_sale_appreciated") add(s.value, "estimate", "Estimate from the last sale price", s.key)
    else if (s.key === "hmda_anchor") add(s.value, "estimate", "Estimate from a loan record", s.key)
    else if (s.key === "batchdata_avm") add(s.value, "estimate", "BatchData estimate", s.key)
    else if (s.key === "attom_avm") add(s.value, "estimate", "ATTOM estimate", s.key)
  }

  for (const v of input.others ?? []) add(v, "other", "Another record of this property")
  return out
}

/** Folds repeats together: the strongest label stays and names the rest. */
function independent(all: Counted[]): Counted[] {
  const kept: Counted[] = []
  for (const f of [...all].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))) {
    const same = kept.find((k) => Math.round(k.value) === Math.round(f.value)
      // Within 1 percent is the same county figure rounded, not a second opinion.
      || (k.kind === f.kind && f.kind !== "set" && Math.abs(k.value - f.value) <= k.value * 0.01))
    if (!same) kept.push({ ...f })
    else {
      if (f.label !== same.label && !same.also.includes(f.label)) same.also.push(f.label)
      same.year = same.year ?? f.year
    }
  }
  return kept
}

function kindWords(figures: ValueFigure[]): string {
  const kinds = new Set(figures.map((f) => f.kind))
  if (kinds.size === 1 && kinds.has("county")) return "county figures"
  if (kinds.size === 1 && kinds.has("estimate")) return "estimates"
  if (kinds.size === 2 && kinds.has("county") && kinds.has("estimate")) return "county and estimate figures"
  return "figures on file"
}

export function valueRange(input: ValueRangeInput): ValueRange {
  const counted = independent(gather(input))
  const figures: ValueFigure[] = counted.map(({ label, value, kind, year, also }) => ({ label, value, kind, year, also }))
  const unread = [input.meta == null ? "Some value sources could not be read" : "", input.othersUnread ? "Other records of this property could not be checked" : ""].filter(Boolean)
  const tail = (reason: string, extra: string[] = []) => [reason, ...extra, ...unread].join(". ")
  if (!counted.length) {
    return { low: null, high: null, best: null, bestIsEstimate: false, sources: 0, confidence: "none", spreadPct: null, reason: tail("No value on file"), check: false, figures }
  }
  const c = consensusOf(counted.map((f): ValuationSource => ({ key: f.key, label: f.label, value: f.value, asOf: f.year ? String(f.year) : null, confidence: f.weight })))
  const set = counted.find((f) => f.kind === "set")
  if (set) {
    // consensusOf pins to a figure someone set or confirmed; so does the range.
    return { low: set.value, high: set.value, best: set.value, bestIsEstimate: false, sources: counted.length, confidence: c.confidence, spreadPct: null, reason: tail(set.label), check: false, figures }
  }
  const values = counted.map((f) => f.value), low = Math.min(...values), high = Math.max(...values)
  const year = input.year ?? Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric" }).format(new Date()))
  const oldest = counted.filter((f) => f.kind === "county" && f.year != null && f.year <= year - STALE_YEARS).map((f) => f.year!).sort()[0] ?? null
  const hasCounty = counted.some((f) => f.kind === "county")
  let confidence = c.confidence
  // "High" needs a county figure that is not old, and every read to have worked.
  if (confidence === "high" && (!hasCounty || oldest != null || unread.length)) confidence = "medium"
  const pct = c.spreadPct == null ? null : Math.max(1, Math.round(c.spreadPct * 100))
  const n = counted.length
  const reason = n === 1 ? `One source only: ${counted[0].label}`
    : c.spreadPct! < SPREAD_HIGH ? `${n} ${kindWords(counted)} within ${pct}%`
    : c.spreadPct! < SPREAD_LOW ? `${n} ${kindWords(counted)}, ${pct}% apart`
    : `Sources disagree by ${pct}%: check before quoting`
  return {
    low, high, best: c.consensus, bestIsEstimate: !counted.every((f) => f.kind === "county"), sources: n, confidence, spreadPct: c.spreadPct,
    reason: tail(reason, oldest != null ? [`Oldest county figure is from ${oldest}`] : []), check: c.spreadPct != null && c.spreadPct >= SPREAD_LOW, figures,
  }
}

// ─── The lead list ─────────────────────────────────────────────────────
// The list marker reads named JSON paths for the rows on screen, never a whole
// raw_payload. It reads the county records, the reviewed card and the plain
// automated estimates. It leaves out the two modelled figures (last sale
// brought forward, loan record), which the lead page line still counts.

const LIST_PATHS: [column: "raw_payload" | "phone_metadata", ...path: string[]][] = [
  ["raw_payload", "pilot_review", "version"], ["raw_payload", "pilot_review", "lane"], ["raw_payload", "pilot_review", "route"],
  ["raw_payload", "pilot_review", "economics", "value"], ["raw_payload", "pilot_review", "economics", "value_is_estimate"],
  ["raw_payload", "metro_parcel", "total_appraisal"],
  ["raw_payload", "comptroller_parcel", "appraisal"], ["raw_payload", "comptroller_parcel", "method"],
  ["raw_payload", "trustee_list_parcel", "value"], ["raw_payload", "trustee_list_parcel", "value_basis"],
  ["raw_payload", "probate_asset_check", "roll", "value"],
  ["raw_payload", "padctn", "appraised"],
  ...["davidson", "williamson", "hamilton", "shelby", "rutherford"].map((c): ["phone_metadata", ...string[]] => ["phone_metadata", `${c}_assessor`, "appraised_value"]),
  ["phone_metadata", "assessor_lookup", "appraised"],
  ["phone_metadata", "batchdata_skip_trace", "estimated_value"],
  ["phone_metadata", "attom_lookup", "avm_value"],
  ["phone_metadata", "property_value_override", "amount"], ["phone_metadata", "property_value_override", "source"],
]
/** The select for the list read: the id, the stored figure and the paths above as v0, v1, ... */
export const VALUE_LIST_SELECT = ["id", "property_value", "property_value_source", ...LIST_PATHS.map((p, i) => `v${i}:${p.join("->")}`)].join(",")

/** Puts a row read with VALUE_LIST_SELECT back into the shape valueRange reads. */
export function valueListInput(row: Record<string, unknown>): Pick<ValueRangeInput, "lead" | "meta"> {
  const built: { raw_payload: Obj; phone_metadata: Obj } = { raw_payload: {}, phone_metadata: {} }
  LIST_PATHS.forEach(([column, ...path], i) => {
    const v = row[`v${i}`]
    if (v == null) return
    let at = built[column]
    for (const step of path.slice(0, -1)) at = (at[step] ??= {}) as Obj
    at[path[path.length - 1]] = v
  })
  return { lead: { property_value: num(row.property_value), property_value_source: str(row.property_value_source) || null, raw_payload: built.raw_payload }, meta: built.phone_metadata }
}
