// Today's five: who is picked, in what order, who is left out and why, and the
// words on each card. Every person, address and firm here is invented.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(path, imports = {}) {
  const exports = {}
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(output, { exports, require: (k) => imports[k] ?? require(k), Intl, Date, console })
  return exports
}
const plain = (v) => JSON.parse(JSON.stringify(v))
// Values come from another vm realm, so compare them as plain data.
const same = (actual, expected, message) => assert.deepEqual(plain(actual), expected, message)
const lib = { '@/lib/auction-firms/scoreboard': load('src/lib/auction-firms/scoreboard.ts'), '@/lib/auction-firms/premium-basis': load('src/lib/auction-firms/premium-basis.ts') }
lib['@/lib/pilot-review'] = load('src/lib/pilot-review.ts')
lib['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', lib)
lib['@/lib/loan-estimate'] = load('src/lib/loan-estimate.ts')
lib['@/lib/net-to-seller'] = load('src/lib/net-to-seller.ts', lib)
const A = load('src/lib/autopilot.ts', lib)
const proof = load('src/lib/lead-proof.ts', lib)

const TODAY = '2026-12-26', NOW = new Date('2026-12-26T15:00:00Z')
const day = (n) => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
const ago = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString()
const value = (over = {}) => ({ low: 280000, high: 310000, best: 295000, sources: 2, check: false, reason: '2 county figures within 10%', ...over })
const detail = (over = {}) => ({ rejected: false, hold: null, research: false, elapsed: false, owner: 'county', addressConfirmed: true, saleDoubt: null,
  value: value(), loanOnFile: true, hasPhone: true, routed: null, ...over })
let n = 0
const row = (over = {}) => { n++; return { id: 'lead-' + String(n).padStart(3, '0'), rank: n, houseKey: n + ' invented way||davidson', fitLabel: 'Foreclosure', distressType: 'PRE_FORECLOSURE',
  saleDate: day(34), status: null, lastWorkedAt: null, followUpAt: null, ...over } }
const cand = (over = {}, d = {}) => ({ ...row(over), detail: d === null ? null : detail(d) })
const rank = (pool) => plain(A.rankPool(pool, TODAY, NOW))
const allow = async () => ({ ok: true, canCall: true })

test('the thresholds are the ones the page states', () => {
  same([A.MAX_PICKS, A.POOL_SIZE, A.ACT_MIN_DAYS, A.ACT_MAX_DAYS, A.WORKED_DAYS, A.NOTICE_SEEN_DAYS, A.OPT_OUT_BATCH], [5, 40, 10, 60, 7, 14, 10])
  same([9, 10, 60, 61, null, 0].map(A.saleTier), [3, 0, 0, 1, 2, 3])
})

test('the list row rules a lead out: bankruptcy, a passed sale, a closed lead', () => {
  const why = (over) => A.rowExclusion(row(over), TODAY, NOW)
  assert.equal(why({}), null)
  assert.equal(why({ fitLabel: 'Bankruptcy dismissed' }), 'bankruptcy')
  assert.equal(why({ distressType: 'BK_DISMISSED' }), 'bankruptcy')
  assert.equal(why({ saleDate: day(-1) }), 'sale_passed')
  assert.equal(why({ saleDate: day(0) }), null, 'a sale today has not passed')
  assert.equal(why({ saleDate: null }), null, 'no sale date is not a passed sale')
  assert.equal(why({ status: 'closed_lost' }), 'closed')
  assert.equal(why({ status: 'closed_won' }), 'closed')
  assert.equal(why({ status: 'attempting_contact' }), null)
})

test('a lead worked in the last seven days drops out until its follow-up date', () => {
  const why = (over) => A.rowExclusion(row(over), TODAY, NOW)
  assert.equal(why({ lastWorkedAt: ago(3) }), 'worked')
  assert.equal(why({ lastWorkedAt: ago(6.9) }), 'worked')
  assert.equal(why({ lastWorkedAt: ago(8) }), null)
  assert.equal(why({ lastWorkedAt: ago(1), followUpAt: TODAY + 'T15:00:00Z' }), null, 'follow-up due today brings it back')
  assert.equal(why({ lastWorkedAt: ago(1), followUpAt: day(-2) + 'T15:00:00Z' }), null, 'an overdue follow-up brings it back')
  assert.equal(why({ lastWorkedAt: ago(30), followUpAt: day(3) + 'T15:00:00Z' }), 'worked', 'a follow-up date still ahead keeps it out')
  // 03:00Z on the 27th is 9 PM Central on the 26th: due today.
  assert.equal(why({ lastWorkedAt: ago(1), followUpAt: '2026-12-27T03:00:00Z' }), null)
  assert.equal(why({ lastWorkedAt: ago(1), followUpAt: '2026-12-27T07:00:00Z' }), 'worked')
  assert.equal(A.followUpDue({ followUpAt: null }, TODAY), false)
})

