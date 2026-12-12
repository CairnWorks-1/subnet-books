import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Input, Report } from '../src/engine/model'
import { parseInputs } from '../src/engine/parse'
import { reconcile, type MatchOptions } from '../src/engine/reconcile'

// These cases enter through the CSV reader. Generate physical records by heading so an
// accidental column shift in a hand-written example cannot make a negative test pass.
const at = '2026-02-13T09:05:12.007Z'
const minute = '2/13/26 9:05'
const source = {
  coldkey: 'A',
  network: 'finney',
  token: 'TAO',
  timestamp: at,
  date: '',
  block_number: '901',
  extrinsic_id: '901-0004',
  transaction_type: 'transfer_out',
  debit_amount: '',
  credit_amount: '',
  additional_data: '',
  token_price_in_usd: '144.72',
  daily_income: '',
  daily_income_usd: '',
  total_balance: '',
}
const history = {
  date: minute,
  type: 'SEND',
  transaction_id: '',
  transaction_hash: '',
  sent_quantity: '',
  sent_currency: '',
  sent_wallet: '',
  sent_address: '',
  received_quantity: '',
  received_currency: '',
  received_wallet: '',
  received_address: '',
  fee_amount: '',
  fee_currency: '',
  ignored: '',
}
type SourceLine = Partial<typeof source>
type HistoryLine = Partial<typeof history>
const debit = { debit_amount: '5' }
const send = { sent_quantity: '5', sent_currency: 'TAO', sent_wallet: 'A' }
const fee = { transaction_type: 'fee', debit_amount: '.0001' }
const charge = { fee_amount: '0.0001000', fee_currency: 'TAO' }
const swapOut = { ...debit, transaction_type: 'token_swap', additional_data: 'SN8' }
const swapIn = {
  transaction_type: 'token_swap',
  credit_amount: '24',
  token: 'SN8',
  additional_data: 'TAO',
}
const trade = {
  ...send,
  type: 'TRADE',
  received_quantity: '24',
  received_currency: 'SN8',
  received_wallet: 'A',
}

function file<T extends Record<string, string>>(base: T, lines: Partial<T>[]): Input {
  const keys = Object.keys(base)
  const text = [
    keys.join(','),
    ...lines.map((line) => {
      const record: Record<string, string> = { ...base, ...line }
      return keys.map((k) => '"' + record[k].replaceAll('"', '""') + '"').join(',')
    }),
  ].join('\r\n')
  return { name: 'report.csv', text }
}

