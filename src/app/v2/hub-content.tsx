"use client"

import Link from "next/link"
import Image from "next/image"
import { PUBLIC_CONTACT } from "@/lib/public-contact"
import ChatBox from "./chat-box"
import { HUB_FAQ } from "./situations"
import { Foot, LiteVideo, Nav, useReveals } from "./v2-content"
import { AnswersCue, WHY_AUCTION_HREF } from "./site-page"

/**
 * Homepage, simplified: the hero is the chat, and every section after it
 * gets a full screen of room. Copy covers any asset, not only houses.
 */
export default function HubContent() {
  useReveals()
  return (
    <>
      <Nav />
      <main id="main">
        <Hero />
        <WhyWeExist />
        <BestRoute />
        <WaysIn />
        <Steps />
        <Incentive />
        <Founder />
        <Faq />
        <Closing />
      </main>
      <Foot />
    </>
  )
}

function Hero() {
  return (
    <section className="calm hero-chat hero-direct" id="ask">
      <div className="wrap narrow">
        <Image className="hero-bird" src="/media/falco-bird-ink.png" alt="" width={28} height={34} preload />
        <h1 className="d1">Something has to sell.<br />Know your options first.</h1>
        <p className="lede">A house, an estate or a business closing. Compare the numbers, then find a licensed Tennessee auction firm suited to what you need sold.</p>
        <div className="hero-actions">
          <Link className="pill dark" href="/start?r=owner">Get my numbers</Link>
          <Link className="pill line" href="/math">See an example</Link>
        </div>
        <p className="sm hero-fee">No FALCO fee or seller commission. Payoffs, liens and closing costs may still apply.</p>
        <p className="hero-contact">Patrick Armour, TN Auctioneer #7622<br /><a href={`tel:${PUBLIC_CONTACT.telephone}`}>Call {PUBLIC_CONTACT.phone}</a> or <a href={`mailto:${PUBLIC_CONTACT.email}`}>email Patrick</a>.</p>
        <details className="hero-help">
          <summary>Have a question first? Ask the AI assistant.</summary>
          <ChatBox quiet placeholder="What would you like to know?" starters={["How does this work?", "What does it cost?", "I'm an agent", "I want to buy"]} note="AI assistant. Not legal or financial advice." />
        </details>
        <AnswersCue href="#faq" />
      </div>
    </section>
  )
}

