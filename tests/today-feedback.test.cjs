// node --test tests/today-feedback.test.cjs   (invented leads, keys and ids)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const crypto = require('node:crypto')
const ts = require('typescript')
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
base['@/lib/auction-firms/scoreboard'] = load('src/lib/auction-firms/scoreboard.ts')
base['@/lib/auction-firms/premium-basis'] = load('src/lib/auction-firms/premium-basis.ts')
base['@/lib/pilot-review'] = load('src/lib/pilot-review.ts')
base['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', base)
base['@/lib/loan-estimate'] = load('src/lib/loan-estimate.ts', base)
base['@/lib/net-to-seller'] = load('src/lib/net-to-seller.ts', base)
base['@/lib/autopilot'] = load('src/lib/autopilot.ts', base)
base['@/lib/today-feedback'] = load('src/lib/today-feedback.ts', base)
base['@/lib/today-snapshot'] = load('src/lib/today-snapshot.ts', base)
const lib = base['@/lib/today-feedback'], auto = base['@/lib/autopilot'], snap = base['@/lib/today-snapshot']

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const TODAY = auto.centralDay(new Date())
const dayAgo = (n) => auto.centralDay(new Date(Date.now() - n * 86400e3))
let seq = 0
// A verdict as the pure module sees it. Each one is typed a minute after the one before.
const fb = (n, verdict, over = {}) => ({ leadId: uuid(n), leadKey: `invented-${n}`, day: TODAY, verdict, reason: verdict === 'wrong' ? 'bad_value' : null, note: '', position: n,
  createdAt: new Date(Date.parse('2026-12-28T15:00:00Z') + ++seq * 60e3).toISOString(), ...over })

test('the verdicts and the reasons are short fixed lists', () => {
  assert.deepEqual(lib.VERDICT_LABEL, { worked: 'Good pick, worked it', no_time: 'Good pick, no time', wrong: 'Wrong pick' })
  assert.deepEqual(lib.WRONG_REASON_LABEL, { already_handled: 'Already handled', bad_value: 'Bad value', owner_unreachable: 'Owner not reachable',
    not_an_opportunity: 'Not a real opportunity', wrong_record: 'Wrong house or record', other: 'Other' })
  assert.equal(lib.NOTE_MAX, 280); assert.equal(lib.COUNT_DAYS, 30)
})

test('input checks: a lead id, a verdict from the list, a reason with Wrong pick and only then, a short note, and nothing else', () => {
  const parse = (over) => lib.parseFeedbackInput({ lead_id: uuid(1), verdict: 'worked', ...over })
  assert.deepEqual(parse({}).value, { leadId: uuid(1), verdict: 'worked', reason: null, note: '' })
  assert.deepEqual(parse({ verdict: 'no_time', reason: null, note: '  out all day  ' }).value, { leadId: uuid(1), verdict: 'no_time', reason: null, note: 'out all day' })
  assert.deepEqual(parse({ verdict: 'no_time', reason: '' }).value.reason, null)
  for (const reason of lib.WRONG_REASONS) assert.equal(parse({ verdict: 'wrong', reason }).value.reason, reason)
  for (const reason of [undefined, null, '', 'value', 'BAD_VALUE', 7, {}, ['bad_value']]) assert.equal(parse({ verdict: 'wrong', reason }).error, 'Pick why it was a wrong pick.')
  assert.equal(parse({ verdict: 'worked', reason: 'bad_value' }).error, 'A reason goes only with Wrong pick.')
  for (const verdict of ['', 'good', 'WORKED', null, 7, undefined]) assert.equal(parse({ verdict }).error, 'Pick a verdict from the list.')
  for (const lead_id of [undefined, 'x', 42, `${uuid(1)}' or 1=1`, 'invented-1']) assert.equal(parse({ lead_id }).error, 'Invalid lead id.')
  assert.equal(parse({ lead_id: uuid(1).toUpperCase() }).value.leadId, uuid(1))
  assert.equal(parse({ note: 'x'.repeat(280) }).ok, true)
  assert.match(parse({ note: 'x'.repeat(281) }).error, /under 280 characters/)
  for (const note of [5, {}, true]) assert.equal(parse({ note }).error, 'Invalid note.')
  assert.equal(parse({ note: 'line one\r\n\tline two' }).value.note, 'line one line two')
  // What decided the card is never taken from the request.
  for (const extra of ['position', 'card_position', 'day', 'sale_window', 'proof', 'value_flag', 'next_action', 'pipeline_lead_key', 'recorded_by', 'lead_rank']) assert.equal(parse({ [extra]: 1 }).error, 'Invalid request.', extra)
  for (const body of [null, [], 'x', 5, undefined]) assert.equal(lib.parseFeedbackInput(body).ok, false)
})

