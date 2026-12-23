// node --test tests/house-opt-outs.test.cjs   (synthetic addresses and numbers only)
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
function load(file, stubs = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const m = { exports: {} }
  new Function('exports', 'require', 'module', js)(m.exports, (id) => { if (id === 'server-only') return {}; if (id in stubs) return stubs[id]; if (id.startsWith('@/')) throw Error(`unstubbed ${id}`); return require(id) }, m)
  return m.exports
}
const { standInDatabase } = load('src/lib/gate-check-db.ts')
const calls = load('src/lib/crm-calls.ts'), same = load('src/lib/same-property.ts')
const row = (key, address, o = {}) => ({ id: key ?? address, pipeline_lead_key: key, property_address: address, county: 'Davidson', phone: null, alternate_phones: null, phone_metadata: null, ...o })
const house = (o = {}, failing = null) => {
  const db = standInDatabase({ homeowner_requests_staging: [], homeowner_requests: [], dialer_activities: [], sms_outreach_state: [], sms_messages: [], ...o }, failing)
  return { ...load('src/lib/house-opt-outs.ts', { '@/lib/supabase-admin': { supabaseAdmin: db.client }, '@/lib/crm-calls': calls, '@/lib/same-property': same }), faults: db.faults }
}
const lead = row('a', '104 Oak Street, Nashville, TN'), flagged = { phone_metadata: { dnc: true } }
const refusal = (other, more = {}) => house({ homeowner_requests_staging: [lead, other], ...more }).houseRefusal('a')

test('a refusal under any record of the house holds, however it was given', async () => {
  const twin = row('b', '104 OAK ST')
  assert.equal(await refusal(twin), null)
  assert.match(await refusal(row('b', '104 OAK ST', flagged)), /asked not to be contacted/)
  assert.match(await refusal(row('b', '104 OAK ST', { phone_metadata: { dnc_status: 'dnc' } })), /asked not/)
  assert.match(await refusal(row('b', '104 OAK ST', { ...flagged, staging_status: 'rejected' })), /asked not/)
  assert.match(await refusal(row(null, '104 OAK ST', flagged)), /asked not/, 'a record with no lead key')
  assert.match(await refusal(twin, { dialer_activities: [{ listing_slug: 'b', outcome: 'do_not_call' }] }), /asked not/)
  assert.match(await refusal(twin, { sms_outreach_state: [{ listing_slug: 'b', status: 'opted_out' }] }), /asked not/)
  assert.match(await house({ homeowner_requests_staging: [lead], homeowner_requests: [row('c', '104 Oak St.', flagged)] }).houseRefusal('a'), /asked not/, 'the promoted copy')
  for (const o of [{ phone: '(615) 555-0142' }, { alternate_phones: [{ number: '6155550142' }] }, { phone_metadata: { batchdata_skip_trace: { all_phones: [{ phone: '6155550142' }] } } }])
    assert.match(await refusal(row('b', '104 OAK ST', o), { sms_messages: [{ id: 1, direction: 'in', from_phone: '+16155550142', body: 'Stop' }] }), /texted us to stop/)
})

test('another house is not held', async () => {
  for (const o of [row('b', '1104 Oak St', flagged), row('b', '104 Oak Ave', flagged), row('b', '104 Oak St Apt 2', flagged), row('b', '104 Oak St', { ...flagged, county: 'Knox' })]) assert.equal(await refusal(o), null, o.property_address)
  assert.match(await refusal(row('b', '104 Oak St', { ...flagged, county: null })), /asked not/, 'an unknown county counts as this one')
  const text = (body, direction = 'in') => ({ sms_messages: [{ id: 1, direction, from_phone: '+16155550142', body }] })
  const twin = row('b', '104 Oak St', { phone: '6155550142' })
  assert.equal(await refusal(twin, text('The bank will not stop the sale')), null)
  assert.equal(await refusal(twin, text('stop', 'out')), null)
})

test('a lead with no usable address is checked on its own record and number', async () => {
  const bare = row('a', 'Oak Street', { phone: '6155550142' })
  const h = (o) => house({ homeowner_requests_staging: [bare, row('b', 'Oak Street', flagged)], ...o })
  assert.equal(await h().houseRefusal('a'), null)
  assert.match(await h({ dialer_activities: [{ listing_slug: 'a', outcome: 'do_not_call' }] }).houseRefusal('a'), /asked not/)
  assert.match(await h({ sms_messages: [{ id: 1, direction: 'in', from_phone: '6155550142', body: 'STOP' }] }).houseRefusal('a'), /texted/)
  assert.match(await house({ sms_messages: [{ id: 1, direction: 'in', from_phone: '6155550143', body: 'STOP' }] }).houseRefusal('gone', '+16155550143'), /texted/, 'the number being contacted, even if no record holds it')
})

test('more rows than one answer can carry are all read', async () => {
  const many = Array.from({ length: 1500 }, (_, i) => row(`x${String(i).padStart(4, '0')}`, `104 Elm${i} St`))
  assert.match(await house({ homeowner_requests_staging: [lead, ...many, row('zz', '104 Oak St', flagged)] }).houseRefusal('a'), /asked not/)
  const texts = Array.from({ length: 1500 }, (_, i) => ({ id: i, direction: 'in', from_phone: '+16155550142', body: i === 1499 ? 'STOP' : 'ok' }))
  assert.match(await house({ homeowner_requests_staging: [{ ...lead, phone: '6155550142' }], sms_messages: texts }).houseRefusal('a'), /texted/)
  const leads = Array.from({ length: 200 }, (_, i) => row(`l${i}`, `${i + 1} Pine St`))
  const h = house({ homeowner_requests: leads, homeowner_requests_staging: leads.filter((_, i) => i % 50 === 0).map((l) => ({ ...l, ...flagged, id: `s${l.id}`, pipeline_lead_key: `s${l.id}` })) })
  assert.deepEqual([...(await h.houseOptOuts(leads.map((l) => l.pipeline_lead_key))).keys()], ['l0', 'l50', 'l100', 'l150'])
  assert.deepEqual(h.faults, [])
})

test('a read that fails is never "no opt-out"', async () => {
  for (const table of ['homeowner_requests_staging', 'homeowner_requests', 'dialer_activities', 'sms_outreach_state', 'sms_messages'])
    await assert.rejects(house({ homeowner_requests_staging: [{ ...lead, phone: '6155550142' }] }, table).houseRefusal('a'), undefined, table)
  await assert.rejects(load('src/lib/house-opt-outs.ts', { '@/lib/supabase-admin': { supabaseAdmin: null }, '@/lib/crm-calls': calls, '@/lib/same-property': same }).houseRefusal('a'), /unavailable/)
})
