// Scorecard sections fed by the outcome log (migration 20261227000200): what
// the firm did after accepting, and the answers a lead had before it was
// reopened. Kept apart from the public sale facts above them, because these
// are typed in by FALCO from what the firm said and are not checked against
// any record. Counts and city or county by default. A sale price shows only
// in the address list. A read that failed is said in words, never as a zero.

import type { Routing } from "@/lib/partner-routing"
import { EVENT_LABEL, eventDay, historyLine, latestSteps, priceText, stepTotals, type AnswerHistory, type LogRead, type PartnerEvent } from "@/lib/partner-events"
import { leadLines, type LeadPlace } from "@/lib/partner-scorecard"

export function FirmSteps({ accepted, events, places, showAddresses, now }: { accepted: Routing[]; events: LogRead<PartnerEvent>; places: LeadPlace[] | null; showAddresses: boolean; now: Date }) {
  // With nothing accepted the section above already says so.
  if (!accepted.length) return null
  const head = <h3>Accepted leads: what the firm did next</h3>
  if (events.state !== "ok") return <>{head}<p className="sc-down" role="status">
    {events.state === "missing" ? <><b>Not available yet.</b> The log of what the firm did after accepting has not been set up, so nothing is shown.</>
      : <><b>Not available right now.</b> The log of what the firm did after accepting could not be read.</>} This is not a count of zero.
  </p></>
  const t = stepTotals(accepted, events.rows)
  const latest = latestSteps(events.rows)
  return <>
    {head}
    <p className="note">Typed in by FALCO from what the firm reported, one line per lead by its latest step. These are not public records.</p>
    {!t.recorded ? <p className="note">Nothing recorded yet for the {accepted.length} accepted.</p> : (
      <table className="sc-table sc-counts"><tbody>
        {t.steps.filter((s) => s.n > 0).map((s) => <tr key={s.kind}><th scope="row">{s.label}</th><td className="num">{s.n}</td></tr>)}
        {t.none ? <tr><th scope="row">Nothing recorded yet</th><td className="num">{t.none}</td></tr> : null}
      </tbody></table>
    )}
    {showAddresses && places && t.recorded ? (
      <table className="sc-table">
        <thead><tr><th>Address</th><th>City and county</th><th>Latest step</th><th>Day</th><th className="num">Sale price</th></tr></thead>
        <tbody>{leadLines(accepted, places, now).map((l) => {
          const e = latest.get(l.id)
          return <tr key={l.id}><td>{l.street}</td><td>{l.place}</td><td>{e ? EVENT_LABEL[e.kind] : "Nothing recorded yet"}</td><td>{e ? eventDay(e.eventDate) : ""}</td>
            <td className="num">{e?.kind === "sold" ? (e.amount !== null ? priceText(e.amount) : "Not recorded") : ""}</td></tr>
        })}</tbody>
      </table>
    ) : null}
  </>
}

export function EarlierAnswers({ rows, history, places, showAddresses, reopened, now }: { rows: Routing[]; history: LogRead<AnswerHistory>; places: LeadPlace[] | null; showAddresses: boolean; reopened: number; now: Date }) {
  const head = <h3>Leads answered more than once</h3>
  if (history.state !== "ok") {
    // Only worth a line when a lead on this page was in fact reopened.
    if (!reopened) return null
    return <>{head}<p className="sc-down" role="status">
      {history.state === "missing" ? <><b>Not available yet.</b> Earlier answers are not being kept yet</> : <><b>Not available right now.</b> Earlier answers could not be read</>}
      , so the {reopened} reopened {reopened === 1 ? "lead shows" : "leads show"} only the latest answer.
    </p></>
  }
  const lines = rows.map((r) => ({ id: r.id, text: historyLine(r, history.rows, now) })).filter((l) => l.text)
  // A reopened lead with no earlier answer on file was reopened before answers were kept.
  const unknown = Math.max(0, reopened - rows.filter((r) => history.rows.some((h) => h.routingId === r.id && !h.changedTo)).length)
  if (!lines.length && !unknown) return null
  const where = new Map((places ? leadLines(rows, places, now) : []).map((l) => [l.id, l]))
  return <>
    {head}
    {lines.length ? (
      <table className="sc-table">
        <thead><tr>{showAddresses && places ? <th>Address</th> : null}<th>City and county</th><th>What happened</th></tr></thead>
        <tbody>{lines.map((l) => <tr key={l.id}>{showAddresses && places ? <td>{where.get(l.id)?.street}</td> : null}<td>{where.get(l.id)?.place ?? "Place not available"}</td><td>{l.text}</td></tr>)}</tbody>
      </table>
    ) : null}
    {unknown ? <p className="note">{unknown} {unknown === 1 ? "lead was" : "leads were"} reopened before earlier answers were kept, so the first answer is not on record.</p> : null}
  </>
}
