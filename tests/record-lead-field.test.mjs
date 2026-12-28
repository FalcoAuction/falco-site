// The scripts' provenance writer, before and after the database function and
// the unique rule exist. Invented ids and values only.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import { recordLeadField } from "../scripts/record-lead-field.mjs"

const LEAD = "00000000-0000-4000-8000-000000000001"
const row = (over = {}) => ({ lead_id: LEAD, field_name: "property_value", value: "250000", source: "sample_avm", confidence: 0.85, metadata: { script: "sample" }, ...over })
const key = (r) => JSON.stringify([r.lead_id, r.field_name, r.value ?? null, r.source, r.confidence ?? 1, r.metadata ?? null])

/** A database in one of its states: the function applied or not, the unique rule on or not. */
function db({ fn = false, rule = false, rpcError = null, insertError = null, throws = false } = {}) {
  const rows = [], calls = []
  return {
    rows, calls,
    async rpc(name, args) {
      calls.push(["rpc", name, args])
      if (throws) throw new Error("network down")
      if (rpcError) return { error: rpcError }
      if (!fn) return { error: { code: "PGRST202", message: "Could not find the function public.record_lead_field in the schema cache" } }
      const r = { lead_id: args.p_lead_id, field_name: args.p_field_name, value: args.p_value, source: args.p_source, confidence: args.p_confidence, metadata: args.p_metadata }
      if (!rows.some((x) => key(x) === key(r))) rows.push(r)
      return { data: "new", error: null }
    },
    from(table) {
      assert.equal(table, "lead_field_provenance")
      return { async insert(r) {
        calls.push(["insert", r])
        if (insertError) return { error: insertError }
        if (rule && rows.some((x) => key(x) === key(r))) return { error: { code: "23505", message: "duplicate key value violates unique constraint" } }
        rows.push(r)
        return { error: null }
      } }
    },
  }
}

test("before the migration it inserts as the scripts always did", async () => {
  const d = db()
  assert.equal(await recordLeadField(d, row()), "inserted")
  assert.equal(await recordLeadField(d, row()), "inserted")
  assert.equal(d.rows.length, 2)
  assert.deepEqual(d.rows[0], row())
})

test("with the function a repeat adds no row, with or without the rule", async () => {
  for (const rule of [false, true]) {
    const d = db({ fn: true, rule })
    assert.equal(await recordLeadField(d, row()), "recorded")
    assert.equal(await recordLeadField(d, row()), "recorded")
    assert.equal(await recordLeadField(d, row({ value: "251000" })), "recorded")
    assert.equal(await recordLeadField(d, row({ metadata: { script: "other" } })), "recorded")
    assert.equal(d.rows.length, 3)
    assert.ok(d.calls.every((c) => c[0] === "rpc"))
  }
})

test("the function gets its named arguments, and no empty ones", async () => {
  const d = db({ fn: true })
  await recordLeadField(d, row())
  assert.deepEqual(d.calls[0], ["rpc", "record_lead_field", { p_lead_id: LEAD, p_field_name: "property_value", p_value: "250000", p_source: "sample_avm", p_confidence: 0.85, p_metadata: { script: "sample" } }])
  await recordLeadField(d, { lead_id: LEAD, field_name: "owner_name_records", source: "sample_lookup" })
  assert.deepEqual(d.calls[1][2], { p_lead_id: LEAD, p_field_name: "owner_name_records", p_value: null, p_source: "sample_lookup" })
})

test("the rule without the function refuses a repeat quietly", async () => {
  const d = db({ rule: true })
  assert.equal(await recordLeadField(d, row()), "inserted")
  assert.equal(await recordLeadField(d, row()), "recorded")
  assert.equal(await recordLeadField(d, row({ value: "251000" })), "inserted")
  assert.equal(d.rows.length, 2)
})

test("a real failure is reported, never thrown, and not retried as an insert", async () => {
  const d = db({ fn: true, rpcError: { code: "23503", message: "violates foreign key constraint" } })
  assert.equal(await recordLeadField(d, row()), "failed")
  assert.equal(d.calls.length, 1)
  assert.equal(await recordLeadField(db({ insertError: { code: "42P01", message: "relation does not exist" } }), row()), "failed")
  assert.equal(await recordLeadField(db({ throws: true }), row()), "failed")
})

test("both scripts write through it and no longer insert directly", () => {
  for (const name of ["batchdata-expand-alternate-phones.mjs", "batchdata-rerun-incomplete-foreclosure.mjs"]) {
    const text = fs.readFileSync(new URL(`../scripts/${name}`, import.meta.url), "utf8")
    assert.match(text, /import \{ recordLeadField \} from "\.\/record-lead-field\.mjs"/)
    assert.match(text, /await recordLeadField\(supabase, \{/)
    assert.doesNotMatch(text, /from\("lead_field_provenance"\)/)
  }
})
