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
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /PRIVATE_|DEMO-OPERATOR|demo-taostats|finney|763\.281|\bf\d+:\d+|\b[a-f0-9]{64}\b/i,
  )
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
  assert.match(help.stdout, /--tracker-wallet LABEL/)
  assert.match(help.stdout, /--compare-history PATH/)
  assert.match(help.stdout, /Shell history/)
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

test('wallet selection reports counts across histories and keeps omitted activity out of both workbooks', (t) => {
  const dir = directory(t)
  const paths = ['a.csv', 'PRIVATE_mixed.csv', 'PRIVATE_other.csv']
  const mixed = [
    'Date,Type,Received Quantity,Received Currency,Received Wallet,Sent Quantity,Sent Currency,Sent Wallet,Transaction ID',
    '2026-01-01T12:00:00Z,RECEIVE,2,TAO,PRIVATE_SELECTED,,,,PRIVATE_RECEIPT',
    '2026-01-01T12:00:00Z,TRANSFER,2,TAO,PRIVATE_SELECTED,763.281,TAO,PRIVATE_OTHER,PRIVATE_SHARED',
    '2026-01-01T12:00:00Z,RECEIVE,2,TAO,,,,,PRIVATE_UNASSIGNED',
  ].join('\r\n')
  writeFileSync(join(dir, paths[0]), tao)
  writeFileSync(join(dir, paths[1]), mixed)
  writeFileSync(join(dir, paths[2]), history.replace('PRIVATE_WALLET', 'PRIVATE_OTHER'))

  assert.match(run(dir, paths).stdout, /comparison paused.*--tracker-wallet LABEL/)
  const paused = JSON.parse(run(dir, ['--json', '--check', ...paths], 1).stdout)
  assert.equal(paused.comparison, 'scope-paused')
  assert.equal(paused.links.coinTrackerLinks, 0)
  assert.ok(!('scope' in paused))

  const args = ['--tracker-wallet', 'PRIVATE_SELECTED', '--check', '--workbook']
  const text = run(dir, [...args, 'redacted.xlsx', ...paths], 1)
  assert.equal(text.stderr, '')
  assert.match(
    text.stdout,
    /4 CoinTracker source rows, 2 selected \(1 partial\), 2 omitted \(1 outside, 1 unassigned\)/,
  )
  assert.match(text.stdout, /3 in review, 1 eligible Taostats, 1 eligible CoinTracker, 1 excluded/)
  assert.doesNotMatch(xml(join(dir, 'redacted.xlsx')), /PRIVATE_|763\.281/)

  const json = run(dir, ['--json', '--full', ...args, 'full.xlsx', ...paths], 1)
  assert.match(json.stderr, /Warning.*selected wallet label.*hashes covering all input rows/)
  assert.deepEqual(JSON.parse(json.stdout), {
    schemaVersion: 1,
    sample: false,
    comparison: 'compared',
    sources: { taostats: 1, cointracker: 2 },
    rows: { total: 3, eligibleTaostats: 1, eligibleCoinTracker: 1, excluded: 1 },
    findings: { check: 0, review: 2, info: 0 },
    links: { swapPairs: 0, coinTrackerLinks: 1 },
    scope: { sourceRows: 4, selected: 2, omitted: 2, outside: 1, unassigned: 1, partial: 1 },
  })
  const full = xml(join(dir, 'full.xlsx'))
  assert.match(full, /PRIVATE_SELECTED/)
  assert.ok(full.includes(createHash('sha256').update(mixed).digest('hex')))
  assert.doesNotMatch(full, /PRIVATE_(OTHER|SHARED|UNASSIGNED|TX|mixed|other)|763\.281/)

  // The other wallet appears only on the shared transfer in the first history.
  const partial = run(dir, ['--tracker-wallet', 'PRIVATE_OTHER', '--check', paths[0], paths[1]], 1)
  assert.match(partial.stdout, /selected wallet has no eligible rows/)
  assert.match(partial.stdout, /1 selected \(1 partial\), 2 omitted/)
  assert.match(partial.stdout, /0 CoinTracker links/)
})

test('wallet labels preserve dashes, case, repeated spaces, quotes and line breaks', (t) => {
  const dir = directory(t)
  const label = '-PRIVATE_Desk  "One"\nEast'
  const quoted = '"' + label.replaceAll('"', '""') + '"'
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(
    join(dir, 'b.csv'),
    history.replace('PRIVATE_WALLET', quoted) +
      '\n2026-01-01T12:00:00Z,RECEIVE,2,TAO,PRIVATE_OTHER,PRIVATE_TX,',
  )
  const args = ['--json', '--check', '--', 'a.csv', 'b.csv']
  const result = JSON.parse(run(dir, ['--tracker-wallet=' + label, ...args]).stdout)
  assert.equal(result.links.coinTrackerLinks, 1)
  assert.deepEqual(result.scope, {
    sourceRows: 2,
    selected: 1,
    omitted: 1,
    outside: 1,
    unassigned: 0,
    partial: 0,
  })
  for (const wrong of [label.toLowerCase(), label.replace('  ', ' ')]) {
    const failure = run(dir, ['--tracker-wallet=' + wrong, '--workbook', 'book.xlsx', ...args], 2)
    assert.match(failure.stderr, /--tracker-wallet/)
  }
  assert.deepEqual(readdirSync(dir).sort(), ['a.csv', 'b.csv'])
})

