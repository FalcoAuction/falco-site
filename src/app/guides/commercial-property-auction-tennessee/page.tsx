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

const SLUG = "commercial-property-auction-tennessee"
const HEADLINE = "Selling Commercial Property at Auction in Tennessee"
const DESCRIPTION =
  "How commercial real estate sells at auction in Tennessee: 1031 exchange deadlines for sellers and buyers, environmental due diligence and the CERCLA all appropriate inquiries rule, leases and tenants, and licensing."

const META_TITLE = "Commercial Property Auctions in Tennessee | FALCO"
const META_DESCRIPTION =
  "Commercial real estate at auction in Tennessee: 1031 exchange deadlines, environmental due diligence, leases and tenants, and who can run the sale."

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
  { n: 1, label: "26 U.S.C. § 1031 (like-kind exchanges of real property)", href: "https://www.law.cornell.edu/uscode/text/26/1031" },
  { n: 2, label: "IRS, like-kind exchanges now limited to real property (IR-2018-227)", href: "https://www.irs.gov/newsroom/like-kind-exchanges-now-limited-to-real-property" },
  { n: 3, label: "26 C.F.R. § 1.1031(k)-1 (deferred exchanges; qualified intermediaries)", href: "https://www.law.cornell.edu/cfr/text/26/1.1031(k)-1" },
  { n: 4, label: "IRS, About Form 8824", href: "https://www.irs.gov/forms-pubs/about-form-8824" },
  { n: 5, label: "42 U.S.C. § 9601 (CERCLA definitions: innocent landowner, bona fide prospective purchaser)", href: "https://www.law.cornell.edu/uscode/text/42/9601" },
  { n: 6, label: "EPA, Brownfields all appropriate inquiries", href: "https://www.epa.gov/brownfields/brownfields-all-appropriate-inquiries" },
  { n: 7, label: "40 C.F.R. § 312.20 (timing of all appropriate inquiries)", href: "https://www.law.cornell.edu/cfr/text/40/312.20" },
  { n: 8, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Commercial property auctions draw investors who underwrite fast, so the sale goes best when the leases, numbers and environmental reports are ready before bidding. If you or the buyer are doing a 1031 exchange, the replacement property has to be identified within 45 days and received within 180 days of the transfer. Buyers who want CERCLA protection need all appropriate inquiries done within a year before they buy."

const FAQ = [
  {
    q: "Can I do a 1031 exchange if I sell commercial property at auction?",
    a: "A 1031 exchange depends on the transfer and the deadlines, not on how the buyer was found. Since 2018, only real property held for business or investment qualifies. You must identify replacement property within 45 days of transferring the old property and receive it within 180 days or by your tax return due date, if earlier. Most sellers use a qualified intermediary, and the exchange is reported on IRS Form 8824. Talk to your tax adviser before the auction.",
  },
  {
    q: "What environmental due diligence do commercial buyers need?",
    a: "Buyers who want the CERCLA innocent landowner or bona fide prospective purchaser defenses must make all appropriate inquiries before buying. EPA says the ASTM E1527-21 Phase I standard may be used to comply. The inquiry must be done within one year before acquisition, with certain parts updated within 180 days.",
  },
  {
    q: "What happens to the tenants when commercial property sells?",
    a: "The leases control. Buyers will want copies of every lease, a rent roll, and the operating numbers before they bid, and the auction terms should say how rents, deposits and expenses are prorated at closing.",
  },
  {
    q: "Who can auction commercial real estate in Tennessee?",
    a: "Tennessee requires anyone conducting an auction of real property to be licensed both as an auctioneer and as a real estate broker or affiliate broker.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function CommercialAuctionGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Commercial Property at Auction"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "Get a read on your property", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Selling commercial property at auction in Tennessee"
        standfirst={
          <>
            A vacant retail building, a small industrial site, a mixed-use
            property with tenants. Commercial buyers are investors, and they
            decide on numbers and paperwork. Here is what they need, the tax
            and environmental rules that shape the deal, and how an auction
            puts the property in front of them on one date.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Why commercial property suits an auction">
          <p>
            Commercial buyers are few and specific, and the right one may not be
            watching the listings the month you list. An auction gives them a
            date, the documents up front, and other bidders to compete with.
            For a property that has sat, or one that is hard to price, the
            bidding sets the number.
          </p>
        </GuideSection>

        <GuideSection id="1031" title="1031 exchanges: the clock, for sellers and buyers">
          <p>
            Since 2018, like-kind exchange treatment applies only to real
            property held for business or investment.
            <Cite href={src(1)} n={1} />
            <Cite href={src(2)} n={2} />
          </p>
          <ul>
            <li>
              <strong>45 days</strong> after transferring the old property to
              identify the replacement.
            </li>
            <li>
              <strong>180 days</strong>, or the tax return due date with
              extensions if earlier, to receive it.
              <Cite href={src(1)} n={1} />
            </li>
            <li>
              <strong>A qualified intermediary</strong> holds the money under a
              written agreement that bars the taxpayer from receiving it before
              the exchange ends.
              <Cite href={src(3)} n={3} />
            </li>
            <li>
              The exchange is reported on <strong>IRS Form 8824</strong>.
              <Cite href={src(4)} n={4} />
            </li>
          </ul>
          <GuideKey>
            An auction gives exchange buyers and sellers something a listing
            does not: a known sale date to plan the 45 and 180 days around.
            Line up your intermediary before the auction, not after.
          </GuideKey>
        </GuideSection>

        <GuideSection id="environmental" title="Environmental due diligence">
          <p>
            Federal environmental law can make a property owner responsible for
            contamination they did not cause. A buyer who wants the innocent
            landowner or bona fide prospective purchaser defense has to make all
            appropriate inquiries before buying.
            <Cite href={src(5)} n={5} /> EPA says the ASTM E1527-21 Phase I
            standard may be used to comply.
            <Cite href={src(6)} n={6} />
          </p>
          <GuideNote label="Timing matters at auction">
            The inquiry must be done within one year before the acquisition,
            and interviews, lien searches, records review, the site visit and
            the environmental professional&apos;s declaration must be done or
            updated within 180 days before it.
            <Cite href={src(7)} n={7} /> A recent Phase I posted with the
            auction materials lets more buyers bid with confidence.
          </GuideNote>
        </GuideSection>

        <GuideSection id="package" title="What commercial bidders want before auction day">
          <ul>
            <li>Every lease, with amendments, and a current rent roll</li>
            <li>Operating income and expenses for recent years</li>
            <li>A survey, zoning, permits and any code notices</li>
            <li>Environmental reports, including any Phase I</li>
            <li>Loan payoff and liens, so the net is clear</li>
          </ul>
          <p>
            The auction terms should also spell out how rents, deposits and
            expenses are prorated at closing.
          </p>
        </GuideSection>

        <GuideSection id="who" title="Who runs the sale">
          <p>
            Commercial real estate is real property, so in Tennessee the auction
            must be run by someone licensed both as an auctioneer and as a real
            estate broker or affiliate broker.
            <Cite href={src(8)} n={8} /> FALCO routes the property to the
            licensed firm whose investor buyers fit it. For land and commercial
            property that has sat on the market, see{" "}
            <Link href="/guides/land-commercial-property-wont-sell">
              land or commercial property that won&apos;t sell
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
          note="Tax and environmental rules are summarized, not applied to your facts. Talk to your tax adviser about a 1031 exchange and an environmental professional about due diligence."
        />

        <GuideRelated
          links={[
            { href: "/guides/land-commercial-property-wont-sell", label: "Land or commercial that won't sell" },
            { href: "/guides/sell-rental-property-with-tenants-auction-tennessee", label: "Selling with tenants in place" },
            { href: "/guides/business-liquidation-tennessee", label: "Liquidating a closing business" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the property" },
          ]}
        />
      </GuideShell>
    </>
  )
}
