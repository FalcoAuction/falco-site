// node --test tests/crm-call-drafts.test.cjs   (stubbed Twilio and Supabase; synthetic numbers only)
// Draft approval from the CRM (Approve and send, Edit then send, Discard)
// through the shared path, and the CRM calls list.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const mod = { exports: {} }
  const req = (id) => {
    if (id in stubs) return stubs[id]
    if (id === '@/lib/message-guards') return { outreachEnabled: () => true }
    if (id === '@/lib/house-opt-outs') return { houseRefusal: async () => null }
    if (id === '@/lib/paid-data') return { paidDataEnabled: async () => false }
    if (id.startsWith('@/')) throw new Error(`unstubbed import ${id}`)
    return require(id)
  }
  new Function('exports', 'require', 'module', out)(mod.exports, req, mod)
  return mod.exports
}
const calls = load('src/lib/crm-calls.ts')
const sms = load('src/lib/sms-outreach.ts', { '@/lib/supabase-admin': { supabaseAdmin: null }, '@/lib/message-guards': { outreachEnabled: () => false } })
const approval = load('src/lib/sms-draft-approval.ts', { '@/lib/crm-calls': calls, '@/lib/sms-outreach': sms })

const OWNER = '+16155550122'

/** A stubbed world: one draft, one drip sequence, a Twilio that records sends. */
function world(o = {}) {
  const draft = {
    id: 7, listing_slug: 'slug-1', to_phone: OWNER, body: 'Thanks for the time today. FALCO costs you nothing.',
    angle: 'call_follow_up', escalation_reason: 'call_follow_up', status: 'pending_approval', ...o.draft,
  }
  const w = { draft, sent: [], marked: [], rejected: [], activities: [], seqUpdates: [], leadChecks: [] }
  const seq = { id: 's1', status: 'active', step: 1, max_steps: 4, angles_used: ['opener'] }
  w.deps = {
    getPendingDraft: async (id) => (id === draft.id && draft.status === 'pending_approval' ? { ...draft } : null),
    a2pRegistered: () => o.a2p ?? true,
    quietHours: () => o.quiet ?? false,
    leadBlock: async (slug, to) => { w.leadChecks.push([slug, to]); return o.block ?? null },
    noLeadRefusal: () => o.noLead ?? null,
    // the conditional update: id + status pending_approval, all or nothing
    claim: async (id, body) => {
      if (id !== draft.id || draft.status !== 'pending_approval') return false
      Object.assign(draft, { status: 'manually_sent', twilio_status: 'sending', body }); w.claims = (w.claims ?? 0) + 1; return true
    },
    release: async (id, body) => { if (draft.twilio_status === 'sending') Object.assign(draft, { status: 'pending_approval', twilio_status: null, body }); w.released = (w.released ?? 0) + 1 },
    send: async (to, body) => {
      await new Promise((r) => setImmediate(r))
      if (o.optedOut) return { ok: false, code: 21610, error: 'unsubscribed recipient', optedOut: true }
      if (o.failAt !== undefined && w.sent.length === o.failAt) return { ok: false, code: 30003, error: 'unreachable', optedOut: false }
      w.sent.push({ to, body }); return { ok: true, sid: `SM${w.sent.length}`, status: 'queued' }
    },
    pause: async () => {},
    markSent: async (id, patch) => { w.marked.push({ id, ...patch }); Object.assign(draft, patch) },
    markRejected: async (id, reason) => { w.rejected.push({ id, reason }); draft.status = 'failed' },
    logActivity: async (a) => { w.activities.push(a) },
    isCallFollowUp: async () => o.linked ?? false,
    getSequence: async () => seq,
    updateSequence: async (id, patch) => { w.seqUpdates.push({ id, ...patch }) },
    now: () => new Date('2026-11-30T17:00:00Z'),
  }
  return w
}

