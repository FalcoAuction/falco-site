// The scanner coverage card on /crm/health: the arithmetic and wording
// (src/lib/scan-coverage.ts), the one small read behind it, and the card.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
function load(path, imports = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: (k) => imports[k] ?? require(k), Intl, Date, Math, Map, Set, Number, Object, Array, Boolean, console })
  return exports
}
const lib = load('src/lib/scan-coverage.ts')
const plain = (x) => JSON.parse(JSON.stringify(x))
const NOW = new Date('2026-12-28T18:00:00Z')
const at = (hours) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()
const id = (fraction) => `${Math.floor(fraction * 2 ** 32).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`
const run = (bot_source, hours, scan) => ({ bot_source, started_at: at(hours + 0.2), finished_at: at(hours), scan })
const row = (rows, label) => rows.find((r) => r.scanner === label)

test('position: the scanner\'s own count once a pass has been counted, the id before that', () => {
  assert.equal(lib.position({ at_end: true, after: null, cycle_rows: 0, last_cycle_rows: 60000 }), 1)
  assert.equal(lib.position({ at_end: false, after: id(0.9), cycle_rows: 15000, last_cycle_rows: 60000 }), 0.25)
  assert.equal(lib.position({ at_end: false, after: id(0.5), cycle_rows: 15000, last_cycle_rows: null }), 0.5)
  assert.equal(lib.position({ at_end: false, after: id(0.5), cycle_rows: null, last_cycle_rows: 60000 }), 0.5)
  assert.equal(lib.position({ at_end: false, after: null, cycle_rows: 0, last_cycle_rows: null }), 0, 'standing at the start')
  // The table grew since the last pass: never shown as finished before it is.
  assert.equal(lib.position({ at_end: false, after: id(0.99), cycle_rows: 61000, last_cycle_rows: 60000 }), 0.99)
  for (const bad of [null, undefined, 'x', {}, { after: 'row-12' }, { after: 12 }]) assert.equal(lib.position(bad), null)
})

test('one row a scanner: position, Central time, last run, pace and days left', () => {
  const runs = [
    run('owner_classifier', 2, { after: id(0.5), at_end: false, read: 4750, passed: 4750, written: 500, cycle_rows: null, last_cycle_rows: null, new_read: 250, new_passed: 250 }),
    run('owner_classifier', 14, { after: id(0.4), at_end: false, passed: 5000, written: 12 }),
    run('owner_classifier', 26, { after: id(0.3), at_end: false, passed: 5000, written: 9 }),
    { bot_source: 'owner_classifier', started_at: at(1), finished_at: at(1), scan: null },       // a run whose read failed saves no position
    run('some_other_bot', 1, { after: id(0.9), at_end: false }),
  ]
  const rows = lib.coverageRows(runs, NOW)
  assert.deepEqual(plain(rows.map((r) => r.scanner)), ['Loan estimate', 'Owner type', 'Absentee owner check', 'Phone numbers in notices', 'Old grades sent back'])
  assert.deepEqual(plain(row(rows, 'Owner type')), {
    scanner: 'Owner type', position: '50%', lastRun: 'Dec 28, 10:00 AM', stale: false,
    lastWork: '5,000 rows checked, 500 written, 250 of them new leads',
    pace: 'about 10 runs a pass', left: 'about 3 days',                                           // half left at a tenth a run, a run every 12 hours
  })
  assert.deepEqual(plain(row(rows, 'Loan estimate')), { scanner: 'Loan estimate', position: 'Not known yet', lastRun: 'No run recorded yet', stale: false, lastWork: '', pace: '', left: '' })
})

test('a scanner that has not run for a day and a half says since when, and promises no finish date', () => {
  const rows = lib.coverageRows([run('stale_regrade', 61, { after: id(0.2), at_end: false, passed: 100, written: 1 }), run('stale_regrade', 72, { after: id(0.1), at_end: false })], NOW)
  const r = row(rows, 'Old grades sent back')
  assert.equal(r.lastRun, 'Not run since Dec 25')                                                // 05:00 UTC on the 26th is 11pm on the 25th in Central
  assert.equal(r.stale, true)
  assert.equal(r.left, '')
  assert.equal(r.position, '20%')
  assert.equal(row(lib.coverageRows([run('stale_regrade', 35, { after: id(0.2), at_end: false })], NOW), 'Old grades sent back').stale, false)
})

