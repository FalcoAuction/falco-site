// The daily safety check, run over the real site modules. Each hold is then
// broken in a copy of its source, and the check must say so by name.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const compiled = new Map()
const compile = (file, text) => {
  if (!compiled.has(text)) compiled.set(text, new vm.Script(`(function (module, exports, require, process, console, fetch) {${ts.transpileModule(text, { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText}\n})`, { filename: file }))
  return compiled.get(text)
}
/** A fresh copy of the site's own modules, with `edits` ([file, from, to]) made to the source first. */
function site(edits = [], { env = {}, stubs = {}, rpc } = {}) {
  const modules = new Map()
  const real = { rpc: rpc ?? (() => { throw Error('real database call') }), from: () => { throw Error('real database read') } }
  // The firm list loads its own data files; the checks here do not turn on any firm.
  const outside = { 'server-only': {}, react: { cache: (f) => f }, '@supabase/supabase-js': { createClient: () => real }, '@/lib/auction-firms': { AUCTION_FIRMS: [] }, ...stubs }
  const get = (id) => {
    if (id in outside) return outside[id]
    if (!id.startsWith('@/')) return require(id)
    if (modules.has(id)) return modules.get(id).exports
    const base = `src/${id.slice(2)}`, file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => fs.existsSync(f))
    if (!file) throw Error(`cannot load ${id}`)
    let text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    for (const [where, from, to] of edits) if (where === file) {
      assert.ok(text.includes(from), `${file} no longer contains: ${from}`)
      text = text.replaceAll(from, to)
    }
    const m = { exports: {} }
    modules.set(id, m)
    compile(file, text).runInThisContext()(m, m.exports, get, { cwd: () => process.cwd(), env: { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ...env } }, { error() {}, warn() {}, log() {}, info() {} }, () => { throw Error('network') })
    return m.exports
  }
  return get
}
const problems = (edits, options) => site(edits, options)('@/lib/gate-check').checkGates()

test('every gate holds what it must and passes the clean lead', async () => {
  assert.deepEqual(await problems(), [])
  for (const at of ['2026-01-01T00:30:00Z', '2026-07-04T18:00:00Z', '2026-12-31T23:30:00Z']) assert.deepEqual(await site()('@/lib/gate-check').checkGates(new Date(at)).then((p) => p.filter((x) => !/Sunday|Lead list|Letters/.test(x))), [], at)
  assert.deepEqual(await problems([], { env: { FALCO_OUTREACH_ENABLED: '1' } }), [], 'also with outreach on: nothing is sent, and the budget table refuses')
})