function check(rows: SourceLine[], entries: HistoryLine[] = [], options: MatchOptions = {}) {
  const files = [file(source, rows)]
  if (entries.length) files.push(file(history, entries))
  const parsed = parseInputs(files)
  assert.equal(parsed.rows.length, rows.length + entries.length)
  assert.ok(!parsed.findings.some((f) => f.code === 'row-width'))
  const result = reconcile(parsed, options)
  const index = new Map(result.rows.map((r) => [r.id, r]))
  assert.equal(index.size, parsed.rows.length, 'each physical record needs a unique reference')
  assert.equal(new Set(result.findings.map((f) => f.id)).size, result.findings.length)
  for (const f of result.findings) for (const ref of f.refs) assert.ok(index.has(ref), ref)
  const used = new Set<string>()
  const widths = { day: 86_400_000, minute: 60_000, second: 1_000, ms: 1 }
  for (const { a, b, type } of result.ties) {
    const left = index.get(a),
      right = index.get(b)
    assert.ok(left?.origin === 'taostats' && !left.excluded, a)
    assert.ok(right && !right.excluded, b)
    const width = Math.max(widths[left.precision], widths[right.precision])
    assert.equal(
      Math.floor(Date.parse(left.time) / width),
      Math.floor(Date.parse(right.time) / width),
      a + ' and ' + b + ' disagree at their common UTC precision',
    )
    if (type === 'swap') {
      assert.equal(right.origin, 'taostats')
      assert.equal(left.token, right.otherToken)
      assert.equal(right.token, left.otherToken)
      assert.ok(left.debit && left.debit !== '0' && right.credit && right.credit !== '0')
      for (const field of ['network', 'wallet', 'block', 'extrinsic'] as const) {
        assert.ok(left[field])
        assert.equal(left[field], right[field])
      }
    } else {
      assert.equal(right.origin, 'cointracker')
      assert.notEqual(width, widths.day)
      const side = type === 'income' ? 'received' : type
      const amount = type === 'income' ? left.income : side === 'received' ? left.credit : left.debit
      assert.ok(amount && amount !== '0')
      assert.equal(right[side], amount)
      const token = right[`${side}Token`]
      const mapped = options.mapNumberedAlpha ? token.replace(/^ALPHA([1-9]\d*)$/, 'SN$1') : token
      assert.equal(left.token, mapped)
      assert.ok(!['SN0', 'ALPHA0'].includes(token))
    }
    // A swap leg can also be compared against history. A receipt cannot cover
    // both a movement and an income row, and a fee can only be used once.
    for (const id of [a, b]) {
      const key = id + '/' + (type === 'income' ? 'received' : type)
      assert.ok(!used.has(key), 'reused ' + key)
      used.add(key)
    }
  }
  return result
}
const links = (r: Report) => r.ties.map((t) => [t.type, t.a, t.b].join(' ')).sort()
const flags = (r: Report, code: string) =>
  r.findings
    .filter((f) => f.code === code)
    .flatMap((f) => f.refs)
    .sort()
const held = (r: Report, ref: string) => {
  assert.ok(!r.ties.some((t) => t.a === ref || t.b === ref), ref + ' was linked')
  assert.ok(
    r.findings.some((f) => f.severity !== 'info' && f.refs.includes(ref)),
    ref + ' needs review',
  )
}

test('sub-unit differences survive large quantities and summation across an entire batch', () => {
  // Integer arithmetic is an independent oracle for the production decimal arithmetic.
  const decimal = (n: bigint) => {
    const digits = n.toString().padStart(19, '0')
    return (digits.slice(0, -18) + '.' + digits.slice(-18)).replace(/0+$/, '').replace(/\.$/, '')
  }
  const amounts = Array.from({ length: 57 }, (_, i) => 9007199254740993000000000000000000n + BigInt(i))
  const rows = amounts.map((n, i) => ({ debit_amount: decimal(n), extrinsic_id: '901-' + i }))
  const entries = amounts
    .map((n, i) => ({
      ...send,
      transaction_id: String(i),
      sent_quantity: decimal(i === 0 ? n - 1n : n) + (i === 0 ? '' : '00'),
    }))
    .reverse()
  const result = check(rows, entries)
  assert.equal(result.totals[0].debits, decimal(amounts.reduce((a, b) => a + b)))
  assert.equal(result.ties.length, amounts.length - 1)
  assert.deepEqual(flags(result, 'tao-only'), ['f1:2'])
  assert.deepEqual(flags(result, 'tracker-only'), ['f2:58'])
})

test('missing daily dollars stay missing, explicit zero and partial USD sums stay distinct', () => {
  const income = { transaction_type: '', token: 'SN8', daily_income: '0.000000001' }
  const result = check([
    income,
    { ...income, timestamp: '2026-02-14', daily_income_usd: '0.00' },
    { ...income, timestamp: '2026-02-15', daily_income_usd: '0.29' },
    { ...income, timestamp: '2026-02-16', daily_income_usd: '0.01' },
    { ...income, token: 'SN9' },
  ])
  assert.deepEqual(
    result.totals.map((t) => [t.token, t.income, t.incomeUsd, t.unpriced]),
    [
      ['SN8', '0.000000004', '0.3', 1],
      ['SN9', '0.000000001', '', 1],
    ],
  )
  assert.deepEqual(flags(result, 'income-value'), ['f1:2', 'f1:6'])
})

