import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from 'node:fs'
import { basename, extname } from 'node:path'
import { parseArgs } from 'node:util'
import { sample } from '../src/data/sample'
import type { Report } from '../src/engine/model'
import { compareRevision, RevisionError, type Revision } from '../src/engine/revision'
import { analyze, maxBytes, maxFiles } from '../src/engine/run'
import { WalletScopeError } from '../src/engine/scope'
import { workbook } from '../src/export/workbook'

const help = `Cairn Works Subnet Books
Compare local Taostats tax reports and optional CoinTracker transaction history.

Usage
  node subnet-books.mjs [options] -- report.csv [history.csv ...]
  node subnet-books.mjs --compare-history new.csv [options] -- report.csv old.csv
  node subnet-books.mjs --sample [options]

Options
  --sample                Use the embedded fictional records.
  --tracker-wallet LABEL  Select one exact CoinTracker wallet label.
  --compare-history PATH  Replace all old history. Repeat for each new CSV.
  --json                  Print the count summary as JSON on stdout.
  --workbook PATH         Create a new redacted .xlsx file at PATH.
  --full                  Include original identifiers in the requested workbook.
  --check                 Exit 1 for check or review findings or lost links.
  -h, --help              Show this help.
  --                      Treat remaining arguments as input paths.

Use UTF-8 CSV files, up to 256 files, 36 MiB and 150,000 rows per review.
Revisions need local files and eligible CoinTracker history in both reviews.
The summary, workbook and finding checks use the replacement review.
Shell history and process listings may expose wallet labels and paths.
The default run prints a summary. Existing output paths are refused.
Exit 0 means success, 1 means --check flagged a result, and 2 means an error.
`

class CliError extends Error {}

function validatePath(path: string, extension: '.csv' | '.xlsx', label: string) {
  // Exclude URL, UNC and device namespaces. On Windows also exclude alternate data streams.
  if (
    /^[\\/]{2}|^[a-z][a-z\d+.-]*:\/\//i.test(path) ||
    (process.platform === 'win32' && path.replace(/^[a-z]:/i, '').includes(':'))
  ) {
    throw new CliError(`${label} must be a local file path.`)
  }
  if (extname(path).toLowerCase() !== extension) {
    throw new CliError(`${label} must have a ${extension} extension.`)
  }
}

function parseOptions(args: string[]) {
  const options = {
    help: { type: 'boolean', short: 'h' },
    sample: { type: 'boolean' },
    'tracker-wallet': { type: 'string' },
    'compare-history': { type: 'string', multiple: true },
    json: { type: 'boolean' },
    workbook: { type: 'string' },
    full: { type: 'boolean' },
    check: { type: 'boolean' },
  } as const
  try {
    const { values, positionals, tokens } = parseArgs({
      args,
      options,
      allowPositionals: true,
      tokens: true,
    })
    if (values.help) return { values, positionals }
    const repeated = (name: string) =>
      tokens.filter((t) => t.kind === 'option' && t.name === name).length > 1
    if (repeated('workbook')) {
      throw new CliError('Specify only one --workbook destination.')
    }
    if (repeated('tracker-wallet')) {
      throw new CliError('Specify only one --tracker-wallet label.')
    }
    if (values['tracker-wallet']?.trim() === '')
      throw new CliError('Supply a nonempty label for --tracker-wallet.')
    if (values.sample && values['compare-history'])
      throw new CliError('--compare-history requires local CSVs and cannot be used with --sample.')
    if (values.sample && positionals.length)
      throw new CliError('Choose either --sample or local CSV paths.')
    if (!values.sample && !positionals.length)
      throw new CliError('Supply CSV paths or --sample. See --help for usage.')
    if (positionals.length > maxFiles) throw new CliError(`Supply at most ${maxFiles} CSV files.`)
    if (values.workbook !== undefined) validatePath(values.workbook, '.xlsx', 'The workbook path')
    if (values.full && !values.workbook) throw new CliError('--full requires --workbook PATH.')
    positionals.forEach((path, i) => validatePath(path, '.csv', `Input ${i + 1}`))
    values['compare-history']?.forEach((path, i) => validatePath(path, '.csv', `Replacement ${i + 1}`))
    return { values, positionals }
  } catch (error) {
    if (error instanceof CliError) throw error
    // Node's argument errors can quote private paths or wallet labels.
    throw new CliError('Invalid option or missing option value. Use --help for usage.')
  }
}

