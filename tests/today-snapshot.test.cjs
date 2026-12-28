// The kept list behind Today's five: worked out once a day, read back on later
// loads, and never a reason to show a lead. Every person, address and id here
// is invented.   node --test tests/today-snapshot.test.cjs
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const plain = (v) => JSON.parse(JSON.stringify(v))
const NOW = new Date('2026-12-26T15:00:00Z'), TODAY = '2026-12-26'
const day = (n) => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
const ago = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString()
const T = 'crm_today_snapshot'

// ---- The site's own modules over the safety check's in-memory database ------

const compiled = new Map()
/** A fresh copy of the site's modules. `cache` stands in for React's: one answer per request, forgotten when `request()` is called. */
function site() {
  const modules = new Map()
  let epoch = 0
  const cache = (f) => { let at = -1, memo = new Map(); return (...a) => { if (at !== epoch) { at = epoch; memo = new Map() } const k = JSON.stringify(a); if (!memo.has(k)) memo.set(k, f(...a)); return memo.get(k) } }
  const real = { rpc: () => { throw Error('real database call') }, from: () => { throw Error('real database read') } }
  const outside = { 'server-only': {}, react: { cache }, '@supabase/supabase-js': { createClient: () => real }, '@/lib/auction-firms': { AUCTION_FIRMS: [] } }
  const get = (id) => {
    if (id in outside) return outside[id]
    if (!id.startsWith('@/')) return require(id)
    if (modules.has(id)) return modules.get(id).exports
    const base = `src/${id.slice(2)}`, file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => fs.existsSync(f))
    if (!file) throw Error(`cannot load ${id}`)
    if (!compiled.has(file)) compiled.set(file, new vm.Script(`(function (module, exports, require, process, console, fetch) {${ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText}\n})`, { filename: file }))
    const m = { exports: {} }
    modules.set(id, m)
    compiled.get(file).runInThisContext()(m, m.exports, get, { cwd: () => process.cwd(), env: { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' } }, { error() {}, warn() {}, log() {}, info() {} }, () => { throw Error('network') })
    return m.exports
  }
  get.request = () => { epoch++ }
  return get
}

const SALE = day(20), PRINTED = new Date(SALE + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
// Seven leads that clear every check, in this order, and one that never does.
const NAMES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'neverListed']
const idOf = (name) => `00000000-0000-4000-8000-${String(NAMES.indexOf(name) + 1).padStart(12, '0')}`
const nameOf = (id) => NAMES.find((name) => idOf(name) === id) ?? id
const names = (list) => list.map((p) => nameOf(p.id))
/** `change`: name -> { staged, live, flow, logged, texted, drip } laid over a clean lead. `extra`: more clean leads, to fill the pool. */
function tables(change = {}, { rankedOn = TODAY, extra = 0 } = {}) {
  const all = [...NAMES, ...Array.from({ length: extra }, (_, i) => `extra${i}`)]
  const id = (name) => (NAMES.includes(name) ? idOf(name) : `00000000-0000-4000-9000-${String(all.indexOf(name)).padStart(12, '0')}`)
  const of = (name) => ({ ...(name === 'neverListed' ? { staged: { staging_status: 'rejected' } } : {}), ...(change[name] ?? {}) })
  const base = (name) => {
    const i = all.indexOf(name), street = `${200 + i} Invented Way`
    const raw = { body: `Default by Pat Sample under the deed of trust. The property known as ${street} will be sold at public auction on ${PRINTED} at the courthouse door.`,
      structured: { borrower: 'Pat Sample' }, metro_parcel: { owner: 'SAMPLE PAT', total_appraisal: 300000, checked_on: day(-5) } }
    return { pipeline_lead_key: `kept-${name}`, bot_source: 'nashville_ledger', distress_type: 'PRE_FORECLOSURE', county: 'davidson', property_address: `${street}, Testville, TN 37000`,
      full_name: 'Pat Sample', owner_name_records: 'SAMPLE PAT', phone: `615555${String(1000 + i)}`, alternate_phones: [], email: null, property_value: 300000, property_value_source: 'metro_parcel',
      mortgage_balance: 120000, trustee_sale_date: SALE, phone_metadata: {}, raw_payload: raw, staged_at: ago(9), ...(of(name).staged ?? {}) }
  }
  const each = (pick) => all.flatMap((name) => { const r = pick(of(name), name); return r ? [r] : [] })
  return {
    homeowner_requests_staging: each((c, name) => (c.gone ? null : { mackie_notice_hold: null, herald_elapsed_sale_date: null, staging_status: 'pending', parcel_key: null, ...base(name), id: id(name) })),
    homeowner_requests: each((c, name) => ({ ...base(name), id: `live-${name}`, source: 'bot', sale_date_last_seen_at: ago(1), ...(c.live ?? {}) })),
    lead_opportunities: [{ captured_on: rankedOn }],
    crm_visible_opportunities: each((c, name) => { const b = base(name); return { captured_on: rankedOn, rank: all.indexOf(name) + 1, staging_id: id(name), bot_source: b.bot_source, distress_type: b.distress_type,
      county: b.county, property_address: b.property_address, owner_name: b.full_name, property_value: 300000, expected_fee: 0, fit_label: 'Foreclosure', score: 1, sale_date: SALE, contact: null } }),
    dialer_lead_workflow: each((c, name) => ({ listing_slug: `kept-${name}`, status: 'new', next_action_at: null, last_contact_at: null, ...(c.flow ?? {}) })),
    dialer_activities: each((c, name) => (c.logged ? { id: name, listing_slug: `kept-${name}`, outcome: c.logged, channel: 'call', notes: '', occurred_at: ago(0.01) } : null)),
    sms_messages: each((c, name) => (c.texted ? { id: name, direction: 'in', from_phone: `+1${base(name).phone}`, body: c.texted } : null)),
    sms_outreach_state: each((c, name) => (c.drip ? { listing_slug: `kept-${name}`, status: c.drip } : null)),
    lead_partner_routings: [], lead_field_provenance: [], sale_date_events: [],
  }
}

/** The kept-list table, which the stand-in database does not have. `kept.fail`: an error code for every call on it, or
 *  'throw'; `kept.failWrite` for the writes only. */
function keptTable(kept) {
  const f = []; let op = 'select', patch = null, hi = Infinity
  const run = () => {
    const bad = kept.fail ?? (op !== 'select' ? kept.failWrite : null)
    if (bad === 'throw') throw new Error('network')
    if (bad) return { data: null, error: { code: bad, message: 'failed' } }
    if (op === 'upsert') { kept.upserts++; kept.rows = [...kept.rows.filter((r) => r.day !== patch.day), plain(patch)]; return { data: null, error: null } }
    if (op === 'delete') { kept.deletes.push(f.map((x) => x.text).join()); kept.rows = kept.rows.filter((r) => !f.every((x) => x.test(r))); return { data: null, error: null } }
    return { data: plain(kept.rows.filter((r) => f.every((x) => x.test(r))).slice(0, hi)), error: null }
  }
  const q = { select: () => q, upsert: (row, o) => { assert.deepEqual(o, { onConflict: 'day' }); op = 'upsert'; patch = row; return q }, delete: () => { op = 'delete'; return q },
    eq: (k, v) => { f.push({ text: `eq:${k}:${v}`, test: (r) => r[k] === v }); return q }, lt: (k, v) => { f.push({ text: `lt:${k}:${v}`, test: (r) => r[k] < v }); return q },
    limit: (n) => { hi = n; return q }, then: (a, b) => Promise.resolve().then(run).then(a, b) }
  return q
}

/** One server: the stand-in database, whose tables can be swapped between loads, plus the kept-list table. Every
 *  request is counted by table. */
function server(first = tables()) {
  const get = site(), calls = [], kept = { rows: [], fail: null, failWrite: null, upserts: 0, deletes: [] }
  let db = get('@/lib/gate-check-db').standInDatabase(first)
  const weight = { rows: 0, chars: 0 }
  // Counts what each answer carries. The stand-in's builder hands itself back from every filter, so the counter does too.
  const weighed = (q) => { const w = new Proxy(q, { get: (t, k) => {
    if (k === 'then') return (ok, no) => t.then((r) => { if (Array.isArray(r?.data)) { weight.rows += r.data.length; weight.chars += JSON.stringify(r.data).length } else if (r?.data) { weight.rows++; weight.chars += JSON.stringify(r.data).length } return ok(r) }, no)
    const v = t[k]
    return typeof v !== 'function' ? v : (...a) => { const out = v.apply(t, a); return out && typeof out.then === 'function' ? w : out }
  } }); return w }
  const client = { from: (name) => { calls.push(name); return weighed(name === T ? keptTable(kept) : db.client.from(name)) }, rpc: (...a) => db.client.rpc(...a) }
  const inside = (work) => get('@/lib/supabase-admin').withStandInDatabase(client, work)
  const load = async (opts) => {
    get.request()
    const before = calls.length, was = { ...weight }
    const result = plain(await inside(() => get('@/lib/autopilot-server').todaysFive(NOW, opts)))
    const made = calls.slice(before), by = {}
    for (const name of made) by[name] = (by[name] ?? 0) + 1
    return { result, reads: made.length, by, rows: weight.rows - was.rows, chars: weight.chars - was.chars, faults: [...db.faults] }
  }
  return { get, kept, load, inside, calls, swap: (next, failing = null) => { db = get('@/lib/gate-check-db').standInDatabase(next, failing) } }
}
// Tables only the slow part reads. (The call gate reads the ranked view too, one lead at a time, so that table does not tell the two apart.)
const SLOW = ['lead_field_provenance', 'sale_date_events']

// ---- The pure half ----------------------------------------------------------

const lib = (() => { const get = site(); return { snap: get('@/lib/today-snapshot'), auto: get('@/lib/autopilot') } })()
const value = { low: 280000, high: 310000, best: 295000, sources: 2, check: false, reason: '2 county figures within 10%' }
const detail = (over = {}) => ({ rejected: false, hold: null, research: false, elapsed: false, owner: 'county', addressConfirmed: true, saleDoubt: null, value, loanOnFile: true, hasPhone: true, routed: null, ...over })
const lead = (n, over = {}) => ({ facts: { id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, rank: n * 3, houseKey: `${n} invented way||davidson`, fitLabel: 'Foreclosure', distressType: 'PRE_FORECLOSURE',
  saleDate: day(34), status: null, lastWorkedAt: null, followUpAt: null }, detail: detail(), leadKey: `invented-${n}`, houseKeys: [`invented-${n}`], listSaleDate: day(34),
  address: `${n} Invented Way, Testville, TN 37000`, owner: 'SAMPLE PAT', county: 'davidson', money: { value: 'Value $295,000 from 2 sources, medium confidence', equity: 'Cannot tell. Weakest input: none' }, kin: [], ...over })
const list = (over = {}) => ({ day: TODAY, rankedDay: day(-1), computedAt: '2026-12-26T13:02:00.000Z', ranked: 412, pool: [lead(1), lead(2)], passed: { hold: 12, worked: 3 }, notes: ['a note'], ...over })

test('a kept list goes to a row and back unchanged, and a row this code did not write is no list at all', () => {
  const { snap } = lib, row = snap.toRow(list())
  assert.deepEqual(Object.keys(row).sort().join(), snap.SNAPSHOT_COLS.split(',').sort().join())
  assert.deepEqual(plain(snap.fromRow(plain(row))), list())
  assert.deepEqual(plain(snap.fromRow({ ...plain(row), day: '2026-12-26T00:00:00', ranked_day: '2026-12-25T00:00:00' })).day, TODAY)
  const bad = (change) => { const r = plain(row); change(r); return snap.fromRow(r) }
  for (const [label, change] of [
    ['an older shape', (r) => { r.shape = snap.SNAPSHOT_SHAPE - 1 }], ['a newer shape', (r) => { r.shape = snap.SNAPSHOT_SHAPE + 1 }], ['no day', (r) => { r.day = null }], ['no ranking day', (r) => { delete r.ranked_day }],
    ['a pool that is not a list', (r) => { r.pool = {} }], ['a lead with no id', (r) => { delete r.pool[0].facts.id }], ['a lead with no key', (r) => { r.pool[1].leadKey = '' }],
    ['house keys that leave out its own', (r) => { r.pool[0].houseKeys = ['someone-else'] }], ['no house keys', (r) => { r.pool[0].houseKeys = null }], ['no detail', (r) => { r.pool[0].detail = null }],
    ['a detail with no hold field', (r) => { delete r.pool[0].detail.hold }], ['no money line', (r) => { r.pool[0].money = { value: 'x' } }], ['kin that is not a list', (r) => { r.pool[0].kin = 'x' }],
    ['a reason that does not exist', (r) => { r.passed = { made_up: 2 } }], ['a count that is not a number', (r) => { r.passed = { hold: 'many' } }], ['notes that are not text', (r) => { r.notes = [5] }],
  ]) assert.equal(bad(change), null, label)
  for (const junk of [null, undefined, 'x', [], 5]) assert.equal(snap.fromRow(junk), null)
})

test('the passed-over counts, the day arithmetic and the in-memory store', async () => {
  const { snap } = lib
  const counts = snap.passedCounts([{ id: 'a', reason: 'hold' }, { id: 'b', reason: 'hold' }, { id: 'c', reason: 'worked' }])
  assert.deepEqual(plain(counts), { hold: 2, worked: 1 })
  assert.deepEqual(plain(lib.auto.tally(snap.passedFrom(counts))).map((t) => [t.reason, t.count]), [['hold', 2], ['worked', 1]])
  assert.deepEqual(snap.passedFrom({}), [])
  assert.equal(snap.dayBefore('2027-01-05', 14), '2026-12-22'); assert.equal(snap.SNAPSHOT_KEEP_DAYS, 14)
  const store = snap.memoryStore()
  assert.equal(await store.read(TODAY), null)
  await store.write(list())
  assert.deepEqual(plain(await store.read(TODAY)), list()); assert.equal(await store.read(day(1)), null); assert.equal(store.writes, 1)
})

// ---- The table's read and write ---------------------------------------------

test('the store reads one row by its day, replaces the day in one write, and trims rows older than fourteen days', async () => {
  const s = server(), store = s.get('@/lib/today-snapshot-server').databaseStore, row = (over) => plain(lib.snap.toRow(list(over)))
  s.kept.rows = [row({ day: day(-3) }), row({ day: day(-14) }), row({ day: day(-15) }), row({ day: day(-40) })]
  assert.equal(await s.inside(() => store.read(TODAY)), null)
  await s.inside(() => store.write(list()))
  await s.inside(() => store.write(list({ ranked: 500 })))
  assert.equal((await s.inside(() => store.read(TODAY))).ranked, 500, 'the second write replaced the first')
  assert.deepEqual(s.kept.rows.map((r) => r.day).sort(), [day(-14), day(-3), TODAY], 'fourteen days back stays, older goes')
  assert.deepEqual(s.kept.deletes, [`lt:day:${day(-14)}`, `lt:day:${day(-14)}`])
  assert.deepEqual([...new Set(s.calls)], [T], 'no other table is touched')
  // Nothing is shown and nothing is thrown when the table is missing or down.
  for (const fail of ['42P01', 'PGRST205', '57014', 'throw']) {
    s.kept.fail = fail
    assert.equal(await s.inside(() => store.read(TODAY)), null, fail)
    await s.inside(() => store.write(list()))
  }
  s.kept.fail = null
  s.kept.rows = [{ ...row(), shape: 0 }]
  assert.equal(await s.inside(() => store.read(TODAY)), null, 'a row from older code is not read as a list')
  const src = fs.readFileSync('src/lib/today-snapshot-server.ts', 'utf8')
  assert.equal(src.match(/\.from\(TABLE\)/g).length, 3, 'one read, one write, one trim')
  assert.doesNotMatch(src + fs.readFileSync('src/lib/today-snapshot.ts', 'utf8'), /\.rpc\(|\.insert\(|fetch\(|resend|twilio|\u2014|\u2013/i)
})

// ---- The page's reads, with and without a kept list -------------------------

const FIVE = ['one', 'two', 'three', 'four', 'five']

test('the first load of the day works the list out and keeps it; later loads read it back and skip the slow reads', async (t) => {
  for (const extra of [0, 60]) {
    const fresh = await server(tables({}, { extra })).load({ store: null })
    const s = server(tables({}, { extra })), first = await s.load(), second = await s.load(), third = await s.load()
    for (const r of [fresh, first, second, third]) { assert.deepEqual(r.faults, []); assert.equal(r.result.ok, true); assert.deepEqual(names(r.result.picks), FIVE) }
    assert.deepEqual(first.result, fresh.result, 'keeping the list changes nothing on the page')
    assert.deepEqual(second.result, first.result, 'and neither does reading it back')
    assert.deepEqual(third.result, first.result)
    assert.equal(first.reads, fresh.reads + 3, 'one read that finds nothing, one write, one trim')
    assert.equal(s.kept.upserts, 1, 'worked out once'); assert.equal(s.kept.rows.length, 1)
    for (const r of [second, third]) {
      for (const table of SLOW) assert.equal(r.by[table], undefined, `${table} is not read from a kept list`)
      assert.equal(r.by[T], 1, 'one read of the kept list')
    }
    assert.equal(third.reads, second.reads)
    assert.ok(second.reads < fresh.reads, `${second.reads} < ${fresh.reads}`)
    // More than five are kept, in order, so a lead dropped later has a next one.
    const row = s.kept.rows[0], text = JSON.stringify(row)
    assert.deepEqual([row.day, row.ranked_day, row.shape, row.ranked_count, row.computed_at], [TODAY, TODAY, 1, 8 + extra, NOW.toISOString()])
    assert.equal(row.pool.length, extra ? 39 : 7, 'everyone who cleared among the forty looked at')
    assert.deepEqual(row.pool.slice(0, 7).map((l) => nameOf(l.facts.id)), NAMES.slice(0, 7))
    assert.deepEqual(row.passed, extra ? { rejected: 1, not_reached: 28 } : { rejected: 1 })
    // Small, and no notice text, payload or phone number is copied into it.
    assert.ok(text.length < (extra ? 60_000 : 12_000), String(text.length))
    assert.doesNotMatch(text, /Default by|deed of trust|raw_payload|metro_parcel|615555|phone_metadata/)
    assert.ok(second.rows < fresh.rows && second.chars < fresh.chars, 'a later load reads fewer rows and less text')
    const cost = (r) => `${r.reads} requests, ${r.rows} rows, ${r.chars} characters`
    t.diagnostic(`${8 + extra} ranked leads. No kept list: ${cost(fresh)}. The load that keeps it: ${cost(first)}. Each later load: ${cost(second)}. Kept row: ${text.length} characters.`)
    // Where a later load's requests go. The call gate is still asked once for each lead shown, but it reads only that
    // lead's own record and ranked row itself: the ranking day, the ranked city cases, the do-not-call flags, the stop
    // texts and the opt-outs of the house are each read once for the leads shown, not once a lead. (Before that the
    // gate made 19 requests a lead, 95 of the 112 a later load made.)
    const [oneCard, twoCards] = [await s.load({ max: 1 }), await s.load({ max: 2 })], each = twoCards.reads - oneCard.reads
    assert.equal(each, 2, 'two requests for each lead shown: its record and its ranked row')
    assert.ok(second.reads <= 35, `a later load makes ${second.reads} requests`)
    assert.ok(fresh.reads <= 45, `a load with no kept list makes ${fresh.reads} requests`)
    // Read once a load, however many leads are shown: one opt-out search, one do-not-call history read, the ranking day and the ranked city cases.
    for (const r of [fresh, second, oneCard, twoCards]) assert.deepEqual([r.by.sms_outreach_state, r.by.lead_opportunities, r.by.sms_messages], [1, 2, 2], JSON.stringify(r.by))
    assert.equal(second.by.dialer_activities, 3, 'the call log, the opt-out search and the logged do-not-call requests')
    assert.equal(second.by.dialer_lead_workflow, 1, 'the gate does not read the workflow')
    t.diagnostic(`a later load: ${each} requests for each lead shown (${5 * each} for five) and ${second.reads - 5 * each} for everything else`)
    t.diagnostic(`no kept list, by table: ${JSON.stringify(fresh.by)}`)
    t.diagnostic(`later load, by table: ${JSON.stringify(second.by)}`)
  }
})

test('a newer nightly ranking replaces the kept list, and a list kept for another day is not used', async () => {
  const s = server(tables({}, { rankedOn: day(-1) }))
  assert.equal((await s.load()).result.day, day(-1))
  assert.equal((await s.load()).by.sale_date_events, undefined)
  assert.equal(s.kept.rows[0].ranked_day, day(-1))
  // The ranking is rebuilt overnight: two leads leave it.
  const next = tables({}, { rankedOn: TODAY })
  next.crm_visible_opportunities = next.crm_visible_opportunities.filter((r) => ![idOf('one'), idOf('three')].includes(r.staging_id))
  s.swap(next)
  const after = await s.load()
  assert.ok(after.by.sale_date_events > 0, 'worked out again')
  assert.deepEqual(names(after.result.picks), ['two', 'four', 'five', 'six', 'seven']); assert.equal(after.result.day, TODAY)
  assert.deepEqual([s.kept.upserts, s.kept.rows.length, s.kept.rows[0].ranked_day], [2, 1, TODAY], 'the day keeps one row')
  assert.equal((await s.load()).by.sale_date_events, undefined, 'and the new list is read back')
  // Yesterday's row is never today's list, whatever it holds.
  const stale = server()
  stale.kept.rows = [plain(lib.snap.toRow(list({ day: day(-1), rankedDay: TODAY })))]
  assert.deepEqual(names((await stale.load()).result.picks), FIVE)
  assert.deepEqual(stale.kept.rows.map((r) => r.day).sort(), [day(-1), TODAY])
  // When the ranking's day cannot be read, the kept list is not trusted.
  const blind = server()
  await blind.load()
  blind.swap(tables(), 'lead_opportunities')
  assert.equal((await blind.load()).result.ok, false)
})

const pilot = { version: 'pilot-review-1', lane: 'pre_foreclosure', route: 'research_hold' }
const LATER = {
  'flagged do not call': [{ live: { phone_metadata: { dnc: true } } }, 'opt_out'],
  'texted STOP': [{ texted: 'STOP' }, 'opt_out'],
  'opted out of texts': [{ drip: 'opted_out' }, 'opt_out'],
  'a logged do-not-call request': [{ logged: 'do_not_call' }, 'worked'],
  'a trustee notice hold': [{ staged: { mackie_notice_hold: 'stale_notice' } }, 'hold'],
  'a probate contact hold': [{ staged: { raw_payload: { probate_review: { contact_hold: true } } } }, 'hold'],
  'a sale notice under review': [{ live: { phone_metadata: { trustee_notice_review: { reason: 'stale_notice' } } } }, 'hold'],
  'rejected': [{ staged: { staging_status: 'rejected' } }, 'rejected'],
  'put on research hold': [{ staged: { raw_payload: { pilot_review: pilot } } }, 'research'],
  'closed': [{ flow: { status: 'closed_lost' } }, 'closed'],
  'worked today': [{ logged: 'no_answer' }, 'worked'],
  'a follow-up date set ahead': [{ flow: { status: 'attempting_contact', next_action_at: day(5) + 'T16:00:00Z' } }, 'worked'],
  'a sale date now past': [{ staged: { trustee_sale_date: day(-2) } }, 'sale_passed'],
  'its record removed': [{ gone: true }, 'unchecked'],
  // Stricter than a fresh list, which would look the record up under its new key: the kept house keys no longer cover it.
  'its lead key changed': [{ staged: { pipeline_lead_key: 'kept-renamed' } }, 'unchecked', 'stricter'],
}
for (const [what, [change, reason, stricter]] of Object.entries(LATER)) test(`a lead kept this morning and since ${what} is dropped on the next load, and the next lead takes its place`, async () => {
  const s = server()
  assert.deepEqual(names((await s.load()).result.picks), FIVE)
  s.swap(tables({ two: change }))
  const after = await s.load()
  assert.deepEqual(after.faults, []); assert.equal(after.result.ok, true)
  assert.deepEqual(names(after.result.picks), ['one', 'three', 'four', 'five', 'six'])
  assert.deepEqual(Object.fromEntries(after.result.passedOver.map((p) => [p.reason, p.count])), { rejected: 1, lower: 1, ...(reason === 'rejected' ? { rejected: 2 } : { [reason]: 1 }) })
  // Read from the kept list, not worked out again.
  assert.equal(s.kept.upserts, 1); for (const table of SLOW) assert.equal(after.by[table], undefined, table)
  // And it is what a load with no kept list shows for the same records.
  const fresh = await server(tables({ two: change })).load({ store: null })
  if (!stricter) assert.deepEqual(names(after.result.picks), names(fresh.result.picks))
})

test('fewer than five still clear: fewer are shown from the kept list, never padded, and none at all is an empty list, not an error', async () => {
  const s = server(), held = { staged: { mackie_notice_hold: 'stale_notice' } }
  await s.load()
  s.swap(tables({ two: held, three: held, four: { live: { phone_metadata: { dnc: true } } }, five: { staged: { staging_status: 'rejected' } }, six: held }))
  const few = await s.load()
  assert.deepEqual(names(few.result.picks), ['one', 'seven'])
  assert.deepEqual(Object.fromEntries(few.result.passedOver.map((p) => [p.reason, p.count])), { opt_out: 1, hold: 3, rejected: 2 })
  s.swap(tables(Object.fromEntries(NAMES.map((name) => [name, held]))))
  const none = await s.load()
  assert.equal(none.result.ok, true); assert.deepEqual(none.result.picks, []); assert.deepEqual(none.result.aside, [])
  assert.equal(none.result.passedOver.find((p) => p.reason === 'hold').count, 7)
  assert.equal(s.kept.upserts, 1)
})

test('a wrong pick is set aside from the kept list after the same checks, and a held lead is not shown as set aside', async () => {
  const s = server()
  await s.load()
  const marked = await s.load({ setAside: new Set([idOf('two'), idOf('neverListed')]) })
  assert.deepEqual(names(marked.result.picks), ['one', 'three', 'four', 'five', 'six']); assert.deepEqual(names(marked.result.aside), ['two'])
  assert.equal(marked.result.passedOver.find((p) => p.reason === 'wrong_pick').count, 1)
  s.swap(tables({ two: { live: { phone_metadata: { dnc: true } } } }))
  const held = await s.load({ setAside: new Set([idOf('two')]) })
  assert.deepEqual(names(held.result.picks), ['one', 'three', 'four', 'five', 'six']); assert.deepEqual(held.result.aside, [])
  assert.equal(s.kept.upserts, 1)
})

test('"Call the owner" comes from the call gate on that load, never from the kept list', async () => {
  const s = server(), card = (r, name) => r.result.picks.find((p) => p.id === idOf(name))
  const first = await s.load()
  assert.equal(card(first, 'one').actionLabel, 'Call the owner'); assert.equal(card(first, 'one').canCall, true)
  s.swap(tables({ one: { staged: { phone: null } } }))
  const after = await s.load()
  assert.deepEqual([card(after, 'one').actionLabel, card(after, 'one').canCall], ['Route to a firm', false])
  assert.equal(card(after, 'two').actionLabel, 'Call the owner')
  for (const r of [first, after]) assert.ok(r.result.picks.every((p) => p.action !== 'call_owner' || p.canCall))
  // The other way round: kept with no phone, and one is on file by the next load.
  const other = server(tables({ one: { staged: { phone: null } } }))
  assert.equal(card(await other.load(), 'one').actionLabel, 'Route to a firm')
  other.swap(tables())
  assert.equal(card(await other.load(), 'one').actionLabel, 'Call the owner')
  // The kept row holds no answer from the gate.
  assert.doesNotMatch(JSON.stringify(s.kept.rows[0]), /canCall|call_owner|actionLabel/)
  // Handed to a firm since the list was kept: the next step is the firm, and the card says which.
  const handed = server()
  await handed.load()
  const withFirm = tables()
  withFirm.lead_partner_routings = [{ id: 'r1', staging_id: idOf('one'), firm_slug: 'invented-a', firm_name: 'Invented Auction Co', note: '', routed_by: 'patrick', routed_at: ago(0.1), outcome: null, outcome_note: '',
    outcome_by: null, outcome_at: null, respond_hours: 24, respond_by: null, pass_reason: null }]
  handed.swap(withFirm)
  const h = card(await handed.load(), 'one')
  assert.deepEqual([h.actionLabel, h.routed], ['Follow up with the firm', { firmName: 'Invented Auction Co', outcome: null }])
  // A sale date changed on the record shows on the card.
  const moved = server()
  await moved.load()
  moved.swap(tables({ one: { staged: { trustee_sale_date: day(31) } } }))
  const m = card(await moved.load(), 'one')
  assert.deepEqual([m.saleDate, m.days], [day(31), 31]); assert.match(m.reason, /^Sale in 31 days/)
})

test('a hold on another candidate at the same address holds the kept lead; a rejected one does not', async () => {
  const s = server()
  await s.load()
  s.kept.rows[0].pool[0].kin = [{ id: idOf('seven'), houseKeys: ['kept-seven'] }]
  assert.deepEqual(names((await s.load()).result.picks), FIVE)
  s.swap(tables({ seven: { staged: { mackie_notice_hold: 'stale_notice' } } }))
  const held = await s.load()
  assert.deepEqual(names(held.result.picks), ['two', 'three', 'four', 'five', 'six'])
  assert.equal(held.result.passedOver.find((p) => p.reason === 'hold').count, 1)
  s.swap(tables({ seven: { staged: { staging_status: 'rejected' } } }))
  assert.deepEqual(names((await s.load()).result.picks), FIVE)
})

test('two loads at the same moment leave one whole list', async () => {
  const s = server()
  const [a, b] = await Promise.all([s.load(), s.load()])
  assert.deepEqual(names(a.result.picks), FIVE); assert.deepEqual(a.result.picks, b.result.picks)
  assert.ok(s.kept.upserts >= 1 && s.kept.upserts <= 2); assert.equal(s.kept.rows.length, 1)
  assert.deepEqual(lib.snap.fromRow(plain(s.kept.rows[0])).pool.map((l) => nameOf(l.facts.id)), NAMES.slice(0, 7))
  const next = await s.load()
  assert.deepEqual(next.result.picks, a.result.picks); assert.equal(next.by.sale_date_events, undefined)
  // A slow load that writes an older ranking's list last does no harm: the next load sees the day does not match.
  s.kept.rows = [{ ...s.kept.rows[0], ranked_day: day(-1), pool: [] }]
  const healed = await s.load()
  assert.deepEqual(names(healed.result.picks), FIVE); assert.equal(s.kept.rows[0].ranked_day, TODAY)
})

test('before the migration, or when the kept list cannot be read or written, the page is worked out on the spot as before, with no error', async () => {
  const fresh = await server().load({ store: null })
  for (const fail of ['42P01', 'PGRST205', '57014', 'throw']) for (const which of ['fail', 'failWrite']) {
    const s = server()
    s.kept[which] = fail
    for (const r of [await s.load(), await s.load()]) {
      assert.deepEqual(r.result, fresh.result, `${which} ${fail}`); assert.deepEqual(r.faults, [])
      assert.ok(r.by.sale_date_events > 0, 'worked out again each time')
    }
    assert.deepEqual(s.kept.rows, [])
  }
  // A row that is not a list this code wrote is worked out again and replaced.
  const s = server()
  s.kept.rows = [{ ...plain(lib.snap.toRow(list())), pool: [{ facts: { id: idOf('neverListed') } }] }]
  assert.deepEqual((await s.load()).result, fresh.result)
  assert.equal(s.kept.rows[0].pool.length, 7)
})

test('with a kept list, a check that cannot be read is still "not available", never a shorter list', async () => {
  for (const table of ['homeowner_requests_staging', 'homeowner_requests', 'dialer_lead_workflow', 'dialer_activities', 'sms_messages', 'sms_outreach_state']) {
    const s = server()
    await s.load()
    s.swap(tables(), table)
    const r = await s.load()
    assert.equal(r.result.ok, false, table); assert.ok(r.result.error, table); assert.equal(r.result.picks, undefined, table)
    assert.equal(s.kept.upserts, 1, table)
  }
})

test('nothing kept can clear a lead: the checks run on every load, in the order a load with no kept list runs them', () => {
  const src = fs.readFileSync('src/lib/autopilot-server.ts', 'utf8').replace(/\r\n/g, '\n')
  const verify = src.slice(src.indexOf('const verify = async'), src.indexOf('const chosen = await pickVerified'))
  const order = ['await readNow(id)', 'if (live.why) return', 'if (await optedOut(id)) return', 'await prepare(id)', 'await callGate(id, gateReads)'].map((x) => verify.indexOf(x))
  assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), JSON.stringify(order))
  assert.match(src, /houseOptOuts\(/); assert.match(src, /leadTarget\(id, undefined, \{ getLead: leadOnly, \.\.\.reads \}\)/)
  // What the gate is handed is read by the gate's own functions, or by a search that can only find more; nothing is taken from the kept list.
  const shared = src.slice(src.indexOf('const gateReads: TargetReads'), src.indexOf('// The call gate has the last word'))
  for (const read of ['leadOnly(id)', 'rankedCodeCases', 'dncInputs(slug)', 'textedStop(phone)', 'houseRefusal(slug)']) assert.ok(shared.includes(read), read)
  assert.doesNotMatch(src.slice(src.indexOf('const prepare = async'), src.indexOf('// The call gate has the last word')), /kept\b|list\.pool|\.detail/)
  // The kept list is written and trimmed in one module, and only Today's five and its verdict route read it.
  const users = fs.readdirSync('src', { recursive: true }).map((f) => `src/${String(f).replace(/\\/g, '/')}`).filter((f) => /\.tsx?$/.test(f) && /crm_today_snapshot|today-snapshot-server/.test(fs.readFileSync(f, 'utf8')))
  assert.deepEqual(users.sort(), ['src/lib/autopilot-server.ts', 'src/lib/today-feedback-server.ts', 'src/lib/today-snapshot-server.ts', 'src/lib/today-snapshot.ts'])
  for (const file of ['src/lib/today-snapshot.ts', 'src/lib/today-snapshot-server.ts']) {
    const code = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(code.replace(/^\s*\/\/.*$/gm, ''), /commission|premium|\bfee\b|\bsplit\b|process\.env/i, file)
  }
  assert.doesNotMatch(fs.readFileSync('vercel.json', 'utf8'), /today|snapshot/i)
  assert.equal(fs.existsSync('.github/workflows') && fs.readdirSync('.github/workflows').some((f) => /snapshot/i.test(fs.readFileSync(`.github/workflows/${f}`, 'utf8'))), false)
})

test('the migration is one small additive table, service role only, with its rollback', () => {
  const sql = fs.readFileSync('supabase/migrations/20261229000100_today_snapshot.sql', 'utf8').replace(/\r\n/g, '\n')
  const code = sql.replace(/^--.*$/gm, '')
  assert.doesNotMatch(code, /drop |alter table public\.(?!crm_today_snapshot)|\btruncate\b|delete from|create policy|create or replace|references|create index/i)
  assert.equal(code.match(/create table if not exists/g).length, 1)
  assert.match(code, /day date primary key/)
  assert.match(code, /alter table public\.crm_today_snapshot enable row level security;\s*revoke all on public\.crm_today_snapshot from public, anon, authenticated, service_role;\s*grant select, insert, update, delete on public\.crm_today_snapshot to service_role;/)
  assert.match(sql, /-- Re-runnable\. Rollback:\n--   drop table if exists public\.crm_today_snapshot;/)
  assert.doesNotMatch(sql, /crm_visible_opportunities|promote_staged_lead|lead_quality_reasons|refresh_lead_quality|\u2014|\u2013/)
  assert.match(code, new RegExp(`jsonb_array_length\\(pool\\) <= ${lib.auto.POOL_SIZE}\\b`))
  assert.deepEqual(code.match(/^ {2}(\w+) /gm).map((c) => c.trim()).filter((c) => c !== 'check').sort(), lib.snap.SNAPSHOT_COLS.split(',').sort(), 'the columns are the ones the code reads and writes')
})