test('UTC offsets can cross midnight, and date-only records never imply midnight', () => {
  const result = check(
    [
      { ...debit, timestamp: '2026-02-14T00:00:00.001+01:00' },
      { debit_amount: '6', timestamp: '2026-02-13' },
      { debit_amount: '7', timestamp: '2026-02-13T00:00:00Z' },
    ],
    [
      { ...send, date: '2/13/26 11:00 PM UTC' },
      { ...send, date: '2/13/26 0:00', sent_quantity: '6' },
      { ...send, date: '2/13/26', sent_quantity: '7' },
    ],
  )
  assert.deepEqual(links(result), ['sent f1:2 f2:2'])
  assert.deepEqual(flags(result, 'date-only'), ['f1:3', 'f2:4'])
})

test('conflicting daily date and UTC timestamp cannot be silently attributed to one day', () => {
  const result = check(
    [
      { transaction_type: '', total_balance: '0' },
      { transaction_type: '', daily_income: '5', daily_income_usd: '8.50', date: '2026-03-13' },
    ],
    [
      {
        type: 'STAKING_REWARD',
        received_quantity: '5',
        received_currency: 'TAO',
        received_wallet: 'A',
      },
    ],
  )
  held(result, 'f1:3')
})

test('equal amounts do not override millisecond, second or minute disagreements', () => {
  for (const date of ['2026-02-13T09:05:12.008Z', '2/13/26 09:05:13', '2/13/26 09:06']) {
    const result = check([debit], [{ ...send, date }])
    assert.deepEqual(links(result), [], date)
    assert.deepEqual(flags(result, 'tao-only'), ['f1:2'])
    assert.deepEqual(flags(result, 'tracker-only'), ['f2:2'])
  }
  for (const date of [at, '2/13/26 09:05:12', minute]) {
    assert.deepEqual(links(check([debit], [{ ...send, date }])), ['sent f1:2 f2:2'])
  }
})

test('repeated fees only link when the recorded precision separates the candidates', () => {
  const later = '2026-02-13T09:05:24.013Z'
  const rows = [fee, { ...fee, timestamp: later, block_number: '902', extrinsic_id: '902-0004' }]
  const charges = [
    { ...charge, type: 'FEE', transaction_id: 'c1', sent_wallet: 'A' },
    { ...charge, type: 'FEE', transaction_id: 'c2', sent_wallet: 'A' },
  ]
  const ambiguous = check(rows, charges)
  assert.deepEqual(links(ambiguous), [])
  assert.deepEqual(flags(ambiguous, 'ambiguous'), ['f1:2', 'f1:3', 'f2:2', 'f2:3'])
  assert.equal(ambiguous.totals[0].fees, '0.0002')
  const exact = check(rows, [
    { ...charges[0], date: later },
    { ...charges[1], date: at },
  ])
  assert.deepEqual(links(exact), ['fee f1:2 f2:3', 'fee f1:3 f2:2'])
})

test('a coarse timestamp elsewhere in the minute cannot authorize a millisecond disagreement', () => {
  const late = {
    ...fee,
    timestamp: '2026-02-13T09:05:24.000Z',
    block_number: '902',
    extrinsic_id: '902-0001',
  }
  const exact = { ...charge, type: 'FEE', date: '2026-02-13T09:05:12.008Z' }
  const coarse = { ...charge, type: 'FEE', date: '2026-02-13T09:05:24Z' }
  for (const [rows, entries] of [
    [
      [fee, late],
      [exact, coarse],
    ],
    [
      [fee, { ...late, timestamp: coarse.date }],
      [exact, { ...coarse, date: late.timestamp }],
    ],
  ] as const) {
    const result = check([...rows], [...entries])
    assert.deepEqual(links(result), ['fee f1:3 f2:3'])
    held(result, 'f1:2')
    held(result, 'f2:2')
  }
})

