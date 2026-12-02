"use client"

import Image from "next/image"
import Link from "next/link"
import { Ledger } from "../v2/v2-content"
import { SitePage } from "../v2/site-page"

const VALUE = 500_000
const OWED = 300_000
const CLOSING = 5_000
const BID_RATIO = 0.653
const CASH_LOW = 0.55
const CASH_HIGH = 0.7
const AUCTION_LOW = 0.8
const AUCTION_HIGH = 0.88
const usd = (n: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0,
}).format(n)

const EXITS = [
  {
    name: "Trustee sale",
    low: 0,
    high: VALUE * BID_RATIO - OWED,
    note: "Before sale costs and other liens.",
    explanation: "This illustration ranges from no surplus to an outside bid at 65.3% of estimated value. An individual sale can fall outside this range. Confirm any surplus and its disbursement with the trustee.",
  },
  {
    name: "Investor offer",
    low: VALUE * CASH_LOW - OWED,
    high: VALUE * CASH_HIGH - OWED,
    note: "A $25,000 shortfall at the low end. Before other costs.",
    explanation: "The modeled offer is 55% to 70% of value. At $275,000, it does not cover the $300,000 loan. This is a distressed-investor scenario, not a claim about every cash buyer. Replace it with an actual written offer.",
  },
  {
    name: "Marketed auction",
    low: VALUE * AUCTION_LOW - OWED - CLOSING,
    high: VALUE * AUCTION_HIGH - OWED - CLOSING,
    note: "After the loan and $5,000 in assumed closing costs.",
    explanation: "A winning bid at 80% to 88% of value gives $400,000 to $440,000. Subtract the $300,000 loan and $5,000 closing-cost assumption. This planning range is not a forecast or an industry average.",
  },
]

// Every range uses the same -$25k to $150k scale. Negative values stay visible.
const SCALE_LOW = -25_000
const SCALE_HIGH = 150_000
const position = (n: number) => `${((n - SCALE_LOW) / (SCALE_HIGH - SCALE_LOW)) * 100}%`

export default function MathContent() {
  return (
    <SitePage>
      <div className="math-story wrap">
        <section className="math-intro" aria-labelledby="math-title">
          <div className="math-intro-copy">
            <h1 id="math-title">One house.<br />Three ways out.</h1>
            <p className="lede">Same value. Same debt.<br />A different amount left for you.</p>
            <p className="sm">An illustrative comparison, not an appraisal or offer.</p>
          </div>
          <figure className="math-house">
            <Image src="/media/house-single.jpg" alt="A two-story home with a front porch and attached garage" width={1600} height={900} sizes="(max-width: 760px) 100vw, 60vw" preload />
            <figcaption>Example home. Not a listing or a completed FALCO sale.</figcaption>
          </figure>
        </section>

        <section className="math-equity" aria-label="The example home's value and debt">
          <dl className="math-facts">
            <div><dt>Assumed value</dt><dd>{usd(VALUE)}</dd></div>
            <div><dt>Loan to repay</dt><dd>{usd(OWED)}</dd></div>
            <div><dt>Equity on paper</dt><dd>{usd(VALUE - OWED)}</dd></div>
          </dl>
          <div className="math-equity-bar" aria-hidden="true"><span style={{ width: `${OWED / VALUE * 100}%` }} /><span /></div>
          <div className="math-equity-key" aria-hidden="true"><span>60% owed</span><span>40% equity</span></div>
        </section>

        <section className="math-comparison" aria-labelledby="proceeds-title">
          <div className="math-section-head"><h2 id="proceeds-title">What could be left.</h2><span className="sm">Illustrative proceeds</span></div>
          <div className="math-scale" aria-hidden="true"><span style={{ left: position(0) }}>$0</span><span>$150k</span></div>
          {EXITS.map((exit, i) => (
            <article className={`math-route${i === 2 ? " math-route-auction" : ""}`} key={exit.name}>
              <div className="math-route-head"><h3>{exit.name}</h3><p>{usd(exit.low)} <span>to</span> {usd(exit.high)}</p></div>
              <div className="math-range" aria-hidden="true">
                <span className="math-zero" style={{ left: position(0) }} />
                <span className="math-range-fill" style={{ left: position(exit.low), width: `${(exit.high - exit.low) / (SCALE_HIGH - SCALE_LOW) * 100}%` }} />
              </div>
              <p className="math-route-note">{exit.note}</p>
            </article>
          ))}
          <p className="math-chart-note">Left of $0 means a shortfall. Actual prices, costs and lien payoffs change the result.</p>
        </section>

        <div className="math-expanders">
          <details>
            <summary>How these numbers work</summary>
            <div className="math-method">
              {EXITS.map(exit => <div key={exit.name}><h3>{exit.name}</h3><p>{exit.explanation}</p></div>)}
              <div><h3>Costs and sources</h3><p>The foreclosure illustration uses <a href="https://www.auction.com/lp/auction-market-dispatch/" target="_blank" rel="noopener noreferrer">Auction.com&apos;s Q3 2026 report</a>: outside buyers averaged 65.3% of estimated retail value, and 45.5% of foreclosure auctions sold. These national observations do not predict this example home.</p>
              <p>The investor and marketed-auction percentages are FALCO planning assumptions. County appraisals and market values are different measures. The auction illustration includes {usd(CLOSING)} in closing costs; actual costs and additional liens must replace these assumptions.</p>
              <p>No FALCO fee or seller commission. Payoffs, liens and closing costs still apply. The buyer pays a 10% premium on the winning bid and may factor it into their bid. The firm&apos;s written terms govern the sale.</p>
              <p>This is a housing example. Land, vehicles, equipment and collections need their own values, costs and timelines.</p></div>
            </div>
          </details>
          <details className="math-calculator">
            <summary>Try your own numbers</summary>
            <Ledger full={false} showDetailsLink={false} />
          </details>
        </div>

        <section className="math-next">
          <h2>See it for your property.</h2>
          <Link className="pill dark" href="/start?r=owner">Get my numbers</Link>
        </section>
      </div>
    </SitePage>
  )
}
