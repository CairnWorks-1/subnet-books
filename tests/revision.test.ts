import assert from 'node:assert/strict'
import test from 'node:test'
import { sample } from '../src/data/sample'
import type { Input, Report } from '../src/engine/model'
import { compareRevision, RevisionError } from '../src/engine/revision'
import { analyze } from '../src/engine/run'

const coldkey = 'private-coldkey'
const label = 'private-selected'
const outside = 'private-outside'
const when = '2026-02-02T12:34:56Z'
const registration = {
  name: 'private-registration.csv',
  text: [
    'Coldkey,Network,Token,Timestamp,Transaction type,Debit amount,Block number,Extrinsic ID,Token price in USD',
    [coldkey, 'finney', 'TAO', when, 'burned_register', '0.72', '501', '501-2', '100'].join(','),
  ].join('\n'),
}
const fee = {
  name: 'private-fee.csv',
  text: registration.text.replace('burned_register,0.72', 'fee,0.0001'),
}
const feeOnly = [when, 'FEE', '', '', label, '0.0001', 'TAO', 'private-fee-id'].join(',')
const both = [when, 'SEND', '0.72', 'TAO', label, '0.0001', 'TAO', 'private-tx-id'].join(',')
const foreign = [when, 'SEND', '11987654', 'TAO', outside, '', '', 'private-foreign-id'].join(',')
const history = (...rows: string[]): Input => ({
  name: 'private-history.csv',
  text: [
    'Date,Type,Sent Quantity,Sent Currency,Sent Wallet,Fee Amount,Fee Currency,Transaction ID',
    ...rows,
  ].join('\n'),
})

function rejected(before: Report, after: Report, instruction: RegExp) {
  for (const [left, right] of [
    [before, after],
    [after, before],
  ]) {
    assert.throws(
      () => compareRevision(left, right),
      (error) => {
        assert.ok(error instanceof RevisionError)
        assert.match(error.message, instruction)
        assert.doesNotMatch(error.message, /private-|\.csv\b|11987654|[a-f0-9]{64}/i)
        return true
      },
    )
  }
}

test('the example gains the 0.72 registration candidate and keeps the separate 0.0001 fee', async () => {
  const originals = sample.slice(0, -1)
  const tracker = sample.at(-1)!
  const [header, ...lines] = tracker.text.trimEnd().split('\n')
  lines[1] = '11/09/2026 12:43:12,SEND,DEMO-002,,,,,,,0.72,TAO,,DEMO-OPERATOR-01,,,0.0001,TAO,,,,'
  const revised = { ...tracker, text: [header, ...lines.reverse()].join('\n') }
  const before = await analyze(sample)
  const after = await analyze([revised, ...originals])
  assert.deepEqual(compareRevision(before, after), {
    added: 1,
    lost: 0,
    stable: 28,
    beforeFindings: 4,
    afterFindings: 3,
    changes: [
      {
        kind: 'added',
        type: 'sent',
        beforeTao: 'f1:4',
        afterTao: 'f2:4',
        beforeHistory: null,
        afterHistory: 'f1:19',
      },
    ],
  })
  assert.ok(before.ties.some((t) => t.type === 'fee' && t.a === 'f1:5' && t.b === 'f6:3'))
  assert.ok(after.ties.some((t) => t.type === 'fee' && t.a === 'f2:5' && t.b === 'f1:19'))
  assert.deepEqual(compareRevision(after, before), {
    added: 0,
    lost: 1,
    stable: 28,
    beforeFindings: 3,
    afterFindings: 4,
    changes: [
      {
        kind: 'lost',
        type: 'sent',
        beforeTao: 'f2:4',
        afterTao: 'f1:4',
        beforeHistory: 'f1:19',
        afterHistory: null,
      },
    ],
  })
})

test('removing an unrelated history entry reduces the finding count without changing candidate links', async () => {
  const before = await analyze(sample)
  const tracker = sample.at(-1)!
  const revised = {
    ...tracker,
    text: tracker.text
      .split('\n')
      .filter((line) => !line.includes(',DEMO-003,'))
      .join('\n'),
  }
  const after = await analyze([...sample.slice(0, -1), revised])
  assert.deepEqual(compareRevision(before, after), {
    added: 0,
    lost: 0,
    stable: 28,
    beforeFindings: 4,
    afterFindings: 3,
    changes: [],
  })
})

