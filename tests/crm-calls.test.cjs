// node --test tests/crm-calls.test.cjs   (stubbed Twilio, model and CRM; synthetic numbers only)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const ts = require('typescript')

function load(file, stubs = {}) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const mod = { exports: {} }
  const req = (id) => (id in stubs ? stubs[id] : require(id))
  new Function('exports', 'require', 'module', out)(mod.exports, req, mod)
  return mod.exports
}
const lib = load('src/lib/crm-calls.ts')
const sms = load('src/lib/sms-outreach.ts', { '@/lib/supabase-admin': { supabaseAdmin: null }, '@/lib/message-guards': { outreachEnabled: () => false } })

const BUSINESS = '+16155550100', OPERATOR = '+16155550111', OWNER = '+16155550122'
const ENV = { sid: 'ACtest', token: 'tok', from: BUSINESS, operator: OPERATOR }

test('bridge TwiML: notice always played, business number is caller ID, dual-channel recording', () => {
  const x = lib.bridgeTwiml({ label: 'Smith & Sons', ownerE164: OWNER, callerId: BUSINESS, base: 'https://falco.test', callId: 'abc' })
  assert.match(x, /<Say>Connecting to Smith &amp; Sons\. This call may be recorded\.<\/Say>/)
  assert.match(x, new RegExp(`<Dial callerId="\\${BUSINESS}"`))
  assert.match(x, /record="record-from-answer-dual"/)
  assert.match(x, new RegExp(`<Number url="https://falco.test/api/voice/whisper\\?c=abc">\\${OWNER}</Number>`))
  assert.ok(!x.includes(OPERATOR), 'operator number is not in the bridge TwiML')
  // what the owner hears before being connected
  assert.match(lib.sayTwiml(lib.RECORDING_NOTICE), /<Say>This call may be recorded\.<\/Say>/)
  assert.equal(lib.RECORDING_NOTICE, 'This call may be recorded.')
})

test('inbound TwiML: caller hears the recorded greeting, the operator leg plays nothing', () => {
  const x = lib.inboundTwiml({ operatorE164: OPERATOR, base: 'https://falco.test', callId: 'id1' })
  assert.match(x, /^<\?xml[^>]+><Response><Play>https:\/\/falco\.test\/media\/falco-greeting\.mp3<\/Play><Dial /)
  assert.match(x, new RegExp(`<Number>\\${OPERATOR}</Number>`), 'no whisper on the operator leg')
  assert.ok(fs.statSync('public/media/falco-greeting.mp3').size > 10000, 'the greeting file ships with the site')
  assert.match(x, /record="record-from-answer-dual"/)
  assert.match(x, /action="https:\/\/falco.test\/api\/voice\/dial-done\?c=id1"/)
  assert.doesNotMatch(x, /callerId=/, 'no business number given: the caller\'s own number passes through')
  const shown = lib.inboundTwiml({ operatorE164: OPERATOR, callerId: '+16295550100', base: 'https://falco.test', callId: 'id1' })
  assert.match(shown, /<Dial callerId="\+16295550100" timeout="20"/, 'the operator sees the business number ringing')
  const vm = lib.voicemailTwiml({ base: 'https://falco.test', callId: 'id1' })
  assert.match(vm, /<Record [^>]*recordingStatusCallback="https:\/\/falco.test\/api\/voice\/recording\?c=id1"/)
  assert.match(vm, /<Response><Play>https:\/\/falco\.test\/media\/falco-voicemail\.mp3<\/Play><Record /)
  assert.ok(fs.statSync('public/media/falco-voicemail.mp3').size > 10000, 'the voicemail message ships with the site')
  assert.match(vm, /action="https:\/\/falco.test\/api\/voice\/hangup"/, 'voicemail does not loop back into dial-done')
})

test('nothing returned to the browser carries the operator number or a phone', () => {
  const src = fs.readFileSync('src/app/api/crm/calls/route.ts', 'utf8')
  for (const m of src.matchAll(/NextResponse\.json\(([^)]*)\)/g)) assert.doesNotMatch(m[1].replace(/"[^"]*"/g, '""'), /operator|phone|env\./i)
  for (const r of [lib.callRefusal({ env: ENV, slug: 's', holdReason: null, phone: OWNER, dnc: 'x', quiet: false }),
    lib.callRefusal({ env: { ...ENV, operator: '' }, slug: 's', holdReason: null, phone: OWNER, dnc: null, quiet: false })]) {
    assert.doesNotMatch(r.error, /\d{7}/)
  }
  const client = fs.readFileSync('src/app/crm/(app)/leads/[id]/call-actions.tsx', 'utf8')
  assert.doesNotMatch(client, /FALCO_OPERATOR_PHONE|tel:/)
})

