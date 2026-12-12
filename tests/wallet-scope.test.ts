import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { sample } from '../src/data/sample'
import type { Input, Report } from '../src/engine/model'
import { parseInputs } from '../src/engine/parse'
import { reconcile } from '../src/engine/reconcile'
import { analyze, runId } from '../src/engine/run'
import { walletChoices, WalletScopeError } from '../src/engine/scope'
import { parseNotes } from '../src/export/client'

const A = 'Custody A'
const B = 'PrivateB'
const when = '2026-01-15T10:00:01Z'
const source = {
  timestamp: when,
  coldkey: 'Coldkey-1',
  network: 'Finney',
  token: 'TAO',
  transaction_type: 'transfer_out',
  debit_amount: '5',
  credit_amount: '',
  block_number: '2',
  extrinsic_id: '2-4',
  token_price_in_usd: '100',
}
const history = {
  date: when,
  type: 'SEND',
  sent_quantity: '5',
  sent_currency: 'TAO',
  sent_wallet: A,
  received_quantity: '',
  received_currency: '',
  received_wallet: '',
  fee_amount: '',
  fee_currency: '',
  transaction_id: 'ownTx',
  transaction_hash: 'ownHash',
  sent_address: 'sender-address',
  received_address: 'destination-address',
  ignored: 'False',
  comment: '',
}
const incoming = { transaction_type: 'transfer_in', debit_amount: '', credit_amount: '6' }
const fee = { transaction_type: 'fee', debit_amount: '0.1' }
const receipt = {
  type: 'RECEIVE',
  sent_quantity: '',
  sent_currency: '',
  sent_wallet: '',
  received_quantity: '6',
  received_currency: 'TAO',
  received_wallet: A,
}
const charge = { fee_amount: '0.1', fee_currency: 'TAO' }
const shared = {
  type: 'TRANSFER',
  received_quantity: '6',
  received_currency: 'TAO',
  received_wallet: B,
  transaction_id: 'sharedTx',
  transaction_hash: 'sharedHash',
  ...charge,
}

function csv<T extends Record<string, string>>(base: T, entries: Partial<T>[]): Input {
  const keys = Object.keys(base)
  const records = entries.map((entry) => {
    const row: Record<string, string> = { ...base, ...entry }
    return keys.map((k) => '"' + row[k].replaceAll('"', '""') + '"').join(',')
  })
  return { name: 'PrivateB-account.csv', text: '\ufeff' + [keys.join(','), ...records].join('\r\n') }
}
const tao = (...entries: Partial<typeof source>[]) => csv(source, entries)
const tracker = (...entries: Partial<typeof history>[]) => csv(history, entries)
const scoped = (inputs: Input[], trackerWallet = A) => reconcile(parseInputs(inputs), { trackerWallet })
const trackerRows = (r: Report) => r.rows.filter((row) => row.origin === 'cointracker')
const refs = (r: Report, code: string) =>
  r.findings.filter((f) => f.code === code).flatMap((f) => f.refs)

test('wallet choices count records once, preserving exact labels and ignoring shifted columns', () => {
  const quoted = 'A, "desk"\r\nline 2'
  const invalidWidth = tracker({ sent_wallet: 'shifted-content' })
  invalidWidth.text += ',extra'
  const parsed = parseInputs([
    tracker(
      { sent_wallet: A, received_wallet: A },
      { ...shared },
      { sent_wallet: A.toLowerCase() },
      { sent_wallet: quoted, ignored: 'True' },
      { sent_wallet: B, date: 'invalid' },
      { sent_wallet: '' },
    ),
    tao({}),
    invalidWidth,
    tracker({ sent_wallet: quoted }),
  ])
  assert.equal(parsed.rows.find((r) => r.id === 'f3:2')?.misaligned, true)
  const expected = {
    coldkey: source.coldkey,
    network: 'finney',
    wallets: [
      { label: quoted, count: 2 },
      { label: A, count: 2 },
      { label: B, count: 2 },
      { label: A.toLowerCase(), count: 1 },
    ],
  }
  assert.deepEqual(walletChoices(parsed.rows), expected)
  assert.deepEqual(walletChoices([...parsed.rows].reverse()), expected)
  const single = parseInputs([tao({}), tracker({ sent_wallet: quoted })])
  assert.deepEqual(walletChoices(single.rows)?.wallets, [{ label: quoted, count: 1 }])
  assert.equal(reconcile(single, { trackerWallet: quoted }).ties.length, 1)
})

