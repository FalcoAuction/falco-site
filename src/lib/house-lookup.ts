// "Is my house on a published foreclosure sale list?" The rules, with no
// database in them, so every branch is tested (tests/house-lookup.test.cjs).
//
// The page answers anyone who types an address, so it says as little as it
// can and only what a published notice already says:
//   - exact match on the normalized address and county, never a near one;
//   - only foreclosure sale notices from a newspaper or a trustee's own list;
//   - only a sale date the CRM would itself show. One held, stale or disputed
//     record of the house and the answer is the plain "not found" sentence;
//   - the answer is built here from four facts. No stored text is passed on.

import { propertyKey } from "@/lib/same-property"
import { trusteeNoticeHold } from "@/lib/trustee-notice"

/** The switch. Anything but exactly "1" is off. */
export const houseLookupEnabled = () => process.env.FALCO_HOUSE_LOOKUP_ENABLED === "1"

export const TN_COUNTIES = ["Anderson", "Bedford", "Benton", "Bledsoe", "Blount", "Bradley", "Campbell", "Cannon", "Carroll", "Carter", "Cheatham", "Chester", "Claiborne", "Clay", "Cocke",
  "Coffee", "Crockett", "Cumberland", "Davidson", "Decatur", "DeKalb", "Dickson", "Dyer", "Fayette", "Fentress", "Franklin", "Gibson", "Giles", "Grainger", "Greene", "Grundy", "Hamblen",
  "Hamilton", "Hancock", "Hardeman", "Hardin", "Hawkins", "Haywood", "Henderson", "Henry", "Hickman", "Houston", "Humphreys", "Jackson", "Jefferson", "Johnson", "Knox", "Lake", "Lauderdale",
  "Lawrence", "Lewis", "Lincoln", "Loudon", "Macon", "Madison", "Marion", "Marshall", "Maury", "McMinn", "McNairy", "Meigs", "Monroe", "Montgomery", "Moore", "Morgan", "Obion", "Overton",
  "Perry", "Pickett", "Polk", "Putnam", "Rhea", "Roane", "Robertson", "Rutherford", "Scott", "Sequatchie", "Sevier", "Shelby", "Smith", "Stewart", "Sullivan", "Sumner", "Tipton", "Trousdale",
  "Unicoi", "Union", "Van Buren", "Warren", "Washington", "Wayne", "Weakley", "White", "Williamson", "Wilson"] as const

export type SourceKind = "newspaper" | "trustee_list"
/** The only staging sources read: published foreclosure sale notices. A new
 *  source is not shown until it is added here. Deeds, lis pendens, probate,
 *  tax, bankruptcy, code cases and research-only sources are never listed. */
export const NOTICE_SOURCES: Record<string, SourceKind> = {
  nashville_ledger: "newspaper", memphis_daily_news: "newspaper", hamilton_county_herald: "newspaper", main_street_media: "newspaper", tn_public_notice: "newspaper",
  mackie_wolf_trustee: "trustee_list", rubin_lublin_trustee: "trustee_list", brock_scott_trustee: "trustee_list",
}
// A newspaper source also stages estate notices; the type keeps them out.
const NOTICE_TYPES = new Set(["PRE_FORECLOSURE", "PREFORECLOSURE", "TRUSTEE_NOTICE", "FORECLOSURE"])
const SOURCE_WORDS: Record<SourceKind, string> = { newspaper: "a newspaper legal notice", trustee_list: "the trustee's published sale list" }
/** A date further out than this is a misread, not a sale. */
const MAX_DAYS_AHEAD = 365

export type Query = { key: string; number: string; county: string }
export type Answer = { found: boolean; saleDate: string | null; county: string | null; source: SourceKind | null; message: string }

/** One sentence for "no notice", "held back" and "the records disagree". */
export const NOT_FOUND = "We did not find a published foreclosure sale notice for that address in the public lists we read. That does not mean there is no sale. We read public lists and can miss one. Your lender's notice is what counts."
export const UNAVAILABLE = "The check is not available right now. Try again later. Your lender's notice is what counts."
export const BAD_ADDRESS = "Enter the house number and street, like 123 Main St, and pick the county."

