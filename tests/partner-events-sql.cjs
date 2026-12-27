// The partner outcome log migration, against a fresh loopback-only cluster:
// powershell -File tests/held-research-queue.ps1 -TestScript partner-events-sql.cjs
// Invented firms and ids only.
const { Client } = require(process.argv[3])
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const port = Number(process.argv[2])
assert(Number.isInteger(port) && port >= 1024 && port <= 65535)
const sql = (name) => fs.readFileSync(path.join(__dirname, '../supabase/migrations', name), 'utf8').replace(/\r\n/g, '\n')
const routings = sql('20261215000100_lead_partner_routings.sql'), desk = sql('20261224000500_partner_desk.sql'), migration = sql('20261227000200_partner_outcome_log.sql')
const c = new Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
let passed = 0
const ok = (value, label) => { assert(value, label); passed++ }
const same = (a, b, label) => { assert.deepEqual(a, b, label); passed++ }
const refused = async (text, args, why, label) => { await assert.rejects(c.query(text, args), why, label); passed++ }
const one = async (text, args) => (await c.query(text, args)).rows[0]
const count = async (table) => (await one(`select count(*)::int n from public.${table}`)).n
const LEAD = '33333333-3333-4333-8333-333333333333'
;(async () => {
  await c.connect()
  await c.query('create role anon; create role authenticated; create role service_role bypassrls')
  await c.query(routings)

  // Before the desk migration there is no window or reason column: the copy still works.
  await c.query(migration)
  const early = (await one(`insert into public.lead_partner_routings (staging_id, firm_slug, firm_name, routed_by, outcome, outcome_by, outcome_at)
    values ($1, 'alpha', 'Alpha Auctions', 'patrick', 'declined', 'patrick', '2026-11-03T18:00:00Z') returning id`, [LEAD])).id
  await c.query(`update public.lead_partner_routings set outcome = null, outcome_by = null, outcome_at = null where id = $1`, [early])
  same(await one('select outcome, pass_reason, respond_hours, respond_by, changed_to from public.lead_partner_answer_history where routing_id = $1', [early]),
    { outcome: 'declined', pass_reason: null, respond_hours: null, respond_by: null, changed_to: null }, 'copied without the window columns')
  await c.query('truncate public.lead_partner_answer_history')
  await c.query('delete from public.lead_partner_routings')
  await c.query(desk)

  const add = async (over = {}) => {
    const r = { staging_id: LEAD, firm_slug: 'alpha', firm_name: 'Alpha Auctions', routed_by: 'patrick', outcome: null, outcome_note: '', outcome_by: null, outcome_at: null,
      respond_hours: 24, respond_by: '2026-11-04T18:00:00Z', pass_reason: null, ...over }
    const keys = Object.keys(r)
    return (await one(`insert into public.lead_partner_routings (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning id`, Object.values(r))).id
  }
  const history = async (id) => (await c.query(`select outcome, pass_reason, outcome_note, outcome_by, outcome_at, respond_hours, respond_by, changed_to, firm_slug, staging_id
    from public.lead_partner_answer_history where routing_id = $1 order by replaced_at, id`, [id])).rows

  // A first answer has nothing before it to copy.
  const id = await add()
  await c.query(`update public.lead_partner_routings set outcome = 'declined', pass_reason = 'value', outcome_note = 'too thin', outcome_by = 'desk:Pat Example', outcome_at = '2026-11-03T20:00:00Z' where id = $1`, [id])
  same(await count('lead_partner_answer_history'), 0, 'the first answer copies nothing')

  // Writes that do not touch the answer copy nothing, however many times.
  await c.query(`update public.lead_partner_routings set note = 'called again', updated_at = now() where id = $1`, [id])
  await c.query(`update public.lead_partner_routings set respond_by = '2026-11-09T18:00:00Z', respond_hours = 48 where id = $1`, [id])
  await c.query(`update public.lead_partner_routings set outcome = 'declined', outcome_by = 'desk:Pat Example', outcome_at = '2026-11-03T20:00:00Z', outcome_note = 'reworded' where id = $1`, [id])
  await c.query(`update public.lead_partner_routings set outcome = outcome where id = $1`, [id])
  same(await count('lead_partner_answer_history'), 0, 'unrelated updates copy nothing')

  // Reopening copies the answer exactly once, as it stood, with the window it was given under.
  await c.query(`update public.lead_partner_routings set outcome = null, pass_reason = null, outcome_note = '', outcome_by = null, outcome_at = null, respond_hours = 24, respond_by = '2026-11-11T18:00:00Z' where id = $1`, [id])
  const first = await history(id)
  same(first.length, 1, 'one row for one reopening')
  same({ ...first[0], outcome_at: first[0].outcome_at.toISOString(), respond_by: first[0].respond_by.toISOString() },
    { outcome: 'declined', pass_reason: 'value', outcome_note: 'reworded', outcome_by: 'desk:Pat Example', outcome_at: '2026-11-03T20:00:00.000Z', respond_hours: 48,
      respond_by: '2026-11-09T18:00:00.000Z', changed_to: null, firm_slug: 'alpha', staging_id: LEAD }, 'the earlier answer, its time, who gave it and its window')
  same((await one('select outcome, respond_hours from public.lead_partner_routings where id = $1', [id])), { outcome: null, respond_hours: 24 }, 'the update itself went through')

  // Still open: nothing more to copy. Answered again: still nothing, the earlier answer is already on file.
  await c.query(`update public.lead_partner_routings set respond_by = '2026-11-12T18:00:00Z' where id = $1`, [id])
  await c.query(`update public.lead_partner_routings set outcome = 'accepted', outcome_by = 'desk:Pat Example', outcome_at = '2026-11-10T20:00:00Z' where id = $1`, [id])
  same((await history(id)).length, 1, 'an answer on an open routing copies nothing')
  // An answer changed straight to another is copied too, and says what it became.
  await c.query(`update public.lead_partner_routings set outcome = 'no_response', outcome_by = 'patrick', outcome_at = '2026-11-20T18:00:00Z' where id = $1`, [id])
  same((await history(id)).map((h) => [h.outcome, h.changed_to]), [['declined', null], ['accepted', 'no_response']], 'two changes, two rows, in order')
  // Another routing's history is its own.
  const other = await add({ firm_slug: 'beta', firm_name: 'Beta Auctions', outcome: 'accepted', outcome_by: 'patrick', outcome_at: '2026-11-05T18:00:00Z' })
  same((await history(other)).length, 0, 'an insert with an answer copies nothing')
  // A long note is cut, not refused.
  await c.query(`update public.lead_partner_routings set outcome_note = repeat('x', 2000) where id = $1`, [other])
  await c.query(`update public.lead_partner_routings set outcome = null, outcome_by = null, outcome_at = null where id = $1`, [other])
  same((await one('select length(outcome_note) n from public.lead_partner_answer_history where routing_id = $1', [other])).n, 500, 'note cut to 500')

  // A failure inside the copy never blocks the write to the routing.
  await c.query(`update public.lead_partner_routings set outcome = 'accepted', outcome_by = 'patrick', outcome_at = '2026-11-21T18:00:00Z' where id = $1`, [other])
  await c.query('alter table public.lead_partner_answer_history rename to lead_partner_answer_history_gone')
  await c.query(`update public.lead_partner_routings set outcome = 'declined', outcome_by = 'patrick', outcome_at = '2026-11-22T18:00:00Z' where id = $1`, [other])
  same((await one('select outcome from public.lead_partner_routings where id = $1', [other])).outcome, 'declined', 'the answer is saved with the history table gone')
  await c.query('alter table public.lead_partner_answer_history_gone rename to lead_partner_answer_history')
  same((await history(other)).length, 1, 'and nothing was copied that time')

  // Events: the fixed list, a price on a sale only, a short note, and who typed it.
  const ev = (over = {}) => {
    const r = { routing_id: id, firm_slug: 'alpha', staging_id: LEAD, kind: 'spoke_to_owner', event_date: '2026-11-12', amount: null, note: '', recorded_via: 'operator', recorded_by: 'patrick', corrects: null, ...over }
    const keys = Object.keys(r)
    return [`insert into public.lead_partner_events (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning id`, Object.values(r)]
  }
  const put = async (over) => (await one(...ev(over))).id
  const kinds = ['spoke_to_owner', 'agreement_signed', 'auction_scheduled', 'auction_held', 'sold', 'fell_through']
  const made = []
  for (const kind of kinds) made.push(await put({ kind }))
  same(made.length, 6, 'every step on the list is taken')
  const sold = await put({ kind: 'sold', amount: 185000 })
  same((await one('select amount::text a from public.lead_partner_events where id = $1', [sold])).a, '185000.00', 'a sale price is kept')
  for (const [over, label] of [
    [{ kind: 'closed' }, 'a step off the list'], [{ kind: 'withdrawn' }, 'a removal that names no entry'], [{ kind: 'auction_held', amount: 185000 }, 'a price on a step that is not a sale'],
    [{ kind: 'sold', amount: 0 }, 'a zero price'], [{ kind: 'sold', amount: -5 }, 'a negative price'], [{ note: 'x'.repeat(501) }, 'a long note'],
    [{ recorded_via: 'cron' }, 'an unknown recorder'], [{ recorded_by: '' }, 'no name'], [{ firm_slug: '' }, 'no firm'],
  ]) await refused(...ev(over), /violates check constraint/, label)
  await refused(...ev({ routing_id: '99999999-9999-4999-8999-999999999999' }), /violates foreign key constraint/, 'a routing that does not exist')
  await refused(...ev({ corrects: '99999999-9999-4999-8999-999999999999' }), /violates foreign key constraint/, 'a correction of nothing')
  await refused(...ev({ event_date: null }), /null value/, 'no day')

  // A correction is a new row; the old one stays, and can be corrected only once.
  const fix = await put({ kind: 'sold', amount: 190000, corrects: sold })
  await refused(...ev({ kind: 'sold', amount: 191000, corrects: sold }), /duplicate key/, 'a second correction of the same entry')
  ok(await put({ kind: 'withdrawn', corrects: fix }), 'a removal names the entry it removes')
  same((await one('select count(*)::int n from public.lead_partner_events where id = any($1)', [[sold, fix]])).n, 2, 'both earlier rows are still there')

  // Re-running changes nothing and keeps one trigger.
  const before = [await count('lead_partner_events'), await count('lead_partner_answer_history')]
  await c.query(migration)
  same([await count('lead_partner_events'), await count('lead_partner_answer_history')], before, 'rows survive a re-run')
  same((await one(`select count(*)::int n from pg_trigger where tgrelid = 'public.lead_partner_routings'::regclass and not tgisinternal`)).n, 1, 'one trigger')

  // Service role only, and append-only even for it.
  for (const t of ['lead_partner_events', 'lead_partner_answer_history']) {
    same((await one('select relrowsecurity r from pg_class where oid = $1::regclass', [`public.${t}`])).r, true, `${t}: row level security on`)
    same((await one('select count(*)::int n from pg_policies where tablename = $1', [t])).n, 0, `${t}: no policies`)
    same((await c.query(`select grantee, privilege_type p from information_schema.role_table_grants where table_name = $1 and grantee <> 'postgres' order by 1, 2`, [t])).rows,
      [{ grantee: 'service_role', p: 'INSERT' }, { grantee: 'service_role', p: 'SELECT' }], `${t}: select and insert for the service role, nothing else`)
  }
  await c.query('set role service_role')
  ok(await put({ kind: 'auction_held' }), 'the service role can add an entry')
  await refused('update public.lead_partner_events set note = $1', ['rewritten'], /permission denied/, 'no update')
  await refused('delete from public.lead_partner_events', [], /permission denied/, 'no delete')
  await refused('update public.lead_partner_answer_history set outcome = $1', ['accepted'], /permission denied/, 'history: no update')
  await refused('delete from public.lead_partner_answer_history', [], /permission denied/, 'history: no delete')
  // The copy runs as whoever updates the routing, which is the service role.
  const n = (await history(id)).length
  await c.query(`update public.lead_partner_routings set outcome = null, outcome_by = null, outcome_at = null where id = $1`, [id])
  same((await history(id)).length, n + 1, 'the service role update is copied')
  for (const role of ['anon', 'authenticated']) {
    await c.query(`reset role; set role ${role}`)
    for (const t of ['lead_partner_events', 'lead_partner_answer_history']) await refused(`select 1 from public.${t}`, [], /permission denied/, `${role} cannot read ${t}`)
    await refused(...ev(), /permission denied/, `${role} cannot add an entry`)
  }
  await c.query('reset role')

  // The scorecard's read, one firm newest first, can use the index.
  await c.query(`insert into public.lead_partner_events (routing_id, firm_slug, staging_id, kind, event_date, recorded_via, recorded_by, created_at)
    select $1, 'firm-' || (i % 400), $2, 'spoke_to_owner', '2026-11-12', 'operator', 'patrick', now() - (i || ' minutes')::interval from generate_series(1, 20000) i`, [id, LEAD])
  await c.query('analyze public.lead_partner_events')
  const plan = (await c.query(`explain select id from public.lead_partner_events where firm_slug = 'firm-7' and created_at >= now() - interval '180 days' order by created_at`)).rows.map((r) => r['QUERY PLAN']).join(' ')
  ok(/lead_partner_events_firm_idx/.test(plan), plan)

  await c.end()
  console.log(`${passed} assertions passed`)
})().catch((e) => { console.error(e); process.exit(1) })
