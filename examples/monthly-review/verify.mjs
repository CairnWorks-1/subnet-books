import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const repo = resolve(process.argv[2] ?? join(here, '../..'))
const cli = resolve(process.argv[3] ?? join(repo, 'out/release/subnet-books.mjs'))
const requireFromRepo = createRequire(join(repo, 'package.json'))
await import(pathToFileURL(requireFromRepo.resolve('tsx/esm')))
const { startReview, runId } = await import(pathToFileURL(join(repo, 'src/engine/run.ts')))

const wallet = 'Kiln operations'
const names = ['taostats.csv', 'history-before.csv', 'history-corrected.csv']
const [tao, before, corrected] = await Promise.all(
  names.map(async (name) => new File([await readFile(join(here, name))], name)),
)

function summary(files, select, replacement) {
  const args = [cli, '--json', '--check']
  if (select) args.push('--tracker-wallet', wallet)
  if (replacement) args.push('--compare-history', join(here, replacement.name))
  args.push('--', ...files.map((file) => join(here, file.name)))
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' })
  if (result.error) throw result.error
  // Every run has an intentional check or review finding.
  assert.equal(result.status, 1, result.stderr || result.stdout)
  return JSON.parse(result.stdout)
}

function refs(report, code) {
  return report.findings.filter((f) => f.code === code).map((f) => f.refs)
}

async function selectedReport(files) {
  const review = await startReview(files, { trackerWallet: wallet })
  assert.equal(review.kind, 'report')
  return review.report
}

const scope = { sourceRows: 4, selected: 2, omitted: 2, outside: 1, unassigned: 1, partial: 1 }
const fee = { type: 'fee', a: 'f1:3', b: 'f2:3' }
const sent = { type: 'sent', a: 'f1:2', b: 'f2:3' }
const reports = []
for (const history of [before, corrected]) {
  const files = [tao, history]
  const first = history === before
  const chooser = await startReview(files)
  assert.equal(chooser.kind, 'wallets')
  assert.deepEqual(chooser.choices, {
    coldkey: 'paper-kiln-coldkey',
    network: 'fixture-net',
    wallets: [
      { label: wallet, count: 2 },
      { label: 'Kiln reserve', count: 2 },
    ],
  })
  const mixed = summary(files, false)
  assert.equal(mixed.comparison, 'scope-paused')
  assert.equal(mixed.links.coinTrackerLinks, 0)
  assert.deepEqual(mixed.rows, { total: 6, eligibleTaostats: 2, eligibleCoinTracker: 4, excluded: 0 })

  const report = await selectedReport(files)
  reports.push(report)
  const tracker = report.rows.filter((row) => row.origin === 'cointracker')
  assert.deepEqual(
    tracker.map((row) => row.id),
    ['f2:3', 'f2:4'],
  )
  const [charge, transfer] = tracker
  assert.deepEqual(
    [charge.sent, charge.fee, charge.excluded],
    [first ? '' : '1.73625', '0.000084', false],
  )
  assert.deepEqual(
    [transfer.receivedWallet, transfer.received, transfer.receivedToken],
    [wallet, '0.2146', 'TAO'],
  )
  assert.deepEqual(
    [transfer.sentWallet, transfer.sent, transfer.fee, transfer.excluded],
    ['', '', '', true],
  )
  assert.deepEqual(refs(report, 'tracker-partial'), [['f2:4']])
  assert.deepEqual(refs(report, 'tracker-unassigned'), [[]])
  assert.deepEqual(refs(report, 'registration'), first ? [['f1:2', 'f1:3', 'f2:3']] : [])
  const ties = report.ties.slice().sort((a, b) => a.type.localeCompare(b.type))
  assert.deepEqual(ties, first ? [fee] : [fee, sent])
  assert.equal(report.totals.length, 1)
  const total = report.totals[0]
  assert.deepEqual(
    [total.token, total.rows, total.burns, total.fees, total.debits],
    ['TAO', 2, '1.73625', '0.000084', '1.736334'],
  )

  const selected = summary(files, true)
  assert.equal(selected.comparison, 'compared')
  assert.deepEqual(selected.scope, scope)
  assert.deepEqual(selected.rows, {
    total: 4,
    eligibleTaostats: 2,
    eligibleCoinTracker: 1,
    excluded: 1,
  })
  assert.deepEqual(selected.links, { swapPairs: 0, coinTrackerLinks: first ? 1 : 2 })
  assert.deepEqual(selected.findings, { check: first ? 1 : 0, review: 2, info: 0 })
  console.log(
    `${history.name} · links ${selected.links.coinTrackerLinks}, check ${selected.findings.check}, review 2`,
  )
}

const [originalRun, correctedRun] = reports
assert.equal(originalRun.sources[0].sha256, correctedRun.sources[0].sha256)
assert.notEqual(originalRun.sources[1].sha256, correctedRun.sources[1].sha256)
assert.notEqual(await runId(originalRun), await runId(correctedRun))

const update = summary([tao, before], true, corrected)
assert.deepEqual(update.revision, { stable: 1, added: 1, lost: 0, beforeFindings: 3, afterFindings: 2 })
assert.deepEqual(update.links, { swapPairs: 0, coinTrackerLinks: 2 })

const both = [tao, before, corrected]
const appended = await selectedReport(both)
assert.deepEqual(appended.ties, [{ type: 'sent', a: 'f1:2', b: 'f3:3' }])
assert.deepEqual(refs(appended, 'ambiguous'), [['f1:3', 'f2:3', 'f3:3']])
const stacked = summary(both, true)
assert.deepEqual(stacked.links, { swapPairs: 0, coinTrackerLinks: 1 })
assert.deepEqual(stacked.findings, { check: 0, review: 4, info: 0 })
console.log('Both histories together · 1 sent candidate, 0 fee candidates, 4 review')
console.log('All engine and CLI checks passed.')
