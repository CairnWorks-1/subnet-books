import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import type { Decisions, Report } from '../src/engine/model'
import { compareRevision } from '../src/engine/revision'
import { analyze } from '../src/engine/run'
import { parseNotes, saveNotes } from '../src/export/client'
import { workbook } from '../src/export/workbook'

const wallet = 'Kiln operations'
const example = (name: string) =>
  readFileSync(
    new URL('../examples/monthly-review/' + name + '.csv', import.meta.url),
    'utf8',
  ).trimEnd()

function history(version: 'Before' | 'After') {
  const name = version === 'Before' ? 'history-before' : 'history-corrected'
  const [header, outside, selected, shared, unassigned] = example(name)
    .replaceAll('Kiln reserve', 'ReserveWalletSentinel')
    .split(/\r?\n/)
  const fields = ',Transaction ID,Transaction Hash,Sent Address,Received Comment'
  const row = (text: string, kind: string) =>
    text + ',' + version + kind + 'Id,' + version + kind + 'Hash,AddressSentinel,CommentSentinel'
  const inbound = shared.replace('0.2146,TAO,', '9183.541,HIDDENIN,').replace('0.000052', '0.65789')
  const outbound =
    '2034-09-30T22:39:01Z,TRANSFER,Kiln operations,0.319,TAO,ReserveWalletSentinel,6512.875,HIDDENOUT,0.65789,TAO'
  const rows =
    version === 'Before'
      ? [
          row(outside, 'Outside'),
          row(selected, 'Selected'),
          row(inbound, 'Shared'),
          row(unassigned, 'Unassigned'),
        ]
      : [
          row(outbound, 'Outbound'),
          row(outside, 'Outside').replace('CommentSentinel', '"CommentSentinel\nsecond line"'),
          row(inbound, 'Shared'),
          row(unassigned, 'Unassigned'),
          row(selected, 'Selected'),
        ]
  return { name: version + 'FilenameSentinel.csv', text: [header + fields, ...rows].join('\r\n') }
}

function absent(output: string, values: string[]) {
  for (const value of values) assert.ok(!output.includes(value), 'unexpected output value ' + value)
}

