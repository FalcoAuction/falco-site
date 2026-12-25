// The parcel key migration, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript parcel-key-sql.cjs
// Invented counties' parcels only: no number here belongs to a real property.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261226000100_staging_parcel_key.sql'), 'utf8').replace(/\r\n/g, '\n')
  + '\n' + fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261226000700_parcel_key_letter_runs.sql'), 'utf8').replace(/\r\n/g, '\n')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const key = async (county, payload) => (await one('select public.lead_parcel_key($1, $2::jsonb) k', [county, JSON.stringify(payload)])).k
;(async () => {
  await c.connect()
  await c.query(`create role anon; create role authenticated; create role service_role bypassrls;
    create table homeowner_requests_staging (id uuid primary key default gen_random_uuid(), pipeline_lead_key text, property_address text, county text, raw_payload jsonb, admin_notes text)`)
  await c.query(migration)

  // One key per source, in the form each bot writes.
  for (const [county, payload, expected] of [
    ['davidson', { metro_parcel: { parcel: '99901000100' } }, 'davidson|99901000100'],
    ['Davidson County', { padctn: { parcel: '999 01 0 001.00' } }, 'davidson|99901000100'],
    [' DAVIDSON ', { nashville_codes: { Property_APN: '999-01-0-001.00' } }, 'davidson|99901000100'],
    ['hamilton', { hamilton_assessor: { parcel: '999X-A-001' } }, 'hamilton|999XA001'],
    ['hamilton', { hamilton_roll_valuation: { parcel: '999x a 001' } }, 'hamilton|999XA001'],
    ['rutherford', { rutherford_arcgis: { parcel_id: '999A A 00100 000' } }, 'rutherford|999AA00100000'],
    ['montgomery', { montgomery_gis: { parcel_id: 99900100000 } }, 'montgomery|99900100000'],
    ['shelby', { shelby_chain: { parcel_id: 'Z9999A B00012' } }, 'shelby|Z9999AB00012'],
    ['shelby', { trustee_detail: { parcel_id: 'Z9999A0B000120' } }, 'shelby|Z9999AB00012'],
    ['shelby', { value_estimate: { parcel_id: '999999  00012' } }, 'shelby|99999900012'],
    ['shelby', { value_estimate: { parcel_id: '999999 00000123' } }, 'shelby|999999000123'],
    ['broward', { fl_parcel: { parcel_id: '999900001234', match: 'address' } }, 'broward|999900001234'],
    ['wilson', { comptroller_parcel: { parcelid: '999 055K E 00100 000 2026', method: 'address' } }, 'wilson|999055KE00100000'],
    ['wilson', { comptroller_parcel: { parcelid: '999 055K E 00100 000 2027', method: 'wilson_tax_parcel' } }, 'wilson|999055KE00100000'],
    ['wilson', { tpad: { parcel_id: '055K E 001.00' } }, 'wilson|055KE00100'],
    ['wilson', { code_case_parcel: { status: 'matched', parcel: '999 055K E 00100 000 2026' } }, 'wilson|999055KE00100000'],
    ['wilson', { trustee_list_parcel: { status: 'matched', parcel: '999 055K E 00100 000' } }, 'wilson|999055KE00100000'],
    ['knox', { preforeclosure_evidence: { parcel: '999AB-012' } }, 'knox|999AB012'],
    ['knox', { appointment_county_evidence: { parcel_id: '999AB012' } }, 'knox|999AB012'],
    ['knox', { parcel_id: '999AB-012' }, 'knox|999AB012'],
    ['knox', { parcel: '999ab-012.00' }, 'knox|999AB01200'],
    ['knox', { extracted: { parcel: '999AB-012' } }, 'knox|999AB012'],
    ['shelby', { memphis_311: { PARCEL_ID: '999999  00012' } }, 'shelby|99999900012'],
  ]) same(await key(county, payload), expected, JSON.stringify(payload))

  // The county's own record wins over the document; an unusable source is passed over, not fatal.
  same(await key('davidson', { parcel: '999-01-0-777.00', metro_parcel: { parcel: '99901000100' } }), 'davidson|99901000100', 'priority')
  same(await key('davidson', { metro_parcel: { status: 'not_found' }, padctn: { parcel: null }, parcel: '999-01-0-777.00' }), 'davidson|99901077700', 'falls through')
  same(await key('wilson', { trustee_list_parcel: { status: 'ambiguous_address', candidate_parcels: ['a', 'b'] }, parcel: '055K-E-001.00' }), 'wilson|055KE00100', 'another source still counts')

  // Three letters together is a real parcel; wording is passed over for the next source.
  same(await key('hamilton', { parcel: '999MDA007' }), 'hamilton|999MDA007', 'three letters')
  same(await key('knox', { parcel_id: '999AB-012 LOCATED IN', extracted: { parcel: '999AB-012' } }), 'knox|999AB012', 'wording falls through')
  // No key: no county, no parcel, too short, ambiguous, a name match, or not a parcel.
  for (const [county, payload, why] of [
    [null, { parcel: '999AB-012' }, 'no county'], ['', { parcel: '999AB-012' }, 'empty county'], ['knox', {}, 'no parcel'], ['knox', null, 'no payload'],
    ['knox', { parcel: '12-3' }, 'too short'], ['knox', { parcel: '00000000' }, 'all zeros'], ['knox', { parcel: 'UNKNOWN' }, 'no digit'],
    ['knox', { parcel: 'A1'.repeat(30) }, 'too long'], ['knox', { parcel: { parcelid: '999AB-012' } }, 'an object'], ['knox', { parcel: ['999AB-012'] }, 'a list'],
    ['henry', { parcel: '001 00 ASSESSOR' }, 'notice wording after the number'], ['knox', { extracted: { parcel: '999AB-012 MORE COMMONLY KNOWN AS' } }, 'wording glued on'],
    ['knox', { parcel: 'PER-999AB-012' }, 'a personal property account'], ['knox', 'x', 'payload is not an object'],
    ['knox', { padctn_owner_match: { parcel: '99901000100' }, assessor_owner_match: { parcel: '99901000100' }, owner_match: { parcel: '99901000100' }, cre_review: { parcel: '99901000100' } }, 'owner matches and the review card'],
    ['wilson', { comptroller_parcel: { parcelid: '999 055K E 00100 000 2026', method: 'owner_name', parcel_count: 1, parcels: [{}] } }, 'found by owner name'],
    ['wilson', { comptroller_parcel: { parcelid: '999 055K E 00100 000 2026', method: 'debtor_name', parcel_count: 1, parcels: null } }, 'found by debtor name'],
    ['wilson', { comptroller_parcel: { parcelid: '999 055K E 00100 000 2026', parcel_count: 3 } }, 'several candidate parcels'],
    ['wilson', { code_case_parcel: { status: 'ambiguous_address', parcel: '999 055K E 00100 000', candidate_parcels: ['a', 'b'] } }, 'a held check'],
    ['wilson', { trustee_list_parcel: { status: 'matched', parcel: '999 055K E 00100 000', candidate_parcels: ['a', 'b'] } }, 'candidates'],
    ['wilson', { trustee_list_parcel: { parcel: '999 055K E 00100 000' } }, 'no status'],
    ['broward', { fl_parcel: { parcel_id: '999900001234', match: 'owner_name' } }, 'a Florida name match'],
    ['shelby', { parcel: '999999' }, 'only the ward and block'],
  ]) same(await key(county, payload), null, why)
  // The same number in two counties is two parcels.
  ok(await key('knox', { parcel: '999AB-012' }) !== await key('blount', { parcel: '999AB-012' }), 'county is part of the key')
  same((await one(`select provolatile v from pg_proc where proname = 'lead_parcel_key'`)).v, 'i', 'immutable')

  // The trigger: on insert, and when the payload or the county changes.
  const add = async (county, payload) => (await one('insert into homeowner_requests_staging (county, raw_payload) values ($1, $2::jsonb) returning id', [county, JSON.stringify(payload)])).id
  const stored = async (id) => (await one('select parcel_key k from homeowner_requests_staging where id = $1', [id])).k
  const id = await add('Knox County', { parcel: '999AB-012' })
  same(await stored(id), 'knox|999AB012', 'set on insert')
  await c.query(`update homeowner_requests_staging set raw_payload = raw_payload || '{"metro_parcel":{"parcel":"99901000100"}}' where id = $1`, [id])
  same(await stored(id), 'knox|99901000100', 'reset when the payload changes')
  await c.query(`update homeowner_requests_staging set county = 'davidson' where id = $1`, [id])
  same(await stored(id), 'davidson|99901000100', 'reset when the county changes')
  await c.query(`update homeowner_requests_staging set raw_payload = '{}' where id = $1`, [id])
  same(await stored(id), null, 'cleared when the parcel goes')
  await c.query(`update homeowner_requests_staging set parcel_key = 'kept', admin_notes = 'x' where id = $1`, [id])
  same(await stored(id), 'kept', 'other writes do not run it')
  same(await stored(await add(null, null)), null, 'a bare row is written')
  // A caller cannot plant a key: the trigger decides.
  const planted = (await one(`insert into homeowner_requests_staging (county, raw_payload, parcel_key) values ('knox', '{}', 'planted') returning parcel_key k`)).k
  same(planted, null, 'a supplied key is replaced')

  // A failure inside the trigger never blocks the write.
  const real = (await one(`select pg_get_functiondef('public.lead_parcel_key(text,jsonb)'::regprocedure) t`)).t
  await c.query(`create or replace function public.lead_parcel_key(county text, payload jsonb) returns text language plpgsql as $$ begin raise exception 'boom'; end $$`)
  const survived = await add('knox', { parcel: '999AB-012' })
  same(await stored(survived), null, 'the row is written with no key')
  await c.query(`update homeowner_requests_staging set raw_payload = '{"parcel":"999AB-013"}', admin_notes = 'still written' where id = $1`, [survived])
  same((await one('select admin_notes n, parcel_key k from homeowner_requests_staging where id = $1', [survived])), { n: 'still written', k: null }, 'and so is an update')
  await c.query(real)

  // The backfill walks the table in batches and stops at the end.
  await c.query('truncate homeowner_requests_staging; alter table homeowner_requests_staging disable trigger staging_parcel_key')
  await c.query(`insert into homeowner_requests_staging (county, raw_payload, parcel_key)
    select 'knox', case when i % 3 = 0 then '{}'::jsonb else jsonb_build_object('parcel', '999AB-' || lpad(i::text, 3, '0')) end, case when i = 1 then 'stale' end from generate_series(1, 25) i`)
  await c.query('alter table homeowner_requests_staging enable trigger staging_parcel_key')
  let after = null, steps = 0, examined = 0, set = 0
  for (;;) {
    const r = await one('select * from public.backfill_parcel_keys($1, 10)', [after])
    if (!r.examined) { same(r.last_id, null, 'the end gives no id'); break }
    ok(after === null || r.last_id > after, 'moves forward')
    after = r.last_id; steps++; examined += r.examined; set += r.keys_set
  }
  same([steps, examined, set], [3, 25, 17], 'three batches, every row seen, rows with a parcel set')
  same((await one(`select count(*)::int n from homeowner_requests_staging where parcel_key is distinct from public.lead_parcel_key(county, raw_payload)`)).n, 0, 'every key is right, the stale one included')
  same((await one('select keys_set n from public.backfill_parcel_keys(null, 1000)')).n, 0, 'a second pass rewrites nothing')
  same((await one('select examined n from public.backfill_parcel_keys(null, -5)')).n, 1, 'a silly batch size is one row')

  // Lookups by key can use the index.
  await c.query(`insert into homeowner_requests_staging (county, raw_payload) select 'knox', jsonb_build_object('parcel', 'T' || lpad(i::text, 8, '0')) from generate_series(1, 20000) i; analyze homeowner_requests_staging`)
  const plan = (await c.query(`explain select id from homeowner_requests_staging where parcel_key in ('knox|T00000007', 'knox|T00000008')`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  ok(/homeowner_requests_staging_parcel_key/.test(plan), plan)

  // Re-running changes nothing and keeps one trigger; only the service role may call the functions.
  await c.query(migration)
  same((await one(`select count(*)::int n from pg_trigger where tgrelid = 'homeowner_requests_staging'::regclass and not tgisinternal`)).n, 1, 'one trigger')
  same((await one(`select count(*)::int n from homeowner_requests_staging where parcel_key is not null`)).n, 20017, 'keys survive a re-run')
  await c.query('grant select, update on homeowner_requests_staging to service_role; set role service_role')
  ok((await one('select examined n from public.backfill_parcel_keys(null, 5)')).n === 5, 'service role can backfill')
  await c.query('reset role; set role authenticated')
  await assert.rejects(c.query(`select public.lead_parcel_key('knox', '{}')`), /permission denied/); passed++
  await assert.rejects(c.query('select * from public.backfill_parcel_keys(null, 5)'), /permission denied/); passed++
  await c.query('reset role')
  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
