// node --test tests/partner-routing.test.cjs   (synthetic ids only)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(file) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const mod = { exports: {} }
  new Function('exports', 'require', 'module', out)(mod.exports, require, mod)
  return mod.exports
}
const lib = load('src/lib/partner-routing.ts')
const FIRMS = ['parks', 'mclemore']
const LEAD = '11111111-2222-4333-8444-555555555555'
const ROUTING = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE'

test('route input: accepts a known firm and trims the note', () => {
  const r = lib.parseRouteInput({ id: LEAD, firm_slug: 'parks', note: '  Sent brief to Dale.  ' }, FIRMS)
  assert.deepEqual(r, { ok: true, value: { stagingId: LEAD, firmSlug: 'parks', note: 'Sent brief to Dale.' } })
  assert.equal(lib.parseRouteInput({ id: LEAD, firm_slug: 'mclemore' }, FIRMS).value.note, '')
})

test('route input: rejects a bad lead id, an unknown firm and a bad note', () => {
  for (const body of [null, [], 'x', {}, { id: 'not-a-uuid', firm_slug: 'parks' }, { id: LEAD }, { id: LEAD, firm_slug: 'someone-else' },
    { id: LEAD, firm_slug: '' }, { id: LEAD, firm_slug: 'parks', note: 5 }, { id: LEAD, firm_slug: 'parks', note: 'x'.repeat(lib.NOTE_MAX + 1) }]) {
    const r = lib.parseRouteInput(body, FIRMS)
    assert.equal(r.ok, false, JSON.stringify(body))
    assert.ok(r.error)
  }
  // A firm is only valid if it is on the firms list passed in.
  assert.equal(lib.parseRouteInput({ id: LEAD, firm_slug: 'parks' }, []).ok, false)
})

test('outcome input: accepted, declined, no_response, and null to reopen', () => {
  for (const outcome of lib.ROUTING_OUTCOMES) {
    const r = lib.parseOutcomeInput({ routing_id: ROUTING, outcome, outcome_note: ' ok ' })
    assert.deepEqual(r, { ok: true, value: { routingId: ROUTING.toLowerCase(), outcome, note: 'ok' } })
  }
  assert.equal(lib.parseOutcomeInput({ routing_id: ROUTING, outcome: null }).value.outcome, null)
  assert.equal(lib.parseOutcomeInput({ routing_id: ROUTING, outcome: '' }).value.outcome, null)
})

test('outcome input: rejects unknown outcomes and bad ids', () => {
  assert.equal(lib.parseOutcomeInput({ routing_id: ROUTING, outcome: 'closed_won' }).ok, false)
  assert.equal(lib.parseOutcomeInput({ routing_id: ROUTING }).ok, false)
  assert.equal(lib.parseOutcomeInput({ routing_id: 'x', outcome: 'accepted' }).ok, false)
  assert.equal(lib.parseOutcomeInput({ routing_id: ROUTING, outcome: 'accepted', outcome_note: {} }).ok, false)
})

test('list badge: newest routing per lead wins, whatever order rows arrive in', () => {
  const row = (stagingId, firmName, routedAt, outcome = null) => ({ id: 'r', stagingId, firmSlug: 'x', firmName, note: '', routedBy: 'patrick', routedAt, outcome, outcomeNote: '', outcomeBy: null, outcomeAt: null })
  const tags = lib.latestByLead([row('a', 'Parks', '2026-12-01T00:00:00Z', 'declined'), row('a', 'McLemore', '2026-12-10T00:00:00Z'), row('b', 'Parks', '2026-12-05T00:00:00Z', 'accepted')])
  assert.equal(tags.size, 2)
  assert.equal(lib.routedLabel(tags.get('a')), 'Routed to McLemore')
  assert.equal(lib.routedLabel(tags.get('b')), 'Parks: accepted')
})

test('migration: separate table, service role only, no change to workflow statuses', () => {
  const sql = fs.readFileSync('supabase/migrations/20261215000100_lead_partner_routings.sql', 'utf8').toLowerCase()
  assert.match(sql, /create table if not exists public\.lead_partner_routings/)
  assert.match(sql, /enable row level security/)
  assert.match(sql, /revoke all on public\.lead_partner_routings from public, anon, authenticated/)
  assert.ok(!/create policy|grant [^;]*to (anon|authenticated)/.test(sql))
  assert.ok(!/alter table public\.dialer_lead_workflow|drop /.test(sql.replace(/--.*$/gm, '')))
  for (const o of lib.ROUTING_OUTCOMES) assert.ok(sql.includes(`'${o}'`))
})

test('api route checks the admin session before anything else', () => {
  const src = fs.readFileSync('src/app/api/crm/routing/route.ts', 'utf8')
  for (const fn of ['POST', 'PATCH']) {
    const body = src.slice(src.indexOf(`export async function ${fn}`))
    assert.match(body.split('\n')[1], /if \(!getAdminSession\(req\)\) return NextResponse\.json\(\{ error: "Not authenticated\." \}, \{ status: 401 \}\)/)
  }
})
