import Link from "next/link"
import { KINDS, STAGES, dncCheckGood, isOpen, type JpLead } from "@/lib/jp-pro"
import { shortDate } from "@/app/crm/ui"
import { Icon } from "@/app/crm/icons"

function reach(l: JpLead, today: string): { icon: string; text: string } {
  if (l.stage === "do_not_contact") return { icon: "door", text: "Do not contact" }
  const p = l.phones.find((x) => x.line === "office") ?? l.phones[0]
  if (!p) return l.mail_to || l.kind === "homeowner" || l.kind === "permit" ? { icon: "mail", text: l.no_knock ? "Mail a letter" : "Mail or visit" } : { icon: "search", text: "Find a number" }
  if (p.line === "personal" && !dncCheckGood(l.dnc_checked_on, today)) return { icon: "calls", text: "Do-not-call check first" }
  // Never the number itself: only the lead page checks it against people who said stop.
  return { icon: "calls", text: p.line === "office" ? "Office number" : "Checked number" }
}

export function LeadCard({ l, today }: { l: JpLead; today: string }) {
  const r = reach(l, today), late = l.next_on != null && l.next_on <= today
  return (
    <Link href={`/crm/jp-pro/${l.id}`} className="crm-card jp-card" data-kind={l.kind} data-closed={isOpen(l.stage) ? undefined : ""}>
      <div className="jp-card-top">
        <span className={`pill ${KINDS[l.kind].tone}`}>{KINDS[l.kind].one}</span>
        {l.stage !== "new" ? <span className={`pill ${STAGES[l.stage].tone}`}>{STAGES[l.stage].label}</span> : null}
        {l.no_knock ? <span className="pill red">No knock</span> : null}
      </div>
      <div className="jp-card-main">
        <div style={{ minWidth: 0 }}>
          <div className="jp-card-name">{l.name}</div>
          <div className="crm-muted jp-card-place">{l.place}</div>
        </div>
        <div className="jp-card-stat"><b>{l.stat}</b><span>{l.stat_label}</span></div>
      </div>
      <p className="jp-card-why">{l.why}</p>
      <div className="jp-card-foot">
        <span><Icon name={r.icon} />{r.text}</span>
        {l.next_on && isOpen(l.stage) ? <span className={late ? "jp-late" : ""}>{late ? "Due" : "Next"} {shortDate(l.next_on)}</span> : null}
      </div>
    </Link>
  )
}
