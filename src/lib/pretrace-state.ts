import "server-only"
import { cache } from "react"
import { supabaseAdmin } from "@/lib/supabase-admin"

// A failed read cannot preserve an old clearance. This is one tiny read per request.
export const pretraceGeneration = cache(async (): Promise<number | null> => {
  if (!supabaseAdmin) return null
  const { data, error } = await supabaseAdmin.from("pretrace_context_state").select("generation").eq("singleton", true).limit(1)
  const generation = data?.[0]?.generation
  return !error && Number.isSafeInteger(generation) ? generation : null
})
