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

const SLUG = "auction-vs-listing-agent-tennessee"
const HEADLINE = "Auction vs. Listing With an Agent: Cost and Time Compared"
const DESCRIPTION =
  "Auction or a traditional listing with a real estate agent in Tennessee: who pays what, how long each takes, what carrying costs and price cuts do to your net, and the break-even math on one house."

const META_TITLE = "Auction vs. Realtor in Tennessee: Cost and Time Compared | FALCO"
const META_DESCRIPTION =
  "Auction or a listing with an agent in Tennessee: who pays what, how long each takes, what carrying costs and price cuts do to your net, and the break-even math."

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
  { n: 1, label: "National Association of Realtors, what the settlement means for buyers and sellers", href: "https://www.nar.realtor/the-facts/what-the-nar-settlement-means-for-home-buyers-and-sellers" },
  { n: 2, label: "Realtor.com October 2026 housing report (via PR Newswire)", href: "https://finviz.com/news/415117/active-inventory-grows-as-sellers-keep-homes-on-the-market-realtorcom-october-housing-report" },
  { n: 3, label: "FRED (Realtor.com data): median days on market, Nashville metro", href: "https://fred.stlouisfed.org/series/MEDDAYONMAR34980" },
  { n: 4, label: "Tenn. Comp. R. & Regs. 0160-01-.21 (buyer's premium disclosure)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.21" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "With a listing, the seller usually pays the commission, which is negotiable, and waits for a buyer while carrying the house. At the auctions FALCO routes, the seller pays no commission and the buyer pays a 10% premium on top of the winning bid, on a set date. Because bidders factor the premium in, an auction comes out ahead when competition lifts the price, or when it saves months of carrying costs and price cuts."

const FAQ = [
  {
    q: "Is an auction cheaper than using a real estate agent?",
    a: "For the seller's out-of-pocket cost, yes at the auctions FALCO routes: the seller pays no commission and the buyer pays a 10% premium. But bidders account for the premium, so the honest comparison is net proceeds, after commission, carrying costs and any price cuts. On that measure, auction wins when it brings more competition or saves time, and a listing wins when the house would sell quickly near asking price.",
  },
  {
    q: "What is the typical real estate commission in Tennessee?",
    a: "There is no set rate. Commissions are not set by law and are negotiable, and since August 2024 offers of compensation to buyer agents can no longer be made on the MLS.",
  },
  {
    q: "How long does it take to sell a house in Nashville?",
    a: "In October 2026, the median active listing in the Nashville metro had been on the market 63 days, and 21.4% of listings had cut their price, according to Realtor.com data. That is time on market before a contract; closing comes after.",
  },
  {
    q: "When is a listing better than an auction?",
    a: "When the house is in good shape, priced right for the market, you have no deadline, and the carrying costs are manageable. In that case a listing often nets more, and we will tell you so.",
  },
]

export default function AuctionVsListingGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Auction vs. Listing"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "Run the numbers on your house", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Auction vs. listing with an agent: cost and time compared"
        standfirst={
          <>
            Most comparisons of auctions and listings are written by someone
            selling one of them. This one shows the math both ways, including
            the case where a listing wins.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Who pays what">
          <GuideNote label="Listing with an agent">
            The seller usually pays the listing commission out of the sale
            price. Commissions are not set by law and are negotiable, and since
            August 2024 offers of compensation to a buyer&apos;s agent can no
            longer be made on the MLS, though sellers can still offer them.
            <Cite href={src(1)} n={1} />
          </GuideNote>
          <GuideNote label="Auction, as FALCO routes it">
            The seller pays no commission. The buyer pays a 10% premium on top
            of the winning bid, disclosed in every ad and announced before the
            bidding.
            <Cite href={src(4)} n={4} /> FALCO is paid from that premium.
          </GuideNote>
        </GuideSection>

        <GuideSection id="time" title="How long each takes">
          <p>
            A listing has no end date for finding a buyer. In October 2026, the
            median active listing in the Nashville metro had been on the market
            63 days, and 21.4% of listings had cut their price.
            <Cite href={src(2)} n={2} />
            <Cite href={src(3)} n={3} />
          </p>
          <p>
            An auction has a date. The house is marketed for a set period, sold
            on auction day, and closes on the timeline in the auction terms.
            Every month you do not own it is a month you are not paying for it.
          </p>
        </GuideSection>

        <GuideSection id="math" title="The break-even math on one house">
          <p>
            Bidders know about the buyer&apos;s premium and build it into their
            bids, so the fair comparison is what you net. Take a house where
            buyers will pay about $500,000 all in, and, for illustration only,
            a 5% total listing commission. Your agreement sets the real rate.
          </p>
          <GuideNote label="If the price and timing were identical">
            <ul>
              <li>
                Listing: $500,000 sale, minus a 5% commission ($25,000) ={" "}
                <strong>$475,000</strong> before closing costs and carrying
                costs.
              </li>
              <li>
                Auction: a buyer paying $500,000 all in bids about $454,500
                ($500,000 divided by 1.10) ={" "}
                <strong>$454,500</strong> before closing costs, with no
                commission.
              </li>
            </ul>
            On those assumptions the listing nets about $20,500 more. That is
            the honest starting point.
          </GuideNote>
          <GuideNote label="What closes that gap">
            <ul>
              <li>
                <strong>Competition.</strong> If bidding pushes the all-in price
                about 4.5% higher, to roughly $522,500, the auction nets the
                same $475,000.
              </li>
              <li>
                <strong>Price cuts avoided.</strong> A listing that ends up
                selling a little over 4% below its first price lands in the
                same place.
              </li>
              <li>
                <strong>Carrying costs.</strong> At an assumed $3,000 a month
                for mortgage interest, taxes, insurance and utilities, about
                seven extra months on the market costs the same $20,500.
              </li>
            </ul>
          </GuideNote>
          <GuideKey>
            A listing tends to win for a well-priced house in good shape with
            no deadline. An auction tends to win when a house has already sat,
            carrying costs are real, a date matters, or competition is likely.
            We will run your actual numbers both ways.
          </GuideKey>
        </GuideSection>

        <GuideSection id="other" title="What the math does not capture">
          <ul>
            <li>
              <strong>Certainty.</strong> A listing contract can fall through
              late. An auction gives you a date and a result.
            </li>
            <li>
              <strong>Who sets the price.</strong> A listing starts from an
              asking price; an auction lets buyers set it in the open, which
              helps with houses that are hard to price and with families who
              need everyone to trust the number.
            </li>
            <li>
              <strong>Condition.</strong> If the auction terms sell the house
              as-is, you skip repairs and the back-and-forth after inspections.
            </li>
          </ul>
          <p>
            Ready to look at your house? Start with{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house in Tennessee
            </Link>
            , or if it is listed now, see{" "}
            <Link href="/guides/listing-agreement-switch-to-auction-tennessee">
              moving from a listing to an auction
            </Link>
            .
          </p>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources
          sources={SOURCES}
          note="The commission rate and monthly carrying cost in the example are illustrative assumptions, not market statistics. Your numbers depend on your agreement, your loan and your house."
        />

        <GuideRelated
          links={[
            { href: "/guides/buyers-premium-explained", label: "The buyer's premium, explained" },
            { href: "/guides/why-auction", label: "Why sell at auction?" },
            { href: "/guides/house-not-selling-tennessee", label: "House not selling?" },
            { href: "/start?s=hard-to-sell", label: "Run the numbers on your house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
