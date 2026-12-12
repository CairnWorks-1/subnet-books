import type { Origin } from '../model'
import { fileError, type RecordLine } from './csv'

export interface Layout {
  origin: Origin
  columns: Map<string, number>
}

const taoKeys = ['coldkey', 'network', 'token', 'transaction_type']
const taoValues = ['credit_amount', 'debit_amount', 'daily_income', 'staked_balance', 'total_balance']
const historyPairs = [
  ['sent_quantity', 'sent_currency'],
  ['received_quantity', 'received_currency'],
  ['fee_amount', 'fee_currency'],
]

/** Extra columns, including fiat cost bases and comments, are not used as amounts. */
export function readHeaders(header: RecordLine, file: number): Layout {
  const fail = (reason: string) => fileError(file, header.line, reason)
  const columns = new Map<string, number>()
  for (const [index, label] of header.cells.entries()) {
    const key = label
      .toLowerCase()
      .replace(/[ _]+/g, '_')
      .replace(/^(date|timestamp)_\(utc\)$/, '$1')
    if (!key || key.length > 256 || /[\r\n]/.test(key)) {
      throw fail('Invalid column heading. Use the original CSV with a complete header row.')
    }
    if (columns.has(key))
      throw fail('Duplicate column heading. Use the original CSV with unique headings.')
    columns.set(key, index)
  }
  const has = (key: string) => columns.has(key)
  const looksTao = has('coldkey') || has('transaction_type') || taoValues.some(has)
  const looksTracker = historyPairs.some((pair) => pair.some(has))
  if (looksTao && looksTracker) {
    throw fail(
      'Conflicting column headings. Load each Taostats and CoinTracker export as its own file.',
    )
  }
  if (looksTao) {
    const missing = taoKeys.filter((key) => !has(key))
    if (!has('timestamp') && !has('date')) missing.push('timestamp or date')
    if (!taoValues.some(has)) missing.push('an amount, income or balance column')
    if (missing.length) {
      throw fail(
        `Incomplete Taostats header. The report needs ${missing.join(', ').replaceAll('_', ' ')}.`,
      )
    }
    return { origin: 'taostats', columns }
  }
  if (looksTracker) {
    if (!has('type') && has('tag')) {
      throw fail(
        'This looks like the CoinTracker import template. Use the transaction history CSV downloaded from the Transactions page instead.',
      )
    }
    if (!has('date') || !has('type')) {
      throw fail(
        'CoinTracker history needs Date and Type columns. Download the history CSV from the Transactions page.',
      )
    }
    if (historyPairs.some((pair) => pair.some(has) && !pair.every(has))) {
      throw fail(
        'Incomplete CoinTracker header. Each sent, received or fee amount needs its matching currency column.',
      )
    }
    return { origin: 'cointracker', columns }
  }
  throw fail(
    'Unrecognized CSV header. Select a Taostats tax report or a CoinTracker transaction history export.',
  )
}