test('the newest row for a lead on a day is the verdict that counts, and days do not mix', () => {
  const first = fb(1, 'worked'), second = fb(1, 'wrong'), other = fb(2, 'no_time'), old = fb(1, 'wrong', { day: dayAgo(1), reason: 'other' }), third = fb(1, 'no_time')
  const rows = [other, third, second, first, old], copy = structuredClone(rows)
  assert.deepEqual(lib.latestVerdicts(rows).map((r) => [r.day, r.leadId, r.verdict]).sort(), [[dayAgo(1), uuid(1), 'wrong'], [TODAY, uuid(1), 'no_time'], [TODAY, uuid(2), 'no_time']].sort())
  // The order the rows arrive in does not matter.
  assert.deepEqual(lib.verdictsOn([first, second, third, other, old], TODAY).get(uuid(1)).verdict, 'no_time')
  assert.deepEqual([...lib.verdictsOn(rows, TODAY).keys()].sort(), [uuid(1), uuid(2)])
  assert.deepEqual([...lib.wrongPicksOn(rows, TODAY)], [], 'changed to a good pick: not set aside')
  assert.deepEqual([...lib.wrongPicksOn(rows, dayAgo(1))], [uuid(1)])
  assert.deepEqual([...lib.wrongPicksOn([first, second], TODAY)], [uuid(1)])
  assert.deepEqual([...lib.wrongPicksOn([first, second], dayAgo(-1))], [], 'a wrong pick today sets nobody aside tomorrow')
  assert.deepEqual(rows, copy, 'the rows passed in are untouched')
})

test('the counts take each lead once a day under the verdict that stands, and the line says so in words', () => {
  const rows = [fb(1, 'worked'), fb(1, 'wrong'), fb(2, 'worked'), fb(3, 'wrong', { reason: 'already_handled' }), fb(1, 'worked', { day: dayAgo(3) }), fb(4, 'no_time', { day: dayAgo(3) }),
    fb(5, 'wrong', { day: dayAgo(5) })]
  const c = lib.feedbackCounts(rows)
  assert.deepEqual(c, { total: 6, verdicts: [{ verdict: 'worked', label: 'Good pick, worked it', n: 2 }, { verdict: 'no_time', label: 'Good pick, no time', n: 1 }, { verdict: 'wrong', label: 'Wrong pick', n: 3 }],
    reasons: [{ reason: 'already_handled', label: 'Already handled', n: 1 }, { reason: 'bad_value', label: 'Bad value', n: 2 }] })
  assert.equal(lib.countsLine(c), 'Your verdicts, last 30 days: 2 good pick, worked it; 1 good pick, no time; 3 wrong pick (1 already handled, 2 bad value).')
  assert.match(lib.countsLine(c, true), /bad value\)\. Older ones may be missing from these counts\.$/)
  assert.equal(lib.countsLine(lib.feedbackCounts([])), 'No verdicts recorded in the last 30 days.')
  assert.equal(lib.countsLine(lib.feedbackCounts([fb(1, 'worked')])), 'Your verdicts, last 30 days: 1 good pick, worked it; 0 good pick, no time; 0 wrong pick.')
  assert.equal(lib.verdictText({ verdict: 'wrong', reason: 'wrong_record' }), 'Wrong pick: wrong house or record')
  assert.equal(lib.verdictText({ verdict: 'no_time', reason: null }), 'Good pick, no time')
})

