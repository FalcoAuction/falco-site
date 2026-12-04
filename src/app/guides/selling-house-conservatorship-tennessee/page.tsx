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

const SLUG = "selling-house-conservatorship-tennessee"
const HEADLINE = "Selling a House in a Tennessee Conservatorship"
const DESCRIPTION =
  "How to sell a house owned by a person under a Tennessee conservatorship or guardianship: prior court approval, the conservator's order and property management plan, notice to the ward, and when a durable power of attorney is enough."

const META_TITLE = "Selling a House in a Conservatorship in Tennessee | FALCO"
const META_DESCRIPTION =
  "Selling a house in a Tennessee conservatorship or guardianship: prior court approval, the property plan, notice to the ward, and powers of attorney."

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
  { n: 1, label: "Tenn. Code Ann. § 34-1-116 (no sale of a minor's or protected person's property without prior court approval)", href: "https://codes.findlaw.com/tn/title-34-guardianship/tn-code-sect-34-1-116/" },
  { n: 2, label: "Tenn. Code Ann. § 34-1-101 (definitions: guardian, conservator, fiduciary)", href: "https://codes.findlaw.com/tn/title-34-guardianship/tn-code-sect-34-1-101/" },
  { n: 3, label: "Tenn. Code Ann. § 34-3-107 (contents of the conservatorship order)", href: "https://codes.findlaw.com/tn/title-34-guardianship/tn-code-sect-34-3-107/" },
  { n: 4, label: "Davidson County Circuit Court Clerk, property management plan form", href: "https://circuitclerk.nashville.gov/wp-content/uploads/formpro_propertymgtplan.pdf" },
  { n: 5, label: "Tenn. Code Ann. § 34-6-102 (durable power of attorney)", href: "https://codes.findlaw.com/tn/title-34-guardianship/tn-code-sect-34-6-102/" },
  { n: 6, label: "Tenn. Code Ann. § 34-6-108 (incorporating statutory powers by reference)", href: "https://codes.findlaw.com/tn/title-34-guardianship/tn-code-sect-34-6-108/" },
  { n: 7, label: "Tenn. Code Ann. § 34-6-109 (powers, including buying and selling real property)", href: "https://codes.findlaw.com/tn/title-34-guardianship/tn-code-sect-34-6-109/" },
  { n: 8, label: "Tenn. Code Ann. § 66-24-101 (instruments that may be registered, including powers of attorney)", href: "https://codes.findlaw.com/tn/title-66-property/tn-code-sect-66-24-101/" },
]
const src = (n: number) => SOURCES[n - 1].href

const ANSWER =
  "In Tennessee, no property of a minor or a person under a conservatorship may be sold without prior court approval, and real estate is not covered by the small-item exception. The conservatorship order itself must prohibit sales without court approval unless the approved property management plan allows them. The ward gets notice of the request by certified mail. A durable power of attorney can work instead, if it was signed before capacity was lost and grants the power to sell real property."

const FAQ = [
  {
    q: "Does a conservator need court approval to sell a house in Tennessee?",
    a: "Yes. Tennessee law says no property of a minor or a person with a disability may be sold without prior court approval. The only exception without approval covers tangible personal property under $1,000 and vehicles, which does not include real estate.",
  },
  {
    q: "Who gets notice when a conservator asks to sell property?",
    a: "The request for approval must be sent to the ward by certified mail, and the court may appoint a guardian ad litem. The conservator, relatives and attorneys cannot buy the property without court approval.",
  },
  {
    q: "Can I sell my parent's house with a power of attorney instead?",
    a: "Possibly. A durable power of attorney stays in effect if the person later loses capacity, and it can authorize selling real property if it grants that power, including by reference to the statutory list of powers. Tennessee lets powers of attorney that authorize real estate sales be recorded with the register of deeds, and title companies commonly require it.",
  },
  {
    q: "What happens after the sale?",
    a: "In Davidson County, for example, the property management plan form requires the conservator to get court approval before selling real property, then file an amended plan and the settlement statement after closing. Other counties follow their own forms and practices.",
  },
  {
    q: "What does it cost to sell through FALCO?",
    a: "No cost to you. The buyer pays a 10% premium on top of the winning bid, and FALCO is paid from that premium.",
  },
]

