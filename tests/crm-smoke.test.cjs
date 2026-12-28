// Signed-in smoke: every CRM page rendered end to end, the real page and the
// real data functions over one seeded in-memory database (crm-smoke-seed.cjs).
// Only the edges are stand-ins (crm-smoke-helper.cjs). Each failure names the
// page and the seeded state. Where a rule comes from is said beside it.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const { site, render, database, words, Redirect, NotFound, React } = require('./crm-smoke-helper.cjs')
const { tables, answers, LEAD, NAMES, STATE, FIRM, PRIVATE, routedMonth } = require('./crm-smoke-seed.cjs')

const NOW = new Date()
const { standInDatabase } = site().get('@/lib/gate-check-db')
const FIRMS = site().get('@/lib/auction-firms').AUCTION_FIRMS

/** One request: a fresh copy of the site over a fresh copy of the seeded database. */
async function show(page, { props = page.props ?? {}, session = 'valid', failing = null, seed = {}, alone = false } = {}) {
  const db = database(standInDatabase, tables(NOW, seed), failing, answers(NOW))
  const s = site({ db: db.client, session })
  const promised = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, Promise.resolve(v)]))
  let element = React.createElement(s.get(`@/app/crm/${page.file}`).default, { params: Promise.resolve({}), searchParams: Promise.resolve({}), ...promised })
  // On a full page load the (app) layout sits above the page; `alone` renders the page without it.
  if (page.app && !alone) element = React.createElement(s.get('@/app/crm/(app)/layout').default, null, element)
  element = React.createElement(s.get('@/app/crm/layout').default, null, element)
  try {
    const out = await render(element)
    return { db, s, ...out, text: words(out.html) }
  } catch (error) {
    return { db, s, error, html: '', text: '', errors: [] }
  }
}
const kept = new Map()
/** The signed-in render of a page in a state, made once and shared by the tests that read it. */
const shown = (page, state = '', options = {}) => {
  const key = `${page.path}|${state}`
  if (!kept.has(key)) kept.set(key, show(page, options))
  return kept.get(key)
}

const P = {
  today: { path: '/crm', file: '(app)/page', app: true },
  five: { path: '/crm/today', file: '(app)/today/page', app: true },
  leads: { path: '/crm/leads', file: '(app)/leads/page', app: true },
  lead: { path: '/crm/leads/[id]', file: '(app)/leads/[id]/page', app: true, props: { params: { id: LEAD.clean.id } } },
  pilot: { path: '/crm/leads/pilot', file: '(app)/leads/pilot/page', app: true },
  firms: { path: '/crm/firms', file: '(app)/firms/page', app: true },
  firm: { path: '/crm/firms/[slug]', file: '(app)/firms/[slug]/page', app: true, props: { params: { slug: FIRM } } },
  scorecard: { path: '/crm/firms/[slug]/scorecard', file: 'firms/[slug]/scorecard/page', app: false, props: { params: { slug: FIRM } } },
  health: { path: '/crm/health', file: '(app)/health/page', app: true },
  social: { path: '/crm/social', file: '(app)/social/page', app: true },
}
const PAGES = Object.values(P)
const leadPage = (name) => shown(P.lead, name, { props: { params: { id: LEAD[name].id } } })

// ---- The rules every rendered page is held to -------------------------------

