import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Input, Report } from '../src/engine/model'
import { parseInputs } from '../src/engine/parse'
import { reconcile } from '../src/engine/reconcile'

const at = '2026-01-01T12:00:00Z'
const hashA = '0x' + 'ab'.repeat(32)
const hashB = '0x' + 'cd'.repeat(32)
const sourceFields = {
  timestamp: at,
  coldkey: 'C',
  network: 'finney',
  token: 'TAO',
  token_price_in_usd: '100',
  block_number: '42',
  extrinsic_id: '42-1',
  transaction_type: 'transfer_out',
  debit_amount: '',
  credit_amount: '',
}
const historyFields = {
  date: at,
  type: 'SEND',
  sent_quantity: '',
  sent_currency: '',
  sent_wallet: 'A',
  received_quantity: '',
  received_currency: '',
  received_wallet: '',
  fee_amount: '',
  fee_currency: '',
  transaction_id: '',
  transaction_hash: '',
}

function csv<T extends Record<string, string>>(defaults: T, rows: Partial<T>[]): Input {
  const fields = Object.keys(defaults)
  return {
    name: 'synthetic.csv',
    text: [
      fields.join(','),
      ...rows.map((row) => {
        const record = { ...defaults, ...row }
        return fields.map((field) => record[field]).join(',')
      }),
    ].join('\n'),
  }
}
const source = (...rows: Partial<typeof sourceFields>[]) => csv(sourceFields, rows)
const history = (...rows: Partial<typeof historyFields>[]) => csv(historyFields, rows)
const burn = { transaction_type: 'burned_register', debit_amount: '.72' }
const fee = { transaction_type: 'fee', debit_amount: '.0001' }
const receipt = { transaction_type: 'transfer_in', credit_amount: '.72' }
const send = { sent_quantity: '.72', sent_currency: 'TAO', transaction_id: 's' }
const charge = { type: 'FEE', fee_amount: '.0001', fee_currency: 'TAO', transaction_id: 'f' }
const selfTransfer = {
  ...send,
  type: 'TRANSFER',
  received_quantity: '.72',
  received_currency: 'TAO',
  received_wallet: 'A',
  fee_amount: '.0001',
  fee_currency: 'TAO',
}
const other = { extrinsic_id: '42-2', debit_amount: '.73' }
const review = (files: Input[]) => {
  const parsed = parseInputs(files)
  assert.deepEqual(parsed.findings, [])
  return reconcile(parsed, { trackerWallet: 'A' })
}
const links = (report: Report) => report.ties.map((tie) => [tie.type, tie.a, tie.b].join(' ')).sort()
const refs = (report: Report, code: string) =>
  report.findings
    .filter((finding) => finding.code === code)
    .flatMap((finding) => finding.refs)
    .sort()

test('a transfer returning the sent asset leaves both registration types open and its fee eligible', () => {
  for (const transaction_type of ['burned_register', 'subnet_registration_cost']) {
    for (const includeCredit of [true, false]) {
      const result = review([
        source({ ...burn, transaction_type }, fee, ...(includeCredit ? [receipt] : [])),
        history(selfTransfer),
      ])
      assert.deepEqual(links(result), [
        'fee f1:3 f2:2',
        ...(includeCredit ? ['received f1:4 f2:2'] : []),
      ])
      assert.deepEqual(refs(result, 'registration'), ['f1:2', 'f1:3', 'f2:2'])
      assert.deepEqual(refs(result, 'tracker-direction'), ['f1:2', 'f2:2'])
      assert.equal(result.totals[0].burns, '0.72')
      assert.equal(result.totals[0].fees, '0.0001')
    }
  }
})

test('a real transfer can use both sides and the fee of the same history line', () => {
  const result = review([source({ debit_amount: '.72' }, fee, receipt), history(selfTransfer)])
  assert.deepEqual(links(result), ['fee f1:3 f2:2', 'received f1:4 f2:2', 'sent f1:2 f2:2'])
  assert.deepEqual(result.findings, [])
})

test('the confirmed numbered ALPHA mapping also applies to a transfer returning the sent asset', () => {
  const result = reconcile(
    parseInputs([
      source({ ...burn, token: 'SN8' }, { ...receipt, token: 'SN8' }, fee),
      history({ ...selfTransfer, sent_currency: 'SN8', received_currency: 'ALPHA8' }),
    ]),
    { trackerWallet: 'A', mapNumberedAlpha: true },
  )
  assert.deepEqual(links(result), ['fee f1:4 f2:2', 'received f1:3 f2:2'])
  assert.deepEqual(refs(result, 'registration'), ['f1:2', 'f1:4', 'f2:2'])
})