test('the closer look rules a lead out: rejected, elapsed, research only, held', () => {
  const why = (over) => A.detailExclusion(detail(over))
  assert.equal(why({}), null)
  assert.equal(why({ rejected: true }), 'rejected')
  assert.equal(why({ hold: 'Herald advertised sale date elapsed.', elapsed: true }), 'elapsed')
  assert.equal(why({ hold: 'research-only record.', research: true }), 'research')
  assert.equal(why({ research: true }), 'research', 'a reviewed card on research hold')
  assert.equal(why({ hold: 'see All details on the lead.' }), 'hold')
  assert.equal(why({ rejected: true, hold: 'y' }), 'rejected')
})

test('the shortlist takes the sale window first, then rank, and says who it did not reach', () => {
  const rows = [row({ id: 'far', rank: 1, saleDate: day(90) }), row({ id: 'none', rank: 2, saleDate: null }), row({ id: 'close', rank: 3, saleDate: day(4) }),
    row({ id: 'window-b', rank: 9, saleDate: day(60) }), row({ id: 'window-a', rank: 5, saleDate: day(10) }), row({ id: 'gone', rank: 4, saleDate: day(-3) })]
  const all = A.shortlist(rows, TODAY, NOW)
  same(all.pool.map((r) => r.id), ['window-a', 'window-b', 'far', 'none', 'close'])
  same(plain(all.passed), [{ id: 'gone', reason: 'sale_passed' }])
  const cut = A.shortlist(rows, TODAY, NOW, 2)
  same(cut.pool.map((r) => r.id), ['window-a', 'window-b'])
  same(cut.passed.filter((p) => p.reason === 'not_reached').map((p) => p.id), ['far', 'none', 'close'])
})

test('the order is sale window, then proof, then a sound value, then rank', () => {
  const pool = [
    cand({ id: 'rank-only', rank: 1, saleDate: null }),
    cand({ id: 'window-unproven', rank: 2 }, { owner: 'notice' }),
    cand({ id: 'window-flagged', rank: 3 }, { value: value({ check: true }) }),
    cand({ id: 'window-no-value', rank: 4 }, { value: value({ sources: 0, best: null, low: null, high: null }) }),
    cand({ id: 'window-sound-b', rank: 8 }),
    cand({ id: 'window-sound-a', rank: 6 }),
    cand({ id: 'window-no-address', rank: 5 }, { addressConfirmed: false }),
    cand({ id: 'too-close', rank: 0, saleDate: day(2) }),
    cand({ id: 'far', rank: 7, saleDate: day(120) }),
  ]
  same(rank(pool).qualified.map((q) => q.id),
    ['window-sound-a', 'window-sound-b', 'window-flagged', 'window-no-value', 'window-unproven', 'window-no-address', 'far', 'rank-only', 'too-close'])
})

test('every exclusion is counted under its own reason and never picked', () => {
  const pool = [
    cand({ id: 'ok' }),
    cand({ id: 'rejected' }, { rejected: true }), cand({ id: 'held' }, { hold: 'x' }),
    cand({ id: 'research' }, { research: true }), cand({ id: 'elapsed' }, { hold: 'x', elapsed: true }),
    cand({ id: 'bankrupt', fitLabel: 'Bankruptcy' }), cand({ id: 'passed', saleDate: day(-1) }), cand({ id: 'closed', status: 'closed_lost' }),
    cand({ id: 'worked', lastWorkedAt: ago(2) }), cand({ id: 'unread' }, null),
  ]
  const r = rank(pool)
  same(r.qualified.map((q) => q.id), ['ok'])
  same(Object.fromEntries(r.passed.map((p) => [p.id, p.reason])), { rejected: 'rejected', held: 'hold', research: 'research', elapsed: 'elapsed',
    bankrupt: 'bankruptcy', passed: 'sale_passed', closed: 'closed', worked: 'worked', unread: 'unchecked' })
})

test('one entry per house, and a hold on one record holds the whole house', () => {
  const twice = rank([cand({ id: 'second', rank: 9, houseKey: '4 oak st||davidson' }), cand({ id: 'first', rank: 2, houseKey: '4 oak st||davidson' }), cand({ id: 'other', rank: 5 })])
  same(twice.qualified.map((q) => q.id), ['first', 'other'])
  same(twice.passed, [{ id: 'second', reason: 'same_house' }])
  const held = rank([cand({ id: 'clean-record', rank: 1, houseKey: '4 oak st||davidson' }), cand({ id: 'held-record', rank: 2, houseKey: '4 oak st||davidson' }, { hold: 'x' })])
  same(held.qualified, [])
  same(held.passed.map((p) => p.reason), ['hold', 'hold'])
  // An address with no house number has no key: two of them are two houses.
  assert.equal(rank([cand({ houseKey: null }), cand({ houseKey: null })]).qualified.length, 2)
})

test('fewer than five qualify: fewer are shown, never padded, and the rest are counted by reason', async () => {
  const pool = [cand({ id: 'a' }), cand({ id: 'b' }), cand({ id: 'c' }, { hold: 'x' }), cand({ id: 'd', saleDate: day(-5) }), cand({ id: 'e' }), cand({ id: 'f' })]
  const r = A.rankPool(pool, TODAY, NOW), chosen = await A.pickVerified(r.qualified, async (id) => (id === 'e' || id === 'f' ? { ok: false, reason: 'opt_out' } : { ok: true, canCall: true }))
  same(chosen.picks.map((p) => p.id), ['a', 'b'])
  same(plain(A.tally([...r.passed, ...chosen.passed])), [
    { reason: 'opt_out', label: 'Opted out or do not contact', count: 2 }, { reason: 'hold', label: 'On hold', count: 1 }, { reason: 'sale_passed', label: 'Sale date has passed', count: 1 }])
  same(plain(A.tally([])), [])
})

