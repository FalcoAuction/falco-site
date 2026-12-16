// node --test tests/crm-brain.test.cjs   (synthetic runs only)
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(file) {
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out)(mod, mod.exports, require)
  return mod.exports
}
const brain = load('src/lib/crm-brain.ts')

const run = { day: '2026-12-16', output: {
  version: 1, headline: 'Start with Elm.', not_sent: 3,
  ranked: [{ lead_id: 'b', rank: 2, why: 'Later sale.', by: 'deadline_order' }, { lead_id: 'a', rank: 1, why: 'Sale in 2 days.', by: 'model' }, { rank: 3 }],
  leads: { a: { address: '1 Elm St', county: 'davidson', lane: 'pre_foreclosure', deadline: '2026-12-18', days_left: 2 }, b: { address: '2 Oak St' } },
  changes: { first_run: false, new: [{ lead_id: 'a' }], gone: ['z'], closing_this_week: [{ lead_id: 'a' }] } } }

test('ranking is read in rank order with each lead\'s facts', () => {
  const r = brain.brainRanking(run)
  assert.deepEqual(r.ranked.map((x) => [x.leadId, x.rank, x.byModel]), [['a', 1, true], ['b', 2, false]])
  assert.equal(r.ranked[0].address, '1 Elm St')
  assert.equal(r.ranked[0].daysLeft, 2)
  assert.deepEqual([r.newIds, r.gone, r.notSent, r.closing[0].address], [['a'], 1, 3, '1 Elm St'])
})

test('a missing, failed or empty run shows nothing', () => {
  assert.equal(brain.brainRanking(null), null)
  assert.equal(brain.brainRanking({ day: '2026-12-16', output: { failed: 'max_tokens' } }), null)
  assert.equal(brain.brainRanking({ day: '2026-12-16', output: { ranked: [] } }), null)
  assert.equal(brain.brainRanking({ day: '2026-12-16', output: 'text' }), null)
  assert.deepEqual(brain.brainNotes({ day: '2026-12-16', output: { notes: 'x' } }), [])
})

test('notes that point at saved evidence come first', () => {
  const notes = brain.brainNotes({ day: '2026-12-16', output: {
    leads: { a: { address: '1 Elm St', hold: 'No fiduciary named' } },
    notes: [{ lead_id: 'b', missing_fact: 'Owner', where_to_look: 'Register', clears_when: 'Deed', evidence_may_answer: false },
            { lead_id: 'a', missing_fact: 'Fiduciary', where_to_look: 'Probate clerk', clears_when: 'Letters', evidence_may_answer: true, evidence_basis: 'Docket entry' },
            { lead_id: 'c' }] } })
  assert.deepEqual(notes.map((n) => n.leadId), ['a', 'b'])
  assert.equal(notes[0].hold, 'No fiduciary named')
  const one = brain.brainForLead(brain.brainRanking(run), notes, 'a')
  assert.deepEqual([one.ranked.rank, one.of, one.note.missingFact], [1, 2, 'Fiduciary'])
  assert.equal(brain.brainForLead(null, [], 'a').ranked, null)
})

test('age counts whole days', () => {
  assert.equal(brain.brainAgeDays('2026-12-16', new Date('2026-12-16T23:00:00Z')), 0)
  assert.equal(brain.brainAgeDays('2026-12-14', new Date('2026-12-16T01:00:00Z')), 2)
  assert.equal(brain.brainAgeDays('junk'), 999)
})
