import "server-only"
// The reads behind /crm/routes and its run sheet: the ranked list, every hold
// a letter or a call would honor, and the geocoder. Fails closed: any hold
// lookup that errors throws, and the page shows the error and no stops.
//
// Reads are keyed and small: one county's ranked rows, then the records of at
// most POOL houses by id. Full payloads are read only for those, because the
// contact-hold rules (lead-contact.ts) look across many of their fields.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { FL_COUNTIES, latestOpportunityDay, listLeads, type Opportunity, type StagedLead, type ViewKey } from "@/lib/crm-data"
import { rankedCodeCaseIds, rankedCodeCaseSources } from "@/lib/chattanooga-research"
import { metroDispositions } from "@/lib/nashville-codes"
import { landEvidence } from "@/lib/land-evidence"
import { contactHoldReason, phonesOf } from "@/lib/lead-contact"
import { OPTOUT_RE, chicagoDate, digits10 } from "@/lib/crm-calls"
import { parseAddress } from "@/lib/mail-letters"
import { pilotReview } from "@/lib/pilot-review"
import { groupSameProperty, propertyKey } from "@/lib/same-property"
import { trusteeNoticeHold } from "@/lib/trustee-notice"
import { geocode, geocodeAll } from "@/lib/geocode"
import { COMPUTER_WAYPOINTS, PHONE_WAYPOINTS, exclusionReason, isBankruptcy, isDnc, opener, orderStops, pathMiles, pickCluster, splitLegs, withState,
  type Leg, type Point, type RecordFacts } from "@/lib/door-routes"

/** Ranked leads looked at for one route. */
export const POOL = 60
export const MAX_STOPS = 20
export const ROUTE_TYPES: { key: ViewKey; label: string }[] = [
  { key: "all", label: "All ranked" }, { key: "soon", label: "Sale in 14 days" }, { key: "foreclosure", label: "Foreclosure" },
  { key: "estate", label: "Estates" }, { key: "tax", label: "Tax sale" }, { key: "court", label: "Court sale" }, { key: "code", label: "Code violation" },
]

/** A message meant for the screen. */
export class RouteError extends Error {}

export type Stop = {
  id: string; slug: string; address: string; county: string | null; owner: string | null; why: string
  saleDate: string | null; saleNote: string | null; livesThere: string; opener: string; lastContact: string | null
}
export type RoutePlan = {
  county: string; start: string | null; stops: Stop[]; phoneLegs: Leg[]; computerLegs: Leg[]; miles: number
  unplaced: { id: string; address: string; reason: string }[]; excluded: { reason: string; n: number }[]; looked: number; notPicked: number
}
export type RunStop = { ok: true; stop: Stop } | { ok: false; id: string; address: string | null; reason: string }

type RankedRow = Opportunity
type Staged = StagedLead & { mackie_notice_hold: string | null; dnc: unknown; dnc_status: unknown; review: unknown; flag: unknown; stack: unknown; traced: unknown }
type Assessed = { row: RankedRow; reason: string | null; address: string; stop: Stop | null }

const STAGED_COLS = "id,bot_source,staged_at,staging_status,pipeline_lead_key,property_address,county,full_name,owner_name_records,email,phone,property_value,property_value_source," +
  "mortgage_balance,trustee_sale_date,distress_type,admin_notes,source_url,year_built,alternate_phones,raw_payload,mackie_notice_hold,herald_elapsed_sale_date," +
  "dnc:phone_metadata->dnc,dnc_status:phone_metadata->dnc_status,review:phone_metadata->trustee_notice_review,flag:phone_metadata->sale_status," +
  "stack:phone_metadata->distress_stack,traced:phone_metadata->batchdata_skip_trace->all_phones"
const RANKED_COLS = "rank,staging_id,bot_source,distress_type,county,property_address,owner_name,property_value,expected_fee,fit_label,score,sale_date,contact"
const CAP = 1000 // PostgREST returns at most this many rows a request

const HOLDS_DOWN = "A hold lookup failed, so no stops are shown. Try again in a minute."

function db() {
  if (!supabaseAdmin) throw new RouteError("Database not configured.")
  return supabaseAdmin
}
/** The rows, or a refusal. A page as long as the API allows may be cut short, so it does not pass as complete. */
async function must<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await query
  if (error || !Array.isArray(data) || data.length >= CAP) throw new RouteError(HOLDS_DOWN)
  return data as T[]
}
async function inChunks<T>(keys: string[], size: number, read: (part: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < keys.length; i += size) out.push(...await must<T>(read(keys.slice(i, i + size))))
  return out
}

