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
// The slow part (the ranked list and the closer look at up to POOL_SIZE
// candidates) is worked out once per Central day and kept (today-snapshot.ts).
// A load that finds the kept list skips that part and nothing else: for each
// lead it is about to show it reads the record, the holds, the workflow and
// the call log again by id, then asks the opt-out records and the call gate,
// in that order, with the same functions a load without a kept list uses.
// The kept list is never a reason to show a lead. Without a kept list (before
// its migration, or when it cannot be read or written) everything is worked
// out on the spot, as it was before.
//
// A read that decides who may appear (the staged record, the workflow, the
// call log, the promoted copy, the opt-outs, the call gate) throws when it
// fails, and the page then says it is not available. It never falls back to
// a shorter list.
// The two reads that only add evidence (field history, sale date changes) say
// so in `notes` when they fail.
//
// The call gate is asked for each lead shown, and its reads are shared across
// the load (gateReads): the ranked city cases once, the opt-out answer the
// batched search above already holds, and the lead records, do-not-call flags
// and stop texts of the next few leads together. The checks and their order
// are the click-to-call's own (crm-call-target.ts); only where the facts come
// from changes. A shared read that fails throws, and the page shows nothing.

import { AUCTION_FIRMS } from "@/lib/auction-firms"
import { contactDecision, targetFacts } from "@/lib/contact-gate"
import { leadTarget, type TargetReads } from "@/lib/crm-call-target"
import { digits10 } from "@/lib/crm-calls"
import { dncInputs, dncInputsFor, textedStop } from "@/lib/crm-calls-server"
import { getLead, latestOpportunityDay, listLeads, type LeadRow, type StagedLead } from "@/lib/crm-data"
import { rankedCodeCaseIds, rankedCodeCaseSources, researchOnlySources } from "@/lib/chattanooga-research"
import { houseOptOuts, houseRefusal, stoppedNumbers } from "@/lib/house-opt-outs"
import { contactHoldReason, leadPhones, type LeadData } from "@/lib/lead-contact"
import { leadProof, type OtherProof, type ProvenanceRow } from "@/lib/lead-proof"
import { metroDispositions } from "@/lib/nashville-codes"
import { routedTags } from "@/lib/partner-routing-server"
import { pilotReview } from "@/lib/pilot-review"
import { eventText, type SaleEvent } from "@/lib/sale-results"
import { propertyKey } from "@/lib/same-property"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { passedCounts, passedFrom, type SnapshotStore, type StoredLead, type TodaySnapshot } from "@/lib/today-snapshot"
import { databaseStore } from "@/lib/today-snapshot-server"
import { trusteeNoticeHold } from "@/lib/trustee-notice"
import { valueRange, type ValueRange } from "@/lib/value-range"
import {
  MAX_PICKS, OPT_OUT_BATCH, WORKED_DAYS, centralDay, daysBetween, detailExclusion, exclusion, followUpDue, moneyLine, pickVerified, proofSummary, rankPool, saleDoubt, shortlist, tally,
  type CallCheck, type Candidate, type Detail, type Pick_, type Qualified, type Reason, type RowFacts,
} from "@/lib/autopilot"

export type TodayCard = Pick_ & {
  address: string | null; owner: string | null; county: string | null; fitLabel: string; saleDate: string | null
  /** The pipeline lead key of the staged record. */
  leadKey: string
  routed: Detail["routed"]
  /** The money line, in words. */
  money: StoredLead["money"]
}
export type TodayResult =
  | { ok: true; day: string; today: string; ranked: number
      /** When the candidates were worked out: this load, or earlier today when the kept list was used. */
      listedAt: string; picks: TodayCard[]
      /** Marked a wrong pick today, and still clear of every check. Not counted in the picks. */
      aside: TodayCard[]; passedOver: { reason: Reason; label: string; count: number }[]; notes: string[] }
  | { ok: false; error: string }

