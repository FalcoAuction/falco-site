// JP Pro jobs desk: lead types, stages, call results and the contact rules.
// Pure code with no lead data. The leads live in contractor_leads.

import type { Plan } from "./jp-scripts"

export const KINDS = {
  builder: { label: "Builders", one: "Builder", tone: "blue", icon: "landlord" },
  restoration: { label: "Restoration", one: "Restoration", tone: "amber", icon: "health" },
  homeowner: { label: "Homeowners", one: "Homeowner", tone: "green", icon: "door" },
  permit: { label: "Permit jobs", one: "Permit job", tone: "accent", icon: "note" },
  flipper: { label: "Flippers", one: "Flipper", tone: "", icon: "today" },
  roof: { label: "Old roofs", one: "Old roof", tone: "", icon: "landlord" },
} as const
export type Kind = keyof typeof KINDS
export const KIND_ORDER = Object.keys(KINDS) as Kind[]

export const STAGES = {
  new: { label: "New", tone: "" },
  tried: { label: "Tried", tone: "blue" },
  talking: { label: "Talking", tone: "accent" },
  meeting: { label: "Meeting set", tone: "green" },
  bidding: { label: "JP bidding", tone: "amber" },
  won: { label: "Won", tone: "green" },
  lost: { label: "Not a fit", tone: "" },
  do_not_contact: { label: "Do not contact", tone: "red" },
} as const
export type Stage = keyof typeof STAGES
export const isStage = (v: unknown): v is Stage => typeof v === "string" && Object.hasOwn(STAGES, v)
export const isKind = (v: unknown): v is Kind => typeof v === "string" && Object.hasOwn(KINDS, v)
export const isOpen = (s: Stage) => s !== "won" && s !== "lost" && s !== "do_not_contact"

/** What happened on a touch, the stage it moves to, and business days until the next try.
 *  days null clears the reminder. A result never moves a lead backward. */
export const RESULTS = {
  no_answer: { label: "No answer", stage: "tried", days: 2 },
  voicemail: { label: "Left voicemail", stage: "tried", days: 3 },
  texted: { label: "Sent text", stage: "tried", days: 2 },
  // Logged when he taps one of these texts: they wrote back, or they agreed to a visit.
  text_reply: { label: "Sent text", stage: "talking", days: 3 },
  text_visit: { label: "Sent text", stage: "meeting", days: 1 },
  mailed: { label: "Mailed letter", stage: "tried", days: 7 },
  talked: { label: "Talked", stage: "talking", days: 3 },
  meeting: { label: "Meeting set", stage: "meeting", days: 1 },
  not_a_fit: { label: "Not a fit", stage: "lost", days: null },
  stop: { label: "Do not contact", stage: "do_not_contact", days: null },
} as const satisfies Record<string, { label: string; stage: Stage; days: number | null }>
export type Result = keyof typeof RESULTS
export const isResult = (v: unknown): v is Result => typeof v === "string" && Object.hasOwn(RESULTS, v)

export type Phone = { number: string; note: string; line: "office" | "personal"; confidence: "good" | "medium" | "weak" }
export type JpLead = {
  id: string; kind: Kind; script: string; rank: number; name: string; first_name: string; place: string; street: string; job: string
  stat: string; stat_label: string; why: string; ask_for: string; opener: string; caution: string; mail_to: string; no_knock: boolean
  phones: Phone[]; facts: [string, string][]; stage: Stage; next_on: string | null; dnc_checked_on: string | null; last_touch_at: string | null
  plan: Plan | null
}
export type LogRow = { id: number; what: string; note: string; created_at: string }

export const todayCentral = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now)

export function addBusinessDays(iso: string, days: number): string {
  const d = new Date(iso + "T12:00:00Z")
  for (let left = days; left > 0;) {
    d.setUTCDate(d.getUTCDate() + 1)
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) left--
  }
  return d.toISOString().slice(0, 10)
}

const ADVANCE: Stage[] = ["new", "tried", "talking", "meeting", "bidding", "won"]
export function afterResult(current: Stage, result: Result, today: string): { stage: Stage; next_on: string | null } {
  const r = RESULTS[result]
  const next_on = r.days == null ? null : addBusinessDays(today, r.days)
  // Someone who said stop stays stopped until Patrick changes the stage himself.
  if (current === "do_not_contact") return { stage: current, next_on: null }
  if (r.stage === "lost" || r.stage === "do_not_contact") return { stage: r.stage, next_on }
  return { stage: ADVANCE.indexOf(r.stage) > ADVANCE.indexOf(current) ? r.stage : current === "lost" ? r.stage : current, next_on }
}

/** A do-not-call check is good for 31 days, then the number has to be checked again. */
export const DNC_CHECK_DAYS = 31
export function dncCheckGood(checkedOn: string | null, today: string): boolean {
  if (!checkedOn) return false
  const age = (Date.parse(today + "T12:00:00Z") - Date.parse(checkedOn + "T12:00:00Z")) / 86_400_000
  return age >= 0 && age < DNC_CHECK_DAYS
}

export const digits = (p: string) => p.replace(/\D/g, "").slice(-10)

/** Why this number cannot be called or texted right now, or null when it can. */
export function phoneHold(lead: Pick<JpLead, "stage" | "dnc_checked_on">, phone: Phone, stopped: ReadonlySet<string>, today: string): "stopped" | "check" | null {
  if (lead.stage === "do_not_contact" || stopped.has(digits(phone.number))) return "stopped"
  if (phone.line === "personal" && !dncCheckGood(lead.dnc_checked_on, today)) return "check"
  return null
}

/** Numbers that can get a text now, cells first. Landlines never. An office line may not take texts. */
export function textable<T extends Phone & { hold: string | null }>(phones: T[]): T[] {
  const order = (p: Phone) => (/mobile/i.test(p.note) ? 0 : p.line === "personal" ? 1 : 2)
  return phones.filter((p) => p.hold === null && !/landline|toll-free/i.test(p.note)).sort((a, b) => order(a) - order(b))
}

/** Opens the phone's own texting app, filled in. "?&body=" is the form both iPhone and Android read. */
export const smsLink = (tenDigits: string, body: string) => `sms:+1${tenDigits}?&body=${encodeURIComponent(body)}`

/** The name to greet at this number: none when the number is listed under someone else. */
export function greetingFor(first: string, note: string): string {
  if (!first || new RegExp(`\\b${first}\\b`, "i").test(note)) return first
  const other = note.replace(/\b(mobile|owner|last seen|seen|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/gi, "")
  return /[a-z]/i.test(other) ? "" : first
}

const WORK_ORDER: Record<Kind, number> = { restoration: 0, builder: 1, permit: 2, roof: 3, flipper: 4, homeowner: 5 }
/** New leads with an office number, best first: restoration and builders alternate, then the rest. */
export function startHere(leads: JpLead[], count: number): JpLead[] {
  const ready = leads.filter((l) => l.stage === "new" && l.phones.some((p) => p.line === "office"))
  const tier = (l: JpLead) => (WORK_ORDER[l.kind] <= 1 ? 0 : WORK_ORDER[l.kind])
  return ready.sort((a, b) => tier(a) - tier(b) || a.rank - b.rank || WORK_ORDER[a.kind] - WORK_ORDER[b.kind]).slice(0, count)
}

export const isDue = (l: JpLead, today: string) => isOpen(l.stage) && l.next_on != null && l.next_on <= today
