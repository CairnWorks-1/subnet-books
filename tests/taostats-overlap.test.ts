import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Input, Report } from '../src/engine/model'
import { parseInputs } from '../src/engine/parse'
import { reconcile } from '../src/engine/reconcile'

const at = '2026-01-01T12:00:00Z'
const source = (...rows: string[]): Input => ({
  name: 'source.csv',
  text: [
    'Timestamp,Coldkey,Network,Token,Token price in USD,Block number,Extrinsic ID,Transaction type,Debit amount,Credit amount,Additional data',
    ...rows.map((row) => [at, 'C', 'finney', 'TAO', '100', row].join(',')),
  ].join('\n'),
})
const shorten = (file: Input): Input => ({
  name: 'short.csv',
  text: file.text
    .split('\n')
    .map((line) => line.slice(0, line.lastIndexOf(',')))
    .join('\n'),
})
const transfer = (amount: string, recipient: string) =>
  '42,42-1,transfer_out,' + amount + ',,' + recipient
const outgoing = transfer('5', 'Recipient')
const incoming = '42,42-1,transfer_in,,6,Sender'
const burn = '42,42-1,burned_register,.72,,SN19'
const refs = (report: Report, code: string) =>
  report.findings
    .filter((f) => f.code === code)
    .flatMap((f) => f.refs)
    .sort()

test('shorter Taostats exports cannot double debits or credits in either order', () => {
  const full = source(outgoing, incoming)
  const short = shorten(full)
  const history = {
    name: 'history.csv',
    text: [
      'Date,Type,Sent Quantity,Sent Currency,Received Quantity,Received Currency',
      at + ',SEND,5,TAO,,',
      at + ',RECEIVE,,,6,TAO',
    ].join('\n'),
  }
  for (const files of [
    [full, short],
    [short, full],
  ]) {
    const parsed = parseInputs([...files, history])
    const before = structuredClone(parsed)
    const result = reconcile(parsed)
    assert.deepEqual(parsed, before)
    assert.deepEqual(reconcile(parsed), result)
    assert.equal(result.rows.length, 6)
    assert.equal(result.totals[0].debits, '5')
    assert.equal(result.totals[0].credits, '6')
    assert.equal(result.totals[0].rows, 2)
    assert.deepEqual(refs(result, 'overlap-uncertain'), ['f1:2', 'f1:3', 'f2:2', 'f2:3'])
    const detailed = files[0] === full ? 'f1' : 'f2'
    assert.deepEqual(result.ties.map((tie) => tie.a).sort(), [detailed + ':2', detailed + ':3'])
    assert.doesNotMatch(JSON.stringify(result), /Recipient|Sender/)
  }
})

test('case-sensitive recipients and coexisting unidentified payments stay separate', () => {
  const second = transfer('5', 'recipient')
  const unknown = transfer('5', '')
  for (const files of [
    [source(outgoing), source(second)],
    [source(outgoing, second)],
    [source(outgoing, unknown)],
    [source(unknown), source(outgoing, unknown)],
    [source(outgoing, unknown), source(outgoing)],
  ]) {
    const result = reconcile(parseInputs(files))
    assert.equal(result.totals[0].debits, '10')
    assert.equal(result.totals[0].rows, 2)
    assert.deepEqual(refs(result, 'overlap-uncertain'), [])
    assert.deepEqual(refs(result, 'overlap-conflict'), [])
  }
})

test('a short batch cannot collapse two known recipients or add an extra debit', () => {
  const full = source(outgoing, transfer('5', 'recipient'), transfer('6', 'other'))
  const short = shorten(full)
  for (const files of [
    [short, full],
    [full, short],
  ]) {
    const result = reconcile(parseInputs(files))
    assert.equal(result.totals[0].debits, '16')
    assert.equal(result.totals[0].rows, 3)
    assert.deepEqual(refs(result, 'overlap-uncertain'), [
      'f1:2',
      'f1:3',
      'f1:4',
      'f2:2',
      'f2:3',
      'f2:4',
    ])
    assert.equal(result.rows.filter((r) => r.excluded).length, 3)
  }
})

test('a revised quantity in a short export leaves the agreed payment eligible', () => {
  const full = source(outgoing, transfer('6', 'other'))
  const changed = shorten(source(transfer('7', 'other'), outgoing))
  for (const files of [
    [full, changed],
    [changed, full],
  ]) {
    const report = reconcile(parseInputs(files))
    assert.equal(report.totals[0].debits, '5')
    assert.equal(report.totals[0].rows, 1)
    const conflicts = refs(report, 'overlap-conflict')
    assert.deepEqual(
      report.rows
        .flatMap((r) => (r.origin === 'taostats' && conflicts.includes(r.id) ? [r.debit] : []))
        .sort(),
      ['6', '7'],
    )
  }
})

