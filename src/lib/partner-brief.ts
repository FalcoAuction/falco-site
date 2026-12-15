// The partner-facing FALCO Property Brief, built from one lead's stored
// fields. Same layout as the hand-built briefs (falco-workspace
// outreach/partner-samples): masthead, five figures, four fact columns, a
// stage line and a source line, on one US Letter page.
//
// Rules this file enforces:
//   - Property facts only. No owner name, phone, email or mailing address is
//     ever written to the brief; the builder does not take those as output
//     fields, and free text copied from the lead is scrubbed of them.
//   - A missing field reads "Not on file". Nothing is hidden or invented.
//   - Every estimate says it is an estimate and states its basis. A stored
//     loan balance is always an estimate, never a payoff.
//   - FALCO's own fee is not on the brief.

import { PILOT_DEBT_LABEL, fullDate, pilotReview, runwayDays, type PilotSource } from "@/lib/pilot-review"

export const NOT_ON_FILE = "Not on file"
export const WITHHELD = "Withheld from this brief"

export type BriefLead = {
  id: string; bot_source: string; staged_at: string | null; property_address: string | null; county: string | null
  property_value: number | null; property_value_source: string | null; property_value_as_of?: string | null
  mortgage_balance: number | null; distress_type: string | null; year_built: number | null
  /** Used only to know an owner is on file and to scrub the name from free text. */
  owner_name_records?: string | null; full_name?: string | null
  raw_payload: Record<string, unknown> | null
}
export type BriefContext = {
  /** Sale date the lead record shows, already null when the lead is on a hold. */
  saleDate: string | null
  /** Set when the lead record holds owner contact or the sale date for review. */
  hold?: string | null
  /** phone_metadata.mortgage_signal / mortgage_balance_amortized / rod_lookup: where a stored loan figure came from. */
  mortgage?: { signal?: unknown; amortized?: unknown; rod?: unknown }
  workflowStatus?: string | null
  routing?: { firmName: string; routedAt: string; outcome: string | null } | null
  now?: Date
}

export type BriefTone = "missing" | "loss" | "estimate"
export type BriefRow = { label: string; value: string; tone?: BriefTone }
export type BriefFigure = { k: string; v: string; s: string; missing: boolean }
export type PartnerBrief = {
  ref: string; prepared: string; street: string; sub: string
  status: { text: string; sub: string; urgent: boolean }
  figures: BriefFigure[]
  sections: { title: string; rows: BriefRow[] }[]
  stage: { label: string; sub: string; done: boolean }[]
  sources: string[]
  notes: string[]
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "")
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}
const money = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US")
// A letter after an apostrophe stays lower case ("Trustee's", not "Trustee'S").
const title = (s: string) => s.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, (_, lead: string, m: string) => lead + m.toUpperCase())
// A pre-foreclosure card describes its asset as the collateral under the deed
// of trust. That says nothing about the property, so the brief leaves Type empty.
const assetKind = (s: string | null | undefined) => (s && !/deed of trust/i.test(s) ? s : "")
const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1)
const clip = (s: string, max = 64) => (s.length > max ? s.slice(0, max - 3).trimEnd() + "..." : s)
const missing = (label: string): BriefRow => ({ label, value: NOT_ON_FILE, tone: "missing" })
const row = (label: string, value: string, tone?: BriefTone): BriefRow => (value ? { label, value: clip(value), ...(tone ? { tone } : {}) } : missing(label))

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g
// Words that sit in owner names but are not a person's name.
const NAME_STOP = new Set(["LLC", "INC", "CORP", "COMPANY", "TRUST", "TRUSTEE", "ESTATE", "BANK", "COUNTY", "CITY", "STATE", "CHURCH",
  "PROPERTIES", "PROPERTY", "HOLDINGS", "INVESTMENTS", "GROUP", "PARTNERS", "REVOCABLE", "LIVING", "FAMILY", "ETAL", "ETUX", "HEIRS", "UNKNOWN", "OWNER"])