/** Every ranked record in these counties, held ones included: a held record
 *  must be found at its house, not quietly missing from it. */
async function countyRecords(counties: string[]): Promise<RankedRow[]> {
  const day = await latestOpportunityDay()
  if (!day) throw new RouteError("The ranked list could not be read.")
  const rows: RankedRow[] = []
  for (let from = 0; ; from += CAP) {
    const { data, error } = await db().from("crm_visible_opportunities").select(RANKED_COLS).eq("captured_on", day).in("county", counties).order("staging_id").range(from, from + CAP - 1)
    if (error) throw new RouteError("The ranked list could not be read.")
    rows.push(...((data ?? []) as unknown as RankedRow[]))
    if ((data?.length ?? 0) < CAP) return rows
  }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const day10 = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : "")

/** Whether the owner likely lives in the house, and what says so. */
export function livesThere(raw: Record<string, unknown>, address: string | null): string {
  if (/^true$/i.test(String(raw.owner_occupied))) return "Likely yes. The record says owner occupied."
  if (/^false$/i.test(String(raw.owner_occupied))) return "Likely no. The record says not owner occupied."
  const mailing = [raw.mailing_address, obj(raw.property_lane).mailing, obj(raw.metro_parcel).owner_mailing, obj(raw.comptroller_parcel).owner_mailing, obj(raw.padctn).mailing_address, obj(raw.tpad).mailing_address]
    .map((m) => parseAddress(str(m))).find(Boolean)
  const house = propertyKey((address ?? "").split(",")[0], null)
  if (!mailing || !house) return "Not known. No owner mailing address on file."
  return propertyKey(mailing.street, null) === house ? "Likely yes. The owner's mail goes to this house." : `Likely no. The owner's mail goes to ${mailing.cityLine.replace(/\s+\d{5}(-\d{4})?$/, "")}.`
}

const HELD_ROUTES: Record<string, string> = { research_hold: "research hold on the review card", removed: "removed on the review card", professional_relationship: "handled through a professional, not at the door" }

function holdOf(lead: Staged, notice: string | null, metro: string | null, opp: RankedRow | null, ranked: ReadonlySet<string>): string | null {
  const raw = obj(lead.raw_payload)
  if (lead.staging_status === "rejected") return "the record was rejected"
  if (notice) return "trustee notice under review"
  if (lead.herald_elapsed_sale_date) return "advertised sale date elapsed"
  if (String(obj(raw.probate_review).contact_hold) === "true") return "probate contact hold"
  const pilot = pilotReview(raw)
  if (raw.pilot_review && !pilot) return "the review card could not be read"
  if (pilot && HELD_ROUTES[pilot.route]) return HELD_ROUTES[pilot.route]
  const land = landEvidence(lead, { origin: raw.source, lane: raw.property_lane, land: raw.land, roll: raw.comptroller_parcel })
  if (land && !land.corroborated) return "land ownership in research"
  // The lead page's and the call button's own rule.
  const contact = contactHoldReason({ lead, opp, noticeHold: notice, metroDisposition: metro, workflow: null, activities: [] }, ranked)
  return contact ? "owner contact is held on the lead" : null
}

