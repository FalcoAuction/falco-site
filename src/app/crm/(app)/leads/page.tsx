// Leads: the nightly ranked list (lead_opportunities) as saved views,
// plus the commercial, land and high-value asset buckets other bots tag
// on staging rows (property_lane, aircraft, personal_property). Status comes from the dialer
// workflow, so a lead worked in the dialer shows here too.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import {
  BUCKETS, LAND_REVIEW_PAGE_SIZE, PP_LANE_LABEL, VIEWS, bucketCounts, latestOpportunityDay, listBucket, listLeads, viewCounts,
  type BucketKey, type BucketRow, type GradeFilter, type LeadRow, type ViewKey,
} from "@/lib/crm-data"
import { Icon } from "@/app/crm/icons"
import { RowLink } from "@/app/crm/row-link"
import { Head, SalePill, StatusPill, compactMoney, money, relTime, shortDate, titleCase } from "@/app/crm/ui"
import { ROUTING_OUTCOME_TONE, routedLabel, type RoutedTag } from "@/lib/partner-routing"
import { valueChecks } from "@/lib/value-range-server"

export const dynamic = "force-dynamic"

const COUNTIES = ["davidson", "rutherford", "williamson", "sumner", "wilson", "montgomery", "maury", "robertson", "dickson", "cheatham", "hamilton", "shelby", "knox"]
// Daily views get a tab; the situation views (foreclosure, estates, tax...)
// live in the toolbar's Type dropdown.
const TAB_VIEWS: ViewKey[] = ["all", "soon", "working", "routed"]
const GRADES: { key: GradeFilter; label: string }[] = [
  { key: "qualified", label: "Qualified" }, { key: "A", label: "A" }, { key: "B", label: "B" }, { key: "C", label: "C" }, { key: "all", label: "All tagged" },
]

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ view?: string; county?: string; q?: string; grade?: string; assets?: string; land?: string; page?: string; type?: string }> }) {
  await requireCrmSession()
  const sp = await searchParams
  const bucket = BUCKETS.find((b) => b.key === sp.view)?.key as BucketKey | undefined
  const view = (VIEWS.some((v) => v.key === sp.view) ? sp.view : "all") as ViewKey
  const current = bucket ?? view
  const county = sp.county && COUNTIES.includes(sp.county) ? sp.county : undefined
  const q = sp.q?.trim().slice(0, 80) || undefined
  const grade = GRADES.some((g) => g.key === sp.grade) ? (sp.grade as GradeFilter) : undefined

  // CRE and Land filter by distress type, like the residential Type views.
  const typeKey = (bucket === "commercial" || bucket === "land") && sp.type && /^[a-z0-9_]{2,40}$/.test(sp.type) ? sp.type : undefined
  const researchLand = bucket === "land" && sp.land === "research"
  const landOpportunities = bucket === "land" && sp.land === "opportunities"
  const page = sp.page && /^[1-9]\d{0,5}$/.test(sp.page) ? Number(sp.page) : 1
  const research = researchLand || bucket === "assets" && (sp.assets === "research" || sp.assets === "prospects")
  const [ranked, bucketData, bCounts] = await Promise.all([
    bucket ? Promise.resolve(null) : listLeads(view, { county, q }),
    bucket ? listBucket(bucket, { grade, county, q, research, landOpportunities, page, prospects: sp.assets === "prospects", type: typeKey }) : Promise.resolve(null),
    bucketCounts(),
  ])
  const day = ranked?.day ?? null
  // Rows whose value figures disagree widely: one read for the rows shown.
  const checks = ranked ? await valueChecks(ranked.rows) : new Map<string, string>()
  const counts = await viewCounts(day ?? (await latestOpportunityDay()))
  const keep = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ county, q, ...extra })) if (v) p.set(k, v)
    return `/crm/leads?${p}`
  }
  const rowsShown = bucketData?.rows.length ?? ranked?.rows.length ?? 0
  const error = bucketData?.error ?? ranked?.error

  return (
    <>
      <Head title="Leads" sub={bucket ? undefined : day ? `Ranked ${shortDate(day)}` : "No ranking yet"}>
        <div className="crm-seg" role="group" aria-label="Lead type">
          <Link href={keep({ view: "all" })} aria-current={!bucket ? "page" : undefined}>
            Residential <span title="Nightly ranked snapshot before ownership review" className="crm-faint" style={{ marginLeft: 5 }}>{counts.all ?? 0}</span>
          </Link>
          {BUCKETS.map((b) => (
            <Link key={b.key} href={keep({ view: b.key })} aria-current={b.key === bucket ? "page" : undefined}>
              {b.label} {b.key === "land" ? bucket === "land" && !researchLand && !landOpportunities && <span className="crm-faint">{bucketData?.grades.qualified}</span>
                : <span className="crm-faint" style={{ marginLeft: 5 }}>{Number.isNaN(bCounts[b.key]) ? "?" : bCounts[b.key]}</span>}
            </Link>
          ))}
        </div>
      </Head>
      {!bucket ? (
        <nav className="crm-views" aria-label="Saved views">
          <Link href="/crm/leads/pilot">Pilot worklist</Link>
          {VIEWS.filter((v) => TAB_VIEWS.includes(v.key)).map((v) => (
            <Link key={v.key} href={keep({ view: v.key })} aria-current={v.key === current ? "page" : undefined}>
              {v.label}{counts[v.key] != null ? <span className="n" title="Nightly ranked snapshot before ownership review">{counts[v.key]}</span> : null}
            </Link>
          ))}
          <Link href="/crm/leads/research">Research</Link>
        </nav>
      ) : null}
      {bucket === "land" && <nav className="crm-views" aria-label="Land qualification">
        <Link href={keep({ view: "land", type: typeKey })} aria-current={!researchLand && !landOpportunities ? "page" : undefined}>Land inventory</Link>
        <Link href={keep({ view: "land", land: "opportunities", type: typeKey })} aria-current={landOpportunities ? "page" : undefined}>Corroborated opportunities</Link>
        <Link href={keep({ view: "land", land: "research", type: typeKey })} aria-current={researchLand ? "page" : undefined}>Ownership research</Link>
      </nav>}
      {bucket === "assets" && <nav className="crm-views" aria-label="Asset qualification">
        <Link href={keep({ view: "assets" })} aria-current={!research ? "page" : undefined}>High-value inventory</Link>
        <Link href={keep({ view: "assets", assets: "research" })} aria-current={sp.assets === "research" ? "page" : undefined}>Research and holds</Link>
        <Link href={keep({ view: "assets", assets: "prospects" })} aria-current={sp.assets === "prospects" ? "page" : undefined}>Qualified research prospects</Link>
      </nav>}
      <form className="crm-toolbar" action="/crm/leads">
        {bucket ? <input type="hidden" name="view" value={current} /> : (
          <select className="crm-select" name="view" defaultValue={view} aria-label="Lead type">
            <option value={TAB_VIEWS.includes(view) ? view : "all"}>All types</option>
            {VIEWS.filter((v) => !TAB_VIEWS.includes(v.key)).map((v) => (
              <option key={v.key} value={v.key}>{v.label}{counts[v.key] != null ? ` (${counts[v.key]})` : ""}</option>
            ))}
          </select>
        )}
        {(researchLand || landOpportunities) && <input type="hidden" name="land" value={sp.land} />}
        {bucket === "assets" && research && <input type="hidden" name="assets" value={sp.assets} />}
        {grade ? <input type="hidden" name="grade" value={grade} /> : null}
        <div style={{ position: "relative" }}>
          <span className="crm-faint" style={{ position: "absolute", left: 9, top: 8 }}><Icon name="search" size={14} /></span>
          <input className="crm-input" name="q" defaultValue={q} placeholder={bucket === "land" ? "Address, parcel or owner" : "Address or owner"} style={{ paddingLeft: 30, width: 240 }} />
        </div>
        <select className="crm-select" name="county" defaultValue={county ?? ""}>
          <option value="">All counties</option>
          {COUNTIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}
        </select>
        {(bucket === "commercial" || bucket === "land") && bucketData ? (
          <select className="crm-select" name="type" defaultValue={typeKey ?? ""} aria-label="Distress type">
            <option value="">All types</option>
            {bucketData.types.map((t) => <option key={t.key} value={t.key}>{t.label} ({t.n})</option>)}
          </select>
        ) : null}
        <button className="crm-btn" type="submit">Filter</button>
        {(county || q || typeKey) ? <Link className="crm-btn ghost" href={keep({ view: current, land: bucket === "land" ? sp.land : undefined, assets: sp.assets, county: undefined, q: undefined })}>Clear</Link> : null}
        {bucket && bucket !== "assets" && !researchLand && !landOpportunities && bucketData ? (
          <div className="crm-seg" role="group" aria-label="Grade">
            {GRADES.map((g) => (
              <Link key={g.key} href={keep({ view: bucket, grade: g.key === "qualified" ? undefined : g.key, type: typeKey })}
                aria-current={(grade ?? "qualified") === g.key ? "page" : undefined}>
                {g.label} <span className="crm-faint" style={{ marginLeft: 4 }}>{bucketData.grades[g.key]}</span>
              </Link>
            ))}
          </div>
        ) : null}
        <span style={{ flex: 1 }} />
        <span className="crm-faint">
          {rowsShown} shown
          {ranked && !bucket ? ` · ${ranked.rows.filter((r) => !r.has_phone).length} need a phone` : ""}
        </span>
      </form>
      {error ? <div className="crm-body"><div className="crm-error">{error}</div></div> : null}
      {rowsShown === 0 && !error ? <div className="crm-empty">Nothing in this view.</div>
        : bucket === "assets" ? <AssetTable rows={bucketData!.rows} />
        : bucket ? <LaneTable rows={bucketData!.rows} lane={bucket} />
        : <RankedTable rows={ranked!.rows} checks={checks} />}
      {(researchLand || landOpportunities) && bucketData && !error && <nav className="crm-toolbar" aria-label="Land results pages">
        {page > 1 && <Link className="crm-btn" href={keep({ view: "land", land: sp.land, page: String(page - 1), type: typeKey })}>Previous</Link>}
        <span>Page {page} · {bucketData.grades.all} parcels</span>
        {page * LAND_REVIEW_PAGE_SIZE < bucketData.grades.all && <Link className="crm-btn" href={keep({ view: "land", land: sp.land, page: String(page + 1), type: typeKey })}>Next</Link>}
      </nav>}
    </>
  )
}