type Staged = StagedLead & { property_value_as_of: string | null; phone_metadata: Record<string, unknown> | null; mackie_notice_hold: string | null }
// The lead page's own columns (getLead in crm-data.ts), plus the two the proof card reads.
const STAGED = "id,bot_source,staged_at,staging_status,pipeline_lead_key,property_address,county,full_name,owner_name_records,email,phone,property_value,property_value_source,property_value_as_of,mortgage_balance,trustee_sale_date,distress_type,admin_notes,source_url,year_built,alternate_phones,raw_payload,phone_metadata,mackie_notice_hold,herald_elapsed_sale_date,shelby_value_review:phone_metadata->shelby_trustee_value_review,mt_review:phone_metadata->mt_juliet_issue_review,knoxville_review:phone_metadata->knoxville_hearing_review,city_review:phone_metadata->chattanooga_case_review"
const DAY = 86_400_000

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

type Flow = { listing_slug: string; status: string | null; next_action_at: string | null; last_contact_at: string | null }
type Logged = { listing_slug: string; occurred_at: string }
type Live = { id: string; pipeline_lead_key: string; sale_date_last_seen_at: string | null; review: unknown; flag: unknown }

// The reads both a fresh list and a kept one make, by primary key or lead key.
/** The staged records, ten a request: these carry the stored notice text. */
const readStaged = (ids: string[]) => chunked<Staged>("The lead records", ids, 10, (part) => supabaseAdmin!.from("homeowner_requests_staging").select(STAGED).in("id", part))
const readFlows = (slugs: string[]) => chunked<Flow>("The workflow", slugs, 80, (part) => supabaseAdmin!.from("dialer_lead_workflow").select("listing_slug,status,next_action_at,last_contact_at").in("listing_slug", part))
const readLogged = (slugs: string[], now: Date) => chunked<Logged>("The call log", slugs, 80, (part) => supabaseAdmin!.from("dialer_activities").select("listing_slug,occurred_at").in("listing_slug", part)
  .gte("occurred_at", new Date(now.getTime() - WORKED_DAYS * DAY).toISOString()).order("occurred_at", { ascending: false }).limit(1000))
const readCopies = (slugs: string[]) => chunked<Live>("The promoted leads", slugs, 80, (part) => supabaseAdmin!.from("homeowner_requests")
  .select("id,pipeline_lead_key,sale_date_last_seen_at,review:phone_metadata->trustee_notice_review,flag:phone_metadata->sale_status").eq("source", "bot").in("pipeline_lead_key", part).limit(1000))

function byKey(live: Live[]): Map<string, Live[]> {
  const out = new Map<string, Live[]>()
  for (const l of live) out.set(l.pipeline_lead_key, [...(out.get(l.pipeline_lead_key) ?? []), l])
  return out
}
/** Lead key -> status, follow-up date and the latest logged call or note. */
function workedFacts(flows: Flow[], logged: Logged[]): (slug: string) => Pick<RowFacts, "status" | "followUpAt" | "lastWorkedAt"> {
  const flowOf = new Map(flows.map((f) => [f.listing_slug, f]))
  const lastLogged = new Map<string, string>()
  for (const a of logged) lastLogged.set(a.listing_slug, later(lastLogged.get(a.listing_slug), a.occurred_at)!)
  return (slug) => { const flow = flowOf.get(slug); return { status: flow?.status ?? null, followUpAt: flow?.next_action_at ?? null, lastWorkedAt: later(flow?.last_contact_at, lastLogged.get(slug)) } }
}
/** The date the lead page shows: a code case has none. */
const saleDateOf = (lead: Staged, listed: string | null) => (rankedCodeCaseSources.includes(lead.bot_source) ? null : lead.trustee_sale_date || listed || null)

/** Whether a record is rejected, and whether owner contact is on hold and why, from the records as they are right now.
 *  A fresh list and a kept one both decide it here. `copies` are the promoted copies of every record of the house. */
