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

const SLUG = "stop-tax-sale-tennessee"
const HEADLINE = "How to Stop a Tax Sale in Tennessee"
const DESCRIPTION =
  "The ways a Tennessee owner can stop a delinquent property tax sale: paying the suit off in full, selling first and paying from the proceeds, tax relief, bankruptcy, and redemption if the sale has already happened."

const META_TITLE = "How to Stop a Tax Sale in Tennessee: Your Options | FALCO"
const META_DESCRIPTION =
  "Behind on Tennessee property taxes with a sale coming? What ends the tax suit, how much notice you get, selling first, tax relief, and redemption after."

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
  { n: 1, label: "University of Tennessee CTAS, Delinquent Tax Suit", href: "https://www.ctas.tennessee.edu/eli/delinquent-tax-suit" },
  { n: 2, label: "University of Tennessee CTAS, The Tax Sale", href: "https://www.ctas.tennessee.edu/eli/tax-sale" },
  { n: 3, label: "Tenn. Code Ann. § 67-5-2502 (tax sale notice, owner address, attorney fee and costs)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-2502/" },
  { n: 4, label: "Tenn. Code Ann. § 67-5-2010 (interest on delinquent taxes)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-2010/" },
  { n: 5, label: "Tenn. Code Ann. § 67-5-2001 (partial payments)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-2001/" },
  { n: 6, label: "Tennessee Comptroller, Property Tax Relief brochure", href: "https://comptroller.tn.gov/content/dam/cot/pa/documents/tax-relief/TaxReliefBrochure.pdf" },
  { n: 7, label: "Tennessee Comptroller, Property Tax Freeze program", href: "https://comptroller.tn.gov/office-functions/pa/property-taxes/property-tax-programs/property-tax-freeze.html" },
  { n: 8, label: "11 U.S.C. § 362 (automatic stay)", href: "https://www.law.cornell.edu/uscode/text/11/362" },
  { n: 9, label: "Tenn. Code Ann. § 67-5-2701 (redemption)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-2701/" },
  { n: 10, label: "2026 Tenn. Pub. Acts ch. 971 (SB1983), amending the redemption period", href: "https://capitol.tn.gov/Bills/114/Bill/SB1983.pdf" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Paying the delinquent taxes, interest, penalty and court costs in full ends the tax lawsuit for that property, and that is the sure way to stop a Tennessee tax sale. The money can come from you or from selling the property before the sale date. If the sale has already happened, you can still redeem the property within the redemption period."

const FAQ = [
  {
    q: "Can you stop a tax sale in Tennessee by paying the taxes?",
    a: "Yes. The tax suit is dismissed for a property when the taxes due are paid together with interest, penalty and the court costs that have accrued. A partial payment does not do it.",
  },
  {
    q: "How much notice do you get before a tax sale in Tennessee?",
    a: "The sale notice has to be published at least once in a newspaper of general circulation in the county, and the first publication has to be at least 20 days before the sale date. Notice to the owner goes to the address on record with the county assessor of property, so keep that address current.",
  },
  {
    q: "Can I sell my house before the tax sale?",
    a: "Yes. The delinquent taxes are a lien on the property, and they are normally paid off at closing from the sale proceeds, the same way a mortgage is. Paying the taxes, interest and costs in full ends the county's tax lawsuit for that property.",
  },
  {
    q: "Can I get my property back after a Tennessee tax sale?",
    a: "Often, yes, by redeeming it. For sales confirmed on or after July 1, 2026, the redemption period runs from the court's order confirming the sale: one year if the taxes were delinquent three years or less, and 90 days if they were delinquent more than three years. Redeeming costs the taxes, interest, penalties and court costs, plus 12% a year on what the buyer paid.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium. FALCO does not buy property. Licensed Tennessee real estate and auction firms run every sale.",
  },
]

export default function StopTaxSaleGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-12-25"
        dateModified="2026-12-25"
        breadcrumbName="Stopping a Tax Sale"
      />
      <GuideShell
        variant="situation"
        answer={ANSWER}
        earlyCta={{ label: "See what the property would likely bring", href: "/start" }}
        eyebrow="Property tax guide"
        title={
          <>
            How to{" "}
            <span className="text-[var(--mocha)]">stop a tax sale</span> in
            Tennessee
          </>
        }
        standfirst={
          <>
            A tax sale only has to cover the tax bill, not what the property
            is worth, so it is worth a real effort to keep it from happening.
            These are the ways an owner can stop one, in the order most
            owners should check them.
          </>
        }
        updated="December 2026"
      >
        <GuideSection title="First, find out how far along it is">
          <p>
            Tennessee property taxes become delinquent on March 1 after the
            due date, and interest of 1.5% a month is added from then on.
            <Cite href={src(4)} n={4} /> The county then files a lawsuit over
            the unpaid taxes, generally between February 1 and April 1 of the
            following year, and the court orders the property sold.
            <Cite href={src(1)} n={1} />
          </p>
          <p>
            Before a sale, the notice has to be published at least once in a
            newspaper of general circulation in the county, with the first
            publication at least 20 days before the sale date.
            <Cite href={src(3)} n={3} /> Notice to the owner goes to the
            address on record with the county assessor of property, and the
            law makes it the owner&apos;s job to keep that address current.
            <Cite href={src(3)} n={3} />
          </p>
          <GuideKey>
            Call the clerk of the court handling the tax suit and ask two
            things: is a sale date set, and what is the full amount due as of
            a date you name. Those two answers decide which option below
            still fits.
          </GuideKey>
        </GuideSection>

        <GuideSection id="pay" title="Option 1: Pay it off in full">
          <p>
            The tax suit is dismissed for your property, without any court
            order, when the taxes due are paid together with interest,
            penalty and the court costs that have accrued.
            <Cite href={src(1)} n={1} /> That is the one option that depends
            on nobody else saying yes.
          </p>
          <p>
            Expect the total to be more than the tax bills added up. Interest
            grows every month, and once the suit is filed, court costs and an
            attorney&apos;s fee set by the court are added for each parcel.
            <Cite href={src(3)} n={3} /> Ask the county trustee for the
            amount, or the clerk if the suit is already filed, and ask about
            city taxes too if your city collects its own.
          </p>
        </GuideSection>

        <GuideSection id="sell" title="Option 2: Sell before the sale and pay from the proceeds">
          <p>
            You do not need the tax money in hand to pay the taxes.
            Delinquent taxes are a lien on the property, the same way a
            mortgage is. When the property sells, the taxes, interest and
            costs are paid at closing from the proceeds, which ends the tax
            suit for that property, and the rest of the price is yours.
            <Cite href={src(1)} n={1} />
          </p>
          <p>
            That matters because a tax sale opens at the amount owed and has
            little marketing beyond the legal notices. A sale you run finds
            buyers who pay for what the property is worth. If the date is
            close, a marketed auction can be set on a schedule ahead of the
            tax sale. See{" "}
            <Link href="/guides/tennessee-tax-sale-delinquent-property">
              selling a house with delinquent property taxes
            </Link>{" "}
            for how that works.
          </p>
        </GuideSection>

        <GuideSection id="help" title="Option 3: Help paying the taxes">
          <GuideNote label="Tax relief and tax freeze">
            Tennessee&apos;s property tax relief program helps qualifying
            homeowners who are 65 or older, disabled, or disabled veterans
            and their surviving spouses. Applications go through the county
            trustee.
            <Cite href={src(6)} n={6} /> Some counties and cities also offer
            a tax freeze for homeowners 65 and older.
            <Cite href={src(7)} n={7} />
          </GuideNote>
          <GuideNote label="Partial payments have limits">
            A county trustee may accept partial payments, but only if it has
            filed a plan with the Comptroller. A partial payment does not
            release the lien, and the property can still go to tax sale. Once
            the suit is filed, the clerk generally cannot take partial
            payments.
            <Cite href={src(5)} n={5} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="bankruptcy" title="Option 4: Ask an attorney about bankruptcy">
          <p>
            A bankruptcy filing generally triggers an automatic stay that
            pauses lawsuits against the person who filed and acts to enforce
            liens on their property.
            <Cite href={src(8)} n={8} /> How that applies to a county tax
            suit, and whether it makes sense for you, is a question for a
            Tennessee bankruptcy attorney. It has lasting consequences and it
            does not erase the taxes.
          </p>
        </GuideSection>

        <GuideSection id="after" title="If the sale already happened">
          <p>
            Every Tennessee tax sale is subject to the owner&apos;s right of
            redemption.
            <Cite href={src(2)} n={2} /> For sales confirmed on or after July
            1, 2026, you have one year from the order confirming the sale if
            the taxes were delinquent three years or less, and 90 days if
            they were delinquent more than three years.
            <Cite href={src(10)} n={10} />
            <Cite href={src(9)} n={9} /> Redeeming means paying the taxes,
            interest, penalties and court costs, plus 12% a year on what the
            buyer paid.
            <Cite href={src(9)} n={9} />
          </p>
          <p>
            See{" "}
            <Link href="/guides/tennessee-tax-sale-redemption-period">
              the Tennessee tax sale redemption period
            </Link>{" "}
            for each step. If the property sold for more than was owed, see{" "}
            <Link href="/guides/claim-tax-sale-excess-proceeds-tennessee">
              how to claim tax sale excess proceeds
            </Link>
            .
          </p>
          <GuideKey>
            No cost to you. If selling first is the way you pay the taxes,
            the buyer pays a 10% premium on top of the winning bid, and FALCO
            is paid from that premium. We will show you what a sale would
            likely leave you before you decide.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/tennessee-tax-sale-delinquent-property", label: "Selling a house with delinquent property taxes" },
            { href: "/guides/tennessee-tax-sale-redemption-period", label: "The tax sale redemption period" },
            { href: "/guides/claim-tax-sale-excess-proceeds-tennessee", label: "Claiming tax sale excess proceeds" },
            { href: "/start", label: "Tell us about the property" },
          ]}
        />
      </GuideShell>
    </>
  )
}
