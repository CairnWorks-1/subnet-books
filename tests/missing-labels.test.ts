import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import type { Input, Report } from '../src/engine/model'
import { parseInputs } from '../src/engine/parse'
import { reconcile } from '../src/engine/reconcile'
import { analyze, runId, startReview } from '../src/engine/run'
import { workbook } from '../src/export/workbook'

const at = '2026-01-01T12:00:00Z'
const burn = 'burned_register,.72,,SN19'
const fee = 'fee,.0001,,registration_fee'
const source = (...entries: string[]): Input => ({
  name: 'tao.csv',
  text: [
    'Timestamp,Coldkey,Network,Token,Token price in USD,Block number,Extrinsic ID,Transaction type,Debit amount,Credit amount,Additional data',
    ...entries.map((entry) => [at, 'C', 'finney', 'TAO', '100', '42', '42-1', entry].join(',')),
  ].join('\n'),
})
const fields = {
  date: at,
  type: 'TRANSFER',
  sent_quantity: '',
  sent_currency: '',
  sent_wallet: '',
  received_quantity: '',
  received_currency: '',
  received_wallet: '',
  fee_amount: '',
  fee_currency: '',
  transaction_id: '',
  transaction_hash: '',
}
type Entry = Partial<typeof fields>
const history = (...entries: Entry[]): Input => ({
  name: 'history.csv',
  text: [
    Object.keys(fields).join(','),
    ...entries.map((entry) => Object.values({ ...fields, ...entry }).join(',')),
  ].join('\n'),
})
const send = { type: 'SEND', sent_quantity: '.72', sent_currency: 'TAO', sent_wallet: 'A' }
const charge = { type: 'FEE', fee_amount: '.0001', fee_currency: 'TAO', sent_wallet: 'A' }
const transfer = {
  sent_quantity: '763.281',
  sent_currency: 'TAO',
  received_quantity: '763.281',
  received_currency: 'TAO',
  received_wallet: 'ForeignDesk',
  fee_amount: '.018764',
  fee_currency: 'TAO',
  transaction_id: 'foreignTx',
  transaction_hash: 'foreignHash',
}
const selected = { trackerWallet: 'A' }
const findings = (report: Report) => report.findings.map((f) => [f.code, f.refs])
function xml(report: Report, redacted: boolean) {
  const bytes = workbook(report, { sample: false, decisions: {}, redacted })
  return Object.values(unzipSync(bytes))
    .map((part) => strFromU8(part))
    .join('\n')
}

test('a named fee cannot assign a separate unlabeled send to a registration', async () => {
  const files = [
    source(burn, fee),
    history({ ...send, sent_wallet: '', transaction_id: 'unknownTx' }, charge),
  ]
  const browser = await startReview(files)
  assert.equal(browser.kind, 'report')
  const ordinary = browser.report
  assert.equal(ordinary.scope, undefined)
  assert.deepEqual(ordinary, await analyze(files))
  assert.deepEqual(ordinary.ties, [{ type: 'fee', a: 'f1:3', b: 'f2:3' }])
  assert.deepEqual(findings(ordinary), [
    ['registration', ['f1:2', 'f1:3', 'f2:3']],
    ['tracker-unassigned', ['f2:2']],
  ])
  assert.equal(ordinary.rows.find((r) => r.id === 'f2:2')?.excluded, true)
  assert.deepEqual(
    ordinary.findings.map((f) => f.severity),
    ['check', 'review'],
  )

  const filtered = await analyze(files, selected)
  assert.deepEqual(filtered.ties, ordinary.ties)
  assert.equal(filtered.scope?.sources[0].unassigned, 1)
  assert.notEqual(await runId(ordinary), await runId(filtered))
  for (const redacted of [false, true]) {
    const fullHistory = xml(ordinary, redacted)
    assert.doesNotMatch(fullHistory, /Wallet filter|reviewer linked/)
    assert.match(fullHistory, />tracker-unassigned<.*?>f2:2<.*?>Yes</s)
    const oneWallet = xml(filtered, redacted)
    assert.match(oneWallet, /Wallet filter v1/)
    assert.doesNotMatch(oneWallet, /unknownTx|>f2:2</)
  }
})

test('complete wallet labels and fully unlabeled exports retain their two independent links', async () => {
  const named = history(send, charge)
  const blank = history({ ...send, sent_wallet: '' }, { ...charge, sent_wallet: '' })
  const absent = {
    name: 'without-wallet-columns.csv',
    text: [
      'Date,Type,Sent Quantity,Sent Currency,Fee Amount,Fee Currency',
      at + ',SEND,.72,TAO,,',
      at + ',FEE,,,.0001,TAO',
    ].join('\n'),
  }
  for (const ledger of [named, blank, absent]) {
    const review = await startReview([source(burn, fee), ledger])
    assert.equal(review.kind, 'report')
    assert.equal(review.report.scope, undefined)
    assert.deepEqual(review.report.findings, [])
    assert.deepEqual(review.report.ties.map((t) => t.type).sort(), ['fee', 'sent'])
  }
})

