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

const SLUG = "sell-rental-property-with-tenants-auction-tennessee"
const HEADLINE = "Selling a Rental Property With Tenants at Auction"
const DESCRIPTION =
  "How to sell a Tennessee rental property with tenants in place at auction: whether leases survive the sale, security deposits, showing an occupied property, Tennessee landlord-tenant law by county, and what investor buyers want to see."

const META_TITLE = "Selling a Rental Property With Tenants in Tennessee | FALCO"
const META_DESCRIPTION =
  "Selling a Tennessee rental with tenants in place: whether leases survive, security deposits, showings, landlord-tenant law by county, and what investor buyers want."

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
  { n: 1, label: "Harris v. Dobson-Tankard Co., 298 S.W.2d 28 (Tenn. Ct. App. 1956): a buyer takes property subject to an existing lease", href: "https://hallapproved.com/tn/cases/appeals/1956/8336540" },
  { n: 2, label: "Tenn. Code Ann. § 66-28-102 (where the Uniform Residential Landlord and Tenant Act applies)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-28-102.html" },
  { n: 3, label: "Tenn. Code Ann. § 66-28-305 (security deposits on sale of the property)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-28-305.html" },
  { n: 4, label: "Tenn. Code Ann. § 66-28-302 (disclosure of owner and manager)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-28-302.html" },
  { n: 5, label: "Tenn. Code Ann. § 66-28-403 (access, including showings to purchasers)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-28-403.html" },
  { n: 6, label: "Protecting Tenants at Foreclosure Act, 12 U.S.C. § 5220 note", href: "https://www.law.cornell.edu/uscode/text/12/5220" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Yes, you can auction a rental with the tenants in place. As a general rule a buyer takes the property subject to the existing leases, unless a lease says otherwise. In counties covered by Tennessee's landlord-tenant act, you are released from the security deposits once tenants get written notice of the sale and the deposits go to the buyer, and tenants cannot unreasonably refuse showings to buyers. Investor buyers bid on the rent roll, so have the leases ready."

const FAQ = [
  {
    q: "Does a lease end when a rental property is sold in Tennessee?",
    a: "Generally no. Tennessee courts have held that a buyer of occupied property takes it subject to the existing lease. A lease can change that with a clause about what happens on sale, so read the leases before you sell.",
  },
  {
    q: "What happens to the tenants' security deposits when I sell?",
    a: "In counties covered by Tennessee's Uniform Residential Landlord and Tenant Act, the selling landlord is released from liability for events after the sale once the tenant receives written notice of the sale and the deposit is transferred to the buyer.",
  },
  {
    q: "Does the Tennessee landlord-tenant act apply in my county?",
    a: "It applies only in counties with a population over 75,000 in the 2010 federal census, which includes the largest counties such as Davidson, Shelby, Knox, Hamilton, Rutherford and Williamson. Elsewhere, the lease and other Tennessee law govern.",
  },
  {
    q: "Can my tenants refuse to let buyers see the property?",
    a: "Under the landlord-tenant act, a tenant may not unreasonably withhold consent for the landlord to show the unit to prospective or actual purchasers. Coordinate showings with reasonable notice and in line with your lease.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function RentalWithTenantsGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Rental Property With Tenants"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what your rental would likely bring", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Selling a rental property with tenants at auction"
        standfirst={
          <>
            Tired landlords, inherited rentals, a portfolio that has to be
            unwound. Occupied property sells to a different buyer than a
            vacant house: an investor who buys the income. Here is how the
            leases, deposits and showings work in Tennessee, and how to put the
            property in front of the buyers who pay for rent.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="The leases usually go with the property">
          <p>
            As a general rule, a buyer of occupied property takes it subject to
            the existing lease.
            <Cite href={src(1)} n={1} /> A lease can say something different
            about what happens on a sale, so read every lease before the
            auction contract is signed.
          </p>
          <GuideKey>
            For most investor buyers, existing tenants are a feature: income
            from day one. Selling occupied is often simpler than emptying the
            property first.
          </GuideKey>
        </GuideSection>

        <GuideSection id="urlta" title="Which landlord-tenant rules apply">
          <p>
            Tennessee&apos;s Uniform Residential Landlord and Tenant Act applies
            only in counties with a population over 75,000 in the 2010 federal
            census.
            <Cite href={src(2)} n={2} /> That includes the largest counties,
            such as Davidson, Shelby, Knox, Hamilton, Rutherford and
            Williamson. In other counties, the lease and other Tennessee law
            govern.
          </p>
        </GuideSection>

        <GuideSection id="deposits" title="Security deposits">
          <p>
            Where the Act applies, the selling landlord is released from
            liability for later events once the tenant gets written notice of
            the sale and the security deposit is transferred to the buyer.
            <Cite href={src(3)} n={3} />
          </p>
          <GuideNote label="Keep the paperwork straight">
            The Act also requires the owner and manager information given to
            tenants to be kept current, and it binds any successor owner.
            <Cite href={src(4)} n={4} /> Hand the buyer a deposit ledger, and
            make sure tenants learn in writing who the new owner is and where
            to pay rent.
          </GuideNote>
        </GuideSection>

        <GuideSection id="showings" title="Showing an occupied property">
          <p>
            Under the Act, a tenant may not unreasonably withhold consent for
            the landlord to show the unit to prospective or actual purchasers.
            <Cite href={src(5)} n={5} /> Auctions help here: instead of months
            of scattered showings, buyers see the property at a few scheduled
            open houses before a set sale date.
          </p>
        </GuideSection>

        <GuideSection id="package" title="What investor buyers want to see">
          <ul>
            <li>Copies of every lease, with start and end dates</li>
            <li>A rent roll: rents, what is current and what is behind</li>
            <li>Security deposits held for each tenant</li>
            <li>Taxes, insurance, utilities paid by the owner, and recent repairs</li>
            <li>Any known problems or code notices</li>
          </ul>
          <p>
            Buyers price uncertainty. A clean package brings more bidders and
            stronger bids.
          </p>
        </GuideSection>

        <GuideSection id="foreclosure" title="If the rental is facing foreclosure">
          <p>
            A separate federal law protects tenants when a property is sold
            through foreclosure, including a 90-day notice to vacate and, in
            many cases, the right to finish the lease.
            <Cite href={src(6)} n={6} /> Selling before the sale keeps more of
            your equity; see{" "}
            <Link href="/guides/tennessee-foreclosure-process">
              the Tennessee foreclosure process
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
          note="Tennessee Code text was read from FindLaw's copy; the 1956 lease case was read on a secondary case-law site. This is general information, not legal advice."
        />

        <GuideRelated
          links={[
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How a Tennessee real estate auction runs" },
            { href: "/guides/auction-house-with-mortgage-tennessee", label: "Auctioning with a mortgage" },
            { href: "/guides/land-commercial-property-wont-sell", label: "Commercial property that won't sell" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the property" },
          ]}
        />
      </GuideShell>
    </>
  )
}