test('a second-only fee does not erase distinct precise matches in another second', () => {
  const next = '2026-02-13T09:05:12.008Z'
  const rows = [
    fee,
    { ...fee, timestamp: next, extrinsic_id: '901-0005' },
    { ...fee, timestamp: '2026-02-13T09:05:24Z', block_number: '902', extrinsic_id: '902-0001' },
  ]
  const entries = [next, '2026-02-13T09:05:24Z', at].map((date) => ({ ...charge, type: 'FEE', date }))
  assert.deepEqual(links(check(rows, entries)), ['fee f1:2 f2:4', 'fee f1:3 f2:2', 'fee f1:4 f2:3'])
})

test('one receipt cannot satisfy a transfer and a daily income of the same amount', () => {
  const result = check(
    [
      { transaction_type: 'transfer_in', credit_amount: '5' },
      { transaction_type: '', daily_income: '5', daily_income_usd: '9.54' },
    ],
    [{ type: 'RECEIVE', received_quantity: '5', received_currency: 'TAO', received_wallet: 'A' }],
  )
  assert.deepEqual(links(result), [])
  assert.deepEqual(flags(result, 'ambiguous'), ['f1:2', 'f1:3', 'f2:2'])
})

test('a registration and fee are separate even when their amounts coincide', () => {
  for (const transaction_type of ['burned_register', 'subnet_registration_cost']) {
    const registration = { transaction_type, debit_amount: '0.0001' }
    const rows = [registration, fee]
    const standalone = check(rows)
    assert.deepEqual(standalone.findings, [])
    const result = check(rows, [{ ...charge, type: 'FEE', sent_wallet: 'A' }])
    assert.deepEqual(links(result), ['fee f1:3 f2:2'])
    assert.deepEqual(flags(result, 'registration'), ['f1:2', 'f1:3', 'f2:2'])
    assert.equal(result.totals[0].burns, '0.0001')
    assert.equal(result.totals[0].fees, '0.0001')
    assert.equal(result.totals[0].debits, '0.0002')
    const both = check(rows, [{ ...send, ...charge, sent_quantity: '0.0001' }])
    assert.deepEqual(links(both), ['fee f1:3 f2:2', 'sent f1:2 f2:2'])
    assert.deepEqual(both.findings, [])
  }
})

test('an explicit FEE record in a sent column cannot clear a registration debit', () => {
  const result = check(
    [{ transaction_type: 'burned_register', debit_amount: '0.0001' }],
    [{ ...send, type: 'FEE', sent_quantity: '0.0001' }],
  )
  assert.deepEqual(links(result), [])
  assert.ok(result.findings.some((f) => f.severity !== 'info'))
})

test('known directions and one positive side are required for movements', () => {
  const credit = { credit_amount: '5' }
  const bad: SourceLine[] = [
    { ...debit, transaction_type: 'transfer_in' },
    { ...credit, transaction_type: 'transfer_out' },
    { ...credit, transaction_type: 'fee' },
    { ...credit, transaction_type: 'burned_register' },
    { ...credit, ...debit },
    { ...credit, ...swapOut },
    { ...swapOut, debit_amount: '0' },
  ]
  for (const row of bad) {
    const result = check(
      [{ transaction_type: '', total_balance: '0' }, row],
      [
        {
          ...send,
          type: 'TRADE',
          received_quantity: '5',
          received_currency: 'TAO',
          received_wallet: 'A',
        },
      ],
    )
    held(result, 'f1:3')
    assert.equal(result.totals[0].debits, '0')
    assert.equal(result.totals[0].credits, '0')
  }
})

