const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const m = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/same-property.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: m, exports: m.exports, Set, Map, Math, Number, Boolean })
const { propertyKey, groupSameProperty, combineSameProperty, disagreements } = m.exports
const key = (a, c = 'shelby') => propertyKey(a, c)
const rec = (id, rank, over = {}) => ({ staging_id: id, rank, bot_source: 's', property_address: '4 Oak St', county: 'shelby', property_value: 200000, sale_date: null, ...over })
const row = (id, rank, over = {}) => ({ ...rec(id, rank), status: null, has_phone: false, ...over })

test('the same house written differently matches', () => {
  for (const [a, b] of [['4 Oak Street, Memphis, TN 38104', '4 OAK ST'], ['12 N. Main Street', '12 North Main St, Memphis'], ['9 Park Ave Apt 3', '9 Park Avenue, Unit 3, Memphis'],
    ['9 Park Ave #3', '9 Park Ave Apt 3'], ['77 Elm Cove Memphis TN', '77 Elm Cv'], ['5 Court Street', '5 Court St'], ['4 Oak St 38104', '4 Oak Street, Memphis'], ['1200 Old Highway 70 S, Nashville', '1200 Old Hwy 70 South'], ['1234 5th Ave A', '1234 5th Avenue Unit A, Nashville']]) assert.equal(key(a), key(b), `${a} / ${b}`)
  assert.equal(key('4 Oak St', 'Shelby County'), key('4 Oak St', 'shelby'))
})
test('different houses never match', () => {
  for (const [a, b] of [['4 Oak St', '4 Oak Dr'], ['4 Oak St', '14 Oak St'], ['12 N Main St', '12 S Main St'], ['9 Park Ave Apt 3', '9 Park Ave Apt 4'], ['9 Park Ave Apt 3', '9 Park Ave'],
    ['4 Main St E', '4 Main St W'], ['4 Oak Hill', '4 Oak'], ['1234 5th Ave A', '1234 5th Ave B'], ['1200 Old Hwy 70 N', '1200 Old Hwy 70 S'], ['1200 Old Hwy 70', '1200 Old Hwy 96'], ['1234 5th Ave A, Nashville', '1234 5th Ave'], ['6 Avenue A', '6 Avenue B']]) assert.notEqual(key(a), key(b), `${a} / ${b}`)
  assert.notEqual(key('4 Oak St', 'shelby'), key('4 Oak St', 'davidson'))
})
test('an address without a real house number is never grouped', () => {
  for (const a of [null, '', '0 Knight Drive', 'Oak Street', 'Map 12 Parcel 4', '4']) assert.equal(key(a), null, String(a))
})
// Invented parcel keys, in the stored form "<county>|<PARCEL>".
const ids = (groups, id) => [...(groups.get(id) ?? [])].map((m) => m.staging_id)
const lot = (id, rank, address, parcel = 'shelby|TEST0001', over = {}) => rec(id, rank, { property_address: address, parcel_key: parcel, ...over })
test('records on one parcel are one property when their addresses do not disagree', () => {
  // The address match alone misses each of these pairs.
  for (const [a, b] of [['4 Oak St', '4 Oak'], ['4 Oak St', '4 Oak Street North'], ['4 Oak St', '4 Elm Rd'], ['4 Oak St', 'Lot 9 Oak Subdivision'], ['4 Oak St', null], ['4 Oak St Apt 2', '4 Oak, Unit 2']]) {
    assert.deepEqual(ids(groupSameProperty([lot('b', 9, b), lot('a', 1, a)]), 'b'), ['a', 'b'], `${a} / ${b}`)
    assert.equal(groupSameProperty([lot('a', 1, a, null), lot('b', 9, b, null)]).size, 0, `${a} / ${b} without a parcel`)
    assert.equal(groupSameProperty([lot('a', 1, a), lot('b', 9, b, 'shelby|TEST0002')]).size, 0, `${a} / ${b} on two parcels`)
  }
  assert.deepEqual(ids(groupSameProperty([lot('a', 1, null), lot('b', 2, 'Oak Street')]), 'a'), ['a', 'b'], 'neither has a usable address')
  // A parcel joins address groups, so the row names every record.
  assert.deepEqual(ids(groupSameProperty([lot('a', 1, '4 Oak St'), rec('b', 2, { property_address: '4 OAK STREET' }), lot('c', 3, '4 Oak'), rec('d', 4, { property_address: '4 Oak' }), rec('e', 5, { property_address: '8 Elm St' })]), 'd'), ['a', 'b', 'c', 'd'])
})
test('two homes on one lot stay two rows, with or without the parcel', () => {
  for (const [a, b] of [['1234 5th Ave A', '1234 5th Ave B'], ['4 Oak St', '6 Oak St'], ['4 Oak St Apt 1', '4 Oak St Apt 2'], ['4 Oak St', '4 Oak St Unit B'], ['4 Oak St', '4A Oak St']])
    assert.equal(groupSameProperty([lot('a', 1, a), lot('b', 2, b)]).size, 0, `${a} / ${b}`)
  // A record with no address cannot say which home it is, and must not tie the two together.
  const two = groupSameProperty([lot('a', 1, '1234 5th Ave A'), lot('b', 2, '1234 5th Ave B'), lot('c', 3, null), lot('d', 4, 'Rear lot, 5th Ave')])
  assert.equal(two.size, 0)
  // Each home still collects its own records.
  const each = groupSameProperty([lot('a', 1, '1234 5th Ave A'), lot('b', 2, '1234 5th Ave B'), lot('c', 3, '1234 Fifth Avenue A'), lot('d', 4, '1234 5TH AVENUE UNIT B'), lot('e', 5, null)])
  assert.deepEqual([ids(each, 'a'), ids(each, 'b'), ids(each, 'e')], [['a', 'c'], ['b', 'd'], []])
  // With one home on the parcel, the record with no address is that home's.
  assert.deepEqual(ids(groupSameProperty([lot('a', 1, '4 Oak St'), lot('b', 2, '4 Oak Street'), lot('c', 3, null)]), 'c'), ['a', 'b', 'c'])
})
test('a pair becomes one row that borrows the date and the phone', () => {
  const groups = groupSameProperty([rec('b', 669, { sale_date: '2026-12-29' }), rec('a', 609), rec('c', 3, { property_address: '8 Elm St' })])
  const out = combineSameProperty([row('c', 3, { property_address: '8 Elm St' }), row('a', 609), row('b', 669, { sale_date: '2026-12-29' })], groups, new Map([['b', { slug: 'kb', has_phone: true }]]))
  assert.deepEqual([...out.map((r) => r.staging_id)], ['c', 'a'])
  assert.deepEqual([out[1].sale_date, out[1].has_phone, out[1].others.length, out[1].others[0].staging_id], ['2026-12-29', true, 1, 'b'])
  assert.equal(out[0].others, undefined)
})
test('the record being worked stays, in the place of the better rank', () => {
  const groups = groupSameProperty([rec('a', 1), rec('b', 9)])
  const out = combineSameProperty([row('a', 1), row('b', 9, { status: 'rpc_made' })], groups, new Map())
  assert.deepEqual([out.length, out[0].staging_id, out[0].others[0].staging_id], [1, 'b', 'a'])
})
test('a lone record in a filtered view still names its other record and keeps its own date', () => {
  const groups = groupSameProperty([rec('a', 1, { sale_date: '2027-01-02' }), rec('b', 9, { sale_date: '2027-01-07' })])
  const [only] = combineSameProperty([row('b', 9, { sale_date: '2027-01-07' })], groups, new Map())
  assert.deepEqual([only.staging_id, only.sale_date, only.others[0].staging_id], ['b', '2027-01-07', 'a'])
})
test('disagreements are said out loud; small differences and blanks are not', () => {
  const o = (over) => [{ ...rec('b', 2), has_phone: false, ...over }]
  assert.match(disagreements({ property_value: 813000, sale_date: null }, o({ property_value: 651800 }))[0], /different values/)
  assert.match(disagreements({ property_value: 200000, sale_date: '2027-01-07' }, o({ sale_date: '2027-01-14' }))[0], /different sale dates/)
  assert.equal(disagreements({ property_value: 205000, sale_date: null }, o({ sale_date: '2027-01-14' })).length, 0)
  assert.equal(disagreements({ property_value: null, sale_date: null }, o({})).length, 0)
})