// An in-memory PostgREST: real filters and inserts; a table, or one kind of call on it, can be made to fail.
function fakeDb(tables, fail = {}) {
  const calls = []
  return { calls, tables, from(name) {
    const f = [], call = { name, op: 'select', filters: [], cols: '', limit: null }; let patch = null, hi = Infinity, desc = null
    calls.push(call)
    const keep = (kind, k, t) => { call.filters.push(`${kind}:${k}`); f.push(t); return q }
    const run = () => {
      const bad = fail[`${name}:${call.op}`] ?? fail[name]
      if (bad === 'throw') throw new Error('network')
      if (bad) return { data: null, error: { code: bad, message: 'failed' } }
      const t = tables[name] ??= []
      if (call.op === 'insert') { t.push({ id: crypto.randomUUID(), created_at: new Date(Date.now() + t.length).toISOString(), ...patch }); return { data: null, error: null } }
      const rows = structuredClone(t.filter((r) => f.every((x) => x(r))))
      if (desc) rows.sort((a, b) => String(b[desc]).localeCompare(String(a[desc])))
      return { data: rows.slice(0, hi).map((r) => Object.fromEntries(call.cols.split(',').map((c) => [c, r[c]]))), error: null }
    }
    const q = { select(cols) { call.cols = cols; return q }, insert(p) { call.op = 'insert'; patch = p; return q },
      eq: (k, v) => keep('eq', k, (r) => r[k] === v), in: (k, v) => { call.inSize = v.length; return keep('in', k, (r) => v.includes(r[k])) },
      gte: (k, v) => { call.from = v; return keep('gte', k, (r) => r[k] >= v) },
      order(k, o) { desc = o && o.ascending === false ? k : null; call.order = `${k}:${desc ? 'desc' : 'asc'}`; return q }, limit(n) { hi = n; call.limit = n; return q },
      then(a, b) { return Promise.resolve().then(run).then(a, b) } }
    return q
  } }
}

const T = 'crm_today_feedback', KEPT = 'crm_today_snapshot'
// A card as todaysFive returns it, as far as the route reads it.
const pick = (n, over = {}) => ({ id: uuid(n), leadKey: `invented-${n}`, rank: n * 3, days: 34, action: 'call_owner', facts: { saleWindow: 'in_window', proof: 'owner_and_address', value: 'sound' }, ...over })
const stored = (n, verdict, over = {}) => ({ id: uuid(7000 + n), recorded_by: 'patrick', created_at: new Date(Date.now() - 3600e3).toISOString(), day: TODAY, lead_id: uuid(n), pipeline_lead_key: `invented-${n}`,
  verdict, reason: verdict === 'wrong' ? 'bad_value' : null, note: '', card_position: n, lead_rank: n * 3, ranked_day: TODAY, days_to_sale: 34, sale_window: 'in_window', proof: 'owner_and_address',
  value_flag: 'sound', next_action: 'call_owner', ...over })

// `kept`: today's kept list (today-snapshot.ts), as rows of its table. `gate`: what the call gate answers for one lead, or 'throw'.
function site({ rows = [], picks = [pick(1), pick(2), pick(3)], fail = {}, list, kept = [], gate = { ok: true, canCall: true } } = {}) {
  const db = fakeDb({ [T]: rows, [KEPT]: kept }, fail), asked = [], gated = []
  const s = { ...base, '@/lib/supabase-admin': { supabaseAdmin: db },
    '@/lib/autopilot-server': { todaysFive: async (now, opts) => { asked.push([...(opts?.setAside ?? [])]); return list ?? { ok: true, day: dayAgo(1), today: TODAY, picks: picks.filter((p) => !opts?.setAside?.has(p.id)), aside: [] } },
      callGate: async (id) => { gated.push(id); if (gate === 'throw') throw new Error('The call and do-not-call checks could not be read'); return gate } } }
  s['@/lib/today-snapshot-server'] = load('src/lib/today-snapshot-server.ts', s)
  s['@/lib/session-signing'] = load('src/lib/session-signing.ts')
  s['@/lib/public-form-guard'] = load('src/lib/public-form-guard.ts', s)
  s['@/lib/admin-session'] = load('src/lib/admin-session.ts', s)
  s['@/lib/today-feedback-server'] = load('src/lib/today-feedback-server.ts', s)
  const admin = `falco_admin_session=${s['@/lib/session-signing'].signSessionPayload({ kind: 'admin', nonce: 'x', exp: Math.floor(Date.now() / 1000) + 600 })}`
  const post = async (body, { cookie = admin, origin = 'https://falco.llc', raw } = {}) => {
    const res = await load('src/app/api/crm/today-feedback/route.ts', s).POST(new NextRequest('https://falco.llc/api/crm/today-feedback',
      { method: 'POST', headers: { origin, ...(cookie ? { cookie } : {}) }, body: raw ?? JSON.stringify(body) }))
    return { status: res.status, json: await res.json() }
  }
  return { db, s, post, asked, gated, saved: () => db.tables[T], server: s['@/lib/today-feedback-server'] }
}
const tap = (n, verdict = 'worked', over = {}) => ({ lead_id: uuid(n), verdict, ...(verdict === 'wrong' ? { reason: 'bad_value' } : {}), ...over })

