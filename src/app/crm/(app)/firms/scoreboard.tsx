// The auction firm scoreboard on /crm/firms and the one-line standing on each
// firm page. All numbers come from src/lib/auction-firms/scoreboard.ts over
// the deed-checked track record; nothing is loaded from the database here.
// No terms are signed with any firm, and this ranks past sales only.

import Link from "next/link"
import { AUCTION_FIRMS } from "@/lib/auction-firms"
import { buildScoreboard, pct, standingLine, RULES, SCOREBOARD_TYPE, WEAKNESS, MIN_SALES_FOR_MIDDLE_HALF, type Confidence, type ScoreFirm, type ScoreRow } from "@/lib/auction-firms/scoreboard"
import { basisLine, basisSource, likeWithLike } from "@/lib/auction-firms/premium-basis"
import { RowLink } from "@/app/crm/row-link"

type Firm = ScoreFirm & { trackRecord?: (ScoreFirm["trackRecord"] & { built_on?: string }) | null }

const monthYear = (iso: string | null) =>
  iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" }) : ""
const fullDate = (iso: string) =>
  new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

const TONE: Record<Confidence, string> = { solid: "green", thin: "amber", "too few to rank": "", "no sales": "" }
const SAMPLE: Record<Confidence, string> = { solid: "Solid", thin: "Thin", "too few to rank": "Too few to rank", "no sales": "No deed-checked sales" }

// Ranked firms are compared on one price basis: see premium-basis.ts.
const board = (firms: Firm[]) => likeWithLike((list: Firm[], premiums) => buildScoreboard(list, { type: SCOREBOARD_TYPE }, premiums), firms)

function Row({ r }: { r: ScoreRow }) {
  const ranked = r.rank != null
  // A number from a sample too small to rank is shown, but greyed.
  const soft = ranked ? undefined : "crm-muted"
  return (
    <RowLink href={`/crm/firms/${r.slug}`}>
      <td>
        <Link href={`/crm/firms/${r.slug}`} className="primary-cell">{ranked ? `${r.rank}. ` : ""}{r.name}</Link>
        {ranked && !r.tied ? null : <div className="secondary">{ranked ? "Tied on the median" : "Not ranked"}</div>}
      </td>
      <td className="num">{r.compared || ""}{r.sales > r.compared ? <div className="secondary">{r.sales - r.compared} more with no appraisal</div> : null}</td>
      <td className={"num " + (soft ?? "")}>{pct(r.median)}</td>
      <td className={"num hide-sm " + (soft ?? "")}>{r.q1 != null && r.q3 != null ? `${pct(r.q1)} to ${pct(r.q3)}` : ""}</td>
      <td className={"num hide-sm " + (soft ?? "")}>{r.medianDays == null ? "" : `${r.medianDays} days`}</td>
      <td className="hide-md crm-muted">{r.from && r.to ? `${monthYear(r.from)} to ${monthYear(r.to)}` : ""}</td>
      <td className="hide-md crm-muted">{r.all.compared ? `${r.all.compared} sales, ${pct(r.all.median)}` : ""}</td>
      <td><span className={`pill ${TONE[r.confidence]}`}>{SAMPLE[r.confidence]}</span></td>
    </RowLink>
  )
}

export function FirmScoreboard({ firms = AUCTION_FIRMS as Firm[] }: { firms?: Firm[] }) {
  const { rows, note, bases } = board(firms)
  const built = firms.map((f) => f.trackRecord?.built_on).filter((d): d is string => !!d).sort().at(-1)
  return (
    <section>
      <div className="crm-body" style={{ paddingBottom: 10 }}>
        <div className="crm-section-label">Scoreboard: houses sold at auction, checked against the recorded deed</div>
        <div className="crm-note">{WEAKNESS}</div>
      </div>
      <table className="crm-table">
        <thead><tr>
          <th>Firm</th><th className="num">House sales</th><th className="num">Median price vs. county appraisal</th>
          <th className="num hide-sm">Middle half</th><th className="num hide-sm">Auction to deed</th>
          <th className="hide-md">Auctions</th><th className="hide-md">All property types</th><th>Sample</th>
        </tr></thead>
        <tbody>{rows.map((r) => <Row key={r.slug} r={r} />)}</tbody>
      </table>
      <div className="crm-body crm-faint" style={{ paddingTop: 10, paddingBottom: 20, fontSize: 12 }}>
        {RULES} Middle half is the 25th to 75th percentile, shown from {MIN_SALES_FOR_MIDDLE_HALF} sales up. Auction to deed is the median.
        {built ? ` Deed checks built ${fullDate(built)}; sales since then are not in it.` : ""}
        {rows.some((r) => bases[r.slug]) ? (
          <div style={{ marginTop: 8 }}>
            <div>What the recorded prices are: from the auction terms kept with each sale where enough are on file, otherwise worked out from the prices themselves. {note}</div>
            {rows.map((r) => (bases[r.slug] ? <div key={r.slug}>{r.name}: {basisLine(bases[r.slug])} {basisSource(bases[r.slug])}</div> : null))}
          </div>
        ) : null}
      </div>
    </section>
  )
}

export function FirmStanding({ slug, firms = AUCTION_FIRMS as Firm[] }: { slug: string; firms?: Firm[] }) {
  const { rows, note, bases } = board(firms)
  const line = standingLine(rows, slug)
  if (!line) return null
  return (
    <div className="crm-note">
      Scoreboard. {line} <Link href="/crm/firms">See all firms</Link>
      <div className="crm-faint" style={{ fontSize: 12, marginTop: 4 }}>{WEAKNESS}</div>
      {bases[slug] ? <div className="crm-faint" style={{ fontSize: 12, marginTop: 4 }}>{basisLine(bases[slug])} {basisSource(bases[slug])} {note}</div> : null}
    </div>
  )
}
