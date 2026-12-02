import { parseCount } from "@/lib/public-input"
import { NextRequest, NextResponse } from "next/server"
import { submitPartnerInquiry } from "@/lib/inbound-forms"
import { guardPublicForm } from "@/lib/public-form-guard"

export const dynamic = "force-dynamic"

type Body = {
  email?: string
  fullName?: string
  company?: string
  phone?: string
  countyCoverage?: string
  dealsPerYear?: number | string | null
  yearsInBusiness?: number | string | null
  feeStructure?: string
  notes?: string
}

export async function POST(req: NextRequest) {
  const guard = await guardPublicForm(req, "partner-inquiry")
  if (guard) return guard
  let body: Body
  try {
    body = await req.json()
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request")
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 })
  }
  let deals: number | null, years: number | null
  try { deals = parseCount(body.dealsPerYear); years = parseCount(body.yearsInBusiness) }
  catch (error) { return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Invalid numbers." }, { status: 400 }) }
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null
  const userAgent = req.headers.get("user-agent") || null

  const result = await submitPartnerInquiry({
    email: body.email ?? "",
    fullName: body.fullName ?? "",
    company: body.company,
    phone: body.phone,
    countyCoverage: body.countyCoverage,
    dealsPerYear: deals,
    yearsInBusiness: years,
    feeStructure: body.feeStructure,
    notes: body.notes,
    ipAddress: ip,
    userAgent,
  })

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 })
  }
  return NextResponse.json({ ok: true, alreadyExisted: result.alreadyExisted, message: result.message })
}