/** Checks every record of each house against every hold. Throws when any read fails. */
async function assess(rows: { row: RankedRow; ids: string[] }[], known: Map<string, RankedRow>): Promise<Assessed[]> {
  if (!rows.length) return []
  const ids = [...new Set(rows.flatMap((r) => r.ids))]
  const staged = new Map((await inChunks<Staged>(ids, 20, (part) => db().from("homeowner_requests_staging").select(STAGED_COLS).in("id", part))).map((s) => [s.id, s]))
  const slugs = [...new Set([...staged.values()].map((s) => s.pipeline_lead_key).filter((s): s is string => Boolean(s)))]
  type Live = { pipeline_lead_key: string; dnc: unknown; dnc_status: unknown; review: unknown; flag: unknown; stack: unknown; phone: string | null; alternate_phones: unknown }
  const [live, refused, workflow, texted, metro, ranked] = await Promise.all([
    inChunks<Live>(slugs, 80, (part) => db().from("homeowner_requests").select("pipeline_lead_key,phone,alternate_phones,dnc:phone_metadata->dnc,dnc_status:phone_metadata->dnc_status,review:phone_metadata->trustee_notice_review,flag:phone_metadata->sale_status,stack:phone_metadata->distress_stack")
      .eq("source", "bot").in("pipeline_lead_key", part).limit(CAP)),
    inChunks<{ listing_slug: string }>(slugs, 80, (part) => db().from("dialer_activities").select("listing_slug").in("listing_slug", part).eq("outcome", "do_not_call").limit(CAP)),
    inChunks<{ listing_slug: string; status: string; last_contact_at: string | null }>(slugs, 80, (part) => db().from("dialer_lead_workflow").select("listing_slug,status,last_contact_at").in("listing_slug", part).limit(CAP)),
    inChunks<{ listing_slug: string }>(slugs, 80, (part) => db().from("sms_outreach_state").select("listing_slug").in("listing_slug", part).eq("status", "opted_out").limit(CAP)),
    metroDispositions([...staged.values()]),
    rankedCodeCaseIds().catch(() => { throw new RouteError(HOLDS_DOWN) }),
  ])

  const liveOf = (slug: string | null) => live.filter((l) => l.pipeline_lead_key === slug)
  const phones = (s: Staged) => [s.phone, ...[s.alternate_phones, s.traced, obj(obj(s.raw_payload).property_lane).phones, ...liveOf(s.pipeline_lead_key).flatMap((l) => [[l.phone], l.alternate_phones])]
    .flatMap((list) => (Array.isArray(list) ? list : []))].flatMap((p) => phonesOf(null, [p]))
  // A number that ever texted STOP, whichever lead it was filed under.
  const numbers = [...new Set([...staged.values()].flatMap(phones))]
  const stopped = new Set((await inChunks<{ from_phone: string; body: string | null }>(numbers.flatMap((d) => [`+1${d}`, `1${d}`, d]), 90, (part) =>
    db().from("sms_messages").select("from_phone,body").eq("direction", "in").in("from_phone", part).limit(CAP))).filter((m) => OPTOUT_RE.test(m.body ?? "")).map((m) => digits10(m.from_phone)))

  const noContact = new Set([...refused, ...texted].map((r) => r.listing_slug))
  const closed = new Set(workflow.filter((w) => /^closed_/.test(w.status)).map((w) => w.listing_slug))
  const today = chicagoDate(new Date())

  const factsOf = (id: string): RecordFacts => {
    const s = staged.get(id), opp = known.get(id) ?? null
    if (!s) return { read: false, doNotContact: false, closed: false, bankruptcy: false, florida: false, hold: null, saleDates: [] }
    const slug = s.pipeline_lead_key ?? "", promoted = liveOf(slug)
    const notice = [s, ...promoted].map((r) => trusteeNoticeHold({ sale_status: r.flag, trustee_notice_review: r.review })).find(Boolean) ?? s.mackie_notice_hold ?? null
    const codeCase = rankedCodeCaseSources.includes(s.bot_source)
    return {
      read: true,
      doNotContact: [s, ...promoted].some(isDnc) || noContact.has(slug) || phones(s).some((p) => stopped.has(p)),
      closed: closed.has(slug),
      bankruptcy: [s.stack, ...promoted.map((l) => l.stack)].some((stack) => isBankruptcy({ ...s, fit_label: opp?.fit_label, raw: s.raw_payload, stack })),
      florida: FL_COUNTIES.includes((s.county ?? "").toLowerCase().replace(/\s+county$/, "")) || /,\s*(FL|Florida)\b/i.test(s.property_address ?? ""),
      hold: holdOf(s, notice, metro.get(id) ?? null, opp, ranked),
      // A code case or hearing never carries a sale date.
      saleDates: codeCase ? [] : [day10(s.trustee_sale_date), day10(opp?.sale_date)].filter(Boolean),
    }
  }

  return rows.map(({ row, ids: house }): Assessed => {
    const s = staged.get(row.staging_id)
    const address = s?.property_address ?? row.property_address ?? ""
    const facts = house.map(factsOf)
    const reason = exclusionReason(facts, { houseNumber: propertyKey(address, row.county) !== null, hasKey: Boolean(s?.pipeline_lead_key), today })
    if (reason || !s) return { row, address, reason: reason ?? "A record of this house could not be read", stop: null }
    const raw = obj(s.raw_payload), pilot = pilotReview(raw)
    const dates = [...new Set(facts.flatMap((f) => f.saleDates))].sort(), value = Number(row.property_value)
    const last = house.flatMap((id) => workflow.filter((w) => w.listing_slug === staged.get(id)?.pipeline_lead_key).map((w) => w.last_contact_at)).filter((d): d is string => Boolean(d)).sort().pop() ?? null
    return { row, address, reason: null, stop: {
      id: s.id, slug: s.pipeline_lead_key!, address, county: row.county, owner: s.owner_name_records || s.full_name || row.owner_name || null,
      why: [row.fit_label, value > 0 ? `valued at $${Math.round(value).toLocaleString("en-US")}` : "not valued", pilot?.event.what].filter(Boolean).join(", "),
      saleDate: dates.find((d) => d >= today) ?? null, saleNote: dates.length > 1 ? "The records give different sale dates. Confirm it with the trustee." : null,
      livesThere: livesThere(raw, address), opener: opener(row.fit_label), lastContact: last,
    } }
  })
}

