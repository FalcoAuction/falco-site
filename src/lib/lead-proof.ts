// Where each key fact on a lead came from: the source, the day it was read,
// the printed words when we hold them, a public link, and every other figure
// on file that disagrees. Pure: the lead page's proof card loads the rows.
//
// Rules this file enforces:
//   - A source is never guessed. When nothing stored says where a fact came
//     from, it reads "Source not recorded".
//   - An estimate always reads as an estimate, and an original loan amount is
//     never shown as what is owed.
//   - A name printed in a notice is the borrower or the deceased, not a check
//     of who owns the property today.
//   - A read that failed says so. It never reads as "nothing disagrees".
//   - A sale date the lead page holds back is not shown here either.

import { loanFact, valueFact, type BriefLead } from "@/lib/partner-brief"
import { fullDate, pilotReview } from "@/lib/pilot-review"

export type ProofBasis = "notice" | "county" | "estimate" | "people_search" | "not_recorded"
export const PROOF_BASIS_LABEL: Record<ProofBasis, string> = {
  notice: "Printed in notice", county: "County record", estimate: "Estimate", people_search: "People search match", not_recorded: "Not recorded",
}
export const NO_SOURCE = "Source not recorded"
export const EXCERPT_MAX = 300

export type Evidence = {
  value: string; source: string; basis: ProofBasis; readOn: string | null; excerpt: string | null; url: string | null; note: string | null
}
export type FactKey = "sale_date" | "owner" | "value" | "loan" | "phone" | "address" | "parcel"
export type Fact = Evidence & { key: FactKey; label: string; agreeing: Evidence[]; competing: Evidence[] }

export type ProofLead = BriefLead & {
  full_name: string | null; owner_name_records: string | null; phone: string | null
  trustee_sale_date: string | null; source_url: string | null
}
export type ProvenanceRow = { field_name: string; value: string | null; source: string; fetched_at: string | null }
export type OtherProof = {
  id: string; bot_source: string; property_address: string | null; owner_name_records: string | null
  property_value: number | null; property_value_source: string | null; trustee_sale_date: string | null
}
export type ProofInput = {
  lead: ProofLead
  /** The sale date the lead page shows: null while it is held or when the date is a hearing or notice date. */
  saleShown: string | null
  /** True while the owner may not be contacted: the number itself is then left out. */
  contactHeld: boolean
  /** phone_metadata of this one row, or null when it could not be read. */
  meta: Record<string, unknown> | null
  valueAsOf: string | null
  /** Rows for this lead only, or null when they could not be read. */
  provenance: ProvenanceRow[] | null
  /** Other records of the same property, or null when they could not be read. */
  others: OtherProof[] | null
  /** Unadjusted figures from property-value-consensus.ts. */
  valueSources?: { label: string; value: number; asOf: string | null; estimate: boolean }[]
  today: string
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "")
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[$,]/g, "")) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US")
const link = (v: unknown): string | null => (/^https?:\/\//i.test(str(v)) ? str(v) : null)
const words = (s: string) => s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
/** "2027-01-05", "1/5/2027" or "January 5, 2027" to an ISO day. Anything else is null, never a guess. */
export function isoDate(v: unknown): string | null {
  const s = str(v)
  let y = 0, m = 0, d = 0
  let hit = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/)
  if (hit) { y = +hit[1]; m = +hit[2]; d = +hit[3] }
  else if ((hit = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/))) { m = +hit[1]; d = +hit[2]; y = +hit[3] }
  else if ((hit = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/))) {
    const name = hit[1].toLowerCase()
    m = MONTHS.findIndex((x) => x === name || x.slice(0, 3) === name || (name === "sept" && x === "september")) + 1; d = +hit[2]; y = +hit[3]
  }
  const t = new Date(Date.UTC(y, m - 1, d))
  return y > 1900 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null
}
/** The Central day of a timestamp; a plain date stays as it is. */
const day = (v: unknown): string | null => {
  const s = str(v)
  if (!/T|\d \d/.test(s)) return isoDate(s)
  const t = Date.parse(s)
  return Number.isNaN(t) ? null : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(t)
}

