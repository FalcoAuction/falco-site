// Auction firm scoreboard: one comparable row per firm from the deed-checked
// track record (track-record.json). Pure: no imports, no data loading, so the
// pages and the tests feed it the firms they have.
//
// The yardstick is the recorded deed price as a share of the county's
// appraised value. That appraisal is the county's CURRENT one, not the value
// on the auction date (track-record.json meta.method), so the number compares
// firms with each other and is not what a seller will net. Nothing here is
// estimated: a sale with no usable appraisal is counted as a sale and left out
// of the comparison, and a firm with nothing to compare shows no number.

// ---- The rules, all in one place -------------------------------------------

// Sample size is the number of sales that could be compared (a recorded price
// and a county appraisal above $0), because that is what the median rests on.
export const MIN_SALES_TO_RANK = 5 // under this: listed, never ranked
export const SOLID_SALES = 15 // this many or more: "solid"; in between: "thin"
// The middle half needs at least this many sales; below it the two ends would
// just be the same one or two sales repeated.
export const MIN_SALES_FOR_MIDDLE_HALF = 4
// FALCO routes houses, and land and commercial sales run at a different share
// of county appraisal, so the board ranks on houses and shows every type beside it.
export const SCOREBOARD_TYPE = "residential"

export const WEAKNESS =
  "Each price is compared with the county's current appraisal, not the value on the auction date, so this compares firms with each other and does not say what a seller will net."
export const RULES =
  `Houses only, ranked by the median recorded price as a share of the county's appraisal. Under ${MIN_SALES_TO_RANK} sales is too few to rank, ${MIN_SALES_TO_RANK} to ${SOLID_SALES - 1} is thin, ${SOLID_SALES} or more is solid.`

// ---- Types -----------------------------------------------------------------

export type ScoreSale = {
  auction_date?: string | null
  county?: string | null
  type?: string | null
  deed_price?: number | null
  /** The firm's own published figure for the sale. Read only by premium-basis.ts. */
  published_result?: number | null
  appraised_value?: number | null
  days?: number | null
}
export type ScoreFirm = { slug: string; name: string; trackRecord?: { sales: ScoreSale[] } | null }

export type Confidence = "solid" | "thin" | "too few to rank" | "no sales"

export type FirmStats = {
  sales: number // deed-checked sales in the slice
  compared: number // of those, sales with a usable price and appraisal
  median: number | null // recorded price / county appraisal, 0.9 = 90%
  q1: number | null // 25th percentile, null under MIN_SALES_FOR_MIDDLE_HALF
  q3: number | null // 75th percentile
  medianDays: number | null // auction to deed
  from: string | null // earliest auction date in the slice
  to: string | null
  confidence: Confidence
}
export type ScoreRow = FirmStats & {
  slug: string
  name: string
  rank: number | null // null = not ranked
  tied: boolean // shares its rank with another firm
  all: FirmStats // the same firm over every property type in the filter
}
export type ScoreFilter = { type?: string | null; county?: string | null; minAppraised?: number | null; maxAppraised?: number | null }

// ---- Statistics ------------------------------------------------------------

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

// Percentile by straight-line interpolation between the two nearest sales
// (the spreadsheet PERCENTILE method). p is 0 to 1. Empty list -> null.
export function percentile(values: number[], p: number): number | null {
  const a = values.filter(finite).sort((x, y) => x - y)
  if (!a.length) return null
  const at = (a.length - 1) * Math.min(1, Math.max(0, p))
  const lo = Math.floor(at)
  const hi = Math.min(lo + 1, a.length - 1)
  return a[lo] + (a[hi] - a[lo]) * (at - lo)
}
export const median = (values: number[]) => percentile(values, 0.5)

// Recorded price as a share of county appraisal, or null when either side is
// missing, zero or negative. Never a guess.
export function priceToAppraisal(s: ScoreSale): number | null {
  if (!finite(s.deed_price) || !finite(s.appraised_value)) return null
  if (s.deed_price <= 0 || s.appraised_value <= 0) return null
  return s.deed_price / s.appraised_value
}