test('approve sends through the shared send path, logs it, marks it sent', async () => {
  const w = world({ linked: true })
  const r = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.equal(r.ok, true); assert.equal(r.action, 'sent')
  assert.deepEqual(w.sent, [{ to: OWNER, body: w.draft.body }])
  assert.deepEqual(w.leadChecks, [['slug-1', OWNER]], 'lead re-checked at the moment of send')
  assert.equal(w.marked[0].status, 'manually_sent'); assert.equal(w.marked[0].twilio_sid, 'SM1'); assert.equal(w.marked[0].body, w.draft.body)
  assert.equal(w.activities.length, 1)
  assert.match(w.activities[0].notes, /^\[OUT\] \[approved draft\] Thanks/)
  assert.equal(w.activities[0].created_by, 'patrick')
  // already handled: a second approve sends nothing
  const again = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.deepEqual([again.ok, again.status], [false, 404]); assert.equal(w.sent.length, 1)
})

test('the CRM route and the old route call the same functions; the send is sendTwilioSms from the business number', () => {
  const server = fs.readFileSync('src/lib/sms-draft-approval-server.ts', 'utf8')
  assert.match(server, /send: \(toPhone, body\) => sendTwilioSms\(toPhone, body, o\.host\)/)
  assert.match(fs.readFileSync('src/lib/sms-outreach.ts', 'utf8'), /From: fromNumber,/)
  assert.match(fs.readFileSync('src/lib/sms-outreach.ts', 'utf8'), /const fromNumber = \(process\.env\.TWILIO_FROM_NUMBER/)
  const crm = fs.readFileSync('src/app/api/crm/drafts/[id]/route.ts', 'utf8')
  const old = fs.readFileSync('src/app/api/sms/approve-draft/route.ts', 'utf8')
  for (const src of [crm, old]) {
    assert.match(src, /import \{[^}]*approveDraft[^}]*rejectDraft[^}]*\} from "@\/lib\/sms-draft-approval"/)
    assert.doesNotMatch(src.replace(/^\/\/.*$/gm, ''), /sendTwilioSms|api\.twilio\.com/, 'no second send path')
  }
  assert.match(crm, /mode: "crm"/); assert.match(old, /mode: "legacy"/)
  // the CRM mode never relaxes a check
  assert.match(server, /o\.mode === "crm" \? crmLeadBlock\(slug, toPhone\) : legacyLeadBlock\(slug, toPhone\)/)
})

test('a do-not-call or opted-out lead blocks the send; nothing goes out, the draft stays pending', async () => {
  for (const block of [{ status: 403, error: 'Do not contact. This lead is flagged do not call.' }, { status: 403, error: 'This owner opted out of texts.' },
    { status: 409, error: 'Trustee notice on hold (stale).' }]) {
    const w = world({ block })
    const r = await approval.approveDraft(w.deps, { id: 7, body: 'edited', actor: 'patrick' })
    assert.deepEqual([r.ok, r.status, r.error], [false, block.status, block.error])
    assert.deepEqual([w.sent, w.marked, w.activities, w.seqUpdates], [[], [], [], []])
    assert.equal(w.draft.status, 'pending_approval')
  }
  // carrier opt-out (STOP at the carrier, Twilio 21610): reported, not marked sent
  const w = world({ optedOut: true })
  const r = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.deepEqual([r.ok, r.status, r.opted_out], [false, 502, true])
  assert.deepEqual([w.marked, w.activities], [[], []])
  // a draft with no lead: CRM mode refuses, legacy sends as before
  const crm = world({ draft: { listing_slug: null }, noLead: { status: 409, error: 'not tied to a lead' } })
  assert.equal((await approval.approveDraft(crm.deps, { id: 7, actor: 'patrick' })).status, 409)
  assert.equal(crm.sent.length, 0)
  const legacy = world({ draft: { listing_slug: null } })
  assert.equal((await approval.approveDraft(legacy.deps, { id: 7, actor: 'op' })).ok, true)
})