test('the route refuses without the CRM session before it reads the body, the list or the database', async () => {
  const e = site()
  assert.equal((await e.post(tap(1), { cookie: null })).status, 401)
  assert.equal((await e.post(tap(1), { cookie: 'falco_admin_session=forged.value' })).status, 401)
  assert.equal((await e.post(tap(1), { origin: 'https://elsewhere.example' })).status, 401, 'another site cannot post with the cookie')
  assert.equal((await e.post(null, { cookie: null, raw: '{not json' })).status, 401, 'the session comes before the body')
  assert.equal(e.db.calls.length, 0); assert.deepEqual(e.asked, []); assert.deepEqual(e.saved(), [])
  const src = fs.readFileSync('src/app/api/crm/today-feedback/route.ts', 'utf8')
  assert.ok(src.indexOf('getAdminSession(req)') < src.indexOf('req.json()'), 'the session check comes first')
  assert.equal((await e.post(null, { raw: '{not json' })).status, 400)
  assert.deepEqual(Object.keys(load('src/app/api/crm/today-feedback/route.ts', e.s)).sort(), ['POST', 'dynamic'], 'no GET, PUT or DELETE')
})

test('the route refuses bad input before it touches the database or works out the list', async () => {
  const e = site()
  for (const [body, error] of [[tap(1, 'great'), /Pick a verdict/], [{ lead_id: uuid(1), verdict: 'wrong' }, /Pick why/], [tap(1, 'worked', { reason: 'other' }), /only with Wrong pick/],
    [tap(1, 'worked', { note: 'x'.repeat(281) }), /under 280/], [{ lead_id: 'invented-1', verdict: 'worked' }, /Invalid lead id/], [tap(1, 'worked', { card_position: 1 }), /Invalid request/],
    [tap(1, 'worked', { day: '2026-01-01' }), /Invalid request/], [[tap(1)], /Invalid request/]]) {
    const r = await e.post(body)
    assert.equal(r.status, 400); assert.match(r.json.error, error)
  }
  assert.equal(e.db.calls.length, 0); assert.deepEqual(e.asked, [])
})

