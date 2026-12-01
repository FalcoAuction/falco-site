import Link from "next/link"
import { Head, titleCase } from "@/app/crm/ui"
import { supabaseAdmin } from "@/lib/supabase-admin"

export const dynamic = "force-dynamic"
const COUNTIES = ["hillsborough", "pinellas", "citrus", "miami-dade"]
const SOURCES = ["fl_hillsborough_clerk", "fl_pinellas_clerk", "fl_citrus_clerk", "fl_miami_tax"]
const PAGE_SIZE = 50
type Row = { id: string; county: string | null; owner_name_records: string | null; distress_type: string | null;
  case_number: string | null; filed: string | null; candidate_count: number | null; held: boolean | null;
  parcel_id: string | null; historical: boolean | null; tax_year: number | null }

export default async function FloridaResearch({ searchParams }: { searchParams: Promise<{ county?: string; page?: string }> }) {
  const sp = await searchParams
  const county = COUNTIES.includes(sp.county ?? "") ? sp.county! : ""
  const page = /^[1-9]\d{0,3}$/.test(sp.page ?? "") ? Number(sp.page) : 1
  let rows: Row[] = []
  let error: string | null = null
  if (supabaseAdmin) {
    let query = supabaseAdmin.from("homeowner_requests_staging")
      .select("id,county,owner_name_records,distress_type,case_number:raw_payload->>case_number,filed:raw_payload->>filed,candidate_count:raw_payload->parcel_candidate_count,held:raw_payload->court_subject_unverified,parcel_id:raw_payload->>parcel_id,historical:raw_payload->historical_notice,tax_year:raw_payload->tax_year")
      .in("bot_source", SOURCES).eq("raw_payload->>state", "FL")
    if (county) query = query.ilike("county", county)
    const result = await query.order("staged_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    rows = (result.data ?? []) as unknown as Row[]
    error = result.error ? "Florida records could not be loaded." : null
  } else error = "Database not configured."
  const href = (next: number) => `/crm/leads/research/florida?${new URLSearchParams({ county, page: String(next) })}`
  return <>
    <Head title="Florida research" sub="Court filings and historical tax notices. Verify the property and current distress status before routing.">
      <Link href="/crm/leads?view=florida">Florida ranked leads</Link>
    </Head>
    <form className="crm-toolbar">
      <span>State: Florida</span>
      <select className="crm-select" name="county" aria-label="County" defaultValue={county}>
        <option value="">All four counties</option>
        {COUNTIES.map(c => <option key={c} value={c}>{titleCase(c)}</option>)}
      </select><button className="crm-btn" type="submit">Filter</button>
    </form>
    {error && <p className="crm-error">{error}</p>}
    <table className="crm-table"><thead><tr><th>Case / owner</th><th>County</th><th>Filing</th><th>Parcel candidates</th></tr></thead>
      <tbody>{rows.slice(0, PAGE_SIZE).map(r => <tr key={r.id}>
        <td><Link href={`/crm/leads/${r.id}`}>{r.case_number || r.parcel_id || "Public record"}</Link><div className="secondary">{r.owner_name_records || "Owner unverified"}</div></td>
        <td>{titleCase(r.county)}</td><td>{r.historical ? `Historical tax notice · ${r.tax_year}` : r.distress_type}<div className="secondary">{r.filed?.slice(0, 10)}</div></td>
        <td>{r.historical ? "Current unpaid status unverified" : r.held ? `${r.candidate_count ?? 0} · Subject unverified` : "Existing record; review required"}</td>
      </tr>)}</tbody></table>
    {!error && !rows.length && <p className="crm-empty">No Florida records on this page.</p>}
    <nav className="crm-toolbar" aria-label="Florida pages">
      {page > 1 && <Link href={href(page - 1)}>Previous</Link>}<span>Page {page}</span>
      {rows.length > PAGE_SIZE && <Link href={href(page + 1)}>Next</Link>}
    </nav>
  </>
}
