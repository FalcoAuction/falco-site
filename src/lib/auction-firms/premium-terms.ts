// What an auction's own terms say about the buyer's premium. Pure: no imports,
// no network, no data loading. Text in, four small facts out.
//
// Why: premium-basis.ts works out from the prices alone whether a firm's
// recorded prices hold a buyer's premium. That is an estimate. The terms of an
// auction usually say it outright, so when terms text is on hand at the time a
// sale is recorded it is read here and kept with the sale.
//
// The rule is "stated or nothing". Each answer is given only when the text
// says it in so many words:
//   premiumPct  one flat percent on the whole bid (0 when the text says there
//               is no buyer's premium). Null when no percent is stated, when
//               two different percents are, or when the premium is tiered,
//               capped, has a minimum, is a dollar amount, or depends on how
//               the buyer pays.
//   basis       what a sale price given under these terms is:
//               "contract"  the bid plus the premium (the text says the
//                           premium is added to the bid to make the contract,
//                           purchase or sale price, or that the sold price
//                           includes it);
//               "bid"       the bid alone (no buyer's premium, or the text
//                           says the price shown does not include it);
//               "unknown"   anything else. "10% buyer's premium" with nothing
//                           about how it is applied is "unknown".
//   phrase      the words the answer was read from: only the stretch of the
//               sentence between the matched terms, at most PHRASE_MAX
//               characters, so a name or an address elsewhere on the page is
//               never carried along.
//
// Limits: English only; one sentence at a time, so "It will be added to the
// high bid" in a sentence that does not name the premium is not read; and a
// wording not listed below comes back "unknown" by design.

export type StatedBasis = "bid" | "contract" | "unknown"
/** flat: one percent. none: the text says there is no premium. varies: tiered,
 *  capped, conditional or conflicting. not_stated: nothing usable was said. */
export type PremiumStructure = "flat" | "none" | "varies" | "not_stated"
export type StatedTerms = { premiumPct: number | null; structure: PremiumStructure; basis: StatedBasis; phrase: string | null }

export const PHRASE_MAX = 160
/** A stated premium above this is taken as a misreading, not a premium. */
export const MAX_PREMIUM_PCT = 30

const NOTHING: StatedTerms = { premiumPct: null, structure: "not_stated", basis: "unknown", phrase: null }

const WORDS: Record<string, number> = {
  three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, twenty: 20,
}
const WORD = `(?:${Object.keys(WORDS).join("|")})`
const NUM = String.raw`\d{1,2}(?:\.\d+)?`
const UNIT = String.raw`(?:%|percent|per cent)`
const PREM = String.raw`buyer(?:'s|s'|s)?\s+premium`
// "contract price", "total purchase price", "sold prices", "contract sales price".
const PRICE = String.raw`(?:(?:total|final|full|published|listed|reported)\s+)*(?:(?:contract|purchase|sales?|selling|sold|closing|total)\s+)+prices?`
const SHOWN = String.raw`(?:\s+(?:shown|listed|above|below|reported|published))?`
const FILL = String.raw`(?:the |a |an |any )?[\w().%\s]{0,24}?`

const rx = (src: string, flags = "") => new RegExp(src, flags)
const PREM_G = rx(String.raw`\b${PREM}\b`, "g")
// "10%", "10 percent", "ten percent (10%)", "10% (ten percent)".
const PCT_G = rx(String.raw`(?<![\d.,$\w])(?:(${NUM})|(${WORD}))\s*${UNIT}(?:\s*\(\s*(?:(${NUM})|(${WORD}))\s*${UNIT}?\s*\))?`, "g")

