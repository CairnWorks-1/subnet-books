import type { Report, Row, Source, TaoRow, Tie, WalletScope } from './model'

export type RevisionTieType = Exclude<Tie['type'], 'swap'>

export type RevisionChange = {
  type: RevisionTieType
  beforeTao: string
  afterTao: string
} & (
  | { kind: 'added'; beforeHistory: null; afterHistory: string }
  | { kind: 'lost'; beforeHistory: string; afterHistory: null }
)

export interface Revision {
  /** Taostats amounts with a history candidate in both reviews. The history row can change. */
  stable: number
  added: number
  lost: number
  /** Counts of finding cards, including grouped findings. */
  beforeFindings: number
  afterFindings: number
  changes: RevisionChange[]
}

export class RevisionError extends Error {
  override name = 'RevisionError'
}

const originalsMessage =
  'Load the same complete set of original Taostats CSVs once each, in the same order, in both reviews.'
const historyMessage =
  'Include a CoinTracker transaction history with eligible rows in each review. Check the wallet and export filters.'
const walletMessage =
  'Run both reviews for one wallet and network with the same CoinTracker wallet selection. If more accounts appear in the update, reopen the original files with the wallet filter.'
const alphaMessage = 'Run both reviews with the same numbered ALPHA matching setting.'
const incompleteMessage =
  'Run both reviews again from the original CSVs to restore complete file, row and candidate references.'

const types: readonly RevisionTieType[] = ['sent', 'received', 'fee', 'income']
const present = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0
const count = (value: number) => Number.isSafeInteger(value) && value >= 0

interface IndexedFile {
  source: Source
  rows: Map<number, Row>
  expectedRows: number
}

function indexFiles(sources: Source[]) {
  const files = new Map<string, IndexedFile>()
  const originals: IndexedFile[] = []
  const hashes = new Set<string>()
  for (const source of sources) {
    if (!present(source?.id) || files.has(source.id) || !count(source.count) || source.count === 0)
      throw new RevisionError(incompleteMessage)
    const file: IndexedFile = { source, rows: new Map(), expectedRows: source.count }
    files.set(source.id, file)
    if (source.origin === 'cointracker') continue
    if (source.origin !== 'taostats') throw new RevisionError(incompleteMessage)
    if (typeof source.sha256 !== 'string' || !/^[\da-f]{64}$/i.test(source.sha256))
      throw new RevisionError(
        'Reopen the original Taostats CSVs in both reviews to verify their SHA-256 fingerprints.',
      )
    const hash = source.sha256.toLowerCase()
    if (hashes.has(hash)) throw new RevisionError(originalsMessage)
    hashes.add(hash)
    originals.push(file)
  }
  if (!originals.length) throw new RevisionError(originalsMessage)
  if (files.size === originals.length) throw new RevisionError(historyMessage)
  return { files, originals }
}

// In a scoped review the manifest retains original file counts while the report
// contains only selected rows. The replacement history can have different counts.
function checkScope(
  scope: WalletScope | undefined,
  files: Map<string, IndexedFile>,
  historyFiles: number,
) {
  if (scope === undefined) return
  if (
    scope?.version !== 1 ||
    !present(scope.label) ||
    !present(scope.coldkey) ||
    !present(scope.network) ||
    !Array.isArray(scope.sources) ||
    scope.sources.length !== historyFiles
  )
    throw new RevisionError(walletMessage)
  const seen = new Set<string>()
  for (const entry of scope.sources) {
    const file = files.get(entry?.fileId)
    if (
      file?.source.origin !== 'cointracker' ||
      seen.has(entry.fileId) ||
      ![entry.selected, entry.outside, entry.unassigned, entry.partial].every(count) ||
      entry.selected + entry.outside + entry.unassigned !== file.source.count ||
      entry.partial > entry.selected
    )
      throw new RevisionError(walletMessage)
    seen.add(entry.fileId)
    file.expectedRows = entry.selected
  }
}

function indexLinks(ties: Tie[], rows: Map<string, Row>) {
  const links = new Map<string, Partial<Record<RevisionTieType, string>>>()
  const usedHistory = new Set<string>()
  for (const tie of ties) {
    const tao = rows.get(tie?.a)
    const other = rows.get(tie?.b)
    if (tao?.origin !== 'taostats' || tao.excluded || !other || other.excluded)
      throw new RevisionError(incompleteMessage)
    if (tie.type === 'swap') {
      if (other.origin !== 'taostats') throw new RevisionError(incompleteMessage)
      continue
    }
    if (other.origin !== 'cointracker' || !types.includes(tie.type))
      throw new RevisionError(incompleteMessage)
    const legs = links.get(tao.id) ?? {}
    // Income candidates and ordinary credits both consume the received field.
    const historyLeg = (tie.type === 'income' ? 'received' : tie.type) + ':' + other.id
    if (legs[tie.type] || usedHistory.has(historyLeg)) throw new RevisionError(incompleteMessage)
    legs[tie.type] = other.id
    links.set(tao.id, legs)
    usedHistory.add(historyLeg)
  }
  return links
}

