// The partner desk: what an auction firm sees of a lead Patrick routed to it,
// and the answer it may give. Pure and client-safe; reads, links and writes
// are in partner-desk-server.ts.
//
// The property brief scrubs owner names out of text a person wrote (event
// descriptions, source labels, the basis of a figure). Scrubbing is a best
// effort: it skips names of three letters and names nobody stored as the
// owner. Patrick reads a brief before he sends it. Nobody reads the desk
// first, so the desk copies only fields built from fixed words, numbers,
// dates and the property's own address, and leaves every written text out.

import type { BriefFigure, BriefRow, PartnerBrief } from "@/lib/partner-brief"
import { PASS_REASONS, PASS_REASON_LABEL, isDeskAnswer, type PassReason, type Routing } from "@/lib/partner-routing"

export type DeskBrief = { ref: string; street: string; sub: string; status: { text: string; sub: string; urgent: boolean }; figures: BriefFigure[]; sections: { title: string; rows: BriefRow[] }[] }

const KEEP: Record<string, string[]> = {
  Property: ["Year built", "Beds / baths", "Living area", "Lot", "Parcel", "County"],
  "Debt and liens": ["Loan balance", "Property tax owed", "Other liens"],
  Distress: ["Runway", "Record checked", "Found by FALCO"],
}
const dateKind = (s: string) => (/hearing|court/i.test(s) ? "Hearing" : /redemption/i.test(s) ? "Redemption ends" : /sale|auction|foreclos/i.test(s) ? "Sale date" : "Deadline")
const DATE = /[A-Z][a-z]{2} \d{1,2}, \d{4}$/

/** The desk's copy of a brief. landUse and distress are the stored codes, not written text. */
export function deskBrief(brief: PartnerBrief, facts: { landUse: string; distress: string; ownerWords: (s: string) => string }): DeskBrief {
  const day = brief.status.text.match(DATE)?.[0] ?? null
  const kind = dateKind(brief.status.text)
  const clean = (s: string) => facts.ownerWords(s)
  const sections = brief.sections.filter((s) => s.title in KEEP).map((s) => ({ title: s.title, rows: s.rows.filter((r) => KEEP[s.title].includes(r.label)) }))
  const find = (title: string) => sections.find((s) => s.title === title)?.rows
  const known = (label: string, value: string): BriefRow => (value ? { label, value } : { label, value: "Not on file", tone: "missing" })
  find("Property")?.unshift(known("Type", clean(facts.landUse)))
  find("Distress")?.unshift(known("Situation", facts.distress), known(day ? kind : "Sale date", day ?? ""))
  return {
    ref: brief.ref, street: brief.street, sub: brief.sub,
    status: day ? { text: `${kind} ${day}`, sub: brief.status.sub, urgent: brief.status.urgent } : { text: "No sale date on file", sub: "No deadline recorded", urgent: false },
    // The premium figure is about money terms, and a figure's basis can be written text.
    figures: brief.figures.filter((f) => !/premium/i.test(f.k)).map((f) => ({ ...f, s: f.missing ? "" : /^estimate/i.test(f.s) || /^estimated/i.test(f.k) ? "Estimate" : /^County value$/.test(f.k) ? "County assessor" : /^As of [A-Z][a-z]{2} \d/.test(f.s) ? f.s : "" })),
    sections,
  }
}

export type DeskAnswer = { routingId: string; outcome: "accepted" | "declined"; reason: PassReason | null; note: string }
export const DESK_NOTE_MAX = 500
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v)

export function parseDeskAnswer(body: unknown): { ok: true; value: DeskAnswer } | { ok: false; error: string } {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>
  if (!isUuid(b.routing_id)) return { ok: false, error: "Lead not found." }
  if (b.answer !== "accept" && b.answer !== "pass") return { ok: false, error: "Choose accept or pass." }
  if (b.note !== undefined && typeof b.note !== "string") return { ok: false, error: "The note must be text." }
  const note = ((b.note as string | undefined) ?? "").trim()
  if (note.length > DESK_NOTE_MAX) return { ok: false, error: `Keep the note under ${DESK_NOTE_MAX} characters.` }
  const id = b.routing_id.toLowerCase()
  if (b.answer === "accept") return { ok: true, value: { routingId: id, outcome: "accepted", reason: null, note } }
  if (!PASS_REASONS.includes(b.reason as PassReason)) return { ok: false, error: "Pick a reason for passing." }
  if (b.reason === "other" && !note) return { ok: false, error: "Add a short note for Other." }
  return { ok: true, value: { routingId: id, outcome: "declined", reason: b.reason as PassReason, note } }
}

