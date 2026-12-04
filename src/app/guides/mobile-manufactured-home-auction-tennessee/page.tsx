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

const SLUG = "mobile-manufactured-home-auction-tennessee"
const HEADLINE = "Selling a Mobile or Manufactured Home in Tennessee"
const DESCRIPTION =
  "How to sell a mobile or manufactured home in Tennessee: titled homes versus homes made part of the land, the affidavit of affixation, re-titling, sales tax, retailer licensing, and selling at auction."

const META_TITLE = "Selling a Mobile or Manufactured Home in Tennessee | FALCO"
const META_DESCRIPTION =
  "Selling a manufactured home in Tennessee: titled homes vs. homes made part of the land, the affidavit of affixation, re-titling, sales tax and licensing."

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
  { n: 1, label: "University of Tennessee CTAS, manufactured homes: title or not", href: "https://www.ctas.tennessee.edu/manufactured-homes-title-or-not" },
  { n: 2, label: "Tenn. Code Ann. § 55-3-128 (affidavit of affixation; manufactured home becomes real property)", href: "https://codes.findlaw.com/tn/title-55-motor-and-other-vehicles/tn-code-sect-55-3-128/" },
  { n: 3, label: "Tennessee Department of Revenue, Affidavit of Affixation (RV-F1322101)", href: "https://www.tn.gov/content/dam/tn/revenue/documents/forms/titlereg/f1322101Fillin.pdf" },
  { n: 4, label: "University of Tennessee CTAS, affidavit of affixation", href: "https://www.ctas.tennessee.edu/eli/affidavit-affixation" },
  { n: 5, label: "Tenn. Code Ann. § 55-3-129 (re-titling a manufactured home)", href: "https://codes.findlaw.com/tn/title-55-motor-and-other-vehicles/tn-code-sect-55-3-129/" },
  { n: 6, label: "Tenn. Code Ann. § 67-6-336 (sales tax on used manufactured homes)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-6-336/" },
  { n: 7, label: "Tenn. Code Ann. § 68-126-202 (definitions, including manufactured home retailer)", href: "https://codes.findlaw.com/tn/title-68-health-safety-and-environmental-protection/tn-code-sect-68-126-202/" },
  { n: 8, label: "Tennessee Department of Commerce and Insurance, manufactured home retailer licensing", href: "https://www.tn.gov/commerce/fire/sections-programs/manufactured-housing/retailer.html" },
  { n: 9, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "First find out whether the home is titled or part of the land. A home in a park, or not affixed to land you own, has a title and transfers through the county clerk like a vehicle. A home whose owner recorded an affidavit of affixation and surrendered the title is real property and sells with the land. Selling a used manufactured home is exempt from Tennessee sales tax to the extent sales tax was paid on its first sale."

const FAQ = [
  {
    q: "Is a mobile home real property or personal property in Tennessee?",
    a: "It depends. A manufactured home that is titled, for example one in a mobile home park or on land someone else owns, is treated like a vehicle with a title from the county clerk. When the owner of both the home and the land records an affidavit of affixation and surrenders the title for cancellation, the home becomes real property and is taxed as an improvement to the land.",
  },
  {
    q: "How do I make my manufactured home part of my land?",
    a: "The owner of both the home and the land records an Affidavit of Affixation with the register of deeds, files a copy with the assessor, and surrenders the certificate of title to the Department of Revenue for cancellation. The affidavit confirms, among other things, that the wheels and axles are removed and the home sits on a code-compliant foundation with utilities connected.",
  },
  {
    q: "Can a manufactured home be re-titled after it was made part of the land?",
    a: "Yes. To separate it from the land, for example to sell the home without the lot, the owner applies to the county clerk with an abstract of title, a lien release or statement from each lienholder, and the title fee.",
  },
  {
    q: "Do I pay sales tax when I sell a used manufactured home in Tennessee?",
    a: "Tennessee exempts the sale of a used manufactured home from sales tax to the extent Tennessee sales tax was paid on its first sale.",
  },
  {
    q: "Who can sell my manufactured home at auction?",
    a: "Tennessee licenses manufactured home retailers, and its definition covers anyone in the business of selling used manufactured homes, with an exclusion for owners selling a home they own for their own use. If the home is real property sold with land, the auction must be run by someone licensed as both an auctioneer and a real estate broker or affiliate broker. FALCO routes these sales only to firms that confirm they hold the licenses the sale requires.",
  },
]

export default function ManufacturedHomeGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Mobile and Manufactured Homes"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what the home would likely bring", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Selling a mobile or manufactured home in Tennessee"
        standfirst={
          <>
            Manufactured homes sit in a gray zone between vehicles and houses,
            and the paperwork decides how one sells. Here is how to tell which
            kind you have, how the title works either way, and how to sell it,
            including at auction.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Titled home or part of the land?">
          <GuideNote label="Titled: sells like a vehicle">
            A manufactured home that is not affixed to land, or sits on land
            someone else owns such as a mobile home park, has a certificate of
            title from the county clerk.
            <Cite href={src(1)} n={1} /> It transfers by signing over the
            title, and the buyer titles it at the county clerk.
          </GuideNote>
          <GuideNote label="Affixed: sells as real estate">
            When the owner of the home also owns the land, the home can be made
            part of the real estate. Once that is done it is taxed as real
            property and sells with the land, by deed.
            <Cite href={src(2)} n={2} />
            <Cite href={src(4)} n={4} />
          </GuideNote>
          <GuideKey>
            Check the county clerk&apos;s title records and the register of
            deeds before you set a price. Buyers and lenders will want to know
            which one it is.
          </GuideKey>
        </GuideSection>

        <GuideSection id="affixation" title="The affidavit of affixation">
          <p>
            To make a manufactured home part of the land, the owner of both
            records an Affidavit of Affixation with the register of deeds,
            files a copy with the assessor, and surrenders the title to the
            Department of Revenue for cancellation.
            <Cite href={src(2)} n={2} /> The state&apos;s form has the owner
            confirm that the wheels and axles are removed, the home is on a
            code-compliant foundation, utilities are connected, and it will be
            taxed as an improvement to the land.
            <Cite href={src(3)} n={3} />
          </p>
          <GuideNote label="Going the other way">
            To separate the home from the land again, for example to sell the
            home without the lot, the owner applies to the county clerk with an
            abstract of title, a lien release or statement from each
            lienholder, and the title fee.
            <Cite href={src(5)} n={5} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="park" title="Homes in a mobile home park">
          <p>
            A home on a rented lot sells as a titled home. Read your lot lease
            before you sell: it may say whether a buyer can keep the home on
            the lot and on what terms. A buyer who must move the home will bid
            with the cost of moving in mind.
          </p>
        </GuideSection>

        <GuideSection id="tax" title="Sales tax">
          <p>
            Selling a used manufactured home is exempt from Tennessee sales tax
            to the extent Tennessee sales tax was paid on its first sale.
            <Cite href={src(6)} n={6} />
          </p>
        </GuideSection>

        <GuideSection id="auction" title="Selling at auction">
          <p>
            Tennessee licenses manufactured home retailers, and the definition
            covers anyone in the business of selling used manufactured homes,
            with an exclusion for owners selling a home they own for their own
            use. The definition does not carve out auctioneers.
            <Cite href={src(7)} n={7} />
            <Cite href={src(8)} n={8} /> When the home is real property sold
            with the land, the auction has to be run by someone licensed both
            as an auctioneer and as a real estate broker or affiliate broker.
            <Cite href={src(9)} n={9} />
          </p>
          <GuideKey>
            FALCO routes manufactured homes only to firms that confirm they
            hold the licenses the sale requires. No cost to you. The buyer pays
            a 10% premium on top of the winning bid, and FALCO is paid from
            that premium.
          </GuideKey>
          <p>
            Selling land with the home? See{" "}
            <Link href="/guides/land-auction-tennessee">auctioning land</Link>.
            Inherited the home? See{" "}
            <Link href="/guides/selling-estate-property-tennessee">
              selling estate property
            </Link>
            .
          </p>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources
          sources={SOURCES}
          note="Tennessee Code text was read from FindLaw's copy; confirm against the official code before relying on it. Ask the Department of Commerce and Insurance about retailer licensing for your sale."
        />

        <GuideRelated
          links={[
            { href: "/guides/land-auction-tennessee", label: "Auctioning land" },
            { href: "/guides/sell-vehicles-equipment-boats-aircraft-auction", label: "Titled assets at auction" },
            { href: "/guides/selling-estate-property-tennessee", label: "Selling estate property" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the home" },
          ]}
        />
      </GuideShell>
    </>
  )
}
