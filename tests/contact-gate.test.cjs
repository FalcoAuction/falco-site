// The contact gate (src/lib/contact-gate.ts) and the agreement table: the same
// leads are fed to every path that decides whether an owner may be contacted
// (the gate, the click-to-call route, the lead page's buttons, the text
// approval check, the letter queue, a door route, the Sunday call sheet and
// Today's five), and no path may allow what the gate refuses. Real site
// modules over the safety check's in-memory database. Every person, address,
// phone number and email here is invented.   node --test tests/contact-gate.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs')
const { site, render, database, React } = require('./crm-smoke-helper.cjs')
const seed = require('./crm-smoke-seed.cjs')

const NOW = new Date()
const { standInDatabase } = site().get('@/lib/gate-check-db')

// ---- The leads --------------------------------------------------------------

/** What each lead is, in the words a failure uses, and what is laid over a clean lead to make it so. */
const CASES = {
  clean: { says: 'a lead with no restrictions' },
  flagged: { says: 'a do-not-call lead', live: { phone_metadata: { dnc: true } } },
  logged: { says: 'a lead with a logged do-not-call request', logged: 'do_not_call' },
  stop: { says: 'a number that texted STOP', texted: 'STOP' },
  textOptOut: { says: 'an owner who opted out of texts', drip: 'opted_out' },
  twin: { says: 'a house whose other record opted out', staged: { property_address: '4 Gatetable Street, Testville, TN 37000' } },
  twinOptedOut: { says: 'the opted-out record of that house', staged: { property_address: '4 GATETABLE ST' }, live: { phone_metadata: { dnc: true } } },
  probate: { says: 'a lead on a probate contact hold', staged: { raw_payload: { probate_review: { contact_hold: true } } } },
  notice: { says: 'a lead whose sale notice is under review', live: { phone_metadata: { trustee_notice_review: { reason: 'stale_notice' } } } },
  // The second number carries its own flag: the first may be called, the second may not.
  twoNumbers: { says: 'a lead with a do-not-call flag on its second number', staged: { alternate_phones: [{ number: '6155550199', dnc: true }] } },
  bankruptcy: { says: 'a bankruptcy lead', staged: { distress_type: 'BK_DISMISSED' }, ranked: { fit_label: 'Bankruptcy dismissed', distress_type: 'BK_DISMISSED' } },
  rejected: { says: 'a rejected record', staged: { staging_status: 'rejected' } },
  registry: { says: 'a lead whose number is on the Do Not Call registry', live: { phone_metadata: { batchdata_skip_trace: { primary_dnc: true } } } },
}
const NAMES = Object.keys(CASES)
const idOf = (n) => `00000000-0000-4000-a000-${String(NAMES.indexOf(n) + 1).padStart(12, '0')}`
const slugOf = (n) => `gate-table-${n.toLowerCase()}`
const phoneOf = (n) => `61555501${String(NAMES.indexOf(n) + 30)}`
const emailOf = (n) => `${n.toLowerCase()}.owner@example.test`

/** The smoke suite's database (every table a CRM page reads), with its leads replaced by the ones above.
 *  The ranked list holds every one of them, as if last night's ranking had let them all through. */
