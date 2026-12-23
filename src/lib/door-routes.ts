// Door-knock routes: who may be on one, which stops make a good trip, what
// order to drive them in and how to split the trip into Google Maps links.
// Pure functions; the reads are in door-routes-server.ts.

export type Point = { lat: number; lng: number }

// ───────────────────────── Who may be knocked ────────────────────────

/** What one stored record of a house says. `read` is false when the record
 *  could not be found, which is never treated as clear. */
export type RecordFacts = {
  read: boolean; doNotContact: boolean; closed: boolean; bankruptcy: boolean; florida: boolean
  /** Any contact, probate, notice, review or research hold, in words. */
  hold: string | null
  saleDates: string[]
}

/** Why a house is left off the route, or null. Every record of the house is
 *  checked: a refusal or a hold under one of them holds for the household. */
export function exclusionReason(records: RecordFacts[], o: { houseNumber: boolean; hasKey: boolean; today: string }): string | null {
  if (!records.length || records.some((r) => !r.read)) return "A record of this house could not be read"
  if (records.some((r) => r.doNotContact)) return "Asked not to be contacted"
  if (records.some((r) => r.closed)) return "Closed"
  if (records.some((r) => r.bankruptcy)) return "Bankruptcy on the property"
  if (records.some((r) => r.florida)) return "Florida"
  const hold = records.find((r) => r.hold)?.hold
  if (hold) return `Hold: ${hold}`
  const dates = records.flatMap((r) => r.saleDates).sort()
  if (dates.length && dates[dates.length - 1] < o.today) return "Sale date has passed"
  if (!o.houseNumber) return "No real house number"
  if (!o.hasKey) return "No pipeline key, so a visit could not be logged"
  return null
}

const flagged = (v: unknown) => v === true || /^(true|dnc)$/i.test(String(v ?? "").trim())
export const isDnc = (m: { dnc?: unknown; dnc_status?: unknown }) => flagged(m.dnc) || flagged(m.dnc_status)

/** A bankruptcy under any label, dismissed ones included, and one found at the
 *  same address by the bots' cross-check (phone_metadata.distress_stack). */
export function isBankruptcy(r: { distress_type?: string | null; fit_label?: string | null; bot_source?: string | null; raw?: Record<string, unknown> | null; stack?: unknown }): boolean {
  const bk = (v: unknown) => /^(BANKRUPTCY|BK_)/i.test(String(v ?? "").trim())
  const signals = (r.stack as { signal_types?: unknown } | null)?.signal_types
  return bk(r.distress_type) || bk(r.fit_label) || /bankruptcy/i.test(r.bot_source ?? "") || Boolean(r.raw?.bk_event) || (Array.isArray(signals) && signals.some(bk))
}

// ───────────────────────────── The trip ──────────────────────────────

/** Straight-line miles. Roads are longer. */
export function miles(a: Point, b: Point): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Ten miles off costs as much as the whole distance from the best lead to the worst. */
const MILES_PER_RANK_SPAN = 10

/** The best `n` leads that sit near each other. `leads` come best first. Each
 *  one (or the start, when given) is tried as the middle of the trip; a lead
 *  scores its rank less its distance from there, and the best group wins. */
export function pickCluster<T extends Point>(leads: T[], n: number, start: Point | null = null): T[] {
  if (leads.length <= n) return [...leads]
  const worth = new Map(leads.map((l, i) => [l, 1 - i / leads.length]))
  let best: { score: number; group: T[] } | null = null
  for (const middle of start ? [start] : leads) {
    const scored = leads.map((l) => ({ l, s: worth.get(l)! - miles(middle, l) / MILES_PER_RANK_SPAN })).sort((a, b) => b.s - a.s).slice(0, n)
    const score = scored.reduce((sum, x) => sum + x.s, 0)
    if (!best || score > best.score) best = { score, group: scored.map((x) => x.l) }
  }
  return best!.group
}

export function pathMiles(path: Point[], start: Point | null = null): number {
  const all = start ? [start, ...path] : path
  return all.slice(1).reduce((sum, p, i) => sum + miles(all[i], p), 0)
}