function RoutedPill({ routed }: { routed?: RoutedTag | null }) {
  return routed ? <span className={`pill ${routed.outcome ? ROUTING_OUTCOME_TONE[routed.outcome] : "blue"}`} style={{ marginLeft: 6 }}>{routedLabel(routed)}</span> : null
}

function RankedTable({ rows, checks }: { rows: LeadRow[]; checks: Map<string, string> }) {
  return (
    <table className="crm-table">
      <thead>
        <tr>
          <th>Property</th><th className="hide-sm">Situation</th><th>Status</th><th className="hide-sm">Sale</th>
          <th className="num hide-sm hide-md">Value</th><th className="num">Fee</th><th className="hide-sm hide-md">Reach</th><th className="hide-sm hide-md">Last touch</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <RowLink key={r.staging_id} href={`/crm/leads/${r.staging_id}`}>
            <td>
              <div className="primary-cell">{r.property_address}</div>
              <div className="secondary">{titleCase(r.owner_name) || "Owner unknown"} · {titleCase(r.county)}{r.others?.length ? ` · ${r.others.length + 1} records` : ""}</div>
            </td>
            <td className="hide-sm"><span className="crm-muted">{r.fit_label}</span></td>
            <td><StatusPill status={r.status} /><RoutedPill routed={r.routed} /></td>
            <td className="hide-sm"><SalePill date={r.sale_date} /></td>
            <td className="num hide-sm hide-md crm-muted">{compactMoney(r.property_value)}{checks.has(r.staging_id) ? <div><span className="pill amber" title={checks.get(r.staging_id)}>Check value</span></div> : null}</td>
            <td className="num">{money(r.expected_fee)}</td>
            <td className="hide-sm hide-md">{r.has_phone ? "Phone" : <span className="crm-faint">Mail only</span>}</td>
            <td className="hide-sm hide-md crm-faint">{relTime(r.last_contact_at) || ""}</td>
          </RowLink>
        ))}
      </tbody>
    </table>
  )
}

