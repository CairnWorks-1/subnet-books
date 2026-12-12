// Copyright (c) 2026 Cairn Works. SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('convert.mjs', import.meta.url))
const sample = readFileSync(new URL('example.csv', import.meta.url), 'utf8')
const expected = (name) => readFileSync(new URL('expected/' + name, import.meta.url), 'utf8')
const heading = expected('converted.csv').split('\n')[0]
const date = '2031-04-05 09:00'

function sandbox(t, source = sample) {
  const dir = mkdtempSync(join(tmpdir(), 'adapter-proof-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const put = (data) => writeFileSync(join(dir, 'input.csv'), data)
  put(source)
  return {
    put,
    read: (path) => readFileSync(join(dir, path), 'utf8'),
    list: (path = '') => readdirSync(join(dir, path)).sort(),
    run(code, ...args) {
      const result = spawnSync(process.execPath, [cli, ...args], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 10000,
        env: { ...process.env, TZ: 'Pacific/Auckland' },
      })
      assert.ifError(result.error)
      assert.equal(result.status, code, result.stderr || result.stdout)
      if (code !== 1) assert.equal(result.stderr, '')
      return result
    },
  }
}

test('The preview keeps both movements and excludes line 4 without writing files', (t) => {
  const box = sandbox(t)
  const { stdout } = box.run(2, 'input.csv')
  assert.ok(stdout.includes(expected('converted.csv')))
  assert.ok(stdout.includes(expected('errors.csv')))
  assert.ok(stdout.includes('Read 3 | Accepted 2 | Rejected 1'))
  assert.ok(stdout.includes('Received 0.3 TAO | Sent 0.301 TAO | Net -0.001 TAO'))
  assert.deepEqual(box.list(), ['input.csv'])
  assert.equal(box.read('input.csv'), sample)
})

test('Two independent exports match both expected files byte for byte', (t) => {
  const box = sandbox(t)
  for (const folder of ['first review', 'second review']) {
    box.run(2, 'input.csv', '--out', folder)
    assert.deepEqual(box.list(folder), ['converted.csv', 'errors.csv'])
    for (const file of box.list(folder)) assert.equal(box.read(join(folder, file)), expected(file))
  }
  assert.equal(box.read('input.csv'), sample)
})

test('An existing output folder or file is never replaced', (t) => {
  const box = sandbox(t)
  box.run(2, 'input.csv', '--out', 'review')
  box.put(`UTC,In,Out\n${date},1,0\n`)
  for (const target of ['review', 'input.csv']) {
    assert.match(box.run(1, 'input.csv', '--out', target).stderr, /already exists/)
  }
  assert.equal(box.read('input.csv'), `UTC,In,Out\n${date},1,0\n`)
  assert.equal(box.read('review/converted.csv'), expected('converted.csv'))
  assert.equal(box.read('review/errors.csv'), expected('errors.csv'))
})

test('Quoted UTF-8 with a BOM and CRLF preserves order, duplicate rows and exact amounts', (t) => {
  const leap = '2024-02-29 23:59'
  const box = sandbox(
    t,
    [
      '\uFEFF"UTC","In","Out"',
      `"${date}","9007199254740993.000000001","0"`,
      `${date},,9007199254740993.000000000`,
      `${leap},0.000000001,`,
      `${leap},0.000000001,`,
    ].join('\r\n'),
  )
  const { stdout } = box.run(0, 'input.csv', '--out', 'review')
  assert.ok(stdout.includes('Read 4 | Accepted 4 | Rejected 0'))
  assert.ok(
    stdout.includes(
      'Received 9007199254740993.000000003 TAO | Sent 9007199254740993 TAO | Net 0.000000003 TAO',
    ),
  )
  assert.equal(box.read('review/errors.csv'), 'line,reason\n')
  assert.equal(
    box.read('review/converted.csv'),
    [
      heading,
      `${date},RECEIVE,9007199254740993.000000001,TAO,,`,
      `${date},SEND,,,9007199254740993.000000000,TAO`,
      `${leap},RECEIVE,0.000000001,TAO,,`,
      `${leap},RECEIVE,0.000000001,TAO,,`,
      '',
    ].join('\n'),
  )
})

test('Each rejected line has one reason and contributes nothing to the totals', (t) => {
  const cases = [
    ['', 'blank_line'],
    [`${date},1`, 'column_count'],
    [`${date},1,0,`, 'column_count'],
    ['2031-02-29 09:00,1,0', 'invalid_utc'],
    ['0000-01-01 00:00,1,0', 'invalid_utc'],
    ['2031-04-05 24:00,1,0', 'invalid_utc'],
    ['2031-04-05 09:60,1,0', 'invalid_utc'],
    ['2031-04-05 9:00,1,0', 'invalid_utc'],
    ['2031-04-05 09:00:00Z,1,0', 'invalid_utc'],
    [`${date},-2,1`, 'invalid_in'],
    [`${date},,1e2`, 'invalid_out'],
    [`${date},"1,000",0`, 'invalid_in'],
    [`${date},0,"1""2"`, 'invalid_out'],
    [`${date},+1,0`, 'invalid_in'],
    [`${date},, 0.2`, 'invalid_out'],
    [`${date},0.0000000001,0`, 'precision_in'],
    [`${date},,1.0000000000`, 'precision_out'],
    [`${date},0,0.000`, 'neither_positive'],
    [`${date},,`, 'neither_positive'],
    [`${date},0.000000001,2`, 'both_positive'],
  ]
  const box = sandbox(t, ['UTC,In,Out', ...cases.map(([row]) => row), ''].join('\r\n'))
  const { stdout } = box.run(2, 'input.csv', '--out', 'review')
  assert.ok(stdout.includes(`Accepted 0 | Rejected ${cases.length}`))
  assert.ok(stdout.includes('Received 0 TAO | Sent 0 TAO | Net 0 TAO'))
  assert.equal(box.read('review/converted.csv'), heading + '\n')
  assert.equal(
    box.read('review/errors.csv'),
    ['line,reason', ...cases.map(([, reason], i) => `${i + 2},${reason}`), ''].join('\n'),
  )
})

test('Invalid encoding, layout and quoting stop conversion before any file is written', (t) => {
  const box = sandbox(t)
  const cases = [
    ['', /line 1/],
    ['UTC,Out,In\n', /line 1/],
    ['UTC,In,In\n', /line 1/],
    ['UTC,In,Out,Fee\n', /line 1/],
    ['"UTC,In",Out\n', /line 1/],
    ['UTC,In,Out\n', /at least one row/],
    [Buffer.concat([Buffer.from(sample), Buffer.from([0xff])]), /Invalid UTF-8/],
    [sample + `${date},"1\n2",\n`, /quoting on line 5/],
    [sample + `${date},1"2,\n`, /quoting on line 5/],
    [Buffer.alloc(1024 * 1024 + 1), /1 MiB/],
  ]
  for (const [source, reason] of cases) {
    box.put(source)
    const result = box.run(1, 'input.csv', '--out', 'review')
    assert.match(result.stderr, reason)
    assert.equal(result.stdout, '')
    assert.deepEqual(box.list(), ['input.csv'])
  }
})

test('Help, unknown options and missing paths have no file side effects', (t) => {
  const box = sandbox(t)
  assert.match(box.run(0, '--help').stdout, /--out/)
  for (const args of [[], ['input.csv', '--out'], ['input.csv', '--write', 'review'], ['--fake']]) {
    assert.match(box.run(1, ...args).stderr, /Supply an input/)
  }
  assert.match(box.run(1, 'missing.csv', '--out', 'review').stderr, /ENOENT/)
  assert.match(box.run(1, 'input.csv', '--out', 'missing/review').stderr, /ENOENT/)
  assert.deepEqual(box.list(), ['input.csv'])
})
