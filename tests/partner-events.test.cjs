// node --test tests/partner-events.test.cjs   (invented firms, people, ids and addresses)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const crypto = require('node:crypto')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { NextRequest } = require('next/server')
process.env.FALCO_SESSION_SECRET = 'synthetic-session-key-for-tests-only-000'

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', out)(mod.exports, (id) => (id in stubs ? stubs[id] : require(id)), mod)
  return mod.exports
}

const base = { 'server-only': {} }
base['@/lib/partner-routing'] = load('src/lib/partner-routing.ts')
base['@/lib/partner-desk'] = load('src/lib/partner-desk.ts', base)
base['@/lib/partner-scorecard'] = load('src/lib/partner-scorecard.ts', base)
base['@/lib/partner-events'] = load('src/lib/partner-events.ts', base)
const lib = base['@/lib/partner-events'], card = base['@/lib/partner-scorecard']

const FIRM = 'Alpha Auctions', FIRMS = [{ slug: 'alpha', name: FIRM }, { slug: 'beta', name: 'Beta Auctions' }]
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const NOW = new Date('2026-12-25T18:00:00Z')
let seq = 0
// An entry as the pure module sees it, on routing 1 unless told otherwise.
const ev = (kind, eventDate, over = {}) => {
  const n = ++seq
  return { id: uuid(9000 + n), routingId: uuid(1), firmSlug: 'alpha', stagingId: uuid(501), kind, eventDate, amount: null, note: '', recordedVia: 'operator', recordedBy: 'patrick', corrects: null,
    createdAt: new Date(Date.parse('2026-11-20T18:00:00Z') + n * 60e3).toISOString(), ...over }
}

test('the latest step of a lead is its newest day, and the entry typed last on the same day', () => {
  const a = ev('spoke_to_owner', '2026-11-05'), b = ev('auction_scheduled', '2026-11-12'), late = ev('agreement_signed', '2026-11-08')
  // Typed in last, but it happened earlier: the auction is still the latest step.
  assert.equal(lib.latestSteps([a, b, late]).get(uuid(1)).kind, 'auction_scheduled')
  const held = ev('auction_held', '2026-11-20'), sold = ev('sold', '2026-11-20', { amount: 185000 })
  assert.equal(lib.latestSteps([sold, held, a]).get(uuid(1)).kind, 'sold', 'same day: the later entry')
  const other = ev('fell_through', '2026-11-09', { routingId: uuid(2), note: 'owner refinanced' })
  const latest = lib.latestSteps([a, b, other])
  assert.deepEqual([...latest.keys()], [uuid(1), uuid(2)])
  assert.equal(latest.get(uuid(2)).kind, 'fell_through')
  assert.equal(lib.latestSteps([]).size, 0)
})

test('a correction replaces the entry it names, a removal leaves nothing, and neither rewrites a row', () => {
  const spoke = ev('spoke_to_owner', '2026-11-05'), wrong = ev('sold', '2026-11-20', { amount: 18500 })
  const fixed = ev('sold', '2026-11-21', { amount: 185000, corrects: wrong.id })
  const all = [spoke, wrong, fixed], copy = structuredClone(all)
  assert.deepEqual(lib.liveEvents(all).map((e) => e.id), [spoke.id, fixed.id])
  assert.deepEqual([lib.latestSteps(all).get(uuid(1)).amount, lib.latestSteps(all).get(uuid(1)).eventDate], [185000, '2026-11-21'])
  // The correction is corrected again: only the newest stands.
  const again = ev('auction_held', '2026-11-21', { corrects: fixed.id })
  assert.equal(lib.latestSteps([...all, again]).get(uuid(1)).kind, 'auction_held')
  // Entered by mistake: the lead falls back to the step before it.
  const gone = ev('withdrawn', '2026-12-01', { corrects: again.id })
  assert.deepEqual(lib.liveEvents([...all, again, gone]).map((e) => e.id), [spoke.id])
  assert.equal(lib.latestSteps([...all, again, gone]).get(uuid(1)).kind, 'spoke_to_owner')
  // The only entry removed: the lead is back to nothing recorded.
  const only = ev('sold', '2026-11-20', { routingId: uuid(3) })
  assert.equal(lib.latestSteps([only, ev('withdrawn', '2026-12-01', { routingId: uuid(3), corrects: only.id })]).has(uuid(3)), false)
  assert.deepEqual(all, copy, 'the rows passed in are untouched')
})

test('month totals count each accepted lead once, by its latest step, and say how many have nothing', () => {
  const accepted = [1, 2, 3, 4].map((n) => ({ id: uuid(n) }))
  const events = [ev('spoke_to_owner', '2026-11-05'), ev('agreement_signed', '2026-11-08'), ev('sold', '2026-11-25', { amount: 185000 }),
    ev('spoke_to_owner', '2026-11-06', { routingId: uuid(2) }), ev('fell_through', '2026-11-18', { routingId: uuid(2), note: 'owner refinanced' }),
    ev('auction_scheduled', '2026-11-10', { routingId: uuid(3) }),
    // A lead that is not in the accepted list (reopened since, or another month) is not counted.
    ev('sold', '2026-11-25', { routingId: uuid(99) })]
  const t = lib.stepTotals(accepted, events)
  assert.deepEqual(Object.fromEntries(t.steps.filter((s) => s.n).map((s) => [s.kind, s.n])), { auction_scheduled: 1, sold: 1, fell_through: 1 })
  assert.deepEqual([t.recorded, t.none], [3, 1])
  assert.equal(t.steps.reduce((n, s) => n + s.n, 0) + t.none, accepted.length)
  assert.deepEqual(t.steps.map((s) => s.label), ['Spoke to the owner', 'Listing agreement signed', 'Auction scheduled', 'Auction held', 'Sold', 'Fell through'])
  const empty = lib.stepTotals(accepted, [])
  assert.deepEqual([empty.recorded, empty.none], [0, 4])
  assert.deepEqual(lib.stepTotals([], events).none, 0)
})

