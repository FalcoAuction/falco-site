import "server-only"
// May the operator contact this owner, and how? One answer for a lead and a
// channel: allowed, or refused with the reason. The lead page's buttons and
// the click-to-call route both ask here, so a button is offered only where
// the route would place the call.
//
// Nothing here is a new rule. The decision composes the ones already in
// force: the owner-contact holds (lead-contact.ts), the do-not-call flags on
// the lead and on the number, a text to stop (crm-calls.ts, read by
// crm-call-target.ts) and a refusal under any record of the same house
// (house-opt-outs.ts). A call is refused in callRefusal's own words.
//
// Letters, texts, door routes, the Sunday sheet and Today's five keep their
// own readers. tests/contact-gate.test.cjs feeds each of them the same leads
// and fails when one allows what this gate refuses.

import { callRefusal, digits10, type CallEnv } from "@/lib/crm-calls"
import { directReads, leadTarget, type CallFailure, type CallTarget, type TargetReads } from "@/lib/crm-call-target"
import { leadPhones, type LeadData } from "@/lib/lead-contact"

export type Channel = "call" | "text" | "email" | "letter" | "door"
export type RefusalKind = "setup" | "no_key" | "hold" | "no_phone" | "do_not_contact" | "hours" | "unread" | "not_found"
export type Decision = { allowed: true } | { allowed: false; kind: RefusalKind; reason: string; status: number }

/** What is known about the lead for one number. `dnc` is why that number may
 *  not be dialed (crm-call-target.ts), `house` why nobody at the house may be
 *  contacted at all. */
export type ContactFacts = { slug: string | null; holdReason: string | null; phone: string | null; dnc: string | null; house?: string | null; needsSlug?: boolean }

export const UNREAD = "The do-not-contact check could not be read, so contact is off for now."
export const NO_KEY = "This lead has no pipeline key, so do-not-contact requests cannot be checked."
// Whether calling is set up, and the hour, are the call route's business: it
// passes its own. Everyone else asks only whether this owner may be called.
const SET_UP: CallEnv = { sid: "set", token: "set", from: "6155550100", operator: "6155550101" }
// About one number, not the owner: the registry and a flag on a single number
// stop a call or a text to it, not a letter to the house.
const NUMBER_ONLY = ["This number is on the Do Not Call registry.", "This number is flagged do not call."]
const CALL_KINDS: [RegExp, RefusalKind][] = [[/^This lead has no pipeline key/, "no_key"], [/^Owner contact is on hold/, "hold"], [/^No phone on file/, "no_phone"], [/^Do not call/, "do_not_contact"], [/^Outside calling hours/, "hours"]]

const refused = (kind: RefusalKind, reason: string, status: number): Decision => ({ allowed: false, kind, reason, status })

/** The decision, from facts already read. No reads, no clock. */
export function contactDecision(channel: Channel, f: ContactFacts, o: { env?: CallEnv; quiet?: boolean } = {}): Decision {
  if (channel === "call") {
    const no = callRefusal({ env: o.env ?? SET_UP, slug: f.slug, holdReason: f.holdReason, phone: f.phone, dnc: f.dnc ?? f.house ?? null, quiet: o.quiet ?? false, needsSlug: f.needsSlug })
    return no ? refused(CALL_KINDS.find(([re]) => re.test(no.error))?.[1] ?? "setup", no.error, no.status) : { allowed: true }
  }
  // Refusals are kept under the lead key: with no key there is nothing to ask.
  if (!f.slug) return refused("no_key", NO_KEY, 409)
  if (f.holdReason) return refused("hold", `Owner contact is on hold: ${f.holdReason}`, 409)
  if (channel === "text") {
    if (!f.phone) return refused("no_phone", "No phone on file for this lead.", 409)
    const no = f.dnc ?? f.house
    return no ? refused("do_not_contact", no, 403) : { allowed: true }
  }
  const no = f.house ?? (f.dnc && !NUMBER_ONLY.includes(f.dnc) ? f.dnc : null)
  return no ? refused("do_not_contact", no, 403) : { allowed: true }
}

/** A call target (crm-call-target.ts) as the facts the decision reads. */
export const targetFacts = (t: CallTarget, house: string | null = null): ContactFacts =>
  ({ slug: t.slug, holdReason: t.holdReason, phone: t.phone, dnc: t.dnc, house, needsSlug: t.needsSlug })

export type LeadGate = {
  /** `phone`: one of the lead's own numbers; left out, the first. */
  decide: (channel: Channel, o?: { phone?: string; env?: CallEnv; quiet?: boolean }) => Decision
}

/** Each read once for this lead, however many numbers ask. A read that failed stays failed. */
function once(reads: TargetReads): TargetReads {
  const memo = <A extends string, T>(read: (a: A) => Promise<T>) => { const kept = new Map<A, Promise<T>>(); return (a: A) => { if (!kept.has(a)) kept.set(a, read(a)); return kept.get(a)! } }
  let ranked: Promise<ReadonlySet<string>> | null = null
  return { getLead: reads.getLead, rankedCodeCaseIds: () => (ranked ??= reads.rankedCodeCaseIds()), dncInputs: memo(reads.dncInputs), textedStop: memo(reads.textedStop), houseRefusal: memo(reads.houseRefusal) }
}

/** The gate for one lead already read (getLead): every check the call route
 *  runs, for each of the lead's numbers, plus the refusals of the house. A
 *  check that cannot be read refuses every channel. */
export async function leadContactGate(data: LeadData, reads: Partial<TargetReads> = {}): Promise<LeadGate> {
  const id = data.lead.id, slug = data.lead.pipeline_lead_key
  const r = once({ ...directReads, ...reads, getLead: async () => data })
  const first = await leadTarget(id, undefined, r)
  const byPhone = new Map<string, CallTarget | CallFailure>()
  for (const p of leadPhones(data)) byPhone.set(p, byPhone.size ? await leadTarget(id, p, r) : first)
  // A hold already refuses every channel, so the house is not asked about then.
  let house: string | null = null, unread = false
  if (slug && !("error" in first) && !first.holdReason) try { house = await r.houseRefusal(slug) } catch { unread = true }
  return {
    decide(channel, o = {}) {
      const t = o.phone ? byPhone.get(digits10(o.phone)) ?? { error: "That number is not on this lead.", status: 400 } : first
      if ("error" in t) return t.status === 404 ? refused("not_found", t.error, 404) : t.status === 400 ? refused("no_phone", t.error, 400) : refused("unread", UNREAD, 503)
      if (unread) return refused("unread", UNREAD, 503)
      return contactDecision(channel, targetFacts(t, house), o)
    },
  }
}
