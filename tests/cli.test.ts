import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'

const entry = fileURLToPath(new URL('../cli/subnet-books.ts', import.meta.url))
const tsx = import.meta.resolve('tsx')
const tao = [
  'Coldkey,Network,Token,Timestamp,Transaction type,Credit amount,Token price in USD,Extrinsic ID',
  'PRIVATE_WALLET,finney,TAO,2026-01-01T12:00:00Z,transfer_in,2,10,PRIVATE_REFERENCE',
].join('\r\n')
const history = [
  'Date,Type,Received Quantity,Received Currency,Received Wallet,Transaction ID,Received Comment',
  '2026-01-01T12:00:00Z,RECEIVE,2,TAO,PRIVATE_WALLET,PRIVATE_TX,PRIVATE_COMMENT',
].join('\r\n')

function directory(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'subnet-books-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function run(cwd: string, args: string[], status = 0) {
  const result = spawnSync(process.execPath, ['--import', tsx, entry, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30_000,
    env: { TSX_DISABLE_CACHE: '1' },
  })
  assert.ifError(result.error)
  assert.equal(result.status, status, result.stderr || result.stdout)
  assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE_|DEMO-OPERATOR|demo-taostats/i)
  if (status === 2) {
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /^Subnet Books: [^\r\n]+\n$/)
  }
  return result
}

function xml(path: string) {
  const parts = unzipSync(readFileSync(path))
  assert.ok(parts['xl/workbook.xml'])
  return Object.values(parts)
    .map((part) => strFromU8(part))
    .join('\n')
}

test('help and the embedded sample need no local exports and write no files', (t) => {
  const dir = directory(t)
  const help = run(dir, ['--help', '--workbook', 'PRIVATE_name.xlsx', 'PRIVATE_missing.csv'])
  assert.match(help.stdout, /Cairn Works Subnet Books/)
  assert.match(run(dir, ['-h']).stdout, /--check/)
  const text = run(dir, ['--sample'])
  assert.match(text.stdout, /Fictional sample/)
  assert.match(text.stdout, /2 check, 2 review, 0 info/)
  assert.equal(text.stderr, '')
  const json = run(dir, ['--sample', '--check', '--json'], 1)
  assert.equal(json.stderr, '')
  assert.deepEqual(JSON.parse(json.stdout), {
    schemaVersion: 1,
    sample: true,
    comparison: 'compared',
    sources: { taostats: 5, cointracker: 1 },
    rows: { total: 58, eligibleTaostats: 39, eligibleCoinTracker: 19, excluded: 0 },
    findings: { check: 2, review: 2, info: 0 },
    links: { swapPairs: 4, coinTrackerLinks: 28 },
  })
  assert.deepEqual(readdirSync(dir), [])
})

test('explicit paths, -- and finding thresholds work with supplied exports', (t) => {
  const dir = directory(t)
  const names = ['-PRIVATE_report.CSV', 'PRIVATE_history.csv']
  const args = ['--json', '--check', '--', ...names]
  writeFileSync(join(dir, names[0]), tao)
  writeFileSync(join(dir, names[1]), history)
  const result = JSON.parse(run(dir, args).stdout)
  assert.equal(result.sample, false)
  assert.deepEqual(result.links, { swapPairs: 0, coinTrackerLinks: 1 })
  assert.deepEqual(result.findings, { check: 0, review: 0, info: 0 })
  assert.match(run(dir, ['--check', '--', names[0]]).stdout, /Taostats only/)

  writeFileSync(join(dir, names[1]), history + '\n2026-01-02T12:00:01Z,RECEIVE,1,BTC,,,')
  assert.deepEqual(JSON.parse(run(dir, args).stdout).findings, { check: 0, review: 0, info: 1 })
  writeFileSync(join(dir, names[0]), tao.replace(',2,10,', ',2,,'))
  assert.deepEqual(JSON.parse(run(dir, args, 1).stdout).findings, { check: 0, review: 1, info: 1 })
})

test('the summary explains paused comparisons and counts excluded rows', (t) => {
  const dir = directory(t)
  const args = ['--json', '--check', 'a.csv', 'b.csv']
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(join(dir, 'b.csv'), history.replace('2026-01-01', 'PRIVATE_invalid'))
  const unusable = JSON.parse(run(dir, args, 1).stdout)
  assert.equal(unusable.comparison, 'no-eligible-history')
  assert.equal(unusable.rows.excluded, 1)
  assert.equal(unusable.rows.eligibleCoinTracker, 0)

  writeFileSync(
    join(dir, 'a.csv'),
    tao + '\n' + tao.split('\r\n')[1].replace('PRIVATE_WALLET', 'PRIVATE_OTHER'),
  )
  writeFileSync(join(dir, 'b.csv'), history)
  const paused = JSON.parse(run(dir, args, 1).stdout)
  assert.equal(paused.comparison, 'scope-paused')
  assert.equal(paused.links.coinTrackerLinks, 0)
})

test('the default workbook redacts identifiers and the full workbook preserves original byte hashes', (t) => {
  const dir = directory(t)
  const input = 'PRIVATE_source.csv'
  const raw = Buffer.from('\ufeff' + tao + '\r\n')
  const hash = createHash('sha256').update(raw).digest('hex')
  writeFileSync(join(dir, input), raw)
  writeFileSync(join(dir, 'history.csv'), history)
  const redacted = 'PRIVATE_aliases.xlsx'
  run(dir, ['--workbook', redacted, input, 'history.csv'])
  const content = xml(join(dir, redacted))
  assert.match(content, /Redacted/)
  assert.match(content, />Wallet 1</)
  assert.doesNotMatch(content, /PRIVATE_/)
  assert.ok(!content.includes(hash))
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, redacted)).mode & 0o077, 0)

  const full = 'PRIVATE_full.xlsx'
  const result = run(dir, ['--json', '--full', '--workbook=' + full, input, 'history.csv'])
  assert.equal(JSON.parse(result.stdout).rows.total, 2)
  assert.match(result.stderr, /Warning.*wallet identifiers.*filenames.*hashes/)
  const original = xml(join(dir, full))
  for (const value of [input, hash, 'PRIVATE_WALLET', 'PRIVATE_TX']) assert.ok(original.includes(value))
  assert.doesNotMatch(original, /PRIVATE_COMMENT/)
  assert.deepEqual(readFileSync(join(dir, input)), raw)
})

