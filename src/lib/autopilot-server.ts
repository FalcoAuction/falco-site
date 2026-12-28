import "server-only"
// The reads behind /crm/today. Out of the page so the daily safety check
// (gate-check.ts) runs this same code against its invented leads.
//
// Bounded on purpose: the ranked rows come from the lead list's own read
// (listLeads), and details are read for at most POOL_SIZE candidates, by
// primary key or lead key, in chunks. Nothing here writes, sends or dials.
// The operator's verdicts on the picks are not read here: the
// caller passes in who was marked a wrong pick today, and nothing else about
// a verdict reaches the selection.
//
// A read that decides who may appear (the staged record, the workflow, the
// call log, the promoted copy, the opt-outs, the call gate) throws when it
// fails, and the page then says it is not available. It never falls back to
// a shorter list.
// The two reads that only add evidence (field history, sale date changes) say
// so in `notes` when they fail.

import { callRefusal, type CallEnv } from "@/lib/crm-calls"
import { leadTarget } from "@/lib/crm-call-target"
import { listLeads, type LeadRow, type StagedLead } from "@/lib/crm-data"
import { rankedCodeCaseIds, rankedCodeCaseSources } from "@/lib/chattanooga-research"
import { houseOptOuts } from "@/lib/house-opt-outs"
import { contactHoldReason, leadPhones, type LeadData } from "@/lib/lead-contact"
import { leadProof, type OtherProof, type ProvenanceRow } from "@/lib/lead-proof"
import { metroDispositions } from "@/lib/nashville-codes"
import { pilotReview } from "@/lib/pilot-review"
import { eventText, type SaleEvent } from "@/lib/sale-results"
import { propertyKey } from "@/lib/same-property"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { trusteeNoticeHold } from "@/lib/trustee-notice"
import { valueRange, type ValueRange } from "@/lib/value-range"
import {
  MAX_PICKS, OPT_OUT_BATCH, WORKED_DAYS, centralDay, daysBetween, pickVerified, proofSummary, rankPool, saleDoubt, shortlist, tally,
  type CallCheck, type Candidate, type Detail, type MoneyInput, type Passed, type Pick_, type Reason, type RowFacts,
} from "@/lib/autopilot"

export type TodayCard = Pick_ & {
  address: string | null; owner: string | null; county: string | null; fitLabel: string; saleDate: string | null
  /** The pipeline lead key of the staged record. */
  leadKey: string
  routed: Detail["routed"]
  /** Everything the money line needs except the firms, which the page adds. */
  money: Omit<MoneyInput, "firms">
}
export type TodayResult =
  | { ok: true; day: string; today: string; ranked: number; picks: TodayCard[]
      /** Marked a wrong pick today, and still clear of every check. Not counted in the picks. */
      aside: TodayCard[]; passedOver: { reason: Reason; label: string; count: number }[]; notes: string[] }
  | { ok: false; error: string }

type Staged = StagedLead & { property_value_as_of: string | null; phone_metadata: Record<string, unknown> | null; mackie_notice_hold: string | null }
// The lead page's own columns (getLead in crm-data.ts), plus the two the proof card reads.
const STAGED = "id,bot_source,staged_at,staging_status,pipeline_lead_key,property_address,county,full_name,owner_name_records,email,phone,property_value,property_value_source,property_value_as_of,mortgage_balance,trustee_sale_date,distress_type,admin_notes,source_url,year_built,alternate_phones,raw_payload,phone_metadata,mackie_notice_hold,herald_elapsed_sale_date,shelby_value_review:phone_metadata->shelby_trustee_value_review,mt_review:phone_metadata->mt_juliet_issue_review,knoxville_review:phone_metadata->knoxville_hearing_review,city_review:phone_metadata->chattanooga_case_review"
const DAY = 86_400_000
// Whether calling is set up, and the hour, are the call button's business.
// The page asks only whether this owner may be called at all.
const SET_UP: CallEnv = { sid: "set", token: "set", from: "6155550100", operator: "6155550101" }