test('same clock, block and extrinsic do not turn a balance, transfer or fee into a swap', () => {
  const common = [
    { transaction_type: '', total_balance: '0' },
    { transaction_type: 'transfer_in', credit_amount: '5' },
    fee,
  ]
  const complete = check([...common, swapIn, swapOut], [{ ...trade, ...charge }])
  assert.deepEqual(links(complete), [
    'fee f1:4 f2:2',
    'received f1:5 f2:2',
    'sent f1:6 f2:2',
    'swap f1:6 f1:5',
  ])
  const missing = check([...common, swapOut], [{ ...trade, ...charge }])
  assert.deepEqual(flags(missing, 'swap-leg'), ['f1:5'])
  assert.ok(!missing.ties.some((t) => t.type === 'swap' || t.type === 'received'))
  assert.deepEqual(flags(missing, 'tracker-only'), ['f2:2'])
  assert.equal(missing.totals[0].debits, '5.0001')
})

test('every swap key component, reciprocal asset, direction and compatible time is necessary', () => {
  const changes: SourceLine[] = [
    { coldkey: 'a' },
    { network: 'nakamoto' },
    { block_number: '902' },
    { extrinsic_id: '901-0005' },
    { block_number: '' },
    { extrinsic_id: '' },
    { additional_data: '' },
    { additional_data: 'SN19' },
    { additional_data: 'SN8' },
    { token: 'SN18' },
    { debit_amount: '24', credit_amount: '' },
    { timestamp: '2026-03-13T09:05:12.007Z' },
    { timestamp: '2026-02-13T09:05:12.008Z' },
  ]
  for (const change of changes) {
    const result = check([swapOut, { ...swapIn, ...change }])
    assert.deepEqual(links(result), [], JSON.stringify(change))
    held(result, 'f1:2')
    held(result, 'f1:3')
  }
  assert.deepEqual(links(check([swapIn, { ...swapOut, timestamp: '2026-02-13T10:05:12+01:00' }])), [
    'swap f1:3 f1:2',
  ])
})

test('several plausible swap credits are held together irrespective of input order', () => {
  const third = { ...swapIn, credit_amount: '24.000000001' }
  for (const rows of [
    [swapOut, swapIn, third],
    [third, swapOut, swapIn],
    [swapIn, third, swapOut],
  ]) {
    const result = check(rows)
    assert.deepEqual(links(result), [])
    assert.deepEqual(flags(result, 'swap-ambiguous'), ['f1:2', 'f1:3', 'f1:4'])
  }
})

test('different source wallets and networks keep independent totals and pause history matching', () => {
  for (const other of [{ coldkey: 'a' }, { network: 'nakamoto' }]) {
    const result = check([debit, { ...fee, ...other }], [{ ...send, ...charge }])
    assert.deepEqual(links(result), [])
    assert.ok(result.findings.some((f) => f.code === 'scope' && f.severity !== 'info'))
    assert.deepEqual(result.totals.map((t) => t.debits).sort(), ['0.0001', '5'])
  }
})

test('separate history labels and a single inter-wallet transfer cannot pool two wallets', () => {
  const rows = [debit, { transaction_type: 'transfer_in', credit_amount: '5' }]
  const receive = {
    type: 'RECEIVE',
    received_quantity: '5',
    received_currency: 'TAO',
    received_wallet: 'B',
  }
  for (const entries of [[send, receive], [{ ...send, ...receive, type: 'TRANSFER' }]]) {
    const result = check(rows, entries)
    assert.deepEqual(links(result), [])
    assert.ok(result.findings.some((f) => f.severity !== 'info' && /wallet/i.test(f.title + f.detail)))
    assert.equal(result.totals[0].credits, '5')
    assert.equal(result.totals[0].debits, '5')
  }
})

test('ignored, malformed and zero legs cannot consume the candidate or add a second wallet', () => {
  const result = check(
    [debit],
    [
      { ...send, ignored: 'True', sent_wallet: 'B' },
      { ...send, sent_quantity: '5E0', sent_wallet: 'B' },
      { ...send, sent_quantity: '0' },
      { ...send, transaction_id: 'ok' },
    ],
  )
  assert.deepEqual(links(result), ['sent f1:2 f2:5'])
  assert.deepEqual(flags(result, 'ignored'), ['f2:2'])
  assert.deepEqual(flags(result, 'invalid-number'), ['f2:3'])
})

