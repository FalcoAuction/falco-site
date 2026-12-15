// node --test tests/mail-letters.test.cjs   (synthetic owners only)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(file) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, { exports, require, Buffer })
  return exports
}
const lib = load('src/lib/mail-letters.ts')
const vendor = load('src/lib/mail-vendor.ts')
const pdf = load('src/lib/mail-pdf.ts')

const ENV = {
  FALCO_LICENSED: '1',
  FALCO_MAIL_SENDER_NAME: 'Pat Example',
  FALCO_MAIL_FIRM_NAME: 'Example Auction & Realty',
  FALCO_MAIL_FIRM_PHONE: '615-555-0100',
  FALCO_MAIL_LICENSE_LINE: 'Tennessee Auctioneer License 0000',
  FALCO_MAIL_PHONE: '615-555-0199',
  FALCO_POSTAL_ADDRESS: '1 Example St, Nashville, TN 37201',
}
const TODAY = new Date('2026-12-15T12:00:00Z')
const lead = (over = {}) => ({
  preForeclosure: true, ownerName: 'DOE, JANE Q', propertyAddress: '456 OAK HOLLOW RD, MURFREESBORO, TN 37129',
  mailing: [{ source: 'lead record', value: null }, { source: 'assessor record', value: 'PO BOX 12, SMYRNA, TN 37167' }],
  ownerOccupied: false, saleDate: '2027-01-21', doNotContact: false, closedLost: false, hold: null, mailed: [], ...over,
})
const build = (over = {}, env = ENV, template = 'first') => lib.buildLetter(template, lead(over), env, TODAY)
const KEYS = lib.TEMPLATES.map((t) => t.key)

test('every sender field and the license flag are required', () => {
  for (const name of Object.keys(ENV)) {
    const r = build({}, { ...ENV, [name]: name === 'FALCO_LICENSED' ? '0' : '  ' })
    assert.equal(r.ok, false, name)
    assert.match(r.reason, new RegExp(name), name)
  }
  assert.equal(lib.mailConfigRefusals(ENV).length, 0)
  assert.equal(lib.mailSender({}).missing.length, 6)
})

test('holds, opt-outs and dead leads are refused with the reason', () => {
  assert.match(build({ doNotContact: true }).reason, /no contact/)
  assert.match(build({ closedLost: true }).reason, /closed/)
  assert.match(build({ hold: 'trustee notice under review.' }).reason, /^Contact hold: trustee notice/)
  assert.match(build({ preForeclosure: false }).reason, /pre-foreclosure lane only/)
  assert.match(build({ mailed: ['first'] }).reason, /already logged/)
  assert.equal(build({ mailed: ['first'] }, ENV, 'follow_up').ok, true)
  assert.match(build({ saleDate: '2026-12-01' }).reason, /passed/)
  assert.match(build({ saleDate: '2026-12-18' }).reason, /too close/)
  assert.equal(build({ saleDate: '2026-12-20' }).ok, true)
  assert.equal(build({ saleDate: null }).ok, true)
})

test('an entity or a missing name gets no letter', () => {
  for (const name of ['OAK HOLLOW HOLDINGS LLC', 'DOE FAMILY TRUST', 'ESTATE OF JANE DOE', 'FIRST EXAMPLE BANK', 'UNKNOWN OWNER', 'DOE JANE TRUSTEE']) {
    assert.match(build({ ownerName: name }).reason, /entity or an estate/, name)
  }
  assert.match(build({ ownerName: '' }).reason, /No owner name/)
  assert.match(build({ ownerName: 'DOE' }).reason, /not a full name/)
  assert.equal(lib.ownerPerson('DOE, JANE Q ET AL').name, 'Jane Q Doe')
  assert.equal(lib.ownerPerson('DOE, JOHN & JANE').name, 'John & Jane Doe')
  assert.equal(lib.ownerPerson('JANE DOE').name, 'Jane Doe', 'no comma keeps the order on file')
  assert.equal(lib.ownerPerson("O'NEAL-SMITH, MARY").name, "Mary O'Neal-Smith")
})

