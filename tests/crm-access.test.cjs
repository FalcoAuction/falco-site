// node --test tests/crm-access.test.cjs
// The CRM access log: what a request becomes as a row, which requests are
// written, the writer's failure handling, and the words on the card.
// Invented addresses (203.0.113.x is reserved for examples) and paths only.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', out)(mod.exports, (id) => (id in stubs ? stubs[id] : require(id)), mod)
  return mod.exports
}
const A = load('src/lib/crm-access.ts')
const W = load('src/lib/crm-access-log.ts', { '@/lib/crm-access': A })
const SECRET = 'synthetic-session-key-for-tests-only-000'
const headers = (h = {}) => { const m = new Map(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v])); return { get: (k) => m.get(k.toLowerCase()) ?? null } }
const entry = (over = {}) => ({ path: '/crm/leads', method: 'GET', outcome: 'allowed', kind: 'page', session: 'aaaaaaaaaaaa', client: 'bbbbbbbbbbbb', ua: 'Test', ...over })

test('the stored path has no query string, keeps ids, and is short', () => {
  assert.equal(A.cleanPath('/crm/leads/00000000-0000-4000-8000-000000000001'), '/crm/leads/00000000-0000-4000-8000-000000000001')
  assert.equal(A.cleanPath('/crm/leads?phone=6155550100'), '/crm/leads')
  assert.equal(A.cleanPath('/crm/leads#x'), '/crm/leads')
  assert.equal(A.cleanPath('/crm/\u0000a\nb'), '/crm/ab')
  assert.equal(A.cleanPath(`/crm/${'x'.repeat(500)}`).length, 120)
  assert.equal(A.cleanPath(''), '/')
})

test('the kind of request: page, router data, prefetch or API', () => {
  assert.equal(A.requestKind('/crm/leads', headers()), 'page')
  assert.equal(A.requestKind('/crm/leads', headers({ RSC: '1' })), 'data')
  assert.equal(A.requestKind('/crm/leads', headers({ RSC: '1', 'Next-Router-Prefetch': '1' })), 'prefetch')
  assert.equal(A.requestKind('/crm/leads', headers({ 'Sec-Purpose': 'prefetch;prerender' })), 'prefetch')
  assert.equal(A.requestKind('/api/crm/calls', headers({ RSC: '1' })), 'api')
  assert.equal(A.requestKind('/api/crmx', headers()), 'page')
  for (const p of ['/crm/login', '/crm/login/x', '/api/crm/login']) assert.ok(A.isLoginPath(p), p)
  for (const p of ['/crm', '/crm/loginx', '/api/crm/logout', '/api/crm/login/x']) assert.ok(!A.isLoginPath(p), p)
})

test('an entry holds hashes, a cut user agent and nothing else about the visitor', () => {
  const h = headers({ 'x-forwarded-for': '203.0.113.7, 10.1.1.1', 'user-agent': `Browser/1 ${'y'.repeat(300)}`, cookie: 'falco_admin_session=tok.sig; other=1', referer: 'https://elsewhere.example/a?b=c', authorization: 'Bearer zzz' })
  const e = A.accessEntry({ path: '/crm/leads?q=1', method: 'get', headers: h, outcome: 'allowed', nonce: 'the-nonce', secret: SECRET })
  assert.deepEqual(Object.keys(e).sort(), ['client', 'kind', 'method', 'outcome', 'path', 'session', 'ua'])
  assert.equal(e.path, '/crm/leads'); assert.equal(e.method, 'GET'); assert.equal(e.ua.length, 60)
  assert.match(e.session, /^[0-9a-f]{12}$/); assert.match(e.client, /^[0-9a-f]{12}$/)
  assert.doesNotMatch(JSON.stringify(e), /203\.0\.113|the-nonce|tok\.sig|elsewhere|zzz|10\.1\.1\.1/)
  // Keyed: the same address under another secret, or the nonce and the address as each other, give other marks.
  assert.equal(A.mark(SECRET, 'client', '203.0.113.7'), e.client)
  assert.notEqual(A.mark(`${SECRET}x`, 'client', '203.0.113.7'), e.client)
  assert.notEqual(A.mark(SECRET, 'session', '203.0.113.7'), e.client)
  assert.notEqual(A.mark(SECRET, 'client', '203.0.113.8'), e.client)
  const refused = A.accessEntry({ path: '/crm', method: 'GET', headers: headers(), outcome: 'signed_out', nonce: 'ignored', secret: SECRET })
  assert.deepEqual(refused, { path: '/crm', method: 'GET', outcome: 'signed_out', kind: 'page', session: null, client: 'none', ua: '' })
  assert.equal(A.accessEntry({ path: '/crm', method: 'GET', headers: headers(), outcome: 'bad_cookie', nonce: null, secret: SECRET }).session, null)
  for (const secret of [undefined, null, '', '   ']) assert.equal(A.accessEntry({ path: '/crm', method: 'GET', headers: headers(), outcome: 'signed_out', nonce: null, secret }), null)
  assert.equal(A.accessEntry({ path: '/crm', method: 'weird method!!', headers: headers(), outcome: 'signed_out', nonce: null, secret: SECRET }).method, 'WEIRDMET')
})