/** At most EXCERPT_MAX characters around a match, cut at spaces. */
function around(text: string, at: number, length: number): string {
  const side = Math.max(0, Math.floor((EXCERPT_MAX - length) / 2) - 4)
  let from = Math.max(0, at - side), to = Math.min(text.length, at + length + side)
  if (from > 0) { const sp = text.indexOf(" ", from); if (sp >= 0 && sp < at) from = sp + 1 }
  if (to < text.length) { const sp = text.lastIndexOf(" ", to); if (sp > at + length) to = sp }
  return (from > 0 ? "... " : "") + text.slice(from, to).trim() + (to < text.length ? " ..." : "")
}
/** The printed words around this date in stored notice text, preferring a mention near the sale wording. */
export function dateExcerpt(texts: unknown[], iso: string): string | null {
  const [y, m, d] = iso.split("-").map(Number)
  const month = MONTHS[m - 1]
  const re = new RegExp(`\\b(?:${month}|${month.slice(0, 3)}\\.?|${month === "september" ? "sept\\.?" : month})\\s+0?${d}(?:st|nd|rd|th)?,?\\s+${y}\\b|\\b0?${m}/0?${d}/${y}\\b`, "gi")
  let best: { text: string; at: number; length: number; score: number } | null = null
  for (const raw of texts) {
    const text = str(raw)
    for (const hit of text.matchAll(re)) {
      const near = text.slice(Math.max(0, hit.index - 160), hit.index + 160)
      const score = /\b(sale|sell|sold|auction|highest bidder)\b/i.test(near) ? 1 : 0
      if (!best || score > best.score) best = { text, at: hit.index, length: hit[0].length, score }
    }
  }
  return best ? around(best.text, best.at, best.length) : null
}
function textExcerpt(texts: unknown[], needle: string): string | null {
  if (needle.length < 4) return null
  for (const raw of texts) {
    const text = str(raw), at = text.toLowerCase().indexOf(needle.toLowerCase())
    if (at >= 0) return around(text, at, needle.length)
  }
  return null
}

/** What each staging source is. A source missing here is never described. */
const SOURCES: Record<string, { label: string; basis: "notice" | "county" }> = {
  mackie_wolf_trustee: { label: "Mackie Wolf Tennessee sale report", basis: "notice" },
  rubin_lublin_trustee: { label: "Rubin Lublin sale list", basis: "notice" },
  brock_scott_trustee: { label: "Brock & Scott sale list", basis: "notice" },
  memphis_daily_news: { label: "The Daily News (Memphis) public notice", basis: "notice" },
  nashville_ledger: { label: "Nashville Ledger public notice", basis: "notice" },
  hamilton_county_herald: { label: "Hamilton County Herald public notice", basis: "notice" },
  main_street_media: { label: "Main Street Media legal notices", basis: "notice" },
  tn_public_notice: { label: "Tennessee public notice site", basis: "notice" },
  court_notices: { label: "Published court notice", basis: "notice" },
  tn_probate: { label: "Published probate notice", basis: "notice" },
  shelby_substitute_trustee: { label: "Shelby County Register of Deeds", basis: "county" },
  davidson_tax_sale: { label: "Davidson County tax sale list", basis: "county" },
  cheatham_tax_sale: { label: "Cheatham County tax sale list", basis: "county" },
  montgomery_tax_sale: { label: "Montgomery County tax sale list", basis: "county" },
  shelby_tax_sale: { label: "Shelby County tax sale list", basis: "county" },
  hamilton_tax_delinquent: { label: "Hamilton County delinquent tax list", basis: "county" },
}
/** Stored field sources (property_value_source, provenance.source, mortgage_signal.source). */
const FIELD_SOURCE: Record<string, string> = {
  padctn: "Davidson County assessor", metro_nashville_parcels: "Metro Nashville parcel file", comptroller: "State Comptroller parcel file", tpad: "State property assessment data",
  shelby_trustee_assessment_estimate: "Shelby County Trustee tax bill", ustitlesearch_rod: "Register of Deeds index", hmda_match: "Federal mortgage disclosure match",
  nashville_ledger_extracted: "Nashville Ledger public notice", bankruptcy_schedule_d: "Bankruptcy schedule D", batchdata_skip_trace: "BatchData people search",
  enformion_skip_trace: "Enformion people search", enformion_contact_enrich: "Enformion people search", tracerfy_skip_trace: "Tracerfy people search",
  xref: "Another record of the same address",
}
export function fieldSource(key: string | null | undefined): string {
  const k = str(key)
  if (!k || /^unknown/.test(k)) return NO_SOURCE
  const owned = k.match(/^([a-z]+)_assessor(_owner_match)?$/)
  if (owned && owned[1] !== "probate") return `${words(owned[1])} County assessor${owned[2] ? ", found by owner name" : ""}`
  if (k === "probate_assessor") return "County assessor, found by owner name"
  return FIELD_SOURCE[k] ?? SOURCES[k]?.label ?? (k.startsWith("amortized:") ? `Worked out from ${fieldSource(k.slice(10)) === NO_SOURCE ? "a recorded loan" : fieldSource(k.slice(10))}` : words(k))
}
const COUNTY_FIELD = /assessor|parcel|comptroller|tpad|padctn/i
const PEOPLE = /skip_trace|enrich|people|enformion|batchdata|tracerfy/i

