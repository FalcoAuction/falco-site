import Link from "next/link"
import { Head, titleCase } from "@/app/crm/ui"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { CO_COUNTIES, CO_SOURCES, CO_PAGE_SIZE, coloradoFilters } from "@/lib/colorado-research"

export const dynamic = "force-dynamic"
type Row = { id: string; county: string | null; property_address: string | null; reported_owner: string | null;
  case_number: string | null; filed: string | null; observed: string | null; original_sale: string | null }

export default async function ColoradoResearch({ searchParams }: { searchParams: Promise<{ county?: string; page?: string }> }) {
  const { county, page } = coloradoFilters(await searchParams)
  let rows: Row[] = []
  let error: string | null = null
  if (supabaseAdmin) {
    let query = supabaseAdmin.from("homeowner_requests_staging")
      .select("id,county,property_address,reported_owner:raw_payload->co_ned->>current_owner,case_number:raw_payload->>case_number,filed:raw_payload->>filed,observed:raw_payload->>source_checked_on,original_sale:raw_payload->>original_sale_date")
      .in("bot_source", CO_SOURCES).eq("raw_payload->>state", "CO").eq("raw_payload->>co_public_report", "true")
    if (county) query = query.ilike("county", county)
    const result = await query.order("staged_at", { ascending: false }).order("id", { ascending: false })
      .range((page - 1) * CO_PAGE_SIZE, page * CO_PAGE_SIZE)
    rows = (result.data ?? []) as unknown as Row[]
    error = result.error ? "Colorado records could not be loaded." : null
  } else error = "Database not configured."
  const href = (next: number) => `/crm/leads/research/colorado?${new URLSearchParams({ county, page: String(next) })}`
  return <>
    <Head title="Colorado research" sub="Published Notices of Election and Demand. Current status, title, authority, payoff and financial runway require verification.">
      <Link href="/crm/leads/research">All research</Link>
    </Head>
    <form className="crm-toolbar">
      <span>State: Colorado</span>
      <select className="crm-select" name="county" aria-label="County" defaultValue={county}>
        <option value="">All covered counties</option>
        {CO_COUNTIES.map(c => <option key={c} value={c}>{titleCase(c)}</option>)}
      </select><button className="crm-btn" type="submit">Filter</button>
    </form>
    {error && <p className="crm-error">{error}</p>}
    <table className="crm-table"><thead><tr><th>Case / report-listed owner</th><th>County / address</th><th>NED / observation date</th><th>Review</th></tr></thead>
      <tbody>{rows.slice(0, CO_PAGE_SIZE).map(r => <tr key={r.id}>
        <td><Link href={`/crm/leads/${r.id}`}>{r.case_number || "Published NED"}</Link><div className="secondary">{r.reported_owner || "Not recorded"}</div></td>
        <td>{titleCase(r.county)}<div className="secondary">{r.property_address || "Address unverified"}</div></td>
        <td>{r.filed?.slice(0, 10) || "Not recorded"}<div className="secondary">Read {r.observed || "date unknown"}</div></td>
        <td>Research hold<div className="secondary">Current status unknown{r.original_sale ? ` · Original sale ${r.original_sale.slice(0, 10)} (unverified)` : ""}</div></td>
      </tr>)}</tbody></table>
    {!error && !rows.length && <p className="crm-empty">No Colorado records on this page.</p>}
    <nav className="crm-toolbar" aria-label="Colorado pages">
      {page > 1 && <Link href={href(page - 1)}>Previous</Link>}<span>Page {page}</span>
      {rows.length > CO_PAGE_SIZE && <Link href={href(page + 1)}>Next</Link>}
    </nav>
  </>
}