test('address parsing splits street and city or refuses', () => {
  assert.deepEqual({ ...lib.parseAddress('456 OAK HOLLOW RD, MURFREESBORO, TN 37129-1234') }, { street: '456 Oak Hollow Rd', cityLine: 'Murfreesboro, TN 37129-1234' })
  assert.deepEqual({ ...lib.parseAddress('12 N Main St, Apt 4, Mount Juliet TN 37122') }, { street: '12 N Main St, Apt 4', cityLine: 'Mount Juliet, TN 37122' })
  assert.equal(lib.parseAddress('PO BOX 12, SMYRNA, TN 37167').street, 'PO Box 12')
  for (const bad of ['456 OAK HOLLOW RD', '456 OAK HOLLOW RD MURFREESBORO TN 37129', 'MURFREESBORO, TN 37129', '456 Oak Rd, Murfreesboro, ZZ 37129', '', null]) {
    assert.equal(lib.parseAddress(bad), null, String(bad))
  }
})

test('mailing address first, property only when owner occupied or nothing else, and it says which', () => {
  const a = build()
  assert.deepEqual([...a.letter.recipientLines], ['Jane Q Doe', 'PO Box 12', 'Smyrna, TN 37167'])
  assert.equal(a.letter.addressUsed, 'mailing')
  assert.equal(a.letter.addressNote, 'Owner mailing address (assessor record)')

  const occupied = build({ ownerOccupied: true })
  assert.deepEqual([...occupied.letter.recipientLines], ['Jane Q Doe', '456 Oak Hollow Rd', 'Murfreesboro, TN 37129'])
  assert.equal(occupied.letter.addressNote, 'Property address (owner occupied)')

  const none = build({ mailing: [{ source: 'lead record', value: 'somewhere' }] })
  assert.equal(none.letter.addressUsed, 'property')
  assert.equal(none.letter.addressNote, 'Property address (no mailing address on file)')

  assert.match(build({ mailing: [], propertyAddress: '456 OAK HOLLOW RD' }).reason, /No usable mailing address/)
  const far = build({ propertyAddress: '456 OAK HOLLOW RD' })
  assert.equal(far.letter.addressUsed, 'mailing', 'property with no city still gets a letter at the mailing address')
  assert.match(far.letter.paragraphs[0], /456 Oak Hollow Rd/)
})

test('every letter leads with no cost and carries the firm identity and the way to stop mail', () => {
  for (const key of KEYS) {
    const r = build({}, ENV, key)
    assert.equal(r.ok, true, key)
    const l = r.letter, text = lib.letterText(l)
    assert.match(l.paragraphs[0], /costs you nothing/, `${key}: no cost is in the first paragraph`)
    assert.match(text, /You pay no commission/, key)
    assert.match(text, /may (still )?be scheduled for a trustee sale/, key)
    assert.match(text, /cannot promise/, key)
    assert.match(text, /before the trustee sale/, `${key}: says the owner's auction comes first`)
    assert.match(text, /(earlier|sooner)/, `${key}: says timing matters, without pressure words`)
    assert.equal(l.salutation, 'Dear Jane Q Doe,')
    assert.match(l.paragraphs[0], /456 Oak Hollow Rd/, key)
    for (const v of [ENV.FALCO_MAIL_FIRM_NAME, ENV.FALCO_MAIL_FIRM_PHONE, ENV.FALCO_MAIL_LICENSE_LINE, ENV.FALCO_MAIL_SENDER_NAME]) {
      assert.ok(l.signatureLines.some((line) => line.includes(v)), `${key}: signature has ${v}`)
    }
    assert.ok(l.returnLines.includes(ENV.FALCO_MAIL_FIRM_NAME), key)
    assert.match(l.footer, /To stop mail from me, call or text 615-555-0199 or write to Pat Example, 1 Example St, Nashville, TN 37201/, key)
    assert.match(l.footer, /advertisement/, key)
    assert.doesNotMatch(text, /\{[a-z]+\}/, `${key}: no unfilled variable`)
  }
})

