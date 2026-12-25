const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
function load(path, imports = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: (k) => imports[k] ?? require(k), Intl, Date, Math, Map, Set, Number, Object, Array, console })
  return exports
}
const lib = load('src/lib/source-timing.ts')
const plain = (x) => JSON.parse(JSON.stringify(x))
const NOW = new Date('2026-12-25T18:00:00Z')
const summary = {
  v: 1, window: { days: 30, from: '2026-11-25', to: '2026-12-25' }, min_sample: 5, ranked_days: 12,
  no_event_date: ['brock_scott_trustee', 'rubin_lublin_trustee'],
  sources: {
    court_notices: { event: 'notice printed (issue read)', n: 40, none: 2, skipped: 1, p50: 1, p90: 4, rn: 9, r50: 0, r90: 2 },
    shelby_substitute_trustee: { event: 'recorded at the Register of Deeds', n: 22, none: 0, skipped: 0, p50: 6, p90: 9, rn: 2, r50: 1, r90: 1 },
    nashville_codes: { event: 'complaint received by Codes', n: 60, none: 0, skipped: 0, p50: 6, p90: 400 },
    warn_notices: { event: 'posted by the state', n: 3, none: 0, skipped: 0, p50: 2, p90: 9 },
    fl_sunbiz: { event: 'filed with the state', n: 4, none: 0, skipped: 0, p50: 30, p90: 60 },
    memphis_daily_news: { event: 'notice first printed', n: 0, none: 7, skipped: 0, p50: null, p90: null },
    brock_scott_trustee: { event: null, n: 0, none: 11, skipped: 0, p50: null, p90: null },
    mystery_bot: { event: null, n: 0, none: 3, skipped: 0, p50: null, p90: null },
    davidson_demolition: { event: 'permit issued', n: 5, none: 0, skipped: 0, p50: 0, p90: 0 },
  },
}

test('days read as plain words', () => {
  assert.deepEqual([0, 1, 2, 365, 366, 900].map(lib.dayCount), ['same day', '1 day', '2 days', '365 days', 'over a year', 'over a year'])
})

test('slowest first, then too few, then nothing timed, then no event date', () => {
  const rows = lib.timingRows(summary, ['court_notices', 'rubin_lublin_trustee', 'hud_reo_like_new'])
  assert.deepEqual(plain(rows.map((r) => r.source)), [
    'nashville_codes', 'shelby_substitute_trustee', 'court_notices', 'davidson_demolition',   // by typical days, then the slow tail
    'fl_sunbiz', 'warn_notices',                                                             // too few, however slow they look
    'hud_reo_like_new', 'memphis_daily_news',
    'brock_scott_trustee', 'mystery_bot', 'rubin_lublin_trustee',
  ])
})

test('a figure only with enough leads, and the sample is always shown', () => {
  const by = Object.fromEntries(lib.timingRows(summary, ['rubin_lublin_trustee', 'new_bot']).map((r) => [r.source, plain(r)]))
  assert.deepEqual(by.court_notices, { source: 'court_notices', clock: 'Notice printed (issue read)', usual: '1 day', slow: '4 days',
    sample: '40 leads, 3 more with no usable date', ranked: 'Usually same day, 9 in 10 within 2 days (9 leads)' })
  assert.deepEqual([by.nashville_codes.usual, by.nashville_codes.slow, by.nashville_codes.ranked], ['6 days', 'over a year', 'None newly ranked'])
  assert.deepEqual([by.davidson_demolition.usual, by.davidson_demolition.slow, by.davidson_demolition.sample], ['same day', 'same day', '5 leads'])
  // Under five: no number at all, even though one was computed.
  assert.deepEqual([by.fl_sunbiz.usual, by.fl_sunbiz.slow, by.fl_sunbiz.sample], ['', '', 'Too few to say (4 leads)'])
  assert.equal(by.shelby_substitute_trustee.ranked, 'Too few to say (2 leads)')
  assert.equal(by.warn_notices.sample, 'Too few to say (3 leads)')
  assert.deepEqual([by.memphis_daily_news.usual, by.memphis_daily_news.sample], ['', 'No usable date on 7 leads'])
  for (const name of ['brock_scott_trustee', 'mystery_bot']) assert.equal(by[name].clock, 'No event date recorded')
  assert.equal(by.brock_scott_trustee.sample, 'No event date recorded (11 leads)')
  assert.deepEqual([by.rubin_lublin_trustee.clock, by.rubin_lublin_trustee.sample, by.rubin_lublin_trustee.usual], ['No event date recorded', 'No event date recorded', ''])
  assert.deepEqual([by.new_bot.clock, by.new_bot.sample], ['', 'Nothing new timed in this window'])
})

