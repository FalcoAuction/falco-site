// Sale date changes on a lead and on Today, and the foreclosure scorecard on
// Data health. Each loads its own rows, so a page adds one line for it.

import Link from "next/link"
import { SalePill, titleCase } from "@/app/crm/ui"
import { leadSaleHistory, recentSaleChanges, scorecardRows } from "@/lib/sale-results-server"
import { eventText, missedDeeds, resultText, saleDay, scorecard, seenDay, share, sourceName, type ScoreRow } from "@/lib/sale-results"

const centralToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date())

export async function SaleHistory({ id, saleDate }: { id: string; saleDate: string | null }) {
  const history = await leadSaleHistory(id)
  if (!history) return saleDate ? <div className="crm-faint">Sale date changes: not available yet.</div> : null
  const { events, result, tracking } = history
  const outcome = result ? resultText(result) : null
  if (!events.length && !outcome) return null
  return (
    <div className="crm-lead-why">
      <p><strong>Sale date history</strong></p>
      {outcome ? <p>{outcome}</p> : null}
      {events.map((e) => {
        const again = e.kind === "not_listed" && tracking?.last_seen_by === e.source && (tracking?.last_seen_at ?? "") > e.seen_at ? tracking!.last_seen_at! : null
        return <p key={`${e.kind}${e.old_date}${e.new_date}${e.seen_at}`}>{eventText(e)} <span className="crm-faint">{sourceName(e.source)}, seen {seenDay(e.seen_at)}{again ? `. Listed again ${seenDay(again)}` : ""}</span></p>
      })}
    </div>
  )
}

const SHOWN = 12
const STALE_HOURS = 36

export async function SaleChanges() {
  const data = await recentSaleChanges()
  const stale = data && (!data.checkedAt || Date.now() - Date.parse(data.checkedAt) > STALE_HOURS * 3_600_000)
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>Sale changes</h2><span className="spacer" /><span className="crm-faint">last 7 days</span></div>
      {!data ? <div className="crm-empty">Sale changes are not available yet.</div> : <>
        {data.changes.length ? (
          <ul className="crm-list">
            {data.changes.slice(0, SHOWN).map((c) => (
              <li key={`${c.staging_id}${c.kind}${c.old_date}${c.new_date}${c.seen_at}`}>
                <Link href={`/crm/leads/${c.staging_id}`}>
                  <div className="grow">
                    <div className="title">{c.address ?? "Lead"}</div>
                    <div className="meta">{eventText(c)} · {sourceName(c.source)}, seen {seenDay(c.seen_at)}</div>
                  </div>
                  <span className="crm-muted" style={{ fontSize: 12.5 }}>{titleCase(c.county)}</span>
                  {c.new_date ? <SalePill date={c.new_date} /> : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : <div className="crm-empty">No sale changes recorded in the last 7 days.</div>}
        <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>
          {data.changes.length > SHOWN ? `${data.changes.length - SHOWN}${data.more ? " or more" : ""} more not shown. ` : ""}
          {stale ? (data.checkedAt ? `Sale lists not checked since ${seenDay(data.checkedAt)}.` : "Sale lists not checked yet.") : `Last checked ${seenDay(data.checkedAt!)}.`}
        </div>
      </>}
    </section>
  )
}

function Rows({ rows }: { rows: ScoreRow[] }) {
  return rows.map((r) => (
    <tr key={r.label} style={{ cursor: "default" }}>
      <td className="primary-cell">{r.label}</td>
      <td className="num">{r.leads}</td>
      <td className="num">{r.notice == null ? <span className="crm-faint">none</span> : r.notice}</td>
      <td className="num">{share(r.lender, r.leads)}</td>
      <td className="num">{share(r.thirdParty, r.leads)}</td>
      <td className="num">{share(r.soldUnclear, r.leads)}</td>
      <td className="num">{share(r.changed, r.leads)}</td>
      <td className="num">{share(r.moved, r.leads)}</td>
      <td className="num">{share(r.noSale, r.leads)}</td>
      <td className="num"><strong>{share(r.unknown, r.leads)}</strong></td>
    </tr>
  ))
}

export async function ForeclosureScorecard() {
  const data = await scorecardRows()
  const card = data ? scorecard(data.results, centralToday()) : null
  const deeds = data ? missedDeeds(data.deeds) : []
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>How foreclosure leads ended</h2></div>
      {!data || !card ? <div className="crm-empty">Foreclosure results are not available yet.</div> : <>
        {card.total.leads ? <>
          <div className="crm-card-body">
            {card.total.leads} ranked leads have passed their first sale date. The result is unknown for {share(card.total.unknown, card.total.leads)}.
            {card.unknownWhy.length ? <span className="crm-muted"> Why: {card.unknownWhy.map(([why, n]) => `${why} (${n})`).join("; ")}.</span> : null}
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="crm-table">
              <thead><tr><th>Group</th><th className="num">Leads</th><th className="num">Median days of notice</th><th className="num">Sold to lender</th><th className="num">Sold to third party</th><th className="num">Sold, buyer unclear</th><th className="num">Ownership changed</th><th className="num">Moved</th><th className="num">No sale on record</th><th className="num">Unknown</th></tr></thead>
              <tbody><Rows rows={[card.total, ...card.sources]} /><Rows rows={card.bands} /></tbody>
            </table>
          </div>
        </> : <div className="crm-empty">No ranked lead with a recorded result yet.</div>}
        <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>
          <p>Notice is counted from the day we first had the lead to its sale date. Rank is the best the lead reached. Only the Shelby and Davidson records name a foreclosure deed, so elsewhere a sale can only show as ownership changed. No sale on record means the county record was read after the last check and showed no deed. It does not say why.</p>
          {deeds.map((d) => <p key={d.county}>{titleCase(d.county)}: {d.deeds} trustee&apos;s deeds recorded since {saleDay(d.since)}. We had a foreclosure lead at {d.had}, none at {d.missed}, and {d.unclear} could not be told.</p>)}
          {deeds.length ? <p>Leads held without a street address cannot be matched, so some counted as none may have been on file.</p> : null}
        </div>
      </>}
    </section>
  )
}
