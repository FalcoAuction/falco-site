// Today: what needs action now (Close's inbox idea). Callbacks due, sales
// closing in, recent activity, and the health of the data behind it.

import { requireCrmSession } from "@/lib/crm-session"
import { Suspense } from "react"
import Link from "next/link"
import { MissingOutcomes } from "./missing-outcomes"
import { SaleChanges } from "@/app/crm/sale-results"
import { getToday } from "@/lib/crm-data"
import { getBrain } from "@/lib/crm-brain-server"
import { readPipelineProblems } from "@/lib/pipeline-watch"
import { brainAgeDays } from "@/lib/crm-brain"
import { CHANNEL_LABELS, OUTCOME_LABELS, NEXT_ACTION_LABELS, type DialerNextAction } from "@/lib/dialer-types"
import { Icon } from "@/app/crm/icons"
import { Head, SalePill, StatusPill, compactMoney, relTime, shortDate, titleCase } from "@/app/crm/ui"

export const dynamic = "force-dynamic"

export default async function TodayPage() {
  await requireCrmSession()
  const [t, brain, problems] = await Promise.all([getToday(), getBrain(), readPipelineProblems()])
  const { ranking, notes } = brain
  const age = ranking ? brainAgeDays(ranking.day) : 0
  const readyPct = t.quality.total ? Math.round((t.quality.ready / t.quality.total) * 100) : 0
  const greeting = new Date().toLocaleDateString("en-US", { timeZone: "America/Chicago", weekday: "long", month: "long", day: "numeric" })
  return (
    <>
      <Head title="Today" sub={greeting}>
        <Link className="crm-btn primary" href="/crm/leads?view=soon">Work sales in 14 days</Link>
      </Head>
      <div className="crm-body crm-narrow" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {problems.length ? (
          <section className="crm-card" role="alert" style={{ borderColor: "var(--red)" }}>
            <div className="crm-card-head"><h2 style={{ color: "var(--red)" }}>The lead pipeline needs a look</h2></div>
            <div className="crm-card-body">{problems.map((p) => <div key={p}>{p}</div>)}</div>
          </section>
        ) : null}

        <Suspense fallback={null}><MissingOutcomes /></Suspense>

        {ranking ? (
          <section className="crm-card">
            <div className="crm-card-head"><h2>Call first today</h2><span className="spacer" />
              <span className="crm-faint">{age === 0 ? "ranked this morning" : `ranked ${shortDate(ranking.day)}, ${age} day${age === 1 ? "" : "s"} old`}</span>
              <Link className="crm-btn ghost" href="/crm/leads/pilot">Worklist</Link></div>
            {ranking.headline ? <div className="crm-card-body" style={{ color: "var(--ink-2)" }}>{ranking.headline}</div> : null}
            <ul className="crm-list">
              {ranking.ranked.slice(0, 8).map((r) => (
                <li key={r.leadId}>
                  <Link href={`/crm/leads/${r.leadId}`}>
                    <span className="crm-faint" style={{ width: 22 }}>{r.rank}</span>
                    <div className="grow">
                      <div className="title">{r.address ?? "Lead"}{ranking.newIds.includes(r.leadId) ? " · new" : ""}</div>
                      <div className="meta">{r.why}</div>
                    </div>
                    <span className="crm-muted" style={{ fontSize: 12.5 }}>{titleCase(r.county)}</span>
                    {r.deadline ? <SalePill date={r.deadline} /> : null}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="crm-card-body crm-faint" style={{ fontSize: 12.5 }}>
              {ranking.ranked.length} cleared leads ranked{ranking.notSent ? `, ${ranking.notSent} more not ranked` : ""}.
              {ranking.firstRun ? "" : ` ${ranking.newIds.length} new since the last ranking, ${ranking.gone} dropped off.`}
              {ranking.closing.length ? ` ${ranking.closing.length} with a deadline in 7 days.` : ""}
              {" "}A model orders leads the pre-trace check already cleared and writes the reason. It does not clear or change a lead.
            </div>
          </section>
        ) : null}

        {notes.length ? (
          <section className="crm-card">
            <div className="crm-card-head"><h2>Held leads to finish by hand</h2><span className="spacer" /><span className="crm-faint">{notes.length}</span></div>
            <ul className="crm-list">
              {notes.slice(0, 6).map((n) => (
                <li key={n.leadId}>
                  <Link href={`/crm/leads/${n.leadId}`}>
                    <div className="grow">
                      <div className="title">{n.address ?? "Lead"}{n.evidenceMayAnswer ? " · saved evidence may answer it" : ""}</div>
                      <div className="meta">Missing: {n.missingFact} Look: {n.whereToLook}</div>
                    </div>
                    <span className="crm-muted" style={{ fontSize: 12.5 }}>{titleCase(n.county)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="crm-grid stats">
          <Stat label="Follow-ups due" value={t.due.length} hint={t.due.length ? "callbacks and next actions" : "nothing due"} />
          <Stat label="Sales in 14 days" value={t.sales.length} hint="ranked leads with a sale date" />
          <Stat label="In progress" value={t.counts.working} hint="leads with an open workflow" />
          <Stat label="Launch-ready" value={t.quality.ready.toLocaleString("en-US")} hint={`${readyPct}% of ${t.quality.total.toLocaleString("en-US")} staged`} />
        </div>

        <div className="crm-grid two">
          <section className="crm-card">
            <div className="crm-card-head"><h2>Follow-ups due</h2><span className="spacer" /><span className="crm-faint">{t.due.length}</span></div>
            {t.due.length === 0 ? <div className="crm-empty">No callbacks due. Start on the sales closing in.</div> : (
              <ul className="crm-list">
                {t.due.map((d) => (
                  <li key={d.slug}>
                    <Link href={d.staging_id ? `/crm/leads/${d.staging_id}` : `/crm/l/${d.slug}`}>
                      <div className="grow">
                        <div className="title">{d.address ?? d.slug}</div>
                        <div className="meta">{NEXT_ACTION_LABELS[d.next_action as DialerNextAction] ?? d.next_action}{d.summary_notes ? ` · ${d.summary_notes}` : ""}</div>
                      </div>
                      <StatusPill status={d.status} />
                      <span className="crm-faint" style={{ fontSize: 12 }}>{shortDate(d.next_action_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="crm-card">
            <div className="crm-card-head"><h2>Sales closing in</h2><span className="spacer" /><Link className="crm-btn ghost" href="/crm/leads?view=soon">All</Link></div>
            {t.sales.length === 0 ? <div className="crm-empty">No ranked lead has a sale in the next 14 days.</div> : (
              <ul className="crm-list">
                {t.sales.map((s) => (
                  <li key={s.staging_id}>
                    <Link href={`/crm/leads/${s.staging_id}`}>
                      <div className="grow">
                        <div className="title">{s.property_address}</div>
                        <div className="meta">{titleCase(s.owner_name)} · {titleCase(s.county)} · {s.fit_label}</div>
                      </div>
                      <span className="crm-muted" style={{ fontSize: 12.5 }}>{compactMoney(s.property_value)}</span>
                      <SalePill date={s.sale_date} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <Suspense fallback={null}><SaleChanges /></Suspense>

        <div className="crm-grid two">
          <section className="crm-card">
            <div className="crm-card-head"><h2>Recent activity</h2></div>
            {t.recent.length === 0 ? <div className="crm-empty">No calls or notes logged yet.</div> : (
              <ul className="crm-list">
                {t.recent.map((a) => (
                  <li key={a.id}>
                    <Link href={a.staging_id ? `/crm/leads/${a.staging_id}` : `/crm/l/${a.listingSlug}`}>
                      <span className="crm-muted"><Icon name={a.channel === "call" || a.channel === "voicemail" ? "calls" : a.channel === "text" ? "text" : a.channel === "email" ? "mail" : "note"} size={15} /></span>
                      <div className="grow">
                        <div className="title">{CHANNEL_LABELS[a.channel] ?? a.channel}: {OUTCOME_LABELS[a.outcome] ?? a.outcome}</div>
                        <div className="meta">{a.address ?? a.listingSlug}{a.notes ? ` · ${a.notes}` : ""}</div>
                      </div>
                      <span className="crm-faint" style={{ fontSize: 12 }}>{relTime(a.occurredAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="crm-card">
            <div className="crm-card-head"><h2>Pipeline</h2></div>
            <ul className="crm-list">
              <Row href="/crm/leads" label="Ranked leads" value={t.counts.leads.toLocaleString("en-US")} />
              <Row href="/crm/landlords" label="Landlord portfolios" value={t.counts.landlords.toLocaleString("en-US")} />
              <Row href="/crm/outreach" label="Outreach contacts" value={t.outreach.contacts.toLocaleString("en-US")} />
              <Row href="/crm/outreach" label="Emails sent today" value={String(t.outreach.sentToday)} />
              <Row href="/crm/health" label="Data snapshot" value={t.quality.day ? shortDate(t.quality.day) : "none"} />
            </ul>
          </section>
        </div>
        <p className="crm-faint" style={{ margin: 0 }}>Expected fee assumes the auction sells at 90% of assessed value, x 10% buyer&apos;s premium x FALCO&apos;s 20% share (1.8% of value).</p>
      </div>
    </>
  )
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="crm-card crm-stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  )
}

function Row({ href, label, value }: { href: string; label: string; value: string }) {
  return (
    <li><Link href={href}><div className="grow"><div className="title" style={{ fontWeight: 400 }}>{label}</div></div><span className="crm-muted">{value}</span></Link></li>
  )
}