test('Twilio signature: accepts a correctly signed request, rejects tampering', () => {
  const url = 'https://falco.test/api/voice/bridge?c=abc'
  const params = { CallSid: 'CA123', From: OPERATOR, To: OWNER, CallStatus: 'in-progress' }
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('')
  const good = crypto.createHmac('sha1', 'tok').update(data).digest('base64')
  assert.equal(lib.twilioSignature('tok', url, params), good)
  assert.equal(lib.validTwilioSignature('tok', good, url, params), true)
  assert.equal(lib.validTwilioSignature('tok', good, url, { ...params, To: '+16155550199' }), false)
  assert.equal(lib.validTwilioSignature('tok', good, 'https://falco.test/api/voice/bridge', params), false, 'query string is signed')
  assert.equal(lib.validTwilioSignature('other', good, url, params), false)
  assert.equal(lib.validTwilioSignature('tok', null, url, params), false)
  assert.equal(lib.validTwilioSignature('', good, url, params), false)
  assert.equal(lib.validTwilioSignature('tok', 'short', url, params), false)
})

test('call refusals: env, no pipeline key, hold, no phone, do not call, quiet hours', () => {
  const ok = { env: ENV, slug: 's', holdReason: null, phone: '6155550122', dnc: null, quiet: false }
  assert.equal(lib.callRefusal(ok), null)
  const missing = lib.callRefusal({ ...ok, env: { ...ENV, operator: '', from: '' } })
  assert.equal(missing.status, 503)
  assert.match(missing.error, /TWILIO_FROM_NUMBER, FALCO_OPERATOR_PHONE missing/)
  assert.equal(lib.callRefusal({ ...ok, env: { ...ENV, operator: '123' } }).status, 503)
  assert.equal(lib.callRefusal({ ...ok, slug: null }).status, 409)
  assert.match(lib.callRefusal({ ...ok, holdReason: 'research-only record.' }).error, /on hold/)
  assert.match(lib.callRefusal({ ...ok, phone: null }).error, /No phone on file/)
  assert.equal(lib.callRefusal({ ...ok, dnc: 'This lead is flagged do not call.' }).status, 403)
  assert.match(lib.callRefusal({ ...ok, quiet: true }).error, /calling hours/)
  // a hold wins over a missing phone and a DNC flag
  assert.match(lib.callRefusal({ ...ok, holdReason: 'x', phone: null, dnc: 'y' }).error, /on hold/)
  assert.equal(lib.quietHours(new Date('2026-11-28T13:59:00Z')), true, '7:59am CST')
  assert.equal(lib.quietHours(new Date('2026-11-28T14:00:00Z')), false, '8:00am CST')
  assert.equal(lib.quietHours(new Date('2026-07-01T02:00:00Z')), true, '9:00pm CDT')
})

test('do-not-call flags: lead flags, registry flags on the dialed number, logged outcome', () => {
  const base = { dialed: '6155550122', primary: '(615) 555-0122', metadata: [], alternatePhones: [], doNotCallLogged: false }
  assert.equal(lib.dncReason(base), null)
  assert.match(lib.dncReason({ ...base, metadata: [{ dnc: true }] }), /flagged do not call/)
  assert.match(lib.dncReason({ ...base, metadata: [null, { dnc: 'true' }] }), /flagged/)
  assert.match(lib.dncReason({ ...base, metadata: [{ dnc_status: 'DNC' }] }), /flagged/)
  assert.match(lib.dncReason({ ...base, metadata: [{ batchdata_skip_trace: { primary_dnc: true } }] }), /registry/)
  assert.equal(lib.dncReason({ ...base, dialed: '6155550133', metadata: [{ batchdata_skip_trace: { primary_dnc: true } }] }), null, 'registry flag is per number')
  assert.match(lib.dncReason({ ...base, metadata: [{ batchdata_skip_trace: { all_phones: [{ phone: '16155550122', dnc: true }] } }] }), /registry/)
  assert.match(lib.dncReason({ ...base, alternatePhones: [{ number: '615-555-0122', dnc: true }] }), /flagged/)
  assert.match(lib.dncReason({ ...base, doNotCallLogged: true }), /logged as do not call/)
})

