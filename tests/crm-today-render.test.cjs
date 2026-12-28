// The /crm/today page: the cards, the short list, the empty list and the
// failed read. Every person, address and firm here is invented.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(path, imports) {
  const exports = {}
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText
  vm.runInNewContext(output, { exports, require: key => imports[key] ?? require(key), URL, URLSearchParams, console, Intl, Date })
  return exports
}

const sale = (ratio) => ({ auction_date: '2026-06-01', county: 'Davidson', type: 'residential', deed_price: 100000 * ratio, appraised_value: 100000, days: 30 })
const FIRMS = [{ slug: 'invented-a', name: 'Invented Auction Co', trackRecord: { sales: Array.from({ length: 16 }, () => sale(0.95)) } }]
const card = (n, over = {}) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, rank: n * 3, days: 34, reason: 'Sale in 34 days, owner confirmed by county record, value $280,000 to $310,000 from 2 sources.',
  weakest: 'The loan balance is an estimate, not a payoff.', action: 'call_owner', actionLabel: 'Call the owner', canCall: true,
  address: `${n} Invented Way, Testville, TN 37000`, owner: 'SAMPLE PAT', county: 'davidson', fitLabel: 'Foreclosure', saleDate: '2027-01-29', routed: null,
  money: { value: 'Value $280,000 to $310,000 from 2 sources, medium confidence', equity: 'Cannot tell: the figures on file do not settle whether there is equity. Weakest input: What is owed: no loan balance is on file' }, ...over })
const ok = (picks, passedOver = [], notes = [], aside = [], listedAt = new Date().toISOString()) => ({ ok: true, day: '2026-12-26', today: '2026-12-26', ranked: 412, listedAt, picks, aside, passedOver, notes })
// A verdict row as the read returns it. Given today, so the page counts it as today's.
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
const verdict = (n, v, over = {}) => ({ leadId: `00000000-0000-4000-8000-00000000000${n}`, leadKey: `invented-${n}`, day: TODAY, verdict: v, reason: v === 'wrong' ? 'bad_value' : null, note: '', position: n,
  createdAt: new Date(Date.now() - 60e3).toISOString(), ...over })
const asked = []

