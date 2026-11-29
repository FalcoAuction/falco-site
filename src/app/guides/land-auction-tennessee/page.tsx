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

const SLUG = "land-auction-tennessee"
const HEADLINE = "Auctioning Land in Tennessee: Farmland, Timber and Hunting Ground"
const DESCRIPTION =
  "How to sell Tennessee land at auction: 2026 land values from USDA, selling whole or in tracts, greenbelt rollback taxes and who pays them, licensing, and what land buyers check before they bid."

const META_TITLE = "Land Auctions in Tennessee: Values, Tracts and Greenbelt | FALCO"
const META_DESCRIPTION =
  "Selling Tennessee land at auction: 2026 USDA land values, whole or in tracts, greenbelt rollback taxes and who pays them, and what land buyers check before they bid."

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
  { n: 1, label: "USDA National Agricultural Statistics Service, Land Values 2026 Summary (July 31, 2026)", href: "https://release.nass.usda.gov/reports/land0726.pdf" },
  { n: 2, label: "Tenn. Code Ann. § 67-5-1008 (greenbelt rollback taxes)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-1008/" },
  { n: 3, label: "Tennessee Comptroller, greenbelt program", href: "https://comptroller.tn.gov/boards/state-board-of-equalization/sboe-services/greenbelt0.html" },
  { n: 4, label: "Tennessee General Assembly, HB1846 (2026), rollback liability bill", href: "https://wapp.capitol.tn.gov/apps/BillInfo/Default?BillNumber=HB1846&ga=114" },
  { n: 5, label: "Iowa State University Extension, buying and selling farmland", href: "https://www.extension.iastate.edu/AGDM/wholefarm/html/c4-07.html" },
  { n: 6, label: "University of Nebraska-Lincoln, Nebraska farm real estate marketing practices, 2026", href: "https://cap.unl.edu/news/evaluating-changes-nebraska-farm-real-estate-marketing-practices-2026/" },
  { n: 7, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Tennessee farm real estate averaged $6,500 an acre in 2026, up 5.7% from 2025, according to USDA. Land is often a good fit for auction because each tract has a small, specific buyer pool that a set date pulls together. Before you sell, check the greenbelt status: if the land is in greenbelt, the seller owes the rollback taxes unless the contract says otherwise."

const FAQ = [
  {
    q: "What is land worth in Tennessee in 2026?",
    a: "USDA's Land Values 2026 Summary put Tennessee farm real estate at an average of $6,500 an acre, up 5.7% from $6,150 in 2025. Cropland averaged $6,400 an acre and pasture $5,910. Individual tracts vary widely with location, access, road frontage and use.",
  },
  {
    q: "Who pays greenbelt rollback taxes when land is sold in Tennessee?",
    a: "Under Tennessee law, the seller is liable for the rollback taxes unless a written contract says otherwise. If the buyer states in writing at the sale that the land will stay in greenbelt use but does not apply within 90 days, the rollback becomes the buyer's responsibility. Rollback covers three years for farm and forest land and five years for open space.",
  },
  {
    q: "Should I sell my land as one piece or in tracts?",
    a: "It depends on the buyers. Smaller tracts can draw bidders who could never buy the whole farm, while a single buyer may pay more for the whole. Iowa State University Extension puts it simply: which method brings the highest price depends on the bidders. A licensed land auction firm can offer the tracts separately and as a whole and let the bids decide.",
  },
  {
    q: "Who can auction land in Tennessee?",
    a: "Land is real property, and Tennessee requires anyone conducting an auction of real property to be licensed both as an auctioneer and as a real estate broker or affiliate broker.",
  },
  {
    q: "What does it cost to auction land through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function LandAuctionGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Auctioning Land"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what your land would likely bring", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Auctioning land in Tennessee: farmland, timber and hunting ground"
        standfirst={
          <>
            Land does not sell like a house. The buyers are fewer, more
            specific and often local, and the right one may not be looking the
            month you list. Here is what Tennessee land is worth right now, how
            land auctions work, and the tax question that catches sellers off
            guard.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="What Tennessee land is worth in 2026">
          <p>USDA&apos;s Land Values 2026 Summary, released July 31, 2026:</p>
          <ul>
            <li>
              <strong>Farm real estate:</strong> $6,500 an acre in Tennessee, up
              5.7% from $6,150 in 2025. The national average was $4,500.
            </li>
            <li>
              <strong>Cropland:</strong> $6,400 an acre, up 5.8%.
            </li>
            <li>
              <strong>Pasture:</strong> $5,910 an acre, up 5.5%.
            </li>
          </ul>
          <Cite href={src(1)} n={1} />
          <GuideNote label="Averages are a starting point">
            Statewide averages blend very different land. Road frontage,
            access, utilities, timber, water, development potential and
            distance to a growing town can put a tract far above or below them.
          </GuideNote>
        </GuideSection>

        <GuideSection id="why-auction" title="Why land is a natural fit for auction">
          <p>
            A given tract might interest a neighboring farmer, a hunter from
            Nashville, a timber buyer and a builder, and almost never at the
            same moment. A listing waits for them to show up one at a time. An
            auction sets a date and brings them to the same table, where they
            compete.
          </p>
          <p>
            Auctions are a common way to sell farmland. A 2026 University of
            Nebraska survey of how Nebraska farmland sold found 31% sold by
            hybrid auction, 17% by live public auction and 14% by online
            auction.
            <Cite href={src(6)} n={6} /> Tennessee is a different market, but
            the logic is the same.
          </p>
        </GuideSection>

        <GuideSection id="tracts" title="One piece or in tracts">
          <p>
            Dividing a property into tracts can bring in bidders who could
            never buy the whole, while one buyer may pay more for all of it.
            Iowa State University Extension&apos;s summary is honest: which
            method produces the highest price depends on the bidders.
            <Cite href={src(5)} n={5} />
          </p>
          <GuideKey>
            A land auction firm can offer tracts separately and in combination,
            so the bidding, not a guess, decides whether the farm sells whole
            or in pieces. Ask about it before you sign the auction contract.
          </GuideKey>
        </GuideSection>

        <GuideSection id="greenbelt" title="Greenbelt: the tax question that surprises sellers">
          <p>
            Much Tennessee farm, forest and open land is taxed at a lower
            greenbelt value. When greenbelt land is sold and the use changes,
            or the new owner does not keep it in the program, rollback taxes
            come due: the difference between greenbelt taxes and regular taxes
            for the past three years for farm and forest land, or five years
            for open space.
            <Cite href={src(2)} n={2} />
          </p>
          <ul>
            <li>
              <strong>The seller owes it</strong> unless a written contract
              says otherwise.
              <Cite href={src(2)} n={2} />
            </li>
            <li>
              <strong>The buyer can take it on.</strong> If the buyer says in
              writing at the sale that the land will stay in greenbelt use but
              does not apply within 90 days, the rollback becomes the
              buyer&apos;s.
              <Cite href={src(2)} n={2} />
            </li>
            <li>
              <strong>New owners must reapply.</strong>
              <Cite href={src(3)} n={3} />
            </li>
            <li>
              <strong>It is a lien on the land.</strong> The rollback is a
              first lien, so it gets settled at closing either way.
              <Cite href={src(2)} n={2} />
            </li>
          </ul>
          <p>
            A 2026 bill to end seller liability for rollback taxes did not pass,
            so the current rule stands.
            <Cite href={src(4)} n={4} /> Settle who pays it in the auction
            terms before the sale.
          </p>
        </GuideSection>

        <GuideSection id="prepare" title="What land buyers check before they bid">
          <ul>
            <li>A current survey and the legal description</li>
            <li>Road frontage and legal access, including any easements</li>
            <li>Utilities, soil and percolation for building sites</li>
            <li>Timber, water, and any leases (hunting, farming, cell tower)</li>
            <li>Zoning and any flood zone</li>
            <li>Greenbelt status and the likely rollback</li>
          </ul>
          <p>
            The more of this you can hand buyers up front, the more of them
            bid with confidence. If the land has several owners or is still in
            a relative&apos;s name, start with{" "}
            <Link href="/guides/land-commercial-property-wont-sell">
              heirs&apos; property and multiple owners
            </Link>
            .
          </p>
        </GuideSection>

        <GuideSection id="who" title="Who runs a land auction">
          <p>
            Land is real property, so in Tennessee the auction has to be run by
            someone licensed both as an auctioneer and as a real estate broker
            or affiliate broker.
            <Cite href={src(7)} n={7} /> FALCO routes the land to the licensed
            firm whose buyers fit it: farmland, timber, recreational or
            development ground.
          </p>
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/land-commercial-property-wont-sell", label: "Land or commercial property that won't sell" },
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How a Tennessee real estate auction runs" },
            { href: "/guides/absolute-vs-reserve-auction", label: "Absolute vs. reserve" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the land" },
          ]}
        />
      </GuideShell>
    </>
  )
}