function tables() {
  const t = seed.tables(NOW), day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(NOW.getTime() + n * 86_400_000))
  const staged = (n) => ({ id: idOf(n), pipeline_lead_key: slugOf(n), bot_source: 'tn_public_notice', staged_at: new Date(NOW.getTime() - 10 * 86_400_000).toISOString(), staging_status: 'pending',
    distress_type: 'PRE_FORECLOSURE', county: 'davidson', property_address: `${300 + NAMES.indexOf(n)} Gatetable Lane, Testville, TN 37000`, full_name: 'Robin Testowner', owner_name_records: 'TESTOWNER ROBIN',
    email: emailOf(n), phone: phoneOf(n), alternate_phones: [], property_value: 300000, property_value_source: 'metro_parcel', property_value_as_of: day(-30), mortgage_balance: 100000, trustee_sale_date: day(20),
    admin_notes: null, source_url: null, year_built: 1988, phone_metadata: {}, raw_payload: {}, mackie_notice_hold: null, herald_elapsed_sale_date: null, nashville_code_disposition: null, parcel_key: null, ...(CASES[n].staged ?? {}) })
  const each = (pick) => NAMES.flatMap((n) => { const r = pick(CASES[n], n); return r ? [r] : [] })
  return { ...t,
    homeowner_requests_staging: NAMES.map(staged),
    homeowner_requests: each((c, n) => ({ ...staged(n), id: `live-${n}`, source: 'bot', sale_date_last_seen_at: new Date(NOW.getTime() - 3_600_000).toISOString(), social_post_id: null, submitted_at: staged(n).staged_at, ...(c.live ?? {}) })),
    crm_visible_opportunities: each((c, n) => { const s = staged(n); return { captured_on: day(0), rank: NAMES.indexOf(n) + 1, staging_id: s.id, bot_source: s.bot_source, distress_type: s.distress_type, county: s.county,
      property_address: s.property_address, owner_name: s.owner_name_records, property_value: 300000, expected_fee: 0, fit_label: 'Foreclosure', score: 100 - NAMES.indexOf(n), sale_date: s.trustee_sale_date, contact: null, ...(c.ranked ?? {}) } }),
    dialer_lead_workflow: [],
    dialer_activities: each((c, n) => (c.logged ? { id: `activity-${n}`, listing_slug: slugOf(n), occurred_at: new Date(NOW.getTime() - 40 * 86_400_000).toISOString(), channel: 'call', outcome: c.logged, notes: '', next_action: 'none', next_action_at: null, created_by: 'operator', created_at: NOW.toISOString() } : null)),
    sms_messages: each((c, n) => (c.texted ? { id: `text-${n}`, direction: 'in', from_phone: `+1${phoneOf(n)}`, body: c.texted } : null)),
    sms_outreach_state: each((c, n) => (c.drip ? { listing_slug: slugOf(n), status: c.drip } : null)),
    lead_partner_routings: [], lead_partner_events: [], lead_partner_answer_history: [], lead_field_provenance: [], sale_date_events: [], crm_today_feedback: [], crm_brain_runs: [], crm_today_snapshot: [],
  }
}

const CALL_ENV = { FALCO_OUTREACH_ENABLED: '1', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_FROM_NUMBER: '+16155550100', FALCO_OPERATOR_PHONE: '+16155550101' }
const MAIL_ENV = { FALCO_LICENSED: '1', FALCO_MAIL_SENDER_NAME: 'Test', FALCO_MAIL_FIRM_NAME: 'Test', FALCO_MAIL_FIRM_PHONE: '6155550100', FALCO_MAIL_LICENSE_LINE: 'Test', FALCO_MAIL_PHONE: '6155550100', FALCO_POSTAL_ADDRESS: '1 Test Street, Testville, TN 37000' }
const CALL_BUTTON = /<button class="crm-btn primary" type="button"[^>]*>(?:<svg[^]*?<\/svg>)?Call</
const CALL_LINK = /title="Call from the business number"/