type Answer = PromiseLike<{ data: unknown; error: { message: string } | null }>
/** Every row for `ids`, `size` ids a request. Throws on any failed read. */
async function chunked<T>(what: string, ids: string[], size: number, read: (part: string[]) => Answer): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += size) {
    const { data, error } = await read(ids.slice(i, i + size))
    if (error || !Array.isArray(data)) throw new Error(`${what} could not be read`)
    out.push(...(data as T[]))
  }
  return out
}
/** null means the read failed. */
async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try { return await read() } catch (e) { console.error("today's five:", e instanceof Error ? e.message : e); return null }
}
const later = (a: string | null | undefined, b: string | null | undefined) => (!a ? b ?? null : !b ? a : a > b ? a : b)

const rowFacts = (r: LeadRow): RowFacts => ({
  id: r.staging_id, rank: r.rank, houseKey: propertyKey(r.property_address, r.county), fitLabel: r.fit_label, distressType: r.distress_type,
  saleDate: r.sale_date, status: r.status, lastWorkedAt: r.last_contact_at, followUpAt: r.next_action_at,
})

/** Up to `max` leads for today, each with its reason, weakest fact and next step, and everyone passed over by reason.
 *  `setAside` is the leads marked a wrong pick today: each is replaced by the next lead that clears every check. */
