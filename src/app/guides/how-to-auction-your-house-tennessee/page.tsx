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

const SLUG = "how-to-auction-your-house-tennessee"
const HEADLINE = "How to Auction Your House in Tennessee"
const DESCRIPTION =
  "How to sell your house at auction in Tennessee, step by step: who is allowed to run it, the written contract, absolute or reserve terms, marketing, auction day, closing, what it costs you, and what happens if it does not sell."

const META_TITLE = "How to Auction Your House in Tennessee, Step by Step | FALCO"
const META_DESCRIPTION =
  "How to auction your house or other property in Tennessee: who can run it, the contract, absolute or reserve, auction day, closing, and what it costs."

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
  { n: 1, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
  { n: 2, label: "Tenn. Code Ann. § 62-19-112 (written contract before the sale; escrow; false bidders)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-112/" },
  { n: 3, label: "Tenn. Comp. R. & Regs. 0160-01-.19 (absolute and reserve auctions)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.19" },
  { n: 4, label: "Tenn. Comp. R. & Regs. 0160-01-.20 (auction advertising)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.20" },
  { n: 5, label: "Tenn. Comp. R. & Regs. 0160-01-.21 (buyer's premium disclosure)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.21" },
  { n: 6, label: "Tenn. Comp. R. & Regs. 1260-02-.09 (broker escrow accounts and earnest money)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-1260-02-.09" },
  { n: 7, label: "Tenn. Comp. R. & Regs. 0160-01-.01 (accounting and closing statement to the seller)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.01" },
  { n: 8, label: "Tennessee Auctioneer Commission, Education and Recovery Account", href: "https://www.tn.gov/commerce/regboards/auctioneers/consumer/recovery.html" },
  { n: 9, label: "Tennessee Auctioneer Commission, license lookup and complaints", href: "https://www.tn.gov/commerce/section/auctioneers" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Work out your payoff and a realistic price, then hire a firm licensed in Tennessee as both an auctioneer and a real estate broker, which the law requires for any real estate auction. You sign a written contract setting the terms and the date, the firm markets the house, buyers bid against each other on auction day, and the winner signs a purchase contract and closes. At the auctions FALCO routes, you pay no commission; the buyer pays a 10% premium on top of the winning bid."

const FAQ = [
  {
    q: "How do I auction my property in Tennessee?",
    a: "Work out your payoff and a realistic price, then hire a firm licensed in Tennessee as both an auctioneer and a real estate broker. You sign a written contract that sets the terms and the date, the firm markets the property, and buyers bid against each other on auction day.",
  },
  {
    q: "Who can auction a house in Tennessee?",
    a: "Tennessee makes it unlawful to conduct an auction of real property unless the person is licensed both as an auctioneer or affiliate auctioneer and as a real estate broker or affiliate broker. You can check an auctioneer's license through the Tennessee Auctioneer Commission.",
  },
  {
    q: "Do I need a written contract to auction my house?",
    a: "Yes. A Tennessee auctioneer must have a written contract with the seller before the sale. The contract sets the terms: absolute or reserve, the buyer's premium, the marketing, the auction date, the deposit required of the winning bidder, and the closing timeline.",
  },
  {
    q: "What does it cost to auction my house?",
    a: "At the auctions FALCO routes, nothing to you. The buyer pays a 10% premium on top of the winning bid, and the seller pays no commission. You still pay your loan payoff, any liens and your normal seller closing costs from the proceeds.",
  },
  {
    q: "What happens if my house does not sell at auction?",
    a: "At a reserve auction, you can decline bids below your minimum and keep the house, then decide your next step. At an absolute auction, the house sells to the highest bidder once bidding opens, which is why absolute auctions draw the most buyers.",
  },
  {
    q: "Is my money protected?",
    a: "Tennessee auctioneers must hold auction money in an escrow or trust account, account for all proceeds with a signed closing statement, and pay out within a reasonable time. Earnest money on real estate is held in a principal broker's escrow account. If a licensee causes you a loss, the state's recovery account can pay up to $10,000 per transaction after a court judgment.",
  },
]

export default function HowToAuctionGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-12-25"
        breadcrumbName="How to Auction Your House"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what your house would likely bring", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="How to auction your house in Tennessee"
        standfirst={
          <>
            Selling at auction means a date instead of a wait, and buyers who
            compete instead of a buyer who negotiates. Here is exactly how it
            works in Tennessee, from the first number to the closing, with the
            rules that protect you at each step.
          </>
        }
        updated="December 2026"
      >
        <GuideSection title="Step 1: Know your numbers">
          <p>
            Before anything else, add up what has to be paid when the house
            sells: the mortgage payoff, any second mortgage or home equity
            line, liens and back taxes. That is your floor. Then get a
            realistic read on what buyers would pay. A mortgage does not stop
            an auction; see{" "}
            <Link href="/guides/auction-house-with-mortgage-tennessee">
              auctioning a house with a mortgage
            </Link>
            . Selling a house that needs work? See{" "}
            <Link href="/guides/selling-as-is-at-auction-disclosures-tennessee">
              what you still have to disclose
            </Link>
            .
          </p>
          <GuideKey>
            Those two numbers decide everything that follows: whether an
            auction makes sense, and whether it should be absolute or have a
            reserve. FALCO runs them with you for free.
          </GuideKey>
        </GuideSection>

        <GuideSection id="firm" title="Step 2: Use a firm licensed for real estate auctions">
          <p>
            In Tennessee it is unlawful to conduct an auction of real property
            unless the person is licensed both as an auctioneer (or affiliate
            auctioneer) and as a real estate broker (or affiliate broker).
            <Cite href={src(1)} n={1} /> You can look up any auctioneer&apos;s
            license with the Tennessee Auctioneer Commission.
            <Cite href={src(9)} n={9} />
          </p>
          <p>
            Firms differ a lot in which buyers they reach. A firm that sells
            farmland well is not necessarily the one suburban buyers follow.
            Matching the house to the right firm is what FALCO does.
          </p>
        </GuideSection>

        <GuideSection id="contract" title="Step 3: Sign a written contract">
          <p>
            A Tennessee auctioneer must have a written contract with you before
            the sale.
            <Cite href={src(2)} n={2} /> Read it for these terms:
          </p>
          <ul>
            <li>
              <strong>Absolute or reserve.</strong> At an absolute auction the
              house sells to the highest bidder and you cannot bid or pull it
              once bidding opens. At a reserve auction you can set a minimum
              and decline bids below it.
              <Cite href={src(3)} n={3} /> See{" "}
              <Link href="/guides/absolute-vs-reserve-auction">absolute vs. reserve</Link>.
            </li>
            <li>
              <strong>The buyer&apos;s premium.</strong> The percentage the
              buyer pays on top of the winning bid. See{" "}
              <Link href="/guides/buyers-premium-explained">the buyer&apos;s premium, explained</Link>.
            </li>
            <li>
              <strong>The marketing plan and the auction date.</strong>
            </li>
            <li>
              <strong>The winning bidder&apos;s deposit and closing timeline.</strong>
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="marketing" title="Step 4: Marketing">
          <p>
            The firm advertises the house and the sale date so the buyers who
            want that kind of property are ready to bid. Tennessee requires
            every auction ad to name the responsible principal auctioneer and
            license number, bans misleading advertising, and requires the
            buyer&apos;s premium to be disclosed in all advertising.
            <Cite href={src(4)} n={4} />
            <Cite href={src(5)} n={5} />
          </p>
          <p>
            Serious buyers use this time to inspect, review title and line up
            financing, so they can bid with confidence on the day.
          </p>
        </GuideSection>

        <GuideSection id="auction-day" title="Step 5: Auction day">
          <p>
            Bidders register, the buyer&apos;s premium is announced out loud
            right before the auction starts, and bidding opens.
            <Cite href={src(5)} n={5} /> Auctioneers who knowingly use false
            bidders can lose their license.
            <Cite href={src(2)} n={2} /> At an absolute auction the house sells
            to the highest bidder. At a reserve auction you decide whether the
            top bid meets your minimum.
            <Cite href={src(3)} n={3} />
          </p>
        </GuideSection>

        <GuideSection id="closing" title="Step 6: Contract and closing">
          <p>
            The winning bidder signs a purchase contract and puts down earnest
            money. On real estate, that money goes into a principal
            broker&apos;s escrow account, and commingling it is prohibited.
            <Cite href={src(6)} n={6} /> The sale then closes like any other
            real estate sale: title, payoff of your loan and liens, and the
            deed.
          </p>
          <GuideNote label="Accounting to you">
            The auctioneer must account for all proceeds, give you a signed
            closing statement, hold the money in an escrow or trust account,
            and pay out within a reasonable time.
            <Cite href={src(7)} n={7} />
            <Cite href={src(2)} n={2} />
          </GuideNote>
          <GuideNote label="A backstop">
            If a licensed auctioneer&apos;s violation causes you a loss, the
            state&apos;s Auctioneer Education and Recovery Account can pay up to
            $10,000 per transaction, after you win a court judgment that goes
            unpaid.
            <Cite href={src(8)} n={8} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="cost" title="What it costs you">
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium. You pay no commission;
            your loan payoff, liens and normal seller closing costs come out of
            the proceeds as in any sale.
          </GuideKey>
          <p>
            Wondering whether this beats a listing for your house? See{" "}
            <Link href="/guides/auction-vs-listing-agent-tennessee">
              auction vs. listing with an agent
            </Link>
            , and if the house is already listed,{" "}
            <Link href="/guides/listing-agreement-switch-to-auction-tennessee">
              moving from a listing to an auction
            </Link>
            .
          </p>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/why-auction", label: "Why sell at auction?" },
            { href: "/guides/house-not-selling-tennessee", label: "House not selling?" },
            { href: "/guides/absolute-vs-reserve-auction", label: "Absolute vs. reserve" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