export function confidenceFor(compared: number): Confidence {
  if (compared <= 0) return "no sales"
  if (compared < MIN_SALES_TO_RANK) return "too few to rank"
  return compared < SOLID_SALES ? "thin" : "solid"
}

const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

// `premium` (0.1 = 10%) is taken out of each price first. It is passed only
// when ranked firms record prices on different bases (premium-basis.ts).
export function statsFor(sales: ScoreSale[], premium = 0): FirmStats {
  const ratios = sales.map(priceToAppraisal).filter(finite).map((r) => r / (1 + premium))
  const dates = sales.map((s) => isoDay(s.auction_date)).filter((d): d is string => !!d).sort()
  const middle = ratios.length >= MIN_SALES_FOR_MIDDLE_HALF
  return {
    sales: sales.length,
    compared: ratios.length,
    median: median(ratios),
    q1: middle ? percentile(ratios, 0.25) : null,
    q3: middle ? percentile(ratios, 0.75) : null,
    medianDays: median(sales.map((s) => s.days).filter(finite)),
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    // A firm with sales but nothing to compare them with is still "too few to
    // rank", not "no sales".
    confidence: ratios.length ? confidenceFor(ratios.length) : sales.length ? "too few to rank" : "no sales",
  }
}

// "Davidson County", "davidson " and "DAVIDSON" are one county.
export const countyKey = (c: string | null | undefined) => (c ?? "").toLowerCase().replace(/\bcounty\b/g, "").replace(/[^a-z]/g, "")

function inFilter(s: ScoreSale, f: ScoreFilter, withType: boolean): boolean {
  if (withType && f.type && s.type !== f.type) return false
  if (f.county && countyKey(s.county) !== countyKey(f.county)) return false
  if (f.minAppraised != null || f.maxAppraised != null) {
    // A price band is a band of county appraisal (what is known before a
    // sale), never of the sale price, which would pick winners after the fact.
    if (!finite(s.appraised_value) || s.appraised_value <= 0) return false
    if (f.minAppraised != null && s.appraised_value < f.minAppraised) return false
    if (f.maxAppraised != null && s.appraised_value > f.maxAppraised) return false
  }
  return true
}

// ---- The board -------------------------------------------------------------

// One row per firm, best first.
//   1. Firms with MIN_SALES_TO_RANK or more compared sales are ranked by median,
//      highest first, solid samples before thin ones. Equal medians in the
//      same group share a rank (1, 1, 3) and are marked tied.
//   2. Firms with fewer follow, unranked, most sales first. They are never
//      placed above a ranked firm, whatever their median says.
//   3. Firms with no deed-checked sales come last, in the order given.
export function buildScoreboard(firms: ScoreFirm[], filter: ScoreFilter = {}, premiums: Record<string, number> = {}): ScoreRow[] {
  const rows = firms.map((f, order) => {
    const sales = f.trackRecord?.sales ?? []
    const stats = statsFor(sales.filter((s) => inFilter(s, filter, true)), premiums[f.slug] ?? 0)
    const all = statsFor(sales.filter((s) => inFilter(s, filter, false)), premiums[f.slug] ?? 0)
    return { slug: f.slug, name: f.name, ...stats, all, rank: null as number | null, tied: false, order }
  })
  const ranked = rows.filter((r) => r.compared >= MIN_SALES_TO_RANK && r.median != null)
    // A solid sample always sorts above a thin one: a handful of sales must not outrank a hundred.
    .sort((a, b) => Number(b.compared >= SOLID_SALES) - Number(a.compared >= SOLID_SALES) || (b.median as number) - (a.median as number) || b.compared - a.compared || a.order - b.order)
  ranked.forEach((r, i) => {
    const prev = ranked[i - 1]
    r.rank = prev && prev.median === r.median && (prev.compared >= SOLID_SALES) === (r.compared >= SOLID_SALES) ? prev.rank : i + 1
  })
  for (const r of ranked) r.tied = ranked.some((o) => o !== r && o.rank === r.rank)
  const rest = rows.filter((r) => !ranked.includes(r))
    .sort((a, b) => b.compared - a.compared || b.sales - a.sales || b.all.sales - a.all.sales || a.order - b.order)
  return [...ranked, ...rest].map((row) => {
    const r: ScoreRow & { order?: number } = { ...row }
    delete r.order
    return r
  })
}