test('missing ownership is checked across files in either order without mutating the input', () => {
  const named = history(charge)
  const unknown = history({ ...send, sent_wallet: '' })
  for (const entries of [
    [named, unknown],
    [unknown, named],
  ]) {
    const parsed = parseInputs([source(burn, fee), ...entries])
    const original = structuredClone(parsed)
    const report = reconcile(parsed)
    assert.deepEqual(parsed, original)
    assert.deepEqual(
      report.ties.map((t) => t.type),
      ['fee'],
    )
    assert.deepEqual(
      report.findings.map((f) => f.code),
      ['registration', 'tracker-unassigned'],
    )
  }
})

test('a label on an ignored record still signals a labeled export, but shifted columns do not', async () => {
  const unknown = history({ ...send, sent_wallet: '' })
  const ignored = history({ ...charge, type: 'IGNORED' })
  const held = await analyze([source(burn), unknown, ignored])
  assert.deepEqual(held.ties, [])
  assert.deepEqual(held.findings.find((f) => f.code === 'tracker-unassigned')?.refs, ['f2:2'])
  const shifted = history(charge)
  shifted.text += ',extra'
  const unlabeled = await analyze([source(burn), unknown, shifted])
  assert.deepEqual(unlabeled.ties, [{ type: 'sent', a: 'f1:2', b: 'f2:2' }])
  assert.deepEqual(findings(unlabeled), [['row-width', ['f3:2']]])
})

test('a missing payer, credit owner or sender holds the whole affected row out of matching', async () => {
  for (const entry of [
    { ...send, sent_wallet: '', received_wallet: 'A' },
    { ...send, received_quantity: '1', received_currency: 'TAO' },
    { ...charge, sent_wallet: '', received_wallet: 'A' },
    {
      type: 'RECEIVE',
      received_quantity: '1',
      received_currency: 'TAO',
      received_wallet: 'A',
      fee_amount: '.0001',
      fee_currency: 'TAO',
    },
  ]) {
    const rows = source(burn, fee, 'transfer_in,,1,other')
    const report = await analyze([rows, history(entry)])
    assert.deepEqual(report.ties, [])
    assert.deepEqual(report.findings.find((f) => f.code === 'tracker-unassigned')?.refs, ['f2:2'])
    assert.equal(report.scope, undefined)
  }
  const zero = { ...send, received_quantity: '0', received_currency: 'TAO' }
  const report = await analyze([source(burn), history(zero)])
  assert.equal(report.ties.length, 1)
  assert.deepEqual(report.findings, [])
})

test('an incomplete second label cannot bypass a mixed-wallet pause or the browser chooser', async () => {
  const files = [source(burn), history(send, transfer)]
  const ordinary = await analyze(files)
  assert.deepEqual(ordinary.ties, [])
  assert.deepEqual(findings(ordinary), [['tracker-wallet', []]])
  const chooser = await startReview(files)
  assert.equal(chooser.kind, 'wallets')
  assert.deepEqual(
    chooser.choices.wallets.map((w) => w.label),
    ['A', 'ForeignDesk'],
  )
})

test('a foreign recipient cannot hide an omitted payment or fee with an unknown sender', async () => {
  const files = [source(burn), history(send, transfer)]
  const report = await analyze(files, selected)
  assert.deepEqual(report.scope?.sources, [
    { fileId: 'f2', selected: 1, outside: 0, unassigned: 1, partial: 0 },
  ])
  assert.deepEqual(report.ties, [{ type: 'sent', a: 'f1:2', b: 'f2:2' }])
  assert.deepEqual(findings(report), [['tracker-unassigned', []]])
  for (const data of [JSON.stringify(report), xml(report, false), xml(report, true)]) {
    assert.doesNotMatch(data, /ForeignDesk|foreignTx|foreignHash|763\.281|0\.018764|f2:3/)
  }
  const partial = await analyze(
    [source(burn), history(send, { ...transfer, sent_wallet: 'A' })],
    selected,
  )
  assert.deepEqual(partial.scope?.sources, [
    { fileId: 'f2', selected: 2, outside: 0, unassigned: 0, partial: 1 },
  ])
  assert.deepEqual(findings(partial), [['tracker-partial', ['f2:3']]])
  const foreign = { ...transfer, sent_wallet: 'ForeignDesk' }
  const outside = await analyze([source(burn), history(send, foreign)], selected)
  assert.deepEqual(outside.scope?.sources, [
    { fileId: 'f2', selected: 1, outside: 1, unassigned: 0, partial: 0 },
  ])
  assert.deepEqual(outside.findings, [])
})

test('foreign rows need ownership for each active side and fee, including discarded invalid values', async () => {
  const ledger = history(
    send,
    { ...transfer, sent_wallet: 'ForeignDesk', received_wallet: '' },
    { ...charge, sent_wallet: '', received_wallet: 'ForeignDesk' },
    { ...transfer, sent_quantity: 'invalid', sent_currency: '', fee_amount: '', fee_currency: '' },
    { ...transfer, sent_quantity: '0', fee_amount: '0' },
    { ...charge, sent_wallet: 'ForeignDesk' },
  )
  const report = await analyze([source(burn), ledger], selected)
  assert.deepEqual(report.scope?.sources, [
    { fileId: 'f2', selected: 1, outside: 2, unassigned: 3, partial: 0 },
  ])
  assert.deepEqual(findings(report), [['tracker-unassigned', []]])
  assert.match(report.findings[0].detail, /3 CoinTracker rows/)
  assert.doesNotMatch(JSON.stringify(report), /ForeignDesk|foreignTx|invalid-number/)
})
