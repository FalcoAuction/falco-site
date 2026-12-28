// One auction firm, simple first: who to call and any follow-up, then the few
// numbers the pulled data supports, as tiles and two small bar charts. Every
// table, note, source and method sits in one collapsed "All details" block.
// Nothing here is estimated; medians are taken over the deed-checked rows.

import { requireCrmSession } from "@/lib/crm-session"
import { Suspense } from "react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { findFirm, PARTNER_CONTACT_SOURCE, telHref, TRACK_RECORD_META, type AuctionFirm, type McLemoreSales, type TrackRecord } from "@/lib/auction-firms"
import { statedTermsLabel, type StatedSaleTerms } from "@/lib/auction-firms/premium-terms"
import { Head, money, titleCase } from "@/app/crm/ui"
import { ScorecardLink } from "./scorecard-link"
import { Icon } from "@/app/crm/icons"
import { DeskPanel } from "./desk-panel"
import { FirmStanding } from "../scoreboard"

export const dynamic = "force-dynamic"

const fullDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""

type Contact = { id: string; org_name: string | null; person_name: string | null; title: string | null; email: string | null; phone: string | null; mail_city: string | null; county: string | null; meta: Record<string, unknown> | null }

const label = (s: string) => titleCase(s.replace(/_/g, " "))
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null)
const n = (v: number) => v.toLocaleString("en-US")

function median(xs: number[]): number | null {
  const a = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q)
  if (!a.length) return null
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

function tally(xs: string[]): { key: string; n: number }[] {
  const m = new Map<string, number>()
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1)
  return [...m].map(([key, v]) => ({ key, n: v })).sort((a, b) => b.n - a.n)
}

function Source({ href, children }: { href: string | null; children: React.ReactNode }) {
  return href ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>
}

function Tile({ label: l, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="crm-card crm-stat"><div className="label">{l}</div><div className="value">{value}</div>{hint ? <div className="hint">{hint}</div> : null}</div>
}

// Horizontal bars, longest first. Width is the share of the largest row.
function Bars({ title, rows, note }: { title: string; rows: { key: string; n: number }[]; note?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n))
  return (
    <section className="crm-card">
      <div className="crm-card-head"><h2>{title}</h2></div>
      <div className="crm-card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {rows.map((r) => (
          <div key={r.key} style={{ display: "grid", gridTemplateColumns: "minmax(90px, 150px) 1fr 52px", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span className="crm-muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.key}</span>
            <span style={{ height: 8, borderRadius: 4, background: "var(--hover)" }}>
              <span style={{ display: "block", height: 8, borderRadius: 4, width: Math.max(2, (r.n / max) * 100) + "%", background: "var(--accent)" }} />
            </span>
            <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{n(r.n)}</span>
          </div>
        ))}
        {note ? <div className="crm-faint" style={{ fontSize: 12 }}>{note}</div> : null}
      </div>
    </section>
  )
}

function TrackRecordStats({ t }: { t: TrackRecord }) {
  const sales = t.sales
  const prices = sales.map((x) => x.deed_price)
  const ratios = sales.filter((x) => x.appraised_value).map((x) => x.deed_price / (x.appraised_value as number))
  const ratio = median(ratios)
  const last = sales.map((x) => x.auction_date).sort().at(-1) ?? null
  const counties = tally(sales.map((x) => x.county))
  return (
    <>
      <div className="crm-section-label" style={{ margin: "4px 0 0" }}>Real estate sales matched to a recorded deed</div>
      <div className="crm-grid stats">
        <Tile label="Deed-checked sales" value={n(t.sales_used)} hint={"of " + n(t.auctions_checked) + " TN real estate auctions checked" + (t.sales_used < 10 ? "; too few to generalize" : "")} />
        <Tile label="Median deed price" value={money(median(prices))} hint={money(Math.min(...prices)) + " to " + money(Math.max(...prices))} />
        <Tile label="Price vs. appraisal" value={ratio == null ? "None" : Math.round(ratio * 100) + "%"} hint={"median of " + ratios.length + ", vs. current county appraisal"} />
        <Tile label="Auction to deed" value={median(sales.map((x) => x.days)) + " days"} hint="median" />
        <Tile label="Latest checked sale" value={fullDate(last)} hint="auction date" />
      </div>
      <div className="crm-grid two">
        <Bars title="Deed-checked sales by type" rows={t.by_type.map((b) => ({ key: label(b.type), n: b.sales }))} />
        <Bars title="Top counties" rows={counties.slice(0, 5)} note={counties.length > 5 ? counties.length + " counties in all" : undefined} />
      </div>
    </>
  )
}

