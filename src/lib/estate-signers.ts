// Who can sign for an estate's property and who still has to agree, built
// from what is already on the lead. A research checklist, not legal advice.
//
// Tennessee rules behind the checklist, read December 2026 (the FindLaw text
// says current as of January 2, 2024, so read the current code before relying on one):
//   - T.C.A. 31-2-103: real property vests at death in the heirs, or in the
//     will's beneficiaries, unless the will puts it under the personal
//     representative's control. Letters alone do not give power to sell it.
//     codes.findlaw.com/tn/title-31-descent-and-distribution/tn-code-sect-31-2-103/
//   - T.C.A. 30-1-101: nobody may administer an estate until letters are granted.
//     Testamentary means a will; administration means none, except "with the will
//     annexed", whose administrator has the executor's powers (30-1-115).
//   - T.C.A. 30-2-306 and 30-2-310: claims are due four months from the first
//     publication (or 60 days from actual notice where that is later), and in any
//     case 12 months from death. Taxes and some TennCare claims can run longer.
//   - T.C.A. 30-2-402 and following: a court can order land sold to pay debts, with
//     the spouse, heirs and devisees as parties. 35-50-109 and 35-50-110: a will
//     can give the power to sell by reference.
//   - T.C.A. 66-1-107 and Bryant v. Bryant (Tenn. 2017): survivorship between
//     co-owners must be stated in the deed. Spouses holding by the entirety are
//     the exception. So wording that is not printed is never assumed here.
//   - T.C.A. 34-1-116: a minor's share cannot be sold without court approval.
//
// Nothing here lifts the probate contact hold, and nothing here is a contact.

import { probateNotice } from "@/lib/estate-trustee-notices"
import { fullDate } from "@/lib/pilot-review"
import { isoDate } from "@/lib/lead-proof"
import type { StagedLead } from "@/lib/crm-data"

export const HEIRS_KEY = "operator_heirs"
export const HEIRS_MAX = 30
export type SavedHeir = { name: string; relation: string; deceased: boolean; minor: boolean; quote: string }
export type SavedHeirs = { people: SavedHeir[]; source: string; updated_at: string; updated_by: string }