test('quiet hours and the A2P gate block before any check or send', async () => {
  let w = world({ quiet: true })
  let r = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.deepEqual([r.ok, r.status], [false, 403]); assert.match(r.error, /Quiet hours/)
  assert.deepEqual([w.sent, w.marked], [[], []])
  w = world({ a2p: false })
  r = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.deepEqual([r.ok, r.status], [false, 451]); assert.equal(w.sent.length, 0)
  for (const e of [r.error, (await approval.approveDraft(world({ quiet: true }).deps, { id: 7, actor: 'p' })).error]) assert.doesNotMatch(e, /[—–]/)
  // Both routes now block 7am CST; security-boundaries covers CRM's extra cutoff.
  const srv = load('src/lib/sms-draft-approval-server.ts', serverStubs({}))
  assert.equal(srv.legacyQuietHourCT(new Date('2026-11-30T12:59:00Z')), true)
  assert.equal(srv.legacyQuietHourCT(new Date('2026-11-30T13:00:00Z')), true, '7am CST is quiet for legacy approval too')
  assert.equal(srv.legacyQuietHourCT(new Date('2026-11-30T14:00:00Z')), false, '8am CST opens the window')
})

test('edit changes the text that is sent and stored', async () => {
  const w = world()
  const r = await approval.approveDraft(w.deps, { id: 7, body: '  Patrick here. Talk Thursday at 2.  ', actor: 'patrick' })
  assert.equal(r.ok, true)
  assert.deepEqual(w.sent.map((s) => s.body), ['Patrick here. Talk Thursday at 2.'])
  assert.equal(w.marked[0].body, 'Patrick here. Talk Thursday at 2.')
  assert.match(w.activities[0].notes, /Talk Thursday at 2\.$/)
  // the CRM route scrubs dashes from hand edits and caps the length
  const route = fs.readFileSync('src/app/api/crm/drafts/[id]/route.ts', 'utf8')
  assert.match(route, /text = typeof body\.body === "string" \? humanizeDraft\(body\.body\) : ""/)
  assert.match(route, /text\.length > MAX_DRAFT_CHARS/)
  assert.equal(sms.humanizeDraft('Thanks — talk soon'), 'Thanks, talk soon')
})

test('discard sends nothing and marks the draft rejected', async () => {
  const w = world()
  const r = await approval.rejectDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.deepEqual(r, { ok: true, action: 'rejected' })
  assert.deepEqual(w.sent, []); assert.deepEqual(w.marked, []); assert.deepEqual(w.activities, [])
  assert.deepEqual(w.rejected, [{ id: 7, reason: 'rejected_by_patrick' }])
  assert.equal((await approval.rejectDraft(w.deps, { id: 7, actor: 'patrick' })).status, 404)
})

test('a call follow-up never advances the drip; a campaign draft through the old route still does', async () => {
  // call follow-up, linked from crm_calls.sms_draft_id
  let w = world({ linked: true, draft: { angle: 'specific_filing', escalation_reason: null } })
  let r = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.equal(r.advancedDrip, false); assert.deepEqual(w.seqUpdates, [])
  // call follow-up by its own tag
  w = world()
  r = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.equal(r.advancedDrip, false); assert.deepEqual(w.seqUpdates, [])
  // campaign draft approved through the old route (same function, legacy wiring)
  w = world({ draft: { angle: 'specific_filing', escalation_reason: 'campaign_dry_run' } })
  r = await approval.approveDraft(w.deps, { id: 7, actor: 'dialer' })
  assert.equal(r.advancedDrip, true)
  assert.equal(w.seqUpdates.length, 1)
  assert.deepEqual([w.seqUpdates[0].id, w.seqUpdates[0].step, w.seqUpdates[0].status], ['s1', 2, 'active'])
  assert.deepEqual(w.seqUpdates[0].angles_used, ['opener', 'specific_filing'])
  assert.ok(w.seqUpdates[0].next_send_at)
  // kind labels for the review list
  assert.equal(approval.draftKind({ angle: 'x', escalation_reason: 'campaign_dry_run' }, false), 'campaign')
  assert.equal(approval.draftKind({ angle: 'x', escalation_reason: 'campaign_dry_run' }, true), 'call_follow_up')
  assert.equal(approval.draftKind({ angle: null, escalation_reason: 'low_confidence' }, false), 'reply')
})

