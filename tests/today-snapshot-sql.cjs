// The Today's five kept-list migration, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript today-snapshot-sql.cjs -Port 55541
// Invented leads, keys and ids only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261229000100_today_snapshot.sql'), 'utf8').replace(/\r\n/g, '\n')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const count = async () => (await one('select count(*)::int n from public.crm_today_snapshot')).n
const lead = (n) => ({ facts: { id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, rank: n, houseKey: `${n} invented way||davidson`, fitLabel: 'Foreclosure', saleDate: '2027-01-29' },
  detail: { rejected: false, hold: null, research: false, elapsed: false, owner: 'county', addressConfirmed: true, value: { sources: 2 } }, leadKey: `invented-${n}`, houseKeys: [`invented-${n}`],
  address: `${n} Invented Way`, money: { value: 'v', equity: 'e' }, kin: [] })
;(async () => {
  await c.connect()
  await c.query('create role anon; create role authenticated; create role service_role bypassrls')
  // Nothing else has to exist first: the table stands alone.
  await c.query(migration)

  const row = (over = {}) => {
    const r = { day: '2026-12-29', ranked_day: '2026-12-29', computed_at: '2026-12-29T13:02:00Z', shape: 1, ranked_count: 412, pool: JSON.stringify([lead(1), lead(2)]), passed: JSON.stringify({ hold: 12 }), notes: JSON.stringify([]), ...over }
    const keys = Object.keys(r).filter((k) => r[k] !== undefined)
    return [keys, keys.map((k) => r[k])]
  }
  const insert = (over) => { const [keys, values] = row(over); return [`insert into public.crm_today_snapshot (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')})`, values] }
  // The page's write: the whole row for the day, replaced in one statement.
  const upsert = (over) => { const [keys, values] = row(over); return [`insert into public.crm_today_snapshot (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')})
    on conflict (day) do update set ${keys.filter((k) => k !== 'day').map((k) => `${k} = excluded.${k}`).join(', ')}`, values] }

  await c.query(...insert())
  same(await count(), 1, 'a list is kept')
  await refused(...insert(), /duplicate key/, 'a day never holds two lists')
  await c.query(...upsert({ ranked_day: '2026-12-30', ranked_count: 500, pool: JSON.stringify([lead(3)]) }))
  same(await one(`select ranked_day::text d, ranked_count n, jsonb_array_length(pool) p from public.crm_today_snapshot where day = '2026-12-29'`), { d: '2026-12-30', n: 500, p: 1 }, 'a newer ranking replaces the whole row')
  same(await count(), 1, 'and the day still holds one')
  const filled = await one(...(() => { const [q, v] = insert({ day: '2026-12-28', computed_at: undefined, passed: undefined, notes: undefined }); return [`${q} returning computed_at, passed, notes`, v] })())
  ok(filled.computed_at instanceof Date, 'the time is filled in'); same([filled.passed, filled.notes], [{}, []], 'and empty counts and notes')
  ok((await c.query(...insert({ day: '2026-12-27', pool: JSON.stringify(Array.from({ length: 40 }, (_, i) => lead(i))) }))).rowCount === 1, 'forty candidates fit')
  ok((await c.query(...insert({ day: '2026-12-26', pool: '[]', ranked_count: 0 }))).rowCount === 1, 'a day on which nobody cleared is kept too')

  for (const [over, label] of [
    [{ pool: JSON.stringify(Array.from({ length: 41 }, (_, i) => lead(i))) }, 'forty-one candidates'], [{ pool: '{}' }, 'a pool that is not a list'], [{ pool: '"x"' }, 'a pool that is text'],
    [{ pool: JSON.stringify([{ ...lead(1), note: 'x'.repeat(200001) }]) }, 'a pool too large to be a small row'],
    [{ passed: '[]' }, 'counts that are a list'], [{ notes: '{}' }, 'notes that are not a list'], [{ notes: JSON.stringify(Array(11).fill('x')) }, 'eleven notes'],
    [{ shape: 0 }, 'shape zero'], [{ ranked_count: -1 }, 'a negative count'],
  ]) await refused(...insert({ day: '2026-12-20', ...over }), /violates check constraint/, label)
  for (const [over, label] of [[{ ranked_day: null }, 'no ranking day'], [{ shape: null }, 'no shape'], [{ ranked_count: null }, 'no count'], [{ pool: null }, 'no pool'], [{ day: null }, 'no day']])
    await refused(...insert({ day: '2026-12-20', ...over }), /null value/, label)
  await refused(...insert({ day: 'not-a-day' }), /invalid input syntax for type date/, 'a day that is not a date')
  same(await count(), 4, 'nothing refused was kept')

  // Two loads at the same moment: each writes a whole row, and whichever commits last stands, whole.
  const other = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
  await other.connect()
  const A = JSON.stringify([lead(11), lead(12), lead(13)]), B = JSON.stringify([lead(21), lead(22)])
  await c.query('begin'); await other.query('begin')
  await c.query(...upsert({ day: '2026-12-31', pool: A, ranked_count: 3 }))
  const second = other.query(...upsert({ day: '2026-12-31', pool: B, ranked_count: 2 }))   // waits for the first
  await new Promise((r) => setTimeout(r, 200))
  await c.query('commit'); await second; await other.query('commit')
  const stands = await one(`select ranked_count n, pool from public.crm_today_snapshot where day = '2026-12-31'`)
  same([stands.n, stands.pool.map((l) => l.leadKey)], [2, ['invented-21', 'invented-22']], 'the last write stands, all of it')
  same((await one(`select count(*)::int n from public.crm_today_snapshot where day = '2026-12-31'`)).n, 1, 'one row for the day')
  await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? c : other).query(...upsert({ day: '2027-01-02', pool: i % 2 ? A : B, ranked_count: i % 2 ? 3 : 2 }))))
  const raced = await one(`select ranked_count n, jsonb_array_length(pool) p from public.crm_today_snapshot where day = '2027-01-02'`)
  ok(raced.n === raced.p, 'a row is never half of one write and half of another')
  await other.end()

  // The trim the page runs after its write: rows more than 14 days older than the day written.
  await c.query(`insert into public.crm_today_snapshot (day, ranked_day, shape, ranked_count, pool) select d::date, d::date, 1, 0, '[]' from generate_series(date '2026-11-01', date '2026-12-20', interval '1 day') d`)
  await c.query(`delete from public.crm_today_snapshot where day < date '2027-01-02' - 14`)
  same((await one('select min(day)::text d, count(*)::int n from public.crm_today_snapshot')).d, '2026-12-19', 'fourteen days back stays')
  ok((await one('select count(*)::int n from public.crm_today_snapshot')).n <= 15, 'about two weeks of rows')

  // Re-running changes nothing.
  const before = await count()
  await c.query(migration)
  await c.query(migration)
  same(await count(), before, 'rows survive a re-run')
  same((await c.query(`select indexname from pg_indexes where tablename = 'crm_today_snapshot' order by 1`)).rows.map((r) => r.indexname), ['crm_today_snapshot_pkey'], 'the key and no other index')
  same((await one(`select count(*)::int n from pg_trigger where tgrelid = 'public.crm_today_snapshot'::regclass and not tgisinternal`)).n, 0, 'no trigger')
  same((await one(`select count(*)::int n from pg_constraint where conrelid = 'public.crm_today_snapshot'::regclass and contype = 'f'`)).n, 0, 'no foreign key')
  same((await one(`select count(*)::int n from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm')`)).n, 1, 'one table and nothing else')
  same((await one(`select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace`)).n, 0, 'no function')

  // Service role only.
  same((await one(`select relrowsecurity r from pg_class where oid = 'public.crm_today_snapshot'::regclass`)).r, true, 'row level security on')
  same((await one(`select count(*)::int n from pg_policies where tablename = 'crm_today_snapshot'`)).n, 0, 'no policies')
  same((await c.query(`select grantee, privilege_type p from information_schema.role_table_grants where table_name = 'crm_today_snapshot' and grantee <> 'postgres' order by 1, 2`)).rows,
    [{ grantee: 'service_role', p: 'DELETE' }, { grantee: 'service_role', p: 'INSERT' }, { grantee: 'service_role', p: 'SELECT' }, { grantee: 'service_role', p: 'UPDATE' }], 'read, write and trim for the service role, nothing else')
  await c.query('set role service_role')
  ok((await c.query(...upsert({ day: '2027-01-03' }))).rowCount === 1, 'the service role can keep a list')
  ok((await c.query(...upsert({ day: '2027-01-03', ranked_count: 9 }))).rowCount === 1, 'and replace it')
  same((await one(`select ranked_count n from public.crm_today_snapshot where day = '2027-01-03'`)).n, 9, 'and read it')
  ok((await c.query(`delete from public.crm_today_snapshot where day < date '2027-01-03' - 14`)).rowCount >= 1, 'and trim old rows')
  await refused('truncate public.crm_today_snapshot', [], /permission denied/, 'no truncate')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    await refused('select 1 from public.crm_today_snapshot', [], /permission denied/, `${role} cannot read`)
    await refused(...insert({ day: '2027-02-01' }), /permission denied/, `${role} cannot write`)
    await refused('delete from public.crm_today_snapshot', [], /permission denied/, `${role} cannot delete`)
  }
  await c.query('reset role')

  // The page's read is one row by its key.
  const plan = (await c.query(`explain select day, pool from public.crm_today_snapshot where day = '2027-01-03' limit 1`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  ok(/crm_today_snapshot_pkey/.test(plan), plan)

  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
