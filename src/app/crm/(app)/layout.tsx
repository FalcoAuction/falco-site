// Signed-in CRM: one place for leads, calls, inbound forms, outreach and
// data health. Every page under (app) requires the CRM session
// (FALCO_ADMIN_PASSWORD); API routes under /api/crm check it too.

import { redirect } from "next/navigation"
import Link from "next/link"
import { readAdminSessionFromCookies } from "@/lib/admin-session"
import { getToday } from "@/lib/crm-data"
import { countPendingDrafts } from "@/lib/sms-draft-approval-server"
import { Nav } from "@/app/crm/nav"
import { ThemeToggle } from "@/app/crm/theme-toggle"
import { Icon } from "@/app/crm/icons"
import { readTheme, themeAttr } from "@/app/crm/theme"
import "@/app/crm/crm.css"

export const dynamic = "force-dynamic"

export default async function CrmAppLayout({ children }: { children: React.ReactNode }) {
  if (!(await readAdminSessionFromCookies())) redirect("/crm/login")
  const theme = await readTheme()
  const [{ counts, due }, drafts] = await Promise.all([getToday(false), countPendingDrafts()])
  return (
    <div className="crm crm-shell" data-theme={themeAttr(theme)}>
      <aside className="crm-side">
        <div className="crm-brand-row">
          <Link href="/crm" className="crm-brand"><span className="crm-brand-mark">F</span><span>FALCO</span></Link>
          <ThemeToggle initial={theme} />
        </div>
        <Nav groups={[
          { items: [
            { href: "/crm/today", label: "Today's five", icon: "today" },
            { href: "/crm", label: "Today", icon: "today", count: due.length || null },
            { href: "/crm/leads", label: "Leads", icon: "leads", count: counts.leads },
            { href: "/crm/inbox", label: "Inbox", icon: "mail" },
            { href: "/crm/calls", label: "Calls", icon: "calls" },
            { href: "/crm/routes", label: "Door routes", icon: "door" },
            { href: "/crm/drafts", label: "Texts to approve", icon: "text", count: drafts || null },
            { href: "/crm/landlords", label: "Landlords", icon: "landlord", count: counts.landlords },
          ] },
          { label: "Outreach", items: [
            { href: "/crm/outreach", label: "Campaigns", icon: "outreach" },
            { href: "/crm/outreach/queue", label: "Outreach queue", icon: "mail" },
            { href: "/crm/mail", label: "Letters", icon: "mail" },
            { href: "/crm/attorneys", label: "Estate attorneys", icon: "attorney" },
            { href: "/crm/firms", label: "Auction firms", icon: "landlord" },
            { href: "/crm/social", label: "Social", icon: "note" },
          ] },
          { label: "Contractor jobs", items: [
            { href: "/crm/jp-pro", label: "JP Pro", icon: "leads" },
          ] },
          { label: "System", items: [
            { href: "/crm/health", label: "Data health", icon: "health" },
          ] },
        ]} />
        <div className="crm-side-foot">
          <form action="/api/crm/logout" method="post" style={{ width: "100%" }}>
            <button type="submit" className="crm-btn ghost" style={{ width: "100%", justifyContent: "flex-start" }}>
              <Icon name="logout" />Sign out
            </button>
          </form>
        </div>
      </aside>
      <main className="crm-main">{children}</main>
    </div>
  )
}
