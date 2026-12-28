// node --test tests/signed-out-sweep.test.cjs
// The signed-out sweep (scripts/signed-out-sweep.cjs): which paths it asks for
// and what it calls a pass. Canned answers only; nothing here reaches a site.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pageFiles, routePath, signedInPaths, judge, judgeLogin, sweep, MAX_BYTES, PLACEHOLDER } = require('../scripts/signed-out-sweep.cjs')

const BASE = 'https://site.example'
const CRM = path.join(__dirname, '..', 'src', 'app', 'crm')
const redirect = (over = {}) => ({ status: 307, location: `${BASE}/crm/login`, bytes: 0, ...over })

test('a route file becomes the address it answers at', () => {
  assert.equal(routePath('(app)/page.tsx'), '/crm')
  assert.equal(routePath('(app)/leads/page.tsx'), '/crm/leads')
  assert.equal(routePath('(app)/leads/[id]/page.tsx'), `/crm/leads/${PLACEHOLDER}`)
  assert.equal(routePath('firms/[slug]/scorecard/page.tsx'), `/crm/firms/${PLACEHOLDER}/scorecard`)
  assert.equal(routePath('docs/[...rest]/page.tsx'), `/crm/docs/${PLACEHOLDER}`)
  assert.equal(routePath('docs/[[...rest]]/page.tsx'), `/crm/docs/${PLACEHOLDER}`)
  assert.equal(routePath('(app)/@side/panel/page.tsx'), '/crm/panel', 'a parallel slot is not in the address')
  assert.equal(routePath('_parts/page.tsx'), null, 'a private folder has no address')
  assert.equal(routePath('(.)leads/[id]/page.tsx'), null, 'an intercepting route has no address of its own')
})

test('the placeholder names nothing real', () => {
  assert.match(PLACEHOLDER, /^0{8}-0{4}-4000-8000-0{12}$/)
})

test('the paths are every CRM page but the sign-in page, each once', () => {
  const paths = signedInPaths(['login/page.tsx', '(app)/page.tsx', '(app)/leads/page.tsx', 'leads/page.tsx', '(app)/leads/[id]/page.tsx', '_x/page.tsx'])
  assert.deepEqual(paths, ['/crm', '/crm/leads', `/crm/leads/${PLACEHOLDER}`])
})

test('the real route files: every page under src/app/crm is on the list, found by listing the directory', () => {
  const files = pageFiles(CRM), paths = signedInPaths(files)
  assert.ok(files.includes('(app)/leads/[id]/page.tsx') && files.includes('login/page.tsx'), 'the listing found the lead page and the sign-in page')
  assert.equal(paths.length, files.length - 1, 'one path for each page file except the sign-in page')
  assert.ok(!paths.includes('/crm/login'))
  for (const p of ['/crm', '/crm/today', '/crm/leads', `/crm/leads/${PLACEHOLDER}`, `/crm/leads/${PLACEHOLDER}/brief`, `/crm/firms/${PLACEHOLDER}/scorecard`, `/crm/math-sheet/${PLACEHOLDER}`, '/crm/routes/run', '/crm/health']) assert.ok(paths.includes(p), p)
  for (const p of paths) assert.match(p, /^\/crm(\/[\w-]+)*$/, `${p} is a plain path with no query`)
})

