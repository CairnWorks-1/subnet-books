import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { sample } from '../src/data/sample'
import { analyze, maxBytes, maxFiles, readBrowserFiles, startReview } from '../src/engine/run'

async function transfer(files: File[]) {
  const inputs = await readBrowserFiles(files, new AbortController().signal)
  const received = structuredClone(inputs, { transfer: inputs.map((file) => file.buffer) })
  assert.ok(inputs.every((file) => file.buffer.byteLength === 0))
  return received
}

test('transferring original CSV bytes preserves BOM, CRLF, hashes, lines and repeat wallet reads', async () => {
  const raw = sample.map(({ text }) => '\uFEFF' + text.replace(/\r?\n/g, '\r\n'))
  const files = sample.map(({ name }, index) => new File([raw[index]], name))
  const options = { trackerWallet: 'DEMO-OPERATOR-01' }
  const first = await startReview(await transfer(files), {}, true)
  assert.equal(first.kind, 'wallets')
  const result = await startReview(await transfer(files), options)
  assert.equal(result.kind, 'report')
  assert.deepEqual(result.report, await analyze(files, options))
  assert.equal(result.report.rows.length, 58)
  assert.deepEqual(result.report.findings[0].refs, ['f1:4', 'f1:5', 'f6:3'])
  assert.deepEqual(
    result.report.sources.map((source) => source.sha256),
    raw.map((text) => createHash('sha256').update(text).digest('hex')),
  )
})

test('check the entire selection before reading files and enforce the byte limit again on receipt', async (t) => {
  const signal = new AbortController().signal
  const input = { name: 'local.csv', buffer: new ArrayBuffer(maxBytes / maxFiles + 1) }
  const file = new File([input.buffer], input.name)
  const read = t.mock.method(file, 'arrayBuffer')
  await assert.rejects(readBrowserFiles([], signal), /at least one/)
  await assert.rejects(readBrowserFiles([file, new File(['x'], 'other.zip')], signal), /\.csv/)
  await assert.rejects(readBrowserFiles(Array(maxFiles + 1).fill(file), signal), /256 files/)
  await assert.rejects(readBrowserFiles(Array(maxFiles).fill(file), signal), /36 MiB/)
  assert.equal(read.mock.callCount(), 0)
  await assert.rejects(startReview(Array(maxFiles).fill(input)), /36 MiB/)
})

test('cancelling before or during a read prevents subsequent file reads', async (t) => {
  const file = new File(['x'], 'first.csv')
  const next = new File(['y'], 'next.csv')
  const firstRead = t.mock.method(file, 'arrayBuffer')
  const nextRead = t.mock.method(next, 'arrayBuffer')
  await assert.rejects(readBrowserFiles([file], AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(firstRead.mock.callCount(), 0)
  const controller = new AbortController()
  const pending = readBrowserFiles([file, next], controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(firstRead.mock.callCount(), 1)
  assert.equal(nextRead.mock.callCount(), 0)
})

test('read and UTF-8 errors identify the file number without exposing private paths or data', async (t) => {
  const first = new File([sample[0].text], 'first.csv')
  const bad = new File(['private-data', Uint8Array.of(0xff)], 'private-name.csv')
  const inputs = await transfer([first, bad])
  await assert.rejects(startReview(inputs), (error: Error) => {
    assert.match(error.message, /^File 2 .*UTF-8/)
    assert.doesNotMatch(error.message, /private/)
    return true
  })
  t.mock.method(bad, 'arrayBuffer', async () => {
    throw new Error('Cannot open /private/path/private-name.csv')
  })
  await assert.rejects(transfer([first, bad]), (error: Error) => {
    assert.match(error.message, /^File 2 could not be read/)
    assert.doesNotMatch(error.message, /private/)
    return true
  })
})