test('a lead that is not on today\'s list is refused, and so is every lead when the list cannot be checked', async () => {
  const e = site()
  const r = await e.post(tap(9))
  assert.equal(r.status, 409); assert.match(r.json.error, /not on today's list/)
  assert.deepEqual(e.saved(), [])
  // A verdict on that lead from an earlier day does not put it on today's list.
  const old = site({ rows: [stored(9, 'worked', { day: dayAgo(1) })] })
  assert.equal((await old.post(tap(9))).status, 409); assert.equal(old.saved().length, 1)
  const down = site({ list: { ok: false, error: 'The lead records could not be read.' } })
  const d = await down.post(tap(1))
  assert.equal(d.status, 503); assert.match(d.json.error, /could not be checked right now, so nothing was saved/)
  assert.deepEqual(down.saved(), []); assert.equal(down.db.calls.some((c) => c.op === 'insert'), false)
})

test('a good tap saves one row with the day, the operator, the key and the card as the server worked it out', async () => {
  const e = site({ picks: [pick(1), pick(2, { rank: 40, days: null, action: 'confirm_owner', facts: { saleWindow: 'none', proof: 'neither', value: 'flagged' } }), pick(3)] })
  const r = await e.post(tap(2, 'wrong', { reason: 'wrong_record', note: ' two houses on one record ' }))
  assert.equal(r.status, 200); assert.deepEqual(r.json, { ok: true, recorded: { verdict: 'wrong', reason: 'wrong_record', note: 'two houses on one record' } })
  assert.equal((await e.post(tap(1))).status, 200)
  const rows = e.saved().map(({ id, created_at, ...row }) => row)
  assert.deepEqual(rows, [
    { recorded_by: 'patrick', day: TODAY, lead_id: uuid(2), pipeline_lead_key: 'invented-2', verdict: 'wrong', reason: 'wrong_record', note: 'two houses on one record', card_position: 2, lead_rank: 40,
      ranked_day: dayAgo(1), days_to_sale: null, sale_window: 'none', proof: 'neither', value_flag: 'flagged', next_action: 'confirm_owner' },
    { recorded_by: 'patrick', day: TODAY, lead_id: uuid(1), pipeline_lead_key: 'invented-1', verdict: 'worked', reason: null, note: '', card_position: 1, lead_rank: 3,
      ranked_day: dayAgo(1), days_to_sale: 34, sale_window: 'in_window', proof: 'owner_and_address', value_flag: 'sound', next_action: 'call_owner' }])
  // The second tap worked the list out with the first lead set aside, as the page would.
  assert.deepEqual(e.asked, [[], [uuid(2)]])
  // Reads are by day, newest first and capped; the only write is an insert into this one table.
  // The kept list is looked for first, by its day; there is none here, so the list was worked out.
  assert.deepEqual([...new Set(e.db.calls.map((c) => `${c.name}:${c.op}:${c.filters.join()}:${c.order ?? ''}:${c.limit ?? ''}`))].sort(),
    [`${T}:insert:::`, `${T}:select:eq:day:created_at:desc:200`, `${KEPT}:select:eq:day::1`])
  assert.deepEqual(e.gated, [])
})

test('a changed mind is a new row that keeps the card as it first stood, without working the list out again', async () => {
  // Lead 2 was marked wrong earlier today, so it is no longer among the picks. It can still be changed.
  const e = site({ rows: [stored(2, 'worked', { created_at: new Date(Date.now() - 7200e3).toISOString() }), stored(2, 'wrong', { card_position: 2, lead_rank: 40, sale_window: 'later', days_to_sale: 75 })], picks: [pick(1), pick(3)] })
  const r = await e.post(tap(2, 'no_time', { note: 'ran out of day' }))
  assert.equal(r.status, 200)
  assert.deepEqual(e.asked, [], 'the earlier verdict already proved it was on today\'s list')
  assert.equal(e.saved().length, 3)
  const { id, created_at, ...row } = e.saved()[2]
  assert.deepEqual(row, { recorded_by: 'patrick', day: TODAY, lead_id: uuid(2), pipeline_lead_key: 'invented-2', verdict: 'no_time', reason: null, note: 'ran out of day', card_position: 2, lead_rank: 40,
    ranked_day: TODAY, days_to_sale: 75, sale_window: 'later', proof: 'owner_and_address', value_flag: 'sound', next_action: 'call_owner' })
  assert.deepEqual(e.saved().slice(0, 2).map((x) => x.verdict), ['worked', 'wrong'], 'the earlier rows are untouched')
  assert.equal(e.db.calls.some((c) => !['select', 'insert'].includes(c.op)), false)
})

// A kept candidate as today-snapshot.ts keeps it, as far as the route reads it.
const keptLead = (n, over = {}, d = {}) => ({ facts: { id: uuid(n), rank: n * 3, houseKey: `${n} invented way||davidson`, fitLabel: 'Foreclosure', distressType: 'PRE_FORECLOSURE', saleDate: dayAgo(-34),
  status: null, lastWorkedAt: null, followUpAt: null }, detail: { rejected: false, hold: null, research: false, elapsed: false, owner: 'county', addressConfirmed: true, saleDoubt: null,
  value: { low: 280000, high: 310000, best: 295000, sources: 2, check: false, reason: 'x' }, loanOnFile: true, hasPhone: true, routed: null, ...d }, leadKey: `kept-key-${n}`, houseKeys: [`kept-key-${n}`], listSaleDate: null,
  address: `${n} Invented Way`, owner: 'SAMPLE PAT', county: 'davidson', money: { value: 'v', equity: 'e' }, kin: [], ...over })
const keptRows = (pool, over = {}) => [snap.toRow({ day: TODAY, rankedDay: dayAgo(2), computedAt: new Date().toISOString(), ranked: 400, pool, passed: {}, notes: [], ...over })]
const SEVEN = () => [keptLead(1), keptLead(2, { facts: { ...keptLead(2).facts, rank: 40, saleDate: null } }, { owner: 'notice', addressConfirmed: false, value: { low: null, high: null, best: null, sources: 0, check: false, reason: '' } }),
  ...[3, 4, 5, 6, 7].map((n) => keptLead(n))]

test('with a kept list the route checks the lead against it, takes the card from it, and does not work the list out', async () => {
  const e = site({ kept: keptRows(SEVEN()), picks: [] })
  assert.equal((await e.post(tap(2, 'wrong', { reason: 'wrong_record' }))).status, 200)
  assert.equal((await e.post(tap(1))).status, 200)
  assert.deepEqual(e.asked, [], 'the list is not worked out')
  assert.deepEqual(e.gated, [uuid(1)], 'the gate is asked only where the action turns on it')
  assert.deepEqual(e.saved().map(({ id, created_at, ...row }) => row), [
    { recorded_by: 'patrick', day: TODAY, lead_id: uuid(2), pipeline_lead_key: 'kept-key-2', verdict: 'wrong', reason: 'wrong_record', note: '', card_position: 2, lead_rank: 40,
      ranked_day: dayAgo(2), days_to_sale: null, sale_window: 'none', proof: 'neither', value_flag: 'none', next_action: 'confirm_owner' },
    { recorded_by: 'patrick', day: TODAY, lead_id: uuid(1), pipeline_lead_key: 'kept-key-1', verdict: 'worked', reason: null, note: '', card_position: 1, lead_rank: 3,
      ranked_day: dayAgo(2), days_to_sale: 34, sale_window: 'in_window', proof: 'owner_and_address', value_flag: 'sound', next_action: 'call_owner' }])
  // One small read of the kept list per first verdict, by its day.
  assert.deepEqual(e.db.calls.filter((c) => c.name === KEPT).map((c) => `${c.op}:${c.filters.join()}:${c.limit}`), ['select:eq:day:1', 'select:eq:day:1'])
  assert.doesNotMatch(e.db.calls.find((c) => c.name === KEPT).cols, /\*/)
  // A lead that is not among today's kept candidates is refused, and the list is still not worked out.
  const r = await e.post(tap(9))
  assert.equal(r.status, 409); assert.match(r.json.error, /not on today's list/); assert.deepEqual(e.asked, []); assert.equal(e.saved().length, 2)
  // A list kept for another day is not today's.
  const other = site({ kept: keptRows(SEVEN(), { day: dayAgo(1) }) })
  assert.equal((await other.post(tap(7))).status, 409); assert.deepEqual(other.asked, [[]], 'no list for today: worked out as before')
})

test('from the kept list, "Call the owner" is recorded only on the call gate\'s yes, and a gate that cannot be read saves nothing', async () => {
  for (const [gate, action] of [[{ ok: true, canCall: true }, 'call_owner'], [{ ok: true, canCall: false }, 'route_firm'], [{ ok: false, reason: 'hold' }, 'route_firm'], [{ ok: false, reason: 'opt_out' }, 'route_firm']]) {
    const e = site({ kept: keptRows(SEVEN()), gate })
    assert.equal((await e.post(tap(3))).status, 200); assert.equal(e.saved()[0].next_action, action); assert.deepEqual(e.gated, [uuid(3)])
  }
  const down = site({ kept: keptRows(SEVEN()), gate: 'throw' }), d = await down.post(tap(3))
  assert.equal(d.status, 503); assert.match(d.json.error, /could not be checked right now, so nothing was saved/); assert.deepEqual(down.saved(), []); assert.deepEqual(down.asked, [])
  // A lead already with a firm: the action does not turn on the gate, so it is not asked.
  const routed = site({ kept: keptRows([keptLead(1, {}, { routed: { firmName: 'Invented Auction Co', outcome: null } })]), gate: 'throw' })
  assert.equal((await routed.post(tap(1))).status, 200); assert.equal(routed.saved()[0].next_action, 'follow_firm'); assert.deepEqual(routed.gated, [])
})

test('from the kept list, the place recorded skips today\'s wrong picks and is never past the fifth card', async () => {
  const e = site({ kept: keptRows(SEVEN()), rows: [stored(1, 'wrong'), stored(4, 'wrong'), stored(4, 'worked', { created_at: new Date(Date.now() - 7200e3).toISOString() }), stored(5, 'no_time')] })
  for (const [n, place] of [[3, 2], [6, 4], [7, 5]]) {
    assert.equal((await e.post(tap(n))).status, 200)
    assert.equal(e.saved().at(-1).card_position, place, `lead ${n}`)
  }
  const last = site({ kept: keptRows([...SEVEN(), keptLead(8), keptLead(9)]) })
  assert.equal((await last.post(tap(9))).status, 200); assert.equal(last.saved()[0].card_position, auto.MAX_PICKS)
  assert.deepEqual([...e.asked, ...last.asked], [])
})

test('no kept list, or one that cannot be read or was not written by this code: the list is worked out as before', async () => {
  for (const fail of ['42P01', 'PGRST205', '57014', 'throw']) {
    const e = site({ kept: keptRows(SEVEN()), fail: { [KEPT]: fail } })
    assert.equal((await e.post(tap(2))).status, 200, fail); assert.deepEqual(e.asked, [[]], fail)
    assert.equal(e.saved()[0].pipeline_lead_key, 'invented-2', 'the card comes from the list as worked out')
  }
  const odd = site({ kept: [{ ...keptRows(SEVEN())[0], shape: 0 }] })
  assert.equal((await odd.post(tap(2))).status, 200); assert.deepEqual(odd.asked, [[]])
})

test('before the migration the route says not available yet, and other failures do not leak a database message', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const e = site({ fail: { [T]: code } }), r = await e.post(tap(1))
    assert.equal(r.status, 503); assert.match(r.json.error, /not available yet\. Their database migration has not been applied/)
    assert.deepEqual(e.asked, [], 'the list is not worked out for a table that is not there')
    assert.equal((await site({ fail: { [`${T}:insert`]: code } }).post(tap(1))).status, 503)
  }
  for (const fail of [{ [T]: '57014' }, { [T]: 'throw' }, { [`${T}:insert`]: '23514' }, { [`${T}:insert`]: 'throw' }]) {
    const r = await site({ fail }).post(tap(1))
    assert.equal(r.status, 500); assert.doesNotMatch(r.json.error, /failed|57014|23514|network/)
  }
})

