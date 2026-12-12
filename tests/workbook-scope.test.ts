import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import type { Report } from '../src/engine/model'
import { analyze } from '../src/engine/run'
import { workbook } from '../src/export/workbook'

function fixture(key = 'fixtureA', hiddenAmount = '811923.6721') {
  const label = '=' + key + '  "Desk" &\n<Wallet>'
  const quoted = '"' + label.replaceAll('"', '""') + '"'
  const tao = [
    'Coldkey,Network,Token,Timestamp,Transaction type,Debit amount,Token price in USD',
    key + 'Key,' + key + 'Net,SN8,2026-07-02T11:01:02Z,transfer_out,5.125,21',
  ]
  const header =
    'Date,Type,Sent Quantity,Sent Currency,Sent Wallet,Received Quantity,Received Currency,Received Wallet,Fee Amount,Fee Currency,Transaction ID,Transaction Hash'
  const outside =
    '2013-01-02T00:00:00Z,SEND,' +
    hiddenAmount +
    ',BTC,otherDesk,,,,,,outsideTx,"outsideHash\ncontinued"'
  const mixed = [
    header,
    outside,
    '2034-12-02T00:00:00Z,SEND,729.3982,ETH,,,,,,,missingTx,missingHash',
    '2026-07-01T10:00:00Z,TRANSFER,2.875,ALPHA8,' +
      quoted +
      ',876.54321,USDC,otherDesk,39.2187,USD,sharedTx,sharedHash',
    '2026-07-02T11:01:02Z,SEND,5.125,ALPHA8,' + quoted + ',,,,,,' + key + 'Tx,' + key + 'Hash',
    '2026-07-03T09:00:00Z,IGNORED,3,TAO,' + quoted + ',,,,,,,',
  ]
  const files = [tao, mixed, [header, outside]].map((rows, index) => ({
    name: 'otherDesk-' + index + '.csv',
    text: '\ufeff' + rows.join('\r\n'),
  }))
  return { files, label }
}

