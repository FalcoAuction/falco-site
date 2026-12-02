import { parseAmount, parseDays } from "@/lib/public-input"
import { NextRequest, NextResponse } from "next/server"
import { registerBuyer } from "@/lib/buyer-registrations"
import { guardPublicForm } from "@/lib/public-form-guard"

export const dynamic = "force-dynamic"

type Body = {
  email?: string
  fullName?: string
  phone?: string
  company?: string
  priceMin?: number | string | null
  priceMax?: number | string | null
  counties?: string
  propertyTypes?: string
  strategies?: string
  cashReady?: boolean | null
  fundingSource?: string
  closeSpeedDays?: number | string | null
  notes?: string
  referrer?: string
}

export async function POST(req: NextRequest) {
  const guard = await guardPublicForm(req, "buyer-register")
  if (guard) return guard
  let body: Body
  try {
    body = await req.json()
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request")
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 })
  }

  let amount: number | null
  let maximum: number | null = null
  let days: number | null = null
  try {
    amount = parseAmount(body.priceMin)
    maximum = parseAmount(body.priceMax)
    days = parseDays(body.closeSpeedDays)
    if (amount !== null && maximum !== null && amount > maximum) throw new Error("The maximum price must be at least the minimum price.")
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Invalid numbers." }, { status: 400 })
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null
  const userAgent = req.headers.get("user-agent") || null

  const result = await registerBuyer({
    email: body.email ?? "",
    fullName: body.fullName ?? "",
    phone: body.phone,
    company: body.company,
    priceMin: amount,
    priceMax: maximum,
    counties: body.counties,
    propertyTypes: body.propertyTypes,
    strategies: body.strategies,
    cashReady: typeof body.cashReady === "boolean" ? body.cashReady : null,
    fundingSource: body.fundingSource,
    closeSpeedDays: days,
    notes: body.notes,
    referrer: body.referrer,
    ipAddress: ip,
    userAgent,
  })

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 })
  }
  return NextResponse.json({
    ok: true,
    message: "Request received. Existing profiles are not changed by this form. Email help@falco.llc from your registered address to request changes.",
  })
}