test('five at most, and the opt-out records and the call gate have the last word on each', async () => {
  const pool = Array.from({ length: 8 }, (_, i) => cand({ id: 'q' + i, rank: i + 1 }))
  const q = A.rankPool(pool, TODAY, NOW).qualified
  const full = await A.pickVerified(q, allow)
  same(full.picks.map((p) => p.id), ['q0', 'q1', 'q2', 'q3', 'q4'])
  same(plain(full.passed), ['q5', 'q6', 'q7'].map((id) => ({ id, reason: 'lower' })))
  const asked = []
  const gate = async (id) => { asked.push(id); if (id === 'q1') return { ok: false, reason: 'hold' }; if (id === 'q2') return { ok: false, reason: 'opt_out' }; if (id === 'q3') return { ok: false, reason: 'unchecked' }; return { ok: true, canCall: id !== 'q4' } }
  const gated = await A.pickVerified(q, gate)
  same(gated.picks.map((p) => p.id), ['q0', 'q4', 'q5', 'q6', 'q7'], 'the next lead takes a held one\'s place')
  same(plain(gated.passed), [{ id: 'q1', reason: 'hold' }, { id: 'q2', reason: 'opt_out' }, { id: 'q3', reason: 'unchecked' }])
  assert.equal(gated.picks[0].action, 'call_owner')
  assert.equal(gated.picks[1].action, 'route_firm', 'no call where the gate does not allow one')
  same((await A.pickVerified(q, allow, 2)).picks.map((p) => p.id), ['q0', 'q1'])
  same(asked.length, 8)
  same((await A.pickVerified([], allow)).picks, [])
  // A check that cannot be read stops the walk: no shorter list comes back.
  await assert.rejects(A.pickVerified(q, async (id) => { if (id === 'q2') throw new Error('read failed'); return { ok: true, canCall: true } }), /read failed/)
})

test('a lead marked a wrong pick today is set aside after the same checks, and the next lead takes its place', async () => {
  const pool = Array.from({ length: 8 }, (_, i) => cand({ id: 'q' + i, rank: i + 1 }))
  const q = A.rankPool(pool, TODAY, NOW).qualified
  const asked = []
  const gate = async (id) => { asked.push(id); return id === 'q3' ? { ok: false, reason: 'hold' } : { ok: true, canCall: true } }
  // q1 and q7 are marked and clear; q3 is marked and held; q9 is not on the list at all.
  const r = await A.pickVerified(q, gate, 5, new Set(['q1', 'q3', 'q7', 'q9']))
  same(r.picks.map((p) => p.id), ['q0', 'q2', 'q4', 'q5', 'q6'], 'five still, by the same order, never padded')
  same(r.aside.map((p) => p.id), ['q1', 'q7'])
  same(plain(r.passed), [{ id: 'q1', reason: 'wrong_pick' }, { id: 'q3', reason: 'hold' }, { id: 'q7', reason: 'wrong_pick' }], 'a held lead is held, marked or not')
  same(asked, ['q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'], 'every lead shown, picked or set aside, was asked about')
  same(plain(A.tally(r.passed)), [{ reason: 'hold', label: 'On hold', count: 1 }, { reason: 'wrong_pick', label: 'Marked a wrong pick today', count: 2 }])
  // With nobody left to take the place, the list is shorter.
  const short = await A.pickVerified(q.slice(0, 3), allow, 5, new Set(['q0']))
  same([short.picks.map((p) => p.id), short.aside.map((p) => p.id)], [['q1', 'q2'], ['q0']])
  // Nothing marked: exactly as before.
  const plainRun = await A.pickVerified(q, allow)
  same([plainRun.picks.map((p) => p.id), plainRun.aside], [['q0', 'q1', 'q2', 'q3', 'q4'], []])
  await assert.rejects(A.pickVerified(q, async () => { throw new Error('read failed') }, 5, new Set(['q0'])), /read failed/)
})

test('the facts that decided a card, in buckets', () => {
  same(A.cardFacts(detail(), 34), { saleWindow: 'in_window', proof: 'owner_and_address', value: 'sound' })
  same([61, null, 9, 10, 60].map((d) => A.cardFacts(detail(), d).saleWindow), ['later', 'none', 'too_close', 'in_window', 'in_window'])
  same([['county', false], ['notice', true], ['missing', false], ['unconfirmed', true]].map(([owner, addressConfirmed]) => A.cardFacts(detail({ owner, addressConfirmed }), 34).proof),
    ['owner_only', 'address_only', 'neither', 'address_only'])
  same([value({ sources: 0, best: null }), value({ check: true }), value()].map((v) => A.cardFacts(detail({ value: v }), 34).value), ['none', 'flagged', 'sound'])
  same([[...A.SALE_WINDOWS], [...A.PROOF_LEVELS], [...A.VALUE_FLAGS]], [['in_window', 'later', 'none', 'too_close'], ['owner_and_address', 'owner_only', 'address_only', 'neither'], ['sound', 'flagged', 'none']])
})

