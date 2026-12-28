// One provenance row per observation.
//
// A plain insert into lead_field_provenance stores the same unchanged fact
// again on every run. record_lead_field (migration 20261228000200) moves
// fetched_at on the existing row when the lead, field, value, source,
// confidence and metadata are all the same, and inserts otherwise.
//
// Before that migration is applied the function is missing; this falls back
// to the plain insert the scripts always did. Never throws: a provenance
// write must not stop the enrichment it describes.

const missing = (error) => /PGRST202|Could not find the function/i.test(`${error?.code ?? ""} ${error?.message ?? ""}`)
const repeat = (error) => /23505|duplicate key value/i.test(`${error?.code ?? ""} ${error?.message ?? ""}`)

/** row: { lead_id, field_name, value, source, confidence, metadata }. Returns "recorded", "inserted" or "failed". */
export async function recordLeadField(supabase, row) {
  try {
    const args = { p_lead_id: row.lead_id, p_field_name: row.field_name, p_value: row.value ?? null, p_source: row.source }
    if (row.confidence != null) args.p_confidence = row.confidence
    if (row.metadata != null) args.p_metadata = row.metadata
    const called = await supabase.rpc("record_lead_field", args)
    if (!called.error) return "recorded"
    // Any other failure would fail a plain insert too, or store a second copy.
    if (!missing(called.error)) return "failed"
    const inserted = await supabase.from("lead_field_provenance").insert(row)
    if (!inserted.error) return "inserted"
    return repeat(inserted.error) ? "recorded" : "failed"
  } catch {
    return "failed"
  }
}