export default function ConservatorshipGuide() {
  return (
    <>
      <GuideJsonLd
        slug={SLUG}
        headline={HEADLINE}
        description={DESCRIPTION}
        datePublished="2026-11-29"
        dateModified="2026-11-29"
        breadcrumbName="Selling in a Conservatorship"
      />
      <GuideShell
        variant="situation"
        situation="estate"
        answer={ANSWER}
        earlyCta={{ label: "Get a value the court can rely on", href: "/start?s=estate" }}
        eyebrow="Estate guide"
        title="Selling a house in a Tennessee conservatorship"
        standfirst={
          <>
            A parent moves to memory care and the house has to pay for it. A
            child inherits part of a house. When the owner cannot sign for
            themselves, a Tennessee court has to approve the sale. Here is how
            that works, and when a power of attorney is enough.
          </>
        }
        updated="November 2026"
      >
        <GuideSection title="The rule: prior court approval">
          <p>
            Tennessee law says no property of a minor or a person with a
            disability may be sold without prior approval of the court. That
            applies to guardians of minors and to conservators of adults.
            <Cite href={src(1)} n={1} />
            <Cite href={src(2)} n={2} /> The only exception without approval
            covers tangible personal property under $1,000 and vehicles. Real
            estate always needs approval.
            <Cite href={src(1)} n={1} />
          </p>
          <GuideNote label="Notice and safeguards">
            The request for approval has to be sent to the ward by certified
            mail, and the court may appoint a guardian ad litem. The
            conservator, relatives and attorneys cannot buy the property
            without court approval.
            <Cite href={src(1)} n={1} />
          </GuideNote>
        </GuideSection>

        <GuideSection id="order" title="What the conservatorship order says">
          <p>
            The order appointing a conservator must list the conservator&apos;s
            powers, including any power to dispose of real property, subject to
            statutory and judicial constraints. It must prohibit the sale of any
            property without prior court approval unless the court-approved
            property management plan allows it.
            <Cite href={src(3)} n={3} />
          </p>
          <GuideNote label="County practice varies">
            In Davidson County, for example, the property management plan form
            requires court approval before selling real property, and an
            amended plan plus the settlement statement after closing.
            <Cite href={src(4)} n={4} /> The conservatorship attorney knows your
            court&apos;s forms.
          </GuideNote>
          <GuideKey>
            Courts want to see that the sale is in the ward&apos;s interest and
            the price is fair. A marketed sale with competing buyers creates a
            public record of what the market paid, which is exactly what a
            court reviewing the sale wants.
          </GuideKey>
        </GuideSection>

        <GuideSection id="poa" title="When a durable power of attorney is enough">
          <p>
            If the owner signed a durable power of attorney before losing
            capacity, a court case may not be needed. A durable power of
            attorney stays in effect if the person becomes incapacitated.
            <Cite href={src(5)} n={5} /> It can authorize the agent to buy and
            sell real property, including by incorporating Tennessee&apos;s
            statutory list of powers by reference.
            <Cite href={src(6)} n={6} />
            <Cite href={src(7)} n={7} />
          </p>
          <p>
            Tennessee allows a power of attorney that authorizes a real estate
            sale to be recorded with the register of deeds.
            <Cite href={src(8)} n={8} /> Title companies commonly require it
            before closing, so ask early.
          </p>
        </GuideSection>

        <GuideSection id="contents" title="The rest of the household">
          <p>
            The same court approval rule covers the ward&apos;s other property
            beyond the small-item exception: vehicles aside, a collection, a
            boat or equipment worth selling goes through the court too. If the
            owner has died, the process changes to an estate; see{" "}
            <Link href="/guides/selling-estate-property-tennessee">
              selling estate property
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
          note="Tennessee Code text was read from FindLaw's copy; confirm against the official code. Appraisal, pricing and confirmation requirements are set by each court's practice. This is general information, not legal advice."
        />

        <GuideRelated
          links={[
            { href: "/guides/selling-estate-property-tennessee", label: "Selling estate property" },
            { href: "/guides/how-to-auction-your-house-tennessee", label: "How to auction a house" },
            { href: "/guides/estate-firearms-collections-tennessee", label: "Firearms and collections" },
            { href: "/start?s=estate", label: "Tell us about the property" },
          ]}
        />
      </GuideShell>
    </>
  )
}
