// The provenance dedupe migrations, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript provenance-dedupe-sql.cjs
// Invented leads, sources and values only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const sql = (name) => fs.readFileSync(path.join(__dirname, '../supabase/migrations', name), 'utf8').replace(/\r\n/g, '\n')
const migration = sql('20261228000200_provenance_dedupe.sql'), rule = sql('20261228000201_provenance_unique.sql')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const total = async () => (await one('select count(*)::int n from public.lead_field_provenance')).n
const lead = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const day = (n) => `2026-03-${String(n).padStart(2, '0')}T12:00:00Z`
// Every planted row, in one place: [lead, field, value, source, confidence, metadata, day].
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
;(async () => {
  await c.connect()
  // The table as the 20260503 migration made it.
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
    insert into homeowner_requests select ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 30) i`)
  await c.query(migration)
  same(await total(), 0, 'applying the migration writes no rows')

  // Lead 1: one observation recorded on five days, and near misses that each differ in one column.
  for (const d of [1, 2, 3, 4, 5]) await add(1, 'property_value', '250000', 'sample_assessor', 1.0, { parcel: 'T-001' }, d)
  await add(1, 'property_value', '250001', 'sample_assessor', 1.0, { parcel: 'T-001' }, 6)   // another value
  await add(1, 'property_value', '250000', 'other_assessor', 1.0, { parcel: 'T-001' }, 6)    // another source
  await add(1, 'property_value', '250000', 'sample_assessor', 0.9, { parcel: 'T-001' }, 6)   // another confidence
  await add(1, 'property_value', '250000', 'sample_assessor', 1.0, { parcel: 'T-002' }, 6)   // another metadata
  await add(1, 'property_value', '250000', 'sample_assessor', 1.0, null, 6)                  // no metadata
  await add(1, 'mortgage_balance', '250000', 'sample_assessor', 1.0, { parcel: 'T-001' }, 6) // another field
  // Lead 2: the same observation as lead 1's, which is not a duplicate of it; and null values repeated.
  await add(2, 'property_value', '250000', 'sample_assessor', 1.0, { parcel: 'T-001' }, 1)
  for (const d of [1, 2, 3]) await add(2, 'owner_name_records', null, 'sample_assessor', 1.0, null, d)
  await add(2, 'owner_name_records', '', 'sample_assessor', 1.0, null, 4)                     // empty is not null
  // Lead 3: a value that changed and came back. X on days 1 and 3, Y on day 2: X is the current reading.
  await add(3, 'phone', '6155550100', 'sample_trace', 0.8, null, 1)
  await add(3, 'phone', '6155550199', 'sample_trace', 0.8, null, 2)
  await add(3, 'phone', '6155550100', 'sample_trace', 0.8, null, 3)
  // Lead 4: two copies written in the same instant: the higher id stays.
  await add(4, 'decision', 'call', 'sample_engine', 0.5, { score: 61 }, 7)
  await add(4, 'decision', 'call', 'sample_engine', 0.5, { score: 61 }, 7)
  // Lead 5: a long value, past what a btree key could hold.
  const long = 'sample text '.repeat(660)
  for (const d of [1, 2]) await add(5, 'notes', long, 'sample_notice', 0.6, null, d)
  await add(5, 'notes', long + '.', 'sample_notice', 0.6, null, 3)
  // Leads 6 to 25: clean, one row each. Leads 26 to 30 have no rows at all.
  for (let n = 6; n <= 25; n++) await add(n, 'property_value', String(100000 + n), 'sample_assessor', 1.0, null, 1)
  const planted = await total()
  same(planted, 44, 'planted rows')
  const SURPLUS = 4 + 2 + 1 + 1 + 1, GROUPS = 5

  // The measure: right on planted data, in slices, and it writes nothing.
  const snapshot = async () => (await one(`select md5(string_agg(id::text || fetched_at::text || coalesce(first_seen_at::text, '-'), ',' order by id)) h from public.lead_field_provenance`)).h
  const before = await snapshot()
  await c.query('begin transaction read only')
  const m = await one('select * from public.measure_provenance_duplicates(null, 1000)')
  await c.query('rollback')
  same([m.leads, m.examined, m.duplicate_groups, m.surplus_rows], [25, planted, GROUPS, SURPLUS], 'the measure in one slice')
  same(m.last_lead_id, lead(25), 'it stops at the last lead that has rows')
  const sliced = await walkAll('measure_provenance_duplicates', 4, 'surplus_rows')
  same([sliced.steps, sliced.leads, sliced.examined, sliced.hits], [7, 25, planted, SURPLUS], 'the measure in slices of four leads')
  same(await snapshot(), before, 'the measure changes nothing')
  same((await one('select leads n from public.measure_provenance_duplicates(null, -5)')).n, 1, 'a silly batch size is one lead')
  same((await one(`select provolatile v from pg_proc where proname = 'lead_field_provenance_key'`)).v, 'i', 'the key is immutable')
  same((await one(`select provolatile v from pg_proc where proname = 'measure_provenance_duplicates'`)).v, 's', 'the measure cannot write')

  // What a reader sees today: newest first, per lead and field.
  const reader = async () => (await c.query(`select distinct lead_id, field_name, value, source, confidence, metadata::text m, max(fetched_at) over (partition by lead_id, field_name, value, source, confidence, metadata::text) last
    from public.lead_field_provenance order by 1, 2, 3, 4, 5, 6`)).rows
  const latest = async () => (await c.query(`select distinct on (lead_id, field_name) lead_id, field_name, value, source, fetched_at from public.lead_field_provenance order by lead_id, field_name, fetched_at desc, id desc`)).rows
  const readBefore = await reader(), latestBefore = await latest()

  // A stopped walk: two slices, then nothing for a while.
  const first = await one('select * from public.dedupe_provenance(null, 2)')
  same([first.leads, first.examined, first.deleted, first.last_lead_id], [2, 16, 6, lead(2)], 'the first slice removes only its own surplus')
  same(await total(), planted - 6, 'and nothing else')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id >= $1`, [lead(3)])).n, 28, 'rows past the slice are untouched')
  // Resumed from where it stopped.
  let after = first.last_lead_id, deleted = first.deleted, examined = first.examined
  for (;;) {
    const r = await one('select * from public.dedupe_provenance($1, 7)', [after])
    if (!r.leads) break
    after = r.last_lead_id; deleted += r.deleted; examined += r.examined
  }
  same([examined, deleted], [planted, SURPLUS], 'the resumed walk saw every row once and removed exactly the surplus')
  same(await total(), planted - SURPLUS, 'rows left')

  // Near misses all survive; the kept copy is the newest, with the earliest time carried over.
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1`, [lead(1)])).n, 7, 'lead 1: one copy and six near misses')
  same((await c.query(`select value, source, confidence, metadata from public.lead_field_provenance where lead_id = $1 and fetched_at = $2 order by id`, [lead(1), day(6)])).rows.length, 6, 'each near miss is still there')
  const kept = await one(`select id::int, fetched_at, first_seen_at from public.lead_field_provenance where lead_id = $1 and field_name = 'property_value' and value = '250000' and source = 'sample_assessor' and confidence = 1.0 and metadata = '{"parcel":"T-001"}'`, [lead(1)])
  same([kept.id, kept.fetched_at.toISOString(), kept.first_seen_at.toISOString()], [5, new Date(day(5)).toISOString(), new Date(day(1)).toISOString()], 'newest copy kept, first seen carried')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1`, [lead(2)])).n, 3, 'lead 2: its own copy, one null, one empty')
  same((await c.query(`select value, fetched_at, first_seen_at from public.lead_field_provenance where lead_id = $1 order by fetched_at`, [lead(3)])).rows.map((r) => [r.value, r.fetched_at.toISOString().slice(8, 10), r.first_seen_at && r.first_seen_at.toISOString().slice(8, 10)]),
    [['6155550199', '02', null], ['6155550100', '03', '01']], 'a value that came back is still the newest')
  same(await one(`select id::int, first_seen_at from public.lead_field_provenance where lead_id = $1`, [lead(4)]), { id: (await one(`select max(id)::int n from public.lead_field_provenance where lead_id = $1`, [lead(4)])).n, first_seen_at: null }, 'same instant: one stays, no first-seen needed')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1`, [lead(5)])).n, 2, 'long values compare in full')
  same((await one(`select count(*)::int n from public.lead_field_provenance where first_seen_at is not null`)).n, 4, 'only groups that spanned time are stamped')
  // Nothing a reader shows has moved.
  same(await reader(), readBefore, 'every observation and its last-read time are unchanged')
  same(await latest(), latestBefore, 'the newest row per field is unchanged')

  // A second complete walk deletes and rewrites nothing.
  const settled = await snapshot()
  const again = await walkAll('dedupe_provenance', 1000, 'deleted')
  same([again.examined, again.hits], [planted - SURPLUS, 0], 'a second walk deletes nothing')
  same(await snapshot(), settled, 'and rewrites nothing')
  same((await walkAll('measure_provenance_duplicates', 1000, 'surplus_rows')).hits, 0, 'the measure agrees')

  // The writers' function before the rule exists.
  const record = async (n, field, value, source, confidence, metadata) => (await one(
    'select public.record_lead_field($1, $2, $3, $4, $5, $6::jsonb) r', [lead(n), field, value, source, confidence, metadata == null ? null : JSON.stringify(metadata)])).r
  const count = await total()
  same(await record(26, 'property_value', '310000', 'sample_assessor', 1.0, { parcel: 'T-026' }), 'new', 'a first observation is inserted')
  same(await record(26, 'property_value', '310000', 'sample_assessor', 1.0, { parcel: 'T-026' }), 'seen', 'a repeat is not')
  same(await record(26, 'property_value', '310000', 'sample_assessor', 1.0, { parcel: 'T-027' }), 'new', 'different metadata is a new observation')
  same(await record(26, 'owner_name_records', null, 'sample_assessor', 1.0, null), 'new', 'null value and no metadata')
  same(await record(26, 'owner_name_records', null, 'sample_assessor', 1.0, null), 'seen', 'and its repeat')
  same(await total(), count + 3, 'three rows for five calls')
  const r3 = await record(3, 'phone', '6155550199', 'sample_trace', 0.8, null)
  const back = await one(`select first_seen_at, fetched_at > now() - interval '1 minute' fresh from public.lead_field_provenance where lead_id = $1 and value = '6155550199'`, [lead(3)])
  same([r3, back.fresh, back.first_seen_at.toISOString()], ['seen', true, new Date(day(2)).toISOString()], 'a repeat moves the last-read time and keeps the first')
  same((await latest()).find((r) => r.lead_id === lead(3)).value, '6155550199', 'so it is the newest reading again')
  await record(3, 'phone', '6155550199', 'sample_trace', 0.8, null)
  same((await one(`select first_seen_at from public.lead_field_provenance where lead_id = $1 and value = '6155550199'`, [lead(3)])).first_seen_at.toISOString(), new Date(day(2)).toISOString(), 'the first time never moves')
  // Before the walk has reached a lead, a repeat refreshes the newest copy and adds none.
  for (const d of [1, 2]) await add(27, 'property_value', '120000', 'sample_assessor', 1.0, null, d)
  same(await record(27, 'property_value', '120000', 'sample_assessor', 1.0, null), 'seen', 'repeat on an unwalked lead')
  same((await c.query(`select fetched_at > now() - interval '1 minute' fresh from public.lead_field_provenance where lead_id = $1 order by id`, [lead(27)])).rows.map((r) => r.fresh), [false, true], 'the newest copy was refreshed')
  await refused('select public.record_lead_field($1, $2, $3, $4, $5, null)', [lead(26), 'x', 'y', 'z', 1.5], /check constraint/, 'a bad confidence is still refused')
  await refused('select public.record_lead_field($1, $2, $3, $4, $5, null)', ['99999999-0000-4000-8000-000000000000', 'x', 'y', 'z', 1], /foreign key/, 'so is an unknown lead')

  // The rule cannot go on while duplicates remain, and failing changes nothing.
  await refused(rule, undefined, /could not create unique index/, 'the rule refuses a table with duplicates')
  await c.query('reset statement_timeout; reset lock_timeout')
  same((await one(`select count(*)::int n from pg_indexes where indexname = 'lead_field_provenance_observation_key'`)).n, 0, 'no index was left behind')
  same((await one('select deleted n from public.dedupe_provenance(null, 1000)')).n, 1, 'the walk clears the new duplicate')
  await c.query(rule)
  await c.query(rule)
  same((await one(`select indisunique u, indisvalid v from pg_index where indexrelid = 'public.lead_field_provenance_observation_key'::regclass`)), { u: true, v: true }, 'the rule is on, and re-running it is harmless')
  same((await one('show statement_timeout')).statement_timeout, '0', 'the timeout is put back')

  // With the rule: a plain duplicate insert is rejected, a different row is accepted, the function still never raises.
  const rows = await total()
  await refused(`insert into public.lead_field_provenance (lead_id, field_name, value, source, confidence, metadata) values ($1, 'property_value', '310000', 'sample_assessor', 1.0, '{"parcel":"T-026"}')`, [lead(26)], /duplicate key value violates unique constraint "lead_field_provenance_observation_key"/, 'a duplicate insert is rejected')
  await refused(`insert into public.lead_field_provenance (lead_id, field_name, value, source, confidence) values ($1, 'owner_name_records', null, 'sample_assessor', 1.0)`, [lead(26)], /duplicate key/, 'nulls included')
  await c.query(`insert into public.lead_field_provenance (lead_id, field_name, value, source, confidence, metadata) values ($1, 'property_value', '310500', 'sample_assessor', 1.0, '{"parcel":"T-026"}')`, [lead(26)])
  await c.query(`insert into public.lead_field_provenance (lead_id, field_name, value, source, confidence, metadata) values ($1, 'property_value', '310000', 'sample_assessor', 1.0, '{"parcel":"T-026"}')`, [lead(28)])
  await c.query(`insert into public.lead_field_provenance (lead_id, field_name, value, source, confidence) values ($1, 'notes', $2, 'sample_notice', 0.6)`, [lead(28), long])
  same(await total(), rows + 3, 'a new value, another lead and a long value are accepted')
  same(await record(26, 'property_value', '310000', 'sample_assessor', 1.0, { parcel: 'T-026' }), 'seen', 'the function meets the rule quietly')
  same(await record(26, 'property_value', '311000', 'sample_assessor', 1.0, { parcel: 'T-026' }), 'new', 'and still records a change')
  same(await total(), rows + 4, 'one more row')
  // Two writers racing on one new observation: the loser reports seen instead of raising.
  const other = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
  await other.connect()
  await other.query('begin')
  await other.query(`select public.record_lead_field($1, 'phone', '6155550142', 'sample_trace', 0.8, null)`, [lead(29)])
  const racing = one(`select public.record_lead_field($1, 'phone', '6155550142', 'sample_trace', 0.8, null) r`, [lead(29)])
  await new Promise((r) => setTimeout(r, 300))
  await other.query('commit')
  same((await racing).r, 'seen', 'the second writer waits, then finds the first writer\'s row')
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1`, [lead(29)])).n, 1, 'one row from two writers')
  await other.end()
  same((await walkAll('dedupe_provenance', 1000, 'deleted')).hits, 0, 'with the rule on, the walk finds nothing')
  const plan = (await c.query(`explain select public.provenance_lead_slice(null, 5)`)).rows.length
  ok(plan > 0, 'the slice helper plans')

  // Deleting a lead still removes its history.
  await c.query('delete from homeowner_requests where id = $1', [lead(29)])
  same((await one(`select count(*)::int n from public.lead_field_provenance where lead_id = $1`, [lead(29)])).n, 0, 'cascade still works')

  // Re-running the first migration changes nothing; only the service role may call anything.
  const final = await snapshot()
  await c.query(migration)
  same(await snapshot(), final, 're-running the migration changes no row')
  await c.query('set role service_role')
  ok((await one('select leads n from public.measure_provenance_duplicates(null, 5)')).n === 5, 'service role can measure')
  ok((await one('select leads n from public.dedupe_provenance(null, 5)')).n === 5, 'service role can walk')
  same((await one(`select public.record_lead_field($1, 'phone', '6155550177', 'sample_trace', 0.8, null) r`, [lead(30)])).r, 'new', 'service role can record')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    await refused('select * from public.measure_provenance_duplicates(null, 5)', undefined, /permission denied/, `${role} cannot measure`)
    await refused('select * from public.dedupe_provenance(null, 5)', undefined, /permission denied/, `${role} cannot walk`)
    await refused('select public.provenance_lead_slice(null, 5)', undefined, /permission denied/, `${role} cannot slice`)
    await refused(`select public.record_lead_field($1, 'phone', '6155550178', 'sample_trace', 0.8, null)`, [lead(30)], /permission denied/, `${role} cannot record`)
    await refused(`select public.lead_field_provenance_key($1, 'a', 'b', 'c', 1, null)`, [lead(30)], /permission denied/, `${role} cannot hash`)
  }
  await c.query('reset role')
  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
