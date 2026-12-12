import { positive, quantity, registration } from './amounts'
import type { Finding, Input, Location, Row, Source, TaoRow, TrackerRow } from './model'
import { fileError, readCsv, type RecordLine } from './parse/csv'
import { readHeaders, type Layout } from './parse/headers'
import { parseTime } from './parse/time'

export const maxRows = 150_000
const taoToken = /^(?:TAO|SN\d{1,6})$/
const decimals = /^(?:\d+(?:\.\d*)?|\.\d+)$/

const reasons = {
  'row-width': [
    'Wrong number of columns',
    'The record is shorter or longer than its header. A field may have shifted.',
  ],
  'invalid-date': [
    'Missing or invalid date',
    'A UTC date or time is missing, invalid or too precise to compare safely.',
  ],
  'date-conflict': [
    'Date and timestamp disagree',
    'The Date and Timestamp fields refer to different calendar days in UTC.',
  ],
  'invalid-number': [
    'Invalid numeric field',
    'Amounts must be plain decimals of zero or more, without signs, grouping or exponents.',
  ],
  'missing-source': [
    'Missing source details',
    'A wallet, network or Taostats token is missing or invalid.',
  ],
  'invalid-type': ['Missing or invalid event', 'The transaction type is missing or unreadable.'],
  'missing-amount': ['Amount missing', 'No usable quantity or balance was supplied for this event.'],
  'mixed-amounts': [
    'Conflicting amounts',
    'The record combines movement and daily income or balance fields inconsistently.',
  ],
  'invalid-direction': [
    'Check debit and credit',
    'A movement needs one positive amount on the correct side for its transaction type.',
  ],
  'missing-currency': [
    'Incomplete currency pair',
    'A quantity and its currency need to appear together.',
  ],
  'invalid-symbol': [
    'Unrecognized asset format',
    'A currency label is malformed. Its token identity was left unresolved.',
  ],
  'invalid-status': [
    'Unrecognized ignored flag',
    'The record does not state clearly whether it is ignored.',
  ],
  ignored: ['Ignored transaction', 'CoinTracker marked this row as ignored or spam.'],
} as const

type Issue = keyof typeof reasons

// Preserve distinctions for duplicate detection across files in the same run.
// Only opaque ordinals reach the report. Raw addresses and additional data stay here.
function ordinalMap() {
  const refs = new Map<string, number>()
  return (value: string) => {
    const previous = refs.get(value)
    if (previous !== undefined) return previous
    const ref = refs.size + 1
    refs.set(value, ref)
    return ref
  }
}
type Reference = ReturnType<typeof ordinalMap>

/** Keep one issue per excluded record. The first identifies the earliest reliable failure. */
class Fields {
  issue?: Issue
  column?: number
  constructor(
    private layout: Layout,
    private record: RecordLine,
  ) {
    if (record.cells.length !== layout.columns.size) this.issue = 'row-width'
  }

  get(key: string): string {
    const index = this.layout.columns.get(key)
    return index === undefined ? '' : (this.record.cells[index] ?? '')
  }

  invalid(issue: Issue, key?: string) {
    if (this.issue) return
    this.issue = issue
    const index = key && this.layout.columns.get(key)
    if (typeof index === 'number') this.column = index + 1
  }

  amount(key: string): string {
    const value = this.get(key)
    if (!value) return ''
    // Validate before using Big.js. Do not expand exponents, guess locale or discard signs.
    if (value.length > 128 || !decimals.test(value)) {
      this.invalid('invalid-number', key)
      return ''
    }
    return quantity(value)
  }

  event(raw: string): string {
    const action = raw.toLowerCase().replace(/[ _-]+/g, '_')
    if (/^[a-z][a-z0-9_]{0,63}$/.test(action)) return action
    this.invalid('invalid-type')
    return 'unknown'
  }

  currency(key: string, amount: string): string {
    const symbol = this.get(key).toUpperCase()
    if (symbol && !/^[\p{L}\p{N}][\p{L}\p{N}._+-]{0,63}$/u.test(symbol)) {
      this.invalid('invalid-symbol', key)
      return ''
    }
    if ((symbol && !amount) || (!symbol && amount && amount !== '0'))
      this.invalid('missing-currency', key)
    return symbol
  }
}