// ── Server wiring: the CRM lead check, against a stubbed Supabase ──

function fakeDb(tables) {
  return {
    from(table) {
      const rows = tables[table] ?? []
      const q = {
        select: () => q, eq: () => q, in: () => q, limit: () => q, order: () => q, range: () => q, not: () => q, or: () => q, is: () => q,
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res, rej) => Promise.resolve({ data: rows, error: null }).then(res, rej),
      }
      return q
    },
  }
}
function serverStubs({ metadata = [{}], logged = false, stopped = false, tables = {}, hold = null }) {
  return {
    'server-only': {},
    '@/lib/supabase-admin': { supabaseAdmin: fakeDb({ homeowner_requests_staging: [{ id: 'st1', alternate_phones: [], staging_status: 'staged' }], sms_outreach_state: [], ...tables }) },
    '@/lib/trustee-notice': { trusteeNoticeHold: (pm) => (pm && pm.trustee_hold) || null },
    '@/lib/sms-outreach': sms,
    '@/lib/crm-data': { getLead: async () => ({ lead: {} }) },
    '@/lib/lead-contact': { contactHoldReason: () => hold },
    '@/lib/chattanooga-research': { rankedCodeCaseIds: async () => new Set() },
    '@/lib/crm-calls': calls,
    '@/lib/crm-calls-server': { dncInputs: async () => ({ metadata, doNotCallLogged: logged }), textedStop: async () => { if (stopped === 'down') throw Error('down'); return stopped }, isCallFollowUpDraft: async () => false },
  }
}

test('CRM lead check: do not call, registry, logged do_not_call, opted out, holds', async () => {
  const check = (o) => load('src/lib/sms-draft-approval-server.ts', serverStubs(o)).crmLeadBlock('slug-1', OWNER)
  assert.equal(await check({}), null)
  assert.equal((await check({ metadata: [{ dnc: true }] })).status, 403)
  assert.equal((await check({ stopped: true })).status, 403)
  assert.equal((await check({ stopped: 'down' })).status, 503)
  assert.equal((await check({ metadata: [{}, { dnc_status: 'dnc' }] })).status, 403, 'staging flag counts too')
  assert.match((await check({ metadata: [{ batchdata_skip_trace: { all_phones: [{ phone: '6155550122', dnc: true }] } }] })).error, /registry/)
  assert.match((await check({ logged: true })).error, /do not call/)
  assert.match((await check({ tables: { sms_outreach_state: [{ status: 'opted_out' }] } })).error, /opted out/)
  assert.equal((await check({ metadata: [{ trustee_hold: 'stale' }] })).status, 409)
  assert.match((await check({ hold: 'research-only record.' })).error, /on hold/)
  assert.equal((await check({ metadata: [] })).status, 409, 'an unverifiable lead is not texted')
})

// ── Routes: auth on every new route, no phone number in responses ──

const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) }

