// Street address to a point, with the county it falls in. The US Census
// geocoder is free and its results may be stored (street-view.ts uses it too).
// Answers live in Next's fetch cache for 30 days, so an address is not looked
// up daily and no table is needed. Failures are not cached.
import "server-only"

const CENSUS = "https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress"
const NO_ANSWER = "The geocoder did not answer. Reload to try again."

type Match = { coordinates: { x: number; y: number }; addressComponents: { state: string }; geographies?: { Counties?: { BASENAME?: string }[] } }
export type Placed = { ok: true; lat: number; lng: number; county: string } | { ok: false; reason: string }

/** "De Kalb County" and "dekalb" are one county. */
export const countyKey = (c: string | null | undefined) => (c ?? "").toLowerCase().replace(/\s+county$/, "").replace(/[^a-z]/g, "")

async function lookup(address: string, signal: AbortSignal): Promise<Match[] | null> {
  const url = `${CENSUS}?${new URLSearchParams({ address, benchmark: "Public_AR_Current", vintage: "Current_Current", layers: "Counties", format: "json" })}`
  // An error page can come back with a 200 and be cached, so a bad body is asked for once more, uncached.
  for (const cached of [true, false]) {
    const res = await fetch(url, { signal, ...(cached ? { next: { revalidate: 60 * 60 * 24 * 30 } } : { cache: "no-store" as const }) })
    if (!res.ok) return null
    const matches = ((await res.json().catch(() => null)) as { result?: { addressMatches?: Match[] } } | null)?.result?.addressMatches
    if (Array.isArray(matches)) return matches
  }
  return null
}

/** Places a Tennessee street address, or says why not. `county` is the county
 *  on the record: a match in another one is refused, not guessed at. */
export async function geocode(address: string, county: string | null, signal: AbortSignal): Promise<Placed> {
  let matches: Match[] | null
  try { matches = await lookup(address, signal) } catch { matches = null }
  if (!matches) return { ok: false, reason: NO_ANSWER }
  const inState = matches.filter((m) => m.addressComponents?.state === "TN" && Number.isFinite(m.coordinates?.x) && Number.isFinite(m.coordinates?.y))
  if (!inState.length) return { ok: false, reason: "The free geocoder could not find this address." }
  const countyOf = (m: Match) => m.geographies?.Counties?.[0]?.BASENAME ?? ""
  const here = county ? inState.filter((m) => countyKey(countyOf(m)) === countyKey(county)) : inState
  if (!here.length) return { ok: false, reason: `The address was found in ${countyOf(inState[0]) || "another"} County, not the one on the record.` }
  const [a] = here
  // About a quarter mile: the two sides of one street are one answer, two towns are not.
  if (here.some((m) => Math.abs(m.coordinates.x - a.coordinates.x) > 0.004 || Math.abs(m.coordinates.y - a.coordinates.y) > 0.004)) return { ok: false, reason: "The address matches more than one place." }
  return { ok: true, lat: a.coordinates.y, lng: a.coordinates.x, county: countyOf(a) }
}

/** Places many, a few at a time, inside one time budget. What the budget cuts
 *  off is reported as unanswered, never dropped. */
export async function geocodeAll(items: { address: string; county: string | null }[], budgetMs = 25_000, atOnce = 6): Promise<Placed[]> {
  const out: Placed[] = new Array(items.length)
  const deadline = AbortSignal.timeout(budgetMs)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) {
      out[i] = deadline.aborted ? { ok: false, reason: NO_ANSWER } : await geocode(items[i].address, items[i].county, AbortSignal.any([deadline, AbortSignal.timeout(8000)]))
    }
  }))
  return out
}
