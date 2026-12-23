// Proof behind each fact, the estate checklist, obituary reading and saving.
// Every person and address here is invented.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(path, imports = {}) {
  const exports = {}
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
  vm.runInNewContext(output, { exports, require: (k) => imports[k] ?? require(k), URL, console: { ...console, error() {} } })
  return exports
}
const plain = (v) => JSON.parse(JSON.stringify(v))
const pilot = load('src/lib/pilot-review.ts')
const lib = { '@/lib/pilot-review': pilot }
lib['@/lib/partner-brief'] = load('src/lib/partner-brief.ts', lib)
const proof = lib['@/lib/lead-proof'] = load('src/lib/lead-proof.ts', lib)
lib['@/lib/estate-trustee-notices'] = load('src/lib/estate-trustee-notices.ts', lib)
const estate = lib['@/lib/estate-signers'] = load('src/lib/estate-signers.ts', lib)
const obit = lib['@/lib/obituary-parse'] = load('src/lib/obituary-parse.ts', lib)
lib['@/lib/property-value-consensus'] = load('src/lib/property-value-consensus.ts')

const ID = '00000000-0000-4000-8000-000000000001', TODAY = '2026-12-23'
const lead = (over = {}) => ({ id: ID, bot_source: 'memphis_daily_news', staged_at: '2026-12-02T04:00:00Z', property_address: '12 Invented Way, Memphis, TN 38100', county: 'Shelby',
  property_value: null, property_value_source: null, mortgage_balance: null, distress_type: 'TRUSTEE_NOTICE', year_built: null, full_name: null, owner_name_records: null, phone: null,
  trustee_sale_date: '2027-01-05', source_url: 'https://example.invalid/notice/1', raw_payload: {}, ...over })
const run = (l, over = {}) => Object.fromEntries(proof.leadProof({ lead: l, saleShown: l.trustee_sale_date, contactHeld: false, meta: {}, valueAsOf: null, provenance: [], others: [], today: TODAY, ...over }).map((f) => [f.key, plain(f)]))

