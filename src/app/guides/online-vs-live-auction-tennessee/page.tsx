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

const SLUG = "online-vs-live-auction-tennessee"
const HEADLINE = "Online vs. Live Auctions in Tennessee"
const DESCRIPTION =
  "How online, live and hybrid auctions work for Tennessee real estate, equipment and personal property, which Tennessee licensing rules apply to each, what soft close means, and how to choose."

const META_TITLE = "Online vs. Live Auctions in Tennessee: Rules and How to Choose | FALCO"
const META_DESCRIPTION =
  "Online, live and hybrid auctions for Tennessee real estate and equipment: which licensing rules apply to each, what soft close means, and how to choose."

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
  { n: 1, label: "Tenn. Code Ann. § 62-19-101 (definitions: auction, goods, timed listing)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-101/" },
  { n: 2, label: "Tenn. Code Ann. § 62-19-103 (exemptions from auctioneer licensing)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-103/" },
  { n: 3, label: "Tenn. Comp. R. & Regs. 0160-01-.28 (timed listings that extend are not exempt)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.28" },
  { n: 4, label: "Tenn. Comp. R. & Regs. 0160-01-.18 (electronic auctions originating in Tennessee)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.18" },
  { n: 5, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
  { n: 6, label: "Tenn. Comp. R. & Regs. 0160-01-.21 (buyer's premium disclosure in all advertising)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.21" },
  { n: 7, label: "University of Nebraska-Lincoln, Nebraska farm real estate marketing practices, 2026", href: "https://cap.unl.edu/news/evaluating-changes-nebraska-farm-real-estate-marketing-practices-2026/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Tennessee treats an online auction as an auction: the law defines one as a sale by oral, written or electronic exchange. A real estate auction needs a licensed auctioneer and broker whether it is held in a room or online, and online listings whose closing time extends with late bids are not exempt from licensing. Live sales create urgency in the room; online sales reach buyers who will never drive to it. Many firms run both at once."

const FAQ = [
  {
    q: "Are online auctions legal in Tennessee?",
    a: "Yes. Tennessee's auctioneer law defines an auction as a sale conducted by oral, written or electronic exchange, so online auctions are covered by the same licensing law, and any electronic auction originating in Tennessee must follow it.",
  },
  {
    q: "Does an online real estate auction need a licensed auctioneer?",
    a: "The requirement that anyone conducting an auction of real property hold both an auctioneer license and a real estate broker or affiliate broker license does not depend on the format. An online real estate auction with competitive bidding needs both.",
  },
  {
    q: "What is a soft close?",
    a: "A soft close extends an online auction's ending time when bids come in near the end, so a last-second bid does not win by default. Tennessee treats listings that extend this way, or that let bidders raise a bid after the original deadline, as auctions rather than exempt timed listings.",
  },
  {
    q: "Which is better, online or live?",
    a: "It depends on the asset and its buyers. Live auctions suit local buyers and properties people want to walk through on the day. Online auctions suit equipment, vehicles, collectibles and property with buyers spread across the country. Hybrid sales take bids in the room and online at the same time.",
  },
  {
    q: "What does it cost to sell through FALCO, online or live?",
    a: "No cost to you either way. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function OnlineVsLiveGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Online vs. Live Auctions"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "Ask which format fits your property", href: "/start" }}
        eyebrow="Auction guide"
        title="Online vs. live auctions in Tennessee"
        standfirst={
          <>
            The auctioneer calling bids in a farmhouse yard and the countdown
            clock on a website are both auctions under Tennessee law. Here is
            what changes between them, what does not, and how to pick the
            format that brings your buyers.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Online is still an auction under Tennessee law">
          <p>
            Tennessee&apos;s auctioneer law defines an auction as a sale
            conducted by oral, written or electronic exchange, and the property
            it covers includes real and personal property.
            <Cite href={src(1)} n={1} /> Any electronic auction that originates
            in Tennessee has to follow the auctioneer licensing law.
            <Cite href={src(4)} n={4} />
          </p>
          <GuideKey>
            For real estate the format makes no difference to licensing.
            Whoever conducts an auction of real property, in a room or online,
            has to be licensed both as an auctioneer and as a real estate
            broker or affiliate broker.
            <Cite href={src(5)} n={5} />
          </GuideKey>
        </GuideSection>

        <GuideSection id="exemptions" title="Timed listings, soft close and the exemptions">
          <p>
            Tennessee exempts some online selling from auctioneer licensing,
            including fixed-price or timed listings on a website that are not a
            simulcast of a live auction, and people with under $25,000 a year
            in online auction revenue.
            <Cite href={src(2)} n={2} /> A timed listing, in the statute, is
            one with a fixed end that does not extend based on bidding.
            <Cite href={src(1)} n={1} />
          </p>
          <GuideNote label="Soft close is an auction">
            Many online auctions use a soft close: the ending time extends when
            bids come in near the end, so a last-second bid does not win by
            default. Tennessee&apos;s rule is that listings which extend, or let
            a bidder raise a bid after the original deadline, are not exempt
            timed listings.
            <Cite href={src(3)} n={3} /> They are auctions, and the licensing
            law applies.
          </GuideNote>
          <p>
            Whatever the format, the buyer&apos;s premium has to be disclosed
            in all advertising.
            <Cite href={src(6)} n={6} />
          </p>
        </GuideSection>

        <GuideSection id="live" title="When a live auction fits">
          <ul>
            <li>The buyers are local and want to see the property on the day.</li>
            <li>
              A house or farm where walking the property is part of deciding.
            </li>
            <li>
              Estate and farm sales with many items, where the energy of a crowd
              keeps bidding moving.
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="online" title="When online fits">
          <ul>
            <li>
              Equipment, vehicles, aircraft, collectibles and firearms, where
              the serious buyers are spread across the country.
            </li>
            <li>
              Property buyers can research remotely: photos, inspection
              reports, title and surveys posted ahead of time.
            </li>
            <li>Sellers who want bidders who would never travel to the sale.</li>
          </ul>
          <p>
            Hybrid sales take bids in the room and online at the same time.
            For farmland, a 2026 University of Nebraska survey found hybrid
            auctions were the most common method in that state, at 31% of
            sales, ahead of live auctions at 17% and online-only at 14%.
            <Cite href={src(7)} n={7} />
          </p>
        </GuideSection>

        <GuideSection id="choose" title="How to choose">
          <p>
            Start from the buyers, not the format: where are the people most
            likely to pay the most for this asset, and how do they prefer to
            bid? FALCO matches each asset to the licensed Tennessee firm whose
            buyers fit it, and that firm recommends the format in the written
            auction contract. For the full process, see{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house in Tennessee
            </Link>{" "}
            and{" "}
            <Link href="/guides/sell-vehicles-equipment-boats-aircraft-auction">
              selling vehicles, equipment, boats and aircraft
            </Link>
            .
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
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction your house" },
            { href: "/guides/land-auction-tennessee", label: "Auctioning land" },
            { href: "/guides/buyers-premium-explained", label: "The buyer's premium" },
            { href: "/start", label: "Tell us what you are selling" },
          ]}
        />
      </GuideShell>
    </>
  )
}
