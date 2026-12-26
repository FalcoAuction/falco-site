// Monthly scorecard for one auction firm: /crm/firms/[slug]/scorecard. What
// FALCO sent the firm, how it answered and how fast, for one month and the
// five before it. Sits outside the (app) group, like the property brief, so
// it prints without the sidebar; it checks the CRM session itself before it
// reads anything. Counts and places only: no owner, no lead name, and no
// street address unless "Show addresses" is ticked. Nothing here is sent to
// anyone. Print or save as PDF from the browser. What the firm did after
// accepting, and earlier answers, come from the outcome log (./outcomes).

import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { readAdminSessionFromCookies } from "@/lib/admin-session"
import { findFirm } from "@/lib/auction-firms"
import { duration } from "@/lib/partner-desk"
import { addMonths, leadLines, monthChoices, monthLabel, monthOf, monthStart, periodMonths, pickMonth, placeCounts, scorecard, type ScoreMonth } from "@/lib/partner-scorecard"
import { deskIsOn, firmRoutings, leadPlaces, saleFacts } from "@/lib/partner-scorecard-server"
import type { AnswerHistory, LogRead, PartnerEvent } from "@/lib/partner-events"
import { firmAnswerHistory, firmEvents } from "@/lib/partner-events-server"
import { EarlierAnswers, FirmSteps } from "./outcomes"
import { PrintButton } from "@/app/crm/leads/[id]/brief/print-button"
import "./scorecard.css"

export const dynamic = "force-dynamic"
export const metadata = { title: "Firm scorecard · FALCO CRM", robots: "noindex, nofollow" }

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const DOWN = "Not available right now"
const answerTime = (m: ScoreMonth) => (m.medianMinutes == null ? "None timed" : `${duration(m.medianMinutes)} (${m.timed} timed)`)

function Counts({ m }: { m: ScoreMonth }) {
  const rows: [string, number, string?][] = [
    ["Leads sent", m.sent],
    ["Accepted", m.accepted],
    ["Passed", m.passed],
    ["Answered before the window ended", m.inWindow, "of the accepted and passed"],
    ["Answered on the desk after the window ended", m.lateOnDesk],
    ["Window ended with no answer", m.windowPassed],
    ["Closed with no answer", m.closedNoAnswer, "marked by hand in the CRM"],
    ["Waiting, window still open", m.waiting],
    ["Waiting, no time limit set", m.waitingNoLimit],
  ]
  return (
    <table className="sc-table sc-counts">
      <tbody>
        {rows.filter(([, n], i) => i < 6 || n > 0).map(([k, n, hint]) => <tr key={k}><th scope="row">{k}{hint ? <span className="hint"> ({hint})</span> : null}</th><td className="num">{n}</td></tr>)}
        <tr><th scope="row">Median time to answer<span className="hint"> (answers given on the desk only)</span></th><td className="num">{answerTime(m)}</td></tr>
      </tbody>
    </table>
  )
}