function PublishedStats({ s }: { s: McLemoreSales }) {
  const top = s.asset_mix.slice(0, 5)
  const rest = s.asset_mix.slice(5).reduce((a, b) => a + b.auctions, 0)
  const bp = s.buyer_premium[0]
  return (
    <>
      <div className="crm-section-label" style={{ margin: "4px 0 0" }}>All auctions, published results</div>
      <div className="crm-grid stats">
        <Tile label="Auctions found" value={n(s.auctions)} hint={fullDate(s.date_range[0]) + " to " + fullDate(s.date_range[1])} />
        <Tile label="High bids total" value={money(s.result_total)} hint={n(s.with_results) + " auctions with results, before premium"} />
        <Tile label="Median auction" value={money(s.result_median)} hint="sum of high bids per auction" />
        {bp ? <Tile label="Usual buyer's premium" value={bp.pct + "%"} hint={"on " + n(bp.auctions) + " of " + n(s.auctions) + " auctions"} /> : null}
      </div>
      <div className="crm-grid two">
        <Bars title="What they sell" rows={[...top.map((a) => ({ key: label(a.type), n: a.auctions })), ...(rest ? [{ key: "Other", n: rest }] : [])]} note="Auctions by type, keyword-classified from titles." />
        <Bars title="Auctions by year" rows={s.by_year.map((y) => ({ key: y.year, n: y.auctions }))} note={"Pulled " + fullDate(s.pulled_on) + "; the last year is partial."} />
      </div>
    </>
  )
}

function sourceLine(firm: AuctionFirm, researchedOn: string | null): string {
  const parts: string[] = []
  if (firm.trackRecord) parts.push("Deed-checked against county parcel records, built " + fullDate(firm.trackRecord.built_on))
  if (firm.sales) parts.push("published results pulled " + fullDate(firm.sales.pulled_on) + " from the firm's Past Sales pages")
  if (!firm.trackRecord && !firm.sales && firm.claims?.length) parts.push("The firm's own public figures from research on " + fullDate(researchedOn ?? "2026-11-08") + ", not verified sale records")
  return parts.length ? parts.join("; ") + ". Sources and method are under All details." : ""
}

