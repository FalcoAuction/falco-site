// Letters: print-at-home direct mail for the pre-foreclosure lane. One page
// of ranked leads at a time, each with the address the letter would go to
// (and which address that is) or the reason there is no letter. Rules and
// copy: src/lib/mail-letters.ts. Nothing is sent from here; a vendor would
// plug in at src/lib/mail-vendor.ts.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { TEMPLATES, buildLetter, isTemplateKey, letterText, mailConfigRefusals, mailSender, type TemplateKey } from "@/lib/mail-letters"
import { MAIL_PAGE_SIZE, MAX_LEADS, mailQueue, type MailRow } from "@/lib/mail-letters-server"
import { mailSendGate } from "@/lib/mail-vendor"
import { Head, SalePill, shortDate, titleCase } from "@/app/crm/ui"
import { MailedButton } from "./mailed-button"

export const dynamic = "force-dynamic"

const labelOf = (t: TemplateKey) => TEMPLATES.find((x) => x.key === t)!.label

export default async function MailPage({ searchParams }: { searchParams: Promise<{ t?: string; page?: string; county?: string; q?: string }> }) {
  await requireCrmSession()
  const sp = await searchParams
  const template: TemplateKey = isTemplateKey(sp.t) ? sp.t : "first"
  const page = sp.page && /^\d{1,2}$/.test(sp.page) ? Math.min(Number(sp.page), MAX_LEADS / MAIL_PAGE_SIZE - 1) : 0
  const county = (sp.county ?? "").slice(0, 60), q = (sp.q ?? "").slice(0, 120)
  const env = process.env
  const config = mailConfigRefusals(env)
  const sender = mailSender(env)
  const vendor = mailSendGate(env)

  let rows: MailRow[] = [], hasMore = false, error: string | null = null
  try { ({ rows, hasMore } = await mailQueue({ template, page, county, q }, env)) } catch (e) { error = e instanceof Error ? e.message : "Unable to read leads." }
  const ready = rows.filter((r) => r.result.ok).length

  const qs = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries({ t: template, page: page || undefined, county: county || undefined, q: q || undefined, ...over })) if (v !== undefined && v !== "") p.set(k, String(v))
    return p.toString()
  }

  // The draft copy with a made-up owner, so it can be read before any
  // sender setting exists. Unset sender fields show their env name.
  const sampleEnv = { FALCO_LICENSED: "1", FALCO_POSTAL_ADDRESS: env.FALCO_POSTAL_ADDRESS, FALCO_MAIL_SENDER_NAME: env.FALCO_MAIL_SENDER_NAME, FALCO_MAIL_FIRM_NAME: env.FALCO_MAIL_FIRM_NAME,
    FALCO_MAIL_FIRM_PHONE: env.FALCO_MAIL_FIRM_PHONE, FALCO_MAIL_LICENSE_LINE: env.FALCO_MAIL_LICENSE_LINE, FALCO_MAIL_PHONE: env.FALCO_MAIL_PHONE } as Record<string, string | undefined>
  if (!sender.ok) for (const name of sender.missing) sampleEnv[name] = `[${name}]`
  const sample = buildLetter(template, { preForeclosure: true, ownerName: "Pat Sample", propertyAddress: "100 Sample St, Nashville, TN 37201", mailing: [],
    ownerOccupied: true, saleDate: null, doNotContact: false, closedLost: false, hold: null, mailed: [] }, sampleEnv)

  return (
    <>
      <Head title="Letters" sub="Pre-foreclosure owners. Print at home, mail by hand." />
      <nav className="crm-views" aria-label="Letters">
        {TEMPLATES.map((t) => <Link key={t.key} href={`/crm/mail?${qs({ t: t.key, page: undefined })}`} aria-current={t.key === template ? "page" : undefined}>{t.label}</Link>)}
      </nav>
      <div className="crm-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <section className="crm-card">
          <div className="crm-card-head"><h2>Before anything prints</h2></div>
          <ul className="crm-list">
            <li><div className="row">
              <span className={`pill ${config.length ? "amber" : "green"}`}><span className="dot" />{config.length ? "Held" : "Ready"}</span>
              <div className="grow"><div className="title" style={{ fontWeight: 400 }}>Sender, firm name, firm phone and license line</div>
                {config.map((c) => <div className="meta" key={c}>{c}</div>)}</div>
            </div></li>
            <li><div className="row">
              <span className="pill amber"><span className="dot" />Draft</span>
              <div className="grow"><div className="title" style={{ fontWeight: 400 }}>Letter copy</div><div className="meta">Draft until you and your broker have both read it. The copy is at the foot of this page.</div></div>
            </div></li>
            <li><div className="row">
              <span className="pill"><span className="dot" />Off</span>
              <div className="grow"><div className="title" style={{ fontWeight: 400 }}>Mailing service</div><div className="meta">{vendor.send ? "A mailing service is connected." : "No mailing service is connected. Letters are printed and mailed by hand."}</div></div>
            </div></li>
            <li><div className="row">
              <span className="pill"><span className="dot" />Note</span>
              <div className="grow"><div className="title" style={{ fontWeight: 400 }}>Owner asks for no more mail</div><div className="meta">Log a call or text on the lead with the outcome Do not call. Every later letter to that lead is refused.</div></div>
            </div></li>
          </ul>
        </section>

        <section className="crm-card">
          <div className="crm-card-head">
            <h2>{labelOf(template)}</h2>
            <span className="crm-faint">{ready} of {rows.length} ready on this page</span>
            <span className="spacer" />
            <form action="/crm/mail" method="get" style={{ display: "flex", gap: 6 }}>
              <input type="hidden" name="t" value={template} />
              <input className="crm-input" name="q" defaultValue={q} placeholder="Address or owner" style={{ width: 200 }} />
              <button className="crm-btn ghost" type="submit">Search</button>
            </form>
            {ready ? <a className="crm-btn" href={`/api/crm/mail/pdf?${qs({})}`} target="_blank" rel="noreferrer">Preview all</a> : null}
            {ready ? <a className="crm-btn primary" href={`/api/crm/mail/pdf?${qs({ dl: 1 })}`}>Download all as one PDF</a> : null}
          </div>
          {error ? <div className="crm-empty">{error}</div> : rows.length === 0 ? <div className="crm-empty">No leads on this page.</div> : (
            <table className="crm-table">
              <thead><tr><th>Owner and property</th><th>Letter goes to</th><th className="hide-sm">Sale</th><th>Letter</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} style={{ cursor: "default" }}>
                    <td>
                      <Link className="primary-cell" href={`/crm/leads/${r.id}`}>{titleCase(r.ownerName) || "No owner name"}</Link>
                      <div className="secondary">{r.propertyAddress}</div>
                    </td>
                    <td>
                      {r.result.ok ? <>
                        <div>{r.result.letter.recipientLines.slice(1).join(", ")}</div>
                        <div className="secondary">{r.result.letter.addressNote}</div>
                      </> : <span className="pill amber">{r.result.reason}</span>}
                    </td>
                    <td className="hide-sm"><SalePill date={r.saleDate} /></td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        {r.result.ok ? <>
                          <a className="crm-btn ghost" href={`/api/crm/mail/pdf?${qs({ id: r.id })}`} target="_blank" rel="noreferrer">Preview</a>
                          <a className="crm-btn ghost" href={`/api/crm/mail/pdf?${qs({ id: r.id, dl: 1 })}`}>Download PDF</a>
                          <MailedButton id={r.id} template={template} page={page} county={county} q={q} />
                        </> : null}
                        {r.mailed.map((m) => <span className="pill green" key={m.template + m.at}>{labelOf(m.template)} mailed {shortDate(m.at)}</span>)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {page > 0 || hasMore ? <nav className="crm-toolbar" aria-label="Letter pages">
            {page > 0 ? <Link className="crm-btn" href={`/crm/mail?${qs({ page: page - 1 || undefined })}`}>Previous</Link> : null}
            <span>Page {page + 1}</span>
            {hasMore ? <Link className="crm-btn" href={`/crm/mail?${qs({ page: page + 1 })}`}>Next</Link> : null}
          </nav> : null}
        </section>

        <section className="crm-card">
          <div className="crm-card-head"><h2>Draft copy: {labelOf(template)}</h2><span className="spacer" /><span className="crm-faint">Sample owner. Not for mailing.</span></div>
          <pre style={{ whiteSpace: "pre-wrap", font: "inherit", padding: "12px 16px", margin: 0 }}>{sample.ok ? letterText(sample.letter) : sample.reason}</pre>
        </section>
      </div>
    </>
  )
}