test('a history debit and fee must share consistent, present source references', () => {
  for (const change of [
    { extrinsic_id: '901-0005' },
    { block_number: '902' },
    { block_number: '' },
    { extrinsic_id: '' },
    { timestamp: '2026-02-13T09:05:24.000Z' },
    { timestamp: '2026-02-13T09:05:24.000Z', block_number: '902', extrinsic_id: '902-0001' },
  ]) {
    const result = check([debit, { ...fee, ...change }], [{ ...send, ...charge }])
    assert.deepEqual(links(result), [], JSON.stringify(change))
    for (const ref of ['f1:2', 'f1:3', 'f2:2']) held(result, ref)
  }
})

test('incompatible precise legs cannot hide behind a third coarse timestamp', () => {
  const result = check(
    [
      { ...debit, timestamp: '2026-02-13T09:05Z' },
      { transaction_type: 'transfer_in', credit_amount: '24', token: 'SN8' },
      { ...fee, timestamp: '2026-02-13T09:05:12.008Z' },
    ],
    [{ ...trade, ...charge }],
  )
  assert.deepEqual(links(result), [])
  held(result, 'f2:2')
})

test('crossed trade amounts cannot undo the two known reciprocal source pairs', () => {
  for (const extrinsic_id of ['901-0005', '901-0004']) {
    const rows = [
      swapOut,
      swapIn,
      { ...swapOut, extrinsic_id, debit_amount: '6', additional_data: 'SN9' },
      { ...swapIn, extrinsic_id, credit_amount: '12', token: 'SN9' },
    ]
    const sn9 = {
      ...trade,
      transaction_id: 'two',
      sent_quantity: '6',
      received_currency: 'SN9',
      received_quantity: '12',
    }
    const sn8 = { ...trade, transaction_id: 'one' }
    const correct = check(rows, [sn9, sn8])
    assert.equal(correct.ties.length, 6)
    assert.deepEqual(correct.findings, [])
    const crossed = check(rows, [
      { ...sn9, sent_quantity: '5' },
      { ...sn8, sent_quantity: '6' },
    ])
    assert.deepEqual(links(crossed), ['swap f1:2 f1:3', 'swap f1:4 f1:5'], extrinsic_id)
    held(crossed, 'f2:2')
    held(crossed, 'f2:3')
  }
})

test('transaction IDs, hashes and addresses occupy distinct namespaces when reserving overlaps', () => {
  const cases = [
    [
      { transaction_hash: '0x12', transaction_id: 'one' },
      { transaction_hash: '0x12', transaction_id: 'two' },
    ],
    [{ transaction_hash: '0x12' }, { transaction_id: '0x12' }],
    [
      { transaction_id: 'same', transaction_hash: '0x12' },
      { transaction_id: 'same', transaction_hash: '0x13' },
    ],
    [{ sent_address: 'sender-1' }, { sent_address: 'sender-2' }],
    [{ received_address: 'dest-1' }, { received_address: 'dest-2' }],
  ]
  for (const pair of cases) {
    const result = check(
      [debit],
      pair.map((row) => ({ ...send, ...row })),
    )
    assert.deepEqual(links(result), [], JSON.stringify(pair))
    assert.deepEqual(flags(result, 'duplicate'), [])
    assert.deepEqual(flags(result, 'ambiguous'), ['f1:2', 'f2:2', 'f2:3'])
  }
})