test('the reason is one sentence of fixed phrases and real facts', () => {
  const line = (over = {}, d = {}) => A.reasonLine(A.rankPool([cand(over, d)], TODAY, NOW).qualified[0])
  assert.equal(line(), 'Sale in 34 days, owner confirmed by county record, value $280,000 to $310,000 from 2 sources.')
  assert.equal(line({ saleDate: day(1) }, { owner: 'notice', value: value({ low: 300000, high: 300000, best: 300000, sources: 1 }) }), 'Sale tomorrow, owner named in the notice only, value $300,000 from 1 source.')
  assert.equal(line({ saleDate: day(0) }, { owner: 'unconfirmed', value: value({ check: true, low: 200000, high: 400000 }) }), 'Sale today, owner not confirmed, value $200,000 to $400,000 from 2 sources that disagree.')
  assert.equal(line({ saleDate: null }, { owner: 'missing', value: value({ sources: 0, best: null, low: null, high: null }) }), 'No sale date on file, no owner on file, no value on file.')
  assert.equal(line({ lastWorkedAt: ago(2), followUpAt: TODAY + 'T15:00:00Z' }), 'Follow-up due, sale in 34 days, owner confirmed by county record, value $280,000 to $310,000 from 2 sources.')
})

test('exactly one next action, chosen by what is missing', () => {
  const step = (d, canCall = true) => plain(A.nextStep(detail(d), canCall))
  same(step({ owner: 'missing', addressConfirmed: false }), { weakest: 'No owner is on file.', action: 'confirm_owner' })
  same(step({ owner: 'notice' }), { weakest: "The owner's name comes from the notice only. No county record confirms it.", action: 'confirm_owner' })
  same(step({ owner: 'unconfirmed' }), { weakest: 'No county record confirms the owner.', action: 'confirm_owner' })
  same(step({ addressConfirmed: false, saleDoubt: 'x' }), { weakest: 'The address is not backed by the notice text or a county record.', action: 'confirm_address' })
  same(step({ saleDoubt: 'The records on file give different sale dates.', value: value({ check: true }) }), { weakest: 'The records on file give different sale dates.', action: 'pull_notice' })
  same(step({ value: value({ sources: 0, best: null }) }), { weakest: 'No value is on file.', action: 'check_value' })
  same(step({ value: value({ check: true, reason: 'Sources disagree by 42%: check before quoting' }) }), { weakest: 'The value figures disagree. Sources disagree by 42%: check before quoting.', action: 'check_value' })
  same(step({}), { weakest: 'The loan balance is an estimate, not a payoff.', action: 'call_owner' })
  same(step({}, false), { weakest: 'The loan balance is an estimate, not a payoff.', action: 'route_firm' })
  same(step({ value: value({ sources: 1 }) }), { weakest: 'The value rests on one source.', action: 'call_owner' })
  same(step({ loanOnFile: false }), { weakest: 'No loan balance is on file, so equity is unknown.', action: 'call_owner' })
  same(step({ hasPhone: false }, false), { weakest: 'No phone is on file.', action: 'route_firm' })
  assert.equal(step({ routed: { firmName: 'Invented Auction Co', outcome: null } }).action, 'follow_firm')
  assert.equal(step({ routed: { firmName: 'Invented Auction Co', outcome: 'accepted' } }).action, 'follow_firm')
  assert.equal(step({ routed: { firmName: 'Invented Auction Co', outcome: 'declined' } }).action, 'call_owner')
  assert.equal(step({ routed: { firmName: 'Invented Auction Co', outcome: 'no_response' } }, false).action, 'route_firm')
  // "Call the owner" never appears without the call gate's yes, whatever else is true.
  for (const d of [{}, { owner: 'notice' }, { hasPhone: false }, { value: value({ check: true }) }, { routed: { firmName: 'x', outcome: null } }]) assert.notEqual(step(d, false).action, 'call_owner')
  same(Object.values(plain(A.ACTION_LABEL)), ['Confirm the owner', 'Confirm the address', 'Pull the notice', 'Check the value', 'Follow up with the firm', 'Call the owner', 'Route to a firm'])
})

test('the notice is pulled again when the sale date is in doubt', () => {
  const doubt = (over) => A.saleDoubt({ hasSale: true, conflict: false, sourced: true, change: null, seenDaysAgo: 3, ...over })
  assert.equal(doubt({}), null)
  assert.equal(doubt({ hasSale: false, conflict: true, sourced: false }), null, 'no sale date, nothing to pull')
  assert.equal(doubt({ change: 'A notice says the Jan 5, 2027 sale is cancelled' }), 'A notice says the Jan 5, 2027 sale is cancelled.')
  assert.equal(doubt({ conflict: true }), 'The records on file give different sale dates.')
  assert.equal(doubt({ sourced: false }), 'Nothing on file says where the sale date came from.')
  assert.equal(doubt({ seenDaysAgo: 14 }), null)
  assert.equal(doubt({ seenDaysAgo: 15 }), 'The notice was last seen on its source 15 days ago.')
  assert.equal(doubt({ seenDaysAgo: null }), null, 'an unknown age is never read as stale')
})