const routing = (over = {}) => ({ id: uuid(1), stagingId: uuid(501), firmSlug: 'alpha', firmName: FIRM, note: '', routedBy: 'patrick', routedAt: '2026-11-03T18:00:00.000Z',
  outcome: null, outcomeNote: '', outcomeBy: null, outcomeAt: null, respondHours: 24, respondBy: '2026-11-11T18:00:00.000Z', passReason: null, ...over })
const past = (outcome, outcomeAt, replacedAt, over = {}) => ({ id: uuid(7000 + ++seq), routingId: uuid(1), outcome, passReason: null, outcomeBy: 'desk:Pat Example', outcomeAt,
  respondHours: 24, respondBy: '2026-11-04T18:00:00.000Z', changedTo: null, replacedAt, ...over })

test('history wording: the earlier answer, its day and reason, then what happened next', () => {
  const passed = past('declined', '2026-11-03T20:00:00Z', '2026-11-10T18:00:00Z', { passReason: 'value' })
  const accepted = routing({ outcome: 'accepted', outcomeBy: 'desk:Pat Example', outcomeAt: '2026-11-10T20:00:00.000Z' })
  assert.equal(lib.historyLine(accepted, [passed], NOW), 'First passed on Nov 3: value too low. Sent again Nov 10, accepted.')
  // Still open after being sent again: inside the window, then past it.
  assert.equal(lib.historyLine(routing(), [passed], new Date('2026-11-10T19:00:00Z')), 'First passed on Nov 3: value too low. Sent again Nov 10, waiting on an answer.')
  assert.equal(lib.historyLine(routing(), [passed], NOW), 'First passed on Nov 3: value too low. Sent again Nov 10, window ended with no answer.')
  // A pass typed in by hand has no short-list reason, and the typed note is never used.
  assert.equal(lib.historyLine(accepted, [{ ...passed, passReason: null, outcomeNote: 'PRIVATE' }], NOW), 'First passed on Nov 3. Sent again Nov 10, accepted.')
  // An answer changed straight to another was not sent again.
  assert.equal(lib.historyLine(routing({ outcome: 'declined' }), [past('accepted', '2026-11-04T15:00:00Z', '2026-11-06T15:00:00Z', { changedTo: 'declined' })], NOW),
    'First accepted on Nov 4. Changed to passed on Nov 6.')
  // Twice reopened, given out of order.
  const twice = [past('accepted', '2026-11-10T20:00:00Z', '2026-11-14T18:00:00Z'), passed]
  assert.equal(lib.historyLine(routing({ outcome: 'no_response' }), twice, NOW), 'First passed on Nov 3: value too low. Then accepted on Nov 10. Sent again Nov 14, closed with no answer.')
  // Days are Central: 4:30 am UTC on the 4th is still the 3rd in Nashville.
  assert.match(lib.historyLine(accepted, [past('declined', '2026-11-04T04:30:00Z', '2026-11-10T18:00:00Z')], NOW), /^First passed on Nov 3\./)
  // No earlier answer, or only another routing's: nothing to say.
  assert.equal(lib.historyLine(accepted, [], NOW), '')
  assert.equal(lib.historyLine(accepted, [{ ...passed, routingId: uuid(2) }], NOW), '')
  for (const line of [lib.historyLine(accepted, [passed], NOW), lib.historyLine(routing({ outcome: 'no_response' }), twice, NOW)]) assert.doesNotMatch(line, /—|Pat Example|PRIVATE|\$/)
})

test('entry checks: a step from the list, a real day not after today in Central, a price only on a sale and never required', () => {
  const ok = { routing_id: uuid(1), kind: 'sold', event_date: '2026-12-25' }
  const parse = (over, now = NOW) => lib.parseEventInput({ ...ok, ...over }, now)
  assert.deepEqual(parse({}).value, { routingId: uuid(1), kind: 'sold', eventDate: '2026-12-25', amount: null, note: '', corrects: null })
  for (const [amount, want] of [[185000, 185000], ['185000', 185000], ['$185,000', 185000], ['185,000.50', 185000.5], ['', null], [null, null]]) assert.equal(parse({ amount }).value.amount, want)
  for (const amount of ['abc', '-5', '0', '1e6', '185000.123', '9999999999', {}, true]) assert.equal(parse({ amount }).ok, false, String(amount))
  assert.equal(parse({ kind: 'auction_held', amount: 185000 }).error, 'A price goes only with Sold.')
  for (const kind of ['', 'closed', 'accepted', 'SOLD', null, 7]) assert.equal(parse({ kind }).error, 'Pick a step from the list.')
  for (const event_date of ['', '12/25/2026', '2026-02-30', '2026-13-01', '2026-12-25T00:00:00Z', null, 20261225]) assert.equal(parse({ event_date }).error, 'Enter the day it happened.')
  assert.equal(parse({ event_date: '2026-12-26' }).error, 'The day cannot be after today.')
  // 9 pm Central on the 25th is already the 26th in UTC; today is still the 25th.
  const evening = new Date('2026-12-26T03:00:00Z')
  assert.equal(parse({ event_date: '2026-12-26' }, evening).ok, false)
  assert.equal(parse({ event_date: '2026-12-25' }, evening).ok, true)
  assert.equal(parse({ event_date: '2026-12-26' }, new Date('2026-12-26T06:00:00Z')).ok, true)
  for (const routing_id of [undefined, 'x', 42, `${uuid(1)}' or 1=1`]) assert.equal(parse({ routing_id }).error, 'Invalid routing id.')
  assert.equal(parse({ note: 'x'.repeat(501) }).ok, false)
  assert.equal(parse({ note: 5 }).ok, false)
  assert.equal(parse({ note: '  called the owner  ' }).value.note, 'called the owner')
  // Fell through needs its why.
  assert.equal(parse({ kind: 'fell_through' }).error, 'Add a short note saying why it fell through.')
  assert.equal(parse({ kind: 'fell_through', note: 'owner refinanced' }).ok, true)
  // A correction names an entry; a removal must, and takes today as its day.
  assert.equal(parse({ corrects: uuid(9).toUpperCase() }).value.corrects, uuid(9))
  assert.equal(parse({ corrects: 'x' }).ok, false)
  assert.equal(parse({ kind: 'withdrawn' }).error, 'Pick the entry that was a mistake.')
  assert.deepEqual(parse({ kind: 'withdrawn', corrects: uuid(9), event_date: '2031-01-01', amount: 5 }).value, { routingId: uuid(1), kind: 'withdrawn', eventDate: '2026-12-25', amount: null, note: '', corrects: uuid(9) })
  for (const body of [null, [], 'x', 5]) assert.equal(lib.parseEventInput(body, NOW).ok, false)
})