function readTao(data: Fields, location: Location, reference: Reference): TaoRow {
  const wallet = data.get('coldkey')
  const network = data.get('network').toLowerCase()
  const token = data.get('token').toUpperCase()
  if (!wallet) data.invalid('missing-source', 'coldkey')
  if (!/^[a-z][a-z0-9_-]{0,47}$/.test(network)) data.invalid('missing-source', 'network')
  if (!taoToken.test(token)) data.invalid('missing-source', 'token')
  const debit = data.amount('debit_amount')
  const credit = data.amount('credit_amount')
  const income = data.amount('daily_income')
  const incomeUsd = data.amount('daily_income_usd')
  const balance = data.amount('total_balance')
  const staked = data.amount('staked_balance')
  // Also validate balances present in a full export that are not used in totals.
  data.amount('free_balance')
  data.amount('locked_balance')
  data.amount('reserved_balance')
  const raw = data.get('transaction_type')
  const additional = data.get('additional_data')
  const other = additional.toUpperCase()
  let action = raw ? data.event(raw) : ''
  if (action === 'daily_income' || (!action && (income || incomeUsd))) action = 'income'
  if (action === 'opening_balance' || action === 'closing_balance' || (!action && (balance || staked)))
    action = 'balance'
  if (!action) data.invalid('invalid-type')
  // Some spreadsheets explicitly fill unused movement fields with zero.
  const outgoing = positive(debit)
  const incoming = positive(credit)
  if (action === 'income' || action === 'balance') {
    if (action === 'income' ? !income : !(balance || staked)) data.invalid('missing-amount')
    if (outgoing || incoming || (action === 'balance' && (income || incomeUsd)))
      data.invalid('mixed-amounts')
  } else {
    if (!debit && !credit) data.invalid('missing-amount')
    if (income || incomeUsd) data.invalid('mixed-amounts')
    // Fees and registrations with an explicit zero debit get their own review
    // downstream. All other movements, including swaps, require one positive leg.
    const cost = action === 'fee' || registration(action)
    if (incoming && outgoing) data.invalid('invalid-direction')
    else if (incoming && (cost || action === 'transfer_out'))
      data.invalid('invalid-direction', 'credit_amount')
    else if (outgoing && action === 'transfer_in') data.invalid('invalid-direction', 'debit_amount')
    else if (!incoming && !outgoing && !(cost && debit === '0')) data.invalid('invalid-direction')
  }
  const row: TaoRow = {
    ...location,
    origin: 'taostats',
    action: action || 'unknown',
    wallet,
    network,
    token,
    block: data.get('block_number'),
    extrinsic: data.get('extrinsic_id'),
    otherToken: taoToken.test(other) ? other : '',
    debit,
    credit,
    income,
    incomeUsd,
    balance,
    staked,
    priceUsd: data.amount('token_price_in_usd'),
    priceTao: data.amount('token_price_in_tao'),
  }
  if (additional) row.additionalRef = reference(additional)
  return row
}

function readHistory(data: Fields, location: Location, reference: Reference): TrackerRow {
  const ignored = data.get('ignored').toLowerCase()
  if (['true', 'yes', 'y', '1', 'ignored'].includes(ignored)) data.invalid('ignored')
  else if (!['false', 'no', 'n', '0', ''].includes(ignored)) data.invalid('invalid-status', 'ignored')
  const action = data.event(data.get('type'))
  if (action === 'spam' || action === 'ignored') data.invalid('ignored')
  const sent = data.amount('sent_quantity')
  const received = data.amount('received_quantity')
  const fee = data.amount('fee_amount')
  const txId = data.get('transaction_id')
  const txHash = data.get('transaction_hash')
  const sentAddress = data.get('sent_address')
  const receivedAddress = data.get('received_address')
  if (!sent && !received && !fee) data.invalid('missing-amount')
  // A filtered history can have one recorded leg. Check each supplied pair
  // independently and never infer a counter-asset or a fee from the type.
  const row: TrackerRow = {
    ...location,
    origin: 'cointracker',
    action,
    sent,
    received,
    fee,
    sentToken: data.currency('sent_currency', sent),
    receivedToken: data.currency('received_currency', received),
    feeToken: data.currency('fee_currency', fee),
    tx: txHash || txId,
    txId,
    txHash,
    sentWallet: data.get('sent_wallet'),
    receivedWallet: data.get('received_wallet'),
  }
  if (sentAddress) row.sentAddressRef = reference(sentAddress)
  if (receivedAddress) row.receivedAddressRef = reference(receivedAddress)
  // An invalid amount or symbol can normalize to an empty string. A wallet
  // selection must still know when a side without an owner contained data.
  if (data.issue) {
    const discarded = (key: string, value: string) => !value && !!data.get(key)
    if (
      (!row.sentWallet &&
        (discarded('sent_quantity', sent) ||
          discarded('sent_currency', row.sentToken) ||
          discarded('fee_amount', fee) ||
          discarded('fee_currency', row.feeToken))) ||
      (!row.receivedWallet &&
        (discarded('received_quantity', received) || discarded('received_currency', row.receivedToken)))
    )
      row.invalidUnassignedField = true
  }
  return row
}