function readInput(path: string, label: string, remaining: number): File {
  let fd: number | undefined
  try {
    const initial = lstatSync(path)
    if (!initial.isFile())
      throw new CliError(`${label} must be a regular CSV file. Supply the file itself.`)
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    const stat = fstatSync(fd)
    const changed = () =>
      new CliError(`${label} changed during the read. Retry with a stable local copy.`)
    if (!stat.isFile() || stat.dev !== initial.dev || stat.ino !== initial.ino) throw changed()
    if (stat.size > remaining) throw new CliError('Input files exceed the combined 36 MiB limit.')
    // Limit actual reads as well as stat sizes. A growing file cannot exhaust the byte budget.
    const bytes = new Uint8Array(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, null)
      if (!n) throw changed()
      offset += n
    }
    if (readSync(fd, new Uint8Array(1), 0, 1, null) || fstatSync(fd).mtimeMs !== stat.mtimeMs)
      throw changed()
    // analyze(File) verifies UTF-8 and hashes the original bytes, including a possible BOM.
    return new File([bytes], basename(path))
  } catch (error) {
    if (error instanceof CliError) throw error
    throw new CliError(`Cannot read ${label.toLowerCase()}. Check the path and read permissions.`)
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function readInputs(paths: string[], retained: File[] = []) {
  if (retained.length + paths.length > maxFiles)
    throw new CliError(`Supply at most ${maxFiles} CSV files per review, including Taostats reports.`)
  const files = [...retained]
  let remaining = maxBytes - retained.reduce((total, file) => total + file.size, 0)
  for (const [i, path] of paths.entries()) {
    const file = readInput(path, `${retained.length ? 'Replacement' : 'Input'} ${i + 1}`, remaining)
    remaining -= file.size
    files.push(file)
  }
  return files
}

async function replaceHistory(inputs: File[], before: Report, paths: string[], trackerWallet?: string) {
  // Source order matches input order, even when wallet selection aliases the filenames.
  // Each reused File contains the exact Taostats bytes captured for the first review.
  const originals = inputs.filter((_, i) => before.sources[i].origin === 'taostats')
  if (originals.length === inputs.length)
    throw new CliError('Include the original CoinTracker history alongside the Taostats reports.')
  const report = await analyze(readInputs(paths, originals), { trackerWallet })
  if (report.sources.slice(originals.length).some((source) => source.origin !== 'cointracker'))
    throw new CliError('Supply only CoinTracker transaction history CSVs with --compare-history.')

  // The changes array contains private row references. Only emit these counts.
  const { stable, added, lost, beforeFindings, afterFindings } = compareRevision(before, report)
  return { report, revision: { stable, added, lost, beforeFindings, afterFindings } }
}

type RevisionCounts = Omit<Revision, 'changes'>

function summarizeScope(report: Report) {
  if (!report.scope) return
  // Never copy the scope object into CLI output. It contains private identifiers.
  let sourceRows = 0,
    selected = 0,
    outside = 0,
    unassigned = 0,
    partial = 0
  for (const source of report.sources) {
    if (source.origin === 'cointracker') sourceRows += source.count
  }
  for (const source of report.scope.sources) {
    selected += source.selected
    outside += source.outside
    unassigned += source.unassigned
    partial += source.partial
  }
  return { sourceRows, selected, omitted: outside + unassigned, outside, unassigned, partial }
}

function summarize(report: Report, synthetic: boolean, revision?: RevisionCounts) {
  const sources = { taostats: 0, cointracker: 0 }
  for (const source of report.sources) sources[source.origin]++
  const rows = { total: report.rows.length, eligibleTaostats: 0, eligibleCoinTracker: 0, excluded: 0 }
  for (const row of report.rows) {
    if (row.excluded) rows.excluded++
    else if (row.origin === 'taostats') rows.eligibleTaostats++
    else rows.eligibleCoinTracker++
  }
  const findings = { check: 0, review: 0, info: 0 }
  for (const finding of report.findings) findings[finding.severity]++
  const swapPairs = report.ties.filter((t) => t.type === 'swap').length
  const links = { swapPairs, coinTrackerLinks: report.ties.length - swapPairs }
  let comparison: 'compared' | 'taostats-only' | 'scope-paused' | 'no-eligible-history' = 'compared'
  if (!sources.cointracker) comparison = 'taostats-only'
  else if (report.findings.some((f) => ['scope', 'tracker-wallet', 'empty-source'].includes(f.code)))
    comparison = 'scope-paused'
  else if (!rows.eligibleCoinTracker) comparison = 'no-eligible-history'
  const scope = summarizeScope(report)
  return {
    schemaVersion: 1,
    sample: synthetic,
    comparison,
    sources,
    rows,
    findings,
    links,
    scope,
    revision,
  }
}

function textSummary(summary: ReturnType<typeof summarize>, mixedHistory: boolean) {
  const { sources, rows, findings, links, scope, revision } = summary
  const coverage = {
    compared: revision
      ? 'Compared both histories. Review counts below use the replacement history.'
      : 'Compared eligible rows in the supplied exports.',
    'taostats-only': 'Taostats only. No CoinTracker history was supplied.',
    'scope-paused': mixedHistory
      ? 'CoinTracker comparison paused. Use --tracker-wallet LABEL or supply a single-wallet history.'
      : 'CoinTracker comparison paused. Check the wallet and network scope.',
    'no-eligible-history': scope
      ? 'CoinTracker comparison skipped. The selected wallet has no eligible rows.'
      : 'CoinTracker comparison skipped. The history has no eligible rows.',
  }
  return [
    `Cairn Works Subnet Books | ${summary.sample ? 'Fictional sample' : 'Supplied records'}`,
    coverage[summary.comparison],
    `Files     ${sources.taostats} Taostats, ${sources.cointracker} CoinTracker`,
    ...(scope
      ? [
          `Scope     ${scope.sourceRows} CoinTracker source rows, ${scope.selected} selected (${scope.partial} partial), ${scope.omitted} omitted (${scope.outside} outside, ${scope.unassigned} unassigned)`,
        ]
      : []),
    `Rows      ${rows.total} ${scope ? 'in review' : 'total'}, ${rows.eligibleTaostats} eligible Taostats, ${rows.eligibleCoinTracker} eligible CoinTracker, ${rows.excluded} excluded`,
    `Links     ${links.swapPairs} swap pairs, ${links.coinTrackerLinks} CoinTracker links`,
    `Findings  ${findings.check} check, ${findings.review} review, ${findings.info} info`,
    ...(revision
      ? [
          `Revision  CoinTracker links   ${revision.stable} stable, ${revision.added} new, ${revision.lost} lost`,
          `          Findings            ${revision.beforeFindings} before, ${revision.afterFindings} after`,
        ]
      : []),
  ].join('\n')
}

function saveWorkbook(path: string, bytes: Uint8Array) {
  let fd: number
  try {
    fd = openSync(path, 'wx', 0o600)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new CliError('Workbook destination already exists. Choose a new .xlsx path.')
    }
    throw new CliError('Cannot create the workbook. Check the destination directory and permissions.')
  }
  let created: Stats | undefined
  try {
    try {
      created = fstatSync(fd)
      writeFileSync(fd, bytes)
    } finally {
      closeSync(fd)
    }
  } catch {
    // Only clean up our own failed creation, never a pre-existing destination.
    try {
      const current = lstatSync(path)
      if (created && current.dev === created.dev && current.ino === created.ino) unlinkSync(path)
    } catch {
      /* The filesystem may also reject cleanup. */
    }
    throw new CliError(
      'Workbook write failed. Check the destination and free disk space before retrying.',
    )
  }
}

