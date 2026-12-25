const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const load = (file, stubs, env = {}) => {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const m = { exports: {} }
  vm.runInNewContext(code, { module: m, exports: m.exports, require: (id) => { if (id in stubs) return stubs[id]; throw Error(id) }, process: { env }, Date, Object, Math }, { filename: file })
  return m.exports
}
const NOW = new Date('2026-12-23T15:00:00Z')
const run = (hours, status = 'ok', notes = null) => ({ status, started_at: new Date(NOW - hours * 3600e3).toISOString(), notes })
const lib = (db) => load('src/lib/pipeline-watch.ts', { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: db } })
const list = (x) => JSON.parse(JSON.stringify(x))

test('a healthy pipeline is quiet at the longest gaps seen in real runs', () => {
  assert.deepEqual(list(lib(null).pipelineProblems(run(24.6), run(32.2), run(24), NOW)), [])
  assert.deepEqual(list(lib(null).pipelineProblems(run(5), run(3), null, NOW)), [])
})
test('a stopped pipeline, a stopped or undelivered brief and an undelivered alert are each reported', () => {
  const { pipelineProblems } = lib(null)
  assert.match(pipelineProblems(run(48), run(3), null, NOW)[0], /last ran 48 hours ago/)
  assert.equal(pipelineProblems(null, null, null, NOW).length, 2)
  assert.match(pipelineProblems(run(5), run(3, 'failed'), null, NOW)[0], /not delivered/)
  assert.match(pipelineProblems(run(5), run(3), run(4, 'failed', { alerts: { silent: ['a', 'b'] } }), NOW)[0], /\(2 alerts\)/)
})
test('an unreadable history is a problem, not a clean bill', async () => {
  const q = new Proxy({}, { get: (_, k) => k === 'then' ? (ok) => ok({ data: null, error: { message: 'down' } }) : () => q })
  assert.equal((await lib({ from: () => q }).readPipelineProblems(NOW)).length, 1)
})
test('the banner says when the safety check found something, is old, or never ran', async () => {
  const { gateProblems } = lib(null)
  assert.deepEqual(list(gateProblems(run(24.1, 'ok', { gates: [] }), NOW)), [])
  assert.deepEqual(list(gateProblems(run(2, 'ok', { gates: ['x'] }), NOW)), ['x'])
  assert.match(gateProblems(run(48, 'ok', { gates: [] }), NOW)[0], /last ran 48 hours ago/)
  assert.match(gateProblems(run(2, 'ok', { problems: [] }), NOW)[0], /has not run yet/)
  assert.match(gateProblems(null, NOW)[0], /has not run yet/)
  const fine = { bot_health_monitor: run(2), morning_brief: run(2), pipeline_alert: run(2), pipeline_watch: run(2, 'ok', { gates: ['saved'] }) }
  const db = { from: () => { let source; const q = { select: () => q, eq: (_, v) => { source = v; return q }, neq: () => q, order: () => q, limit: async () => ({ data: [fine[source]], error: null }) }; return q } }
  assert.deepEqual(list(await lib(db).readPipelineProblems(NOW)), ['saved'])
  assert.deepEqual(list(await lib(db).readPipelineProblems(NOW, ['now'])), ['now'])
  assert.deepEqual(list(await lib(db).readPipelineProblems(NOW, [])), [])
  assert.deepEqual(list(await lib(null).readPipelineProblems(NOW, ['now'])).length, 2)
})
test('the database backup is quiet before its first run and when the last one is good and recent', () => {
  const { backupProblems, backupLine } = lib(null)
  const good = { tables: 41, rows: 90210, bytes: 190 * 1048576, drill: 'passed', skipped: [] }
  assert.deepEqual(list(backupProblems([], NOW)), [])
  assert.equal(backupLine([]), 'No backup has run yet.')
  assert.deepEqual(list(backupProblems([run(24 * 9 + 23, 'ok', good)], NOW)), [])
  assert.equal(backupLine([run(31, 'ok', good)]), 'Last backup Dec 22: 41 tables, 190 MB, restore check passed.')
  // 02:00 UTC on the 23rd is still the evening of the 22nd in Nashville.
  assert.match(backupLine([run(13, 'ok', { ...good, tables: 1, bytes: 2048 })]), /^Last backup Dec 22: 1 table, 2 KB,/)
})
test('an old, failed, skipped or incomplete database backup is reported in plain words', () => {
  const { backupProblems, backupLine } = lib(null)
  const good = { tables: 41, bytes: 5e6, drill: 'passed', skipped: [] }
  assert.deepEqual(list(backupProblems([run(24 * 10 + 1, 'ok', good)], NOW)), ['The last database backup is 10 days old. It should run every Sunday.'])
  assert.deepEqual(list(backupProblems([run(2, 'failed', { drill: 'failed' }), run(24 * 7 + 2, 'ok', good)], NOW)),
    ['The last database backup is 7 days old. The last run failed its restore check, so nothing was stored.'])
  assert.deepEqual(list(backupProblems([run(2, 'failed', { drill: 'not_run' }), run(26, 'ok', good)], NOW)),
    ['The last database backup is 1 day old. The last run did not finish, so nothing was stored.'])
  assert.deepEqual(list(backupProblems([run(2, 'skipped', { reason: 'manifest_function_missing' })], NOW)),
    ['No database backup has been stored yet. The last run did nothing because it is not set up yet.'])
  assert.deepEqual(list(backupProblems([run(2, 'partial', { ...good, skipped: ['a', 'b'] }), run(170, 'ok', good)], NOW)),
    ['The last database backup is incomplete. The last run left out 2 tables.'])
  assert.match(backupLine([run(2, 'failed', { drill: 'failed' }), run(170, 'ok', good)]), /^Last backup Dec 16: 41 tables, 5 MB, restore check passed\. The last run failed its restore check/)
  assert.match(backupLine([run(2, 'failed', null)]), /^No backup has been stored yet\. The last run did not finish/)
  for (const text of [backupLine([run(2, 'partial', { ...good, skipped: ['a'] })]), ...backupProblems([run(2, 'partial', { ...good, skipped: ['a'] })], NOW)]) assert.doesNotMatch(text, /\u2014/)
})
test('the banner carries the backup line, and a first backup row is read with the rest', async () => {
  const rows = { bot_health_monitor: [run(2)], morning_brief: [run(2)], pipeline_alert: [run(2)], pipeline_watch: [run(2, 'ok', { gates: [] })], db_backup: [run(2, 'failed', { drill: 'failed' })] }
  const asked = {}
  const db = { from: () => { let source; const q = { select: () => q, eq: (_, v) => { source = v; return q }, neq: () => q, order: () => q, limit: async (n) => { asked[source] = n; return { data: rows[source], error: null } } }; return q } }
  assert.deepEqual(list(await lib(db).readPipelineProblems(NOW)), ['No database backup has been stored yet. The last run failed its restore check, so nothing was stored.'])
  assert.equal(asked.db_backup, 8)
  rows.db_backup = []
  assert.deepEqual(list(await lib(db).readPipelineProblems(NOW)), [])
})
test('cron: safety findings are emailed the same day and saved for the banner, and a check that cannot load is one', async () => {
  for (const [server, expected] of [[{ runGateChecks: async () => ['Letters: x'] }, 'Letters: x'], [{ get runGateChecks() { throw Error('load') } }, 'The safety check of do-not-call and other holds could not run.']]) {
    const sent = [], rows = []
    const route = load('src/app/api/cron/pipeline-watch/route.ts', {
      'node:crypto': { randomUUID: () => 'id' }, 'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
      resend: { Resend: class { emails = { send: async (m) => { sent.push(m); return { error: null } } } } },
      '@/lib/gate-check-server': server, '@/lib/pipeline-watch': { readPipelineProblems: async (_, gates) => [...gates, 'other'] },
      '@/lib/supabase-admin': { supabaseAdmin: { from: () => ({ insert: async (r) => { rows.push(r); return { error: null } } }) } },
    }, { CRON_SECRET: 's', RESEND_API_KEY: 'k' })
    await route.GET({ headers: { get: () => 'Bearer s' } })
    assert.match(sent[0].subject, /safety check needs a look: 2 problems/)
    assert.ok(sent[0].text.includes(expected))
    assert.deepEqual(list(rows[0].notes), { problems: [expected, 'other'], gates: [expected] })
  }
})
for (const [problems, emailError, status, sentCount, saved] of [[[], null, 200, 0, 'ok'], [['x'], null, 200, 1, 'ok'], [['x'], { message: 'no' }, 500, 1, 'failed']]) {
  test(`cron: ${problems.length} problems, email ${emailError ? 'refused' : 'accepted'} -> ${status}`, async () => {
    const sent = [], rows = []
    const route = load('src/app/api/cron/pipeline-watch/route.ts', {
      'node:crypto': { randomUUID: () => 'id' }, 'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
      resend: { Resend: class { emails = { send: async (m) => { sent.push(m); return { error: emailError } } } } },
      '@/lib/gate-check-server': { runGateChecks: async () => [] }, '@/lib/pipeline-watch': { readPipelineProblems: async () => problems },
      '@/lib/supabase-admin': { supabaseAdmin: { from: () => ({ insert: async (r) => { rows.push(r); return { error: null } } }) } },
    }, { CRON_SECRET: 's', RESEND_API_KEY: 'k' })
    const res = await route.GET({ headers: { get: () => 'Bearer s' } })
    assert.deepEqual([res.status, sent.length, rows[0].status, rows[0].bot_source], [status, sentCount, saved, 'pipeline_watch'])
  })
}
