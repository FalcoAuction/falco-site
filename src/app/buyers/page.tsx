import BuyerSignupForm from "./buyer-signup-form"
import { AnswersCue, PageHead, PageSec, SitePage } from "../v2/site-page"
import { ogMeta } from "@/lib/og"

export const metadata = {
  title: "Buy Distressed Assets at Auction in Tennessee | FALCO",
  description:
    "Homes, land, vehicles, equipment and more headed to open bidding in Tennessee. Register once and hear about matching auctions when matches are available.",
  alternates: { canonical: "/buyers" },
  ...ogMeta({
    key: "buyers",
    title: "Buy Distressed Assets at Auction in Tennessee | FALCO",
    description: "Homes, land, vehicles, equipment and more headed to open bidding in Tennessee. Register once and hear about matching auctions when matches are available.",
    path: "/buyers",
  }),
}

export default function BuyersLandingPage() {
  return (
    <SitePage>
      <PageHead
        label="For buyers"
        title="Find Tennessee auctions that fit."
        lede="Homes, land, vehicles, equipment and more, headed to open bidding through licensed Tennessee auction firms. Tell us what you buy and we'll tell you when it lists."
      >
        <a className="pill dark" href="#register">
          Register <sub>→</sub>
        </a>
      </PageHead>

      <PageSec label="What you get" title="Three things, no noise.">
        <ul className="rows r">
          <li>
            <b>Matching notices</b>
            <span>An email when a matching auction is available.</span>
          </li>
          <li>
            <b>Open bidding</b>
            <span>In the open, on a set date, with every bid visible.</span>
          </li>
          <li>
            <b>Read the sale terms</b>
            <span>FALCO-routed sales use a 10% buyer&rsquo;s premium. Review the firm&rsquo;s terms for taxes, closing costs and any asset-specific charges.</span>
          </li>
        </ul>
      </PageSec>

      <PageSec id="register" label="Register" title="Tell us what you buy." note="Takes 90 seconds. Questions: sales@falco.llc.">
        <div className="pg-form pg-legacy r">
          <BuyerSignupForm />
        </div>
        <AnswersCue />
      </PageSec>

      <PageSec id="answers" label="How it works" title="Three steps.">
        <div className="quiet-steps" data-stagger="90">
          <div className="r">
            <span className="n">Step 01</span>
            <h3 className="d3">You register</h3>
            <p>Tell us what you buy, where, and your price range. We store it. We don&apos;t spam it.</p>
          </div>
          <div className="r">
            <span className="n">Step 02</span>
            <h3 className="d3">We route the sale</h3>
            <p>Sellers come to us when something has to sell. We send it to the firm that sells it best.</p>
          </div>
          <div className="r">
            <span className="n">Step 03</span>
            <h3 className="d3">You bid</h3>
            <p>Inspect it, register with the auction firm and bid on sale day.</p>
          </div>
        </div>
      </PageSec>
    </SitePage>
  )
}