test('the reads: the last 30 Central days in one capped read, and verdicts by lead key in chunks; a failed read is never an empty list', async () => {
  const rows = [stored(1, 'worked'), stored(2, 'wrong', { day: dayAgo(29) }), stored(3, 'worked', { day: dayAgo(30) }), stored(4, 'no_time', { day: dayAgo(3), note: 'later' })]
  const e = site({ rows })
  const recent = await e.server.recentFeedback()
  assert.equal(recent.state, 'ok'); assert.equal(recent.capped, false)
  assert.deepEqual(recent.rows.map((r) => r.leadId).sort(), [uuid(1), uuid(2), uuid(4)], 'day 30 back is outside the window')
  assert.deepEqual(recent.rows.find((r) => r.leadId === uuid(4)), { leadId: uuid(4), leadKey: 'invented-4', day: dayAgo(3), verdict: 'no_time', reason: null, note: 'later', position: 4, createdAt: rows[3].created_at })
  const call = e.db.calls[0]
  assert.deepEqual([call.filters, call.order, call.limit, call.from], [['gte:day'], 'created_at:desc', 1000, dayAgo(29)])
  assert.doesNotMatch(call.cols, /recorded_by|\*/)

  const keys = Array.from({ length: 170 }, (_, i) => `invented-${i + 1}`)
  const by = site({ rows })
  const found = await by.server.feedbackByLeadKey([...keys, 'invented-1', '', null])
  assert.equal(found.state, 'ok'); assert.equal(found.rows.length, 4)
  assert.deepEqual(by.db.calls.map((c) => [c.filters.join(), c.inSize, c.limit]), [['in:pipeline_lead_key', 80, 1000], ['in:pipeline_lead_key', 80, 1000], ['in:pipeline_lead_key', 10, 1000]])
  const none = site({ rows })
  assert.deepEqual(await none.server.feedbackByLeadKey([]), { state: 'ok', rows: [], capped: false }); assert.equal(none.db.calls.length, 0)

  for (const [fail, state] of [['42P01', 'missing'], ['PGRST205', 'missing'], ['57014', 'down'], ['throw', 'down']]) {
    assert.deepEqual(await site({ fail: { [T]: fail } }).server.recentFeedback(), { state }, fail)
    assert.deepEqual(await site({ fail: { [T]: fail } }).server.feedbackByLeadKey(['invented-1']), { state }, fail)
  }
  const full = await site({ rows: Array.from({ length: 1000 }, (_, i) => stored(1, 'worked', { id: uuid(i) })) }).server.recentFeedback()
  assert.equal(full.capped, true, 'a full page says its counts may be short')
})

