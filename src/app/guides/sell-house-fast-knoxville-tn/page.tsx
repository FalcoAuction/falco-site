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

const SLUG = "sell-house-fast-knoxville-tn"
const HEADLINE = "Sell My House Fast in Knoxville, Powell or Farragut: The Honest Options"
const DESCRIPTION =
  "How fast a house really sells in Knoxville, Powell and Farragut, what a cash offer costs you, what Tennessee law requires of wholesalers, and when a marketed auction makes sense."

const META_TITLE = "Sell My House Fast in Knoxville, Powell or Farragut | FALCO"
const META_DESCRIPTION =
  "How long a sale takes in Knoxville, Powell and Farragut right now, what a fast cash offer costs you, and when an auction is the better deadline. No cost to you."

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
  { n: 1, label: "Redfin, Knoxville housing market (three months ending November 2026)", href: "https://www.redfin.com/city/10200/TN/Knoxville/housing-market" },
  { n: 2, label: "Redfin, Powell housing market (three months ending November 2026)", href: "https://www.redfin.com/city/37970/TN/Powell/housing-market" },
  { n: 3, label: "Redfin, Farragut housing market (three months ending November 2026)", href: "https://www.redfin.com/city/6623/TN/Farragut/housing-market" },
  { n: 4, label: "Reher and Valkanov, \"The Mortgage-Cash Premium Puzzle,\" Journal of Finance, 2024 (UC San Diego summary)", href: "https://today.ucsd.edu/story/all-cash-home-buyers-pay-10-less-than-mortgage-buyers" },
  { n: 5, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
  { n: 6, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
  { n: 7, label: "U.S. Census Bureau, 2020 Tennessee place list (Farragut town; Powell census-designated place)", href: "https://www2.census.gov/geo/docs/reference/codes2020/place/st47_tn_place2020.txt" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "A cash buyer is the fastest way to sell a house in the Knoxville area, and usually the lowest price. A listing takes longer: homes that sold in the three months ending November 2026 spent a median of 46 days on the market in Knoxville, 59 in Powell and 60 in Farragut, before the weeks to closing. An auction gives you a fixed sale date with buyers competing."

const FAQ = [
  {
    q: "How fast can I sell my house in Knoxville?",
    a: "A cash buyer can close as soon as their money and the title work allow. A listed home takes longer: Redfin reports a median of 46 days on the market in Knoxville for the three months ending November 2026, before the weeks to closing. An auction runs to a fixed sale date set in advance.",
  },
  {
    q: "Who buys houses for cash in Powell and Farragut?",
    a: "Mostly investors and wholesalers. A wholesaler puts your house under contract and sells that contract to an investor for more. Since 2025, Tennessee requires a wholesaler to tell you in writing, before you sign, that they intend to market the contract to someone else.",
  },
  {
    q: "How much less does a fast cash offer pay?",
    a: "Research on U.S. home sales found all-cash buyers pay about 10% less on average than buyers using mortgages. Investor offers on houses that need work are usually built from about 70% of the fixed-up value, minus repairs.",
  },
  {
    q: "Is an auction a fast way to sell in the Knoxville area?",
    a: "It is the fastest way to a firm date with competing buyers. It is usually slower than a single cash buyer, and the price is set by bidders competing instead of by one offer.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium. FALCO does not buy property. Licensed Tennessee real estate and auction firms run every sale.",
  },
]

export default function SellFastKnoxvilleGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-12-25"
        dateModified="2026-12-25"
        breadcrumbName="Selling Fast in Knoxville"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "Get your numbers in one business day", href: "/start" }}
        eyebrow="Auction guide"
        title="Need to sell a house fast in Knoxville, Powell or Farragut?"
        standfirst={
          <>
            Plenty of people will buy a Knox County house fast. The question
            is what the speed costs. Here is how long a normal sale takes
            here right now, what a cash offer really is, and the option
            between the two.
          </>
        }
        updated="December 2026"
      >
        <GuideSection title="How long a normal sale takes here">
          <p>
            For homes that sold in the three months ending November 2026,
            Redfin reports these medians:
          </p>
          <ul>
            <li>
              <strong>Knoxville:</strong> 46 days on the market, median sale
              price $329,661.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>Powell:</strong> 59 days on the market, median sale
              price $349,646.
              <Cite href={src(2)} n={2} />
            </li>
            <li>
              <strong>Farragut:</strong> 60 days on the market, median sale
              price $799,420.
              <Cite href={src(3)} n={3} />
            </li>
          </ul>
          <p>
            Those are days to a contract, with the weeks to closing still to
            come. All three are quicker than a year earlier, when the same
            pages showed 62 days in Knoxville, 61 in Powell and 89 in
            Farragut. Powell and Farragut are small markets, with 43 and 83
            sales in November, so their numbers swing more from month to
            month.
          </p>
          <GuideKey>
            Add the weeks to closing, and a priced-right listing in the
            Knoxville area is a path of a few months. If you have that long,
            it usually nets the most. If you do not, read on.
          </GuideKey>
        </GuideSection>

        <GuideSection id="options" title="The fast options, fastest first">
          <GuideNote label="A cash buyer or investor">
            Fastest: closing can happen as soon as their money and the title
            work allow. The cost is price. Research on U.S. home sales found
            all-cash buyers pay about 10% less on average than buyers using
            mortgages.
            <Cite href={src(4)} n={4} /> On a house that needs work the gap
            is wider: investor offers are usually built from about 70% of the
            fixed-up value, minus repairs. See{" "}
            <Link href="/guides/wholesaler-economics">
              how a wholesaler prices your house
            </Link>
            .
          </GuideNote>
          <GuideNote label="A wholesaler">
            Many &quot;we buy houses&quot; signs around Knoxville belong to
            wholesalers, who put your house under contract and sell that
            contract to an investor for more. Since 2025, Tennessee requires
            them to tell you in writing, before you sign, that they intend to
            market the contract to someone else.
            <Cite href={src(5)} n={5} />
          </GuideNote>
          <GuideNote label="An auction">
            A fixed sale date, buyers competing in the open, and a closing
            date in the terms. Slower than one cash buyer, faster and more
            certain than a listing that sits. In Tennessee a real estate
            auction has to be run by someone licensed both as an auctioneer
            and as a real estate broker or affiliate broker.
            <Cite href={src(6)} n={6} /> See{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house in Tennessee
            </Link>
            .
          </GuideNote>
          <GuideKey>
            Ask every fast-cash buyer one question: are you buying this
            house, or selling your contract to someone else?
          </GuideKey>
        </GuideSection>

        <GuideSection id="deadline" title="If the deadline is a foreclosure">
          <p>
            Powell is an unincorporated community in Knox County, and
            Farragut is a town in Knox County with a part in Loudon County.
            <Cite href={src(7)} n={7} /> For a Knox County property, the
            trustee sale details are on our{" "}
            <Link href="/foreclosure/knox-county">
              Knox County foreclosure page
            </Link>
            : where the sale is held and where the notices run. Until the
            trustee sale happens, you can still sell. See{" "}
            <Link href="/guides/sell-house-in-foreclosure-tennessee">
              how to sell a house in foreclosure in Tennessee
            </Link>
            .
          </p>
        </GuideSection>

        <GuideSection id="choose" title="How to choose">
          <ul>
            <li>
              <strong>Little or no equity, or major repairs:</strong> a cash
              offer may genuinely be your best move.
            </li>
            <li>
              <strong>Real equity and a few months:</strong> a listing priced
              right usually nets the most.
            </li>
            <li>
              <strong>Real equity and a hard deadline, or a listing that has
              sat:</strong> an auction trades a short wait for a firm date
              and competition. See{" "}
              <Link href="/guides/cash-offer-vs-auction">
                cash offer vs. auction
              </Link>{" "}
              for the math.
            </li>
          </ul>
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the
            winning bid, and FALCO is paid from that premium. We will show
            you the likely result of each path before you choose.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/sell-house-fast-tennessee", label: "Selling a house fast anywhere in Tennessee" },
            { href: "/guides/cash-offer-vs-auction", label: "Cash offer vs. auction" },
            { href: "/foreclosure/knox-county", label: "Knox County foreclosure and trustee sales" },
            { href: "/start", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