test('auth is required on the new draft route; nothing runs without the CRM session', async () => {
  let touched = 0
  const spy = new Proxy({}, { get: () => { touched++; return () => { throw new Error('should not run') } } })
  const route = load('src/app/api/crm/drafts/[id]/route.ts', {
    'next/server': { NextResponse }, '@/lib/admin-session': { getAdminSession: () => null },
    '@/lib/supabase-admin': { supabaseAdmin: {} }, '@/lib/sms-outreach': sms, '@/lib/sms-draft-approval': spy, '@/lib/sms-draft-approval-server': spy,
  })
  for (const action of ['approve', 'edit', 'discard']) {
    const res = await route.POST({ json: async () => ({ action, body: 'x' }), headers: new Map() }, { params: Promise.resolve({ id: '7' }) })
    assert.equal(res.status, 401)
  }
  // only module-level reads, never a call
  assert.equal(touched, 0)
  // the old route still needs the dialer or operator session
  assert.match(fs.readFileSync('src/app/api/sms/approve-draft/route.ts', 'utf8'), /const session = getDialerOrOperatorSession\(req\)\s*if \(!session\) \{\s*return NextResponse\.json\(\{ error: "Not authenticated\." \}, \{ status: 401 \}\)/)
  // the new pages live under the session-gated (app) layout
  for (const p of ['src/app/crm/(app)/calls/page.tsx', 'src/app/crm/(app)/drafts/page.tsx']) assert.ok(fs.existsSync(p), p)
  assert.match(fs.readFileSync('src/app/crm/(app)/layout.tsx', 'utf8'), /if \(!\(await readAdminSessionFromCookies\(\)\)\) redirect\("\/crm\/login"\)/)
})

test('the draft route sends and discards through the shared functions, with no number in the reply', async () => {
  const seen = []
  const fake = {
    MAX_DRAFT_CHARS: 1000,
    approveDraft: async (deps, o) => { seen.push(['approve', o.body]); return o.body === 'fail' ? { ok: false, status: 502, error: 'Twilio: 21211 The To number +16155550122 is invalid' } : { ok: true, action: 'sent', sid: 'SM1', parts: 1, advancedDrip: false } },
    rejectDraft: async () => { seen.push(['discard']); return { ok: true, action: 'rejected' } },
  }
  const route = load('src/app/api/crm/drafts/[id]/route.ts', {
    'next/server': { NextResponse }, '@/lib/admin-session': { getAdminSession: () => ({ ok: true }) },
    '@/lib/supabase-admin': { supabaseAdmin: {} }, '@/lib/sms-outreach': sms, '@/lib/sms-draft-approval': fake,
    '@/lib/sms-draft-approval-server': { approvalDeps: (o) => ({ mode: o.mode }) },
  })
  const post = (b, id = '7') => route.POST({ json: async () => b, headers: { get: () => 'falco.test' } }, { params: Promise.resolve({ id }) })
  assert.deepEqual((await post({ action: 'approve' })).body, { ok: true, action: 'sent', parts: 1 })
  assert.equal((await post({ action: 'edit', body: 'Talk soon — Patrick' })).status, 200)
  assert.deepEqual((await post({ action: 'discard' })).body, { ok: true, action: 'discarded' })
  assert.deepEqual(seen, [['approve', null], ['approve', 'Talk soon, Patrick'], ['discard']])
  assert.equal((await post({ action: 'edit', body: '   ' })).status, 400)
  assert.equal((await post({ action: 'edit', body: 'x'.repeat(1001) })).status, 400)
  assert.equal((await post({ action: 'send-all' })).status, 400)
  assert.equal((await post({ action: 'approve' }, 'abc')).status, 404)
  const failed = await post({ action: 'edit', body: 'fail' })
  assert.equal(failed.status, 502)
  assert.doesNotMatch(JSON.stringify(failed.body), /555/)
})

// ── Calls list ──

test('calls list: links leads and inbox records, masks every number to the last four digits', () => {
  const base = { direction: 'inbound', listing_slug: null, staging_id: null, owner_label: null, to_phone: '+16155550100', from_phone: '+16155550199', inbox_kind: null, inbox_id: null }
  assert.deepEqual(calls.callWho({ ...base, listing_slug: 'slug-1', staging_id: 'a1b2', owner_label: 'Pat Owner' }), { kind: 'lead', label: 'Pat Owner', href: '/crm/leads/a1b2' })
  assert.deepEqual(calls.callWho({ ...base, listing_slug: 'slug 1' }), { kind: 'lead', label: 'Lead', href: '/crm/l/slug%201' })
  assert.deepEqual(calls.callWho({ ...base, direction: 'outbound', owner_label: 'Sam Seller', inbox_kind: 'buyer', inbox_id: '42' }),
    { kind: 'inbox', label: 'Sam Seller', href: '/crm/inbox?tab=buyers#buyer-42' })
  const unknown = calls.callWho(base)
  assert.deepEqual(unknown, { kind: 'unknown', label: 'Unknown caller, ending 0199', href: null })
  const oldInbox = calls.callWho({ ...base, direction: 'outbound', owner_label: 'Sam Seller' })
  assert.equal(oldInbox.label, 'Sam Seller (inbox), ending 0100')
  for (const w of [unknown, oldInbox]) assert.doesNotMatch(w.label, /\d{5,}|555/)
  assert.equal(calls.maskPhone(null), 'number unknown')
  // the page renders who/describeCall only, never a raw number column
  const page = fs.readFileSync('src/app/crm/(app)/calls/page.tsx', 'utf8')
  assert.doesNotMatch(page, /to_phone|from_phone/)
  assert.match(page, /review === "1"/)
  assert.match(page, /CALL_STATE_LABELS\[c\.ai_status\]/)
  const drafts = fs.readFileSync('src/app/crm/(app)/drafts/page.tsx', 'utf8')
  assert.match(drafts, /To \{maskPhone\(d\.to_phone\)\}/)
  assert.doesNotMatch(drafts.replace(/maskPhone\(d\.to_phone\)/g, ''), /to_phone/)
})

test('calls list query: newest first, paged, needs-review filter; inbox refs only when migrated', async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({ id: `c${i}`, listing_slug: i % 2 ? 'slug' : null, created_at: '2026-11-28T00:00:00Z' }))
  const ops = []
  let n = 0
  const db = {
    from(table) {
      const call = ++n // 1: the list query; 2: inbox refs, failing as if not migrated
      const q = {
        select: (c) => { ops.push([table, 'select', c]); return q }, eq: (k, v) => { ops.push([table, 'eq', k, v]); return q },
        order: (k, o) => { ops.push([table, 'order', k, o.ascending]); return q }, range: (a, b) => { ops.push([table, 'range', a, b]); return q },
        in: () => q, limit: () => q, is: () => q, or: () => q, not: () => q,
        then: (res) => Promise.resolve(call === 1 ? { data: rows, error: null } : { data: null, error: { code: '42703' } }).then(res),
      }
      return q
    },
  }
  const srv = load('src/lib/crm-calls-server.ts', {
    'server-only': {}, '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/dialer-data': {}, '@/lib/crm-activity-guard': {}, '@/lib/crm-data': {},
    '@/lib/lead-contact': {}, '@/lib/chattanooga-research': {}, '@/lib/pilot-review': {}, '@/lib/dialer-types': {}, '@/lib/trustee-notice': {},
    '@/lib/sms-outreach': sms, '@/lib/crm-calls': calls,
  })
  const r = await srv.listRecentCalls({ page: 2, needsReview: true })
  assert.equal(r.calls.length, 25); assert.equal(r.more, true); assert.equal(r.error, false)
  assert.ok(ops.some((o) => o[1] === 'eq' && o[2] === 'ai_status' && o[3] === 'needs_review'))
  assert.ok(ops.some((o) => o[1] === 'order' && o[2] === 'created_at' && o[3] === false))
  assert.ok(ops.some((o) => o[1] === 'range' && o[2] === 25 && o[3] === 50))
  const sel = ops.find((o) => o[1] === 'select')[2]
  assert.doesNotMatch(sel, /transcript|\*/, 'no transcripts read for the list')
})

