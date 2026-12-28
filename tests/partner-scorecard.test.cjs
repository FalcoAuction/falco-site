// node --test tests/partner-scorecard.test.cjs   (invented firms, ids and addresses)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', out)(mod.exports, (id) => (id in stubs ? stubs[id] : require(id)), mod)
  return mod.exports
}

const s = { 'server-only': {} }
s['@/lib/partner-routing'] = load('src/lib/partner-routing.ts')
s['@/lib/partner-desk'] = load('src/lib/partner-desk.ts', s)
s['@/lib/partner-scorecard'] = load('src/lib/partner-scorecard.ts', s)
s['@/lib/partner-events'] = load('src/lib/partner-events.ts', s)
const lib = s['@/lib/partner-scorecard']

const FIRM = 'Alpha Auctions'
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
let seq = 0
// A routing as the pure module sees it. Sent Nov 3, 2026 at noon Central with a 24 hour window unless told otherwise.
const sent = (over = {}) => {
  const routedAt = over.routedAt ?? '2026-11-03T18:00:00.000Z'
  const n = ++seq
  return { id: uuid(n), stagingId: uuid(1000 + n), firmSlug: 'alpha', firmName: FIRM, note: '', routedBy: 'patrick', routedAt, outcome: null, outcomeNote: '', outcomeBy: null, outcomeAt: null,
    respondHours: 24, respondBy: new Date(Date.parse(routedAt) + 24 * 3600e3).toISOString(), passReason: null, ...over }
}
const NOW = new Date('2026-12-25T18:00:00Z')
const MONTHS = lib.periodMonths('2026-11')
const run = (rows, sale = { events: [], results: [] }, now = NOW, months = MONTHS) => lib.scorecard({ firmName: FIRM, rows, sale, months, now })
const nov = (rows, sale, now) => run(rows, sale, now).months.at(-1)