// An in-memory PostgREST: real filters and inserts; a table, or one kind of call on it, can be made to fail.
function fakeDb(tables, fail = {}) {
  const calls = []
  return { calls, tables, from(name) {
    const f = [], call = { name, op: 'select', filters: [], cols: '' }; let patch = null, lo = 0, hi = Infinity, one = false
    calls.push(call)
    const keep = (kind, k, t) => { call.filters.push(`${kind}:${k}`); f.push(t); return q }
    const run = () => {
      const bad = fail[`${name}:${call.op}`] ?? fail[name]
      if (bad === 'throw') throw new Error('network')
      if (bad) return { data: null, error: { code: bad, message: 'failed' } }
      const t = tables[name] ??= []
      if (call.op === 'insert') { const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...patch }; t.push(row); return { data: one ? row : [row], error: null } }
      const rows = structuredClone(t.filter((r) => f.every((x) => x(r))).slice(lo, hi))
      return { data: one ? rows[0] ?? null : rows, error: null }
    }
    const q = { select(cols) { if (call.op === 'select') call.cols = cols; return q }, insert(p) { call.op = 'insert'; patch = p; return q },
      eq: (k, v) => keep('eq', k, (r) => r[k] === v), in: (k, v) => { call.inSize = v.length; return keep('in', k, (r) => v.includes(r[k])) },
      gte: (k, v) => keep('gte', k, (r) => Date.parse(r[k]) >= Date.parse(v)), lt: (k, v) => keep('lt', k, (r) => Date.parse(r[k]) < Date.parse(v)),
      order() { return q }, limit(n) { hi = Math.min(hi, lo + n); call.limit = n; return q }, range(a, b) { lo = a; hi = b + 1; return q },
      maybeSingle() { one = true; return q }, single() { one = true; return q }, then(a, b) { return Promise.resolve().then(run).then(a, b) } }
    return q
  } }
}

// The lead page and the entry route use a routing sent Nov 3, 2026.
const R1 = uuid(1), R2 = uuid(2), R3 = uuid(3)
const dbRouting = (id, firm, over = {}) => ({ id, staging_id: uuid(501), firm_slug: firm, firm_name: FIRMS.find((x) => x.slug === firm).name, note: 'PRIVATE routing note', routed_by: 'patrick',
  routed_at: '2026-11-03T18:00:00Z', outcome: 'accepted', outcome_note: '', outcome_by: 'patrick', outcome_at: '2026-11-04T18:00:00Z', respond_hours: 24, respond_by: '2026-11-04T18:00:00Z', pass_reason: null, ...over })
const dbEvent = (n, routingId, firm, kind, day, over = {}) => ({ id: uuid(8000 + n), routing_id: routingId, firm_slug: firm, staging_id: uuid(501), kind, event_date: day, amount: null, note: '',
  recorded_via: 'operator', recorded_by: 'patrick', corrects: null, created_at: new Date(Date.parse(`${day}T20:00:00Z`) + n * 60e3).toISOString(), ...over })

function entry({ routings = [dbRouting(R1, 'alpha'), dbRouting(R2, 'beta', { outcome: 'declined' }), dbRouting(R3, 'alpha', { outcome: null, outcome_by: null, outcome_at: null })], events = [], fail = {} } = {}) {
  const db = fakeDb({ lead_partner_routings: routings, lead_partner_events: events }, fail)
  const s = { ...base, '@/lib/supabase-admin': { supabaseAdmin: db } }
  s['@/lib/session-signing'] = load('src/lib/session-signing.ts')
  s['@/lib/public-form-guard'] = load('src/lib/public-form-guard.ts', s)
  s['@/lib/admin-session'] = load('src/lib/admin-session.ts', s)
  s['@/lib/partner-routing-server'] = load('src/lib/partner-routing-server.ts', s)
  s['@/lib/partner-events-server'] = load('src/lib/partner-events-server.ts', s)
  const admin = `falco_admin_session=${s['@/lib/session-signing'].signSessionPayload({ kind: 'admin', nonce: 'x', exp: Math.floor(Date.now() / 1000) + 600 })}`
  const post = async (body, { cookie = admin, origin = 'https://falco.llc', raw } = {}) => {
    const res = await load('src/app/api/crm/partner-events/route.ts', s).POST(new NextRequest('https://falco.llc/api/crm/partner-events',
      { method: 'POST', headers: { origin, ...(cookie ? { cookie } : {}) }, body: raw ?? JSON.stringify(body) }))
    return { status: res.status, json: await res.json() }
  }
  return { db, s, post, saved: () => db.tables.lead_partner_events }
}
const today = lib.centralDay(new Date())
const step = (over = {}) => ({ routing_id: R1, kind: 'spoke_to_owner', event_date: '2026-11-10', ...over })

