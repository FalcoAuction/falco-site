import { NextRequest, NextResponse } from "next/server"
import { sendWeeklyPartnerDigest } from "@/lib/partner-digest"

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim()
  if (!cronSecret || req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  try {
    const dryRun = req.nextUrl.searchParams.get("dryRun") === "1"
    const result = await sendWeeklyPartnerDigest({
      dryRun,
      authHeader: req.headers.get("authorization"),
    })

    return NextResponse.json(result)
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to send partner digest."
    const status = /Unauthorized/.test(message) ? 401 : 500
    console.error("partner_digest error", error)
    return NextResponse.json({ ok: false, error: message }, { status })
  }
}
