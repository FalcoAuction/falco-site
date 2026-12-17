const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const mod = { exports: {} }
new Function('require', 'exports', 'module', ts.transpileModule(fs.readFileSync('src/lib/street-view.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(() => ({}), mod.exports, mod)
const { houseHeading, streetSpot } = mod.exports

test('the camera faces the side of the street the house is on', () => {
  const south = { x: -86, y: 36 }, north = { x: -86, y: 36.001 }
  assert.equal(houseHeading(south, north, 'R'), 90)
  assert.equal(houseHeading(south, north, 'L'), 270)
  assert.equal(houseHeading(north, south, 'R'), 270)
  assert.equal(houseHeading(south, south, 'R'), null)
  assert.equal(houseHeading(south, north, ''), null)
})

test('no lookup without a numbered address, and a failed lookup never breaks the page', async () => {
  const real = global.fetch
  let calls = 0
  global.fetch = async () => { calls++; throw new Error('down') }
  try {
    for (const a of [null, '', 'Estate case 12']) assert.equal(await streetSpot(a), null)
    assert.equal(calls, 0)
    assert.equal(await streetSpot('5211 Cloister Dr, Murfreesboro, TN'), null)
    assert.equal(calls, 1)
  } finally { global.fetch = real }
})
