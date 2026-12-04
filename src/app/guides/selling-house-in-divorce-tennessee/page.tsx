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

const SLUG = "selling-house-in-divorce-tennessee"
const HEADLINE = "Selling the House in a Tennessee Divorce"
const DESCRIPTION =
  "How the marital home is handled in a Tennessee divorce: marital vs. separate property, the automatic injunction once a divorce is filed, settlement agreements, court-ordered sales, and selling when spouses do not agree."

const META_TITLE = "Selling the House in a Tennessee Divorce | FALCO"
const META_DESCRIPTION =
  "The marital home in a Tennessee divorce: the automatic injunction, settlement agreements, court-ordered sales, and selling when spouses do not agree."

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
  { n: 1, label: "Tenn. Code Ann. § 36-4-121 (division of marital property; court may order a sale)", href: "https://codes.findlaw.com/tn/title-36-domestic-relations/tn-code-sect-36-4-121/" },
  { n: 2, label: "Tenn. Code Ann. § 36-4-106 (automatic injunction on marital property)", href: "https://codes.findlaw.com/tn/title-36-domestic-relations/tn-code-sect-36-4-106/" },
  { n: 3, label: "Tenn. Code Ann. § 36-4-103 (irreconcilable differences; property settlement agreement)", href: "https://codes.findlaw.com/tn/title-36-domestic-relations/tn-code-sect-36-4-103/" },
  { n: 4, label: "In re Roos (Bankr. E.D. Tenn. 2018), discussing tenancy by the entirety in Tennessee", href: "https://www.tneb.uscourts.gov/sites/tneb/files/opinions/09-14-2018_roos_17-33815.pdf" },
  { n: 5, label: "Tenn. Code Ann. § 29-27-101 (partition)", href: "https://codes.findlaw.com/tn/title-29-remedies-and-special-proceedings/tn-code-sect-29-27-101/" },
  { n: 6, label: "Tenn. Code Ann. § 26-2-301 (homestead; joint consent of spouses)", href: "https://codes.findlaw.com/tn/title-26-execution/tn-code-sect-26-2-301/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Once a Tennessee divorce is filed and served, an automatic injunction bars either spouse from selling or borrowing against marital property without the other's consent or a court order. Spouses who agree can sell under their marital dissolution agreement. If they cannot agree, the court divides marital property equitably and can award the home to one spouse or order it sold and the proceeds divided."

const FAQ = [
  {
    q: "Can I sell the house during a divorce in Tennessee?",
    a: "Not on your own once the divorce is filed and the other spouse is served. Tennessee's automatic injunction bars both spouses from transferring, borrowing against or disposing of marital property without the other spouse's consent or a court order. With both spouses' written agreement, or a court order, the house can be sold.",
  },
  {
    q: "Who gets the house in a Tennessee divorce?",
    a: "Tennessee courts divide marital property equitably, without regard to fault. The court may award the family home to either spouse, giving special weight to the spouse who has custody of a minor child, or order it sold and the proceeds divided.",
  },
  {
    q: "What if my spouse refuses to sell the house?",
    a: "During the divorce, the court decides: it can award the house to one spouse or order a sale. After a divorce, former spouses who still own a house together can agree to sell, or either one can ask a court to partition the property, which can include ordering a sale.",
  },
  {
    q: "Is the house marital property if one spouse owned it before the marriage?",
    a: "Property owned before the marriage, and gifts and inheritances, are generally separate property, while property acquired during the marriage is marital property. How a particular house is classified can depend on how it was titled and paid for during the marriage, so ask your divorce attorney.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function DivorceGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Selling the House in a Divorce"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "Get one number you can both trust", href: "/start" }}
        eyebrow="Divorce guide"
        title="Selling the house in a Tennessee divorce"
        standfirst={
          <>
            The house is often the largest thing a couple owns and the hardest
            thing to agree on. Here is how Tennessee law treats the marital
            home, what you cannot do once a divorce is filed, and how a sale
            happens whether or not you agree.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Once a divorce is filed: the automatic injunction">
          <p>
            When a divorce is filed in Tennessee and the other spouse is served,
            an automatic injunction takes effect. It bars both spouses from
            transferring, borrowing against, concealing or otherwise disposing
            of marital property without the other spouse&apos;s consent or an
            order of the court, until the final decree or until the court
            changes it.
            <Cite href={src(2)} n={2} />
          </p>
          <GuideKey>
            Do not list or sign anything to sell the house on your own after
            filing. A sale during the divorce needs both spouses&apos; written
            consent or a court order.
          </GuideKey>
        </GuideSection>

        <GuideSection id="division" title="How Tennessee divides the house">
          <p>
            Tennessee courts divide marital property equitably, without regard
            to fault. Property acquired during the marriage is generally
            marital; property owned before the marriage, and gifts and
            inheritances, are generally separate.
            <Cite href={src(1)} n={1} />
          </p>
          <ul>
            <li>
              <strong>Award it to one spouse.</strong> The court may award the
              family home to either spouse, with special weight to the spouse
              who has custody of a minor child.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>Order it sold.</strong> Where it considers a sale
              necessary, the court can order the property sold and the proceeds
              divided.
              <Cite href={src(1)} n={1} />
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="agree" title="If you agree: the marital dissolution agreement">
          <p>
            An uncontested divorce on irreconcilable differences requires a
            written agreement that provides for an equitable settlement of the
            couple&apos;s property.
            <Cite href={src(3)} n={3} /> That agreement can say exactly how the
            house is sold: who chooses the method, the timeline, who pays the
            mortgage until then, and how the proceeds are split.
          </p>
          <GuideNote label="Why an auction often fits a divorce">
            Divorcing spouses rarely trust each other&apos;s number. An auction
            sets the price in the open, on a date both sides agree to, so
            neither spouse has to accept the other&apos;s idea of what the house
            is worth.
          </GuideNote>
        </GuideSection>

        <GuideSection id="after" title="After the divorce, if you still own it together">
          <p>
            Married couples in Tennessee commonly own their home as tenants by
            the entirety, a form of ownership that exists only between spouses.
            <Cite href={src(4)} n={4} /> If former spouses still own a house
            together after the divorce, they can agree to sell, or either one
            can ask a court to partition it, which can include a sale.
            <Cite href={src(5)} n={5} /> See{" "}
            <Link href="/guides/selling-inherited-house-with-siblings-tennessee">
              how partition works
            </Link>
            .
          </p>
          <GuideNote label="The homestead">
            While a couple is married, Tennessee law says the homestead
            exemption cannot be given up or waived without the joint consent
            of both spouses.
            <Cite href={src(6)} n={6} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="next" title="Getting to a sale">
          <p>
            Your divorce attorneys handle the agreement or the court order.
            FALCO handles the number: what the house would likely bring at a
            marketed auction, in writing, for both of you. If the house sells,
            a licensed Tennessee real estate and auction firm runs the sale, and
            the proceeds are split the way your agreement or order says.
          </p>
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources
          sources={SOURCES}
          note="This is general information, not legal advice. How a particular house is classified and divided depends on the facts; talk to a Tennessee divorce attorney."
        />

        <GuideRelated
          links={[
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction your house" },
            { href: "/guides/auction-house-with-mortgage-tennessee", label: "Auctioning with a mortgage" },
            { href: "/guides/selling-inherited-house-with-siblings-tennessee", label: "Partition, explained" },
            { href: "/start", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
