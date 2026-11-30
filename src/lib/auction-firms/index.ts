// Auction firms Patrick is talking to about routing assets. No terms are
// signed with any of them; nothing here should read as a signed partner.
//
// Contacts are rows in outreach_contacts (kind auction_firm, source
// partner_contact, source_ref "<slug>:<person>"), added by migration
// 20261130000100_auction_firm_contacts.sql. The contact below is what
// Patrick gave and is shown only until that row exists.
//
// Sales data is only what FALCO already pulled from public sources. Numbers
// are copied from the research files, never estimated. A firm with nothing
// pulled says so and lists what is missing.

import mclemoreSales from "./mclemore-sales.json"

export type McLemoreSales = typeof mclemoreSales

export type Finding = { text: string; source_url: string | null; found_on: string }

export type AuctionFirm = {
  slug: string
  name: string
  contact: { name: string; phone: string; email?: string }
  // How Patrick described the firm's place in routing, in his words.
  role?: string
  focus?: string
  // What the firm said on Patrick's calls. Verbal only: nothing here is a
  // signed term.
  callNotes?: { on: string; notes: string[] }
  followUp?: string
  // The earlier research row in outreach_contacts, if one exists.
  research: { source: string; source_ref: string } | null
  sales: McLemoreSales | null
  findings: Finding[]
  missing: string[]
}

export const PARTNER_CONTACT_SOURCE = "partner_contact"

export const AUCTION_FIRMS: AuctionFirm[] = [
  {
    slug: "james-r-cash",
    name: "James R. Cash Auctions",
    contact: { name: "Jay Cash", phone: "(615) 785-8982" },
    research: null,
    sales: null,
    findings: [],
    missing: [
      "No research record: website, office, county and TN license lookup were never pulled.",
      "No auction history: number of sales, dates and years active.",
      "No published results or sale prices.",
      "No clearance data (sold vs. no sale, reserves met).",
      "No asset mix or counties served.",
      "No buyer's premium terms.",
      "No deed checks against county records.",
    ],
  },
  {
    slug: "comas-montgomery",
    name: "Comas Montgomery",
    contact: { name: "John Montgomery", phone: "(615) 631-3468" },
    research: { source: "auction_research", source_ref: "comas montgomery realty & auction / montgomery auction group / bid2buy" },
    sales: null,
    findings: [
      {
        text: "Co-brokered at least one court-ordered sale with Parks (Comas Montgomery Realty & Auction Co., 3460 Bradyville Rd, Readyville).",
        source_url: "https://www.parksauction.com/auctions/detail/bw110832",
        found_on: "2026-11-11",
      },
    ],
    missing: [
      "No auction history pulled: count of sales by year and dates.",
      "No published results or sale prices beyond the one Auburntown farm page.",
      "No clearance data (sold vs. no sale, reserves met).",
      "No asset mix by count or counties served beyond the Rutherford office.",
      "No buyer's premium terms.",
      "No deed checks against county records.",
      "No email: staff emails on the firm's site are obfuscated.",
    ],
  },
  {
    slug: "mclemore",
    name: "McLemore Auctions",
    contact: { name: "Will McLemore", phone: "(615) 636-9602" },
    research: { source: "auction_research", source_ref: "mclemore auction company, llc" },
    sales: mclemoreSales,
    findings: [],
    missing: [
      "No clearance rate: lots with no bids and reserves not met were not counted, so sold vs. offered is unknown.",
      "Closings are not confirmed: results are public high bids, not paid sales. Only 4 of 60 real estate auctions were matched to a recorded deed.",
      "County is unknown for 983 of 1,731 auctions in the pulled data.",
    ],
  },
  {
    slug: "morris",
    name: "Morris Realty & Auction",
    contact: { name: "Jeff Morris", phone: "(901) 634-1799", email: "jeff@morrisrealtyauction.com" },
    role: "Secondary, Memphis",
    focus: "Residential, commercial and industrial properties; investment real estate",
    research: { source: "auction_research", source_ref: "morris realty & auction / morris auction group" },
    sales: null,
    findings: [],
    missing: [
      "No auction history pulled: count of sales by year and dates.",
      "No published results or sale prices (the research note found no dollar figures).",
      "No clearance data (sold vs. no sale, reserves met).",
      "No asset mix by count or counties served.",
      "No buyer's premium terms.",
      "No deed checks against county records.",
    ],
  },
  {
    slug: "powell",
    name: "Powell Auction & Realty",
    contact: { name: "Kenny Phillips", phone: "(865) 679-6875" },
    callNotes: {
      on: "2026-11-30",
      notes: [
        "Said he would do a 20% split. Verbal, not signed.",
        "Has worked pre-foreclosure and foreclosure sales.",
        "Already works with banks to auction.",
        "Said to call him when Patrick is licensed.",
      ],
    },
    followUp: "Call when licensed",
    research: { source: "auction_research", source_ref: "powell auction & realty, llc" },
    sales: null,
    findings: [],
    missing: [
      "No auction history pulled: count of sales by year and dates.",
      "No published results or sale prices (5,000+ auctions and $500M+ are the firm's own claims).",
      "No clearance data (sold vs. no sale, reserves met).",
      "No asset mix by count or counties served.",
      "No buyer's premium terms.",
      "No deed checks against county records.",
      "No record of the bank or foreclosure sales he described.",
    ],
  },
]

export function findFirm(slug: string): AuctionFirm | null {
  return AUCTION_FIRMS.find((f) => f.slug === slug) ?? null
}

export const telHref = (phone: string) => "tel:+1" + phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")
