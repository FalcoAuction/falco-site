// Auction firms: the firms Patrick is talking to, each with its contact and
// the public sales data FALCO already pulled. No terms are signed.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { AUCTION_FIRMS, PARTNER_CONTACT_SOURCE, telHref, type AuctionFirm } from "@/lib/auction-firms"
import { Head } from "@/app/crm/ui"
import { FirmScoreboard } from "./scoreboard"

export const dynamic = "force-dynamic"

const fullDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""

type ContactRow = { person_name: string | null; phone: string | null; source_ref: string | null }

function dataStatus(f: AuctionFirm): { label: string; tone: string } {
  if (f.sales) return { label: `${f.sales.auctions.toLocaleString("en-US")} auctions pulled ${fullDate(f.sales.pulled_on)}`, tone: "green" }
  if (f.trackRecord) return { label: `${f.trackRecord.sales_used} deed-checked sales`, tone: "green" }
  if (f.research) return { label: "Research note only", tone: "amber" }
  return { label: "No data pulled", tone: "red" }
}

export default async function FirmsPage() {
  await requireCrmSession()
  const saved = new Map<string, ContactRow>()
  if (supabaseAdmin) {
    const r = await supabaseAdmin.from("outreach_contacts").select("person_name,phone,source_ref")
      .eq("kind", "auction_firm").eq("source", PARTNER_CONTACT_SOURCE).limit(50)
    for (const c of (r.data ?? []) as ContactRow[]) {
      const slug = c.source_ref?.split(":")[0]
      if (slug && !saved.has(slug)) saved.set(slug, c)
    }
  }
  return (
    <>
      <Head title="Auction firms" sub="No terms signed with any firm" />
      <FirmScoreboard />
      <div className="crm-body" style={{ paddingTop: 0, paddingBottom: 0 }}><div className="crm-section-label">Contacts</div></div>
      <table className="crm-table">
        <thead><tr><th>Firm</th><th>Contact</th><th>Phone</th><th className="hide-sm">Sales data</th></tr></thead>
        <tbody>
          {AUCTION_FIRMS.map((f) => {
            const c = saved.get(f.slug)
            const name = c?.person_name ?? f.contact.name
            const phone = c?.phone ?? f.contact.phone
            const st = dataStatus(f)
            return (
              <tr key={f.slug}>
                <td><Link href={`/crm/firms/${f.slug}`} className="primary-cell">{f.name}</Link>{f.role || f.followUp ? <div className="secondary">{[f.role, f.followUp].filter(Boolean).join(" · ")}</div> : null}</td>
                <td>{name}{c ? null : <div className="secondary">Not saved to the CRM yet</div>}</td>
                <td><a href={telHref(phone)}>{phone}</a></td>
                <td className="hide-sm"><span className={`pill ${st.tone}`}>{st.label}</span></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </>
  )
}
