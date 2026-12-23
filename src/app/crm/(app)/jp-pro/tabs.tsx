import Link from "next/link"
import { KINDS, KIND_ORDER, type JpLead } from "@/lib/jp-pro"

/** `on` is "today", "all", "scripts" or a lead type. */
export function JpTabs({ on, leads }: { on: string; leads: JpLead[] }) {
  const tab = (key: string, href: string, label: string, n?: number) => (
    <Link key={key} href={href} aria-current={on === key ? "page" : undefined}>{label}{n != null ? <span className="n">{n}</span> : null}</Link>
  )
  return (
    <nav className="crm-views" aria-label="JP Pro lists">
      {tab("today", "/crm/jp-pro", "Today")}
      {tab("scripts", "/crm/jp-pro/scripts", "Scripts")}
      {tab("all", "/crm/jp-pro?view=all", "All leads", leads.length)}
      {KIND_ORDER.map((k) => tab(k, `/crm/jp-pro?view=${k}`, KINDS[k].label, leads.filter((l) => l.kind === k).length))}
    </nav>
  )
}