function readRow(layout: Layout, record: RecordLine, fileId: string, reference: Reference) {
  const data = new Fields(layout, record)
  const { line } = record
  const tao = layout.origin === 'taostats'
  const timestamp = data.get('timestamp')
  const date = data.get('date')
  const primary = tao && timestamp ? 'timestamp' : 'date'
  const parsed = parseTime(data.get(primary), !tao)
  if (!parsed) data.invalid('invalid-date', primary)
  if (timestamp && date) {
    const secondary = primary === 'timestamp' ? 'date' : 'timestamp'
    const check = parseTime(data.get(secondary), !tao)
    if (!check) data.invalid('invalid-date', secondary)
    else if (parsed && parsed.time.slice(0, 10) !== check.time.slice(0, 10))
      data.invalid('date-conflict', secondary)
  }
  const location: Location = {
    id: fileId + ':' + line,
    fileId,
    line,
    time: parsed?.time ?? '',
    precision: parsed?.precision ?? 'day',
    action: '',
    excluded: false,
  }
  const row = tao ? readTao(data, location, reference) : readHistory(data, location, reference)
  row.excluded = !!data.issue
  if (data.issue === 'row-width') row.misaligned = true
  return { row, issue: data.issue, column: data.column }
}

export function parseInputs(inputs: Input[]): { sources: Source[]; rows: Row[]; findings: Finding[] } {
  const sources: Source[] = []
  const rows: Row[] = []
  const findings: Finding[] = []
  const references = { taostats: ordinalMap(), cointracker: ordinalMap() }
  if (!inputs.length) throw new Error('Select at least one Taostats tax report.')
  for (const [index, input] of inputs.entries()) {
    const file = index + 1
    const records = readCsv(input.text, file)
    const header = records.next()
    if (header.done)
      throw fileError(file, 1, 'The CSV is empty. Select a report with a header and records.')
    const layout = readHeaders(header.value, file)
    const id = 'f' + file
    const before = rows.length
    for (const record of records) {
      if (rows.length >= maxRows)
        throw new Error('More than 150,000 CSV records. Select a smaller date range.')
      const { row, issue, column } = readRow(layout, record, id, references[layout.origin])
      rows.push(row)
      if (issue) {
        const [title, detail] = reasons[issue]
        findings.push({
          id: 'P' + (findings.length + 1),
          code: issue,
          severity: issue === 'ignored' ? 'info' : 'review',
          title,
          detail: detail + ' This row is excluded from totals and matching.',
          next:
            issue === 'ignored'
              ? 'Confirm the ignored status in the source report.'
              : column
                ? `Check column ${column} on the referenced line in the original download.`
                : 'Check the referenced line in the original download and export again if necessary.',
          refs: [row.id],
        })
      }
    }
    const count = rows.length - before
    if (!count)
      throw fileError(
        file,
        header.value.line,
        'This CSV has a header but no records. Check the export date range.',
      )
    sources.push({ id, name: input.name, origin: layout.origin, sha256: input.sha256 ?? '', count })
  }
  return { sources, rows, findings }
}
