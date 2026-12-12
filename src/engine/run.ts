import type { Input, Report } from './model'
import { parseInputs } from './parse'
import { reconcile } from './reconcile'
import type { MatchOptions } from './reconcile'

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

export async function analyze(files: (File | Input)[], options: MatchOptions = {}): Promise<Report> {
  if (files.length < 1) throw new Error('Choose at least one Taostats CSV report.')
  if (files.length > maxFiles)
    throw new Error('This review supports up to 256 files at once. Start with one wallet.')
  let total = 0
  const inputs: Input[] = []
  for (const file of files) {
    if (!/\.csv$/i.test(file.name))
      throw new Error('Choose uncompressed .csv files only. Extract any ZIP folders first.')
    if ('size' in file && total + file.size > maxBytes)
      throw new Error(
        'These files exceed 36 MiB. Split the review at a consistent UTC date or by wallet.',
      )
    const buffer =
      typeof file.text === 'string'
        ? new TextEncoder().encode(file.text).buffer
        : await (file as File).arrayBuffer()
    total += buffer.byteLength
    if (total > maxBytes)
      throw new Error(
        'These files exceed 36 MiB. Split the review at a consistent UTC date or by wallet.',
      )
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
  return reconcile(parseInputs(inputs), options)
}

export async function runId(report: Report) {
  // Tie saved decisions to the exact input order and the actual set of findings.
  const value = JSON.stringify([
    'subnet-books/1',
    !!report.mapNumberedAlpha,
    report.sources.map((s) => s.sha256),
    report.findings.map((f) => [f.code, f.refs]),
    report.ties.map((t) => [t.type, t.a, t.b]),
  ])
  return digest(new TextEncoder().encode(value).buffer)
}
