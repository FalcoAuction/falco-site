// The firm page's one link to the monthly scorecard. Its own file so the page adds one line.

import Link from "next/link"

export function ScorecardLink({ slug }: { slug: string }) {
  return (
    <div className="crm-muted" style={{ fontSize: 13 }}>
      <Link href={`/crm/firms/${slug}/scorecard`} style={{ color: "var(--accent)", fontWeight: 500 }}>Monthly scorecard</Link>
      {" "}What was sent to this firm each month and how it was answered. Opens a page you can print.
    </div>
  )
}
