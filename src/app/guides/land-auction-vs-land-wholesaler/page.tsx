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

const SLUG = "land-auction-vs-land-wholesaler"
const HEADLINE = "Land: Auction or Land Wholesaler?"
const DESCRIPTION =
  "Got a cash offer letter for your Tennessee land? How land wholesale offers work, what Tennessee land is selling for in 2026, selling in tracts at auction, greenbelt rollback taxes, and how to compare the two paths."

const META_TITLE = "Tennessee Land: Auction or Land Wholesaler? | FALCO"
const META_DESCRIPTION =
  "Got a cash offer letter for your Tennessee land? How land wholesale offers work, 2026 land values, selling in tracts, and greenbelt rollback taxes."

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
  { n: 1, label: "USDA National Agricultural Statistics Service, Land Values 2026 Summary (July 31, 2026)", href: "https://release.nass.usda.gov/reports/land0726.pdf" },
  { n: 2, label: "Tennessee SB0909 (2025 Pub. Ch. 72), wholesaling disclosures, bill text", href: "https://www.capitol.tn.gov/Bills/114/Bill/SB0909.pdf" },
  { n: 3, label: "Tennessee Department of Commerce and Insurance, consumer alert on memo of sale scams (Nov. 10, 2026)", href: "https://www.tn.gov/commerce/news/2026/11/10/consumer-alert-predatory-memo-of-sale-scams-hurt-homeowners-ability-to-sell-their-homes.html" },
  { n: 4, label: "Tenn. Code Ann. § 67-5-1008 (greenbelt rollback taxes)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-1008/" },
  { n: 5, label: "Iowa State University Extension, buying and selling farmland", href: "https://www.extension.iastate.edu/AGDM/wholefarm/html/c4-07.html" },
  { n: 6, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Unsolicited cash offers for land are common, and some come from wholesalers who plan to resell your contract. Before you sign, compare the offer per acre with what Tennessee land is bringing: USDA put farm real estate at $6,500 an acre on average in 2026. At auction, land can be offered whole and in tracts so neighbors, hunters and builders all bid. Settle who pays any greenbelt rollback before you sign either way."

const FAQ = [
  {
    q: "Should I take a cash offer letter for my land?",
    a: "Compare it before you decide. Work out the offer per acre and compare it with recent sales near you and with USDA's statewide average of $6,500 an acre for Tennessee farm real estate in 2026. Ask in writing whether the buyer intends to wholesale the contract; Tennessee requires them to disclose it before you sign.",
  },
  {
    q: "Who pays greenbelt rollback taxes when I sell land?",
    a: "Under Tennessee law, the seller is liable unless a written contract says otherwise. If the buyer states in writing at the sale that the land will stay in greenbelt use but does not apply within 90 days, the rollback becomes the buyer's. Put the answer in your contract either way.",
  },
  {
    q: "Is selling land at auction better than selling to a land investor?",
    a: "When the land has several kinds of possible buyers, such as neighbors, hunters, timber buyers or builders, an auction lets them compete, and the land can be offered both whole and in tracts. When there is only one realistic buyer, or the parcel is very small, a direct offer can be just as good.",
  },
  {
    q: "What is a memo of sale and why does it matter for land?",
    a: "Tennessee warned in November 2026 about buyers who record a memorandum of sale against property, which can cloud the title and block a sale to anyone else. Do not sign anything that lets a buyer record against your land before closing without a lawyer's review.",
  },
  {
    q: "What does it cost to auction land through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function LandVsWholesalerGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Land: Auction or Wholesaler?"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "See what your land would likely bring", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction vs. wholesale"
        title="Land: auction or land wholesaler?"
        standfirst={
          <>
            If you own Tennessee land, you have probably gotten a letter: a
            cash offer, no realtor, close in two weeks. Some of those buyers
            keep the land. Some sell your contract to someone else. Here is how
            to tell, what your land is worth, and how an auction compares.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Start with the number per acre">
          <p>
            USDA put Tennessee farm real estate at an average of $6,500 an acre
            in 2026, up 5.7% from 2025, with cropland at $6,400 and pasture at
            $5,910.
            <Cite href={src(1)} n={1} /> Averages blend very different land,
            and road frontage, access, timber and location move the number a
            lot. But if an offer works out to a fraction of what nearby land
            sells for, that gap is the buyer&apos;s profit.
          </p>
        </GuideSection>

        <GuideSection id="wholesale" title="How land wholesale offers work">
          <p>
            A land wholesaler signs a contract to buy your land, then sells
            their interest in that contract to another buyer for more.
            Tennessee requires them to tell you in writing, before you sign,
            that they intend to market the contract, and to give notice of an
            assignment.
            <Cite href={src(2)} n={2} />
          </p>
          <GuideNote label="Tennessee's November 2026 alert">
            The state warned about buyers who record a memorandum of sale
            against property, clouding the title, and said these scammers may
            describe themselves as wholesalers. Its advice: ask clearly whether
            the buyer intends to wholesale, get everything in writing, and see
            a licensed Tennessee attorney if a buyer demands payment to release
            a memo.
            <Cite href={src(3)} n={3} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="auction" title="How a land auction works">
          <ul>
            <li>
              <strong>Every kind of buyer at once.</strong> Neighbors, hunters,
              timber buyers and builders bid against each other on one date.
            </li>
            <li>
              <strong>Whole or in tracts.</strong> The land can be offered both
              ways so the bids decide. Iowa State University Extension notes
              that which method brings the most depends on the bidders.
              <Cite href={src(5)} n={5} />
            </li>
            <li>
              <strong>Licensed and in writing.</strong> A Tennessee land auction
              is run by someone licensed as both an auctioneer and a real
              estate broker.
              <Cite href={src(6)} n={6} />
            </li>
          </ul>
          <p>
            More in{" "}
            <Link href="/guides/land-auction-tennessee">auctioning land in Tennessee</Link>.
          </p>
        </GuideSection>

        <GuideSection id="greenbelt" title="Greenbelt: settle it before you sign">
          <p>
            If the land is in greenbelt, rollback taxes can come due when it
            sells. The seller is liable unless a written contract says
            otherwise; if the buyer says in writing that the land will stay in
            greenbelt but does not apply within 90 days, it becomes the
            buyer&apos;s.
            <Cite href={src(4)} n={4} /> A low cash offer that also leaves you
            with the rollback is worth less than it looks.
          </p>
        </GuideSection>

        <GuideSection id="when-direct" title="When a direct offer is fine">
          <ul>
            <li>A very small or landlocked parcel with one realistic buyer.</li>
            <li>The offer is close to what nearby land actually sells for.</li>
            <li>The buyer is keeping the land and will say so in writing.</li>
          </ul>
          <GuideKey>
            Compare the offer to an auction estimate before you sign. No cost to
            you. The buyer pays a 10% premium on top of the winning bid, and
            FALCO is paid from that premium.
          </GuideKey>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/land-auction-tennessee", label: "Auctioning land in Tennessee" },
            { href: "/guides/auction-vs-wholesaler-tennessee", label: "Auction vs. wholesaler" },
            { href: "/guides/land-commercial-property-wont-sell", label: "Land that won't sell" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the land" },
          ]}
        />
      </GuideShell>
    </>
  )
}
