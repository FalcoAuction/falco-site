// node --test tests/house-lookup.test.cjs   (invented addresses and people only)
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
const { NextRequest } = require('next/server')

function load(file, stubs = {}, env = {}, timer = setTimeout) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const m = { exports: {} }
  new Function('exports', 'require', 'module', 'process', 'setTimeout', js)(m.exports, (id) => {
    if (id === 'server-only') return {}
    if (id in stubs) return stubs[id]
    if (id.startsWith('@/') || id.startsWith('.')) throw Error(`unstubbed ${id}`)
    return require(id)
  }, m, { env }, timer)
  return m.exports
}

const ON = { FALCO_HOUSE_LOOKUP_ENABLED: '1', FALCO_SESSION_SECRET: 'synthetic-key-not-production', NODE_ENV: 'production' }
const central = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() + offset * 86_400_000))
const SOON = central(30)
const same = load('src/lib/same-property.ts'), notice = load('src/lib/trustee-notice.ts')
const pure = load('src/lib/house-lookup.ts', { '@/lib/same-property': same, '@/lib/trustee-notice': notice }, ON)

// A stand-in database that hands back whole rows, whatever was selected, so
// the tests prove the code itself lets nothing else through.
function fakeDb(tables, o = {}) {
  const log = { reads: [], rpcs: [], writes: [] }
  const write = (table) => () => { log.writes.push(table); throw Error(`write to ${table}`) }
  const client = {
    rpc: async (name, args) => {
      log.rpcs.push({ name, args })
      if (o.rpc) { const r = await o.rpc(name, args, log.rpcs.filter((c) => c.name === name).length); if (r !== undefined) return r }
      if (name === 'consume_request_limit') return { data: { allowed: true, retry_after: 600 }, error: null }
      if (name === 'bump_house_lookup') return { data: null, error: null }
      throw Error(`unexpected rpc ${name}`)
    },
    from(table) {
      if (!(table in tables)) throw Error(`unexpected table ${table}`)
      let rows = [...tables[table]], cols = ''
      const q = {
        select(c) { cols = c; return q },
        in(k, v) { if (!(o.loose && k === 'bot_source')) rows = rows.filter((r) => v.includes(r[k])); return q },
        eq(k, v) { rows = rows.filter((r) => r[k] === v); return q },
        ilike(k, p) { const re = new RegExp('^' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '[^]*') + '$', 'i'); rows = rows.filter((r) => re.test(r[k] ?? '')); return q },
        order() { return q }, range(a, b) { rows = rows.slice(a, b + 1); return q }, limit(n) { rows = rows.slice(0, n); return q },
        insert: write(table), update: write(table), upsert: write(table), delete: write(table),
        then(ok, no) {
          log.reads.push({ table, cols })
          if (o.fail?.(table, cols)) return Promise.resolve({ data: null, error: { message: 'down' } }).then(ok, no)
          if (o.drop?.(table, cols)) return Promise.resolve({ data: [], error: null }).then(ok, no)
          const alias = (r) => Object.fromEntries([...cols.matchAll(/(\w+):(\w+)->(\w+)/g)].map(([, a, c, k]) => [a, r[c]?.[k] ?? null]))
          return Promise.resolve({ data: rows.map((r) => ({ ...r, ...alias(r) })), error: null }).then(ok, no)
        },
      }
      return q
    },
  }
  return { client, log }
}

let n = 0
// Every field the answer must never carry holds a marker.
const row = (o = {}) => ({ id: `MARKER_ID_${++n}`, bot_source: 'nashville_ledger', distress_type: 'PRE_FORECLOSURE', staging_status: 'pending',
  property_address: '4417 Quillfeather Lane, MARKER_CITY, TN 00000', county: 'davidson county', trustee_sale_date: SOON, pipeline_lead_key: `MARKER_KEY_${n}`,
  phone_metadata: { MARKER_META: 'MARKER_META' }, mackie_notice_hold: null, herald_elapsed_sale_date: null,
  full_name: 'MARKER_OWNER', owner_name_records: 'MARKER_BORROWER', phone: 'MARKER_PHONE', email: 'MARKER_EMAIL', alternate_phones: ['MARKER_ALT'], mortgage_balance: 'MARKER_LOAN',
  property_value: 'MARKER_VALUE', admin_notes: 'MARKER_NOTES', source_url: 'MARKER_URL', staged_at: 'MARKER_STAGED',
  raw_payload: { structured: { substitute_trustee: 'MARKER_TRUSTEE', tdn_no: 'MARKER_FILE' }, notice_text: 'MARKER_TEXT' }, ...o })