test('the proof card decides whether the owner and the address are confirmed', () => {
  const lead = (over = {}) => ({ id: '00000000-0000-4000-8000-000000000001', bot_source: 'nashville_ledger', staged_at: '2026-12-02T04:00:00Z', property_address: '12 Invented Way, Nashville, TN 37000', county: 'Davidson',
    property_value: null, property_value_source: null, mortgage_balance: null, distress_type: 'TRUSTEE_NOTICE', year_built: null, full_name: null, owner_name_records: null, phone: null,
    trustee_sale_date: '2027-01-29', source_url: null, raw_payload: {}, ...over })
  const read = (l, over = {}) => plain(A.proofSummary(proof.leadProof({ lead: l, saleShown: l.trustee_sale_date, contactHeld: false, meta: {}, valueAsOf: null, provenance: [], others: [], today: TODAY, ...over })))
  const notice = { body: 'Default by Pat Sample on the deed of trust. The property at 12 Invented Way will be sold at public auction on January 29, 2027.', structured: { borrower: 'Pat Sample' } }
  same(read(lead({ raw_payload: notice })), { owner: 'notice', addressConfirmed: true, saleConflict: false, saleSourced: true, loanOnFile: false })
  const county = read(lead({ owner_name_records: 'SAMPLE PAT', mortgage_balance: 120000, raw_payload: { ...notice, metro_parcel: { owner: 'SAMPLE PAT', checked_on: '2026-12-20' } } }))
  assert.equal(county.owner, 'county'); assert.equal(county.loanOnFile, true)
  assert.equal(read(lead({ owner_name_records: 'SAMPLE PAT' }), { provenance: [{ field_name: 'owner_name_records', value: 'SAMPLE PAT', source: 'padctn', fetched_at: '2026-12-20T10:00:00Z' }] }).owner, 'county')
  // A parcel found by searching the name may be another person: not a confirmation.
  const byName = read(lead({ owner_name_records: 'SAMPLE PAT', property_address: '99 Guess Road, Nashville, TN 37000', bot_source: 'unlisted_reader', raw_payload: { comptroller_parcel: { owner: 'SAMPLE PAT', method: 'owner_name', address: '99 Guess Road' } } }))
  assert.equal(byName.owner, 'unconfirmed'); assert.equal(byName.addressConfirmed, false)
  assert.equal(read(lead({ bot_source: 'unlisted_reader' })).owner, 'missing')
  assert.equal(read(lead({ bot_source: 'unlisted_reader', full_name: 'Pat Sample' })).owner, 'unconfirmed')
  const two = read(lead({ raw_payload: notice }), { others: [{ id: '00000000-0000-4000-8000-000000000002', bot_source: 'tn_public_notice', property_address: '12 Invented Way', owner_name_records: null, property_value: null, property_value_source: null, trustee_sale_date: '2027-02-12' }] })
  assert.equal(two.saleConflict, true)
  assert.equal(read(lead({ bot_source: 'unlisted_reader' })).saleSourced, false)
})