test('the entry route refuses without the CRM session before it reads the body or the database', async () => {
  const e = entry()
  assert.equal((await e.post(step(), { cookie: null })).status, 401)
  assert.equal((await e.post(step(), { cookie: 'falco_admin_session=forged.value' })).status, 401)
  assert.equal((await e.post(step(), { origin: 'https://elsewhere.example' })).status, 401, 'another site cannot post with the cookie')
  assert.equal((await e.post(null, { cookie: null, raw: '{not json' })).status, 401, 'the session comes before the body')
  assert.equal(e.db.calls.length, 0)
  assert.deepEqual(e.saved(), [])
  const src = fs.readFileSync('src/app/api/crm/partner-events/route.ts', 'utf8')
  assert.ok(src.indexOf('getAdminSession(req)') < src.indexOf('req.json()'), 'the session check comes first')
  assert.equal((await e.post(null, { raw: '{not json' })).status, 400)
})

test('the entry route refuses a bad step, a day after today, a day before the lead was sent, and a routing that is not accepted', async () => {
  const e = entry()
  const tomorrow = lib.centralDay(new Date(Date.now() + 36 * 3600e3))
  for (const [body, status, error] of [
    [step({ kind: 'closed' }), 400, /Pick a step from the list/],
    [step({ event_date: tomorrow }), 400, /cannot be after today/],
    [step({ kind: 'auction_held', amount: '185000' }), 400, /price goes only with Sold/],
    [step({ kind: 'fell_through' }), 400, /why it fell through/],
    [step({ kind: 'withdrawn' }), 400, /Pick the entry that was a mistake/],
  ]) {
    const r = await e.post(body)
    assert.equal(r.status, status); assert.match(r.json.error, error)
  }
  assert.equal(e.db.calls.length, 0, 'bad input never reaches the database')
  for (const [body, status, error] of [
    [step({ routing_id: R2 }), 409, /only while the firm's answer is Accepted/],
    [step({ routing_id: R3 }), 409, /only while the firm's answer is Accepted/],
    [step({ routing_id: uuid(77) }), 404, /Routing not found/],
    [step({ event_date: '2026-11-02' }), 400, /before the lead was sent/],
  ]) {
    const r = await e.post(body)
    assert.equal(r.status, status); assert.match(r.json.error, error)
  }
  assert.deepEqual(e.saved(), [])
  assert.equal(e.db.calls.some((c) => c.op === 'insert'), false)
})

test('a good entry is saved once with the firm and lead taken from the routing; a price is optional', async () => {
  const e = entry()
  // The day the lead was sent and today are both fine; a firm or lead in the body is ignored.
  assert.equal((await e.post(step({ event_date: '2026-11-03', firm_slug: 'beta', staging_id: uuid(999), recorded_by: 'someone', recorded_via: 'desk' }))).status, 200)
  assert.equal((await e.post(step({ kind: 'sold', event_date: today }))).status, 200)
  assert.equal((await e.post(step({ kind: 'sold', event_date: today, amount: '$185,000', note: ' hammer price ' }))).status, 200)
  const rows = e.saved().map(({ id, created_at, ...r }) => r)
  const from = { routing_id: R1, firm_slug: 'alpha', staging_id: uuid(501), recorded_via: 'operator', recorded_by: 'patrick', corrects: null }
  assert.deepEqual(rows, [{ ...from, kind: 'spoke_to_owner', event_date: '2026-11-03', amount: null, note: '' }, { ...from, kind: 'sold', event_date: today, amount: null, note: '' },
    { ...from, kind: 'sold', event_date: today, amount: 185000, note: 'hammer price' }])
  // The only writes are inserts into the log: the routing is read, never changed.
  assert.deepEqual([...new Set(e.db.calls.map((c) => `${c.name}:${c.op}`))].sort(), ['lead_partner_events:insert', 'lead_partner_routings:select'])
})

test('a correction must name an entry on the same routing, and a second correction of it is refused', async () => {
  const other = dbEvent(1, R2, 'beta', 'spoke_to_owner', '2026-11-10'), mine = dbEvent(2, R1, 'alpha', 'sold', '2026-11-20', { amount: 18500 })
  const gone = dbEvent(3, R1, 'alpha', 'withdrawn', '2026-11-21', { corrects: uuid(8999) })
  const e = entry({ events: [other, mine, gone] })
  assert.equal((await e.post(step({ kind: 'sold', event_date: '2026-11-20', amount: 185000, corrects: other.id }))).status, 404, 'another routing\'s entry')
  assert.equal((await e.post(step({ corrects: uuid(4242) }))).status, 404)
  assert.equal((await e.post(step({ corrects: gone.id }))).status, 409, 'a removal cannot be corrected')
  assert.equal(e.saved().length, 3)
  assert.equal((await e.post(step({ kind: 'sold', event_date: '2026-11-20', amount: 185000, corrects: mine.id }))).status, 200)
  assert.equal((await e.post({ routing_id: R1, kind: 'withdrawn', corrects: e.saved().at(-1).id, note: 'wrong lead' })).status, 200)
  assert.deepEqual(e.saved().slice(3).map((r) => [r.kind, r.corrects === mine.id, r.amount, r.event_date]), [['sold', true, 185000, '2026-11-20'], ['withdrawn', false, null, today]])
  assert.deepEqual(e.saved()[1], mine, 'the corrected row is untouched')
  // The database's one-correction index answers a double click.
  const twice = await entry({ events: [mine], fail: { 'lead_partner_events:insert': '23505' } }).post(step({ corrects: mine.id }))
  assert.equal(twice.status, 409); assert.match(twice.json.error, /already corrected/)
})

test('before the migration the entry route says not available yet, and other failures do not leak a database message', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const r = await entry({ fail: { lead_partner_events: code } }).post(step())
    assert.equal(r.status, 503); assert.match(r.json.error, /not available yet\. Its database migration has not been applied/)
    assert.equal((await entry({ fail: { lead_partner_events: code } }).post(step({ corrects: uuid(8002) }))).status, 503)
  }
  const down = await entry({ fail: { lead_partner_events: '57014' } }).post(step())
  assert.equal(down.status, 500); assert.doesNotMatch(down.json.error, /failed|57014/)
  assert.equal((await entry({ fail: { lead_partner_routings: '57014' } }).post(step())).status, 500)
})

