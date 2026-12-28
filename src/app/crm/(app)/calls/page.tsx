// Calls: every call through the business number, newest first, including
// calls placed from the inbox and inbound calls from unknown numbers that
// no lead page shows. Numbers appear as the last four digits only.
// ?review=1 shows only the calls flagged needs review; ?page=N pages.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { CALL_STATE_LABELS, callWho, describeCall } from "@/lib/crm-calls"
import { listRecentCalls } from "@/lib/crm-calls-server"
import { Head } from "@/app/crm/ui"

export const dynamic = "force-dynamic"

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

export default async function CallsPage({ searchParams }: { searchParams: Promise<{ review?: string; page?: string }> }) {
  await requireCrmSession()
  const sp = await searchParams
  const needsReview = sp.review === "1"
  const page = Math.min(Math.max(1, parseInt(sp.page || "1", 10) || 1), 400)
  const { calls, more, error } = await listRecentCalls({ page, needsReview })
  const href = (p: number, review = needsReview) => `/crm/calls?${new URLSearchParams({ ...(review ? { review: "1" } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`
  return (
    <>
      <Head title="Calls" sub="Through the business number, newest first" />
      <nav className="crm-views" aria-label="Calls">
        <Link href={href(1, false)} aria-current={!needsReview ? "page" : undefined}>All calls</Link>
        <Link href={href(1, true)} aria-current={needsReview ? "page" : undefined}>Needs review</Link>
      </nav>
      <div className="crm-body crm-narrow" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {error ? <div className="crm-error">Calls are unavailable right now.</div> : null}
        <section className="crm-card">
          {calls.length === 0 ? <div className="crm-empty">{needsReview ? "No calls need review." : "No calls yet."}</div> : (
            <ul className="crm-list">
              {calls.map((c) => {
                const who = callWho(c)
                const flagged = c.ai_status === "needs_review"
                const body = (
                  <>
                    <div className="grow">
                      <div className="title">{who.label}</div>
                      <div className="meta">
                        {describeCall(c)}
                        {c.ai_result?.summary ? ` · ${c.ai_result.summary}` : c.log_note ? ` · ${c.log_note}` : ""}
                      </div>
                    </div>
                    <span className={`pill ${flagged ? "amber" : c.ai_status === "applied" ? "green" : ""}`}>{CALL_STATE_LABELS[c.ai_status] ?? c.ai_status}</span>
                    <span className="crm-faint" style={{ fontSize: 12, whiteSpace: "nowrap" }}>{when(c.created_at)} CT</span>
                  </>
                )
                return (
                  <li key={c.id}>
                    {who.href ? <Link href={who.href}>{body}</Link> : <div className="row">{body}</div>}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        {page > 1 || more ? (
          <div style={{ display: "flex", gap: 8 }}>
            {page > 1 ? <Link className="crm-btn ghost" href={href(page - 1)}>Newer</Link> : null}
            <span className="spacer" />
            {more ? <Link className="crm-btn ghost" href={href(page + 1)}>Older</Link> : null}
          </div>
        ) : null}
        <p className="crm-faint" style={{ margin: 0 }}>Numbers show only the last four digits. A lead&apos;s transcripts and recordings are on its page.</p>
      </div>
    </>
  )
}
