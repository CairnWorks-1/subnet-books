import {
  add,
  compactToken,
  hasMovement,
  positive,
  priceMissing,
  quantity,
  registration,
} from './amounts'
import type { Finding, Report, Row, TaoRow, Tie, Total, TrackerRow } from './model'
import { blockKey, compareBatch, normalizedFields } from './overlap'
import { excludeUnassigned, limitDisclosure, selectWallet } from './scope'

export interface MatchOptions {
  /** User has checked that ALPHA1..ALPHAn mean SN1..SNn in this particular export. */
  mapNumberedAlpha?: boolean
  /** Exact CoinTracker label the reviewer assigned to the single Taostats coldkey and network. */
  trackerWallet?: string
}
type Parsed = Pick<Report, 'sources' | 'rows' | 'findings'>
type Flag = (
  severity: Finding['severity'],
  code: string,
  title: string,
  detail: string,
  next: string,
  refs: string[],
) => void
const key = (...pieces: string[]) => JSON.stringify(pieces)
const compareKey = (r: TaoRow) => key(r.wallet, r.network)
const collator = new Intl.Collator('en', { numeric: true })
const chronological = (x: Row, y: Row) => x.time.localeCompare(y.time) || collator.compare(x.id, y.id)
function compatibleTimes(left: Row, right: Row) {
  const precision = { day: 10, minute: 16, second: 19, ms: 23 }
  const length = Math.min(precision[left.precision], precision[right.precision])
  return left.time.slice(0, length) === right.time.slice(0, length)
}
const scopeNote =
  'Check the selected wallet, UTC date range and any filters in both downloads before changing anything.'

function push<K, V>(index: Map<K, V[]>, k: K, v: V) {
  const group = index.get(k)
  if (group) group.push(v)
  else index.set(k, [v])
}

/** Group only identical normalized data, never just matching timestamps or transaction IDs. */
function reserveOverlaps(rows: Row[], flag: Flag) {
  const index = new Map<string, Row[]>()
  for (const row of rows) {
    if (row.excluded) continue
    push(index, normalizedFields(row), row)
  }
  for (const group of index.values()) {
    if (group.length < 2) continue
    for (let j = 1; j < group.length; j++) group[j].excluded = true
    flag(
      'review',
      'duplicate',
      'Repeated export row',
      'The same normalized fields occur ' +
        group.length +
        ' times. Only the first copy contributes to totals and candidate links.',
      'Check for overlapping downloads or legitimate identical transactions. Keep the originals and check any fields outside the supported columns.',
      group.map((r) => r.id),
    )
  }
}

/** Compare exports before reserving duplicates, so each file's batch is intact.
 * A changed quantity or missing Additional data must still land in the same group.
 * Distinct recipients are checked within the batch, before any rows are excluded. */
function checkRevisions(rows: Row[], flag: Flag) {
  const overlaps = new Map<string, TaoRow[]>()
  for (const r of rows) {
    if (r.excluded || r.origin !== 'taostats' || r.action === 'balance') continue
    if (r.action === 'income') {
      push(overlaps, key(r.wallet, r.network, r.token, r.action, r.time.slice(0, 10)), r)
    } else if (r.block && r.extrinsic) {
      const identity = key(
        r.wallet,
        r.network,
        r.token,
        r.action,
        blockKey(r.block),
        r.extrinsic,
        positive(r.credit) ? 'credit' : 'debit',
      )
      push(overlaps, identity, r)
    }
  }
  for (const batch of overlaps.values()) {
    if (batch.length < 2) continue
    const daily = batch[0].action === 'income'
    if (!daily && batch.every((row) => row.fileId === batch[0].fileId)) continue
    const { uncertain, disputed } = compareBatch(batch)
    for (const { rows, missing } of uncertain) {
      for (const row of missing) row.excluded = true
      flag(
        'review',
        'overlap-uncertain',
        'Possible overlap in Taostats exports',
        'These rows share an amount and extrinsic. Rows missing Additional data may repeat another entry and are excluded from totals and links.',
        'Compare the referenced lines in the complete export. Check whether they identify separate payments.',
        rows.map((r) => r.id),
      )
    }
    if (!disputed.length) continue
    for (const item of disputed) item.excluded = true
    flag(
      'check',
      'overlap-conflict',
      'Overlapping records disagree',
      'The daily income records or movements for one extrinsic disagree. The disputed rows are excluded from totals and links.',
      'Check the source references and remove the overlapping date range or select the intended version of the report.',
      disputed.map((r) => r.id),
    )
  }
}