function standing(lead: Staged, opp: LeadData["opp"], copies: Live[], metro: Map<string, string>, rankedCases: ReadonlySet<string>) {
  const noticeHold = copies.map((l) => trusteeNoticeHold({ trustee_notice_review: l.review, sale_status: l.flag })).find(Boolean) ?? lead.mackie_notice_hold ?? null
  const data: LeadData = { metroDisposition: metro.get(lead.id) ?? null, noticeHold, lead, opp, workflow: null, activities: [] }
  const held = contactHoldReason(data, rankedCases)
  const route = pilotReview(lead.raw_payload)?.route
  const flags: Pick<Detail, "rejected" | "hold" | "elapsed" | "research"> = { rejected: lead.staging_status === "rejected", hold: held, elapsed: /elapsed/i.test(held ?? ""),
    research: /research|historical/i.test(held ?? "") || route === "research_hold" || route === "removed" }
  return { data, held, flags }
}

const asQualified = (l: StoredLead, today: string): Qualified => ({ ...l.facts, detail: l.detail, days: daysBetween(today, l.facts.saleDate), followUpDue: followUpDue(l.facts, today) })

/** The slow part: the ranked list, the closer look at the first POOL_SIZE candidates, and everyone who clears, in order.
 *  Opt-outs and the call gate are not asked here: they are asked on every load, for the leads about to be shown. */
async function screen(now: Date, today: string, rankedCodeCases: () => Promise<ReadonlySet<string>>): Promise<TodaySnapshot | { error: string }> {
  const db = supabaseAdmin!
  const listed = await listLeads("all")
  if (listed.error) return { error: "The ranked list could not be read." }
  if (!listed.day) return { error: "There is no ranked list yet." }
  const rowOf = new Map(listed.rows.map((r) => [r.staging_id, r]))
  const first = shortlist(listed.rows.map(rowFacts), today, now)
  const pool = first.pool.map((f) => rowOf.get(f.id)!)
  const ids = pool.map((r) => r.staging_id)

  const staged = new Map((await readStaged(ids)).map((s) => [s.id, s]))
  // A hold or a refusal under any record of the house counts, so the other records' keys are asked about too.
  const slugOf = (r: LeadRow) => staged.get(r.staging_id)?.pipeline_lead_key ?? null
  const houseSlugs = (r: LeadRow) => [slugOf(r), ...(r.others ?? []).map((o) => o.slug)].filter((s): s is string => Boolean(s))
  const own = [...new Set(pool.map(slugOf).filter((s): s is string => Boolean(s)))], every = [...new Set(pool.flatMap(houseSlugs))]

  const [flows, logged, live, metro, rankedCases] = await Promise.all([
    readFlows(own), readLogged(own, now), readCopies(every),
    metroDispositions(pool.map((r) => ({ id: r.staging_id, bot_source: r.bot_source }))),
    rankedCodeCases(),
  ])
  const worked = workedFacts(flows, logged), liveOf = byKey(live)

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

  const money = new Map<string, () => StoredLead["money"]>()
  const candidates: Candidate[] = pool.map((row): Candidate => {
    const facts = rowFacts(row), lead = staged.get(row.staging_id), slug = lead?.pipeline_lead_key ?? null
    // No record, or no key to ask the opt-out and hold records with: never picked.
    if (!lead || !slug) return { ...facts, detail: null }
    const { data, held, flags } = standing(lead, row, houseSlugs(row).flatMap((s) => liveOf.get(s) ?? []), metro, rankedCases)
    const saleDate = saleDateOf(lead, row.sale_date)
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
    money.set(lead.id, () => moneyLine({ range, lead, meta, saleDate, today, county: lead.county, firms: AUCTION_FIRMS }))
    return {
      ...facts, saleDate, ...worked(slug),
      detail: {
        ...flags,
        owner: proof.owner, addressConfirmed: proof.addressConfirmed,
        saleDoubt: saleDoubt({ hasSale: !!saleDate, conflict: proof.saleConflict, sourced: proof.saleSourced,
          change: change && (change.kind === "cancelled" || change.kind === "not_listed" || (change.kind === "postponed" && !change.new_date)) ? eventText(change) : null,
          seenDaysAgo: seen ? daysBetween(centralDay(seen), today) : null }),
        // Only the figures the cards use: the kept list does not carry the working behind them.
        value: { low: range.low, high: range.high, best: range.best, sources: range.sources, check: range.check, reason: range.reason },
        loanOnFile: proof.loanOnFile, hasPhone: leadPhones(data).length > 0,
        routed: row.routed ? { firmName: row.routed.firmName, outcome: row.routed.outcome } : null,
      },
    }
  })

  const ranked = rankPool(candidates, today, now)
  // The candidates that cleared but lost their house's one place: a hold on one of them later still holds the house.
  const houseOf = new Map(candidates.map((c) => [c.id, c.houseKey])), spare = new Map<string, string[]>()
  for (const p of ranked.passed) {
    const house = p.reason === "same_house" ? houseOf.get(p.id) : null
    if (house) spare.set(house, [...(spare.get(house) ?? []), p.id])
  }
  return {
    day: today, rankedDay: listed.day, computedAt: now.toISOString(), ranked: listed.rows.length, notes, passed: passedCounts([...first.passed, ...ranked.passed]),
    pool: ranked.qualified.map((q): StoredLead => {
      const row = rowOf.get(q.id)!
      const facts: RowFacts = { id: q.id, rank: q.rank, houseKey: q.houseKey, fitLabel: q.fitLabel, distressType: q.distressType, saleDate: q.saleDate, status: q.status, lastWorkedAt: q.lastWorkedAt, followUpAt: q.followUpAt }
      return { facts, detail: q.detail, leadKey: slugOf(row)!, houseKeys: houseSlugs(row), listSaleDate: row.sale_date, address: row.property_address, owner: row.owner_name, county: row.county, money: money.get(q.id)!(),
        kin: (q.houseKey ? spare.get(q.houseKey) ?? [] : []).map((id) => ({ id, houseKeys: houseSlugs(rowOf.get(id)!) })) }
    }),
  }
}