test('scoped multi-wallet histories can move, split and reorder while only selected row references leave the engine', async () => {
  const scope = { trackerWallet: label }
  const before = await analyze([registration, history(foreign, feeOnly), fee], scope)
  const after = await analyze(
    [history(foreign), { ...registration, name: 'renamed.csv' }, fee, history(both, foreign)],
    scope,
  )
  after.rows.reverse()
  after.ties.reverse()
  const expected = {
    added: 1,
    lost: 0,
    stable: 1,
    beforeFindings: 1,
    afterFindings: 0,
    changes: [
      {
        kind: 'added',
        type: 'sent',
        beforeTao: 'f1:2',
        afterTao: 'f2:2',
        beforeHistory: null,
        afterHistory: 'f4:2',
      },
    ],
  }
  const untouched = structuredClone([before, after])
  const revision = compareRevision(before, after)
  assert.deepEqual(revision, expected)
  assert.deepEqual([before, after], untouched)
  const output = JSON.stringify(revision)
  assert.doesNotMatch(output, /private-|501-2|11987654|0\.72|0\.0001|2026-02-02|\.csv|[a-f0-9]{64}/)
  assert.doesNotMatch(output, /f1:3|f4:3/)
})

test('a prior candidate lost to ambiguous replacement history retains the earlier evidence reference', async () => {
  const before = await analyze([registration, fee, history(both)])
  const after = await analyze([
    history(both, both.replace('private-tx-id', 'private-other-id')),
    registration,
    fee,
  ])
  assert.ok(after.findings.some((finding) => finding.code === 'ambiguous'))
  const result = compareRevision(before, after)
  assert.deepEqual(result.changes, [
    {
      kind: 'lost',
      type: 'sent',
      beforeTao: 'f1:2',
      afterTao: 'f2:2',
      beforeHistory: 'f3:2',
      afterHistory: null,
    },
    {
      kind: 'lost',
      type: 'fee',
      beforeTao: 'f2:2',
      afterTao: 'f3:2',
      beforeHistory: 'f3:2',
      afterHistory: null,
    },
  ])
  assert.deepEqual([result.stable, result.added, result.lost], [0, 0, 2])
})

test('equal amounts on different physical lines of one original keep their own candidate history', async () => {
  const later = '2026-02-03T12:34:56Z'
  const [header, first] = registration.text.split('\n')
  const original = {
    ...registration,
    text: [
      header + ',Additional data',
      '',
      first + ',"source',
      'continuation"',
      '',
      first.replace(when, later) + ',later',
    ].join('\n'),
  }
  const send = [when, 'SEND', '0.72', 'TAO', label, '', '', 'private-tx-id'].join(',')
  const before = await analyze([original, history(send)])
  const after = await analyze([history(send.replace(when, later)), original])
  after.rows.reverse()
  assert.deepEqual(compareRevision(before, after), {
    stable: 0,
    added: 1,
    lost: 1,
    beforeFindings: 1,
    afterFindings: 1,
    changes: [
      {
        kind: 'lost',
        type: 'sent',
        beforeTao: 'f1:3',
        afterTao: 'f2:3',
        beforeHistory: 'f2:2',
        afterHistory: null,
      },
      {
        kind: 'added',
        type: 'sent',
        beforeTao: 'f1:6',
        afterTao: 'f2:6',
        beforeHistory: null,
        afterHistory: 'f1:2',
      },
    ],
  })
})

test('each original must appear once with a valid digest in the same order, even when both manifests repeat a file', async () => {
  const before = await analyze([registration, fee, history(both)])
  for (const originals of [
    [registration],
    [fee, registration],
    [registration, { ...fee, text: fee.text + '\n' }],
    [registration, fee, { ...fee, text: fee.text + '\n' }],
  ])
    rejected(before, await analyze([...originals, history(both)]), /original Taostats.*same order/i)
  const repeated = await analyze([registration, fee, fee, history(both)])
  rejected(repeated, repeated, /once each/i)
  for (const invalid of ['', 'a'.repeat(63), 'z'.repeat(64)]) {
    const incomplete = structuredClone(before)
    incomplete.sources[1].sha256 = invalid
    rejected(before, incomplete, /reopen.*SHA-256/i)
  }
})

test('absent, excluded and paused comparisons cannot become a revision with lost links', async () => {
  const before = await analyze([registration, fee, history(both)])
  rejected(before, await analyze([registration, fee]), /include a CoinTracker/i)
  rejected(
    before,
    await analyze([registration, fee, history(both.replace('SEND', 'ignored'))]),
    /eligible rows/i,
  )
  const wrongDate = { ...registration, text: registration.text.replace(when, 'invalid date') }
  rejected(before, await analyze([wrongDate, history(both)]), /eligible rows/i)
  const mixedTao = { ...fee, text: fee.text.replace(coldkey, 'private-other-coldkey') }
  rejected(before, await analyze([registration, mixedTao, history(both)]), /one wallet/i)
  rejected(before, await analyze([registration, fee, history(both, foreign)]), /one wallet/i)
  // Even otherwise intact row sets cannot override a paused comparison.
  for (const code of ['scope', 'tracker-wallet', 'empty-source', 'empty-tracker']) {
    const paused = structuredClone(before)
    paused.findings.push({
      id: 'R001',
      code,
      severity: 'check',
      title: '',
      detail: '',
      next: '',
      refs: [],
    })
    rejected(before, paused, /run both reviews|include a CoinTracker/i)
  }
})