function pairSwaps(rows: TaoRow[], ties: Tie[], flag: Flag) {
  const groups = new Map<string, TaoRow[]>()
  for (const r of rows) {
    if (r.action !== 'token_swap') continue
    if (
      !r.extrinsic ||
      !r.block ||
      !r.wallet ||
      !r.network ||
      !r.otherToken ||
      r.token === r.otherToken
    ) {
      flag(
        'review',
        'swap-key',
        'Swap reference incomplete',
        'A swap needs a wallet, network, block, extrinsic ID and reciprocal token labels. The amount stays in the source totals.',
        'Check the underlying reports for both assets. A shared timestamp is insufficient.',
        [r.id],
      )
      continue
    }
    const pair = [r.token, r.otherToken].sort()
    push(groups, key(r.network, r.wallet, blockKey(r.block), r.extrinsic, ...pair), r)
  }
  for (const rows of groups.values()) {
    const [a, b] = rows
    const outgoing = (r: TaoRow) => positive(r.debit) && !positive(r.credit)
    const incoming = (r: TaoRow) => positive(r.credit) && !positive(r.debit)
    if (
      rows.length === 2 &&
      compatibleTimes(a, b) &&
      a.token === b.otherToken &&
      a.otherToken === b.token &&
      ((outgoing(a) && incoming(b)) || (outgoing(b) && incoming(a)))
    ) {
      ties.push({ type: 'swap', a: outgoing(a) ? a.id : b.id, b: outgoing(a) ? b.id : a.id })
    } else if (rows.length === 1) {
      const asset = compactToken(a.otherToken)
      flag(
        'check',
        'swap-leg',
        'Other side of swap not found',
        'Only the ' +
          compactToken(a.token) +
          ' side appears for this block and extrinsic. The corresponding ' +
          asset +
          ' entry is missing from these files.',
        'Add the ' + asset + ' report for the same wallet and UTC range, then run the check again.',
        [a.id],
      )
    } else {
      flag(
        'review',
        'swap-ambiguous',
        'Swap rows need a manual check',
        'The same swap reference has several candidates, mismatched times or incompatible directions. No pair was selected.',
        'Check the reciprocal token names and each amount at this extrinsic.',
        rows.map((r) => r.id),
      )
    }
  }
}

function summarize(rows: TaoRow[], flag: Flag): Total[] {
  const totals = new Map<string, Total>()
  for (const r of rows) {
    const k = key(r.wallet, r.network, r.token)
    const t = totals.get(k) ?? {
      wallet: r.wallet,
      network: r.network,
      token: r.token,
      rows: 0,
      debits: '0',
      credits: '0',
      income: '0',
      incomeUsd: '',
      fees: '0',
      burns: '0',
      unpriced: 0,
    }
    t.rows++
    t.debits = add(t.debits, r.debit)
    t.credits = add(t.credits, r.credit)
    t.income = add(t.income, r.income)
    t.incomeUsd = add(t.incomeUsd, r.incomeUsd)
    if (r.action === 'fee') t.fees = add(t.fees, r.debit)
    if (registration(r.action)) t.burns = add(t.burns, r.debit)
    if (priceMissing(r)) {
      t.unpriced++
      if (r.action === 'income') {
        flag(
          'review',
          'income-value',
          'Daily income has no USD amount',
          'This daily income entry has units but no source USD amount. Its units are included. No dollar value was inferred.',
          'Check the daily USD field on the original report. The dollar subtotal can be incomplete.',
          [r.id],
        )
      } else {
        flag(
          'review',
          'price',
          'Source price unavailable',
          'The source lists a movement without a positive USD unit price. Its original units are included in totals.',
          'Check the USD price at this event in the source. No current market price was substituted.',
          [r.id],
        )
      }
    }
    if (registration(r.action) && !positive(r.debit)) {
      flag(
        'check',
        'burn-amount',
        'Registration cost has no debit',
        'The source describes a registration but gives no positive debit for that row.',
        'Check the original registration record separately from its network fee.',
        [r.id],
      )
    }
    if (r.action === 'fee' && !positive(r.debit)) {
      flag(
        'review',
        'fee-amount',
        'Fee has no debit',
        'The fee row has no positive outgoing amount.',
        'Check this fee in the original report.',
        [r.id],
      )
    }
    totals.set(k, t)
  }
  return [...totals.values()].sort(
    (a, b) =>
      a.wallet.localeCompare(b.wallet) ||
      a.network.localeCompare(b.network) ||
      (a.token === 'TAO'
        ? -1
        : b.token === 'TAO'
          ? 1
          : a.token.localeCompare(b.token, 'en', { numeric: true })),
  )
}