const GRADE_TONE: Record<string, string> = { A: "green", B: "blue", C: "" }
const CONTACT: Record<string, string> = { phone: "Phone", email: "Email", mail: "Mail only", owner_mailing: "Mail only" }

function LaneTable({ rows, lane }: { rows: BucketRow[]; lane: "commercial" | "land" }) {
  return (
    <table className="crm-table">
      <thead>
        <tr>
          <th>Property</th><th>{lane === "land" ? "Qualification" : "Grade"}</th><th className="hide-sm">{lane === "land" ? "Land" : "Type"}</th>
          <th className="hide-sm">Distress</th><th>Status</th><th className="num hide-sm hide-md">Value</th><th className="hide-sm hide-md">Contact</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const t = r.lane
          return (
            <RowLink key={r.staging_id} href={`/crm/leads/${r.staging_id}`}>
              <td>
                <div className="primary-cell">{r.property_address ?? "No address"}</div>
                <div className="secondary">{titleCase(r.owner_name) || "Owner unknown"} · {titleCase(r.county)}{t?.out_of_state_owner ? " · out of state" : ""}</div>
              </td>
              <td>{r.landEvidence ? <><span className="pill">{r.landEvidence.corroborated ? "Corroborated" : "Research only"}</span><div className="secondary" style={{ whiteSpace: "pre-wrap" }}>{r.landEvidence.parcel || "Parcel unverified"}</div></> : t?.grade ? <span className={`pill ${GRADE_TONE[t.grade]}`}>{t.grade}</span> : <span className="crm-faint" title={t?.exclude_reason ?? ""}>{t?.exclude_reason ? "Excluded" : "Ungraded"}</span>}</td>
              <td className="hide-sm crm-muted">
                {titleCase((t?.subtype ?? "").replace(/_/g, " ")) || (lane === "land" ? "Vacant land" : "Commercial")}
                {t?.acres ? ` · ${Number(t.acres).toFixed(t.acres < 10 ? 2 : 0)} ac` : ""}
                {r.landEvidence?.corroborated === false ? null : lane === "land" && t?.land_flip?.score ? <span className="pill accent" style={{ marginLeft: 6 }}>Flip {t.land_flip.score}</span> : null}
              </td>
              <td className="hide-sm">
                <span className="crm-muted">{r.bot_source === "warn_notices" ? "TN WARN employment notice" : titleCase((r.distress_type ?? "").replace(/_/g, " "))}</span>
                {r.landEvidence?.events.map((event, i) => <div key={i} className="secondary">
                  {event.label} · {event.status.replaceAll("_", " ")} {event.published || event.sale}
                </div>)}
                {!r.landEvidence && t?.stacked_distress?.length ? <span className="pill red" style={{ marginLeft: 6 }}>Stacked</span> : null}
              </td>
              <td><StatusPill status={r.status} /><RoutedPill routed={r.routed} /></td>
              <td className="num hide-sm hide-md crm-muted">{compactMoney(r.property_value)}</td>
              <td className="hide-sm hide-md crm-muted">{r.landEvidence && !r.landEvidence.corroborated ? "Research only" : CONTACT[t?.contact_tier ?? ""] ?? titleCase((t?.contact_tier ?? "").replace(/_/g, " "))}</td>
            </RowLink>
          )
        })}
      </tbody>
    </table>
  )
}