test('an opt-out or a letter under either record holds for the house', async () => {
  const run = async ({ activities = [], staged = {}, closed = [], house = [] }) => {
    const seen = []
    const tables = { homeowner_requests_staging: [{ id: 'a' }, { id: 'b', ...staged }], homeowner_requests: [], dialer_activities: activities, dialer_lead_workflow: closed }
    const db = { from: (t) => { let rows = tables[t]; const q = { select: () => q, order: () => q, limit: () => q,
      in: (k, v) => { rows = rows.filter((r) => v.includes(r[k])); return q }, eq: (k, v) => { if (k === 'outcome' || k === 'status') rows = rows.filter((r) => r[k] === v); return q },
      like: () => { rows = rows.filter((r) => r.notes?.startsWith('Mail letter')); return q }, then: (ok) => ok({ data: rows, error: null }) }; return q } }
    const mod = { exports: {} }
    const stubs = { 'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: db },
      // The refusals of each house (a text to stop, a text opt-out), asked for both records' keys.
      '@/lib/house-opt-outs': { houseOptOuts: async (keys) => { assert.equal(keys.join(), 'ka,kb'); if (house === 'down') throw Error('down'); return new Map(house.map((k) => [k, 'refused'])) } },
      '@/lib/crm-data': { listLeads: async () => ({ rows: [{ staging_id: 'a', slug: 'ka', fit_label: 'Foreclosure', sale_date: null, status: null, others: [{ staging_id: 'b', slug: 'kb' }] }] }) },
      '@/lib/mail-letters': { buildLetter: (_, input) => { seen.push(input); return {} }, mailedTemplate: () => 'first' } }
    vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/mail-letters-server.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
      { module: mod, exports: mod.exports, require: (id) => { if (id in stubs) return stubs[id]; throw Error(id) }, process: { env: {} } })
    const { rows } = await mod.exports.mailQueue({ template: 'first' })
    assert.equal(rows.length, 1)
    return seen[0]
  }
  assert.equal((await run({})).doNotContact, false)
  assert.equal((await run({ activities: [{ listing_slug: 'kb', outcome: 'do_not_call' }] })).doNotContact, true)
  assert.equal((await run({ staged: { dnc: true } })).doNotContact, true)
  assert.equal((await run({ house: ['kb'] })).doNotContact, true, 'a text to stop under the other record')
  await assert.rejects(run({ house: 'down' }), /Unable to read lead holds/)
  assert.equal((await run({})).closedLost, false)
  assert.equal((await run({ closed: [{ listing_slug: 'kb', status: 'closed_lost' }] })).closedLost, true)
  assert.deepEqual([...(await run({ activities: [{ listing_slug: 'kb', notes: 'Mail letter first', occurred_at: 'x' }] })).mailed], ['first'])
})
