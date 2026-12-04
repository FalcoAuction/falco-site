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

const SLUG = "buyers-premium-explained"
const HEADLINE = "The Buyer's Premium, Explained With the Math"
const DESCRIPTION =
  "What a buyer's premium is at a real estate or equipment auction, who pays it, how Tennessee requires it to be disclosed, how bidders account for it, and what the seller nets."

const META_TITLE = "What Is a Buyer's Premium? Explained With the Math | FALCO"
const META_DESCRIPTION =
  "What a buyer's premium is, who pays it, how Tennessee requires it to be disclosed, how bidders account for it, and what the seller nets."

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
  { n: 1, label: "Tenn. Comp. R. & Regs. 0160-01-.21 (buyer's premium disclosure)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.21" },
  { n: 2, label: "Tenn. Comp. R. & Regs. 0160-01-.01 (accounting and closing statement to the seller)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.01" },
  { n: 3, label: "Tenn. Comp. R. & Regs. 0160-01-.26 (escrow and trust accounts)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.26" },
  { n: 4, label: "Tenn. Code Ann. § 62-19-112 (written contract; proceeds paid within a reasonable time)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-112/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "A buyer's premium is a percentage added on top of the winning bid and paid by the buyer, not the seller. At the auctions FALCO routes, it is 10%: a $300,000 winning bid means the buyer pays $330,000. Tennessee requires the premium to be disclosed in every ad and announced before the auction starts, so bidders factor it into what they bid."

const FAQ = [
  {
    q: "Who pays the buyer's premium?",
    a: "The buyer. It is added on top of the winning bid. At the auctions FALCO routes, the premium is 10% and the seller pays no commission.",
  },
  {
    q: "Does Tennessee require the buyer's premium to be disclosed?",
    a: "Yes. The Tennessee Auctioneer Commission's rules require the principal auctioneer to disclose the existence and amount of any buyer's premium in all advertising and to announce it orally immediately before the auction starts.",
  },
  {
    q: "Does the buyer's premium lower what bidders will bid?",
    a: "Bidders know about it, so they factor it in. A buyer whose all-in limit is $330,000 can bid up to $300,000 when the premium is 10%. That is why the premium is disclosed up front, and why competition among bidders matters more than the premium itself.",
  },
  {
    q: "What does the seller receive?",
    a: "The seller receives the winning bid, less the loan payoff, liens and the seller's normal closing costs. The auctioneer must account for all proceeds and give the seller a signed closing statement, and must hold the money in an escrow or trust account.",
  },
  {
    q: "How is FALCO paid?",
    a: "From the buyer's premium. No cost to you, the buyer pays a 10% premium on top of the winning bid.",
  },
]

export default function BuyersPremiumGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="The Buyer's Premium"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "See what yours would likely bring", href: "/start" }}
        eyebrow="Auction guide"
        title="The buyer's premium, explained with the math"
        standfirst={
          <>
            The buyer&apos;s premium is the part of an auction that confuses
            sellers the most, and it is also why a seller can sell at auction
            without paying a commission. Here is exactly how it works, with
            real numbers.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="What it is">
          <p>
            A buyer&apos;s premium is a percentage added on top of the winning
            bid. The buyer pays it; the seller does not. It is how the auction
            firm, and FALCO, are paid, instead of charging the seller a
            commission.
          </p>
          <GuideNote label="The math at 10%">
            <ul>
              <li>Winning bid (the hammer price): $300,000</li>
              <li>Buyer&apos;s premium at 10%: $30,000</li>
              <li>The buyer&apos;s total purchase price: $330,000</li>
              <li>What the sale pays toward your payoff and equity: $300,000</li>
            </ul>
          </GuideNote>
        </GuideSection>

        <GuideSection id="disclosure" title="Tennessee makes it public up front">
          <p>
            The Tennessee Auctioneer Commission requires the principal
            auctioneer to disclose the existence and amount of any buyer&apos;s
            premium in all advertising, and to announce it out loud right
            before the auction starts.
            <Cite href={src(1)} n={1} /> No bidder should be surprised by it.
          </p>
        </GuideSection>

        <GuideSection id="bidding" title="How bidders account for it">
          <p>
            Because the premium is disclosed, bidders build it into their
            numbers. A buyer who has decided $330,000 is the most they will
            pay, all in, can bid up to $300,000 when the premium is 10%:
            $330,000 divided by 1.10.
          </p>
          <GuideKey>
            The premium does not make the house worth less. It changes how the
            price is split between the bid and the fee. What drives the bid up
            is the number of serious buyers competing on the same day.
          </GuideKey>
          <p>
            Compare that with a traditional listing, where the seller
            typically pays the commission out of the sale price. Our guide to{" "}
            <Link href="/guides/auction-vs-listing-agent-tennessee">
              auction versus listing with an agent
            </Link>{" "}
            puts the two side by side.
          </p>
        </GuideSection>

        <GuideSection id="seller-net" title="What the seller receives, and how it is handled">
          <p>
            You receive the winning bid, less your loan payoff, any liens and
            your normal seller closing costs. You write no commission check.
          </p>
          <GuideNote label="Your money is protected">
            Tennessee auctioneers must have a written contract with you before
            the sale, hold auction money in an escrow or trust account, account
            for all proceeds with a signed closing statement, and pay out
            within a reasonable time.
            <Cite href={src(4)} n={4} />
            <Cite href={src(3)} n={3} />
            <Cite href={src(2)} n={2} />
          </GuideNote>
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
            { href: "/guides/auction-vs-listing-agent-tennessee", label: "Auction vs. listing with an agent" },
            { href: "/guides/absolute-vs-reserve-auction", label: "Absolute vs. reserve" },
            { href: "/start", label: "Tell us what you are selling" },
          ]}
        />
      </GuideShell>
    </>
  )
}
