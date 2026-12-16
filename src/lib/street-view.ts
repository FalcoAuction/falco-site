// Finds where to stand and which way to look for Google Street View.
// The US Census geocoder is free and its results may be stored; Google's own
// geocoder may not be used that way. Street View itself is only ever shown
// live in Google's embed, never saved or printed.
import "server-only"

const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"

type Match = {
  coordinates: { x: number; y: number }
  tigerLine: { side: string; tigerLineId: string }
  addressComponents: {
    fromAddress: string; toAddress: string; preDirection: string; preType: string; streetName: string
    suffixType: string; suffixDirection: string; city: string; state: string; zip: string
  }
}
export type StreetSpot = { lat: number; lng: number; heading: number | null }

async function lookup(address: string): Promise<Match | null> {
  const url = `${CENSUS}?${new URLSearchParams({ address, benchmark: "Public_AR_Current", format: "json" })}`
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), next: { revalidate: 60 * 60 * 24 * 30 } })
  if (!res.ok) return null
  const matches = ((await res.json()) as { result?: { addressMatches?: Match[] } }).result?.addressMatches ?? []
  return matches[0] ?? null
}

/** Compass bearing from one point to another, in degrees. */
export function bearing(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const east = (b.x - a.x) * Math.cos((a.y * Math.PI) / 180)
  return (Math.atan2(east, b.y - a.y) * 180) / Math.PI
}

/** The house sits square to the street, on the side the Census lists for its number. */
export function houseHeading(from: { x: number; y: number }, to: { x: number; y: number }, side: string): number | null {
  if (from.x === to.x && from.y === to.y) return null
  if (side !== "L" && side !== "R") return null
  return Math.round(bearing(from, to) + (side === "R" ? 90 : -90) + 360) % 360
}

export async function streetSpot(address: string | null | undefined): Promise<StreetSpot | null> {
  // Only a numbered street address can be placed.
  if (!address || !/^\s*\d+\S*\s+\S/.test(address)) return null
  try {
    const hit = await lookup(address)
    if (!hit) return null
    const c = hit.addressComponents
    const end = (n: string) => lookup(`${[n, c.preDirection, c.preType, c.streetName, c.suffixType, c.suffixDirection].filter(Boolean).join(" ")}, ${c.city}, ${c.state} ${c.zip}`)
    const ends = await Promise.all([end(c.fromAddress), end(c.toAddress)]).catch(() => [null, null])
    const same = ends.every((e) => e?.tigerLine.tigerLineId === hit.tigerLine.tigerLineId)
    return {
      lat: hit.coordinates.y, lng: hit.coordinates.x,
      heading: same && ends[0] && ends[1] ? houseHeading(ends[0].coordinates, ends[1].coordinates, hit.tigerLine.side) : null,
    }
  } catch {
    return null
  }
}