// Between a percent and the words "buyer's premium" that follow it.
const GAP_BEFORE = /^[\s,()-]*(?:(?:a|an|the|of|standard|non-?refundable)\s+)*$/
// Between "buyer's premium" and a percent that follows it.
const GAP_AFTER = /^(?:\s*(?:of|is|are|will be|shall be|equal to|equals|in the amount of|at|rate|fee|a|an|the|:|=|-|,|\())*\s*$/
// A percent that belongs to something else in the same sentence.
const OTHER_CHARGE = /deposit|down ?payment|\bdown\b|earnest|commission|\btax|interest|convenience|processing|surcharge|late fee|penalt/

const NONE = [
  rx(String.raw`\b(?:no|without(?: a| any)?|zero)\s+${PREM}\b(?!\s+(?:refund|discount|credit|waiver|rebate|reduction))`),
  rx(String.raw`(?<![\d.])0\s?%\s+${PREM}\b`),
  rx(String.raw`\b${PREM}\s*(?:[:=-]|is|of)?\s*(?:none\b|(?<![\d.])0\s?%|zero\b|not applicable\b|waived\b)`),
  rx(String.raw`\b${PREM}\s+(?:does not|will not|shall not|doesn't|won't)\s+(?:apply|be charged|be collected)\b`),
]
// The premium is not one flat percent on the whole bid.
const VARIES = [
  /\btier\w*|\bsliding\b|\bscale\b|\bthereafter\b|\bremaining\b|\bbalance of\b|\bportion\b|\bwhichever\b|\bin excess of\b|\bnot to exceed\b|\bflat fee\b/,
  /\b(?:first|up to|over|above|below|under|at least|or|plus)\s+\$/,
  rx(String.raw`premium[^.]{0,25}\b(?:minimum|maximum|capped?)\b|\b(?:minimum|maximum|capped?)\b[^.]{0,25}premium`),
  rx(String.raw`\$\s?[\d,]+(?:\.\d+)?\s+(?:flat\s+)?${PREM}|${PREM}\s*(?:of|is|:)?\s*\$`),
  /\bif\b|\bunless\b|\bexcept\b|\bdiscount\w*|\bcredit card|\bwhen paid\b|\bpaid (?:by|with|in)\b|\b(?:cash|online|on-?site|live|absentee|internet)\s+(?:buyers?|bidders?|bidding|bids?|purchases?)\b/,
]
const NEGATED = /\bnot\b|n't\b|\bnever\b/
const CONTRACT = [
  rx(String.raw`\badded to (?:the |each |your |a )?(?:(?:high|highest|final|winning|last|successful|hammer|accepted|top)\s+)?(?:bid|hammer)(?:\s+(?:price|amount))?\b.*?\b${PRICE}`),
  rx(String.raw`\b(?:bid|hammer)(?:\s+(?:price|amount))?\s+plus\s+${FILL}${PREM}\s+(?:equals|is|=|will be|shall be|will equal|shall equal|determines|establishes|constitutes|makes)\s+(?:the )?${PRICE}`),
]
const CONTRACT_PLAIN = [
  rx(String.raw`\b${PRICE}${SHOWN}\s+(?:includes?|including|(?:is |are )?inclusive of)\s+${FILL}${PREM}`),
  rx(String.raw`\b${PREM}\s+(?:is|are|has been|was)\s+included in\s+(?:the |all |each )?${PRICE}`),
]
const BID = [
  rx(String.raw`\b${PRICE}${SHOWN}\s+(?:(?:does|do)\s+not|doesn't|don't)\s+include\s+${FILL}${PREM}`),
  rx(String.raw`\b${PRICE}${SHOWN}\s+(?:(?:is|are)\s+)?(?:excludes?|excluding|exclusive of|before|not including|without)\s+${FILL}${PREM}`),
  /\b(?:prices?|results?|amounts?|figures?)\s+(?:shown|listed|published|reported|above|below)\s+(?:is|are)\s+(?:the )?(?:high|hammer|winning|final)\s+bids?\b/,
]

type Span = [number, number]
const span = (m: RegExpExecArray | RegExpMatchArray): Span => [m.index ?? 0, (m.index ?? 0) + m[0].length]
const value = (num: string | undefined, word: string | undefined): number | null => (num != null ? Number(num) : word != null ? WORDS[word] : null)

/** Plain ASCII with single spaces, one line per source line, so a position in
 *  the lower-cased copy is the same position in the original. */
function clean(text: string): string {
  return text.slice(0, 20000).replace(/[\u2018\u2019\u02BC`]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[^\x20-\x7E\n]/g, " ").replace(/[ \t]+/g, " ")
}

function readSentence(original: string) {
  const s = original.toLowerCase()
  const mentions = [...s.matchAll(PREM_G)].map(span)
  if (!mentions.length) return null
  const spans: Span[] = []
  const pcts: number[] = []
  let muddled = false
  for (const m of s.matchAll(PCT_G)) {
    const [start, end] = span(m)
    const main = value(m[1], m[2])!, paren = value(m[3], m[4])
    const tied = mentions.some(([ms, me]) => (end <= ms && GAP_BEFORE.test(s.slice(end, ms))) || (me <= start && GAP_AFTER.test(s.slice(me, start))))
    if (tied) {
      // "ten percent (12%)": the text contradicts itself.
      if (paren != null && paren !== main) muddled = true
      if (main > 0) { pcts.push(main); spans.push([start, end]) }
    } else if (!OTHER_CHARGE.test(s.slice(Math.max(0, start - 30), end + 30))) muddled = true // a second percent nothing explains
  }
  const first = (list: RegExp[]) => { for (const r of list) { const m = r.exec(s); if (m) return span(m) } return null }
  const none = first(NONE)
  const varies = VARIES.some((r) => r.test(s))
  const contract = (NEGATED.test(s) ? null : first(CONTRACT)) ?? first(CONTRACT_PLAIN)
  const bid = first(BID)
  for (const x of [none, contract, bid]) if (x) spans.push(x)
  // The phrase is the stretch from the first matched term to the last, and it
  // always takes in the words "buyer's premium" nearest to them.
  let phrase: string | null = null
  if (spans.length) {
    let lo = Math.min(...spans.map((x) => x[0])), hi = Math.max(...spans.map((x) => x[1]))
    const near = mentions.reduce((a, b) => (Math.abs(b[0] - lo) < Math.abs(a[0] - lo) ? b : a))
    lo = Math.min(lo, near[0]); hi = Math.max(hi, near[1])
    phrase = original.slice(lo, hi).trim()
  }
  return { pcts, none: !!none, varies: varies || muddled, contract: !!contract, bid: !!bid, phrase }
}

/** Read terms text. Anything not stated outright comes back null or "unknown". */
export function parsePremiumTerms(text: unknown): StatedTerms {
  if (typeof text !== "string" || !text.trim()) return NOTHING
  const read = clean(text).split(/(?<=[.!?;])\s+|\n+/).map((x) => x.trim()).filter(Boolean).map(readSentence).filter((r): r is NonNullable<typeof r> => r != null)
  if (!read.length) return NOTHING

  const pcts = [...new Set(read.flatMap((r) => r.pcts))]
  const none = read.some((r) => r.none)
  const varies = read.some((r) => r.varies) || pcts.length > 1 || (none && pcts.length > 0) || pcts.some((p) => p > MAX_PREMIUM_PCT)
  const structure: PremiumStructure = varies ? "varies" : none ? "none" : pcts.length === 1 ? "flat" : "not_stated"
  const premiumPct = structure === "none" ? 0 : structure === "flat" ? pcts[0] : null

  const contract = read.some((r) => r.contract)
  // "No buyer's premium" makes the price the bid only when nothing else in the text says otherwise.
  const bid = read.some((r) => r.bid) || structure === "none"
  const basis: StatedBasis = contract && bid ? "unknown" : contract ? "contract" : bid ? "bid" : "unknown"

  const parts = [...new Set(read.map((r) => r.phrase).filter((p): p is string => !!p))]
  let phrase: string | null = parts.join(" ... ").slice(0, PHRASE_MAX).trim() || null
  // Belt and braces: terms wording never holds a phone number or an email address.
  if (phrase && /\d{3}[-.\s]\d{4}|@/.test(phrase)) phrase = null
  if (structure === "not_stated" && basis === "unknown") return NOTHING
  return { premiumPct, structure, basis, phrase }
}

// ---- What is kept with a sale ------------------------------------------------

/** The four fields stored beside a recorded sale. All absent or null when no
 *  terms were read. Named as in track-record.json. */
export type StatedSaleTerms = {
  stated_premium_pct?: number | null
  stated_price_basis?: StatedBasis | null
  stated_terms_phrase?: string | null
  /** The day the terms text was read, YYYY-MM-DD. */
  stated_terms_read_on?: string | null
}

/** Terms text and the day it was read -> the fields to store, or null when the
 *  text states nothing usable (then nothing is stored at all). */
export function statedSaleTerms(text: unknown, readOn: string): Required<StatedSaleTerms> | null {
  const t = parsePremiumTerms(text)
  if (t.structure === "not_stated" && t.basis === "unknown") return null
  return { stated_premium_pct: t.premiumPct, stated_price_basis: t.basis, stated_terms_phrase: t.phrase, stated_terms_read_on: readOn }
}

/** One short line for a sale row: what its terms say. Empty when none are on file. */
export function statedTermsLabel(s: StatedSaleTerms): string {
  if (!s.stated_terms_read_on) return ""
  const pct = s.stated_premium_pct
  const premium = pct == null ? "buyer's premium stated, not as one flat percent" : pct === 0 ? "no buyer's premium" : `${pct}% buyer's premium`
  const basis = s.stated_price_basis === "contract" ? ", in the sale price" : s.stated_price_basis === "bid" && pct !== 0 ? ", not in the price shown" : ""
  return `Terms: ${premium}${basis}`
}
