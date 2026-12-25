// Every guide, grouped by the situation a reader arrives in. Read by the
// /guides hub and the cross-links at the foot of each guide. Keep in sync
// with the guide routes and sitemap.ts.

export type GuideLink = {
  href: string
  title: string
  short: string
  blurb: string
  // Pillar guides cover a whole situation; spokes answer one question.
  pillar?: boolean
}

export type GuideGroup = {
  id: string
  label: string
  intro: string
  situationHref?: string
  guides: GuideLink[]
}

export const GUIDE_GROUPS: GuideGroup[] = [
  {
    id: "why-auction",
    label: "Selling at auction",
    intro:
      "Why competitive bidding works, how a Tennessee auction actually runs, and what it costs, for anyone whose house or property has sat, or who wants a sale date instead of a wait.",
    guides: [
      {
        href: "/guides/why-auction",
        pillar: true,
        title: "Why Sell at Auction? What the Research Says",
        short: "Why auction",
        blurb:
          "What economists, courts and the government have found about competitive bidding, what the alternatives cost a seller, and when an auction is the wrong call.",
      },
      {
        href: "/guides/how-to-auction-your-house-tennessee",
        title: "How to Auction Your House in Tennessee",
        short: "How to auction your house",
        blurb:
          "Step by step: who can run it, the contract, absolute or reserve, the marketing, auction day and closing, and what it costs you.",
      },
      {
        href: "/guides/house-not-selling-tennessee",
        title: "House Not Selling? When to Switch to Auction",
        short: "House not selling",
        blurb:
          "Why listings go stale, what the market data says about days on market and price cuts, and the options when yours has sat too long.",
      },
      {
        href: "/guides/listing-agreement-switch-to-auction-tennessee",
        title: "Your Agent Can't Sell It: Moving From a Listing to an Auction",
        short: "From a listing to an auction",
        blurb:
          "What your Tennessee listing agreement allows, when it ends, the protection period, and how to auction with your agent instead of around them.",
      },
      {
        href: "/guides/absolute-vs-reserve-auction",
        title: "Absolute vs. Reserve Auction: Which Should You Choose?",
        short: "Absolute vs. reserve",
        blurb:
          "What each kind of auction means under Tennessee rules, what has to be announced, and how to decide which one fits your property.",
      },
      {
        href: "/guides/buyers-premium-explained",
        title: "The Buyer's Premium, Explained With the Math",
        short: "The buyer's premium",
        blurb:
          "What a buyer's premium is, who pays it, how Tennessee requires it to be disclosed, and what it means for what you net.",
      },
      {
        href: "/guides/auction-vs-listing-agent-tennessee",
        title: "Auction vs. Listing With an Agent: Cost and Time Compared",
        short: "Auction vs. listing",
        blurb:
          "Commission, carrying costs, timeline and certainty, side by side, with the math on one Tennessee house.",
      },
      {
        href: "/guides/auction-house-with-mortgage-tennessee",
        title: "Can You Auction a House With a Mortgage?",
        short: "Auctioning with a mortgage",
        blurb:
          "How the loan, liens and taxes get paid at closing, when the lender has to approve, and how a reserve protects your payoff.",
      },
      {
        href: "/guides/selling-as-is-at-auction-disclosures-tennessee",
        title: "Selling As-Is at Auction: What You Still Have to Disclose",
        short: "As-is sales and disclosures",
        blurb:
          "Tennessee's property disclosure law, the as-is disclaimer and its exemptions, and the federal lead-paint rules that still apply.",
      },
      {
        href: "/guides/sell-rental-property-with-tenants-auction-tennessee",
        title: "Selling a Rental Property With Tenants at Auction",
        short: "Rental property with tenants",
        blurb:
          "What happens to the leases and deposits, showing an occupied property, and Tennessee landlord-tenant rules when a rental sells.",
      },
      {
        href: "/guides/land-auction-tennessee",
        title: "Auctioning Land in Tennessee: Farmland, Timber and Hunting Ground",
        short: "Auctioning land",
        blurb:
          "Current Tennessee land values, selling in tracts, greenbelt rollback taxes, and what land buyers check before they bid.",
      },
      {
        href: "/guides/how-to-buy-at-real-estate-auction-tennessee",
        title: "How to Buy at a Real Estate Auction in Tennessee",
        short: "Buying at auction",
        blurb:
          "Registration, the buyer's premium, financing, earnest money, and how a marketed auction differs from a courthouse foreclosure or tax sale.",
      },
      {
        href: "/guides/online-vs-live-auction-tennessee",
        title: "Online vs. Live Auctions in Tennessee",
        short: "Online vs. live auctions",
        blurb:
          "How online real estate and equipment auctions work, the Tennessee rules that apply either way, and how to choose the format.",
      },
      {
        href: "/guides/sell-house-fast-tennessee",
        title: "Sell My House Fast in Tennessee: The Honest Options",
        short: "Selling a house fast",
        blurb:
          "Cash buyers, wholesalers, a listing priced to sell, or an auction: how fast each one is, what it costs, and Tennessee's 2025 wholesaling disclosure law.",
      },
      {
        href: "/guides/sell-house-fast-knoxville-tn",
        title: "Sell My House Fast in Knoxville, Powell or Farragut",
        short: "Selling fast in Knoxville",
        blurb:
          "How long a sale takes in Knoxville, Powell and Farragut right now, what a fast cash offer costs, and when an auction is the better deadline.",
      },
      {
        href: "/guides/selling-house-in-divorce-tennessee",
        title: "Selling the House in a Tennessee Divorce",
        short: "Selling the house in a divorce",
        blurb:
          "Marital property, the automatic injunction, settlement agreements, court-ordered sales, and what happens when one spouse will not sell.",
      },
      {
        href: "/guides/sell-house-with-code-violations-nashville",
        title: "Selling a House With Code Violations in Nashville",
        short: "Code violations in Nashville",
        blurb:
          "How Metro Codes and Environmental Court work, repair and demolition orders, abatement liens, and selling before the costs pile up.",
      },
      {
        href: "/guides/commercial-property-auction-tennessee",
        title: "Selling Commercial Property at Auction in Tennessee",
        short: "Commercial property at auction",
        blurb:
          "1031 exchange deadlines, environmental due diligence, tenants and leases, and how a commercial auction reaches investor buyers.",
      },
      {
        href: "/guides/mobile-manufactured-home-auction-tennessee",
        title: "Selling a Mobile or Manufactured Home in Tennessee",
        short: "Mobile and manufactured homes",
        blurb:
          "Titles, homes attached to land versus in a park, taxes, and how to sell a manufactured home at auction.",
      },
    ],
  },
  {
    id: "estates",
    label: "Estates and probate",
    intro:
      "Someone has passed and the house, vehicles, guns and collections need a buyer. What the executor can do, when the court has to sign off, and how each kind of asset gets sold.",
    situationHref: "/situations/estate",
    guides: [
      {
        href: "/guides/selling-estate-property-tennessee",
        pillar: true,
        title: "Selling Estate and Probate Property in Tennessee",
        short: "Selling estate property",
        blurb:
          "Executor authority, when court approval is needed, the creditor period, heirs who disagree, and selling the house alongside the vehicles, firearms and collections.",
      },
      {
        href: "/guides/estate-firearms-collections-tennessee",
        pillar: true,
        title: "Selling Firearms and Collections From a Tennessee Estate",
        short: "Estate firearms and collections",
        blurb:
          "What federal and Tennessee law allow an executor to do with inherited guns, why licensed auctioneers handle the transfers, and how coins, art and other collections are sold.",
      },
      {
        href: "/guides/do-you-need-probate-to-sell-a-house-tennessee",
        title: "Do You Need Probate to Sell a House in Tennessee?",
        short: "Probate to sell a house?",
        blurb:
          "When heirs can sell without opening an estate, when they cannot, and the ways Tennessee property passes outside probate.",
      },
      {
        href: "/guides/selling-inherited-house-with-siblings-tennessee",
        title: "Selling an Inherited House With Siblings in Tennessee",
        short: "Inherited house with siblings",
        blurb:
          "Who owns what share, what one sibling can and cannot do alone, and how partition and Tennessee's heirs property law work when you cannot agree.",
      },
      {
        href: "/guides/tennessee-small-estate-limited-letters",
        title: "Small Estates in Tennessee: Limited Letters",
        short: "Small estates: limited letters",
        blurb:
          "Tennessee's small-estate process since 2023: who qualifies, the $50,000 limit, what limited letters let you do, and what they cannot touch.",
      },
      {
        href: "/guides/selling-house-conservatorship-tennessee",
        title: "Selling a House in a Tennessee Conservatorship",
        short: "Selling in a conservatorship",
        blurb:
          "When a conservator needs court approval to sell, what the petition covers, minors who inherit, and when a power of attorney is enough.",
      },
    ],
  },
  {
    id: "business",
    label: "A business is closing",
    intro:
      "Equipment, fleet, inventory and sometimes the building. Who has to be told, what the lender is owed, and how assets reach buyers who compete.",
    situationHref: "/situations/business-closing",
    guides: [
      {
        href: "/guides/business-liquidation-tennessee",
        pillar: true,
        title: "Liquidating a Closing Business in Tennessee",
        short: "Liquidating a closing business",
        blurb:
          "WARN and Tennessee layoff notices, secured lenders and UCC liens, sales tax clearance, final paychecks, and how equipment, fleet, inventory and real estate get sold.",
      },
      {
        href: "/guides/sell-vehicles-equipment-boats-aircraft-auction",
        pillar: true,
        title: "Selling Vehicles, Equipment, Boats and Aircraft at Auction",
        short: "Vehicles, equipment, boats, aircraft",
        blurb:
          "Titles, registrations, liens and paperwork for each kind of asset in Tennessee, and what a buyer needs from you to take it home.",
      },
    ],
  },
  {
    id: "foreclosure",
    label: "Foreclosure",
    intro:
      "A trustee sale is scheduled or the notices have started. How the process works, the real exits, and what each one is worth.",
    situationHref: "/situations/foreclosure",
    guides: [
      {
        href: "/guides/tennessee-foreclosure-process",
        title: "Tennessee Foreclosure Laws and Process, Start to Finish",
        short: "The Tennessee foreclosure process",
        blurb:
          "How a non-judicial (trustee sale) foreclosure works in Tennessee: the notice, the timeline, sale day, and the exits available at each stage.",
      },
      {
        href: "/guides/postpone-trustee-sale-tennessee",
        title: "Can You Postpone a Trustee Sale in Tennessee?",
        short: "Postponing a trustee sale",
        blurb:
          "If your sale date is close: the real ways a Tennessee trustee sale gets pushed back or stopped, who controls each one, and how to use the time.",
      },
      {
        href: "/guides/notice-of-trustee-sale-tennessee",
        title: "Notice of Trustee Sale in Tennessee: What It Means and What to Do",
        short: "Notice of trustee sale",
        blurb:
          "What the notice is, what Tennessee law requires it to say, how it has to reach you, and what to do in the days after you get one.",
      },
      {
        href: "/guides/sell-house-in-foreclosure-tennessee",
        title: "Can You Sell a House in Foreclosure in Tennessee?",
        short: "Selling a house in foreclosure",
        blurb:
          "Yes, until the trustee sale. The payoff, the deadline, the ways to sell, and how to work out what you would keep.",
      },
      {
        href: "/guides/cash-offer-vs-auction",
        title: "Cash Offer vs. Marketed Auction",
        short: "Cash offer vs. auction",
        blurb:
          "What a 'we buy houses' cash offer actually nets you versus a marketed auction, with the math distressed sellers rarely get to see.",
      },
      {
        href: "/guides/short-sale-vs-auction",
        title: "Short Sale vs. Selling Before the Sale",
        short: "Short sale vs. auction",
        blurb:
          "When a short sale makes sense, when it doesn't, and how it compares to selling your home outright before the trustee sale.",
      },
      {
        href: "/guides/wholesaler-economics",
        title: "How Wholesalers Price a Distressed House",
        short: "How wholesalers make money",
        blurb:
          "The 70% formula behind every cash offer, why the discount exists, and where your equity goes when you take one.",
      },
      {
        href: "/guides/tennessee-foreclosure-surplus-funds",
        title: "Foreclosure Surplus Funds: Is Money Owed to You?",
        short: "Claiming surplus funds",
        blurb:
          "If your home sold at foreclosure for more than you owed, the surplus may be yours. How to claim it for free, and the recovery-company traps to avoid.",
      },
    ],
  },
  {
    id: "bankruptcy",
    label: "Bankruptcy and receivership",
    intro:
      "A trustee, debtor in possession or court-appointed receiver has to turn assets into money under court supervision.",
    situationHref: "/situations/bankruptcy",
    guides: [
      {
        href: "/guides/bankruptcy-receivership-sales-tennessee",
        pillar: true,
        title: "Bankruptcy and Receivership Sales in Tennessee",
        short: "Bankruptcy and receivership sales",
        blurb:
          "Chapter 7 trustee sales, court approval of sales and auctioneers, what debtors keep, and how a Tennessee receiver sells under a court order.",
      },
    ],
  },
  {
    id: "liens",
    label: "Lien sales",
    intro:
      "A marina, storage facility, repair shop or tow yard is owed money and holding the property. The notice rules come first.",
    situationHref: "/situations/lien-sale",
    guides: [
      {
        href: "/guides/tennessee-lien-sales",
        pillar: true,
        title: "Lien Sales in Tennessee: Marinas, Storage, Repair Shops and Towing",
        short: "Tennessee lien sales",
        blurb:
          "Vessel liens, self-storage, mechanic's and towing liens: who can sell, the notice and publication rules, and how the buyer gets title afterward.",
      },
      {
        href: "/guides/tennessee-abandoned-vehicle-portal-motion-act",
        title: "Tennessee's Abandoned Vehicle Portal and the MOTION Act",
        short: "Abandoned vehicle portal",
        blurb:
          "For towing companies, repair shops and storage lots: the new notice deadlines, the 20-day reclaim window, and the January 25, 2027 portal deadline.",
      },
    ],
  },
  {
    id: "tax",
    label: "Delinquent property taxes",
    intro:
      "The taxes are behind and the county is heading toward a tax sale. The timeline, redemption, and why selling first usually keeps more of the equity.",
    guides: [
      {
        href: "/guides/tennessee-tax-sale-delinquent-property",
        pillar: true,
        title: "Selling a House With Delinquent Property Taxes in Tennessee",
        short: "Before a Tennessee tax sale",
        blurb:
          "When Tennessee taxes go delinquent, how the county lawsuit and sale work, the redemption period, excess proceeds, and selling before the sale.",
      },
      {
        href: "/guides/tennessee-tax-sale-redemption-period",
        title: "Tennessee Tax Sale Redemption Period: The 2026 Change",
        short: "Tax sale redemption period",
        blurb:
          "How long you have to redeem after a Tennessee tax sale under the July 2026 law, what it costs, and how redemption is actually done.",
      },
      {
        href: "/guides/stop-tax-sale-tennessee",
        title: "How to Stop a Tax Sale in Tennessee",
        short: "Stopping a tax sale",
        blurb:
          "What ends a Tennessee tax suit, how much notice you get, selling first to pay the taxes, tax relief, and redemption if the sale already happened.",
      },
      {
        href: "/guides/claim-tax-sale-excess-proceeds-tennessee",
        title: "How to Claim Tax Sale Excess Proceeds in Tennessee",
        short: "Claiming tax sale excess proceeds",
        blurb:
          "Who is owed the money left over after a Tennessee tax sale, the order it is paid, how to file, and what to know before signing with a recovery firm.",
      },
    ],
  },
  {
    id: "hard-to-sell",
    label: "Land and commercial property that won't sell",
    intro:
      "It has sat on the market, or too many people own a piece of it. When an auction beats another listing, and how co-owners get to a sale.",
    situationHref: "/situations/hard-to-sell",
    guides: [
      {
        href: "/guides/land-commercial-property-wont-sell",
        pillar: true,
        title: "Land or Commercial Property That Won't Sell in Tennessee",
        short: "Land and commercial that won't sell",
        blurb:
          "Auction versus another listing, heirs' property and multiple owners, partition, and how a licensed real estate auction actually runs.",
      },
    ],
  },
  {
    id: "auction-vs-wholesale",
    label: "Auction vs. wholesale",
    intro:
      "Most sellers in a hard spot hear from a wholesaler before anyone else. How a wholesale deal and a marketed auction differ, what you can see in each, and when the wholesale offer is the right one.",
    guides: [
      {
        href: "/guides/auction-vs-wholesaler-tennessee",
        pillar: true,
        title: "Auction vs. Wholesaler: Which Gets You More?",
        short: "Auction vs. wholesaler",
        blurb:
          "Who sets the price, who sits in the middle, what the contract lets each side do, how long each takes, and when a wholesale offer is the better deal.",
      },
      {
        href: "/guides/auction-vs-wholesale-transparency",
        title: "What You Can See: Transparency in an Auction vs. a Wholesale Deal",
        short: "Transparency, side by side",
        blurb:
          "Public bidding, licensing, escrow and disclosure rules on one side, Tennessee's 2025 wholesaling disclosures on the other, and the questions to ask before you sign.",
      },
      {
        href: "/guides/inherited-house-auction-vs-wholesaler",
        title: "Inherited House: Auction or Wholesaler?",
        short: "Inherited house: auction or wholesaler",
        blurb:
          "Why estates are different: the executor's duties, family members who need to trust the price, the six-month creditor window, and what each path looks like.",
      },
      {
        href: "/guides/fixer-upper-auction-vs-wholesaler",
        title: "House Needs Work: Auction or Wholesaler?",
        short: "House needs work: auction or wholesaler",
        blurb:
          "Who buys a house that needs repairs, how each path prices the work, as-is sales and disclosures, and why the end buyer is often the same investor.",
      },
      {
        href: "/guides/land-auction-vs-land-wholesaler",
        title: "Land: Auction or Land Wholesaler?",
        short: "Land: auction or wholesaler",
        blurb:
          "Blind offer letters for land, what Tennessee land is selling for, selling in tracts, greenbelt rollback taxes, and how to compare the two paths.",
      },
    ],
  },
]

// The eight situation guides (everything outside the foreclosure group).
export const SITUATION_GUIDES: GuideLink[] = GUIDE_GROUPS.filter(
  (g) => g.id !== "foreclosure",
).flatMap((g) => g.guides)

// Pillars only, for the cross-link block at the foot of every guide.
export const PILLAR_GUIDES: GuideLink[] = SITUATION_GUIDES.filter((g) => g.pillar)

export const FORECLOSURE_GUIDES: GuideLink[] =
  GUIDE_GROUPS.find((g) => g.id === "foreclosure")?.guides ?? []