/** "5 h 12 min left", "2 days 3 h left", "Window passed". */
export function timeLeft(respondBy: string | null | undefined, nowMs = Date.now()): string {
  if (!respondBy) return "No time limit set"
  const min = Math.ceil((Date.parse(respondBy) - nowMs) / 60_000)
  if (!(min > 0)) return "Window passed"
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60
  return `${d ? `${d} day${d === 1 ? "" : "s"} ${h} h` : h ? `${h} h ${m} min` : `${m} min`} left`
}
export const centralTime = (iso: string): string =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " Central"

/** The firm's own answer in its own words; one Patrick recorded shows no note of his. */
export function answerLine(r: Routing): string {
  if (!r.outcome) return ""
  const what = r.outcome === "accepted" ? "Accepted" : r.outcome === "declined" ? "Passed" : "Closed without an answer"
  const own = isDeskAnswer(r.outcomeBy)
  return [what + (r.outcomeAt ? ` ${centralTime(r.outcomeAt)}` : ""), own && r.passReason ? PASS_REASON_LABEL[r.passReason] : "", own ? r.outcomeNote : ""].filter(Boolean).join(". ")
}

export type DeskStats = { routed: number; waiting: number; windowPassed: number; accepted: number; passed: number; reasons: { label: string; n: number }[]; medianMinutes: number | null; timed: number }

/** What Patrick sees on the firm page. Time to answer counts desk answers
 *  only: a hand-recorded answer carries the time Patrick typed it. */
export function deskStats(rows: Routing[]): DeskStats {
  const tally = new Map<string, number>()
  const minutes: number[] = []
  for (const r of rows) {
    if (r.outcome === "declined") {
      const label = r.passReason ? PASS_REASON_LABEL[r.passReason] : "No reason recorded"
      tally.set(label, (tally.get(label) ?? 0) + 1)
    }
    if (r.outcome && r.outcomeAt && isDeskAnswer(r.outcomeBy)) {
      // A reopened lead gets a new window, so the clock starts where the window does.
      const start = r.respondBy && r.respondHours ? Date.parse(r.respondBy) - r.respondHours * 3_600_000 : Date.parse(r.routedAt)
      const m = (Date.parse(r.outcomeAt) - start) / 60_000
      if (Number.isFinite(m) && m >= 0) minutes.push(m)
    }
  }
  minutes.sort((a, b) => a - b)
  const mid = Math.floor(minutes.length / 2)
  const count = (o: string | null) => rows.filter((r) => r.outcome === o).length
  return {
    routed: rows.length, waiting: count(null), windowPassed: rows.filter((r) => r.windowPassed).length, accepted: count("accepted"), passed: count("declined"),
    reasons: [...tally].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)),
    medianMinutes: minutes.length ? (minutes.length % 2 ? minutes[mid] : (minutes[mid - 1] + minutes[mid]) / 2) : null, timed: minutes.length,
  }
}
export function duration(min: number): string {
  if (min < 60) return `${Math.max(1, Math.round(min))} min`
  return min < 2880 ? `${(min / 60).toFixed(1)} hours` : `${(min / 1440).toFixed(1)} days`
}

export const LINK_DAYS = [1, 7, 14, 30] as const
export type DeskAdminInput =
  | { action: "enable"; firmSlug: string }
  | { action: "disable"; firmSlug: string }
  | { action: "issue"; firmSlug: string; label: string; days: number }
  | { action: "revoke"; firmSlug: string; linkId: string }

export function parseDeskAdmin(body: unknown, firmSlugs: readonly string[]): { ok: true; value: DeskAdminInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>
  const firmSlug = typeof b.firm_slug === "string" ? b.firm_slug : ""
  if (!firmSlug || !firmSlugs.includes(firmSlug)) return { ok: false, error: "Unknown firm." }
  if (b.action === "enable" || b.action === "disable") return { ok: true, value: { action: b.action, firmSlug } }
  if (b.action === "revoke") return isUuid(b.link_id) ? { ok: true, value: { action: "revoke", firmSlug, linkId: b.link_id.toLowerCase() } } : { ok: false, error: "Unknown link." }
  if (b.action !== "issue") return { ok: false, error: "Unknown action." }
  const label = typeof b.label === "string" ? b.label.trim() : ""
  if (!label || label.length > 60) return { ok: false, error: "Say who the link is for, in 60 characters or fewer." }
  if (!LINK_DAYS.includes(b.days as (typeof LINK_DAYS)[number])) return { ok: false, error: "Pick how long the link lasts." }
  return { ok: true, value: { action: "issue", firmSlug, label, days: b.days as number } }
}