// A kept lead was on the ranked list the kept list was built from, and a newer ranking replaces the kept list.
const RANKED = {} as NonNullable<LeadData["opp"]>

/** For leads read back from the kept list: everything about them that can change during the day, read again by id.
 *  `why` is the reason a lead may no longer be shown (rejected, held, research only, elapsed, closed, worked, sale
 *  passed, or its record could not be found), decided by the same rules a fresh list uses. */
async function readAgain(batch: StoredLead[], now: Date, today: string, rankedCodeCases: () => Promise<ReadonlySet<string>>): Promise<Map<string, { why: Reason | null; now: Qualified }>> {
  const staged = new Map((await readStaged([...new Set(batch.flatMap((l) => [l.facts.id, ...l.kin.map((k) => k.id)]))])).map((s) => [s.id, s]))
  const own = [...new Set(batch.map((l) => l.leadKey))], every = [...new Set(batch.flatMap((l) => [...l.houseKeys, ...l.kin.flatMap((k) => k.houseKeys)]))]
  const found = [...staged.values()]
  const [flows, logged, live, metro, rankedCases, routed] = await Promise.all([
    readFlows(own), readLogged(own, now), readCopies(every),
    metroDispositions(found.map((s) => ({ id: s.id, bot_source: s.bot_source }))),
    // Only a city code source asks which cases are ranked.
    found.some((s) => researchOnlySources.includes(s.bot_source)) ? rankedCodeCases() : new Set<string>(),
    // A hand-off to a firm made since the list was kept changes the next step. A failed read keeps what was kept.
    routedTags(batch.map((l) => l.facts.id)),
  ])
  const worked = workedFacts(flows, logged), liveOf = byKey(live)
  const flagsOf = (id: string, keys: string[]) => { const lead = staged.get(id); return lead ? standing(lead, RANKED, keys.flatMap((s) => liveOf.get(s) ?? []), metro, rankedCases) : null }
  const out = new Map<string, { why: Reason | null; now: Qualified }>()
  for (const l of batch) {
    const lead = staged.get(l.facts.id), mine = flagsOf(l.facts.id, l.houseKeys)
    // The record is gone, or its key changed, so the kept house keys no longer cover it: not shown.
    if (!lead || !mine || lead.pipeline_lead_key !== l.leadKey) { out.set(l.facts.id, { why: "unchecked", now: asQualified(l, today) }); continue }
    const facts: RowFacts = { ...l.facts, saleDate: saleDateOf(lead, l.listSaleDate), ...worked(l.leadKey) }
    const tag = routed.get(l.facts.id)
    const detail: Detail = { ...l.detail, ...mine.flags, hasPhone: leadPhones(mine.data).length > 0, routed: tag ? { firmName: tag.firmName, outcome: tag.outcome } : l.detail.routed }
    const houseHeld = l.kin.some((k) => { const other = flagsOf(k.id, k.houseKeys); return !!other && detailExclusion({ ...l.detail, ...other.flags }) === "hold" })
    out.set(l.facts.id, { why: exclusion({ ...facts, detail }, today, now) ?? (houseHeld ? "hold" : null), now: { ...facts, detail, days: daysBetween(today, facts.saleDate), followUpDue: followUpDue(facts, today) } })
  }
  return out
}

