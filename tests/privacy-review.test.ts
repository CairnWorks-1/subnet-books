import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import type { Decisions, Report } from '../src/engine/model'
import { analyze, runId } from '../src/engine/run'
import { parseNotes, saveNotes } from '../src/export/client'
import { workbook } from '../src/export/workbook'

const mapping = { mapNumberedAlpha: true }
const format = 'subnet-books/notes-v1'

// Change all private labels without changing the activities or their relationships.
function files(label = 'cedarfixture') {
  const source = [
    'Coldkey,Network,Token,Timestamp,Transaction type,Credit amount,Block number,Extrinsic ID,Additional data,Comment',
    `=${label}Desk,${label}Net,SN8,2026-07-09T12:00:01Z,transfer_in,3.25,${label}Block,+${label}Ref,${label}Supplement,${label}Comment`,
    `=${label}Desk,${label}Net,SN8,2026-07-09T12:00:02Z,${label}_reward,${label}Amount,${label}Block,+${label}Ref,${label}Supplement,${label}Comment`,
  ]
  const history = [
    'Date,Type,Received Quantity,Received Currency,Received Wallet,Received Address,Sent Address,Transaction ID,Transaction Hash,Received Comment',
    `2026-07-09T12:00:01Z,Receive,3.25,ALPHA8,=${label}Desk,${label}Recipient,${label}Sender,-${label}Ticket,@${label}Hash,${label}Memo`,
    `2026-07-09T12:00:03Z,${label}_reward,2,${label}Asset,=${label}Desk,${label}Recipient,${label}Sender,-${label}Ticket,@${label}Hash,${label}Memo`,
  ]
  return [
    new File([source.join('\r\n')], `folderfixture/${label}Source.csv`),
    new File([history.join('\r\n')], `${label}History.csv`),
  ]
}

async function notes(report: Report, decisions: unknown) {
  return JSON.stringify({ format, fingerprint: await runId(report), decisions })
}

test('saving private notes downloads only the review fingerprint and decisions and restores them exactly', async (t) => {
  const report = await analyze(files(), mapping)
  const decisions: Decisions = {
    R001: { status: 'follow-up', note: '  =reviewfixture\nLine two, "quoted" 🪙  ' },
    R002: { status: 'explained', note: 'é'.repeat(1000) },
    R003: { status: 'open', note: '' },
  }
  // Use the real Blob and object URL. Only the browser's download target and timer are stubbed.
  let download: ReturnType<typeof resolveObjectURL>
  const link = {
    href: '',
    download: '',
    style: {},
    click() {
      download = resolveObjectURL(this.href)
    },
    remove() {},
  }
  const browser = {
    document: { createElement: () => link, body: { append() {} } },
    window: { setTimeout: (release: () => void) => release() },
  }
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  await saveNotes(report, decisions)
  assert.ok(download)
  assert.equal(link.download, 'subnet-books-notes.json')
  assert.equal(download.type, 'application/json')
  assert.equal(resolveObjectURL(link.href), undefined)
  const text = await download.text()
  const fingerprint = await runId(report)
  assert.match(fingerprint, /^[0-9a-f]{64}$/)
  assert.deepEqual(JSON.parse(text), { format, fingerprint, decisions })
  assert.doesNotMatch(text, /cedarfixture|folderfixture/i)
  for (const source of report.sources) assert.ok(!text.includes(source.sha256))
  assert.deepEqual(await parseNotes(text, report), decisions)
})

test('notes follow identical renamed CSVs but reject changed bytes, input order and matching results', async () => {
  const original = files()
  const report = await analyze(original, mapping)
  const decisions = { R001: { status: 'explained', note: 'reviewfixture' } }
  const saved = await notes(report, decisions)
  const renamed = original.map((file, i) => new File([file], i + '.csv'))
  assert.deepEqual(await parseNotes(saved, await analyze(renamed, mapping)), decisions)

  // A trailing newline changes the original file hash while leaving the parsed review intact.
  const variant = new File([original[0], '\r\n'], original[0].name)
  const changed = await analyze([variant, original[1]], mapping)
  assert.deepEqual(changed.rows, report.rows)
  assert.deepEqual(changed.findings, report.findings)
  const unmapped = await analyze(original)
  assert.notDeepEqual(unmapped.ties, report.ties)

  // Isolate file order from row IDs and findings, which are often changed by reordering.
  const forward = await analyze([original[0], variant])
  const reverse = await analyze([variant, original[0]])
  assert.deepEqual(forward.rows, reverse.rows)
  assert.deepEqual(forward.findings, reverse.findings)
  await assert.rejects(parseNotes(await notes(forward, decisions), reverse), /another review/)
  for (const other of [changed, unmapped]) {
    await assert.rejects(parseNotes(saved, other), (error: Error) => {
      assert.match(error.message, /another review/)
      assert.doesNotMatch(error.message, /fixture|[0-9a-f]{64}/i)
      return true
    })
  }
})

