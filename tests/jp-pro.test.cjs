// node --test tests/jp-pro.test.cjs   (synthetic names and numbers only)
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript')
function load(file, stubs = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const m = { exports: {} }
  new Function('exports', 'require', 'module', js)(m.exports, (id) => { if (id === 'server-only') return {}; if (id in stubs) return stubs[id]; throw Error(`unstubbed ${id}`) }, m)
  return m.exports
}
const jp = load('src/lib/jp-pro.ts'), scripts = load('src/lib/jp-scripts.ts')
const phone = (o = {}) => ({ number: '615-555-0142', note: 'Mobile', line: 'personal', confidence: 'good', ...o })
const lead = (o = {}) => ({ id: 'homeowner-1-oak-st', kind: 'homeowner', script: 'homeowner', rank: 1, name: 'Pat Example', first_name: 'Pat', place: '1 Oak St', street: 'Oak St', job: 'the deck', ask_for: '', opener: '', phones: [phone()], stage: 'new', next_on: null, dnc_checked_on: null, ...o })
const none = new Set()

test('a personal line stays held until its do-not-call check, and again after 31 days', () => {
  const hold = (on, today = '2026-12-23') => jp.phoneHold(lead({ dnc_checked_on: on }), phone(), none, today)
  assert.equal(hold(null), 'check')
  assert.equal(hold('2026-12-23'), null)
  assert.equal(hold('2026-12-23', '2027-01-22'), null)
  assert.equal(hold('2026-12-23', '2027-01-23'), 'check')
  assert.equal(hold('2026-12-24'), 'check', 'a date in the future is not a check')
  assert.equal(jp.phoneHold(lead(), phone({ line: 'office' }), none, '2026-12-23'), null)
})

test('a stop holds every line, checked or not', () => {
  const ok = { dnc_checked_on: '2026-12-23' }
  assert.equal(jp.phoneHold(lead({ ...ok, stage: 'do_not_contact' }), phone({ line: 'office' }), none, '2026-12-23'), 'stopped')
  assert.equal(jp.phoneHold(lead(ok), phone(), new Set(['6155550142']), '2026-12-23'), 'stopped')
})

test('texts go to cells first, never a landline or a held number, and greet the right person', () => {
  const p = (number, note, o = {}) => phone({ number, note, hold: null, ...o })
  const got = jp.textable([p('1', '', { line: 'office' }), p('2', 'Landline 2021'), p('3', ''), p('4', 'Mobile'), p('5', 'Mobile', { hold: 'check' }), p('6', 'Toll-free', { line: 'office' })])
  assert.deepEqual(got.map((x) => x.number), ['4', '3', '1'])
  assert.equal(jp.smsLink('6155550142', "Hey Pat, it's me. Is that handled?"), "sms:+16155550142?&body=Hey%20Pat%2C%20it's%20me.%20Is%20that%20handled%3F")
  for (const note of ['', 'Mobile', 'Mobile Dec 2025', 'Pat, mobile, last seen Oct 2021', 'Jo or Pat, mobile', 'owner, mobile']) assert.equal(jp.greetingFor('Pat', note), 'Pat', note)
  for (const note of ['Sam Other, mobile', 'Mobile Sam', 'Main office']) assert.equal(jp.greetingFor('Pat', note), '', note)
})

test('tapping a text logs it and moves the lead only as far as that text means', () => {
  const by = Object.fromEntries(scripts.textScripts(lead()).map((t) => [t.title, t.result]))
  const after = (stage, title) => jp.afterResult(stage, by[title], '2026-12-23').stage
  assert.equal(after('new', 'First text'), 'tried')
  assert.equal(after('talking', 'Follow up'), 'talking')
  assert.equal(after('tried', 'If they still need someone'), 'talking')
  assert.equal(after('talking', 'After they agree to a visit'), 'meeting')
  assert.equal(after('do_not_contact', 'First text'), 'do_not_contact')
  assert.ok(Object.values(by).every((r) => jp.RESULTS[r].label === 'Sent text'))
})

test('results move a lead forward, never back, and set the next try on a business day', () => {
  const t = '2026-12-24' // a Thursday
  assert.deepEqual(jp.afterResult('new', 'no_answer', t), { stage: 'tried', next_on: '2026-12-28' })
  assert.deepEqual(jp.afterResult('meeting', 'no_answer', t), { stage: 'meeting', next_on: '2026-12-28' })
  assert.deepEqual(jp.afterResult('talking', 'not_a_fit', t), { stage: 'lost', next_on: null })
  assert.deepEqual(jp.afterResult('lost', 'talked', t).stage, 'talking')
  assert.deepEqual(jp.afterResult('do_not_contact', 'talked', t), { stage: 'do_not_contact', next_on: null })
  assert.equal(jp.afterResult('won', 'talked', t).stage, 'won')
})

test('start here lists only untried leads with an office number', () => {
  const office = [phone({ line: 'office' })]
  const got = jp.startHere([lead({ id: 'a' }), lead({ id: 'b', kind: 'roof', phones: office }), lead({ id: 'c', kind: 'builder', rank: 2, phones: office }), lead({ id: 'd', kind: 'restoration', rank: 2, phones: office }), lead({ id: 'e', kind: 'builder', phones: office, stage: 'tried' })], 9)
  assert.deepEqual(got.map((l) => l.id), ['d', 'c', 'b'])
})