test('call outcomes are exactly the dialer outcomes a call can have', () => {
  const src = fs.readFileSync('src/lib/dialer-types.ts', 'utf8')
  const union = [...src.match(/export type DialerOutcome =([^]*?)\r?\n\r?\n/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1])
  assert.deepEqual([...lib.CALL_OUTCOMES].sort(), union.filter((o) => o !== 'note_only').sort())
  assert.deepEqual([...lib.CALL_SUMMARY_SCHEMA.properties.outcome.enum], [...lib.CALL_OUTCOMES])
  const next = [...src.match(/export type DialerNextAction =([^]*?)\r?\n\r?\n/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1])
  assert.deepEqual([...lib.NEXT_ACTIONS].sort(), next.sort())
})

const summary = (over = {}) => ({
  outcome: 'callback_requested', summary: 'Spoke with the owner about the sale. She wants a call back next week.', reached: 'owner',
  wants_to_sell: 'undecided', other_signers: ['her brother'], owner_stated_debt: 'about 140 thousand left', objections: ['wants to talk to family'],
  callback: { date: '2026-12-03', time: '14:00', said: 'Thursday at two' }, next_action: 'call', suggested_next_step: 'Call Thursday at 2pm.',
  do_not_contact: false, follow_up_text: 'Thanks for the time today — talk Thursday at 2. FALCO costs you nothing.',
  follow_up_email_subject: 'Thursday call', follow_up_email_body: 'Thanks – talk Thursday.', ...over,
})

test('schema validation catches every malformed field', () => {
  assert.equal(lib.validateCallSummary(JSON.stringify(summary())).ok, true)
  assert.equal(lib.validateCallSummary('not json').ok, false)
  const bad = (over) => lib.validateCallSummary(summary(over))
  assert.equal(bad({ outcome: 'interested' }).ok, false)
  assert.equal(bad({ reached: 'neighbor' }).ok, false)
  assert.equal(bad({ callback: { date: '12/03/2026', time: null, said: null } }).ok, false)
  assert.equal(bad({ callback: { date: null, time: '14:00', said: null } }).ok, false)
  assert.equal(bad({ callback: { date: '2026-12-03', time: '2pm', said: null } }).ok, false)
  assert.equal(bad({ do_not_contact: 'no' }).ok, false)
  assert.equal(bad({ summary: '' }).ok, false)
  const extra = summary(); extra.payoff = 1
  assert.deepEqual(lib.validateCallSummary(extra).errors, ['unexpected payoff'])
  const missing = summary(); delete missing.objections
  assert.deepEqual(lib.validateCallSummary(missing).errors.slice(0, 1), ['missing objections'])
})

test('summary: invalid output is retried once, then reported', async () => {
  const msgs = [{ role: 'user', content: 'x' }]
  let n = 0
  const fixed = await lib.summarizeCall(async (m) => (++n === 1 ? '{"outcome":"maybe"}' : (assert.equal(m.length, 3), JSON.stringify(summary()))), msgs)
  assert.equal(fixed.ok, true); assert.equal(fixed.attempts, 2)
  n = 0
  const failed = await lib.summarizeCall(async () => { n++; return '{}' }, msgs)
  assert.equal(failed.ok, false); assert.equal(n, 2, 'exactly one retry')
  const threw = await lib.summarizeCall(async () => { throw new Error('down') }, msgs)
  assert.deepEqual([threw.ok, threw.errors], [false, ['model request failed']])
})

test('callback dates resolve in Central time, null when none was agreed', () => {
  const callAt = new Date('2026-11-27T20:05:00Z')
  assert.deepEqual(lib.resolveCallback({ date: '2026-12-03', time: '14:00', said: 'x' }, callAt), { at: '2026-12-03T20:00:00.000Z', timeAgreed: true })
  assert.equal(lib.resolveCallback({ date: '2026-07-01', time: '14:00', said: 'x' }, new Date('2026-06-30T15:00:00Z')).at, '2026-07-01T19:00:00.000Z', 'CDT')
  assert.deepEqual(lib.resolveCallback({ date: '2026-12-03', time: null, said: 'Thursday' }, callAt), { at: '2026-12-03T15:00:00.000Z', timeAgreed: false })
  assert.equal(lib.resolveCallback({ date: null, time: null, said: null }, callAt), null)
  assert.equal(lib.resolveCallback(null, callAt), null)
  assert.equal(lib.resolveCallback({ date: '2026-11-20', time: '10:00', said: null }, callAt), null, 'before the call day')
  assert.equal(lib.resolveCallback({ date: '2028-01-01', time: '10:00', said: null }, callAt), null, 'more than a year out')
  assert.equal(lib.resolveCallback({ date: '2026-02-30', time: '10:00', said: null }, callAt), null, 'not a real date')
  // late evening Central is still the same Central day
  assert.equal(lib.chicagoDate(new Date('2026-11-28T04:30:00Z')), '2026-11-27')
})

