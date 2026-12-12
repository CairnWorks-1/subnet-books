import type { Row, TaoRow } from './model'

// Decimal heights can exceed Number precision. Leave other identifiers opaque.
export const blockKey = (block: string) =>
  /^\d+$/.test(block) ? block.replace(/^0+(?=\d)/, '') : block

// The parser retains an ordinal for each case-sensitive Additional data value.
// Only the recognized asset labels also have a canonical spelling in otherToken.
const detail = (row: TaoRow) => row.otherToken || row.additionalRef

export function normalizedFields(row: Row, omitDetail = false) {
  const { id: _, fileId: __, line: ___, excluded: ____, ...data } = row
  if (data.origin === 'taostats') {
    data.block = blockKey(data.block)
    if (omitDetail || data.otherToken) delete data.additionalRef
    if (omitDetail) data.otherToken = ''
  }
  return JSON.stringify(data)
}

interface Version {
  rows: TaoRow[]
  files: Set<string>
}

function versions<K>(batch: TaoRow[], identify: (row: TaoRow) => K) {
  const groups = new Map<K, Version>()
  for (const row of batch) {
    const key = identify(row)
    let group = groups.get(key)
    if (!group) {
      group = { rows: [], files: new Set() }
      groups.set(key, group)
    }
    group.rows.push(row)
    group.files.add(row.fileId)
  }
  return groups
}

// Count each version once per file, even when a line is repeated. A file
// containing all the versions establishes that they coexisted.
function fileCounts(groups: Iterable<Version>) {
  const counts = new Map<string, number>()
  for (const group of groups)
    for (const file of group.files) counts.set(file, (counts.get(file) ?? 0) + 1)
  return counts
}

// Remove payments that appeared alongside all possible revisions. Index by
// file so that even a large batch needs no pairwise row comparisons.
function unresolved(payments: Version[], alternatives: Version[]) {
  if (!alternatives.length) return []
  const counts = fileCounts(alternatives)
  return payments.filter(({ files }) =>
    [...files].every((file) => counts.get(file) !== alternatives.length),
  )
}

// Group by all fields except Additional data. Each unidentified amount is
// either a possible copy, a distinct payment observed alongside the others,
// or a separate version that needs checking for a changed quantity.
function compareMissingDetails(batch: TaoRow[]) {
  const payments = versions(batch, (row) => normalizedFields(row, true))
  const identified: Version[] = []
  const unidentified: Version[] = []
  const uncertain: { rows: TaoRow[]; missing: TaoRow[] }[] = []
  for (const payment of payments.values()) {
    const { rows } = payment
    const details = versions(rows, detail)
    const missing = details.get(undefined)
    if (missing && details.size === 1) {
      unidentified.push(payment)
      continue
    }
    if (missing) {
      const counts = fileCounts(details.values())
      if (![...counts.values()].includes(details.size)) {
        uncertain.push({ rows, missing: missing.rows })
        // Only one detailed version could explain this shorter copy. Both
        // files can still establish that its amount coexisted with others.
        if (details.size === 2) {
          identified.push(payment)
          continue
        }
      }
    }
    for (const [key, version] of details) if (key !== undefined) identified.push(version)
  }
  // A shortened export can also change a quantity. Preserve unrelated known
  // recipients when a file shows them alongside the possible revision.
  const known = unresolved(identified, unidentified)
  const unknown = unresolved(unidentified, known)
  return { uncertain, changed: unknown.length ? [...known, ...unknown] : [] }
}

/** Compare an anchored movement batch or a single UTC day of income. */
export function compareBatch(batch: TaoRow[]) {
  if (batch[0].action === 'income') {
    // Daily income has one value per wallet, network, token and UTC day.
    const first = normalizedFields(batch[0])
    const different = batch.some((row) => normalizedFields(row) !== first)
    return { uncertain: [], disputed: different ? batch : [] }
  }
  const byDetail = versions(batch, detail)
  const mixed = byDetail.has(undefined) && byDetail.size > 1
  const { uncertain, changed } = mixed ? compareMissingDetails(batch) : { uncertain: [], changed: [] }
  const held = new Set(uncertain.flatMap((group) => group.missing))
  const conflicts = new Set<TaoRow>()
  for (const group of changed) for (const row of group.rows) if (!held.has(row)) conflicts.add(row)

  // Within each recipient, retain payments agreed by every file or seen
  // together in one file. A disputed movement must keep all its copies.
  for (const { rows, files } of byDetail.values()) {
    if (files.size === 1) continue
    const entries = versions(
      rows.filter((row) => !held.has(row)),
      normalizedFields,
    )
    if (entries.size < 2) continue
    const counts = fileCounts(entries.values())
    if ([...counts.values()].includes(entries.size)) continue
    for (const entry of entries.values()) {
      if (entry.files.size === counts.size) continue
      for (const row of entry.rows) conflicts.add(row)
    }
  }
  return { uncertain, disputed: batch.filter((row) => conflicts.has(row)) }
}
