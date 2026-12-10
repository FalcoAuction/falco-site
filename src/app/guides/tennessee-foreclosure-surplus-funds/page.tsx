import Link from "next/link"
import {
  GuideShell,
  GuideSection,
  GuideKey,
  GuideNote,
  Cite,
  GuideFaq,
  GuideSources,
  GuideRelated,
  GuideJsonLd,
} from "../guide-chrome"
import { ogMeta } from "@/lib/og"

// Search Console (Dec 2026): this page drew more impressions than any other
// page on the site ("foreclosure surplus funds", "how to claim surplus funds
// from foreclosure", "surplus funds from foreclosure") but sat around
// position 27. The title, short answer, headings and FAQ now answer those
// searches directly; the legal points still rest on the same Tennessee
// sources.
const META_TITLE = "Foreclosure Surplus Funds in Tennessee: How to Claim | FALCO"
const META_DESCRIPTION =
  "Did your Tennessee home sell at foreclosure for more than you owed? How to find out, claim the surplus yourself for free, and avoid recovery-company traps."

export const metadata = {
  title: META_TITLE,
  description: META_DESCRIPTION,
  alternates: { canonical: "/guides/tennessee-foreclosure-surplus-funds" },
  ...ogMeta({
    key: "guide-tennessee-foreclosure-surplus-funds",
    title: META_TITLE,
    description: META_DESCRIPTION,
    path: "/guides/tennessee-foreclosure-surplus-funds",
  }),
}

const SOURCES = [
  { n: 1, label: "Tenn. Code Ann. § 21-1-803 (surplus from chancery sales)", href: "https://codes.findlaw.com/tn/title-21-proceedings-in-chancery/tn-code-sect-21-1-803.html" },
  { n: 2, label: "Davidson County Clerk & Master, about the office", href: "https://chanceryclerkandmaster.nashville.gov/contact-us/about-our-office/" },
  { n: 3, label: "Tenn. Code Ann. § 67-5-2702 (excess proceeds from delinquent tax sales)", href: "https://codes.findlaw.com/tn/title-67-taxes-and-licenses/tn-code-sect-67-5-2702/" },
  { n: 4, label: "Tenn. Code Ann. § 66-29-105 (money held by courts presumed abandoned)", href: "https://law.justia.com/codes/tennessee/title-66/chapter-29/part-1/section-66-29-105/" },
  { n: 5, label: "Tennessee Department of Treasury, third-party locators", href: "https://treasury.tn.gov/Unclaimed-Property/About-Unclaimed-Property/Third-Party-Locators" },
  { n: 6, label: "Tenn. Code Ann. § 66-29-176 (locator fee cap)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-29-176.html" },
  { n: 7, label: "Tenn. Code Ann. § 23-3-103 (unauthorized practice of law)", href: "https://codes.findlaw.com/tn/title-23-attorneys-at-law/tn-code-sect-23-3-103.html" },
]

const FAQ = [
  {
    q: "What are foreclosure surplus funds?",
    a: "Surplus funds, also called excess proceeds, are the money left over when a foreclosure sale brings more than the loan balance plus the costs of the sale. After junior lienholders are paid, the rest belongs to the former owner.",
  },
  {
    q: "How do I claim surplus funds from a foreclosure in Tennessee?",
    a: "Write to the trustee who ran the sale, say you were the owner, and ask them to pay you any surplus after valid liens. Send a copy of your photo ID and proof you owned the home. If more than one party claims the money, the trustee can deposit it with the county Chancery Court, and you file your claim in that case through the Clerk & Master. If it has already gone to the state, claim it free at ClaimItTN.gov.",
  },
  {
    q: "How do I know if my foreclosure had surplus funds?",
    a: "Ask the trustee named in the notice of sale, in writing, whether the sale produced a surplus and how much. You can also compare the price on the trustee's deed, recorded with the county Register of Deeds, to what you owed, and ask the county Clerk & Master whether a case was filed to hold the money.",
  },
  {
    q: "Is there a deadline to claim foreclosure surplus in Tennessee?",
    a: "Tennessee law does not set one deadline for claiming surplus from a bank foreclosure, but do not wait. Money a court holds is treated as abandoned about a year after it becomes payable and moves to the state Treasury. You can still claim it from the state for free after that.",
  },
  {
    q: "Do I need a lawyer or a surplus recovery company?",
    a: "No. You can file your own claim. If someone files a court claim for you, they must be a licensed Tennessee attorney. Once the money is with the state, a locator's fee is capped at 10 percent (or $50, whichever is greater), and agreements signed within two years of the money reaching the state are void.",
  },
  {
    q: "Who gets paid before the former owner?",
    a: "The costs of the sale come first, then the foreclosing lender, then junior lienholders in the order they were recorded, such as a second mortgage, an HOA lien or a judgment lien. Whatever is left goes to the former owner.",
  },
  {
    q: "Is surplus from a tax sale the same thing?",
    a: "No. Excess proceeds from a delinquent property tax sale follow a different Tennessee statute and a different court process. If your home was sold for unpaid property taxes, see the guide to claiming tax sale excess proceeds.",
  },
]