// The gate reads the lead for its holds and numbers only, never its workflow or activity log.
const leadOnly = (id: string) => getLead(id, false)

/** The call gate's answer for one lead: the same function a click to call runs. Throws when it cannot be read.
 *  `reads`: facts this load already holds (todaysFive's gateReads). Left out, every read is made for this lead alone. */
export async function callGate(id: string, reads: Partial<TargetReads> = {}): Promise<CallCheck> {
  const t = await leadTarget(id, undefined, { getLead: leadOnly, ...reads })
  if ("error" in t && t.status !== 404) throw new Error("The call and do-not-call checks could not be read")
  if ("error" in t) return { ok: false, reason: "unchecked" }
  if (t.holdReason) return { ok: false, reason: "hold" }
  if (t.dnc) return { ok: false, reason: "opt_out" }
  // Whether calling is set up, and the hour, are the call button's business: the gate is asked only whether this owner may be called at all.
  return { ok: true, canCall: contactDecision("call", targetFacts(t)).allowed }
}

/** The kept list for today, when there is one and the nightly ranking has not been rebuilt since. */
async function keptList(store: SnapshotStore, today: string): Promise<TodaySnapshot | null> {
  const kept = await store.read(today).catch(() => null)
  if (!kept || kept.day !== today) return null
  const rankedDay = await latestOpportunityDay().catch(() => null)
  return rankedDay && String(rankedDay).slice(0, 10) === kept.rankedDay ? kept : null
}

/** Up to `max` leads for today, each with its reason, weakest fact and next step, and everyone passed over by reason.
 *  `setAside` is the leads marked a wrong pick today: each is replaced by the next lead that clears every check.
 *  `store` is where the day's candidates are kept; null works everything out on the spot and keeps nothing. */
