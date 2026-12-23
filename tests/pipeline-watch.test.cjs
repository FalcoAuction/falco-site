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
