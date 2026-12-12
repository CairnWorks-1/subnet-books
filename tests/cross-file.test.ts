import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Input, Report } from '../src/engine/model'
import { parseInputs } from '../src/engine/parse'
import { reconcile } from '../src/engine/reconcile'

// Synthetic reports sharing a block, extrinsic and wallet. A single extrinsic
// can legitimately contain multiple transfers and a separate network fee.
const at = '2026-11-09T12:43:12Z'
function source(...rows: string[]): Input {
  return {
    name: 'tao.csv',
    text: [
      'Coldkey,Network,Timestamp,Block number,Extrinsic ID,Token price in USD,Token,Transaction type,Debit amount,Credit amount,Additional data',
      ...rows.map((row) => 'cold-a,finney,' + at + ',9473826,9473826-0003,149.61,' + row),
    ].join('\n'),
  }
}
function history(...rows: string[]): Input {
  return {
    name: 'history.csv',
    text: [
      'Date,Type,Sent Quantity,Sent Currency,Received Quantity,Received Currency,Fee Amount,Fee Currency',
      ...rows.map((row) => '11/09/26 12:43:12,' + row),
    ].join('\n'),
  }
}
const burn = 'TAO,burned_register,0.72,,SN19'
const fee = 'TAO,fee,0.0001,,registration_fee'
const charge = 'FEE,,,,,0.0001,TAO'
const send = 'SEND,0.72,TAO,,,,'
const transfer = (amount: string, recipient = 'recipient-a') =>
  'TAO,transfer_out,' + amount + ',,' + recipient
const refs = (report: Report, code: string) =>
  report.findings
    .filter((f) => f.code === code)
    .flatMap((f) => f.refs)
    .sort()

test('different registration amounts on one extrinsic stay out of totals and links in either order', () => {
  const files = [source(burn, fee), source(burn.replace('0.72', '0.73'), fee)]
  for (const order of [files, [...files].reverse()]) {
    const parsed = parseInputs([...order, history(send, charge)])
    const before = structuredClone(parsed)
    const result = reconcile(parsed)
    assert.deepEqual(parsed, before)
    assert.equal(result.rows.length, 6)
    assert.deepEqual(refs(result, 'overlap-conflict'), ['f1:2', 'f2:2'])
    assert.deepEqual(refs(result, 'duplicate'), ['f1:3', 'f2:3'])
    assert.deepEqual(refs(result, 'tracker-only'), ['f3:2'])
    assert.deepEqual(result.ties, [{ type: 'fee', a: 'f1:3', b: 'f3:3' }])
    assert.equal(result.totals[0].debits, '0.0001')
    assert.equal(result.totals[0].burns, '0')
  }
})

test('a revised incoming amount and every copy of the disputed record remain visible', () => {
  const credit = 'TAO,transfer_in,,9.000000000000000001,from-a'
  const result = reconcile(
    parseInputs([source(credit), source(credit.replace('001,', '002,')), source(credit)]),
  )
  assert.deepEqual(refs(result, 'overlap-conflict'), ['f1:2', 'f2:2', 'f3:2'])
  assert.equal(result.rows.length, 3)
  assert.ok(result.rows.every((r) => r.excluded))
  assert.deepEqual(result.totals, [])
})

test('a revised payment in a batch leaves agreed payments and other recipients eligible', () => {
  const files = [
    source(transfer('5'), transfer('6'), transfer('3', 'recipient-b')),
    source(transfer('7'), transfer('05.000'), transfer('4', 'recipient-c')),
  ]
  for (const order of [files, [...files].reverse()]) {
    const result = reconcile(parseInputs([...order, history('SEND,5,TAO,,,,')]))
    assert.equal(result.totals[0].debits, '12')
    assert.equal(result.totals[0].rows, 3)
    assert.equal(result.ties.length, 1)
    const held = refs(result, 'overlap-conflict')
    assert.deepEqual(
      result.rows
        .flatMap((r) => (r.origin === 'taostats' && held.includes(r.id) ? [r.debit] : []))
        .sort(),
      ['6', '7'],
    )
  }
})

test('distinct payments observed together survive complete, reordered or partial repeated exports', () => {
  const whole = source(transfer('5'), transfer('6'))
  for (const files of [
    [whole],
    [whole, source(transfer('6'), transfer('05.000'))],
    [source(transfer('6')), whole],
    [whole, source(transfer('5'))],
  ]) {
    const result = reconcile(parseInputs(files))
    assert.equal(result.totals[0].debits, '11')
    assert.equal(result.totals[0].rows, 2)
    assert.deepEqual(refs(result, 'overlap-conflict'), [])
  }
})

test('same timestamp alone cannot make distinct extrinsics or missing references revisions', () => {
  const first = source(transfer('5'))
  for (const extrinsic of ['9473826-0004', '']) {
    const second = source(transfer('6'))
    second.text = second.text.replace('9473826-0003', extrinsic)
    const result = reconcile(parseInputs([first, second]))
    assert.equal(result.totals[0].debits, '11')
    assert.deepEqual(result.findings, [])
  }
})

test('fee and receipt types cannot clear a matching registration by using the sent column', () => {
  for (const type of [
    'BLOCKCHAIN_FEE',
    'EXCHANGE FEE',
    'MARGIN-FEE',
    'WITHDRAWAL_FEE',
    'MINING_REWARD',
    'OTHER INCOME',
    'STAKING',
    'PAYMENT',
  ]) {
    const result = reconcile(
      parseInputs([source(burn, fee), history(send.replace('SEND', type), charge)]),
    )
    assert.deepEqual(refs(result, 'registration'), ['f1:2', 'f1:3', 'f2:3'], type)
    const warning = type.endsWith('FEE') ? 'fee-field' : 'tracker-direction'
    assert.deepEqual(refs(result, warning), ['f2:2'], type)
    assert.deepEqual(result.ties, [{ type: 'fee', a: 'f1:3', b: 'f2:3' }], type)
    assert.equal(result.rows.length, 4)
  }
})

test('properly placed fees, credits and an ordinary send remain eligible', () => {
  for (const type of ['MINING_REWARD', 'OTHER INCOME', 'STAKING', 'PAYMENT']) {
    const result = reconcile(
      parseInputs([
        source(burn, fee, 'TAO,transfer_in,,2,from-a'),
        history(send, charge.replace('FEE', 'BLOCKCHAIN_FEE'), type + ',,,2,TAO,,'),
      ]),
    )
    assert.deepEqual(result.findings, [], type)
    assert.deepEqual(result.ties.map((tie) => tie.type).sort(), ['fee', 'received', 'sent'])
  }
})

test('the report preserves the numbered ALPHA setting even without candidate links', () => {
  const parsed = parseInputs([source(burn)])
  const standard = reconcile(parsed)
  const mapped = reconcile(parsed, { mapNumberedAlpha: true })
  assert.equal(standard.mapNumberedAlpha, false)
  assert.equal(mapped.mapNumberedAlpha, true)
  assert.deepEqual(mapped.ties, [])
  assert.deepEqual(mapped.findings, standard.findings)
})