test('missing, stale or ambiguous wallet selections fail without echoing private data', () => {
  const shifted = tao({})
  shifted.text += ',extra'
  const unavailable = [
    [tao({})],
    [tracker({})],
    [tao({}), tracker({ sent_wallet: '' })],
    [tao({ timestamp: 'wrong' }), tracker({})],
    [tao({}), shifted, tracker({})],
    [tao({}, { coldkey: 'private-other' }), tracker({})],
    [tao({}, { coldkey: 'private-other', debit_amount: 'bad' }), tracker({})],
    [tao({}, { network: 'private-network' }), tracker({})],
    [tao({}, { coldkey: '' }), tracker({})],
  ]
  function safe(error: unknown) {
    assert.ok(error instanceof WalletScopeError)
    assert.doesNotMatch(error.message, /custody|coldkey-1|private/i)
    return true
  }
  for (const files of unavailable) {
    assert.equal(walletChoices(parseInputs(files).rows), null)
    assert.throws(() => scoped(files), safe)
  }
  const files = [tao({}), tracker({})]
  for (const stale of ['', 'Custody a', ' Custody A ', 'private label'])
    assert.throws(() => scoped(files, stale), safe)
})

test('the original bytes and physical lines survive selection, with no foreign records or findings', async () => {
  const outside = {
    date: '2024-02-08T06:55:12Z',
    sent_quantity: '7731364.213569',
    sent_wallet: B,
    transaction_id: 'outsideTx',
    transaction_hash: 'outsideHash',
    comment: 'private\r\nmultiline',
  }
  const fixture = [
    tao({}),
    tracker(
      { ...outside, ignored: 'True' },
      {
        ...shared,
        received_quantity: '845.019233',
        received_currency: 'ALPHA0',
        fee_amount: '37.89325',
      },
      {},
    ),
    tracker(outside, { ...outside, sent_quantity: '5E3' }),
  ]
  const files = fixture.map(({ name, text }) => new File([text], name))
  const plain = await analyze(files)
  assert.equal(plain.scope, undefined)
  assert.equal(plain.ties.length, 0)
  assert.ok(plain.findings.some((f) => f.code === 'tracker-wallet'))
  const report = await analyze(files, { trackerWallet: A })
  assert.deepEqual(report.scope, {
    version: 1,
    label: A,
    coldkey: source.coldkey,
    network: 'finney',
    sources: [
      { fileId: 'f2', selected: 2, outside: 1, unassigned: 0, partial: 1 },
      { fileId: 'f3', selected: 0, outside: 2, unassigned: 0, partial: 0 },
    ],
  })
  assert.deepEqual(
    report.sources.map((f) => f.count),
    [1, 3, 2],
  )
  for (const [index, file] of report.sources.entries()) {
    assert.equal(file.sha256, createHash('sha256').update(fixture[index].text).digest('hex'))
    assert.equal(file.sha256, plain.sources[index].sha256)
  }
  assert.deepEqual(report.ties, [{ type: 'sent', a: 'f1:2', b: 'f2:5' }])
  assert.deepEqual(
    report.findings.map((f) => [f.code, f.refs]),
    [['tracker-partial', ['f2:4']]],
  )
  assert.deepEqual(
    trackerRows(report).map((r) => [r.id, r.line, r.tx]),
    [
      ['f2:4', 4, ''],
      ['f2:5', 5, 'ownHash'],
    ],
  )
  const visible = JSON.stringify(report)
  assert.doesNotMatch(
    visible,
    /private|sharedTx|sharedHash|outsideTx|outsideHash|address|ALPHA0|2024-02-08/i,
  )
  for (const hidden of [outside.sent_quantity, '845.019233', '37.89325', 'f2:2', 'f3:2', 'f3:4'])
    assert.ok(!visible.includes(hidden), hidden)
})