export default async function FirmPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireCrmSession()
  const { slug } = await params
  const firm = findFirm(slug)
  if (!firm) notFound()

  let saved: Contact | null = null
  let research: Contact | null = null
  if (supabaseAdmin) {
    const cols = "id,org_name,person_name,title,email,phone,mail_city,county,meta"
    const [c, r] = await Promise.all([
      supabaseAdmin.from("outreach_contacts").select(cols).eq("kind", "auction_firm").eq("source", PARTNER_CONTACT_SOURCE).like("source_ref", slug + ":%").limit(1),
      firm.research
        ? supabaseAdmin.from("outreach_contacts").select(cols).eq("source", firm.research.source).eq("source_ref", firm.research.source_ref).limit(1)
        : Promise.resolve({ data: [] as Contact[] }),
    ])
    saved = ((c.data ?? []) as Contact[])[0] ?? null
    research = ((r.data ?? []) as Contact[])[0] ?? null
  }
  const name = saved?.person_name ?? firm.contact.name
  const phone = saved?.phone ?? firm.contact.phone
  const email = saved?.email ?? firm.contact.email ?? research?.email ?? null
  const rm = research?.meta ?? {}
  const s = firm.sales
  const t = firm.trackRecord
  const specialties = Array.isArray(rm.specialties) ? (rm.specialties as string[]) : []
  const where = research ? [research.mail_city, research.county ? research.county + " County" : null].filter(Boolean).join(", ") : ""
  const hasData = !!(t || s)
  const sources = sourceLine(firm, str(rm.researched_on))

  return (
    <>
      <Head title={firm.name}>
        <Link className="crm-btn ghost" href="/crm/firms"><Icon name="back" />Auction firms</Link>
      </Head>
      <div className="crm-body" style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 1100 }}>
        <section className="crm-card">
          <div className="crm-card-body" style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-0.015em" }}>{name}</div>
              <div className="crm-muted" style={{ marginTop: 2 }}>
                <a href={telHref(phone)}>{phone}</a>
                {email ? <> · <a href={"mailto:" + email}>{email}</a></> : null}
                {where ? <> · {where}</> : null}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                {firm.followUp ? <span className="pill blue">{firm.followUp}</span> : null}
                <span className="pill amber">No terms signed</span>
                {firm.role ? <span className="pill">{firm.role}</span> : null}
              </div>
            </div>
            <a className="crm-btn primary" href={telHref(phone)}><Icon name="calls" />Call {name.split(" ")[0]}</a>
          </div>
          {firm.callNotes || firm.focus ? (
            <div className="crm-card-body" style={{ borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 4 }}>
              {firm.callNotes ? <>
                <div className="crm-section-label" style={{ marginBottom: 2 }}>Call, {fullDate(firm.callNotes.on)}</div>
                {firm.callNotes.notes.map((x) => <div key={x}>{x}</div>)}
              </> : null}
              {firm.focus ? <div className="crm-muted">Focus: {firm.focus}</div> : null}
            </div>
          ) : null}
        </section>
        <Suspense fallback={null}><DeskPanel slug={firm.slug} /></Suspense>
        <ScorecardLink slug={firm.slug} />

        <FirmStanding slug={firm.slug} />
        {t ? <TrackRecordStats t={t} /> : null}
        {s ? <PublishedStats s={s} /> : null}
        {!hasData && firm.claims?.length ? (
          <div className="crm-grid stats">
            {firm.claims.map((c) => <Tile key={c.label} label={c.label} value={c.value} hint={c.hint} />)}
          </div>
        ) : null}
        {!hasData && specialties.length ? (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{specialties.map((x) => <span key={x} className="pill">{label(x)}</span>)}</div>
        ) : null}
        {!hasData ? (
          <div className="crm-note">
            {firm.research ? "No sales records pulled yet: no auction history, results or deed checks." : "Nothing pulled for this firm yet: no research record, sales or deed checks."} What is missing is under All details.
          </div>
        ) : null}
        {sources ? <div className="crm-faint" style={{ fontSize: 12 }}>{sources}</div> : null}
        {saved ? null : <div className="crm-faint" style={{ fontSize: 12 }}>This contact is not saved to the CRM yet.</div>}

        <details className="crm-more">
          <summary>All details</summary>
          <div className="crm-more-body">
            {research ? <div>
              <div className="crm-section-label">Office record, from research {fullDate(str(rm.researched_on))}</div>
              <dl className="crm-props">
                {research.org_name ? <><dt>Firm</dt><dd>{research.org_name}</dd></> : null}
                {research.person_name ? <><dt>Listed head</dt><dd>{research.person_name}{str(rm.contact_title) ? <div className="crm-faint">{str(rm.contact_title)}</div> : null}</dd></> : null}
                {research.phone ? <><dt>Office</dt><dd><a href={telHref(research.phone)}>{research.phone}</a></dd></> : null}
                {research.email ? <><dt>Email</dt><dd><a href={"mailto:" + research.email}>{research.email}</a></dd></> : null}
                {str(rm.website) ? <><dt>Website</dt><dd><Source href={str(rm.website)}>{str(rm.website)!.replace(/^https?:\/\/(www\.)?/, "")}</Source></dd></> : null}
                {str(rm.state_principals) ? <><dt>State principals</dt><dd>{str(rm.state_principals)}</dd></> : null}
                {str(rm.high_value_evidence) ? <><dt>Sales evidence</dt><dd>{str(rm.high_value_evidence)}</dd></> : null}
                {str(rm.notes) ? <><dt>Notes</dt><dd>{str(rm.notes)}</dd></> : null}
                <dt>Source</dt><dd><Source href={str(rm.source_url)}>{str(rm.source_url) ?? "Not recorded"}</Source><div className="crm-faint">Public statements from that page, not verified sale records.</div></dd>
              </dl>
            </div> : firm.research ? <div className="crm-note">This firm has a research record from Nov 8, 2026, but it could not be loaded from the CRM database.</div> : null}

            {firm.findings.length ? <div>
              <div className="crm-section-label">Other public records found</div>
              <ul className="crm-list">
                {firm.findings.map((f) => (
                  <li key={f.text}><div className="row"><div className="grow">
                    <div className="title" style={{ fontWeight: 400 }}>{f.text}</div>
                    <div className="meta"><Source href={f.source_url}>{f.source_url ?? "No link"}</Source> · found {fullDate(f.found_on)}</div>
                  </div></div></li>
                ))}
              </ul>
            </div> : null}

            {t ? <TrackRecordData t={t} /> : null}
            {s ? <SalesData s={s} /> : null}

            <div>
              <div className="crm-section-label">Missing</div>
              <ul className="crm-list">
                {firm.missing.map((m) => <li key={m}><div className="row"><div className="grow title" style={{ fontWeight: 400 }}>{m}</div></div></li>)}
              </ul>
              {s?.gaps.length ? <>
                <div className="crm-section-label" style={{ marginTop: 14 }}>Gaps noted when the data was pulled</div>
                <ul className="crm-list">
                  {s.gaps.map((g) => <li key={g}><div className="row"><div className="grow meta">{g}</div></div></li>)}
                </ul>
              </> : null}
            </div>
          </div>
        </details>
      </div>
    </>
  )
}

