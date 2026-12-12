import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseInputs } from '../src/engine/parse'
import type { Row } from '../src/engine/model'

const history = 'Date,Type,Sent Quantity,Sent Currency'
const tao = 'Coldkey,Network,Token,Timestamp,Transaction type,Debit amount'
const date = '2026-02-13'
const parse = (...texts: string[]) =>
  parseInputs(texts.map((text) => ({ text, name: 'private-name.csv' })))

function tracker(row: Row) {
  assert.equal(row.origin, 'cointracker')
  return row
}

function source(row: Row) {
  assert.equal(row.origin, 'taostats')
  return row
}

test('keeps exact Taostats amounts, same-clock rows and source references', () => {
  const text = [
    'Coldkey,Block number,Timestamp,Network,Token,Transaction type,Debit amount,Credit amount,Extrinsic ID,Additional data,Total balance,Free balance,Staked balance,Locked balance,Reserved balance,Token price in USD,Token price in TAO,Daily income,Daily income USD,Date',
    'X,005,2026-02-13T10:05:06.007+01:00,Finney,tao,,,,,,0,0,0,0,0,,1,,,2026-02-13',
    'X,005,2026-02-13T10:05:06.007+01:00,Finney,tao,Transfer in,,123456789012345678.123456789012345678,005-01,data,,,,,,,1,,,',
    'X,005,2026-02-13T10:05:06.007+01:00,Finney,tao,fee,.00005,,005-01,root_staking_fee,,,,,,,1,,,',
    'X,005,2026-02-13T10:05:06.007+01:00,Finney,tao,token-swap,0004.0500,,005-01,sn8,,,,,,112.00000,1,,,',
  ].join('\n')
  const { rows, sources, findings } = parseInputs([{ name: 'demo.csv', sha256: 'a'.repeat(64), text }])
  assert.deepEqual(sources, [
    { id: 'f1', name: 'demo.csv', origin: 'taostats', count: 4, sha256: 'a'.repeat(64) },
  ])
  assert.deepEqual(findings, [])
  const [opening, transfer, fee, swap] = rows.map(source)
  assert.equal(opening.action, 'balance')
  assert.equal(opening.balance, '0')
  assert.equal(opening.staked, '0')
  assert.equal(opening.income, '')
  assert.equal(opening.priceUsd, '')
  assert.equal(transfer.action, 'transfer_in')
  assert.equal(transfer.credit, '123456789012345678.123456789012345678')
  assert.equal(fee.debit, '0.00005')
  assert.equal(fee.otherToken, '')
  assert.deepEqual(swap, {
    id: 'f1:5',
    line: 5,
    fileId: 'f1',
    origin: 'taostats',
    action: 'token_swap',
    time: '2026-02-13T09:05:06.007Z',
    precision: 'ms',
    excluded: false,
    token: 'TAO',
    wallet: 'X',
    network: 'finney',
    debit: '4.05',
    credit: '',
    priceUsd: '112',
    priceTao: '1',
    balance: '',
    staked: '',
    income: '',
    incomeUsd: '',
    extrinsic: '005-01',
    block: '005',
    otherToken: 'SN8',
    additionalRef: 3,
  })
})

test('underscored headers, BOM, semicolon, blank types and date-only income', () => {
  const text = [
    '\ufeffcoldkey;network;token;transaction_type;timestamp;date;daily_income;daily_income_usd;total_balance;staked_balance',
    'X;Nakamoto;sn9;;;2026-02-13;0;0.00;;',
    'X;Nakamoto;sn9;;2026-02-13T23:59:59.999Z;2026-02-13;0.0100;;;',
    'X;Nakamoto;sn9;;;2026-02-13;;;;5.0100',
  ].join('\r')
  const { rows, findings } = parse(text)
  assert.deepEqual(findings, [])
  const [zero, income, balance] = rows.map(source)
  assert.equal(zero.time, '2026-02-13')
  assert.equal(zero.precision, 'day')
  assert.equal(zero.action, 'income')
  assert.equal(zero.income, '0')
  assert.equal(zero.incomeUsd, '0')
  assert.equal(zero.network, 'nakamoto')
  assert.equal(income.income, '0.01')
  assert.equal(income.incomeUsd, '')
  assert.equal(income.time, '2026-02-13T23:59:59.999Z')
  assert.equal(balance.action, 'balance')
  assert.equal(balance.staked, '5.01')
  assert.equal(balance.balance, '')
})

