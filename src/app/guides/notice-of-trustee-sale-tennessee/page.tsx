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

const SLUG = "notice-of-trustee-sale-tennessee"
const HEADLINE = "Notice of Trustee Sale in Tennessee: What It Means and What to Do"
const DESCRIPTION =
  "What a Tennessee notice of trustee sale is, what it has to say, how and when it has to reach you, and what to do in the days after you get one."

const META_TITLE = "Notice of Trustee Sale in Tennessee: What to Do Next | FALCO"
const META_DESCRIPTION =
  "Got a notice of trustee sale in Tennessee? What it means, what it must say, how it has to reach you, how long you have, and what to do next, in order."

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
  { n: 1, label: "Tenn. Code Ann. § 35-5-101 (publication, online posting, mailed copy and postponement)", href: "https://codes.findlaw.com/tn/title-35-fiduciaries-and-trust-estates/tn-code-sect-35-5-101/" },
  { n: 2, label: "Tenn. Code Ann. § 35-5-104 (what the notice of sale must contain)", href: "https://codes.findlaw.com/tn/title-35-fiduciaries-and-trust-estates/tn-code-sect-35-5-104/" },
  { n: 3, label: "12 C.F.R. § 1026.36(c)(3) (payoff statements)", href: "https://www.law.cornell.edu/cfr/text/12/1026.36" },
  { n: 4, label: "12 C.F.R. § 1024.41 (federal mortgage servicing rules: requests for help before a sale)", href: "https://www.law.cornell.edu/cfr/text/12/1024.41" },
  { n: 5, label: "Consumer Financial Protection Bureau, Find a housing counselor", href: "https://www.consumerfinance.gov/find-a-housing-counselor/" },
  { n: 6, label: "11 U.S.C. § 362 (automatic stay)", href: "https://www.law.cornell.edu/uscode/text/11/362" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "A notice of trustee sale means your lender has scheduled a public auction of your home. In Tennessee it has to be published in a local newspaper at least twice, starting at least 20 days before the sale, posted online for at least 20 days, and mailed to you by registered or certified mail. You can still catch up, apply for help or sell until the sale takes place."

const FAQ = [
  {
    q: "How long after a notice of trustee sale is the sale in Tennessee?",
    a: "The first newspaper notice has to run at least 20 days before the sale date, so the sale can be as soon as 20 days after it. Many are set further out. The exact date, time and place are in the notice.",
  },
  {
    q: "Does a notice of trustee sale have to be mailed to me?",
    a: "Yes. The trustee has to send a copy by registered or certified mail, return receipt requested, on or before the date of the first newspaper notice. It goes to the property address and to your last known mailing address if that is different.",
  },
  {
    q: "Where are trustee sale notices published in Tennessee?",
    a: "In a newspaper published in the county where the sale will be held, at least twice, and online through a third-party posting company for at least 20 continuous days. The notice has to name the website where it is posted.",
  },
  {
    q: "Can I still sell my house after I get a notice of trustee sale?",
    a: "Yes. Until the trustee sale happens, you can still sell. The sale has to pay off the loan before the sale date, or the lender has to agree to postpone.",
  },
  {
    q: "Can a trustee sale be postponed after the notice goes out?",
    a: "Yes, if the lender agrees. A postponed sale can be held on a new date within one year of the original date without new newspaper notices. If it is postponed more than 30 days, the new date has to be mailed to you at least 10 days before it.",
  },
]

export default function NoticeOfTrusteeSaleGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-12-25"
        dateModified="2026-12-25"
        breadcrumbName="Notice of Trustee Sale"
      />
      <GuideShell
        answer={ANSWER}
        earlyCta={{ label: "Get your numbers: free 15-minute call", href: "/homeowners" }}
        eyebrow="Foreclosure guide"
        title={
          <>
            <span className="text-[var(--mocha)]">Notice of trustee sale</span>{" "}
            in Tennessee: what it means and what to do
          </>
        }
        standfirst={
          <>
            The envelope is certified, the language is dense, and there is a
            date in it. Here is what the notice is, what Tennessee law
            requires it to say, and what to do with the time you have, in
            order.
          </>
        }
        updated="December 2026"
      >
        <GuideSection title="What the notice is">
          <p>
            Most Tennessee mortgages are deeds of trust, which let a trustee
            sell the home at a public auction without a court case if the
            loan goes unpaid. The notice of trustee sale is the formal
            announcement of that auction. Tennessee law requires three
            things:
            <Cite href={src(1)} n={1} />
          </p>
          <ul>
            <li>
              <strong>Newspaper:</strong> published at least two times in a
              newspaper in the county where the sale will be held, with the
              first one at least 20 days before the sale.
            </li>
            <li>
              <strong>Online:</strong> posted by a third-party internet
              posting company for at least 20 continuous days.
            </li>
            <li>
              <strong>Mail:</strong> a copy sent to you by registered or
              certified mail, return receipt requested, on or before the date
              of the first newspaper notice. It goes to the property address,
              and to your last known mailing address if that is different.
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="contents" title="What the notice has to say">
          <p>
            The statute lists what the notice must contain:
            <Cite href={src(2)} n={2} />
          </p>
          <ul>
            <li>The names of the parties: the lender&apos;s side and the borrowers, plus other parties with a recorded interest in the property.</li>
            <li>The time and place of the sale.</li>
            <li>
              A description of the property: a reference to the deed book and
              page, and the street address and map and parcel number if
              available.
            </li>
            <li>Certain federal and state tax liens, if there are any.</li>
            <li>The website of the company posting the notice online.</li>
          </ul>
          <GuideKey>
            Find the date, time and place first. Everything else you do is
            measured against that date.
          </GuideKey>
          <p>
            That list does not include what you owe or what it would take to
            catch up. You have to ask the servicer for those numbers.
          </p>
        </GuideSection>

        <GuideSection id="what-to-do" title="What to do, in order">
          <GuideNote label="1. Confirm the date">
            Read the date, time and place in the notice, then check the
            online posting on the website it names. A postponement of five
            days or more has to be posted there too.
          </GuideNote>
          <GuideNote label="2. Ask for your two numbers in writing">
            A reinstatement quote (the past-due amount plus fees to bring the
            loan current) and a payoff statement (everything needed to pay
            the loan off). In most cases federal rules require an accurate
            payoff statement within seven business days of a written request.
            When a loan is in foreclosure the rule allows a reasonable time
            instead, so ask right away.
            <Cite href={src(3)} n={3} />
          </GuideNote>
          <GuideNote label="3. Call a free housing counselor">
            A HUD-approved housing counselor can go over your options and
            help you apply to your servicer for help, at no charge.
            <Cite href={src(5)} n={5} />
          </GuideNote>
          <GuideNote label="4. If you want to keep the home, apply now">
            For a loan on your main home, if the servicer receives a complete
            application for help more than 37 days before the sale, it
            generally cannot hold the sale until it has decided on the
            application. Some small servicers are exempt from that rule.
            <Cite href={src(4)} n={4} /> Because Tennessee&apos;s notice can
            arrive as little as 20 days before the sale, that 37-day line may
            already have passed. Apply anyway, and ask the servicer in
            writing what it will do.
          </GuideNote>
          <GuideNote label="5. If you have equity, look at selling before the sale">
            Until the trustee sale happens, you can still sell. A sale that
            pays off the loan leaves the rest with you. See{" "}
            <Link href="/guides/sell-house-in-foreclosure-tennessee">
              how to sell a house in foreclosure in Tennessee
            </Link>
            .
          </GuideNote>
          <GuideNote label="6. Ask an attorney about bankruptcy">
            Filing bankruptcy generally pauses a trustee sale when the case
            is filed. The pause is limited, or does not arise at all, for
            people who had a prior case dismissed within the past year.
            <Cite href={src(6)} n={6} /> This is a legal decision to make
            with a Tennessee bankruptcy attorney, not a website.
          </GuideNote>
        </GuideSection>

        <GuideSection id="postponed" title="If the sale gets postponed">
          <p>
            A trustee sale can be postponed one or more times. The new date
            is announced at the date, time and place of the scheduled sale,
            and online unless the delay is less than five days. The sale can
            then go forward on the new date, within one year of the original
            date, without new newspaper notices. If it is postponed more than
            30 days, notice of the new date has to be mailed to you at least
            10 days before it.
            <Cite href={src(1)} n={1} />
          </p>
          <p>
            The lender, through the trustee, decides whether to postpone. See{" "}
            <Link href="/guides/postpone-trustee-sale-tennessee">
              can you postpone a trustee sale in Tennessee
            </Link>{" "}
            for what moves that decision.
          </p>
          <GuideKey>
            No cost to you. If selling before the sale is on the table, we
            will show you what it would likely leave you. The buyer pays a
            10% premium on top of the winning bid, and FALCO is paid from
            that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/sell-house-in-foreclosure-tennessee", label: "Can you sell a house in foreclosure in Tennessee?" },
            { href: "/guides/tennessee-foreclosure-process", label: "Tennessee foreclosure laws and process" },
            { href: "/guides/postpone-trustee-sale-tennessee", label: "Can you postpone a trustee sale in Tennessee?" },
            { href: "/foreclosure", label: "Where notices run in your county" },
          ]}
        />
      </GuideShell>
    </>
  )
}
