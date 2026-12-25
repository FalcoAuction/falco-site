// One property, several records: a newspaper notice, the trustee's own site
// and a recorded deed can each stage the same house. The nightly ranking drops
// exact address repeats; "4 Oak Street" and "4 Oak St, Memphis" both survive it.
// These functions put such records on one row and never change a stored lead.

export type Member = { staging_id: string; rank: number; bot_source: string; property_address: string | null; county: string | null; property_value: number; sale_date: string | null; parcel_key?: string | null }
/** What the staged record adds: its pipeline key and whether a phone is on file. */
export type OnFile = { slug: string | null; has_phone: boolean }
export type OtherRecord = Member & OnFile

const WORDS: Record<string, string> = { street: "st", avenue: "ave", av: "ave", road: "rd", drive: "dr", lane: "ln", court: "ct", circle: "cir", cove: "cv", place: "pl",
  boulevard: "blvd", highway: "hwy", pike: "pk", pke: "pk", parkway: "pkwy", trail: "trl", terrace: "ter", way: "wy", north: "n", south: "s", east: "e", west: "w" }
const DIRECTIONS = new Set(["n", "s", "e", "w"])
const TYPES = new Set(Object.values(WORDS).filter((w) => !DIRECTIONS.has(w)))

/** House number, street, type, direction, unit and county, or null when the
 *  address has no real house number. A record that omits the street type, the
 *  direction or the unit does not match one that has it: two rows for one
 *  house cost less than one row for two houses. */
export function propertyKey(address: string | null, county: string | null): string | null {
  const full = (address ?? "").toLowerCase().replace(/[.']/g, "").replace(/#\s*/g, " unit ")
  const words = full.split(",")[0].trim().split(/\s+/).map((w) => WORDS[w] ?? w)
  if (!/^\d+[a-z]?$/.test(words[0]) || /^0+$/.test(words[0]) || words.length < 2) return null
  // The street ends at its last type word, so a city run on without a comma drops off.
  let end = words.findIndex((w, i) => i >= 2 && TYPES.has(w))
  if (end < 0) end = words.length - 1
  else if (TYPES.has(words[end + 1]) || (words[end] === "hwy" && /^\d/.test(words[end + 1] ?? ""))) end++
  if (DIRECTIONS.has(words[end + 1])) end++
  // "1234 5th Ave A" and "1234 5th Ave B" are two homes on one split lot.
  const bare = /^([a-z]|\d{1,4}[a-z]?)$/.test(words[end + 1] ?? "") ? words[end + 1] : ""
  const unit = full.match(/\b(?:apt|apartment|unit|ste|suite)\s+([a-z0-9-]+)/)?.[1] ?? bare
  return [words.slice(0, end + 1).filter((w, i, all) => !/^(apt|apartment|unit|ste|suite)$/.test(w) && !/^(apt|apartment|unit|ste|suite)$/.test(all[i - 1] ?? "")).join(" "),
    unit, (county ?? "").toLowerCase().replace(/\s+county$/, "").trim()].join("|")
}

/** House number and unit of a property key. */
const home = (key: string) => { const [street, unit] = key.split("|"); return `${street.split(" ")[0]}|${unit}` }

/** staging_id -> every record of its property, best rank first. Single records are left out.
 *  Records are one property when their addresses match, or when they carry the
 *  same county parcel key (stored by the database) and their addresses do not
 *  say otherwise: same house number and unit, however the street is written.
 *  A record with no usable address joins a parcel only when that parcel shows
 *  one home, so two homes on one lot stay two rows. */
export function groupSameProperty(rows: Member[]): Map<string, Member[]> {
  const head = new Map<string, string>()
  const find = (id: string): string => { const up = head.get(id) ?? id; return up === id ? id : find(up) }
  const join = (a: string, b: string) => { head.set(find(b), find(a)) }
  const byAddress = new Map<string, string>()
  const byParcel = new Map<string, { homes: Map<string, string>; bare: string[] }>()
  for (const r of rows) {
    const key = propertyKey(r.property_address, r.county)
    if (key) join(byAddress.get(key) ?? byAddress.set(key, r.staging_id).get(key)!, r.staging_id)
    if (!r.parcel_key) continue
    const parcel = byParcel.get(r.parcel_key) ?? byParcel.set(r.parcel_key, { homes: new Map(), bare: [] }).get(r.parcel_key)!
    if (!key) parcel.bare.push(r.staging_id)
    else join(parcel.homes.get(home(key)) ?? parcel.homes.set(home(key), r.staging_id).get(home(key))!, r.staging_id)
  }
  for (const { homes, bare } of byParcel.values()) {
    if (homes.size > 1) continue
    const first = [...homes.values()][0] ?? bare[0]
    for (const id of bare) join(first, id)
  }
  const groups = new Map<string, Member[]>()
  for (const r of rows) groups.set(find(r.staging_id), [...(groups.get(find(r.staging_id)) ?? []), r])
  const out = new Map<string, Member[]>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => a.rank - b.rank)
    for (const r of group) out.set(r.staging_id, group)
  }
  return out
}

export const withFile = (m: Member, onFile: ReadonlyMap<string, OnFile>): OtherRecord => ({ ...m, ...(onFile.get(m.staging_id) ?? { slug: null, has_phone: false }) })

type Row = { staging_id: string; status: string | null; has_phone: boolean; sale_date: string | null; others?: OtherRecord[] }

/** One row per property, in the order given. The record someone is already
 *  working stays; otherwise the first. It borrows a missing sale date and says
 *  when a phone is on file under any of the records. */
export function combineSameProperty<T extends Row>(rows: T[], groups: Map<string, Member[]>, onFile: ReadonlyMap<string, OnFile>): T[] {
  const done = new Set<Member[]>()
  return rows.flatMap((row) => {
    const group = groups.get(row.staging_id)
    if (!group) return [row]
    if (done.has(group)) return []
    done.add(group)
    const keep = rows.find((r) => r.status && r.status !== "new" && groups.get(r.staging_id) === group) ?? row
    const others = group.filter((m) => m.staging_id !== keep.staging_id).map((m) => withFile(m, onFile))
    const dates = others.map((m) => m.sale_date).filter((d): d is string => Boolean(d)).sort()
    return [{ ...keep, others, sale_date: keep.sale_date ?? dates[0] ?? null, has_phone: keep.has_phone || others.some((m) => m.has_phone) }]
  })
}

/** What the records disagree on, in words. */
export function disagreements(lead: { property_value: number | null; sale_date: string | null }, others: OtherRecord[]): string[] {
  const out: string[] = []
  const values = [Number(lead.property_value ?? 0), ...others.map((o) => Number(o.property_value))].filter((v) => v > 0)
  if (values.length > 1 && Math.max(...values) > Math.min(...values) * 1.1) out.push("The records give different values. Check which one is right before quoting it.")
  const dates = new Set([lead.sale_date, ...others.map((o) => o.sale_date)].filter(Boolean))
  if (dates.size > 1) out.push("The records give different sale dates. Confirm the date with the trustee.")
  return out
}