test('a requested wallet requires a matching label and a single Taostats account before export', (t) => {
  const dir = directory(t)
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(join(dir, 'other.csv'), tao.replace('PRIVATE_WALLET', 'PRIVATE_OTHER'))
  writeFileSync(join(dir, 'b.csv'), history)
  const args = ['--tracker-wallet', 'PRIVATE_WALLET', '--workbook', 'book.xlsx', 'a.csv']
  assert.match(run(dir, args, 2).stderr, /--tracker-wallet/)
  assert.match(run(dir, [...args, 'other.csv', 'b.csv'], 2).stderr, /--tracker-wallet/)
  assert.deepEqual(readdirSync(dir).sort(), ['a.csv', 'b.csv', 'other.csv'])
})

test('repeated --compare-history replaces all old history and exports the replacement review', (t) => {
  const dir = directory(t)
  const original = '\ufeff' + tao + '\r\n'
  const nextDay = (csv: string) => csv.replace('2026-01-01', '2026-01-02')
  writeFileSync(join(dir, 'a.csv'), original)
  writeFileSync(join(dir, 'b.csv'), nextDay(tao).replace('PRIVATE_REFERENCE', 'PRIVATE_LATER'))
  writeFileSync(join(dir, 'PRIVATE_old.csv'), history)
  writeFileSync(join(dir, 'new.csv'), history.replace('PRIVATE_TX', 'PRIVATE_UPDATED'))
  writeFileSync(join(dir, '-more.csv'), nextDay(history).replace('PRIVATE_TX', 'PRIVATE_ADDED'))

  // The earlier review has an unmatched credit. A clean replacement succeeds under --check.
  const result = run(dir, [
    '--json',
    '--check',
    '--full',
    '--workbook',
    'after.xlsx',
    '--compare-history=-more.csv',
    '--compare-history',
    'new.csv',
    '--',
    'a.csv',
    'PRIVATE_old.csv',
    'b.csv',
  ])
  assert.deepEqual(JSON.parse(result.stdout), {
    schemaVersion: 1,
    sample: false,
    comparison: 'compared',
    sources: { taostats: 2, cointracker: 2 },
    rows: { total: 4, eligibleTaostats: 2, eligibleCoinTracker: 2, excluded: 0 },
    findings: { check: 0, review: 0, info: 0 },
    links: { swapPairs: 0, coinTrackerLinks: 2 },
    revision: { stable: 1, added: 1, lost: 0, beforeFindings: 1, afterFindings: 0 },
  })
  const after = xml(join(dir, 'after.xlsx'))
  assert.match(after, /PRIVATE_ADDED/)
  assert.match(after, /PRIVATE_UPDATED/)
  assert.ok(after.includes(createHash('sha256').update(original).digest('hex')))
  assert.doesNotMatch(after, /PRIVATE_TX|PRIVATE_old/)
  assert.ok(!after.includes(createHash('sha256').update(history).digest('hex')))

  // Reverse the revision. Both old history files must be removed before matching.
  const args = ['--compare-history', 'PRIVATE_old.csv', '--', '-more.csv', 'a.csv', 'new.csv', 'b.csv']
  const text = run(dir, args)
  assert.equal(text.stderr, '')
  assert.match(text.stdout, /replacement history/)
  assert.match(text.stdout, /2 Taostats, 1 CoinTracker/)
  assert.match(text.stdout, /1 stable, 0 new, 1 lost/)
  assert.match(text.stdout, /Findings\s+0 before, 1 after/)
  const checked = run(dir, ['--check', '--json', '--workbook', 'lost.xlsx', ...args], 1)
  assert.deepEqual(JSON.parse(checked.stdout).revision, {
    stable: 1,
    added: 0,
    lost: 1,
    beforeFindings: 0,
    afterFindings: 1,
  })
  assert.doesNotMatch(xml(join(dir, 'lost.xlsx')), /PRIVATE_/)
})

