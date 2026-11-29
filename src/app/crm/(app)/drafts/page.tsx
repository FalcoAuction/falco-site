// Texts to approve: every SMS draft waiting on Patrick (AI call follow-ups,
// campaign holds, reply escalations), newest first. Approve and send, Edit
// then send, or Discard, through the shared approval path
// (/api/crm/drafts/[id]). Numbers show as the last four digits only.

import Link from "next/link"
import { maskPhone } from "@/lib/crm-calls"
import { draftKind } from "@/lib/sms-draft-approval"
import { callFollowUpDraftIds, listPendingDrafts } from "@/lib/sms-draft-approval-server"
import { DraftActions } from "@/app/crm/draft-actions"
import { Head } from "@/app/crm/ui"

export const dynamic = "force-dynamic"

const LIMIT = 100
const KIND_LABEL = { call_follow_up: "Call follow-up", campaign: "Campaign", reply: "Reply" } as const
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

export default async function DraftsPage() {
  const drafts = await listPendingDrafts(LIMIT)
  const linked = await callFollowUpDraftIds(drafts.map((d) => d.id))
  return (
    <>
      <Head title="Texts to approve" sub={drafts.length ? `${drafts.length}${drafts.length === LIMIT ? "+" : ""} waiting, newest first` : "Nothing waiting"} />
      <div className="crm-body crm-narrow" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {drafts.length === 0 ? <section className="crm-card"><div className="crm-empty">No drafts waiting for approval.</div></section> : null}
        {drafts.map((d) => {
          const kind = draftKind(d, linked.has(d.id))
          return (
            <section key={d.id} className="crm-card">
              <div className="crm-card-head">
                <h2 style={{ fontSize: 14 }}>
                  {d.listing_slug ? <Link href={`/crm/l/${encodeURIComponent(d.listing_slug)}`}>{d.listing_slug}</Link> : "No lead"}
                </h2>
                <span className="pill">{KIND_LABEL[kind]}</span>
                <span className="spacer" />
                <span className="crm-faint" style={{ fontSize: 12 }}>To {maskPhone(d.to_phone)} · {when(d.created_at)} CT</span>
              </div>
              <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {d.bot_rationale ? <div className="crm-faint">{d.bot_rationale.replace(/\+?\d[\d\s().-]{5,}\d/g, "[number]")}</div> : null}
                <DraftActions id={d.id} body={d.body} />
              </div>
            </section>
          )
        })}
        <p className="crm-faint" style={{ margin: 0 }}>Sending checks do-not-call, opt-out, holds and quiet hours (8am to 9pm Central) at the moment you approve. A call follow-up never advances the text campaign.</p>
      </div>
    </>
  )
}
