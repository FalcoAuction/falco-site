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

const SLUG = "sell-house-fast-tennessee"
const HEADLINE = "Sell My House Fast in Tennessee: The Honest Options"
const DESCRIPTION =
  "The real ways to sell a house fast in Tennessee: a cash buyer, a wholesaler, an iBuyer, a listing priced to sell, or an auction. What the research says each one costs, how fast each is, and Tennessee's 2025 wholesaling disclosure law."

const META_TITLE = "Sell My House Fast in Tennessee: The Honest Options | FALCO"
const META_DESCRIPTION =
  "Cash buyer, wholesaler, iBuyer, a listing priced to sell, or auction: what each costs, how fast each is, and Tennessee's 2025 wholesaling law."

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
  { n: 1, label: "National Association of Realtors, existing-home sales, October 2026", href: "https://www.nar.realtor/newsroom/existing-home-sales-decreased-5-5-percent-october-nar-report" },
  { n: 2, label: "Reher and Valkanov, \"The Mortgage-Cash Premium Puzzle,\" Journal of Finance, 2024 (UC San Diego summary)", href: "https://today.ucsd.edu/story/all-cash-home-buyers-pay-10-less-than-mortgage-buyers" },
  { n: 3, label: "Buchak, Matvos, Piskorski and Seru, \"Why is Intermediating Houses so Difficult? Evidence from iBuyers,\" NBER Working Paper 28252", href: "https://www.nber.org/papers/w28252" },
  { n: 4, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
  { n: 5, label: "Tennessee General Assembly, SB0909 bill history", href: "https://wapp.capitol.tn.gov/apps/BillInfo/Default.aspx?BillNumber=SB0909&GA=114" },
  { n: 6, label: "Tennessee Real Estate Commission newsletter, Spring 2025", href: "https://www.tn.gov/content/dam/tn/commerce/documents/regboards/trec/newsletters/Spring-2025.pdf" },
  { n: 7, label: "National Association of Realtors, takeaways from the 2026 Profile of Home Buyers and Sellers", href: "https://www.nar.realtor/news/economists-outlook/top-10-takeaways-from-nars-2026-profile-of-home-buyers-and-sellers" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "The fastest sale is a cash buyer, but research finds all-cash buyers pay about 10% less on average, and a wholesaler's fee comes out of that offer. A listing priced to sell can move fast in a good market, but sold homes still averaged 35 days on market nationally in October 2026, before closing. An auction gives you a fixed date with buyers competing. Which is fastest for the most money depends on your equity and your deadline."

const FAQ = [
  {
    q: "What is the fastest way to sell a house in Tennessee?",
    a: "A cash buyer can usually close fastest, as soon as their funds and the title work allow. The trade-off is price: research on U.S. home sales found all-cash buyers pay about 10% less on average than buyers using mortgages. An auction is the fastest way to a fixed sale date with competing buyers.",
  },
  {
    q: "Is wholesaling legal in Tennessee?",
    a: "Yes, with disclosures. A 2025 Tennessee law requires anyone wholesaling a property to tell the seller in writing, before the contract is signed, that they intend to market their contract to someone else, and to give notice of the assignment at least three business days in advance if the contract allows assignment. The disclosures must be in bold, large print in the written agreement.",
  },
  {
    q: "How much less do cash buyers pay?",
    a: "A study published in the Journal of Finance in 2024 found buyers using mortgages pay about an 11% premium over all-cash buyers, which UC San Diego summarized as cash buyers paying about 10% less on average. An NBER study of iBuyers found they bought about 3.1 percentage points below comparable listed homes, plus their own service fee.",
  },
  {
    q: "Is an auction fast?",
    a: "An auction runs on a set schedule: marketing, a sale date and a closing date in the terms. It is usually slower than a cash buyer but gives you a firm date, and the price is set by buyers competing rather than by one offer.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function SellFastGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-12-25"
        breadcrumbName="Selling a House Fast"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "Get your numbers in one business day", href: "/start" }}
        eyebrow="Auction guide"
        title="Need to sell your house fast in Tennessee? The honest options"
        standfirst={
          <>
            Every sign on every telephone pole says someone will buy your house
            fast. Most of them will. The question is what speed costs. Here are
            the real options, what the research says about each, and the
            Tennessee law that now applies to wholesalers.
          </>
        }
        updated="December 2026"
      >
        <GuideSection title="The options, fastest first">
          <GuideNote label="A cash buyer or investor">
            Fastest: closing can happen as soon as their money and the title
            work allow. The cost is price. A study in the Journal of Finance
            found buyers using mortgages pay about an 11% premium over all-cash
            buyers, which UC San Diego summarized as cash buyers paying about
            10% less on average.
            <Cite href={src(2)} n={2} />
          </GuideNote>
          <GuideNote label="A wholesaler">
            A wholesaler puts your house under contract and sells that contract
            to an investor for more. Their fee comes out of the gap between
            your price and what the investor pays. See{" "}
            <Link href="/guides/wholesaler-economics">how wholesalers price a house</Link>.
          </GuideNote>
          <GuideNote label="An iBuyer">
            A company that buys homes directly with an algorithmic offer. An
            NBER study found iBuyers bought about 3.1 percentage points below
            comparable listed homes, and also charged a service fee.
            <Cite href={src(3)} n={3} />
          </GuideNote>
          <GuideNote label="A listing priced to sell">
            Often the most money if the house shows well and you have some time.
            Homes that sold nationally in October 2026 had been on the market a
            median of 35 days, before the weeks to closing.
            <Cite href={src(1)} n={1} /> Most sellers use an agent: 92% in
            NAR&apos;s 2026 survey.
            <Cite href={src(7)} n={7} />
          </GuideNote>
          <GuideNote label="An auction">
            A fixed sale date, buyers competing in the open, and a closing date
            in the terms. Slower than a cash buyer, faster and more certain
            than waiting on a listing that has sat. See{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house
            </Link>
            .
          </GuideNote>
        </GuideSection>

        <GuideSection id="wholesaling-law" title="Tennessee's 2025 wholesaling law">
          <p>
            Since March 2025, Tennessee requires anyone wholesaling a property
            to disclose it in writing.
            <Cite href={src(4)} n={4} />
            <Cite href={src(5)} n={5} />
          </p>
          <ul>
            <li>
              <strong>Before you sign:</strong> written notice that they intend
              to market their interest in your contract to someone else.
            </li>
            <li>
              <strong>Before an assignment:</strong> if the contract allows
              assignment, notice of the assignment date at least three business
              days ahead.
            </li>
            <li>
              <strong>Format:</strong> in bold, large print, in the written
              agreement.
            </li>
          </ul>
          <p>
            The Tennessee Real Estate Commission describes wholesaling as
            permitted when it is disclosed in writing.
            <Cite href={src(6)} n={6} /> If a buyer&apos;s contract has that
            disclosure, you are talking to a middleman, not the end buyer.
          </p>
          <GuideKey>
            Ask every fast-cash buyer one question: are you buying this house,
            or selling your contract to someone else?
          </GuideKey>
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
              sat:</strong> an auction trades a short wait for a firm date and
              competition. See{" "}
              <Link href="/guides/cash-offer-vs-auction">cash offer vs. auction</Link>{" "}
              for the math.
            </li>
          </ul>
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium. We will show you the
            likely result of each path before you choose.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/sell-house-fast-knoxville-tn", label: "Selling fast in Knoxville, Powell or Farragut" },
            { href: "/guides/cash-offer-vs-auction", label: "Cash offer vs. auction" },
            { href: "/guides/house-not-selling-tennessee", label: "House not selling?" },
            { href: "/guides/why-auction", label: "Why sell at auction?" },
            { href: "/start", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