test('distinct recipients in a batch remain distinct, including a quoted multiline field', () => {
  const result = check(
    [
      { ...debit, additional_data: 'Recipient "one",\r\nbranch 1' },
      { ...debit, additional_data: 'Recipient two' },
    ],
    [send],
  )
  assert.deepEqual(links(result), [])
  assert.deepEqual(flags(result, 'ambiguous'), ['f1:2', 'f1:4', 'f2:2'])
  assert.equal(result.totals[0].debits, '10')
  assert.doesNotMatch(JSON.stringify(result), /Recipient/)
})

test('overlapping files preserve all references and never mutate the parsed inputs on re-run', () => {
  const first = file(source, [{ ...debit, additional_data: 'recipient-a' }])
  const next = file(source, [{ ...debit, additional_data: 'recipient-a', debit_amount: '05.0000' }])
  const parsed = parseInputs([first, next, file(history, [send])])
  const before = structuredClone(parsed)
  const result = reconcile(parsed)
  assert.deepEqual(parsed, before)
  assert.deepEqual(reconcile(parsed), result)
  assert.deepEqual(flags(result, 'duplicate'), ['f1:2', 'f2:2'])
  assert.equal(result.totals[0].debits, '5')
  assert.equal(result.totals[0].rows, 1)
  assert.equal(result.rows.filter((r) => r.excluded).length, 1)
  assert.deepEqual(links(result), ['sent f1:2 f3:2'])
})

test('numbered alpha mapping is opt-in, cannot consume roots, and leaves unrelated gaps visible', () => {
  const rows = [{ ...debit, token: 'SN8' }, debit]
  const alpha = { ...send, sent_currency: 'ALPHA8' }
  const roots = [
    { ...send, sent_currency: 'ALPHA0' },
    { ...send, sent_currency: 'SN0' },
  ]
  const unresolved = check(rows, [alpha, ...roots])
  assert.deepEqual(links(unresolved), [])
  assert.deepEqual(flags(unresolved, 'alpha'), ['f2:2'])
  assert.deepEqual(flags(unresolved, 'root'), ['f2:3', 'f2:4'])
  const mapped = check(rows, [alpha, ...roots], { mapNumberedAlpha: true })
  assert.deepEqual(links(mapped), ['sent f1:2 f2:2'])
  assert.deepEqual(flags(mapped, 'root'), ['f2:3', 'f2:4'])
  const unrelated = check(rows, [{ ...alpha, date: '6/13/26 09:05', sent_quantity: '1' }])
  held(unrelated, 'f1:2')
  const collision = check(rows, [alpha, { ...send, sent_currency: 'SN8' }], { mapNumberedAlpha: true })
  assert.deepEqual(links(collision), [])
  assert.deepEqual(flags(collision, 'ambiguous'), ['f1:2', 'f2:2', 'f2:3'])
})

test('large groups of unresolved rows retain every reference exactly once', () => {
  const rows = Array.from({ length: 120 }, (_, i) => ({ ...swapOut, extrinsic_id: '901-' + (i + 1) }))
  const result = check(rows)
  assert.deepEqual(flags(result, 'swap-leg'), rows.map((_, i) => 'f1:' + (i + 2)).sort())
  assert.equal(result.totals[0].debits, '600')
  assert.deepEqual(links(result), [])
})

test('different revisions of one source transfer cannot silently double its units', () => {
  const first = { ...debit, additional_data: 'same recipient', timestamp: '2026-02-13T09:05:12.000Z' }
  const revisions: SourceLine[] = [
    { token_price_in_usd: '145.99' },
    { token_price_in_usd: '' },
    { credit_amount: '0' },
    { timestamp: '2026-02-13T09:05:12Z' },
  ]
  for (const changes of revisions) {
    const files = [file(source, [first]), file(source, [{ ...first, ...changes }])]
    for (const order of [files, [...files].reverse()]) {
      const result = reconcile(parseInputs([...order, file(history, [send])]))
      assert.deepEqual(links(result), [], JSON.stringify(changes))
      assert.ok(
        result.findings.some(
          (f) => f.severity !== 'info' && f.refs.includes('f1:2') && f.refs.includes('f2:2'),
        ),
      )
      assert.ok(!result.totals.some((t) => t.debits === '10'))
      assert.equal(result.rows.length, 3)
    }
  }
})

