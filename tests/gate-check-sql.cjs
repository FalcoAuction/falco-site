// The database half of the daily safety check, against a fresh loopback-only
// cluster: powershell -File tests/held-research-queue.ps1 -TestScript gate-check-sql.cjs
// The rules under test are the real definitions, read from the migrations.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const sql = (name) => fs.readFileSync(path.join(__dirname, '../supabase/migrations', name), 'utf8').replace(/\r\n/g, '\n')
// One function out of a migration that also edits things this cluster lacks.
const fn = (file, name) => {
  const text = sql(file), at = text.search(new RegExp(`create or replace function public\\.${name}\\(`, 'i'))
  assert(at >= 0, `${name} in ${file}`)
  const tag = text.slice(at).match(/\bas (\$\w*\$)/i)[1], open = text.indexOf(tag, at)
  return text.slice(at, text.indexOf(tag, open + tag.length) + tag.length)
}
const block = (file, start, end) => { const text = sql(file), at = text.indexOf(start); assert(at >= 0, `${start} in ${file}`); return text.slice(at, text.indexOf(end, at) + end.length) }
const cfg = { host: '127.0.0.1', port, user: 'postgres', database: 'postgres' }
const c = new Client(cfg), other = new Client(cfg)
const check = async () => (await c.query('select check_safety_gates() r')).rows[0].r
const rows = async (db = c) => (await db.query(`select (select count(*) from homeowner_requests_staging) + (select count(*) from homeowner_requests) + (select count(*) from lead_opportunities) n`)).rows[0].n
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
;(async () => {
  await c.connect(); await other.connect()
  const lead = `id uuid primary key default gen_random_uuid(), pipeline_lead_key text, property_address text, county text, full_name text, owner_name_records text, email text, phone text,
    property_value numeric, mortgage_balance numeric, alternate_phones jsonb, phone_metadata jsonb, raw_payload jsonb, trustee_sale_date date, distress_type text, admin_notes text`
  await c.query(`create role anon; create role authenticated; create role service_role bypassrls;
    create table homeowner_requests_staging (${lead}, bot_source text, staging_status text default 'pending', rejection_reason text, staged_at timestamptz default now(), reviewed_by text, reviewed_at timestamptz);
    create table homeowner_requests (${lead}, source text, status text, last_contacted_at timestamptz, skiptrace_fetched_at timestamptz, sale_date_last_seen_at timestamptz, submitted_at timestamptz, updated_at timestamptz);
    -- Required in production, and promote_staged_lead writes it from the staged row.
    alter table homeowner_requests alter column admin_notes set default '', alter column admin_notes set not null;`)
  await c.query(block('20261108_lead_opportunities.sql', 'CREATE TABLE public.lead_opportunities', '\n);'))
  for (const [file, name] of [['20261122_nashville_code_evidence.sql', 'nashville_code_disposition'], ['20261123000100_mackie_notice_visibility.sql', 'mackie_notice_hold'],
    ['20261123000400_herald_elapsed_sale.sql', 'herald_elapsed_sale_date'], ['20261127000100_code_severity_other_cities.sql', 'lead_code_severity'],
    ['20261127000200_focus_serious_code_cases.sql', 'lead_quality_reasons'], ['20261124000100_tenant_duplicate_notice_research.sql', 'refresh_lead_quality'],
    ['20261223000200_promote_keeps_real_last_seen.sql', 'promote_staged_lead']]) await c.query(fn(file, name))
  await c.query(block('20261123000100_mackie_notice_visibility.sql', 'create or replace view public.crm_ranked_opportunities', "'mackie_wolf_trustee';"))
  await c.query(block('20261123000400_herald_elapsed_sale.sql', 'create or replace view public.crm_visible_opportunities', "eligible where o.bot_source = 'hamilton_county_herald';"))
  for (const file of ['20261123000500_church_closure_research.sql', '20261128000100_staging_suppression.sql', '20261128000200_current_code_cases.sql', '20261128000300_pretrace_invalidation.sql',
    '20261224000200_check_safety_gates.sql', '20261224000200_check_safety_gates.sql',
    '20261224000600_promote_without_notes.sql', '20261224000600_promote_without_notes.sql']) await c.query(sql(file))
  await c.query('grant all on all tables in schema public to service_role; grant execute on all functions in schema public to service_role; revoke all on function check_safety_gates() from public, anon, authenticated; grant execute on function check_safety_gates() to service_role')

  // The site calls it as service_role, and nobody else can.
  await c.query('set role service_role')
  const clean = await check()
  assert.deepEqual(clean, { ran: 19, failures: [], left_behind: false }); passed++
  await c.query('reset role; set role authenticated')
  await assert.rejects(check(), /permission denied/); passed++
  await c.query('reset role')
  ok(await rows() === '0', 'nothing is left')
  const route = fs.readFileSync(path.join(__dirname, '../src/lib/gate-check-server.ts'), 'utf8')
  ok(route.includes(`DATABASE_CHECKS = ${clean.ran}`), 'the site expects as many checks as the function makes')

  // Break each rule in turn; the check must name it, and still leave nothing.
  const breakRule = async (signature, from, to, expected) => {
    const view = !signature.includes('(')
    const text = (await c.query(view ? `select 'create or replace view ${signature} as ' || pg_get_viewdef('${signature}'::regclass) t` : `select pg_get_functiondef('${signature}'::regprocedure) t`)).rows[0].t
    assert(text.includes(from), `${signature} contains ${from}`)
    await c.query(text.replaceAll(from, to))
    const r = await check()
    await c.query(text)
    assert(r.failures?.some((f) => expected.test(f)), `${signature} broken at ${from}: ${JSON.stringify(r)}`); passed++
    assert.equal(r.left_behind, false)
  }
  const reasons = 'lead_quality_reasons(homeowner_requests_staging)', promote = 'promote_staged_lead(uuid,text)'
  await breakRule(reasons, 's.trustee_sale_date < current_date THEN', 'false THEN', /did not hold a sale date that has passed/)
  await breakRule(reasons, "'bankruptcy_filing_only'", 'NULL', /did not hold a new bankruptcy filing/)
  await breakRule(reasons, "THEN 'pilot_removed'", 'THEN NULL', /did not hold a lead removed by review/)
  await breakRule(reasons, "THEN 'no_property'", 'THEN NULL', /did not hold a lead with no address/)
  await breakRule(reasons, "THEN 'herald_advertised_date_elapsed'", 'THEN NULL', /did not hold a newspaper notice/)
  await breakRule(reasons, "THEN 'church_closure_research'", 'THEN NULL', /did not hold a church/)
  await breakRule(reasons, 'array_remove(ARRAY[', "array_remove(ARRAY['everything',", /ranking refused the clean lead/)
  await breakRule('mackie_notice_hold(homeowner_requests_staging)', "= 'stale_notice' then return 'stale_notice'", "= 'stale_notice' then return null", /CRM list did not hold a trustee notice/)
  await breakRule('herald_elapsed_sale_date(homeowner_requests_staging)', 'then return advertised', 'then return null', /CRM list did not hold a newspaper notice/)
  await breakRule('crm_visible_opportunities', "'church_closure'::text", "'nothing'::text", /CRM list did not hold a church/)
  await breakRule('crm_visible_opportunities', "'church_closure'::text])", "'church_closure'::text, 'tn_public_notice'::text])", /CRM list is missing the clean lead/)
  await breakRule(promote, "AND public.mackie_notice_hold(v_staged) IS NOT NULL", 'AND false', /promotion did not hold/)
  await breakRule(promote, 'v_staged.alternate_phones, v_staged.phone_metadata,', "v_staged.alternate_phones, '{}'::jsonb,", /lost the do-not-call flag/)
  await breakRule(promote, "v_staged.staging_status = 'verified'", 'false', /took the same lead twice/)
  await breakRule(promote, "'ok', true", "'ok', false", /promotion refused the clean lead/)
  await breakRule('refresh_lead_quality()', 'WHERE cardinality(g.reasons) = 0 AND', 'WHERE', /no longer reads as dropping held leads/)
  await breakRule('refresh_lead_quality()', "WHERE s.staging_status <> 'rejected'", '', /no longer reads as skipping rejected/)
  assert.deepEqual((await check()).failures, [])

  // A lead with no notes is promoted, and the check notices if that stops.
  const promoteText = (await c.query(`select pg_get_functiondef('${promote}'::regprocedure) t`)).rows[0].t
  const noNotes = async () => (await c.query("insert into homeowner_requests_staging (pipeline_lead_key, property_address, bot_source, admin_notes) values (gen_random_uuid()::text, '1 No Notes St', 'x', null) returning id")).rows[0].id
  const promoted = (await c.query('select promote_staged_lead($1, $2) r', [await noNotes(), 'test'])).rows[0].r
  ok(promoted.ok === true, 'a lead with no notes is promoted')
  ok((await c.query('select admin_notes n from homeowner_requests')).rows[0].n === '', 'with empty notes')
  await c.query(promoteText.replace("COALESCE(v_staged.admin_notes, '')", 'v_staged.admin_notes'))
  const old = await check()
  ok(/admin_notes/.test(old.error) && old.left_behind === false, 'the check reports the old promotion bug')
  await assert.rejects(c.query('select promote_staged_lead($1, $2)', [await noNotes(), 'test']), /admin_notes/); passed++
  await c.query(promoteText)
  await c.query('delete from homeowner_requests; delete from homeowner_requests_staging')

  // The opt-out check looks records up by house number; the index must serve it.
  await c.query("insert into homeowner_requests_staging (property_address) select (i % 9000 + 1) || ' Test St' from generate_series(1, 60000) i; analyze homeowner_requests_staging")
  const plan = (await c.query(`explain select id from homeowner_requests_staging where property_address ilike '104 %' or property_address ilike '4021 %'`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  ok(/address_prefix/.test(plan) && !/Seq Scan/.test(plan), plan)
  await c.query('truncate homeowner_requests_staging')

  // A crash half way: the answer is an error, never a pass, and nothing stays.
  const text = (await c.query(`select pg_get_functiondef('${promote}'::regprocedure) t`)).rows[0].t
  await c.query(text.replace('BEGIN\n', "BEGIN\n  raise exception 'boom';\n"))
  const crashed = await check()
  ok(/boom/.test(crashed.error) && !('failures' in crashed) && crashed.left_behind === false, 'a crash is an error')
  ok(await rows() === '0', 'nothing is left after a crash')

  // While it runs, another session sees none of it; cancelled or cut off, nothing stays.
  await c.query(text.replace('BEGIN\n', 'BEGIN\n  perform pg_sleep(2);\n'))
  for (const end of ['none', 'pg_cancel_backend', 'pg_terminate_backend']) {
    const db = new Client(cfg); await db.connect(); db.on('error', () => {})
    const pid = (await db.query('select pg_backend_pid() p')).rows[0].p
    const running = db.query('set statement_timeout = 9500; select check_safety_gates()').then(() => 'done', () => 'stopped')
    await new Promise((r) => setTimeout(r, 1000))
    ok((await other.query('select state from pg_stat_activity where pid = $1', [pid])).rows[0].state === 'active', 'still running')
    ok(await rows(other) === '0', 'invisible while running')
    if (end !== 'none') { await other.query(`select ${end}($1)`, [pid]); ok(await running === 'stopped', end) } else ok(await running === 'done', 'finishes')
    ok(await rows(other) === '0', `nothing is left after ${end}`)
    await db.end().catch(() => {})
  }
  await c.end(); await other.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