function twoOpt<T extends Point>(path: T[], start: Point | null): T[] {
  let best = path, length = pathMiles(path, start)
  for (let better = true; better;) {
    better = false
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const next = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)]
        const l = pathMiles(next, start)
        if (l < length - 1e-9) { best = next; length = l; better = true }
      }
    }
  }
  return best
}

/** Driving order: nearest neighbour, then 2-opt, one way with no return leg.
 *  Without a start every stop is tried as the first one. */
export function orderStops<T extends Point>(stops: T[], start: Point | null = null): T[] {
  if (stops.length < 2) return [...stops]
  const from = (first: T | null): T[] => {
    const left = new Set(stops), path: T[] = []
    let at: Point = first ?? start!
    if (first) { path.push(first); left.delete(first) }
    while (left.size) {
      const next = [...left].reduce((a, b) => (miles(at, b) < miles(at, a) ? b : a))
      path.push(next); left.delete(next); at = next
    }
    return twoOpt(path, start)
  }
  if (start) return from(null)
  return stops.map((s) => from(s)).reduce((a, b) => (pathMiles(b) < pathMiles(a) - 1e-9 ? b : a))
}

// ─────────────────────────── Google Maps links ───────────────────────

// developers.google.com/maps/documentation/urls/get-started, read 2026-12-23:
// "up to three waypoints supported on mobile browsers, and a maximum of nine
// waypoints supported otherwise", and 2,048 characters a link.
export const PHONE_WAYPOINTS = 3
export const COMPUTER_WAYPOINTS = 9
const MAX_URL = 2048

export type Leg = { from: number; to: number; url: string }

export const mapsPlace = (address: string) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: address })}`

/** The whole trip as one or more directions links, in order. Each link ends at
 *  a stop and the next begins there, so none is skipped. Without a start the
 *  first link begins wherever the phone is. `from` and `to` are stop numbers. */
export function splitLegs(addresses: string[], start: string | null, maxWaypoints: number): Leg[] {
  const legs: Leg[] = []
  for (let i = 0; i < addresses.length;) {
    const origin = i ? addresses[i - 1] : start
    let take = Math.min(maxWaypoints + 1, addresses.length - i), url = ""
    for (; ; take--) {
      const part = addresses.slice(i, i + take)
      url = `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", ...(origin ? { origin } : {}), destination: part[part.length - 1],
        ...(take > 1 ? { waypoints: part.slice(0, -1).join("|") } : {}), travelmode: "driving" })}`
      if (url.length <= MAX_URL || take === 1) break
    }
    legs.push({ from: i + 1, to: i + take, url })
    i += take
  }
  return legs
}

/** An address Google and the geocoder can place: the state is added when the record leaves it off. */
export const withState = (address: string) => (/\b(TN|Tennessee)\b\.?,?(\s+\d{5}(-\d{4})?)?\s*$/i.test(address.trim()) ? address.trim() : /\b\d{5}(-\d{4})?\s*$/.test(address) ? address.trim() : `${address.trim()}, TN`)

// ───────────────────────────── The reminder ──────────────────────────

/** One line to open with, by what the public record is about. It names no
 *  amount, date or lender: someone other than the owner may answer. */
export function opener(fitLabel: string): string {
  const hi = "Hi, I'm Patrick with FALCO. Talking with me costs you nothing."
  if (/^Foreclosure/i.test(fitLabel)) return `${hi} I help owners look at selling at their own auction, on their terms. Is this an okay time?`
  if (/^Estate/i.test(fitLabel)) return `${hi} I'm sorry for your loss. Are you the one looking after the house?`
  if (/^Tax/i.test(fitLabel)) return `${hi} I help owners look at selling at their own auction, on their terms. Do you have a plan for the property?`
  if (/^Court/i.test(fitLabel)) return `${hi} I work with property auctions here. Are you one of the owners?`
  if (/^Code/i.test(fitLabel)) return `${hi} I help owners sell a house as it stands. Are you planning to keep this one?`
  return `${hi} I help owners look at selling at auction. Do you have a plan for the property?`
}
