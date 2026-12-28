// Shared helper for the signed-in smoke tests (crm-smoke.test.cjs).
//
// It loads the site's real modules: "@/..." and relative imports are resolved
// and compiled on demand with the TypeScript already in node_modules, so a test
// names a page and gets the page, its components and its data functions as they
// ship. Only the outside edges are replaced: the Supabase client (the in-memory
// stand-in from src/lib/gate-check-db.ts), next/headers, next/navigation,
// next/link, 'server-only', the environment and fetch (which always refuses).
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript')
const React = require('react')

const ROOT = path.resolve(__dirname, '..'), SRC = path.join(ROOT, 'src')
const OPTIONS = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
const compiled = new Map()
function compile(file) {
  if (!compiled.has(file)) {
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: OPTIONS }).outputText
    compiled.set(file, new vm.Script(`(function (module, exports, require, process, console, fetch) {${js}\n})`, { filename: file }))
  }
  return compiled.get(file)
}
const find = (base) => [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile())

class Redirect extends Error { constructor(to) { super(`redirect to ${to}`); this.to = to } }
class NotFound extends Error { constructor() { super('not found') } }

/** A fresh copy of the site. `session`: 'valid', 'none' or 'forged'. `db` is a Supabase-shaped client. */
function site({ db, session = 'valid', env = {}, stubs = {} } = {}) {
  const modules = new Map(), network = []
  const processLike = { cwd: () => ROOT, env: { NODE_ENV: 'test', NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', FALCO_SESSION_SECRET: 'smoke-test-secret-smoke-test-secret-0123', ...env } }
  const quiet = { error() {}, warn() {}, log() {}, info() {}, debug() {} }
  const refuse = async (url) => { network.push(String(url && url.url ? url.url : url)); throw new Error('network is off in tests') }
  let cookie = null
  const jar = { get: (name) => (cookie && name === cookie.name ? cookie : undefined), getAll: () => (cookie ? [cookie] : []), has: (name) => Boolean(cookie && name === cookie.name) }
  const link = ({ href, children, prefetch, replace, scroll, ...rest }) => React.createElement('a', { href: typeof href === 'string' ? href : String(href?.pathname ?? ''), ...rest }, children)
  const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} }
  const outside = {
    'server-only': {}, react: { ...React, cache: (f) => f },
    '@supabase/supabase-js': { createClient: () => db ?? { from: () => { throw new Error('no database in this test') } } },
    'next/headers': { cookies: async () => jar, headers: async () => new Map() },
    'next/navigation': { redirect: (to) => { throw new Redirect(to) }, notFound: () => { throw new NotFound() }, useRouter: () => router, usePathname: () => '/crm', useSearchParams: () => new URLSearchParams() },
    'next/link': { __esModule: true, default: link },
    'next/cache': { revalidatePath() {}, revalidateTag() {}, unstable_cache: (f) => f, unstable_noStore() {} },
    ...stubs,
  }
  const load = (file) => {
    if (modules.has(file)) return modules.get(file).exports
    const m = { exports: {} }
    modules.set(file, m)
    if (file.endsWith('.json')) m.exports = JSON.parse(fs.readFileSync(file, 'utf8'))
    else compile(file).runInThisContext()(m, m.exports, (id) => get(id, file), processLike, quiet, refuse)
    return m.exports
  }
  const get = (id, parent) => {
    if (id in outside) return outside[id]
    const base = id.startsWith('@/') ? path.join(SRC, id.slice(2)) : id.startsWith('.') ? path.resolve(parent ? path.dirname(parent) : ROOT, id) : null
    if (!base) return require(id)
    if (/\.(css|svg|png|jpg|woff2?)$/.test(base)) return {}
    const file = find(base)
    if (!file) throw new Error(`cannot load ${id}${parent ? ` (from ${path.relative(ROOT, parent)})` : ''}`)
    return load(file)
  }
  if (session !== 'none') {
    const good = get('@/lib/session-signing').signSessionPayload({ kind: 'admin', nonce: 'smoke', exp: Math.floor(Date.now() / 1000) + 3600 })
    cookie = { name: get('@/lib/admin-session').ADMIN_SESSION_COOKIE, value: session === 'forged' ? `${good.split('.')[0]}.forged` : good }
  }
  return { get, network, loaded: () => [...modules.keys()].map((f) => path.relative(ROOT, f).replace(/\\/g, '/')) }
}

/** Renders a server tree to HTML, waiting for every async component. Errors
 *  under a Suspense boundary do not reject in React, so they are collected. */
