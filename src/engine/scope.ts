import { compactToken } from './amounts'
import type { Report, Row, TrackerRow, WalletScope } from './model'

export class WalletScopeError extends Error {}

export interface WalletChoices {
  coldkey: string
  network: string
  wallets: Array<{ label: string; count: number }>
}

// Even excluded Taostats lines are kept as evidence. They must all belong to the
// same account, and at least one row must be usable to anchor the comparison.
function singleSource(rows: Row[]) {
  let source: { coldkey: string; network: string } | undefined
  let usable = false
  for (const row of rows) {
    if (row.origin !== 'taostats') continue
    if (row.misaligned || !row.wallet || !row.network) return null
    source ??= { coldkey: row.wallet, network: row.network }
    if (row.wallet !== source.coldkey || row.network !== source.network) return null
    if (!row.excluded) usable = true
  }
  return usable && source ? source : null
}

/** Labels use exact CSV spelling. Count a same-wallet trade once, even with two legs. */
export function walletChoices(rows: Row[]): WalletChoices | null {
  const source = singleSource(rows)
  if (!source) return null
  const counts = new Map<string, number>()
  const count = (label: string) => {
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  for (const row of rows) {
    if (row.origin !== 'cointracker' || row.misaligned) continue
    count(row.sentWallet)
    if (row.receivedWallet !== row.sentWallet) count(row.receivedWallet)
  }
  if (!counts.size) return null
  // Keep the order independent of row order, user locale and collation rules.
  const wallets = [...counts.keys()].sort().map((label) => ({ label, count: counts.get(label)! }))
  return { ...source, wallets }
}

// A zero in an unused amount column is common. A currency without an amount
// can also be a malformed value; it cannot establish which wallet owns it.
const supplied = (amount: string, token: string) => (amount ? amount !== '0' : !!token)

function missingOwner(row: TrackerRow): boolean {
  // CoinTracker supplies no Fee Wallet. A fee-only row can have a Sent Wallet,
  // but a Received Wallet by itself tells us nothing about who paid a fee.
  return (
    !!row.invalidUnassignedField ||
    (!row.sentWallet && (supplied(row.sent, row.sentToken) || supplied(row.fee, row.feeToken))) ||
    (!row.receivedWallet && supplied(row.received, row.receivedToken))
  )
}

/** Keep unfiltered evidence visible without assigning a wallet on the reviewer's behalf.
 * Mutate only the review's copies, before any of these rows can consume a candidate. */
export function excludeUnassigned(rows: Row[]): string[] {
  let hasLabels = false
  let eligibleLabel = ''
  for (const row of rows) {
    if (row.origin !== 'cointracker' || row.misaligned) continue
    if (!row.sentWallet && !row.receivedWallet) continue
    // An ignored record can show that the export uses wallet labels, without
    // making that record an eligible candidate or introducing a second wallet.
    hasLabels = true
    if (row.excluded) continue
    for (const wallet of [row.sentWallet, row.receivedWallet]) {
      if (!wallet) continue
      // Removing a partly labeled row must never turn a multi-wallet pause into a match.
      if (eligibleLabel && eligibleLabel !== wallet) return []
      eligibleLabel = wallet
    }
  }
  if (!hasLabels) return []
  const tracked = (amount: string, token: string) =>
    supplied(amount, token) && compactToken(token) === token
  const refs: string[] = []
  for (const row of rows) {
    if (row.origin !== 'cointracker' || row.excluded || !missingOwner(row)) continue
    // A row entirely in unrelated currencies already gets an informational finding.
    if (
      !tracked(row.sent, row.sentToken) &&
      !tracked(row.received, row.receivedToken) &&
      !tracked(row.fee, row.feeToken)
    )
      continue
    row.excluded = true
    refs.push(row.id)
  }
  return refs
}

/** Work on copies of the original records, keeping their physical file/line IDs.
 * The whole history must be parsed and hashed before this selection is applied.
 */
export function selectWallet(input: Pick<Report, 'sources' | 'rows' | 'findings'>, label: string) {
  const source = singleSource(input.rows)
  if (!source)
    throw new WalletScopeError(
      'Wallet selection requires one Taostats coldkey and network across all lines and at least one eligible Taostats row.',
    )
  const byFile = new Map<string, WalletScope['sources'][number]>()
  const sources = input.sources.map((file) => {
    const tracker = file.origin === 'cointracker'
    if (tracker)
      byFile.set(file.id, { fileId: file.id, selected: 0, outside: 0, unassigned: 0, partial: 0 })
    // Even a filename can identify a different account. Preserve the original
    // digest, file ID and count to allow verification against the raw download.
    return { ...file, name: (tracker ? 'CoinTracker ' : 'Taostats ') + file.id + '.csv' }
  })
  const rows: Row[] = []
  const kept = new Set<string>()
  const partial = new Set<string>()
  for (const row of input.rows) {
    if (row.origin === 'cointracker') {
      const counts = byFile.get(row.fileId)!
      const selected = row.sentWallet === label || row.receivedWallet === label
      const unknown = missingOwner(row)
      if (row.misaligned || (!row.sentWallet && !row.receivedWallet) || (!selected && unknown)) {
        counts.unassigned++
        continue
      }
      if (!selected) {
        counts.outside++
        continue
      }
      counts.selected++
      if (
        unknown ||
        (row.sentWallet && row.sentWallet !== label) ||
        (row.receivedWallet && row.receivedWallet !== label)
      ) {
        counts.partial++
        partial.add(row.id)
      }
    }
    rows.push({ ...row, excluded: row.excluded || partial.has(row.id) })
    kept.add(row.id)
  }
  const scope: WalletScope = { version: 1, label, ...source, sources: [...byFile.values()] }
  if (!label || !scope.sources.some((file) => file.selected))
    throw new WalletScopeError('Choose one CoinTracker wallet label present in these files.')
  const findings = input.findings.filter((f) => f.refs.every((id) => kept.has(id)))
  return { sources, rows, findings, scope, partial }
}

/** Run after duplicate checks, which need the original address ordinals.
 * Only the selected side of a shared record may leave the engine. */
export function limitDisclosure(selection: ReturnType<typeof selectWallet>) {
  const { rows, scope, partial } = selection
  for (const row of rows) {
    if (row.origin !== 'cointracker') continue
    delete row.sentAddressRef
    delete row.receivedAddressRef
    delete row.invalidUnassignedField
    if (row.sentWallet !== scope.label) {
      row.sent = row.sentToken = row.sentWallet = ''
    }
    if (row.receivedWallet !== scope.label) {
      row.received = row.receivedToken = row.receivedWallet = ''
    }
    const shared = partial.has(row.id)
    if (shared || !row.sentWallet) row.fee = row.feeToken = ''
    if (shared) row.tx = row.txId = row.txHash = ''
  }
}
