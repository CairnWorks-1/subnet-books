/** Every quantity or price is a decimal string. Blank means unavailable, never zero. */
export type Origin = 'taostats' | 'cointracker'
export interface Source {
  id: string
  name: string
  origin: Origin
  sha256: string
  count: number
}
export interface Input {
  name: string
  text: string
  sha256?: string
}
export interface Location {
  id: string
  fileId: string
  line: number // physical line where the CSV record started, counting the header
  time: string // UTC ISO, blank for invalid time
  precision: 'day' | 'minute' | 'second' | 'ms'
  action: string
  excluded: boolean // invalid rows and suspected overlaps stay visible but out of auto-matching
  misaligned?: true // row width differs from its header, so wallet columns cannot be trusted
}
export interface TaoRow extends Location {
  origin: 'taostats'
  wallet: string
  token: string
  network: string
  block: string
  extrinsic: string
  otherToken: string
  additionalRef?: number
  debit: string
  credit: string
  income: string
  incomeUsd: string
  priceUsd: string
  priceTao: string
  balance: string
  staked: string
}
export interface TrackerRow extends Location {
  origin: 'cointracker'
  sent: string
  sentToken: string
  received: string
  receivedToken: string
  fee: string
  feeToken: string
  tx: string
  txId?: string
  txHash?: string
  sentAddressRef?: number
  receivedAddressRef?: number
  invalidUnassignedField?: true // an unlabeled amount or currency failed validation and became blank
  sentWallet: string
  receivedWallet: string
}
export type Row = TaoRow | TrackerRow
export type Severity = 'check' | 'review' | 'info'
export interface Finding {
  id: string
  code: string
  severity: Severity
  title: string
  detail: string
  next: string
  refs: string[] // always row IDs, never array offsets
}
export interface Tie {
  type: 'swap' | 'sent' | 'received' | 'fee' | 'income'
  a: string // Taostats row id
  b: string // other Taostats row for swaps, CoinTracker row otherwise
}
export interface Total {
  wallet: string
  network: string
  token: string
  rows: number
  debits: string
  credits: string
  income: string
  incomeUsd: string
  fees: string
  burns: string
  unpriced: number
}
export interface WalletScope {
  version: 1
  label: string
  coldkey: string
  network: string
  /** Original record count = selected + outside + unassigned. Partial rows are selected. */
  sources: Array<{
    fileId: string
    selected: number
    outside: number
    unassigned: number
    partial: number
  }>
}
export interface Report {
  /** True only when the reviewer explicitly opted into ALPHAn → SNn. */
  mapNumberedAlpha?: boolean
  scope?: WalletScope
  sources: Source[]
  rows: Row[]
  findings: Finding[]
  ties: Tie[]
  totals: Total[]
}
export type Decision = 'open' | 'explained' | 'follow-up'
export type Decisions = Record<string, { status: Decision; note: string }>
export interface ExportOptions {
  redacted: boolean
  decisions: Decisions
  sample: boolean
}