test('history revisions apply one wallet choice to both reviews and report only the new scope', (t) => {
  const dir = directory(t)
  const other = '\n2026-01-01T12:00:00Z,RECEIVE,763.281,TAO,PRIVATE_OTHER,PRIVATE_FOREIGN,'
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(join(dir, 'old.csv'), history + other)
  writeFileSync(join(dir, 'new.csv'), history + other + other)
  const args = ['--compare-history', 'new.csv', '--json', '--check', '--', 'old.csv', 'a.csv']
  assert.match(run(dir, args, 2).stderr, /one wallet/i)
  const scoped = run(dir, ['--tracker-wallet', 'PRIVATE_WALLET', ...args])
  assert.equal(scoped.stderr, '')
  const summary = JSON.parse(scoped.stdout)
  assert.deepEqual(summary.revision, {
    stable: 1,
    added: 0,
    lost: 0,
    beforeFindings: 0,
    afterFindings: 0,
  })
  assert.deepEqual(summary.scope, {
    sourceRows: 3,
    selected: 1,
    omitted: 2,
    outside: 2,
    unassigned: 0,
    partial: 0,
  })
  writeFileSync(join(dir, 'new.csv'), history.replace('PRIVATE_WALLET', 'PRIVATE_OTHER'))
  assert.match(run(dir, ['--tracker-wallet', 'PRIVATE_WALLET', ...args], 2).stderr, /--tracker-wallet/)
})

test('incomplete or incompatible revisions fail before writing a workbook or emitting counts', (t) => {
  const dir = directory(t)
  const other = history.replace('PRIVATE_WALLET', 'PRIVATE_OTHER')
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(join(dir, 'old.csv'), history)
  writeFileSync(join(dir, 'other.csv'), other)
  writeFileSync(join(dir, 'mixed.csv'), history + '\n' + other.split('\r\n')[1])
  writeFileSync(join(dir, 'invalid.csv'), history.replace('2026-01-01', 'PRIVATE_invalid'))
  const args = ['--json', '--workbook', 'refused.xlsx', '--compare-history']
  const cases: [string[], RegExp][] = [
    [['old.csv', 'a.csv'], /original CoinTracker history/],
    [['old.csv', '--compare-history', 'a.csv', 'a.csv', 'old.csv'], /only CoinTracker/],
    [['other.csv', 'a.csv', 'old.csv'], /same CoinTracker wallet/i],
    [['mixed.csv', 'a.csv', 'old.csv'], /one wallet/i],
    [['invalid.csv', 'a.csv', 'old.csv'], /eligible rows/i],
    [['old.csv', 'a.csv', 'invalid.csv'], /eligible rows/i],
    [['old.csv', 'a.csv', 'a.csv', 'old.csv'], /once each/i],
    [['PRIVATE_missing.csv', 'a.csv', 'old.csv'], /Cannot read replacement 1/],
  ]
  for (const [tail, message] of cases) assert.match(run(dir, [...args, ...tail], 2).stderr, message)
  assert.ok(!readdirSync(dir).includes('refused.xlsx'))
})

test('unlabeled histories warn on stderr and keep JSON count-only', (t) => {
  const dir = directory(t)
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(join(dir, 'old.csv'), history.replace('PRIVATE_WALLET', ''))
  writeFileSync(join(dir, 'new.csv'), history.replace('PRIVATE_WALLET', ''))
  const result = run(dir, ['--json', '--check', '--compare-history', 'new.csv', 'a.csv', 'old.csv'])
  assert.match(result.stderr, /Warning.*wallet labels.*same wallet/)
  assert.deepEqual(JSON.parse(result.stdout).revision, {
    stable: 1,
    added: 0,
    lost: 0,
    beforeFindings: 0,
    afterFindings: 0,
  })
})

test('replacement file, byte and row limits include the retained Taostats inputs', (t) => {
  const dir = directory(t)
  writeFileSync(join(dir, 'a.csv'), tao)
  writeFileSync(join(dir, 'old.csv'), history)
  const inputs = ['a.csv', 'old.csv']
  const replacements = Array(256).fill('--compare-history=PRIVATE_new.csv')
  assert.match(run(dir, [...replacements, ...inputs], 2).stderr, /256 CSV files/)

  const path = join(dir, 'PRIVATE_new.csv')
  const args = [replacements[0], ...inputs]
  writeFileSync(path, '')
  truncateSync(path, 36 * 1024 * 1024)
  assert.match(run(dir, args, 2).stderr, /combined 36 MiB/)
  writeFileSync(
    path,
    'Date,Type,Received Quantity,Received Currency' + '\n2026-01-01,RECEIVE,1,TAO'.repeat(150_000),
  )
  assert.match(run(dir, args, 2).stderr, /150,000 CSV records/)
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
    [['--sample', '--tracker-wallet'], /missing option value/],
    [['--sample', '--tracker-wallet='], /nonempty/],
    [['--sample', '--tracker-wallet', '   '], /nonempty/],
    [['--sample', '--tracker-wallet', 'PRIVATE_A', '--tracker-wallet=PRIVATE_B'], /only one/],
    [['--sample', '--tracker-wallet', '--PRIVATE_label'], /Invalid option/],
    [['--sample', '--compare-history', 'PRIVATE_new.csv'], /--sample/],
    [['--compare-history'], /missing option value/],
    [['--compare-history=', 'a.csv', 'b.csv'], /Replacement 1.*\.csv/],
    [['--compare-history', 'https://PRIVATE_host/new.csv', 'a.csv', 'b.csv'], /local file/],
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
