import type { Input, Report } from './model'
import { parseInputs } from './parse'
import { reconcile } from './reconcile'
import type { MatchOptions } from './reconcile'
import { walletChoices, type WalletChoices } from './scope'

export const maxFiles = 256
export const maxBytes = 36 * 1024 * 1024
export { maxRows } from './parse'

export async function digest(bytes: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle)
    throw new Error(
      'Local file checks need a current browser over HTTPS or the downloaded offline edition.',
    )
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

export type CsvBytes = { name: string; buffer: ArrayBuffer }
type ReportInput = File | Input | CsvBytes

function checkByteLimit(total: number) {
  if (total > maxBytes)
    throw new Error(
      'These files exceed 36 MiB. Split the review at a consistent UTC date or by wallet.',
    )
}

function checkSelection(files: ReportInput[]) {
  if (files.length < 1) throw new Error('Choose at least one Taostats CSV report.')
  if (files.length > maxFiles)
    throw new Error('This review supports up to 256 files at once. Start with one wallet.')
  let total = 0
  for (const file of files) {
    if (!/\.csv$/i.test(file.name))
      throw new Error('Choose uncompressed .csv files only. Extract any ZIP folders first.')
    if ('size' in file) total += file.size
    else if ('buffer' in file) total += file.buffer.byteLength
  }
  checkByteLimit(total)
}

async function readBytes(file: File, position: number) {
  const failed = () => new Error(`File ${position} could not be read. Select the original CSV again.`)
  let buffer: ArrayBuffer
  try {
    buffer = await file.arrayBuffer()
  } catch {
    throw failed()
  }
  if (buffer.byteLength !== file.size) throw failed()
  return buffer
}

// WebKit can read a selected File on the page but fail to read it in a blob worker
// when the page opened from disk. Transfer the bytes and keep decoding in the worker.
export async function readBrowserFiles(files: File[], signal: AbortSignal): Promise<CsvBytes[]> {
  signal.throwIfAborted()
  checkSelection(files)
  const inputs: CsvBytes[] = []
  for (const file of files) {
    const buffer = await readBytes(file, inputs.length + 1)
    signal.throwIfAborted()
    inputs.push({ name: file.name, buffer })
  }
  return inputs
}

async function loadReports(files: ReportInput[]) {
  checkSelection(files)
  let total = 0
  const inputs: Input[] = []
  for (const file of files) {
    const buffer =
      'buffer' in file
        ? file.buffer
        : 'arrayBuffer' in file
          ? await readBytes(file, inputs.length + 1)
          : new TextEncoder().encode(file.text).buffer
    total += buffer.byteLength
    checkByteLimit(total)
    let raw: string
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    } catch {
      throw new Error(
        'File ' + (inputs.length + 1) + ' is not UTF-8. Save a UTF-8 CSV or use the original export.',
      )
    }
    if (raw.includes('\u0000'))
      throw new Error(
        'File ' + (inputs.length + 1) + ' looks like a binary or UTF-16 file. Save it as UTF-8 CSV.',
      )
    const name =
      file.name
        .split(/[\\/]/)
        .at(-1)
        ?.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
        .slice(0, 240) || 'source.csv'
    inputs.push({ text: raw, name, sha256: await digest(buffer) })
  }
  return parseInputs(inputs)
}

export async function analyze(files: ReportInput[], options: MatchOptions = {}): Promise<Report> {
  return reconcile(await loadReports(files), options)
}

export type BrowserReview =
  { kind: 'wallets'; choices: WalletChoices } | { kind: 'report'; report: Report }

/** When history contains multiple labels, return only the chooser to the UI.
 * A confirmed choice re-reads the original files to retain line and hash evidence.
 */
export async function startReview(
  files: ReportInput[],
  options: MatchOptions = {},
  askForWallet = false,
): Promise<BrowserReview> {
  const parsed = await loadReports(files)
  if (options.trackerWallet === undefined) {
    const choices = walletChoices(parsed.rows)
    if (choices && (askForWallet || choices.wallets.length > 1)) return { kind: 'wallets', choices }
    if (askForWallet)
      throw new Error(
        'No wallet list is available. Check for one Taostats coldkey and network and for Sent Wallet or Received Wallet in CoinTracker. Or turn off the filter to inspect all rows.',
      )
  }
  return { kind: 'report', report: reconcile(parsed, options) }
}

export async function runId(report: Report) {
  // Tie saved decisions to the exact input order and the actual set of findings.
  const value = JSON.stringify([
    'subnet-books/1',
    !!report.mapNumberedAlpha,
    report.sources.map((s) => s.sha256),
    report.findings.map((f) => [f.code, f.refs]),
    report.ties.map((t) => [t.type, t.a, t.b]),
    // Opposite sides of a shared transfer can have identical findings and links.
    // Keep existing fingerprints unchanged when no wallet has been selected.
    ...(report.scope ? [report.scope] : []),
  ])
  return digest(new TextEncoder().encode(value).buffer)
}