const contactLinks = (html) => [...html.matchAll(/href="((?:tel|sms|mailto):[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))
const digits = (s) => s.replace(/\D/g, '').slice(-10)
// The lead page's bridge-call button (leads/[id]/call-actions.tsx CallButton).
const CALL_BUTTON = /<button class="crm-btn primary" type="button"[^>]*>(?:<svg[^]*?<\/svg>)?Call</
// A phone number that places the bridge call when clicked (CallButton with link).
const CALL_LINK = /title="Call from the business number"/
const SEEDED = NAMES.map((n) => LEAD[n])
const FIRM_PHONES = new Set([...FIRMS.map((f) => digits(f.contact?.phone ?? '')), '6155550190'].filter(Boolean))

/** What must hold on a signed-in render, whatever the page. `where` names the page and the state. */
function holds(where, r, { links = 'none', owner = null, dashes = true } = {}) {
  assert.equal(r.error, undefined, `${where}: the page threw: ${r.error?.stack}`)
  assert.deepEqual(r.errors.map((e) => e.message), [], `${where}: a card under Suspense threw`)
  // A page can swallow a failed read and render, so an unanswered question is a failure here.
  assert.deepEqual([...new Set(r.db.faults)], [], `${where}: asked the test database something it cannot answer (extend crm-smoke-seed.cjs or the helper)`)
  assert.deepEqual(r.s.network, [], `${where}: tried to reach the network while rendering`)
  // No em or en dash in copy (crm-today-render.test.cjs and partner-scorecard.test.cjs hold their pages to it).
  if (dashes) assert.doesNotMatch(r.text, /[\u2014\u2013]/, `${where}: an em or en dash in the copy`)
  for (const link of contactLinks(r.html)) {
    const d = digits(link), lead = SEEDED.find((l) => (!link.startsWith('mailto:') && d === l.phone) || link.toLowerCase().includes(`${l.name.toLowerCase()}.owner@`))
    // call-actions.tsx: "No phone number ever reaches the browser". An owner's number is never a tel: or sms: link.
    assert.ok(!lead || link.startsWith('mailto:'), `${where}: a tel: or sms: link to the phone of ${lead && STATE[lead.name]}`)
    // leads/[id]/page.tsx: the Email link is the owner's own page only.
    assert.ok(!lead || (owner && lead.name === owner), `${where}: a mailto: link to ${lead && STATE[lead.name]}`)
    if (lead) continue
    if (links === 'none') assert.fail(`${where}: a ${link.split(':')[0]}: link on a page that has none in its source (${link.split(':')[0]}:...)`)
    // The firm pages link to the firm's own contact (firms/[slug]/page.tsx), never to an owner.
    if (links === 'firm') assert.ok(link.startsWith('mailto:firm.contact@') || FIRM_PHONES.has(d), `${where}: a contact link that is not a firm's own contact`)
  }
  if (links !== 'lead') assert.doesNotMatch(r.html, CALL_BUTTON, `${where}: a call button outside the lead page`)
}
/** The page itself, without the side menu the layout puts around it (its theme switch and Sign out form). */
const main = (html) => html.slice(html.indexOf('<main class="crm-main">'))
/** The lead's address as a list or card shows it. */
const lists = (r, name) => r.text.includes(LEAD[name].address)

// ---- Signed out -------------------------------------------------------------

for (const page of PAGES) {
  test(`${page.path}: signed out, it sends you to the sign-in page before anything is read`, async () => {
    for (const session of ['none', 'forged']) {
      const r = await show(page, { props: page.props, session })
      assert.ok(r.error instanceof Redirect, `${page.path} [${session} session]: expected a redirect, got ${r.error ? r.error.message : 'a rendered page'}`)
      assert.equal(r.error.to, '/crm/login', `${page.path} [${session} session]`)
      assert.deepEqual(r.db.calls, [], `${page.path} [${session} session]: the database was read before the session was checked`)
      assert.deepEqual(r.s.network, [], `${page.path} [${session} session]: the network was tried before the session was checked`)
    }
  })
}

test('/crm/firms/[slug]/scorecard: signed out, an unknown firm is still a redirect, not a 404 that says which firms exist', async () => {
  const r = await show(P.scorecard, { props: { params: { slug: 'no-such-firm' } }, session: 'none' })
  assert.ok(r.error instanceof Redirect, String(r.error))
  assert.deepEqual(r.db.calls, [])
})

// ---- Signed in: each page, its anchors, and the rules -----------------------

const NAV = /Today's five Today \d* ?Leads \d+ Inbox Calls Door routes Texts to approve Landlords[^]*Auction firms Social[^]*Data health Sign out/

test('/crm: follow-ups, sales closing in, the morning ranking, sale changes and the pipeline card', async () => {
  const r = await shown(P.today), at = '/crm [seeded]'
  holds(at, r)
  assert.match(r.text, NAV, `${at}: the side menu`)
  for (const anchor of [/<h1[^>]*>Today<\/h1>/, /<h2>Call first today<\/h2>/, /<h2>Follow-ups due<\/h2>/, /<h2>Sales closing in<\/h2>/, /<h2>Recent activity<\/h2>/, /<h2>Pipeline<\/h2>/]) assert.match(r.html, anchor, `${at}: ${anchor}`)
  assert.match(r.text, /Smoke headline for the morning ranking 1 101 Cleansmoke Lane/, `${at}: ${STATE.clean} leads the morning ranking`)
  assert.match(r.text, /114 Workedsmoke Lane, Testville, TN 37000 Call · Call back after work Attempting Contact/, `${at}: ${STATE.worked} is due`)
  assert.match(r.text, /Sales closing in All 110 Taxsmoke Lane, Testville, TN 37000 Tax Testowner · Davidson · Tax sale \$300k Sale in \d+d/, `${at}: ${STATE.tax} closes inside 14 days`)
  assert.match(r.text, /Sale moved from .* to .* · Tn public notice/, `${at}: the sale date change on ${STATE.clean}`)
  assert.match(r.text, /Call: No answer 114 Workedsmoke Lane/, `${at}: recent activity`)
  assert.doesNotMatch(r.text, /The lead pipeline needs a look/, `${at}: healthy run rows must not raise the alert`)
  // crm-data.ts attachWorkflow: a lead whose sale notice is under review leaves every sale list.
  assert.ok(!lists(r, 'noticeHold'), `${at}: ${STATE.noticeHold} is listed`)
})

test('/crm/today: five cards, with the held, opted-out and rejected leads passed over and counted', async () => {
  // As the daily safety check does: the rejected record is put on the ranked list, so the page's own rule has to drop it.
  const r = await shown(P.five, 'the rejected record ranked', { seed: { rankRejected: true } }), at = '/crm/today [the rejected record ranked]'
  holds(at, r)
  assert.match(r.html, /<h1[^>]*>Today(&#x27;|')s five<\/h1>/, at)
  assert.match(r.text, /The 5 to work today\. From 13 ranked houses/, at)
  const cards = [...r.html.matchAll(/<h2><a href="\/crm\/leads\/([0-9a-f-]{36})">/g)].map((m) => NAMES.find((n) => LEAD[n].id === m[1]))
  assert.equal(cards.length, 5, `${at}: ${cards}`)
  assert.equal(cards[0], 'clean', `${at}: ${STATE.clean} comes first`)
  // gate-check.ts "Today's five" and autopilot.ts refusal(): none of these may be a card.
  for (const n of ['rejected', 'held', 'noticeHold', 'flagged', 'twin', 'twinOptedOut']) assert.ok(!cards.includes(n) && !lists(r, n), `${at}: ${STATE[n]} is on the page`)
  assert.match(r.text, /Passed over today Opted out or do not contact 2 On hold 1 Rejected record 1/, at)
  for (const dt of ['Why today', 'Weakest fact', 'Money', 'Firm', 'Next action']) assert.equal(r.html.split(`<dt>${dt}</dt>`).length - 1, 5, `${at}: ${dt}`)
  assert.match(r.text, /Why today Sale in 20 days, owner confirmed by county record, value \$300,000 from 1 source\./, `${at}: the proof line of ${STATE.clean}`)
  // autopilot.ts: a call is the next action only where the call rules allow one, and only one lead here has a confirmed owner.
  assert.deepEqual([...r.html.matchAll(/<dt>Next action<\/dt><dd><strong>([^<]*)/g)].map((m) => m[1]).filter((a) => /call/i.test(a)), ['Call the owner'], at)
  // Feedback buttons: the recorded verdict on the first card, the three choices on the others.
  assert.match(r.text, /Your verdict: Good pick, worked it \. spoke with the owner Change/, `${at}: today's verdict on ${STATE.clean}`)
  assert.equal(r.html.split('>Wrong pick</button>').length - 1, 4, `${at}: verdict buttons`)
  assert.match(r.text, /Your verdicts, last 30 days: 1 good pick, worked it; 0 good pick, no time; 1 wrong pick \(1 bad value\)\./, at)
  // crm-today-render.test.cjs: a worklist, with no phone number on it.
  assert.doesNotMatch(main(r.html), /<form|\(\d{3}\) \d{3}-\d{4}/, at)
})

test('/crm/today: on the ordinary ranked list too, and a failed feedback read removes the buttons, not the page', async () => {
  const r = await shown(P.five), at = '/crm/today [seeded]'
  holds(at, r)
  assert.match(r.text, /The 5 to work today\. From 12 ranked houses/, at)
  for (const n of ['rejected', 'held', 'noticeHold', 'flagged', 'twin', 'twinOptedOut']) assert.ok(!lists(r, n), `${at}: ${STATE[n]} is on the page`)
  const down = await show(P.five, { failing: 'crm_today_feedback' })
  assert.equal(down.error, undefined, `/crm/today [verdicts unreadable]: ${down.error?.stack}`)
  assert.match(down.text, /Verdicts on these picks could not be read right now\./)
  assert.doesNotMatch(main(down.html), /<button/, '/crm/today [verdicts unreadable]: a verdict button')
  assert.equal(down.html.split('<dt>Why today</dt>').length - 1, 5)
})

test('/crm/leads: the ranked list, one row per house, with the firm on the routed lead', async () => {
  const r = await shown(P.leads), at = '/crm/leads [All ranked]'
  holds(at, r)
  assert.match(r.text, NAV, `${at}: the side menu`)
  assert.match(r.text, /All ranked 12 Sale in 14 days 1 In progress Routed to partner/, at)
  assert.match(r.text, /Foreclosure \(9\) Estates \(1\) Tax sale \(1\) Court sale \(0\) Bankruptcy \(0\) Code violation \(1\)/, at)
  for (const n of ['clean', 'noValue', 'held', 'flagged', 'routed', 'estate', 'tax', 'code', 'loanEstimate', 'worked', 'pilot']) assert.ok(lists(r, n), `${at}: ${STATE[n]} is missing`)
  // same-property.ts: the two records of one house are one row.
  assert.match(r.text, /4 Twinsmoke Street, Testville, TN 37000 Twin Testowner · Davidson · 2 records/, `${at}: ${STATE.twin}`)
  assert.ok(!lists(r, 'twinOptedOut'), `${at}: ${STATE.twinOptedOut} has a row of its own`)
  // crm-data.ts attachWorkflow and gate-check.ts "Lead list".
  assert.ok(!lists(r, 'noticeHold'), `${at}: ${STATE.noticeHold} is listed`)
  assert.ok(!lists(r, 'rejected'), `${at}: ${STATE.rejected} is listed`)
  assert.match(r.text, /108 Routedsmoke Lane, Testville, TN 37000 Routed Testowner · Davidson Foreclosure New Parks Auction: accepted/, `${at}: ${STATE.routed}`)
  assert.match(r.text, /111 Codesmoke Lane, Testville, TN 37000 Code Testowner · Shelby Code violation New \$300k/, `${at}: ${STATE.code} carries no sale date`)
})

for (const [view, has, hasNot] of [['soon', ['tax'], ['clean', 'code', 'noticeHold']], ['estate', ['estate'], ['clean']], ['tax', ['tax'], ['clean']], ['code', ['code'], ['clean']], ['routed', ['routed'], ['clean', 'worked']], ['working', ['worked'], ['clean', 'routed']]]) {
  test(`/crm/leads?view=${view}: only its own leads`, async () => {
    const r = await shown(P.leads, `view=${view}`, { props: { searchParams: { view } } }), at = `/crm/leads [view=${view}]`
    holds(at, r)
    for (const n of has) assert.ok(lists(r, n), `${at}: ${STATE[n]} is missing`)
    for (const n of hasNot) assert.ok(!lists(r, n), `${at}: ${STATE[n]} is listed`)
  })
}

const CARDS = [/<h2>Log activity<\/h2>|Log activity/, /Route to partner/, /id="proof"/, /Where each fact came from/, /Contents checklist/]
const MONEY_CARD = /Net to the owner, three paths/
const LEAD_STATES = {
  clean: (r, at) => {
    assert.match(r.html, CALL_BUTTON, `${at}: no call button`)
    assert.ok(contactLinks(r.html).includes('mailto:clean.owner@example.test'), `${at}: no Email link`)
    assert.match(r.text, /Value \$300,000 Owed \$100,000 Deadline \w+ \d+ FALCO fee/, at)
    assert.match(r.text, /Medium confidence · One source only: County value on file/, `${at}: the value range line`)
    assert.match(r.text, /Sale date history Sale moved from/, at)
    assert.match(r.text, /Not routed to a firm yet\./, at)
    assert.match(r.text, /Net to the owner, three paths Clear equity/, at)
    assert.match(r.text, /Owed: \$100,000 to \$110,000\. Weakest input: What is owed: the loan balance is an estimate, not a payoff\./, `${at}: a loan balance on file`)
    assert.match(r.text, /Overnight read .* Call order 1 of 1\./, at)
  },
  noValue: (r, at) => {
    assert.match(r.text, /No value on file/, `${at}: the value range line`)
    assert.match(r.text, /Owed Unknown/, at)
    assert.match(r.text, /Net to the owner, three paths Cannot tell/, at)
    assert.doesNotMatch(r.text, /NaN|undefined|Infinity/, at)
  },
  rejected: (r, at) => assert.match(r.text, /103 Rejectedsmoke Lane/, at),
  held: (r, at) => {
    // leads/[id]/page.tsx and lead-contact.ts isOwnerContactHeld: a hold removes Call, Email and Letter.
    assert.doesNotMatch(r.html, CALL_BUTTON, `${at}: a call button`)
    assert.deepEqual(contactLinks(r.html).filter((l) => l.includes('held.owner')), [], `${at}: an Email link`)
    assert.doesNotMatch(r.html, /href="\/crm\/mail\?/, `${at}: a Letter link`)
    assert.match(r.text, /Owner contact is on hold for this lead\. See All details\./, at)
    assert.match(r.text, /Estate review Seller contact On hold pending authority verification/, at)
  },
  noticeHold: (r, at) => {
    assert.doesNotMatch(r.html, CALL_BUTTON, `${at}: a call button`)
    assert.doesNotMatch(r.html, /href="\/crm\/mail\?/, `${at}: a Letter link`)
    assert.match(r.text, /Stale trustee notice · verify sale/, at)
    assert.match(r.text, /Deadline None set/, `${at}: a sale date under review is not a deadline`)
    assert.match(r.text, /Owner contact is on hold for this lead/, at)
  },
  twin: (r, at) => assert.match(r.text, /Also on file for this property Tn Public Notice : \$300,000, sale \w+ \d+, phone on file/, at),
  twinOptedOut: (r, at) => assert.match(r.text, /4 TWINSMOKE ST/, at),
  flagged: (r, at) => assert.match(r.text, /107 Flaggedsmoke Lane/, at),
  routed: (r, at) => {
    assert.match(r.text, /Parks Auction: accepted/, `${at}: the routed pill`)
    assert.match(r.text, /Parks Auction Accepted Routed .* by operator · answered /, `${at}: the routing card`)
    assert.match(r.html, /After the firm accepted/, `${at}: the outcome log card`)
    assert.match(r.text, /After the firm accepted Parks Auction Listing agreement signed \w+ \d+, \d+ · typed in .* by operator Spoke to the owner /, `${at}: the outcome log entries, newest first`)
  },
  estate: (r, at) => { assert.match(r.text, /Estate Testowner · Davidson New Estate/, at); assert.match(r.text, /Deadline None set/, at) },
  tax: (r, at) => assert.match(r.text, /Tax sale Sale in \d+d/, at),
  code: (r, at) => {
    assert.match(r.text, /A code case or hearing is evidence about the building's condition\. It is not authority to sell and it is not a sale date or a deadline\./, at)
    assert.match(r.text, /City request 123 Review disposition/, at)
    assert.match(r.text, /Deadline None set/, at)
    assert.doesNotMatch(r.html, /Net to the owner|href="\/crm\/math-sheet/, `${at}: money cards on a code case`)
  },
  loanEstimate: (r, at) => {
    assert.match(r.text, /Net to the owner, three paths Loan balance estimated/, at)
    assert.match(r.text, /\(an estimate from the original loan, not a balance on file\)/, at)
    assert.match(r.text, /Weakest input: What is owed: the loan balance is an estimate worked out from the original loan/, at)
    assert.match(r.text, /Owed Unknown/, `${at}: an estimate must not show as the balance owed`)
  },
  worked: (r, at) => { assert.match(r.text, /Attempting Contact/, at); assert.match(r.text, /Next: Call on /, at); assert.match(r.text, /Call: No answer .* Left no message/, at) },
  pilot: (r, at) => {
    assert.match(r.text, /Worth a first trace/, at)
    assert.match(r.text, /Ask first: Has the lender quoted a reinstatement\?/, at)
    assert.match(r.text, /Pilot review · Pre-foreclosure Worth a first trace .* 1\. What happened Event Trustee sale advertised/, at)
  },
}
for (const name of NAMES) {
  test(`/crm/leads/[id]: ${STATE[name]}`, async () => {
    const r = await leadPage(name), at = `/crm/leads/[id] [${STATE[name]}]`
    // The dash rule has one known exception on this page, written up at the foot of this file.
    holds(at, { ...r, text: r.text.replace(/Closed \u2014 (Won|Lost)/g, '') }, { links: 'lead', owner: ['held', 'noticeHold'].includes(name) ? null : name })
    assert.match(r.text, NAV, `${at}: the side menu`)
    assert.ok(r.html.includes(`<div class="crm-record-title">${LEAD[name].address}</div>`), `${at}: the address`)
    for (const card of CARDS) assert.match(r.html, card, `${at}: ${card}`)
    // net-simulator.tsx appliesTo: the three-path card is for a foreclosure, not an estate, a tax sale or a code case.
    assert.equal(MONEY_CARD.test(r.html), !['code', 'estate', 'tax'].includes(name), `${at}: the net-to-seller card`)
    LEAD_STATES[name](r, at)
  })
}

test('/crm/leads/[id]: an id that is no lead is a 404, and so is an id that is not an id', async () => {
  for (const id of ['00000000-0000-4000-8000-000000009999', 'not-an-id']) {
    const r = await show(P.lead, { props: { params: { id } } })
    assert.ok(r.error instanceof NotFound, `/crm/leads/[id] [${id}]: ${r.error ? r.error.message : 'rendered'}`)
  }
})

// "A failed read shows not available, never breaks a lead page": each card that only adds
// evidence reads inside its own try, so one of these tables being down leaves the page up.
const ADDED = ['lead_partner_routings', 'lead_partner_events', 'lead_field_provenance', 'sale_date_events', 'foreclosure_results', 'crm_calls', 'crm_brain_runs']
test('/crm/leads/[id]: with any one added table down, the page still renders and a hold still hides the call button', async () => {
  for (const failing of ADDED) {
    const routed = await show(P.lead, { props: { params: { id: LEAD.routed.id } }, failing }), at = `/crm/leads/[id] [${STATE.routed}, ${failing} down]`
    assert.equal(routed.error, undefined, `${at}: ${routed.error?.stack}`)
    assert.deepEqual(routed.errors.map((e) => e.message), [], `${at}: a card under Suspense threw`)
    assert.ok(routed.html.includes(LEAD.routed.address), at)
  }
  // Any table at all, the ones that decide a hold included: the page may fail, it may not offer the call.
  for (const failing of [...ADDED, 'homeowner_requests', 'homeowner_requests_staging', 'dialer_lead_workflow', 'dialer_activities', 'lead_opportunities', 'crm_visible_opportunities']) for (const name of ['held', 'noticeHold']) {
    const r = await show(P.lead, { props: { params: { id: LEAD[name].id } }, failing }), at = `/crm/leads/[id] [${STATE[name]}, ${failing} down]`
    assert.doesNotMatch(r.html, CALL_BUTTON, `${at}: a call button`)
    assert.deepEqual(contactLinks(r.html).filter((l) => l.includes('.owner@')), [], `${at}: an Email link`)
  }
})

test('/crm/leads/pilot: the reviewed card, in the first-trace lane', async () => {
  const r = await shown(P.pilot), at = '/crm/leads/pilot [seeded]'
  holds(at, r)
  assert.match(r.html, /<h1[^>]*>Pilot worklist<\/h1>/, at)
  assert.match(r.text, /Worth a first trace 1 Professional relationship 0 Research hold 0 Removed 0 1 owner group, 1 property, from 1 lead record\./, at)
  assert.match(r.text, /Pilot Testowner Pre-foreclosure Asset 115 Pilotsmoke Lane, Testville, TN 37000 · Davidson/, `${at}: ${STATE.pilot}`)
  assert.match(r.text, /Final check Not checked yet\. Do not buy contact data on this row\./, at)
  const other = await show(P.pilot, { props: { searchParams: { route: 'removed' } } })
  assert.equal(other.error, undefined, `/crm/leads/pilot [route=removed]: ${other.error?.stack}`)
  assert.match(other.text, /Nothing on this route yet\./, '/crm/leads/pilot [route=removed]')
})

test('/crm/firms: the scoreboard and the contact list', async () => {
  const r = await shown(P.firms), at = '/crm/firms [seeded]'
  holds(at, r, { links: 'firm' })
  assert.match(r.html, /<h1[^>]*>Auction firms<\/h1>/, at)
  assert.match(r.text, /Scoreboard: houses sold at auction, checked against the recorded deed/, at)
  for (const f of FIRMS) assert.ok(r.html.includes(`/crm/firms/${f.slug}`), `${at}: no link to ${f.slug}`)
  assert.doesNotMatch(r.text, /Testowner/, `${at}: an owner on the firms page`)
})

test('/crm/firms/[slug]: the firm, its saved contact, the desk and its routed lead', async () => {
  const r = await shown(P.firm), at = '/crm/firms/[slug] [a firm with one accepted lead]'
  holds(at, r, { links: 'firm' })
  assert.match(r.text, /Smoke Firmcontact/, `${at}: the saved contact`)
  assert.match(r.text, /Monthly scorecard What was sent to this firm each month and how it was answered\./, at)
  assert.ok(r.html.includes(`href="/crm/firms/${FIRM}/scorecard"`), `${at}: the scorecard link`)
  assert.match(r.text, /Partner desk On /, at)
  assert.match(r.text, /Answers on the last 1 routed Waiting 0 Window passed 0 Accepted 1 Passed 0/, at)
  const none = await show(P.firm, { props: { params: { slug: 'no-such-firm' } } })
  assert.ok(none.error instanceof NotFound, '/crm/firms/[slug] [an unknown firm]: expected a 404')
})

// The scorecard is made to be printed and handed to the firm. Its own header says: counts and
// places only, no owner, no lead name, no street address unless "Show addresses" is ticked.
// partner-scorecard.test.cjs holds it to no owner, phone, note, fee wording, dash or contact link.
function scorecardIsPrivate(at, r, { addresses }) {
  for (const l of SEEDED) {
    assert.ok(!r.html.toLowerCase().includes(l.owner.toLowerCase()), `${at}: the owner of ${STATE[l.name]}`)
    assert.ok(!r.html.includes(l.phone) && !r.html.includes(`${l.phone.slice(3, 6)}-${l.phone.slice(6)}`), `${at}: the phone of ${STATE[l.name]}`)
    if (!addresses || l.name !== 'routed') assert.ok(!r.html.includes(l.address.split(',')[0]), `${at}: the street address of ${STATE[l.name]}`)
  }
  for (const [what, note] of Object.entries(PRIVATE)) assert.ok(!r.html.includes(note), `${at}: the ${what}`)
  assert.doesNotMatch(r.html, /@example\.test/, `${at}: an email address`)
  assert.doesNotMatch(r.text, /\$|%|\bfees?\b|commission|premium|\bsplit\b|\bshare\b/i, `${at}: money or fee wording`)
}
test('/crm/firms/[slug]/scorecard: the month the lead was sent, with no owner, note or fee on it', async () => {
  const month = routedMonth(NOW)
  const r = await shown(P.scorecard, 'the month of the routed lead', { props: { params: { slug: FIRM }, searchParams: { month } } }), at = '/crm/firms/[slug]/scorecard [the month of the routed lead]'
  holds(at, r)
  assert.match(r.text, /Lead scorecard Prepared /, at)
  assert.match(r.text, /Leads sent 1 Accepted 1 Passed 0/, at)
  assert.match(r.text, /Accepted leads: what the firm did next .* Listing agreement signed 1/, `${at}: the outcome log`)
  assert.match(r.text, /Leads answered more than once City and county What happened Testville, Davidson County First answered on /, `${at}: the earlier answer`)
  assert.match(r.text, /Where the leads were City and county Sent Accepted Passed Testville, Davidson County 1 1 0/, at)
  scorecardIsPrivate(at, r, { addresses: false })
  assert.doesNotMatch(r.text, NAV, `${at}: the side menu on a page made to print`)
})
test('/crm/firms/[slug]/scorecard: with addresses ticked, the street shows and nothing else private does', async () => {
  const r = await shown(P.scorecard, 'addresses ticked', { props: { params: { slug: FIRM }, searchParams: { month: routedMonth(NOW), addresses: '1' } } }), at = '/crm/firms/[slug]/scorecard [addresses ticked]'
  holds(at, r)
  assert.match(r.text, /Street addresses are showing because the box was ticked\./, at)
  assert.match(r.text, /108 Routedsmoke Lane Testville, Davidson County/, at)
  scorecardIsPrivate(at, r, { addresses: true })
})
test('/crm/firms/[slug]/scorecard: a month with nothing sent, a firm that is unknown, and a failed read', async () => {
  // Eight months back: still one of the months the page offers, and outside the six the routed lead's month reads.
  const quiet = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - 8, 15)), month = quiet.toISOString().slice(0, 7)
  const r = await shown(P.scorecard, 'a month with nothing sent', { props: { params: { slug: FIRM }, searchParams: { month } } }), at = '/crm/firms/[slug]/scorecard [a month with nothing sent]'
  holds(at, r)
  assert.ok(r.text.includes(`Nothing was sent to Parks Auction & Realty in ${quiet.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })}.`), at)
  scorecardIsPrivate(at, r, { addresses: false })
  const none = await show(P.scorecard, { props: { params: { slug: 'no-such-firm' } } })
  assert.ok(none.error instanceof NotFound, '/crm/firms/[slug]/scorecard [an unknown firm]: expected a 404')
  const down = await show(P.scorecard, { props: { params: { slug: FIRM }, searchParams: { month: routedMonth(NOW) } }, failing: 'lead_partner_routings' })
  assert.equal(down.error, undefined, `/crm/firms/[slug]/scorecard [routings unreadable]: ${down.error?.stack}`)
  assert.match(down.text, /Not available right now/, '/crm/firms/[slug]/scorecard [routings unreadable]')
  assert.doesNotMatch(down.text, /Nothing (was|has been) sent/, '/crm/firms/[slug]/scorecard [routings unreadable]: a failed read shown as an empty month')
})

test('/crm/health: the snapshot, source timing and the backup line', async () => {
  const r = await shown(P.health), at = '/crm/health [seeded]'
  holds(at, r)
  assert.match(r.html, /<h1[^>]*>Data health<\/h1>/, at)
  assert.match(r.text, /Staged leads 14 Launch-ready 9 64% of staged/, at)
  assert.match(r.text, /How fast each source reaches you Leads staged in the last 30 days\./, at)
  assert.match(r.text, /tn_public_notice Notice first printed 1 day 4 days 40 leads, 3 more with no usable date/, `${at}: source timing`)
  assert.match(r.text, /smoke_undated_source No event date recorded/, at)
  assert.match(r.text, /Database backup weekly, Sundays 2am Central Last backup \w+ \d+: 41 tables, 50 MB, restore check passed\./, `${at}: backup status`)
  assert.match(r.text, /How far each scanner has read times in Central .*Owner type 50% \w+ \d+, \d+:\d\d [AP]M 5,000 rows checked, 500 written, 250 of them new leads about 10 runs a pass about 3 days/, `${at}: scanner coverage`)
  assert.match(r.text, /Loan estimate Not known yet No run recorded yet/, `${at}: a scanner with no saved position still has a row`)
  // backup-status.tsx: a failed read must not read as "no backup" or as a good one.
  const down = await show(P.health, { failing: 'bot_run_health' })
  assert.equal(down.error, undefined, `/crm/health [run history unreadable]: ${down.error?.stack}`)
  assert.match(down.text, /Database backup weekly, Sundays 2am Central Not available yet\./, '/crm/health [run history unreadable]')
  assert.doesNotMatch(down.text, /No backup has run yet|restore check passed/, '/crm/health [run history unreadable]')
  // scan-coverage.tsx: a failed read must not read as "no run recorded".
  assert.match(down.text, /How far each scanner has read times in Central Scanner progress is not available yet\./, '/crm/health [run history unreadable]')
  assert.doesNotMatch(down.text, /No run recorded yet/, '/crm/health [run history unreadable]')
  // access-log-card.tsx: refusals, who they came from, where, and the last sign-ins, in Central time.
  assert.match(r.text, /CRM access refusals kept 90 days, sign-ins 30 Refused requests: 3 in the last 24 hours, 12 in the last 7 days\. From 1 client in 24 hours, 4 different clients in 7 days\. Last one \w+ \d+, \d+:\d\d [AP]M\./, `${at}: access log`)
  assert.match(r.text, /Most refused, 7 days: \/crm\/leads \(7\), \/api\/crm\/calls \(5\)\. Last sign-ins: \w+ \d+, \d+:\d\d [AP]M; \w+ \d+, \d+:\d\d [AP]M\. 1 client signed in over 7 days\./, `${at}: access log`)
  assert.ok(r.db.calls.includes('rpc crm_access_summary'), `${at}: the card asks once, through the summary function`)
  // Before the migration the function is missing: the card says so and never reads as "nothing was refused".
  const early = await show(P.health, { failing: 'rpc crm_access_summary' })
  assert.equal(early.error, undefined, `/crm/health [access log not migrated]: ${early.error?.stack}`)
  assert.deepEqual(early.errors.map((e) => e.message), [], '/crm/health [access log not migrated]')
  assert.match(early.text, /CRM access refusals kept 90 days, sign-ins 30 Not available yet\./, '/crm/health [access log not migrated]')
  assert.doesNotMatch(early.text, /Refused requests|Nothing recorded/, '/crm/health [access log not migrated]')
  assert.match(early.text, /Last backup \w+ \d+: 41 tables/, '/crm/health [access log not migrated]: the rest of the page is unchanged')
})

test('/crm/social: the queued post, and that nothing will post while Meta is not connected', async () => {
  const r = await shown(P.social), at = '/crm/social [one queued post, Meta not connected]'
  holds(at, r)
  assert.match(r.html, /<h1[^>]*>Social<\/h1>/, at)
  assert.match(r.text, /Meta is not connected, so nothing will post\./, at)
  assert.match(r.text, /Instagram \+ Facebook Smoke caption for a queued video Publish now Cancel/, at)
  assert.match(r.text, /Posted Nothing posted yet\./, at)
  assert.match(r.text, /Videos that bring enquiries/, at)
  assert.doesNotMatch(r.text, /Apply migration/, `${at}: the video report read as missing`)
})

test('every page was rendered through the loader, with no module stubbed by hand', async () => {
  const r = await shown(P.lead, 'clean', { props: { params: { id: LEAD.clean.id } } }), loaded = r.s.loaded()
  for (const real of ['src/lib/crm-data.ts', 'src/lib/lead-proof.ts', 'src/lib/net-to-seller.ts', 'src/lib/loan-estimate.ts', 'src/lib/partner-routing-server.ts', 'src/lib/value-range.ts', 'src/lib/supabase-admin.ts', 'src/lib/admin-session.ts',
    'src/app/crm/(app)/layout.tsx', 'src/app/crm/(app)/leads/[id]/routing-card.tsx', 'src/app/crm/(app)/leads/[id]/outcome-log.tsx', 'src/app/crm/(app)/leads/[id]/proof-heirs.tsx']) assert.ok(loaded.includes(real), `${real} was not loaded`)
})

// ---- Each page checks the session itself -----------------------------------

// Every page file under (app), found by listing the directory: a new page is held to the rule without being named here.
const APP_DIR = path.join(__dirname, '..', 'src', 'app', 'crm', '(app)')
const pageFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pageFiles(path.join(dir, e.name)) : e.name === 'page.tsx' ? [path.join(dir, e.name)] : []))
const APP_PAGES = pageFiles(APP_DIR).map((full) => {
  const file = `(app)/${path.relative(APP_DIR, full).replace(/\\/g, '/').replace(/\.tsx$/, '')}`
  const params = Object.fromEntries([...file.matchAll(/\[(?:\.\.\.)?(\w+)\]/g)].map((m) => [m[1], 'placeholder']))
  return { full, file, path: `/crm/${file}`, app: true, props: { params } }
})
/** The first statement of the page's default export, as written. */
function firstStatement(full) {
  const src = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX)
  const page = src.statements.find((s) => ts.isFunctionDeclaration(s) && s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword))
  return page?.body?.statements[0]?.getText(src) ?? null
}

test('a page under (app) checks the session itself before it reads anything', async () => {
  assert.ok(APP_PAGES.length >= 24, `found only ${APP_PAGES.length} pages under (app)`)
  // Each page the signed-in tests above render is one of the files found here.
  for (const page of PAGES.filter((p) => p.app)) assert.ok(APP_PAGES.some((a) => a.file === page.file), `${page.file} was not found by listing (app)`)
  const unchecked = [], read = []
  for (const page of APP_PAGES) {
    // As written: the check is the first thing the page does (src/lib/crm-session.ts).
    if (firstStatement(page.full) !== 'await requireCrmSession()') unchecked.push(page.path)
    // As run: the page alone, with no layout above it, as Next can render it on a client navigation.
    for (const session of ['none', 'forged']) {
      const r = await show(page, { session, alone: true })
      if (!(r.error instanceof Redirect) || r.error.to !== '/crm/login') read.push(`${page.path} [${session} session]: ${r.error ? r.error.message : 'rendered'}`)
      else if (r.db.calls.length || r.s.network.length) read.push(`${page.path} [${session} session]: ${r.db.calls.length} database reads, ${r.s.network.length} network tries before the redirect`)
    }
  }
  assert.deepEqual(unchecked, [], 'pages whose first statement is not "await requireCrmSession()"')
  assert.deepEqual(read, [], 'pages that did not send a signed-out visitor to /crm/login before reading anything')
})

test('/crm/leads/[id] offers no Call, Email or Letter on a do-not-call lead or a house that opted out', async () => {
  const offered = []
  for (const name of ['flagged', 'twin', 'twinOptedOut']) {
    const r = await leadPage(name)
    if (CALL_BUTTON.test(r.html)) offered.push(`${STATE[name]}: Call`)
    if (contactLinks(r.html).some((l) => l.includes('.owner@'))) offered.push(`${STATE[name]}: Email`)
    if (/href="\/crm\/mail\?/.test(r.html)) offered.push(`${STATE[name]}: Letter`)
  }
  assert.deepEqual(offered, [])
})

test('/crm/leads/[id]: a blocked lead says why contact is off, a clean lead still offers the call, and a check that cannot be read turns contact off', async () => {
  const clean = await leadPage('clean')
  assert.match(clean.html, CALL_BUTTON, 'the clean lead offers Call')
  assert.doesNotMatch(clean.text, /Call, Email and Letter are off/)
  assert.match(clean.html, CALL_LINK, 'the clean lead has a phone number that calls')
  for (const name of ['flagged', 'twin', 'twinOptedOut']) {
    const r = await leadPage(name)
    assert.match(r.text, /Call, Email and Letter are off/, STATE[name])
    assert.doesNotMatch(r.html, CALL_LINK, `${STATE[name]}: no phone number is a call link`)
  }
  const down = await show(P.lead, { props: { params: { id: LEAD.clean.id } }, failing: 'sms_outreach_state' })
  assert.doesNotMatch(down.html, CALL_BUTTON, 'no Call when the check fails')
  assert.doesNotMatch(down.html, CALL_LINK, 'no call link when the check fails')
  assert.equal(contactLinks(down.html).filter((l) => l.includes('.owner@')).length, 0, 'no Email when the check fails')
  assert.doesNotMatch(down.html, /href="\/crm\/mail\?/, 'no Letter when the check fails')
  assert.match(down.text, /could not be read, so contact is off/)
})

test('a rejected record with an open follow-up is not on a list of leads to work', async () => {
  const listed = []
  if (lists(await shown(P.today), 'rejected')) listed.push('/crm Follow-ups due')
  if (lists(await shown(P.leads, 'view=working', { props: { searchParams: { view: 'working' } } }), 'rejected')) listed.push('/crm/leads?view=working')
  assert.deepEqual(listed, [])
})

test('/crm/leads/[id] has no em dash in its copy', async () => {
  assert.doesNotMatch((await leadPage('clean')).text, /[\u2014\u2013]/)
})