test('dates are read strictly', () => {
  for (const [v, want] of [['1/5/2027', '2027-01-05'], ['January 5, 2027', '2027-01-05'], ['Jan. 5, 2027', '2027-01-05'], ['2027-01-05T00:00:00Z', '2027-01-05'], ['2/30/2027', null], ['Friday', null], [null, null]]) assert.equal(proof.isoDate(v), want, String(v))
})
test('a sale date shows the printed words, the read day in Central, and the link', () => {
  const body = 'Filler words here. '.repeat(40) + 'Dated January 5, 2027 draft. ' + 'More filler. '.repeat(40) + 'The sale at public auction will be on January 5, 2027 at noon. ' + 'Closing. '.repeat(60)
  const f = run(lead({ bot_source: 'nashville_ledger', raw_payload: { body, publication_date: '2026-12-01', structured: { advertised_auction_date: '01/05/2027' } } })).sale_date
  assert.equal(f.basis, 'notice'); assert.equal(f.value, 'Jan 5, 2027'); assert.equal(f.readOn, '2026-12-01'); assert.equal(f.url, 'https://example.invalid/notice/1')
  assert.match(f.excerpt, /public auction will be on January 5, 2027/); assert.ok(f.excerpt.length <= 308)
})
test('a line kept from before a postponement never backs the new date', () => {
  const raw = { source_lines: { listing: { excerpt: '1/5/2027 26-1 12 Invented Way Shelby', read_on: '2026-12-01' } } }
  const moved = run(lead({ bot_source: 'mackie_wolf_trustee', trustee_sale_date: '2027-02-02', raw_payload: raw }), { meta: { notice_tracking: { published_sale_date: '2027-02-02', last_seen_at: '2026-12-20T12:00:00Z', last_seen_by: 'x', report_url: 'https://example.invalid/r.pdf' } } }).sale_date
  assert.equal(moved.excerpt, null); assert.equal(moved.url, 'https://example.invalid/r.pdf'); assert.equal(moved.readOn, '2026-12-20')
  assert.equal(moved.competing[0].value, 'Jan 5, 2027'); assert.match(moved.competing[0].excerpt, /26-1/)
  const same = run(lead({ bot_source: 'mackie_wolf_trustee', raw_payload: raw })).sale_date
  assert.match(same.excerpt, /^1\/5\/2027/); assert.equal(same.competing.length, 0)
})
test('no source is made up, and another list never borrows the notice text', () => {
  const none = run(lead({ bot_source: 'mystery_feed' }))
  assert.equal(none.sale_date.source, 'Source not recorded'); assert.equal(none.sale_date.basis, 'not_recorded'); assert.equal(none.address.source, 'Source not recorded')
  const f = run(lead({ raw_payload: { body: 'Sale on January 5, 2027.', trustee_list_check: { status: 'postponed', firm: 'Invented Firm', date: '2027-02-09', prior_date: '2027-01-05', checked_on: '2026-12-20', list_url: 'javascript:alert(1)' } } })).sale_date
  const other = f.competing.find((e) => /Invented Firm/.test(e.source))
  assert.equal(other.excerpt, null); assert.equal(other.url, null); assert.match(other.note, /Moved from Jan 5, 2027/)
})
test('a held date is not shown, and a passed date says nothing about the result', () => {
  const held = run(lead({ raw_payload: { body: 'Sale on January 5, 2027.' } }), { saleShown: null }).sale_date
  assert.equal(held.value, 'None shown'); assert.doesNotMatch(JSON.stringify(held), /2027/)
  assert.match(run(lead({ trustee_sale_date: '2026-12-01' })).sale_date.note, /passed. What happened is not recorded/)
})
test('a borrower is never called the owner; the county roll wins; a different roll name is flagged', () => {
  const b = run(lead({ raw_payload: { structured: { borrower: 'Pat Q. Sample' } } })).owner
  assert.equal(b.label, 'Name in the notice'); assert.match(b.note, /Not a check of who owns it today/)
  const o = run(lead({ owner_name_records: 'SAMPLE PAT Q', raw_payload: { structured: { borrower: 'Pat Sample' }, metro_parcel: { owner: 'SAMPLE PAT Q & LEE' }, comptroller_parcel: { owner: 'OTHER HOLDINGS LLC', method: 'owner_name' } } })).owner
  assert.equal(o.basis, 'county'); assert.equal(o.readOn, null); assert.equal(o.agreeing.length, 1)
  assert.equal(o.competing[0].value, 'OTHER HOLDINGS LLC'); assert.match(o.competing[0].note, /same name/)
})
test('values and loans: estimates read as estimates, the original loan is not the balance, repeats collapse', () => {
  const rows = Array.from({ length: 40 }, () => ({ field_name: 'property_value', value: '300000', source: 'shelby_assessor', fetched_at: '2026-11-01T00:00:00Z' }))
  const f = run(lead({ property_value: 250000, property_value_source: 'shelby_trustee_assessment_estimate', mortgage_balance: 90000 }), { provenance: rows, meta: { mortgage_signal: { source: 'hmda_match', amount: 120000, lender: 'Invented Bank' } } })
  assert.equal(f.value.basis, 'estimate'); assert.match(f.value.note, /^Estimate/); assert.equal(f.value.competing.length, 1); assert.equal(f.value.competing[0].source, 'Shelby County assessor')
  assert.equal(f.loan.basis, 'estimate'); assert.match(f.loan.note, /Not a payoff/); assert.match(f.loan.note, /\$120,000.*not what is owed/); assert.match(f.loan.source, /mortgage disclosure/)
  const noLoan = run(lead(), { meta: { mortgage_signal: { source: 'hmda_match', amount: 120000 } } }).loan
  assert.equal(noLoan.value, 'Not on file'); assert.equal(noLoan.basis, 'not_recorded')
  assert.equal(run(lead({ property_value: 5 })).value.source, 'Source not recorded')
  assert.equal(run(lead({ property_value: 250000, property_value_source: 'padctn' })).value.key, 'value')
})
test('a phone names its people search, and is left out while contact is held', () => {
  const l = lead({ phone: '615-555-0142' }), meta = { batchdata_skip_trace: { primary_phone: '6155550142', resolved_at: '2026-10-01' }, tracerfy_skip_trace: { primary_phone: '6155550199' } }
  const f = run(l, { meta }).phone
  assert.equal(f.basis, 'people_search'); assert.equal(f.value, '(615) 555-0142'); assert.equal(f.competing[0].value, '(615) 555-0199')
  assert.doesNotMatch(JSON.stringify(run(l, { meta, contactHeld: true }).phone), /555/)
})
test('an address found by name search says so, and other records are named when they disagree', () => {
  const f = run(lead({ bot_source: 'court_notices', raw_payload: { comptroller_parcel: { method: 'owner_name', address: '12 INVENTED WY', parcelid: '001 002.00' }, padctn_owner_match: { property_address: '12 Invented Way' } } }),
    { others: [{ id: 'x', bot_source: 'mackie_wolf_trustee', property_address: '12 Invented Way', owner_name_records: null, property_value: null, property_value_source: null, trustee_sale_date: '2027-01-19' }] })
  assert.equal(f.address.basis, 'county'); assert.match(f.address.note, /Confirm it is the same person/)
  assert.equal(f.sale_date.competing[0].url, '/crm/leads/x'); assert.match(f.sale_date.competing[0].source, /Mackie Wolf/)
})
test('a failed read is said out loud', () => {
  assert.equal(proof.unread({ meta: {}, provenance: [], others: [] }).length, 0)
  assert.match(plain(proof.unread({ meta: null, provenance: null, others: null })).join(' '), /could not be read.*could not be read.*could not be checked/)
})