test('workbooks are created on findings, and existing or unavailable destinations are refused', (t) => {
  const dir = directory(t)
  const target = 'PRIVATE_book.xlsx'
  const args = ['--sample', '--check', '--workbook', target]
  run(dir, args, 1)
  assert.match(xml(join(dir, target)), /Synthetic sample/)
  writeFileSync(join(dir, target), 'keep existing contents')
  assert.match(run(dir, args, 2).stderr, /already exists/)
  assert.equal(readFileSync(join(dir, target), 'utf8'), 'keep existing contents')
  assert.match(
    run(dir, ['--sample', '--workbook', 'PRIVATE_missing/book.xlsx'], 2).stderr,
    /Cannot create/,
  )
  assert.deepEqual(readdirSync(dir), [target])
})

test('option and input validation rejects ambiguous, missing and remote paths before export', (t) => {
  const dir = directory(t)
  const cases: [string[], RegExp][] = [
    [[], /CSV paths/],
    [['--sample', 'PRIVATE_input.csv'], /--sample/],
    [['--PRIVATE_flag'], /Invalid option/],
    [['--sample', '--full'], /requires --workbook/],
    [['--sample', '--workbook'], /missing option value/],
    [['--sample', '--workbook='], /\.xlsx/],
    [['--sample', '--workbook', 'PRIVATE.csv'], /\.xlsx/],
    [['--sample', '--workbook', 'a.xlsx', '--workbook', 'b.xlsx'], /only one/],
    [['PRIVATE_key'], /\.csv/],
    [['--workbook', 'PRIVATE_book.xlsx', 'PRIVATE_missing.csv'], /Cannot read input 1/],
    [['https://PRIVATE_host/PRIVATE_export.csv'], /local file/],
    [['--sample', '--workbook', '\\\\PRIVATE_host\\share\\PRIVATE_book.xlsx'], /local file/],
    [Array(257).fill('PRIVATE_input.csv'), /256/],
  ]
  for (const [args, expected] of cases) assert.match(run(dir, args, 2).stderr, expected)
  assert.deepEqual(readdirSync(dir), [])
})

test('malformed CSVs give ordinal diagnostics and leave no workbook', (t) => {
  const dir = directory(t)
  const path = join(dir, 'PRIVATE_input.csv')
  const args = ['--json', '--workbook', 'PRIVATE_output.xlsx', 'PRIVATE_input.csv']
  for (const [raw, message] of [
    [Buffer.from([0xff, 0xfe, 0x61]), /File 1.*UTF-8/],
    [Buffer.from(tao, 'utf16le'), /File 1.*UTF-16/],
    ['PRIVATE_heading,PRIVATE_column\n1,2', /File 1, line 1.*header/],
    [tao + '\n"PRIVATE_text', /File 1, line 3.*quote/],
    [history, /No usable Taostats/],
  ] as const) {
    writeFileSync(path, raw)
    assert.match(run(dir, args, 2).stderr, message)
  }
  assert.deepEqual(readdirSync(dir), ['PRIVATE_input.csv'])
})

test('the combined size budget applies to raw file bytes and directories are rejected', (t) => {
  const dir = directory(t)
  const second = join(dir, 'b.csv')
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(second, '')
  truncateSync(second, 36 * 1024 * 1024)
  assert.match(run(dir, ['a.csv', 'b.csv'], 2).stderr, /combined 36 MiB/)
  mkdirSync(join(dir, 'PRIVATE_folder.csv'))
  assert.match(run(dir, ['PRIVATE_folder.csv'], 2).stderr, /regular CSV file/)
})

test('the engine row limit propagates as a CLI input error', (t) => {
  const dir = directory(t)
  const header = 'Date,Type,Received Quantity,Received Currency'
  const record = '\n2026-01-01,RECEIVE,1,TAO'
  writeFileSync(join(dir, 'history.csv'), header + record.repeat(150_001))
  assert.match(run(dir, ['history.csv'], 2).stderr, /150,000 CSV records/)
})

test(
  'an input symlink and existing or dangling output symlinks are refused',
  { skip: process.platform === 'win32' },
  (t) => {
    const dir = directory(t)
    writeFileSync(join(dir, 'PRIVATE_original'), 'untouched')
    symlinkSync('PRIVATE_original', join(dir, 'alias.csv'))
    symlinkSync('PRIVATE_original', join(dir, 'alias.xlsx'))
    symlinkSync('PRIVATE_absent', join(dir, 'dangling.xlsx'))
    assert.match(run(dir, ['alias.csv'], 2).stderr, /regular CSV/)
    assert.match(run(dir, ['--sample', '--workbook', 'alias.xlsx'], 2).stderr, /already exists/)
    assert.match(run(dir, ['--sample', '--workbook', 'dangling.xlsx'], 2).stderr, /already exists/)
    assert.equal(readFileSync(join(dir, 'PRIVATE_original'), 'utf8'), 'untouched')
    assert.ok(!readdirSync(dir).includes('PRIVATE_absent'))
  },
)