test('restore rejects a whole invalid notes file without echoing its contents', async () => {
  const report = await analyze(files(), mapping)
  const valid = { status: 'follow-up', note: 'reviewfixture' }
  const invalid = [
    null,
    [],
    'reviewfixture',
    { R001: valid, R999: valid },
    { R001: valid, R002: null },
    { R001: { note: 'reviewfixture' } },
    { R001: { status: 'explained' } },
    { R001: { ...valid, status: 'reviewfixture' } },
    { R001: { ...valid, note: 42 } },
    { R001: { ...valid, note: 'x'.repeat(1001) } },
  ]
  const payloads = await Promise.all(invalid.map((value) => notes(report, value)))
  payloads.push('{"reviewfixture":', JSON.stringify({ format: 'reviewfixture', decisions: {} }))
  for (const payload of payloads) {
    await assert.rejects(parseNotes(payload, report), (error: Error) => {
      assert.match(error.message, /not a supported Subnet Books notes file/)
      assert.doesNotMatch(error.message, /fixture|R999|[0-9a-f]{64}/i)
      return true
    })
  }
  await assert.rejects(parseNotes(' '.repeat(4_194_305), report), /4 MiB/)
  assert.deepEqual(await parseNotes(await notes(report, {}), report), {})
  const extra = await notes(report, { R001: { ...valid, source: 'discardedfixture' } })
  assert.deepEqual(await parseNotes(extra, report), { R001: valid })
})

test('file diagnostics identify a second failed input without copying labels, bytes or hashes', async () => {
  const [first] = files()
  const filename = 'folderfixture/cedarfixtureHistory.csv'
  const cases: [File, RegExp][] = [
    [new File(['cedarfixture', Uint8Array.of(0xff)], filename), /^File 2 .*UTF-8/],
    [new File(['cedarfixture\0'], filename), /^File 2 .*UTF-16/],
    [new File(['cedarfixture,cedarfixture\n1,2'], filename), /^File 2, line 1\. Duplicate/],
    [
      new File(['Date,Type,Sent Quantity,Sent Currency\n\n"cedarfixture'], filename),
      /^File 2, line 3\. Unclosed/,
    ],
  ]
  for (const [second, reason] of cases) {
    await assert.rejects(analyze([first, second]), (error: Error) => {
      assert.match(error.message, reason)
      assert.doesNotMatch(error.message, /fixture|\.csv|[0-9a-f]{64}/i)
      return true
    })
  }
})

function inspect(bytes: Uint8Array) {
  const archive = Object.entries(unzipSync(bytes))
    .map(([name, data]) => name + '\n' + strFromU8(data))
    .join('\n')
  const rows = [...archive.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((row) =>
    [...row[1].matchAll(/<c [^>]*t="inlineStr"><is><t[^>]*>([^<]*)<\/t>/g)].map((cell) => cell[1]),
  )
  return { archive, rows }
}

test('CSV labels and restored notes stay literal in full exports while unused private fields stay out', async () => {
  const report = await analyze(files(), mapping)
  const saved = await notes(report, { R001: { status: 'follow-up', note: '  +reviewfixture\nline 2' } })
  const decisions = await parseNotes(saved, report)
  const { archive, rows } = inspect(workbook(report, { sample: false, redacted: false, decisions }))
  const cells = new Set(rows.flat())
  for (const text of [
    '=cedarfixtureDesk',
    '+cedarfixtureRef',
    '-cedarfixtureTicket',
    '@cedarfixtureHash',
    'cedarfixtureSource.csv',
    decisions.R001.note,
  ])
    assert.ok(cells.has(text), text)
  const omitted = /folderfixture|cedarfixture(?:Supplement|Recipient|Sender|Memo|Comment|Amount)/i
  assert.doesNotMatch(JSON.stringify(report), omitted)
  assert.doesNotMatch(archive, omitted)
  assert.doesNotMatch(JSON.stringify(report.findings), /fixture/i)
})

test('changing private labels, source hashes and note text leaves the entire redacted XLSX identical', async () => {
  async function exportReview(label: string) {
    const report = await analyze(files(label), mapping)
    const saved = await notes(report, { R001: { status: 'follow-up', note: label + 'Note' } })
    const decisions = await parseNotes(saved, report)
    return workbook(report, { sample: false, redacted: true, decisions })
  }
  const first = await exportReview('cedarfixture')
  const second = await exportReview('magnoliafixture')
  assert.equal(Buffer.compare(first, second), 0)
  const { archive, rows } = inspect(first)
  assert.doesNotMatch(archive, /fixture|[0-9a-f]{64}/i)
  assert.doesNotMatch(archive, /<(?:\w+:)?(?:creator|lastModifiedBy|author|person)\b/i)
  // A custom action occurs on an excluded record and a valid one. Evidence still links to both.
  for (const [code, row, excluded] of [
    ['invalid-number', 'f1:3', 'Yes'],
    ['other-symbol', 'f2:3', 'No'],
  ]) {
    const evidence = rows.find((cells) => cells[1] === code && cells[2] === row)
    assert.ok(evidence, code)
    const source = rows.find((cells) => cells[0] === row)
    assert.ok(source, row)
    assert.equal(evidence.at(-1), excluded)
    assert.match(evidence.at(-2)!, /^Action \d+$/)
    assert.ok(source.includes(evidence.at(-2)!))
  }
})

test('notes require the same reviewer settings even when the supplied rows yield identical links', async () => {
  const [source] = files()
  const plain = await analyze([source])
  const mapped = await analyze([source], mapping)
  assert.deepEqual(plain.ties, mapped.ties)
  assert.deepEqual(plain.findings, mapped.findings)
  assert.notEqual(await runId(plain), await runId(mapped))
  await assert.rejects(parseNotes(await notes(plain, {}), mapped), /another review/)
})