test('history export keeps separate sides, opaque wallet names, one fee and a hash', () => {
  const csv = [
    'Date,Type,Transaction ID,Received Quantity,Received Currency,Received Cost Basis (AUD),Received Wallet,Received Address,Received Comment,Sent Quantity,Sent Currency,Sent Cost Basis (AUD),Sent Wallet,Sent Address,Sent Comment,Fee Amount,Fee Currency,Fee Cost Basis (AUD),Realized Return (AUD),Fee Realized Return (AUD),Transaction Hash',
    '2/13/26 9:05,TRANSFER,reference,2.00,tao,9,"Branch, ""B""",,,2.00,tao,3,Branch - A,,,0.05,TAO,1,-4,-1,CaseSensitiveHash',
  ].join('\n')
  const { rows, findings } = parse(csv)
  assert.deepEqual(findings, [])
  assert.deepEqual(tracker(rows[0]), {
    origin: 'cointracker',
    id: 'f1:2',
    fileId: 'f1',
    line: 2,
    action: 'transfer',
    time: '2026-02-13T09:05:00.000Z',
    precision: 'minute',
    excluded: false,
    sent: '2',
    sentToken: 'TAO',
    received: '2',
    receivedToken: 'TAO',
    fee: '0.05',
    feeToken: 'TAO',
    sentWallet: 'Branch - A',
    receivedWallet: 'Branch, "B"',
    tx: 'CaseSensitiveHash',
    txId: 'reference',
    txHash: 'CaseSensitiveHash',
  })
})

test('legacy tags and ignored column do not overwrite the transaction type', () => {
  const csv = [
    'Date,Type,Transaction ID,Received Quantity,Received Currency,Received Cost Basis (USD),Received Wallet,Received Address,Received Tag,Received Comment,Sent Quantity,Sent Currency,Sent Cost Basis (USD),Sent Wallet,Sent Address,Sent Tag,Sent Comment,Fee Amount,Fee Currency,Realized Return (USD),Ignored',
    '02/13/2026 19:05:06,STAKING_REWARD,001,0.3,alpha0,9,X,,staking,,,,,,,,,,,,False',
    '02/13/2026 19:05:07,Receive,002,1,ALPHA8,9,X,,other,,,,,,,,,,,,True',
    '02/13/2026 19:05:08,SPAM,003,1,TAO,9,X,,other,,,,,,,,,,,,False',
  ].join('\n')
  const { rows, findings } = parse(csv)
  assert.deepEqual(
    rows.map((r) => r.excluded),
    [false, true, true],
  )
  assert.equal(tracker(rows[0]).tx, '001')
  assert.equal(tracker(rows[0]).receivedToken, 'ALPHA0')
  assert.equal(tracker(rows[1]).receivedToken, 'ALPHA8')
  assert.equal(rows[0].action, 'staking_reward')
  assert.deepEqual(
    findings.map((f) => [f.code, f.refs]),
    [
      ['ignored', ['f1:3']],
      ['ignored', ['f1:4']],
    ],
  )
})

test('quoted CRLF, bare CR, line breaks, embedded tabs and blank lines preserve physical positions', () => {
  const csv =
    '\ufeff\r\n"Date"\tType\tSent_Quantity\tSent_Currency\tSent_Wallet\r\n' +
    '2/13/26\tSend\t2\tTAO\t"Outer\r\nfold\ton\n""inner"""\r\n\r\n' +
    '2/14/26\tSend\t3\tTAO\tB\r'
  const { sources, rows, findings } = parse(csv, history + '\n2026-02-13,Send,5,TAO')
  assert.deepEqual(findings, [])
  assert.deepEqual(
    sources.map((s) => s.count),
    [2, 1],
  )
  assert.deepEqual(
    rows.map((r) => r.id),
    ['f1:3', 'f1:7', 'f2:2'],
  )
  assert.equal(tracker(rows[0]).sentWallet, 'Outer\r\nfold\ton\n"inner"')
  assert.equal(tracker(rows[2]).tx, '')
})

