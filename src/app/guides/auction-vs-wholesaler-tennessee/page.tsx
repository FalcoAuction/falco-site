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

const SLUG = "auction-vs-wholesaler-tennessee"
const HEADLINE = "Auction vs. Wholesaler: Which Gets You More?"
const DESCRIPTION =
  "How a real estate wholesaler and a marketed auction each sell a Tennessee house: who sets the price, who sits in the middle, what the contract allows, Tennessee's 2025 wholesaling law, and when a wholesale offer is the better deal."

const META_TITLE = "Auction vs. Wholesaler: Which Gets You More? | FALCO"
const META_DESCRIPTION =
  "A wholesaler resells your contract to an investor; an auction makes investors compete. How each works, Tennessee's 2025 law, and when wholesale wins."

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
  { n: 1, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
  { n: 2, label: "Tennessee Department of Commerce and Insurance, consumer alert on memo of sale scams (Nov. 10, 2026)", href: "https://www.tn.gov/commerce/news/2026/11/10/consumer-alert-predatory-memo-of-sale-scams-hurt-homeowners-ability-to-sell-their-homes.html" },
  { n: 3, label: "ATTOM, Q2 2026 home flipping report", href: "https://www.attomdata.com/news/market-trends/flipping/home-flipping-profits-continue-gradual-two-year-decline/" },
  { n: 4, label: "Reher and Valkanov, \"The Mortgage-Cash Premium Puzzle,\" Journal of Finance, 2024 (UC San Diego summary)", href: "https://today.ucsd.edu/story/all-cash-home-buyers-pay-10-less-than-mortgage-buyers" },
  { n: 5, label: "Legal Information Institute, Cornell Law School: assignment", href: "https://www.law.cornell.edu/wex/assignment" },
  { n: 6, label: "16 C.F.R. § 429.0 (FTC Cooling-Off Rule exclusions, including real estate)", href: "https://www.law.cornell.edu/cfr/text/16/429.0" },
  { n: 7, label: "Pennsylvania Act 52 of 2024 (real estate wholesaling)", href: "https://www.palegis.us/statutes/unconsolidated/law-information/view-statute?txtType=PDF&SessYr=2024&ActNum=0052&SessInd=0" },
  { n: 8, label: "Ohio Rev. Code § 5301.95 (wholesaling disclosure)", href: "https://codes.ohio.gov/ohio-revised-code/section-5301.95" },
  { n: 9, label: "Tenn. Comp. R. & Regs. 0160-01-.21 (buyer's premium disclosure)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.21" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "A wholesaler puts your house under contract and sells that contract to an investor for more; the difference is their fee. A marketed auction puts the house in front of those same investors, plus buyers who want to live there, on one date so they compete. When you have equity and a few weeks, the auction usually leaves more with you. When you have little equity or need a closing in days, a wholesale offer can be the right call."

const FAQ = [
  {
    q: "What is the difference between a wholesaler and an auction?",
    a: "A wholesaler signs a contract to buy your house and then sells, or assigns, that contract to another buyer for a higher price, keeping the difference. A marketed auction is run by a licensed firm that advertises the house and lets buyers bid against each other on a set date, with the buyer's premium disclosed up front.",
  },
  {
    q: "Is wholesaling legal in Tennessee?",
    a: "Yes, with disclosures. Since March 2025, Tennessee requires a wholesaler to tell the seller in writing, before the contract is signed, that they intend to market their interest in the contract, and to give notice of an assignment at least three business days ahead if the contract allows assignment.",
  },
  {
    q: "Can I cancel a contract with a wholesaler in Tennessee?",
    a: "Tennessee's 2025 wholesaling law requires disclosures but does not create a right to cancel, and the federal three-day cooling-off rule does not apply to real estate. Your contract controls, so read it before you sign. Some states go further: Pennsylvania gives sellers a 30-day right to cancel a wholesale contract, and Ohio lets a seller cancel before closing if the required disclosure was not given.",
  },
  {
    q: "When is a wholesale offer the better choice?",
    a: "When there is little or no equity to protect, when the house needs more work than most buyers will take on, or when you need to close in days rather than weeks. In those cases speed and certainty can be worth more than the price difference.",
  },
  {
    q: "What does an auction cost me?",
    a: "At the auctions FALCO routes, no cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function AuctionVsWholesalerGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Auction vs. Wholesaler"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "Compare your offer to an auction estimate", href: "/start" }}
        eyebrow="Auction vs. wholesale"
        title="Auction vs. wholesaler: which gets you more?"
        standfirst={
          <>
            If you are behind on payments, settling an estate, or holding a
            house that needs work, the first offer you get is usually from a
            wholesaler. Here is how that offer works, how a marketed auction
            works, and how to tell which one leaves more money with you.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="How each one works">
          <GuideNote label="A wholesale deal">
            A wholesaler signs a contract to buy your house, then sells their
            interest in that contract to another buyer, usually an investor,
            for a higher price. Tennessee&apos;s 2025 law defines wholesaling
            as assigning that interest for more than the wholesaler agreed to
            pay.
            <Cite href={src(1)} n={1} /> Assigning a contract passes its
            rights and duties to the new buyer.
            <Cite href={src(5)} n={5} />
          </GuideNote>
          <GuideNote label="A marketed auction">
            A licensed Tennessee real estate and auction firm advertises the
            house to a set sale date, and buyers bid against each other in the
            open. The buyer&apos;s premium is disclosed in every ad and
            announced before bidding.
            <Cite href={src(9)} n={9} />
          </GuideNote>
          <GuideKey>
            Both paths often end with an investor owning the house. The
            difference is whether one middleman negotiates your price down
            and resells, or several buyers compete for it directly.
          </GuideKey>
        </GuideSection>

        <GuideSection id="money" title="Where the money goes">
          <p>
            Investors who buy distressed houses need room for repairs, holding
            costs and profit. ATTOM&apos;s second-quarter 2026 report put the
            typical gross profit on a house flip at $60,526, a 21.5% margin on
            the purchase price, before repair and other costs.
            <Cite href={src(3)} n={3} /> Research on U.S. home sales also finds
            all-cash buyers pay about 10% less on average than buyers using
            mortgages.
            <Cite href={src(4)} n={4} />
          </p>
          <p>
            In a wholesale deal, the wholesaler&apos;s fee comes out of that same
            room, between your price and the investor&apos;s. At an auction,
            the investors bid against each other and against buyers using
            financing, which pushes that room back toward you. For the math
            on one house, see{" "}
            <Link href="/guides/cash-offer-vs-auction">cash offer vs. auction</Link>{" "}
            and{" "}
            <Link href="/guides/wholesaler-economics">how wholesalers price a house</Link>.
          </p>
        </GuideSection>

        <GuideSection id="contract" title="What the contract lets each side do">
          <ul>
            <li>
              <strong>Disclosure.</strong> Tennessee requires a wholesaler to
              tell you in writing, before you sign, that they intend to market
              their interest in your contract, and to give notice of an
              assignment at least three business days ahead, in bold, large
              print.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>No built-in right to cancel.</strong> Tennessee&apos;s law
              does not add one, and the federal three-day cooling-off rule does
              not cover real estate.
              <Cite href={src(1)} n={1} />
              <Cite href={src(6)} n={6} /> Other states go further:
              Pennsylvania gives sellers 30 days to cancel a wholesale
              contract, and Ohio requires a bold notice that the price may be
              below market value.
              <Cite href={src(7)} n={7} />
              <Cite href={src(8)} n={8} />
            </li>
            <li>
              <strong>An auction contract</strong> is with a licensed firm, in
              writing, before the sale, and sets the terms, the date and the
              buyer&apos;s premium. See{" "}
              <Link href="/guides/auction-vs-wholesale-transparency">
                transparency, side by side
              </Link>
              .
            </li>
          </ul>
          <GuideNote label="Tennessee's official advice">
            A November 2026 consumer alert from the Tennessee Department of
            Commerce and Insurance, issued with the Real Estate Commission and
            the Attorney General&apos;s office, tells homeowners to ask clearly
            whether a buyer intends to wholesale the property and to get
            everything in writing.
            <Cite href={src(2)} n={2} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="compare" title="Side by side">
          <ul>
            <li>
              <strong>Who sets the price:</strong> the wholesaler&apos;s offer
              vs. bidders competing in the open.
            </li>
            <li>
              <strong>Who is in the middle:</strong> a wholesaler who resells
              your contract vs. a licensed auction firm paid by the buyer&apos;s
              premium.
            </li>
            <li>
              <strong>Speed:</strong> a wholesale deal can close as fast as the
              end buyer is found; an auction runs to a set date in weeks.
            </li>
            <li>
              <strong>Certainty:</strong> a wholesale deal depends on the
              wholesaler finding a buyer; an auction tells you the result on
              sale day.
            </li>
            <li>
              <strong>Cost to you:</strong> the wholesaler&apos;s fee is built
              into the gap; at the auctions FALCO routes, you pay no
              commission and the buyer pays the premium.
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="when-wholesale" title="When the wholesale offer is the better deal">
          <ul>
            <li>You have little or no equity, so there is little to protect.</li>
            <li>
              The house needs more work than most buyers, including most
              auction bidders, will take on.
            </li>
            <li>You need to close in days, not weeks.</li>
          </ul>
          <GuideKey>
            The only wrong move is signing without seeing the other number.
            Get an auction estimate alongside any wholesale offer. No cost to
            you either way; at auction the buyer pays a 10% premium on top of
            the winning bid, and FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/auction-vs-wholesale-transparency", label: "Transparency, side by side" },
            { href: "/guides/wholesaler-economics", label: "How wholesalers price a house" },
            { href: "/guides/cash-offer-vs-auction", label: "Cash offer vs. auction: the math" },
            { href: "/start", label: "Compare your offer" },
          ]}
        />
      </GuideShell>
    </>
  )
}