/** "SMITH JOHN A & MARY" and "John A. Smith" share the words that identify a person. */
export function sameName(a: string, b: string): boolean {
  const tokens = (s: string) => new Set(s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length > 1 && !["ET", "AL", "UX", "VIR", "ETAL", "ETUX", "AND", "JR", "SR", "II", "III", "ESTATE", "OF", "THE"].includes(t)))
  const x = tokens(a), y = tokens(b), [small, big] = x.size <= y.size ? [x, y] : [y, x]
  return small.size >= 2 ? [...small].every((t) => big.has(t)) : small.size === 1 && big.size === 1 && [...small].every((t) => big.has(t))
}
const sameParcel = (a: string, b: string) => { const n = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, ""); return n(a) === n(b) }
const sameAddress = (a: string, b: string) => {
  const n = (s: string) => s.split(",")[0].toUpperCase().replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\bSTREET\b/g, "ST").replace(/\bROAD\b/g, "RD").replace(/\bDRIVE\b/g, "DR").replace(/\bAVENUE\b/g, "AVE").replace(/\bLANE\b/g, "LN").replace(/\bCOURT\b/g, "CT")
    .replace(/\bCIRCLE\b/g, "CIR").replace(/\bCOVE\b/g, "CV").replace(/\bBOULEVARD\b/g, "BLVD").replace(/\bPLACE\b/g, "PL").split(/\s+/).filter(Boolean).sort().join(" ")
  return n(a) === n(b)
}

type Partial_ = Pick<Evidence, "value" | "source" | "basis"> & Partial<Evidence>
const ev = (e: Partial_): Evidence => ({ readOn: null, excerpt: null, url: null, note: null, ...e })
const missing = (key: FactKey, label: string, value: string, note: string): Fact => ({ key, label, ...ev({ value, source: NO_SOURCE, basis: "not_recorded", note }), agreeing: [], competing: [] })

/** One line per source and value: the provenance log repeats itself on every run. */
function unique(list: Evidence[]): Evidence[] {
  const seen = new Map<string, Evidence>()
  for (const e of list) {
    const k = `${e.source}|${e.value}`.toLowerCase(), had = seen.get(k)
    if (!had || (!had.excerpt && e.excerpt) || (!had.readOn && e.readOn && !had.excerpt)) seen.set(k, e)
  }
  return [...seen.values()]
}
function settle(key: FactKey, label: string, value: string, all: Evidence[], agrees: (e: Evidence) => boolean): Fact {
  const yes = unique(all.filter(agrees)), no = unique(all.filter((e) => !agrees(e)))
  const main = yes.find((e) => e.excerpt) ?? yes[0]
  if (!main) return { ...missing(key, label, value, no.length ? "Nothing on file matches this exactly. See what the sources say below." : "Nothing on file says where this came from."), competing: no }
  return { key, label, ...main, value, agreeing: yes.filter((e) => e !== main), competing: no }
}