test('nothing in this build sends, dials, edits or deletes; a verdict reaches the selection only as today\'s wrong picks', () => {
  const files = ['src/lib/today-feedback.ts', 'src/lib/today-feedback-server.ts', 'src/app/api/crm/today-feedback/route.ts', 'src/app/crm/(app)/today/feedback.tsx', 'src/app/crm/(app)/today/page.tsx']
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(code, /resend|sendEmail|twilio|sendSms|\.update\(|\.upsert\(|\.delete\(|\.rpc\(|\u2014|\u2013|href=\{?[`"'](tel|sms|mailto):/i, file)
    assert.doesNotMatch(code.replace(/^\s*\/\/.*$/gm, ''), /commission|premium|\bfee\b|\bsplit\b/i, file)
  }
  // One insert and one fetch in the whole build.
  assert.equal(files.filter((f) => /\.insert\(/.test(fs.readFileSync(f, 'utf8'))).join(), 'src/lib/today-feedback-server.ts')
  assert.equal(files.filter((f) => /fetch\(/.test(fs.readFileSync(f, 'utf8'))).join(), 'src/app/crm/(app)/today/feedback.tsx')
  assert.match(fs.readFileSync('src/app/crm/(app)/today/feedback.tsx', 'utf8'), /fetch\("\/api\/crm\/today-feedback", \{ method: "POST"/)
  // The rules and the reads behind the list never read the verdict table or its modules.
  for (const file of ['src/lib/autopilot.ts', 'src/lib/autopilot-server.ts', 'src/lib/crm-data.ts', 'src/lib/crm-call-target.ts', 'src/lib/house-opt-outs.ts', 'src/lib/lead-contact.ts'])
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /crm_today_feedback|today-feedback-server|from "@\/lib\/today-feedback"/, file)
  const users = fs.readdirSync('src', { recursive: true }).map((f) => `src/${String(f).replace(/\\/g, '/')}`).filter((f) => /\.tsx?$/.test(f) && /crm_today_feedback|today-feedback-server/.test(fs.readFileSync(f, 'utf8')))
  assert.deepEqual(users.sort(), ['src/app/api/crm/today-feedback/route.ts', 'src/app/crm/(app)/today/page.tsx', 'src/lib/today-feedback-server.ts', 'src/lib/today-feedback.ts'])
  assert.doesNotMatch(fs.readFileSync('vercel.json', 'utf8'), /today-feedback/)
})

test('the migration is additive, service role only, append-only, and its lists are the lists in the code', () => {
  const sql = fs.readFileSync('supabase/migrations/20261228000100_today_feedback.sql', 'utf8').replace(/\r\n/g, '\n')
  const code = sql.replace(/^--.*$/gm, '')
  assert.doesNotMatch(code, /drop |alter table public\.(?!crm_today_feedback)|\btruncate\b|delete from|create policy|create or replace|references/i)
  assert.equal(code.match(/create table if not exists/g).length, 1)
  assert.equal(code.match(/create index if not exists/g).length, 2)
  assert.match(code, /alter table public\.crm_today_feedback enable row level security;\s*revoke all on public\.crm_today_feedback from public, anon, authenticated, service_role;\s*grant select, insert on public\.crm_today_feedback to service_role;/)
  assert.match(sql, /-- Re-runnable\. Rollback:\n--   drop table if exists public\.crm_today_feedback;/)
  assert.doesNotMatch(sql, /crm_visible_opportunities|promote_staged_lead|lead_quality_reasons|refresh_lead_quality/)
  const list = (column) => code.match(new RegExp(`${column} in\\s*\\(([^)]+)\\)`))[1].split(',').map((x) => x.trim().replace(/'/g, ''))
  assert.deepEqual(list('verdict'), lib.VERDICTS)
  assert.deepEqual(list('reason'), lib.WRONG_REASONS)
  assert.deepEqual(list('sale_window'), [...auto.SALE_WINDOWS])
  assert.deepEqual(list('proof'), [...auto.PROOF_LEVELS])
  assert.deepEqual(list('value_flag'), [...auto.VALUE_FLAGS])
  assert.deepEqual(list('next_action'), Object.keys(auto.ACTION_LABEL))
  assert.match(code, new RegExp(`length\\(note\\) <= ${lib.NOTE_MAX}\\)`))
  assert.match(code, new RegExp(`card_position between 1 and ${auto.MAX_PICKS}\\)`))
})
