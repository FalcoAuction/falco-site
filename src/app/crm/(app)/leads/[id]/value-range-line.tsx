// One line under the lead's key numbers: the range the figures on file span,
// how far to trust it, and why. Reads this one lead only (its own
// phone_metadata by primary key and the other records of the same property).
// A failed read is said on the line and never breaks the page.

import { Suspense } from "react"
import { supabaseAdmin } from "@/lib/supabase-admin"
import { otherRecords } from "@/lib/crm-data"
import type { LeadData } from "@/lib/lead-contact"
import { valueRange, type ValueRange } from "@/lib/value-range"
import { money } from "@/app/crm/ui"

const WORD: Record<ValueRange["confidence"], string> = { high: "High confidence", medium: "Medium confidence", low: "Low confidence", none: "" }

export function ValueRangeText({ range }: { range: ValueRange }) {
  const span = range.low != null && range.high != null && range.high > range.low ? `${money(range.low)} to ${money(range.high)}` : ""
  const title = range.figures.map((f) => `${f.label}: ${money(f.value)}${f.year ? ` (${f.year})` : ""}`).join("\n")
  return (
    <div className="crm-faint" style={{ fontSize: 12, lineHeight: 1.5 }} title={title || undefined}>
      {range.check ? <><span className="pill amber">Check value</span>{" "}</> : null}
      {[span ? `Value range ${span}` : "", WORD[range.confidence], range.reason].filter(Boolean).join(" · ")}
    </div>
  )
}

/** null means the read failed. */
async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try { return await read() } catch (e) { console.error("value range:", e instanceof Error ? e.message : e); return null }
}

export async function ValueRangeBody({ data }: { data: LeadData }) {
  const { lead, opp } = data
  const db = supabaseAdmin
  const [meta, others] = await Promise.all([
    attempt(async (): Promise<Record<string, unknown>> => {
      if (!db) throw new Error("Database not configured.")
      const r = await db.from("homeowner_requests_staging").select("phone_metadata").eq("id", lead.id).maybeSingle()
      if (r.error) throw new Error(r.error.message)
      return ((r.data as { phone_metadata: Record<string, unknown> | null } | null)?.phone_metadata) ?? {}
    }),
    attempt(() => otherRecords(lead.id)),
  ])
  const range = valueRange({
    // The same figure the page shows when the staged row has none of its own.
    lead: { property_value: lead.property_value ?? opp?.property_value ?? null, property_value_source: lead.property_value_source, raw_payload: lead.raw_payload },
    meta, others: (others ?? []).map((o) => o.property_value), othersUnread: others === null,
  })
  return <ValueRangeText range={range} />
}

export function ValueRangeLine({ data }: { data: LeadData }) {
  return <Suspense fallback={null}><ValueRangeBody data={data} /></Suspense>
}