function indexReview(report: Report) {
  if (
    !report ||
    !Array.isArray(report.sources) ||
    !Array.isArray(report.rows) ||
    !Array.isArray(report.findings) ||
    !Array.isArray(report.ties)
  )
    throw new RevisionError(incompleteMessage)
  if (report.mapNumberedAlpha !== undefined && typeof report.mapNumberedAlpha !== 'boolean')
    throw new RevisionError(alphaMessage)
  const { files, originals } = indexFiles(report.sources)
  const scope = report.scope
  checkScope(scope, files, files.size - originals.length)
  const byId = new Map<string, Row>()
  let anchor: TaoRow | undefined
  let historyLabel: string | undefined
  let eligibleHistory = false
  for (const row of report.rows) {
    const file = files.get(row?.fileId)
    if (
      !file ||
      file.source.origin !== row.origin ||
      !present(row.id) ||
      byId.has(row.id) ||
      !Number.isSafeInteger(row.line) ||
      row.line < 2 ||
      file.rows.has(row.line) ||
      typeof row.excluded !== 'boolean'
    )
      throw new RevisionError(incompleteMessage)
    byId.set(row.id, row)
    file.rows.set(row.line, row)
    if (row.origin === 'taostats') {
      if (scope && (row.wallet !== scope.coldkey || row.network !== scope.network || row.misaligned))
        throw new RevisionError(walletMessage)
      if (row.excluded) continue
      anchor ??= row
      if (
        !present(row.wallet) ||
        !present(row.network) ||
        row.wallet !== anchor.wallet ||
        row.network !== anchor.network
      )
        throw new RevisionError(walletMessage)
    } else {
      if (scope && row.sentWallet !== scope.label && row.receivedWallet !== scope.label)
        throw new RevisionError(walletMessage)
      // Ignored rows can still appear in workbook evidence. Check their labels
      // just as the initial wallet chooser does before exposing any replacement.
      for (const label of [row.sentWallet, row.receivedWallet]) {
        if (!label) continue
        historyLabel ??= label
        if (label !== historyLabel || (scope && label !== scope.label))
          throw new RevisionError(walletMessage)
      }
      if (!row.excluded) eligibleHistory = true
    }
  }
  for (const file of files.values())
    if (file.expectedRows !== file.rows.size) throw new RevisionError(incompleteMessage)
  if (!anchor)
    throw new RevisionError(
      'Include a Taostats report with eligible rows for the wallet and network in each review.',
    )
  if (!eligibleHistory) throw new RevisionError(historyMessage)
  for (const finding of report.findings) {
    if (finding?.code === 'scope' || finding?.code === 'tracker-wallet')
      throw new RevisionError(walletMessage)
    if (finding?.code === 'empty-tracker') throw new RevisionError(historyMessage)
    if (
      finding?.code === 'empty-source' ||
      !present(finding?.code) ||
      !Array.isArray(finding.refs) ||
      finding.refs.some((ref) => !byId.has(ref))
    )
      throw new RevisionError(incompleteMessage)
  }
  return { originals, historyLabel, links: indexLinks(report.ties, byId) }
}

/** Compare candidate presence for each original Taostats file, physical line and leg.
 * History file IDs, physical lines and transaction identifiers can all change. */
export function compareRevision(before: Report, after: Report): Revision {
  const old = indexReview(before)
  const next = indexReview(after)
  if (
    old.historyLabel !== next.historyLabel ||
    before.scope?.version !== after.scope?.version ||
    before.scope?.label !== after.scope?.label ||
    before.scope?.coldkey !== after.scope?.coldkey ||
    before.scope?.network !== after.scope?.network
  )
    throw new RevisionError(walletMessage)
  if (!!before.mapNumberedAlpha !== !!after.mapNumberedAlpha) throw new RevisionError(alphaMessage)
  if (old.originals.length !== next.originals.length) throw new RevisionError(originalsMessage)
  const revision: Revision = {
    stable: 0,
    added: 0,
    lost: 0,
    beforeFindings: before.findings.length,
    afterFindings: after.findings.length,
    changes: [],
  }
  for (const [i, file] of old.originals.entries()) {
    const other = next.originals[i]
    if (file.source.sha256.toLowerCase() !== other.source.sha256.toLowerCase())
      throw new RevisionError(originalsMessage)
    if (file.rows.size !== other.rows.size) throw new RevisionError(incompleteMessage)
    for (const [line, beforeRow] of file.rows) {
      const afterRow = other.rows.get(line)
      if (!afterRow || afterRow.excluded !== beforeRow.excluded)
        throw new RevisionError(incompleteMessage)
      const previous = old.links.get(beforeRow.id)
      const current = next.links.get(afterRow.id)
      if (!previous && !current) continue
      for (const type of types) {
        const beforeHistory = previous?.[type]
        const afterHistory = current?.[type]
        if (beforeHistory && afterHistory) revision.stable++
        else if (afterHistory) {
          revision.added++
          revision.changes.push({
            kind: 'added',
            type,
            beforeTao: beforeRow.id,
            afterTao: afterRow.id,
            beforeHistory: null,
            afterHistory,
          })
        } else if (beforeHistory) {
          revision.lost++
          revision.changes.push({
            kind: 'lost',
            type,
            beforeTao: beforeRow.id,
            afterTao: afterRow.id,
            beforeHistory,
            afterHistory: null,
          })
        }
      }
    }
  }
  return revision
}
