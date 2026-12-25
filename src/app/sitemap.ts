import type { MetadataRoute } from "next"
import { COUNTIES } from "./foreclosure/county-list"
import { SITUATIONS } from "./v2/situations"

// Public marketing surface only. Operational routes are excluded via
// robots.ts. lastModified is intentionally omitted on pages we don't
// version — a fake timestamp on every deploy erodes crawler trust.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://falco.llc"
  const countyPages: MetadataRoute.Sitemap = [
    { url: `${base}/foreclosure`, changeFrequency: "weekly", priority: 0.8 },
    // Memphis city page — distinct from the Shelby County logistics page,
    // targets the high-intent "foreclosure Memphis" search.
    { url: `${base}/foreclosure/memphis`, changeFrequency: "monthly", priority: 0.8 },
    // County pages carry live sale counts that refresh daily, so a daily
    // lastModified is true, not decorative.
    ...COUNTIES.map((c) => ({
      url: `${base}/foreclosure/${c.slug}`,
      lastModified: new Date().toISOString().slice(0, 10),
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
  ]
  return [
    ...countyPages,
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/homeowners`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/start`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${base}/professionals`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/agents`, changeFrequency: "monthly", priority: 0.8 },
    ...SITUATIONS.map((s) => ({
      url: `${base}/situations/${s.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.85,
    })),
    // Guides — the SEO content hub. Pillar highest, comparisons below it.
    { url: `${base}/guides`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/guides/why-auction`, changeFrequency: "monthly", priority: 0.9 },
    // Seller-intent auction guides: one question each, linked from why-auction.
    { url: `${base}/guides/how-to-auction-your-house-tennessee`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${base}/guides/house-not-selling-tennessee`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/guides/listing-agreement-switch-to-auction-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/auction-vs-listing-agent-tennessee`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/guides/absolute-vs-reserve-auction`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/buyers-premium-explained`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/auction-house-with-mortgage-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/selling-as-is-at-auction-disclosures-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/sell-rental-property-with-tenants-auction-tennessee`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/land-auction-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/how-to-buy-at-real-estate-auction-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/online-vs-live-auction-tennessee`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/sell-house-fast-tennessee`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/guides/sell-house-fast-knoxville-tn`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/selling-house-in-divorce-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/selling-house-conservatorship-tennessee`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/sell-house-with-code-violations-nashville`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/commercial-property-auction-tennessee`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/mobile-manufactured-home-auction-tennessee`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/tennessee-foreclosure-process`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${base}/guides/postpone-trustee-sale-tennessee`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${base}/guides/notice-of-trustee-sale-tennessee`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${base}/guides/sell-house-in-foreclosure-tennessee`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${base}/guides/cash-offer-vs-auction`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/guides/short-sale-vs-auction`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/wholesaler-economics`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/tennessee-foreclosure-surplus-funds`, changeFrequency: "monthly", priority: 0.8 },
    // Situation guides: one in-depth guide per non-foreclosure situation.
    { url: `${base}/guides/selling-estate-property-tennessee`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${base}/guides/estate-firearms-collections-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/business-liquidation-tennessee`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/guides/sell-vehicles-equipment-boats-aircraft-auction`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/bankruptcy-receivership-sales-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/tennessee-lien-sales`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/tennessee-tax-sale-delinquent-property`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/guides/stop-tax-sale-tennessee`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/guides/land-commercial-property-wont-sell`, changeFrequency: "monthly", priority: 0.75 },
    // Spoke guides: one specific question each, linked up to a pillar.
    { url: `${base}/guides/tennessee-tax-sale-redemption-period`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/claim-tax-sale-excess-proceeds-tennessee`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/tennessee-abandoned-vehicle-portal-motion-act`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/tennessee-small-estate-limited-letters`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/guides/selling-inherited-house-with-siblings-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/do-you-need-probate-to-sell-a-house-tennessee`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/authors/patrick-armour`, changeFrequency: "yearly", priority: 0.4 },
    // Auction vs. wholesale comparisons.
    { url: `${base}/guides/auction-vs-wholesaler-tennessee`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${base}/guides/auction-vs-wholesale-transparency`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/inherited-house-auction-vs-wholesaler`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/fixer-upper-auction-vs-wholesaler`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/guides/land-auction-vs-land-wholesaler`, changeFrequency: "monthly", priority: 0.7 },
    // The math walkthrough — conversion/education asset linked from the
    // homepage three-exits table.
    { url: `${base}/math`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/manifesto`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/buyers`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/partners`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/inquiry`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/sms-consent`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.2 },
  ]
}