const promotedOf = (r, o = {}) => ({ source: 'bot', pipeline_lead_key: r.pipeline_lead_key, trustee_sale_date: r.trustee_sale_date, phone_metadata: {}, full_name: 'MARKER_PROMOTED_OWNER', phone: 'MARKER_PROMOTED_PHONE', ...o })

function site(staging = [], o = {}, env = ON) {
  const db = 'client' in o ? { client: o.client, log: null } : fakeDb({ homeowner_requests_staging: staging, homeowner_requests: o.promoted ?? [] }, o)
  const waits = []
  const stubs = { '@/lib/supabase-admin': { supabaseAdmin: db.client }, '@/lib/same-property': same, '@/lib/trustee-notice': notice }
  stubs['@/lib/house-lookup'] = load('src/lib/house-lookup.ts', stubs, env)
  stubs['@/lib/public-form-guard'] = load('src/lib/public-form-guard.ts', stubs, env)
  stubs['@/lib/house-lookup-server'] = load('src/lib/house-lookup-server.ts', stubs, env, (done, ms) => { waits.push(ms); done() })
  return { route: load('src/app/api/foreclosure/check/route.ts', stubs, env), log: db.log, waits }
}
const post = (body, headers = {}) => new NextRequest('https://falco.llc/api/foreclosure/check', { method: 'POST',
  headers: { origin: 'https://falco.llc', 'x-forwarded-for': '192.0.2.7', 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
const ASK = { address: '4417 Quillfeather Ln, Nashville 37211', county: 'Davidson' }
async function ask(staging, body = ASK, o = {}) {
  const s = site(staging, o), res = await s.route.POST(post(body))
  return { ...s, res, status: res.status, json: await res.json() }
}
const MISS = { ok: true, found: false, saleDate: null, county: null, source: null, message: pure.NOT_FOUND }

test('switched off: 404 from the API and the page, and the database is never touched', async () => {
  const untouchable = new Proxy({}, { get() { throw Error('database used while switched off') } })
  for (const flag of [undefined, '', '0', 'true', 'on', '1 ', ' 1', '01']) {
    const env = { ...ON, FALCO_HOUSE_LOOKUP_ENABLED: flag }
    const s = site([], { client: untouchable }, env)
    const res = await s.route.POST(post(ASK))
    assert.equal(res.status, 404, `POST with ${flag}`)
    assert.deepEqual(await res.json(), { ok: false, error: 'Not found' })
    assert.equal((await s.route.GET()).status, 404)
    assert.throws(() => pageWith(env).default(), /NEXT_NOT_FOUND/, `page with ${flag}`)
  }
  assert.equal((await site([]).route.GET()).status, 404, 'no GET even when on')
})

test('a published notice with a coming sale date is found, and the answer carries four facts only', async () => {
  const { status, json, res, log } = await ask([row()])
  assert.equal(status, 200)
  assert.deepEqual(Object.keys(json).sort(), ['county', 'found', 'message', 'ok', 'saleDate', 'source'])
  assert.deepEqual({ ...json, message: '' }, { ok: true, found: true, saleDate: SOON, county: 'Davidson', source: 'newspaper', message: '' })
  assert.match(json.message, /^A foreclosure sale notice naming this address was published in a newspaper legal notice\. The sale date it gives is [A-Z][a-z]+ \d{1,2}, \d{4}, in Davidson County\. Sale dates can change\. Your notice and your lender are the authority\.$/)
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow')
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(log.reads.length, 3, 'three small reads')
  for (const read of log.reads) assert.doesNotMatch(read.cols, /full_name|owner|phone\b|phone,|email|mortgage|value|admin_notes|raw_payload|source_url|\*/, read.cols)
  assert.equal((await ask([row({ bot_source: 'mackie_wolf_trustee', distress_type: 'TRUSTEE_NOTICE' })])).json.source, 'trustee_list')
  assert.match((await ask([row({ bot_source: 'rubin_lublin_trustee', distress_type: 'TRUSTEE_NOTICE' })])).json.message, /published in the trustee's published sale list\./)
  assert.equal((await ask([row({ bot_source: 'tn_public_notice', distress_type: 'Foreclosure', trustee_sale_date: central(0) })])).json.saleDate, central(0), 'a sale today still shows')
  const two = await ask([row(), row({ bot_source: 'brock_scott_trustee', distress_type: 'TRUSTEE_NOTICE', property_address: '4417 QUILLFEATHER LN' })])
  assert.deepEqual([two.json.found, two.json.source], [true, 'trustee_list'], 'two records that agree')
  assert.equal((await ask([row(), row({ staging_status: 'rejected', trustee_sale_date: central(9) })])).json.found, true, 'a rejected record is left out')
  assert.equal((await ask([row(), row({ trustee_sale_date: central(-200) })])).json.found, true, 'an old notice of the same house is left out')
})

test('exact match only: near misses, another unit, another county and no house number find nothing', async () => {
  const staged = [row(), row({ property_address: '88 Thimbleweed Ct Apt 4, MARKER_CITY', county: 'Knox' })]
  for (const address of ['4417 quillfeather lane', '4417 Quillfeather Ln.', '4417 QUILLFEATHER LN Nashville TN 37211']) assert.equal((await ask(staged, { address, county: 'davidson' })).json.found, true, address)
  assert.equal((await ask(staged, { address: '88 Thimbleweed Court #4', county: 'Knox County' })).json.found, true)
  for (const address of ['4418 Quillfeather Ln', '441 Quillfeather Ln', '44170 Quillfeather Ln', '4417 Quillfeather Ct', '4417 Quillfeathers Ln', '4417 Quill Ln', '4417 Quillfeather', '4417 N Quillfeather Ln',
    '4417 Quillfeather Ln Apt 2', '4417 Quillfeather Ln B', '4417A Quillfeather Ln', '4417 Q', '4417 Lane'])
    assert.deepEqual((await ask(staged, { address, county: 'Davidson' })).json, MISS, address)
  assert.deepEqual((await ask(staged, { ...ASK, county: 'Knox' })).json, MISS, 'the same street in another county')
  for (const address of ['88 Thimbleweed Ct', '88 Thimbleweed Ct Apt 5']) assert.deepEqual((await ask(staged, { address, county: 'Knox' })).json, MISS, address)
  assert.deepEqual((await ask([row({ county: null })])).json, MISS, 'a record with no county is not guessed at')
  for (const body of [{ address: 'Quillfeather Lane', county: 'Davidson' }, { address: '4417', county: 'Davidson' }, { address: '4417 %', county: 'Davidson' }, { address: '4417 Quill*', county: 'Davidson' },
    { address: '4417 Quill_eather Ln', county: 'Davidson' }, { address: '0 Quillfeather Ln', county: 'Davidson' }, { address: '', county: 'Davidson' }, ASK.address, { address: ASK.address }, { address: ASK.address, county: '' },
    { address: ASK.address, county: 'Tennessee' }, { address: ASK.address, county: '%' }, { address: [ASK.address], county: 'Davidson' }, { address: `4417 ${'x'.repeat(170)} Ln`, county: 'Davidson' }, '{not json', null, []]) {
    const r = await ask(staged, body)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.deepEqual(r.json, { ok: false, error: pure.BAD_ADDRESS })
    assert.equal(r.log.reads.length, 0, 'an address that cannot be looked up reads nothing')
  }
  assert.equal(pure.TN_COUNTIES.length, 95)
  assert.equal(new Set(pure.TN_COUNTIES).size, 95)
})

test('held, stale, elapsed, rejected, disputed and non-foreclosure records all give the one not-found answer', async () => {
  const cases = {
    'nothing on file': [],
    'Mackie hold': [row({ bot_source: 'mackie_wolf_trustee', distress_type: 'TRUSTEE_NOTICE', mackie_notice_hold: 'stale_notice' })],
    'Mackie date under review': [row({ bot_source: 'mackie_wolf_trustee', distress_type: 'TRUSTEE_NOTICE', mackie_notice_hold: 'postponement_date_requires_review' })],
    'Herald advertised date elapsed': [row({ bot_source: 'hamilton_county_herald', herald_elapsed_sale_date: central(-2) })],
    'reaper cancellation is a stale notice': [row({ phone_metadata: { sale_status: { status: 'cancelled', updated_by: 'trustee_status_reaper' } } })],
    'cancelled': [row({ phone_metadata: { sale_status: { status: 'cancelled' } } })],
    'ran': [row({ phone_metadata: { sale_status: { status: 'ran' } } })],
    'reinstated': [row({ phone_metadata: { sale_status: { status: 'reinstated' } } })],
    'stale notice review': [row({ phone_metadata: { trustee_notice_review: { reason: 'stale_notice' } } })],
    'sale date passed yesterday': [row({ trustee_sale_date: central(-1) })],
    'sale date long passed': [row({ trustee_sale_date: '2025-03-04' })],
    'no sale date': [row({ trustee_sale_date: null })],
    'unreadable sale date': [row({ trustee_sale_date: 'MARKER_DATE' })],
    'a date years out is a misread': [row({ trustee_sale_date: central(800) })],
    'rejected': [row({ staging_status: 'rejected' })],
    'records disagree on the date': [row(), row({ trustee_sale_date: central(44) })],
    'one held record holds the house': [row(), row({ bot_source: 'mackie_wolf_trustee', distress_type: 'TRUSTEE_NOTICE', mackie_notice_hold: 'cancelled' })],
    'probate notice in the same paper': [row({ bot_source: 'memphis_daily_news', distress_type: 'PROBATE' })],
    'tax notice': [row({ distress_type: 'TAX_LIEN' })],
    'lis pendens': [row({ distress_type: 'LIS_PENDENS' })],
    'substitution of trustee deed': [row({ bot_source: 'shelby_substitute_trustee', distress_type: 'SUBSTITUTION_OF_TRUSTEE' })],
    'bankruptcy': [row({ bot_source: 'bankruptcy_events', distress_type: 'BANKRUPTCY' })],
    'bankruptcy labeled as foreclosure': [row({ bot_source: 'bankruptcy_events' })],
    'code case': [row({ bot_source: 'nashville_codes', distress_type: 'CODE_VIOLATION' })],
    'code case labeled as foreclosure': [row({ bot_source: 'nashville_codes' })],
    'court notice': [row({ bot_source: 'court_notices' })],
    'tax sale list': [row({ bot_source: 'davidson_tax_sale' })],
    'research-only source': [row({ bot_source: 'hud_reo', distress_type: 'FORECLOSURE' })],
    'research-only city source': [row({ bot_source: 'knoxville_poh' })],
    'unknown source': [row({ bot_source: 'example_notices' })],
    'no type': [row({ distress_type: null })],
  }
  for (const [name, staged] of Object.entries(cases)) for (const loose of [false, true]) {
    const r = await ask(staged, ASK, { loose })
    assert.equal(r.status, 200, name)
    assert.deepEqual(r.json, MISS, `${name}${loose ? ' (even if the database returned it)' : ''}`)
  }
  const live = row()
  for (const [name, promoted] of Object.entries({
    'promoted copy cancelled': promotedOf(live, { phone_metadata: { sale_status: { status: 'cancelled' } } }),
    'promoted copy marked stale': promotedOf(live, { phone_metadata: { trustee_notice_review: { reason: 'stale_notice' } } }),
    'promoted copy ran': promotedOf(live, { phone_metadata: { sale_status: { status: 'ran' } } }),
    'promoted copy has another date': promotedOf(live, { trustee_sale_date: central(51), phone_metadata: { sale_status: { status: 'postponed' } } }),
  })) assert.deepEqual((await ask([live], ASK, { promoted: [promoted] })).json, MISS, name)
  assert.equal((await ask([live], ASK, { promoted: [promotedOf(live)] })).json.found, true, 'a clean promoted copy changes nothing')
  assert.equal((await ask([live], ASK, { promoted: [promotedOf(live, { source: 'form', phone_metadata: { sale_status: { status: 'cancelled' } } })] })).json.found, true, 'only the pipeline copy is read')
  assert.deepEqual((await ask([live], ASK, { drop: (t, cols) => cols.includes('mackie_notice_hold') })).json, MISS, 'a hold that was not read is a hold')
  assert.deepEqual((await ask(Array.from({ length: 13 }, () => row()))).json, MISS, 'too many records of one house')
  assert.match(pure.NOT_FOUND, /does not mean there is no sale/)
  assert.match(pure.NOT_FOUND, /We read public lists and can miss one\. Your lender's notice is what counts\./)
})

test('no response of any kind carries anything but the allowed facts', async () => {
  const live = row()
  const everything = [live, row({ bot_source: 'mackie_wolf_trustee', distress_type: 'TRUSTEE_NOTICE', property_address: '4417 Quillfeather Ln' }), row({ staging_status: 'rejected' }),
    row({ property_address: '4417 Marker Hollow Rd, MARKER_CITY' }), row({ distress_type: 'PROBATE' })]
  const runs = [
    await ask(everything, ASK, { promoted: [promotedOf(live)] }),
    await ask(everything, ASK, { promoted: [promotedOf(live)], loose: true }),
    await ask(everything, { address: '4417 Marker Hollow Rd', county: 'Davidson' }),
    await ask(everything, { address: '4417 Nowhere St', county: 'Davidson' }),
    await ask([row({ mackie_notice_hold: 'MARKER_HOLD', bot_source: 'mackie_wolf_trustee' })]),
    await ask(everything, { address: 'MARKER_INPUT', county: 'Davidson' }),
    await ask(everything, ASK, { fail: () => true }),
    await ask(everything, ASK, { rpc: (name) => (name === 'consume_request_limit' ? { data: { allowed: false, retry_after: 77 }, error: null } : undefined) }),
  ]
  assert.deepEqual(runs.map((r) => r.status), [200, 200, 200, 200, 200, 400, 503, 429])
  assert.deepEqual(runs.slice(0, 3).map((r) => r.json.found), [true, true, true])
  for (const r of runs) {
    const sent = JSON.stringify(r.json) + JSON.stringify([...r.res.headers])
    assert.doesNotMatch(sent, /MARKER/i)
    assert.doesNotMatch(sent, /Quillfeather|Hollow|Nowhere/i, 'the address typed is not echoed either')
    if (r.status === 200) assert.deepEqual(Object.keys(r.json).sort(), ['county', 'found', 'message', 'ok', 'saleDate', 'source'])
    else assert.deepEqual(Object.keys(r.json).sort(), ['error', 'ok'])
    for (const call of r.log.rpcs) assert.doesNotMatch(JSON.stringify(call.args), /MARKER|Quillfeather|4417|192\.0\.2/i, 'nothing stored names the address, the lead or the client')
  }
  assert.doesNotMatch(fs.readFileSync('src/lib/house-lookup-server.ts', 'utf8') + fs.readFileSync('src/app/api/foreclosure/check/route.ts', 'utf8') + fs.readFileSync('src/lib/house-lookup.ts', 'utf8'), /console\./, 'nothing is logged')
})

test('found or not, the lookup makes the same calls and waits out the same floor', async () => {
  const shape = (r) => JSON.stringify([r.log.reads, r.log.rpcs.map((c) => [c.name, Object.keys(c.args)])])
  const hit = await ask([row()]), miss = await ask([row()], { address: '4417 Nowhere St', county: 'Davidson' }), empty = await ask([]), held = await ask([row({ staging_status: 'rejected' })])
  assert.equal(hit.json.found, true)
  for (const other of [miss, empty, held]) assert.equal(shape(other), shape(hit))
  for (const r of [hit, miss, empty, held, await ask([row()], ASK, { fail: () => true })]) {
    assert.equal(r.waits.length, 1)
    assert.ok(r.waits[0] > 1000 && r.waits[0] <= 1500, `waited ${r.waits[0]}`)
  }
})

test('the limits fail closed, hash the client and never read a notice once refused', async () => {
  const seen = await ask([row()])
  const limits = seen.log.rpcs.filter((c) => c.name === 'consume_request_limit')
  assert.deepEqual(limits.map((c) => [c.args.p_limit, c.args.p_window_seconds]), [[4, 600], [6, 3600], [300, 86400]])
  for (const c of limits) assert.match(c.args.p_key, /^[a-f0-9]{64}$/)
  assert.equal(new Set(limits.map((c) => c.args.p_key)).size, 3)
  const other = site([row()]); await other.route.POST(post(ASK, { 'x-forwarded-for': '198.51.100.9' }))
  const theirs = other.log.rpcs.filter((c) => c.name === 'consume_request_limit').map((c) => c.args.p_key)
  assert.notEqual(theirs[0], limits[0].args.p_key); assert.notEqual(theirs[1], limits[1].args.p_key)
  assert.equal(theirs[2], limits[2].args.p_key, 'one daily count for everyone')
  for (const nth of [1, 2, 3]) {
    const refused = await ask([row()], ASK, { rpc: (name, _a, count) => (name === 'consume_request_limit' && count === nth ? { data: { allowed: false, retry_after: 120 }, error: null } : undefined) })
    assert.equal(refused.status, 429, `limit ${nth}`)
    assert.equal(refused.res.headers.get('retry-after'), '120')
    assert.equal(refused.log.reads.length, 0)
    for (const bad of [{ data: null, error: { message: 'down' } }, { data: null, error: null }, { data: { allowed: 'yes', retry_after: 600 }, error: null }, { data: { allowed: true, retry_after: 0 }, error: null }, 'throw']) {
      const broken = await ask([row()], ASK, { rpc: (name, _a, count) => { if (name !== 'consume_request_limit' || count !== nth) return undefined; if (bad === 'throw') throw Error('down'); return bad } })
      assert.equal(broken.status, 503, `limit ${nth} ${JSON.stringify(bad)}`)
      assert.equal(broken.log.reads.length, 0)
      assert.equal('found' in broken.json, false)
    }
  }
  const noSecret = site([row()], {}, { FALCO_HOUSE_LOOKUP_ENABLED: '1', NODE_ENV: 'production' })
  assert.equal((await noSecret.route.POST(post(ASK))).status, 503)
  assert.equal(noSecret.log.reads.length + noSecret.log.rpcs.length, 0)
  for (const origin of ['https://example.com', 'https://falco.llc.example.com', '']) {
    const s = site([row()]), res = await s.route.POST(post(ASK, { origin }))
    assert.equal(res.status, 403, origin)
    assert.equal(s.log.reads.length + s.log.rpcs.length, 0)
  }
})

test('a read that fails is "not available", never "not found"', async () => {
  const fails = { 'the notices': (t, cols) => cols.includes('distress_type'), 'the holds': (t, cols) => cols.includes('mackie_notice_hold'), 'the promoted copies': (t) => t === 'homeowner_requests' }
  for (const [name, fail] of Object.entries(fails)) for (const staged of [[row()], []]) {
    const r = await ask(staged, ASK, { fail })
    assert.equal(r.status, 503, name)
    assert.deepEqual(r.json, { ok: false, error: pure.UNAVAILABLE })
    assert.equal(r.log.rpcs.some((c) => c.name === 'bump_house_lookup'), false, 'a failed lookup is not counted')
  }
  const crowded = await ask(Array.from({ length: 501 }, (_, i) => row({ property_address: `4417 Elm${i} St` })).concat(row()))
  assert.equal(crowded.status, 503, 'more records than one read carries is not answered from part of them')
  const noDb = site([], { client: null })
  assert.equal((await noDb.route.POST(post(ASK))).status, 503)
  for (const rpc of [() => ({ data: null, error: { message: 'no such function' } }), () => { throw Error('down') }]) {
    const r = await ask([row()], ASK, { rpc: (name) => (name === 'bump_house_lookup' ? rpc() : undefined) })
    assert.deepEqual([r.status, r.json.found], [200, true], 'the answer does not depend on the count, so it works before the migration')
  }
})

test('nothing is stored about a lookup, opted-out house or not: only the daily numbers', async () => {
  const refused = row({ phone_metadata: { dnc: true, dnc_status: 'dnc' } })
  for (const staged of [[refused], [row()]]) {
    const r = await ask(staged, ASK, { promoted: [promotedOf(staged[0], { phone_metadata: { dnc: true } })] })
    assert.equal(r.json.found, true, 'the factual question is still answered')
    assert.deepEqual(r.log.writes, [])
    assert.deepEqual([...new Set(r.log.reads.map((x) => x.table))].sort(), ['homeowner_requests', 'homeowner_requests_staging'], 'no contact, workflow or activity table is opened')
    assert.deepEqual(r.log.rpcs.map((c) => c.name), ['consume_request_limit', 'consume_request_limit', 'consume_request_limit', 'bump_house_lookup'])
    assert.deepEqual(r.log.rpcs.at(-1).args, { p_found: true })
  }
  assert.deepEqual((await ask([])).log.rpcs.at(-1).args, { p_found: false })
  const sql = fs.readFileSync('supabase/migrations/20261226000500_house_lookup_daily.sql', 'utf8')
  assert.deepEqual([...sql.matchAll(/^\s{2}(\w+) (?:date|integer|text|uuid|jsonb|timestamptz)/gm)].map((m) => m[1]), ['day', 'lookups', 'matches'], 'the daily row is a day and two numbers')
  assert.match(sql, /enable row level security/); assert.match(sql, /revoke all on public\.house_lookup_daily from public, anon, authenticated/)
})

// The page, with the site frame and the help form stood in.
function pageWith(env) {
  const el = (tag) => ({ children, label, title, lede, note, id }) => React.createElement(tag, { id }, label, title && React.createElement('h2', null, title), lede && React.createElement('p', null, lede), note, children)
  const stubs = { '@/lib/same-property': same, '@/lib/trustee-notice': notice, 'next/navigation': { notFound() { throw Error('NEXT_NOT_FOUND') } },
    '../../v2/site-page': { SitePage: el('main'), PageHead: el('header'), PageSec: el('section'), AnswersCue: () => null },
    '../../v2/step-form': { default: () => React.createElement('div', null, 'HELP_FORM'), postJson: async () => null } }
  stubs['@/lib/house-lookup'] = load('src/lib/house-lookup.ts', stubs, env)
  stubs['./check-form'] = load('src/app/foreclosure/check/check-form.tsx', stubs, env)
  return load('src/app/foreclosure/check/page.tsx', stubs, env)
}

test('the page renders hook, form, then answers, in the house voice, and is linked from nowhere', () => {
  const page = pageWith(ON), html = renderToStaticMarkup(page.default())
  assert.deepEqual(page.metadata.robots, { index: false, follow: false })
  assert.equal(page.dynamic, 'force-dynamic')
  const at = (text) => { const i = html.indexOf(text); assert.ok(i >= 0, `missing: ${text}`); return i }
  const order = [at('Is your house on a foreclosure sale list?'), at('Checking costs nothing'), at('<form'), at('Check this address'), at('What the check does and does not do.'), at('This is not legal advice.')]
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'hook, form, answers')
  assert.ok(at('no FALCO fee or seller commission') < at('<form'), 'the no-cost line comes before the form')
  assert.equal(html.match(/<input/g).length, 1, 'one address field')
  assert.equal(html.match(/<option/g).length, 96, 'the county choice')
  assert.doesNotMatch(html, /HELP_FORM/, 'the help form waits for an answer')
  assert.match(html, /Not found does not mean no sale\./)
  assert.match(html, /Your notice and your lender are the authority\./)
  const copy = html + pure.NOT_FOUND + pure.UNAVAILABLE + pure.BAD_ADDRESS + pure.answer({ county: 'Davidson' }, { saleDate: SOON, source: 'newspaper' }).message + fs.readFileSync('src/app/foreclosure/check/check-form.tsx', 'utf8')
  assert.doesNotMatch(copy, /[\u2014\u2013]/, 'no em or en dashes')
  assert.doesNotMatch(copy, /\d\s?%|\bpercent\b|\$\s?\d|premium/i, 'no fee or commission figures')
  assert.doesNotMatch(copy, /20 days|guarantee|we will stop|will save/i)
  assert.doesNotMatch(fs.readFileSync('src/app/foreclosure/check/check-form.tsx', 'utf8'), /searchParams|location\.|router\.|href=\{|\?address|localStorage|sessionStorage|gtag/, 'the address stays in page state')

  // No link, sitemap entry or robots line anywhere: only the feature's own files name the path.
  const own = new Set(['src/app/foreclosure/check/page.tsx', 'src/app/foreclosure/check/check-form.tsx', 'src/app/api/foreclosure/check/route.ts', 'src/lib/house-lookup.ts', 'src/lib/house-lookup-server.ts'])
  const naming = []
  const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.posix.join(dir, f.name)
    if (f.isDirectory()) walk(p)
    else if (/\.(tsx?|mjs|json|xml|txt)$/.test(f.name) && !own.has(p) && /foreclosure\/check/.test(fs.readFileSync(p, 'utf8'))) naming.push(p)
  } }
  walk('src'); walk('public')
  assert.deepEqual(naming, [])
  const config = fs.readFileSync('next.config.ts', 'utf8')
  assert.match(config, /source: "\/foreclosure\/check", headers: \[\{ key: "X-Robots-Tag", value: "noindex, nofollow" \}/)
})
