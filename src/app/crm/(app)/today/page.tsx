// Today's five: the leads most worth the operator's time today, each with
// why, the weakest fact, the money picture, the firm line and one next step.
// A worklist only. Nothing on this page sends, dials, texts or mails. The one
// thing it records is the operator's verdict on each pick (today-feedback.ts),
// which never holds or re-ranks a lead: a lead marked a wrong pick is set
// aside for the rest of that day and nothing more. The rules are in
// src/lib/autopilot.ts.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { Head, titleCase } from "@/app/crm/ui"
import { AUCTION_FIRMS } from "@/lib/auction-firms"
import { TodayFeedback } from "@/app/crm/(app)/today/feedback"
import { ACT_MAX_DAYS, ACT_MIN_DAYS, MAX_PICKS, POOL_SIZE, WORKED_DAYS, centralDay, firmLine } from "@/lib/autopilot"
import { todaysFive } from "@/lib/autopilot-server"
import { fullDate } from "@/lib/pilot-review"
import { countsLine, feedbackCounts, verdictsOn, wrongPicksOn } from "@/lib/today-feedback"
import { recentFeedback } from "@/lib/today-feedback-server"

export const dynamic = "force-dynamic"

// The CRM has no print rules of its own: drop the side menu and let cards break cleanly.
const PRINT = "@media print { .crm-side, .crm-today-noprint { display: none !important; } .crm-main { overflow: visible !important; } .crm-today .crm-card { break-inside: avoid; box-shadow: none; } }"

const CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" })
/** "today at 7:02 AM Central", or "just now" on the load that worked them out. */
function listedAt(at: string, today: string): string {
  const t = new Date(at)
  if (Number.isNaN(t.getTime()) || centralDay(t) !== today) return "today"
  return Date.now() - t.getTime() < 60_000 ? "just now" : `today at ${CLOCK.format(t)} Central`
}