/** One copy of the site over one copy of the database. `failing`: a table whose every read fails. */
function world(failing = null, change = (t) => t) {
  const db = database(standInDatabase, change(tables()), failing)
  const s = site({ db: db.client, env: CALL_ENV })
  // The call log is where a call that passed every check goes next. It is stopped there: nothing is written or dialed.
  s.get('@/lib/crm-calls-server').insertCall = async () => null
  const { NextRequest } = require('next/server')
  const cookie = `${s.get('@/lib/admin-session').ADMIN_SESSION_COOKIE}=${s.get('@/lib/session-signing').signSessionPayload({ kind: 'admin', nonce: 'gate', exp: Math.floor(Date.now() / 1000) + 3600 })}`
  return {
    db, s,
    gate: async (n) => s.get('@/lib/contact-gate').leadContactGate(await s.get('@/lib/crm-data').getLead(idOf(n))),
    /** The route's answer: { status, error }. 503 "Could not start the call log." is a call every check let through. */
    route: async (n, phone) => {
      const res = await s.get('@/app/api/crm/calls/route').POST(new NextRequest('https://falco.test/api/crm/calls', { method: 'POST', headers: { cookie, origin: 'https://falco.test', host: 'falco.test', 'content-type': 'application/json' }, body: JSON.stringify({ id: idOf(n), ...(phone ? { phone } : {}) }) }))
      return { status: res.status, error: (await res.json()).error }
    },
    page: async (n) => {
      const out = await render(React.createElement(s.get('@/app/crm/(app)/leads/[id]/page').default, { params: Promise.resolve({ id: idOf(n) }) }))
      assert.deepEqual(out.errors, [], `the lead page of ${CASES[n].says}`)
      return { html: out.html, call: CALL_BUTTON.test(out.html), link: CALL_LINK.test(out.html), email: out.html.includes(`mailto:${emailOf(n)}`), letter: /href="\/crm\/mail\?/.test(out.html) }
    },
  }
}
// The hour is the route's own last check: outside calling hours, a call that reaches it passed every check about the owner.
const routeAllowed = (r) => (r.status === 503 && /call log/.test(r.error)) || (r.status === 403 && /^Outside calling hours/.test(r.error))

// ---- The pure decision ------------------------------------------------------

const lib = site().get('@/lib/contact-gate'), calls = site().get('@/lib/crm-calls')
const CHANNELS = ['call', 'text', 'email', 'letter', 'door']
const FACTS = { slug: 's', holdReason: null, phone: '6155550140', dnc: null, house: null }

test('the decision: every channel allowed with no restriction, and each restriction refuses the channels it is about', () => {
  const kinds = (facts, o) => CHANNELS.map((c) => { const d = lib.contactDecision(c, { ...FACTS, ...facts }, o); return d.allowed ? 'ok' : d.kind }).join(' ')
  assert.equal(kinds({}), 'ok ok ok ok ok')
  assert.equal(kinds({ holdReason: 'see All details on the lead.' }), 'hold hold hold hold hold')
  assert.equal(kinds({ house: 'Someone at this address asked not to be contacted.' }), 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact')
  for (const dnc of ['This lead is flagged do not call.', 'A call on this lead was logged as do not call.', 'This number texted us to stop.', 'A number for this address texted us to stop.'])
    assert.equal(kinds({ dnc }), 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact', dnc)
  // The registry and a flag on one number are about that number: no call, no text, and the house may still get a letter.
  for (const dnc of ['This number is on the Do Not Call registry.', 'This number is flagged do not call.']) assert.equal(kinds({ dnc }), 'do_not_contact do_not_contact ok ok ok', dnc)
  assert.equal(kinds({ phone: null }), 'no_phone no_phone ok ok ok')
  assert.equal(kinds({ slug: null }), 'no_key no_key no_key no_key no_key', 'with no lead key the refusals cannot be looked up')
  assert.equal(kinds({ slug: null, needsSlug: false }), 'ok no_key no_key no_key no_key', 'an inbox contact is called without one, as before')
  // A hold is said before anything else, a missing phone before do not call: callRefusal's order.
  assert.equal(kinds({ holdReason: 'x', dnc: 'This lead is flagged do not call.', phone: null }), 'hold hold hold hold hold')
  // The hour and the setup are asked only of a call, and only when the caller passes them.
  assert.equal(kinds({}, { quiet: true }), 'hours ok ok ok ok')
  assert.equal(kinds({}, { env: { sid: '', token: '', from: '', operator: '' } }), 'setup ok ok ok ok')
})

test('a call is refused in the call route\'s own words and status, whatever the facts', () => {
  const env = { sid: 'set', token: 'set', from: '6155550100', operator: '6155550101' }
  for (const slug of ['s', null]) for (const holdReason of [null, 'see All details on the lead.']) for (const phone of ['6155550140', null, 'x']) for (const dnc of [null, 'This lead is flagged do not call.'])
    for (const quiet of [false, true]) for (const needsSlug of [undefined, false]) for (const e of [env, { ...env, operator: '' }]) {
      const was = calls.callRefusal({ env: e, slug, holdReason, phone, dnc, quiet, needsSlug }), d = lib.contactDecision('call', { slug, holdReason, phone, dnc, needsSlug }, { env: e, quiet })
      assert.deepEqual(d.allowed ? null : { status: d.status, error: d.reason }, was)
    }
  const words = (facts, channel = 'email') => lib.contactDecision(channel, { ...FACTS, ...facts }).reason
  assert.equal(words({ holdReason: 'see All details on the lead.' }), 'Owner contact is on hold: see All details on the lead.')
  assert.equal(words({ house: 'Someone at this address asked not to be contacted.' }), 'Someone at this address asked not to be contacted.')
  assert.equal(words({ dnc: 'This lead is flagged do not call.' }, 'call'), 'Do not call. This lead is flagged do not call.')
  assert.doesNotMatch(fs.readFileSync('src/lib/contact-gate.ts', 'utf8'), /[\u2014\u2013]|commission|premium|\bfee\b|supabaseAdmin|fetch\(|process\.env/)
})

// ---- The agreement table ----------------------------------------------------

// What the gate says for each lead: call, text, email, letter, door. This table is the rule. A change here is a change
// to who may be contacted and must be made on purpose.
const GATE = {
  clean: 'ok ok ok ok ok',
  flagged: 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact',
  logged: 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact',
  stop: 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact',
  textOptOut: 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact',
  twin: 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact',
  twinOptedOut: 'do_not_contact do_not_contact do_not_contact do_not_contact do_not_contact',
  probate: 'hold hold hold hold hold',
  notice: 'hold hold hold hold hold',
  // Not contact rules: the call route never asked what kind of lead it is. The lists that pick leads leave these out (below).
  bankruptcy: 'ok ok ok ok ok',
  rejected: 'ok ok ok ok ok',
  registry: 'do_not_contact do_not_contact ok ok ok',
  twoNumbers: 'ok ok ok ok ok',
}
// Where a path refuses a lead the gate allows, and why that is the path's own business. A path that allows what the
// gate refuses has no place in this list: it is a failure.
const STRICTER = {
  'letters bankruptcy': 'the letter queue is the Foreclosure view only',
  'door bankruptcy': 'door routes skip a bankruptcy (the automatic stay)',
  'today bankruptcy': "Today's five skips a bankruptcy",
  'sheet bankruptcy': 'the Sunday sheet lists foreclosure records only',
  'door rejected': 'door routes skip a rejected record',
  'today rejected': "Today's five skips a rejected record",
}

test('agreement: the route, the lead page, texts, letters, door routes, the Sunday sheet and Today\'s five never allow what the gate refuses', async (t) => {
  const w = world(), get = w.s.get
  const said = {}, paths = {}
  for (const n of NAMES) {
    const gate = await w.gate(n)
    said[n] = Object.fromEntries(CHANNELS.map((c) => [c, gate.decide(c)]))
    assert.equal(CHANNELS.map((c) => (said[n][c].allowed ? 'ok' : said[n][c].kind)).join(' '), GATE[n], `the gate on ${CASES[n].says}`)
  }
  const mail = (await get('@/lib/mail-letters-server').mailQueue({ template: 'first' }, MAIL_ENV)).rows
  const run = await get('@/lib/door-routes-server').loadRun(NAMES.map(idOf))
  const sheet = await get('@/lib/call-sheet').callSheet()
  assert.equal(sheet.error, undefined)
  const five = await get('@/lib/autopilot-server').todaysFive(NOW, { max: NAMES.length, store: null })
  assert.equal(five.ok, true, five.error)
  for (const n of NAMES) {
    const route = await w.route(n), page = await w.page(n), text = await get('@/lib/sms-draft-approval-server').crmLeadBlock(slugOf(n), phoneOf(n))
    const old = await get('@/lib/sms-draft-approval-server').legacyLeadBlock(slugOf(n), phoneOf(n))
    const letter = mail.find((r) => r.id === idOf(n)), stop = run.find((r) => (r.ok ? r.stop.id : r.id) === idOf(n))
    paths[n] = {
      route: ['call', routeAllowed(route), route.error], page_call: ['call', page.call, 'no Call button'], page_number: ['call', page.link, 'the number is not a call link'],
      page_email: ['email', page.email, 'no Email link'], page_letter: ['letter', page.letter, 'no Letter link'],
      texts: ['text', !text, text?.error], texts_old: ['text', !old, old?.error],
      letters: ['letter', Boolean(letter?.result.ok), letter ? letter.result.reason : 'not in the queue'],
      door: ['door', Boolean(stop?.ok), stop?.reason], sheet: ['call', sheet.callable.some((l) => l.pipeline_lead_key === slugOf(n)), 'not on the sheet'],
      today: ['call', five.picks.some((p) => p.id === idOf(n)), 'not picked'],
    }
    // The page and the route are the gate itself: they agree both ways, and the route refuses in the gate's words.
    assert.equal(routeAllowed(route), said[n].call.allowed, `route on ${CASES[n].says}: ${route.error}`)
    if (!said[n].call.allowed) assert.deepEqual(route, { status: said[n].call.status, error: said[n].call.reason }, `route on ${CASES[n].says}`)
    assert.deepEqual([page.call, page.link, page.email], [said[n].call.allowed, said[n].call.allowed, said[n].email.allowed], `the lead page of ${CASES[n].says}`)
    assert.equal(page.letter, said[n].letter.allowed && n !== 'bankruptcy', `the Letter link on the lead page of ${CASES[n].says} (offered on a Foreclosure lead only)`)
  }
  const weaker = [], stricter = []
  for (const n of NAMES) for (const [path, [channel, allowed, why]] of Object.entries(paths[n])) {
    if (allowed && !said[n][channel].allowed) weaker.push(`${path} allows ${CASES[n].says}; the gate refuses (${said[n][channel].reason})`)
    // The lead page offers a letter on a Foreclosure lead only (asserted above).
    if (!allowed && said[n][channel].allowed && path !== 'page_letter') stricter.push(`${path} ${n}`)
  }
  assert.deepEqual(weaker, [], 'a path weaker than the gate')
  // Today's five hands the gate reads it shares across the load. What it shows is exactly what the gate, asked one lead
  // at a time with its own reads, lets through, less the two kinds of lead the list itself leaves out.
  const alone = []
  for (const n of NAMES) { const g = await get('@/lib/autopilot-server').callGate(idOf(n)); if (g.ok && g.canCall === said[n].call.allowed && !STRICTER[`today ${n}`]) alone.push(idOf(n)) }
  assert.deepEqual(five.picks.map((p) => p.id).sort(), alone.sort(), "Today's five with shared reads against the gate asked alone")
  assert.deepEqual(stricter.sort(), Object.keys(STRICTER).sort(), 'the only places a path refuses what the gate allows')
  const row = (n) => `${n.padEnd(13)} gate ${CHANNELS.map((c) => (said[n][c].allowed ? 'ok' : 'no')).join(' ')} | ${Object.entries(paths[n]).map(([p, [, ok]]) => `${p} ${ok ? 'ok' : 'no'}`).join(', ')}`
  t.diagnostic('\n' + NAMES.map(row).join('\n'))
  assert.deepEqual(w.db.faults, [], 'a question the stand-in database could not answer')
  assert.deepEqual(w.s.network, [], 'nothing went out')
})

test('each number is asked about on its own: the page links only the number the route would dial', async () => {
  const w = world(), gate = await w.gate('twoNumbers'), page = await w.page('twoNumbers')
  assert.equal(gate.decide('call').allowed, true)
  assert.equal(gate.decide('call', { phone: phoneOf('twoNumbers') }).allowed, true)
  assert.deepEqual(gate.decide('call', { phone: '(615) 555-0199' }), { allowed: false, kind: 'do_not_contact', reason: 'Do not call. This number is flagged do not call.', status: 403 })
  assert.equal(gate.decide('call', { phone: '6155550198' }).reason, 'That number is not on this lead.')
  assert.equal(routeAllowed(await w.route('twoNumbers')), true)
  assert.deepEqual(await w.route('twoNumbers', '6155550199'), { status: 403, error: 'Do not call. This number is flagged do not call.' })
  assert.equal(page.html.match(new RegExp(CALL_LINK, 'g')).length, 1, 'one number is a call link')
  assert.match(page.html, /\(615\) 555-0199/, 'the other is shown as text')
  // The registry stops the call and the text, not the letter or the email: the page says why there is no Call button.
  const registry = await w.page('registry')
  assert.deepEqual([registry.call, registry.link, registry.email, registry.letter], [false, false, true, true])
  assert.match(registry.html, /Do not call\. This number is on the Do Not Call registry\./)
  assert.doesNotMatch(registry.html, /Call, Email and Letter are off/)
  assert.deepEqual(w.db.faults, [])
})

test('a check that cannot be read refuses every channel, on the gate, the route, the page and the Sunday sheet', async () => {
  // With the promoted leads unreadable the lead itself cannot be read (its notice holds live there): no page, no call.
  const down = world('homeowner_requests')
  await assert.rejects(down.gate('clean')); await assert.rejects(down.route('clean'))
  for (const table of ['dialer_activities', 'sms_messages', 'sms_outreach_state', 'lead_opportunities']) {
    const w = world(table), gate = await w.gate('clean')
    assert.equal(CHANNELS.map((c) => gate.decide(c).kind).join(' '), 'unread unread unread unread unread', table)
    assert.equal(gate.decide('email').reason, lib.UNREAD)
    const route = await w.route('clean'), page = await w.page('clean')
    assert.equal(route.status, 503, `${table}: ${route.error}`)
    assert.deepEqual([page.call, page.link, page.email, page.letter], [false, false, false, false], table)
    assert.match(page.html, /could not be read, so contact is off for now\.(?:<!-- -->)? Call, Email and Letter are off\./, table)
    const sheet = await w.s.get('@/lib/call-sheet').callSheet()
    assert.ok(sheet.error || !sheet.callable.length, `the Sunday sheet with ${table} down`)
  }
  // A lead with no key: its refusals cannot be looked up, so nothing is offered.
  const w = world(null, (t) => { for (const table of ['homeowner_requests_staging', 'homeowner_requests']) t[table] = t[table].map((r) => (r.pipeline_lead_key === slugOf('clean') ? { ...r, pipeline_lead_key: null } : r)); return t })
  const gate = await w.gate('clean'), page = await w.page('clean')
  assert.equal(CHANNELS.map((c) => gate.decide(c).kind).join(' '), 'no_key no_key no_key no_key no_key')
  assert.deepEqual([page.call, page.link, page.email, page.letter], [false, false, false, false])
  assert.match(page.html, /This lead has no pipeline key, so do-not-contact requests cannot be checked\.(?:<!-- -->)? Call, Email and Letter are off\./)
  assert.equal((await w.route('clean')).status, 409)
})

test('the lead page and the call route ask the gate, and nothing else decides a contact button', () => {
  const page = fs.readFileSync('src/app/crm/(app)/leads/[id]/page.tsx', 'utf8'), route = fs.readFileSync('src/app/api/crm/calls/route.ts', 'utf8')
  assert.match(page, /const gate = await leadContactGate\(data\)/)
  assert.doesNotMatch(page, /houseOptOuts|isOwnerContactHeld|callRefusal|dncReason/)
  assert.match(route, /contactDecision\("call", targetFacts\(target\), \{ env, quiet: quietHours\(new Date\(\)\) \}\)/)
  assert.doesNotMatch(route, /callRefusal/)
  // Every contact button on the page sits behind a gate answer.
  for (const line of page.split('\n').filter((l) => /<CallButton|href=\{`mailto:\$\{lead\.email|href=\{`\/crm\/mail\?/.test(l))) assert.match(line, /mayCall\.allowed|mayEmail\.allowed|mayLetter\.allowed|gate\.decide\("call", \{ phone: p \}\)\.allowed/, line.trim().slice(0, 80))
  assert.match(fs.readFileSync('src/lib/autopilot-server.ts', 'utf8'), /canCall: contactDecision\("call", targetFacts\(t\)\)\.allowed/)
  assert.match(fs.readFileSync('src/lib/call-sheet.ts', 'utf8'), /contactDecision\("call", /)
})

test('the reads Today\'s five shares with the gate answer as the gate\'s own reads do, lead by lead', async () => {
  const w = world(), get = w.s.get, server = get('@/lib/crm-calls-server'), house = get('@/lib/house-opt-outs'), data = get('@/lib/crm-data')
  const slugs = NAMES.map(slugOf), phones = NAMES.map(phoneOf)
  const [flags, stopped, refusals] = [await server.dncInputsFor(slugs), await house.stoppedNumbers(phones), await house.houseOptOuts(slugs)]
  const sorted = (list) => list.map((m) => JSON.stringify(m)).sort()
  for (const n of NAMES) {
    const own = await server.dncInputs(slugOf(n)), both = flags.get(slugOf(n))
    assert.deepEqual([sorted(both.metadata), both.doNotCallLogged], [sorted(own.metadata), own.doNotCallLogged], `do-not-call flags of ${CASES[n].says}`)
    assert.equal(stopped.has(phoneOf(n)), await server.textedStop(phoneOf(n)), `stop texts of ${CASES[n].says}`)
    assert.equal(refusals.get(slugOf(n)) ?? null, await house.houseRefusal(slugOf(n)), `the house of ${CASES[n].says}`)
    const full = await data.getLead(idOf(n)), lean = await data.getLead(idOf(n), false)
    assert.deepEqual({ ...lean, workflow: null, activities: [] }, { ...full, workflow: null, activities: [] }, `the record of ${CASES[n].says}`)
  }
  assert.equal(flags.get(slugOf('logged')).doNotCallLogged, true); assert.equal(stopped.has(phoneOf('stop')), true); assert.equal(refusals.size, 6)
  // Each shared read fails closed: it throws, and Today's five then shows nothing.
  for (const table of ['homeowner_requests', 'homeowner_requests_staging', 'dialer_activities']) await assert.rejects(world(table).s.get('@/lib/crm-calls-server').dncInputsFor(slugs), /Unable to read/, table)
  for (const table of ['homeowner_requests_staging', 'dialer_activities', 'sms_messages', 'sms_outreach_state', 'lead_opportunities', 'crm_visible_opportunities']) {
    const five = await world(table).s.get('@/lib/autopilot-server').todaysFive(NOW, { max: NAMES.length, store: null })
    assert.equal(five.ok, false, table); assert.equal(five.picks, undefined, table)
  }
})