const estateLead = (notice = {}, raw = {}, over = {}) => lead({ bot_source: 'court_notices', distress_type: 'PROBATE', trustee_sale_date: null, full_name: 'Ora Sample', pipeline_lead_key: 'k', ...over,
  raw_payload: { kind: 'probate_notice_to_creditors', publication_date: '2026-11-10', court_notice: { county: 'shelby', docket: 'P1', decedent: 'Ora Sample', date_of_death: 'October 31, 2026', letters_date: 'November 2, 2026', letters_type: 'testamentary',
    representatives: [{ name: 'Lee Sample', role: 'executor' }], attorney: { names: ['Kay Counsel', 'Suite 200'] }, ...notice }, probate_review: { estate_key: 'shelby|P1', contact_hold: true }, ...raw } })
const checks = (f) => Object.fromEntries(plain(f.checklist).map((c) => [c.key, c]))

test('estate card: letters and will confirmed from the notice, everything else open with where to look', () => {
  const f = estate.estateFile(estateLead({}, { metro_parcel: { owner: 'SAMPLE ORA & JOE' } }), TODAY), c = checks(f)
  assert.equal(f.court, 'Shelby County Probate Court Clerk'); assert.deepEqual(plain(f.counsel), ['Kay Counsel']); assert.equal(f.letters.date, '2026-11-02')
  assert.deepEqual(Object.values(c).map((x) => x.status), ['confirmed', 'confirmed', 'open', 'open', 'open', 'open'])
  for (const x of Object.values(c)) { assert.ok(x.where); if (x.status === 'confirmed') assert.ok(x.source) }
  assert.match(c.claims.finding, /Oct 31, 2027/); assert.match(c.claims.finding, /Mar 10, 2027/)
  assert.equal(f.coOwners[0].wording, null); assert.match(c.co_owners.finding, /survivorship cannot be assumed/)
  assert.equal(estate.estateFile(lead(), TODAY), null)
})
test('survivorship is reported only when printed, and control only from a court record with a link', () => {
  assert.equal(estate.estateFile(estateLead({}, { metro_parcel: { owner: 'SAMPLE ORA & JOE JTWROS' } }), TODAY).coOwners[0].wording, 'survivorship')
  const auth = (authority) => checks(estate.estateFile(estateLead({}, { probate_control_evidence: { authority } }), TODAY))
  assert.equal(auth({ kind: 'will_power_of_sale', source: 'https://example.invalid/will' }).control.status, 'confirmed')
  assert.equal(auth({ kind: 'will_power_of_sale' }).control.status, 'open')
  assert.equal(auth({ kind: 'someone_said_so', source: 'https://example.invalid/x' }).control.status, 'open')
  assert.equal(auth({ kind: 'sole_heir_or_devisee', source: 'https://example.invalid/x' }).heirs.status, 'confirmed')
})
test('administration is not proof of no will; a docket mismatch or name conflict confirms nothing', () => {
  const a = checks(estate.estateFile(estateLead({ letters_type: 'administration' }), TODAY))
  assert.equal(a.letters.status, 'confirmed'); assert.equal(a.will.status, 'open')
  assert.equal(checks(estate.estateFile(estateLead({ letters_type: 'administration' }, { text: 'Letters of Administration with Will Annexed' }), TODAY)).will.status, 'confirmed')
  const wrong = estate.estateFile(estateLead({}, { probate_review: { estate_key: 'shelby|P9' } }), TODAY)
  assert.equal(wrong.representatives.length, 0); assert.ok(wrong.identityProblem); assert.ok(wrong.checklist.every((x) => x.status === 'open'))
  const two = estate.estateFile(estateLead({}, { probate_review: { estate_key: 'shelby|P1', decedent_names_printed: ['Ora Sample', 'Ola Sample'] } }), TODAY)
  assert.match(two.identityProblem, /Ora Sample \/ Ola Sample/); assert.ok(two.checklist.every((x) => x.status === 'open'))
})
test('accepted relatives never confirm the heirs; a minor brings up court approval; months end correctly', () => {
  const h = checks(estate.estateFile(estateLead({}, { operator_heirs: { people: [{ name: 'Max Sample', relation: 'son', minor: true }, { name: 'Al Sample', relation: 'brother', deceased: true }] } }), TODAY)).heirs
  assert.equal(h.status, 'open'); assert.match(h.finding, /1 living relative was.*not proof.*court approval/)
  assert.equal(estate.addMonths('2026-10-31', 4), '2027-02-28'); assert.equal(estate.addMonths('2024-02-29', 12), '2025-02-28')
  assert.equal(checks(estate.estateFile(estateLead({ date_of_death: 'October 31, 2025' }), TODAY)).claims.status, 'confirmed')
})