test('matching needs the same verified scope, including exact wallet spelling and the ALPHA setting', async () => {
  const files = [registration, fee, history(both)]
  const plain = await analyze(files)
  const selected = await analyze(files, { trackerWallet: label })
  rejected(plain, selected, /same CoinTracker wallet selection/i)
  const otherLabel = label.toUpperCase()
  const different = await analyze([registration, fee, history(both.replace(label, otherLabel))], {
    trackerWallet: otherLabel,
  })
  rejected(selected, different, /same CoinTracker wallet selection/i)
  for (const invalid of [
    { version: 2 },
    { label: '' },
    { coldkey: 'private-other-key' },
    { network: 'private-other-network' },
    { sources: [] },
    { sources: [{ fileId: 'f3', selected: 1, outside: 0, unassigned: 0, partial: 2 }] },
  ]) {
    const malformed = structuredClone(selected)
    Object.assign(malformed.scope!, invalid)
    rejected(selected, malformed, /wallet/i)
  }
  const unsupported = structuredClone(selected)
  Object.assign(unsupported, { scope: null })
  rejected(selected, unsupported, /wallet/i)
  rejected(plain, await analyze(files, { mapNumberedAlpha: true }), /same numbered ALPHA/i)
  for (const flag of ['false', 0, null]) {
    const malformed = structuredClone(plain)
    Object.assign(malformed, { mapNumberedAlpha: flag })
    rejected(malformed, malformed, /same numbered ALPHA/i)
  }
  const legacy = structuredClone(plain)
  delete legacy.mapNumberedAlpha
  assert.equal(compareRevision(legacy, plain).stable, 2)
})

test('missing physical lines, duplicate IDs or invalid candidate references require a fresh review', async () => {
  const before = await analyze([registration, fee, history(both)])
  const changes: Array<(r: Report) => void> = [
    (r) => {
      r.sources[1].id = r.sources[0].id
    },
    (r) => {
      r.rows[1].id = r.rows[0].id
    },
    (r) => {
      r.rows.find((row) => row.fileId === 'f1')!.line += 20
    },
    (r) => {
      r.rows.pop()
    },
    (r) => {
      r.sources[0].count++
    },
    (r) => {
      r.rows.push({ ...r.rows[0], id: 'different-id-on-the-same-line' })
    },
    (r) => {
      r.ties[0].b = 'private-missing-id'
    },
    (r) => {
      r.ties[0].b = r.ties[0].a
    },
    (r) => {
      r.ties.push({ ...r.ties[0] })
    },
    (r) => {
      r.rows.find((row) => row.id === r.ties[0].a)!.excluded = true
    },
    (r) => {
      r.findings.push({
        id: 'R001',
        code: 'price',
        severity: 'review',
        title: '',
        detail: '',
        next: '',
        refs: ['private-missing-id'],
      })
    },
  ]
  for (const change of changes) {
    const corrupted = structuredClone(before)
    change(corrupted)
    rejected(before, corrupted, /run both reviews again/i)
  }
})

test('an unscoped history cannot switch wallet labels between reviews', async () => {
  const original = await analyze([registration, fee, history(both)])
  const another = await analyze([registration, fee, history(both.replace(label, outside))])
  const removed = await analyze([registration, fee, history(both.replace(label, ''))])
  rejected(original, another, /same CoinTracker wallet selection/i)
  rejected(original, removed, /same CoinTracker wallet selection/i)
  assert.equal(compareRevision(removed, removed).stable, 2)
})

test('the in-app revision demo changes only the history and preserves the separate fee', async () => {
  const { correctedExample } = await import('../src/data/sample')
  const before = await analyze(sample)
  const after = await analyze(correctedExample())
  const revision = compareRevision(before, after)
  assert.deepEqual(
    [revision.stable, revision.added, revision.lost, revision.afterFindings],
    [28, 1, 0, 3],
  )
  assert.equal(revision.changes[0].afterHistory, 'f6:3')
  assert.equal(revision.changes[0].afterTao, 'f1:4')
  assert.ok(after.ties.some((t) => t.a === 'f1:5' && t.b === 'f6:3' && t.type === 'fee'))
})

test('an ignored row belonging to another account still requires an explicit selection', async () => {
  const make = (...lines: string[]) => {
    const data = history()
    return { ...data, text: [data.text + ',Ignored', ...lines].join('\n') }
  }
  const base = [registration, fee, make(both + ',false')]
  const updated = [registration, fee, make(both + ',false', foreign.replace('TAO', 'BTC') + ',true')]
  const a = await analyze(base)
  const b = await analyze(updated)
  assert.equal(b.rows.at(-1)?.excluded, true)
  rejected(a, b, /wallet/i)
  const options = { trackerWallet: label }
  const scoped = await analyze(updated, options)
  assert.equal(scoped.scope?.sources[0].outside, 1)
  assert.equal(compareRevision(await analyze(base, options), scoped).stable, 2)
})