function stereoWav(frames = 4) {
  const b = Buffer.alloc(44 + frames * 4)
  b.write('RIFF', 0); b.writeUInt32LE(36 + frames * 4, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36); b.writeUInt32LE(frames * 4, 40)
  for (let f = 0; f < frames; f++) { b.writeInt16LE(100 + f, 44 + f * 4); b.writeInt16LE(-100 - f, 46 + f * 4) }
  return new Uint8Array(b)
}

test('stereo recordings split into per-speaker transcripts', () => {
  const [a, b] = lib.splitStereoWav(stereoWav())
  const A = Buffer.from(a), B = Buffer.from(b)
  assert.equal(A.readUInt16LE(22), 1); assert.equal(A.readUInt32LE(42), 8)
  assert.deepEqual([A.readInt16LE(46), A.readInt16LE(52)], [100, 103])
  assert.deepEqual([B.readInt16LE(46), B.readInt16LE(52)], [-100, -103])
  assert.equal(lib.splitStereoWav(new Uint8Array(10)), null)
  assert.equal(lib.mergeTranscript([{ label: 'FALCO', segments: [{ start: 0, text: 'Hi.' }, { start: 4, text: 'Great.' }] },
    { label: 'Owner side', segments: [{ start: 2, text: 'Hello.' }, { start: 3, text: 'Who is this?' }] }]),
  'FALCO: Hi.\nOwner side: Hello. Who is this?\nFALCO: Great.')
})

function world(opts = {}) {
  const call = { id: 'c1', call_sid: 'CA1', listing_slug: 'slug-1', staging_id: null, direction: 'outbound', to_phone: OWNER, from_phone: BUSINESS,
    owner_label: 'Pat Owner', voicemail: false, duration_seconds: 200, recording_sid: null, ai_status: 'pending', ai_result: null, activity_id: null,
    prior_workflow: null, applied_workflow: null, sms_draft_id: null, undone_at: null, created_at: '2026-11-27T20:05:00.000Z', ...opts.call }
  const s = { call, acts: [], drafts: [], settled: [], dnc: false, wf: { status: 'attempting_contact', nextAction: 'call', nextActionAt: '2026-11-29T15:00:00.000Z' }, prompts: [] }
  s.deps = {
    store: {
      async claim(id, rs) {
        if (id !== call.id || call.ai_status !== 'pending' || call.activity_id) return null
        call.ai_status = 'processing'; if (rs) call.recording_sid = rs
        return { ...call }
      },
      async update(id, p) { Object.assign(call, p) },
    },
    audio: { async fetch() { return stereoWav() } },
    ai: {
      async transcribe(_w, name) { return name === 'ch1.wav' ? [{ start: 0, text: 'Hi, this is Patrick with FALCO.' }] : [{ start: 2, text: 'Hello.' }] },
      async complete(m) { s.prompts.push(m); return opts.complete ? opts.complete(m) : JSON.stringify(summary(opts.summary)) },
    },
    crm: {
      async facts() { return { facts: { owner: 'Pat Owner', address: '1 Example St', situation: 'Pre-Foreclosure', saleDate: null, firstCallQuestion: 'Has the lender quoted a payoff?', email: opts.email === undefined ? 'pat@example.test' : opts.email }, holdReason: opts.hold ?? null } },
      async guard(_slug, noteOnly) { return noteOnly ? null : opts.guard ?? null },
      async getWorkflow() { return { ...s.wf } },
      async recordActivity(a) {
        s.acts.push(a)
        if (a.channel !== 'note') {
          if (a.outcome === 'do_not_call' || a.outcome === 'not_interested') s.wf.status = 'closed_lost'
          if (a.nextAction !== undefined) s.wf.nextAction = a.nextAction
          if (a.nextActionAt !== undefined) s.wf.nextActionAt = a.nextActionAt
        }
        return { id: `a${s.acts.length}` }
      },
      async setDoNotCall() { s.dnc = true },
      async leadDnc() { return s.dnc },
      async insertSmsDraft(d) { s.drafts.push(d); return s.drafts.length },
      async settleSequence(slug, kind) { s.settled.push([slug, kind]) },
    },
    humanize: (t) => sms.humanizeDraft(t),
  }
  return s
}
const rec = { callId: 'c1', recordingSid: 'RE1', status: 'completed' }

