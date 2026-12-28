// The staged_at index the scanners' new-lead pass needs, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript staged-at-index-sql.cjs -Port 55570
// Proves the two questions the bots ask are answered from the index, with no
// read of the whole table and no sort, and that an id's place in the uuid
// range is close to its place in the table (the coverage card's estimate).
// Invented rows only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261230000300_staging_staged_at_index.sql'), 'utf8').replace(/\r\n/g, '\n')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const plan = async (text, args) => (await c.query(`explain (costs off) ${text}`, args)).rows.map((r) => r['QUERY PLAN']).join('\n')
const LIVE = `(staging_status is null or staging_status <> 'rejected')`
;(async () => {
  await c.connect()
  await c.query(`create table public.homeowner_requests_staging (id uuid primary key default gen_random_uuid(), staged_at timestamptz default now(),
    staging_status text default 'pending', property_address text, raw_payload jsonb)`)
  await c.query(`insert into public.homeowner_requests_staging (staged_at, staging_status, property_address, raw_payload)
    select now() - interval '3 days' - (n || ' minutes')::interval, case when n % 7 = 0 then 'rejected' else 'pending' end, n || ' Invented Way', jsonb_build_object('body', repeat('x', 400))
    from generate_series(1, 20000) n`)
  // One insert of 300 rows: one timestamp for all of them, as a bot's batch has.
  await c.query(`insert into public.homeowner_requests_staging (staged_at, property_address) select now() - interval '2 hours', n || ' Sample Court' from generate_series(1, 300) n`)
  await c.query(`insert into public.homeowner_requests_staging (staged_at, property_address) select now() - (n || ' minutes')::interval, n || ' Example Road' from generate_series(1, 100) n`)
  await c.query(migration)
  await c.query(migration)
  ok((await c.query(`select 1 from pg_indexes where indexname = 'homeowner_requests_staging_staged_at_id'`)).rowCount === 1, 'the index exists after two runs')
  await c.query('analyze public.homeowner_requests_staging')

  const since = new Date(Date.now() - 48 * 3_600_000).toISOString()
  const first = `select id, staging_status, staged_at from public.homeowner_requests_staging where ${LIVE} and staged_at >= $1 order by staged_at, id limit 500`
  const p1 = await plan(first, [since])
  ok(/Index Scan using homeowner_requests_staging_staged_at_id/.test(p1) && !/Seq Scan|Sort/.test(p1), `the 48 hour question walks the index in order:\n${p1}`)
  const page = (await c.query(first.replace('limit 500', 'limit 150'), [since])).rows
  ok(page.length === 150 && page.every((r) => r.staged_at.getTime() === page[0].staged_at.getTime()), 'the first 150 share one timestamp')

  // Carry on inside that timestamp by id, then past it.
  const mark = (await c.query(`select staged_at::text t from public.homeowner_requests_staging where id = $1`, [page[149].id])).rows[0].t
  const same = `select id from public.homeowner_requests_staging where ${LIVE} and staged_at = $1 and id > $2 order by id limit 500`
  const p2 = await plan(same, [mark, page[149].id])
  ok(/Index (Only )?Scan using homeowner_requests_staging_staged_at_id/.test(p2) && !/Seq Scan|Sort/.test(p2), `the same-timestamp question walks the index:\n${p2}`)
  const rest = (await c.query(same, [mark, page[149].id])).rows
  ok(rest.length === 150 && !rest.some((r) => page.some((q) => q.id === r.id)), 'the other 150 of that insert, none twice')
  const later = `select id from public.homeowner_requests_staging where ${LIVE} and staged_at > $1 order by staged_at, id limit 500`
  const p3 = await plan(later, [mark])
  ok(/Index (Only )?Scan using homeowner_requests_staging_staged_at_id/.test(p3) && !/Seq Scan|Sort/.test(p3), `the later-rows question walks the index:\n${p3}`)
  ok((await c.query(later, [mark])).rowCount === 100, 'then the 100 staged after it')

  // The coverage card's estimate: where an id sits in the uuid range against where it sits in the table.
  const spots = (await c.query(`select id::text, (row_number() over (order by id))::float / count(*) over () place from public.homeowner_requests_staging`)).rows
  const worst = Math.max(...spots.map((r) => Math.abs(parseInt(r.id.slice(0, 8), 16) / 2 ** 32 - r.place)))
  ok(worst < 0.02, `an id's place in the uuid range is within two points of its place in the table (worst ${worst.toFixed(4)})`)

  await c.end()
  console.log(`staged-at-index-sql: ${passed} checks passed`)
})().catch(async (e) => { console.error(e); try { await c.end() } catch {} process.exit(1) })