function read(report: Report, redacted: boolean) {
  const bytes = workbook(report, {
    sample: false,
    redacted,
    decisions: { R001: { status: 'follow-up', note: 'privateMemo' } },
  })
  const parts = Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([path, data]) => [path, strFromU8(data)]),
  )
  const names = [...parts['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])
  const sheet = (name: string) => parts['xl/worksheets/sheet' + (names.indexOf(name) + 1) + '.xml']
  const rows = (name: string) =>
    [...sheet(name).matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((row) =>
      [...row[1].matchAll(/<c [^>]*?(?:\/>|>(.*?)<\/c>)/gs)].map((cell) =>
        cell[1] ? cell[1].replace(/<[^>]*>/g, '') : '',
      ),
    )
  return { bytes, sheet, rows, content: Object.values(parts).join('\n') }
}

test('scoped workbooks reconcile original counts, selected times, partial records and source evidence', async () => {
  const { files, label } = fixture()
  const report = await analyze(files, { trackerWallet: label, mapNumberedAlpha: true })
  // A scoped workbook must protect filenames even if supplied separately from the engine.
  report.sources.forEach((source, i) => (source.name = files[i].name))
  const full = read(report, false)
  const redacted = read(report, true)
  for (const { rows, sheet, content } of [full, redacted]) {
    const summary = rows('Summary')
    const count = (measure: string) => summary.find((r) => r[1] === measure)?.[2]
    assert.equal(count('Original source rows'), '7')
    assert.equal(count('Rows in scope'), '4')
    assert.equal(count('Outside wallet'), '2')
    assert.equal(count('Unassigned rows'), '1')
    assert.equal(count('Partial rows'), '1')
    assert.equal(count('Excluded rows in scope'), '2')
    assert.equal(count('Eligible CoinTracker rows'), '1')
    assert.match(sheet('Summary'), /Wallet filter v1/)
    assert.match(sheet('Summary'), /Numbered ALPHA → SN mapping enabled/)
    assert.match(sheet('Summary'), /Incomplete comparison/)
    const [, , headers, tao, mixed, outside] = rows('Sources')
    assert.deepEqual([tao[2], mixed[2], outside[2]], ['File 1', 'File 2', 'File 3'])
    assert.deepEqual(headers.slice(3, 9), [
      'Original rows',
      'Selected',
      'Outside',
      'Unassigned',
      'Partial',
      'Excluded in scope',
    ])
    assert.deepEqual(tao.slice(3, 9), ['1', '1', '0', '0', '0', '0'])
    assert.deepEqual(mixed.slice(3, 9), ['5', '3', '1', '1', '1', '2'])
    assert.deepEqual(mixed.slice(9, 11), ['2026-07-01T10:00:00.000Z', '2026-07-03T09:00:00.000Z'])
    assert.deepEqual(outside.slice(3, 11), ['1', '0', '1', '0', '0', '0', '', ''])
    assert.match(sheet('Sources'), /Partial rows count as both selected and excluded/)
    assert.match(sheet('Evidence'), />tracker-partial<.*?>f2:5<.*?<v>5<\/v>.*?>Yes</s)
    const partial = rows('CoinTracker').find((row) => row[0] === 'f2:5')!
    assert.deepEqual(partial.slice(7, 13), ['2.875', 'ALPHA8', '', '', '', ''])
    assert.deepEqual(partial.slice(14), ['', '', ''])
    assert.deepEqual(
      rows('Ties')
        .slice(3)
        .map((row) => row[5]),
      ['f2:7'],
    )
    assert.match(sheet('Ties'), /Verify wallet scope, time precision and filters/)
    assert.match(sheet('Ties'), /fresh export can change links and finding IDs/)
    assert.doesNotMatch(
      content,
      /otherDesk|outsideTx|outsideHash|sharedTx|sharedHash|missingTx|missingHash/,
    )
    assert.doesNotMatch(content, /811923\.6721|729\.3982|876\.54321|39\.2187|>USDC<|>BTC<|>ETH</)
    assert.doesNotMatch(content, /f2:[24]<|f3:2<|2013-01-02|2034-12-02|<f\b/)
  }
  assert.match(full.sheet('Summary'), /=fixtureA  &quot;Desk&quot; &amp;\n&lt;Wallet&gt;/)
  assert.match(full.sheet('Summary'), />fixtureAKey</)
  assert.match(full.sheet('Summary'), />fixtureanet</)
  assert.match(full.sheet('CoinTracker'), />fixtureATx<.*?>fixtureAHash</s)
  assert.match(full.sheet('Decisions'), /privateMemo/)
  assert.match(full.sheet('Sources'), /SHA-256 covers the original file bytes, including omitted lines/)
  const hashes = files.map((file) => createHash('sha256').update(file.text).digest('hex'))
  assert.deepEqual(
    full
      .rows('Sources')
      .slice(3)
      .map((row) => row.at(-1)),
    hashes,
  )
  assert.doesNotMatch(redacted.content, /fixtureA|privateMemo|[0-9a-f]{64}/i)
  assert.match(redacted.sheet('Sources'), /file hashes are withheld/)
  assert.deepEqual(
    redacted
      .rows('Sources')
      .slice(3)
      .map((row) => row.at(-1)),
    Array(3).fill('[withheld]'),
  )
  assert.match(redacted.sheet('Summary'), />Wallet 1<.*?>Network 1<.*?>Wallet 2</s)
  assert.match(redacted.sheet('Taostats'), />Wallet 1<.*?>Network 1</s)
  assert.match(redacted.sheet('CoinTracker'), />Wallet 2</)
})

test('redacted workbook bytes are independent of hidden amounts and private scope values', async () => {
  async function snapshot(input: ReturnType<typeof fixture>) {
    const report = await analyze(input.files, { trackerWallet: input.label })
    const result = read(report, true)
    assert.match(result.sheet('Summary'), /Numbered ALPHA → SN mapping off/)
    return result.bytes
  }
  assert.deepEqual(await snapshot(fixture()), await snapshot(fixture('fixtureB', '96.123489')))
})

test('unassigned rows warn about incomplete coverage even when every selected row matches', async () => {
  const [tao] = fixture().files
  async function summary(otherWallet: string) {
    const text = [
      'Date,Type,Sent Quantity,Sent Currency,Sent Wallet',
      '2026-07-02T11:01:02Z,SEND,5.125,SN8,Selected',
      '2026-07-02T11:02:02Z,SEND,42,TAO,' + otherWallet,
    ].join('\n')
    const report = await analyze([tao, { name: 'mixed.csv', text }], { trackerWallet: 'Selected' })
    assert.equal(report.ties.length, 1)
    return read(report, true).sheet('Summary')
  }
  assert.doesNotMatch(await summary('Different'), /Incomplete comparison/)
  assert.match(await summary(''), /Incomplete comparison/)
})

test('a mixed import without an explicit selection keeps the original workbook layout and pause', async () => {
  const { files } = fixture()
  const result = read(await analyze(files), false)
  assert.match(result.sheet('Summary'), /Comparison paused/)
  assert.match(result.sheet('Summary'), /Total source rows/)
  assert.doesNotMatch(result.sheet('Summary'), /Wallet filter|Rows in scope/)
  assert.match(result.sheet('Sources'), /otherDesk-1\.csv/)
  assert.deepEqual(result.rows('Sources')[2].slice(3, 5), ['Rows', 'Excluded'])
})