test('a recorded call is logged, scheduled and drafted for approval (never sent)', async () => {
  const w = world()
  assert.deepEqual(await lib.processRecording(w.deps, rec), { result: 'applied' })
  assert.equal(w.acts.length, 1)
  const a = w.acts[0]
  assert.deepEqual([a.channel, a.outcome, a.createdBy, a.nextAction, a.nextActionAt], ['call', 'callback_requested', 'falco_ai', 'call', '2026-12-03T20:00:00.000Z'])
  assert.match(a.notes, /^\[AI call log\] Outbound call, 3m 20s\. /)
  assert.match(a.notes, /Owner stated \(unverified\): "about 140 thousand left"/)
  assert.match(w.call.transcript, /^FALCO: Hi, this is Patrick with FALCO\.\nOwner side: Hello\.$/)
  assert.deepEqual(w.call.prior_workflow, { status: 'attempting_contact', nextAction: 'call', nextActionAt: '2026-11-29T15:00:00.000Z' })
  assert.equal(w.call.ai_status, 'applied')
  assert.equal(w.drafts.length, 1)
  assert.equal(w.drafts[0].toPhone, OWNER)
  assert.doesNotMatch(w.drafts[0].body + w.call.email_draft.subject + w.call.email_draft.body, /[—–]/, 'no em or en dashes in drafts')
  const facts = JSON.parse(w.prompts[0][1].content)
  assert.equal(facts.known_facts.firstCallQuestion, 'Has the lender quoted a payoff?')
  assert.match(facts.call.date_and_time, /^Friday 2026-11-27 14:05 Central$/)
})

test('do not call: flag applied at once, outcome do_not_call, callback cleared, no draft', async () => {
  const w = world({ summary: { outcome: 'not_interested', do_not_contact: true } })
  await lib.processRecording(w.deps, rec)
  assert.equal(w.dnc, true)
  assert.deepEqual([w.acts[0].outcome, w.acts[0].nextAction, w.acts[0].nextActionAt], ['do_not_call', 'none', null])
  assert.equal(w.drafts.length, 0)
  assert.equal(w.call.email_draft, null)
  assert.equal(w.call.dnc_applied, true)
})

test('a lead already flagged do not call gets no draft', async () => {
  const w = world(); w.dnc = true
  await lib.processRecording(w.deps, rec)
  assert.equal(w.drafts.length, 0)
})

test('duplicate webhook deliveries are processed once', async () => {
  const w = world()
  const results = await Promise.all([lib.processRecording(w.deps, rec), lib.processRecording(w.deps, rec)])
  assert.deepEqual(results.map((r) => r.result).sort(), ['applied', 'duplicate'])
  assert.deepEqual(await lib.processRecording(w.deps, rec), { result: 'duplicate' })
  assert.equal(w.acts.length, 1); assert.equal(w.drafts.length, 1)
})

test('invalid model output twice: call logged with transcript as needs review', async () => {
  const w = world({ complete: () => '{"outcome":"maybe"}' })
  assert.deepEqual(await lib.processRecording(w.deps, rec), { result: 'needs_review' })
  assert.equal(w.prompts.length, 2)
  assert.equal(w.call.ai_status, 'needs_review')
  assert.ok(w.call.transcript.length > 0)
  assert.deepEqual([w.acts[0].channel, w.acts[0].outcome], ['note', 'note_only'])
  assert.match(w.acts[0].notes, /Needs review/)
  assert.equal(w.drafts.length, 0)
})

test('held lead or refused status change: noted only, nothing forced, no draft', async () => {
  for (const opts of [{ hold: 'research-only record.' }, { guard: 'Herald advertised sale date elapsed.' }]) {
    const w = world(opts)
    await lib.processRecording(w.deps, rec)
    assert.deepEqual([w.acts.length, w.acts[0].channel, w.acts[0].outcome], [1, 'note', 'note_only'])
    assert.equal(w.wf.nextActionAt, '2026-11-29T15:00:00.000Z')
    assert.equal(w.drafts.length, 0)
    assert.equal(w.call.ai_status, 'needs_review')
  }
})