const housesOf = (records: RankedRow[]) => { const groups = groupSameProperty(records); return (id: string) => (groups.get(id) ?? []).map((m) => m.staging_id) }

/** Picks, places and orders a route. Throws RouteError with a message for the screen. */
export async function planRoute(o: { county: string | null; start: string | null; type: ViewKey; stops: number }): Promise<RoutePlan> {
  const n = Math.max(2, Math.min(MAX_STOPS, Math.round(o.stops) || 8))
  let from: Point | null = null, county = o.county
  if (o.start) {
    const at = await geocode(withState(o.start), null, AbortSignal.timeout(10_000))
    if (!at.ok) throw new RouteError(`Starting address: ${at.reason}`)
    from = at
    county ??= at.county.toLowerCase()
  }
  if (!county) throw new RouteError("Pick a county or type a starting address.")
  if (FL_COUNTIES.includes(county)) throw new RouteError("Routes cover Tennessee only.")

  let listed: Awaited<ReturnType<typeof listLeads>>
  try { listed = await listLeads(o.type, { county, limit: POOL }) } catch { throw new RouteError(HOLDS_DOWN) }
  if (listed.error) throw new RouteError("The ranked list could not be read.")
  if (!listed.day) throw new RouteError("The ranked list could not be read.")
  const records = await countyRecords([county]), sameHouse = housesOf(records)
  const checked = await assess(listed.rows.map((row) => ({ row, ids: [...new Set([row.staging_id, ...(row.others ?? []).map((x) => x.staging_id), ...sameHouse(row.staging_id)])] })),
    new Map([...records, ...listed.rows].map((r) => [r.staging_id, r])))

  const counts = new Map<string, number>()
  for (const c of checked) if (c.reason) counts.set(c.reason, (counts.get(c.reason) ?? 0) + 1)
  const clear = checked.flatMap((c) => (c.stop ? [c.stop] : []))
  const places = await geocodeAll(clear.map((s) => ({ address: withState(s.address), county: s.county })))
  const unplaced: RoutePlan["unplaced"] = [], placed: (Point & { stop: Stop })[] = []
  clear.forEach((stop, i) => { const p = places[i]; if (p.ok) placed.push({ lat: p.lat, lng: p.lng, stop }); else unplaced.push({ id: stop.id, address: stop.address, reason: p.reason }) })

  const path = orderStops(pickCluster(placed, n, from), from), stops = path.map((p) => p.stop)
  return {
    county, start: o.start, stops, ...legsFor(stops, o.start), miles: pathMiles(path, from), unplaced,
    excluded: [...counts].map(([reason, count]) => ({ reason, n: count })).sort((a, b) => b.n - a.n), looked: checked.length, notPicked: placed.length - stops.length,
  }
}

export function legsFor(stops: { address: string }[], start: string | null) {
  const addresses = stops.map((s) => withState(s.address)), origin = start ? withState(start) : null
  return { phoneLegs: splitLegs(addresses, origin, PHONE_WAYPOINTS), computerLegs: splitLegs(addresses, origin, COMPUTER_WAYPOINTS) }
}

/** The run sheet: the same stops in the same order, with every hold checked
 *  again now. A stop that is no longer clear stays in place and says to skip it. */
export async function loadRun(ids: string[]): Promise<RunStop[]> {
  const want = [...new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, MAX_STOPS)
  if (!want.length) return []
  const at = await must<{ id: string; county: string | null; property_address: string | null }>(db().from("homeowner_requests_staging").select("id,county,property_address").in("id", want))
  const counties = [...new Set(at.map((r) => (r.county ?? "").toLowerCase().replace(/\s+county$/, "")).filter(Boolean))]
  const records = counties.length ? await countyRecords(counties) : []
  const known = new Map(records.map((r) => [r.staging_id, r])), sameHouse = housesOf(records)
  const checked = new Map((await assess(want.flatMap((id) => (known.has(id) ? [{ row: known.get(id)!, ids: [...new Set([id, ...sameHouse(id)])] }] : [])), known)).map((c) => [c.row.staging_id, c]))
  return want.map((id): RunStop => {
    const c = checked.get(id)
    if (c?.stop) return { ok: true, stop: c.stop }
    return { ok: false, id, address: c?.address ?? at.find((r) => r.id === id)?.property_address ?? null, reason: c?.reason ?? "No longer on the ranked list" }
  })
}
