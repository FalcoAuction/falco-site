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

const SLUG = "how-to-buy-at-real-estate-auction-tennessee"
const HEADLINE = "How to Buy at a Real Estate Auction in Tennessee"
const DESCRIPTION =
  "A buyer's guide to Tennessee real estate auctions: marketed auctions vs. courthouse foreclosure and tax sales, due diligence, financing, the buyer's premium math, earnest money, and the redemption risks that come with distressed sales."

const META_TITLE = "How to Buy a House at Auction in Tennessee | FALCO"
const META_DESCRIPTION =
  "Buying at a Tennessee real estate auction: marketed auctions vs. foreclosure and tax sales, due diligence, financing, the buyer's premium, earnest money and redemption risks."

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
  { n: 2, label: "Tenn. Comp. R. & Regs. 0160-01-.19 (absolute and reserve auctions)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.19" },
  { n: 3, label: "Consumer Financial Protection Bureau, get a preapproval letter", href: "https://www.consumerfinance.gov/owning-a-home/explore/get-a-preapproval-letter/" },
  { n: 4, label: "U.S. Department of Housing and Urban Development, 203(k) rehabilitation mortgage insurance", href: "https://www.hud.gov/hud-partners/single-family-mortgage-programs-203k" },
  { n: 5, label: "Tenn. Comp. R. & Regs. 1260-02-.09 (broker escrow accounts and earnest money)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-1260-02-.09" },
  { n: 6, label: "Tenn. Code Ann. § 35-5-104 (contents of a trustee sale notice)", href: "https://codes.findlaw.com/tn/title-35-fiduciaries-and-trust-estates/tn-code-sect-35-5-104/" },
  { n: 7, label: "Tenn. Code Ann. § 66-8-101 (redemption after foreclosure sale)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-8-101/" },
  { n: 8, label: "2026 Tenn. Pub. Acts ch. 971 (tax sale redemption period)", href: "https://wapp.capitol.tn.gov/apps/BillInfo/Default?BillNumber=SB1983&ga=114" },
  { n: 9, label: "Tenn. Code Ann. § 66-5-209 (disclosure act exemptions, including public auctions)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-209.html" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Read the terms of sale first: absolute or reserve, the buyer's premium, the deposit and the closing date. Do your inspection, title review and financing before auction day, because the winning bid is a commitment. A marketed auction by a licensed firm is a normal real estate purchase on a set date. Courthouse foreclosure and tax sales carry extra risks, including title surprises and the former owner's right to redeem."

const FAQ = [
  {
    q: "Can I finance a house I buy at auction?",
    a: "At many marketed auctions, yes, if the terms of sale allow it and the closing date gives your lender time. Get preapproved before you bid. The CFPB notes a preapproval letter is not a guaranteed loan offer and typically expires in 30 to 60 days, so time it to the auction.",
  },
  {
    q: "What is the buyer's premium at a real estate auction?",
    a: "A percentage added on top of the winning bid that the buyer pays. Tennessee requires it to be disclosed in all advertising and announced before the auction starts. At a 10% premium, a $300,000 winning bid means a $330,000 purchase price, so set your maximum bid with the premium in mind.",
  },
  {
    q: "What happens to my earnest money?",
    a: "On a Tennessee real estate sale, earnest money goes into a principal broker's escrow account, and commingling it with other money is prohibited. The terms of sale say how much is due and what happens to it if the sale does not close.",
  },
  {
    q: "Is buying at a foreclosure auction different?",
    a: "Yes. A trustee sale notice has to describe the property and name any federal or state tax liens, but it does not have to list every other lien or problem, so do your own title research. Tennessee gives the former owner a two-year right to redeem after a foreclosure sale unless the deed of trust waived it, so check the deed of trust.",
  },
  {
    q: "Can I lose a property I bought at a Tennessee tax sale?",
    a: "Yes, through redemption. For tax sales confirmed on or after July 1, 2026, the owner can redeem within one year if the taxes were delinquent three years or less, or 90 days if longer. If that happens, you are repaid under the redemption statute rather than keeping the property.",
  },
]

export default function BuyAtAuctionGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Buying at Auction"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "Get first look at upcoming auctions", href: "/buyers" }}
        eyebrow="Buyer guide"
        title="How to buy at a real estate auction in Tennessee"
        standfirst={
          <>
            Auctions are one of the few places a buyer can see the competition,
            set a price ceiling, and know the outcome on a set day. They also
            reward homework done before the bidding starts. Here is how to buy
            well, and which kinds of auctions carry extra risk.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Know which kind of auction it is">
          <GuideNote label="Marketed auction by a licensed firm">
            A normal real estate purchase on a set date. The property is
            advertised, you can usually inspect it, the terms of sale are
            published, and the sale closes like any other with title work and
            a deed.
          </GuideNote>
          <GuideNote label="Courthouse foreclosure (trustee) sale">
            Run by the trustee under a deed of trust. Higher risk for buyers:
            see the section below on foreclosure sales.
          </GuideNote>
          <GuideNote label="Tax sale">
            Ordered by a court to collect delinquent property taxes, and subject
            to the owner&apos;s right to redeem.
          </GuideNote>
        </GuideSection>

        <GuideSection id="before" title="Before auction day">
          <ol>
            <li>
              <strong>Read the terms of sale.</strong> Absolute or reserve, the
              buyer&apos;s premium, the deposit, the closing date and whether
              financing is allowed. At an absolute auction the property sells
              to the highest bidder; at a reserve auction the seller can reject
              bids.
              <Cite href={src(2)} n={2} />
            </li>
            <li>
              <strong>Inspect and research title.</strong> If the terms sell
              the property as-is, the inspection happens before you bid, not
              after. Tennessee&apos;s residential disclosure law also exempts
              property sold at public auction, so you may not get a seller
              disclosure form.
              <Cite href={src(9)} n={9} />
            </li>
            <li>
              <strong>Line up the money.</strong> If you are financing, get
              preapproved. A preapproval letter is not a guaranteed loan offer,
              and it typically expires in 30 to 60 days.
              <Cite href={src(3)} n={3} /> For a house that needs work, an FHA
              203(k) loan can cover both the purchase and the repairs.
              <Cite href={src(4)} n={4} />
            </li>
            <li>
              <strong>Set your ceiling, premium included.</strong>
            </li>
          </ol>
        </GuideSection>

        <GuideSection id="premium" title="Do the premium math before you raise your hand">
          <p>
            Tennessee requires the buyer&apos;s premium to be disclosed in all
            advertising and announced right before the auction starts.
            <Cite href={src(1)} n={1} /> Build it into your number:
          </p>
          <GuideNote label="Example at a 10% premium">
            If $330,000 is the most you will pay, all in, your top bid is
            $300,000: $330,000 divided by 1.10. A $300,000 winning bid plus the
            $30,000 premium is a $330,000 purchase price.
          </GuideNote>
          <p>
            More on how it works in{" "}
            <Link href="/guides/buyers-premium-explained">the buyer&apos;s premium, explained</Link>.
          </p>
        </GuideSection>

        <GuideSection id="after" title="If you win">
          <p>
            Expect to sign a purchase contract and put down earnest money right
            after the auction, on the terms published beforehand. On a
            Tennessee real estate sale, that money goes into a principal
            broker&apos;s escrow account and cannot be commingled with other
            funds.
            <Cite href={src(5)} n={5} /> Then the sale closes on the date in the
            terms. Missing it can cost you the deposit, so line up your lender
            and title work before you bid.
          </p>
        </GuideSection>

        <GuideSection id="foreclosure" title="The extra risks at foreclosure and tax sales">
          <GuideNote label="Title at a trustee sale">
            A Tennessee trustee sale notice must describe the property, give
            the time and place, and name any federal or state tax liens, but it
            does not have to list every other lien or problem with the title.
            <Cite href={src(6)} n={6} /> Do your own title research before you
            bid.
          </GuideNote>
          <GuideNote label="Redemption after a foreclosure">
            Tennessee gives the former owner two years to redeem after a
            foreclosure sale, unless the deed of trust expressly waived it.
            <Cite href={src(7)} n={7} /> Check the deed of trust.
          </GuideNote>
          <GuideNote label="Redemption after a tax sale">
            For tax sales confirmed on or after July 1, 2026, the owner can
            redeem within one year if the taxes were delinquent three years or
            less, or 90 days if longer.
            <Cite href={src(8)} n={8} /> See{" "}
            <Link href="/guides/tennessee-tax-sale-redemption-period">
              the tax sale redemption period
            </Link>
            .
          </GuideNote>
        </GuideSection>

        <GuideSection title="First look at FALCO auctions">
          <p>
            FALCO routes Tennessee homes, land, equipment and other assets to
            licensed auction firms, and buyers who register hear about them
            early.
          </p>
          <GuideKey>
            Register on the <Link href="/buyers">buyers page</Link> to get first
            look at upcoming Tennessee auctions.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/buyers", label: "Get first look at upcoming auctions" },
            { href: "/guides/buyers-premium-explained", label: "The buyer's premium" },
            { href: "/guides/absolute-vs-reserve-auction", label: "Absolute vs. reserve" },
            { href: "/guides/online-vs-live-auction-tennessee", label: "Online vs. live auctions" },
          ]}
        />
      </GuideShell>
    </>
  )
}