test('date parsing is independent of locale, and precision is preserved', () => {
  const cases = [
    ['02/03/2026', '2026-02-03', 'day'],
    ['2/29/24 1:03 PM', '2024-02-29T13:03:00.000Z', 'minute'],
    ['2/13/26 12:01:02 AM UTC', '2026-02-13T00:01:02.000Z', 'second'],
    ['2026-02-13 18:30:45', '2026-02-13T18:30:45.000Z', 'second'],
    ['2026-02-13T01:00+0200', '2026-02-12T23:00:00.000Z', 'minute'],
    ['2026-02-13T23:55:30.1-00:30', '2026-02-14T00:25:30.100Z', 'ms'],
    ['2026-02-13T00:00:00.000000Z', '2026-02-13T00:00:00.000Z', 'ms'],
  ]
  const { rows, findings } = parse([history, ...cases.map(([when]) => when + ',Send,5,TAO')].join('\n'))
  assert.deepEqual(findings, [])
  assert.deepEqual(
    rows.map((r) => [r.time, r.precision]),
    cases.map((c) => c.slice(1)),
  )
})

test('bad dates, invalid times and sub-millisecond precision remain excluded without date rollover', () => {
  const dates = [
    '',
    '2026-02-29',
    '2024-04-31',
    '13/02/26',
    '2/29/2023',
    '2026-02-13T24:00Z',
    '2026-01-01T10:00+14:01',
    '2026-01-01T10:60Z',
    '2026-01-01T00:00:00.123456Z',
    '2026-02-13 15:46 AEST',
  ]
  const { rows, findings } = parse([history, ...dates.map((d) => d + ',Send,1,TAO')].join('\n'))
  assert.equal(findings.length, dates.length)
  assert.ok(rows.every((r) => r.excluded && !r.time))
  assert.ok(findings.every((f) => f.code === 'invalid-date'))
})

test('negative values, exponents, commas, oversized amounts and text cannot become quantities', () => {
  const invalid = [
    '-1',
    '-0',
    '1e-6',
    '1E+6',
    '+1',
    '1.2.3',
    '"1,23"',
    '12 300',
    'one',
    'Infinity',
    'NaN',
    '9'.repeat(129),
  ]
  const { rows, findings } = parse(
    [history, ...invalid.map((value) => date + ',Send,' + value + ',TAO')].join('\n'),
  )
  assert.equal(findings.length, invalid.length)
  assert.ok(rows.map(tracker).every((r) => r.excluded && r.sent === ''))
  assert.ok(findings.every((f) => f.code === 'invalid-number'))
  assert.deepEqual(
    findings.flatMap((f) => f.refs),
    rows.map((r) => r.id),
  )
})

test('no implicit currency, network, counter-asset, timestamp or valuation', () => {
  const { rows, findings } = parse(
    [
      tao + ',Additional data,Token price in USD',
      'X,,TAO,2026-02-13,fee,2,,',
      'X,finney,TAO,2026-02-13,fee,1,ALPHA1,1e-9',
      'X,finney,TAO,2026-02-13,token_swap,2,SN1 is metadata,',
    ].join('\n'),
    'date,type,fee_amount,fee_currency\n2/13/26,FEE,.010,tao\n2/13/26,FEE,5,',
  )
  assert.equal(source(rows[0]).network, '')
  assert.equal(source(rows[1]).priceUsd, '')
  assert.equal(source(rows[2]).otherToken, '')
  assert.equal(source(rows[2]).extrinsic, '')
  assert.equal(tracker(rows[3]).fee, '0.01')
  assert.equal(tracker(rows[3]).sent, '')
  assert.equal(tracker(rows[4]).feeToken, '')
  assert.deepEqual(
    findings.map((f) => f.code),
    ['missing-source', 'invalid-number', 'missing-currency'],
  )
})