test('months are Central calendar months, across both daylight saving changes and the new year', () => {
  // 2026: clocks go forward Mar 8 and back Nov 1, so Nov 1 begins five hours behind UTC and Dec 1 six.
  assert.deepEqual(['2026-03', '2026-04', '2026-11', '2026-12', '2027-01'].map(lib.monthStart),
    ['2026-03-01T06:00:00.000Z', '2026-04-01T05:00:00.000Z', '2026-11-01T05:00:00.000Z', '2026-12-01T06:00:00.000Z', '2027-01-01T06:00:00.000Z'])
  assert.deepEqual(['2026-11-01T04:59:59Z', '2026-11-01T05:00:00Z', '2026-11-01T07:30:00Z', '2026-12-01T05:59:59Z', '2026-12-01T06:00:00Z', '2026-03-08T08:30:00Z', '2027-01-01T05:30:00Z', 'not a date'].map(lib.monthOf),
    ['2026-10', '2026-11', '2026-11', '2026-11', '2026-12', '2026-03', '2026-12', ''])
  assert.deepEqual([lib.addMonths('2026-01', -1), lib.addMonths('2026-12', 1), lib.addMonths('2026-11', -5)], ['2025-12', '2027-01', '2026-06'])
  assert.equal(lib.lastFullMonth(NOW), '2026-11')
  // 11:30 pm Central on New Year's Eve is still December, so November is not yet two months back.
  assert.equal(lib.lastFullMonth(new Date('2027-01-01T05:30:00Z')), '2026-11')
  assert.equal(lib.lastFullMonth(new Date('2027-01-01T06:00:00Z')), '2026-12')
  assert.deepEqual(MONTHS, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
  assert.equal(lib.monthLabel('2026-11'), 'November 2026')
  for (const junk of [undefined, '', '2026-13', '2026-1', "2026-11'; drop", '2019-01', '2027-06']) assert.equal(lib.pickMonth(junk, NOW), '2026-11')
  assert.equal(lib.pickMonth('2026-12', NOW), '2026-12')
  assert.equal(lib.monthChoices(NOW).length, 13)

  // A lead sent in the last Central minute of October is October's, however late it was answered.
  const card = run([sent({ routedAt: '2026-11-01T04:59:00.000Z', outcome: 'accepted', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-01T06:00:00.000Z' }),
    sent({ routedAt: '2026-11-01T05:01:00.000Z' }), sent({ routedAt: '2026-12-01T05:59:00.000Z' }), sent({ routedAt: '2026-12-01T06:00:00.000Z' }), sent({ routedAt: '2026-05-31T12:00:00.000Z' })])
  assert.deepEqual(card.months.map((m) => m.sent), [0, 0, 0, 0, 1, 2])
  assert.equal(card.total.sent, 3, 'rows outside the listed months are left out')
})

test('every lead lands in exactly one line, and a window that ended is a label, not an answer', () => {
  const rows = [
    sent({ outcome: 'accepted', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-03T19:00:00.000Z' }),
    sent({ outcome: 'declined', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-03T21:00:00.000Z', passReason: 'value' }),
    sent({ outcome: 'declined', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-06T18:00:00.000Z', passReason: 'area' }),
    sent({ outcome: 'no_response', outcomeBy: 'patrick', outcomeAt: '2026-11-20T18:00:00.000Z' }),
    sent(),
    sent({ routedAt: '2026-11-30T18:00:00.000Z', respondHours: 168, respondBy: '2026-12-07T18:00:00.000Z' }),
    sent({ respondHours: null, respondBy: null }),
  ]
  const at = new Date('2026-12-02T18:00:00Z')
  const m = nov(rows, undefined, at)
  assert.deepEqual([m.sent, m.accepted, m.passed, m.closedNoAnswer, m.windowPassed, m.waiting, m.waitingNoLimit], [7, 1, 2, 1, 1, 1, 1])
  assert.equal(m.accepted + m.passed + m.closedNoAnswer + m.windowPassed + m.waiting + m.waitingNoLimit, m.sent)
  assert.deepEqual([m.answered, m.inWindow, m.lateOnDesk, m.timingUnknown, m.byHand], [3, 2, 1, 0, 0])
  assert.deepEqual([m.medianMinutes, m.timed], [180, 3])
  assert.deepEqual([...m.reasons.map((r) => `${r.label}: ${r.n}`)], ['Outside our area: 1', 'Value too low: 1'])
  assert.equal(m.summary, '7 leads were sent to Alpha Auctions in November 2026: 1 accepted, 2 passed, 1 not answered before the window ended, 1 closed with no answer, 1 still inside the window, 1 waiting with no time limit.')
  // The same rows a week later: the open window has ended, and nothing else moved.
  const later = nov(rows)
  assert.deepEqual([later.windowPassed, later.waiting, later.accepted, later.passed, later.closedNoAnswer], [2, 0, 1, 2, 1])
  assert.equal(nov([sent({ outcome: 'accepted', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-03T19:00:00.000Z' })]).summary, '1 lead was sent to Alpha Auctions in November 2026: 1 accepted.')
})

test('a lead reopened with a new window is timed from the new window and says so', () => {
  // Sent Nov 3, reopened Nov 10 at noon Central with a fresh 24 hours, answered on the desk two hours later.
  const m = nov([sent({ respondBy: '2026-11-11T18:00:00.000Z', outcome: 'accepted', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-10T20:00:00.000Z' })])
  assert.deepEqual([m.sent, m.accepted, m.inWindow, m.reopened, m.medianMinutes, m.timed], [1, 1, 1, 1, 120, 1])
  assert.deepEqual([...m.limits], ['1 lead was reopened with a new window. The counts use the latest answer, and time is counted from the new window.'])
  // Reopened and still waiting past the new window: a label only.
  const open = nov([sent({ respondBy: '2026-11-11T18:00:00.000Z' })])
  assert.deepEqual([open.windowPassed, open.reopened, open.accepted, open.passed], [1, 1, 0, 0])
  assert.equal(nov([sent()]).reopened, 0)
})

test('answers typed in by hand never feed the answer time, and the limit says how many', () => {
  const rows = [
    sent({ outcome: 'accepted', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-03T18:30:00.000Z' }),
    sent({ outcome: 'accepted', outcomeBy: 'patrick', outcomeAt: '2026-11-03T20:00:00.000Z' }),
    sent({ outcome: 'declined', outcomeBy: 'patrick', outcomeAt: '2026-11-09T18:00:00.000Z' }),
    sent({ outcome: 'declined', outcomeBy: 'patrick', outcomeAt: '2026-11-12T18:00:00.000Z', respondHours: null, respondBy: null }),
  ]
  const m = nov(rows)
  assert.deepEqual([m.answered, m.byHand, m.timed, m.medianMinutes], [4, 3, 1, 30])
  // Typed in before the window ended proves the firm answered in time; typed in after proves nothing about when.
  assert.deepEqual([m.inWindow, m.lateOnDesk, m.timingUnknown], [2, 0, 2])
  assert.deepEqual([...m.limits], ['3 of 4 answers were typed in by hand, so answer time covers 1.',
    '2 answers had no window or were typed in by hand after it ended. When the firm gave them is not on record.'])
  assert.deepEqual([...m.reasons.map((r) => `${r.label}: ${r.n}`)], ['No reason recorded: 2'])
  const only = nov([rows[2]])
  assert.deepEqual([only.medianMinutes, only.timed], [null, 0])
  assert.equal(only.limits[0], '1 of 1 answer was typed in by hand, so answer time covers 0.')
})

test('a firm with no rows reads as nothing sent, month by month and for the period', () => {
  const card = run([])
  assert.equal(card.months.length, 6)
  for (const m of card.months) {
    assert.deepEqual([m.sent, m.accepted, m.passed, m.windowPassed, m.waiting, m.medianMinutes, m.partial], [0, 0, 0, 0, 0, null, false])
    assert.deepEqual([...m.limits], [])
  }
  assert.equal(card.months.at(-1).summary, 'Nothing was sent to Alpha Auctions in November 2026.')
  assert.equal(card.total.summary, 'Nothing was sent to Alpha Auctions from June 2026 through November 2026.')
  const now = run([], undefined, NOW, lib.periodMonths('2026-12'))
  assert.equal(now.months.at(-1).partial, true)
  assert.equal(now.months.at(-1).summary, 'Nothing has been sent to Alpha Auctions so far in December 2026.')
  assert.equal(now.total.summary, 'Nothing has been sent to Alpha Auctions from July 2026 through December 2026.')
  assert.equal(run([sent({ routedAt: '2026-12-02T18:00:00.000Z' })], undefined, NOW, lib.periodMonths('2026-12')).months.at(-1).summary,
    '1 lead has been sent to Alpha Auctions so far in December 2026: 1 not answered before the window ended.')
})

test('accepted leads: only recorded sale facts count, and missing records stay missing', () => {
  const acc = (over = {}) => sent({ outcome: 'accepted', outcomeBy: 'desk:Pat', outcomeAt: '2026-11-03T19:00:00.000Z', ...over })
  const a = acc(), b = acc(), c = acc(), d = acc(), e = acc(), f = acc(), g = acc(), h = acc(), old = acc({ routedAt: '2026-06-02T18:00:00.000Z', outcomeAt: '2026-06-02T19:00:00.000Z', respondBy: '2026-06-03T18:00:00.000Z' })
  const ev = (row, kind, seen_at) => ({ staging_id: row.stagingId, kind, seen_at })
  const res = (row, outcome) => ({ staging_id: row.stagingId, outcome })
  const sale = {
    events: [ev(a, 'moved', '2026-11-10T03:00:00Z'), ev(b, 'postponed', '2026-11-05T03:00:00Z'), ev(b, 'cancelled', '2026-11-12T03:00:00Z'), ev(c, 'not_listed', '2026-11-20T03:00:00Z'),
      // Seen before the firm accepted: not something that happened since.
      ev(d, 'cancelled', '2026-11-01T03:00:00Z'), ev(e, 'moved', '2026-11-08T03:00:00Z'), ev(g, 'postponed', '2026-11-09T03:00:00Z'), ev(g, 'moved', '2026-11-15T03:00:00Z')],
    results: [res(d, 'pending'), res(e, 'unknown'), res(f, 'sold_third_party'), res(h, 'ownership_changed')],
  }
  const key = (row) => lib.sinceAccepted(row, sale)
  assert.deepEqual([a, b, c, d, e, f, g, h, old].map(key), ['moved', 'cancelled', 'not_listed', 'open', 'passed_unknown', 'sold', 'moved', 'ownership_changed', 'none'])
  assert.match(lib.SINCE_LABEL.not_listed, /not confirmed/)
  const m = nov([a, b, c, d, e, f, g, h, sent()], sale)
  assert.deepEqual(Object.fromEntries(m.since.filter((x) => x.n).map((x) => [x.key, x.n])), { sold: 1, ownership_changed: 1, cancelled: 1, passed_unknown: 1, moved: 2, not_listed: 1, open: 1 })
  assert.equal(m.since.reduce((n, x) => n + x.n, 0), m.accepted)
  // No completed sale on record is its own line: not sold, not cancelled, not the plain unknown. A cancel notice seen since still comes first.
  const n1 = acc(), n2 = acc(), n3 = acc()
  const none = { events: [ev(n2, 'cancelled', '2026-11-12T03:00:00Z'), ev(n3, 'moved', '2026-11-12T03:00:00Z')], results: [n1, n2, n3].map((r) => res(r, 'no_sale_recorded')) }
  assert.deepEqual([n1, n2, n3].map((r) => lib.sinceAccepted(r, none)), ['no_sale_recorded', 'cancelled', 'no_sale_recorded'])
  assert.equal(lib.SINCE_LABEL.no_sale_recorded, 'No completed sale on record after the sale date')
  assert.deepEqual(Object.fromEntries(nov([n1, n2, n3], none).since.filter((x) => x.n).map((x) => [x.key, x.n])), { cancelled: 1, no_sale_recorded: 2 })
  // Six months old with nothing recorded: still "No sale record", never sold, cancelled or closed.
  assert.deepEqual(run([old], { events: [], results: [] }).months[0].since.filter((x) => x.n).map((x) => x.label), ['No sale record'])
  // The sale tables could not be read: no line at all, and the card says so.
  const down = nov([a, sent()], null)
  assert.equal(down.since, null)
  assert.deepEqual([...down.limits], ['Sale records for the accepted leads are not available right now.'])
  assert.deepEqual([...nov([sent()], null).limits], [])
})

test('places are a city and a county, and the address list carries no person', () => {
  assert.deepEqual(['12 Sample Ln, Nashville, TN 37209', '4 OAK ST, MEMPHIS, TN', '9 Elm Rd, Mount Juliet TN 37122', '12 Sample Ln, Unit B', '12 Sample Ln', '', null, '7 Pine St, Suite 4, Franklin, TN 37064-1234'].map(lib.cityOf),
    ['Nashville', 'Memphis', 'Mount Juliet', '', '', '', '', 'Franklin'])
  const a = sent({ outcome: 'accepted' }), b = sent({ outcome: 'declined' }), c = sent(), gone = sent()
  const leads = [{ id: a.stagingId, property_address: '12 Sample Ln, Nashville, TN 37209', county: 'davidson' }, { id: b.stagingId, property_address: '14 Sample Ln, Nashville, TN 37209', county: 'Davidson County' },
    { id: c.stagingId, property_address: '3 Mill Rd', county: 'rutherford' }]
  assert.deepEqual(JSON.parse(JSON.stringify(lib.placeCounts([a, b, c, gone], leads))), [{ place: 'Nashville, Davidson County', sent: 2, accepted: 1, passed: 1 },
    { place: 'Place not on file', sent: 1, accepted: 0, passed: 0 }, { place: 'Rutherford County', sent: 1, accepted: 0, passed: 0 }])
  const lines = lib.leadLines([a, c, gone], leads, NOW)
  assert.deepEqual(lines.map((l) => [l.street, l.place, l.sentOn, l.status].join(' | ')), ['12 Sample Ln | Nashville, Davidson County | Nov 3 | Accepted', '3 Mill Rd | Rutherford County | Nov 3 | Window ended, no answer', 'Address not on file | Place not on file | Nov 3 | Window ended, no answer'])
})

// The page, against an in-memory PostgREST that records every filter.

function fakeDb(tables, fail = {}) {
  const calls = []
  return { calls, from(name) {
    const f = [], call = { name, filters: [], cols: '' }; let lo = 0, hi = Infinity, one = false
    calls.push(call)
    const keep = (kind, k, test) => { call.filters.push(`${kind}:${k}`); f.push(test); return q }
    const run = () => {
      if (fail[name] === 'throw') throw new Error('network')
      if (fail[name]) return { data: null, error: { code: fail[name], message: 'failed' } }
      const rows = structuredClone((tables[name] ?? []).filter((r) => f.every((x) => x(r))).slice(lo, hi))
      return { data: one ? rows[0] ?? null : rows, error: null }
    }
    const q = { select(cols) { call.cols = cols; return q }, eq: (k, v) => keep('eq', k, (r) => r[k] === v), in: (k, v) => { call.inSize = v.length; return keep('in', k, (r) => v.includes(r[k])) },
      gte: (k, v) => keep('gte', k, (r) => Date.parse(r[k]) >= Date.parse(v)), lt: (k, v) => keep('lt', k, (r) => Date.parse(r[k]) < Date.parse(v)),
      order() { return q }, limit(n) { hi = Math.min(hi, lo + n); call.limit = n; return q }, range(a, b) { lo = a; hi = b + 1; call.range = [a, b]; return q },
      maybeSingle() { one = true; return q }, then(a, b) { return Promise.resolve().then(run).then(a, b) } }
    return q
  } }
}

const OWNER = 'KIM LEE', FIRMS = [{ slug: 'alpha', name: FIRM }, { slug: 'beta', name: 'Beta Auctions' }]
const month = lib.lastFullMonth(new Date()), start = Date.parse(lib.monthStart(month))
const at = (days, hours = 0) => new Date(start + days * 86400e3 + hours * 3600e3).toISOString()
const dbRow = (n, firm, over = {}) => ({ id: uuid(n), staging_id: uuid(500 + n), firm_slug: firm, firm_name: FIRMS.find((x) => x.slug === firm).name, note: 'PRIVATE note about the owner', routed_by: 'patrick',
  routed_at: at(2), outcome: null, outcome_note: '', outcome_by: null, outcome_at: null, respond_hours: 24, respond_by: at(3), pass_reason: null, ...over })
const stagedLead = (n, address, county) => ({ id: uuid(500 + n), property_address: address, county, full_name: 'Kim Lee', owner_name_records: OWNER, phone: '(615) 555-0142' })

async function page({ tables = {}, fail = {}, search = {}, slug = 'alpha', signedIn = true } = {}) {
  const db = fakeDb(tables, fail)
  const stubs = { ...s, '@/lib/supabase-admin': { supabaseAdmin: db }, './scorecard.css': {},
    '@/lib/auction-firms': { findFirm: (x) => FIRMS.find((f) => f.slug === x) ?? null },
    '@/lib/admin-session': { readAdminSessionFromCookies: async () => (signedIn ? { kind: 'admin' } : null) },
    'next/navigation': { redirect: (to) => { throw new Error(`redirect:${to}`) }, notFound: () => { throw new Error('notFound') } },
    'next/link': { __esModule: true, default: ({ href, children }) => React.createElement('a', { href }, children) },
    '@/app/crm/leads/[id]/brief/print-button': { PrintButton: () => React.createElement('button', null, 'Print or save as PDF') } }
  stubs['@/lib/partner-routing-server'] = load('src/lib/partner-routing-server.ts', stubs)
  stubs['@/lib/partner-scorecard-server'] = load('src/lib/partner-scorecard-server.ts', stubs)
  stubs['@/lib/partner-events-server'] = load('src/lib/partner-events-server.ts', stubs)
  stubs['./outcomes'] = load('src/app/crm/firms/[slug]/scorecard/outcomes.tsx', stubs)
  const html = renderToStaticMarkup(await load('src/app/crm/firms/[slug]/scorecard/page.tsx', stubs).default({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(search) }))
  return { html, db, text: html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ') }
}
const MONEY = /\$|%|fee|commission|premium|split|per month|pilot|partner(?!s? desk)|agreement|contract|signed/i

test('the page needs the CRM session before it reads anything, and an unknown firm is not found', async () => {
  let db
  await assert.rejects(async () => { db = (await page({ signedIn: false })).db }, /redirect:\/crm\/login/)
  assert.equal(db, undefined)
  await assert.rejects(page({ slug: 'nobody' }), /notFound/)
  const src = fs.readFileSync('src/app/crm/firms/[slug]/scorecard/page.tsx', 'utf8')
  assert.ok(src.indexOf('readAdminSessionFromCookies())) redirect("/crm/login")') < src.indexOf('await params'), 'the session check comes first')
})

test('an empty month says nothing was sent, in plain words, with the desk off', async () => {
  const { text, html, db } = await page({ tables: { lead_partner_routings: [dbRow(1, 'beta')], partner_desk_firms: [] } })
  const label = lib.monthLabel(month)
  assert.ok(text.includes(`Nothing was sent to Alpha Auctions in ${label}.`))
  assert.ok(text.includes(`Nothing was sent to Alpha Auctions from ${lib.monthLabel(lib.addMonths(month, -5))} through ${label}.`))
  assert.match(text, /switched off, so nothing can be answered there yet/)
  assert.equal((html.match(/Nothing sent</g) ?? []).length, 7, 'six months and the total')
  assert.doesNotMatch(text, /Not available right now|Leads sent|answers given on the desk/)
  assert.doesNotMatch(text, MONEY)
  assert.doesNotMatch(html, /—/)
  assert.match(html, new RegExp(`<option value="${month}" selected="">`))
  assert.match(html, /<a href="\/crm\/firms\/alpha">/)
  // One firm, one date window; no sale or lead read when there is nothing to look up.
  assert.deepEqual(db.calls.map((c) => c.name).sort(), ['lead_partner_routings', 'partner_desk_firms'])
  assert.deepEqual(db.calls.find((c) => c.name === 'lead_partner_routings').filters, ['eq:firm_slug', 'gte:routed_at', 'lt:routed_at'])
})

test('a failed read says not available, never zeros or "nothing sent"', async () => {
  for (const fail of [{ lead_partner_routings: '42P01' }, { lead_partner_routings: 'throw' }]) {
    const { text } = await page({ tables: { lead_partner_routings: [dbRow(1, 'alpha')] }, fail })
    assert.match(text, /Not available right now\. The record of leads sent to Alpha Auctions could not be read, so no counts are shown\. This is not a count of zero\./)
    assert.doesNotMatch(text, /Nothing (was|has been) sent|Nothing sent|Leads sent|\b0\b/)
  }
})

const full = () => ({
  lead_partner_routings: [
    dbRow(1, 'alpha', { outcome: 'accepted', outcome_by: 'desk:Pat Example', outcome_at: at(2, 2), outcome_note: 'PRIVATE desk note' }),
    dbRow(2, 'alpha', { outcome: 'declined', outcome_by: 'patrick', outcome_at: at(9), pass_reason: null }),
    dbRow(3, 'alpha', { outcome: 'declined', outcome_by: 'desk:Pat Example', outcome_at: at(2, 4), pass_reason: 'value' }),
    dbRow(4, 'alpha'),
    dbRow(5, 'beta', { outcome: 'accepted', outcome_by: 'desk:Bo', outcome_at: at(2, 1) }),
    dbRow(6, 'alpha', { routed_at: at(-20), respond_by: at(-19), outcome: 'accepted', outcome_by: 'desk:Pat Example', outcome_at: at(-20, 1) }),
  ],
  partner_desk_firms: [{ firm_slug: 'alpha', enabled: true }],
  homeowner_requests_staging: [stagedLead(1, '12 Sample Ln, Nashville, TN 37209', 'davidson'), stagedLead(2, '14 Sample Ln, Nashville, TN 37209', 'davidson'),
    stagedLead(3, '3 Mill Rd, Smyrna, TN 37167', 'rutherford'), stagedLead(4, '8 Lake Dr, Smyrna, TN 37167', 'rutherford'), stagedLead(5, '77 Other Firm Way, Franklin, TN 37064', 'williamson')],
  sale_date_events: [{ staging_id: uuid(501), kind: 'moved', seen_at: at(5) }, { staging_id: uuid(505), kind: 'cancelled', seen_at: at(5) }],
  foreclosure_results: [{ staging_id: uuid(506), outcome: 'sold_lender' }],
})

test('a month with leads: counts, reasons, sale facts and places, with no person, street, note or money on it', async () => {
  const { text, html, db } = await page({ tables: full() })
  assert.ok(text.includes(`4 leads were sent to Alpha Auctions in ${lib.monthLabel(month)}: 1 accepted, 2 passed, 1 not answered before the window ended.`))
  for (const line of [/Leads sent 4 /, /Accepted 1 /, /Passed 2 /, /Answered before the window ended \(of the accepted and passed\) 2 /, /Window ended with no answer 1 /,
    /Median time to answer \(answers given on the desk only\) 3\.0 hours \(2 timed\)/, /Value too low 1 /, /No reason recorded 1 /, /Sale date moved 1 /,
    /Nashville, Davidson County 2 1 1 /, /Smyrna, Rutherford County 2 0 1 /, /1 of 3 answers were typed in by hand, so answer time covers 2\./]) assert.match(text, line)
  // The other firm's cancelled sale and the earlier month's sold lead stay out of this month.
  assert.doesNotMatch(text, /cancelled|Sold at the trustee sale 1 Where/)
  assert.match(text, /All months shown 5 2 2 /)
  assert.doesNotMatch(html, /Sample Ln|Mill Rd|Lake Dr|Other Firm|Franklin|KIM|Kim Lee|555-0142|PRIVATE|Pat Example|Beta Auctions/)
  assert.doesNotMatch(text, MONEY)
  assert.doesNotMatch(html, /—|mailto:|tel:/)
  // Bounded reads: sale records and places only for the ids on the page, and never an owner or contact column.
  const by = (name) => db.calls.filter((c) => c.name === name)
  assert.deepEqual(by('sale_date_events').map((c) => [c.filters.join(), c.inSize, c.limit]), [['in:staging_id', 2, 1000]])
  assert.deepEqual(by('foreclosure_results').map((c) => [c.filters.join(), c.inSize]), [['in:staging_id', 2]])
  assert.deepEqual(by('homeowner_requests_staging').map((c) => [c.cols, c.filters.join(), c.inSize]), [['id,property_address,county', 'in:id', 4]])
  assert.deepEqual(by('lead_partner_routings').map((c) => c.range), [[0, 999]])
  // The outcome log: one read of each table, for this firm only (tests/partner-events.test.cjs covers what they show).
  assert.deepEqual(['lead_partner_events', 'lead_partner_answer_history'].map((name) => by(name).map((c) => c.filters.join())), [['eq:firm_slug,gte:created_at'], ['eq:firm_slug,gte:replaced_at']])
  assert.equal(db.calls.length, 7)
})

test('addresses show only when the box is ticked, and still never a person', async () => {
  const { html, text } = await page({ tables: full(), search: { addresses: '1' } })
  assert.match(text, /12 Sample Ln Nashville, Davidson County \w{3} \d{1,2} Accepted/)
  assert.match(text, /8 Lake Dr Smyrna, Rutherford County \w{3} \d{1,2} Window ended, no answer/)
  assert.match(html, /name="addresses" checked="" value="1"/)
  assert.doesNotMatch(html, /Other Firm|KIM|Kim Lee|555-0142|PRIVATE|Pat Example/)
  assert.doesNotMatch((await page({ tables: full(), search: { addresses: 'yes' } })).html, /Sample Ln/)
})

test('sale records or places that cannot be read say so and leave the routing counts standing', async () => {
  const sale = (await page({ tables: full(), fail: { sale_date_events: '42P01' } })).text
  assert.match(sale, /Not available right now\. Sale records for the 1 accepted could not be read\./)
  assert.match(sale, /Leads sent 4 /)
  assert.doesNotMatch(sale, /No sale record|Sale date moved/)
  const places = (await page({ tables: full(), fail: { homeowner_requests_staging: 'throw' }, search: { addresses: '1' } })).text
  assert.match(places, /Not available right now\. The city and county list could not be read\./)
  assert.doesNotMatch(places, /Place not on file|Addresses/)
  // A desk switch that cannot be read is simply not mentioned.
  assert.doesNotMatch((await page({ tables: { lead_partner_routings: [] }, fail: { partner_desk_firms: '42P01' } })).text, /switched off/)
})

test('the month picker reads another month, and a month in progress is marked so far', async () => {
  const now = lib.monthOf(new Date())
  const { text, html } = await page({ tables: { lead_partner_routings: [dbRow(1, 'alpha', { routed_at: at(2) })] }, search: { month: now } })
  assert.ok(text.includes(`Nothing has been sent to Alpha Auctions so far in ${lib.monthLabel(now)}.`))
  assert.match(html, new RegExp(`<option value="${now}" selected="">${lib.monthLabel(now)} \\(so far\\)`))
  assert.ok(text.includes(`${lib.monthLabel(month)} 1 0 0 0 1 0 0 None timed`))
  assert.ok((await page({ search: { month: '1999-01' }, tables: {} })).text.includes(`in ${lib.monthLabel(month)}.`))
})

test('the firm page gets one import and one line, the print sheet hides the controls, and nothing is sent or scheduled', () => {
  const firmPage = fs.readFileSync('src/app/crm/(app)/firms/[slug]/page.tsx', 'utf8')
  assert.equal(firmPage.match(/scorecard/gi).length, 3)
  assert.match(firmPage, /<ScorecardLink slug=\{firm\.slug\} \/>/)
  const link = renderToStaticMarkup(load('src/app/crm/(app)/firms/[slug]/scorecard-link.tsx', { 'next/link': { __esModule: true, default: ({ href, children }) => React.createElement('a', { href }, children) } }).ScorecardLink({ slug: 'alpha' }))
  assert.match(link, /href="\/crm\/firms\/alpha\/scorecard"/)
  const css = fs.readFileSync('src/app/crm/firms/[slug]/scorecard/scorecard.css', 'utf8')
  assert.match(css, /@media print \{[^]*\.sc-bar \{ display: none; \}/)
  for (const file of ['src/lib/partner-scorecard.ts', 'src/lib/partner-scorecard-server.ts', 'src/app/crm/firms/[slug]/scorecard/page.tsx']) {
    const code = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(code, /resend|sendEmail|fetch\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(/i, file)
  }
})