// Routable leads first; court, marina, Florida and duplicate leads are
// relationships to work, not sellers to route.
function AssetTable({ rows }: { rows: BucketRow[] }) {
  return (
    <table className="crm-table">
      <thead><tr><th>Owner</th><th>Asset</th><th className="hide-sm">Grade</th><th className="hide-sm">Why they are here</th><th>Status</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const a = r.aircraft?.[0]
          const p = r.pp
          const kinds = (p?.categories ?? []).map((c) => c.replace(/_/g, " ")).join(", ")
          return (
            <RowLink key={r.staging_id} href={`/crm/leads/${r.staging_id}`}>
              <td>
                <div className="primary-cell">{titleCase(r.owner_name) || "Owner unknown"}</div>
                <div className="secondary">{r.property_address ?? a?.registrant_address} · {titleCase(r.county)}</div>
              </td>
              <td>
                {a ? <><span>{a.aircraft}</span><div className="secondary">{a.n_number}{p?.routable === false ? " · FAA registry research" : ""}{(r.aircraft?.length ?? 0) > 1 ? ` + ${(r.aircraft?.length ?? 1) - 1} more` : ""}</div></>
                  : p ? <><span>{PP_LANE_LABEL[p.lane] ?? p.lane}</span><div className="secondary">{kinds}</div></> : null}
              </td>
              <td className="hide-sm">
                {p?.grade ? <span className={`pill ${GRADE_TONE[p.grade]}`}>{p.grade}</span> : null}
                {p?.est_value_min ? <div className="secondary">~{compactMoney(p.est_value_min)}+</div> : null}
              </td>
              <td className="hide-sm">
                <span className="crm-muted">{r.bot_source === "warn_notices" ? "TN WARN employment notice" : titleCase((r.distress_type ?? "").replace(/_/g, " "))}</span>
                {p?.qualification && <div>{p.qualification.replaceAll("_", " ")}</div>}
                {p?.next_action && <div className="secondary">{p.next_action}</div>}
                {p?.routable === false && p.not_routable_reason ? <div className="secondary">{p.not_routable_reason}</div>
                  : p?.primary_contact ? <div className="secondary">Start with: {p.primary_contact}</div> : null}
                {p?.signals?.[0] ? <div className="secondary">{p.signals[0].length > 90 ? `${p.signals[0].slice(0, 90)}...` : p.signals[0]}</div>
                  : a?.match_type ? <div className="secondary">Matched by {a.match_type.replace(/_/g, " ")}</div> : null}
              </td>
              <td><StatusPill status={r.status} /><RoutedPill routed={r.routed} /></td>
            </RowLink>
          )
        })}
      </tbody>
    </table>
  )
}