// The card on the lead page.

const link = { __esModule: true, default: ({ href, children }) => React.createElement('a', { href }, children) }
async function leadCard({ routings, events = [], fail = {} } = {}) {
  const db = fakeDb({ lead_partner_routings: routings ?? [dbRouting(R1, 'alpha'), dbRouting(R2, 'beta', { outcome: 'declined' })], lead_partner_events: events }, fail)
  const s = { ...base, '@/lib/supabase-admin': { supabaseAdmin: db }, 'next/navigation': { useRouter: () => ({ refresh() {} }) } }
  s['@/lib/partner-routing-server'] = load('src/lib/partner-routing-server.ts', s)
  s['@/lib/partner-events-server'] = load('src/lib/partner-events-server.ts', s)
  s['./outcome-form'] = load('src/app/crm/(app)/leads/[id]/outcome-form.tsx', s)
  const node = await load('src/app/crm/(app)/leads/[id]/outcome-log.tsx', s).OutcomeLog({ id: uuid(501) })
  const html = node ? renderToStaticMarkup(node) : ''
  return { html, db, text: html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ') }
}

test('lead page: the card shows only for an accepted routing, with an honest empty state and the form', async () => {
  for (const routings of [[], [dbRouting(R1, 'alpha', { outcome: 'declined' })], [dbRouting(R1, 'alpha', { outcome: null })]]) {
    const none = await leadCard({ routings })
    assert.equal(none.html, '')
    assert.equal(none.db.calls.some((c) => c.name === 'lead_partner_events'), false, 'nothing accepted, nothing read')
  }
  assert.equal((await leadCard({ fail: { lead_partner_routings: '42P01' } })).html, '')
  const { html, text, db } = await leadCard()
  assert.match(text, /After the firm accepted Alpha Auctions Nothing recorded yet\./)
  assert.doesNotMatch(text, /Beta Auctions|PRIVATE/)
  for (const label of lib.EVENT_KINDS.map((k) => lib.EVENT_LABEL[k])) assert.ok(html.includes(`>${label}</option>`), label)
  assert.match(html, new RegExp(`<input[^>]*type="date"[^>]*min="2026-11-03"[^>]*max="${today}"[^>]*value="${today}"`))
  assert.match(html, /<button[^>]*disabled=""[^>]*>Add step<\/button>/)
  // No price box until Sold is picked, and no correction menu with nothing to correct.
  assert.doesNotMatch(html, /Sale price|Correct:|Entered by mistake/)
  assert.doesNotMatch(html, /—/)
  const read = db.calls.filter((c) => c.name === 'lead_partner_events')
  assert.deepEqual(read.map((c) => [c.op, c.filters.join(), c.limit]), [['select', 'eq:firm_slug,eq:routing_id', 1000]])
})

test('lead page: entries newest first, a corrected entry replaced, and each one offered for correction', async () => {
  const wrong = dbEvent(2, R1, 'alpha', 'sold', '2026-11-20', { amount: 18500 })
  const events = [dbEvent(1, R1, 'alpha', 'spoke_to_owner', '2026-11-05', { note: 'Owner wants a January sale' }), wrong,
    dbEvent(3, R1, 'alpha', 'sold', '2026-11-20', { amount: '185000.00', corrects: wrong.id }), dbEvent(4, R2, 'beta', 'auction_held', '2026-11-22')]
  const { html, text } = await leadCard({ events })
  assert.match(text, /Sold for \$185,000 Nov 20, 2026 · typed in Nov 20, 2026 by patrick Spoke to the owner Nov 5, 2026 .* Owner wants a January sale/)
  assert.doesNotMatch(text, /18,500|Auction held Nov 22|Nothing recorded yet/)
  assert.match(text, /1 earlier entry was corrected or removed\. It stays in the database\./)
  assert.ok(html.includes('>Correct: Sold, Nov 20, 2026</option>') && html.includes('>Correct: Spoke to the owner, Nov 5, 2026</option>'))
  // A removed entry counts once, not once more for the row that removed it.
  const removed = await leadCard({ events: [wrong, dbEvent(5, R1, 'alpha', 'withdrawn', '2026-11-21', { corrects: wrong.id })] })
  assert.match(removed.text, /Nothing recorded yet\. 1 earlier entry was corrected or removed\./)
})

test('lead page: before the migration, or when the log cannot be read, the card says so and offers no form', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const { text, html } = await leadCard({ fail: { lead_partner_events: code } })
    assert.match(text, /Not available yet\. The database migration for the outcome log has not been applied/)
    assert.doesNotMatch(html, /Nothing recorded yet|Add step|<select/)
  }
  for (const fail of [{ lead_partner_events: '57014' }, { lead_partner_events: 'throw' }]) {
    const { text, html } = await leadCard({ fail })
    assert.match(text, /could not be read right now\. This does not mean nothing is recorded\./)
    assert.doesNotMatch(html, /Nothing recorded yet|Add step|<select/)
  }
  const page = fs.readFileSync('src/app/crm/(app)/leads/[id]/page.tsx', 'utf8')
  assert.equal(page.match(/OutcomeLog/g).length, 2, 'one import and one line')
  assert.match(page, /<Suspense fallback=\{null\}><OutcomeLog id=\{lead\.id\} \/><\/Suspense>/)
})

