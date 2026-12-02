import { NextRequest, NextResponse } from "next/server"
import { sendInboundDigest } from "@/lib/inbound-digest"

export const dynamic = "force-dynamic"

/**
 * Daily digest cron. Wired up in vercel.json to fire once per day.
 *
 * Auth: requires a configured CRON_SECRET and its Authorization bearer.
 * Keep credentials out of URLs and fail closed when configuration is missing.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim()
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }

  const force = req.nextUrl.searchParams.get("force") === "1"
  try {
    const result = await sendInboundDigest({ force })
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : "digest failed"
    console.error("inbound-digest error:", err)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}