async function page(result, feedback = { state: 'missing' }) {
  asked.length = 0
  const imports = { '@/lib/today-feedback-server': { recentFeedback: async () => feedback }, 'server-only': {}, 'next/link': { default: ({ href, children, className }) => React.createElement('a', { href, className }, children) },
    '@/lib/autopilot-server': { todaysFive: async (now, opts) => { asked.push(opts); return result } }, '@/lib/auction-firms': { AUCTION_FIRMS: FIRMS } }
  imports['@/lib/dialer-types'] = load('src/lib/dialer-types.ts', imports)
  imports['@/lib/crm-session'] = { requireCrmSession: async () => {} }
  imports['@/app/crm/ui'] = load('src/app/crm/ui.tsx', imports)
  imports['@/lib/pilot-review'] = load('src/lib/pilot-review.ts', imports)
  imports['@/lib/auction-firms/scoreboard'] = load('src/lib/auction-firms/scoreboard.ts', imports)
  imports['@/lib/auction-firms/premium-basis'] = load('src/lib/auction-firms/premium-basis.ts', imports)
  imports['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', imports)
  imports['@/lib/loan-estimate'] = load('src/lib/loan-estimate.ts', imports)
  imports['@/lib/net-to-seller'] = load('src/lib/net-to-seller.ts', imports)
  imports['@/lib/autopilot'] = load('src/lib/autopilot.ts', imports)
  imports['@/lib/today-feedback'] = load('src/lib/today-feedback.ts', imports)
  imports['@/app/crm/(app)/today/feedback'] = load('src/app/crm/(app)/today/feedback.tsx', imports)
  return renderToStaticMarkup(await load('src/app/crm/(app)/today/page.tsx', imports).default())
}
const text = (html) => html.replace(/<style>[^]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

test('five cards: reason, weakest fact, money, firm, one next action, and links to the lead and its proof', async () => {
  const html = await page(ok([1, 2, 3, 4, 5].map((n) => card(n)), [{ reason: 'hold', label: 'On hold', count: 12 }, { reason: 'lower', label: 'Cleared the hold and proof checks, not needed today', count: 3 }]))
  const words = text(html)
  assert.match(words, /The 5 to work today\. From 412 ranked houses, ranked Dec 26, 2026\. This page is a worklist: it sends nothing and calls nobody\./)
  for (const n of [1, 2, 3, 4, 5]) {
    assert.match(html, new RegExp(`<a href="/crm/leads/00000000-0000-4000-8000-00000000000${n}">${n}\\. ${n} Invented Way, Testville, TN 37000</a>`))
    assert.match(html, new RegExp(`href="/crm/leads/00000000-0000-4000-8000-00000000000${n}#proof"`))
  }
  assert.equal(html.split('<dt>Why today</dt>').length - 1, 5)
  assert.match(html, /<dt>Why today<\/dt><dd>Sale in 34 days, owner confirmed by county record, value \$280,000 to \$310,000 from 2 sources\.<\/dd>/)
  assert.match(html, /<dt>Weakest fact<\/dt><dd>The loan balance is an estimate, not a payoff\.<\/dd>/)
  assert.match(html, /<dt>Money<\/dt><dd>Value \$280,000 to \$310,000 from 2 sources, medium confidence\. Cannot tell: the figures on file do not settle whether there is equity\. Weakest input: What is owed: no loan balance is on file\.<\/dd>/)
  assert.match(words, /Firm Only Invented Auction Co has 5 or more comparable sales in davidson County, so there is no firm to compare it with\. Top of the houses board: Invented Auction Co\. The only firm with enough house sales to rank/)
  assert.match(html, /<dt>Next action<\/dt><dd><strong>Call the owner<\/strong><\/dd>/)
  assert.match(words, /Sample Pat · sale date on file Jan 29, 2027/)
  assert.match(words, /Davidson · Foreclosure · rank 3/)
  assert.match(words, /Passed over today On hold 12 Cleared the hold and proof checks, not needed today 3/)
  assert.match(words, /How these are picked: a sale 10 to 60 days out comes first/)
  // A worklist: nothing to dial, text, mail or submit, and no phone number.
  assert.doesNotMatch(html, /href="(tel|sms|mailto):|<form|<button|<input|\(\d{3}\) \d{3}-\d{4}/)
  assert.doesNotMatch(html, /\u2014|\u2013/)
  assert.match(html, /@media print \{ \.crm-side, \.crm-today-noprint \{ display: none !important; \}/)
})

test('a short list says how many cleared and why the rest were passed over; it is never padded', async () => {
  const html = await page(ok([card(1), card(2, { action: 'pull_notice', actionLabel: 'Pull the notice', weakest: 'The records on file give different sale dates.', routed: { firmName: 'Invented Auction Co', outcome: null } })],
    [{ reason: 'opt_out', label: 'Opted out or do not contact', count: 4 }, { reason: 'sale_passed', label: 'Sale date has passed', count: 31 }], ['Sale date changes could not be read right now, so a cancelled or postponed sale may not be flagged here.']))
  const words = text(html)
  assert.match(words, /Only 2 cleared every check today\./)
  assert.equal(html.split('<dt>Why today</dt>').length - 1, 2)
  assert.match(words, /Opted out or do not contact 4 Sale date has passed 31/)
  assert.match(words, /Sale date changes could not be read right now/)
  assert.match(words, /Firm Routed to Invented Auction Co\. The only firm with enough house sales to rank/)
  assert.match(html, /<strong>Pull the notice<\/strong>/)
})

test('nobody cleared: it says so, with the counts, and shows no card', async () => {
  const words = text(await page(ok([], [{ reason: 'worked', label: 'Worked in the last 7 days, or its follow-up date has not come', count: 9 }])))
  assert.match(words, /No lead cleared every check today\./)
  assert.match(words, /Worked in the last 7 days, or its follow-up date has not come 9/)
  assert.doesNotMatch(words, /Why today/)
})

test('a failed read says "not available right now", never "nothing to do"', async () => {
  const html = await page({ ok: false, error: 'The lead records could not be read.' }), words = text(html)
  assert.match(html, /role="alert"/)
  assert.match(words, /Today's five is not available right now\. The lead records could not be read\. Nothing was checked, so this is not an empty list\./)
  assert.doesNotMatch(words, /No lead cleared|Passed over today|Why today|to work today/)
})

const buttons = (html) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])

test('before the verdict migration, or when verdicts cannot be read: the same page, no buttons, and no error', async () => {
  for (const [state, line] of [['missing', /Verdicts on these picks are not available yet\./], ['down', /Verdicts on these picks could not be read right now\./]]) {
    const html = await page(ok([card(1), card(2)]), { state }), words = text(html)
    assert.doesNotMatch(html, /<form|<button|<input|role="alert"/, state)
    assert.match(words, line)
    assert.equal(html.split('<dt>Why today</dt>').length - 1, 2)
    assert.doesNotMatch(words, /Your verdict|good pick|wrong pick/i)
    assert.deepEqual(asked.map((o) => o.setAside), [undefined], 'nobody is set aside on a read that failed')
  }
})

test('each card offers the three verdicts; nothing is recorded yet, and the footer says so', async () => {
  const html = await page(ok([card(1), card(2)]), { state: 'ok', rows: [], capped: false }), words = text(html)
  assert.deepEqual(buttons(html), ['Good pick, worked it', 'Good pick, no time', 'Wrong pick', 'Good pick, worked it', 'Good pick, no time', 'Wrong pick'])
  assert.match(html, /role="group" aria-label="Verdict on 1 Invented Way, Testville, TN 37000"/)
  assert.match(words, /No verdicts recorded in the last 30 days\. A verdict is a note on the pick: it does not change the ranking, and a wrong pick leaves the list for that day only\./)
  assert.deepEqual([...asked[0].setAside], [])
  // Every control is inside a block the print rules hide, and each is a real button a keyboard reaches.
  assert.equal(html.split('class="crm-today-noprint" style="display:grid;gap:6px"').length - 1, 2)
  assert.doesNotMatch(html, /<button(?![^>]*type="button")|tabindex="-1"/)
  assert.doesNotMatch(html, /href="(tel|sms|mailto):|<form|\(\d{3}\) \d{3}-\d{4}|\d{3}-\d{3}-\d{4}|\u2014|\u2013/)
})

test('a recorded verdict shows on its card with Change; the newest row for the day wins; older days only count', async () => {
  const old = (n, v, days, over) => verdict(n, v, { day: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(Date.now() - days * 86400e3)), ...over })
  const rows = [verdict(1, 'worked'), verdict(1, 'no_time', { createdAt: new Date(Date.now() - 3600e3).toISOString() }), verdict(2, 'no_time', { note: 'out all day' }),
    old(3, 'wrong', 2), old(4, 'wrong', 3, { reason: 'already_handled' }), old(5, 'worked', 4)]
  const html = await page(ok([card(1), card(2), card(3)]), { state: 'ok', rows, capped: false }), words = text(html)
  assert.match(words, /Your verdict: Good pick, worked it \. Change/)
  assert.match(words, /Your verdict: Good pick, no time \. out all day Change/)
  // Card 3 was a wrong pick two days ago: today it is an ordinary card with the three buttons, and it is not set aside.
  assert.deepEqual(buttons(html), ['Change', 'Change', 'Good pick, worked it', 'Good pick, no time', 'Wrong pick'])
  assert.deepEqual([...asked[0].setAside], [], 'a wrong pick on an earlier day sets nobody aside today')
  assert.doesNotMatch(words, /Marked a wrong pick today/)
  assert.match(words, /Your verdicts, last 30 days: 2 good pick, worked it; 1 good pick, no time; 2 wrong pick \(1 already handled, 1 bad value\)\./)
  assert.match(text(await page(ok([card(1)]), { state: 'ok', rows, capped: true })), /Older ones may be missing from these counts\./)
})

test('a lead marked a wrong pick today is asked to be set aside, and is listed apart with its verdict and Change', async () => {
  const rows = [verdict(2, 'wrong'), verdict(4, 'worked'), verdict(4, 'wrong', { createdAt: new Date(Date.now() - 3600e3).toISOString() })]
  const html = await page(ok([card(1), card(3)], [{ reason: 'wrong_pick', label: 'Marked a wrong pick today', count: 1 }], [], [card(2)]), { state: 'ok', rows, capped: false }), words = text(html)
  assert.deepEqual([...asked[0].setAside], ['00000000-0000-4000-8000-000000000002'], 'only a verdict that still stands as wrong; lead 4 was changed to a good pick')
  assert.equal(html.split('<dt>Why today</dt>').length - 1, 2, 'the lead set aside has no card')
  assert.match(words, /Only 2 cleared every check today\./)
  assert.match(html, /<h2>Marked a wrong pick today<\/h2>[^]*<a href="\/crm\/leads\/00000000-0000-4000-8000-000000000002">2 Invented Way, Testville, TN 37000<\/a>/)
  assert.match(words, /Your verdict: Wrong pick: bad value \. Change Set aside for today only\. The next lead that cleared every check took each one's place, when there was one\. Tomorrow these are ranked like any other lead\./)
  assert.match(words, /Passed over today Marked a wrong pick today 1/)
  assert.doesNotMatch(html, /href="(tel|sms|mailto):|<form|\(\d{3}\) \d{3}-\d{4}/)
})

test('the footer says when the candidates were worked out, and that the checks run on every load', async () => {
  const now = text(await page(ok([card(1)])))
  assert.match(now, /The list is never padded\. The candidates were worked out just now, and are worked out again after each night's ranking\. Holds, opt-outs and the call rules are checked again every time this page loads\./)
  // Earlier the same Central day: the time, in Central.
  const noon = new Date(`${TODAY}T18:05:00Z`), earlier = noon.getTime() < Date.now() - 60e3 ? noon : new Date(`${TODAY}T06:05:00Z`)
  if (earlier.getTime() < Date.now() - 60e3) {
    const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }).format(earlier)
    assert.ok(text(await page(ok([card(1)], [], [], [], earlier.toISOString()))).includes(`The candidates were worked out today at ${clock} Central, and`))
  }
  assert.match(text(await page(ok([card(1)], [], [], [], 'not a time'))), /The candidates were worked out today, and/)
  assert.doesNotMatch(await page(ok([card(1)])), /\u2014|\u2013/)
})

test('the page is behind the CRM login and first in the menu', () => {
  assert.ok(fs.existsSync('src/app/crm/(app)/today/page.tsx'), 'under (app), whose layout requires the session')
  const layout = fs.readFileSync('src/app/crm/(app)/layout.tsx', 'utf8')
  assert.match(layout, /redirect\("\/crm\/login"\)/)
  assert.match(layout, /\{ items: \[\s*\{ href: "\/crm\/today", label: "Today's five"/)
})
