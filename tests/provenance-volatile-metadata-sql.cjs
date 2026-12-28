// The volatile-metadata provenance cleanup, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript provenance-volatile-metadata-sql.cjs
// Invented leads, sources and values only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const sql = (name) => fs.readFileSync(path.join(__dirname, '../supabase/migrations', name), 'utf8').replace(/\r\n/g, '\n')
const base = sql('20261228000200_provenance_dedupe.sql'), rule = sql('20261228000201_provenance_unique.sql')
const migration = sql('20261229000300_provenance_volatile_metadata.sql')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const total = async () => (await one('select count(*)::int n from public.lead_field_provenance')).n
const lead = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const day = (n) => `2026-03-${String(n).padStart(2, '0')}T12:00:00Z`
const iso = (n) => new Date(day(n)).toISOString()
const add = (n, field, value, source, confidence, metadata, d) => c.query(
  `insert into public.lead_field_provenance (lead_id, field_name, value, source, confidence, metadata, fetched_at) values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
  [lead(n), field, value, source, confidence, metadata == null ? null : JSON.stringify(metadata), day(d)])
const walkAll = async (fn, batch, column) => {
  let after = null, steps = 0, leads = 0, examined = 0, hits = 0
  for (;;) {
    const r = await one(`select * from public.${fn}($1, $2)`, [after, batch])
    if (!r.leads) { same(r.last_lead_id, null, 'the end gives no id'); break }
    ok(after === null || r.last_lead_id > after, 'moves forward')
    after = r.last_lead_id; steps++; leads += r.leads; examined += r.examined; hits += r[column]
  }
  return { steps, leads, examined, hits }
}
const amort = (years, more = {}) => ({ method: 'sample_method', rate_pct: 4.5, years_elapsed: years, ...more })
;(async () => {
  await c.connect()
  await c.query(`create role anon; create role authenticated; create role service_role bypassrls;
    create table homeowner_requests (id uuid primary key);
    create table lead_field_provenance (id bigserial primary key, lead_id uuid not null references homeowner_requests(id) on delete cascade,
      field_name text not null, value text, source text not null,
      confidence double precision default 1.0 check (confidence >= 0.0 and confidence <= 1.0),
      fetched_at timestamptz not null default now(), metadata jsonb);
    create index lead_field_provenance_lead_idx on lead_field_provenance(lead_id);
    create index lead_field_provenance_field_idx on lead_field_provenance(lead_id, field_name);
    alter table lead_field_provenance enable row level security;
    revoke all on lead_field_provenance from public, anon, authenticated;
    grant all on lead_field_provenance to service_role; grant usage on sequence lead_field_provenance_id_seq to service_role;
    insert into homeowner_requests select ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 20) i`)
  await c.query(base)
  await c.query(migration)
  same(await total(), 0, 'applying the migration writes no rows')

  // The stable form: one key set aside for two families, everything else as stored.
  const stable = async (field, source, metadata) => (await one('select public.provenance_stable_metadata($1, $2, $3::jsonb) m', [field, source, metadata == null ? null : JSON.stringify(metadata)])).m
  same(await stable('mortgage_balance', 'amortized:sample_rod', amort(6.21)), { method: 'sample_method', rate_pct: 4.5 }, 'the elapsed time is set aside')
  same(await stable('mortgage_balance', 'sample_rod', amort(6.21)), amort(6.21), 'but not for another source')
  same(await stable('mortgage_estimate', 'amortized:sample_rod', amort(6.21)), amort(6.21), 'nor another field')
  same(await stable('phone_line_type', 'twilio_lookup_v2', { carrier: 'Sample', validated_at: 'x', promoted_via: 'p' }), { carrier: 'Sample', promoted_via: 'p' }, 'the lookup time is set aside')
  same(await stable('phone_line_type', 'twilio_lookup_v2', { years_elapsed: 1 }), { years_elapsed: 1 }, 'each family loses only its own key')
  same(await stable('decision_engine_action', 'rule_engine', { score: 40, reasoning: 'r' }), { score: 40, reasoning: 'r' }, 'a decision keeps its reasoning')
  same(await stable('mortgage_balance', 'amortized:sample_rod', null), null, 'no metadata stays none')
  same(await stable('mortgage_balance', 'amortized:sample_rod', ['years_elapsed']), ['years_elapsed'], 'a list is left alone')
  same(await stable('mortgage_balance', 'amortized:sample_rod', 'years_elapsed'), 'years_elapsed', 'so is a plain string')
  same((await one(`select provolatile v from pg_proc where proname = 'provenance_stable_metadata'`)).v, 'i', 'the stable form is immutable')
  same((await one(`select provolatile v from pg_proc where proname = 'measure_provenance_volatile'`)).v, 's', 'the measure cannot write')

  // Lead 1: one balance from one loan recorded on five days, the elapsed time different each day.
  for (const d of [1, 2, 3, 4, 5]) await add(1, 'mortgage_balance', '180000', 'amortized:sample_rod', 0.85, amort(6 + d / 100), d)
  // Near misses that must each survive.
  await add(1, 'mortgage_balance', '179500', 'amortized:sample_rod', 0.85, amort(6.1), 6)                      // the balance moved
  await add(1, 'mortgage_balance', '180000', 'amortized:sample_hmda', 0.85, amort(6.1), 6)                     // another source
  await add(1, 'mortgage_balance', '180000', 'amortized:sample_rod', 0.8, amort(6.1), 6)                       // another confidence
  await add(1, 'mortgage_balance', '180000', 'amortized:sample_rod', 0.85, amort(6.1, { rate_pct: 5 }), 6)     // another rate
  await add(1, 'mortgage_balance', '180000', 'amortized:sample_rod', 0.85, { method: 'sample_method', rate_pct: 4.5, origination_year: 2019 }, 6) // the new writer's shape
  await add(1, 'mortgage_balance', '180000', 'amortized:sample_rod', 0.85, null, 6)                            // no metadata
  // The same shapes from sources and fields outside the two families: never touched, however alike.
  for (const d of [1, 2, 3]) await add(1, 'mortgage_balance', '180000', 'sample_rod', 0.85, amort(6 + d / 100), d)
  for (const d of [1, 2, 3]) await add(1, 'mortgage_estimate', '180000', 'amortized:sample_rod', 0.85, amort(6 + d / 100), d)
  for (const d of [1, 2, 3]) await add(1, 'decision_engine_action', 'PROMOTE_COLD', 'rule_engine', 0.9, { score: 40, reasoning: `${d}d past` }, d)
  // Lead 2: a balance that changed and came back. X on days 1 and 3, Y on day 2: X is the current reading.
  await add(2, 'mortgage_balance', '90000', 'amortized:sample_rod', 0.85, amort(3.1), 1)
  await add(2, 'mortgage_balance', '89000', 'amortized:sample_rod', 0.85, amort(3.2), 2)
  await add(2, 'mortgage_balance', '90000', 'amortized:sample_rod', 0.85, amort(3.3), 3)
  // Lead 3: a line type looked up three times, and one that really differs.
  for (const d of [1, 2, 3]) await add(3, 'phone_line_type', 'mobile', 'twilio_lookup_v2', 0.95, { carrier: 'Sample Wireless', validated_at: day(d), promoted_via: 'auto_promoter' }, d)
  await add(3, 'phone_line_type', 'mobile', 'twilio_lookup_v2', 0.95, { carrier: 'Other Wireless', validated_at: day(4), promoted_via: 'auto_promoter' }, 4)
  await add(3, 'phone_line_type', 'landline', 'twilio_lookup_v2', 0.95, { carrier: 'Sample Wireless', validated_at: day(4), promoted_via: 'auto_promoter' }, 4)
  await add(3, 'phone_line_type', 'mobile', 'other_lookup', 0.95, { carrier: 'Sample Wireless', validated_at: day(1) }, 1)
  await add(3, 'phone_line_type', 'mobile', 'other_lookup', 0.95, { carrier: 'Sample Wireless', validated_at: day(2) }, 2)
  // Lead 4: two copies in the same instant, and an earlier first_seen_at already carried by the first walk.
  await add(4, 'mortgage_balance', '50000', 'amortized:sample_rod', 0.85, amort(1.1), 7)
  await add(4, 'mortgage_balance', '50000', 'amortized:sample_rod', 0.85, amort(1.2), 7)
  await add(5, 'mortgage_balance', '60000', 'amortized:sample_rod', 0.85, amort(2.1), 8)
  await add(5, 'mortgage_balance', '60000', 'amortized:sample_rod', 0.85, amort(2.2), 9)
  await c.query(`update public.lead_field_provenance set first_seen_at = $2 where lead_id = $1 and fetched_at = $3`, [lead(5), day(2), day(8)])
  // Leads 6 to 15: clean, one in-scope row and one other row each. Leads 16 to 20 have no rows.
  for (let n = 6; n <= 15; n++) {
    await add(n, 'mortgage_balance', String(100000 + n), 'amortized:sample_rod', 0.85, amort(4.4), 1)
    await add(n, 'property_value', String(200000 + n), 'sample_assessor', 1.0, null, 1)
  }
  const planted = await total()
  same(planted, 54, 'planted rows')
  const IN_SCOPE = 11 + 3 + 5 + 2 + 2 + 10, SURPLUS = 4 + 1 + 2 + 1 + 1, GROUPS = 5

  // The exact-repeat walk of 20261228000200 finds none of these: that is why this file exists.
  same((await walkAll('measure_provenance_duplicates', 1000, 'surplus_rows')).hits, 0, 'no exact repeat is planted')

  // The measure: right on planted data, in slices, and it writes nothing.
  const snapshot = async () => (await one(`select md5(string_agg(id::text || fetched_at::text || coalesce(first_seen_at::text, '-') || coalesce(metadata::text, '-'), ',' order by id)) h from public.lead_field_provenance`)).h
  const before = await snapshot()
  await c.query('begin transaction read only')
  const m = await one('select * from public.measure_provenance_volatile(null, 1000)')
  await c.query('rollback')
  same([m.leads, m.examined, m.duplicate_groups, m.surplus_rows], [15, IN_SCOPE, GROUPS, SURPLUS], 'the measure in one slice')
  same(m.last_lead_id, lead(15), 'it stops at the last lead that has rows')
  const sliced = await walkAll('measure_provenance_volatile', 4, 'surplus_rows')
  same([sliced.steps, sliced.leads, sliced.examined, sliced.hits], [4, 15, IN_SCOPE, SURPLUS], 'the measure in slices of four leads')
  same(await snapshot(), before, 'the measure changes nothing')
  same((await one('select leads n from public.measure_provenance_volatile(null, -5)')).n, 1, 'a silly batch size is one lead')

  // What a reader sees today.
  const reader = async () => (await c.query(`select lead_id, field_name, value, source, max(fetched_at) last
    from public.lead_field_provenance group by 1, 2, 3, 4 order by 1, 2, 3, 4`)).rows
  const latest = async () => (await c.query(`select distinct on (lead_id, field_name) lead_id, field_name, value, source, confidence, metadata, fetched_at from public.lead_field_provenance order by lead_id, field_name, fetched_at desc, id desc`)).rows
  const outside = async () => (await c.query(`select id, lead_id, field_name, value, source, confidence, metadata, fetched_at, first_seen_at from public.lead_field_provenance
    where not ((field_name = 'mortgage_balance' and source like 'amortized:%') or (field_name = 'phone_line_type' and source = 'twilio_lookup_v2')) order by id`)).rows
  const readBefore = await reader(), latestBefore = await latest(), outsideBefore = await outside()
  same(outsideBefore.length, planted - IN_SCOPE, 'rows outside the two families')

  // A stopped walk: one slice, then resumed.
  const first = await one('select * from public.dedupe_provenance_volatile(null, 2)')
  same([first.leads, first.examined, first.deleted, first.last_lead_id], [2, 14, 5, lead(2)], 'the first slice removes only its own surplus')
  same(await total(), planted - 5, 'and nothing else')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id >= $1`, [lead(3)])).n, 31, 'rows past the slice are untouched')
  let after = first.last_lead_id, deleted = first.deleted, examined = first.examined
  for (;;) {
    const r = await one('select * from public.dedupe_provenance_volatile($1, 5)', [after])
    if (!r.leads) break
    after = r.last_lead_id; deleted += r.deleted; examined += r.examined
  }
  same([examined, deleted], [IN_SCOPE, SURPLUS], 'the resumed walk saw every in-scope row once and removed exactly the surplus')
  same(await total(), planted - SURPLUS, 'rows left')

  // The kept copy is the newest, as stored, with the earliest time carried over.
  const kept = await one(`select id::int, fetched_at, first_seen_at, metadata from public.lead_field_provenance where lead_id = $1 and field_name = 'mortgage_balance' and value = '180000' and source = 'amortized:sample_rod' and confidence = 0.85 and metadata ? 'years_elapsed' and (metadata->>'rate_pct')::numeric = 4.5`, [lead(1)])
  same([kept.id, kept.fetched_at.toISOString(), kept.first_seen_at.toISOString(), kept.metadata], [5, iso(5), iso(1), amort(6.05)], 'newest copy kept unchanged, first seen carried')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1 and field_name = 'mortgage_balance' and source like 'amortized:%'`, [lead(1)])).n, 7, 'lead 1: one copy and six near misses')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1 and fetched_at = $2`, [lead(1), day(6)])).n, 6, 'each near miss is still there')
  same((await c.query(`select value, fetched_at, first_seen_at from public.lead_field_provenance where lead_id = $1 order by fetched_at`, [lead(2)])).rows.map((r) => [r.value, r.fetched_at.toISOString().slice(8, 10), r.first_seen_at && r.first_seen_at.toISOString().slice(8, 10)]),
    [['89000', '02', null], ['90000', '03', '01']], 'a balance that came back is still the newest')
  same((await c.query(`select value, source, metadata->>'carrier' carrier, fetched_at, first_seen_at from public.lead_field_provenance where lead_id = $1 and source = 'twilio_lookup_v2' order by id`, [lead(3)])).rows.map((r) => [r.value, r.carrier, r.fetched_at.toISOString().slice(8, 10), r.first_seen_at && r.first_seen_at.toISOString().slice(8, 10)]),
    [['mobile', 'Sample Wireless', '03', '01'], ['mobile', 'Other Wireless', '04', null], ['landline', 'Sample Wireless', '04', null]], 'one line per line type and carrier')
  same(await one(`select id::int, first_seen_at from public.lead_field_provenance where lead_id = $1`, [lead(4)]), { id: (await one(`select max(id)::int n from public.lead_field_provenance where lead_id = $1`, [lead(4)])).n, first_seen_at: null }, 'same instant: the higher id stays, no first-seen needed')
  same((await one(`select first_seen_at, fetched_at from public.lead_field_provenance where lead_id = $1`, [lead(5)])), { first_seen_at: new Date(day(2)), fetched_at: new Date(day(9)) }, 'a first-seen time from the earlier walk is carried, not lost')
  // Nothing outside the two families moved, and nothing a reader shows has moved.
  same(await outside(), outsideBefore, 'every row of another source or field is exactly as it was')
  same(await reader(), readBefore, 'every value and source and its last-read time are unchanged')
  same(await latest(), latestBefore, 'the newest row per field is unchanged')

  // A second complete walk deletes and rewrites nothing.
  const settled = await snapshot()
  const again = await walkAll('dedupe_provenance_volatile', 1000, 'deleted')
  same([again.examined, again.hits], [IN_SCOPE - SURPLUS, 0], 'a second walk deletes nothing')
  same(await snapshot(), settled, 'and rewrites nothing')
  same((await walkAll('measure_provenance_volatile', 1000, 'surplus_rows')).hits, 0, 'the measure agrees')

  // With the unique rule on: the walk still works, and the writers' function is unaffected.
  await c.query(rule)
  for (const d of [10, 11, 12]) await add(16, 'mortgage_balance', '70000', 'amortized:sample_rod', 0.85, amort(5 + d / 100), d)
  const ruled = await one('select * from public.dedupe_provenance_volatile($1, 1)', [lead(15)])
  same([ruled.leads, ruled.examined, ruled.deleted, ruled.first_seen_set], [1, 3, 2, 1], 'the walk works under the unique rule')
  const record = async (n, field, value, source, confidence, metadata) => (await one(
    'select public.record_lead_field($1, $2, $3, $4, $5, $6::jsonb) r', [lead(n), field, value, source, confidence, JSON.stringify(metadata)])).r
  const fresh = { method: 'sample_method', rate_pct: 4.5, origination_year: 2019 }
  same(await record(17, 'mortgage_balance', '70000', 'amortized:sample_rod', 0.85, fresh), 'new', 'the fixed writer records a balance once')
  same(await record(17, 'mortgage_balance', '70000', 'amortized:sample_rod', 0.85, fresh), 'seen', 'and its repeat is seen, not stored')
  same(await record(17, 'mortgage_balance', '69500', 'amortized:sample_rod', 0.85, fresh), 'new', 'a balance that moved is a new row')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1`, [lead(17)])).n, 2, 'two rows for three calls')

  // Re-running the migration changes nothing; only the service role may call anything.
  const final = await snapshot()
  await c.query(migration)
  same(await snapshot(), final, 're-running the migration changes no row')
  await c.query('set role service_role')
  ok((await one('select leads n from public.measure_provenance_volatile(null, 5)')).n === 5, 'service role can measure')
  ok((await one('select leads n from public.dedupe_provenance_volatile(null, 5)')).n === 5, 'service role can walk')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    await refused('select * from public.measure_provenance_volatile(null, 5)', undefined, /permission denied/, `${role} cannot measure`)
    await refused('select * from public.dedupe_provenance_volatile(null, 5)', undefined, /permission denied/, `${role} cannot walk`)
    await refused(`select public.provenance_stable_metadata('a', 'b', null)`, undefined, /permission denied/, `${role} cannot read the stable form`)
  }
  await c.query('reset role')
  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
