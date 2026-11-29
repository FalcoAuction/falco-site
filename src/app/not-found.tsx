import Link from "next/link"
import { PageHead, PageSec, SitePage, WHY_AUCTION_HREF } from "./v2/site-page"
import { SITUATIONS } from "./v2/situations"

// Every unmatched URL, and every notFound() call, lands here. It keeps the
// 404 status (Next also marks it noindex), so search engines drop the URL
// while a visitor still gets the site's frame and a way back in.
export const metadata = {
  title: "Page not found | FALCO",
  description: "That page moved or never existed. Start from the FALCO home page, a situation or a guide.",
}

export default function NotFound() {
  return (
    <SitePage>
      <PageHead
        label="Page not found"
        title="That page moved, or never existed."
        lede="If you followed an old link, what you were after is probably still here under a new address. Start from home, or pick where you are below. Talking to us costs you nothing."
      >
        <div className="pills">
          <Link className="pill dark" href="/">
            Go home <sub>→</sub>
          </Link>
          <Link className="pill line" href="/start">
            Tell us what has to sell <sub>→</sub>
          </Link>
        </div>
      </PageHead>
      <PageSec label="Where people usually go" title="Pick up from here.">
        <div className="sitgrid">
          {SITUATIONS.map((s) => (
            <Link key={s.slug} className="sit r" href={`/situations/${s.slug}`}>
              <h3>{s.label}</h3>
              <p>{s.short}</p>
            </Link>
          ))}
        </div>
        <div className="pills r" style={{ marginTop: "clamp(32px,4vw,48px)" }}>
          <Link className="pill line" href="/guides">Guides <sub>→</sub></Link>
          <Link className="pill line" href="/foreclosure">Foreclosures by county <sub>→</sub></Link>
          <Link className="pill line" href={WHY_AUCTION_HREF}>Why auction <sub>→</sub></Link>
        </div>
      </PageSec>
    </SitePage>
  )
}