function WhyWeExist() {
  const ways = [
    {
      h: "A forced sale",
      p: "The lender, court or lienholder sells it to cover what's owed, not to get you the best price.",
    },
    {
      h: "A quick cash offer",
      p: "An investor offer may trade price for speed and certainty. Compare its conditions, repair assumptions and your net proceeds.",
    },
    {
      h: "A marketed auction",
      p: "Buyers compete in the open on a set date, so demand sets the price. This is the one we build.",
    },
  ]
  return (
    <section className="calm why">
      <div className="wrap">
        <div className="split">
          <div data-stagger="80">
            <p className="lbl r">Why we exist</p>
            <h2 className="d2 r">
              Three routes. Different trade-offs.
            </h2>
            <ol className="ways r">
              {ways.map((w, i) => (
                <li key={w.h} className={i === 2 ? "on" : undefined}>
                  <b>{w.h}</b>
                  <span>{w.p}</span>
                </li>
              ))}
            </ol>
            <p className="r why-cta">
              <Link className="pill line" href="/manifesto">
                How it works, start to finish <sub>→</sub>
              </Link>{" "}
              <Link className="pill line" href={WHY_AUCTION_HREF}>
                Why auction <sub>→</sub>
              </Link>
            </p>
          </div>
          <div className="media r why-media">
            <LiteVideo
              src="/media/hero.mp4"
              srcMob="/media/hero-mob.mp4"
              poster="/media/hero.jpg"
            />
            {/* On phones the button sits on the video instead of under the list. */}
            <Link className="pill light why-media-cta" href="/manifesto">
              How it works <sub>→</sub>
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}

/* One estate, split by what each piece is, each sent to the kind of firm
   that sells it. The rows draw in one after another as the card scrolls
   into view (CSS, keyed off the reveal's .in class). */
const ROUTES = [
  { a: "The farmhouse and 40 acres", to: "Real estate auction firm" },
  { a: "The truck, trailer and tractor", to: "Equipment and vehicle auction" },
  { a: "The gun collection", to: "Licensed firearms auctioneer" },
  { a: "Coins and silver", to: "Coin and collectibles house" },
]

function RouteDemo() {
  return (
    <div className="rt-demo r">
      <p className="rt-cap">For example: one estate, four routes</p>
      <ol className="rt-flow">
        {ROUTES.map((r, i) => (
          <li key={r.a} style={{ "--i": i } as React.CSSProperties}>
            <span className="rt-a">{r.a}</span>
            <span className="rt-line" aria-hidden="true"><i /></span>
            <span className="rt-to">{r.to}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function BestRoute() {
  const tracked = [
    {
      n: "Sales",
      h: "What it cleared",
      p: "What each firm's auctions actually bring in, by asset type and county, measured against what the asset was worth going in.",
    },
    {
      n: "Completions",
      h: "Whether it closed",
      p: "How often a sale closes on schedule, and how often it stalls, falls through or goes back to the seller.",
    },
    {
      n: "Best fits",
      h: "Who it sells to",
      p: "Which firms draw the most bidders for which kinds of assets, so the next sale starts in front of the right room.",
    },
  ]
  return (
    <section className="calm">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">How we pick the route</p>
            <h2 className="d2 r">
              Match the asset to
              <br />
              the right buyers.
            </h2>
          </div>
          <p className="lede note keep r m-hide">
            Hunting land, a suburban home, a plane and a yacht each have their
            own buyers, and different firms reach them. Our system compares the
            routes for what you&apos;re selling and sends it to the one most
            likely to leave you the most.
          </p>
        </div>
        <RouteDemo />
        <div className="quiet-steps m-hide" data-stagger="90">
          {tracked.map((t) => (
            <div className="r" key={t.n}>
              <span className="n">{t.n}</span>
              <h3 className="d3">{t.h}</h3>
              <p>{t.p}</p>
            </div>
          ))}
        </div>
        <p className="sm r m-hide" style={{ marginTop: "clamp(40px,5vw,64px)" }}>
          Every sale we route adds to the record, so the match gets sharper
          with each one.
        </p>
      </div>
    </section>
  )
}

/* Every way in, one card each, matching the "Who are you?" choices on
   /start. Copy says only what each page actually offers today. */
const WAYS_IN = [
  {
    href: "/start?r=owner",
    img: "/media/homeowner.jpg",
    h: "Owners and families",
    p: "Something has to sell. Get the numbers before you sign anything. No FALCO fee or seller commission.",
    cta: "Get my numbers",
  },
  {
    href: "/situations/estate",
    img: "/media/close.jpg",
    h: "Executors and heirs",
    p: "The house, the vehicles, the collections. Each piece is matched to a firm with relevant buyers and experience.",
    cta: "Settle an estate",
  },
  {
    href: "/professionals",
    img: "/media/hero.jpg",
    h: "Attorneys, trustees and lenders",
    p: "One contact for every asset in an estate, bankruptcy or receivership, and a sale record for the file.",
    cta: "Describe a case",
  },
  {
    href: "/agents",
    img: "/media/record.jpg",
    h: "Real estate agents",
    p: "Send the listings that won't sell. Your broker is paid 1% of the winning bid at closing.",
    cta: "Send a listing",
  },
  {
    href: "/partners",
    img: "/media/partner.jpg",
    h: "Auction firms",
    p: "Tennessee assets that have to sell, sent to the firm whose buyers want them. You run the sale.",
    cta: "Partner with us",
  },
  {
    href: "/buyers",
    img: "/media/house-white.jpg",
    h: "Buyers",
    p: "Homes, land, vehicles and equipment headed to open bidding. Tell us what you buy.",
    cta: "Register to buy",
  },
]

function WaysIn() {
  return (
    <section className="calm ways-in">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">Who you are</p>
            <h2 className="d2 r">Six ways in.</h2>
          </div>
        </div>
        <div className="grid3" data-stagger="90">
          {WAYS_IN.map((w) => (
            <Link className="tile r" key={w.href} href={w.href}>
              <span className="media">
                <Image src={w.img} alt="" fill sizes="(max-width: 640px) 114px, (max-width: 900px) 45vw, 420px" />
              </span>
              <h3 className="d3">{w.h}</h3>
              <p>{w.p}</p>
              <span className="pill line">
                {w.cta} <sub>→</sub>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

function Steps() {
  const steps = [
    {
      n: "Step 01",
      h: "We read the filings",
      p: "Probate, foreclosure, court sale and closure notices are public record. We read them every business day, so we reach you while there's still time.",
    },
    {
      n: "Step 02",
      h: "You get the numbers",
      p: "A free call: what a forced sale, a cash offer and a marketed auction would each leave you. In writing.",
    },
    {
      n: "Step 03",
      h: "A licensed firm sells it",
      p: "The Tennessee auction firm that knows what you're selling runs the sale, with a schedule you review together. A deadline or postponement must be confirmed before relying on it.",
    },
  ]
  return (
    <section className="calm steps-sec">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">How it works</p>
            <h2 className="d2 r">Three steps.</h2>
          </div>
          <p className="lede note r">
            Stop after any one of them.
          </p>
        </div>
        <div className="quiet-steps" data-stagger="90">
          {steps.map((s) => (
            <div className="r" key={s.n}>
              <span className="n">{s.n}</span>
              <h3 className="d3">{s.h}</h3>
              <p>{s.p}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Incentive() {
  return (
    <section className="calm plate incentive">
      <div className="wrap">
        <div className="split">
          <div data-stagger="80">
            <p className="lbl r">The incentive</p>
            <h2 className="d2 r">
              We don&apos;t buy
              <br />
              anything.
            </h2>
          </div>
          <div data-stagger="80">
            <p className="lede r m-only">
              We&apos;re paid from the buyer&apos;s premium. When your price
              goes up, so does ours.
            </p>
            <p className="lede r m-hide">
              If we did, every dollar we made on the spread would be a dollar
              out of your pocket.
            </p>
            <p className="lede r m-hide">
              Instead we&apos;re paid from the buyer&apos;s premium, the way
              auction houses have been paid for two hundred years. So we have no
              reason to push your price down and every reason to push it up.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}

function Faq() {
  return (
    <section className="calm" id="faq">
      <div className="wrap">
        <div className="head">
          <div data-stagger="80">
            <p className="lbl r">Common questions</p>
            <h2 className="d2 r">Straight answers.</h2>
          </div>
        </div>
        <div className="faq-ask r">
          <ChatBox
            mode="faq"
            inputId="faqInput"
            greeting="Ask a question in your own words."
            placeholder="Ask anything about how this works"
            starters={[
              "What does it cost me?",
              "How do you pick the auction firm?",
              "Do you buy anything?",
              "How did you find me?",
            ]}
          />
        </div>
        <p className="lbl r">Or browse the common ones</p>
        <div className="faq r">
          {HUB_FAQ.map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

function Closing() {
  return (
    <section className="calm close-line">
      <div className="wrap" data-stagger="80">
        <h2 className="d2 r">Get the numbers before anything sells.</h2>
        <p className="lede r m-hide">
          Tell us what has to sell. We&apos;ll tell you what it would likely
          clear and who would sell it. Free, even if you go elsewhere.
        </p>
        <p className="lede r m-only">Free, even if you go elsewhere.</p>
        <div className="pills r">
          <a className="pill dark" href="/start">
            Get my numbers <sub>→</sub>
          </a>
          <a className="pill line" href="mailto:help@falco.llc">
            help@falco.llc
          </a>
        </div>
      </div>
    </section>
  )
}

function Founder() {
  const creds = [
    { k: "Tennessee auctioneer", v: "Licensed, #7622" },
    { k: "Tennessee affiliate broker license", v: "Obtained November 18, 2026; not currently affiliated with a firm" },
    { k: "Based in", v: "Nashville, Tennessee" },
  ]
  return (
    <section className="calm founder">
      <div className="wrap">
        <div className="founder-grid">
          <div className="founder-photo r">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/media/patrick.jpg" alt="Patrick Armour, founder of FALCO" loading="lazy" />
          </div>
          <div data-stagger="80">
            <p className="lbl r">Meet the founder</p>
            <h2 className="d2 r">Patrick Armour</h2>
            <p className="founder-role r">Founder and CEO</p>
            <p className="lede r m-hide">
              I&apos;m a licensed Tennessee auctioneer. I started FALCO after
              watching the same thing happen again and again: a death, a debt
              or a deadline, and people selling what they had for far less than
              it was worth, just because they ran out of time.
            </p>
            <p className="lede r m-hide">
              An open auction can create competition. Buyers bid, and the price comes
              from the market instead of whoever showed up first. My job is to
              get every asset to the firm that will sell it best, and to tell
              you the truth about the numbers, even when the answer is not us.
            </p>
            <dl className="founder-creds r">
              {creds.map((c) => (
                <div key={c.k}>
                  <dt>{c.k}</dt>
                  <dd>{c.v}</dd>
                </div>
              ))}
            </dl>
            <blockquote className="founder-mission r">
              Nothing should sell for less than it&apos;s worth just because
              someone ran out of time.
            </blockquote>
            <p className="r">
              <a className="pill line" href="mailto:pat@falco.llc">
                Write to me: pat@falco.llc
              </a>
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
