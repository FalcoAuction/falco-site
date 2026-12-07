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

const SLUG = "fixer-upper-auction-vs-wholesaler"
const HEADLINE = "House Needs Work: Auction or Wholesaler?"
const DESCRIPTION =
  "Selling a Tennessee house that needs repairs: who buys fixer-uppers, how a wholesale offer and an auction each price the work, what flippers earn, as-is sales and disclosures, and buyers who can finance repairs."

const META_TITLE = "House Needs Work: Auction or Wholesaler? | FALCO"
const META_DESCRIPTION =
  "Selling a house that needs repairs in Tennessee: who buys, how a wholesale offer and an auction each price the work, as-is disclosures, and repair loans."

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
  { n: 1, label: "ATTOM, Q2 2026 home flipping report", href: "https://www.attomdata.com/news/market-trends/flipping/home-flipping-profits-continue-gradual-two-year-decline/" },
  { n: 2, label: "ATTOM, 2025 year-end home flipping report", href: "https://www.attomdata.com/news/market-trends/flipping/2025-year-end-home-flipping-report/" },
  { n: 3, label: "BiggerPockets, the 70% rule in real estate investing", href: "https://www.biggerpockets.com/blog/70-percent-rule" },
  { n: 4, label: "U.S. Department of Housing and Urban Development, 203(k) rehabilitation mortgage insurance", href: "https://www.hud.gov/hud-partners/single-family-mortgage-programs-203k" },
  { n: 5, label: "Tenn. Code Ann. § 66-5-209 (disclosure act exemptions, including public auctions)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-209.html" },
  { n: 6, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "A house that needs work usually ends up with an investor either way. A wholesaler prices it off the investor rule of thumb, roughly 70% of the fixed-up value minus repairs, then takes a fee for passing your contract along. At auction, those same investors bid against each other, and buyers using renovation loans can bid too. Unless the work is so heavy almost nobody will take it on, competition is what gets you paid for the house instead of only for the lot."

const FAQ = [
  {
    q: "Is it better to sell a fixer-upper to a wholesaler or at auction?",
    a: "If the house has meaningful value after repairs, an auction usually brings more because several investors, and buyers using renovation loans, compete for it. If the repairs are so extensive that few buyers will consider it, or you need to close in days, a wholesale offer can be the practical choice.",
  },
  {
    q: "How much do house flippers make?",
    a: "ATTOM reported a typical gross profit of $60,526 on homes flipped in the second quarter of 2026, a 21.5% margin on the purchase price, before repair and other costs. In 2025 the median flip was bought for $259,019 and resold for $325,000.",
  },
  {
    q: "Do I have to fix anything before an auction?",
    a: "No. Many auction sellers sell as-is and let buyers price the work in. Tennessee's residential disclosure law exempts property sold at public auction, though federal lead-paint rules still apply to homes built before 1978.",
  },
  {
    q: "Can buyers get a loan for a house that needs work?",
    a: "Yes. HUD's 203(k) program lets a buyer finance both the purchase and the repairs of a home at least a year old in one loan. When an auction's terms allow financing, those buyers can bid alongside cash investors.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function FixerUpperGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="House Needs Work: Auction or Wholesaler?"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what it would bring as-is", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction vs. wholesale"
        title="House needs work: auction or wholesaler?"
        standfirst={
          <>
            Roof, foundation, a kitchen from 1978, or just years of deferred
            maintenance. A house that needs work is exactly what wholesalers
            look for. Here is how each path prices the repairs, and how to
            keep more of the value.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Who buys a house that needs work">
          <p>
            Mostly investors who renovate and resell, or rent. ATTOM reported
            a typical gross profit of $60,526 on homes flipped in the second
            quarter of 2026, a 21.5% margin on the purchase price, before
            repair and other costs.
            <Cite href={src(1)} n={1} /> In 2025 the median flipped home was
            bought for $259,019 and resold for $325,000.
            <Cite href={src(2)} n={2} />
          </p>
          <GuideKey>
            Investors need that margin, and they will pay for the house only up
            to it. The question is how much of the margin a middleman takes
            before the investor ever sees the house.
          </GuideKey>
        </GuideSection>

        <GuideSection id="wholesale" title="How a wholesale offer prices the work">
          <p>
            Many investors start from the 70% rule of thumb: 70% of the
            fixed-up value, minus repairs.
            <Cite href={src(3)} n={3} /> A wholesaler works backward from what
            an investor will pay them, and their fee comes out of the gap. In
            Tennessee, they must tell you in writing before you sign that they
            intend to market your contract.
            <Cite href={src(6)} n={6} /> For the full math, see{" "}
            <Link href="/guides/wholesaler-economics">how wholesalers price a house</Link>.
          </p>
        </GuideSection>

        <GuideSection id="auction" title="How an auction prices the work">
          <ul>
            <li>
              <strong>Investors compete.</strong> Each one estimates the repairs
              for themselves, and the one who sees the most value sets the
              price.
            </li>
            <li>
              <strong>More kinds of buyers.</strong> HUD&apos;s 203(k) program lets
              a buyer finance the purchase and the repairs in one loan, so when
              an auction&apos;s terms allow financing, those buyers can bid
              alongside cash investors.
              <Cite href={src(4)} n={4} />
            </li>
            <li>
              <strong>No repairs first.</strong> You sell as-is and let the
              bidders price the work.
            </li>
          </ul>
          <GuideNote label="Disclosures">
            Tennessee&apos;s residential disclosure law exempts property sold at
            public auction.
            <Cite href={src(5)} n={5} /> Federal lead-paint rules still apply to
            homes built before 1978. Tell buyers what you know; it makes them
            bid with confidence. More in{" "}
            <Link href="/guides/selling-as-is-at-auction-disclosures-tennessee">
              selling as-is at auction
            </Link>
            .
          </GuideNote>
        </GuideSection>

        <GuideSection id="when-wholesale" title="When the wholesale offer makes sense">
          <ul>
            <li>
              The repairs are so heavy, or the house so damaged, that few
              buyers will consider it at all.
            </li>
            <li>There is little equity after the loan and liens.</li>
            <li>You need to close in days.</li>
          </ul>
          <GuideKey>
            Get the auction estimate and the wholesale offer side by side. No
            cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/auction-vs-wholesaler-tennessee", label: "Auction vs. wholesaler" },
            { href: "/guides/selling-as-is-at-auction-disclosures-tennessee", label: "Selling as-is at auction" },
            { href: "/guides/sell-house-with-code-violations-nashville", label: "Code violations in Nashville" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
