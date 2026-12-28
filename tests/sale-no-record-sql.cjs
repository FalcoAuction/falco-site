// The "no sale recorded" outcome migration, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript sale-no-record-sql.cjs
// Invented ids only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const sql = (name) => fs.readFileSync(path.join(__dirname, '../supabase/migrations', name), 'utf8').replace(/\r\n/g, '\n')
const tables = sql('20261224000100_sale_events_and_results.sql'), migration = sql('20261229000200_sale_no_record_outcome.sql')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const id = (n) => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`
let next = 0
// A row as the last county check leaves it: day 120 after the sale, the record read, no deed.
const ended = (over = {}) => ({ staging_id: id(++next), bot_source: 'example_notices', county: 'Example', first_sale_date: '2026-08-20', sale_date: '2026-08-20',
  first_ranked_on: '2026-08-01', last_ranked_on: '2026-08-10', best_rank: 40, outcome: 'unknown', reason: 'no_deed_found', open: false, checks: 7,
  last_checked_on: '2026-12-18', next_check_on: null, ...over })
const insert = (r) => {
  const keys = Object.keys(r)
  return [`insert into public.foreclosure_results (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning staging_id`, Object.values(r)]
}
const put = async (over) => (await one(...insert(ended(over)))).staging_id
const mark = (sid) => ['update public.foreclosure_results set outcome = $2 where staging_id = $1', [sid, 'no_sale_recorded']]
const outcome = async (sid) => (await one('select outcome from public.foreclosure_results where staging_id = $1', [sid])).outcome
const OLD = ['pending', 'unknown', 'moved', 'sold_lender', 'sold_third_party', 'sold_buyer_unclear', 'ownership_changed']

;(async () => {
  await c.connect()
  await c.query('create role anon; create role authenticated; create role service_role bypassrls')

  // Before the results tables exist it does nothing and does not fail.
  await c.query(migration)
  same((await one(`select to_regclass('public.foreclosure_results') t`)).t, null, 'nothing is created when the table is missing')

  // The staging table only has to exist for the first migration's trigger.
  await c.query(`create table public.homeowner_requests_staging (id uuid primary key, trustee_sale_date date, staging_status text, distress_type text,
    bot_source text, phone_metadata jsonb)`)
  await c.query(tables)

  // Before this migration: the bots' write is refused with the code they look for, and the row stays as it was.
  const first = await put()
  await assert.rejects(c.query(...mark(first)), (e) => e.code === '23514', 'the old list refuses the value with 23514'); passed++
  same(await outcome(first), 'unknown', 'a refused write changes nothing')
  // Rows of every kind that exist today, so the migration is applied over real shapes.
  const open = await put({ reason: 'no_deed_yet', open: true, next_check_on: '2026-12-30', last_checked_on: '2026-11-23' })
  const sold = await put({ outcome: 'sold_lender', reason: null, buyer: 'EXAMPLE BANK NA', deed_date: '2026-08-25', recorded_on: '2026-09-01', evidence_ref: 'instrument 1' })

  await c.query(migration)

  // Every old value still goes in, and the new one on a row that qualifies.
  for (const value of OLD) ok(await put({ outcome: value, reason: null, open: value === 'pending', last_checked_on: null }), `still allowed: ${value}`)
  await refused(...insert(ended({ outcome: 'cancelled' })), /foreclosure_results_outcome_check/, 'a value off the list')
  await c.query(...mark(first))
  same(await outcome(first), 'no_sale_recorded', 'the last check read the record and found no deed')
  ok(await put({ outcome: 'no_sale_recorded', last_checked_on: '2027-01-05' }), 'a last check after day 120')

  // What can never take the value.
  for (const [over, label] of [
    [{ reason: 'not_checked', last_checked_on: null }, 'never checked'], [{ reason: 'source_not_read' }, 'the county was not read'],
    [{ reason: 'parcel_not_matched' }, 'the parcel was not matched'], [{ reason: 'several_parcels' }, 'more than one parcel'],
    [{ reason: 'no_usable_address' }, 'no usable address'], [{ reason: 'no_current_county_source' }, 'no county source'],
    [{ reason: 'lead_record_gone' }, 'the lead record is gone'], [{ reason: 'later_deed_unclear' }, 'a later deed that proves nothing'],
    [{ reason: 'no_deed_yet' }, 'a check that was not the last'], [{ reason: null }, 'no reason'],
    [{ last_checked_on: '2026-12-17' }, 'last checked on day 119'], [{ last_checked_on: null }, 'no check day'],
    [{ open: true }, 'still open'], [{ next_check_on: '2026-12-30' }, 'a check still ahead'],
    [{ buyer: 'SAMPLE HOMES LLC' }, 'a buyer'], [{ deed_date: '2026-09-01' }, 'a deed date'], [{ recorded_on: '2026-09-01' }, 'a recording date'],
    [{ evidence_ref: 'instrument 1' }, 'a deed reference'],
  ]) await refused(...insert(ended({ outcome: 'no_sale_recorded', ...over })), /foreclosure_results_no_sale_check/, label)
  await refused(...mark(open), /foreclosure_results_no_sale_check/, 'an open row by update')
  await refused(...mark(sold), /foreclosure_results_no_sale_check/, 'a sold row by update')
  same([await outcome(open), await outcome(sold)], ['unknown', 'sold_lender'], 'refused rows keep their outcome')

  // A deed found later replaces it, as the second look writes it: whole row, by upsert.
  await c.query(`insert into public.foreclosure_results (staging_id, bot_source, first_sale_date, sale_date, first_ranked_on, last_ranked_on, best_rank,
      outcome, reason, recorded_on, evidence_source, evidence_ref, open, checks, last_checked_on, next_check_on)
    values ($1, 'example_notices', '2026-08-20', '2026-08-20', '2026-08-01', '2026-08-10', 40, 'sold_third_party', 'listed_trustee_deed', '2027-01-15',
      'Example Register of Deeds', 'instrument 2', false, 7, '2026-12-18', null)
    on conflict (staging_id) do update set outcome = excluded.outcome, reason = excluded.reason, recorded_on = excluded.recorded_on,
      evidence_source = excluded.evidence_source, evidence_ref = excluded.evidence_ref`, [first])
  same(await one('select outcome, reason, evidence_ref from public.foreclosure_results where staging_id = $1', [first]),
    { outcome: 'sold_third_party', reason: 'listed_trustee_deed', evidence_ref: 'instrument 2' }, 'a later deed turns it into a sale')

  // Re-running changes nothing: same rows, same two checks, nothing left over.
  const marked = await put({ outcome: 'no_sale_recorded' })
  const rows = async () => (await c.query('select staging_id, outcome, reason from public.foreclosure_results order by staging_id')).rows
  const before = await rows()
  await c.query(migration)
  await c.query(migration)
  same(await rows(), before, 'rows survive a re-run')
  same((await c.query(`select conname from pg_constraint where conrelid = 'public.foreclosure_results'::regclass and contype = 'c' order by 1`)).rows.map((r) => r.conname),
    ['foreclosure_results_no_sale_check', 'foreclosure_results_outcome_check'], 'two checks, each once')
  same(await outcome(marked), 'no_sale_recorded', 'a marked row is kept by a re-run')

  // Grants are as the first migration left them: the service role updates, nobody else reads.
  await c.query('set role service_role')
  const mine = await put()
  await c.query(...mark(mine))
  same(await outcome(mine), 'no_sale_recorded', 'the service role writes it')
  await refused('delete from public.foreclosure_results', [], /permission denied/, 'no delete')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    await refused('select 1 from public.foreclosure_results', [], /permission denied/, `${role} cannot read`)
  }
  await c.query('reset role')

  // The rollback in the migration's header works and leaves the old list.
  await c.query(`update public.foreclosure_results set outcome = 'unknown' where outcome = 'no_sale_recorded';
    alter table public.foreclosure_results drop constraint if exists foreclosure_results_no_sale_check;
    alter table public.foreclosure_results drop constraint if exists foreclosure_results_outcome_check;
    alter table public.foreclosure_results add constraint foreclosure_results_outcome_check check (outcome in
      ('pending', 'unknown', 'moved', 'sold_lender', 'sold_third_party', 'sold_buyer_unclear', 'ownership_changed'))`)
  same([await outcome(marked), await outcome(mine)], ['unknown', 'unknown'], 'rolled back rows are unknown again')
  await assert.rejects(c.query(...mark(marked)), (e) => e.code === '23514', 'and the value is refused again'); passed++

  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