test('migration is additive and the inbox insert survives it not being applied', () => {
  const sql = fs.readFileSync('supabase/migrations/20261128000600_crm_calls_list.sql', 'utf8')
  assert.doesNotMatch(sql, /\b(drop|delete|truncate|rename)\b/i)
  assert.match(sql, /add column if not exists inbox_kind/)
  const server = fs.readFileSync('src/lib/crm-calls-server.ts', 'utf8')
  assert.match(server, /error\.code === "PGRST204" \|\| error\.code === "42703"/)
  assert.match(fs.readFileSync('src/app/api/crm/calls/route.ts', 'utf8'), /inbox: \{ kind, id \}/)
  assert.match(fs.readFileSync('src/app/crm/(app)/inbox/inbox-item.tsx', 'utf8'), /<li id=\{`\$\{lead\.kind\}-\$\{lead\.id\}`\}>/)
})

test('waiting count: nav item and the existing SMS digest tile count every pending draft', () => {
  const layout = fs.readFileSync('src/app/crm/(app)/layout.tsx', 'utf8')
  assert.match(layout, /\{ href: "\/crm\/drafts", label: "Texts to approve", icon: "text", count: drafts \|\| null \}/)
  assert.match(layout, /\{ href: "\/crm\/calls", label: "Calls", icon: "calls" \}/)
  const digest = fs.readFileSync('src/app/api/cron/sms-digest/route.ts', 'utf8')
  assert.match(digest, /\.select\("id", \{ count: "exact", head: true \}\)\s*\.eq\("status", "pending_approval"\)/)
  assert.match(digest, /pending_total: pendingTotal/)
})

