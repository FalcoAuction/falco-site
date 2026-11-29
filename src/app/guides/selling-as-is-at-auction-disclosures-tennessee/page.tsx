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

const SLUG = "selling-as-is-at-auction-disclosures-tennessee"
const HEADLINE = "Selling As-Is at Auction: What You Still Have to Disclose"
const DESCRIPTION =
  "Tennessee's Residential Property Disclosure Act exempts property sold at public auction, but federal lead-paint rules still apply to older homes. What sellers must disclose at auction, what changes with a listing, and the as-is disclaimer."

const META_TITLE = "Selling a House As-Is at Auction in Tennessee: Disclosure Rules | FALCO"
const META_DESCRIPTION =
  "Tennessee exempts property sold at public auction from its disclosure law, but federal lead-paint rules still apply. What sellers must disclose, and how as-is works."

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
  { n: 1, label: "Tenn. Code Ann. § 66-5-209 (exemptions from the Residential Property Disclosure Act)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-209.html" },
  { n: 2, label: "Tenn. Code Ann. § 66-5-201 (homes covered by the Act)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-201.html" },
  { n: 3, label: "Tenn. Code Ann. § 66-5-202 (disclosure statement or disclaimer)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-202.html" },
  { n: 4, label: "Tenn. Code Ann. § 66-5-203 (timing of delivery)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-203.html" },
  { n: 5, label: "Tenn. Code Ann. § 66-5-204 (limits on owner liability)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-204.html" },
  { n: 6, label: "Tenn. Code Ann. § 66-5-208 (buyer remedies; one-year limit)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-208.html" },
  { n: 7, label: "Tenn. Code Ann. § 66-5-212 (additional disclosures: injection wells, soil tests, moved homes, sinkholes)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-212.html" },
  { n: 8, label: "40 C.F.R. § 745.101 (lead disclosure rule exemptions)", href: "https://www.law.cornell.edu/cfr/text/40/745.101" },
  { n: 9, label: "40 C.F.R. § 745.107 (seller disclosure duties)", href: "https://www.law.cornell.edu/cfr/text/40/745.107" },
  { n: 10, label: "40 C.F.R. § 745.110 (buyer's opportunity to inspect)", href: "https://www.law.cornell.edu/cfr/text/40/745.110" },
  { n: 11, label: "40 C.F.R. § 745.113 (Lead Warning Statement and record keeping)", href: "https://www.law.cornell.edu/cfr/text/40/745.113" },
  { n: 12, label: "EPA and HUD, interpretive guidance on the lead disclosure rule (Part II, Q50, auctions)", href: "https://www.epa.gov/sites/default/files/documents/igd.pdf" },
  { n: 13, label: "42 U.S.C. § 4852d (lead disclosure; treble damages)", href: "https://www.law.cornell.edu/uscode/text/42/4852d" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Tennessee's Residential Property Disclosure Act does not apply to property sold at public auction, so an auction seller does not fill out the state disclosure form. Federal lead-paint rules still apply to homes built before 1978 sold at an auction that is not a foreclosure: the EPA pamphlet, any known lead paint, records, and the warning statement. An exemption from the form is not permission to misstate a problem you know about."

const FAQ = [
  {
    q: "Do I have to give a disclosure form if I sell my house at auction in Tennessee?",
    a: "No. The Tennessee Residential Property Disclosure Act lists property sold at public auction among its exemptions, along with court-ordered and foreclosure transfers and sales by a fiduciary administering an estate, guardianship, conservatorship or trust.",
  },
  {
    q: "Do lead-paint rules apply to an auction sale?",
    a: "For homes built before 1978, yes, unless it is a foreclosure sale. The federal rule's exemptions cover foreclosure sales but not auctions, and EPA and HUD guidance says a seller at an auction not tied to a foreclosure should disclose and allow inspection during the due-diligence period. The buyer can waive the inspection opportunity in writing.",
  },
  {
    q: "What does selling as-is mean?",
    a: "It means you are not promising to fix anything and the buyer accepts the property in its current condition. Outside the exemptions, Tennessee lets an owner give an as-is disclaimer instead of a disclosure statement only if the buyer waives the disclosure.",
  },
  {
    q: "What if I sell with a listing instead of an auction?",
    a: "Then the Act generally applies to homes with one to four units. You give either a disclosure statement of known defects or, if the buyer waives it, a disclaimer, before a purchase contract is accepted. The owner is not liable for errors outside their actual knowledge, and a buyer has one year to sue for damages.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function AsIsDisclosureGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="As-Is Sales and Disclosures"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "Ask about selling as-is", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Selling as-is at auction: what you still have to disclose"
        standfirst={
          <>
            A lot of houses go to auction because they need work the owner
            cannot or will not do. Here is what Tennessee and federal law
            actually require you to tell buyers at an auction, what changes if
            you list instead, and how to handle the problems you know about.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Tennessee's disclosure law does not apply to auctions">
          <p>
            The Tennessee Residential Property Disclosure Act covers sales of
            homes with one to four units.
            <Cite href={src(2)} n={2} /> Its exemptions include any property
            sold at public auction, transfers by court order and foreclosure,
            and transfers by a fiduciary administering an estate,
            guardianship, conservatorship or trust.
            <Cite href={src(1)} n={1} />
          </p>
          <GuideKey>
            At a public auction you do not fill out the state disclosure form.
            Buyers know that, which is why serious auction buyers inspect
            before they bid.
          </GuideKey>
        </GuideSection>

        <GuideSection id="lead" title="Federal lead-paint rules still apply">
          <p>
            For homes built before 1978, the federal lead disclosure rule is
            separate from Tennessee&apos;s Act. Its exemptions cover foreclosure
            sales, not auctions.
            <Cite href={src(8)} n={8} /> EPA and HUD guidance says that at an
            auction not tied to a foreclosure, the seller can disclose and
            allow inspections during the due-diligence period and should
            otherwise comply with the rule.
            <Cite href={src(12)} n={12} />
          </p>
          <ul>
            <li>
              Give buyers the EPA lead pamphlet, disclose any known lead-based
              paint, and provide any records you have.
              <Cite href={src(9)} n={9} />
            </li>
            <li>
              Offer a 10-day opportunity to test for lead, unless both sides
              agree in writing to a different period. A buyer can waive it in
              writing.
              <Cite href={src(10)} n={10} />
            </li>
            <li>
              Include the Lead Warning Statement in the contract and keep
              copies for three years.
              <Cite href={src(11)} n={11} />
            </li>
          </ul>
          <GuideNote label="Why it matters">
            Someone who knowingly violates the federal rule can owe three times
            the buyer&apos;s damages.
            <Cite href={src(13)} n={13} /> The auction firm builds these
            documents into the property information package.
          </GuideNote>
        </GuideSection>

        <GuideSection id="known-problems" title="Problems you know about">
          <p>
            Tennessee also lists specific items owners must disclose, such as
            known sinkholes, exterior injection wells, soil or percolation test
            results, and a home moved to a new foundation.
            <Cite href={src(7)} n={7} /> Those sit in the same part of the code
            the auction exemption applies to, and the statute does not say
            clearly whether they survive at auction.
          </p>
          <GuideKey>
            Being exempt from the form does not make it safe to misstate a
            problem you know about. Tell the auction firm, answer buyer
            questions honestly, and have your attorney review the property
            information before it goes out. Disclosing a known problem up front
            usually costs less at auction than a dispute after it.
          </GuideKey>
        </GuideSection>

        <GuideSection id="listing" title="If you list instead of auctioning">
          <ul>
            <li>
              <strong>Disclosure or disclaimer.</strong> You give a disclosure
              statement of known defects, or an as-is disclaimer, but the
              disclaimer is allowed only if the buyer waives the disclosure.
              <Cite href={src(3)} n={3} />
            </li>
            <li>
              <strong>Timing.</strong> It must be delivered before a purchase
              contract is accepted.
              <Cite href={src(4)} n={4} />
            </li>
            <li>
              <strong>Limits on liability.</strong> The owner is not liable for
              errors outside their actual knowledge or based on information
              from public agencies.
              <Cite href={src(5)} n={5} />
            </li>
            <li>
              <strong>Buyer remedies.</strong> A buyer can sue for actual
              damages within one year, or end the contract before closing.
              <Cite href={src(6)} n={6} />
            </li>
          </ul>
        </GuideSection>

        <GuideSection title="Selling a house that needs work">
          <p>
            An auction is built for houses that need work: buyers price the
            condition in openly, on a set date, instead of renegotiating after
            an inspection. See{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house in Tennessee
            </Link>
            .
          </p>
          <GuideKey>
            No cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources
          sources={SOURCES}
          note="Tennessee Code text was read from FindLaw's copy; confirm against the official code before relying on it. This is general information, not legal advice."
        />

        <GuideRelated
          links={[
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction your house" },
            { href: "/guides/house-not-selling-tennessee", label: "House not selling?" },
            { href: "/guides/how-to-buy-at-real-estate-auction-tennessee", label: "Buying at auction" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
