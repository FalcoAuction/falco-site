import "server-only"
import { supabaseAdmin } from "@/lib/supabase-admin"

/** Both deployment and database switches must explicitly permit paid work. */
export async function paidDataEnabled(): Promise<boolean> {
  if (process.env.FALCO_PAID_DATA_ENABLED !== "1" || !supabaseAdmin) return false
  try {
    const { data, error } = await supabaseAdmin.from("automation_controls")
      .select("enabled").eq("name", "paid_data").maybeSingle()
    return !error && data?.enabled === true
  } catch {
    return false
  }
}
