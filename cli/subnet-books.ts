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
import { analyze, maxBytes, maxFiles } from '../src/engine/run'
import { workbook } from '../src/export/workbook'

const help = `Cairn Works Subnet Books
Compare local Taostats tax reports and optional CoinTracker transaction history.

Usage
  node subnet-books.mjs [options] -- report.csv [history.csv ...]
  node subnet-books.mjs --sample [options]

Options
  --sample           Use the embedded fictional records.
  --json             Print the count summary as JSON on stdout.
  --workbook PATH    Create a new redacted .xlsx file at PATH.
  --full             Include original identifiers in the requested workbook.
  --check            Exit 1 if there are check or review findings.
  -h, --help         Show this help.
  --                 Treat remaining arguments as input paths.

Use UTF-8 CSV files, up to 256 files, 36 MiB combined and 150,000 data rows.
The default run prints a summary. Existing output paths are refused.
Exit 0 means success, 1 means findings under --check, and 2 means an error.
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
    if (tokens.filter((t) => t.kind === 'option' && t.name === 'workbook').length > 1) {
      throw new CliError('Specify only one --workbook destination.')
    }
    if (values.sample && positionals.length)
      throw new CliError('Choose either --sample or local CSV paths.')
    if (!values.sample && !positionals.length)
      throw new CliError('Supply CSV paths or --sample. See --help for usage.')
    if (positionals.length > maxFiles) throw new CliError(`Supply at most ${maxFiles} CSV files.`)
    if (values.workbook !== undefined) validatePath(values.workbook, '.xlsx', 'The workbook path')
    if (values.full && !values.workbook) throw new CliError('--full requires --workbook PATH.')
    positionals.forEach((path, i) => validatePath(path, '.csv', `Input ${i + 1}`))
    return { values, positionals }
  } catch (error) {
    if (error instanceof CliError) throw error
    // Node's argument errors quote the actual argument, which may be a private path.
    throw new CliError('Invalid option or missing option value. Use --help for usage.')
  }
}

function readInput(path: string, index: number, remaining: number): File {
  const label = `Input ${index + 1}`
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

function readInputs(paths: string[]) {
  let remaining = maxBytes
  return paths.map((path, i) => {
    const file = readInput(path, i, remaining)
    remaining -= file.size
    return file
  })
}

function summarize(report: Report, synthetic: boolean) {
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
  return { schemaVersion: 1, sample: synthetic, comparison, sources, rows, findings, links }
}

function textSummary(summary: ReturnType<typeof summarize>) {
  const { sources, rows, findings, links } = summary
  const coverage = {
    compared: 'Compared eligible rows in the supplied exports.',
    'taostats-only': 'Taostats only. No CoinTracker history was supplied.',
    'scope-paused': 'CoinTracker comparison paused. Check the wallet and network scope.',
    'no-eligible-history': 'CoinTracker comparison skipped. The history has no eligible rows.',
  }
  return [
    `Cairn Works Subnet Books | ${summary.sample ? 'Fictional sample' : 'Supplied records'}`,
    coverage[summary.comparison],
    `Files     ${sources.taostats} Taostats, ${sources.cointracker} CoinTracker`,
    `Rows      ${rows.total} total, ${rows.eligibleTaostats} eligible Taostats, ${rows.eligibleCoinTracker} eligible CoinTracker, ${rows.excluded} excluded`,
    `Links     ${links.swapPairs} swap pairs, ${links.coinTrackerLinks} CoinTracker links`,
    `Findings  ${findings.check} check, ${findings.review} review, ${findings.info} info`,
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
  const inputs = values.sample ? sample : readInputs(positionals)
  let report: Report
  try {
    report = await analyze(inputs)
  } catch (error) {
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
  if (values.workbook) {
    if (values.full)
      writeFileSync(
        2,
        'Warning. The full workbook may include wallet identifiers, filenames, hashes and transaction references. Keep this copy private.\n',
      )
    const bytes = workbook(report, { redacted: !values.full, sample: !!values.sample, decisions: {} })
    saveWorkbook(values.workbook, bytes)
  }
  const summary = summarize(report, !!values.sample)
  let output = values.json ? JSON.stringify(summary) : textSummary(summary)
  if (values.workbook && !values.json) {
    output += values.full
      ? '\nWrote the full workbook.'
      : '\nWrote the redacted workbook. Times, amounts and assets remain visible.'
  }
  writeFileSync(1, output + '\n')
  return values.check && (summary.findings.check || summary.findings.review) ? 1 : 0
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
