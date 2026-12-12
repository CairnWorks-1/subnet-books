import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { sample } from '../src/data/sample'
import { parseInputs } from '../src/engine/parse'
import { reconcile } from '../src/engine/reconcile'

test('the six sample files produce four findings with the original CSV lines', () => {
  const report = reconcile(parseInputs(sample))
  assert.deepEqual(
    report.sources.map((s) => s.count),
    [17, 7, 6, 5, 4, 19],
  )
  assert.equal(report.rows.length, 58)
  assert.equal(
    report.rows.some((row) => row.excluded),
    false,
  )
  assert.deepEqual(
    report.findings.map((f) => [f.code, f.severity, ...f.refs]),
    [
      ['registration', 'check', 'f1:4', 'f1:5', 'f6:3'],
      ['swap-leg', 'check', 'f1:17', 'f6:20'],
      ['price', 'review', 'f3:3'],
      ['root', 'review', 'f6:4'],
    ],
  )
  const count = (type: string) => report.ties.filter((t) => t.type === type).length
  assert.equal(count('swap'), 4)
  assert.equal(count('received'), 5)
  assert.equal(count('sent'), 6)
  assert.equal(count('fee'), 7)
  assert.equal(count('income'), 10)
  assert.ok(report.ties.some((t) => t.type === 'fee' && t.a === 'f1:5' && t.b === 'f6:3'))

  const [tao, ...subnets] = report.totals
  assert.equal(tao.token, 'TAO')
  assert.equal(tao.wallet, 'DEMO-OPERATOR-01')
  assert.equal(tao.credits, '8.32851627')
  assert.equal(tao.debits, '7.898485495')
  assert.equal(tao.fees, '0.0007657')
  assert.equal(tao.burns, '0.72')
  assert.deepEqual(
    subnets.map((t) => [t.token, t.credits, t.income, t.incomeUsd, t.unpriced]),
    [
      ['SN8', '23.7835', '0.117005', '0.88', 0],
      ['SN19', '38.2417', '0.181301', '0.74', 1],
      ['SN41', '19.8327', '0.034039', '0.33', 0],
      ['SN64', '31.6697', '0.033951', '0.25', 0],
    ],
  )
})

test('each correction in the walkthrough clears its own finding on in-memory copies', () => {
  // Exercise the exact CSV rows readers copy from the walkthrough.
  const guide = readFileSync(new URL('../docs/example.md', import.meta.url), 'utf8')
  const fixes = Array.from(guide.matchAll(/^```csv\r?\n([^\r\n]+)\r?\n```$/gm), (m) => m[1])
  assert.equal(fixes.length, 4)
  const [registration, credit, trade, quote] = fixes
  const files = new Map(sample.map(({ name, text }) => [name, text.trimEnd().split('\n')]))
  const tracker = files.get('demo-cointracker-transactions.csv')!
  const check = (...codes: string[]) => {
    const inputs = Array.from(files, ([name, lines]) => ({ name, text: lines.join('\n') }))
    const report = reconcile(parseInputs(inputs))
    assert.deepEqual(
      report.findings.map((f) => f.code),
      codes,
    )
    return report
  }

  tracker[2] = registration
  check('swap-leg', 'price', 'root')
  files.get('demo-taostats-SN41.csv')!.push(credit)
  tracker[19] = trade
  check('price', 'root')
  files.get('demo-taostats-SN19.csv')![2] = quote
  check('root')
  assert.match(tracker[3], /,DEMO-003,0\.00971235,ALPHA0,/)
  tracker.splice(3, 1)

  const fixed = check()
  assert.equal(fixed.rows.length, 58)
  assert.equal(fixed.ties.filter((t) => t.type === 'swap').length, 5)
  assert.equal(fixed.ties.filter((t) => t.type !== 'swap').length, 30)
  assert.equal(fixed.totals.find((t) => t.token === 'SN41')?.credits, '25.6327')
  assert.equal(fixed.totals.find((t) => t.token === 'SN19')?.unpriced, 0)
  assert.equal(fixed.totals[0].burns, '0.72')
  assert.equal(fixed.totals[0].fees, '0.0007657')
})
