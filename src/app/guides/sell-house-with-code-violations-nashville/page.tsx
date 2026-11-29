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

const SLUG = "sell-house-with-code-violations-nashville"
const HEADLINE = "Selling a House With Code Violations in Nashville"
const DESCRIPTION =
  "How Metro Nashville enforces property standards, what Environmental Court can do, how repair and demolition costs become liens, and how to sell a house with open code violations, including at auction."

const META_TITLE = "Selling a House With Code Violations in Nashville | FALCO"
const META_DESCRIPTION =
  "How Metro Codes and Environmental Court work, how repair and demolition costs become liens, and how to sell a Nashville house with open code violations."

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
  { n: 1, label: "Metro Nashville Codes, code violation process", href: "https://www.nashville.gov/departments/codes/property-standards/code-enforcement/codes-violation-process" },
  { n: 2, label: "Metro Nashville Codes, Environmental Court", href: "https://www.nashville.gov/departments/codes/property-standards/environmental-court" },
  { n: 3, label: "Metro Nashville Codes, code violation types", href: "https://nashville.gov/departments/codes/property-standards/code-enforcement/codes-violation-types" },
  { n: 4, label: "Metro Ordinance BL2001-585 (property standards, Metro Code chapter 16.24, as adopted in 2001)", href: "https://legisarchive.nashville.gov/mc/ordinances/term_1999_2003/sbl2001_585.htm" },
  { n: 5, label: "Tenn. Code Ann. § 13-21-103 (unfit dwellings; repair, vacate or demolish; cost as a lien)", href: "https://codes.findlaw.com/tn/title-13-public-planning-and-housing/tn-code-sect-13-21-103/" },
  { n: 6, label: "Tenn. Code Ann. § 66-5-210 (residential property disclosure form)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-210/" },
  { n: 7, label: "Tenn. Code Ann. § 66-5-209 (disclosure act exemptions, including public auctions)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-5-209/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Yes, you can sell a Nashville house with open code violations. Metro Codes sends an abatement notice first; if the work does not get done, the case can go to Environmental Court, which can fine up to $50 a day per violation. In serious cases Metro can order repair or demolition and the cost can become a lien. Selling, especially at auction to buyers who price the work in, often stops the clock before those costs pile up."

const FAQ = [
  {
    q: "Can I sell a house with code violations in Nashville?",
    a: "Yes. We found nothing in Metro's published process that stops an owner from selling a house with open code violations. Buyers will price the needed work into their offers, and a buyer who takes the house takes on fixing it. Get your case number and current status from Metro Codes before you sell.",
  },
  {
    q: "What happens in Davidson County Environmental Court?",
    a: "If an owner does not make enough progress after an abatement notice, Metro Codes can issue a citation or civil warrant. Environmental Court can impose fines of up to $50 a day per violation, and owners must appear even if they fixed the problem first. Check your warrant for the hearing date and place.",
  },
  {
    q: "Can Metro demolish my house and put a lien on it?",
    a: "In serious cases, yes, though Metro says it is rare. Under Metro's property standards ordinance as adopted in 2001, repair or demolition costs can become a lien once filed with the Register of Deeds. Tennessee's unfit dwellings statute similarly makes those costs a lien second only to property taxes.",
  },
  {
    q: "Do I have to disclose code violations when I sell?",
    a: "With a regular listing, Tennessee's disclosure form asks whether there are any notices of abatement or citations against the property. Property sold at public auction is exempt from that form, but answer buyer questions honestly; being exempt from the form is not permission to misstate a known problem.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function CodeViolationsGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Code Violations in Nashville"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what the house would bring as-is", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Selling a house with code violations in Nashville"
        standfirst={
          <>
            A notice from Metro Codes, a citation, a court date. When a house
            needs more work than you can do, the violations keep adding up.
            Here is how Nashville&apos;s process works, what it can cost, and how
            to sell the house before it costs more.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="How Metro Codes enforcement works">
          <ol>
            <li>
              <strong>Inspection and notice.</strong> After a complaint, Metro
              Codes usually inspects within one to five business days and sends
              an abatement notice describing what has to be fixed.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>Time to fix.</strong> Metro does not publish one fixed
              deadline. Simple problems like tall grass get a short window, and
              dilapidated housing gets longer.
              <Cite href={src(1)} n={1} />
              <Cite href={src(3)} n={3} />
            </li>
            <li>
              <strong>Citation or warrant.</strong> If the owner does not make
              enough progress, Codes can issue a citation or have a civil
              warrant served.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>Environmental Court.</strong> The court can fine up to $50
              a day per violation. Owners have to appear even if they fixed the
              problem first, and they owe court costs.
              <Cite href={src(2)} n={2} /> Check your warrant for the hearing
              date and place.
            </li>
          </ol>
        </GuideSection>

        <GuideSection id="liens" title="When repair or demolition costs become a lien">
          <p>
            Metro says demolition orders and liens are rare, but they happen.
            <Cite href={src(1)} n={1} /> Under Metro&apos;s property standards
            ordinance as adopted in 2001, Metro orders repair when the work
            costs no more than half the assessed value, and removal or
            demolition above that. Repair or demolition costs become a lien
            once filed with the Davidson County Register of Deeds, collected
            like property taxes.
            <Cite href={src(4)} n={4} /> Check the current code for your case.
          </p>
          <GuideNote label="State law works the same way">
            Tennessee&apos;s unfit dwellings statute lets local officials order a
            building repaired, vacated or demolished, and makes the cost a lien
            on the property second only to tax liens.
            <Cite href={src(5)} n={5} />
          </GuideNote>
          <GuideKey>
            A lien comes out of the sale price at closing, and fines and court
            costs keep running while the case is open. Every month you wait can
            make the house worth less to you.
          </GuideKey>
        </GuideSection>

        <GuideSection id="options" title="Your options">
          <GuideNote label="Fix it, then sell">
            Best when the work is modest and you have the money and time.
          </GuideNote>
          <GuideNote label="Sell as-is">
            Buyers who renovate houses price the work in and take on the fix.
            The question is whether you sell to the first one who calls or to
            several who compete.
          </GuideNote>
          <GuideNote label="Auction it">
            A set date and buyers who bid against each other, with the
            condition priced in openly instead of renegotiated after an
            inspection. See{" "}
            <Link href="/guides/how-to-auction-your-house-tennessee">
              how to auction your house in Tennessee
            </Link>
            .
          </GuideNote>
        </GuideSection>

        <GuideSection id="disclosure" title="Telling buyers about the violations">
          <p>
            With a regular listing, Tennessee&apos;s disclosure form asks whether
            there are any notices of abatement or citations against the
            property, and about zoning violations and work done without
            permits.
            <Cite href={src(6)} n={6} /> Property sold at public auction is
            exempt from that form.
            <Cite href={src(7)} n={7} /> Either way, give buyers the case
            number and status. Buyers bid more confidently on a problem they
            can see than on one they suspect. More in{" "}
            <Link href="/guides/selling-as-is-at-auction-disclosures-tennessee">
              selling as-is at auction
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
          note="Metro Code chapter 16.24 details are from the 2001 ordinance that rewrote it; section numbers and wording may have changed since. Confirm the status of your case with Metro Codes."
        />

        <GuideRelated
          links={[
            { href: "/guides/selling-as-is-at-auction-disclosures-tennessee", label: "Selling as-is at auction" },
            { href: "/guides/house-not-selling-tennessee", label: "House not selling?" },
            { href: "/guides/auction-house-with-mortgage-tennessee", label: "Auctioning with a mortgage" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