export type Named = { name: string; relation: string; source: string; url: string | null }
export type CheckItem = { key: string; label: string; status: "confirmed" | "open"; finding: string; source: string | null; url: string | null; where: string | null }
export type EstateFile = {
  decedent: string | null; diedOn: string | null; court: string; docket: string | null; identityProblem: string | null
  representatives: Named[]; letters: { type: string | null; date: string | null }; counsel: string[]
  coOwners: { printed: string; source: string; wording: string | null; url: string | null }[]
  others: Named[]; relatives: SavedHeirs | null; checklist: CheckItem[]
  noticeSource: string; noticeUrl: string | null
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const link = (v: unknown): string | null => (/^https?:\/\//i.test(str(v)) ? str(v) : null)
const words = (s: string) => s.replaceAll("_", " ")
const countyTitle = (v: string | null) => str(v).replace(/\s+county$/i, "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())

/** The office that keeps the probate file. Named only for the three counties
 *  checked; elsewhere the usual office is given as the usual one. */
export function probateClerk(county: string | null): string {
  const c = countyTitle(county)
  if (c === "Davidson") return "Davidson County Circuit Court Clerk, Probate Division"
  if (c === "Shelby") return "Shelby County Probate Court Clerk"
  if (c === "Knox") return "Knox County Chancery Court, Probate Division"
  return `${c ? `${c} County` : "The county"} probate clerk (in most Tennessee counties, the Chancery Court Clerk and Master)`
}
const register = (county: string | null) => `${countyTitle(county) ? `${countyTitle(county)} County` : "The county"} Register of Deeds`

export const isEstateLead = (lead: Pick<StagedLead, "distress_type">) => lead.distress_type === "PROBATE"

/** Saved relatives, or null. A malformed value is treated as nothing saved. */
export function savedHeirs(raw: unknown): SavedHeirs | null {
  const h = obj(obj(raw)[HEIRS_KEY])
  if (!Array.isArray(h.people)) return null
  const people = h.people.map(obj).filter((p) => str(p.name)).slice(0, HEIRS_MAX).map((p) => ({
    name: str(p.name), relation: str(p.relation), deceased: p.deceased === true, minor: p.minor === true, quote: str(p.quote) }))
  return { people, source: str(h.source), updated_at: str(h.updated_at), updated_by: str(h.updated_by) }
}

/** Accepted people from the form, cleaned, or the reason they cannot be saved. */
export function cleanHeirs(value: unknown): { people: SavedHeir[] } | { error: string } {
  if (!Array.isArray(value)) return { error: "Nothing to save." }
  if (value.length > HEIRS_MAX) return { error: `At most ${HEIRS_MAX} people can be saved.` }
  const people: SavedHeir[] = []
  for (const row of value.map(obj)) {
    const name = str(row.name), relation = str(row.relation)
    if (name.length < 2 || name.length > 80) return { error: "Each person needs a name of 2 to 80 characters." }
    if (!relation || relation.length > 60) return { error: `Give a relationship of up to 60 characters for ${name}.` }
    // Research only: a number or an email would turn this into a contact list.
    if (/\d{3}/.test(name + relation) || /@/.test(name + relation)) return { error: "Names and relationships only. No phone numbers, addresses or emails." }
    const quote = str(row.quote).slice(0, 90)
    if (people.some((p) => p.name.toLowerCase() === name.toLowerCase() && p.relation.toLowerCase() === relation.toLowerCase())) continue
    people.push({ name, relation, deceased: row.deceased === true, minor: row.minor === true, quote: /\d{3}[-. )]*\d{4}|@/.test(quote) ? "" : quote })
  }
  return { people }
}

const CO_OWNER = /&|\bAND\b|\bET\s*UX\b|\bET\s*VIR\b|\bET\s*AL\b/i
const WORDING: [RegExp, string][] = [
  [/\bJTW?ROS\b|\bJ\/?T\s*W\/?\s*R\/?O\/?S\b|RIGHTS? OF SURVIVORSHIP|\bSURVIVORSHIP\b/i, "survivorship"],
  [/TENAN(?:TS|CY) BY (?:THE )?ENTIRET(?:Y|IES)/i, "tenants by the entirety"], [/TENAN(?:TS|CY) IN COMMON/i, "tenants in common"],
]
const OUTSIDE = /\bLIFE ESTATE\b|\bTRUST(?:EE)?\b|\bREMAINDER\b/i
const AUTHORITY: Record<string, string> = {
  will_power_of_sale: "The will gives the personal representative power of sale", court_order: "A court order covers this property", sole_heir_or_devisee: "The signer is recorded as the only heir or devisee",
}

/** Add months to an ISO day, keeping the last day of a short month. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number)
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10)
}

export function estateFile(lead: StagedLead, today: string): EstateFile | null {
  if (!isEstateLead(lead)) return null
  const raw = obj(lead.raw_payload), court = obj(raw.court_notice), evidence = obj(raw.probate_control_evidence), review = obj(raw.probate_review)
  const bound = probateNotice(lead)
  // A structured notice counts only when its docket ties to this record, as on the rest of the page.
  const trusted = bound ? bound.bound : !Object.keys(court).length
  const printed = names(review.decedent_names_printed)
  const conflict = printed.length > 1 || arr(review.attorney_draft_hold_reasons).includes("conflicting_decedent_names")
  const noticeUrl = link(lead.source_url), published = isoDate(raw.publication_date)
  const noticeSource = `Published notice${published ? `, ${fullDate(published)}` : ""}`
  const n = trusted ? court : {}, flat = bound ? {} : raw   // the older probate reader stored these flat
  const text = [raw.text, raw.body, raw.excerpt].map(str).join(" ")

  const representatives: Named[] = arr(n.representatives).map(obj).filter((r) => str(r.name))
    .map((r) => ({ name: str(r.name), relation: words(str(r.role)) || "role not printed", source: noticeSource, url: noticeUrl }))
  if (!representatives.length && str(flat.personal_representative)) representatives.push({ name: str(flat.personal_representative), relation: "personal representative", source: noticeSource, url: noticeUrl })
  const fileUrl = link(evidence.fiduciary_source)
  for (const f of arr(evidence.fiduciaries).map(obj)) if (str(f.name) && !representatives.some((r) => r.name.toLowerCase() === str(f.name).toLowerCase())) {
    representatives.push({ name: str(f.name), relation: words(str(f.role)) || "role not recorded", source: "Court case parties", url: fileUrl })
  }
  const counsel = trusted ? [...names(obj(n.attorney).names), ...(typeof flat.attorney === "string" ? names([flat.attorney]) : [])].filter((a) => !/\d/.test(a)) : []
  if (!counsel.length && str(evidence.counsel)) counsel.push(str(evidence.counsel))

  const letterType = str(n.letters_type).toLowerCase() || null
  const lettersDate = isoDate(n.letters_date) ?? isoDate(flat.letters_issued)
  const annexed = /will annexed|\bc\.?\s?t\.?\s?a\.?\b/i.test(text)
  const diedOn = isoDate(n.date_of_death) ?? isoDate(flat.date_of_death)
  const docket = (bound ? bound.docket : str(n.docket) || str(flat.docket)) || str(evidence.docket) || null
  const clerk = probateClerk(lead.county), deeds = register(lead.county), at = docket ? `docket ${docket}` : "search by the name of the person who died"

  // The roll's owner line exactly as written. Survivorship is reported only if the line says so.
  const coOwners: EstateFile["coOwners"] = [], rolls: { owner: string; source: string; url: string | null }[] = []
  const roll = (owner: unknown, source: string, url: unknown = null) => { if (str(owner) && !rolls.some((r) => r.owner === str(owner))) rolls.push({ owner: str(owner), source, url: link(url) }) }
  const check = obj(obj(raw.probate_asset_check).roll), parcel = obj(evidence.parcel)
  roll(check.owner, `County assessor roll${isoDate(check.checked_on) ? `, read ${fullDate(isoDate(check.checked_on))}` : ""}`, check.source_url)
  roll(parcel.owner, "County record filed with the court evidence", parcel.source_url)
  roll(obj(raw.metro_parcel).owner, "Metro Nashville parcel file"); roll(obj(raw.comptroller_parcel).owner, "State Comptroller parcel file"); roll(obj(raw.padctn_owner_match).owner, "County assessor")
  for (const r of rolls) if (CO_OWNER.test(r.owner)) coOwners.push({ printed: r.owner, source: r.source, url: r.url, wording: WORDING.find(([re]) => re.test(r.owner))?.[1] ?? null })
  const outside = rolls.find((r) => OUTSIDE.test(r.owner))

  const others: Named[] = []
  const pp = obj(raw.personal_property), controller = str(pp.controller)
  if (trusted && controller && !representatives.some((r) => r.name.toLowerCase() === controller.toLowerCase()) && !counsel.some((c) => c.toLowerCase() === controller.toLowerCase())) others.push({ name: controller, relation: "listed as controlling the estate's contents", source: "Personal property review", url: null })

  const relatives = savedHeirs(raw)
  const authority = obj(evidence.authority), order = obj(evidence.order)
  const authorityKind = AUTHORITY[str(authority.kind)] && link(authority.source) ? str(authority.kind) : link(order.source) ? "court_order" : ""
  const authorityUrl = str(authority.kind) === authorityKind ? link(authority.source) : link(order.source)
  const sole = authorityKind === "sole_heir_or_devisee"

  const item = (key: string, label: string, confirmed: boolean, finding: string, where: string | null, source: string | null = null, url: string | null = null): CheckItem =>
    ({ key, label, status: confirmed ? "confirmed" : "open", finding, source, url, where })
  const lettersPrinted = trusted && !conflict && representatives.some((r) => r.source === noticeSource) && !!(letterType || lettersDate)
  const willPrinted = trusted && !conflict && (letterType === "testamentary" || annexed)
  const bar = diedOn ? addMonths(diedOn, 12) : null, four = published ? addMonths(published, 4) : null
  const minors = relatives?.people.filter((p) => p.minor && !p.deceased).length ?? 0
  const living = relatives?.people.filter((p) => !p.deceased).length ?? 0

  const checklist: CheckItem[] = [
    item("letters", "Letters issued", lettersPrinted,
      lettersPrinted ? `The notice says letters${letterType ? ` ${letterType === "administration" ? "of administration" : letterType === "authority" ? "of authority" : letterType}` : ""} were issued${lettersDate ? ` ${fullDate(lettersDate)}` : ""}. Letters can be revoked, so a buyer will want a current certified copy.`
        : /small estate/i.test(text) ? "The notice mentions a small estate. Small estates do not issue letters." : "No printed letters are tied to this record.",
      `${clerk}, ${at}: certified letters`, lettersPrinted ? noticeSource : null, lettersPrinted ? noticeUrl : null),
    item("will", "Will or no will", willPrinted,
      willPrinted ? (annexed && letterType !== "testamentary" ? "The notice says the will is annexed, so there is a will." : "Letters testamentary mean a will was admitted.")
        : letterType === "administration" ? "Letters of administration point to no will, but notices often leave out \"with the will annexed\"." : "Nothing on file says whether there is a will.",
      `${clerk}, ${at}: the will and the order admitting it, or the petition for administration`, willPrinted ? noticeSource : null, willPrinted ? noticeUrl : null),
    item("control", "Real property under the executor's control", authorityKind === "will_power_of_sale" || authorityKind === "court_order",
      authorityKind === "court_order" ? `A court order is on file${isoDate(order.date) ? `, entered ${fullDate(isoDate(order.date))}` : ""}${str(order.summary) || str(authority.summary) ? `: ${(str(order.summary) || str(authority.summary)).slice(0, 200)}` : ""}. Read it for its scope and any approval still needed.`
        : authorityKind && !sole ? `${AUTHORITY[authorityKind]}.` : "Not shown by any record on file. In Tennessee land passes to the heirs or the people named in the will at death, unless the will puts it under the executor's control or a court orders a sale.",
      `${clerk}, ${at}: the will's wording on real property and power of sale, and any petition or order to sell`, authorityKind && !sole ? "Court file" : null, authorityKind && !sole ? authorityUrl : null),
    item("claims", "Creditor claim window", !!bar && bar < today && trusted && !conflict,
      bar && bar < today && trusted ? `Twelve months from the printed date of death ended ${fullDate(bar)}. Claims filed in time, taxes and some TennCare claims can still be owed.`
        : [bar && trusted ? `The outside limit is ${fullDate(bar)}, twelve months from the printed date of death.` : "The date of death is not on file, so the outside limit is unknown.",
          four ? `Four months from the printing we read is ${fullDate(four)}. An earlier first printing would make it sooner.` : ""].filter(Boolean).join(" "),
      `${clerk}, ${at}: first publication date, claims filed, and the TennCare release`, bar && bar < today && trusted && !conflict ? `Worked out from the date of death in the ${noticeSource.toLowerCase()}` : null, bar && bar < today && trusted && !conflict ? noticeUrl : null),
    item("heirs", "Other heirs or people named in the will", sole,
      sole ? `${AUTHORITY.sole_heir_or_devisee}.`
        : `${living ? `${living} living ${living === 1 ? "relative was" : "relatives were"} accepted from an obituary. An obituary is a lead, not proof of who inherits.` : "No list of heirs is on file."}${minors ? ` ${minors === 1 ? "One is" : `${minors} are`} marked under 18: a minor's share needs court approval to sell.` : ""}`,
      `${clerk}, ${at}: heirs listed in the petition, or the people named in the will. ${deeds}: any affidavit of heirship`, sole ? "Court file" : null, sole ? authorityUrl : null),
    item("co_owners", "Co-owner signatures", false,
      coOwners.length ? `The roll names more than one owner. ${coOwners.some((c) => c.wording) ? `It prints ${coOwners.map((c) => c.wording).filter(Boolean).join(", ")}. Confirm it in the deed.` : "It does not say how they hold title, so survivorship cannot be assumed."}`
        : outside ? "The roll mentions a trust, trustee or life estate, so the property may pass outside the estate." : rolls.length ? "The roll shows one owner. The roll is not title, so the deed still has to be read." : "No county owner record is on file for the property.",
      `${deeds}: the last recorded deed, for every owner and any survivorship wording`),
  ]
  return {
    decedent: (bound ? bound.decedent : str(n.decedent) || str(flat.decedent)) || (!bound && !conflict ? str(lead.full_name) || null : null), diedOn: trusted ? diedOn : null,
    court: clerk, docket, representatives, letters: { type: trusted ? letterType : null, date: trusted ? lettersDate : null }, counsel, coOwners, others, relatives, checklist, noticeSource, noticeUrl,
    identityProblem: conflict ? `The notice prints more than one name for the person who died${printed.length > 1 ? `: ${printed.join(" / ")}` : ""}. Settle that at the clerk first.`
      : !trusted ? "The court details on file do not tie to this record's docket, so they are left out." : null,
  }
}
function names(v: unknown): string[] { return arr(v).map(str).filter(Boolean) }
