import test from 'node:test'
import assert from 'node:assert/strict'
import { sample } from '../src/data/sample'
import { analyze, startReview } from '../src/engine/run'
import { walletText } from '../src/ui/Wallet'
const rows = sample.slice(0, -1)
const ledger = sample.at(-1)!
const mixed = [
  ...rows,
  {
    name: 'mixed.csv',
    text:
      ledger.text.trimEnd() +
      '\n' +
      ledger.text
        .split(/\r?\n/)[1]
        .replace('DEMO-OPERATOR-01', 'Personal')
        .replace('8.32851627', '99831.443232')
        .replace('DEMO-001', 'private-extra') +
      '\n',
  },
]
test('only wallet choices go to the browser before an explicit mixed-account choice', async () => {
  const result = await startReview(mixed)
  assert.equal(result.kind, 'wallets')
  assert.deepEqual(result.choices.wallets, [
    { label: 'DEMO-OPERATOR-01', count: 19 },
    { label: 'Personal', count: 1 },
  ])
  assert.doesNotMatch(JSON.stringify(result), /99831|private-extra|mixed\.csv/)
  const selected = await startReview(mixed, { trackerWallet: 'DEMO-OPERATOR-01' })
  assert.equal(selected.kind, 'report')
  assert.equal(selected.report.rows.length, 58)
  assert.equal(selected.report.scope?.sources[0].outside, 1)
  assert.doesNotMatch(JSON.stringify(selected), /99831|private-extra|Personal|mixed\.csv/)
  assert.equal(selected.report.findings.length, 4)
  assert.equal(
    (await analyze(mixed)).findings.some((f) => f.code === 'tracker-wallet'),
    true,
  )
})
test('one wallet remains frictionless while an explicit filter is available', async () => {
  const normal = await startReview(sample)
  assert.equal(normal.kind, 'report')
  assert.equal(normal.report.scope, undefined)
  const filter = await startReview(sample, {}, true)
  assert.equal(filter.kind, 'wallets')
  assert.deepEqual(filter.choices.wallets, [{ label: 'DEMO-OPERATOR-01', count: 19 }])
  await assert.rejects(startReview(rows, {}, true), /No wallet list/)
  assert.equal((await startReview(rows)).kind, 'report')
})
test('rendered directional characters and invisible controls stay legible', () => {
  assert.equal(walletText('Main  Wallet'), 'Main  Wallet')
  assert.equal(walletText('Desk\u202E\n \u200B'), 'Desk\\u{202E}\\u{A} \\u{200B}')
})