type Direction = 'sent' | 'received' | 'fee'
// CoinTracker distinguishes reward receipts from stakes and standalone fees
// from sends. A normal transfer or trade can still carry its own fee.
const receiptTypes = new Set([
  'receive',
  'received',
  'reward',
  'staking_reward',
  'mining_reward',
  'collect_rewards',
  'staking',
  'mining',
  'income',
  'other_income',
  'gambling_income',
  'deposit',
  'airdrop',
  'payment',
  'interest',
  'royalty',
  'rebate',
  'margin_rebate',
  'margin_gain',
  'fork',
  'hard_fork',
])
interface Leg {
  row: Row
  side: Direction
  symbol: string
  units: string
}
interface MatchGroup {
  tao: Leg[]
  tracker: Leg[]
}

const isTrade = (r: Row) => r.origin === 'cointracker' && /^(trade|swap|token_swap)$/.test(r.action)
const extrinsicKey = (r: TaoRow) => key(blockKey(r.block), r.extrinsic)
const numberedAlpha = /^ALPHA([1-9]\d{0,5})$/
const historySymbol = (symbol: string, options: MatchOptions) =>
  options.mapNumberedAlpha ? symbol.replace(numberedAlpha, 'SN$1') : symbol

function returnsSentAsset(row: Row, options: MatchOptions) {
  return (
    row.origin === 'cointracker' &&
    (row.action === 'transfer' || (!!row.sentWallet && row.sentWallet === row.receivedWallet)) &&
    historySymbol(row.sentToken, options) === historySymbol(row.receivedToken, options) &&
    positive(row.sent) &&
    positive(row.received)
  )
}

// A Bittensor transaction hash is 32 bytes. Preserve other identifiers verbatim.
function comparableHash(hash: string) {
  const hex = /^(?:0x)?([0-9a-f]{64})$/i.exec(hash)
  return hex ? hex[1].toLowerCase() : hash
}

function changedHistoryField(entries: TrackerRow[], side: 'sent' | 'received', options: MatchOptions) {
  const first = entries[0]
  if (entries.some((row) => row[side] !== first[side])) return `the ${side} quantity`
  const token = `${side}Token` as const
  const symbol = historySymbol(first[token], options)
  if (entries.some((row) => historySymbol(row[token], options) !== symbol)) return `the ${side} asset`
  // Every compatible timestamp must contain the most precise one.
  const precise =
    entries.find((row) => row.precision === 'ms') ??
    entries.find((row) => row.precision === 'second') ??
    entries.find((row) => row.precision === 'minute') ??
    first
  if (entries.some((row) => !compatibleTimes(precise, row))) return 'the UTC time'
  const hashes = new Set<string>()
  for (const row of entries) if (row.txHash) hashes.add(comparableHash(row.txHash))
  return hashes.size > 1 ? 'the transaction hash' : ''
}