const people = (text) => plain(obit.parseObituary(text)).people
const pick = (text) => people(text).map((p) => [p.name, p.relation, p.deceased])
test('obituary: late, preceded in death, suffixes, titles and places', () => {
  assert.deepEqual(pick('He is survived by his wife of 52 years, Mary A. Reed; sons, (late) John Reed and Bob Reed, Jr. of Dickson, Tennessee; and sister, Rev. Joy Fox. He was preceded in death by his parents, Carl Reed and Ida Reed.'), [
    ['Mary A. Reed', 'wife', false], ['John Reed', 'son', true], ['Bob Reed Jr', 'son', false], ['Joy Fox', 'sister', false], ['Carl Reed', 'parent', true], ['Ida Reed', 'parent', true]])
  assert.deepEqual(pick('She was preceded in death by her husband, Earl Reed, and is survived by her sister, Joy Reed.'), [['Earl Reed', 'husband', true], ['Joy Reed', 'sister', false]])
})
test('obituary: parentheses are offered, not decided', () => {
  const [mary, bob] = people('Survived by her daughter Mary (Bob) Smith.')
  assert.equal(mary.name, 'Mary Smith'); assert.match(mary.checks.join(), /spouse, a nickname or a maiden name/)
  assert.deepEqual([bob.name, bob.relation], ['Bob Smith', 'possible spouse of Mary Smith'])
  const nick = people('Survived by his brother, William (Bill) Reed.')
  assert.equal(nick.length, 1); assert.match(nick[0].checks.join(), /Also called Bill/)
  const maiden = people('Survived by his wife, Ann Reed; daughters, Sue (Reed) Lark and Kay Fox née Reed.')
  assert.deepEqual(maiden.map((p) => p.name), ['Ann Reed', 'Sue Lark', 'Kay Fox']); assert.match(maiden[1].checks.join(), /maiden/); assert.match(maiden[2].checks.join(), /Maiden name printed: Reed/)
})
test('obituary: a shared surname is pointed out, never filled in', () => {
  const kids = people('Survived by three children, John, Mary and Bob Reed.')
  assert.deepEqual(kids.map((p) => p.name), ['John', 'Mary', 'Bob Reed']); assert.match(kids[0].checks.join(), /surname Reed, which may be shared/)
})
test('obituary: step, in-law, a son\'s wife, minors, unnamed groups', () => {
  assert.deepEqual(pick('Survived by son John Reed and his wife, Mary; stepson, Al Poe; son-in-law, Jim Lark; half-brother, Ty Poe; step-granddaughter, Flo Poe.').map((p) => p[1]),
    ['son', 'wife of John Reed', 'stepson', 'son-in-law', 'half-brother', 'step-granddaughter'])
  const m = people('Survived by minor son, Max Reed; grandchildren, Eve Reed (age 7), Zed Reed (21) and Lou Reed.')
  assert.deepEqual(m.map((p) => p.minor), [true, true, false, false]); assert.match(m[3].checks.join(), /May be under 18/); assert.equal(m[2].checks.length, 0)
  assert.deepEqual(plain(obit.parseObituary('Survived by five grandchildren.')), { people: [], unnamed: ['five grandchildren'], notRead: [], found: true })
  assert.equal(obit.parseObituary('Ora Reed loved fishing with John Fox.').found, false)
})

