import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { sample } from '../src/data/sample'
import type { ExportOptions, Report } from '../src/engine/model'
import { parseInputs } from '../src/engine/parse'
import { reconcile } from '../src/engine/reconcile'
import { workbook } from '../src/export/workbook'

const options: ExportOptions = {
  sample: true,
  redacted: false,
  decisions: {
    R001: { status: 'follow-up', note: '=SUM(A1:A2)\nReview <A&B> "note" // 🪙' },
    R002: { status: 'explained', note: 'Private comment' },
  },
}

function read(report: Report, settings = options) {
  const bytes = workbook(report, settings)
  const parts = Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([name, data]) => [name, strFromU8(data)]),
  )
  const names = [...parts['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"/g)].map(
    (match) => match[1],
  )
  const sheet = (name: string) => {
    const path = 'xl/worksheets/sheet' + (names.indexOf(name) + 1) + '.xml'
    assert.ok(parts[path], name + ' must be present')
    return parts[path]
  }
  return { bytes, parts, names, sheet, content: Object.values(parts).join('\n') }
}

test('an XLSX snapshot retains every row, finding, decision and link with stable references', () => {
  const report = reconcile(parseInputs(sample))
  const { bytes, names, parts, sheet, content } = read(report)
  assert.deepEqual(bytes, workbook(report, options))
  assert.deepEqual(names, [
    'Summary',
    'Findings',
    'Decisions',
    'Evidence',
    'Totals',
    'Taostats',
    'CoinTracker',
    'Ties',
    'Sources',
  ])
  for (const part of Object.values(parts)) {
    assert.equal(part.match(/<\?xml/g)?.length, 1)
    assert.ok(part.startsWith('<?xml'))
  }
  assert.ok(parts['xl/styles.xml'].includes('cellXfs'))
  assert.doesNotMatch(content, /<f[ >]|<hyperlink|TargetMode="External"|<externalLink|<connection/)
  for (const name of names) {
    const xml = sheet(name)
    assert.match(xml, /state="frozen"/)
    assert.match(xml, /<autoFilter ref="A3:/)
    assert.match(xml, /Synthetic sample/)
    assert.match(xml, /Full details/)
  }
  const count = (name: string) => (sheet(name).match(/<row /g)?.length ?? 0) - 3
  assert.equal(count('Sources'), report.sources.length)
  assert.equal(count('Taostats') + count('CoinTracker'), report.rows.length)
  assert.equal(count('Findings'), report.findings.length)
  assert.equal(count('Decisions'), report.findings.length)
  assert.equal(count('Evidence'), report.findings.flatMap((f) => f.refs).length)
  assert.equal(count('Totals'), report.totals.length)
  assert.equal(count('Ties'), report.ties.length)
  for (const row of report.rows) {
    assert.ok(
      sheet(row.origin === 'taostats' ? 'Taostats' : 'CoinTracker').includes('>' + row.id + '</t>'),
    )
  }
  for (const tie of report.ties) {
    assert.ok(sheet('Ties').includes('>' + tie.a + '</t>'))
    assert.ok(sheet('Ties').includes('>' + tie.b + '</t>'))
  }
  assert.match(sheet('Findings'), />follow-up<.*?>registration</s)
  assert.match(sheet('Decisions'), />explained<.*?>Private comment</s)
  assert.match(sheet('Decisions'), />open</)
  assert.match(sheet('Evidence'), />f1:4<.*?>f1<.*?<v>4<\/v>/s)
})

test('links show exact quantities and original labels on both sides of swaps and numbered ALPHA matches', () => {
  const parsed = parseInputs(sample)
  const tracker = parsed.rows.find((row) => row.origin === 'cointracker' && row.receivedToken === 'SN8')
  assert.ok(tracker && tracker.origin === 'cointracker')
  tracker.receivedToken = 'ALPHA8'
  const report = reconcile(parsed, { mapNumberedAlpha: true })
  const links = read(report, { ...options, redacted: true }).sheet('Ties')
  const rows = [...links.matchAll(/<row [^>]*>(.*?)<\/row>/g)].map((match) =>
    [...match[1].matchAll(/<t[^>]*>([^<]+)<\/t>/g)].map((cell) => cell[1]),
  )
  function units(type: string, row: string) {
    return rows.find((values) => values[0] === type && values.includes(row))?.slice(-4)
  }
  assert.deepEqual(units('swap', 'f1:6'), ['TAO', '1.163726655', 'SN8', '23.7835'])
  assert.deepEqual(units('received', tracker.id), ['SN8', '23.7835', 'ALPHA8', '23.7835'])
  assert.deepEqual(units('fee', 'f1:5'), ['TAO', '0.0001', 'TAO', '0.0001'])
  assert.deepEqual(units('income', 'f2:4'), ['SN8', '0.028149', 'SN8', '0.028149'])
})

test('quantities are exact text, unavailable values stay blank, and untrusted text stays inert', () => {
  const report = reconcile(parseInputs(sample))
  const row = report.rows.find((r) => r.origin === 'taostats')!
  row.credit = '12345678901234567890.00000000000000100'
  row.debit = ''
  row.priceUsd = '0'
  row.wallet = '@operator & <>\u0000\ud800'
  report.sources[0].name = '+untrusted_x000A_&.csv'
  const { sheet, content } = read(report)
  assert.match(
    sheet('Taostats'),
    /<c r="J4" [^>]*t="inlineStr"><is><t[^>]*>12345678901234567890\.00000000000000100</,
  )
  assert.match(sheet('Taostats'), /<c r="I4" s="\d+"\/>/)
  assert.match(sheet('Taostats'), /<c r="M4" [^>]*t="inlineStr"><is><t[^>]*>0</)
  assert.match(sheet('Taostats'), /@operator &amp; &lt;&gt;��/)
  assert.match(sheet('Sources'), /\+untrusted_x005F_x000A_&amp;\.csv/)
  assert.match(
    sheet('Decisions'),
    /t="inlineStr"><is><t[^>]*>=SUM\(A1:A2\)\nReview &lt;A&amp;B&gt; &quot;note&quot; \/\/ 🪙/,
  )
  assert.doesNotMatch(content, /<f\b|\u0000/)
})

test('redaction covers every sheet, including unexpected fields and both sides of links', () => {
  const report = reconcile(parseInputs(sample))
  const tao = report.rows.find((r) => r.origin === 'taostats')!
  const tracker = report.rows.find((r) => r.origin === 'cointracker')!
  tao.network = 'sensitive-network'
  tao.block = 'sensitive-block'
  tao.token = 'sensitive-symbol'
  tao.extrinsic = 'sensitive-extrinsic'
  tao.action = 'sensitive_custom_event'
  tao.time = 'sensitive-time'
  tracker.sentWallet = 'sensitive-sender'
  tracker.receivedWallet = 'sensitive-recipient'
  tracker.sentToken = 'sensitive-currency'
  tracker.tx = 'sensitive-tx'
  tracker.txId = 'sensitive-tx-id'
  tracker.txHash = 'sensitive-tx-hash'
  tracker.fee = 'sensitive-fee'
  const hash = '1f3b'.repeat(16)
  report.sources[0].sha256 = hash
  report.sources[1].name = report.sources[0].name
  const full = read(report)
  assert.ok(full.content.includes(hash))
  assert.match(full.sheet('CoinTracker'), />sensitive-tx-id<.*?>sensitive-tx-hash</s)
  const { content, sheet } = read(report, { ...options, redacted: true })
  assert.doesNotMatch(content, /sensitive|DEMO-|demo-|finney|Private comment|SUM\(|9473826/)
  assert.ok(!content.includes(hash))
  assert.match(sheet('Sources'), />File 1</)
  assert.match(sheet('Sources'), />File 2</)
  assert.match(sheet('Taostats'), />Wallet 1</)
  assert.match(sheet('Totals'), />Wallet 1</)
  assert.match(sheet('CoinTracker'), />Transaction 1</)
  assert.match(sheet('CoinTracker'), />Hash 1</)
  assert.match(sheet('Decisions'), />follow-up<.*?>\[withheld\]</s)
  assert.match(sheet('Summary'), /can still identify activity/)
  for (const retained of [
    'R001',
    'f1:4',
    'registration',
    'token_swap',
    'staking_reward',
    'ALPHA0',
    'SN19',
    'TAO',
    '0.72',
    '2026-11-09T12:43:12.000Z',
  ]) {
    assert.ok(content.includes('>' + retained + '</t>'), retained)
  }
})

test('single-source workbooks distinguish an incomplete comparison from a clean result', () => {
  const report = reconcile(parseInputs([sample[0]]))
  const { sheet } = read(report, { ...options, sample: false, decisions: {} })
  assert.match(sheet('Summary'), /Incomplete comparison/)
  assert.match(sheet('Summary'), /Taostats alone cannot show what CoinTracker omitted/)
  assert.doesNotMatch(sheet('Summary'), /Synthetic sample/)
  assert.match(sheet('CoinTracker'), /autoFilter ref="A3:Q3"/)
  assert.doesNotMatch(sheet('CoinTracker'), /<row r="4"/)
})

test('coverage explains a paused comparison when CoinTracker includes multiple wallets', () => {
  const parsed = parseInputs(sample)
  const tracker = parsed.rows.find((row) => row.origin === 'cointracker')!
  tracker.receivedWallet = 'second-operator'
  const { sheet, content } = read(reconcile(parsed), { ...options, redacted: true })
  assert.match(sheet('Summary'), /Incomplete comparison/)
  assert.match(sheet('Summary'), /Comparison paused/)
  assert.match(sheet('Findings'), />tracker-wallet</)
  assert.doesNotMatch(content, /second-operator/)
})

test('all excluded Taostats rows pause comparison even when CoinTracker has eligible rows', () => {
  const invalid = {
    name: 'invalid-date.csv',
    text: 'Coldkey,Network,Token,Transaction type,Date,Debit amount\nX,finney,TAO,fee,invalid,0.01',
  }
  const report = reconcile(parseInputs([invalid, sample.at(-1)!]))
  const { sheet } = read(report)
  assert.match(sheet('Summary'), /Incomplete comparison/)
  assert.match(sheet('Summary'), /Totals and comparison are unavailable/)
  assert.match(sheet('Summary'), /Comparison paused. No usable Taostats rows/)
  assert.match(sheet('Findings'), />empty-source</)
  assert.doesNotMatch(sheet('Totals'), /<row r="4"/)
  assert.doesNotMatch(sheet('Ties'), /<row r="4"/)
})

test('excluded copies retain physical CSV line numbers after quoted newlines and stay out of totals', () => {
  const header = 'Coldkey,Network,Token,Transaction type,Date,Debit amount,Token price in USD'
  const burn = '"private\nwallet",finney,TAO,burned_register,2026-11-09,0.72,149.61'
  const input = { name: 'duplicates.csv', text: [header, burn, burn].join('\n') }
  const report = reconcile(parseInputs([input]))
  const { sheet, content } = read(report, { ...options, redacted: true })
  assert.doesNotMatch(content, /private\nwallet/)
  assert.match(sheet('Evidence'), />duplicate<.*?>f1:4<.*?<v>4<\/v>.*?>Yes</s)
  assert.match(sheet('Taostats'), />f1:4<.*?<v>4<\/v>.*?>Yes</s)
  assert.match(sheet('Totals'), /<c r="D4" [^>]*><v>1<\/v>/)
  assert.match(sheet('Totals'), /<c r="J4" [^>]*><is><t>0\.72</)
  assert.match(sheet('Sources'), /<c r="E4" [^>]*><v>1<\/v>/)
})

test('a large grouped finding retains every row reference without exceeding Excel cell limits', () => {
  const report = reconcile(parseInputs([sample[0]]))
  const count = 4600
  const first = report.rows[0]
  report.rows = Array.from({ length: count }, (_, i) => ({
    ...first,
    id: 'f1:' + (i + 2),
    line: i + 2,
  }))
  report.findings = [{ ...report.findings[0], refs: report.rows.map((r) => r.id) }]
  report.sources[0].count = count
  const { sheet } = read(report)
  assert.equal(sheet('Evidence').match(/<row /g)?.length, count + 3)
  assert.match(sheet('Evidence'), />f1:4601</)
  assert.match(sheet('Taostats'), /autoFilter ref="A3:U4603"/)
})