test('revisions of one identified debit leave both extrinsics available for manual review', () => {
  for (const transaction_hash of [hashA, '']) {
    const old = history({ ...send, transaction_hash })
    const revised = history({ ...send, sent_quantity: '.73', transaction_hash })
    for (const files of [
      [old, revised],
      [revised, old],
    ]) {
      const result = review([source(burn, other, fee), ...files, history(charge)])
      assert.deepEqual(links(result), ['fee f1:4 f4:2'])
      assert.deepEqual(refs(result, 'ambiguous'), ['f2:2', 'f3:2'])
      assert.deepEqual(refs(result, 'registration'), ['f1:2', 'f1:4', 'f4:2'])
      assert.deepEqual(refs(result, 'tao-only'), ['f1:3'])
      assert.equal(result.totals[0].debits, '1.4501')
      assert.deepEqual(
        result.rows.flatMap((r) => (r.origin === 'cointracker' && r.sent ? [r.sent] : [])).sort(),
        ['0.72', '0.73'],
      )
    }
  }
})

test('a revision holds the disputed receipt and leaves the separate fee on that line eligible', () => {
  const receive = {
    type: 'RECEIVE',
    received_quantity: '.72',
    received_currency: 'TAO',
    received_wallet: 'A',
    transaction_id: 'entry',
  }
  const result = review([
    source(receipt, { ...receipt, extrinsic_id: '42-2', credit_amount: '.73' }, fee),
    history({ ...receive, fee_amount: '.0001', fee_currency: 'TAO' }),
    history({ ...receive, received_quantity: '.73' }),
  ])
  assert.deepEqual(links(result), ['fee f1:4 f2:2'])
  assert.deepEqual(refs(result, 'ambiguous'), ['f2:2', 'f3:2'])
  assert.equal(result.totals[0].credits, '1.45')
})

test('a repeated copy cannot hide cross-file revisions or change the result by import order', () => {
  const whole = history(send, { ...send, sent_quantity: '.73' })
  const repeated = history(send)
  for (const files of [
    [whole, repeated],
    [repeated, whole],
  ]) {
    const result = review([source(burn, other), ...files])
    const historyRows = result.rows.filter((row) => row.origin === 'cointracker')
    assert.deepEqual(result.ties, [])
    assert.deepEqual(refs(result, 'ambiguous'), historyRows.map((row) => row.id).sort())
    assert.equal(historyRows.filter((row) => row.excluded).length, 1)
    assert.equal(result.totals[0].debits, '1.45')
  }
})

test('a changed timestamp or asset on the same identified history field also requires review', () => {
  for (const [tao, tracker] of [
    [{ timestamp: '2026-01-01T12:01:00Z' }, { date: '2026-01-01T12:01:00Z' }],
    [{ token: 'SN8' }, { sent_currency: 'SN8' }],
  ] as const) {
    const result = review([
      source(burn, { debit_amount: '.72', extrinsic_id: '42-2', ...tao }),
      history(send),
      history({ ...send, ...tracker }),
    ])
    assert.deepEqual(result.ties, [])
    assert.deepEqual(refs(result, 'ambiguous'), ['f2:2', 'f3:2'])
  }
})

test('independent entries and hash-only batches can support separately recorded payments', () => {
  for (const [id1, id2, h1, h2] of [
    ['first', 'second', hashA, hashB],
    ['first', 'second', hashA, hashA],
    ['', '', hashA, hashA],
  ]) {
    const result = review([
      source(burn, other),
      history({ ...send, transaction_id: id1, transaction_hash: h1 }),
      history({ ...send, sent_quantity: '.73', transaction_id: id2, transaction_hash: h2 }),
    ])
    assert.deepEqual(links(result), ['sent f1:2 f2:2', 'sent f1:3 f3:2'])
    assert.deepEqual(result.findings, [])
  }
})

test('different explicit hashes on one extrinsic withhold its links and cite all source lines', () => {
  const result = review([
    source(burn, { ...fee, block_number: '00042' }, other),
    history(
      { ...send, transaction_hash: hashA },
      { ...charge, transaction_hash: hashB },
      { ...send, sent_quantity: '.73', transaction_id: 'other', transaction_hash: hashB },
    ),
  ])
  assert.deepEqual(links(result), ['sent f1:4 f2:4'])
  assert.deepEqual(refs(result, 'split-transaction'), ['f1:2', 'f1:3', 'f2:2', 'f2:3'])
  assert.equal(result.totals[0].debits, '1.4501')
  assert.equal(result.totals[0].burns, '0.72')
  assert.equal(result.totals[0].fees, '0.0001')
})

test('matching explicit hashes or missing hash evidence preserve independent fee and burn links', () => {
  for (const [principalHash, feeHash] of [
    [hashA, hashA],
    [hashA, hashA.toUpperCase()],
    [hashA, ''],
    ['', hashA],
    ['', ''],
  ]) {
    const result = review([
      source(burn, fee),
      history({ ...send, transaction_hash: principalHash }, { ...charge, transaction_hash: feeHash }),
    ])
    assert.deepEqual(links(result), ['fee f1:3 f2:3', 'sent f1:2 f2:2'])
    assert.deepEqual(result.findings, [])
  }
})

test('a hash-shaped CoinTracker ID does not supply a missing on-chain hash', () => {
  const result = review([
    source(burn, fee),
    history({ ...send, transaction_id: hashA }),
    history({ ...charge, transaction_id: hashB, transaction_hash: hashB }),
  ])
  assert.deepEqual(links(result), ['fee f1:3 f3:2', 'sent f1:2 f2:2'])
  assert.deepEqual(result.findings, [])
})
