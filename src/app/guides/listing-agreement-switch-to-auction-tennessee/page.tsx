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

const SLUG = "listing-agreement-switch-to-auction-tennessee"
const HEADLINE = "Your Agent Can't Sell It: Moving From a Listing to an Auction"
const DESCRIPTION =
  "What a Tennessee listing agreement allows when your house has not sold: the required end date, early release, the carry-over period, and how to move to an auction with your agent instead of around them."

const META_TITLE = "Agent Can't Sell Your House? Moving to Auction in Tennessee | FALCO"
const META_DESCRIPTION =
  "Your Tennessee listing agreement, the end date, early release, the carry-over period, and how to move to an auction with your agent instead of around them."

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
  { n: 1, label: "Tenn. Code Ann. § 62-13-312 (definite termination date; copies to signers; inducing a breach of contract)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-13-312/" },
  { n: 2, label: "Tenn. Code Ann. § 62-13-401 (agency requires a written agreement)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-13-401/" },
  { n: 3, label: "Tenn. Code Ann. § 62-13-404 (a broker's duties to the client)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-13-404/" },
  { n: 4, label: "National Association of Realtors, what the settlement means for buyers and sellers", href: "https://www.nar.realtor/the-facts/what-the-nar-settlement-means-for-home-buyers-and-sellers" },
  { n: 5, label: "Tenn. Code Ann. § 62-19-102 (auctions of real property require auctioneer and broker licenses)", href: "https://codes.findlaw.com/tn/title-62-professions-businesses-and-trades/tn-code-sect-62-19-102/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "Read your listing agreement first. Tennessee requires every listing to have a definite end date, and most are exclusive, so until it ends the broker usually earns a commission however the house sells. Your options are to wait for it to expire, ask the broker for a written release, or bring your agent into the auction, where their broker can be paid at closing. Watch for a carry-over period after the listing ends."

const FAQ = [
  {
    q: "Can I cancel my listing agreement in Tennessee?",
    a: "Tennessee law does not give sellers a general right to cancel a listing early; the agreement controls. The standard Tennessee REALTORS listing form lets the listing be released early only with the broker's consent, and the seller may owe marketing costs or an agreed cancellation fee. Ask for a written mutual release.",
  },
  {
    q: "When does my listing agreement end?",
    a: "On the date written in it. Tennessee law treats a listing form with no definite termination date as grounds for discipline against the licensee, so every listing should have one.",
  },
  {
    q: "What is a carry-over or protection period?",
    a: "Many listing agreements include a period after the listing ends during which the broker can still be owed a commission if the house sells to a buyer connected to the listing. On the standard Tennessee REALTORS form the number of days is negotiated, and it does not apply if the house is listed with another broker at the time.",
  },
  {
    q: "Can my agent still be paid if I auction the house?",
    a: "Yes. FALCO works with listing agents: the agent's broker can be paid at closing on a house the agent brings to auction, and the seller still pays no commission. Details are on FALCO's page for real estate agents.",
  },
  {
    q: "Will FALCO ask me to break my listing agreement?",
    a: "No. Tennessee disciplines licensees who induce someone to break a contract to substitute a new one. We work with your agent and your agreement, not around them.",
  },
]

export default function ListingToAuctionGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="From a Listing to an Auction"
      />
      <GuideShell
        variant="situation"
        situation="hard-to-sell"
        answer={ANSWER}
        earlyCta={{ label: "Get a second opinion on your house", href: "/start?s=hard-to-sell" }}
        eyebrow="Auction guide"
        title="Your agent can't sell it: moving from a listing to an auction"
        standfirst={
          <>
            The listing is about to expire, or already has. The price has been
            cut, the showings have dried up, and you are still paying for a
            house you are trying to leave. Here is what your Tennessee listing
            agreement allows, and how to get to an auction without a fight.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="Start with the agreement you signed">
          <p>
            A listing is a contract, and in Tennessee an agency relationship
            with a broker has to be created by a written agreement.
            <Cite href={src(2)} n={2} /> Your broker was required to give you a
            copy when you signed, and the agreement has to state a definite end
            date.
            <Cite href={src(1)} n={1} /> Find three things in it:
          </p>
          <ul>
            <li>
              <strong>The type.</strong> Under an{" "}
              <strong>exclusive right to sell</strong> listing, the most common
              kind, the broker is generally owed a commission no matter who
              finds the buyer during the listing. Exclusive agency and open
              listings work differently.
            </li>
            <li>
              <strong>The end date.</strong>
            </li>
            <li>
              <strong>Any carry-over period</strong> after the end date, and any
              early-cancellation terms.
            </li>
          </ul>
        </GuideSection>

        <GuideSection id="options" title="Three ways to move to an auction">
          <GuideNote label="1. Wait for the listing to expire">
            The cleanest path if the end date is close. Line up the auction
            plan now so you can sign the auction contract the day the listing
            ends.
          </GuideNote>
          <GuideNote label="2. Ask for a written release">
            Tennessee law does not give sellers a general right to cancel a
            listing early; the agreement controls. On the standard Tennessee
            REALTORS listing form, an early release needs the broker&apos;s
            consent, and the seller may owe marketing costs or an agreed
            cancellation fee. A mutual release, signed by both sides, is the
            way to do it.
          </GuideNote>
          <GuideNote label="3. Bring your agent into the auction">
            Often the best option. Your agent knows the house and the buyers who
            looked at it, and their broker can be paid at closing when the
            house sells at auction, while you still pay no commission. See{" "}
            <Link href="/agents">FALCO for real estate agents</Link>.
          </GuideNote>
          <GuideKey>
            Do not sign a new listing or auction contract that overlaps the old
            one. Two exclusive agreements on the same house can leave you owing
            two brokers.
          </GuideKey>
        </GuideSection>

        <GuideSection id="carry-over" title="The carry-over period">
          <p>
            Many listing agreements include a carry-over, or protection, period
            after the listing ends. During it, the broker can still be owed a
            commission if the house sells to a buyer connected to the listing.
            On the standard Tennessee REALTORS form the number of days is
            negotiated, and the carry-over does not apply if the house is
            listed with another broker at the time. Read your own agreement;
            it controls.
          </p>
        </GuideSection>

        <GuideSection id="duties" title="What your agent owes you">
          <p>
            A Tennessee broker owes clients loyalty, has to follow lawful
            instructions, and, unless you waived it in writing, has to present
            all offers.
            <Cite href={src(3)} n={3} /> Since August 2024, commissions have
            been clearly negotiable and offers of buyer-agent compensation can
            no longer be made on the MLS.
            <Cite href={src(4)} n={4} />
          </p>
          <p>
            Tennessee also disciplines licensees who induce someone to break a
            contract in order to substitute a new one.
            <Cite href={src(1)} n={1} /> FALCO works with your agreement and
            your agent, not around them.
          </p>
        </GuideSection>

        <GuideSection id="next" title="What happens next">
          <p>
            Real estate auctions in Tennessee are run by firms licensed as both
            auctioneers and real estate brokers.
            <Cite href={src(5)} n={5} /> FALCO routes the house to the one
            best suited to it, and you sign that firm&apos;s written contract
            once the listing is out of the way. The full process is in{" "}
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
          note="The listing form details describe the Tennessee REALTORS standard Exclusive Right to Sell form (RF101) and mutual release (RF151); your agreement may differ. This is general information, not legal advice."
        />

        <GuideRelated
          links={[
            { href: "/guides/house-not-selling-tennessee", label: "House not selling?" },
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction your house" },
            { href: "/agents", label: "For real estate agents" },
            { href: "/start?s=hard-to-sell", label: "Tell us about the house" },
          ]}
        />
      </GuideShell>
    </>
  )
}