test('every script fills in, promises nothing it should not, and has no em dash', () => {
  for (const script of Object.keys(scripts.SCRIPT_LABELS)) for (const l of [lead({ script }), lead({ script, first_name: '', street: '', job: '', opener: 'Is it open?' })]) {
    const all = JSON.stringify([scripts.callScript(l), scripts.textScripts(l), scripts.letterScript(l)])
    assert.doesNotMatch(all, /undefined|\$\{|—/, script)
    assert.doesNotMatch(all, /licensed|insured|guarantee/i, script)
    const first = scripts.textScripts(l)[0].body
    assert.match(first, /^Hey[^]*it's Patrick with JP Pro Services\. I noticed [^]*\bhandled\b/, script)
    assert.doesNotMatch(JSON.stringify(scripts.textScripts(l)), /\[[A-Z]/, 'a text has no blank to fill in')
    assert.ok(first.length <= 200, `${script}: ${first.length}`)
  }
  const first = (job) => scripts.textScripts(lead({ job }))[0].body
  assert.match(first('the fire rebuild'), /there was a fire at the house on Oak St\. I hope everyone's okay/)
  assert.match(first('the city notice'), /open notice on Oak St\. Is that handled/)
  assert.match(scripts.callScript(lead()).steps[1].say, /the deck on Oak St/)
})

test('a job with its own plan gets its own call, texts, voicemail and letter', () => {
  const plan = { saw: 'I noticed the permit for the deck on Oak St is in your name now.', ask: 'Is it handled, or do you still need someone?', find: [{ label: 'What changed', ask: 'Did the last crew leave?' }, { label: "What's done", ask: 'Is any of it built?' }, { label: 'Timing', ask: 'When do you want it done?' }], they: 'How much?', say: 'JP has to see what is left first.' }
  for (const script of Object.keys(scripts.SCRIPT_LABELS)) {
    const l = lead({ script, plan }), call = scripts.callScript(l), texts = scripts.textScripts(l)
    assert.deepEqual(call.steps.slice(1, 5).map((s) => s.say), [`${plan.saw} ${plan.ask}`, ...plan.find.map((f) => f.ask)], script)
    assert.equal(call.steps[5].label, 'Close', script)
    assert.deepEqual(call.hit.slice(0, 3), plan.find.map((f) => f.label))
    assert.equal(call.pushback[0].say, plan.say)
    assert.equal(call.pushback.filter((p) => p.they === plan.they).length, 1, 'the job answer replaces the general one')
    assert.ok(call.voicemail.includes(plan.saw))
    assert.equal(texts[0].body, `Hey Pat, it's Patrick with JP Pro Services. ${plan.saw} ${plan.ask}`)
    assert.equal(texts.find((t) => t.title === 'When they write back').body, 'Thanks for getting back to me! Did the last crew leave? Is any of it built?')
    assert.doesNotMatch(JSON.stringify([call, texts]), /undefined|—/)
  }
  assert.ok(scripts.letterScript(lead({ plan })).includes(plan.saw))
  assert.ok(!scripts.textScripts(lead({ plan: null })).some((t) => t.title === 'When they write back'))
})

const route = (row, failing) => {
  const writes = []
  const table = (name) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
    update: (v) => ({ eq: async () => (failing === 'update' ? { error: { message: 'down' } } : (writes.push([name, v]), { error: null })) }),
    insert: async (v) => (writes.push([name, v]), { error: null }),
  })
  const r = load('src/app/api/crm/jp-pro/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
    '@/lib/admin-session': { getAdminSession: (q) => q.admin }, '@/lib/supabase-admin': { supabaseAdmin: { from: table } }, '@/lib/jp-pro': jp,
  })
  return { writes, post: (body, admin = true) => r.POST({ admin, json: async () => body }) }
}

test('the save route needs a session, refuses junk, and logs only what was saved', async () => {
  const row = { id: 'x-1', stage: 'new' }
  assert.equal((await route(row).post({ id: 'x-1', action: 'note', note: 'hi' }, null)).status, 401)
  assert.equal((await route(null).post({ id: 'x-1', action: 'note', note: 'hi' })).status, 404)
  for (const b of [{}, { id: 'x-1' }, { id: 'x-1', action: 'stage', stage: 'toString' }, { id: 'x-1', action: 'result', result: 'constructor' }, { id: 'x-1', action: 'follow_up', next_on: 'soon' }, { id: 'x-1', action: 'note', note: '  ' }]) {
    const r = route(row); assert.equal((await r.post(b)).status, 400, JSON.stringify(b)); assert.equal(r.writes.length, 0)
  }
  const good = route(row); assert.equal((await good.post({ id: 'x-1', action: 'result', result: 'stop', note: 'asked' })).status, 200)
  assert.equal(good.writes[0][1].stage, 'do_not_contact'); assert.equal(good.writes[1][1].note, 'asked')
  const down = route(row, 'update'); assert.equal((await down.post({ id: 'x-1', action: 'result', result: 'talked' })).status, 500); assert.equal(down.writes.length, 0)
})
