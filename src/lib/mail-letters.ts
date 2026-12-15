// Direct mail letters to owners in the pre-foreclosure lane. Pure functions
// (no database, no imports) so the rules can be tested on their own:
// who signs the letter, when a letter is refused, which address it goes to,
// and the copy. The PDF is src/lib/mail-pdf.ts; the reads are
// src/lib/mail-letters-server.ts.
//
// A letter to an owner about selling is licensee advertising. Tennessee
// (Tenn. Comp. R. & Regs. 1260-02-.12) wants the firm name and the firm
// telephone number on file with the Commission on it, the firm name at
// least as large as the licensee's. So the firm fields come from config,
// are never hard-coded, and a letter is refused while any is missing.
// Like owner email (src/lib/outreach.ts), nothing is produced until
// FALCO_LICENSED=1.

export type Env = Record<string, string | undefined>

export type MailSender = {
  name: string
  firmName: string
  firmPhone: string
  licenseLine: string
  phone: string
  postalAddress: string
}

const SENDER_ENV: [keyof MailSender, string][] = [
  ["name", "FALCO_MAIL_SENDER_NAME"],
  ["firmName", "FALCO_MAIL_FIRM_NAME"],
  ["firmPhone", "FALCO_MAIL_FIRM_PHONE"],
  ["licenseLine", "FALCO_MAIL_LICENSE_LINE"],
  ["phone", "FALCO_MAIL_PHONE"],
  ["postalAddress", "FALCO_POSTAL_ADDRESS"],
]

/** The sender block, or the env names still missing. */
export function mailSender(env: Env): { ok: true; sender: MailSender } | { ok: false; missing: string[] } {
  const sender = {} as MailSender
  const missing: string[] = []
  for (const [field, name] of SENDER_ENV) {
    const value = oneLine(env[name])
    if (value) sender[field] = value
    else missing.push(name)
  }
  return missing.length ? { ok: false, missing } : { ok: true, sender }
}

/** Config that holds every letter, whoever the lead is. Empty when ready. */
export function mailConfigRefusals(env: Env): string[] {
  const reasons: string[] = []
  const sender = mailSender(env)
  if (!sender.ok) reasons.push(`Sender not set: ${sender.missing.join(", ")}`)
  if (env.FALCO_LICENSED?.trim() !== "1") reasons.push("FALCO_LICENSED is not 1. Owner letters are listing solicitation (TCA 62-13-102).")
  return reasons
}

// ---- text helpers ----------------------------------------------------------

function oneLine(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim()
}

const KEEP_UPPER = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW", "PO", "II", "III", "IV"])

/** Assessor rolls are upper case; a letter should not shout. Text that
 *  already has lower case is left as typed. */