async function render(element) {
  const { prerenderToNodeStream } = require('react-dom/static')
  const errors = []
  const { prelude } = await prerenderToNodeStream(element, { onError: (e) => { errors.push(e) } })
  let html = ''
  for await (const chunk of prelude) html += chunk
  return { html, errors }
}

// One term of a PostgREST or(): "column.op.value", "column.not.is.null" or "and(term,term)".
const split = (text) => { const out = []; let depth = 0, at = 0; for (let i = 0; i <= text.length; i++) { const c = text[i]; if (c === '(') depth++; if (c === ')') depth--; if (i === text.length || (c === ',' && !depth)) { out.push(text.slice(at, i)); at = i + 1 } } return out }
const field = (row, column) => { const parts = column.split(/(->>|->)/); let v = row[parts[0]] ?? null; for (let i = 2; i < parts.length; i += 2) v = v !== null && typeof v === 'object' ? v[parts[i]] ?? null : null; return v }
function term(row, text) {
  const all = text.match(/^and\(([^]*)\)$/)
  if (all) return split(all[1]).every((t) => term(row, t))
  const m = text.match(/^([\w>-]+)\.(not\.is\.null|is\.null|eq\.(.*))$/)
  if (!m) throw new Error(`smoke database: or() term ${text}`)
  const v = field(row, m[1])
  return m[2] === 'is.null' ? v === null : m[2] === 'not.is.null' ? v !== null : v !== null && String(v) === m[3]
}

/** The safety check's in-memory database (src/lib/gate-check-db.ts), unchanged,
 *  with two additions the CRM pages need: an or() that holds an and(), which is
 *  worked out here before the rest of the question is handed over, and a count
 *  of every question asked. `answers` holds what a database function returns, by
 *  name (crm-smoke-seed.cjs); `failing` set to "rpc <name>" makes that call fail as it
 *  does before its migration. Anything else it cannot answer lands in `faults`,
 *  and a test must fail on that: a page may swallow the error and render. */
const KEPT = 'crm_today_snapshot'
function database(standInDatabase, tables, failing = null, answers = {}) {
  const calls = [], faults = []
  const ask = (rows, table, steps) => {
    const inner = standInDatabase({ ...tables, [table]: rows }, failing)
    let q = inner.client.from(table)
    try { for (const [method, args] of steps) q = q[method](...args) } catch (e) { faults.push(...inner.faults); throw e }
    return Promise.resolve(q).finally(() => faults.push(...inner.faults))
  }
  const from = (table) => {
    calls.push(table)
    if (!(table in tables)) { faults.push(`table ${table}`); throw new Error(`smoke database: table ${table}`) }
    const steps = []
    let rows = tables[table]
    const q = new Proxy({}, { get: (_, method) => {
      if (method === 'then' && table === KEPT && steps.some(([m]) => m === 'upsert' || m === 'delete')) {
        // The one write a page makes: Today's five keeps its day's candidates. Held in memory, keyed by day.
        const up = steps.find(([m]) => m === 'upsert')
        if (up) tables[KEPT] = [...tables[KEPT].filter((r) => r.day !== up[1][0].day), JSON.parse(JSON.stringify(up[1][0]))]
        return (ok, no) => Promise.resolve({ data: null, error: null }).then(ok, no)
      }
      if (method === 'then') return (ok, no) => ask(rows, table, steps).then(ok, no)
      if (typeof method === 'symbol') return undefined
      return (...args) => {
        if (method === 'or' && /\band\(/.test(args[0])) { const terms = split(args[0]); rows = rows.filter((r) => terms.some((t) => term(r, t))) }
        else steps.push([method, args])
        return q
      }
    } })
    return q
  }
  const client = { from, rpc: async (name) => { calls.push(`rpc ${name}`)
    if (failing === `rpc ${name}`) return { data: null, error: { message: 'Could not find the function in the schema cache', code: 'PGRST202' } }
    if (name in answers) return { data: JSON.parse(JSON.stringify(answers[name])), error: null }
    faults.push(`rpc ${name}`); return { data: null, error: { message: 'no such function in the smoke database', code: 'PGRST202' } } } }
  return { client, calls, faults }
}

/** What a reader sees: tags, styles and scripts removed, entities decoded. */
const words = (html) => html.replace(/<(style|script|template)[^>]*>[^]*?<\/\1>/g, ' ').replace(/<!--[^]*?-->/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

module.exports = { site, render, database, words, Redirect, NotFound, React }