// The scorecard.

const month = card.lastFullMonth(new Date()), start = Date.parse(card.monthStart(month))
const at = (days, hours = 0) => new Date(start + days * 86400e3 + hours * 3600e3).toISOString()
const day = (days) => lib.centralDay(at(days, 12))
const sent = (n, firm, over = {}) => ({ id: uuid(n), staging_id: uuid(500 + n), firm_slug: firm, firm_name: FIRMS.find((x) => x.slug === firm).name, note: 'PRIVATE note about the owner', routed_by: 'patrick',
  routed_at: at(2), outcome: null, outcome_note: '', outcome_by: null, outcome_at: null, respond_hours: 24, respond_by: at(3), pass_reason: null, ...over })
const yes = (n, firm = 'alpha', over = {}) => sent(n, firm, { outcome: 'accepted', outcome_by: 'desk:Pat Example', outcome_at: at(2, 2), ...over })
const staged = (n, address, county) => ({ id: uuid(500 + n), property_address: address, county, full_name: 'Kim Lee', owner_name_records: 'KIM LEE', phone: '(615) 555-0142' })
const PLACES = [staged(1, '12 Sample Ln, Nashville, TN 37209', 'davidson'), staged(2, '14 Sample Ln, Nashville, TN 37209', 'davidson'), staged(3, '3 Mill Rd, Smyrna, TN 37167', 'rutherford'), staged(4, '8 Lake Dr, Smyrna, TN 37167', 'rutherford')]
const sev = (n, routing, kind, days, over = {}) => ({ id: uuid(8000 + n), routing_id: uuid(routing), firm_slug: 'alpha', staging_id: uuid(500 + routing), kind, event_date: day(days), amount: null, note: '',
  recorded_via: 'operator', recorded_by: 'patrick', corrects: null, created_at: at(days, 14 + n / 60), ...over })

