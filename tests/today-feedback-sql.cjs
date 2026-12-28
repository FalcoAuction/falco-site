// The Today's five verdict migration, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript today-feedback-sql.cjs
// Invented leads, keys and ids only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261228000100_today_feedback.sql'), 'utf8').replace(/\r\n/g, '\n')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const count = async () => (await one('select count(*)::int n from public.crm_today_feedback')).n
const LEAD = '33333333-3333-4333-8333-333333333333', OTHER = '44444444-4444-4444-8444-444444444444'
;(async () => {
  await c.connect()
  await c.query('create role anon; create role authenticated; create role service_role bypassrls')
  // Nothing else has to exist first: the table stands alone.
  await c.query(migration)

  const row = (over = {}) => {
    const r = { recorded_by: 'patrick', day: '2026-12-28', lead_id: LEAD, pipeline_lead_key: 'invented-lead-1', verdict: 'worked', reason: null, note: '', card_position: 1, lead_rank: 7,
      ranked_day: '2026-12-27', days_to_sale: 34, sale_window: 'in_window', proof: 'owner_and_address', value_flag: 'sound', next_action: 'call_owner', ...over }
    const keys = Object.keys(r).filter((k) => r[k] !== undefined)
    return [`insert into public.crm_today_feedback (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning id`, keys.map((k) => r[k])]
  }
  const put = async (over) => (await one(...row(over))).id

  // Every value on each list is taken.
  for (const verdict of ['worked', 'no_time']) ok(await put({ verdict }), verdict)
  for (const reason of ['already_handled', 'bad_value', 'owner_unreachable', 'not_an_opportunity', 'wrong_record', 'other']) ok(await put({ verdict: 'wrong', reason }), reason)
  for (const sale_window of ['in_window', 'later', 'none', 'too_close']) ok(await put({ sale_window }), sale_window)
  for (const proof of ['owner_and_address', 'owner_only', 'address_only', 'neither']) ok(await put({ proof }), proof)
  for (const value_flag of ['sound', 'flagged', 'none']) ok(await put({ value_flag }), value_flag)
  for (const next_action of ['confirm_owner', 'confirm_address', 'pull_notice', 'check_value', 'follow_firm', 'call_owner', 'route_firm']) ok(await put({ next_action }), next_action)
  for (const card_position of [1, 5]) ok(await put({ card_position }), `position ${card_position}`)
  ok(await put({ ranked_day: null, days_to_sale: null, note: 'x'.repeat(280) }), 'no list day, no sale date, a full-length note')
  const filled = await one('select id, created_at, note from public.crm_today_feedback where id = $1', [await put({ note: undefined })])
  ok(filled.created_at instanceof Date && filled.note === '', 'the time and an empty note are filled in')

  for (const [over, label] of [
    [{ verdict: 'great' }, 'a verdict off the list'], [{ verdict: 'wrong' }, 'a wrong pick with no reason'], [{ verdict: 'wrong', reason: 'value' }, 'a reason off the list'],
    [{ verdict: 'worked', reason: 'bad_value' }, 'a reason on a good pick'], [{ verdict: 'no_time', reason: 'other' }, 'a reason on a good pick, again'],
    [{ note: 'x'.repeat(281) }, 'a long note'], [{ recorded_by: '' }, 'no name'], [{ recorded_by: 'x'.repeat(81) }, 'a long name'], [{ pipeline_lead_key: '' }, 'no lead key'],
    [{ card_position: 0 }, 'position zero'], [{ card_position: 6 }, 'a sixth card'], [{ lead_rank: -1 }, 'a negative rank'],
    [{ sale_window: 'soon' }, 'an unknown sale window'], [{ proof: 'proven' }, 'an unknown proof level'], [{ value_flag: 'ok' }, 'an unknown value flag'], [{ next_action: 'send_text' }, 'an unknown next action'],
  ]) await refused(...row(over), /violates check constraint/, label)
  for (const [over, label] of [[{ day: null }, 'no day'], [{ lead_id: null }, 'no lead'], [{ pipeline_lead_key: null }, 'no key'], [{ verdict: null }, 'no verdict'], [{ recorded_by: null }, 'nobody'],
    [{ card_position: null }, 'no position'], [{ sale_window: null }, 'no sale window'], [{ proof: null }, 'no proof level'], [{ value_flag: null }, 'no value flag'], [{ next_action: null }, 'no next action']])
    await refused(...row(over), /null value/, label)
  await refused(...row({ lead_id: 'invented-lead-1' }), /invalid input syntax for type uuid/, 'a lead id that is not an id')

  // A changed mind is a second row. Both stay, and the newest for the lead and day is the one read first.
  await c.query('truncate public.crm_today_feedback')
  const first = await put({ verdict: 'worked' })
  await c.query(`update public.crm_today_feedback set created_at = now() - interval '1 hour' where id = $1`, [first])
  const second = await put({ verdict: 'wrong', reason: 'bad_value', note: 'county figure is ten years old' })
  await put({ lead_id: OTHER, pipeline_lead_key: 'invented-lead-2', verdict: 'no_time', card_position: 2 })
  await put({ day: '2026-12-27', verdict: 'wrong', reason: 'other' })
  same(await count(), 4, 'nothing is replaced')
  same((await c.query(`select distinct on (lead_id) id, verdict, reason from public.crm_today_feedback where day = '2026-12-28' order by lead_id, created_at desc`)).rows.find((r) => r.id === second),
    { id: second, verdict: 'wrong', reason: 'bad_value' }, 'the newest row of the day wins')
  same((await c.query(`select verdict from public.crm_today_feedback where pipeline_lead_key = 'invented-lead-1' order by created_at desc`)).rows.length, 3, 'read by lead key across days')

  // Re-running changes nothing.
  await c.query(migration)
  await c.query(migration)
  same(await count(), 4, 'rows survive a re-run')
  same((await c.query(`select indexname from pg_indexes where tablename = 'crm_today_feedback' order by 1`)).rows.map((r) => r.indexname),
    ['crm_today_feedback_day_idx', 'crm_today_feedback_key_idx', 'crm_today_feedback_pkey'], 'two indexes and the key, once each')
  same((await one(`select count(*)::int n from pg_trigger where tgrelid = 'public.crm_today_feedback'::regclass and not tgisinternal`)).n, 0, 'no trigger')
  same((await one(`select count(*)::int n from pg_constraint where conrelid = 'public.crm_today_feedback'::regclass and contype = 'f'`)).n, 0, 'no foreign key: the log outlives a removed record')
  same((await one(`select count(*)::int n from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm')`)).n, 1, 'one table and nothing else')
  same((await one(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace`)).n, 0, 'no function')

  // Service role only, and append-only even for it.
  same((await one(`select relrowsecurity r from pg_class where oid = 'public.crm_today_feedback'::regclass`)).r, true, 'row level security on')
  same((await one(`select count(*)::int n from pg_policies where tablename = 'crm_today_feedback'`)).n, 0, 'no policies')
  same((await c.query(`select grantee, privilege_type p from information_schema.role_table_grants where table_name = 'crm_today_feedback' and grantee <> 'postgres' order by 1, 2`)).rows,
    [{ grantee: 'service_role', p: 'INSERT' }, { grantee: 'service_role', p: 'SELECT' }], 'select and insert for the service role, nothing else')
  await c.query('set role service_role')
  ok(await put({ verdict: 'no_time' }), 'the service role can add a verdict')
  same((await one(`select count(*)::int n from public.crm_today_feedback where day = '2026-12-28'`)).n, 4, 'and read them')
  await refused('update public.crm_today_feedback set verdict = $1', ['worked'], /permission denied/, 'no update')
  await refused('delete from public.crm_today_feedback', [], /permission denied/, 'no delete')
  await refused('truncate public.crm_today_feedback', [], /permission denied/, 'no truncate')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    await refused('select 1 from public.crm_today_feedback', [], /permission denied/, `${role} cannot read`)
    await refused(...row(), /permission denied/, `${role} cannot add a verdict`)
  }
  await c.query('reset role')

  // The page's read (a run of days, newest first) and the by-key read can each use their index.
  await c.query(`insert into public.crm_today_feedback (recorded_by, day, lead_id, pipeline_lead_key, verdict, card_position, lead_rank, sale_window, proof, value_flag, next_action, created_at)
    select 'patrick', date '2026-12-28' - (i / 5), gen_random_uuid(), 'invented-' || (i % 4000), 'worked', 1 + (i % 5), i, 'in_window', 'neither', 'none', 'call_owner', now() - (i || ' minutes')::interval
    from generate_series(1, 20000) i`)
  await c.query('analyze public.crm_today_feedback')
  const plan = async (q) => (await c.query(`explain ${q}`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  const byDay = await plan(`select lead_id from public.crm_today_feedback where day = '2026-12-28' order by created_at desc limit 200`)
  ok(/crm_today_feedback_day_idx/.test(byDay), byDay)
  const recent = await plan(`select lead_id from public.crm_today_feedback where day >= '2026-12-20'`)
  ok(/crm_today_feedback_day_idx/.test(recent), recent)
  const byKey = await plan(`select lead_id from public.crm_today_feedback where pipeline_lead_key in ('invented-7', 'invented-8') order by created_at desc limit 1000`)
  ok(/crm_today_feedback_key_idx/.test(byKey), byKey)

  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