/** Removes emails, phone numbers and the owner's name from text copied off the lead. */
export function scrubContact(text: string, names: (string | null | undefined)[] = []): string {
  let out = text.replace(EMAIL, "[withheld]").replace(PHONE, "[withheld]")
  const tokens = new Set<string>()
  for (const name of names) {
    for (const t of String(name ?? "").toUpperCase().split(/[^A-Z']+/)) if (t.length >= 4 && !NAME_STOP.has(t)) tokens.add(t)
  }
  for (const t of tokens) out = out.replace(new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "[owner]")
  return out.replace(/(\[owner\][\s,]*)+/g, "[owner] ").replace(/\s{2,}/g, " ").trim()
}

const COUNTY_SOURCE = /assessor|metro_parcel|comptroller|tpad|parcel|county/i
const ESTIMATE_SOURCE = /estimate|xref|avm|batchdata|attom/i
const LOAN_SOURCE: Record<string, string> = {
  ustitlesearch_rod: "Register of Deeds record", nashville_ledger_extracted: "published notice", hmda_match: "federal mortgage disclosure match",
}

/** Value, its source, and whether it is an estimate. */
export function valueFact(lead: BriefLead, scrub: (s: string) => string = (s) => s): { amount: number; label: string; basis: string; estimate: boolean; asOf: string | null } | null {
  const ec = pilotReview(lead.raw_payload)?.economics
  if (ec?.value != null && ec.value > 0) {
    const basis = scrub(ec.valueBasis || ec.valueSource?.label || "") || "basis not recorded"
    return { amount: ec.value, label: ec.valueIsEstimate ? "Estimated value" : "County value", basis: ec.valueIsEstimate ? `Estimate. ${cap(basis)}` : cap(basis), estimate: ec.valueIsEstimate, asOf: ec.valueSource?.date ?? null }
  }
  const amount = num(lead.property_value)
  if (amount == null) return null
  const source = lead.property_value_source ?? ""
  const asOf = /^\d{4}-\d{2}-\d{2}/.test(lead.property_value_as_of ?? "") ? lead.property_value_as_of!.slice(0, 10) : null
  if (!ESTIMATE_SOURCE.test(source) && COUNTY_SOURCE.test(source)) return { amount, label: "County value", basis: "County assessor appraisal", estimate: false, asOf }
  // An unlabelled value is treated as an estimate: it cannot be shown as a county figure.
  const basis = /assessment_estimate/.test(source) ? "derived from the county tax assessment" : ESTIMATE_SOURCE.test(source) ? "automated value from property data" : "source not recorded"
  return { amount, label: "Estimated value", basis: `Estimate. ${cap(basis)}`, estimate: true, asOf }
}

/** Loan figure with its source. kind "balance" is always an estimate; "original" is the recorded loan amount, not a balance. */
export function loanFact(lead: BriefLead, ctx: Pick<BriefContext, "mortgage"> = {}, scrub: (s: string) => string = (s) => s):
  { balance: { amount: number; basis: string } | null; original: { amount: number; basis: string } | null; lender: string | null } {
  const debts = pilotReview(lead.raw_payload)?.economics.knownDebt ?? []
  const from = (kind: string) => debts.find((d) => d.kind === kind && d.amount != null && d.amount > 0)
  const label = (s: PilotSource | null, note: string) => scrub([s?.label, s?.date ? fullDate(s.date) : "", note].filter(Boolean).join(", "))
  const est = from("mortgage_estimate"), orig = from("mortgage_original")
  const sig = obj(ctx.mortgage?.signal), amort = obj(ctx.mortgage?.amortized), rod = obj(ctx.mortgage?.rod)
  let balance = est ? { amount: est.amount!, basis: `Estimate. ${label(est.source, est.note) || "Basis not recorded"}. Not a payoff` } : null
  const stored = num(lead.mortgage_balance)
  if (!balance && stored != null) {
    const basis = num(amort.current_balance) != null ? "Amortized from the recorded original loan"
      : LOAN_SOURCE[str(sig.source)] ? `From a ${LOAN_SOURCE[str(sig.source)]}` : "Source not recorded"
    balance = { amount: stored, basis: `Estimate. ${basis}. Not a payoff` }
  }
  const origAmount = orig?.amount ?? num(rod.original_principal) ?? num(amort.original_principal) ?? num(sig.amount)
  const original = origAmount != null ? { amount: origAmount, basis: orig ? label(orig.source, orig.note) || "Recorded loan amount" : num(rod.original_principal) != null ? "Register of Deeds record" : "Loan record match" } : null
  const lender = scrub(str(rod.lender) || str(sig.lender)) || null
  return { balance, original, lender }
}

const OPEN_CONVERSATION = ["rpc_made", "auction_booked", "listing_signed", "auction_live", "closed_won"]
const AGREEMENT = ["auction_booked", "listing_signed", "auction_live", "closed_won"]

export function buildPartnerBrief(lead: BriefLead, ctx: BriefContext): PartnerBrief {
  const now = ctx.now ?? new Date()
  const raw = obj(lead.raw_payload)
  const pilot = pilotReview(lead.raw_payload)
  const metro = obj(raw.metro_parcel), roll = obj(raw.comptroller_parcel), lane = obj(raw.property_lane), land = obj(raw.land)
  const names = [lead.owner_name_records, lead.full_name, pilot?.decider.name, str(metro.owner), str(roll.owner), str(land.owner_of_record)]
  const scrub = (s: string) => scrubContact(s, names)
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now)

  // Title block. The address is the property's, never the owner's mailing address.
  const address = (pilot?.asset.address || lead.property_address || "").trim()
  const cut = address.indexOf(",")
  const street = (cut > 0 ? address.slice(0, cut) : address) || "Address not on file"
  const locality = cut > 0 ? address.slice(cut + 1).trim() : ""
  const county = lead.county ? `${title(lead.county.replace(/\s+county$/i, ""))} County` : ""
  const parcel = str(pilot?.asset.parcel) || str(raw.parcel_id) || str(raw.parcel) || str(roll.parcelid) || str(land.parcel_id) || str(metro.parcel_id) || str(metro.apn) || str(metro.parcel)
  const sub = [locality, county || "County not on file", parcel ? `Parcel ${parcel.replace(/\s+/g, " ")}` : "Parcel not on file"].filter(Boolean).join(" · ")

  // Deadline: the reviewed card's deadline, else the sale date the lead record shows.
  const deadline = ctx.hold ? null : ctx.saleDate ?? pilot?.economics.deadline ?? null
  const days = runwayDays(deadline, now)
  const kind = cap(scrub(pilot?.economics.deadline && deadline === pilot.economics.deadline ? pilot.economics.deadlineKind || "Deadline" : "Sale date"))
  const deadlineSource = pilot?.economics.deadline && deadline === pilot.economics.deadline
    ? scrub([pilot.event.source?.label, pilot.event.source?.date ? fullDate(pilot.event.source.date) : ""].filter(Boolean).join(", ")) || "Reviewed public record"
    : `Public notice in FALCO pipeline (${lead.bot_source.replace(/_/g, " ")})`
  const runway = days == null ? "" : days < 0 ? "Date has passed" : days === 0 ? "Today" : `${days} day${days === 1 ? "" : "s"}`
  const status = ctx.hold ? { text: "On hold. Verify before routing", sub: clip(scrub(ctx.hold), 80), urgent: true } : deadline
    ? { text: `${kind} ${fullDate(deadline)}`, sub: runway, urgent: days != null && days >= 0 }
    : { text: "No sale date on file", sub: "No deadline recorded", urgent: false }

  const value = valueFact(lead, scrub)
  const loan = loanFact(lead, ctx, scrub)
  const debts = pilot?.economics.knownDebt ?? []
  const taxes = debts.filter((d) => d.kind === "delinquent_tax" && d.amount != null && d.amount > 0)
  const taxTotal = taxes.reduce((n, d) => n + (d.amount ?? 0), 0)
  const taxAsOf = taxes.map((d) => d.as_of).filter(Boolean).sort().pop() ?? null
  const other = debts.filter((d) => !["delinquent_tax", "mortgage_estimate", "mortgage_original"].includes(d.kind) && d.amount != null && d.amount > 0)
  const equity = value && loan.balance ? value.amount - loan.balance.amount - taxTotal : null
  const equityBasis = `Estimate. Value less estimated loan${taxTotal ? " and taxes owed" : ""}`

  const na = (k: string, s: string): BriefFigure => ({ k, v: NOT_ON_FILE, s, missing: true })
  const figures: BriefFigure[] = [
    value ? { k: value.label, v: money(value.amount), s: clip(value.basis, 44), missing: false } : na("Value", "No value recorded"),
    loan.balance ? { k: "Loan balance", v: money(loan.balance.amount), s: "Estimate, not a payoff", missing: false } : na("Loan balance", "No loan figure recorded"),
    equity != null ? { k: "Equity", v: money(equity), s: clip(equityBasis, 44), missing: false } : na("Equity", "Needs value and loan"),
    taxTotal ? { k: "Taxes owed", v: money(taxTotal), s: taxAsOf ? `As of ${fullDate(taxAsOf)}` : "Date not recorded", missing: false } : na("Taxes owed", "No tax balance recorded"),
    value ? { k: "Buyer's premium", v: money(value.amount * 0.1), s: `${value.estimate ? "Estimate. " : ""}10% at ${value.label.toLowerCase()}`, missing: false } : na("Buyer's premium", "10% of sale price"),
  ]

  const acres = num(lane.acres)
  const sqft = num(raw.sqft) ?? num(raw.living_sqft)
  const beds = num(raw.beds), baths = num(raw.baths)
  const property: BriefRow[] = [
    row("Type", title(scrub(str(metro.land_use) || str(lane.subtype).replace(/_/g, " ") || assetKind(pilot?.asset.description)))),
    row("Year built", lead.year_built ? String(lead.year_built) : ""),
    row("Beds / baths", beds != null || baths != null ? `${beds ?? "?"} / ${baths ?? "?"}` : ""),
    row("Living area", sqft != null ? `${Math.round(sqft).toLocaleString("en-US")} sq ft` : ""),
    row("Lot", acres != null ? `${acres.toFixed(acres < 10 ? 2 : 0)} acres` : ""),
    row("Parcel", parcel),
    row("County", county),
  ]

  const hasOwner = names.some((n) => str(n))
  const spoke = OPEN_CONVERSATION.includes(ctx.workflowStatus ?? "")
  const owner: BriefRow[] = [
    hasOwner ? { label: "Owner of record", value: `On file. ${WITHHELD}` } : missing("Owner of record"),
    row("Decision maker", pilot?.decider.role ? title(scrub(pilot.decider.role)) + (pilot.decider.verified ? ", verified" : ", not yet verified") : ""),
    { label: "Owner contact", value: WITHHELD },
    { label: "Owner conversation", value: spoke ? "FALCO has spoken with the owner" : "Not yet" },
    { label: "Auction agreement", value: AGREEMENT.includes(ctx.workflowStatus ?? "") ? "In progress" : "Not signed" },
  ]

  const debt: BriefRow[] = [
    loan.balance ? { label: "Loan balance", value: money(loan.balance.amount), tone: "estimate" } : missing("Loan balance"),
    loan.balance ? { label: "Balance basis", value: clip(loan.balance.basis, 72), tone: "estimate" } : missing("Balance basis"),
    loan.original ? { label: "Original loan", value: clip(`${money(loan.original.amount)} · ${loan.original.basis}`, 72) } : missing("Original loan"),
    row("Lender", loan.lender ?? ""),
    taxTotal ? { label: "Property tax owed", value: `${money(taxTotal)}${taxAsOf ? ` · as of ${fullDate(taxAsOf)}` : ""}`, tone: "loss" } : missing("Property tax owed"),
    other.length ? { label: "Other liens", value: clip(other.map((d) => `${PILOT_DEBT_LABEL[d.kind] ?? "Other debt"} ${money(d.amount!)}`).join(" · "), 72) } : missing("Other liens"),
    { label: "Payoff", value: "On owner authorization" },
  ]

  const event = scrub(pilot?.event.what || "") || (lead.distress_type ? title(lead.distress_type.replace(/_/g, " ")) : "")
  const distress: BriefRow[] = [
    row("Event", event),
    row("Record status", pilot ? title(pilot.event.status.replace(/_/g, " ")) : ""),
    deadline ? { label: kind, value: fullDate(deadline), tone: "loss" } : missing("Sale date"),
    row("Runway", runway),
    deadline ? { label: "Date source", value: clip(deadlineSource, 72) } : missing("Date source"),
    row("Record checked", pilot?.event.checkedOn ? fullDate(pilot.event.checkedOn) : ""),
    row("Found by FALCO", lead.staged_at ? fullDate(lead.staged_at) : ""),
  ]

  const routed = ctx.routing ?? null
  const stage = [
    { label: "Record on file", sub: lead.staged_at ? fullDate(lead.staged_at) : "Date not on file", done: true },
    { label: "Owner conversation", sub: spoke ? "Held" : "Pending", done: spoke },
    { label: "Routed to partner", sub: routed ? `${routed.firmName}, ${fullDate(routed.routedAt)}` : "Pending", done: !!routed },
    { label: "Auction agreement", sub: AGREEMENT.includes(ctx.workflowStatus ?? "") ? "In progress" : "Pending", done: false },
  ]

  const src = (s: PilotSource | null | undefined) => (s ? scrub(s.label + (s.date ? ` (${fullDate(s.date)})` : "")) : "")
  const sources = [...new Set([
    src(pilot?.event.source), src(pilot?.asset.source), src(pilot?.economics.valueSource), ...debts.map((d) => src(d.source)),
    !pilot?.economics.valueSource && value ? value.basis.replace(/^Estimate\. /, "") + (value.asOf ? ` (${fullDate(value.asOf)})` : "") : "",
    `FALCO pipeline record, ${lead.bot_source.replace(/_/g, " ")}${lead.staged_at ? ` (found ${fullDate(lead.staged_at)})` : ""}`,
  ].filter(Boolean))]

  const notes = [
    "Owner name and contact details are not part of this brief.",
    "Figures marked Estimate are estimates on the stated basis. They are not appraisals, payoffs or title findings.",
    `Fields marked ${NOT_ON_FILE} are not in FALCO's record for this property.`,
  ]

  return { ref: `FAL-${lead.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`, prepared: fullDate(today), street, sub, status, figures,
    sections: [{ title: "Property", rows: property }, { title: "Owner", rows: owner }, { title: "Debt and liens", rows: debt }, { title: "Distress", rows: distress }],
    stage, sources, notes }
}
