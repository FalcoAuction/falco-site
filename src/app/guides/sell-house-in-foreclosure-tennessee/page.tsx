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

const SLUG = "sell-house-in-foreclosure-tennessee"
const HEADLINE = "Can You Sell a House in Foreclosure in Tennessee?"
const DESCRIPTION =
  "Yes, until the trustee sale takes place. How to sell a Tennessee house that is in foreclosure: the payoff, the deadline, the ways to sell, what you keep, and where to get free help if you would rather stay."

const META_TITLE = "Can You Sell a House in Foreclosure in Tennessee? | FALCO"
const META_DESCRIPTION =
  "Yes, until the trustee sale. How to sell a Tennessee house in foreclosure: the payoff, the deadline, your ways to sell, and what you keep. No cost to you."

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
  { n: 1, label: "Tenn. Code Ann. § 35-5-101 (foreclosure sale notice, publication and postponement)", href: "https://codes.findlaw.com/tn/title-35-fiduciaries-and-trust-estates/tn-code-sect-35-5-101/" },
  { n: 2, label: "12 C.F.R. § 1024.41 (federal mortgage servicing rules: the 120-day rule and requests for help)", href: "https://www.law.cornell.edu/cfr/text/12/1024.41" },
  { n: 3, label: "12 C.F.R. § 1026.36(c)(3) (payoff statements)", href: "https://www.law.cornell.edu/cfr/text/12/1026.36" },
  { n: 4, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
  { n: 5, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
  { n: 6, label: "Consumer Financial Protection Bureau, Find a housing counselor", href: "https://www.consumerfinance.gov/find-a-housing-counselor/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Yes. Until the trustee sale takes place, you can still sell your house in Tennessee. The sale has to pay off the loan before the trustee sale date, or the lender has to agree to postpone. If the home is worth more than you owe, you keep what is left after the loan, any other liens and closing costs."

const FAQ = [
  {
    q: "Can I sell my house after the foreclosure notice is published?",
    a: "Yes. Until the trustee sale happens, you can still sell. The sale pays off the loan, any liens and closing costs, and you keep what is left. Ask your servicer for a payoff statement so you know the number.",
  },
  {
    q: "How late is too late to sell a house in foreclosure in Tennessee?",
    a: "The loan has to be paid off before the trustee sale. A sale needs time for title work and a closing, so the earlier you start the more options you have. If the date is close, ask the servicer in writing for a postponement and send the signed listing or auction agreement. The lender decides, and there is no guarantee.",
  },
  {
    q: "Do I need the lender's permission to sell?",
    a: "Not when the sale pays the loan off in full. You do need the lender's approval for a short sale, where the price is less than what you owe.",
  },
  {
    q: "How much do I keep if I sell before the trustee sale?",
    a: "The sale price, minus the loan payoff, any other liens and your normal seller closing costs. Get the payoff in writing and add up every lien before you choose how to sell.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium. FALCO does not buy property. Licensed Tennessee real estate and auction firms run every sale.",
  },
]

export default function SellHouseInForeclosureGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-12-25"
        dateModified="2026-12-25"
        breadcrumbName="Selling a House in Foreclosure"
      />
      <GuideShell
        answer={ANSWER}
        earlyCta={{ label: "Get your numbers: free 15-minute call", href: "/homeowners" }}
        eyebrow="Foreclosure guide"
        title={
          <>
            Can you{" "}
            <span className="text-[var(--mocha)]">sell a house in foreclosure</span>{" "}
            in Tennessee?
          </>
        }
        standfirst={
          <>
            Yes, and for an owner with equity it is usually the option that
            keeps the most money. Here is how a sale works once the
            foreclosure has started, what the deadline really is, and how to
            work out what you would walk away with.
          </>
        }
        updated="December 2026"
      >
        <GuideSection title="Yes, and the deadline is the trustee sale date">
          <p>
            A foreclosure notice does not take the house out of your hands.
            Until the trustee sale happens, you can still sell. What the
            notice changes is the deadline.
          </p>
          <p>
            Two rules set the pace. Federal rules generally bar a servicer
            from making the first foreclosure notice or filing until the loan
            is more than 120 days delinquent.
            <Cite href={src(2)} n={2} /> After that, Tennessee requires the
            first newspaper notice of the sale to run at least 20 days before
            the sale date.
            <Cite href={src(1)} n={1} /> Many sales are set further out than
            that minimum, so check the date in your own notice.
          </p>
          <GuideKey>
            The date in your notice is the deadline. The loan has to be paid
            off before that date, or the lender has to agree to move it.
          </GuideKey>
        </GuideSection>

        <GuideSection id="payoff" title="Step 1: Get the payoff in writing">
          <p>
            Ask your servicer for two numbers in writing: a{" "}
            <strong>payoff statement</strong> (everything needed to pay the
            loan off as of a date) and a{" "}
            <strong>reinstatement quote</strong> (the past-due amount plus
            fees to bring the loan current). In most cases federal rules
            require an accurate payoff statement within seven business days
            of a written request. When a loan is in foreclosure the rule
            allows a reasonable time instead, so ask the day you decide.
            <Cite href={src(3)} n={3} />
          </p>
        </GuideSection>

        <GuideSection id="equity" title="Step 2: Find out if the house clears the loan">
          <p>
            Take what the house would realistically sell for and subtract the
            payoff, any other liens (a second mortgage, judgment liens, back
            taxes) and normal seller closing costs.
          </p>
          <ul>
            <li>
              <strong>If there is money left:</strong> that is your equity,
              and a sale before the trustee sale is how you keep it.
            </li>
            <li>
              <strong>If the number is negative:</strong> a sale needs the
              lender to accept less than it is owed. That is a short sale,
              and it needs the lender&apos;s approval. See{" "}
              <Link href="/guides/short-sale-vs-auction">
                short sale vs. selling before the sale
              </Link>
              .
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="ways-to-sell" title="Step 3: Choose how to sell">
          <GuideNote label="A listing priced to sell">
            Often the most money if the house shows well and the trustee sale
            is far enough out to find a buyer and close. See{" "}
            <Link href="/guides/sell-house-fast-tennessee">
              the honest options for selling fast
            </Link>
            .
          </GuideNote>
          <GuideNote label="A cash buyer or wholesaler">
            The fastest, and the people who will call you once the notice is
            published. Most of those offers start from about 70% of the
            fixed-up value, minus repairs. See{" "}
            <Link href="/guides/wholesaler-economics">
              how a wholesaler prices your house
            </Link>
            . Since 2025, Tennessee requires anyone wholesaling your contract
            to tell you so in writing before you sign.
            <Cite href={src(4)} n={4} />
          </GuideNote>
          <GuideNote label="A marketed auction">
            A sale date set ahead of the trustee sale, with buyers competing
            in the open instead of one buyer naming a price. In Tennessee an
            auction of real estate has to be run by someone licensed both as
            an auctioneer and as a real estate broker or affiliate broker.
            <Cite href={src(5)} n={5} /> See{" "}
            <Link href="/guides/cash-offer-vs-auction">
              cash offer vs. marketed auction
            </Link>{" "}
            for the math.
          </GuideNote>
        </GuideSection>

        <GuideSection id="servicer" title="Step 4: Tell the servicer, and ask about the date">
          <p>
            If the trustee sale is close, ask the servicer in writing to
            postpone it and send the signed listing or auction agreement with
            the request. The lender, through the trustee, decides. There is
            no guarantee, but a real sale that would pay the loan in full is
            the strongest reason you can give. See{" "}
            <Link href="/guides/postpone-trustee-sale-tennessee">
              can you postpone a trustee sale in Tennessee
            </Link>
            .
          </p>
        </GuideSection>

        <GuideSection id="closing" title="Step 5: Close before the sale">
          <p>
            At closing, the loan is paid off from the sale proceeds, then any
            other liens and the closing costs. What is left is yours. Once
            the loan is paid in full there is nothing left to foreclose.
          </p>
        </GuideSection>

        <GuideSection id="keep-the-home" title="If you would rather keep the home">
          <p>
            Selling is one way out, not the only one. A HUD-approved housing
            counselor can help you apply to your servicer for a loan
            modification or repayment plan, for free.
            <Cite href={src(6)} n={6} /> For a loan on your main home, if the
            servicer receives a complete application more than 37 days before
            the sale, it generally cannot hold the sale until it has decided
            on the application. Some small servicers are exempt from that
            rule.
            <Cite href={src(2)} n={2} /> An attorney can tell you whether
            bankruptcy fits your situation.
          </p>
          <GuideNote label="Be careful who you pay">
            Be careful of anyone who charges upfront to save your home. FALCO
            only helps with the sale. A free counselor or an attorney can
            help with the rest.
          </GuideNote>
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the
            winning bid, and FALCO is paid from that premium. We will show
            you what a sale would likely leave you before you decide
            anything.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/notice-of-trustee-sale-tennessee", label: "Notice of trustee sale: what it means and what to do" },
            { href: "/guides/tennessee-foreclosure-process", label: "Tennessee foreclosure laws and process" },
            { href: "/guides/postpone-trustee-sale-tennessee", label: "Can you postpone a trustee sale in Tennessee?" },
            { href: "/foreclosure", label: "Trustee sale details for your county" },
          ]}
        />
      </GuideShell>
    </>
  )
}