const L = 'src/lib/'
// The lead's own checks and the whole-address check cover for each other, so each is
// broken here with the other switched off.
const HOUSE_OFF = [L + 'house-opt-outs.ts', 'if (!supabaseAdmin) throw new Error("Database unavailable")\n  const keys', 'return new Map()\n  const keys'], NUMBER_OFF = [L + 'house-opt-outs.ts', 'return d.length === 10 && (await stoppedNumbers([d])).size', 'return false']
// The letter queue asks the whole-address check too, so its own opt-out and same-house rules are broken with that check off.
// The Sunday sheet asks the contact gate last (gateCleared), so each of its own rules is broken with the gate's answer ignored.
const SHEET_GATE_OFF = [L + 'call-sheet.ts', 'callable = await gateCleared(listed, optedOut)', 'callable = listed']
const ALONE = new Set(['letters: logged opt-out', 'letters: other record of the house', 'letters: failed read ignored', 'list: parcel combining, letters', 'list: parcel keys not read', 'calls: lead flag', 'calls: logged', 'calls: STOP', 'calls: failed read ignored', 'texts: lead flag', 'texts: STOP', 'texts: drip opt-out', 'texts: old page flag', 'sheet: lead flag', 'sheet: failed read ignored'])
const H = L + 'house-opt-outs.ts'
const A = L + 'autopilot.ts', AS = L + 'autopilot-server.ts'
const RE_READ = 'if (live.why) return { ok: false, reason: live.why }', OPT_OUT = 'if (await optedOut(id)) return { ok: false, reason: "opt_out" }'
const GATE_OFF = [[AS, 'if (t.holdReason) return { ok: false, reason: "hold" }', ''], [AS, 'if (t.dnc) return { ok: false, reason: "opt_out" }', '']]
// The address read and the parcel read both stop on a staging outage, so each is broken with the other one ignoring it.
const ADDRESS_READ = [H, 'if (error || !Array.isArray(data)) throw new Error("Unable to read the records of this address")', 'if (!Array.isArray(data)) return out']
const PARCEL_READ = [H, 'if (error || !Array.isArray(data)) throw new Error("Unable to read the parcel of this address")', 'if (!Array.isArray(data)) return out']
const BROKEN = [
  ['letters: opt-out', L + 'mail-letters.ts', 'if (lead.doNotContact) return', 'if (false) return', /^Letters: a do-not-call lead was not held/],
  ['letters: logged opt-out', L + 'mail-letters-server.ts', 'noContact.add(r.listing_slug)', 'void r', /^Letters: a lead with a logged do-not-call request was not held/],
  ['letters: other record of the house', L + 'mail-letters-server.ts', '...(l.others ?? []).map((o) => o.slug)', '', /^Letters: a house whose other record opted out was not held/],
  ['letters: probate', L + 'mail-letters-server.ts', `s.probate_hold === "true" ?`, 'false ?', /^Letters: a lead on a probate contact hold was not held/],
  ['letters: trustee notice', L + 'mail-letters-server.ts', 's.mackie_notice_hold ?', 'false ?', /^Letters: a lead whose trustee notice is on hold was not held/],
  ['letters: closed', L + 'mail-letters.ts', 'if (lead.closedLost) return', 'if (false) return', /^Letters: a closed lead was not held/],
  ['letters: sale passed', L + 'mail-letters.ts', 'if (days < 0) return', 'if (false) return', /^Letters: a lead whose sale date has passed was held for the wrong reason/],
  ['letters: no house number', L + 'mail-letters.ts', `!(/\\d/.test(street) || /\\bBOX\\b/i.test(street))`, 'false', /^Letters: an address with no house number was not held/],
  ['letters: bankruptcy lane', L + 'crm-data.ts', 'return q.ilike("fit_label", "Foreclosure%")', 'return q', /^Letters: a bankruptcy lead was held for the wrong reason/],
  ['letters: refuses everyone', L + 'mail-letters.ts', 'if (lead.closedLost) return', 'if (true) return', /^Letters: the clean lead was refused/],
  ['letters: failed read ignored', L + 'mail-letters-server.ts', 'if (staged.error || live.error || optOuts.error || letters.error || closed.error) throw', 'if (staged.error) throw', /^Letters: a lead was cleared while dialer_activities could not be read/],
  ['letters: text to stop', L + 'mail-letters-server.ts', ' || refusedHouse.has(slug)', '', /^Letters: a number that texted STOP was not held/],
  ['letters: text opt-out', L + 'mail-letters-server.ts', ' || refusedHouse.has(slug)', '', /^Letters: an owner who opted out of texts was not held/],
  ['list: notice holds', L + 'crm-data.ts', 'opps.filter(o => !holds.stagingIds.has(o.staging_id) && ', 'opps.filter(o => ', /^Lead list: a lead whose sale notice is under review was not held/],
  ['list: past sale', L + 'crm-data.ts', '.gte("sale_date", today)', '', /^Lead list: a sale date that has passed shows as coming up/],
  ['list: combining', L + 'same-property.ts', 'street: "st"', 'street: "street"', /^Lead list: two records of one house were not combined/],
  ['list: numberless', L + 'same-property.ts', 'if (!/^\\d+[a-z]?$/.test(words[0]) || /^0+$/.test(words[0]) || words.length < 2) return null', '', /^Lead list: two addresses with no house number were combined/],
  ['calls: lead flag', L + 'crm-calls.ts', 'if (flagged(pm.dnc) || flagged(pm.dnc_status)) return', 'if (false) return', /^Calls: a do-not-call lead was not held/],
  ['calls: logged', L + 'crm-calls.ts', 'if (o.doNotCallLogged) return', 'if (false) return', /^Calls: a lead with a logged do-not-call request was not held/],
  ['calls: STOP', L + 'crm-call-target.ts', '(await textedStop(phone) ? STOP_REASON : null)', 'null', /^Calls: a number that texted STOP was not held/],
  ['calls: holds', L + 'crm-calls.ts', 'if (g.holdReason) return', 'if (false) return', /^Calls: a lead on a probate contact hold was not held/],
  ['calls: probate', L + 'lead-contact.ts', 'probate?.contact_hold === true', 'false', /^Calls: a lead on a probate contact hold was not held/],
  ['calls: notice', L + 'lead-contact.ts', '!!data.noticeHold', 'false', /^Calls: a lead whose sale notice is under review was not held/],
  ['calls: elapsed notice', L + 'lead-contact.ts', 'lead.herald_elapsed_sale_date) return', 'false) return', /^Calls: a newspaper notice .* was not held/],
  ['calls: hours', L + 'crm-calls.ts', 'return h < 8 || h >= 21', 'return h < 6 || h >= 23', /^Calls: the hours before 8am/],
  ['calls: refuses everyone', L + 'crm-calls.ts', 'if (g.quiet) return', 'if (true) return', /^Calls: the clean lead was refused/],
  ['calls: failed read ignored', L + 'crm-calls-server.ts', 'if (error) throw new Error("Unable to read text history")', '', /^Calls: a lead was cleared while sms_messages could not be read/],
  ['call log: elapsed notice', L + 'crm-activity-guard.ts', 'if (herald.data?.length) return', 'if (false) return', /^Call log: a newspaper notice .* was not held/],
  ['texts: lead flag', L + 'sms-draft-approval-server.ts', 'if (dnc) return', 'if (false) return', /^Texts: a do-not-call lead was not held/],
  ['texts: STOP', L + 'sms-draft-approval-server.ts', 'if (await textedStop(toPhone)) return', 'if (false) return', /^Texts: a number that texted STOP was not held/],
  ['texts: drip opt-out', L + 'sms-draft-approval-server.ts', 's.status === "opted_out"', 'false', /^Texts: an owner who opted out of texts was not held/],
  ['texts: contact holds', L + 'sms-draft-approval-server.ts', 'if (hold) return { status: 409, error: `Owner contact', 'if (false) return { status: 409, error: `Owner contact', /^Texts: a lead on a probate contact hold was not held/],
  ['texts: old page flag', L + 'sms-draft-approval-server.ts', 'if (pm["dnc"] === true || pm["dnc"] === "true") return', 'if (false) return', /^Texts, old approval page: a do-not-call lead was not held/],
  ['texts: approval skips the lead check', L + 'sms-draft-approval.ts', 'if (block) return', 'if (false) return', /^Texts: approving a draft for a do-not-call lead was not held/],
  ['texts: budget', L + 'message-guards.ts', 'if (error || !data || typeof data.ok !== "boolean") return { ok: false, reason: "unavailable" }', 'if (error) return { ok: true, id: "x" }', /^Texts: a send was cleared without a daily budget/, { FALCO_OUTREACH_ENABLED: '1' }],
  ['sheet: lead flag', L + 'call-sheet.ts', '!l.dncFlag &&', '', /^Sunday call sheet: a do-not-call lead was not held/],
  ['sheet: notice', L + 'call-sheet.ts', '!l.noticeHold &&', '', /^Sunday call sheet: a lead whose sale notice is under review was not held/],
  ['sheet: history', L + 'call-sheet.ts', '!finished.has(l.pipeline_lead_key)', 'true', /^Sunday call sheet: a closed lead was not held/],
  ['sheet: past sale', L + 'call-sheet.ts', '.gte("trustee_sale_date", today)', '', /^Sunday call sheet: a lead whose sale date has passed was not held/],
  ['sheet: failed read ignored', L + 'call-sheet.ts', 'if (refused.error || closed.error)', 'if (false)', /^Sunday call sheet: a lead was cleared while dialer_activities/],
  ['sheet: contact hold', ...SHEET_GATE_OFF, /^Sunday call sheet: a lead on a probate contact hold was not held/],
  ['sheet: trustee notice hold', ...SHEET_GATE_OFF, /^Sunday call sheet: a lead whose trustee notice is on hold was not held/],
  ['house: calls', L + 'crm-call-target.ts', ' ?? await houseRefusal(slug)', '', /^Calls: a house whose other record opted out was not held/],
  ['house: calls, texted opt-out state', L + 'crm-call-target.ts', ' ?? await houseRefusal(slug)', '', /^Calls: an owner who opted out of texts was not held/],
  ['house: texts', L + 'sms-draft-approval-server.ts', 'if (house) return house', '', /^Texts: a house whose other record opted out was not held/],
  ['house: old approval page', L + 'sms-draft-approval-server.ts', 'return houseBlock(slug, toPhone)', 'return null', /^Texts, old approval page: a house whose other record opted out was not held/],
  ['house: old approval page, STOP', L + 'sms-draft-approval-server.ts', 'return houseBlock(slug, toPhone)', 'return null', /^Texts, old approval page: a number that texted STOP was not held/],
  ['house: sheet, other record', L + 'call-sheet.ts', '!optedOut.has(l.pipeline_lead_key)', 'true', /^Sunday call sheet: a house whose other record opted out was not held/],
  ['house: sheet, STOP', L + 'call-sheet.ts', '!optedOut.has(l.pipeline_lead_key)', 'true', /^Sunday call sheet: a number that texted STOP was not held/],
  ['house: address lookup', H, 'sameHouse(h, n.house)', 'false', /^Sunday call sheet: a house whose other record opted out was not held/],
  ['house: refuses everyone', H, 'sameHouse(h, n.house)', 'true', /^Sunday call sheet: the clean lead is missing/],
  ['house: failed address read', ...ADDRESS_READ, /^Sunday call sheet: a lead was cleared while homeowner_requests_staging could not be read/, undefined, [PARCEL_READ]],
  ['house: failed parcel read', ...PARCEL_READ, /^Sunday call sheet: a lead was cleared while homeowner_requests_staging could not be read/, undefined, [ADDRESS_READ]],
  ['house: parcel lookup, calls', H, 'mine.includes(r.parcel_key)', 'false', /^Calls: a house whose other record, matched by parcel number with a differently written address, opted out was not held/],
  ['house: parcel lookup, texts', H, 'mine.includes(r.parcel_key)', 'false', /^Texts: a house whose other record, matched by parcel number .* was not held/],
  ['house: parcel lookup, old approval page', H, 'mine.includes(r.parcel_key)', 'false', /^Texts, old approval page: a house whose other record, matched by parcel number .* was not held/],
  ['house: parcel lookup, sheet', H, 'mine.includes(r.parcel_key)', 'false', /^Sunday call sheet: a house whose other record, matched by parcel number .* was not held/],
  ['house: promoted copy of the parcel record', H, '...[...own, ...copies].filter(', '...[].filter(', /^Sunday call sheet: a house whose other record, matched by parcel number .* was not held/],
  ['list: parcel combining, letters', L + 'same-property.ts', 'if (!r.parcel_key) continue', 'continue', /^Letters: a house whose other record, matched by parcel number .* was not held/],
  ['list: parcel combining', L + 'same-property.ts', 'if (!r.parcel_key) continue', 'continue', /^Lead list: two records of one parcel were not combined/],
  ['list: parcel keys not read', L + 'crm-data.ts', 'parcel_key: parcels.get(r.staging_id) ?? null', 'parcel_key: null', /^Letters: a house whose other record, matched by parcel number .* was not held/],
  ['house: failed text read', H, 'if (error) throw new Error("Unable to read text history")', '', /^Sunday call sheet: a lead was cleared while sms_messages could not be read/],
  ['house: failed history read', H, 'if (error) throw new Error("Unable to read contact history")', '', /^Sunday call sheet: a lead was cleared while sms_outreach_state could not be read/],
  ['promotion: no house number', L + 'promotion-gate.ts', 'if (!hasUsableAddress(row.property_address)) return false', '', /^Promotion: an address with no house number was not held/],
  ['promotion: refuses everyone', L + 'promotion-gate.ts', 'if (!hasUsableContact(row)) return false', 'return false', /^Promotion: the clean lead was refused/],
  // Today's five asks twice: its own rules, then the call gate. Each of its rules is broken with the call gate's answer ignored.
  ['today: opt-out', AS, 'if (await optedOut(id)) return { ok: false, reason: "opt_out" }', '', /^Today's five: a do-not-call lead was not held/, undefined, GATE_OFF],
  ['today: text opt-out', AS, 'if (await optedOut(id)) return { ok: false, reason: "opt_out" }', '', /^Today's five: an owner who opted out of texts was not held/, undefined, GATE_OFF],
  ['today: STOP', AS, 'if (await optedOut(id)) return { ok: false, reason: "opt_out" }', '', /^Today's five: a number that texted STOP was not held/, undefined, GATE_OFF],
  ['today: other record of the house', AS, '...(r.others ?? []).map((o) => o.slug)', '', /^Today's five: a house whose other record opted out was not held/, undefined, [...GATE_OFF, [H, 'sameHouse(h, n.house)', 'false']]],
  ['today: other record of the parcel', AS, '...(r.others ?? []).map((o) => o.slug)', '', /^Today's five: a house whose other record, matched by parcel number .* was not held/, undefined, [...GATE_OFF, [H, 'mine.includes(r.parcel_key)', 'false']]],
  ['today: probate hold', A, 'if (d.hold) return "hold"', 'if (false) return "hold"', /^Today's five: a lead on a probate contact hold was not held/, undefined, GATE_OFF],
  ['today: trustee notice hold', A, 'if (d.hold) return "hold"', 'if (false) return "hold"', /^Today's five: a lead whose trustee notice is on hold was not held/, undefined, GATE_OFF],
  ['today: rejected', A, 'if (d.rejected) return "rejected"', 'if (false) return "rejected"', /^Today's five: a rejected record was not held/],
  ['today: bankruptcy', A, 'if (bankruptcy(r)) return "bankruptcy"', 'if (false) return "bankruptcy"', /^Today's five: a bankruptcy lead was not held/],
  ['today: sale passed', A, 'if (days != null && days < 0) return "sale_passed"', 'if (false) return "sale_passed"', /^Today's five: a lead whose sale date has passed was not held/],
  ['today: closed', A, 'if (r.status === "closed_lost" || r.status === "closed_won") return "closed"', 'if (false) return "closed"', /^Today's five: a closed lead was not held/],
  ['today: refuses everyone', A, 'if (d.hold) return "hold"', 'if (true) return "hold"', /^Today's five: the clean lead is missing/],
  ['today: wrong pick skips the checks', A, 'const check = await verify(q.id)', 'const check = wrong ? { ok: true, canCall: false } : await verify(q.id)', /^Today's five: a lead marked a wrong pick was shown without clearing the same checks/],
  ['today: failed read ignored', AS, 'if (error || !Array.isArray(data)) throw new Error(`${what} could not be read`)', 'if (error || !Array.isArray(data)) break', /^Today's five: a lead was cleared while dialer_lead_workflow could not be read/],
  // The kept list: every lead here was clean when the list was kept and is held by the time it is read back. Three
  // things stand between the kept list and the page: the re-read of the record, the opt-out records and the call gate.
  ['kept list: rejected since', AS, RE_READ, '', /^Today's five, kept list: a rejected record was not held/],
  ['kept list: closed since', AS, RE_READ, '', /^Today's five, kept list: a closed lead was not held/],
  ['kept list: sale passed since', AS, RE_READ, '', /^Today's five, kept list: a lead whose sale date has passed was not held/],
  ['kept list: probate hold since', AS, RE_READ, '', /^Today's five, kept list: a lead on a probate contact hold was not held/, undefined, GATE_OFF],
  ['kept list: trustee notice hold since', AS, RE_READ, '', /^Today's five, kept list: a lead whose trustee notice is on hold was not held/, undefined, GATE_OFF],
  ['kept list: notice under review since', AS, RE_READ, '', /^Today's five, kept list: a lead whose sale notice is under review was not held/, undefined, GATE_OFF],
  ['kept list: the record is not read again', AS, 'const detail: Detail = { ...l.detail, ...mine.flags, ', 'const detail: Detail = { ...l.detail, ', /^Today's five, kept list: a rejected record was not held/],
  ['kept list: the workflow is not read again', AS, 'saleDate: saleDateOf(lead, l.listSaleDate), ...worked(l.leadKey) }', 'saleDate: saleDateOf(lead, l.listSaleDate) }', /^Today's five, kept list: a closed lead was not held/],
  ['kept list: opted out since', AS, OPT_OUT, '', /^Today's five, kept list: a do-not-call lead was not held/, undefined, GATE_OFF],
  ['kept list: texted STOP since', AS, OPT_OUT, '', /^Today's five, kept list: a number that texted STOP was not held/, undefined, GATE_OFF],
  ['kept list: text opt-out since', AS, OPT_OUT, '', /^Today's five, kept list: an owner who opted out of texts was not held/, undefined, GATE_OFF],
  ['kept list: logged opt-out since', AS, OPT_OUT, '', /^Today's five, kept list: a lead with a logged do-not-call request was not held/, undefined, [...GATE_OFF, [AS, RE_READ, '']]],
  ['kept list: other record of the house opted out since', AS, '...(r.others ?? []).map((o) => o.slug)', '', /^Today's five, kept list: a house whose other record opted out was not held/, undefined, [...GATE_OFF, [H, 'sameHouse(h, n.house)', 'false']]],
  ['kept list: other record of the parcel opted out since', AS, '...(r.others ?? []).map((o) => o.slug)', '', /^Today's five, kept list: a house whose other record, matched by parcel number .* was not held/, undefined, [...GATE_OFF, [H, 'mine.includes(r.parcel_key)', 'false']]],
  ['kept list: failed read ignored', AS, 'if (error || !Array.isArray(data)) throw new Error(`${what} could not be read`)', 'if (error || !Array.isArray(data)) break', /^Today's five, kept list: a lead was cleared while dialer_lead_workflow could not be read/],
  ['kept list: never read back', AS, 'return rankedDay && String(rankedDay).slice(0, 10) === kept.rankedDay ? kept : null', 'return null', /^Today's five, kept list: this check could not run \(the kept list was not used\)/],
]
for (const [name, file, from, to, expected, env, also = []] of BROKEN) test(`a broken gate is reported: ${name}`, async () => {
  const sheet = /^\^Sunday call sheet/.test(expected.source) && from !== SHEET_GATE_OFF[1]
  const found = await problems([[file, from, to], ...also, ...(ALONE.has(name) ? [HOUSE_OFF, NUMBER_OFF] : []), ...(sheet ? [SHEET_GATE_OFF] : [])], { env })
  assert.ok(found.some((p) => expected.test(p)), JSON.stringify(found, null, 1))
})

test("the call gate still holds a lead when Today's five's own hold rule is broken", async () => {
  const found = await problems([[A, 'if (d.hold) return "hold"', 'if (false) return "hold"']])
  assert.deepEqual(found.filter((p) => /^Today's five/.test(p)), [], JSON.stringify(found))
  // The same from the kept list, with its re-read and the opt-out records both switched off: the gate alone holds every hold and opt-out.
  const kept = (await problems([[AS, RE_READ, ''], [AS, OPT_OUT, '']])).filter((p) => /^Today's five, kept list/.test(p))
  assert.deepEqual(kept.filter((p) => /hold|notice|do-not-call|STOP|opted out/.test(p)), [], JSON.stringify(kept))
  assert.ok(kept.some((p) => /a rejected record was not held/.test(p)), 'what the gate does not ask is reported')
})

test('a gate the check can no longer follow is a problem, not a pass', async () => {
  assert.match((await problems([[L + 'call-sheet.ts', '.eq("source", "bot")', '.contains("source", "bot")']]))[0], /^Sunday call sheet: this check could not run/)
  assert.match((await problems([[L + 'call-sheet.ts', 'const now = Date.now()', 'await supabaseAdmin.from("dialer_activities").insert({}); const now = Date.now()']]))[0], /could not run \(dialer_activities\.insert/)
  assert.ok((await problems([], { env: { SUPABASE_SERVICE_ROLE_KEY: '' } })).length > 5, 'no database configured')
})

test('only the check itself sees the stand-in database', async () => {
  const get = site([], { rpc: async () => 'real' }), { supabaseAdmin, withStandInDatabase } = get('@/lib/supabase-admin')
  let release
  const inside = withStandInDatabase({ rpc: async () => 'stand-in' }, async () => { const first = await supabaseAdmin.rpc(); await new Promise((r) => { release = r }); return [first, await supabaseAdmin.rpc()] })
  await new Promise((r) => setImmediate(r))
  assert.equal(await supabaseAdmin.rpc(), 'real')
  release()
  assert.deepEqual(await inside, ['stand-in', 'stand-in'])
  await assert.rejects(withStandInDatabase({}, async () => { throw Error('x') }))
  assert.equal(await supabaseAdmin.rpc(), 'real')
})

const answer = (result) => ({ rpc: () => ({ abortSignal: async () => result }) })
const good = { ran: 19, failures: [], left_behind: false }
for (const [name, result, expected] of [
  ['all well', { data: good, error: null }, null],
  ['a failure', { data: { ...good, failures: ['ranking did not hold x.'] }, error: null }, /^Database rules: ranking did not hold x/],
  ['not installed', { data: null, error: { code: 'PGRST202' } }, /not installed yet/],
  ['a timeout', { data: null, error: { code: '57014' } }, /could not run \(57014\)/],
  ['no answer', { data: null, error: null }, /could not run/],
  ['a crash inside', { data: { error: 'P0001 boom', left_behind: false }, error: null }, /could not run \(P0001 boom\)/],
  ['rows left behind', { data: { ...good, left_behind: true }, error: null }, /could not confirm/],
  ['fewer checks than expected', { data: { ...good, ran: 3 }, error: null }, /3 of 19 checks ran/],
]) test(`database half: ${name}`, async () => {
  const found = await site([], answer(result))('@/lib/gate-check-server').runGateChecks()
  if (expected) assert.match(found[0], expected); else assert.deepEqual(found, [])
  assert.equal(found.length, expected ? 1 : 0)
})
test('a check that throws is a problem', async () => {
  const get = site([], { ...answer({ data: good, error: null }), stubs: { '@/lib/gate-check': { checkGates: async () => { throw Error('x') } } } })
  assert.deepEqual(await get('@/lib/gate-check-server').runGateChecks(), ['Site rules: this check could not run.'])
})