export default async function TodaysFivePage() {
  await requireCrmSession()
  const now = new Date(), today = centralDay(now)
  // One small read, by day: today's verdicts for the cards and the last 30 days for the footer.
  // Before its migration, or when it fails, the page shows no verdict buttons and is otherwise unchanged.
  const fb = await recentFeedback(now)
  const mine = fb.state === "ok" ? verdictsOn(fb.rows, today) : new Map()
  const t = await todaysFive(now, { setAside: fb.state === "ok" ? wrongPicksOn(fb.rows, today) : undefined })
  const greeting = now.toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "long", day: "numeric" })
  return (
    <>
      <style>{PRINT}</style>
      <Head title="Today's five" sub={greeting}>
        <Link className="crm-btn ghost crm-today-noprint" href="/crm/leads">All ranked leads</Link>
      </Head>
      <div className="crm-body crm-narrow crm-today" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {!t.ok ? (
          <div className="crm-error" role="alert">Today&apos;s five is not available right now. {t.error} Nothing was checked, so this is not an empty list. Try again in a few minutes.</div>
        ) : (
          <>
            <p className="crm-muted" style={{ margin: 0 }}>
              {t.picks.length === 0 ? "No lead cleared every check today." : t.picks.length < MAX_PICKS ? `Only ${t.picks.length} cleared every check today.` : `The ${MAX_PICKS} to work today.`}
              {" "}From {t.ranked.toLocaleString("en-US")} ranked houses, ranked {fullDate(t.day)}. This page is a worklist: it sends nothing and calls nobody.
            </p>
            {t.notes.map((n) => <div key={n} className="crm-note">{n}</div>)}
            {t.picks.map((p, i) => {
              return (
                <section key={p.id} className="crm-card">
                  <div className="crm-card-head">
                    <h2><Link href={`/crm/leads/${p.id}`}>{i + 1}. {p.address ?? "No address on file"}</Link></h2>
                    <span className="spacer" />
                    <span className="crm-faint">{[titleCase(p.county), p.fitLabel, `rank ${p.rank}`].filter(Boolean).join(" · ")}</span>
                  </div>
                  <div className="crm-card-body" style={{ display: "grid", gap: 8 }}>
                    <div className="crm-muted">{titleCase(p.owner) || "Owner unknown"}{p.saleDate ? ` · sale date on file ${fullDate(p.saleDate)}` : ""}</div>
                    <dl className="crm-props">
                      <dt>Why today</dt><dd>{p.reason}</dd>
                      <dt>Weakest fact</dt><dd>{p.weakest}</dd>
                      <dt>Money</dt><dd>{p.money.value}. {p.money.equity}.</dd>
                      <dt>Firm</dt><dd>{firmLine(AUCTION_FIRMS, p.county, p.routed)}</dd>
                      <dt>Next action</dt><dd><strong>{p.actionLabel}</strong></dd>
                    </dl>
                    <div className="crm-today-noprint" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <Link className="crm-btn" href={`/crm/leads/${p.id}`}>Open the lead</Link>
                      <Link className="crm-btn ghost" href={`/crm/leads/${p.id}#proof`}>See the proof</Link>
                    </div>
                    {fb.state === "ok" ? <TodayFeedback leadId={p.id} label={p.address ?? "this lead"} recorded={mine.get(p.id) ?? null} /> : null}
                  </div>
                </section>
              )
            })}
            {t.aside.length ? (
              <section className="crm-card">
                <div className="crm-card-head"><h2>Marked a wrong pick today</h2></div>
                <ul className="crm-list">
                  {t.aside.map((p) => (
                    <li key={p.id}><div style={{ display: "grid", gap: 6 }}>
                      <Link href={`/crm/leads/${p.id}`}>{p.address ?? "No address on file"}</Link>
                      {fb.state === "ok" ? <TodayFeedback leadId={p.id} label={p.address ?? "this lead"} recorded={mine.get(p.id) ?? null} aside /> : null}
                    </div></li>
                  ))}
                </ul>
                <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>Set aside for today only. The next lead that cleared every check took each one&apos;s place, when there was one. Tomorrow these are ranked like any other lead.</div>
              </section>
            ) : null}
            <section className="crm-card">
              <div className="crm-card-head"><h2>Passed over today</h2></div>
              {t.passedOver.length === 0 ? <div className="crm-card-body crm-muted">Nothing was passed over.</div> : (
                <ul className="crm-list">
                  {t.passedOver.map((x) => <li key={x.reason}><div className="row"><div className="grow">{x.label}</div><span className="crm-muted">{x.count.toLocaleString("en-US")}</span></div></li>)}
                </ul>
              )}
            </section>
            <p className="crm-faint" style={{ margin: 0, fontSize: 12.5 }}>
              How these are picked: a sale {ACT_MIN_DAYS} to {ACT_MAX_DAYS} days out comes first (closer leaves too little time to reach the owner and advertise an auction, further out the date often moves),
              then an owner and address the records confirm, then a value that is on file and not flagged, then rank. One entry per house. A lead with a call or note in the last {WORKED_DAYS} days
              waits for its follow-up date. Details are read for the first {POOL_SIZE} candidates only. The list is never padded.
              {" "}The candidates were worked out {listedAt(t.listedAt, today)}, and are worked out again after each night&apos;s ranking. Holds, opt-outs and the call rules are checked again every time this page loads.
            </p>
            <p className="crm-faint" style={{ margin: 0, fontSize: 12.5 }}>
              {fb.state === "ok" ? `${countsLine(feedbackCounts(fb.rows), fb.capped)} A verdict is a note on the pick: it does not change the ranking, and a wrong pick leaves the list for that day only.`
                : fb.state === "missing" ? "Verdicts on these picks are not available yet." : "Verdicts on these picks could not be read right now."}
            </p>
          </>
        )}
      </div>
    </>
  )
}
