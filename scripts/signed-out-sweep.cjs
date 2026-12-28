#!/usr/bin/env node
// Signed-out sweep: asks the live site for every signed-in CRM page with no
// session, once as a browser and once as a Next navigation request (RSC: 1),
// and fails unless each answer is a redirect to the sign-in page with next to
// no body. A CRM page once sent its content to signed-out visitors inside the
// response that carried the redirect; this is the check from the outside that
// it cannot come back unseen.
//
//   node scripts/signed-out-sweep.cjs [base URL]     (default https://falco.llc)
//
// The list of paths is read from the route files (src/app/crm/**/page.tsx), so
// a new page is covered without being named here. It sends GET requests only,
// with no cookie, one at a time with a pause between them, and prints paths,
// status codes and byte counts. It never prints a response body. It needs no
// secret. Run by .github/workflows/signed-out-sweep.yml.
const fs = require('node:fs'), path = require('node:path')

const DEFAULT_BASE = 'https://falco.llc'
const LOGIN = '/crm/login'
// A redirect has no body to speak of (the proxy's is empty). A page does not fit in this.
const MAX_BYTES = 512
const PAUSE_MS = 400
const TIMEOUT_MS = 20000
// Stands in for every [id], [slug] and the like. It names no lead, firm or person.
const PLACEHOLDER = '00000000-0000-4000-8000-000000000000'
const AGENT = 'falco-signed-out-sweep/1 (the site checking its own sign-in gate)'
const REDIRECTS = new Set([301, 302, 303, 307, 308])

/** Every page.tsx under a directory, as paths relative to it with forward slashes. */
function pageFiles(dir, under = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = under ? `${under}/${e.name}` : e.name
    return e.isDirectory() ? pageFiles(path.join(dir, e.name), rel) : /^page\.(tsx|ts|jsx|js)$/.test(e.name) ? [rel] : []
  }).sort()
}

/** The address a route file answers at, or null when it has none of its own.
 *  "(app)/leads/[id]/page.tsx" under "/crm" is "/crm/leads/<placeholder>". */
function routePath(file, prefix = '/crm', placeholder = PLACEHOLDER) {
  const parts = []
  for (const seg of file.split('/').slice(0, -1)) {
    if (/^\(\.+\)/.test(seg) || seg.startsWith('_')) return null // intercepting route, private folder
    if (/^\(.*\)$/.test(seg) || seg.startsWith('@')) continue // route group, parallel slot: not in the address
    parts.push(/^\[.*\]$/.test(seg) ? placeholder : seg)
  }
  return [prefix, ...parts].join('/')
}

/** The signed-in paths to ask for: every CRM page except the sign-in page itself. */
function signedInPaths(files, prefix = '/crm') {
  const paths = files.map((f) => routePath(f, prefix)).filter((p) => p && p !== LOGIN && !p.startsWith(`${LOGIN}/`))
  return [...new Set(paths)].sort()
}

/** Pass or fail for one answer. `response`: { status, location, bytes }. Never looks at the body. */
function judge(base, requestPath, response, maxBytes = MAX_BYTES) {
  const why = []
  if (!REDIRECTS.has(response.status)) why.push(`status ${response.status} is not a redirect`)
  else {
    let to = null
    try { to = new URL(response.location ?? '', new URL(requestPath, base)) } catch { /* no usable Location */ }
    if (!response.location || !to) why.push('redirect with no Location')
    else if (to.origin !== new URL(base).origin || to.pathname !== LOGIN) why.push('redirect is not to the sign-in page')
  }
  if (!(response.bytes <= maxBytes)) why.push(`body is ${response.bytes} bytes, over the ${maxBytes} allowed`)
  return { ok: why.length === 0, why }
}

/** The sign-in page itself has to answer, or every redirect above leads nowhere. */
const judgeLogin = (response) => (response.status === 200 ? { ok: true, why: [] } : { ok: false, why: [`the sign-in page answered ${response.status}`] })

const line = (verdict, kind, requestPath, response) =>
  `${verdict.ok ? 'ok  ' : 'FAIL'} ${String(response.status).padEnd(5)} ${String(response.bytes).padStart(8)} B  ${kind.padEnd(5)} ${requestPath}${verdict.ok ? '' : `  <- ${verdict.why.join('; ')}`}`

/** One GET, never following a redirect. Returns the status, where it points and how many bytes came back. */
async function get(base, requestPath, headers, fetcher = fetch) {
  const res = await fetcher(new URL(requestPath, base), { method: 'GET', redirect: 'manual', headers: { 'User-Agent': AGENT, ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const bytes = (await res.arrayBuffer()).byteLength
  return { status: res.status, location: res.headers.get('location'), bytes }
}

/** The whole sweep. Returns the printed lines and the number of failures. */
async function sweep({ base, paths, fetcher = fetch, pause = PAUSE_MS, print = console.log }) {
  const wait = () => new Promise((r) => setTimeout(r, pause))
  let failed = 0, asked = 0
  const one = async (kind, requestPath, headers, decide) => {
    if (asked++) await wait()
    let response
    try { response = await get(base, requestPath, headers, fetcher) } catch {
      // A dropped connection is tried once more before it counts.
      await wait()
      try { response = await get(base, requestPath, headers, fetcher) } catch (e) {
        failed++
        print(`FAIL ${'none'.padEnd(5)} ${'0'.padStart(8)} B  ${kind.padEnd(5)} ${requestPath}  <- no answer (${e && e.name ? e.name : 'error'})`)
        return
      }
    }
    const verdict = decide(response)
    if (!verdict.ok) failed++
    print(line(verdict, kind, requestPath, response))
  }
  await one('plain', LOGIN, {}, judgeLogin)
  for (const p of paths) {
    await one('plain', p, {}, (r) => judge(base, p, r))
    await one('rsc', p, { RSC: '1' }, (r) => judge(base, p, r))
  }
  return { failed, asked }
}

async function main() {
  const base = (process.argv[2] || process.env.SWEEP_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '')
  let url
  try { url = new URL(base) } catch { url = null }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search) {
    console.log('Signed-out sweep: the base URL must be a plain https address. Nothing was requested.')
    process.exit(2)
  }
  const dir = path.join(__dirname, '..', 'src', 'app', 'crm')
  const paths = signedInPaths(pageFiles(dir))
  if (!paths.length) {
    console.log('Signed-out sweep: no CRM page files were found, so there is nothing to check. Failing so this is seen.')
    process.exit(2)
  }
  console.log(`Signed-out sweep of ${url.origin}: ${paths.length} signed-in paths, each asked for twice with no session.`)
  const { failed, asked } = await sweep({ base: url.origin, paths })
  console.log(failed ? `${failed} of ${asked} answers failed. A signed-out visitor may be getting a CRM page.` : `All ${asked} answers passed.`)
  process.exit(failed ? 1 : 0)
}

if (require.main === module) main()

module.exports = { pageFiles, routePath, signedInPaths, judge, judgeLogin, sweep, line, MAX_BYTES, PLACEHOLDER, LOGIN }