export async function todaysFive(now = new Date(), opts: { max?: number; setAside?: ReadonlySet<string> } = {}): Promise<TodayResult> {
  const db = supabaseAdmin
  if (!db) return { ok: false, error: "The database is not configured." }
  try {
    const listed = await listLeads("all")
    if (listed.error) return { ok: false, error: "The ranked list could not be read." }
    if (!listed.day) return { ok: false, error: "There is no ranked list yet." }
    const today = centralDay(now)
    const rowOf = new Map(listed.rows.map((r) => [r.staging_id, r]))
    const first = shortlist(listed.rows.map(rowFacts), today, now)
    const pool = first.pool.map((f) => rowOf.get(f.id)!)
    const ids = pool.map((r) => r.staging_id)

    // The staged records, ten a request: these carry the stored notice text.
    const staged = new Map((await chunked<Staged>("The lead records", ids, 10, (part) => db.from("homeowner_requests_staging").select(STAGED).in("id", part))).map((s) => [s.id, s]))
    // A hold or a refusal under any record of the house counts, so the other records' keys are asked about too.
    const slugOf = (r: LeadRow) => staged.get(r.staging_id)?.pipeline_lead_key ?? null
    const houseSlugs = (r: LeadRow) => [slugOf(r), ...(r.others ?? []).map((o) => o.slug)].filter((s): s is string => Boolean(s))
    const own = [...new Set(pool.map(slugOf).filter((s): s is string => Boolean(s)))], every = [...new Set(pool.flatMap(houseSlugs))]

    type Flow = { listing_slug: string; status: string | null; next_action_at: string | null; last_contact_at: string | null }
    type Logged = { listing_slug: string; occurred_at: string }
    type Live = { id: string; pipeline_lead_key: string; sale_date_last_seen_at: string | null; review: unknown; flag: unknown }
    const since = new Date(now.getTime() - WORKED_DAYS * DAY).toISOString()
    const [flows, logged, live, metro, rankedCases] = await Promise.all([
      chunked<Flow>("The workflow", own, 80, (part) => db.from("dialer_lead_workflow").select("listing_slug,status,next_action_at,last_contact_at").in("listing_slug", part)),
      chunked<Logged>("The call log", own, 80, (part) => db.from("dialer_activities").select("listing_slug,occurred_at").in("listing_slug", part).gte("occurred_at", since).order("occurred_at", { ascending: false }).limit(1000)),
      chunked<Live>("The promoted leads", every, 80, (part) => db.from("homeowner_requests").select("id,pipeline_lead_key,sale_date_last_seen_at,review:phone_metadata->trustee_notice_review,flag:phone_metadata->sale_status").eq("source", "bot").in("pipeline_lead_key", part).limit(1000)),
      metroDispositions(pool.map((r) => ({ id: r.staging_id, bot_source: r.bot_source }))),
      rankedCodeCaseIds(),
    ])
    const flowOf = new Map(flows.map((f) => [f.listing_slug, f]))
    const lastLogged = new Map<string, string>()
    for (const a of logged) lastLogged.set(a.listing_slug, later(lastLogged.get(a.listing_slug), a.occurred_at)!)
    const liveOf = new Map<string, Live[]>()
    for (const l of live) liveOf.set(l.pipeline_lead_key, [...(liveOf.get(l.pipeline_lead_key) ?? []), l])

    // Evidence only: a failed read is said on the page and never clears anything.
    const notes: string[] = []
    const liveIds = own.flatMap((s) => (liveOf.get(s) ?? []).map((l) => l.id))
    const otherIds = [...new Set(pool.flatMap((r) => (r.others ?? []).map((o) => o.staging_id)))]
    const [history, changes, otherRows] = await Promise.all([
      attempt(() => chunked<ProvenanceRow & { lead_id: string }>("The field history", liveIds, 20, (part) => db.from("lead_field_provenance").select("lead_id,field_name,value,source,fetched_at").in("lead_id", part).eq("field_name", "owner_name_records").order("fetched_at", { ascending: false }).limit(1000))),
      attempt(() => chunked<SaleEvent>("Sale date changes", ids, 80, (part) => db.from("sale_date_events").select("staging_id,kind,old_date,new_date,source,seen_at").in("staging_id", part).gte("seen_at", new Date(now.getTime() - 30 * DAY).toISOString()).order("seen_at", { ascending: false }).limit(1000))),
      attempt(() => chunked<OtherProof>("The other records", otherIds, 80, (part) => db.from("homeowner_requests_staging").select("id,bot_source,property_address,owner_name_records,property_value,property_value_source,trustee_sale_date").in("id", part))),
    ])
    if (!history) notes.push("The field history could not be read right now, so an owner a county record confirms may show as not confirmed.")
    if (!changes) notes.push("Sale date changes could not be read right now, so a cancelled or postponed sale may not be flagged here.")
    if (!otherRows) notes.push("Other records of these properties could not be read right now, so a second sale date may be missing here.")
    const latestChange = new Map<string, SaleEvent>()
    for (const e of changes ?? []) if (!latestChange.has(e.staging_id) || e.seen_at > latestChange.get(e.staging_id)!.seen_at) latestChange.set(e.staging_id, e)

    const money = new Map<string, TodayCard["money"]>(), shown = new Map<string, Detail["routed"]>()
    const candidates: Candidate[] = pool.map((row): Candidate => {
      const facts = rowFacts(row), lead = staged.get(row.staging_id), slug = lead?.pipeline_lead_key ?? null
      // No record, or no key to ask the opt-out and hold records with: never picked.
      if (!lead || !slug) return { ...facts, detail: null }
      const flow = flowOf.get(slug)
      const copies = houseSlugs(row).flatMap((s) => liveOf.get(s) ?? [])
      const noticeHold = copies.map((l) => trusteeNoticeHold({ trustee_notice_review: l.review, sale_status: l.flag })).find(Boolean) ?? lead.mackie_notice_hold ?? null
      const data: LeadData = { metroDisposition: metro.get(lead.id) ?? null, noticeHold, lead, opp: row, workflow: null, activities: [] }
      const held = contactHoldReason(data, rankedCases)
      const route = pilotReview(lead.raw_payload)?.route
      // The date the lead page shows: a code case has none.
      const saleDate = rankedCodeCaseSources.includes(lead.bot_source) ? null : lead.trustee_sale_date || row.sale_date || null
      const meta = lead.phone_metadata ?? {}
      const others = otherRows ? otherRows.filter((o) => (row.others ?? []).some((x) => x.staging_id === o.id)) : null
      const provenance = history ? history.filter((h) => (liveOf.get(slug) ?? []).some((l) => l.id === h.lead_id)) : null
      const proof = proofSummary(leadProof({ lead, saleShown: saleDate, contactHeld: !!held, meta, valueAsOf: lead.property_value_as_of, provenance, others, today }))
      const range: ValueRange = valueRange({
        lead: { property_value: lead.property_value ?? row.property_value ?? null, property_value_source: lead.property_value_source, raw_payload: lead.raw_payload },
        meta, others: (row.others ?? []).map((o) => o.property_value), year: Number(today.slice(0, 4)),
      })
      const change = latestChange.get(lead.id)
      const seen = later((liveOf.get(slug) ?? []).map((l) => l.sale_date_last_seen_at).filter(Boolean).sort().pop(), (meta.notice_tracking as { last_seen_at?: string } | undefined)?.last_seen_at)
      money.set(lead.id, { range, lead, meta, saleDate, today, county: lead.county })
      shown.set(lead.id, row.routed ? { firmName: row.routed.firmName, outcome: row.routed.outcome } : null)
      return {
        ...facts, saleDate, status: flow?.status ?? null, followUpAt: flow?.next_action_at ?? null,
        lastWorkedAt: later(flow?.last_contact_at, lastLogged.get(slug)),
        detail: {
          rejected: lead.staging_status === "rejected",
          hold: held, elapsed: /elapsed/i.test(held ?? ""),
          research: /research|historical/i.test(held ?? "") || route === "research_hold" || route === "removed",
          owner: proof.owner, addressConfirmed: proof.addressConfirmed,
          saleDoubt: saleDoubt({ hasSale: !!saleDate, conflict: proof.saleConflict, sourced: proof.saleSourced,
            change: change && (change.kind === "cancelled" || change.kind === "not_listed" || (change.kind === "postponed" && !change.new_date)) ? eventText(change) : null,
            seenDaysAgo: seen ? daysBetween(centralDay(seen), today) : null }),
          value: range, loanOnFile: proof.loanOnFile, hasPhone: leadPhones(data).length > 0, routed: shown.get(lead.id) ?? null,
        },
      }
    })

    const ranked = rankPool(candidates, today, now)
    // Opt-outs under any record of the house, asked for the next few leads in
    // line at a time. A failed read throws, and the page shows nothing.
    const order = ranked.qualified.map((q) => q.id), refused = new Map<string, string | null>()
    const optedOut = async (id: string): Promise<string | null> => {
      if (!refused.has(id)) {
        const next = order.slice(order.indexOf(id), order.indexOf(id) + OPT_OUT_BATCH).filter((x) => !refused.has(x))
        const found = await houseOptOuts([...new Set(next.flatMap((x) => houseSlugs(rowOf.get(x)!)))])
        for (const x of next) refused.set(x, houseSlugs(rowOf.get(x)!).map((s) => found.get(s)).find(Boolean) ?? null)
      }
      return refused.get(id) ?? null
    }
    // The call gate has the last word on every lead shown: the same function a click to call runs.
    const verify = async (id: string): Promise<CallCheck> => {
      if (await optedOut(id)) return { ok: false, reason: "opt_out" }
      const t = await leadTarget(id, undefined)
      if ("error" in t && t.status !== 404) throw new Error("The call and do-not-call checks could not be read")
      if ("error" in t) return { ok: false, reason: "unchecked" }
      if (t.holdReason) return { ok: false, reason: "hold" }
      if (t.dnc) return { ok: false, reason: "opt_out" }
      return { ok: true, canCall: !callRefusal({ env: SET_UP, ...t, quiet: false }) }
    }
    const chosen = await pickVerified(ranked.qualified, verify, opts.max ?? MAX_PICKS, opts.setAside)
    const passed: Passed[] = [...first.passed, ...ranked.passed, ...chosen.passed]
    const card = (p: Pick_): TodayCard => {
      const row = rowOf.get(p.id)!, m = money.get(p.id)!
      return { ...p, address: row.property_address, owner: row.owner_name, county: row.county, fitLabel: row.fit_label, saleDate: m.saleDate, leadKey: slugOf(row)!, routed: shown.get(p.id) ?? null, money: m }
    }
    return { ok: true, day: listed.day, today, ranked: listed.rows.length, picks: chosen.picks.map(card), aside: chosen.aside.map(card), passedOver: tally(passed), notes }
  } catch (e) {
    console.error("today's five:", e instanceof Error ? e.message : e)
    return { ok: false, error: e instanceof Error && /could not be read|Unable to|unavailable/i.test(e.message) ? e.message.replace(/\.?$/, ".") : "A read failed." }
  }
}