// ── No double sends ──

test('two approvals of the same draft at once: exactly one send', async () => {
  const w = world()
  const [a, b] = await Promise.all([
    approval.approveDraft(w.deps, { id: 7, actor: 'patrick' }),
    approval.approveDraft(w.deps, { id: 7, body: 'edited at the same time', actor: 'dialer' }),
  ])
  assert.equal(w.sent.length, 1)
  assert.deepEqual([a.ok, b.ok].sort(), [false, true])
  assert.equal([a, b].find((r) => !r.ok).status, 409)
  assert.equal(w.marked.length, 1); assert.equal(w.activities.length, 1)
})

test('a failed send releases the claim; a partly sent text never does', async () => {
  let w = world({ failAt: 0 })
  const r = await approval.approveDraft(w.deps, { id: 7, body: 'edited', actor: 'patrick' })
  assert.deepEqual([r.ok, r.status], [false, 502])
  assert.equal(w.released, 1)
  assert.deepEqual([w.draft.status, w.draft.twilio_status, w.draft.body], ['pending_approval', null, 'Thanks for the time today. FALCO costs you nothing.'])
  assert.deepEqual([w.marked, w.activities], [[], []])
  // approvable again afterwards
  w.deps.send = async (to, body) => { w.sent.push({ to, body }); return { ok: true, sid: 'SM9', status: 'queued' } }
  assert.equal((await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })).ok, true)
  assert.equal(w.sent.length, 1)
  // two-part text, second part fails: kept as sent, never released
  const long = 'First part of the follow up text goes here.\n\nSecond part of the follow up text goes here.'
  w = world({ failAt: 1, draft: { body: long } })
  const p = await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })
  assert.equal(p.ok, false); assert.match(p.error, /Only part/)
  assert.equal(w.released, undefined)
  assert.deepEqual([w.draft.status, w.draft.escalation_reason, w.draft.body], ['manually_sent', 'partial_send', 'First part of the follow up text goes here.'])
  assert.equal((await approval.approveDraft(w.deps, { id: 7, actor: 'patrick' })).status, 404, 'cannot be re-approved into a repeat')
})

