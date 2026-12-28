// One JP Pro lead: who to call and why on the left, what to say on the right.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { notFound } from "next/navigation"
import { KINDS, STAGES, digits, dncCheckGood, greetingFor, isOpen, phoneHold, textable, todayCentral } from "@/lib/jp-pro"
import { jpLeads, jpLog, jpStopped } from "@/lib/jp-pro-server"
import { callScript, letterScript, textScripts } from "@/lib/jp-scripts"
import { relTime, shortDate } from "@/app/crm/ui"
import { Icon } from "@/app/crm/icons"
import { ScriptView } from "../script-view"
import { TextLink } from "../text-link"
import { CheckedButton, LogCard } from "./work"

export const dynamic = "force-dynamic"
const SURE = { good: { label: "Good match", tone: "green" }, medium: { label: "Likely", tone: "amber" }, weak: { label: "Weak", tone: "" } } as const

export default async function JpLeadPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCrmSession()
  const { id } = await params
  const leads = await jpLeads()
  if (!leads) return <div className="crm-body"><div className="crm-error">The JP Pro leads could not be loaded.</div></div>
  const l = leads.find((x) => x.id === id)
  if (!l) notFound()
  const [log, { stopped, unread }] = await Promise.all([jpLog(id), jpStopped(l, leads)])
  const today = todayCentral()
  const phones = l.phones.map((p) => ({ ...p, hold: phoneHold(l, p, stopped, today) }))
  const checked = dncCheckGood(l.dnc_checked_on, today)
  const open = phones.find((p) => p.hold === null)
  const sendTo = unread ? [] : textable(phones).map((p) => ({
    number: p.number, digits: digits(p.number),
    label: [p.note || (p.line === "office" ? "Office line" : "Personal line"), p.confidence === "weak" ? "weak match" : ""].filter(Boolean).join(", "),
    office: p.line === "office", texts: textScripts({ ...l, first_name: greetingFor(l.first_name, p.note) }),
  }))
  const allStopped = l.stage === "do_not_contact" || (phones.length > 0 && phones.every((p) => p.hold === "stopped"))
  const held = unread ? "Texts are on hold because the stop list could not be read. Reload to try again."
    : allStopped ? "They asked not to be contacted. Do not text them."
      : !open && phones.some((p) => p.hold === "check") ? "Check the do-not-call lists first. Then the copy buttons turn on." : null
  const same = leads.filter((x) => x.kind === l.kind && isOpen(x.stage))
  const next = same.find((x) => x.rank > l.rank) ?? same.find((x) => x.id !== l.id)

  return (
    <>
      <header className="crm-head">
        <Link href={`/crm/jp-pro?view=${l.kind}`} className="crm-btn ghost"><Icon name="back" />{KINDS[l.kind].label}</Link>
        <span className="spacer" />
        {next ? <Link href={`/crm/jp-pro/${next.id}`} className="crm-btn">Next lead</Link> : null}
      </header>
      <div className="crm-record jp-record">
        <aside className="crm-record-side">
          <div>
            <div className="crm-actions" style={{ marginBottom: 8 }}>
              <span className={`pill ${KINDS[l.kind].tone}`}>{KINDS[l.kind].one}</span>
              <span className={`pill ${STAGES[l.stage].tone}`}>{STAGES[l.stage].label}</span>
              {l.no_knock ? <span className="pill red">City no-knock list</span> : null}
            </div>
            <h1 className="crm-record-title">{l.name}</h1>
            <div className="crm-muted">{l.place}</div>
          </div>
          <div className="jp-big"><b>{l.stat}</b><span>{l.stat_label}</span></div>
          <div className="crm-lead-why"><p>{l.why}</p></div>
          {l.caution || l.no_knock ? <div className="jp-watch"><b>Watch out</b>{l.no_knock ? "They are on the city's no-knock list. Do not go to the door. " : ""}{l.caution}</div> : null}
          <div>
            <div className="crm-section-label">Reach them</div>
            {l.ask_for && !allStopped ? <div style={{ marginBottom: 8 }}>Ask for <b>{l.ask_for.replace(/^(The|Whoever)/, (w) => w.toLowerCase())}</b></div> : null}
            {unread ? <div className="crm-error">The stop list could not be read, so numbers are hidden. Reload to try again.</div>
              : allStopped ? <div className="crm-error">They asked not to be contacted.</div>
                : phones.length ? <ul className="jp-phones">{phones.map((p) => { const to = sendTo.find((s) => s.number === p.number); return (
                  <li key={p.number}>
                    <div style={{ minWidth: 0 }}>
                      <b>{p.hold === "stopped" ? "Asked us to stop" : p.number}</b>
                      <div className="crm-muted">{[p.line === "office" ? "Office line" : "Personal line", p.note].filter(Boolean).join(" · ")}</div>
                    </div>
                    {to && p.line === "personal" ? <TextLink leadId={l.id} digits={to.digits} text={to.texts[0]} className="crm-btn"><Icon name="text" />Text</TextLink> : null}
                    {p.hold === null ? <a className="crm-btn primary" href={`tel:+1${digits(p.number)}`}><Icon name="calls" />Call</a>
                      : p.hold === "check" ? <span className="pill amber">Check first</span> : null}
                    <span className={`pill ${SURE[p.confidence].tone}`}>{SURE[p.confidence].label}</span>
                  </li>
                ) })}</ul> : <div className="crm-note">{l.kind === "builder" || l.kind === "restoration" ? "No number yet." : l.no_knock ? "No number found. Mail a letter." : "No number found. Mail a letter or visit."}</div>}
            {!allStopped && !unread && l.phones.some((p) => p.line === "personal") ? (
              <div className="jp-check">
                <span>{checked ? `Do-not-call checked ${shortDate(l.dnc_checked_on)}. Good for 31 days.` : "Personal lines need a check against the Tennessee and national do-not-call lists before you call or text."}</span>
                <CheckedButton id={l.id} checked={checked} />
              </div>
            ) : null}
          </div>
        </aside>
        <div className="crm-record-side jp-record-facts">
          <dl className="jp-facts">
            {l.mail_to ? <div><dt>Mail to</dt><dd>{l.mail_to}</dd></div> : null}
            {l.facts.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </div>
        <div className="crm-record-main">
          <LogCard id={l.id} stage={l.stage} nextOn={l.next_on} />
          {allStopped ? null : <ScriptView key={l.id} call={callScript(l)} texts={textScripts(l)} letter={letterScript(l)} textsHeld={held} sendTo={sendTo} leadId={l.id} />}
          <section className="crm-card">
            <div className="crm-card-head"><h2>History</h2></div>
            <div className="crm-card-body">
              {log == null ? <div className="crm-error">The history could not be loaded.</div>
                : log.length ? <ul className="crm-timeline">{log.map((r) => (
                  <li key={r.id}><span className="ico"><Icon name="note" /></span><span className="what">{r.what}</span><span className="when">{relTime(r.created_at)}</span>{r.note ? <div className="note">{r.note}</div> : null}</li>
                ))}</ul> : <div className="crm-muted">Nothing yet. Your calls, texts and notes show up here.</div>}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