function sheets(report: Report, decisions: Decisions, redacted: boolean) {
  const parts = unzipSync(workbook(report, { decisions, redacted, sample: false }))
  const xml = Object.fromEntries(Object.entries(parts).map(([name, bytes]) => [name, strFromU8(bytes)]))
  const names = [...xml['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])
  const rows = (name: string) => {
    assert.ok(names.includes(name))
    const sheet = xml['xl/worksheets/sheet' + (names.indexOf(name) + 1) + '.xml']
    return [...sheet.matchAll(/<row [^>]*>(.*?)<\/row>/gs)]
      .slice(3)
      .map((row) =>
        [...row[1].matchAll(/<c [^>]*?(?:\/>|>(.*?)<\/c>)/gs)].map((cell) =>
          (cell[1] ?? '').replace(/<[^>]*>/g, ''),
        ),
      )
  }
  return { rows, content: Object.values(xml).join('\n') }
}

test('replacement notes and workbooks follow the new files when old line and finding IDs are reused', async (t) => {
  const tao = { name: 'SourceFilenameSentinel.csv', text: example('taostats') }
  const old = history('Before')
  const next = history('After')
  const other = {
    name: 'OtherFilenameSentinel.csv',
    text: [
      'Date,Type,Sent Wallet,Sent Quantity,Sent Currency,Transaction ID',
      '2031-02-03T04:05:06Z,SEND,ReserveWalletSentinel,7901.34821,BTC,OtherOnlySentinel',
    ].join('\n'),
  }
  const before = await analyze([old, tao], { trackerWallet: wallet })
  const after = await analyze([tao, other, next], { trackerWallet: wallet })
  assert.equal(before.findings[0].id, 'R001')
  assert.equal(before.findings[0].code, 'registration')
  assert.equal(after.findings[0].id, 'R001')
  assert.equal(after.findings[0].code, 'tracker-partial')
  const change = { type: 'sent', beforeTao: 'f2:2', afterTao: 'f1:2' }
  const revision = compareRevision(before, after)
  assert.deepEqual(revision.changes, [
    { ...change, kind: 'added', beforeHistory: null, afterHistory: 'f3:7' },
  ])
  assert.equal(revision.stable, 1)
  assert.deepEqual(compareRevision(after, before).changes, [
    {
      kind: 'lost',
      type: 'sent',
      beforeTao: 'f1:2',
      afterTao: 'f2:2',
      beforeHistory: 'f3:7',
      afterHistory: null,
    },
  ])

  // Capture each real download as a Blob without starting a browser.
  const downloads: ReturnType<typeof resolveObjectURL>[] = []
  const link = {
    href: '',
    style: {},
    click() {
      downloads.push(resolveObjectURL(this.href))
    },
    remove() {},
  }
  for (const [key, value] of Object.entries({
    document: { createElement: () => link, body: { append() {} } },
    window: { setTimeout: (release: () => void) => release() },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  async function download(report: Report, decisions: Decisions) {
    await saveNotes(report, decisions)
    assert.equal(downloads.length, 1)
    const saved = downloads.pop()
    assert.ok(saved)
    return saved.text()
  }

  const oldNotes = await download(before, { R001: { status: 'explained', note: 'OldNoteSentinel' } })
  assert.match(oldNotes, /OldNoteSentinel/)
  await assert.rejects(parseNotes(oldNotes, after), /another review/)
  const empty = await download(after, {})
  assert.deepEqual(await parseNotes(empty, after), {})
  const fresh: Decisions = { R001: { status: 'follow-up', note: 'FreshNoteSentinel' } }
  const saved = await download(after, fresh)
  assert.deepEqual(await parseNotes(saved, after), fresh)

  const hidden = [
    'ReserveWalletSentinel',
    'BeforeSelected',
    'OutsideId',
    'OutsideHash',
    'SharedId',
    'SharedHash',
    'OutboundId',
    'OutboundHash',
    'UnassignedId',
    'UnassignedHash',
    'AddressSentinel',
    'CommentSentinel',
    'FilenameSentinel',
    'HIDDENIN',
    'HIDDENOUT',
    '9183.541',
    '6512.875',
    '0.65789',
    '7901.34821',
    'OtherOnlySentinel',
    '2031-02-03',
    'OldNoteSentinel',
    before.sources[0].sha256,
  ]
  absent(JSON.stringify({ after, revision }), hidden)
  for (const notes of [empty, saved]) {
    absent(notes, [...hidden, wallet, 'AfterSelected', ...after.sources.map((s) => s.sha256)])
  }
  for (const redacted of [false, true]) {
    const book = sheets(after, fresh, redacted)
    absent(book.content, hidden)
    const ties = book.rows('Ties').map((row) => [row[0], row[1], row[2], row[5], row[6]])
    assert.deepEqual(ties.sort(), [
      ['fee', 'f1:3', '3', 'f3:7', '7'],
      ['sent', 'f1:2', '2', 'f3:7', '7'],
    ])
    assert.deepEqual(
      book
        .rows('CoinTracker')
        .map((row) => row[0])
        .sort(),
      ['f3:2', 'f3:5', 'f3:7'],
    )
    if (redacted) {
      absent(book.content, [
        'FreshNoteSentinel',
        wallet,
        'AfterSelected',
        ...after.sources.map((s) => s.sha256),
      ])
    } else {
      for (const value of [
        'FreshNoteSentinel',
        wallet,
        'AfterSelectedId',
        'AfterSelectedHash',
        ...after.sources.map((s) => s.sha256),
      ]) {
        assert.ok(book.content.includes(value))
      }
    }
  }
})