async function scorecard({ tables = {}, fail = {}, search = {} } = {}) {
  const db = fakeDb({ homeowner_requests_staging: PLACES, partner_desk_firms: [], ...tables }, fail)
  const s = { ...base, '@/lib/supabase-admin': { supabaseAdmin: db }, './scorecard.css': {}, 'next/link': link,
    '@/lib/auction-firms': { findFirm: (x) => FIRMS.find((f) => f.slug === x) ?? null },
    '@/lib/admin-session': { readAdminSessionFromCookies: async () => ({ kind: 'admin' }) },
    'next/navigation': { redirect: (to) => { throw new Error(`redirect:${to}`) }, notFound: () => { throw new Error('notFound') } },
    '@/app/crm/leads/[id]/brief/print-button': { PrintButton: () => React.createElement('button', null, 'Print') } }
  s['@/lib/partner-routing-server'] = load('src/lib/partner-routing-server.ts', s)
  s['@/lib/partner-scorecard-server'] = load('src/lib/partner-scorecard-server.ts', s)
  s['@/lib/partner-events-server'] = load('src/lib/partner-events-server.ts', s)
  s['./outcomes'] = load('src/app/crm/firms/[slug]/scorecard/outcomes.tsx', s)
  const html = renderToStaticMarkup(await load('src/app/crm/firms/[slug]/scorecard/page.tsx', s).default({ params: Promise.resolve({ slug: 'alpha' }), searchParams: Promise.resolve(search) }))
  return { html, db, text: html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ') }
}
// What must never be on the sheet: FALCO's fee, a commission or a split.
const FEE = /fee|commission|premium|split|percent|%/i
const STEPS = /Accepted leads: what the firm did next/

test('scorecard: accepted leads with nothing typed in say "Nothing recorded yet", apart from the public sale records', async () => {
  const { text, html, db } = await scorecard({ tables: { lead_partner_routings: [yes(1), sent(2, 'alpha')] } })
  assert.match(text, /Accepted leads: public sale records since No sale record 1 Accepted leads: what the firm did next Typed in by FALCO from what the firm reported, one line per lead by its latest step\. These are not public records\. Nothing recorded yet for the 1 accepted\./)
  assert.doesNotMatch(text, /Not available|Leads answered more than once|\$/)
  assert.doesNotMatch(text, FEE)
  assert.doesNotMatch(html, /—/)
  assert.match(text, /typed in by FALCO from what the firm reported and is not checked against those records\./)
  const reads = (name) => db.calls.filter((c) => c.name === name).map((c) => [c.cols, c.filters.join(), c.limit])
  assert.deepEqual(reads('lead_partner_events'), [['id,routing_id,firm_slug,staging_id,kind,event_date,amount,note,recorded_via,recorded_by,corrects,created_at', 'eq:firm_slug,gte:created_at', 1000]])
  // The note typed with an answer is never read for the sheet.
  assert.deepEqual(reads('lead_partner_answer_history'), [['id,routing_id,outcome,pass_reason,outcome_by,outcome_at,respond_hours,respond_by,changed_to,replaced_at', 'eq:firm_slug,gte:replaced_at', 1000]])
})

test('scorecard: nothing accepted means no steps section and no read of the log', async () => {
  const { text, db } = await scorecard({ tables: { lead_partner_routings: [sent(1, 'alpha'), yes(5, 'beta')], lead_partner_events: [sev(1, 5, 'sold', 9, { firm_slug: 'beta' })] } })
  assert.match(text, /No leads from this month were accepted\./)
  assert.doesNotMatch(text, STEPS)
  assert.equal(db.calls.some((c) => c.name === 'lead_partner_events'), false)
  const empty = await scorecard({ tables: { lead_partner_routings: [] } })
  assert.doesNotMatch(empty.text, STEPS)
  assert.equal(empty.db.calls.some((c) => /lead_partner_(events|answer_history)/.test(c.name)), false)
})

const worked = () => {
  const wrong = sev(4, 2, 'agreement_signed', 6)
  return {
    lead_partner_routings: [yes(1), yes(2), yes(3), sent(4, 'alpha', { outcome: 'declined', outcome_by: 'desk:Pat Example', outcome_at: at(2, 3), pass_reason: 'value' }), yes(5, 'beta'),
      // Accepted in an earlier month: in the six-month table, not in this month's steps.
      yes(6, 'alpha', { routed_at: at(-20), respond_by: at(-19), outcome_at: at(-20, 1) })],
    lead_partner_events: [sev(1, 1, 'spoke_to_owner', 4, { note: 'PRIVATE: owner Kim Lee wants January' }), sev(2, 1, 'auction_held', 20), sev(3, 1, 'sold', 20, { amount: 185000 }),
      wrong, sev(5, 2, 'auction_scheduled', 7, { corrects: wrong.id, note: 'PRIVATE auction note' }),
      sev(6, 5, 'fell_through', 9, { firm_slug: 'beta', note: 'other firm' }), sev(7, 6, 'fell_through', -10, { note: 'earlier month' })],
  }
}

test('scorecard: month totals by latest step, with no street, note, person or price unless addresses are ticked', async () => {
  const { text, html } = await scorecard({ tables: worked() })
  assert.match(text, /These are not public records\. Auction scheduled 1 Sold 1 Nothing recorded yet 1 /)
  // Superseded, another firm's and another month's entries are not counted.
  assert.doesNotMatch(text, /Listing agreement signed|Fell through|Spoke to the owner|Auction held/)
  assert.doesNotMatch(html, /Sample Ln|Mill Rd|Lake Dr|185|\$|PRIVATE|Kim Lee|KIM|555-0142|Pat Example|Sale price/)
  assert.doesNotMatch(text, FEE)
  const open = await scorecard({ tables: worked(), search: { addresses: '1' } })
  assert.match(open.text, /Address City and county Latest step Day Sale price 12 Sample Ln Nashville, Davidson County Sold \w{3} \d{1,2}, \d{4} \$185,000 14 Sample Ln Nashville, Davidson County Auction scheduled \w{3} \d{1,2}, \d{4} 3 Mill Rd Smyrna, Rutherford County Nothing recorded yet /)
  assert.equal(open.html.match(/\$/g).length, 1, 'the recorded sale price is the only money on the sheet')
  assert.doesNotMatch(open.html, /PRIVATE|Kim Lee|KIM|555-0142|Pat Example/)
  assert.doesNotMatch(open.text, FEE)
  // Sold with no price typed in says so, and never shows a zero.
  const bare = worked(); bare.lead_partner_events[2].amount = null
  assert.match((await scorecard({ tables: bare, search: { addresses: '1' } })).text, /Sold \w{3} \d{1,2}, \d{4} Not recorded 14 Sample Ln/)
})

test('scorecard: before the migration the steps read "not available yet", never zeros or "nothing recorded"', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const { text } = await scorecard({ tables: worked(), fail: { lead_partner_events: code, lead_partner_answer_history: code }, search: { addresses: '1' } })
    assert.match(text, /what the firm did next Not available yet\. The log of what the firm did after accepting has not been set up, so nothing is shown\. This is not a count of zero\./)
    assert.doesNotMatch(text, /Nothing recorded yet|Latest step|Sold \w{3}|\$|Leads answered more than once/)
    // Everything the sheet showed before still shows.
    assert.match(text, /Leads sent 4 /); assert.match(text, /Accepted 3 /); assert.match(text, /No sale record 3 /); assert.match(text, /12 Sample Ln Nashville, Davidson County \w{3} \d{1,2} Accepted/)
  }
  for (const fail of [{ lead_partner_events: '57014' }, { lead_partner_events: 'throw' }]) {
    const { text } = await scorecard({ tables: worked(), fail })
    assert.match(text, /what the firm did next Not available right now\. The log of what the firm did after accepting could not be read\. This is not a count of zero\./)
    assert.doesNotMatch(text, /Nothing recorded yet|Sold 1/)
  }
  // A read that comes back full could hide a correction, so it is not trusted.
  const many = worked(); many.lead_partner_events = Array.from({ length: 1000 }, (_, i) => sev(100 + i, 1, 'spoke_to_owner', 4))
  assert.match((await scorecard({ tables: many })).text, /Not available right now\. The log of what the firm did after accepting could not be read\./)
})

