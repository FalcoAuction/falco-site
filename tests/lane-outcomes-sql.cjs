// The lane outcomes migration, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript lane-outcomes-sql.cjs
// Invented ids and keys only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261228000300_lane_outcomes.sql'), 'utf8').replace(/\r\n/g, '\n')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const id = (n) => `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`
let next = 0
const row = (over = {}) => ({ staging_id: id(++next), pipeline_lead_key: 'k'.repeat(40), lane: 'code', bot_source: 'example_codes', county: 'Example',
  first_ranked_on: '2026-11-10', outcome: 'open', outcome_class: 'unknown', observed_on: null, evidence: 'example:open', open: true,
  first_checked_on: '2026-11-10', last_checked_on: '2026-11-17', next_check_on: '2026-11-24', ...over })
const insert = (r) => {
  const keys = Object.keys(r)
  return [`insert into public.lane_outcomes (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning staging_id`, Object.values(r)]
}
const put = async (over) => (await one(...insert(row(over)))).staging_id
const ended = (lane, outcome, outcome_class) => ({ lane, outcome, outcome_class, observed_on: '2026-11-17', open: false, next_check_on: null })

;(async () => {
  await c.connect()
  await c.query('create role anon; create role authenticated; create role service_role bypassrls')
  // Nothing else has to exist first: the table stands alone.
  await c.query(migration)

  // An open row, and every ending on the list for its lane.
  ok(await put(), 'an open row')
  const vocabulary = { estate: ['transferred', 'sold_listed', 'estate_closed', 'duplicate_row'], tax: ['sold_at_tax_sale', 'removed_before_sale', 'sale_date_passed'],
    code: ['complied', 'case_closed', 'request_closed', 'docket_removed', 'not_a_case'] }
  for (const [lane, outcomes] of Object.entries(vocabulary)) {
    ok(await put({ lane }), `${lane}: open`)
    for (const outcome of outcomes) ok(await put(ended(lane, outcome, 'neutral')), `${lane}: ${outcome}`)
  }
  for (const outcome_class of ['good', 'bad', 'neutral', 'unknown']) ok(await put(ended('tax', 'sale_date_passed', outcome_class)), `class ${outcome_class}`)
  // Defaults: a row with only what must be given starts open and unknown.
  const bare = (await one(`insert into public.lane_outcomes (staging_id, pipeline_lead_key, lane, bot_source, first_ranked_on, first_checked_on, last_checked_on)
    values ($1, 'key', 'estate', 'example_notices', '2026-11-10', '2026-11-10', '2026-11-10') returning outcome, outcome_class, open, observed_on, evidence`, [id(++next)]))
  same(bare, { outcome: 'open', outcome_class: 'unknown', open: true, observed_on: null, evidence: null }, 'defaults')

  for (const [over, label] of [
    [ended('code', 'sold_at_tax_sale', 'bad'), 'an ending from another lane'], [ended('court_sale', 'open', 'unknown'), 'a lane with no outcome built'],
    [ended('code', 'demolished', 'bad'), 'an ending off the list'], [{ outcome_class: 'maybe' }, 'a class off the list'],
    [{ outcome_class: 'bad' }, 'an open row read as bad'], [{ outcome_class: 'good' }, 'an open row read as good'],
    [{ ...ended('code', 'complied', 'good'), observed_on: null }, 'an ending with no day'], [{ ...ended('code', 'complied', 'good'), open: true }, 'an ending still open'],
    [{ evidence: 'Pat Example' }, 'evidence with a name in it'], [{ evidence: '12 Sample St' }, 'evidence with an address in it'], [{ evidence: 'x'.repeat(61) }, 'long evidence'],
    [{ evidence: '' }, 'empty evidence'], [{ pipeline_lead_key: '' }, 'no lead key'], [{ pipeline_lead_key: 'k'.repeat(81) }, 'a long lead key'],
    [{ bot_source: '' }, 'no source'], [{ county: 'c'.repeat(61) }, 'a long county'], [{ last_checked_on: '2026-11-09' }, 'last check before the first'],
  ]) await refused(...insert(row(over)), /violates check constraint/, label)
  for (const column of ['pipeline_lead_key', 'lane', 'bot_source', 'first_ranked_on', 'first_checked_on', 'last_checked_on'])
    await refused(...insert(row({ [column]: null })), /null value/, `no ${column}`)
  const first = await put()
  await refused(...insert(row({ staging_id: first })), /duplicate key/, 'one row per lead')

  // An open row becomes an ending by update; the same row, not a second one.
  await c.query(`update public.lane_outcomes set outcome = 'complied', outcome_class = 'good', observed_on = '2026-11-20', evidence = 'example:corrected',
    open = false, next_check_on = null, last_checked_on = '2026-11-20' where staging_id = $1`, [first])
  same(await one('select outcome, outcome_class, open from public.lane_outcomes where staging_id = $1', [first]), { outcome: 'complied', outcome_class: 'good', open: false }, 'ended in place')

  // Re-running changes nothing.
  const before = (await one('select count(*)::int n from public.lane_outcomes')).n
  await c.query(migration)
  same((await one('select count(*)::int n from public.lane_outcomes')).n, before, 'rows survive a re-run')
  same((await one(`select count(*)::int n from pg_indexes where tablename = 'lane_outcomes'`)).n, 2, 'the key and one index')

  // Service role only: read, add and correct, never delete.
  same((await one('select relrowsecurity r from pg_class where oid = $1::regclass', ['public.lane_outcomes'])).r, true, 'row level security on')
  same((await one('select count(*)::int n from pg_policies where tablename = $1', ['lane_outcomes'])).n, 0, 'no policies')
  same((await c.query(`select grantee, privilege_type p from information_schema.role_table_grants where table_name = 'lane_outcomes' and grantee <> 'postgres' order by 1, 2`)).rows,
    [{ grantee: 'service_role', p: 'INSERT' }, { grantee: 'service_role', p: 'SELECT' }, { grantee: 'service_role', p: 'UPDATE' }], 'select, insert and update for the service role, nothing else')
  await c.query('set role service_role')
  const mine = await put()
  // The tracker's write: an upsert on the lead.
  await c.query(`insert into public.lane_outcomes (staging_id, pipeline_lead_key, lane, bot_source, first_ranked_on, first_checked_on, last_checked_on)
    values ($1, 'key', 'code', 'example_codes', '2026-11-10', '2026-11-10', '2026-11-25')
    on conflict (staging_id) do update set last_checked_on = excluded.last_checked_on`, [mine])
  same((await one('select last_checked_on::text d, evidence from public.lane_outcomes where staging_id = $1', [mine])), { d: '2026-11-25', evidence: 'example:open' }, 'the service role upserts')
  await refused('delete from public.lane_outcomes', [], /permission denied/, 'no delete')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    await refused('select 1 from public.lane_outcomes', [], /permission denied/, `${role} cannot read`)
    await refused(...insert(row()), /permission denied/, `${role} cannot write`)
  }
  await c.query('reset role')

  // The tracker's recurring read, open rows that are due, can use the partial index.
  await c.query(`insert into public.lane_outcomes (staging_id, pipeline_lead_key, lane, bot_source, first_ranked_on, outcome, outcome_class, observed_on, open, first_checked_on, last_checked_on, next_check_on)
    select gen_random_uuid(), 'key', 'tax', 'example_tax', '2026-11-10', case when i % 50 = 0 then 'open' else 'sale_date_passed' end, 'unknown',
      case when i % 50 = 0 then null else date '2026-11-12' end, i % 50 = 0, '2026-11-10', '2026-11-12', case when i % 50 = 0 then date '2026-11-12' + (i % 400) end
    from generate_series(1, 20000) i`)
  await c.query('analyze public.lane_outcomes')
  const plan = (await c.query(`explain select staging_id from public.lane_outcomes where open and next_check_on <= date '2026-11-20' order by next_check_on limit 200`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  ok(/lane_outcomes_due_idx/.test(plan), plan)

  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
