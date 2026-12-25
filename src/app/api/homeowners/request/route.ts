import { parseAmount, validDate } from "@/lib/public-input"
import { NextRequest, NextResponse } from "next/server"
import { submitHomeownerRequest } from "@/lib/inbound-forms"
import { guardPublicForm } from "@/lib/public-form-guard"

export const dynamic = "force-dynamic"

type Body = {
  email?: string
  fullName?: string
  phone?: string
  propertyAddress?: string
  county?: string
  trusteeSaleDate?: string | null
  mortgageBalance?: number | string | null
  bestCallback?: string
  situationNotes?: string
  referrer?: string
  /** Short video code from the visit, if any (src/lib/video-leads.ts). */
  v?: string
}

export async function POST(req: NextRequest) {
  const guard = await guardPublicForm(req, "homeowner-request")
  if (guard) return guard
  let body: Body
  try {
    body = await req.json()
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request")
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 })
  }
  let amount: number | null
  try {
    amount = parseAmount(body.mortgageBalance)
    if (body.trusteeSaleDate && !validDate(body.trusteeSaleDate)) throw new Error("Enter a real sale date in YYYY-MM-DD format.")
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Invalid numbers." }, { status: 400 })
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null
  const userAgent = req.headers.get("user-agent") || null

  const result = await submitHomeownerRequest({
    email: body.email ?? "",
    fullName: body.fullName ?? "",
    phone: body.phone,
    propertyAddress: body.propertyAddress,
    county: body.county,
    trusteeSaleDate: body.trusteeSaleDate || null,
    mortgageBalance: amount,
    bestCallback: body.bestCallback,
    situationNotes: body.situationNotes,
    referrer: body.referrer,
    videoCode: typeof body.v === "string" ? body.v : undefined,
    ipAddress: ip,
    userAgent,
  })

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 })
  }
  return NextResponse.json({ ok: true, alreadyExisted: result.alreadyExisted, message: result.message })
}