test('shifted rows, truncated records, footers and ignored rows cannot silently enter totals', () => {
  const text = [
    history + ',Ignored',
    date + ',SEND,1,TAO,false,extra',
    date + ',SEND,1,TAO',
    date + ',SEND,1,TAO,unclear',
    date + ',SEND,1,TAO,yes',
    date + ',SEND,,,false',
    '...',
  ].join('\n')
  const { rows, sources, findings } = parse(text)
  assert.equal(sources[0].count, 6)
  assert.ok(rows.every((row) => row.excluded))
  assert.deepEqual(
    findings.map((f) => f.code),
    ['row-width', 'row-width', 'invalid-status', 'ignored', 'missing-amount', 'row-width'],
  )
  assert.deepEqual(
    findings.flatMap((f) => f.refs),
    rows.map((r) => r.id),
  )
})

test('errors explain the history/import distinction and reject damaged or ambiguous headers', () => {
  const cases: [string, RegExp][] = [
    [
      'Date,Received Quantity,Received Currency,Sent Quantity,Sent Currency,Fee Amount,Fee Currency,Tag',
      /import template.*transaction history/i,
    ],
    ['Coldkey,Timestamp,Network,Token,Transaction type', /Incomplete Taostats/],
    ['Date,Type,Sent Quantity', /currency column/],
    ['Date,Type,Sent Quantity,Sent Currency,sent_quantity', /Duplicate/],
    ['Date,Type,,Sent Quantity,Sent Currency', /Invalid column/],
    ['unknown,fields', /Unrecognized/],
    [history, /no records/],
    ['\n \r', /empty/],
    [history + '\n"private-name', /Unclosed/],
    [history + '\n"private-name"oops', /Unexpected text/],
    [history + '\nprivate-name"oops', /Unexpected quote/],
    [history + '\n\u0000', /UTF-8/],
    [history + '\n' + '0'.repeat(16385), /16,384/],
    [history + '\n' + ','.repeat(128), /128 columns/],
  ]
  for (const [text, reason] of cases) {
    assert.throws(
      () => parse(text),
      (error: Error) => {
        assert.match(error.message, reason)
        assert.doesNotMatch(error.message, /private-name/)
        return true
      },
    )
  }
  const privateInput = history + '\nprivate-name,private-name,private-name,private-name'
  assert.doesNotMatch(JSON.stringify(parse(privateInput).findings), /private-name/)
})

test('supplementary date and balance errors point to safe column numbers', () => {
  const { rows, findings } = parse(
    [
      tao + ',Date,Daily income,Free balance',
      'X,finney,TAO,2026-02-13T09:00:00Z,,0,2026-02-13,0.2,0',
      'X,finney,TAO,2026-02-13T09:00:00Z,,0,2026-02-13,0.2,private-number',
      'X,finney,TAO,2026-02-13T09:00:00Z,,0,private-date,0.2,0',
      'X,finney,TAO,2026-02-13T09:00:00Z,,3,2026-02-13,0.2,0',
    ].join('\n'),
  )
  assert.equal(source(rows[0]).income, '0.2')
  assert.deepEqual(
    rows.map((r) => r.excluded),
    [false, true, true, true],
  )
  assert.deepEqual(
    findings.map((f) => f.code),
    ['invalid-number', 'invalid-date', 'mixed-amounts'],
  )
  assert.match(findings[0].next, /column 9/)
  assert.match(findings[1].next, /column 7/)
  assert.doesNotMatch(JSON.stringify(findings), /private/)
})

