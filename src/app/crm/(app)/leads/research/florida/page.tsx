import Link from "next/link"
import { Head, titleCase } from "@/app/crm/ui"
import { supabaseAdmin } from "@/lib/supabase-admin"

export const dynamic = "force-dynamic"
const COUNTIES = ["hillsborough", "pinellas", "citrus", "bay", "calhoun", "desoto", "dixie", "hardee", "hernando", "highlands", "holmes", "madison", "okeechobee", "osceola", "sumter", "suwannee", "taylor", "miami-dade"]
const SOURCES = ["fl_hillsborough_clerk", "fl_pinellas_clerk", "fl_citrus_clerk", "fl_miami_tax", ...COUNTIES.filter(c => !["hillsborough", "pinellas", "citrus", "miami-dade"].includes(c)).map(c => `fl_${c}_foreclosure`), "fl_hernando_filings"]
const PAGE_SIZE = 50
type Row = { id: string; county: string | null; owner_name_records: string | null; distress_type: string | null;
  case_number: string | null; sale_date: string | null; observed: string | null; public_report: boolean | null; filed: string | null; candidate_count: number | null; held: boolean | null;
  parcel_id: string | null; historical: boolean | null; tax_year: number | null }

export default async function FloridaResearch({ searchParams }: { searchParams: Promise<{ county?: string; page?: string; signal?: string }> }) {
  const sp = await searchParams
  const county = COUNTIES.includes(sp.county ?? "") ? sp.county! : ""
  const signal = ["filing", "sale", "all"].includes(sp.signal ?? "") ? sp.signal! : "filing"
  const page = /^[1-9]\d{0,3}$/.test(sp.page ?? "") ? Number(sp.page) : 1
  let rows: Row[] = []
  let error: string | null = null
  if (supabaseAdmin) {
    let query = supabaseAdmin.from("homeowner_requests_staging")
      .select("id,county,owner_name_records,distress_type,case_number:raw_payload->>case_number,sale_date:trustee_sale_date,observed:raw_payload->>source_checked_on,public_report:raw_payload->fl_public_report,filed:raw_payload->>filed,candidate_count:raw_payload->parcel_candidate_count,held:raw_payload->court_subject_unverified,parcel_id:raw_payload->>parcel_id,historical:raw_payload->historical_notice,tax_year:raw_payload->tax_year")
      .in("bot_source", SOURCES).eq("raw_payload->>state", "FL")
    if (signal === "filing") query = query.eq("distress_type", "LIS_PENDENS")
    if (signal === "sale") query = query.eq("distress_type", "FORECLOSURE")
    if (county) query = query.ilike("county", county)
    const result = await query.order("staged_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    rows = (result.data ?? []) as unknown as Row[]
    error = result.error ? "Florida records could not be loaded." : null
  } else error = "Database not configured."
  const href = (next: number) => `/crm/leads/research/florida?${new URLSearchParams({ county, signal, page: String(next) })}`
  return <>
    <Head title="Florida research" sub="Published filings and sale reports. Records are dated observations. Verify current case status, title and authority before routing.">
      <Link href="/crm/leads?view=florida">Florida ranked leads</Link>
    </Head>
    <form className="crm-toolbar">
      <span>State: Florida</span>
      <select className="crm-select" name="county" aria-label="County" defaultValue={county}>
        <option value="">All covered counties</option>
        {COUNTIES.map(c => <option key={c} value={c}>{titleCase(c)}</option>)}
      </select><select className="crm-select" name="signal" aria-label="Signal" defaultValue={signal}><option value="filing">Early foreclosure filings</option><option value="sale">Published foreclosure sales</option><option value="all">All research records</option></select><button className="crm-btn" type="submit">Filter</button>
    </form>
    {error && <p className="crm-error">{error}</p>}
    <table className="crm-table"><thead><tr><th>Case / owner</th><th>County</th><th>Signal / date</th><th>Parcel candidates</th></tr></thead>
      <tbody>{rows.slice(0, PAGE_SIZE).map(r => <tr key={r.id}>
        <td><Link href={`/crm/leads/${r.id}`}>{r.case_number || r.parcel_id || "Public record"}</Link><div className="secondary">{r.owner_name_records || "Owner unverified"}</div></td>
        <td>{titleCase(r.county)}</td><td>{r.historical ? `Historical tax notice · ${r.tax_year}` : r.distress_type}<div className="secondary">{(r.sale_date || r.filed)?.slice(0, 10)}{r.observed ? ` · Read ${r.observed}` : ""}</div></td>
        <td>{r.historical ? "Current unpaid status unverified" : r.held ? `${r.candidate_count ?? 0} · Subject unverified` : "Existing record; review required"}</td>
      </tr>)}</tbody></table>
    {!error && !rows.length && <p className="crm-empty">No Florida records on this page.</p>}
    <nav className="crm-toolbar" aria-label="Florida pages">
      {page > 1 && <Link href={href(page - 1)}>Previous</Link>}<span>Page {page}</span>
      {rows.length > PAGE_SIZE && <Link href={href(page + 1)}>Next</Link>}
    </nav>
  </>
}
