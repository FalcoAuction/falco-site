import "server-only"
// Did anyone at this house ask not to be contacted? One house can be stored
// several times (a newspaper notice, the trustee's own site, a deed), and a
// refusal under one record holds for all of them. Every call and text path
// and the Sunday call sheet ask here.
//
// Records are found by address, not from the ranked list: a lead someone
// refused is soon closed or drops off that list, and its refusal must not
// drop off with it. Rejected records count too.
//
// Throws when any read fails. A caller must then refuse, never send.

import { supabaseAdmin } from "@/lib/supabase-admin"
import { OPTOUT_RE, digits10 } from "@/lib/crm-calls"
import { propertyKey } from "@/lib/same-property"

export const HOUSE_REFUSED = "Someone at this address asked not to be contacted."
export const HOUSE_STOPPED = "A number for this address texted us to stop."

type Row = { pipeline_lead_key: string | null; property_address: string | null; county: string | null; phone: string | null; alternate_phones: unknown; dnc: unknown; dnc_status: unknown; traced: unknown }
const COLS = "pipeline_lead_key,property_address,county,phone,alternate_phones,dnc:phone_metadata->dnc,dnc_status:phone_metadata->dnc_status,traced:phone_metadata->batchdata_skip_trace->all_phones"
const TABLES = ["homeowner_requests_staging", "homeowner_requests"] as const
const PAGE = 1000 // the API returns at most this many rows a request

const flagged = (v: unknown) => v === true || /^(true|dnc)$/i.test(String(v ?? "").trim())
function chunks<T>(list: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))
}

function phonesOn(r: Row): string[] {
  const of = (p: unknown) => (p && typeof p === "object" ? (p as Record<string, unknown>).phone ?? (p as Record<string, unknown>).number : p)
  return [r.phone, ...[r.alternate_phones, r.traced].flatMap((list) => (Array.isArray(list) ? list.map(of) : []))].map(digits10).filter((d) => d.length === 10)
}

/** Same street, number and unit. A record with no county is taken as this one:
 *  a hold too many costs less than a call to someone who said stop. */
function sameHouse(a: string, b: string): boolean {
  const [x, xc] = [a.slice(0, a.lastIndexOf("|")), a.slice(a.lastIndexOf("|") + 1)], [y, yc] = [b.slice(0, b.lastIndexOf("|")), b.slice(b.lastIndexOf("|") + 1)]
  return x === y && (xc === yc || !xc || !yc)
}

async function rows(filter: { keys: string[] } | { numbers: string[] }): Promise<Row[]> {
  const read = async (table: string) => {
    const out: Row[] = []
    for (let from = 0; ; from += PAGE) {
      const q = supabaseAdmin!.from(table).select(COLS)
      const { data, error } = await ("keys" in filter ? q.in("pipeline_lead_key", filter.keys) : q.or(filter.numbers.map((n) => `property_address.ilike."${n} %"`).join(",")))
        .order("id").range(from, from + PAGE - 1)
      if (error || !Array.isArray(data)) throw new Error("Unable to read the records of this address")
      out.push(...(data as unknown as Row[]))
      if (data.length < PAGE) return out
    }
  }
  return (await Promise.all(TABLES.map(read))).flat()
}

async function slugsWith(table: string, column: string, value: string, slugs: string[]): Promise<string[]> {
  const out: string[] = []
  for (const part of chunks(slugs, 80)) {
    const { data, error } = await supabaseAdmin!.from(table).select("listing_slug").in("listing_slug", part).eq(column, value).limit(PAGE)
    if (error) throw new Error("Unable to read contact history")
    out.push(...((data ?? []) as { listing_slug: string }[]).map((r) => r.listing_slug))
  }
  return out
}

export async function stoppedNumbers(phones: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const part of chunks(phones, 40)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabaseAdmin!.from("sms_messages").select("from_phone,body").eq("direction", "in")
        .in("from_phone", part.flatMap((d) => [`+1${d}`, `1${d}`, d])).order("id").range(from, from + PAGE - 1)
      if (error) throw new Error("Unable to read text history")
      const page = (data ?? []) as { from_phone: string; body: string | null }[]
      for (const m of page) if (OPTOUT_RE.test(m.body ?? "")) out.add(digits10(m.from_phone))
      if (page.length < PAGE) break
    }
  }
  return out
}

/** Lead key -> why nobody there may be called or texted. Leads with no refusal are left out. */
export async function houseOptOuts(leadKeys: string[]): Promise<Map<string, string>> {
  if (!supabaseAdmin) throw new Error("Database unavailable")
  const keys = [...new Set(leadKeys.filter(Boolean))]
  const own: Row[] = []
  for (const part of chunks(keys, 80)) own.push(...await rows({ keys: part }))

  const houses = new Map<string, string[]>() // lead key -> its addresses, normalized
  const numbers = new Set<string>()
  for (const r of own) {
    const house = propertyKey(r.property_address, r.county)
    if (!house || !r.pipeline_lead_key) continue
    houses.set(r.pipeline_lead_key, [...(houses.get(r.pipeline_lead_key) ?? []), house])
    const number = (r.property_address ?? "").trim().split(/\s+/)[0]
    if (/^\d+[a-z]?$/i.test(number)) numbers.add(number)
  }
  const near: { row: Row; house: string }[] = []
  for (const part of chunks([...numbers], 25)) {
    for (const row of await rows({ numbers: part })) {
      const house = propertyKey(row.property_address, row.county)
      if (house) near.push({ row, house })
    }
  }

  const recordsOf = new Map(keys.map((key) => [key, [...own.filter((r) => r.pipeline_lead_key === key),
    ...near.filter((n) => (houses.get(key) ?? []).some((h) => sameHouse(h, n.house))).map((n) => n.row)]]))
  const all = [...recordsOf.values()].flat()
  const slugs = [...new Set([...keys, ...all.map((r) => r.pipeline_lead_key).filter((k): k is string => Boolean(k))])]
  const [logged, texts, stopped] = await Promise.all([
    slugsWith("dialer_activities", "outcome", "do_not_call", slugs),
    slugsWith("sms_outreach_state", "status", "opted_out", slugs),
    stoppedNumbers([...new Set(all.flatMap(phonesOn))]),
  ])
  const refused = new Set([...logged, ...texts])

  const out = new Map<string, string>()
  for (const [key, records] of recordsOf) {
    if (refused.has(key) || records.some((r) => flagged(r.dnc) || flagged(r.dnc_status) || (r.pipeline_lead_key && refused.has(r.pipeline_lead_key)))) out.set(key, HOUSE_REFUSED)
    else if (records.some((r) => phonesOn(r).some((p) => stopped.has(p)))) out.set(key, HOUSE_STOPPED)
  }
  return out
}

/** Why this lead may not be called or texted at `phone`, or null. */
export async function houseRefusal(leadKey: string, phone: string | null = null): Promise<string | null> {
  const found = (await houseOptOuts([leadKey])).get(leadKey)
  if (found) return found
  const d = digits10(phone)
  return d.length === 10 && (await stoppedNumbers([d])).size ? HOUSE_STOPPED : null
}
