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

const SLUG = "inherited-house-auction-vs-wholesaler"
const HEADLINE = "Inherited House: Auction or Wholesaler?"
const DESCRIPTION =
  "Selling an inherited Tennessee house: why estates are different, the executor's duties, family members who need to trust the price, the six-month creditor window, and how a wholesale offer compares with a marketed auction."

const META_TITLE = "Inherited House in Tennessee: Auction or Wholesaler? | FALCO"
const META_DESCRIPTION =
  "Selling an inherited Tennessee house: the executor's duties, heirs who need to trust the price, the six-month creditor window, and auction vs. wholesale."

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
  { n: 1, label: "Tenn. Code Ann. § 30-2-303 (sale of estate personal property; private sales to insiders)", href: "https://law.justia.com/codes/tennessee/title-30/chapter-2/part-3/section-30-2-303/" },
  { n: 2, label: "Tenn. Code Ann. § 30-2-301 (inventory)", href: "https://law.justia.com/codes/tennessee/title-30/chapter-2/part-3/section-30-2-301/" },
  { n: 3, label: "Tenn. Code Ann. § 30-2-408 (heirs' conveyances; buyers and estate creditors)", href: "https://codes.findlaw.com/tn/title-30-administration-of-estates/tn-code-sect-30-2-408/" },
  { n: 4, label: "Tenn. Code Ann. § 31-2-103 (real property vests in heirs or devisees at death)", href: "https://codes.findlaw.com/tn/title-31-descent-and-distribution/tn-code-sect-31-2-103/" },
  { n: 5, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
  { n: 6, label: "Tennessee Department of Commerce and Insurance, consumer alert on memo of sale scams (Nov. 10, 2026)", href: "https://www.tn.gov/commerce/news/2026/11/10/consumer-alert-predatory-memo-of-sale-scams-hurt-homeowners-ability-to-sell-their-homes.html" },
  { n: 7, label: "Tenn. Code Ann. § 30-2-418 (court-ordered sale of real property; appraisal)", href: "https://law.justia.com/codes/tennessee/title-30/chapter-2/part-4/section-30-2-418/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "An inherited house is rarely just a sale; it is a price several family members have to trust and an executor has to account for. A wholesale offer is fast but is set by one buyer, and the heirs never see what the end buyer paid. A marketed auction sets the price in public, which is easier to defend to the family and the court. If the estate has little equity or the house needs major work, the wholesale offer may still be the practical choice."

const FAQ = [
  {
    q: "Should I sell my inherited house to a wholesaler or at auction?",
    a: "If the house has real equity and the heirs need to agree on the price, an auction usually fits better: the price is set by buyers competing in public, and there is a record of every bid. If there is little equity, heavy repairs, or heirs who want it done in days, a wholesale offer can be reasonable. Get both numbers before deciding.",
  },
  {
    q: "Can an executor sell an estate house to a family member or business associate?",
    a: "Tennessee requires court approval, or the written consent of everyone who shares in what is left of the estate, for a private sale of estate personal property to the personal representative, their immediate family or a business associate. A public sale with open bidding avoids that question.",
  },
  {
    q: "Is there a waiting period to sell an inherited house in Tennessee?",
    a: "Heirs can often sell, but for six months after the death, a buyer from the heirs takes the house still exposed to the estate's creditors. After six months with no estate opened, a buyer for value takes free of creditors without a lien unless the buyer knew of the debt. Many buyers and title companies plan around that window.",
  },
  {
    q: "Do wholesalers have to tell heirs they are wholesaling?",
    a: "Yes. Since 2025, Tennessee requires a wholesaler to tell the seller in writing, before the contract is signed, that they intend to market their interest in the contract.",
  },
  {
    q: "What does it cost the estate to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function InheritedHouseGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Inherited House: Auction or Wholesaler?"
      />
      <GuideShell
        variant="situation"
        situation="estate"
        answer={ANSWER}
        earlyCta={{ label: "Get a number the whole family can see", href: "/start?s=estate" }}
        eyebrow="Auction vs. wholesale"
        title="Inherited house: auction or wholesaler?"
        standfirst={
          <>
            Within weeks of a death, the letters start: we buy houses, any
            condition, cash in days. For a grieving family with a house to
            empty, it is tempting. Here is why an inherited house is different
            from any other sale, and how the two paths compare.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Why an estate sale is different">
          <ul>
            <li>
              <strong>Several people have to trust the price.</strong> In
              Tennessee the house usually belongs to the heirs at death, so
              every heir has a stake in the number.
              <Cite href={src(4)} n={4} />
            </li>
            <li>
              <strong>The executor has to account for it.</strong> A personal
              representative files an inventory of the estate and answers to
              the court and the heirs for what each asset brought.
              <Cite href={src(2)} n={2} />
            </li>
            <li>
              <strong>Sales to insiders need sign-off.</strong> A private sale
              of estate property to the executor, their immediate family or a
              business associate needs court approval or the written consent of
              everyone who shares in the rest of the estate.
              <Cite href={src(1)} n={1} />
            </li>
          </ul>
          <GuideKey>
            A public auction answers the question every heir eventually asks:
            did we get a fair price? The bids are the answer, and they are on
            the record.
          </GuideKey>
        </GuideSection>

        <GuideSection id="timing" title="The six-month window">
          <p>
            For six months after the death, a buyer from the heirs takes the
            house still exposed to the estate&apos;s creditors. After six months,
            if no personal representative has qualified, a buyer for value
            takes free of creditors without a lien, unless the buyer actually
            knew of the debt.
            <Cite href={src(3)} n={3} />
          </p>
          <p>
            That matters for any fast offer in the first months: ask whether
            the buyer plans to close inside the window, and talk to the estate
            attorney first. If a court is ordering the sale to pay debts, the
            court considers an appraisal before approving it.
            <Cite href={src(7)} n={7} />
          </p>
        </GuideSection>

        <GuideSection id="wholesale" title="What a wholesale offer looks like for an estate">
          <p>
            A wholesaler signs a contract to buy the house and sells that
            contract to an investor for more. Tennessee requires the wholesaler
            to disclose that in writing before anyone signs.
            <Cite href={src(5)} n={5} /> The heirs see the wholesaler&apos;s
            price, but the law does not require them to be told what the end
            buyer paid.
          </p>
          <GuideNote label="Tennessee's advice">
            The state&apos;s November 2026 consumer alert tells homeowners to ask
            clearly whether a buyer intends to wholesale the property, to get
            everything in writing, and to see a licensed Tennessee attorney if
            a buyer records a memo against the property and demands payment to
            release it.
            <Cite href={src(6)} n={6} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="auction" title="What an auction looks like for an estate">
          <ul>
            <li>One date for the whole family to plan around.</li>
            <li>Buyers bid in public, so the price is visible to every heir.</li>
            <li>
              A licensed firm, a written contract, escrow, and a signed closing
              statement the executor can file with the accounting.
            </li>
            <li>
              The house, vehicles, guns and collections can each go to the firm
              that sells them best. See{" "}
              <Link href="/guides/selling-estate-property-tennessee">
                selling estate property
              </Link>
              .
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="when-wholesale" title="When the wholesale offer makes sense">
          <ul>
            <li>The house has little equity after the mortgage and debts.</li>
            <li>It needs work most buyers will not take on.</li>
            <li>
              The heirs all agree, live far away and value a fast close over
              the last dollar.
            </li>
          </ul>
          <GuideKey>
            Put both numbers in front of every heir before anyone signs. No
            cost to you. The buyer pays a 10% premium on top of the winning
            bid, and FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/selling-estate-property-tennessee", label: "Selling estate property" },
            { href: "/guides/do-you-need-probate-to-sell-a-house-tennessee", label: "Do you need probate to sell?" },
            { href: "/guides/selling-inherited-house-with-siblings-tennessee", label: "Inherited house with siblings" },
            { href: "/start?s=estate", label: "Tell us about the estate" },
          ]}
        />
      </GuideShell>
    </>
  )
}