test('a booking is logged as connected; booking the auction partner stays manual', async () => {
  const w = world({ summary: { outcome: 'booked' } })
  await lib.processRecording(w.deps, rec)
  assert.equal(w.acts[0].outcome, 'connected')
  assert.match(w.acts[0].notes, /Log it as Booked/)
})

test('unanswered bridge is logged once as no answer', async () => {
  const w = world()
  await lib.processUnanswered(w.deps, { callId: 'c1', dialStatus: 'no-answer' })
  await lib.processUnanswered(w.deps, { callId: 'c1', dialStatus: 'no-answer' })
  assert.deepEqual(w.acts.map((a) => [a.channel, a.outcome]), [['call', 'no_answer']])
})

test('undo restores the previous status and next action, marks the entry, withdraws the draft', async () => {
  const w = world()
  await lib.processRecording(w.deps, rec)
  w.wf.status = 'rpc_made' // what recordActivity rolled up
  w.call.applied_workflow = { ...w.wf }
  const log = []
  const deps = {
    get: async () => ({ ...w.call }), update: async (_id, p) => Object.assign(w.call, p), getWorkflow: async () => ({ ...w.wf }),
    restoreWorkflow: async (_s, p) => { w.wf = { ...p }; return true },
    markActivityUndone: async (id) => log.push(['undone', id]), withdrawSmsDraft: async (id) => log.push(['withdrawn', id]),
  }
  assert.deepEqual(await lib.undoCallLog(deps, 'c1'), { ok: true })
  assert.deepEqual(w.wf, { status: 'attempting_contact', nextAction: 'call', nextActionAt: '2026-11-29T15:00:00.000Z' })
  assert.deepEqual(log, [['undone', 'a1'], ['withdrawn', 1]])
  assert.equal(w.call.ai_status, 'undone')
  assert.equal((await lib.undoCallLog(deps, 'c1')).ok, false, 'only once')
})

test('undo refuses when the lead changed after the AI entry', async () => {
  const w = world()
  await lib.processRecording(w.deps, rec)
  w.wf.nextActionAt = '2026-12-10T15:00:00.000Z' // a later manual entry
  let restored = false
  const r = await lib.undoCallLog({ get: async () => ({ ...w.call }), update: async () => {}, getWorkflow: async () => ({ ...w.wf }),
    restoreWorkflow: async () => (restored = true), markActivityUndone: async () => {}, withdrawSmsDraft: async () => {} }, 'c1')
  assert.equal(r.ok, false); assert.equal(r.status, 409); assert.equal(restored, false)
})