// ---- For other features (not wired into routing) ---------------------------

export type CountyComparison = {
  county: string
  band: { min: number | null; max: number | null } | null
  // Only firms with at least one deed-checked sale in the county (and band).
  firms: ScoreRow[]
  // Firms with a real sample there, best first. Empty is the common answer.
  ranked: ScoreRow[]
  // True only when two or more firms have a real sample, so there is
  // something to compare.
  comparable: boolean
  note: string
}

// Which firms have a real sample in one county (optionally inside a band of
// county appraisal), and how they compare. Honest about thin data: with fewer
// than two ranked firms it says there is no comparison rather than naming a
// winner. Callers must show `note`; do not route on `ranked[0]` alone.
export function compareFirmsInCounty(firms: ScoreFirm[], county: string, band?: { min?: number | null; max?: number | null } | null, type: string | null = SCOREBOARD_TYPE): CountyComparison {
  const min = band?.min ?? null, max = band?.max ?? null
  const rows = buildScoreboard(firms, { type, county, minAppraised: min, maxAppraised: max }).filter((r) => r.sales > 0)
  const ranked = rows.filter((r) => r.rank != null)
  const where = county.trim().replace(/\s+county$/i, "") + " County"
  const thin = ranked.filter((r) => r.confidence === "thin").length
  const note = !rows.length ? `No firm has a deed-checked sale in ${where} in this data.`
    : !ranked.length ? `No firm has ${MIN_SALES_TO_RANK} or more comparable sales in ${where}, so there is nothing to rank.`
    : ranked.length === 1 ? `Only ${ranked[0].name} has ${MIN_SALES_TO_RANK} or more comparable sales in ${where}, so there is no firm to compare it with.`
    : `${ranked.length} firms have ${MIN_SALES_TO_RANK} or more comparable sales in ${where}` + (thin ? `; ${thin} of those samples ${thin === 1 ? "is" : "are"} thin (under ${SOLID_SALES} sales).` : ".")
  return { county: where, band: band ? { min, max } : null, firms: rows, ranked, comparable: ranked.length >= 2, note }
}

// ---- Wording shared by the board and the firm page --------------------------

export const pct = (v: number | null) => (v == null ? "" : Math.round(v * 100) + "%")
export const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th")

// One plain line saying where a firm stands on the board.
export function standingLine(rows: ScoreRow[], slug: string): string | null {
  const r = rows.find((x) => x.slug === slug)
  if (!r) return null
  const ranked = rows.filter((x) => x.rank != null).length
  const s = (n: number) => `${n} house sale${n === 1 ? "" : "s"}`
  if (r.rank != null) {
    const place = ranked === 1 ? "The only firm with enough house sales to rank" : `${r.tied ? "Tied for " : ""}${ordinal(r.rank)} of ${ranked} ranked firms`
    return `${place}: houses sold for a median ${pct(r.median)} of the county's appraisal over ${s(r.compared)} (${r.confidence} sample).`
  }
  if (r.compared > 0) return `Not ranked: ${s(r.compared)} checked against a deed, too few to rank (under ${MIN_SALES_TO_RANK}). Median ${pct(r.median)} of the county's appraisal.`
  if (r.all.sales > 0) return `Not ranked: no house sales that can be compared. ${r.all.sales} deed-checked sale${r.all.sales === 1 ? "" : "s"} of other property types.`
  return "Not ranked: no deed-checked sales yet."
}
