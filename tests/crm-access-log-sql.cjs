// The CRM access log migration, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript crm-access-log-sql.cjs -Port 55560
// Invented paths, marks and user agents only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261230000100_crm_access_log.sql'), 'utf8').replace(/\r\n/g, '\n')
const connect = async () => { const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' }); await c.connect(); return c }
let c, passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const count = async (where = 'true') => (await one(`select count(*)::int n from public.crm_access_log where ${where}`)).n
const LOG = 'select public.log_crm_access($1, $2, $3, $4, $5, $6, $7) r'
const log = async (over = {}, on = c) => {
  const e = { path: '/crm/leads', method: 'GET', outcome: 'allowed', kind: 'page', session: 'aaaaaaaaaaaa', client: 'bbbbbbbbbbbb', ua: 'Test/1', ...over }
  return (await on.query(LOG, [e.path, e.method, e.outcome, e.kind, e.session, e.client, e.ua])).rows[0].r
}
const out = (over = {}) => ({ outcome: 'signed_out', session: null, ...over })
// Rows as they would look some time ago, written as the owner (the only way to backdate).
const past = (n, ago, over = {}) => {
  const e = { path: '/crm/leads', method: 'GET', outcome: 'signed_out', kind: 'page', session: null, client: 'cccccccccccc', ua: '', ...over }
  return c.query(`insert into public.crm_access_log (at, path, method, outcome, kind, session, client, ua) select now() - $1::interval - (g || ' seconds')::interval, $2, $3, $4, $5, $6, $7, $8 from generate_series(1, $9::int) g`,
    [ago, e.path, e.method, e.outcome, e.kind, e.session, e.client, e.ua, n])
}
const empty = () => c.query('truncate public.crm_access_log')
;(async () => {
  c = await connect()
  await c.query('create role anon; create role authenticated; create role service_role bypassrls')
  // Nothing else has to exist first.
  await c.query(migration)

  // Service role only, and even it writes only through the function.
  same((await one(`select relrowsecurity r from pg_class where oid = 'public.crm_access_log'::regclass`)).r, true, 'row level security on')
  same((await one(`select count(*)::int n from pg_policies where tablename = 'crm_access_log'`)).n, 0, 'no policies')
  same((await c.query(`select grantee, privilege_type p from information_schema.role_table_grants where table_name = 'crm_access_log' and grantee <> 'postgres' order by 1, 2`)).rows,
    [{ grantee: 'service_role', p: 'SELECT' }], 'the service role may read, nothing else')
  same((await c.query(`select routine_name f, grantee from information_schema.routine_privileges where routine_schema = 'public' and grantee <> 'postgres' order by 1, 2`)).rows,
    [{ f: 'crm_access_summary', grantee: 'service_role' }, { f: 'log_crm_access', grantee: 'service_role' }], 'both functions run for the service role only')
  await c.query('set role service_role')
  same(await log(), 'stored', 'the service role records a request')
  same(await count(), 1, 'and reads it')
  ok((await one('select public.crm_access_summary() s')).s.refused_7d === 0, 'and reads the summary')
  await refused(`insert into public.crm_access_log (path, method, outcome, kind, client) values ('/crm', 'GET', 'signed_out', 'page', 'x')`, [], /permission denied/, 'no insert of its own')
  await refused(`update public.crm_access_log set path = '/crm/other'`, [], /permission denied/, 'no edit')
  await refused('delete from public.crm_access_log', [], /permission denied/, 'no delete')
  await refused('truncate public.crm_access_log', [], /permission denied/, 'no truncate')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    await refused('select 1 from public.crm_access_log', [], /permission denied/, `${role} cannot read`)
    await refused(LOG, ['/crm', 'GET', 'signed_out', 'page', null, 'x', ''], /permission denied/, `${role} cannot write`)
    await refused('select public.crm_access_summary()', [], /permission denied/, `${role} cannot read the summary`)
  }
  await c.query('reset role')
  same(await count(), 1, 'nothing refused was kept')

  // What a row may hold.
  const row = await one('select * from public.crm_access_log')
  same(Object.keys(row).sort(), ['at', 'client', 'id', 'kind', 'method', 'outcome', 'path', 'session', 'ua'], 'nine small columns')
  for (const [over, label] of [[{ outcome: 'other' }, 'an unknown outcome'], [{ kind: 'other' }, 'an unknown kind']]) await refused(LOG, Object.values({ path: '/crm', method: 'GET', outcome: 'signed_out', kind: 'page', session: null, client: 'x', ua: '', ...over }), /violates check constraint/, label)
  await empty()
  same(await log(out({ path: `/crm/${'x'.repeat(500)}`, method: 'PROPFINDXX', ua: 'u'.repeat(500), client: 'c'.repeat(99), session: 'ignored-for-a-refusal' })), 'stored', 'oversized input is cut, not refused')
  same(await one('select char_length(path) p, char_length(method) m, char_length(ua) u, char_length(client) c, session s from public.crm_access_log'), { p: 120, m: 8, u: 60, c: 16, s: null }, 'to the short lengths, with no session on a refusal')
  await refused(`insert into public.crm_access_log (path, method, outcome, kind, client, session) values ('/crm', 'GET', 'signed_out', 'page', 'x', 'aaaa')`, [], /crm_access_log_session_when_allowed/, 'a refusal never carries a session')
  await refused(`insert into public.crm_access_log (path, method, outcome, kind, client) values ('/crm', 'GET', 'allowed', 'page', 'x')`, [], /crm_access_log_session_when_allowed/, 'an allowed row always does')
  await refused(`insert into public.crm_access_log (path, method, outcome, kind, client, ua) values ('/crm', 'GET', 'signed_out', 'page', 'x', repeat('u', 61))`, [], /violates check constraint/, 'no long user agent')
  await refused(`insert into public.crm_access_log (path, method, outcome, kind, client) values (repeat('p', 121), 'GET', 'signed_out', 'page', 'x')`, [], /violates check constraint/, 'no long path')

  // Signed in: one row per session, path and method a minute. Prefetches: one a minute for the session.
  await empty()
  same([await log(), await log({ kind: 'data' }), await log()], ['stored', 'repeat', 'repeat'], 'the same page inside a minute is one row')
  same([await log({ method: 'POST' }), await log({ path: '/crm/today' }), await log({ session: 'dddddddddddd' })], ['stored', 'stored', 'stored'], 'a write, another path and another session are their own rows')
  const pre = []
  for (let i = 0; i < 12; i++) pre.push(await log({ kind: 'prefetch', path: `/crm/leads/${i}` }))
  same(pre.filter((r) => r === 'stored').length, 1, 'twelve link prefetches, one row')
  same(await log({ path: '/crm/leads/3' }), 'stored', 'a prefetch does not hide the page then opened')
  await c.query(`update public.crm_access_log set at = at - interval '61 seconds'`)
  same([await log(), await log({ kind: 'prefetch', path: '/crm/leads/1' })], ['stored', 'stored'], 'a minute later both are recorded again')

  // Refused: every one, identical or not, up to 30 a minute. Two connections at once cannot slip past it.
  await empty()
  const other = await connect()
  const burst = await Promise.all(Array.from({ length: 80 }, (_, i) => log(out({ client: `burst${i % 7}`, outcome: i % 2 ? 'bad_cookie' : 'signed_out' }), i % 2 ? c : other)))
  same([burst.filter((r) => r === 'stored').length, burst.filter((r) => r === 'minute_cap').length, await count()], [30, 50, 30], 'eighty at once: thirty kept')
  await other.end()
  same(await log(), 'stored', 'a signed-in request is still recorded during the flood')

  // One client: 100 refusals in 24 hours. Everyone else is still recorded.
  await empty()
  await past(99, '10 minutes', { client: 'noisy' })
  same([await log(out({ client: 'noisy' })), await log(out({ client: 'noisy' })), await log(out({ client: 'quiet' }))], ['stored', 'client_cap', 'stored'], 'the hundredth is kept, the next is not, another client is')
  // All refusals: 300 in 24 hours, whoever sends them.
  await empty()
  for (let i = 0; i < 5; i++) await past(60, `${i + 1} hours`, { client: `spread${i}` })
  await c.query(`delete from public.crm_access_log where id = (select max(id) from public.crm_access_log)`)
  same([await log(out({ client: 'late1' })), await log(out({ client: 'late2' })), await count(`outcome <> 'allowed'`)], ['stored', 'day_cap', 300], 'the 300th is kept and the 301st is not')
  same(await log(), 'stored', 'the refusal limit does not stop signed-in rows')
  ok((await one('select public.crm_access_summary() s')).s.refused_24h === 300, 'the summary shows the limit was reached')
  await c.query(`update public.crm_access_log set at = at - interval '24 hours' where outcome <> 'allowed'`)
  same(await log(out({ client: 'nextday' })), 'stored', 'a day later refusals are recorded again')

  // Signed in: 500 rows in 24 hours, but a new session's first request is always kept.
  await empty()
  await past(500, '10 minutes', { outcome: 'allowed', session: 'aaaaaaaaaaaa', client: 'bbbbbbbbbbbb' })
  same([await log({ path: '/crm/one' }), await log({ session: 'eeeeeeeeeeee', path: '/crm/one' }), await log({ session: 'eeeeeeeeeeee', path: '/crm/two' })], ['day_cap', 'stored', 'day_cap'], 'over the limit only a sign-in is kept')
  same(await log(out()), 'stored', 'and refusals are still recorded')
  same(await count(), 502, 'so a day cannot pass 800 rows plus its sign-ins')

  // Cleanup: refused rows older than 90 days and signed-in rows older than 30 go, 200 of each for each row written, and nothing newer is touched.
  await empty()
  await past(450, '91 days')
  await past(5, '89 days', { client: 'kept' })
  await past(250, '31 days', { outcome: 'allowed', session: 'old', client: 'kept-in' })
  await past(4, '29 days', { outcome: 'allowed', session: 'recent', client: 'kept-in' })
  const old = `(at < now() - interval '90 days' or (outcome = 'allowed' and at < now() - interval '30 days'))`
  same([await log(out({ client: 'w1' })), await count(`at < now() - interval '90 days'`), await count(`session = 'old'`)], ['stored', 250, 50], 'one write removes 200 of each')
  await log(out({ client: 'w2' })); await log(out({ client: 'w3' }))
  same([await count(old), await count(`client = 'kept'`), await count(`session = 'recent'`), await count()], [0, 5, 4, 12], 'three writes clear both and keep 89-day refusals and 29-day signed-in rows')
  same(await log(), 'stored', 'a write with nothing to clear is fine')
  const sweep = (await c.query(`explain select id from public.crm_access_log where outcome = 'allowed' and at < now() - interval '30 days' order by at limit 200`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  ok(/crm_access_log_allowed_at_idx/.test(sweep), sweep)

  // The summary the card reads.
  await empty()
  same((await one('select public.crm_access_summary() s')).s, { since: null, refused_24h: 0, refused_7d: 0, clients_24h: 0, clients_7d: 0, last_refused_at: null, top_paths: [], sign_ins: [], signed_in_clients_7d: 0, refused_day_cap: 300 }, 'an empty log')
  await past(4, '2 hours', { path: '/crm/leads', client: 'c1', ua: 'A' })
  await past(2, '3 hours', { path: '/crm/today', client: 'c1', ua: 'B', outcome: 'bad_cookie' })
  await past(6, '3 days', { path: '/api/crm/calls', client: 'c2', ua: 'A' })
  await past(9, '8 days', { path: '/crm/old', client: 'c3', ua: 'A' })
  for (const [session, ago, client] of [['s1', '50 days', 'home'], ['s2', '5 days', 'home'], ['s3', '30 hours', 'home'], ['s4', '1 hours', 'phone'], ['s5', '20 days', 'home'], ['s6', '10 days', 'home'], ['s7', '9 days', 'home']])
    await past(3, ago, { outcome: 'allowed', session, client })
  const s = (await one('select public.crm_access_summary() s')).s
  same([s.refused_24h, s.refused_7d, s.clients_24h, s.clients_7d], [6, 12, 2, 3], 'refusals and distinct clients in 24 hours and 7 days')
  same(s.top_paths, [{ path: '/api/crm/calls', n: 6 }, { path: '/crm/leads', n: 4 }, { path: '/crm/today', n: 2 }], 'the most refused paths, 7 days')
  same([s.sign_ins.length, s.signed_in_clients_7d], [5, 2], 'the five latest sign-ins and who was signed in this week')
  const firsts = (await c.query(`select min(at) t from public.crm_access_log where session in ('s4','s3','s2','s7','s6') group by session order by 1 desc`)).rows.map((r) => r.t.getTime())
  same(s.sign_ins.map((t) => new Date(t).getTime()), firsts, 'a sign-in is the first request of its session, newest first, 30 days back')
  ok(new Date(s.since).getTime() < Date.now() - 49 * 86_400_000 && new Date(s.last_refused_at).getTime() > Date.now() - 3 * 3_600_000, 'the first row and the last refusal')
  await c.query('set role service_role')
  same((await one('select public.crm_access_summary() s')).s.refused_7d, 12, 'the service role reads the same')
  await c.query('reset role')

  // Every limit and read is a time range on the one index.
  await empty()
  for (const [n, seconds, outcome] of [[27000, 288, 'signed_out'], [15000, 172.8, 'allowed']]) await c.query(`insert into public.crm_access_log (at, path, method, outcome, kind, session, client, ua)
    select now() - (g * $2::numeric || ' seconds')::interval, '/crm/leads/00000000-0000-4000-8000-' || lpad(g::text, 12, '0'), 'GET', $3, 'page',
      case when $3 = 'allowed' then 'aaaaaaaaaaaa' end, 'bbbbbbbbbbbb', left('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML)', 60) from generate_series(1, $1::int) g`, [n, seconds, outcome])
  await c.query('analyze public.crm_access_log')
  const plan = (await c.query(`explain select count(*) from public.crm_access_log where at >= now() - interval '24 hours'`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  ok(/crm_access_log_at_idx/.test(plan), plan)
  // The worst case the limits allow: 300 refused a day for 90 days and 500 signed-in a day for 30, with long paths and full user agents.
  const size = await one(`select pg_total_relation_size('public.crm_access_log')::int bytes, count(*)::int n from public.crm_access_log`)
  console.log(`42,000 rows (the most the limits allow) take ${(size.bytes / 1048576).toFixed(1)} MB with indexes`)
  ok(size.n === 42000 && size.bytes < 16 * 1048576, `the full table stays small: ${size.bytes} bytes`)
  const t0 = Date.now(); same(await log({ session: 'timedsession' }), 'stored', 'a write on the full table'); const took = Date.now() - t0
  console.log(`one write on the full table: ${took} ms`)
  ok(took < 500, `a write on the full table is quick: ${took} ms`)

  // Re-running changes nothing.
  const before = await count()
  await c.query(migration)
  await c.query(migration)
  same(await count(), before, 'rows survive a re-run')
  same((await c.query(`select indexname from pg_indexes where tablename = 'crm_access_log' order by 1`)).rows.map((r) => r.indexname), ['crm_access_log_allowed_at_idx', 'crm_access_log_at_idx', 'crm_access_log_pkey'], 'the key and two indexes')
  same((await c.query(`select grantee, privilege_type p from information_schema.role_table_grants where table_name = 'crm_access_log' and grantee <> 'postgres' order by 1, 2`)).rows, [{ grantee: 'service_role', p: 'SELECT' }], 'grants unchanged')
  same((await one(`select count(*)::int n from pg_trigger where tgrelid = 'public.crm_access_log'::regclass and not tgisinternal`)).n, 0, 'no trigger')
  same((await one(`select count(*)::int n from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm')`)).n, 1, 'one table and nothing else')
  same((await c.query(`select proname from pg_proc where pronamespace = 'public'::regnamespace order by 1`)).rows.map((r) => r.proname), ['crm_access_summary', 'log_crm_access'], 'two functions')

  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