test('a damaged or empty summary gives no figures and does not throw', () => {
  assert.deepEqual(plain(lib.timingRows({})), [])
  assert.deepEqual(plain(lib.timingRows({ sources: 'x', no_event_date: 'y', min_sample: 'z' }, ['a'])).map((r) => r.sample), ['Nothing new timed in this window'])
  const odd = lib.timingRows({ sources: { a: { event: 'filed', n: '50', p50: 'soon', p90: null }, b: { event: 'filed', n: 9, p50: -1, p90: NaN }, c: null } })
  assert.deepEqual(plain(odd).map((r) => [r.source, r.usual, r.slow]), [['b', '', ''], ['a', '', ''], ['c', '', '']])
  assert.equal(lib.timingRows({ min_sample: 0, sources: { a: { event: 'filed', n: 4, p50: 1, p90: 2 } } })[0].usual, '')
})

test('the heading gives the window and Central time, and says when the figures are old', () => {
  assert.equal(lib.timingHeading(summary, '2026-12-25T13:04:00+00:00', NOW), 'Leads staged in the last 30 days. Measured Dec 25, 7:04 AM Central.')
  assert.equal(lib.timingHeading(summary, '2026-12-22T21:10:00+00:00', NOW), 'Not measured since Dec 22, 3:10 PM Central. The figures below are from then.')
  assert.equal(lib.timingHeading({}, null, NOW), 'Leads staged in the last 30 days.')
  assert.equal(lib.timingHeading({}, 'garbage', NOW), 'Leads staged in the last 30 days.')
})

function render(read) {
  const ui = load('src/app/crm/source-timing.tsx', { '@/lib/source-timing': lib, '@/lib/source-timing-server': { latestSourceTiming: read } })
  return ui.SourceTiming({ sources: ['court_notices'] }).then((el) => renderToStaticMarkup(el))
}

test('section: not available, not measured yet, and the table', async () => {
  assert.match(await render(async () => null), /How fast each source reaches you.*Source timing is not available yet\./s)
  assert.match(await render(async () => { throw Error('down') }), /Source timing is not available yet\./)
  const none = await render(async () => ({ summary: null, measuredAt: null }))
  assert.match(none, /Not measured yet\./)
  assert.doesNotMatch(none, /<table/)
  assert.match(await render(async () => ({ summary: { sources: {} }, measuredAt: null })), /Nothing new timed in this window/)
  const html = await render(async () => ({ summary, measuredAt: '2026-12-25T13:04:00+00:00' }))
  assert.match(html, /Slowest first\./)
  assert.ok(html.indexOf('nashville_codes') < html.indexOf('court_notices') && html.indexOf('court_notices') < html.indexOf('brock_scott_trustee'))
  assert.match(html, /Too few to say \(4 leads\)/)
  assert.match(html, /No event date recorded/)
  assert.doesNotMatch(html, /\u2014/)          // no em dashes in copy
})

test('reader: latest finished summary, and a failed read is not an empty one', async () => {
  const calls = []
  const db = (result) => ({ from: (t) => { const q = { select: (c) => (calls.push([t, c]), q), eq: (k, v) => (calls.push([k, v]), q), order: () => q, limit: async () => result }; return q } })
  const server = (client) => load('src/lib/source-timing-server.ts', { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: client } })
  assert.equal(await server(null).latestSourceTiming(), null)
  assert.equal(await server(db({ data: null, error: { message: 'x' } })).latestSourceTiming(), null)
  assert.deepEqual(plain(await server(db({ data: [], error: null })).latestSourceTiming()), { summary: null, measuredAt: null })
  assert.deepEqual(plain(await server(db({ data: [{ started_at: 'a', finished_at: 'b', notes: { sources: {} } }], error: null })).latestSourceTiming()), { summary: { sources: {} }, measuredAt: 'b' })
  assert.deepEqual(plain(await server(db({ data: [{ started_at: 'a', finished_at: null, notes: [1] }], error: null })).latestSourceTiming()), { summary: null, measuredAt: 'a' })
  assert.ok(calls.some(([k, v]) => k === 'bot_source' && v === 'source_timing') && calls.some(([k, v]) => k === 'status' && v === 'ok'))
})