test('signed in: one row per session, path and method a minute; prefetches one a minute in all', () => {
  const admit = A.accessLimiter(), t = 1_800_000_000_000
  assert.equal(admit(entry(), t), true)
  assert.equal(admit(entry({ kind: 'data' }), t + 5_000), false, 'the same page again inside the minute')
  assert.equal(admit(entry({ method: 'POST' }), t + 5_000), true, 'a write to the same path is its own row')
  assert.equal(admit(entry({ path: '/crm/today' }), t + 5_000), true, 'another path')
  assert.equal(admit(entry({ session: 'cccccccccccc' }), t + 5_000), true, 'another session')
  assert.equal(admit(entry(), t + 59_999), false)
  assert.equal(admit(entry(), t + 60_000), true, 'a minute later')
  const prefetch = (n) => entry({ kind: 'prefetch', path: `/crm/leads/${n}` })
  assert.deepEqual(Array.from({ length: 50 }, (_, i) => admit(prefetch(i), t + i)).filter(Boolean).length, 1, 'fifty link prefetches, one row')
  assert.equal(admit(prefetch(99), t + 61_000), true)
  assert.equal(admit(entry({ path: '/crm/leads/7' }), t + 10), true, 'a prefetch does not hide the page that is then opened')
})

test('refused: every one passes, up to thirty a minute', () => {
  const admit = A.accessLimiter(), t = 1_800_000_020_000 - (1_800_000_020_000 % 60_000)
  const refused = (i) => entry({ outcome: i % 2 ? 'signed_out' : 'bad_cookie', session: null, path: '/crm/leads' })
  assert.equal(Array.from({ length: 200 }, (_, i) => admit(refused(i), t + i)).filter(Boolean).length, 30, 'identical refusals are not collapsed, only capped')
  assert.equal(admit(refused(0), t + 60_000), true, 'the next minute starts again')
  assert.equal(admit(entry(), t + 30), true, 'a flood of refusals does not stop a signed-in row')
})

test('the memory of what was written stays small', () => {
  const admit = A.accessLimiter(10), t = 1_800_000_000_000
  for (let i = 0; i < 1000; i++) assert.equal(admit(entry({ path: `/crm/x/${i}` }), t), true)
})