/** In-memory Supabase: filters, conditional update with select, applied in one step. */
function memoryDb(tables) {
  return {
    tables,
    from(table) {
      const rows = (tables[table] ??= [])
      const filters = []; let patch = null; let inserted = null
      const match = (r) => filters.every(([k, v]) => (r[k] ?? null) === v)
      const run = () => {
        if (inserted) { rows.push(inserted); return { data: [inserted], error: null } }
        const hit = rows.filter(match)
        if (patch) hit.forEach((r) => Object.assign(r, patch))
        return { data: hit.map((r) => ({ ...r })), error: null }
      }
      const q = {
        select: () => q, eq: (k, v) => { filters.push([k, v]); return q }, in: () => q, limit: () => q, order: () => q,
        update: (p) => { patch = p; return q }, insert: (r) => { inserted = { ...r }; return q },
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (res, rej) => Promise.resolve(run()).then(res, rej),
      }
      return q
    },
  }
}

test('server wiring: the claim is one conditional update; concurrent approvals through the old route send once', async () => {
  const db = memoryDb({
    sms_messages: [{ id: 7, listing_slug: 'slug-1', to_phone: OWNER, body: 'Campaign opener text here.', status: 'pending_approval', angle: 'specific_filing', escalation_reason: 'campaign_dry_run', twilio_status: null }],
    homeowner_requests: [{ source: 'bot', pipeline_lead_key: 'slug-1', phone_metadata: {} }],
    sms_outreach_state: [{ id: 's1', listing_slug: 'slug-1', status: 'active', step: 0, max_steps: 4, angles_used: [] }],
    dialer_activities: [], crm_calls: [],
  })
  const sends = []
  let fail = false
  const stubs = serverStubs({})
  stubs['@/lib/supabase-admin'] = { supabaseAdmin: db }
  stubs['@/lib/sms-outreach'] = { ...sms, sendTwilioSms: async (to, body) => {
    await new Promise((r) => setImmediate(r))
    if (fail) return { ok: false, code: null, error: 'down', optedOut: false }
    sends.push(body); return { ok: true, sid: 'SM1', status: 'queued' }
  } }
  const srv = load('src/lib/sms-draft-approval-server.ts', stubs)
  process.env.TWILIO_A2P_REGISTERED = '1'
  const deps = () => ({ ...srv.approvalDeps({ host: 'falco.test', mode: 'legacy' }), quietHours: () => false })

  fail = true
  assert.equal((await approval.approveDraft(deps(), { id: 7, actor: 'op' })).status, 502)
  assert.deepEqual([db.tables.sms_messages[0].status, db.tables.sms_messages[0].twilio_status], ['pending_approval', null], 'released')

  fail = false
  const results = await Promise.all([1, 2, 3].map(() => approval.approveDraft(deps(), { id: 7, actor: 'op' })))
  assert.equal(sends.length, 1, 'exactly one Twilio send')
  assert.equal(results.filter((r) => r.ok).length, 1)
  assert.deepEqual(results.filter((r) => !r.ok).map((r) => r.status), [409, 409])
  const row = db.tables.sms_messages[0]
  assert.deepEqual([row.status, row.twilio_status, row.twilio_sid], ['manually_sent', 'queued', 'SM1'])
  assert.equal(db.tables.sms_outreach_state[0].step, 1, 'campaign drip advanced once')
  assert.equal(db.tables.dialer_activities.length, 1)
  delete process.env.TWILIO_A2P_REGISTERED
  // "sending" is a value the digest already counts as in flight
  assert.match(fs.readFileSync('src/app/api/cron/sms-digest/route.ts', 'utf8'), /\["queued", "sending", "sent", "accepted"\]/)
})

test('drafts page labels each draft with owner and street, key as a secondary line', () => {
  const page = fs.readFileSync('src/app/crm/(app)/drafts/page.tsx', 'utf8')
  assert.match(page, /const name = \[lead\?\.owner, lead\?\.street\]\.filter\(Boolean\)\.join\(" · "\)/)
  assert.match(page, /className="crm-faint" style=\{\{ fontSize: 11\.5 \}\}>\{d\.listing_slug\}/)
})