test('unlabeled and shifted history rows are counted without retaining their contents', () => {
  const second = tracker({ sent_quantity: '50123', transaction_id: 'shiftedTx' })
  second.text += ',extra'
  const inputs = [
    tao({}),
    tracker({}, { sent_wallet: '', sent_quantity: '77889', transaction_id: 'unknownTx' }),
    second,
  ]
  const report = scoped(inputs)
  assert.deepEqual(report.scope?.sources, [
    { fileId: 'f2', selected: 1, outside: 0, unassigned: 1, partial: 0 },
    { fileId: 'f3', selected: 0, outside: 0, unassigned: 1, partial: 0 },
  ])
  assert.equal(report.ties.length, 1)
  assert.deepEqual(
    report.findings.map((f) => [f.code, f.refs]),
    [['tracker-unassigned', []]],
  )
  assert.doesNotMatch(JSON.stringify(report), /unknownTx|shiftedTx|50123|77889|f3:2|f2:3/)
  assert.throws(() => scoped([tao({}), second]), WalletScopeError)
})

test('shared and partly labeled transfers are manual evidence from the selected side only', () => {
  const sourceFile = tao({}, incoming, fee)
  for (const [sent_wallet, received_wallet] of [
    [A, B],
    [B, A],
    [A, ''],
    ['', A],
  ]) {
    const report = scoped([sourceFile, tracker({ ...shared, sent_wallet, received_wallet })])
    const [row] = trackerRows(report)
    assert.equal(row.excluded, true)
    assert.deepEqual(
      [row.sent, row.sentToken, row.sentWallet],
      sent_wallet === A ? ['5', 'TAO', A] : ['', '', ''],
    )
    assert.deepEqual(
      [row.received, row.receivedToken, row.receivedWallet],
      received_wallet === A ? ['6', 'TAO', A] : ['', '', ''],
    )
    assert.deepEqual([row.fee, row.feeToken, row.tx, row.txId, row.txHash], ['', '', '', '', ''])
    assert.deepEqual(report.ties, [])
    assert.deepEqual(refs(report, 'tracker-partial'), ['f2:2'])
    assert.ok(report.findings.some((f) => f.code === 'empty-tracker'))
  }
  const same = scoped([sourceFile, tracker({ ...shared, received_wallet: A })])
  assert.deepEqual(same.ties.map((t) => t.type).sort(), ['fee', 'received', 'sent'])
  assert.deepEqual(same.findings, [])
})

test('standalone sender fees and plain receipts can match, a receiver alone cannot establish a fee payer', () => {
  const standalone = { type: 'FEE', sent_quantity: '', sent_currency: '', ...charge }
  const report = scoped([tao(incoming, fee), tracker(receipt, standalone)])
  assert.deepEqual(report.ties, [
    { type: 'received', a: 'f1:2', b: 'f2:2' },
    { type: 'fee', a: 'f1:3', b: 'f2:3' },
  ])
  for (const record of [
    { ...receipt, ...charge },
    { ...standalone, sent_wallet: '', received_wallet: A },
  ]) {
    const unsure = scoped([tao(incoming, fee), tracker(record)])
    assert.deepEqual(unsure.ties, [])
    assert.deepEqual(refs(unsure, 'tracker-partial'), ['f2:2'])
    assert.equal(trackerRows(unsure)[0].fee, '')
  }
})