test('conflicting daily income revisions are visible and never added together', () => {
  const day = {
    transaction_type: '',
    token: 'SN8',
    timestamp: '2026-02-13T23:59:48.000Z',
    daily_income: '0.5',
    daily_income_usd: '25',
    date: '2026-02-13',
    extrinsic_id: '',
  }
  const unaffected = {
    ...day,
    date: '2026-02-14',
    timestamp: '2026-02-14T23:59:48.000Z',
    daily_income: '0.25',
    daily_income_usd: '12.50',
    block_number: '8101',
  }
  for (const changes of [{ daily_income_usd: '26' }, { daily_income: '0.500000001' }]) {
    const result = reconcile(
      parseInputs([file(source, [day, unaffected]), file(source, [{ ...day, ...changes }])]),
    )
    held(result, 'f1:2')
    held(result, 'f2:2')
    assert.equal(result.rows.length, 3)
    assert.equal(result.totals[0].income, '0.25')
    assert.equal(result.totals[0].incomeUsd, '12.5')
  }
})

test('registration evidence cannot cite a fee with a contradictory time', () => {
  const registration = { ...debit, transaction_type: 'burned_register' }
  const wrongDay = '2026-02-14T09:05:12.007Z'
  const without = check(
    [registration, { ...fee, timestamp: wrongDay }],
    [{ ...charge, type: 'FEE', date: wrongDay }],
  )
  assert.deepEqual(flags(without, 'registration'), ['f1:2'])
  const different = check(
    [registration, { ...fee, extrinsic_id: '901-0005' }],
    [{ ...charge, type: 'FEE' }],
  )
  assert.deepEqual(flags(different, 'registration'), ['f1:2'])
})

test('an inbound history type with only a sent quantity does not clear an equal registration', () => {
  for (const type of ['RECEIVE', 'STAKING_REWARD']) {
    const result = check([{ ...debit, transaction_type: 'burned_register' }], [{ ...send, type }])
    assert.deepEqual(links(result), [], type)
    assert.ok(result.findings.some((f) => f.severity !== 'info'))
  }
})

test('a trade can never prove registration, even if both amounts and the clock agree', () => {
  const registration = { ...debit, transaction_type: 'burned_register' }
  for (const side of [{ ...send, type: 'TRADE' }, trade]) {
    const report = check([registration, fee], [{ ...side, ...charge }])
    assert.deepEqual(links(report), ['fee f1:3 f2:2'])
    assert.ok(report.findings.some((f) => f.code === 'registration'))
    assert.deepEqual(flags(report, 'tracker-direction'), ['f1:2', 'f2:2'])
    if (!('received_quantity' in side)) assert.ok(flags(report, 'trade-leg').includes('f2:2'))
  }
})

test('check one-sided history trades even when the visible side matches the source', () => {
  const outgoing = { ...send, type: 'TRADE' }
  const incoming = {
    type: 'TRADE',
    received_quantity: '24',
    received_currency: 'SN8',
    received_wallet: 'A',
  }
  for (const side of [outgoing, incoming]) {
    const complete = check([swapOut, swapIn], [side])
    assert.ok(flags(complete, 'trade-leg').includes('f2:2'))
  }
  const partial = check([swapOut], [outgoing])
  assert.deepEqual(flags(partial, 'swap-leg'), ['f1:2', 'f2:2'])
  assert.match(partial.findings.find((f) => f.code === 'swap-leg')!.detail, /CoinTracker/)
  assert.deepEqual(flags(partial, 'trade-leg'), [])
  assert.deepEqual(flags(check([swapOut, swapIn], [trade]), 'trade-leg'), [])
})