export default async function ScorecardPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ month?: string | string[]; addresses?: string | string[] }>
}) {
  if (!(await readAdminSessionFromCookies())) redirect("/crm/login")
  const { slug } = await params
  const firm = findFirm(slug)
  if (!firm) notFound()
  const sp = await searchParams
  const now = new Date()
  const month = pickMonth(one(sp.month), now)
  const showAddresses = one(sp.addresses) === "1"
  const months = periodMonths(month)

  const [read, deskOn] = await Promise.all([firmRoutings(firm.slug, monthStart(months[0]), monthStart(addMonths(month, 1))), deskIsOn(firm.slug)])
  const inMonth = read ? read.rows.filter((r) => monthOf(r.routedAt) === month) : []
  const accepted = read ? read.rows.filter((r) => r.outcome === "accepted").map((r) => r.stagingId) : []
  const from = monthStart(months[0])
  // The outcome log is read only when there is something it could say: an accepted lead, or any lead at all for earlier answers.
  const none = <T,>(): Promise<LogRead<T>> => Promise.resolve({ state: "ok", rows: [] })
  const [sale, places, events, history] = await Promise.all([
    accepted.length ? saleFacts(accepted) : Promise.resolve({ events: [], results: [] }),
    inMonth.length ? leadPlaces(inMonth.map((r) => r.stagingId)) : Promise.resolve([]),
    accepted.length ? firmEvents(firm.slug, from) : none<PartnerEvent>(),
    inMonth.length ? firmAnswerHistory(firm.slug, from) : none<AnswerHistory>(),
  ])
  const card = read ? scorecard({ firmName: firm.name, rows: read.rows, sale, months, now }) : null
  const m = card?.months[card.months.length - 1] ?? null
  const prepared = now.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })

  return (
    <div className="sc-page">
      <div className="sc-bar">
        <Link href={`/crm/firms/${firm.slug}`}>Back to {firm.name}</Link>
        <form method="get" className="sc-pick">
          <label>Month <select name="month" defaultValue={month}>
            {monthChoices(now).map((c, i) => <option key={c} value={c}>{monthLabel(c)}{i === 0 ? " (so far)" : ""}</option>)}
          </select></label>
          <label><input type="checkbox" name="addresses" value="1" defaultChecked={showAddresses} /> Show addresses</label>
          <button type="submit">Show</button>
        </form>
        <span className="spacer" />
        <PrintButton />
      </div>

      <div className="sc-sheet">
        <div className="mast">
          <div className="brand">FALCO</div>
          <div className="doc"><b>Lead scorecard</b><span>Prepared {prepared} Central</span></div>
        </div>
        <div className="title">
          <h1>{firm.name}</h1>
          <div className="sub">{monthLabel(month)}{m?.partial ? ", so far" : ""}. Leads FALCO sent to this firm and how they were answered.</div>
        </div>

        {!card || !m ? (
          <div className="sc-down" role="status">
            <b>{DOWN}.</b> The record of leads sent to {firm.name} could not be read, so no counts are shown. This is not a count of zero. Try again in a few minutes.
          </div>
        ) : <>
          <section>
            <h2>{m.label}{m.partial ? ", so far" : ""}</h2>
            <p className="lead">{m.summary}</p>
            {deskOn === false && !m.sent ? <p className="note">The desk where this firm answers is switched off, so nothing can be answered there yet.</p> : null}
            {m.sent ? <>
              <Counts m={m} />
              {m.reasons.length ? <>
                <h3>Why they passed</h3>
                <table className="sc-table sc-counts"><tbody>{m.reasons.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td className="num">{r.n}</td></tr>)}</tbody></table>
              </> : null}
              <h3>Accepted leads: public sale records since</h3>
              {!m.accepted ? <p className="note">No leads from this month were accepted.</p>
                : !m.since ? <p className="sc-down" role="status"><b>{DOWN}.</b> Sale records for the {m.accepted} accepted could not be read.</p>
                : <table className="sc-table sc-counts"><tbody>{m.since.filter((s) => s.n > 0).map((s) => <tr key={s.key}><th scope="row">{s.label}</th><td className="num">{s.n}</td></tr>)}</tbody></table>}
              <FirmSteps accepted={inMonth.filter((r) => r.outcome === "accepted")} events={events} places={places} showAddresses={showAddresses} now={now} />
              <EarlierAnswers rows={inMonth} history={history} places={places} showAddresses={showAddresses} reopened={m.reopened} now={now} />
              <h3>Where the leads were</h3>
              {!places ? <p className="sc-down" role="status"><b>{DOWN}.</b> The city and county list could not be read.</p> : <>
                <table className="sc-table">
                  <thead><tr><th>City and county</th><th className="num">Sent</th><th className="num">Accepted</th><th className="num">Passed</th></tr></thead>
                  <tbody>{placeCounts(inMonth, places).map((p) => <tr key={p.place}><td>{p.place}</td><td className="num">{p.sent}</td><td className="num">{p.accepted}</td><td className="num">{p.passed}</td></tr>)}</tbody>
                </table>
                {showAddresses ? <>
                  <h3>Addresses</h3>
                  <p className="note">Street addresses are showing because the box was ticked. Untick the box before printing a copy to hand out.</p>
                  <table className="sc-table">
                    <thead><tr><th>Address</th><th>City and county</th><th>Sent</th><th>Answer</th></tr></thead>
                    <tbody>{leadLines(inMonth, places, now).map((l) => <tr key={l.id}><td>{l.street}</td><td>{l.place}</td><td>{l.sentOn}</td><td>{l.status}</td></tr>)}</tbody>
                  </table>
                </> : null}
              </>}
              {m.limits.length ? <><h3>Read these numbers with care</h3><ul className="limits">{m.limits.map((l) => <li key={l}>{l}</li>)}</ul></> : null}
            </> : null}
          </section>

          <section>
            <h2>{card.total.label}</h2>
            <p className="lead">{card.total.summary}</p>
            <table className="sc-table">
              <thead><tr>
                <th>Month sent</th><th className="num">Sent</th><th className="num">Accepted</th><th className="num">Passed</th><th className="num">Answered in the window</th>
                <th className="num">Window ended, no answer</th><th className="num">Closed, no answer</th><th className="num">Waiting</th><th className="num">Median time to answer</th>
              </tr></thead>
              <tbody>
                {[...card.months, card.total].map((r, i) => (
                  <tr key={r.month} className={i === card.months.length ? "total" : undefined}>
                    <td>{i === card.months.length ? "All months shown" : r.label}{r.partial && i < card.months.length ? ", so far" : ""}</td>
                    {r.sent ? <>
                      <td className="num">{r.sent}</td><td className="num">{r.accepted}</td><td className="num">{r.passed}</td><td className="num">{r.inWindow}</td>
                      <td className="num">{r.windowPassed}</td><td className="num">{r.closedNoAnswer}</td><td className="num">{r.waiting + r.waitingNoLimit}</td><td className="num">{answerTime(r)}</td>
                    </> : <td colSpan={8} className="none">Nothing sent</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {card.total.limits.length ? <ul className="limits">{card.total.limits.map((l) => <li key={l}>{l}</li>)}</ul> : null}
            {read?.capped ? <p className="sc-down" role="status">More leads were sent in these months than this page reads at once, so the counts above are cut short.</p> : null}
          </section>
        </>}

        <footer>
          A lead is counted in the month it was sent, in Central time, whenever it was answered. Time to answer runs from the start of the window to an answer the firm gave on its own desk.
          Sale facts come from public sale notices and county records, and only what is recorded is counted. What the firm did after accepting is typed in by FALCO from what the firm reported and is not checked against those records.
        </footer>
      </div>
    </div>
  )
}