const response = (ok) => ({ ok, body: { cancel: async () => {} } })
const settle = () => new Promise((r) => setImmediate(r))
const ENV = { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' }

test('the writer: one call to log_crm_access with the entry and a short timeout, not awaited', async () => {
  const calls = [], kept = []
  let finish
  const write = W.accessWriter({ env: ENV, now: () => 1_800_000_000_000, fetch: (url, init) => { calls.push({ url, init }); return new Promise((r) => { finish = r }) } })
  assert.equal(write(entry(), (p) => kept.push(p)), 'sent', 'returns while the call is still open')
  assert.equal(calls.length, 1); assert.equal(kept.length, 1)
  assert.equal(calls[0].url, 'https://db.test/rest/v1/rpc/log_crm_access')
  assert.equal(calls[0].init.method, 'POST'); assert.ok(calls[0].init.signal instanceof AbortSignal)
  assert.deepEqual(JSON.parse(calls[0].init.body), { p_path: '/crm/leads', p_method: 'GET', p_outcome: 'allowed', p_kind: 'page', p_session: 'aaaaaaaaaaaa', p_client: 'bbbbbbbbbbbb', p_ua: 'Test' })
  assert.ok(W.WRITE_TIMEOUT_MS <= 2000)
  assert.equal(write(entry(), (p) => kept.push(p)), 'skipped', 'the repeat is not sent')
  finish(response(true)); await kept[0]
})

test('the writer: before the migration (404), on an outage, a timeout or a thrown waitUntil, nothing escapes and it pauses a minute', async () => {
  for (const [label, fail] of [['missing function', async () => response(false)], ['network down', async () => { throw new Error('down') }], ['throws at once', () => { throw new Error('sync') }],
    ['timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))]]) {
    let now = 1_800_000_000_000, n = 0
    const write = W.accessWriter({ env: ENV, now: () => now, fetch: (...a) => { n++; return fail(...a) } })
    const kept = []
    write(entry({ path: '/crm/a' }), (p) => kept.push(p))
    await Promise.all(kept); await settle()
    if (label !== 'throws at once') {
      assert.equal(write(entry({ path: '/crm/b' })), 'skipped', `${label}: paused`)
      now += W.PAUSE_MS + 1
      assert.equal(write(entry({ path: '/crm/c' })), 'sent', `${label}: tries again after the pause`)
      assert.equal(n, 2, label)
    } else assert.equal(n, 1)
    await settle()
  }
  const write = W.accessWriter({ env: ENV, fetch: async () => response(true) })
  assert.equal(write(entry(), () => { throw new Error('no event') }), 'skipped')
  assert.equal(write(null), 'skipped', 'no entry (no secret)')
  let touched = 0
  for (const env of [{}, { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test' }, { SUPABASE_SERVICE_ROLE_KEY: 'k' }])
    assert.equal(W.accessWriter({ env, fetch: async () => { touched++; return response(true) } })(entry()), 'skipped')
  assert.equal(touched, 0, 'no configuration, no call')
})

const SUMMARY = { since: '2026-12-20T15:00:00Z', refused_24h: 3, refused_7d: 12, clients_24h: 1, clients_7d: 4, last_refused_at: '2026-12-28T15:14:00Z',
  top_paths: [{ path: '/crm/leads', n: 7 }, { path: '/api/crm/calls', n: 5 }], sign_ins: ['2026-12-28T14:02:00Z', '2026-07-04T03:30:00Z'], signed_in_clients_7d: 2, refused_day_cap: 300 }

test('the card: counts, clients, paths and sign-ins in Central time', () => {
  assert.deepEqual(A.accessLines(A.readAccessSummary(SUMMARY)), [
    'Refused requests: 3 in the last 24 hours, 12 in the last 7 days.',
    'From 1 client in 24 hours, 4 different clients in 7 days. Last one Dec 28, 9:14 AM.',
    'Most refused, 7 days: /crm/leads (7), /api/crm/calls (5).',
    // Winter is UTC-6, summer UTC-5 (and the day rolls back).
    'Last sign-ins: Dec 28, 8:02 AM; Jul 3, 10:30 PM. 2 different clients signed in over 7 days.',
    'Recording since Dec 20. Times are Central. A visit after your own sign-in runs out counts as refused.',
  ])
  const quiet = A.accessLines(A.readAccessSummary({ ...SUMMARY, refused_24h: 0, refused_7d: 0, clients_24h: 0, clients_7d: 0, last_refused_at: null, top_paths: [], sign_ins: [], signed_in_clients_7d: 0 }))
  assert.deepEqual(quiet.slice(0, 2), ['Refused requests: 0 in the last 24 hours, 0 in the last 7 days.', 'No sign-in recorded in the last 30 days.'])
  const full = A.accessLines(A.readAccessSummary({ ...SUMMARY, refused_24h: 300 }))
  assert.ok(full.includes('The limit of 300 a day was reached, so more were refused than are counted here.'))
  for (const lines of [A.accessLines(A.readAccessSummary(SUMMARY)), quiet, full]) assert.doesNotMatch(lines.join(' '), /[\u2014\u2013]/)
})

test('the card: a failed or odd read is "not available", an empty log is "nothing recorded", neither is a zero', () => {
  assert.deepEqual(A.accessLines(null), ['Not available yet.'])
  assert.deepEqual(A.accessLines(A.readAccessSummary({ ...SUMMARY, since: null })), ['Nothing recorded yet.'])
  for (const bad of [null, undefined, 'x', [], {}, { ...SUMMARY, refused_24h: '3' }, { ...SUMMARY, refused_7d: -1 }, { ...SUMMARY, top_paths: null }, { ...SUMMARY, top_paths: [{ path: 1, n: 1 }] },
    { ...SUMMARY, sign_ins: ['not a time'] }, { ...SUMMARY, since: 'nope' }, { ...SUMMARY, refused_day_cap: undefined }])
    assert.equal(A.readAccessSummary(bad), null, JSON.stringify(bad))
})

test('the gate file hands the writer its waitUntil and the card sits on Data health in Suspense', () => {
  const gate = fs.readFileSync('src/proxy.ts', 'utf8'), page = fs.readFileSync('src/app/crm/(app)/health/page.tsx', 'utf8')
  assert.match(gate, /event\.waitUntil\(work\)/)
  assert.doesNotMatch(gate, /await /, 'the gate waits for nothing')
  assert.match(page, /<Suspense fallback=\{null\}><AccessLogCard \/><\/Suspense>/)
  // The limits in the pure module are the ones the database enforces.
  const sql = fs.readFileSync('supabase/migrations/20261230000100_crm_access_log.sql', 'utf8')
  assert.match(sql, new RegExp(`v_refused_minute >= ${A.REFUSED_PER_MINUTE} `)); assert.match(sql, new RegExp(`between 1 and ${A.PATH_MAX}\\)`)); assert.match(sql, new RegExp(`char_length\\(ua\\) <= ${A.UA_MAX}\\)`))
})