test('a new page file is picked up without being named anywhere', () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sweep-'))
  try {
    for (const d of ['(app)/brand-new/[id]', 'login']) { fs.mkdirSync(path.join(dir, d), { recursive: true }); fs.writeFileSync(path.join(dir, d, 'page.tsx'), '') }
    fs.writeFileSync(path.join(dir, '(app)', 'layout.tsx'), '')
    assert.deepEqual(signedInPaths(pageFiles(dir)), [`/crm/brand-new/${PLACEHOLDER}`])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('pass: a redirect to the sign-in page with next to no body', () => {
  assert.deepEqual(judge(BASE, '/crm/leads', redirect()), { ok: true, why: [] })
  assert.ok(judge(BASE, '/crm/leads', redirect({ location: '/crm/login' })).ok, 'a relative Location')
  assert.ok(judge(BASE, '/crm/leads', redirect({ location: '/crm/login?next=%2Fcrm%2Fleads' })).ok, 'a Location that carries where to come back to')
  assert.ok(judge(BASE, '/crm/leads', redirect({ status: 302, bytes: MAX_BYTES })).ok, 'another redirect code, a body at the limit')
})

test('fail: anything that is not that', () => {
  const failed = (response, text) => { const v = judge(BASE, '/crm/leads', response); assert.equal(v.ok, false, text); return v.why.join('; ') }
  assert.match(failed({ status: 200, location: null, bytes: 48000 }, 'a rendered page'), /status 200 is not a redirect; body is 48000 bytes/)
  assert.match(failed({ status: 200, location: null, bytes: 0 }, 'an empty 200'), /not a redirect/)
  assert.match(failed(redirect({ bytes: MAX_BYTES + 1 }), 'a redirect that carries a body'), /over the 512 allowed/)
  assert.match(failed(redirect({ bytes: 48000 }), 'the old leak: the page inside the redirect'), /48000 bytes/)
  assert.match(failed(redirect({ location: null }), 'no Location'), /no Location/)
  assert.match(failed(redirect({ location: `${BASE}/crm` }), 'a redirect to another CRM page'), /not to the sign-in page/)
  assert.match(failed(redirect({ location: `${BASE}/crm/login/extra` }), 'a path under the sign-in page'), /not to the sign-in page/)
  assert.match(failed(redirect({ location: 'https://elsewhere.example/crm/login' }), 'a sign-in page on another site'), /not to the sign-in page/)
  assert.match(failed({ status: 404, location: null, bytes: 100 }, 'a 404'), /status 404/)
  assert.match(failed({ status: 500, location: null, bytes: 0 }, 'a server error'), /status 500/)
  assert.match(failed({ status: 304, location: `${BASE}/crm/login`, bytes: 0 }, '304 is not a redirect'), /status 304/)
  assert.equal(judge(BASE, '/crm/leads', redirect({ bytes: NaN })).ok, false, 'a byte count that is not a number')
})

test('the sign-in page itself has to answer', () => {
  assert.ok(judgeLogin({ status: 200, bytes: 9000 }).ok)
  assert.equal(judgeLogin({ status: 307, bytes: 0 }).ok, false)
  assert.equal(judgeLogin({ status: 500, bytes: 0 }).ok, false)
})

// A stand-in for fetch: records each request and answers from `answer(path, rsc)`.
function standIn(answer) {
  const asked = []
  const fetcher = async (url, init) => {
    const rsc = init.headers.RSC === '1'
    asked.push({ path: url.pathname + url.search, method: init.method, redirect: init.redirect, rsc, headers: init.headers, host: url.host })
    const a = answer(url.pathname, rsc)
    if (a === 'drop') throw Object.assign(new Error('socket hang up'), { name: 'TypeError' })
    return { status: a.status, headers: { get: (k) => (k.toLowerCase() === 'location' ? a.location ?? null : null) }, arrayBuffer: async () => Buffer.from(a.body ?? '') }
  }
  return { asked, fetcher }
}
const good = (p) => (p === '/crm/login' ? { status: 200, body: 'sign in' } : { status: 307, location: `${BASE}/crm/login` })

test('the sweep: GET only, no cookie, never follows a redirect, each path plain and as a navigation request', async () => {
  const { asked, fetcher } = standIn(good), printed = []
  const r = await sweep({ base: BASE, paths: ['/crm', '/crm/leads'], fetcher, pause: 0, print: (l) => printed.push(l) })
  assert.deepEqual(r, { failed: 0, asked: 5 })
  assert.deepEqual(asked.map((a) => `${a.rsc ? 'rsc' : 'plain'} ${a.path}`), ['plain /crm/login', 'plain /crm', 'rsc /crm', 'plain /crm/leads', 'rsc /crm/leads'])
  for (const a of asked) {
    assert.equal(a.method, 'GET')
    assert.equal(a.redirect, 'manual')
    assert.equal(a.host, 'site.example')
    assert.deepEqual(Object.keys(a.headers).filter((k) => /cookie|authorization/i.test(k)), [], 'no cookie and no credentials')
    assert.match(a.headers['User-Agent'], /falco-signed-out-sweep/)
  }
  assert.equal(printed.length, 5)
  for (const l of printed) assert.match(l, /^ok   (200|307)\s+\d+ B  (plain|rsc)\s+\/crm[\w/-]*$/, l)
})

test('the sweep fails on a leak in the navigation answer alone, and prints the size but never the body', async () => {
  const SECRET = 'Owner Name 101 Private Lane 6155550100'
  const { fetcher } = standIn((p, rsc) => (p === '/crm/leads' && rsc ? { status: 307, location: `${BASE}/crm/login`, body: SECRET.repeat(40) } : good(p)))
  const printed = []
  const r = await sweep({ base: BASE, paths: ['/crm', '/crm/leads'], fetcher, pause: 0, print: (l) => printed.push(l) })
  assert.equal(r.failed, 1)
  const bad = printed.filter((l) => l.startsWith('FAIL'))
  assert.equal(bad.length, 1)
  assert.match(bad[0], /^FAIL 307\s+1520 B  rsc\s+\/crm\/leads  <- body is 1520 bytes, over the 512 allowed$/)
  assert.ok(!printed.join('\n').includes('Private Lane') && !printed.join('\n').includes('6155550100'), 'no body text in the output')
})

test('the sweep fails on a rendered page, and a dropped connection is tried once more before it counts', async () => {
  let drops = 0
  const { asked, fetcher } = standIn((p, rsc) => {
    if (p === '/crm/health' && !rsc) return { status: 200, body: 'x'.repeat(30000) }
    if (p === '/crm/calls' && !rsc && drops++ === 0) return 'drop'
    if (p === '/crm/mail') return 'drop'
    return good(p)
  })
  const printed = []
  const r = await sweep({ base: BASE, paths: ['/crm/calls', '/crm/health', '/crm/mail'], fetcher, pause: 0, print: (l) => printed.push(l) })
  assert.equal(r.failed, 3, printed.join('\n'))
  assert.equal(asked.filter((a) => a.path === '/crm/calls' && !a.rsc).length, 2, 'the dropped request was asked again')
  assert.ok(printed.some((l) => /^ok   307\s+0 B  plain \/crm\/calls$/.test(l)), 'and passed the second time')
  assert.ok(printed.some((l) => /^FAIL 200\s+30000 B  plain \/crm\/health  <- status 200 is not a redirect; body is 30000 bytes/.test(l)))
  assert.equal(printed.filter((l) => /^FAIL none .*\/crm\/mail  <- no answer \(TypeError\)$/.test(l)).length, 2)
})

test('the workflow runs the script after a production deploy and daily, with no secrets and read-only permissions', () => {
  const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'signed-out-sweep.yml'), 'utf8')
  assert.match(yml, /deployment_status:/)
  assert.match(yml, /schedule:[^]*cron: "\d+ \d+ \* \* \*"/)
  assert.match(yml, /node scripts\/signed-out-sweep\.cjs https:\/\/falco\.llc/)
  assert.match(yml, /permissions:\s+contents: read/)
  assert.doesNotMatch(yml, /secrets\.|pull_request_target/)
  const script = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'signed-out-sweep.cjs'), 'utf8')
  assert.doesNotMatch(script, /method: '(?!GET')/, 'GET is the only method in the script')
  assert.doesNotMatch(script, /\.text\(\)|\.json\(\)/, 'the body is counted, never read as text')
})