export default function SurplusFundsGuide() {
  return (
    <>
      <GuideJsonLd
        slug="tennessee-foreclosure-surplus-funds"
        headline="Foreclosure Surplus Funds in Tennessee: How to Claim Your Money"
        description="If a Tennessee home sold at foreclosure for more than the debt, the surplus may belong to the former owner. How to find out, the steps to claim it, and how to claim it for free."
        datePublished="2026-07-12"
        dateModified="2026-12-10"
        breadcrumbName="Foreclosure Surplus Funds"
      />
      <GuideShell
        answer="Foreclosure surplus funds are the money left when a foreclosure sale brings more than the debt and the costs of the sale. In Tennessee the trustee who ran the sale holds it, pays any junior liens, and owes the rest to the former owner. To claim it, ask the trustee in writing whether there was a surplus and send proof you owned the home. If anyone else claims it, the money can go to the county Chancery Court and you file there. Claiming your own money is free."
        eyebrow="Foreclosure guide"
        title={
          <>
            Foreclosure{" "}
            <span className="text-[var(--mocha)]">surplus funds</span> in
            Tennessee: how to claim yours
          </>
        }
        standfirst={
          <>
            When a home sells at foreclosure for more than the debt, the extra
            does not go to the bank. It may belong to you. Here is how to find
            out, the steps to claim it, what to send, and how to avoid paying a
            recovery company a big cut of your own money.
          </>
        }
        updated="December 2026"
      >
        <GuideSection title="What surplus funds are">
          <p>
            At a Tennessee foreclosure (trustee) sale, the winning bid sometimes
            comes in higher than the total debt, fees and costs. That leftover
            is called <strong className="text-[var(--ink)]">surplus funds</strong>{" "}
            (also excess proceeds, or mortgage foreclosure surplus). It does not
            go to the bank as a bonus. After everyone ahead of you is paid, the
            remainder belongs to the former owner.
          </p>
          <GuideNote label="The order the money is paid out">
            <ol className="list-decimal ml-4 space-y-1">
              <li>Costs of the sale (trustee fees, advertising and so on)</li>
              <li>The foreclosing lender&apos;s debt</li>
              <li>Any junior lienholders, in the order they were recorded</li>
              <li>
                <strong className="text-[var(--ink)]">The former owner</strong> gets
                whatever is left
              </li>
            </ol>
          </GuideNote>
          <p className="text-[var(--ink-faint)] text-[14px]">
            Tennessee does not have a single statute that scripts this for
            bank foreclosures; distribution follows the deed of trust and
            long-standing law. For court-run (chancery) sales, the surplus rule
            is written down: anything over the debt goes to the debtor or their
            other creditors.
            <Cite href={SOURCES[0].href} n={1} />
          </p>
        </GuideSection>

        <GuideSection id="find-out" title="Was there a surplus? How to find out">
          <p>
            A surplus only exists if the winning bid beat everything owed on the
            loan plus the costs of the sale. Three places to check:
          </p>
          <ol className="list-decimal ml-5 space-y-2">
            <li>
              <strong className="text-[var(--ink)]">The trustee.</strong> The
              notice of sale names the trustee, usually a law firm. Write to them
              and ask whether the sale produced a surplus, and how much.
            </li>
            <li>
              <strong className="text-[var(--ink)]">The sale price.</strong> The
              trustee&apos;s deed to the buyer is recorded with the county
              Register of Deeds and usually shows what the buyer paid. Compare it
              to your loan payoff.
            </li>
            <li>
              <strong className="text-[var(--ink)]">The Clerk &amp; Master.</strong>{" "}
              If the trustee deposited the money with the court, the county
              Chancery Court will have a case on file.
            </li>
          </ol>
        </GuideSection>

        <GuideSection id="how-to-claim" title="How to claim surplus funds from a foreclosure in Tennessee">
          <ol className="list-decimal ml-5 space-y-3">
            <li>
              <strong className="text-[var(--ink)]">Write to the trustee.</strong>{" "}
              Say you were the owner, give the property address and the sale
              date, and ask them to pay you any surplus left after valid liens.
              Keep a copy of everything you send.
            </li>
            <li>
              <strong className="text-[var(--ink)]">Send proof.</strong> A copy of
              your photo ID, the deed or a tax record showing you owned the home,
              and a mailing address and phone number. If the owner has died, the
              executor or heirs send proof of their authority, such as letters
              from the probate court.
            </li>
            <li>
              <strong className="text-[var(--ink)]">Let valid liens go first.</strong>{" "}
              A second mortgage, HOA lien or judgment lien recorded against the
              home is paid before you. Ask the trustee for a written accounting
              of how the money was split.
            </li>
            <li>
              <strong className="text-[var(--ink)]">If the money went to court, file there.</strong>{" "}
              When more than one party might have a claim, the trustee cannot
              pick a winner, so they deposit the money with the{" "}
              <strong className="text-[var(--ink)]">Chancery Court</strong> and
              let a judge decide. In Tennessee that office is the{" "}
              <strong className="text-[var(--ink)]">Clerk &amp; Master</strong> of
              the county where the property sits.
              <Cite href={SOURCES[1].href} n={2} /> You file your claim in that
              case, yourself or through your own attorney.
            </li>
            <li>
              <strong className="text-[var(--ink)]">If it went to the state, claim it there.</strong>{" "}
              Search and claim for free at ClaimItTN.gov (see below).
            </li>
          </ol>
          <GuideKey>
            Start with the trustee firm that ran your sale and the Clerk &amp;
            Master of the Chancery Court in your county. Your{" "}
            <a href="/foreclosure" className="text-[var(--mocha)] hover:text-[var(--mocha-deep)] underline underline-offset-4">
              county page
            </a>{" "}
            lists the Clerk &amp; Master for Tennessee&apos;s largest counties.
          </GuideKey>
          <GuideNote label="A trap to avoid">
            Some county websites post a &quot;Motion to Claim Excess Sale
            Proceeds&quot; form. Read it carefully: those forms are almost always
            for delinquent <strong className="text-[var(--ink)]">property-tax</strong>{" "}
            sales, which are a different process with a different statute, not
            bank foreclosures.
            <Cite href={SOURCES[2].href} n={3} /> If your money came from a
            mortgage foreclosure, the tax-sale form is not your form. Ask the
            Clerk &amp; Master which process applies to you. (If your home was
            sold for unpaid taxes, see{" "}
            <Link href="/guides/claim-tax-sale-excess-proceeds-tennessee" className="text-[var(--mocha)] hover:text-[var(--mocha-deep)] underline underline-offset-4">
              claiming tax sale excess proceeds
            </Link>
            .)
          </GuideNote>
        </GuideSection>

        <GuideSection id="deadline" title="How long do you have?">
          <p>
            Tennessee law does not set one deadline for claiming surplus from a
            bank foreclosure, but waiting makes it harder. If the trustee has
            deposited the money with a court, money held by the court is
            treated as abandoned about a year after it becomes payable, and is
            then sent to the{" "}
            <strong className="text-[var(--ink)]">Tennessee Department of Treasury,
            Unclaimed Property Division</strong>.
            <Cite href={SOURCES[3].href} n={4} /> That one-year mark is a
            handoff, not a forfeit: you can still claim it after it moves to the
            state.
          </p>
          <GuideKey>
            You can search for and claim unclaimed property from the state for
            free at{" "}
            <a href="https://claimittn.gov" target="_blank" rel="noopener noreferrer nofollow" className="text-[var(--mocha)] hover:text-[var(--mocha-deep)] underline underline-offset-4">
              ClaimItTN.gov
            </a>
            . There is no fee to search or to claim your own money.
            <Cite href={SOURCES[4].href} n={5} />
          </GuideKey>
        </GuideSection>

        <GuideSection id="recovery-companies" title="Watch out for 'surplus recovery' companies">
          <p>
            If your home sold with a surplus, you may get letters or calls from
            companies offering to &quot;recover&quot; your money for a
            percentage of it. Before you sign anything, know two things.
          </p>
          <GuideNote label="1. Once the money is with the state, the fee is capped">
            Tennessee caps what a locator can charge to recover property already
            held by the Treasurer at{" "}
            <strong className="text-[var(--ink)]">10 percent</strong> (or $50,
            whichever is greater), and any such agreement signed within two years
            of the money reaching the state is void.
            <Cite href={SOURCES[5].href} n={6} /> So a 30 percent offer to claim
            money the state is already holding for you is not enforceable in
            Tennessee.
          </GuideNote>
          <GuideNote label="2. You can file yourself; someone else filing for you must be a lawyer">
            You can file your own claim. But in Tennessee, drafting and filing
            a court claim for someone else, or representing them in court, is
            the practice of law, and a non-attorney who does it is breaking the
            law.
            <Cite href={SOURCES[6].href} n={7} /> A locator can tell you money
            exists; you or a licensed Tennessee attorney pursue the claim.
          </GuideNote>
        </GuideSection>

        <GuideSection id="special-cases" title="Taxes, bankruptcy and a death in the family">
          <ul className="list-disc ml-5 space-y-2">
            <li>
              <strong className="text-[var(--ink)]">Taxes.</strong> Surplus can
              have tax effects. Ask a tax professional before you file your
              return for the year you receive it.
            </li>
            <li>
              <strong className="text-[var(--ink)]">Bankruptcy.</strong> If you
              are in bankruptcy, the surplus may belong to the bankruptcy estate.
              Tell your bankruptcy attorney or trustee before you claim it.
            </li>
            <li>
              <strong className="text-[var(--ink)]">The owner has died.</strong>{" "}
              The surplus is generally part of their estate. The executor or
              administrator usually makes the claim; heirs may need the probate
              court&apos;s paperwork first.
            </li>
          </ul>
        </GuideSection>

        <GuideSection title="The better outcome: don't leave surplus behind in the first place">
          <GuideKey>
            Surplus funds are what is left after a courthouse auction that was
            built to cover a debt, not to find the buyer who will pay the most.
            If you still have time before the sale, selling the home yourself
            through a marketed auction usually puts far more of your equity in
            your pocket, directly at closing, than chasing scraps afterward.
            That is what FALCO helps Tennessee homeowners do, at no cost to you.
          </GuideKey>
          <p className="text-[var(--ink-faint)] text-[14px]">
            This is general information, not legal advice. Talk to a licensed
            Tennessee attorney about claiming surplus in your specific case.
          </p>
        </GuideSection>

        <GuideFaq items={FAQ} />

        <GuideSources sources={SOURCES} />

        <GuideRelated
          links={[
            { href: "/guides/tennessee-foreclosure-process", label: "How the Tennessee foreclosure process works" },
            { href: "/guides/claim-tax-sale-excess-proceeds-tennessee", label: "Claiming tax sale excess proceeds" },
            { href: "/guides/postpone-trustee-sale-tennessee", label: "Can you postpone the sale?" },
            { href: "/foreclosure", label: "Clerk & Master contacts for your county" },
            { href: "/homeowners", label: "Sell before the sale: free 15-min call" },
          ]}
        />
      </GuideShell>
    </>
  )
}