function revisedHistoryFields(tracker: TrackerRow[], flag: Flag, options: MatchOptions) {
  const held = { sent: new Set<string>(), received: new Set<string>() }
  if (tracker.every((row) => row.fileId === tracker[0].fileId)) return held
  // A hash can identify an entire batch. The CoinTracker ID identifies an entry within it.
  const byId = new Map<string, TrackerRow[]>()
  for (const row of tracker) if (row.txId) push(byId, row.txId, row)
  for (const versions of byId.values()) {
    if (versions.every((row) => row.fileId === versions[0].fileId)) continue
    for (const side of ['sent', 'received'] as const) {
      const entries = versions.filter((row) => positive(row[side]))
      if (entries.every((row) => row.fileId === entries[0].fileId)) continue
      const changed = changedHistoryField(entries, side, options)
      if (!changed) continue
      for (const row of entries) held[side].add(row.id)
      flag(
        'review',
        'ambiguous',
        'CoinTracker exports disagree',
        `These exports use the same CoinTracker transaction ID and disagree on ${changed}. The ${side} field on each referenced line needs review.`,
        'Compare the original CoinTracker lines and confirm which version describes the transaction.',
        entries.map((row) => row.id),
      )
    }
  }
  return held
}

/**
 * A transaction history may contain only the outgoing or incoming side of a trade.
 * If the source is also missing the same side, put both lines in one finding.
 * Otherwise flag the history gap even if its visible amount found a candidate.
 */
function reviewTradeSides(tracker: TrackerRow[], ties: Tie[], findings: Finding[], flag: Flag) {
  const byHistory = new Map<string, string>()
  for (const tie of ties)
    if (tie.type === 'sent' || tie.type === 'received') byHistory.set(tie.b, tie.a)
  const missingSwaps = new Map<string, Finding>()
  for (const f of findings)
    if (f.code === 'swap-leg' && f.refs.length === 1) missingSwaps.set(f.refs[0], f)
  for (const row of tracker) {
    if (row.excluded || !isTrade(row) || (positive(row.sent) && positive(row.received))) continue
    const linked = byHistory.get(row.id)
    const missing = linked && missingSwaps.get(linked)
    const side = positive(row.sent) ? 'received' : positive(row.received) ? 'sent' : 'sent and received'
    if (missing) {
      missing.refs.push(row.id)
      missing.detail += ' The linked CoinTracker trade also lacks the ' + side + ' amount.'
      missing.next += ' Verify both sides in the original trade history.'
    } else {
      flag(
        'check',
        'trade-leg',
        'Incomplete CoinTracker trade',
        'This trade lacks a positive ' +
          side +
          ' quantity. A fee or a single matching amount cannot establish a complete swap.',
        'Check both sides of the trade in the original history. Confirm the wallet, assets and UTC time before changing anything.',
        linked ? [row.id, linked] : [row.id],
      )
    }
  }
}