async function run() {
  const { values, positionals } = parseOptions(process.argv.slice(2))
  if (values.help) {
    writeFileSync(1, help)
    return 0
  }
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 12)) throw new CliError('Use Node.js 22.12 or newer.')
  const inputs = values.sample ? [] : readInputs(positionals)
  const trackerWallet = values['tracker-wallet']
  let report: Report
  let revision: RevisionCounts | undefined
  try {
    report = await analyze(values.sample ? sample : inputs, { trackerWallet })
    if (values['compare-history']) {
      const result = await replaceHistory(inputs, report, values['compare-history'], trackerWallet)
      report = result.report
      revision = result.revision
    }
  } catch (error) {
    if (error instanceof CliError) throw error
    if (error instanceof RevisionError) throw new CliError(`Cannot compare history. ${error.message}`)
    if (error instanceof WalletScopeError)
      throw new CliError(`Cannot apply --tracker-wallet. ${error.message}`)
    // Engine input diagnostics use ordinal file/line numbers and schema vocabulary.
    // Other exceptions (including OS/library diagnostics) must not reach the terminal.
    if (
      error instanceof Error &&
      /^(File \d+[,. ]|More than 150,000 CSV records\.|No usable Taostats rows\.)/.test(error.message)
    ) {
      throw new CliError(error.message)
    }
    throw new CliError('Could not analyze these records. Check the CSV format and input limits.')
  }
  if (
    revision &&
    !report.rows.some(
      (row) => row.origin === 'cointracker' && !row.excluded && (row.sentWallet || row.receivedWallet),
    )
  ) {
    writeFileSync(
      2,
      'Warning. Neither history has wallet labels on eligible rows. Confirm the same wallet and date range in both exports.\n',
    )
  }
  if (values.workbook) {
    if (values.full) {
      const details = report.scope
        ? 'the selected wallet label, coldkey, network, transaction references and hashes covering all input rows'
        : 'wallet identifiers, filenames, hashes and transaction references'
      writeFileSync(2, `Warning. The full workbook may include ${details}. Keep this copy private.\n`)
    }
    const bytes = workbook(report, { redacted: !values.full, sample: !!values.sample, decisions: {} })
    saveWorkbook(values.workbook, bytes)
  }
  const summary = summarize(report, !!values.sample, revision)
  let output = values.json
    ? JSON.stringify(summary)
    : textSummary(
        summary,
        report.findings.some((f) => f.code === 'tracker-wallet'),
      )
  if (values.workbook && !values.json) {
    output += values.full
      ? '\nWrote the full workbook.'
      : '\nWrote the redacted workbook. Times, amounts and assets remain visible.'
  }
  writeFileSync(1, output + '\n')
  const flagged = summary.findings.check || summary.findings.review || revision?.lost
  return values.check && flagged ? 1 : 0
}

run().then(
  (code) => {
    process.exitCode = code
  },
  (error) => {
    process.exitCode = 2
    const message =
      error instanceof CliError
        ? error.message
        : 'Operation failed. Check the input limits and output permissions.'
    writeFileSync(2, `Subnet Books: ${message}\n`)
  },
)