test('only names and relationships can be saved', () => {
  assert.ok(estate.cleanHeirs([{ name: 'Al Reed 615-555-0142', relation: 'son' }]).error); assert.ok(estate.cleanHeirs([{ name: 'Al Reed', relation: '' }]).error); assert.ok(estate.cleanHeirs('x').error)
  assert.ok(estate.cleanHeirs(Array(31).fill({ name: 'Al Reed', relation: 'son' })).error)
  assert.deepEqual(plain(estate.cleanHeirs([{ name: ' Al  Reed ', relation: 'son', phone: '6155550142', quote: 'call 615-555-0142' }, { name: 'al reed', relation: 'Son' }])), { people: [{ name: 'Al Reed', relation: 'son', deceased: false, minor: false, quote: '' }] })
})
test('the save route needs an admin, an estate lead, and merges only its own key', async () => {
  let signedIn = false, distress = 'PROBATE', changed = 1
  const calls = [], notes = []
  const route = load('src/app/api/crm/heirs/route.ts', { ...lib, 'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } }, '@/lib/admin-session': { getAdminSession: () => signedIn },
    '@/lib/dialer-data': { recordActivity: async (a) => { notes.push(a) } },
    '@/lib/supabase-admin': { supabaseAdmin: { from: () => ({ select() { return this }, eq() { return this }, maybeSingle: async () => ({ data: { distress_type: distress, pipeline_lead_key: 'k' }, error: null }) }), rpc: async (name, args) => { calls.push([name, plain(args)]); return { data: changed, error: null } } } } })
  const send = (body) => route.PATCH({ json: async () => body })
  const good = { id: ID, people: [{ name: 'Al Reed', relation: 'son' }], source: 'Invented Gazette' }
  assert.equal((await send(good)).status, 401); signedIn = true
  assert.equal((await send({ ...good, id: 'x' })).status, 400); assert.equal((await send(null)).status, 400)
  distress = 'TRUSTEE_NOTICE'; assert.equal((await send(good)).status, 409); assert.equal(calls.length, 0); distress = 'PROBATE'
  assert.equal((await send(good)).status, 200)
  assert.equal(calls[0][0], 'apply_staging_enrichment'); assert.deepEqual(Object.keys(calls[0][1].p_rows[0]), ['id', 'raw_patch']); assert.deepEqual(Object.keys(calls[0][1].p_rows[0].raw_patch), ['operator_heirs'])
  assert.match(notes[0].notes, /research only/); assert.ok(!('nextAction' in notes[0]))
  changed = 0; assert.equal((await send(good)).status, 409); assert.equal(notes.length, 1)
})

test('the card renders, survives a dead database, and offers no way to contact anyone', async () => {
  const dead = { from: () => { throw new Error('down') } }
  const imports = { ...lib, react: React, 'next/link': { default: ({ href, children }) => React.createElement('a', { href }, children) }, 'next/navigation': { useRouter: () => ({ refresh() {} }) },
    '@/lib/supabase-admin': { supabaseAdmin: dead }, '@/lib/crm-data': { otherRecords: async () => { throw new Error('down') } }, '@/lib/lead-contact': { isOwnerContactHeld: () => true } }
  imports['./heirs-form'] = load('src/app/crm/(app)/leads/[id]/heirs-form.tsx', imports)
  const { ProofAndHeirs } = load('src/app/crm/(app)/leads/[id]/proof-heirs.tsx', imports)
  const l = estateLead({}, { operator_heirs: { people: [{ name: 'Max Sample', relation: 'son' }], source: 'Invented Gazette' } }, { phone: '6155550142' })
  const html = renderToStaticMarkup(await ProofAndHeirs({ data: { lead: l }, sale: null }))
  assert.match(html, /Who can sign.*Lee Sample.*Max Sample.*Where each fact came from/s); assert.match(html, /could not be read/); assert.match(html, /could not be checked/)
  assert.doesNotMatch(html, /tel:|sms:|mailto:|555/); assert.doesNotMatch(html, /\u2014/)
  const plainLead = renderToStaticMarkup(await ProofAndHeirs({ data: { lead: lead() }, sale: '2027-01-05' }))
  assert.doesNotMatch(plainLead, /Who can sign/)
})