test('the money line: the value range and the net-to-seller verdict with its weakest input', () => {
  const range = { low: 280000, high: 310000, best: 295000, bestIsEstimate: false, sources: 2, confidence: 'medium', spreadPct: 0.1, reason: '2 county figures within 10%', check: false, figures: [] }
  const input = { range, lead: {}, meta: {}, saleDate: day(34), today: TODAY, county: 'davidson', firms: [] }
  const money = plain(A.moneyLine(input))
  same(money, { value: 'Value $280,000 to $310,000 from 2 sources, medium confidence', equity: 'Cannot tell: the figures on file do not settle whether there is equity. Weakest input: What is owed: no loan balance is on file' })
  assert.equal(A.EQUITY_PENDING, 'Equity not estimated yet')
  // No balance on file, but the notice gives the original loan and its date: the verdict is worked out and says it rests on an estimate.
  const notice = { extracted: { original_principal: 120000 }, structured: { trust_date: '12/26/2016' } }
  same(A.moneyLine({ ...input, lead: { raw_payload: notice } }).equity, 'Clear equity: the figures on file put the value well above what is owed. The loan balance here is an estimate worked out from the original loan, not a balance on file. '
    + 'Weakest input: What is owed: the loan balance is an estimate worked out from the original loan, with an assumed rate and assumed missed payments')
  // A balance on file wins: the original loan is not used and the wording is the old one.
  const stored = A.moneyLine({ ...input, lead: { raw_payload: notice, mortgage_balance: 150000 } }).equity
  assert.doesNotMatch(stored, /worked out from the original loan/)
  assert.match(stored, /Weakest input: The auction price: there are too few firm house sales to give a range$/)
  // A loan that cannot be worked out safely stays "cannot tell".
  assert.match(A.moneyLine({ ...input, lead: { raw_payload: { extracted: { original_principal: 120000 } } } }).equity, /^Cannot tell: .* Weakest input: What is owed: no loan balance is on file$/)
  assert.equal(A.valueLine({ ...range, low: 300000, high: 300000, best: 300000, sources: 1, bestIsEstimate: true, confidence: 'low' }), 'Estimated value $300,000 from 1 source, low confidence')
  assert.equal(A.valueLine({ ...range, check: true, confidence: 'low' }), 'Value $280,000 to $310,000 from 2 sources, low confidence. Check value: the figures disagree')
  assert.equal(A.valueLine({ ...range, sources: 0, best: null, low: null, high: null, confidence: 'none' }), 'No value on file')
  // The hand-off to the net simulator is marked in one place.
  const src = fs.readFileSync('src/lib/autopilot.ts', 'utf8')
  assert.match(src.replace(/\/\*\*[^]*?\*\//g, ''), /from "@\/lib\/net-to-seller"/, 'the simulator is wired in')
})

test('the firm line shows the county note and the standing line, or the firm already routed to', () => {
  const sale = (ratio, county = 'Davidson') => ({ auction_date: '2026-06-01', county, type: 'residential', deed_price: 100000 * ratio, appraised_value: 100000, days: 30 })
  const firms = [{ slug: 'invented-a', name: 'Invented Auction Co', trackRecord: { sales: Array.from({ length: 16 }, () => sale(0.95)) } },
    { slug: 'invented-b', name: 'Sample Realty Auctions', trackRecord: { sales: Array.from({ length: 6 }, () => sale(0.9)) } }, { slug: 'invented-c', name: 'No Sales Yet LLC' }]
  const open = A.firmLine(firms, 'davidson', null)
  assert.match(open, /^2 firms have 5 or more comparable sales in davidson County; 1 of those samples is thin \(under 15 sales\)\. Top of the houses board: Invented Auction Co\. 1st of 2 ranked firms: houses sold for a median 95% of the county's appraisal over 16 house sales \(solid sample\)\.$/)
  assert.match(A.firmLine(firms, 'knox', null), /^No firm has a deed-checked sale in knox County in this data\. Top of the houses board: Invented Auction Co\./)
  assert.match(A.firmLine(firms, null, null), /^No county is on file for this lead\./)
  assert.match(A.firmLine([], 'davidson', null), /No firm has enough deed-checked house sales to rank yet\.$/)
  assert.equal(A.firmLine(firms, 'davidson', { firmName: 'Sample Realty Auctions', outcome: null }), "Routed to Sample Realty Auctions. 2nd of 2 ranked firms: houses sold for a median 90% of the county's appraisal over 6 house sales (thin sample).")
  assert.match(A.firmLine(firms, 'davidson', { firmName: 'No Sales Yet LLC', outcome: 'no_response' }), /^Routed to No Sales Yet LLC \(no response\)\. Not ranked: no deed-checked sales yet\.$/)
  assert.match(A.firmLine(firms, 'davidson', { firmName: 'Someone Else', outcome: null }), /This firm is not on the firm board\.$/)
})

test('central days and day counts', () => {
  assert.equal(A.centralDay(new Date('2026-12-27T03:00:00Z')), '2026-12-26')
  assert.equal(A.centralDay('2026-12-27T07:00:00Z'), '2026-12-27')
  assert.equal(A.centralDay('2027-01-05'), '2027-01-05')
  assert.equal(A.centralDay('not a date'), '')
  assert.equal(A.daysBetween('2026-12-26', '2027-01-29'), 34)
  assert.equal(A.daysBetween('2026-12-26', null), null)
})

test('nothing in the feature sends, writes, or states a fee, and the copy has no em dashes', () => {
  for (const file of ['src/lib/autopilot.ts', 'src/lib/autopilot-server.ts', 'src/app/crm/(app)/today/page.tsx']) {
    const src = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(src, /\u2014|\u2013/, file + ': dash')
    assert.doesNotMatch(src, /\.(insert|update|upsert|delete|rpc)\(/, file + ': a write')
    assert.doesNotMatch(src, /resend|twilio|fetch\(|sendSms|href=\{?[`"'](tel|sms|mailto):/i, file + ': a send')
    assert.doesNotMatch(src, /expected_fee|commission|buyer's premium|\bfee\b|\bsplit\b/i, file + ': a fee figure')
  }
})

// ---- The reads, run against the safety check's in-memory database ------------

const compiled = new Map()
/** A fresh copy of the site's own modules over a stand-in database. */
function site() {
  const modules = new Map()
  const real = { rpc: () => { throw Error('real database call') }, from: () => { throw Error('real database read') } }
  const outside = { 'server-only': {}, react: { cache: (f) => f }, '@supabase/supabase-js': { createClient: () => real }, '@/lib/auction-firms': { AUCTION_FIRMS: [] } }
  const get = (id) => {
    if (id in outside) return outside[id]
    if (!id.startsWith('@/')) return require(id)
    if (modules.has(id)) return modules.get(id).exports
    const base = `src/${id.slice(2)}`, file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => fs.existsSync(f))
    if (!file) throw Error(`cannot load ${id}`)
    if (!compiled.has(file)) compiled.set(file, new vm.Script(`(function (module, exports, require, process, console, fetch) {${ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText}\n})`, { filename: file }))
    const m = { exports: {} }
    modules.set(id, m)
    compiled.get(file).runInThisContext()(m, m.exports, get, { cwd: () => process.cwd(), env: { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' } }, { error() {}, warn() {}, log() {}, info() {} }, () => { throw Error('network') })
    return m.exports
  }
  return get
}

const SALE = day(20), PRINTED = new Date(SALE + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const LEADS = {
  ready: {},
  worked: { logged: ago(2) },
  followUp: { logged: ago(2), flow: { status: 'attempting_contact', next_action_at: TODAY + 'T16:00:00Z', last_contact_at: ago(2) } },
  later: { flow: { status: 'attempting_contact', next_action_at: day(5) + 'T16:00:00Z', last_contact_at: ago(20) } },
  noPhone: { staged: { phone: null } },
  unseen: { live: { sale_date_last_seen_at: ago(20) } },
  noticeOnly: { staged: { owner_name_records: null, raw_payload: (r) => ({ ...r, metro_parcel: undefined }) } },
  rejected: { staged: { staging_status: 'rejected' } },
  researchHold: { staged: { raw_payload: (r) => ({ ...r, pilot_review: { version: 'pilot-review-1', lane: 'pre_foreclosure', route: 'research_hold' } }) } },
  noKey: { staged: { pipeline_lead_key: null } },
  optedOut: { live: { phone_metadata: { dnc: true } } },
}
const NAMES = Object.keys(LEADS)
const idOf = (name) => `00000000-0000-4000-8000-${String(NAMES.indexOf(name) + 1).padStart(12, '0')}`
function tables() {
  const base = (name) => {
    const i = NAMES.indexOf(name), street = `${200 + i} Invented Way`
    const raw = { body: `Default by Pat Sample under the deed of trust. The property known as ${street} will be sold at public auction on ${PRINTED} at the courthouse door.`,
      structured: { borrower: 'Pat Sample' }, metro_parcel: { owner: 'SAMPLE PAT', total_appraisal: 300000, checked_on: day(-5) } }
    const row = { pipeline_lead_key: `autopilot-${name}`, bot_source: 'nashville_ledger', distress_type: 'PRE_FORECLOSURE', county: 'davidson', property_address: `${street}, Testville, TN 37000`,
      full_name: 'Pat Sample', owner_name_records: 'SAMPLE PAT', phone: `61555501${String(i + 40)}`, alternate_phones: [], email: null, property_value: 300000, property_value_source: 'metro_parcel',
      mortgage_balance: 120000, trustee_sale_date: SALE, phone_metadata: {}, raw_payload: raw, staged_at: ago(9), ...(LEADS[name].staged ?? {}) }
    if (typeof row.raw_payload === 'function') row.raw_payload = plain(row.raw_payload(raw))
    return row
  }
  const each = (pick) => NAMES.flatMap((name) => { const r = pick(LEADS[name], name); return r ? [r] : [] })
  return {
    homeowner_requests_staging: each((c, name) => ({ mackie_notice_hold: null, herald_elapsed_sale_date: null, staging_status: 'pending', parcel_key: null, ...base(name), id: idOf(name) })),
    homeowner_requests: each((c, name) => ({ ...base(name), pipeline_lead_key: `autopilot-${name}`, id: `live-${name}`, source: 'bot', sale_date_last_seen_at: ago(1), ...(c.live ?? {}) })),
    lead_opportunities: [{ captured_on: TODAY }],
    crm_visible_opportunities: each((c, name) => { const b = base(name); return { captured_on: TODAY, rank: NAMES.indexOf(name) + 1, staging_id: idOf(name), bot_source: b.bot_source, distress_type: b.distress_type,
      county: b.county, property_address: b.property_address, owner_name: b.full_name, property_value: 300000, expected_fee: 0, fit_label: 'Foreclosure', score: 1, sale_date: SALE, contact: null } }),
    dialer_lead_workflow: each((c, name) => ({ listing_slug: `autopilot-${name}`, status: 'new', next_action_at: null, last_contact_at: null, ...(c.flow ?? {}) })),
    dialer_activities: each((c, name) => c.logged ? { id: name, listing_slug: `autopilot-${name}`, outcome: 'no_answer', channel: 'call', notes: '', occurred_at: c.logged } : null),
    sms_messages: [], sms_outreach_state: [], lead_partner_routings: [], lead_field_provenance: [], sale_date_events: [],
  }
}
async function today(failing = null, opts, change = (t) => t) {
  const get = site(), db = get('@/lib/gate-check-db').standInDatabase(change(tables()), failing)
  const result = await get('@/lib/supabase-admin').withStandInDatabase(db.client, () => get('@/lib/autopilot-server').todaysFive(NOW, { store: null, ...opts }))
  return { result: plain(result), faults: db.faults }
}

test('the reads: who is shown, with what reason and next action, and who is passed over', async () => {
  const { result, faults } = await today()
  assert.deepEqual(faults, [])
  assert.equal(result.ok, true)
  const by = Object.fromEntries(result.picks.map((p) => [NAMES.find((name) => idOf(name) === p.id), p]))
  assert.deepEqual(Object.keys(by), ['ready', 'followUp', 'noPhone', 'unseen', 'noticeOnly'], 'proven leads first, then rank; the opted-out house is dropped and the unproven lead takes its place')
  assert.match(by.ready.reason, /^Sale in 20 days, owner confirmed by county record, value \$300,000 from 1 source\.$/)
  assert.equal(by.ready.actionLabel, 'Call the owner'); assert.equal(by.ready.canCall, true)
  assert.match(by.followUp.reason, /^Follow-up due, sale in 20 days/)
  assert.equal(by.noPhone.actionLabel, 'Route to a firm'); assert.equal(by.noPhone.canCall, false)
  assert.equal(by.unseen.actionLabel, 'Pull the notice'); assert.equal(by.unseen.weakest, 'The notice was last seen on its source 20 days ago.')
  assert.equal(by.noticeOnly.actionLabel, 'Confirm the owner'); assert.match(by.noticeOnly.reason, /owner named in the notice only/)
  assert.equal(by.ready.address, '200 Invented Way, Testville, TN 37000'); assert.equal(by.ready.saleDate, SALE); assert.match(by.ready.money.value, /^Value \$300,000 from 1 source/); assert.match(by.ready.money.equity, /Weakest input: /)
  assert.deepEqual(Object.fromEntries(result.passedOver.map((p) => [p.reason, p.count])), { opt_out: 1, research: 1, rejected: 1, worked: 2, unchecked: 1 })
  assert.equal(result.ranked, NAMES.length); assert.equal(result.day, TODAY); assert.deepEqual(result.notes, [])
})

test('the reads: a cap below the number that qualify counts the rest as lower priority', async () => {
  const { result } = await today(null, { max: 2 })
  assert.equal(result.picks.length, 2)
  assert.equal(result.passedOver.find((p) => p.reason === 'lower').count, 4)
  assert.equal(result.passedOver.find((p) => p.reason === 'opt_out'), undefined, 'opt-outs are asked only for the leads next in line')
})

test('the reads: a wrong pick is set aside and the next lead that clears every check takes its place', async () => {
  const names = (list) => list.map((p) => NAMES.find((name) => idOf(name) === p.id))
  const before = (await today(null, { max: 3 })).result
  assert.deepEqual(names(before.picks), ['ready', 'followUp', 'noPhone']); assert.deepEqual(before.aside, [])
  // An opted-out house and a rejected record are marked too: neither is shown anywhere.
  const { result } = await today(null, { max: 3, setAside: new Set([idOf('followUp'), idOf('optedOut'), idOf('rejected')]) })
  assert.deepEqual(names(result.picks), ['ready', 'noPhone', 'unseen'])
  assert.deepEqual(names(result.aside), ['followUp'])
  assert.equal(result.passedOver.find((p) => p.reason === 'wrong_pick').count, 1)
  assert.equal(result.aside[0].leadKey, 'autopilot-followUp'); assert.equal(result.picks[0].leadKey, 'autopilot-ready')
  assert.deepEqual(result.picks[0].facts, { saleWindow: 'in_window', proof: 'owner_and_address', value: 'sound' })
  // Everyone marked: nobody is picked, and only those who clear are listed as set aside.
  const all = (await today(null, { setAside: new Set(NAMES.map(idOf)) })).result
  assert.deepEqual(all.picks, []); assert.deepEqual(names(all.aside), ['ready', 'followUp', 'noPhone', 'unseen', 'noticeOnly'])
})

test('the reads: a failed read is "not available", never a shorter or an empty list', async () => {
  for (const table of ['crm_visible_opportunities', 'homeowner_requests_staging', 'homeowner_requests', 'dialer_lead_workflow', 'dialer_activities', 'sms_messages', 'sms_outreach_state']) {
    const { result } = await today(table)
    assert.equal(result.ok, false, table); assert.ok(result.error, table); assert.equal(result.picks, undefined, table)
  }
  // The two evidence reads do not stop the page: they are said on it.
  const history = await today('lead_field_provenance')
  assert.equal(history.result.ok, true); assert.equal(history.result.picks.length, 5); assert.match(history.result.notes[0], /field history could not be read/)
  const changes = await today('sale_date_events')
  assert.equal(changes.result.ok, true); assert.match(changes.result.notes[0], /Sale date changes could not be read/)
})

test('the reads: a sale the daily check saw cancelled or dropped sends the operator to the notice', async () => {
  const seen = (kind, new_date = null) => (t) => ({ ...t, sale_date_events: [{ staging_id: idOf('ready'), kind, old_date: SALE, new_date, source: 'sale_date_watch', seen_at: ago(1) }] })
  const pick = async (change) => (await today(null, undefined, change)).result.picks.find((p) => p.id === idOf('ready'))
  const cancelled = await pick(seen('cancelled'))
  assert.equal(cancelled.actionLabel, 'Pull the notice'); assert.match(cancelled.weakest, /^A notice says the .* sale is cancelled\.$/)
  assert.match((await pick(seen('not_listed'))).weakest, /longer listed, not confirmed\.$/)
  assert.equal((await pick(seen('moved', day(40)))).actionLabel, 'Call the owner', 'a moved date is already the date on file')
})