export function tidyCase(raw: string): string {
  const s = oneLine(raw)
  if (!s || /[a-z]/.test(s)) return s
  return s.split(" ").map((word) => {
    const bare = word.replace(/[^A-Z0-9]/g, "")
    if (KEEP_UPPER.has(bare)) return word
    if (/^\d/.test(word)) return word.toLowerCase()
    return word.toLowerCase().replace(/(^|[-'.])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())
  }).join(" ")
}

// ---- owner name ------------------------------------------------------------

const ENTITY = /\b(LLC|L\.L\.C|INC|INCORPORATED|CORP|CORPORATION|COMPANY|CO|LP|LLP|LTD|PLC|PLLC|PC|TRUST|TRUSTEE|TRUSTEES|TR|ESTATE|EST|HEIRS|DECEASED|DEC'?D|BANK|N\.?A|FSB|MORTGAGE|CREDIT UNION|CHURCH|MINISTRY|MINISTRIES|ASSOCIATION|ASSN|ASSOC|HOA|HOLDINGS|PROPERTIES|PROPERTY|INVESTMENTS|INVESTORS|PARTNERS|PARTNERSHIP|GROUP|FUND|FOUNDATION|AUTHORITY|CITY|COUNTY|STATE|UNITED STATES|SECRETARY|DEPARTMENT|VENTURES|ENTERPRISES|REALTY|CAPITAL|HOMES|DEVELOPMENT|MANAGEMENT|UNKNOWN|OCCUPANT|RESIDENT|OWNER)\b/i

/** A person a letter can be addressed to. "SMITH, JOHN A" becomes
 *  "John A Smith"; a name with no comma keeps its order, because rolls
 *  differ on which name comes first and a guess would misname the owner. */
export function ownerPerson(raw: string | null | undefined): { ok: true; name: string } | { ok: false; reason: string } {
  let s = oneLine(raw).replace(/\b(ET\s?AL|ET\s?UX|ET\s?VIR|ETUX|ETAL)\b\.?/gi, "").replace(/[;,\s]+$/, "").trim()
  if (!s) return { ok: false, reason: "No owner name on the lead." }
  if (ENTITY.test(s)) return { ok: false, reason: "Owner is an entity or an estate, with no named person to write to." }
  const comma = s.indexOf(",")
  if (comma > 0) {
    const last = s.slice(0, comma).trim(), rest = s.slice(comma + 1).replace(/,/g, " ").trim()
    if (last && rest) s = `${rest} ${last}`
  }
  if (/\d/.test(s) || !/[A-Za-z]{2,}\s+[A-Za-z]/.test(s)) return { ok: false, reason: "Owner name is not a full name." }
  return { ok: true, name: tidyCase(oneLine(s)) }
}

// ---- addresses -------------------------------------------------------------

const STATES = new Set(("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD " +
  "TN TX UT VT VA WA WV WI WY PR").split(" "))

export type PostalAddress = { street: string; cityLine: string }

/** "123 Main St, Nashville, TN 37211" -> street + "Nashville, TN 37211".
 *  Null when it cannot be split with confidence: a letter with a guessed
 *  city line is a returned letter. */
export function parseAddress(raw: string | null | undefined): PostalAddress | null {
  const s = oneLine(raw).replace(/,?\s*(USA|UNITED STATES)\.?$/i, "")
  const m = s.match(/^(.+?),?\s+([A-Za-z]{2})\.?,?\s+(\d{5})(?:-?(\d{4}))?$/)
  if (!m) return null
  const state = m[2].toUpperCase()
  if (!STATES.has(state)) return null
  const head = m[1].replace(/,\s*$/, "")
  const cut = head.lastIndexOf(",")
  if (cut <= 0) return null
  const street = head.slice(0, cut).replace(/\s*,\s*/g, ", ").trim(), city = head.slice(cut + 1).trim()
  if (!city || /\d/.test(city) || !(/\d/.test(street) || /\bBOX\b/i.test(street))) return null
  return { street: tidyCase(street), cityLine: `${tidyCase(city)}, ${state} ${m[3]}${m[4] ? `-${m[4]}` : ""}` }
}

export type MailingCandidate = { source: string; value: string | null | undefined }

export type AddressChoice =
  | { ok: true; address: PostalAddress; used: "mailing" | "property"; note: string }
  | { ok: false; reason: string }

/** Where the letter goes. The owner's mailing address when one is on file;
 *  the property only when the lead is flagged owner occupied or no mailing
 *  address exists. `note` says which was used, for the operator. */
export function pickAddress(o: { propertyAddress: string | null | undefined; mailing: MailingCandidate[]; ownerOccupied: boolean }): AddressChoice {
  let mailing: { address: PostalAddress; source: string } | null = null
  for (const c of o.mailing) {
    const address = parseAddress(c.value)
    if (address) { mailing = { address, source: c.source }; break }
  }
  const property = parseAddress(o.propertyAddress)
  if (mailing && !o.ownerOccupied) return { ok: true, address: mailing.address, used: "mailing", note: `Owner mailing address (${mailing.source})` }
  if (property) return { ok: true, address: property, used: "property", note: o.ownerOccupied ? "Property address (owner occupied)" : "Property address (no mailing address on file)" }
  if (mailing) return { ok: true, address: mailing.address, used: "mailing", note: `Owner mailing address (${mailing.source})` }
  return { ok: false, reason: "No usable mailing address." }
}

// ---- templates -------------------------------------------------------------

export const TEMPLATES = [
  { key: "first", label: "First letter" },
  { key: "follow_up", label: "Follow-up" },
  { key: "final", label: "Last letter" },
] as const
export type TemplateKey = (typeof TEMPLATES)[number]["key"]
export const isTemplateKey = (v: unknown): v is TemplateKey => TEMPLATES.some((t) => t.key === v)

// DRAFT COPY. Pending review by Patrick and the sponsoring broker before
// anything is printed. Do not mail until both have signed off.
//
// Rules the copy holds to (tests/mail-letters.test.cjs checks them):
// no cost to the owner comes first; the letter never names a sale date, a
// lender or an amount owed, never uses the word for the lender's sale
// process beyond "trustee sale", promises no result, does not offer to stop
// a sale or deal with a lender, and names no fee of ours. Every letter says
// the owner's auction is held before the trustee sale and that setting one
// up takes time, without naming the date or pressing. Variables:
// {property} (street only) and {phone}.
const BODY: Record<TemplateKey, string[]> = {
  first: [
    "This costs you nothing. I am writing about your property at {property}, and I wanted to say that first.",
    "Public records show the property may be scheduled for a trustee sale. You may already have a plan. If you do, please set this letter aside.",
    "If you are still deciding what to do, here is one more option to know about. You can sell the property yourself, at a public auction that you agree to, before the trustee sale takes place. At a trustee sale, whether it is held at the courthouse or online, the trustee sells the property and you do not set the terms. At your own auction, held ahead of that sale, buyers bid against each other in the open and you approve the terms.",
    "The buyer pays the auction firm's fee, which is called a buyer's premium. You pay no commission, and you pay nothing to me.",
    "My job is to look at your property and point you to the auction firm whose past sales suggest it could net you the most. An auction has to be advertised, held and closed before the trustee sale, so the earlier we start, the more time buyers have to bid. You decide whether to go forward. I cannot promise a result, and there is no charge to ask questions.",
    "If you would like to talk, call or text me at {phone}. If I do not hear from you, that is fine too.",
  ],
  follow_up: [
    "I wrote to you a short while ago about your property at {property}. I am following up once, and my help still costs you nothing.",
    "Public records show the property may be scheduled for a trustee sale. Owners in this spot often hear from buyers who offer quick cash at a discount. Before you accept an offer like that, it may help to see what open bidding could bring.",
    "The auction I am describing is your own sale, held before the trustee sale, not the trustee sale itself. Buyers compete in public and the highest bid sets the price. The buyer pays the auction firm's fee, called a buyer's premium. You pay no commission, and you pay nothing to me.",
    "I do not buy houses. I am a licensed auctioneer, and I match owners with the auction firm whose past sales suggest it could net them the most. I cannot promise what a sale will bring. I can show you the numbers so you can compare your options. Because your auction has to close before the trustee sale, there is more room to work the sooner we talk.",
    "Call or text me at {phone} if you want to see them. There is no pressure and no charge.",
  ],
  final: [
    "This is my last letter about your property at {property}. As before, talking with me costs you nothing.",
    "Public records show the property may still be scheduled for a trustee sale. I do not know your plans, and I am not writing to rush you.",
    "If you want to look at one more option, an auction on your terms, held before the trustee sale, may still be worth a conversation. You would approve the terms. Buyers would bid in the open. The buyer pays the auction firm's fee, called a buyer's premium. You pay no commission, and you pay nothing to me.",
    "An auction has to be advertised, held and closed before the trustee sale, so a call sooner is more useful than a call later. I cannot promise a result, and only you can decide what is right for you.",
    "You can reach me by call or text at {phone}. After this letter I will not write again unless you ask me to.",
  ],
}

// Also DRAFT. The notice and the way to stop mail, printed at the foot of
// every letter. Variables: {phone}, {sender}, {address}.
const FOOTER = "This letter is an advertisement from a licensed real estate professional. I am not connected with your lender, a law firm or any government office, and I do not give legal advice. If your property is listed with a broker, please disregard this letter. To stop mail from me, call or text {phone} or write to {sender}, {address}, and I will take you off my list."

export type Letter = {
  template: TemplateKey
  /** Shown through the top window: sender, firm, return address. */
  returnLines: string[]
  /** Shown through the lower window: owner name and delivery address only. */
  recipientLines: string[]
  date: string
  salutation: string
  paragraphs: string[]
  closing: string
  /** Sender, license line, firm name, firm phone. */
  signatureLines: string[]
  footer: string
  addressUsed: "mailing" | "property"
  addressNote: string
}

/** Every word printed on the letter, for checks and the on-screen preview. */
export function letterText(l: Letter): string {
  return [...l.returnLines, "", ...l.recipientLines, "", l.date, "", l.salutation, "", l.paragraphs.join("\n\n"), "", l.closing, ...l.signatureLines, "", l.footer].join("\n")
}

// ---- refusals and the letter ----------------------------------------------

/** Days of mail time. A letter that lands after the sale helps no one. */
export const MIN_DAYS_TO_SALE = 5

export type MailLead = {
  /** The lead sits in the pre-foreclosure lane; the copy fits no other. */
  preForeclosure: boolean
  ownerName: string | null | undefined
  propertyAddress: string | null | undefined
  mailing: MailingCandidate[]
  ownerOccupied: boolean
  /** ISO date. Used only to refuse a late letter, never printed. */
  saleDate: string | null | undefined
  /** The owner asked for no contact: the lead-level flag the SMS STOP and
   *  call log write (phone_metadata.dnc), or a logged do_not_call outcome.
   *  Registry flags on a phone number are not a bar to mail. */
  doNotContact: boolean
  /** Workflow closed as lost (not interested, or closed by hand). */
  closedLost: boolean
  /** Trustee-notice, research or other contact hold, in words. */
  hold: string | null
  /** Templates already logged as mailed on this lead. */
  mailed: TemplateKey[]
}

export type LetterResult = { ok: true; letter: Letter } | { ok: false; reason: string }

const dayOf = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())

export function buildLetter(template: TemplateKey, lead: MailLead, env: Env, today: Date = new Date()): LetterResult {
  const config = mailConfigRefusals(env)
  if (config.length) return { ok: false, reason: config[0] }
  const s = mailSender(env)
  if (!s.ok) return { ok: false, reason: `Sender not set: ${s.missing.join(", ")}` }
  const sender = s.sender
  if (!lead.preForeclosure) return { ok: false, reason: "Letters exist for the pre-foreclosure lane only." }
  if (lead.doNotContact) return { ok: false, reason: "Owner asked for no contact." }
  if (lead.closedLost) return { ok: false, reason: "Lead is closed." }
  if (lead.hold) return { ok: false, reason: `Contact hold: ${lead.hold}` }
  if (lead.mailed.includes(template)) return { ok: false, reason: "This letter is already logged as mailed." }
  if (lead.saleDate) {
    const sale = new Date(lead.saleDate)
    if (Number.isNaN(sale.getTime())) return { ok: false, reason: "Sale date on the lead cannot be read." }
    const days = Math.round((dayOf(sale) - dayOf(today)) / 86400000)
    if (days < 0) return { ok: false, reason: "Sale date has passed." }
    if (days < MIN_DAYS_TO_SALE) return { ok: false, reason: `Sale is under ${MIN_DAYS_TO_SALE} days away, too close for mail.` }
  }
  const owner = ownerPerson(lead.ownerName)
  if (!owner.ok) return { ok: false, reason: owner.reason }
  const to = pickAddress(lead)
  if (!to.ok) return { ok: false, reason: to.reason }
  const property = parseAddress(lead.propertyAddress)?.street ?? tidyCase(oneLine(lead.propertyAddress).split(",")[0])
  if (!property) return { ok: false, reason: "No property address on the lead." }

  const fill = (text: string) => text.replace(/\{(property|phone|sender|address)\}/g, (_, k: string) =>
    k === "property" ? property : k === "phone" ? sender.phone : k === "sender" ? sender.name : sender.postalAddress)
  const ret = parseAddress(sender.postalAddress)
  return { ok: true, letter: {
    template,
    returnLines: [sender.name, sender.firmName, ...(ret ? [ret.street, ret.cityLine] : [sender.postalAddress])],
    recipientLines: [owner.name, to.address.street, to.address.cityLine],
    date: today.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }),
    salutation: `Dear ${owner.name},`,
    paragraphs: BODY[template].map(fill),
    closing: "Sincerely,",
    signatureLines: [sender.name, sender.licenseLine, sender.firmName, `Office ${sender.firmPhone}`],
    footer: fill(FOOTER),
    addressUsed: to.used,
    addressNote: to.note,
  } }
}

// ---- the activity note -----------------------------------------------------

// A mailed letter is one activity on the lead. The note starts with this
// marker so the queue can tell which letters went out.
const NOTE_PREFIX = "Mail letter "

export function mailedNote(template: TemplateKey, letter: Letter): string {
  return `${NOTE_PREFIX}${template}: printed and mailed to ${letter.recipientLines.slice(1).join(", ")}. ${letter.addressNote}.`
}

export function mailedTemplate(notes: string | null | undefined): TemplateKey | null {
  const m = String(notes ?? "").match(/^Mail letter ([a-z_]+):/)
  return m && isTemplateKey(m[1]) ? m[1] : null
}