test('unlabeled fields that fail validation cannot expose shared IDs or an uncertain fee', () => {
  const hidden = { transaction_id: 'sharedTx', transaction_hash: 'sharedHash' }
  for (const fields of [
    { ...charge, received_quantity: 'bad' },
    { ...charge, received_currency: '$bad' },
    { ...receipt, sent_quantity: 'bad' },
    { ...receipt, sent_currency: '$bad' },
    { ...receipt, fee_amount: 'bad' },
    { ...receipt, fee_currency: '$bad', ignored: 'True' },
  ]) {
    const parsed = parseInputs([tao({}), tracker({ ...fields, ...hidden })])
    const original = parsed.rows[1]
    assert.ok(original.origin === 'cointracker' && original.invalidUnassignedField)
    const report = reconcile(parsed, { trackerWallet: A })
    assert.deepEqual(refs(report, 'tracker-partial'), ['f2:2'])
    const [row] = trackerRows(report)
    assert.deepEqual([row.fee, row.feeToken, row.tx, row.txId, row.txHash], ['', '', '', '', ''])
    assert.doesNotMatch(JSON.stringify(report), /sharedTx|sharedHash|invalidUnassignedField|\$bad/)
  }
})

test('scope preserves selected parser issues and distinguishes private addresses during duplicate checks', () => {
  const input = parseInputs([
    tao({}),
    tracker(
      { ignored: 'True' },
      { sent_quantity: 'not-valid' },
      { sent_wallet: B, ignored: 'True' },
      {},
      { received_address: 'another-address' },
    ),
  ])
  const before = structuredClone(input)
  const report = reconcile(input, { trackerWallet: A })
  assert.deepEqual(refs(report, 'ignored'), ['f2:2'])
  assert.deepEqual(refs(report, 'invalid-number'), ['f2:3'])
  assert.deepEqual(refs(report, 'ambiguous'), ['f1:2', 'f2:5', 'f2:6'])
  assert.equal(report.ties.length, 0)
  assert.doesNotMatch(JSON.stringify(report), /address/i)
  assert.deepEqual(input, before)
  assert.deepEqual(reconcile(input, { trackerWallet: A }), report)
  assert.deepEqual(reconcile(input), reconcile(before))
})

test('saved notes cannot cross wallet selections with identical evidence references and links', async () => {
  const files = [tao({}), tracker(shared)]
  const left = await analyze(files, { trackerWallet: A })
  const right = await analyze(files, { trackerWallet: B })
  assert.deepEqual(left.findings, right.findings)
  assert.deepEqual(left.ties, right.ties)
  assert.notEqual(await runId(left), await runId(right))
  const decisions = { R001: { status: 'follow-up', note: 'check the sender' } }
  const notes = JSON.stringify({
    format: 'subnet-books/notes-v1',
    fingerprint: await runId(left),
    decisions,
  })
  assert.deepEqual(await parseNotes(notes, left), decisions)
  await assert.rejects(parseNotes(notes, right), /another review/)
  const unfiltered = await analyze(sample)
  const selected = await analyze(sample, { trackerWallet: 'DEMO-OPERATOR-01' })
  assert.deepEqual(selected.findings, unfiltered.findings)
  assert.deepEqual(selected.ties, unfiltered.ties)
  assert.deepEqual(selected.totals, unfiltered.totals)
  assert.notEqual(await runId(selected), await runId(unfiltered))
})

test('date-only history may contain a registration debit without providing enough precision to link it', () => {
  for (const withFee of [false, true]) {
    const registration = { transaction_type: 'burned_register' }
    const dateOnly = { date: when.slice(0, 10) }
    const standalone = { type: 'FEE', sent_quantity: '', sent_currency: '', ...charge }
    const report = scoped([
      withFee ? tao(registration, fee) : tao(registration),
      withFee ? tracker(dateOnly, standalone) : tracker(dateOnly),
    ])
    const finding = report.findings.find((f) => f.code === 'registration')
    assert.ok(finding)
    assert.equal(finding.title, 'Registration debit unmatched')
    assert.doesNotMatch(finding.detail, /missing|not found|no separate|no matching/i)
    assert.match(finding.next, /filters.*precision.*debit.*fee/i)
    assert.deepEqual(refs(report, 'date-only'), ['f2:2'])
    assert.deepEqual(
      report.ties.map((t) => t.type),
      withFee ? ['fee'] : [],
    )
  }
})
