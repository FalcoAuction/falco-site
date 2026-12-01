import { NextRequest, NextResponse } from "next/server"
import { findApprovalByEmail } from "@/lib/access-workflow"
import { sendVaultLoginLinkEmail } from "@/lib/partner-login-link"
import { clearVaultApprovalSession } from "@/lib/vault-access-session"
import { guardPublicForm } from "@/lib/public-form-guard"

export async function POST(req: NextRequest) {
  const guard = await guardPublicForm(req, "partner-login")
  if (guard) return guard
  try {
    const body = await req.json()
    const email = String(body?.email ?? "").trim().toLowerCase()

    if (!email) {
      return NextResponse.json(
        { ok: false, error: "Email is required." },
        { status: 400 }
      )
    }

    const approval = await findApprovalByEmail(email)
    const origin = (process.env.FALCO_SITE_URL?.trim() || req.nextUrl.origin).replace(/\/+$/, "")

    if (!approval) {
      const res = NextResponse.json(
        {
          ok: true,
          sent: true,
          message: "If that email is approved for vault access, a secure login link has been sent.",
        }
      )
      clearVaultApprovalSession(res)
      return res
    }

    try {
      await sendVaultLoginLinkEmail({
        email: approval.email,
        approvalId: approval.approvalToken,
        origin,
      })

      return NextResponse.json({
        ok: true,
        sent: true,
        message: "If that email is approved for vault access, a secure login link has been sent.",
      })
    } catch {
      console.error("access_check mail_send_failed")
      // Knowledge of an email address never proves control of its inbox.
      return NextResponse.json({ ok: false, error: "Unable to send the login link. Try again shortly." }, { status: 503 })
    }
  } catch {
    console.error("access_check failed")
    return NextResponse.json(
      { ok: false, error: "Unable to send vault login link." },
      { status: 500 }
    )
  }
}