test('a possible revision cannot displace a payment observed beside it in the same file', () => {
  const first = source(outgoing, transfer('6', ''))
  const second = source(transfer('7', 'other'))
  const result = reconcile(parseInputs([first, second]))
  assert.equal(result.totals[0].debits, '5')
  assert.deepEqual(refs(result, 'overlap-conflict'), ['f1:3', 'f2:2'])

  const third = source(transfer('6', ''), transfer('7', 'other'))
  const combined = reconcile(parseInputs([first, second, third]))
  assert.equal(combined.totals[0].debits, '18')
  assert.deepEqual(refs(combined, 'overlap-conflict'), [])
})

test('a short copy of a disputed payment cannot reintroduce it', () => {
  const full = source(outgoing)
  const changed = source(transfer('6', 'Recipient'))
  const report = reconcile(parseInputs([shorten(full), full, changed]))
  assert.deepEqual(report.totals, [])
  assert.deepEqual(refs(report, 'overlap-uncertain'), ['f1:2', 'f2:2'])
  assert.deepEqual(refs(report, 'overlap-conflict'), ['f2:2', 'f3:2'])
  assert.ok(report.rows.every((row) => row.excluded))
})

test('large equal-amount batches retain every line once in the uncertainty finding', () => {
  const count = 500
  const batch = source(...Array.from({ length: count }, (_, i) => transfer('5', 'recipient-' + i)))
  const report = reconcile(parseInputs([shorten(batch), batch]))
  assert.equal(report.totals[0].rows, count)
  assert.equal(report.totals[0].debits, String(count * 5))
  assert.deepEqual(refs(report, 'overlap-uncertain'), report.rows.map((r) => r.id).sort())
})

test('a missing detail cannot join unanchored payments, different extrinsics or different assets', () => {
  const full = source(outgoing)
  for (const changed of [
    outgoing.replace('42,42-1,', ',42-1,'),
    outgoing.replace('42-1', ''),
    outgoing.replace('42-1', '42-2'),
    outgoing.replace('42,42-1,', '43,42-1,'),
  ]) {
    const report = reconcile(parseInputs([full, shorten(source(changed))]))
    assert.equal(report.totals[0].debits, '10')
    assert.deepEqual(report.findings, [])
  }
  const other = shorten(full)
  other.text = other.text.replace(',TAO,', ',SN19,')
  const report = reconcile(parseInputs([full, other]))
  assert.deepEqual(
    report.totals.map((t) => t.debits),
    ['5', '5'],
  )
  assert.deepEqual(report.findings, [])
})

test('normalized TAO and SN labels and padded decimal blocks retain their original evidence', () => {
  const first = source(burn, outgoing, incoming)
  const next = source(burn.replace('SN19', 'sn19'), outgoing, incoming)
  next.text = next.text.replaceAll(',42,42-1,', ',00042,42-1,')
  for (const files of [
    [first, next],
    [next, first],
  ]) {
    const report = reconcile(parseInputs(files))
    assert.equal(report.totals[0].debits, '5.72')
    assert.equal(report.totals[0].credits, '6')
    assert.equal(report.totals[0].burns, '0.72')
    assert.deepEqual(refs(report, 'duplicate'), ['f1:2', 'f1:3', 'f1:4', 'f2:2', 'f2:3', 'f2:4'])
    const burns = report.rows.filter((r) => r.origin === 'taostats' && r.action === 'burned_register')
    assert.deepEqual(burns.flatMap((r) => (r.origin === 'taostats' ? [r.block] : [])).sort(), [
      '00042',
      '42',
    ])
    assert.equal(new Set(burns.map((r) => r.origin === 'taostats' && r.additionalRef)).size, 2)
  }
})

test('normalization detects changed registration quantities and never equates distinct asset labels', () => {
  const changed = burn.replace('SN19', 'sn19').replace('.72', '.73').replace('42,', '00042,')
  const dispute = reconcile(parseInputs([source(burn), source(changed)]))
  assert.deepEqual(refs(dispute, 'overlap-conflict'), ['f1:2', 'f2:2'])
  assert.deepEqual(dispute.totals, [])
  const separate = reconcile(parseInputs([source(burn), source(burn.replace('SN19', 'sn20'))]))
  assert.equal(separate.totals[0].burns, '1.44')
  assert.deepEqual(separate.findings, [])
})

test('decimal block comparisons preserve large integer precision and opaque identifiers', () => {
  for (const [a, b] of [
    ['9007199254740992', '9007199254740993'],
    ['00042a', '42a'],
    ['000', ''],
  ]) {
    const report = reconcile(
      parseInputs([source(outgoing.replace('42,', a + ',')), source(outgoing.replace('42,', b + ','))]),
    )
    assert.equal(report.totals[0].debits, '10')
    assert.deepEqual(report.findings, [])
  }
})

test('swap pairing shares the padded block comparison and still requires reciprocal assets', () => {
  const debit = source('42,42-1,token_swap,5,,SN19')
  const receipt = source('00042,42-1,token_swap,,6,tao')
  receipt.text = receipt.text.replace(',TAO,', ',SN19,')
  const report = reconcile(parseInputs([debit, receipt]))
  assert.deepEqual(report.ties, [{ type: 'swap', a: 'f1:2', b: 'f2:2' }])
  assert.deepEqual(report.findings, [])
})
