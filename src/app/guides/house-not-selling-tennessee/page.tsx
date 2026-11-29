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

const SLUG = "house-not-selling-tennessee"
const HEADLINE = "House Not Selling? When to Switch to Auction"
const DESCRIPTION =
  "Why Tennessee listings are sitting longer in 2026, what the latest days-on-market and price-cut data say for Nashville and Tennessee, your options when a house will not sell, and when an auction is the better move."

const META_TITLE = "House Not Selling in Tennessee? Your Options, Including Auction | FALCO"
const META_DESCRIPTION =
  "Tennessee listings are sitting longer. The latest days-on-market and price-cut data, your options when a house won't sell, and when an auction is the better move."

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
  { n: 1, label: "Realtor.com October 2026 housing report (via PR Newswire)", href: "https://finviz.com/news/415117/active-inventory-grows-as-sellers-keep-homes-on-the-market-realtorcom-october-housing-report" },
  { n: 2, label: "FRED (Realtor.com data): median days on market, Nashville metro", href: "https://fred.stlouisfed.org/series/MEDDAYONMAR34980" },
  { n: 3, label: "FRED (Realtor.com data): active listings year over year, Nashville metro", href: "https://fred.stlouisfed.org/series/ACTLISCOUYY34980" },
  { n: 4, label: "FRED (Realtor.com data): median days on market, Tennessee", href: "https://fred.stlouisfed.org/series/MEDDAYONMARTN" },
  { n: 5, label: "FRED (Realtor.com data): active listings year over year, Tennessee", href: "https://fred.stlouisfed.org/series/ACTLISCOUYYTN" },
  { n: 6, label: "National Association of Realtors, existing-home sales, October 2026", href: "https://www.nar.realtor/newsroom/existing-home-sales-decreased-5-5-percent-october-nar-report" },
  { n: 7, label: "Tenn. Code Ann. § 62-13-312 (listing agreements must have a definite termination date)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-13-312/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "You are not imagining it: in October 2026, the median Nashville-area listing had been on the market 63 days, about one in five had cut its price, and active listings were up about 12% from a year earlier. If yours has sat, the usual fixes are price, condition and exposure. When time or carrying costs matter more than waiting for the right buyer, an auction gives you a sale date and buyers who compete."

const FAQ = [
  {
    q: "How long are homes taking to sell in Nashville right now?",
    a: "In October 2026, the median active listing in the Nashville metro had been on the market 63 days, according to Realtor.com data. Statewide in Tennessee the median was 69 days. Homes that actually sold nationally that month had spent a median of 35 days on the market, according to the National Association of Realtors.",
  },
  {
    q: "Why is my house not selling?",
    a: "Most stale listings come down to price, condition or exposure: the asking price is above what buyers will pay for that house, the house needs work buyers do not want to take on, or the right buyers have not seen it. With more homes for sale than a year ago, buyers have more choices and take longer.",
  },
  {
    q: "Can I auction my house while it is listed with an agent?",
    a: "It depends on your listing agreement. Most listings are exclusive, so you either wait until it expires, get a written release from the broker, or bring your agent into the auction. Tennessee requires every listing agreement to have a definite end date.",
  },
  {
    q: "Should I cut the price or switch to auction?",
    a: "A price cut is the right move when the house is simply priced above the market. An auction makes more sense when you need a firm date, when carrying costs are piling up, or when the house is hard to price and a competitive sale is the fairest way to find the number.",
  },
  {
    q: "What does an auction cost me?",
    a: "At the auctions FALCO routes, no cost to you. The buyer pays a 10% premium on top of the winning bid, and you pay no commission.",
  },
]

export default function HouseNotSellingGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="House Not Selling"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what an auction would likely bring", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="House not selling? When to switch to auction"
        standfirst={
          <>
            Every week on the market costs you a mortgage payment, taxes,
            insurance and utilities, and every week makes buyers wonder what is
            wrong with the house. Here is what the data says about the Tennessee
            market right now, your real options, and when an auction is the
            better one.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="It is not just your house">
          <p>
            Homes are taking longer to sell across Tennessee in 2026. Here is
            the latest data, from October 2026:
          </p>
          <ul>
            <li>
              <strong>Nashville metro:</strong> the median listing had been on
              the market 63 days, 21.4% of listings had cut their price, and
              active listings were up 11.9% from a year earlier.
              <Cite href={src(1)} n={1} />
              <Cite href={src(2)} n={2} />
              <Cite href={src(3)} n={3} />
            </li>
            <li>
              <strong>Tennessee:</strong> a median of 69 days on market, with
              active listings up about 10% from a year earlier.
              <Cite href={src(4)} n={4} />
              <Cite href={src(5)} n={5} />
            </li>
            <li>
              <strong>Nationally:</strong> homes that actually sold in October
              had been on the market a median of 35 days.
              <Cite href={src(6)} n={6} />
            </li>
          </ul>
          <GuideNote label="Reading those numbers">
            The 63 and 69 days describe listings still for sale. The 35 days
            describes homes that sold. The gap is the point: the homes that
            sell, sell relatively fast, and the ones that do not can sit for a
            long time.
          </GuideNote>
        </GuideSection>

        <GuideSection id="why" title="Why listings go stale">
          <ul>
            <li>
              <strong>Price.</strong> The asking price is above what buyers will
              pay for this house in this market, often because it was set off
              last year&apos;s sales.
            </li>
            <li>
              <strong>Condition.</strong> The house needs work most buyers do
              not want to finance or manage.
            </li>
            <li>
              <strong>Exposure.</strong> The right buyers have not seen it, which
              is common with land, unusual houses and rural property.
            </li>
            <li>
              <strong>Time.</strong> Once a listing has sat, buyers assume
              something is wrong and wait for the next price cut.
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="options" title="Your options">
          <GuideNote label="Cut the price">
            The right move when the only problem is price and you have time.
            The risk is cutting in small steps and chasing the market down.
          </GuideNote>
          <GuideNote label="Fix, refresh and relist">
            Repairs, new photos or a new agent can help, but they cost time and
            money, and a relisted house is still a familiar address to buyers.
          </GuideNote>
          <GuideNote label="Take a cash offer">
            Fast and certain, at a discount built into the offer. See{" "}
            <Link href="/guides/cash-offer-vs-auction">cash offer vs. auction</Link>.
          </GuideNote>
          <GuideNote label="Auction it">
            A set sale date, buyers who compete in the open, and a price set by
            bidding instead of by the asking price. See{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house in Tennessee
            </Link>
            .
          </GuideNote>
        </GuideSection>

        <GuideSection id="when-auction" title="When an auction is the better move">
          <ul>
            <li>You need the house sold by a date: a move, a debt, an estate.</li>
            <li>Carrying costs are eating into your equity every month.</li>
            <li>
              The house is hard to price, so a competitive sale is the fairest
              way to find the number.
            </li>
            <li>You have already cut the price and it still has not moved.</li>
          </ul>
          <p>
            It is the wrong move when the house would sell quickly with a
            modest price adjustment and you have no deadline. Our{" "}
            <Link href="/guides/auction-vs-listing-agent-tennessee">
              auction vs. listing comparison
            </Link>{" "}
            shows the math for both.
          </p>
        </GuideSection>

        <GuideSection id="listed" title="If the house is still listed">
          <p>
            Tennessee requires every listing agreement to have a definite end
            date.
            <Cite href={src(7)} n={7} /> Until it ends, the agreement usually
            controls how the house can be sold. You can wait for it to expire,
            ask the broker for a written release, or bring your agent into the
            auction. See{" "}
            <Link href="/guides/listing-agreement-switch-to-auction-tennessee">
              moving from a listing to an auction
            </Link>
            .
          </p>
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources
          sources={SOURCES}
          note="Market data is from October 2026, the latest available when this page was updated. Days on market for listings (Realtor.com) and for sold homes (NAR) measure different things."
        />

        <GuideRelated
          links={[
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction your house" },
            { href: "/guides/listing-agreement-switch-to-auction-tennessee", label: "From a listing to an auction" },
            { href: "/guides/auction-vs-listing-agent-tennessee", label: "Auction vs. listing: the math" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