function compareHistory(
  tao: TaoRow[],
  historyVersions: TrackerRow[],
  ties: Tie[],
  flag: Flag,
  options: MatchOptions,
) {
  const scopes = new Set(tao.map(compareKey))
  const scopeUnknown = tao.some((r) => !r.wallet || !r.network)
  if (scopes.size !== 1 || scopeUnknown) {
    flag(
      'check',
      'scope',
      'Compare one wallet at a time',
      'CoinTracker comparison is paused because the source wallet and network are missing or not unique. Taostats totals remain separate.',
      'Run one wallet and network with its corresponding filtered CoinTracker export.',
      [],
    )
    return
  }
  const tracker = historyVersions.filter((row) => !row.excluded)
  if (!tracker.length) {
    flag(
      'check',
      'empty-tracker',
      'No usable comparison rows',
      'The CoinTracker export has no eligible rows. Cross-checking has been skipped.',
      'Check the date range, ignored rows and export format.',
      [],
    )
    return
  }
  const walletLabels = new Set(
    tracker.flatMap((row) => [row.sentWallet, row.receivedWallet]).filter(Boolean),
  )
  if (walletLabels.size > 1) {
    flag(
      'check',
      'tracker-wallet',
      'CoinTracker includes several wallets',
      'Multiple wallet labels appear in the history. Candidate links are paused to avoid mixing activity across wallets.',
      'Choose a CoinTracker wallet for this review or export a single wallet. Check both sides of cross-wallet transfers separately.',
      [],
    )
    return
  }
  const buckets = new Map<string, MatchGroup>()
  const root = new Set<string>(),
    unfamiliar = new Set<string>(),
    alpha = new Set<string>()
  const coarse = new Set<string>()
  const addLeg = (row: Row, side: Direction, symbol: string, units: string) => {
    if (!positive(units)) return
    if (!row.time || row.precision === 'day') {
      coarse.add(row.id)
      return
    }
    if (row.origin === 'cointracker') {
      if (/^(ALPHA|SN)0$/.test(symbol)) {
        root.add(row.id)
        return
      }
      symbol = historySymbol(symbol, options)
      if (numberedAlpha.test(symbol)) {
        alpha.add(row.id)
        return
      }
      if (!/^(TAO|SN\d{1,6})$/.test(symbol)) {
        unfamiliar.add(row.id)
        return
      }
    }
    if (!symbol) {
      unfamiliar.add(row.id)
      return
    }
    // The bucket limits the search space. Equal clocks are then tested to the coarser precision.
    const k = key(side, symbol, quantity(units), row.time.slice(0, 16))
    let bucket = buckets.get(k)
    if (!bucket) {
      bucket = { tao: [], tracker: [] }
      buckets.set(k, bucket)
    }
    bucket[row.origin === 'taostats' ? 'tao' : 'tracker'].push({ row, side, symbol, units })
  }
  for (const r of tao) {
    if (r.action === 'balance') continue
    if (r.action === 'income') addLeg(r, 'received', r.token, r.income)
    else {
      addLeg(r, r.action === 'fee' ? 'fee' : 'sent', r.token, r.debit)
      addLeg(r, 'received', r.token, r.credit)
    }
  }
  const heldFields = revisedHistoryFields(historyVersions, flag, options)
  for (const r of tracker) {
    if (
      (receiptTypes.has(r.action) && positive(r.sent)) ||
      (/^(?:send|sent|withdraw|withdrawal)$/.test(r.action) && positive(r.received))
    ) {
      flag(
        'check',
        'tracker-direction',
        'History type and amounts disagree',
        'The indicated history type conflicts with the direction of its amounts. Candidate links are withheld for this row.',
        'Check the source columns and whether the downloaded transaction is complete.',
        [r.id],
      )
      continue
    }
    const feeType = /(?:^|_)fee$/.test(r.action)
    if (feeType && (positive(r.sent) || positive(r.received))) {
      flag(
        'review',
        'fee-field',
        'Fee recorded outside fee columns',
        'A CoinTracker fee entry uses a sent or received field. It cannot establish a registration debit.',
        'Check which amount represents the network fee and whether a registration cost appears separately.',
        [r.id],
      )
      continue
    }
    if (!heldFields.sent.has(r.id)) addLeg(r, 'sent', r.sentToken, r.sent)
    if (!heldFields.received.has(r.id)) addLeg(r, 'received', r.receivedToken, r.received)
    addLeg(r, 'fee', r.feeToken, r.fee)
  }
  if (root.size)
    flag(
      'review',
      'root',
      'Root token needs confirmation',
      'CoinTracker lists ALPHA0 or SN0. Neither symbol has been treated as interchangeable with TAO.',
      'Check root staking separately before interpreting an apparent difference. The original labels are preserved.',
      [...root],
    )
  if (alpha.size)
    flag(
      'review',
      'alpha',
      'Subnet symbols differ',
      'CoinTracker uses numbered ALPHA labels. These have not been assumed to represent the matching SN numbers.',
      'Check the token identities. You can enable numbered ALPHA matching after confirming the mapping. ALPHA0 always stays separate.',
      [...alpha],
    )
  if (unfamiliar.size)
    flag(
      'info',
      'other-symbol',
      'Other asset labels left separate',
      'Some comparison amounts are outside the supported TAO and numbered subnet labels.',
      'Check the original labels and restrict the export to the relevant Bittensor wallet.',
      [...unfamiliar],
    )
  if (coarse.size)
    flag(
      'review',
      'date-only',
      'No time of day to compare',
      'A date alone was supplied for these amounts. They have not been paired by date alone.',
      'Check the exact UTC time before comparing these rows to possible counterparts.',
      [...coarse],
    )

  const unmatched: Leg[] = []
  for (const bucket of buckets.values()) {
    const { tao: left, tracker: right } = bucket
    if (!left.length || !right.length) {
      for (const item of left) unmatched.push(item)
      for (const item of right) unmatched.push(item)
      continue
    }
    // A minute-only record can conflict with everything in its minute.
    // A second-only record can only affect its own second. Preserve the
    // milliseconds of candidates belonging to unrelated seconds.
    let minuteOnly = false
    const coarseSeconds = new Set<string>()
    for (const group of [left, right])
      for (const item of group) {
        if (item.row.precision === 'minute') minuteOnly = true
        if (item.row.precision === 'second') coarseSeconds.add(item.row.time.slice(0, 19))
      }
    const subgroups = new Map<string, MatchGroup>()
    for (const group of [left, right])
      for (const item of group) {
        const second = item.row.time.slice(0, 19)
        const stamp = minuteOnly
          ? second.slice(0, 16)
          : coarseSeconds.has(second)
            ? second
            : item.row.time
        const part = subgroups.get(stamp) ?? { tao: [], tracker: [] }
        part[item.row.origin === 'taostats' ? 'tao' : 'tracker'].push(item)
        subgroups.set(stamp, part)
      }
    for (const { tao: l, tracker: r } of subgroups.values()) {
      if (l.length === 1 && r.length === 1 && compatibleTimes(l[0].row, r[0].row)) {
        const history = r[0].row
        const trade = isTrade(history)
        if (registration(l[0].row.action) && (trade || returnsSentAsset(history, options))) {
          unmatched.push(l[0])
          flag(
            'review',
            'tracker-direction',
            trade ? 'Trade cannot verify a registration' : 'Transfer cannot verify a registration',
            trade
              ? 'The outgoing trade quantity coincides with a registration amount. These records have different purposes and were not paired.'
              : 'CoinTracker shows both a send and a receipt of the same asset. The sent quantity alone cannot establish the registration debit.',
            'Check the registration debit against the original transaction and verify any fee separately.',
            [l[0].row.id, history.id],
          )
          continue
        }
        ties.push({
          type: l[0].row.action === 'income' ? 'income' : l[0].side,
          a: l[0].row.id,
          b: r[0].row.id,
        })
      } else if (!l.length || !r.length || (l.length === 1 && r.length === 1)) {
        for (const item of l) unmatched.push(item)
        for (const item of r) unmatched.push(item)
      } else {
        flag(
          'review',
          'ambiguous',
          'More than one possible counterpart',
          'Several rows share the same UTC time, token, direction and amount. No link was selected.',
          'Compare the original transaction references. Matching amounts alone cannot identify one row.',
          [...l, ...r].map((x) => x.row.id),
        )
      }
    }
  }
  const index = new Map(tao.map((r) => [r.id, r]))
  // Multiple amounts in one history row must not be explained by unrelated source events.
  const perTransaction = new Map<string, Tie[]>()
  for (const tie of ties) if (tie.type !== 'swap') push(perTransaction, tie.b, tie)
  const pairedSwap = new Map(ties.filter((t) => t.type === 'swap').map((t) => [t.a, t.b]))
  const conflicts = new Set<string>()
  for (const [historyId, legs] of perTransaction) {
    if (legs.length < 2) continue
    const events = legs.map((e) => index.get(e.a)!)
    const first = events[0]
    const out = legs.find((link) => link.type === 'sent')
    const incoming = legs.find((link) => link.type === 'received' || link.type === 'income')
    const crossesSwaps =
      out &&
      incoming &&
      events.some((row) => row.action === 'token_swap') &&
      pairedSwap.get(out.a) !== incoming.a
    if (
      crossesSwaps ||
      events.some(
        (event) =>
          !first.extrinsic ||
          !first.block ||
          event.extrinsic !== first.extrinsic ||
          blockKey(event.block) !== blockKey(first.block) ||
          !events.every((other) => compatibleTimes(event, other)),
      )
    ) {
      conflicts.add(historyId)
      flag(
        'review',
        'split-transaction',
        'Inconsistent transaction references',
        'One history row points to multiple source amounts with inconsistent or missing blocks, extrinsic IDs, times or swap pairs. Its candidate links were withheld.',
        'Check all the original references together before counting these amounts as counterparts.',
        [historyId, ...events.map((event) => event.id)],
      )
    }
  }
  // One source extrinsic on this network must have one chain hash across all its history rows.
  const hashes = new Map<string, string>()
  for (const r of tracker) if (r.txHash) hashes.set(r.id, comparableHash(r.txHash))
  if (hashes.size) {
    const perExtrinsic = new Map<string, Tie[]>()
    for (const tie of ties) {
      if (tie.type === 'swap' || conflicts.has(tie.b)) continue
      const event = index.get(tie.a)!
      if (!event.block || !event.extrinsic) continue
      push(perExtrinsic, extrinsicKey(event), tie)
    }
    for (const group of perExtrinsic.values()) {
      if (group.length < 2) continue
      const explicit = new Set(group.map((tie) => hashes.get(tie.b)).filter(Boolean))
      if (explicit.size < 2) continue
      const refs = new Set<string>()
      for (const tie of group) {
        conflicts.add(tie.b)
        refs.add(tie.a)
        refs.add(tie.b)
      }
      flag(
        'review',
        'split-transaction',
        'History hashes disagree for one extrinsic',
        'CoinTracker lists different transaction hashes for amounts proposed for the same Taostats block and extrinsic. These amounts need manual allocation.',
        'Check the transaction hash for this extrinsic against each referenced CoinTracker line.',
        [...refs],
      )
    }
  }
  if (conflicts.size) {
    let write = 0
    for (const t of ties) if (t.type === 'swap' || !conflicts.has(t.b)) ties[write++] = t
    ties.length = write
  }
  const fees = new Map<string, Tie[]>()
  for (const tie of ties) {
    if (tie.type !== 'fee') continue
    const f = index.get(tie.a)
    if (f?.block && f.extrinsic) push(fees, extrinsicKey(f), tie)
  }
  for (const leg of unmatched) {
    const { row: r, side } = leg
    if (r.origin === 'taostats' && registration(r.action) && side === 'sent') {
      const matches = fees.get(extrinsicKey(r)) || []
      const seenFee = matches.length === 1 && compatibleTimes(r, index.get(matches[0].a)!)
      const description = seenFee
        ? 'A network fee for this extrinsic has a candidate. This registration debit remains unmatched.'
        : 'The registration debit could not be paired with a CoinTracker entry.'
      flag(
        'check',
        'registration',
        'Registration debit unmatched',
        'Taostats records ' + quantity(leg.units) + ' ' + compactToken(leg.symbol) + '. ' + description,
        'Check export filters and UTC time precision. Verify the registration debit and network fee separately in both reports.',
        seenFee ? [r.id, matches[0].a, matches[0].b] : [r.id],
      )
    } else if (r.origin === 'taostats') {
      const what =
        side === 'fee'
          ? 'fee'
          : side === 'sent'
            ? 'debit'
            : r.action === 'income'
              ? 'income entry'
              : 'credit'
      flag(
        'review',
        'tao-only',
        'No CoinTracker candidate',
        'This ' + what + ' in Taostats has no eligible counterpart in the comparison export.',
        scopeNote,
        [r.id],
      )
    } else {
      flag(
        'review',
        'tracker-only',
        'No Taostats candidate',
        'This CoinTracker ' +
          (side === 'fee' ? 'fee' : side === 'sent' ? 'debit' : 'credit') +
          ' has no eligible counterpart in the source reports.',
        scopeNote,
        [r.id],
      )
    }
  }
}