test('a finished pass, a new pass, one run only, and a scanner that is not moving', () => {
  const done = row(lib.coverageRows([run('phone_resolver', 1, { after: null, at_end: true, passed: 900, written: 3, cycle_rows: 0, last_cycle_rows: 61000 }),
    run('phone_resolver', 13, { after: id(0.9), at_end: false, cycle_rows: 54900, last_cycle_rows: 60000 })], NOW), 'Phone numbers in notices')
  assert.equal(done.position, 'Finished a pass')
  assert.equal(done.left, '')
  // The run after a finished pass moved from the start, not backwards.
  const again = row(lib.coverageRows([run('phone_resolver', 1, { after: id(0.2), at_end: false, cycle_rows: 12000, last_cycle_rows: 60000 }),
    run('phone_resolver', 13, { after: null, at_end: true, cycle_rows: 0, last_cycle_rows: 60000 }),
    run('phone_resolver', 25, { after: id(0.8), at_end: false, cycle_rows: 48000, last_cycle_rows: 60000 })], NOW), 'Phone numbers in notices')
  assert.equal(again.position, '20%')
  assert.equal(again.pace, 'about 5 runs a pass')
  assert.equal(again.left, 'about 2 days')
  const once = row(lib.coverageRows([run('phone_resolver', 1, { after: id(0.2), at_end: false, passed: 1, written: 0 })], NOW), 'Phone numbers in notices')
  assert.equal(once.pace, 'Not known until two runs are recorded')
  assert.equal(once.left, '')
  assert.equal(once.lastWork, '1 row checked, 0 written')
  const stuck = row(lib.coverageRows([run('phone_resolver', 1, { after: id(0.2), at_end: false }), run('phone_resolver', 13, { after: id(0.2), at_end: false })], NOW), 'Phone numbers in notices')
  assert.equal(stuck.pace, 'No movement in the last runs')
  assert.equal(stuck.left, '')
  const quick = row(lib.coverageRows([run('phone_resolver', 1, { after: id(0.9), at_end: false }), run('phone_resolver', 13, { after: id(0.4), at_end: false })], NOW), 'Phone numbers in notices')
  assert.equal(quick.left, 'under a day')
})

test('junk in the saved note never throws', () => {
  const rows = lib.coverageRows([run('owner_classifier', 1, 'text'), run('owner_classifier', 2, { after: 7, passed: 'many', written: -4, new_passed: NaN }),
    { bot_source: 'owner_classifier', started_at: 'not a time', finished_at: null, scan: { after: id(0.5) } }, null].filter(Boolean), NOW)
  assert.deepEqual(plain(row(rows, 'Owner type')), { scanner: 'Owner type', position: 'Not known yet', lastRun: 'Dec 28, 10:00 AM', stale: false, lastWork: '0 rows checked, 0 written', pace: 'Not known until two runs are recorded', left: '' })
})

test('the read asks for five bots by name and only the saved position, and never the staging table', async () => {
  const asked = []
  const answer = { data: [run('owner_classifier', 1, { after: id(0.5) }), null], error: null }
  const from = (table) => { const q = new Proxy({}, { get: (_, m) => m === 'then' ? (ok) => ok(answer) : (...args) => { asked.push([table, m, ...args]); return q } }); return q }
  const server = load('src/lib/scan-coverage-server.ts', { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: { from } }, '@/lib/scan-coverage': lib })
  const runs = await server.recentScanRuns()
  assert.equal(runs.length, 1)
  assert.deepEqual(plain(asked), [
    ['bot_run_health', 'select', 'bot_source,started_at,finished_at,scan:notes->scan'],
    ['bot_run_health', 'in', 'bot_source', ['mortgage_estimator', 'owner_classifier', 'skip_trace_enricher', 'phone_resolver', 'stale_regrade']],
    ['bot_run_health', 'neq', 'status', 'running'], ['bot_run_health', 'order', 'started_at', { ascending: false }], ['bot_run_health', 'limit', 80],
  ])
  answer.error = { message: 'down' }
  assert.equal(await server.recentScanRuns(), null)
  assert.equal(await load('src/lib/scan-coverage-server.ts', { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: null }, '@/lib/scan-coverage': lib }).recentScanRuns(), null)
})

test('the card: a table when the runs can be read, "not available yet" when they cannot', async () => {
  const card = (recentScanRuns) => load('src/app/crm/scan-coverage.tsx', { '@/lib/scan-coverage': lib, '@/lib/scan-coverage-server': { recentScanRuns } })
  const html = renderToStaticMarkup(await card(async () => [run('owner_classifier', 400, { after: id(0.5), at_end: false, passed: 10, written: 2 })]).ScanCoverage())
  assert.match(html, /How far each scanner has read/)
  assert.match(html, /Owner type<\/td><td class="num">50%<\/td><td style="color:var\(--red\)">Not run since \w+ \d+<\/td>/)
  assert.match(html, /Loan estimate<\/td><td class="num">Not known yet<\/td><td>No run recorded yet/)
  for (const failing of [async () => null, async () => { throw new Error('down') }]) {
    const down = renderToStaticMarkup(await card(failing).ScanCoverage())
    assert.match(down, /Scanner progress is not available yet\./)
    assert.doesNotMatch(down, /No run recorded yet|<table/)
  }
  assert.doesNotMatch(html, /—/)
})

test('the health page takes the card as one import and one line', () => {
  const page = fs.readFileSync('src/app/crm/(app)/health/page.tsx', 'utf8')
  assert.equal(page.match(/ScanCoverage/g).length, 2)
  assert.match(page, /<Suspense fallback=\{null\}><ScanCoverage \/><\/Suspense>/)
})
