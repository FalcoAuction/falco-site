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

const SLUG = "auction-vs-wholesale-transparency"
const HEADLINE = "What You Can See: Transparency in an Auction vs. a Wholesale Deal"
const DESCRIPTION =
  "What a Tennessee seller can see and verify in a marketed auction versus a wholesale deal: public bidding, licensing, escrow and disclosure rules for auctions, the 2025 wholesaling disclosures, and the questions to ask before you sign."

const META_TITLE = "Auction vs. Wholesale: What You Can See and Verify | FALCO"
const META_DESCRIPTION =
  "Public bidding, licensing and escrow rules for Tennessee auctions vs. the 2025 wholesaling disclosures, and the questions to ask before you sign."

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
  { n: 1, label: "Tenn. Code Ann. § 62-19-112 (written contract; escrow; false bidders; grounds for discipline)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-112/" },
  { n: 2, label: "Tenn. Comp. R. & Regs. 0160-01-.21 (buyer's premium disclosure)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.21" },
  { n: 3, label: "Tenn. Comp. R. & Regs. 0160-01-.20 (auction advertising: name and license number)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.20" },
  { n: 4, label: "Tenn. Comp. R. & Regs. 0160-01-.26 (escrow and trust accounts)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.26" },
  { n: 5, label: "Tenn. Comp. R. & Regs. 0160-01-.01 (accounting and closing statement to the seller)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.01" },
  { n: 6, label: "Tennessee Auctioneer Commission, Education and Recovery Account", href: "https://www.tn.gov/commerce/regboards/auctioneers/consumer/recovery.html" },
  { n: 7, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
  { n: 8, label: "Tennessee Department of Commerce and Insurance, consumer alert on memo of sale scams (Nov. 10, 2026)", href: "https://www.tn.gov/commerce/news/2026/11/10/consumer-alert-predatory-memo-of-sale-scams-hurt-homeowners-ability-to-sell-their-homes.html" },
  { n: 9, label: "Tennessee Real Estate Commission newsletter, Spring 2025", href: "https://www.tn.gov/content/dam/tn/commerce/documents/regboards/trec/newsletters/Spring-2025.pdf" },
  { n: 10, label: "Consumer Financial Protection Bureau, warning signs of foreclosure relief scams", href: "https://www.consumerfinance.gov/ask-cfpb/slug-en-272/" },
  { n: 11, label: "Federal Trade Commission, consumer advice on home sale scams", href: "https://consumer.ftc.gov/node/86439" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "At a Tennessee auction you can see the bids, the buyer's premium is disclosed in every ad and announced before bidding, the auctioneer is licensed, your money is held in escrow, and you get a signed closing statement. In a wholesale deal, Tennessee requires the wholesaler to disclose that they plan to sell your contract and when they assign it, but not the price the end buyer pays. Ask, in writing, before you sign."

const FAQ = [
  {
    q: "Does a wholesaler have to tell me what the end buyer pays?",
    a: "Tennessee's 2025 wholesaling law requires the wholesaler to disclose in writing that they intend to market their interest in your contract and, if the contract allows assignment, the assignment date. It does not require them to tell you the price the end buyer pays. You can ask, and get the answer in writing.",
  },
  {
    q: "What is a memo of sale scam?",
    a: "Tennessee's Department of Commerce and Insurance warned in November 2026 about buyers who record a memorandum of sale against a home, which can cloud the title and make it hard to sell to anyone else. The alert says these scammers may say they are wholesalers, advises asking clearly whether a buyer intends to wholesale the property, and recommends a licensed Tennessee attorney if a buyer demands payment to release a memo.",
  },
  {
    q: "How do I check an auctioneer's license in Tennessee?",
    a: "Every auction ad in Tennessee must include the responsible principal auctioneer's name and license number, and the Tennessee Auctioneer Commission offers a public license lookup.",
  },
  {
    q: "What protects my money at an auction?",
    a: "Tennessee auctioneers must hold auction money in an escrow or trust account, account for all proceeds with a signed closing statement, and pay out within a reasonable time. If a licensee's violation causes a loss, the state's recovery account can pay up to $10,000 per transaction after a court judgment.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function TransparencyGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Transparency, Side by Side"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "Get an auction estimate in writing", href: "/start" }}
        eyebrow="Auction vs. wholesale"
        title="What you can see: transparency in an auction vs. a wholesale deal"
        standfirst={
          <>
            The biggest difference between selling at auction and selling to a
            wholesaler is not speed. It is what you get to see. Here is what
            Tennessee law makes visible in each, and the questions that fill
            in the rest.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="What you can see at a Tennessee auction">
          <ul>
            <li>
              <strong>The bidding.</strong> Buyers compete in the open, and an
              auctioneer who knowingly uses false bidders can be disciplined.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>The fee.</strong> The buyer&apos;s premium has to be in all
              advertising and announced out loud before the auction starts.
              <Cite href={src(2)} n={2} />
            </li>
            <li>
              <strong>Who is responsible.</strong> Every ad names the principal
              auctioneer and license number.
              <Cite href={src(3)} n={3} />
            </li>
            <li>
              <strong>A written contract first.</strong> The auctioneer must have
              one with you before the sale.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>Where the money is.</strong> Auction money is held in an
              escrow or trust account, and you get a signed closing statement
              accounting for all proceeds.
              <Cite href={src(4)} n={4} />
              <Cite href={src(5)} n={5} />
            </li>
            <li>
              <strong>A backstop.</strong> The state&apos;s recovery account can
              pay up to $10,000 per transaction if a licensee&apos;s violation
              causes you a loss, after a court judgment.
              <Cite href={src(6)} n={6} />
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="wholesale" title="What you can see in a Tennessee wholesale deal">
          <ul>
            <li>
              <strong>That it is a wholesale deal.</strong> Since March 2025, the
              wholesaler must tell you in writing, before you sign, that they
              intend to market their interest in your contract.
              <Cite href={src(7)} n={7} />
            </li>
            <li>
              <strong>When it is assigned.</strong> If the contract allows
              assignment, you get notice of the assignment date at least three
              business days ahead, in bold, large print.
              <Cite href={src(7)} n={7} />
            </li>
            <li>
              <strong>Not the end price.</strong> The law does not require the
              wholesaler to tell you what the end buyer pays.
              <Cite href={src(7)} n={7} />
            </li>
          </ul>
          <p>
            The Tennessee Real Estate Commission describes wholesaling as
            permitted when it is disclosed in writing.
            <Cite href={src(9)} n={9} />
          </p>
        </GuideSection>

        <GuideSection id="alert" title="Tennessee's November 2026 consumer alert">
          <p>
            The Tennessee Department of Commerce and Insurance, with the Real
            Estate Commission and the Attorney General&apos;s office, warned
            homeowners about memo of sale scams: buyers who record a memorandum
            against a home, clouding the title. The alert says these scammers
            may say they are wholesalers. It is a warning about scams, not
            about wholesalers in general.
            <Cite href={src(8)} n={8} />
          </p>
          <GuideNote label="What the alert tells homeowners to do">
            Ask clearly whether the buyer intends to wholesale the property,
            get everything in writing, look up the buyer&apos;s license, and see
            a licensed Tennessee attorney if a buyer demands payment to release
            a memo.
            <Cite href={src(8)} n={8} />
          </GuideNote>
          <p>
            Federal agencies give similar advice for anyone in financial
            distress: be wary of anyone who asks you to sign over the title to
            your home, and walk away from pressure to act immediately.
            <Cite href={src(10)} n={10} />
            <Cite href={src(11)} n={11} />
          </p>
        </GuideSection>

        <GuideSection id="questions" title="Questions to ask any buyer, in writing">
          <ol>
            <li>Are you buying this house, or selling your contract to someone else?</li>
            <li>If you assign it, what will the end buyer pay?</li>
            <li>How much earnest money, held by whom, and when is it refundable?</li>
            <li>How long is the inspection or due-diligence period, and can you walk away during it?</li>
            <li>Will you record anything against my property before closing?</li>
            <li>Who pays closing costs, and what is my net after the loan?</li>
          </ol>
          <GuideKey>
            Any honest buyer can answer these. Compare the answers to an
            auction estimate, in writing, before you sign anything. See{" "}
            <Link href="/guides/auction-vs-wholesaler-tennessee">
              auction vs. wholesaler
            </Link>
            .
          </GuideKey>
        </GuideSection>

        <GuideSection title="What FALCO does">
          <p>
            FALCO routes your property to the licensed Tennessee auction firm
            whose buyers fit it, and shows you the likely result in writing
            first. FALCO does not buy, list or broker property.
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
            { href: "/guides/auction-vs-wholesaler-tennessee", label: "Auction vs. wholesaler" },
            { href: "/guides/wholesaler-economics", label: "How wholesalers price a house" },
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How an auction runs" },
            { href: "/start", label: "Get an estimate in writing" },
          ]}
        />
      </GuideShell>
    </>
  )
}
