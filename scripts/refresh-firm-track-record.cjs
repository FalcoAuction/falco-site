#!/usr/bin/env node
/* Rebuild src/lib/auction-firms/track-record.json from a track record CSV.
 *
 * Run:
 *   node scripts/refresh-firm-track-record.cjs <path-to-csv> --check   # validate and report, write nothing
 *   node scripts/refresh-firm-track-record.cjs <path-to-csv>           # write the JSON
 *
 * The CSV is the format of falco-workspace/partners/track_record_sales.csv:
 * one row per auction that was checked against county records, with
 * in_summary = yes on the rows that count as a deed-checked sale.
 *
 * Why a local script: the first track record was built by hand on 2026-11-30.
 * This repeats that step from a file already on disk so the numbers on
 * /crm/firms can be refreshed and reviewed as a git diff. It reads one file
 * and writes one file. It does not open any website or database.
 *
 * Safety:
 *   - every row is validated; one bad row refuses the whole file
 *   - a file that would cut any firm's deed-checked sales by more than half is
 *     refused unless --allow-shrink is given (a truncated export looks like this)
 *   - a firm that is in the JSON today must still be in the CSV, because
 *     src/lib/auction-firms/index.ts reads each firm by name
 *
 * Options:
 *   --check              validate and print the summary only
 *   --allow-shrink       accept a firm losing more than half of its sales
 *   --built-on=YYYY-MM-DD  date to stamp on each firm (default: today)
 *   --out=<path>         write somewhere else (used by the tests)
 *
 * Auction terms (optional). The CSV may end with two more columns:
 *   terms_text      the buyer's premium wording copied from that auction's own
 *                   listing or terms page (terms only: no names, no addresses)
 *   terms_read_on   the day it was copied, YYYY-MM-DD
 * Where both are filled in, src/lib/auction-firms/premium-terms.ts reads the
 * text and the sale gains stated_premium_pct, stated_price_basis,
 * stated_terms_phrase and stated_terms_read_on. Only what the text states
 * outright is kept, and only the short matched phrase, never the whole text.
 * A file without the two columns builds exactly what it built before.
 */

const fs = require("node:fs")
const path = require("node:path")

const DEFAULT_OUT = path.join(__dirname, "..", "src", "lib", "auction-firms", "track-record.json")

// CSV firm name -> slug in src/lib/auction-firms/index.ts. A new firm needs a
// line here and an entry in index.ts; an unknown name refuses the file so a
// typo never becomes a new firm.
const FIRM_SLUGS = {
  "Parks Auction & Realty": "parks",
  "McLemore Auction Company": "mclemore",
  "Homes by Huber": "homes-by-huber",
}

const COLUMNS = [
  "firm", "auction_date", "auction_title", "address", "county", "property_type", "property_type_note",
  "match_status", "recorded_sale_price", "deed_date", "days_auction_to_deed", "deed_reference",
  "deed_instrument_or_qualification", "parcel_id", "parcel_land_use", "appraised_value", "price_to_appraisal",
  "published_result", "price_check", "confidence", "in_summary", "multi_tract_or_multi_parcel", "listing_url",
  "deed_source", "deed_source_url",
]
// Optional, and only ever together, after the columns above.
const TERMS_COLUMNS = ["terms_text", "terms_read_on"]
// The one reader of terms text, shared with the site. Loaded only when a file
// carries terms, so a plain refresh needs nothing but this script.
let termsReader = null
function readTerms(text, readOn) {
  if (!termsReader) {
    const ts = require("typescript")
    const file = path.join(__dirname, "..", "src", "lib", "auction-firms", "premium-terms.ts")
    const mod = { exports: {} }
    new Function("exports", "require", "module", ts.transpileModule(fs.readFileSync(file, "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod.exports, require, mod)
    termsReader = mod.exports.statedSaleTerms
  }
  return termsReader(text, readOn)
}
const TYPES = ["residential", "land", "commercial", "other"]
const MATCHED = "deed matched"
// The method in track-record.json meta: a deed from 3 days before to 150 days
// after the auction.
const MIN_DAYS = -3
const MAX_DAYS = 150
const SHRINK_LIMIT = 0.5

// Quoted fields may hold commas, quotes ("") and line breaks.
function parseCsv(text) {
  const rows = []
  let row = [], field = "", quoted = false
  const src = text.replace(/^\uFEFF/, "")
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { field += '"'; i++ } else quoted = false }
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ",") { row.push(field); field = "" }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = "" }
    else if (c !== "\r") field += c
  }
  if (quoted) throw new Error("the file ends inside a quoted field")
  if (field !== "" || row.length) { row.push(field); rows.push(row) }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""))
}

function isDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + "T00:00:00Z")
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
const dayNumber = (s) => Math.round(new Date(s + "T00:00:00Z").getTime() / 86400000)

// A plain number with no currency sign or thousands commas. Anything else is
// a bad cell, not something to guess at.
function num(s) {
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
}

function median(xs) {
  const a = [...xs].sort((p, q) => p - q)
  if (!a.length) return null
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

// Count by key, largest first; ties keep the order they first appear in.
function tally(keys) {
  const m = new Map()
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
}

function validateRow(r, line, errors) {
  const bad = (msg) => errors.push(`line ${line}: ${msg}`)
  if (!(r.firm in FIRM_SLUGS)) bad(`unknown firm "${r.firm}"`)
  if (!isDate(r.auction_date)) bad(`auction_date "${r.auction_date}" is not a real YYYY-MM-DD date`)
  if (!TYPES.includes(r.property_type)) bad(`property_type "${r.property_type}" is not one of ${TYPES.join(", ")}`)
  if (!r.match_status) bad("match_status is blank")
  if (r.in_summary !== "yes" && r.in_summary !== "no") bad(`in_summary "${r.in_summary}" must be yes or no`)
  // Terms need the day they were read, and a day with no terms is a slip.
  if (r.terms_text && !isDate(r.terms_read_on ?? "")) bad(`terms_text is filled in but terms_read_on "${r.terms_read_on ?? ""}" is not a real YYYY-MM-DD date`)
  if (!r.terms_text && r.terms_read_on) bad("terms_read_on is filled in but terms_text is blank")
  if (r.in_summary !== "yes") return

  // Rows that count as a sale carry every number the pages show.
  if (r.match_status !== MATCHED) bad(`counted as a sale but match_status is "${r.match_status}"`)
  if (!r.address.trim()) bad("counted as a sale but address is blank")
  if (!r.county.trim()) bad("counted as a sale but county is blank")
  const price = num(r.recorded_sale_price)
  if (!(price > 0)) bad(`recorded_sale_price "${r.recorded_sale_price}" must be a number above 0`)
  if (!isDate(r.deed_date)) bad(`deed_date "${r.deed_date}" is not a real YYYY-MM-DD date`)
  const days = num(r.days_auction_to_deed)
  if (!Number.isInteger(days)) bad(`days_auction_to_deed "${r.days_auction_to_deed}" must be a whole number`)
  else if (days < MIN_DAYS || days > MAX_DAYS) bad(`days_auction_to_deed ${days} is outside ${MIN_DAYS} to ${MAX_DAYS}`)
  else if (isDate(r.deed_date) && isDate(r.auction_date) && dayNumber(r.deed_date) - dayNumber(r.auction_date) !== days) {
    bad(`days_auction_to_deed ${days} does not match the two dates (${dayNumber(r.deed_date) - dayNumber(r.auction_date)})`)
  }
  // Blank or 0 means the county shows no appraisal: kept as "none", never filled in.
  if (r.appraised_value !== "" && !(num(r.appraised_value) >= 0)) bad(`appraised_value "${r.appraised_value}" must be blank or a number`)
  if (r.published_result !== "" && !(num(r.published_result) > 0)) bad(`published_result "${r.published_result}" must be blank or a number above 0`)
  if (r.confidence !== "high" && r.confidence !== "medium") bad(`counted as a sale but confidence is "${r.confidence}"`)
  if (/^differs from published result/.test(r.price_check)) bad("counted as a sale but the deed price differs from the published result")
  if (r.listing_url !== "" && !/^https?:\/\/\S+$/.test(r.listing_url)) bad(`listing_url "${r.listing_url}" is not a web address`)
}

function buildFirm(rows, builtOn) {
  const matched = rows.filter((r) => r.match_status === MATCHED)
  const used = rows.filter((r) => r.in_summary === "yes")
  const sales = used.map((r) => {
    const appraised = r.appraised_value === "" ? 0 : Number(r.appraised_value)
    return {
      auction_date: r.auction_date,
      // Street part only, as the first build stored it.
      address: r.address.split(",")[0].trim(),
      county: r.county.trim(),
      type: r.property_type,
      deed_price: Number(r.recorded_sale_price),
      deed_date: r.deed_date,
      days: Number(r.days_auction_to_deed),
      published_result: r.published_result === "" ? null : Number(r.published_result),
      appraised_value: appraised > 0 ? appraised : null,
      deed_reference: r.deed_reference,
      // "TN Comptroller TPAD (assessment.cot.tn.gov)" -> "TN Comptroller TPAD"
      source: r.deed_source.replace(/\s*\(.*\)\s*$/, ""),
      listing_url: r.listing_url || null,
      // Present only on sales whose terms state something, so older rows keep their shape.
      ...(r.terms_text ? readTerms(r.terms_text, r.terms_read_on) ?? {} : {}),
    }
  })
  const by_type = TYPES.filter((t) => sales.some((s) => s.type === t)).map((type) => {
    const of = sales.filter((s) => s.type === type)
    const prices = of.map((s) => s.deed_price)
    const ratios = of.filter((s) => s.appraised_value).map((s) => s.deed_price / s.appraised_value)
    const dates = of.map((s) => s.auction_date).sort()
    const ratio = median(ratios)
    return {
      type,
      sales: of.length,
      median_price: median(prices),
      min_price: Math.min(...prices),
      max_price: Math.max(...prices),
      with_appraisal: ratios.length,
      median_price_to_appraisal: ratio == null ? null : Math.round(ratio * 1000) / 1000,
      median_days_to_deed: median(of.map((s) => s.days)),
      counties: tally(of.map((s) => s.county)).map(([county, n]) => ({ county, sales: n })),
      auction_dates: [dates[0], dates[dates.length - 1]],
    }
  })
  return {
    built_on: builtOn,
    auctions_checked: rows.length,
    deeds_found: matched.length,
    sales_used: sales.length,
    left_out_low_confidence: matched.length - sales.length,
    matches_published_result: used.filter((r) => /^equals published/.test(r.price_check)).length,
    not_matched: tally(rows.filter((r) => r.match_status !== MATCHED).map((r) => r.match_status)).map(([reason, auctions]) => ({ reason, auctions })),
    by_type,
    // Newest auction first; rows on the same day keep their CSV order.
    sales: sales.map((s, i) => ({ s, i })).sort((a, b) => (a.s.auction_date < b.s.auction_date ? 1 : a.s.auction_date > b.s.auction_date ? -1 : a.i - b.i)).map((x) => x.s),
  }
}

// Pure: CSV text plus the JSON on disk today -> { ok, errors, warnings, summary, data }.
// Nothing is written here.
function buildTrackRecord(csvText, existing, opts = {}) {
  const errors = [], warnings = [], summary = []
  const builtOn = opts.builtOn ?? new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" })
  if (!isDate(builtOn)) return { ok: false, errors: [`--built-on "${builtOn}" is not a real YYYY-MM-DD date`], warnings, summary, data: null }
  if (!existing || typeof existing !== "object" || !existing.meta || !existing.firms) {
    return { ok: false, errors: ["the current track-record.json could not be read, so there is nothing to compare against"], warnings, summary, data: null }
  }
  let table
  try { table = parseCsv(csvText) } catch (e) { return { ok: false, errors: ["not a readable CSV: " + e.message], warnings, summary, data: null } }
  if (!table.length) return { ok: false, errors: ["the file is empty"], warnings, summary, data: null }
  const header = table[0].map((h) => h.trim())
  const withTerms = header.join(",") === [...COLUMNS, ...TERMS_COLUMNS].join(",")
  const columns = withTerms ? [...COLUMNS, ...TERMS_COLUMNS] : COLUMNS
  if (!withTerms && header.join(",") !== COLUMNS.join(",")) {
    const missing = COLUMNS.filter((c) => !header.includes(c)), extra = header.filter((c) => !COLUMNS.includes(c) && !TERMS_COLUMNS.includes(c))
    return { ok: false, errors: ["the header row is not the track record format" + (missing.length ? "; missing: " + missing.join(", ") : "") + (extra.length ? "; not expected: " + extra.join(", ") : "") + (!missing.length && !extra.length ? "; the columns are in a different order (terms_text and terms_read_on go last, both or neither)" : "")], warnings, summary, data: null }
  }
  if (table.length < 2) return { ok: false, errors: ["the file has a header and no rows"], warnings, summary, data: null }

  const byFirm = new Map()
  const seen = new Map()
  table.slice(1).forEach((cells, i) => {
    const line = i + 2
    if (cells.length !== columns.length) { errors.push(`line ${line}: ${cells.length} columns, expected ${columns.length}`); return }
    const r = Object.fromEntries(columns.map((c, k) => [c, cells[k].trim()]))
    validateRow(r, line, errors)
    if (r.in_summary === "yes") {
      // The firm page lists sales by address and auction date; a repeat would
      // also count one sale twice.
      const key = [r.firm, r.auction_date, r.address.toLowerCase()].join("|")
      if (seen.has(key)) errors.push(`line ${line}: same firm, auction date and address as line ${seen.get(key)}`)
      else seen.set(key, line)
    }
    const slug = FIRM_SLUGS[r.firm]
    if (slug) byFirm.set(slug, [...(byFirm.get(slug) ?? []), r])
  })
  if (errors.length) return { ok: false, errors, warnings, summary, data: null }

  const firms = {}
  // Firms already in the JSON keep their place; new ones follow.
  for (const slug of [...Object.keys(existing.firms), ...[...byFirm.keys()].filter((s) => !(s in existing.firms))]) {
    const rows = byFirm.get(slug)
    const before = existing.firms[slug]?.sales_used ?? null
    if (!rows) { errors.push(`${slug}: no rows in this file. The firm is in track-record.json today and index.ts reads it by name, so it cannot be dropped here.`); continue }
    const built = buildFirm(rows, builtOn)
    firms[slug] = built
    const noAppraisal = built.sales.filter((s) => s.appraised_value == null).length
    summary.push(`${slug}: ${built.sales_used} deed-checked sales of ${built.auctions_checked} auctions` + (before == null ? " (new firm)" : ` (was ${before})`) + (noAppraisal ? `, ${noAppraisal} with no county appraisal` : ""))
    if (withTerms) {
      const given = rows.filter((r) => r.in_summary === "yes" && r.terms_text).length
      const kept = built.sales.filter((s) => s.stated_terms_read_on).length
      summary.push(`${slug}: terms text on ${given} sales, ${kept} state something about the buyer's premium` + (given > kept ? `, ${given - kept} state nothing usable and were left blank` : ""))
    }
    if (before != null && built.sales_used < before * SHRINK_LIMIT) {
      const msg = `${slug}: deed-checked sales would drop from ${before} to ${built.sales_used}, more than half`
      if (opts.allowShrink) warnings.push(msg + " (allowed by --allow-shrink)")
      else errors.push(msg + ". If that is right, run again with --allow-shrink.")
    }
  }
  if (errors.length) return { ok: false, errors, warnings, summary, data: null }
  // meta (method, sources, links) describes how the research was done and is
  // carried over unchanged.
  return { ok: true, errors, warnings, summary, data: { meta: existing.meta, firms } }
}

// Same layout as the file checked in on 2026-11-30, so a refresh diffs cleanly.
const serialize = (data) => JSON.stringify(data, null, 1).replace(/\n/g, "\r\n")

function main(argv) {
  const flags = argv.filter((a) => a.startsWith("--"))
  const files = argv.filter((a) => !a.startsWith("--"))
  const known = /^--(check|allow-shrink|built-on=.+|out=.+)$/
  const unknown = flags.filter((f) => !known.test(f))
  if (unknown.length || files.length !== 1) {
    console.error((unknown.length ? "Unknown option: " + unknown.join(", ") + "\n" : "") + "Usage: node scripts/refresh-firm-track-record.cjs <path-to-csv> [--check] [--allow-shrink] [--built-on=YYYY-MM-DD]")
    return 2
  }
  const value = (name) => flags.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3)
  const out = value("out") ? path.resolve(value("out")) : DEFAULT_OUT
  if (/^[a-z]+:\/\//i.test(files[0])) { console.error("This reads a file on this computer only, not a web address."); return 2 }
  let csv, existing
  try { csv = fs.readFileSync(path.resolve(files[0]), "utf8") } catch (e) { console.error("Cannot read " + files[0] + ": " + e.message); return 1 }
  try { existing = JSON.parse(fs.readFileSync(DEFAULT_OUT, "utf8")) } catch (e) { console.error("Cannot read the current track-record.json: " + e.message); return 1 }

  const res = buildTrackRecord(csv, existing, { allowShrink: flags.includes("--allow-shrink"), builtOn: value("built-on") })
  for (const s of res.summary) console.log(s)
  for (const w of res.warnings) console.log("Warning: " + w)
  if (!res.ok) {
    console.error(`Refused: ${res.errors.length} problem${res.errors.length === 1 ? "" : "s"}. Nothing was written.`)
    for (const e of res.errors.slice(0, 50)) console.error("  " + e)
    if (res.errors.length > 50) console.error(`  and ${res.errors.length - 50} more`)
    return 1
  }
  if (flags.includes("--check")) { console.log("Check passed. Nothing was written (--check)."); return 0 }
  fs.writeFileSync(out, serialize(res.data))
  console.log("Wrote " + out)
  return 0
}

module.exports = { parseCsv, buildTrackRecord, serialize, COLUMNS, TERMS_COLUMNS, FIRM_SLUGS }

if (require.main === module) process.exitCode = main(process.argv.slice(2))