test('a specific number: only one of the lead own numbers can be dialed; inbox calls need no pipeline key', () => {
  const phones = ['6155550122', '6155550133']
  assert.equal(lib.pickLeadPhone(phones, undefined), '6155550122')
  assert.equal(lib.pickLeadPhone(phones, '(615) 555-0133'), '6155550133')
  assert.equal(lib.pickLeadPhone(phones, '+16155550199'), null)
  assert.equal(lib.pickLeadPhone([], undefined), null)
  const ok = { env: ENV, slug: null, holdReason: null, phone: '6155550122', dnc: null, quiet: false }
  assert.equal(lib.callRefusal(ok).status, 409)
  assert.equal(lib.callRefusal({ ...ok, needsSlug: false }), null)
  assert.equal(lib.callRefusal({ ...ok, needsSlug: false, dnc: 'This lead is flagged do not call.' }).status, 403)
  assert.match(lib.callRefusal({ ...ok, needsSlug: false, quiet: true }).error, /calling hours/)
  const route = fs.readFileSync('src/lib/crm-call-target.ts', 'utf8')
  assert.match(route, /pickLeadPhone\(phones, requested\)/)
  assert.match(route, /dncReason\(\{ dialed: phone,/, 'do-not-call checked for the number being dialed')
})

test('no owner tel: or sms: links remain in the CRM; professionals keep theirs', () => {
  const page = fs.readFileSync('src/app/crm/(app)/leads/[id]/page.tsx', 'utf8')
  const links = [...page.matchAll(/href=\{`(tel|sms):([^`]*)`\}/g)].map((m) => m[2])
  assert.equal(links.length, 2)
  assert.match(links[0], /^\$\{pp\.contacts\.trustee\.phone\./, 'trustee office')
  assert.match(links[1], /^\$\{c\.phone\./, 'personal-property counsel')
  assert.doesNotMatch(page, /sms:/)
  assert.match(page, /<CallButton id=\{lead\.id\} phone=\{p\}/)
  const inbox = fs.readFileSync('src/app/crm/(app)/inbox/inbox-item.tsx', 'utf8')
  assert.doesNotMatch(inbox, /tel:|sms:/)
  assert.match(inbox, /<CallButton inbox=/)
})

test('a conversation stops the text drip like an inbound reply; do not call opts out', async () => {
  assert.equal(lib.dripSettlement({ outcome: 'connected', dnc: false, direction: 'outbound', reached: 'owner' }), 'replied')
  assert.equal(lib.dripSettlement({ outcome: 'callback_requested', dnc: false, direction: 'inbound', reached: 'owner' }), 'replied')
  assert.equal(lib.dripSettlement({ outcome: 'voicemail_left', dnc: false, direction: 'outbound', reached: 'no_one' }), null)
  assert.equal(lib.dripSettlement({ outcome: 'no_answer', dnc: false, direction: 'outbound', reached: 'no_one' }), null)
  assert.equal(lib.dripSettlement({ outcome: 'connected', dnc: false, direction: 'outbound', reached: 'wrong_person' }), null)
  assert.equal(lib.dripSettlement({ outcome: 'do_not_call', dnc: true, direction: 'outbound', reached: 'owner' }), 'opted_out')
  let w = world()
  await lib.processRecording(w.deps, rec)
  assert.deepEqual(w.settled, [['slug-1', 'replied']])
  w = world({ summary: { do_not_contact: true } })
  await lib.processRecording(w.deps, rec)
  assert.deepEqual(w.settled, [['slug-1', 'opted_out']])
  w = world({ summary: { outcome: 'voicemail_left', reached: 'no_one', callback: { date: null, time: null, said: null } } })
  await lib.processRecording(w.deps, rec)
  assert.deepEqual(w.settled, [])
  w = world({ hold: 'research-only record.' })
  await lib.processRecording(w.deps, rec)
  assert.deepEqual(w.settled, [['slug-1', 'replied']], 'a held lead still stops the drip')
  w = world()
  await lib.processUnanswered(w.deps, { callId: 'c1', dialStatus: 'no-answer' })
  assert.deepEqual(w.settled, [])
  const server = fs.readFileSync('src/lib/crm-calls-server.ts', 'utf8')
  assert.match(server, /settleSequence: \(slug, kind\) => settleSequenceOnInbound\(slug, kind\)/, 'reuses the inbound-reply settlement')
})

test('approving a call follow-up does not advance the campaign drip; campaign drafts still do', () => {
  assert.equal(lib.draftAdvancesDrip({ angle: 'specific_filing', escalation_reason: 'campaign_dry_run' }, false), true)
  assert.equal(lib.draftAdvancesDrip({ angle: null, escalation_reason: 'low_confidence' }, false), true)
  assert.equal(lib.draftAdvancesDrip({ angle: 'specific_filing', escalation_reason: null }, true), false, 'linked from crm_calls.sms_draft_id')
  assert.equal(lib.draftAdvancesDrip({ angle: 'call_follow_up', escalation_reason: null }, false), false)
  assert.equal(lib.draftAdvancesDrip({ angle: null, escalation_reason: 'call_follow_up' }, false), false)
  // The approval logic moved to the shared lib (both review routes use it);
  // behavior is covered end to end in crm-call-drafts.test.cjs.
  const shared = fs.readFileSync('src/lib/sms-draft-approval.ts', 'utf8')
  assert.match(shared, /const advances = draftAdvancesDrip\(draft, await deps\.isCallFollowUp\(o\.id\)\)/)
  assert.match(shared, /const seq = advances \? await deps\.getSequence\(draft\.listing_slug\) : null/)
  assert.match(fs.readFileSync('src/lib/sms-draft-approval-server.ts', 'utf8'), /isCallFollowUp: \(id\) => isCallFollowUpDraft\(id\)/)
  const server = fs.readFileSync('src/lib/crm-calls-server.ts', 'utf8')
  assert.match(server, /from\("crm_calls"\)\.select\("id"\)\.eq\("sms_draft_id", draftId\)/)
})