/** The address and county as the stored records are compared, or null. The
 *  county must be picked from the list, and the address needs a house number
 *  and a street: a street alone, a city or a wildcard is never looked up. */
export function parseQuery(address: unknown, county: unknown): Query | null {
  if (typeof address !== "string" || typeof county !== "string" || address.length > 160 || /[%*_\\]/.test(address)) return null
  const named = TN_COUNTIES.find((c) => c.toLowerCase() === county.trim().toLowerCase().replace(/\s+county$/, ""))
  const key = named ? propertyKey(address, named) : null
  if (!named || !key) return null
  return { key, number: key.split(" ")[0], county: named }
}

/** A staged record, in the few fields the answer needs. */
export type NoticeRow = { id: string; bot_source: string | null; distress_type: string | null; staging_status: string | null; property_address: string | null; county: string | null
  trustee_sale_date: string | null; pipeline_lead_key: string | null; sale_status: unknown; notice_review: unknown }
/** The CRM's own computed holds on a staged record. */
export type HoldRow = { id: string; mackie_notice_hold: string | null; herald_elapsed_sale_date: string | null }
/** The promoted copy of a record: its review flags can be newer. */
export type PromotedRow = { pipeline_lead_key: string | null; trustee_sale_date: string | null; sale_status: unknown; notice_review: unknown }

const day = (v: string | null) => (/^\d{4}-\d{2}-\d{2}/.test(v ?? "") ? (v as string).slice(0, 10) : null)
const flags = (r: { sale_status: unknown; notice_review: unknown }) => ({ sale_status: r.sale_status, trustee_notice_review: r.notice_review })

/** The foreclosure notice records of exactly this house, rejected ones left out. */
export function noticesOf(query: Query, rows: NoticeRow[]): NoticeRow[] {
  return rows.filter((r) => (r.bot_source ?? "") in NOTICE_SOURCES && NOTICE_TYPES.has((r.distress_type ?? "").toUpperCase()) && r.staging_status !== "rejected"
    && propertyKey(r.property_address, r.county) === query.key)
}

/** The sale date to show and where it was published, or null. Null whenever
 *  any notice record of the house is held by the CRM (stale, cancelled, ran,
 *  reinstated, elapsed, under review), its hold could not be read, its
 *  promoted copy gives another date, or the records give different dates. */
export function showable(notices: NoticeRow[], holds: HoldRow[], promoted: PromotedRow[], today: string): { saleDate: string; source: SourceKind } | null {
  const holdOf = new Map(holds.map((h) => [h.id, h]))
  for (const n of notices) {
    const hold = holdOf.get(n.id)
    if (!hold || hold.mackie_notice_hold || hold.herald_elapsed_sale_date || trusteeNoticeHold(flags(n))) return null
    for (const p of promoted) {
      if (!n.pipeline_lead_key || p.pipeline_lead_key !== n.pipeline_lead_key) continue
      if (trusteeNoticeHold(flags(p)) || (day(p.trustee_sale_date) && day(p.trustee_sale_date) !== day(n.trustee_sale_date))) return null
    }
  }
  const last = new Date(Date.parse(`${today}T00:00:00Z`) + MAX_DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10)
  const coming = notices.filter((n) => { const d = day(n.trustee_sale_date); return d !== null && d >= today && d <= last })
  const dates = new Set(coming.map((n) => day(n.trustee_sale_date)))
  if (dates.size !== 1) return null
  return { saleDate: [...dates][0] as string, source: coming.some((n) => NOTICE_SOURCES[n.bot_source ?? ""] === "trustee_list") ? "trustee_list" : "newspaper" }
}

const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })

/** The whole public answer. Nothing from a stored record reaches it but the
 *  sale date; the county is the one the visitor picked. */
export function answer(query: Query, shown: { saleDate: string; source: SourceKind } | null): Answer {
  if (!shown) return { found: false, saleDate: null, county: null, source: null, message: NOT_FOUND }
  return { found: true, saleDate: shown.saleDate, county: query.county, source: shown.source,
    message: `A foreclosure sale notice naming this address was published in ${SOURCE_WORDS[shown.source]}. The sale date it gives is ${longDate(shown.saleDate)}, in ${query.county} County. Sale dates can change. Your notice and your lender are the authority.` }
}
