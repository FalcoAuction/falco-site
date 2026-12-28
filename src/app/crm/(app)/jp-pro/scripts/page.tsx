// Every JP Pro script in one place, with blanks where the lead details go.

import { requireCrmSession } from "@/lib/crm-session"
import Link from "next/link"
import { SCRIPT_LABELS, callScript, letterScript, textScripts, type ScriptKind } from "@/lib/jp-scripts"
import { jpLeads } from "@/lib/jp-pro-server"
import { Head } from "@/app/crm/ui"
import { JpTabs } from "../tabs"
import { ScriptView } from "../script-view"

export const dynamic = "force-dynamic"
const KINDS = Object.keys(SCRIPT_LABELS) as ScriptKind[]

export default async function ScriptsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrmSession()
  const [sp, leads] = await Promise.all([searchParams, jpLeads()])
  const kind = KINDS.find((k) => k === sp.for) ?? "builder"
  const blank = { script: kind, first_name: "[NAME]", ask_for: "", street: "[STREET]", job: "[THE JOB]", opener: "", name: "" }
  return (
    <>
      <Head title="JP Pro" sub="Scripts" />
      <JpTabs on="scripts" leads={leads ?? []} />
      <div className="crm-toolbar">
        <div className="crm-seg" role="group" aria-label="Who you are calling">
          {KINDS.map((k) => <Link key={k} href={`/crm/jp-pro/scripts?for=${k}`} aria-current={k === kind ? "page" : undefined}>{SCRIPT_LABELS[k]}</Link>)}
        </div>
      </div>
      <div className="crm-body jp-page" style={{ paddingTop: 4 }}>
        <div className="crm-muted">Open a lead and these fill in with the name, street and job.</div>
        <ScriptView key={kind} call={callScript(blank)} texts={textScripts(blank)} letter={letterScript(blank)} />
      </div>
    </>
  )
}