/** Every key fact on the lead, always in the same order. */
export function leadProof(input: ProofInput): Fact[] {
  const { lead, today } = input
  const raw = obj(lead.raw_payload), meta = input.meta ?? {}
  const structured = obj(raw.structured), extracted = obj(raw.extracted), fields = obj(raw.fields), notice = obj(raw.court_notice)
  const lines = obj(raw.source_lines), tracking = obj(meta.notice_tracking), clause = obj(raw.published_sale_clause)
  const texts = [raw.body, raw.text, raw.excerpt, raw.headline]
  const staged = SOURCES[lead.bot_source]
  const firstRead = day(lead.staged_at), url = link(lead.source_url)
  const where = staged?.label ?? NO_SOURCE, whereBasis: ProofBasis = staged?.basis ?? "not_recorded"
  const stagedBy = staged ? null : `Staged by the ${lead.bot_source.replaceAll("_", " ")} reader`
  const kept = (...keys: string[]): { excerpt: string | null; readOn: string | null } => {
    for (const k of keys) { const l = obj(lines[k]); if (str(l.excerpt)) return { excerpt: str(l.excerpt).slice(0, EXCERPT_MAX), readOn: day(l.read_on) } }
    return { excerpt: null, readOn: null }
  }
  const published = isoDate(raw.publication_date)
  const publishedNote = published ? `Published ${fullDate(published)}` : null
  const fromSource = (value: string, line: { excerpt: string | null; readOn: string | null }, note: string | null = publishedNote) =>
    ev({ value, source: where, basis: whereBasis, readOn: line.readOn ?? firstRead, excerpt: line.excerpt, url, note: [note, stagedBy].filter(Boolean).join(". ") || null })
  const prov = (field: string) => (input.provenance ?? []).filter((p) => p.field_name === field && str(p.value))
  const metro = obj(raw.metro_parcel), state = obj(raw.comptroller_parcel), trustee = obj(raw.trustee_list_parcel), knox = obj(raw.knox_assessor), card = obj(raw.padctn_owner_match)
  const estateRoll = obj(obj(raw.probate_asset_check).roll)
  const pilot = pilotReview(lead.raw_payload)
  const other = (o: OtherProof, value: string, basis: ProofBasis, note: string | null = null) =>
    ev({ value, source: `Another record: ${SOURCES[o.bot_source]?.label ?? words(o.bot_source)}`, basis, url: `/crm/leads/${o.id}`, note })
  const facts: Fact[] = []

  // Sale date
  {
    const stored = isoDate(input.saleShown)
    if (!stored) {
      facts.push(missing("sale_date", "Sale date", "None shown", lead.trustee_sale_date
        ? "A date is stored, but this record is held for review or the date is not a sale date, so it is not shown as one."
        : "No sale date is on file for this record."))
    } else {
      const all: Evidence[] = []
      const lead_ = str(tracking.last_seen_by) ? day(tracking.last_seen_at) : null
      const seen = lead_ ? `Last seen on the source ${fullDate(lead_)}` : null
      const add = (value: unknown, source: string, extra: Partial<Evidence> = {}, printed?: string) => {
        const iso = isoDate(value)
        if (!iso) return
        // The stored notice text backs the notice only, never another list's date.
        const own = source === where ? dateExcerpt(texts, iso) ?? (printed ? `${printed}: ${str(value)}`.slice(0, EXCERPT_MAX) : null) : null
        all.push(ev({ value: iso, source, basis: whereBasis, readOn: firstRead, url, ...extra, excerpt: extra.excerpt ?? own }))
      }
      // A stored line counts only for the date it prints: rows staged before a
      // postponement keep the old line beside the new date.
      for (const l of [obj(tracking.source_line), obj(lines.sale_date), obj(lines.listing)]) {
        const text = str(l.excerpt), first = text.match(/\d{1,2}\/\d{1,2}\/\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/gi) ?? []
        const own = first.map(isoDate).find((d) => d === stored) ?? (first.length === 1 ? isoDate(first[0]) : null)
        if (own) add(own, where, { excerpt: text.slice(0, EXCERPT_MAX), readOn: day(l.read_on), note: seen })
      }
      add(clause.date, where, { excerpt: str(clause.excerpt).slice(0, EXCERPT_MAX) || undefined, url: link(clause.source_url) ?? url, note: publishedNote })
      add(structured.advertised_auction_date, where, { note: publishedNote }, "Advertised auction date")
      add(raw.advertised_auction_date, where, { note: publishedNote }, "Advertised auction date")
      add(raw.notice_sale_date, where, { note: publishedNote })
      add(raw.sale_date, where, { note: publishedNote })
      add(fields["sale date"] ?? fields.sale_date, where, { note: seen }, "Sale date")
      add(tracking.published_sale_date, where, { readOn: day(tracking.last_seen_at), url: link(tracking.report_url) ?? url, note: str(tracking.case_number) ? `File ${str(tracking.case_number)}` : null })
      const list = obj(raw.trustee_list_check)
      if (["confirmed", "postponed", "date_conflict"].includes(str(list.status))) {
        add(list.date, `${str(list.firm) || "Trustee firm"} sale list`, { readOn: day(list.checked_on), url: link(list.list_url), basis: "notice", note: str(list.status) === "postponed" && isoDate(list.prior_date) ? `Moved from ${fullDate(isoDate(list.prior_date))}` : str(list.reason) || null })
      }
      const calendar = obj(raw.memphis_trustee_calendar)
      add(obj(calendar.listing).date, "Foundation Legal Group sale calendar", { readOn: day(calendar.checked_on), url: link(calendar.source_url), basis: "notice" })
      if (staged && !all.length && isoDate(lead.trustee_sale_date) === stored) all.push(ev({ value: stored, source: where, basis: whereBasis, readOn: firstRead, url, note: "The printed line was not kept" }))
      for (const d of Array.isArray(tracking.prior_sale_dates) ? tracking.prior_sale_dates : []) if (isoDate(d) && isoDate(d) !== stored) all.push(ev({ value: isoDate(d)!, source: where, basis: whereBasis, note: "Earlier date from the same source" }))
      for (const o of input.others ?? []) if (isoDate(o.trustee_sale_date)) all.push(other(o, isoDate(o.trustee_sale_date)!, SOURCES[o.bot_source]?.basis ?? "not_recorded"))
      const fact = settle("sale_date", "Sale date", fullDate(stored), all, (e) => e.value === stored)
      const shown = (e: Evidence) => ({ ...e, value: fullDate(e.value) || e.value })
      facts.push({ ...fact, note: [fact.note, stored < today ? "This date has passed. What happened is not recorded here" : null].filter(Boolean).join(". ") || null,
        agreeing: fact.agreeing.map(shown), competing: fact.competing.map(shown) })
    }
  }

  // Owner of record
  {
    const all: Evidence[] = []
    const county = (owner: unknown, source: string, extra: Partial<Evidence> = {}) => { if (str(owner)) all.push(ev({ value: str(owner), source, basis: "county", ...extra })) }
    county(estateRoll.owner, "County assessor roll", { readOn: day(estateRoll.checked_on), url: link(estateRoll.source_url) })
    county(metro.owner, "Metro Nashville parcel file", { readOn: day(metro.checked_on) })
    county(trustee.owner, str(trustee.owner_source) || str(trustee.source) || "County parcel record", { readOn: day(trustee.owner_as_of) ?? day(trustee.checked_on), url: link(trustee.source_url) })
    county(state.owner, "State Comptroller parcel file", { note: str(state.method) === "owner_name" ? "Found by searching the name, so it may be another person with the same name" : null })
    county(knox.owner, "Knox County assessor", { readOn: day(knox.checked_on), url: link(knox.source_url) })
    county(card.owner, "County assessor", { readOn: day(card.read_on), note: "Found by searching the name, so it may be another person with the same name" })
    for (const [k, v] of Object.entries(meta)) if (/^[a-z]+_assessor$/.test(k)) county(obj(v).owner ?? obj(v).owner_name, fieldSource(k), { readOn: day(obj(v).fetched_at ?? obj(v).checked_at) })
    for (const p of prov("owner_name_records")) all.push(ev({ value: str(p.value), source: fieldSource(p.source), basis: COUNTY_FIELD.test(p.source) ? "county" : "not_recorded", readOn: day(p.fetched_at) }))
    const named: Evidence[] = []
    const print = (name: unknown, note: string, basis: ProofBasis = whereBasis) => { if (str(name)) named.push({ ...fromSource(str(name), kept("owner", "listing"), note), basis, excerpt: kept("owner").excerpt ?? textExcerpt(texts, str(name)) }) }
    const NOT_TODAY = "Named in the notice. Not a check of who owns it today"
    print(structured.borrower, NOT_TODAY); print(raw.borrower, NOT_TODAY); print(raw.owner, NOT_TODAY)
    for (const b of Array.isArray(raw.borrowers) ? raw.borrowers.slice(0, 4) : []) print(b, NOT_TODAY)
    print(notice.decedent ?? raw.decedent, "The person who died, as printed. Not a check of who owns it today")
    const value = str(lead.owner_name_records) || all[0]?.value || named[0]?.value || str(lead.full_name)
    const rows = [...all, ...named]
    for (const o of input.others ?? []) if (str(o.owner_name_records)) rows.push(other(o, str(o.owner_name_records), "not_recorded"))
    facts.push(value ? settle("owner", "Owner of record", value, rows, (e) => sameName(e.value, value)) : missing("owner", "Owner of record", "Not on file", "No county record or notice on file names an owner."))
    const f = facts[facts.length - 1]
    if (f.basis === "notice") f.label = "Name in the notice"
  }

  // Property value
  {
    const v = valueFact({ ...lead, property_value_as_of: input.valueAsOf })
    if (!v) facts.push(missing("value", "Property value", "Not valued", "No value is on file."))
    else {
      const estimate = v.estimate, src = pilot?.economics.value ? pilot.economics.valueSource : null
      const main: Evidence = ev({ value: money(v.amount), source: src?.label || (pilot?.economics.value ? NO_SOURCE : fieldSource(lead.property_value_source)), basis: estimate ? "estimate" : "county",
        readOn: v.asOf ?? (src ? src.date : null), url: src?.url ?? (str(trustee.source_url) && num(trustee.value) === v.amount ? link(trustee.source_url) : null), note: v.basis })
      const all: Evidence[] = []
      const add = (n: unknown, source: string, est: boolean, extra: Partial<Evidence> = {}) => { const a = num(n); if (a != null) all.push(ev({ value: money(a), source, basis: est ? "estimate" : "county", note: est ? "An estimate" : null, ...extra })) }
      add(metro.total_appraisal, "Metro Nashville parcel file", false, { readOn: day(metro.checked_on) })
      add(state.appraisal, "State Comptroller parcel file", false, { note: str(state.method) === "owner_name" ? "Found by searching the name, so it may be another property" : null })
      add(trustee.value, str(trustee.source) || "County parcel record", /estimate|divided|assessment/i.test(str(trustee.value_basis)), { readOn: day(trustee.value_as_of), url: link(trustee.source_url), note: str(trustee.value_basis) || null })
      add(estateRoll.value, "County assessor roll", false, { readOn: day(estateRoll.checked_on), url: link(estateRoll.source_url), note: str(estateRoll.value_basis) || null })
      for (const s of input.valueSources ?? []) add(s.value, s.label, s.estimate, { readOn: isoDate(s.asOf) })
      for (const p of prov("property_value")) add(p.value, fieldSource(p.source), !COUNTY_FIELD.test(p.source), { readOn: day(p.fetched_at) })
      for (const o of input.others ?? []) if (num(o.property_value) != null) all.push(other(o, money(o.property_value!), COUNTY_FIELD.test(o.property_value_source ?? "") && !/estimate/.test(o.property_value_source ?? "") ? "county" : "estimate", fieldSource(o.property_value_source)))
      // Within 1 percent is the same figure rounded, not a second opinion.
      const close = (e: Evidence) => Math.abs((num(e.value) ?? 0) - v.amount) <= v.amount * 0.01
      facts.push({ key: "value", label: estimate ? "Estimated value" : "County value", ...main,
        agreeing: unique(all.filter((e) => close(e) && e.source !== main.source)), competing: unique(all.filter((e) => !close(e))) })
    }
  }

  // Loan balance: never better than an estimate
  {
    const signal = obj(meta.mortgage_signal), amortized = obj(meta.mortgage_balance_amortized), rod = obj(meta.rod_lookup)
    const loan = loanFact(lead, { mortgage: { signal, amortized, rod } })
    const lender = loan.lender ? `Lender ${loan.lender}` : null
    const original = loan.original ? `Original loan ${money(loan.original.amount)} (${loan.original.basis}). That is what was borrowed, not what is owed` : null
    const note = [loan.balance?.basis, original, lender].filter(Boolean).join(". ") || null
    if (!loan.balance) facts.push({ ...missing("loan", "Loan balance", "Not on file", note ?? "No loan balance is on file."), source: loan.original ? loan.original.basis : NO_SOURCE })
    else {
      const amount = loan.balance.amount, debt = pilot?.economics.knownDebt.find((d) => d.kind === "mortgage_estimate" && d.amount === amount)
      const from = debt?.source?.label || str(amortized.source_label) || (str(amortized.source) ? fieldSource(str(amortized.source)) : str(signal.source) ? fieldSource(str(signal.source)) : NO_SOURCE)
      const all: Evidence[] = []
      for (const f of ["mortgage_balance", "mortgage_estimate"]) for (const p of prov(f)) if (num(p.value) != null) all.push(ev({ value: money(num(p.value)!), source: fieldSource(p.source), basis: "estimate", readOn: day(p.fetched_at), note: "An estimate, not a payoff" }))
      const close = (e: Evidence) => Math.abs((num(e.value) ?? 0) - amount) <= amount * 0.01
      facts.push({ key: "loan", label: "Estimated loan balance", ...ev({ value: money(amount), source: from, basis: "estimate", readOn: debt?.source?.date ?? day(amortized.computed_at), url: debt?.source?.url ?? null, note }),
        agreeing: unique(all.filter((e) => close(e) && e.source !== from)), competing: unique(all.filter((e) => !close(e))) })
    }
  }

  // Phone. The number is left out entirely while contact is on hold.
  {
    const ten = (v: unknown) => str(v).replace(/\D/g, "").slice(-10)
    const pretty = (d: string) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
    const stored = ten(lead.phone)
    if (input.contactHeld) facts.push(missing("phone", "Phone", "On hold", "Owner contact is on hold for this lead, so no number is shown."))
    else if (stored.length !== 10) facts.push(missing("phone", "Phone", "Not on file", "No phone is on file."))
    else {
      const all: Evidence[] = []
      for (const [k, listKey] of [["batchdata_skip_trace", "all_phones"], ["enformion_skip_trace", "phones"], ["tracerfy_skip_trace", "all_phones"]]) {
        const t = obj(meta[k]), extra = Array.isArray(t[listKey]) ? (t[listKey] as unknown[]) : []
        const nums = [t.primary_phone, ...extra].map((p) => ten(typeof p === "object" ? obj(p).number ?? obj(p).phone : p)).filter((d) => d.length === 10)
        const pick = nums.includes(stored) ? stored : ten(t.primary_phone)
        if (pick.length === 10) all.push(ev({ value: pick, source: FIELD_SOURCE[k], basis: "people_search", readOn: day(t.resolved_at), note: "Matched to the name and address, not confirmed by the owner" }))
      }
      for (const p of prov("phone")) if (ten(p.value).length === 10) all.push(ev({ value: ten(p.value), source: fieldSource(p.source), basis: PEOPLE.test(p.source) ? "people_search" : "not_recorded", readOn: day(p.fetched_at) }))
      const fact = settle("phone", "Phone", pretty(stored), all, (e) => e.value === stored)
      const shown = (e: Evidence) => ({ ...e, value: /^\d{10}$/.test(e.value) ? pretty(e.value) : e.value })
      facts.push({ ...fact, agreeing: fact.agreeing.map(shown), competing: fact.competing.map(shown) })
    }
  }

  // Address, then parcel
  {
    const value = str(lead.property_address)
    const all: Evidence[] = []
    const line = kept("property_address", "listing")
    const print = (a: unknown) => { if (str(a)) all.push(fromSource(str(a), { excerpt: line.excerpt ?? textExcerpt(texts, str(a).split(",")[0]), readOn: line.readOn })) }
    print(structured.address); print(raw.property_address); print(raw.address); print(raw.street); print(fields.address); print(fields["property address"])
    const byName = str(state.method) === "owner_name" || str(obj(raw.owner_match).status) === "matched" || !!str(card.property_address)
    const guess = "Found by searching the owner's name in county records, not printed in the notice. Confirm it is the same person"
    if (str(state.address)) all.push(ev({ value: str(state.address), source: "State Comptroller parcel file", basis: "county", note: str(state.method) === "owner_name" ? guess : null }))
    if (str(card.property_address)) all.push(ev({ value: str(card.property_address), source: "County assessor", basis: "county", readOn: day(card.read_on), note: guess }))
    if (str(trustee.address)) all.push(ev({ value: str(trustee.address), source: str(trustee.source) || "County parcel record", basis: "county", readOn: day(trustee.checked_on), url: link(trustee.source_url) }))
    if (value && !all.some((e) => sameAddress(e.value, value))) {
      const excerpt = (line.excerpt && line.excerpt.toLowerCase().includes(value.split(",")[0].toLowerCase()) ? line.excerpt : null) ?? textExcerpt(texts, value.split(",")[0])
      if (excerpt) all.push(fromSource(value, { excerpt, readOn: line.readOn }))
      else if (staged && !byName) all.push(fromSource(value, { excerpt: null, readOn: null }, "The printed line was not kept"))
    }
    facts.push(value ? settle("address", "Address", value, all, (e) => sameAddress(e.value, value)) : missing("address", "Address", "Not on file", "No property address is on file."))

    const parcels: Evidence[] = []
    const add = (p: unknown, source: string, basis: ProofBasis, extra: Partial<Evidence> = {}) => { if (str(p)) parcels.push(ev({ value: str(p), source, basis, ...extra })) }
    if (pilot?.asset.parcel) add(pilot.asset.parcel, pilot.asset.source?.label || NO_SOURCE, pilot.asset.source ? "county" : "not_recorded", { readOn: pilot.asset.source?.date ?? null, url: pilot.asset.source?.url ?? null, note: pilot.asset.tie || null })
    add(metro.parcel ?? metro.parcel_id, "Metro Nashville parcel file", "county", { readOn: day(metro.checked_on) })
    add(trustee.parcel, str(trustee.source) || "County parcel record", "county", { readOn: day(trustee.checked_on), url: link(trustee.source_url) })
    add(state.parcelid, "State Comptroller parcel file", "county", { note: str(state.method) === "owner_name" ? guess : null })
    add(knox.parcel, "Knox County assessor", "county")
    add(card.parcel, "County assessor", "county", { readOn: day(card.read_on), note: guess })
    const printed = extracted.parcel ?? raw.parcel ?? raw.parcel_id
    if (str(printed)) parcels.push(fromSource(str(printed), { excerpt: textExcerpt(texts, str(printed)), readOn: null }))
    const id = parcels[0]?.value
    const fact = id ? settle("parcel", "Parcel", id, parcels, (e) => sameParcel(e.value, id)) : missing("parcel", "Parcel", "Not on file", "No parcel number is on file.")
    facts.push({ ...fact, competing: fact.competing.map((e) => ({ ...e, note: [e.note, "Offices write parcel numbers differently, so this may be the same parcel"].filter(Boolean).join(". ") })) })
  }
  return facts
}

/** What could not be read, in words. Empty when every read worked. */
export function unread(input: Pick<ProofInput, "meta" | "provenance" | "others">): string[] {
  return [
    input.meta == null ? "Loan and phone source details could not be read, so those sources may be missing here." : "",
    input.provenance == null ? "The field history could not be read, so other figures may be missing here." : "",
    input.others == null ? "Other records of this property could not be checked, so a disagreement may be missing here." : "",
  ].filter(Boolean)
}
