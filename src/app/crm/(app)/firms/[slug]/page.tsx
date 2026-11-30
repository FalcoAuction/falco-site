// One auction firm: Patrick's contact first, then the public sales data and
// statistics FALCO already pulled for it, each with its source and date.
// Nothing here is estimated; a firm with no pulled data says what is missing.

import Link from "next/link"
import { notFound } from "next/navigation"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { findFirm, PARTNER_CONTACT_SOURCE, telHref, TRACK_RECORD_META, type McLemoreSales, type TrackRecord } from "@/lib/auction-firms"
import { Head, money, titleCase } from "@/app/crm/ui"
import { Icon } from "@/app/crm/icons"

export const dynamic = "force-dynamic"

const fullDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""

type Contact = { id: string; org_name: string | null; person_name: string | null; title: string | null; email: string | null; phone: string | null; mail_city: string | null; county: string | null; meta: Record<string, unknown> | null }

const label = (s: string) => titleCase(s.replace(/_/g, " "))
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null)
const n = (v: number) => v.toLocaleString("en-US")

function Source({ href, children }: { href: string | null; children: React.ReactNode }) {
  return href ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>
}

export default async function FirmPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const firm = findFirm(slug)
  if (!firm) notFound()

  let saved: Contact | null = null
  let research: Contact | null = null
  if (supabaseAdmin) {
    const cols = "id,org_name,person_name,title,email,phone,mail_city,county,meta"
    const [c, r] = await Promise.all([
      supabaseAdmin.from("outreach_contacts").select(cols).eq("kind", "auction_firm").eq("source", PARTNER_CONTACT_SOURCE).like("source_ref", `${slug}:%`).limit(1),
      firm.research
        ? supabaseAdmin.from("outreach_contacts").select(cols).eq("source", firm.research.source).eq("source_ref", firm.research.source_ref).limit(1)
        : Promise.resolve({ data: [] as Contact[] }),
    ])
    saved = ((c.data ?? []) as Contact[])[0] ?? null
    research = ((r.data ?? []) as Contact[])[0] ?? null
  }
  const name = saved?.person_name ?? firm.contact.name
  const phone = saved?.phone ?? firm.contact.phone
  const email = saved?.email ?? firm.contact.email ?? null
  const rm = research?.meta ?? {}
  const s = firm.sales

  return (
    <>
      <Head title={firm.name}>
        <Link className="crm-btn ghost" href="/crm/firms"><Icon name="back" />Auction firms</Link>
      </Head>
      <div className="crm-record">
        <aside className="crm-record-side">
          <div>
            <div className="crm-record-title">{firm.name}</div>
            <div className="crm-muted" style={{ marginTop: 2 }}>{name}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              <span className="pill amber">No terms signed</span>
              {firm.followUp ? <span className="pill blue">{firm.followUp}</span> : null}
              {firm.trackRecord ? <span className="pill green">{firm.trackRecord.sales_used} deed-checked sales</span> : null}
              {s ? <span className="pill green">Sales data pulled</span> : firm.trackRecord ? null : firm.research ? <span className="pill amber">Research note only</span> : <span className="pill red">No data pulled</span>}
            </div>
          </div>

          <div className="crm-actions">
            <a className="crm-btn primary" href={telHref(phone)}><Icon name="calls" />Call {name.split(" ")[0]}</a>
          </div>
          <dl className="crm-props">
            <dt>Contact</dt><dd>{name}</dd>
            <dt>Phone</dt><dd><a href={telHref(phone)}>{phone}</a></dd>
            {email ? <><dt>Email</dt><dd><a href={`mailto:${email}`}>{email}</a></dd></> : null}
            {firm.role ? <><dt>Role</dt><dd>{firm.role}</dd></> : null}
            {firm.focus ? <><dt>Focus</dt><dd>{firm.focus}</dd></> : null}
            {firm.callNotes ? <><dt>Call {fullDate(firm.callNotes.on)}</dt><dd>{firm.callNotes.notes.map((t) => <div key={t}>{t}</div>)}</dd></> : null}
            {saved ? null : <><dt>Record</dt><dd className="crm-faint">Not saved to the CRM yet</dd></>}
          </dl>

          {research ? <div>
            <div className="crm-section-label">Office, from research {fullDate(str(rm.researched_on))}</div>
            <dl className="crm-props">
              {research.org_name ? <><dt>Firm</dt><dd>{research.org_name}</dd></> : null}
              {research.person_name ? <><dt>Listed head</dt><dd>{research.person_name}{str(rm.contact_title) ? <div className="crm-faint">{str(rm.contact_title)}</div> : null}</dd></> : null}
              {research.phone ? <><dt>Office</dt><dd><a href={telHref(research.phone)}>{research.phone}</a></dd></> : null}
              {research.email ? <><dt>Email</dt><dd><a href={`mailto:${research.email}`}>{research.email}</a></dd></> : null}
              {research.mail_city || research.county ? <><dt>Where</dt><dd>{[research.mail_city, research.county ? `${research.county} County` : null].filter(Boolean).join(" · ")}</dd></> : null}
              {str(rm.website) ? <><dt>Website</dt><dd><Source href={str(rm.website)}>{str(rm.website)!.replace(/^https?:\/\/(www\.)?/, "")}</Source></dd></> : null}
            </dl>
          </div> : null}

          {s ? <dl className="crm-keynums">
            <div><dt>Auctions</dt><dd>{n(s.auctions)}</dd></div>
            <div><dt>With results</dt><dd>{n(s.with_results)}</dd></div>
            <div><dt>High bids total</dt><dd>{money(s.result_total)}</dd></div>
            <div><dt>Median result</dt><dd>{money(s.result_median)}</dd></div>
          </dl> : null}
        </aside>

        <div className="crm-record-main">
          {firm.trackRecord ? <TrackRecordData t={firm.trackRecord} /> : null}
          {s ? <SalesData s={s} /> : null}

          {research ? <div>
            <div className="crm-section-label">Research note</div>
            <div className="crm-note">
              Researched {fullDate(str(rm.researched_on))} from <Source href={str(rm.source_url)}>{str(rm.source_url) ?? "the firm's site"}</Source>. These are public statements from that page, not verified sale records.
            </div>
            <dl className="crm-props" style={{ marginTop: 10 }}>
              {str(rm.high_value_evidence) ? <><dt>Sales evidence</dt><dd>{str(rm.high_value_evidence)}</dd></> : null}
              {Array.isArray(rm.specialties) && rm.specialties.length ? <><dt>Specialties</dt><dd>{(rm.specialties as string[]).map(label).join(", ")}</dd></> : null}
              {str(rm.state_principals) ? <><dt>State principals</dt><dd>{str(rm.state_principals)}</dd></> : null}
              {str(rm.notes) ? <><dt>Notes</dt><dd>{str(rm.notes)}</dd></> : null}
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

          <div>
            <div className="crm-section-label">{s || firm.trackRecord ? "Missing" : "No sales data pulled for this firm"}</div>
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
              <td><div className="primary-cell"><Source href={x.listing_url}>{x.address}</Source></div><div className="secondary">{x.county} · {label(x.type)} · auction {fullDate(x.auction_date)}</div></td>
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
