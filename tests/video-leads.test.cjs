// Video to lead tracking: the short code a keyword reply carries, the reply
// text, the intake noting the post, the per-video numbers and what the CRM
// shows. Every id, caption and person here is invented.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { NextRequest, NextResponse } = require('next/server')
// Objects built inside the vm have another realm's prototypes, so compare by value.
const plain = v => JSON.parse(JSON.stringify(v ?? null))
const same = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg)

function load(path, imports = {}, globals = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { fileName: path, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText
  vm.runInNewContext(output, { module, exports: module.exports, console, URL, URLSearchParams, AbortSignal, setTimeout, process: { env: {} }, ...globals,
    require: key => {
      if (key in imports) return imports[key]
      if (key === 'server-only') return {}
      if (key.startsWith('@/') || key.startsWith('.')) throw Error('Unexpected dependency: ' + key)
      return require(key)
    } })
  return module.exports
}

const POST_A = '3fa9c2d1-0000-4000-8000-000000000001'
const POST_B = '77b0e4aa-0000-4000-8000-000000000002'
const vl = load('src/lib/video-leads.ts')

/** A tiny PostgREST stand-in: records calls, filters rows, optional per-table error. */
function fakeDb(tables, opts = {}) {
  const calls = [], writes = [], rpcs = []
  const db = { calls, writes, rpcs,
    from(table) {
      let rows = [...(tables[table] ?? [])]
      const call = { table, filters: [] }; calls.push(call)
      const done = () => opts.errors?.[table] ? { data: null, error: opts.errors[table] } : { data: rows, error: null }
      const q = {
        select(cols) { call.cols = cols; return q },
        eq(k, v) { call.filters.push(['eq', k, v]); rows = rows.filter(r => r[k] === v); return q },
        in(k, v) { rows = rows.filter(r => v.includes(r[k])); return q },
        gte(k, v) { call.filters.push(['gte', k, v]); rows = rows.filter(r => String(r[k]) >= String(v)); return q },
        lte(k, v) { call.filters.push(['lte', k, v]); rows = rows.filter(r => String(r[k]) <= String(v)); return q },
        not(k, op, v) { if (op === 'is' && v === null) rows = rows.filter(r => r[k] != null); return q },
        order() { return q }, limit(n) { rows = rows.slice(0, n); return q }, range(lo, hi) { rows = rows.slice(lo, hi + 1); return q },
        insert(row) { call.insert = row; writes.push({ table, row }); return q },
        async single() { return opts.insert ? opts.insert(table, call.insert) : { data: { id: 'saved' }, error: null } },
        then(ok, bad) { return Promise.resolve(done()).then(ok, bad) },
      }
      return q
    },
    async rpc(name, args) { rpcs.push({ name, args }); return opts.rpcError ? { error: { message: 'missing' } } : { data: null, error: null } },
  }
  return db
}
const serverFor = db => load('src/lib/video-leads-server.ts', { '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/video-leads': vl })
const published = [{ id: POST_A, status: 'published' }, { id: POST_B, status: 'published' }]

test('a code is six hex characters of the post id and reads back cleanly', () => {
  assert.equal(vl.videoCode(POST_A), '3fa9c2')
  assert.equal(vl.videoCode(POST_A.toUpperCase()), '3fa9c2')
  for (const bad of [null, undefined, '', 'abc', '3fa9c2', 'not-a-uuid-at-all', POST_A + 'x']) assert.equal(vl.videoCode(bad), null, String(bad))
  assert.equal(vl.parseVideoCode('3fa9c2'), '3fa9c2')
  assert.equal(vl.parseVideoCode(' 3FA9C2 '), '3fa9c2')
  // A link at the end of a sentence often arrives with the full stop attached.
  assert.equal(vl.parseVideoCode('3fa9c2.'), '3fa9c2')
  same(vl.videoCodeRange('3fa9c2'), ['3fa9c200-0000-0000-0000-000000000000', '3fa9c2ff-ffff-ffff-ffff-ffffffffffff'])
})

test('malformed and tampered codes are refused before any lookup', async () => {
  const db = fakeDb({ social_posts: published })
  const server = serverFor(db)
  const bad = ['', ' ', '3fa9c', '3fa9c2d', '3fa9cg', 'zzzzzz', '3fa9c2&x=1', "3fa9c2'--", '../../etc', '<b>3fa9c2</b>', '3fa9c2'.repeat(40),
    '3fa9c2%', 'jane@example.test', '6155550100', null, undefined, 123456, {}, ['3fa9c2']]
  for (const raw of bad) {
    assert.equal(vl.parseVideoCode(raw), null, String(raw))
    assert.equal(vl.videoCodeRange(raw), null, String(raw))
    assert.equal(await server.postForVideoCode(raw), null, String(raw))
    assert.equal(await server.countVideoVisit(raw), false, String(raw))
  }
  assert.equal(db.calls.length, 0, 'a malformed code must not reach the database')
  assert.equal(db.rpcs.length, 0)
})

test('a code resolves to one published post; unknown, unpublished and ambiguous codes resolve to nothing', async () => {
  const twin = '3fa9c2ee-0000-4000-8000-000000000009'
  const server = serverFor(fakeDb({ social_posts: published }))
  assert.equal(await server.postForVideoCode('3fa9c2'), POST_A)
  assert.equal(await server.postForVideoCode('3FA9C2.'), POST_A)
  assert.equal(await server.postForVideoCode('3fa9c3'), null, 'one character changed')
  assert.equal(await server.postForVideoCode('abcdef'), null, 'well formed but no such post')
  assert.equal(await serverFor(fakeDb({ social_posts: [{ id: POST_A, status: 'scheduled' }] })).postForVideoCode('3fa9c2'), null)
  assert.equal(await serverFor(fakeDb({ social_posts: [...published, { id: twin, status: 'published' }] })).postForVideoCode('3fa9c2'), null)
  assert.equal(await serverFor(fakeDb({ social_posts: published }, { errors: { social_posts: { message: 'down' } } })).postForVideoCode('3fa9c2'), null)
  assert.equal(await serverFor(null).postForVideoCode('3fa9c2'), null)
})

test('a visit is one counter bump for a known post and nothing for an unknown one', async () => {
  const db = fakeDb({ social_posts: published })
  const server = serverFor(db)
  assert.equal(await server.countVideoVisit('3fa9c2'), true)
  same(db.rpcs.map(r => [r.name, r.args.p_post]), [['bump_social_video_visit', POST_A]])
  assert.equal(await server.countVideoVisit('abcdef'), false)
  assert.equal(db.rpcs.length, 1)
  assert.equal(db.writes.length, 0, 'a visit never inserts a row of its own')
  // Before the migration the function is missing: the visit is dropped quietly.
  assert.equal(await serverFor(fakeDb({ social_posts: published }, { rpcError: true })).countVideoVisit('3fa9c2'), false)
})

test('the visit endpoint sits behind the public form guard and answers the same for good and bad codes', async () => {
  const counted = []
  let blocked = false, guarded = []
  const route = load('src/app/api/social/visit/route.ts', {
    'next/server': { NextRequest, NextResponse }, '@/lib/video-leads': vl,
    '@/lib/public-form-guard': { guardPublicForm: async (_req, name) => { guarded.push(name); return blocked ? NextResponse.json({ ok: false }, { status: 429 }) : null } },
    '@/lib/video-leads-server': { countVideoVisit: async code => { counted.push(code); return true } },
  })
  const post = body => route.POST(new NextRequest('https://falco.llc/api/social/visit', { method: 'POST', headers: { origin: 'https://falco.llc' }, body }))
  for (const body of [JSON.stringify({ v: '3FA9C2' }), JSON.stringify({ v: 'nope' }), JSON.stringify({}), 'not json', JSON.stringify([1])]) {
    const res = await post(body)
    assert.equal(res.status, 200); same(await res.json(), { ok: true })
  }
  same(counted, ['3fa9c2'])
  assert.ok(guarded.every(n => n === 'video-visit'))
  blocked = true
  assert.equal((await post(JSON.stringify({ v: '3fa9c2' }))).status, 429)
  same(counted, ['3fa9c2'], 'a limited request counts nothing')
})

// ──────────────────────────── the reply ──────────────────────────────

function socialWith({ env = {}, posts = [], interactions = [] } = {}) {
  const sent = [], updates = []
  const db = { from(table) {
    let rows = table === 'social_posts' ? [...posts] : [...interactions]
    let patch = null
    const q = {
      select() { return q }, order() { return q }, limit() { return q }, in() { return q }, gte() { return q },
      eq(k, v) { rows = rows.filter(r => r[k] === v); return q },
      update(p) { patch = p; updates.push({ table, patch: p }); return q },
      then(ok) { return Promise.resolve({ data: patch ? rows.map(r => ({ id: r.id })) : rows, error: null }).then(ok) },
    }
    return q
  } }
  const social = load('src/lib/social.ts', {
    '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/paid-data': { paidDataEnabled: async () => false }, '@/lib/video-leads': vl,
    '@/lib/meta': { metaConfig: () => ({ token: 't' }), replyToComment: async (_cfg, platform, id, text) => { sent.push({ platform, id, text }) },
      sendDm: async () => { throw Error('No message may be sent') } },
  }, { process: { env } })
  return { social, sent, updates }
}

test('keyword replies: same wording and rotation, short, no dashes, with and without a code', () => {
  const { social } = socialWith()
  for (const [word, page] of [['GUIDE', 'falco.llc/guides'], ['Agent!', 'falco.llc/agents']]) {
    const seen = new Set()
    for (let seed = 0; seed < 6; seed++) {
      const plain = social.keywordReply(word, seed), coded = social.keywordReply(word, seed, '3fa9c2')
      seen.add(plain.text)
      assert.equal(coded.key, plain.key)
      // The only difference is the code on the page: the wording and which variant is used are untouched.
      assert.equal(coded.text.replace('?v=3fa9c2', ''), plain.text)
      assert.equal(coded.text.split(`${page}?v=3fa9c2`).length, 2, coded.text)
      assert.ok(!plain.text.includes('?v='))
      for (const t of [plain.text, coded.text]) {
        // Instagram allows 2,200 characters in a comment and Facebook far more; 120 keeps it one easy line.
        assert.ok(t.length <= 120, `${t.length}: ${t}`)
        assert.doesNotMatch(t, /[\u2014\u2013]/)
        assert.doesNotMatch(t, /https?:|www\.|utm_|&/)
        assert.equal((t.match(/falco\.llc/g) || []).length, 1)
      }
      // A bad code never reaches the public reply.
      for (const bad of ['', 'zzzzzz', '3fa9c2&x=1', 'jane@example.test', null]) assert.equal(social.keywordReply(word, seed, bad).text, plain.text)
    }
    assert.equal(seen.size, 3, 'all three variants still rotate')
  }
  assert.equal(social.keywordReply('how much is the guide?', 0, '3fa9c2'), null)
  assert.equal(social.keywordReply('guide for my agent', 0, '3fa9c2'), null)
})

test('triage: nothing is sent while SOCIAL_AUTO_REPLY is off; when on, the reply names the video the comment was on', async () => {
  const posts = [{ id: POST_A, ig_media_id: 'ig-media-1', fb_post_id: 'fb-post-1' }]
  const comment = (over = {}) => ({ id: 'c1', platform: 'instagram', kind: 'comment', external_id: 'ext-1', parent_id: 'ig-media-1', body: 'GUIDE', status: 'new', received_at: new Date().toISOString(), ...over })

  const off = socialWith({ posts, interactions: [comment()] })
  same(await off.social.triage(), { auto: 0, queued: 1 })
  assert.equal(off.sent.length, 0)

  const on = socialWith({ env: { SOCIAL_AUTO_REPLY: '1' }, posts, interactions: [comment()] })
  same(await on.social.triage(), { auto: 1, queued: 0 })
  assert.equal(on.sent.length, 1)
  assert.match(on.sent[0].text, /falco\.llc\/guides\?v=3fa9c2(?![0-9a-f])/)
  assert.equal(on.updates.at(-1).patch.sent_reply, on.sent[0].text)
  assert.equal(on.updates.at(-1).patch.triage, 'keyword_guide')

  const fb = socialWith({ env: { SOCIAL_AUTO_REPLY: '1' }, posts, interactions: [comment({ platform: 'facebook', parent_id: 'fb-post-1', body: 'agent' })] })
  await fb.social.triage()
  assert.match(fb.sent[0].text, /falco\.llc\/agents\?v=3fa9c2/)

  // A comment whose video is not in the queue still gets the plain reply.
  const unknown = socialWith({ env: { SOCIAL_AUTO_REPLY: '1' }, posts, interactions: [comment({ parent_id: 'someone-elses-media' })] })
  await unknown.social.triage()
  assert.equal(unknown.sent.length, 1)
  assert.ok(!unknown.sent[0].text.includes('?v='))
  assert.match(unknown.sent[0].text, /falco\.llc\/guides/)
})

// ──────────────────────────── the forms ──────────────────────────────

test('the form poster passes a stored code along only on the enquiry forms, and only a well-formed one', async () => {
  const bodies = []
  const store = {}
  const win = { sessionStorage: { getItem: k => (k in store ? store[k] : null) } }
  const form = load('src/app/v2/step-form.tsx', {
    'react/jsx-runtime': {}, react: {}, 'next/link': {}, '@/lib/public-input': {}, '@/lib/sms-consent': {}, '@/lib/video-leads': vl,
  }, { window: win, fetch: async (url, o) => { bodies.push([url, JSON.parse(o.body)]); return { ok: true, json: async () => ({ ok: true }) } } })
  const send = url => form.postJson(url, { fullName: 'Example Person' }, 'Fallback')

  await send('/api/homeowners/request')
  same(bodies.pop()[1], { fullName: 'Example Person' }, 'no code stored: the body is exactly what it was')
  store.falco_v = '3fa9c2'
  for (const url of ['/api/homeowners/request', '/api/agents/signup', '/api/professionals/file', '/api/inquiry']) {
    await send(url); same(bodies.pop()[1], { fullName: 'Example Person', v: '3fa9c2' }, url)
  }
  for (const url of ['/api/sms/consent', '/api/buyers/register', '/api/partners/inquiry']) {
    await send(url); same(bodies.pop()[1], { fullName: 'Example Person' }, url)
  }
  store.falco_v = '<script>'
  await send('/api/homeowners/request'); same(bodies.pop()[1], { fullName: 'Example Person' })
  // Storage switched off in the browser must not break a submission.
  win.sessionStorage.getItem = () => { throw Error('blocked') }
  assert.equal(await send('/api/homeowners/request'), null); same(bodies.pop()[1], { fullName: 'Example Person' })
})

test('the landing component keeps the code in sessionStorage only and reports one visit', () => {
  const src = fs.readFileSync('src/app/v2/video-visit.tsx', 'utf8').replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '')
  assert.match(src, /sessionStorage\.setItem\(VIDEO_CODE_STORAGE_KEY, code\)/)
  assert.doesNotMatch(src, /localStorage|document\.cookie|gtag|indexedDB/)
  assert.equal((src.match(/fetch\(/g) || []).length, 1)
  assert.match(src, /fetch\("\/api\/social\/visit"/)
  assert.match(src, /body: JSON\.stringify\(\{ v: code \}\)/)
  for (const page of ['src/app/guides/page.tsx', 'src/app/agents/page.tsx']) assert.match(fs.readFileSync(page, 'utf8'), /<VideoVisit \/>/)
})

test('each enquiry endpoint hands the code to the intake and only as a string', async () => {
  const guard = { guardPublicForm: async () => null, getClientIp: () => '192.0.2.1' }
  const cases = [
    ['src/app/api/homeowners/request/route.ts', 'submitHomeownerRequest'], ['src/app/api/agents/signup/route.ts', 'submitAgentSignup'],
    ['src/app/api/professionals/file/route.ts', 'submitProfessionalFile'], ['src/app/api/inquiry/route.ts', 'submitGeneralInquiry'],
  ]
  for (const [file, fn] of cases) {
    let stored
    const route = load(file, { 'next/server': { NextRequest, NextResponse }, '@/lib/public-form-guard': guard,
      '@/lib/public-input': load('src/lib/public-input.ts'), '@/lib/inbound-forms': { [fn]: async v => { stored = v; return { ok: true } } } })
    const post = body => route.POST(new NextRequest('https://falco.llc/api/test', { method: 'POST', headers: { origin: 'https://falco.llc' }, body: JSON.stringify(body) }))
    await post({ fullName: 'Example Person', v: '3fa9c2' }); assert.equal(stored.videoCode, '3fa9c2', file)
    await post({ fullName: 'Example Person' }); assert.equal(stored.videoCode, undefined, file)
    await post({ fullName: 'Example Person', v: { $ne: null } }); assert.equal(stored.videoCode, undefined, file)
  }
})

function intakeWith(db) {
  return load('src/lib/inbound-forms.ts', {
    resend: { Resend: class { constructor() { throw Error('No real email') } } },
    '@/lib/supabase-admin': { supabaseAdmin: db }, '@/lib/video-leads-server': serverFor(db),
  })
}
const seller = { email: 'seller@example.test', fullName: 'Example Seller', propertyAddress: '1 Example Lane' }

test('intake records the post a form came from, and nothing for a missing, unknown or malformed code', async () => {
  const db = fakeDb({ social_posts: published })
  const intake = intakeWith(db)
  assert.equal((await intake.submitHomeownerRequest({ ...seller, videoCode: '3fa9c2' })).ok, true)
  assert.equal(db.writes.at(-1).table, 'homeowner_requests')
  assert.equal(db.writes.at(-1).row.social_post_id, POST_A)
  assert.equal(db.writes.at(-1).row.referrer, '', 'the free-text referrer is left alone')

  for (const videoCode of [undefined, '', 'abcdef', '3fa9c3', 'zzzzzz', '3fa9c2; drop']) {
    assert.equal((await intake.submitHomeownerRequest({ ...seller, videoCode })).ok, true)
    assert.ok(!('social_post_id' in db.writes.at(-1).row), `stored something for ${videoCode}`)
  }
  // The code itself is never stored anywhere on the row, only the post it stands for.
  assert.ok(!JSON.stringify(db.writes.map(w => w.row)).includes('3fa9c2"'))

  const others = [
    ['submitAgentSignup', { email: 'agent@example.test', fullName: 'Example Agent', licenseNumber: '000000', brokerage: 'Example Realty', principalBroker: 'Example Broker' }],
    ['submitProfessionalFile', { email: 'pro@example.test', fullName: 'Example Attorney', location: 'Example County' }],
    ['submitGeneralInquiry', { email: 'q@example.test', fullName: 'Example Person', message: 'A question.' }],
  ]
  for (const [fn, input] of others) {
    assert.equal((await intake[fn]({ ...input, videoCode: '77b0e4' })).ok, true, fn)
    assert.equal(db.writes.at(-1).table, 'general_inquiries')
    assert.equal(db.writes.at(-1).row.social_post_id, POST_B, fn)
    await intake[fn](input)
    assert.ok(!('social_post_id' in db.writes.at(-1).row), fn)
  }
})

test('before the migration the enquiry still saves, without the note', async () => {
  const db = fakeDb({ social_posts: published }, { insert: (_t, row) => 'social_post_id' in row
    ? { data: null, error: { code: 'PGRST204', message: "Could not find the 'social_post_id' column" } } : { data: { id: 'saved' }, error: null } })
  const result = await intakeWith(db).submitHomeownerRequest({ ...seller, videoCode: '3fa9c2' })
  assert.equal(result.ok, true); assert.equal(result.id, 'saved')
  assert.equal(db.writes.length, 2)
  assert.ok(!('social_post_id' in db.writes[1].row))
  same({ ...db.writes[0].row, social_post_id: undefined }, { ...db.writes[1].row, social_post_id: undefined })
})

test('a duplicate seller with a code keeps the original and notes the video on the follow-up', async () => {
  const db = fakeDb({ social_posts: published }, { insert: table => table === 'general_inquiries' ? { data: { id: 'followup' }, error: null } : { data: null, error: { code: '23505' } } })
  const result = await intakeWith(db).submitHomeownerRequest({ ...seller, videoCode: '3fa9c2' })
  assert.equal(result.id, 'followup')
  same(db.writes.map(w => w.table), ['homeowner_requests', 'general_inquiries'], 'a duplicate is not retried as if the column were missing')
  assert.equal(db.writes[1].row.social_post_id, POST_A)
})

// ──────────────────────────── the numbers ────────────────────────────

const iso = daysAgo => new Date(Date.now() - daysAgo * 86400000).toISOString()
const POSTS = [
  { id: POST_A, caption: 'You own a house in Example County and the bank has set a date. Here is what most people miss.\n\nComment GUIDE', video_id: 'story-one', published_at: iso(3), ig_media_id: 'ig-a', fb_post_id: 'fb-a', status: 'published' },
  { id: POST_B, caption: 'Agents: the listing that will not sell', video_id: 'agents-two', published_at: iso(9), ig_media_id: 'ig-b', fb_post_id: null, status: 'published' },
  { id: '0c0c0c0c-0000-4000-8000-000000000003', caption: 'Nobody commented on this one', video_id: 'quiet', published_at: iso(1), ig_media_id: 'ig-c', fb_post_id: null, status: 'published' },
]

test('per-video numbers: comments by the media they were on, forms and visits by post, rate only with enough comments', () => {
  const parents = [...Array(8).fill('ig-a'), ...Array(4).fill('fb-a'), ...Array(3).fill('ig-b'), 'media-we-do-not-know']
  const rows = vl.videoLeadRows(POSTS, parents, [POST_A, POST_A, POST_A, POST_B, 'ffffffff-0000-4000-8000-00000000000f'],
    [{ post_id: POST_A, visits: 4 }, { post_id: POST_A, visits: 3 }, { post_id: POST_B, visits: 1 }])
  assert.equal(rows.length, 2, 'a video with nothing is left out')
  const [a, b] = rows
  same([a.id, a.comments, a.visits, a.forms], [POST_A, 12, 7, 3])
  assert.equal(a.rate, 0.25); assert.equal(vl.rateLabel(a), '25%')
  same([b.id, b.comments, b.visits, b.forms], [POST_B, 3, 1, 1])
  assert.equal(b.rate, null); assert.equal(vl.rateLabel(b), 'too few to say')
  assert.equal(vl.MIN_COMMENTS_FOR_RATE, 10)
  assert.equal(vl.videoLeadRows(POSTS, Array(9).fill('ig-a'), [POST_A], [])[0].rate, null)
  assert.equal(vl.videoLeadRows(POSTS, Array(10).fill('ig-a'), [POST_A], [])[0].rate, 0.1)
  assert.equal(vl.rateLabel({ rate: 0 }), '0%'); assert.equal(vl.rateLabel({ rate: 0.034 }), '3.4%'); assert.equal(vl.rateLabel({ rate: 1 }), '100%')
  assert.equal(a.label, 'You own a house in Example County and the bank has set a...')
  assert.equal(b.label, 'Agents: the listing that will not sell')
  assert.equal(vl.captionStart('', 60), ''); assert.equal(vl.captionStart(null), '')
})

const TABLES = () => ({
  social_posts: POSTS,
  social_interactions: [
    ...Array.from({ length: 12 }, (_, i) => ({ kind: 'comment', parent_id: i < 8 ? 'ig-a' : 'fb-a', body: i % 2 ? 'GUIDE' : 'guide please', received_at: iso(2) })),
    { kind: 'comment', parent_id: 'ig-a', body: 'What does the guide cost? My sale is in March.', received_at: iso(2) },
    { kind: 'comment', parent_id: 'ig-a', body: 'love this', received_at: iso(2) },
    { kind: 'dm', parent_id: null, body: 'guide', received_at: iso(2) },
    { kind: 'comment', parent_id: 'ig-b', body: 'AGENT', received_at: iso(8) },
    { kind: 'comment', parent_id: 'ig-a', body: 'GUIDE', received_at: iso(90) },
  ],
  homeowner_requests: [
    { id: 'h1', social_post_id: POST_A, submitted_at: iso(2) }, { id: 'h2', social_post_id: POST_A, submitted_at: iso(1) },
    { id: 'h3', social_post_id: null, submitted_at: iso(1) }, { id: 'h4', social_post_id: POST_A, submitted_at: iso(75) },
  ],
  general_inquiries: [{ id: 41, social_post_id: POST_A, submitted_at: iso(2) }, { id: 42, social_post_id: POST_B, submitted_at: iso(7) }],
  social_video_visits: [{ post_id: POST_A, day: iso(2).slice(0, 10), visits: 6 }, { post_id: POST_B, day: iso(7).slice(0, 10), visits: 2 }],
})
const isKeyword = body => /^(guide|agent)( please)?$/i.test(body.trim())

test('the table reads small indexed slices and counts only keyword comments in the window', async () => {
  const db = fakeDb(TABLES())
  const t = await serverFor(db).videoLeadTable(isKeyword)
  assert.equal(t.ready, true); assert.equal(t.days, 60); assert.equal(t.videos, 3); assert.equal(t.capped, false)
  same(t.rows.map(r => [r.id, r.comments, r.visits, r.forms, r.rate]), [[POST_A, 12, 6, 3, 0.25], [POST_B, 1, 2, 1, null]])
  for (const c of db.calls) {
    assert.notEqual(c.cols, '*', `${c.table} must name its columns`)
    assert.ok(c.filters.some(f => f[0] === 'gte'), `${c.table} must be bounded by date`)
  }
  assert.equal(db.writes.length, 0)
})

test('a missing column or table reads as not available yet, never as zero enquiries', async () => {
  const missing = { message: 'column homeowner_requests.social_post_id does not exist' }
  same(await serverFor(fakeDb(TABLES(), { errors: { homeowner_requests: missing } })).videoLeadTable(isKeyword), { ready: false })
  same(await serverFor(fakeDb(TABLES(), { errors: { social_posts: missing } })).videoLeadTable(isKeyword), { ready: false })
  same(await serverFor(null).videoLeadTable(isKeyword), { ready: false })
  // Only the visit counter missing: comments and forms still show, visits say so.
  const t = await serverFor(fakeDb(TABLES(), { errors: { social_video_visits: missing } })).videoLeadTable(isKeyword)
  assert.equal(t.ready, true); assert.equal(t.visitsReady, false); assert.equal(t.rows[0].forms, 3)
})

// ──────────────────────────── what the CRM shows ─────────────────────

async function renderTable(db) {
  const server = serverFor(db)
  const { VideoLeads } = load('src/app/crm/video-leads.tsx', { '@/lib/social': { keywordReply: b => (isKeyword(b) ? { key: 'guide', text: '' } : null) },
    '@/lib/video-leads': vl, '@/lib/video-leads-server': server })
  return renderToStaticMarkup(await VideoLeads())
}

test('/crm/social table: one row per video with its numbers, and plain words when there is nothing to show', async () => {
  const html = await renderTable(fakeDb(TABLES()))
  assert.match(html, /Videos that bring enquiries/)
  for (const head of ['Video', 'Keyword comments', 'Visits', 'Forms', 'Forms per comment']) assert.match(html, new RegExp(`<th[^>]*>${head}</th>`))
  const cells = row => [...row.matchAll(/<td class="num">([^<]*)<\/td>/g)].map(m => m[1])
  const rows = html.split('<tr').slice(2)
  assert.equal(rows.length, 2)
  assert.match(rows[0], /You own a house in Example County/); same(cells(rows[0]), ['12', '6', '3', '25%'])
  assert.match(rows[1], /Agents: the listing that will not sell/); same(cells(rows[1]), ['1', '2', '1', 'too few to say'])
  assert.doesNotMatch(html, /Nobody commented on this one/)
  assert.match(html, /Last 60 days, 3 videos posted/)
  assert.match(html, /low counts, not totals/)
  assert.doesNotMatch(html, /[\u2014\u2013]/)

  const early = await renderTable(fakeDb(TABLES(), { errors: { general_inquiries: { message: 'missing' } } }))
  assert.match(early, /Not available yet\. Apply migration 20261226000400_video_leads\.sql\./)
  assert.doesNotMatch(early, /<table|No keyword comments/)

  const quiet = await renderTable(fakeDb({ social_posts: POSTS }))
  assert.match(quiet, /No keyword comments, visits or forms from a video in the last 60 days\./)

  const noVisits = await renderTable(fakeDb(TABLES(), { errors: { social_video_visits: { message: 'missing' } } }))
  assert.match(noVisits, /Visits are not available yet\./)
  same(cells(noVisits.split('<tr').slice(2)[0]), ['12', '', '3', '25%'])
})

test('inbox: a submission that came from a video says so; the others are unchanged', async () => {
  const db = fakeDb(TABLES())
  const server = serverFor(db)
  const captions = await server.videoCaptionsForInbox('homeowner_requests')
  same(Object.keys(captions).sort(), ['h1', 'h2', 'h4'])
  assert.equal(captions.h1, 'You own a house in Example County and the bank has set a...')
  same(await server.videoCaptionsForInbox('general_inquiries'), { 41: captions.h1, 42: 'Agents: the listing that will not sell' })
  same(await serverFor(fakeDb(TABLES(), { errors: { homeowner_requests: { message: 'missing' } } })).videoCaptionsForInbox('homeowner_requests'), {})

  const { InboxItem } = load('src/app/crm/(app)/inbox/inbox-item.tsx', {
    'next/navigation': { useRouter: () => ({ refresh() {} }) }, '@/lib/admin-lead-types': load('src/lib/admin-lead-types.ts'),
    '../leads/[id]/call-actions': { CallButton: () => null },
  })
  const lead = { id: 'h1', kind: 'homeowner', submittedAt: iso(2), email: 'seller@example.test', name: 'Example Seller', summary: '1 Example Lane', details: [], status: 'new', notes: '', nextActionAt: null, lastContactedAt: null }
  const withVideo = renderToStaticMarkup(React.createElement(InboxItem, { lead, video: captions.h1 }))
  assert.match(withVideo, /<div class="meta">Came from video: You own a house in Example County and the bank has set a\.\.\.<\/div>/)
  const without = renderToStaticMarkup(React.createElement(InboxItem, { lead }))
  assert.doesNotMatch(without, /Came from video/)
  assert.match(without, /Example Seller/)
  const page = fs.readFileSync('src/app/crm/(app)/inbox/page.tsx', 'utf8')
  assert.match(page, /video=\{fromVideo\[l\.id\]\}/)
})

test('migration is additive, re-runnable and service-role only; nothing here can switch replies on', () => {
  const sql = fs.readFileSync('supabase/migrations/20261226000400_video_leads.sql', 'utf8')
  const body = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
  assert.match(body, /alter table public\.homeowner_requests add column if not exists social_post_id uuid;/)
  assert.match(body, /alter table public\.general_inquiries add column if not exists social_post_id uuid;/)
  assert.match(body, /create table if not exists public\.social_video_visits/)
  assert.match(body, /primary key \(post_id, day\)/)
  assert.match(body, /enable row level security/)
  assert.match(body, /revoke all on public\.social_video_visits from public, anon, authenticated/)
  assert.match(body, /revoke all on function public\.bump_social_video_visit\(uuid\) from public, anon, authenticated/)
  assert.doesNotMatch(body, /\bdrop\b|\bdelete\b|\btruncate\b|\breferences\b/i)
  assert.doesNotMatch(body, /alter table[^;]*not null/i, 'new columns on existing tables stay nullable')
  assert.doesNotMatch(body, /crm_visible_opportunities|promote_staged_lead|lead_quality_reasons|refresh_lead_quality/)
  assert.match(sql, /Rollback:/)
  for (const file of ['src/lib/video-leads.ts', 'src/lib/video-leads-server.ts', 'src/app/crm/video-leads.tsx', 'src/app/v2/video-visit.tsx', 'src/app/api/social/visit/route.ts']) {
    const src = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(src, /SOCIAL_AUTO_REPLY|FALCO_OUTREACH_ENABLED|FALCO_PAID_DATA_ENABLED|replyToComment|sendDm|resend/i, file)
  }
  // The growth loop's ranking and reorder do not read any of this.
  assert.doesNotMatch(fs.readFileSync('src/lib/social-growth.ts', 'utf8'), /video-leads|social_post_id|social_video_visits/)
})