test('compares simultaneous Date and Timestamp on the actual UTC day', () => {
  const { rows, findings } = parse(
    [
      tao + ',Date',
      'X,finney,TAO,2026-02-13T00:05:06+01:00,fee,1,2026-02-12',
      'X,finney,TAO,2026-02-13T00:05:06+01:00,fee,1,2026-02-13',
      'X,finney,TAO,2026-02-13T23:55:00-01:00,fee,1,2026-02-14',
      'X,finney,TAO,2026-02-13T23:55:00-01:00,fee,1,2026-02-13',
    ].join('\n'),
    [
      history + ',Timestamp',
      '2/13/26 15:01,SEND,1,TAO,2026-02-13T23:01:00Z',
      '2/13/26 15:01,SEND,1,TAO,2026-02-14T15:01:00Z',
    ].join('\n'),
  )
  assert.deepEqual(
    rows.map((r) => r.excluded),
    [false, true, false, true, false, true],
  )
  assert.equal(rows[0].time, '2026-02-12T23:05:06.000Z')
  assert.deepEqual(
    findings.flatMap((f) => f.refs),
    ['f1:3', 'f1:5', 'f2:3'],
  )
  assert.ok(findings.every((f) => f.code === 'date-conflict'))
})

test('Taostats movements require one correct side, with separate handling for zero costs', () => {
  const accepted = [
    'transfer_in,0,1',
    'transfer_out,1,',
    'fee,0.01,0',
    'burned_register,1,0',
    'subnet_registration_cost,1,',
    'token_swap,2,0',
    'token_swap,,2',
    'other,,1',
    'fee,0,',
    'burned_register,0,0',
  ]
  const rejected = [
    'transfer_in,1,',
    'transfer_in,0,0',
    'transfer_out,,1',
    'transfer_out,1,1',
    'fee,,1',
    'fee,1,1',
    'burned_register,0,1',
    'subnet_registration_cost,,1',
    'token_swap,0,0',
    'token_swap,1,2',
    'other,2,2',
  ]
  const cases = [...accepted, ...rejected]
  const { rows, findings } = parse(
    [tao + ',Credit amount', ...cases.map((v) => 'X,finney,TAO,2026-02-13,' + v)].join('\n'),
  )
  for (const [index, row] of rows.entries())
    assert.equal(row.excluded, index >= accepted.length, cases[index])
  assert.equal(findings.length, rejected.length)
  assert.ok(findings.every((f) => f.code === 'invalid-direction'))
  assert.deepEqual(
    findings.flatMap((f) => f.refs),
    rows.slice(accepted.length).map((r) => r.id),
  )
})

test('ID and hash collisions keep separate identities even when the display reference agrees', () => {
  const { rows, findings } = parse(
    [
      history + ',Transaction ID,Transaction Hash',
      '2/13/26,Send,1,TAO,first,same',
      '2/13/26,Send,1,TAO,second,same',
      '2/13/26,Send,1,TAO,same,',
      '2/13/26,Send,1,TAO,,same',
    ].join('\n'),
  )
  assert.deepEqual(findings, [])
  assert.deepEqual(
    rows.map(tracker).map((r) => [r.tx, r.txId, r.txHash]),
    [
      ['same', 'first', 'same'],
      ['same', 'second', 'same'],
      ['same', 'same', ''],
      ['same', '', 'same'],
    ],
  )
})

test('source-specific address references distinguish records across files without exporting address strings', () => {
  const ct = history + ',Sent Address,Received Address\n2/13/26,Send,1,TAO,'
  const ts = tao + ',Additional data\nX,finney,TAO,2026-02-13,transfer_out,1,'
  const { rows, findings } = parse(
    ct + 'private-A,private-B',
    ct + 'private-a,private-A',
    ct + 'private-A,private-B',
    ts + 'private-C',
    ts + 'private-D',
    ts + 'private-C',
    ts,
  )
  assert.deepEqual(findings, [])
  assert.deepEqual(
    rows
      .slice(0, 3)
      .map(tracker)
      .map((r) => [r.sentAddressRef, r.receivedAddressRef]),
    [
      [1, 2],
      [3, 1],
      [1, 2],
    ],
  )
  assert.deepEqual(
    rows
      .slice(3)
      .map(source)
      .map((r) => r.additionalRef),
    [1, 2, 1, undefined],
  )
  assert.doesNotMatch(JSON.stringify({ rows, findings }), /private-/)
  const fresh = tracker(parse(ct + 'private-B,private-A').rows[0])
  assert.equal(fresh.sentAddressRef, 1)
  assert.equal(fresh.receivedAddressRef, 2)
})
