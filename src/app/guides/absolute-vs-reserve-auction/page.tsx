import Link from "next/link"
import {
  GuideShell,
  GuideSection,
  GuideKey,
  GuideNote,
  Cite,
  GuideRelated,
  GuideJsonLd,
  GuideFaq,
  GuideSources,
} from "../guide-chrome"
import { ogMeta } from "@/lib/og"

const SLUG = "absolute-vs-reserve-auction"
const HEADLINE = "Absolute vs. Reserve Auction: Which Should You Choose?"
const DESCRIPTION =
  "What an absolute auction and a reserve auction mean under Tennessee auction rules, what the seller can and cannot do in each, and how to choose for a house, land or equipment."

const META_TITLE = "Absolute vs. Reserve Auction in Tennessee | FALCO"
const META_DESCRIPTION =
  "Absolute or reserve auction under Tennessee rules: what the seller can and cannot do in each, and how to choose for a house, land or equipment."

export const metadata = {
  title: META_TITLE,
  description: META_DESCRIPTION,
  alternates: { canonical: `/guides/${SLUG}` },
  ...ogMeta({
    key: `guide-${SLUG}`,
    title: META_TITLE,
    description: META_DESCRIPTION,
    path: `/guides/${SLUG}`,
  }),
}

const SOURCES = [
  { n: 1, label: "Tenn. Comp. R. & Regs. 0160-01-.19 (absolute and reserve auctions)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.19" },
  { n: 2, label: "Tenn. Comp. R. & Regs. 0160-01-.20 (auction advertising)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.20" },
  { n: 3, label: "Tenn. Code Ann. § 47-2-328 (sale by auction of goods)", href: "https://codes.findlaw.com/tn/title-47-commercial-instruments-and-transactions/tn-code-sect-47-2-328/" },
  { n: 4, label: "Tenn. Code Ann. § 62-19-112 (grounds for discipline, including false bidders)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-112/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "In an absolute auction the property sells to the highest bidder, and once bidding opens the seller cannot pull it or bid on it. In a reserve auction the seller can set a minimum, accept or reject bids, and withdraw the property before the sale is complete. Absolute draws the most bidders; reserve protects a floor."

const FAQ = [
  {
    q: "What is an absolute auction in Tennessee?",
    a: "Under the Tennessee Auctioneer Commission's rules, an absolute auction is one where the property is sold to the highest bidder. Once the auctioneer calls for bids, the seller cannot withdraw the property unless no bid is made within a reasonable time, and the seller may not bid personally or through an agent.",
  },
  {
    q: "What is a reserve auction?",
    a: "A reserve auction is one where the seller reserves the right to set a minimum bid, to accept or reject any bid, and to withdraw the property at any time before the auctioneer completes the sale.",
  },
  {
    q: "Can an absolute auction have a minimum bid?",
    a: "Tennessee's rule ties the right to set a minimum bid to reserve auctions. If you want a minimum, you are describing a reserve auction, and it should be marketed that way.",
  },
  {
    q: "Can the seller bid at their own auction?",
    a: "Not at an absolute auction: the rule bars the seller from bidding personally or through an agent. For goods, Tennessee's commercial code lets a buyer void the sale or take the item at the last good-faith bid if the seller bid without notice that seller bidding was allowed. Auctioneers who knowingly use false bidders can be disciplined.",
  },
  {
    q: "Which kind of auction does FALCO recommend?",
    a: "It depends on the property and what you owe on it. We look at the likely bidder pool, your payoff and your timeline, and the licensed auction firm recommends terms in the written contract before anything is advertised. No cost to you; the buyer pays a 10% premium on top of the winning bid.",
  },
]

export default function AbsoluteVsReserveGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Absolute vs. Reserve"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "See what yours would likely bring", href: "/start" }}
        eyebrow="Auction guide"
        title="Absolute vs. reserve auction: which should you choose?"
        standfirst={
          <>
            It is the first real decision in any auction, and it changes who
            shows up. Here is what each one means under Tennessee&apos;s
            auction rules, what the seller gives up and keeps, and how to
            choose for your property.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="The two kinds, in plain terms">
          <GuideNote label="Absolute auction">
            The property sells to the highest bidder. Once the auctioneer
            calls for bids, the seller cannot withdraw it unless no bid is made
            within a reasonable time. The seller may not bid, personally or
            through an agent, and must deliver marketable title.
            <Cite href={src(1)} n={1} />
          </GuideNote>
          <GuideNote label="Reserve auction">
            The seller keeps the right to set a minimum bid, to accept or
            reject any bid, and to withdraw the property at any time before
            the auctioneer completes the sale.
            <Cite href={src(1)} n={1} />
          </GuideNote>
          <GuideKey>
            Absolute trades control for attention. Reserve trades attention
            for control. Neither is better in general; one is better for your
            property.
          </GuideKey>
        </GuideSection>

        <GuideSection id="why-absolute" title="Why absolute auctions draw more bidders">
          <p>
            Serious buyers do real work before an auction: inspections, title
            review, financing, a trip to see the property. An absolute auction
            tells them that work cannot be wasted, because the property will
            sell to someone that day. That certainty is what brings out the
            buyers who might otherwise wait for a listing to get cheaper.
          </p>
          <p>
            The cost is that the seller gives up the floor. If turnout is
            thin, the property still sells.
          </p>
        </GuideSection>

        <GuideSection id="why-reserve" title="When a reserve makes sense">
          <ul>
            <li>
              <strong>You owe a lot against it.</strong> If a loan payoff or
              liens set a number you cannot go below, a reserve protects you
              from a sale that does not cover them.
            </li>
            <li>
              <strong>The buyer pool is thin or hard to predict.</strong>{" "}
              Unusual land, specialty equipment or a property in a slow market.
            </li>
            <li>
              <strong>Several owners have to agree.</strong> A reserve can be
              the compromise that gets every heir or partner to sign.
            </li>
          </ul>
          <p>
            Bidders know a reserve means the property might not sell, so
            some of them bid more cautiously or skip it. A reserve set close
            to what the market will bear is usually better than a high one.
          </p>
        </GuideSection>

        <GuideSection id="advertising" title="What has to be advertised and announced">
          <p>
            If an auction mixes items that sell absolute with items that have a
            reserve, Tennessee requires the advertising to say so clearly and
            conspicuously, in the same type size and style as the reserve
            wording.
            <Cite href={src(2)} n={2} /> All auction advertising must also
            name the responsible principal auctioneer and their license number,
            and misleading advertising is prohibited.
            <Cite href={src(2)} n={2} />
          </p>
          <GuideNote label="No hidden bidding">
            Auctioneers who knowingly use false bidders can lose their license.
            <Cite href={src(4)} n={4} /> For goods, if the seller bids, or the
            auctioneer knowingly takes a bid for the seller, without notice
            that seller bidding is allowed, the buyer can void the sale or
            take the item at the last good-faith bid.
            <Cite href={src(3)} n={3} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="choose" title="How to choose">
          <ol>
            <li>
              <strong>Start from your payoff.</strong> Add up the loan,
              liens and taxes. That is the number any sale has to clear.
            </li>
            <li>
              <strong>Compare it to what buyers have paid.</strong> If similar
              properties clearly sell well above your payoff, absolute is
              usually the stronger choice.
            </li>
            <li>
              <strong>If it is close, use a realistic reserve</strong> and
              market the property hard.
            </li>
            <li>
              <strong>Put it in the contract.</strong> The auction terms are
              set in the written contract with the licensed firm before
              anything is advertised.
            </li>
          </ol>
          <p>
            For how the rest of the process runs, see{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house in Tennessee
            </Link>
            .
          </p>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction your house" },
            { href: "/guides/buyers-premium-explained", label: "The buyer's premium, explained" },
            { href: "/guides/why-auction", label: "Why sell at auction?" },
            { href: "/start", label: "Tell us what you are selling" },
          ]}
        />
      </GuideShell>
    </>
  )
}