test('no letter prints a banned word, date, amount, fee or dash', () => {
  const BANNED = [
    /[\u2014\u2013]/, /foreclos/i, /lender'?s? name|First Example Bank/i, /2027|January 21|01\/21|1\/21/, /\$\s?\d/, /\d\s?%|percent/i,
    /guarantee/i, /stop (the|your) sale/i, /negotiat/i, /rescue/i, /consult/i, /urgent|act now|immediately|final notice|time is running out|deadline/i,
    /owe[ds]?\b|past due|default|behind on/i, /save your home/i, /we buy|cash offer from/i,
  ]
  for (const key of KEYS) {
    const text = lib.letterText(build({}, ENV, key).letter)
    for (const re of BANNED) assert.doesNotMatch(text, re, `${key} ${re}`)
    assert.ok(text.split(/\s+/).length < 380, `${key}: short enough for one page`)
  }
})

test('the window blocks hold a name and an address and nothing else', () => {
  for (const key of KEYS) {
    const l = build({}, ENV, key).letter
    assert.equal(l.recipientLines.length, 3)
    assert.deepEqual([...l.returnLines], ['Pat Example', 'Example Auction & Realty', '1 Example St', 'Nashville, TN 37201'])
    assert.doesNotMatch([...l.returnLines, ...l.recipientLines].join(' '), /sale|trustee|auction(?!eer| &)|notice|foreclos/i)
  }
})

test('the mailed note round-trips to its template', () => {
  const l = build({}, ENV, 'follow_up').letter
  const note = lib.mailedNote('follow_up', l)
  assert.equal(note, 'Mail letter follow_up: printed and mailed to PO Box 12, Smyrna, TN 37167. Owner mailing address (assessor record).')
  assert.equal(lib.mailedTemplate(note), 'follow_up')
  assert.equal(lib.mailedTemplate('Mail letter other: x'), null)
  assert.equal(lib.mailedTemplate('called, mentioned the Mail letter first:'), null)
})

test('vendor sending is off, with or without the flag', async () => {
  assert.equal(vendor.mailSendGate({}).send, false)
  assert.match(vendor.mailSendGate({}).reasons[0], /FALCO_MAIL_SEND_ENABLED/)
  assert.equal(vendor.mailSendGate({ FALCO_MAIL_SEND_ENABLED: '1' }).send, false)
  const v = vendor.mailVendor({ FALCO_MAIL_SEND_ENABLED: '1' })
  assert.equal(v.name, 'disabled')
  assert.deepEqual({ ...(await v.send({})) }, { ok: false, reason: vendor.MAIL_SEND_DISABLED })
})

test('each letter is one US Letter page, alone or in a batch', async () => {
  const pages = (buf) => (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length
  const longOwner = { ownerName: 'VANDERBILT-MONTGOMERY, CHRISTOPHER ALEXANDER & ELIZABETH', propertyAddress: '12345 OLD HICKORY BOULEVARD NORTHWEST, HENDERSONVILLE, TN 37075' }
  const letters = KEYS.map((key) => build(longOwner, ENV, key).letter)
  for (const l of letters) {
    const one = await pdf.buildLettersPdf([l])
    assert.equal(one.subarray(0, 5).toString(), '%PDF-')
    assert.equal(pages(one), 1, l.template)
    assert.match(one.toString('latin1'), /\/MediaBox \[0 0 612 792\]/)
  }
  assert.equal(pages(await pdf.buildLettersPdf(letters)), 3)
})

test('the sample owner on the letters page is a person the letter can address', () => {
  const page = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'app', 'crm', '(app)', 'mail', 'page.tsx'), 'utf8')
  const name = page.match(/ownerName: "([^"]+)"/)[1]
  assert.equal(lib.ownerPerson(name).ok, true)
})