export async function todaysFive(now = new Date(), opts: { max?: number; setAside?: ReadonlySet<string>; store?: SnapshotStore | null } = {}): Promise<TodayResult> {
  if (!supabaseAdmin) return { ok: false, error: "The database is not configured." }
  try {
    const today = centralDay(now), store = opts.store === undefined ? databaseStore : opts.store
    const kept = store ? await keptList(store, today) : null
    // The ranked city cases, read at most once a load, whoever asks first.
    let cases: Promise<ReadonlySet<string>> | null = null
    const rankedCodeCases = () => (cases ??= rankedCodeCaseIds())
    const list = kept ?? await screen(now, today, rankedCodeCases)
    if ("error" in list) return { ok: false, error: list.error }
    if (!kept && store) await store.write(list).catch(() => undefined)

    const of = new Map(list.pool.map((l) => [l.facts.id, l])), order = list.pool.map((l) => l.facts.id)
    const max = opts.max ?? MAX_PICKS
    const nextFew = (id: string, done: Map<string, unknown>, size: number) => order.slice(order.indexOf(id), order.indexOf(id) + size).filter((x) => !done.has(x))
    // Opt-outs under any record of the house, asked for the next few leads in
    // line at a time. A failed read throws, and the page shows nothing.
    const refused = new Map<string, string | null>(), houseAnswer = new Map<string, string | null>()
    const optedOut = async (id: string): Promise<string | null> => {
      if (!refused.has(id)) {
        const next = nextFew(id, refused, OPT_OUT_BATCH), keys = [...new Set(next.flatMap((x) => of.get(x)!.houseKeys))]
        const found = await houseOptOuts(keys)
        // Kept by lead key too: it is the answer the call gate would search for again, one lead at a time.
        for (const s of keys) houseAnswer.set(s, found.get(s) ?? null)
        for (const x of next) refused.set(x, of.get(x)!.houseKeys.map((s) => found.get(s)).find(Boolean) ?? null)
      }
      return refused.get(id) ?? null
    }
    // A kept lead is read again before anything else is asked about it: as many at a time as the page shows,
    // since these reads carry each record's stored notice text.
    const current = new Map<string, { why: Reason | null; now: Qualified }>()
    const readNow = async (id: string) => {
      if (!current.has(id)) for (const [x, v] of await readAgain(nextFew(id, current, max).map((x) => of.get(x)!), now, today, rankedCodeCases)) current.set(x, v)
      return current.get(id)!
    }
    // What the call gate reads, for the next few leads still in the running: each record, then their do-not-call flags
    // and stop texts together. A lead or number not read here is read by the gate itself, as on a click to call.
    const records = new Map<string, Awaited<ReturnType<typeof getLead>>>(), flags = new Map<string, Awaited<ReturnType<typeof dncInputs>>>(), stops = new Map<string, boolean>()
    const prepare = async (id: string) => {
      if (records.has(id)) return
      const next = nextFew(id, records, max).filter((x) => x === id || (!current.get(x)?.why && !refused.get(x)))
      const read = await Promise.all(next.map(leadOnly))
      const asked = read.flatMap((d) => { const slug = d?.lead.pipeline_lead_key, phone = d ? leadPhones(d)[0] : null; return slug && phone ? [{ slug, phone }] : [] })
      const [inputs, stopped] = await Promise.all([dncInputsFor(asked.map((a) => a.slug)), stoppedNumbers([...new Set(asked.map((a) => a.phone))])])
      for (const [slug, v] of inputs) flags.set(slug, v)
      for (const a of asked) stops.set(a.phone, stopped.has(a.phone))
      next.forEach((x, i) => records.set(x, read[i]))
    }
    const gateReads: TargetReads = {
      getLead: async (id) => (records.has(id) ? records.get(id)! : leadOnly(id)),
      rankedCodeCaseIds: rankedCodeCases,
      dncInputs: async (slug) => flags.get(slug) ?? dncInputs(slug),
      textedStop: async (phone) => stops.get(digits10(phone)) ?? textedStop(phone),
      houseRefusal: async (slug) => (houseAnswer.has(slug) ? houseAnswer.get(slug)! : houseRefusal(slug)),
    }
    // The call gate has the last word on every lead shown: the same function a click to call runs.
    const shown = new Map<string, Qualified>()
    const verify = async (id: string): Promise<CallCheck> => {
      const live = kept ? await readNow(id) : { why: null, now: asQualified(of.get(id)!, today) }
      if (live.why) return { ok: false, reason: live.why }
      if (await optedOut(id)) return { ok: false, reason: "opt_out" }
      await prepare(id)
      const gate = await callGate(id, gateReads)
      if (gate.ok) shown.set(id, live.now)
      return gate.ok ? { ...gate, now: live.now } : gate
    }
    const chosen = await pickVerified(list.pool.map((l) => asQualified(l, today)), verify, max, opts.setAside)
    const card = (p: Pick_): TodayCard => {
      const l = of.get(p.id)!
      return { ...p, address: l.address, owner: l.owner, county: l.county, fitLabel: l.facts.fitLabel, saleDate: (shown.get(p.id) ?? l.facts).saleDate, leadKey: l.leadKey, routed: (shown.get(p.id) ?? l).detail.routed, money: l.money }
    }
    return { ok: true, day: list.rankedDay, today, ranked: list.ranked, listedAt: list.computedAt, picks: chosen.picks.map(card), aside: chosen.aside.map(card),
      passedOver: tally([...passedFrom(list.passed), ...chosen.passed]), notes: list.notes }
  } catch (e) {
    console.error("today's five:", e instanceof Error ? e.message : e)
    return { ok: false, error: e instanceof Error && /could not be read|Unable to|unavailable/i.test(e.message) ? e.message.replace(/\.?$/, ".") : "A read failed." }
  }
}
