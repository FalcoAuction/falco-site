// OPERATOR NOTE: this is built switched off. Before setting
// FALCO_HOUSE_LOOKUP_ENABLED=1, decide each of these:
//
//   1. Broker sign-off on the copy: the page (src/app/foreclosure/check) and
//      the two answer sentences in src/lib/house-lookup.ts.
//   2. Privacy page wording. /privacy says what forms collect; it does not yet
//      say that an address typed here is checked and not saved, or that a
//      hashed client key is kept briefly to limit use.
//   3. The limits in src/lib/house-lookup-server.ts: 4 checks per client per
//      10 minutes, 6 per hour, 300 a day for everyone together.
//   4. That this page tells anyone who types an address whether a foreclosure
//      sale notice was published for it. That is public record, and the page
//      shows less than the notice does, but it is still sensitive: a neighbor,
//      a relative or an investor can type an address as easily as the owner.
//   5. Apply migration 20261226000500 if the daily count is wanted. The
//      lookup works without it.
//
// It answers with, at most: that a notice was published, the sale date, the
// county the visitor picked and the kind of source. It writes no lead, no
// contact and no log line, and stores nothing against any house.

import { NextRequest, NextResponse } from "next/server"
import { BAD_ADDRESS, UNAVAILABLE, houseLookupEnabled, parseQuery } from "@/lib/house-lookup"
import { countLookup, guardHouseLookup, lookUpHouse, settle } from "@/lib/house-lookup-server"

export const dynamic = "force-dynamic"

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" }
const off = () => NextResponse.json({ ok: false, error: "Not found" }, { status: 404 })

export function GET() {
  return off()
}

export async function POST(req: NextRequest) {
  // Off means off: no guard, no rate bucket, no read.
  if (!houseLookupEnabled()) return off()
  const startedAt = Date.now()
  const guard = await guardHouseLookup(req)
  if (guard) return guard
  let body: { address?: unknown; county?: unknown } | null
  try { body = await req.json() } catch { body = null }
  const query = body && typeof body === "object" ? parseQuery(body.address, body.county) : null
  if (!query) return NextResponse.json({ ok: false, error: BAD_ADDRESS }, { status: 400, headers: HEADERS })
  try {
    const result = await lookUpHouse(query)
    await countLookup(result.found)
    await settle(startedAt)
    return NextResponse.json({ ok: true, ...result }, { headers: HEADERS })
  } catch {
    // A failed read is never "not found". Nothing about the request is logged.
    await settle(startedAt)
    return NextResponse.json({ ok: false, error: UNAVAILABLE }, { status: 503, headers: HEADERS })
  }
}