function SalesData({ s }: { s: McLemoreSales }) {
  const re = s.real_estate
  return (
    <>
      <div>
        <div className="crm-section-label">Sales data</div>
        <div className="crm-note">
          Pulled {fullDate(s.pulled_on)} from the firm&apos;s public Past Sales pages, auctions dated {fullDate(s.date_range[0])} to {fullDate(s.date_range[1])}. Profile built {fullDate(s.profile_built_on)}. {s.method}
        </div>
      </div>

      <div>
        <div className="crm-section-label">By year</div>
        <table className="crm-table">
          <thead><tr><th>Year</th><th className="num">Auctions</th><th className="num">Lots</th><th className="num">High bids</th></tr></thead>
          <tbody>{s.by_year.map((y) => (
            <tr key={y.year} style={{ cursor: "default" }}><td>{y.year}</td><td className="num">{n(y.auctions)}</td><td className="num">{n(y.lots)}</td><td className="num">{money(y.gross_high_bids)}</td></tr>
          ))}</tbody>
        </table>
      </div>

      <div>
        <div className="crm-section-label">Asset mix</div>
        <table className="crm-table">
          <thead><tr><th>Type</th><th className="num">Auctions</th><th className="num">High bids</th></tr></thead>
          <tbody>{s.asset_mix.map((a) => (
            <tr key={a.type} style={{ cursor: "default" }}><td>{label(a.type)}</td><td className="num">{n(a.auctions)}</td><td className="num">{money(a.gross_high_bids)}</td></tr>
          ))}</tbody>
        </table>
        <div className="crm-faint" style={{ marginTop: 6 }}>Types are keyword-classified from auction titles.</div>
      </div>

      <div>
        <div className="crm-section-label">Real estate</div>
        <dl className="crm-props">
          <dt>Auctions</dt><dd>{n(re.auctions)} ({re.by_state.map((x) => `${x.state} ${x.auctions}`).join(", ")})</dd>
          <dt>High bids</dt><dd>{money(re.gross_high_bids)}</dd>
        </dl>
      </div>

      <div>
        <div className="crm-section-label">Largest published high bids</div>
        <table className="crm-table">
          <thead><tr><th>Lot</th><th className="num">High bid</th><th className="hide-sm">Type</th></tr></thead>
          <tbody>{s.notable_sales.map((x) => (
            <tr key={x.source_url + x.lot} style={{ cursor: "default" }}>
              <td><div className="primary-cell"><Source href={x.source_url}>{x.lot}</Source></div><div className="secondary">{fullDate(x.date)} · {x.note}</div></td>
              <td className="num">{money(x.high_bid)}</td>
              <td className="hide-sm crm-muted">{label(x.asset_type)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div className="crm-grid two">
        <div>
          <div className="crm-section-label">Counties (Tennessee and nearby)</div>
          <table className="crm-table">
            <thead><tr><th>County</th><th className="num">Auctions</th></tr></thead>
            <tbody>{s.counties.map((c) => (
              <tr key={c.county ?? "unknown"} style={{ cursor: "default" }}><td>{c.county ?? <span className="crm-faint">Unknown</span>}</td><td className="num">{n(c.auctions)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <div>
          <div className="crm-section-label">States</div>
          <table className="crm-table">
            <thead><tr><th>State</th><th className="num">Auctions</th></tr></thead>
            <tbody>{s.states.map((c) => (
              <tr key={c.state} style={{ cursor: "default" }}><td>{c.state}</td><td className="num">{n(c.auctions)}</td></tr>
            ))}</tbody>
          </table>
          <div className="crm-section-label" style={{ marginTop: 14 }}>Buyer&apos;s premium seen</div>
          <table className="crm-table">
            <thead><tr><th>Premium</th><th className="num">Auctions</th></tr></thead>
            <tbody>{s.buyer_premium.map((b) => (
              <tr key={b.pct} style={{ cursor: "default" }}><td>{b.pct}%</td><td className="num">{n(b.auctions)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      <div>
        <div className="crm-section-label">License and reputation</div>
        <dl className="crm-props">
          <dt>TN firm license</dt><dd>{s.license.real_estate_firm.name} #{s.license.real_estate_firm.license}, {s.license.real_estate_firm.status}, expires {s.license.real_estate_firm.expires}<div className="crm-faint">Principal broker {s.license.real_estate_firm.principal_broker}</div></dd>
          <dt>Brokers</dt><dd>{s.license.brokers.join("; ")}</dd>
          <dt>License source</dt><dd className="crm-faint">{s.license.source}</dd>
          <dt>BBB</dt><dd><Source href={s.bbb.url}>{s.bbb.rating}, {s.bbb.accredited ? "accredited" : "not accredited"}</Source>, {s.bbb.complaints_3yr} complaint{s.bbb.complaints_3yr === 1 ? "" : "s"} in 3 years</dd>
        </dl>
      </div>

      <div>
        <div className="crm-section-label">Sources</div>
        <ul className="crm-list">
          {s.sources.map((u) => {
            const href = u.match(/^https?:\/\/\S+/)?.[0] ?? null
            return <li key={u}><div className="row"><div className="grow meta" style={{ overflowWrap: "anywhere" }}><Source href={href && !href.includes("{") ? href : null}>{u}</Source></div></div></li>
          })}
          {s.workspace_files.map((f) => <li key={f}><div className="row"><div className="grow meta">{f}</div></div></li>)}
        </ul>
      </div>
    </>
  )
}

const pct = (v: number | null) => (v == null ? "" : `${Math.round(v * 100)}%`)

// What the sale's own auction terms said, when they were read at capture. The
// fields are absent on sales recorded before terms were kept.
function StatedTerms({ s }: { s: StatedSaleTerms }) {
  const line = statedTermsLabel(s)
  if (!line) return null
  return <div className="crm-faint" style={{ fontSize: 12 }}>{line}{s.stated_terms_phrase ? <> (&quot;{s.stated_terms_phrase}&quot;)</> : null}, read {fullDate(s.stated_terms_read_on)}</div>
}

function TrackRecordData({ t }: { t: TrackRecord }) {
  return (
    <>
      <div>
        <div className="crm-section-label">Deed-checked track record</div>
        <div className="crm-note">
          {t.sales_used} of {t.auctions_checked} Tennessee real estate auctions matched to a recorded deed, built {fullDate(t.built_on)}. {t.matches_published_result} of those deed prices equal the firm&apos;s published result (or high bid plus premium). {TRACK_RECORD_META.method}{" "}
          <a href={TRACK_RECORD_META.page_url} target="_blank" rel="noreferrer">One-page summary</a>; every row is in {TRACK_RECORD_META.csv_file}.
        </div>
        <table className="crm-table" style={{ marginTop: 10 }}>
          <thead><tr><th>Type</th><th className="num">Sales</th><th className="num">Median deed price</th><th className="num hide-sm">Price vs. appraisal</th><th className="num hide-sm">Median days to deed</th><th className="hide-sm">Counties</th></tr></thead>
          <tbody>{t.by_type.map((b) => (
            <tr key={b.type} style={{ cursor: "default" }}>
              <td>{label(b.type)}<div className="secondary">{fullDate(b.auction_dates[0])} to {fullDate(b.auction_dates[1])}</div></td>
              <td className="num">{n(b.sales)}{b.sales < 10 ? <div className="secondary">too few to generalize</div> : null}</td>
              <td className="num">{money(b.median_price)}<div className="secondary">{money(b.min_price)} to {money(b.max_price)}</div></td>
              <td className="num hide-sm">{pct(b.median_price_to_appraisal)}<div className="secondary">{b.with_appraisal} with appraisal</div></td>
              <td className="num hide-sm">{b.median_days_to_deed}</td>
              <td className="hide-sm crm-muted">{b.counties.map((c) => `${c.county} ${c.sales}`).join(", ")}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div>
        <div className="crm-section-label">Auctions not counted</div>
        <ul className="crm-list">
          {t.left_out_low_confidence ? <li><div className="row"><div className="grow meta">{t.left_out_low_confidence}: deed found but left out (price more than 10% off the published result, or several parcels at the address)</div></div></li> : null}
          {t.not_matched.map((x) => <li key={x.reason}><div className="row"><div className="grow meta">{x.auctions}: {x.reason}</div></div></li>)}
        </ul>
      </div>

      <div>
        <div className="crm-section-label">Deeds</div>
        <table className="crm-table">
          <thead><tr><th>Address</th><th className="num">Deed price</th><th className="num hide-sm">Published</th><th className="num hide-sm">County value</th><th className="hide-sm">Deed</th></tr></thead>
          <tbody>{t.sales.map((x) => (
            <tr key={x.address + x.auction_date} style={{ cursor: "default" }}>
              <td><div className="primary-cell"><Source href={x.listing_url}>{x.address}</Source></div><div className="secondary">{x.county} · {label(x.type)} · auction {fullDate(x.auction_date)}</div><StatedTerms s={x as StatedSaleTerms} /></td>
              <td className="num">{money(x.deed_price)}</td>
              <td className="num hide-sm">{x.published_result == null ? "" : money(x.published_result)}</td>
              <td className="num hide-sm">{x.appraised_value == null ? "" : money(x.appraised_value)}</td>
              <td className="hide-sm crm-muted">{fullDate(x.deed_date)}, {x.days} days<div className="crm-faint">{x.deed_reference} · {x.source}</div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}
