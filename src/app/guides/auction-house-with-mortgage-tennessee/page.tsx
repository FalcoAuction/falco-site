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

const SLUG = "auction-house-with-mortgage-tennessee"
const HEADLINE = "Can You Auction a House With a Mortgage?"
const DESCRIPTION =
  "Yes. How a Tennessee house with a mortgage sells at auction: getting the payoff statement, how liens and property taxes are paid at closing, using a reserve to protect your payoff, and what to do if you owe more than it is worth."

const META_TITLE = "Can You Auction a House With a Mortgage in Tennessee? | FALCO"
const META_DESCRIPTION =
  "Yes. How a house with a mortgage sells at auction: the payoff statement, liens and taxes at closing, a reserve to protect your payoff, and what to do if you are underwater."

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
  { n: 1, label: "12 C.F.R. § 1026.36(c)(3) (payoff statements within seven business days)", href: "https://www.law.cornell.edu/cfr/text/12/1026.36" },
  { n: 2, label: "Tenn. Code Ann. § 25-5-101 (judgment liens on real property)", href: "https://codes.findlaw.com/tn/title-25-judgments/tn-code-sect-25-5-101.html" },
  { n: 3, label: "Tenn. Code Ann. § 67-5-2101 (property tax lien)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-2101.html" },
  { n: 4, label: "Tenn. Comp. R. & Regs. 0160-01-.19 (absolute and reserve auctions)", href: "https://www.law.cornell.edu/regulations/tennessee/Tenn-Comp-R-Regs-0160-01-.19" },
  { n: 5, label: "Consumer Financial Protection Bureau, what is a short sale", href: "https://www.consumerfinance.gov/ask-cfpb/what-is-a-short-sale-en-290/" },
  { n: 6, label: "24 C.F.R. § 206.125 (HECM reverse mortgage: heirs selling the home)", href: "https://www.law.cornell.edu/cfr/text/24/206.125" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Yes. Most houses that sell at auction have a mortgage. The loan is paid off at closing from the sale proceeds, along with any liens and property taxes, and you keep what is left. Request a written payoff statement early; the servicer must provide it within seven business days. If the house might bring less than the payoff, use a reserve or talk to the lender about a short sale first."

const FAQ = [
  {
    q: "Can I auction my house if I still owe money on it?",
    a: "Yes. The mortgage is paid off at closing from the sale proceeds, the same way it would be with any sale. Liens and property taxes are paid from the proceeds too, and you keep the remainder.",
  },
  {
    q: "How do I get my mortgage payoff amount?",
    a: "Send your servicer a written request for a payoff statement. For a loan secured by your home, federal rules require the servicer to provide an accurate payoff statement within seven business days of the request, with limited exceptions.",
  },
  {
    q: "What if the auction brings less than I owe?",
    a: "Then the lender has to agree to accept less, which is a short sale, or you have to bring money to closing. To avoid a sale below your payoff, use a reserve auction with the reserve set at or above what you owe, or talk to the lender before the auction.",
  },
  {
    q: "What about other liens on the house?",
    a: "Judgment liens attach to Tennessee real estate once a certified copy of the judgment is registered with the county register, and property taxes are a first lien from January 1 of the tax year. Both are normally cleared at closing from the proceeds, so add them to your payoff number before you choose auction terms.",
  },
  {
    q: "What does it cost to auction through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function MortgageAuctionGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Auctioning With a Mortgage"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what you would net after the payoff", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Can you auction a house with a mortgage?"
        standfirst={
          <>
            Yes, and most houses that go to auction have one. The mortgage
            does not stop the sale; it sets the number the sale has to clear.
            Here is how the payoff, liens and taxes are handled, and how to
            protect yourself if the numbers are close.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="How the loan gets paid">
          <p>
            An auction ends in a normal real estate closing. The closing agent
            pays off your mortgage, any other liens and the property taxes from
            the sale proceeds, and the rest comes to you. The lender&apos;s
            permission is not needed to sell when the sale pays the loan in
            full.
          </p>
          <GuideNote label="Get the payoff in writing, early">
            Ask your servicer for a written payoff statement. For a loan
            secured by your home, federal rules require the servicer to provide
            an accurate payoff statement within seven business days of a
            written request, with limited exceptions.
            <Cite href={src(1)} n={1} /> Payoffs grow daily with interest, so
            ask for a figure good through the expected closing date.
          </GuideNote>
        </GuideSection>

        <GuideSection id="liens" title="Add up everything that has to be paid">
          <ul>
            <li>
              <strong>First mortgage and any second mortgage or home equity
              line.</strong>
            </li>
            <li>
              <strong>Judgment liens.</strong> In Tennessee a judgment becomes a
              lien on real estate once a certified copy is registered with the
              county register.
              <Cite href={src(2)} n={2} />
            </li>
            <li>
              <strong>Property taxes.</strong> Taxes are a first lien from
              January 1 of the tax year.
              <Cite href={src(3)} n={3} />
            </li>
            <li>
              <strong>Your closing costs.</strong>
            </li>
          </ul>
          <GuideKey>
            The total is your floor. Everything the winning bid brings above it
            is your equity.
          </GuideKey>
        </GuideSection>

        <GuideSection id="reserve" title="Use the auction terms to protect your payoff">
          <p>
            At a reserve auction you can set a minimum bid and decline bids
            below it; at an absolute auction the property sells to the highest
            bidder.
            <Cite href={src(4)} n={4} /> If your floor is close to what buyers
            are likely to pay, a reserve set at or above it protects you from a
            sale that does not cover the loan. If you have plenty of equity, an
            absolute auction usually draws more bidders. See{" "}
            <Link href="/guides/absolute-vs-reserve-auction">absolute vs. reserve</Link>.
          </p>
        </GuideSection>

        <GuideSection id="underwater" title="If you owe more than it is worth">
          <p>
            If the sale will not cover the payoff, the lender has to agree to
            accept less, which is a short sale, or you bring money to closing.
            <Cite href={src(5)} n={5} /> Talk to the lender before the auction,
            not after. See{" "}
            <Link href="/guides/short-sale-vs-auction">short sale vs. auction</Link>.
          </p>
          <GuideNote label="Behind on payments?">
            If foreclosure has started, the clock matters. Read{" "}
            <Link href="/guides/tennessee-foreclosure-process">
              the Tennessee foreclosure process
            </Link>{" "}
            and{" "}
            <Link href="/guides/postpone-trustee-sale-tennessee">
              whether a trustee sale can be postponed
            </Link>
            .
          </GuideNote>
          <GuideNote label="Inherited a house with a reverse mortgage?">
            Federal rules give heirs of a HECM reverse mortgage a path to sell
            even when the balance is higher than the home&apos;s value, at a
            minimum price set by HUD that cannot exceed 95% of appraised value.
            <Cite href={src(6)} n={6} /> Contact the servicer quickly; the
            deadlines are short.
          </GuideNote>
        </GuideSection>

        <GuideSection title="What it costs">
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium. We will show you what you
            would likely net after your payoff before you decide anything.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction your house" },
            { href: "/guides/absolute-vs-reserve-auction", label: "Absolute vs. reserve" },
            { href: "/guides/short-sale-vs-auction", label: "Short sale vs. auction" },
            { href: "/start?s=hard-to-sell", label: "See what you would net" },
          ]}
        />
      </GuideShell>
    </>
  )
}