test('scorecard: a lead sent again shows its earlier answer, by place only unless addresses are ticked', async () => {
  const again = yes(1, 'alpha', { respond_by: at(10), outcome_at: at(9, 2) })
  const hist = (n, routing, over = {}) => ({ id: uuid(7000 + n), routing_id: uuid(routing), firm_slug: 'alpha', staging_id: uuid(500 + routing), outcome: 'declined', pass_reason: 'value', outcome_note: 'PRIVATE desk note',
    outcome_by: 'desk:Pat Example', outcome_at: at(2, 5), respond_hours: 24, respond_by: at(3), changed_to: null, replaced_at: at(9), ...over })
  const tables = { lead_partner_routings: [again, sent(2, 'alpha', { outcome: 'declined', outcome_by: 'patrick', outcome_at: at(5) }), yes(5, 'beta')],
    lead_partner_answer_history: [hist(1, 1), hist(2, 2, { outcome: 'accepted', pass_reason: null, outcome_at: at(3, 1), changed_to: 'declined', replaced_at: at(5) }), hist(3, 5, { firm_slug: 'beta' })] }
  const d = (iso) => lib.shortDay(iso)
  const first = `First passed on ${d(at(2, 5))}: value too low. Sent again ${d(at(9))}, accepted.`
  const second = `First accepted on ${d(at(3, 1))}. Changed to passed on ${d(at(5))}.`
  const { text, html } = await scorecard({ tables })
  assert.ok(text.includes(`Leads answered more than once City and county What happened Nashville, Davidson County ${first} Nashville, Davidson County ${second}`), text)
  assert.doesNotMatch(html, /Sample Ln|PRIVATE|Pat Example|Kim Lee|—/)
  assert.doesNotMatch(text, /reopened before earlier answers were kept/)
  assert.match(text, /1 lead was reopened with a new window\. The counts use the latest answer, and time is counted from the new window\./)
  const open = await scorecard({ tables, search: { addresses: '1' } })
  assert.ok(open.text.includes(`Address City and county What happened 12 Sample Ln Nashville, Davidson County ${first} 14 Sample Ln`), open.text)

  // Reopened before answers were kept: said plainly, with no invented first answer.
  const old = await scorecard({ tables: { lead_partner_routings: [again] } })
  assert.match(old.text, /Leads answered more than once 1 lead was reopened before earlier answers were kept, so the first answer is not on record\./)
  // Before the migration, or unreadable: said only when a lead on the sheet was reopened.
  const missing = await scorecard({ tables: { lead_partner_routings: [again] }, fail: { lead_partner_answer_history: '42P01' } })
  assert.match(missing.text, /Not available yet\. Earlier answers are not being kept yet, so the 1 reopened lead shows only the latest answer\./)
  const down = await scorecard({ tables: { lead_partner_routings: [again] }, fail: { lead_partner_answer_history: 'throw' } })
  assert.match(down.text, /Not available right now\. Earlier answers could not be read, so the 1 reopened lead shows only the latest answer\./)
  assert.doesNotMatch((await scorecard({ tables: { lead_partner_routings: [yes(1)] }, fail: { lead_partner_answer_history: '42P01' } })).text, /Leads answered more than once|Earlier answers/)
})

test('nothing in this build sends, schedules or lets the firm write; the migration is additive and service role only', () => {
  const files = ['src/lib/partner-events.ts', 'src/lib/partner-events-server.ts', 'src/app/api/crm/partner-events/route.ts', 'src/app/crm/(app)/leads/[id]/outcome-log.tsx',
    'src/app/crm/(app)/leads/[id]/outcome-form.tsx', 'src/app/crm/firms/[slug]/scorecard/outcomes.tsx']
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(code, /resend|sendEmail|twilio|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|—/i, file)
    assert.doesNotMatch(code.replace(/^\s*\/\/.*$/gm, ''), /commission|premium|\bsplit\b/i, file)
  }
  // One insert in the whole build, and only the CRM route reaches it.
  assert.equal(files.filter((f) => /\.insert\(/.test(fs.readFileSync(f, 'utf8'))).join(), 'src/lib/partner-events-server.ts')
  for (const file of fs.readdirSync('src/app/desk', { recursive: true }).map((f) => `src/app/desk/${f}`).filter((f) => /\.tsx?$/.test(f))) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /partner-events|lead_partner_events/, file)
  assert.doesNotMatch(fs.readFileSync('vercel.json', 'utf8'), /partner-events/)

  const sql = fs.readFileSync('supabase/migrations/20261227000200_partner_outcome_log.sql', 'utf8').replace(/\r\n/g, '\n')
  const code = sql.replace(/^--.*$/gm, '')
  assert.doesNotMatch(code, /drop table|drop column|alter table public\.lead_partner_routings|\btruncate\b|delete from|create policy/i)
  assert.equal(code.match(/create table if not exists/g).length, 2)
  assert.match(code, /revoke all on public\.lead_partner_events, public\.lead_partner_answer_history from public, anon, authenticated, service_role;\s*grant select, insert on public\.lead_partner_events, public\.lead_partner_answer_history to service_role;/)
  assert.equal(code.match(/enable row level security/g).length, 2)
  assert.match(code, /exception when others then/)
  assert.match(sql, /-- Re-runnable\. Rollback:/)
  // The step list in the database is the list in the code, plus the removal marker.
  const inDb = code.match(/kind in\s*\(([^)]+)\)/)[1].split(',').map((x) => x.trim().replace(/'/g, ''))
  assert.deepEqual(inDb, [...lib.EVENT_KINDS, lib.WITHDRAWN])
})
