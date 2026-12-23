import "server-only"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { stoppedNumbers } from "@/lib/house-opt-outs"
import { digits, type JpLead, type LogRow } from "@/lib/jp-pro"

const COLS = "id,kind,script,rank,name,first_name,place,street,job,stat,stat_label,why,ask_for,opener,caution,mail_to,no_knock,phones,facts,stage,next_on,dnc_checked_on,last_touch_at,plan"

/** Every lead, or null when the table cannot be read (for example, before its migration). */
export async function jpLeads(): Promise<JpLead[] | null> {
  if (!supabaseAdmin) return null
  const { data, error } = await supabaseAdmin.from("contractor_leads").select(COLS).order("rank").order("id").limit(1000)
  return error ? null : (data as unknown as JpLead[])
}

export async function jpLog(leadId: string): Promise<LogRow[] | null> {
  if (!supabaseAdmin) return null
  const { data, error } = await supabaseAdmin.from("contractor_lead_log").select("id,what,note,created_at").eq("lead_id", leadId).order("created_at", { ascending: false }).limit(100)
  return error ? null : (data as LogRow[])
}

/** Numbers on this lead that said stop: on any do-not-contact lead here, or by
 *  text to FALCO. A failed read holds every number. It never guesses. */
export async function jpStopped(lead: JpLead, all: JpLead[]): Promise<{ stopped: Set<string>; unread: boolean }> {
  const mine = lead.phones.map((p) => digits(p.number))
  const stopped = new Set(all.filter((l) => l.stage === "do_not_contact").flatMap((l) => l.phones.map((p) => digits(p.number))))
  if (!mine.length) return { stopped, unread: false }
  try {
    for (const n of await stoppedNumbers(mine)) stopped.add(n)
    return { stopped, unread: false }
  } catch {
    return { stopped: new Set(mine), unread: true }
  }
}