export function reconcile(input: Parsed, options: MatchOptions = {}): Report {
  const selection =
    options.trackerWallet === undefined ? undefined : selectWallet(input, options.trackerWallet)
  const rows = selection?.rows ?? input.rows.map((r) => ({ ...r }))
  const findings: Finding[] = []
  const ties: Tie[] = []
  // Bound repeated notices without discarding evidence. The first examples stay individual.
  const byCode = new Map<string, { count: number; group?: Finding }>()
  const flag: Flag = (severity, code, title, detail, next, refs) => {
    const data = byCode.get(code) ?? { count: 0 }
    byCode.set(code, data)
    data.count++
    if (data.count <= 24) {
      findings.push({ id: '', severity, code, title, detail, next, refs })
      return
    }
    if (!data.group) {
      data.group = {
        id: '',
        severity,
        code,
        title: 'Additional rows for this check',
        detail: '',
        next: 'Review each referenced row in the evidence workbook.',
        refs: [],
      }
      findings.push(data.group)
    }
    data.group.detail = String(data.count - 24) + ' additional occurrences of “' + title + '”.'
    for (const ref of refs) data.group.refs.push(ref)
  }
  for (const f of selection?.findings ?? input.findings)
    flag(f.severity, f.code, f.title, f.detail, f.next, [...f.refs])
  if (selection) {
    for (const id of selection.partial)
      flag(
        'review',
        'tracker-partial',
        'Review a partial wallet record',
        'Another wallet, an unlabeled amount or an uncertain fee payer prevents automatic matching. Only the selected wallet’s side is shown.',
        'Check both sides of the original transaction and confirm who paid the fee.',
        [id],
      )
    const unassigned = selection.scope.sources.reduce((sum, file) => sum + file.unassigned, 0)
    if (unassigned)
      flag(
        'review',
        'tracker-unassigned',
        'CoinTracker rows could not be assigned',
        `${unassigned} CoinTracker ${unassigned === 1 ? 'row was' : 'rows were'} left out because wallet labels were missing or columns were misaligned.`,
        'Check the original history for missing wallet labels or shifted columns.',
        [],
      )
  } else {
    const unassigned = excludeUnassigned(rows)
    if (unassigned.length)
      flag(
        'review',
        'tracker-unassigned',
        'Missing wallet labels on some amounts',
        'This history includes wallet labels, but some amounts lack a sender, recipient or fee payer. The affected rows are excluded from matching.',
        'Check Sent Wallet and Received Wallet in the original history. Verify who paid each fee.',
        unassigned,
      )
  }
  checkRevisions(rows, flag)
  // Retain file membership before identical copies are reserved for matching.
  const historyVersions = rows.filter((r): r is TrackerRow => r.origin === 'cointracker' && !r.excluded)
  reserveOverlaps(rows, flag)
  if (selection) limitDisclosure(selection)
  const tao = rows.filter((r): r is TaoRow => r.origin === 'taostats' && !r.excluded)
  if (!rows.some((r) => r.origin === 'taostats'))
    throw new Error(
      'No usable Taostats rows. Include at least one Taostats tax report with a valid date, token and amount or balance.',
    )
  if (!tao.length)
    flag(
      'check',
      'empty-source',
      'No usable Taostats rows',
      'Every source row was excluded. No totals could be established.',
      'Review the excluded lines and select corrected reports before comparing.',
      [],
    )
  pairSwaps(tao, ties, flag)
  const totals = summarize(tao, flag)
  if (tao.length && input.sources.some((s) => s.origin === 'cointracker'))
    compareHistory(tao, historyVersions, ties, flag, options)
  reviewTradeSides(historyVersions, ties, findings, flag)
  rows.sort(chronological)
  const order = { check: 0, review: 1, info: 2 }
  const importance = (f: Finding) => (f.code === 'registration' ? -1 : order[f.severity])
  findings.sort((a, b) => importance(a) - importance(b))
  findings.forEach((f, i) => {
    f.id = 'R' + String(i + 1).padStart(3, '0')
  })
  return {
    ...(selection ? { scope: selection.scope } : {}),
    sources: selection?.sources ?? input.sources,
    rows,
    findings,
    ties,
    totals,
    mapNumberedAlpha: !!options.mapNumberedAlpha,
  }
}
