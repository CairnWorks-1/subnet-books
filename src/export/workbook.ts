import type { Decision, ExportOptions, Finding, Report, Row, Severity, Tie } from '../engine/model'
import { disclosure } from './wb/redaction'
import { xlsx, type Cell, type Column, type Sheet } from './wb/xlsx'

function* table<T>(items: Iterable<T>, fields: (item: T) => Cell[]) {
  for (const item of items) yield fields(item)
}

const status = (value: Decision): Cell => ({
  value,
  style: value === 'explained' ? 'good' : value === 'follow-up' ? 'review' : 'label',
})
const level = (value: Severity): Cell => ({
  value,
  style: value === 'check' ? 'alert' : value === 'review' ? 'review' : 'label',
})
const exclusion = (row: Row): Cell => (row.excluded ? { value: 'Yes', style: 'alert' } : 'No')
const amount = (name: string): Column => [name, 25, 'amount']
const rowId: Column = ['Row ID', 17, 'ref']
const fileId: Column = ['File ID', 13, 'ref']
const csvLine: Column = ['CSV line', 13, 'count']
const utc: Column = ['Time (UTC)', 30, 'ref']
const findingId: Column = ['Finding ID', 16, 'ref']
const code: Column = ['Code', 26, 'label']
const decision: Column = ['Decision', 17]
const asset: Column = ['Asset', 15, 'label']
const action: Column = ['Action', 27]
const wallet: Column = ['Wallet', 33]
const network: Column = ['Network', 19]
const excluded: Column = ['Excluded', 15]
const precision: Column = ['Precision', 15]

// Show the original unit on each side, including any ALPHA and SN labels
// explicitly paired by the reviewer. A swap runs from the debit to the credit.
function linkedAmount(row: Row | undefined, type: Tie['type'], second: boolean) {
  if (!row) return ['', '']
  if (row.origin === 'taostats') {
    if (type === 'income') return [row.token, row.income]
    return [row.token, second || type === 'received' ? row.credit : row.debit]
  }
  if (type === 'fee') return [row.feeToken, row.fee]
  return type === 'sent' ? [row.sentToken, row.sent] : [row.receivedToken, row.received]
}

/** A static snapshot of the supplied report. No formulas, price lookups or remote links. */
export function workbook(report: Report, options: ExportOptions): Uint8Array {
  const { sources, rows, findings, ties, totals, scope } = report
  const { sample, redacted, decisions } = options
  const show = disclosure(redacted)
  // Even a full wallet review must not expose another account's name via the filename.
  const showFilename = scope ? disclosure(true).filename : show.filename
  const choice = (f: Finding) => decisions[f.id]?.status ?? 'open'

  const byId = new Map<string, Row>()
  const byFile = new Map<string, { first: string; last: string; excluded: number }>()
  const scopeByFile = new Map(scope?.sources.map((s) => [s.fileId, s]))
  let tao = 0
  let tracker = 0
  let skipped = 0
  for (const row of rows) {
    byId.set(row.id, row)
    const file = byFile.get(row.fileId) ?? { first: '', last: '', excluded: 0 }
    if (row.time && (!file.first || row.time < file.first)) file.first = row.time
    if (row.time && (!file.last || row.time > file.last)) file.last = row.time
    if (row.excluded) {
      file.excluded++
      skipped++
    } else if (row.origin === 'taostats') tao++
    else tracker++
    byFile.set(row.fileId, file)
  }

  const paused = findings.find((f) => ['scope', 'tracker-wallet', 'empty-source'].includes(f.code))
  const gaps = [
    'empty-tracker',
    'date-only',
    'root',
    'alpha',
    'other-symbol',
    'ambiguous',
    'fee-field',
    'tracker-direction',
    'tracker-unassigned',
    'split-transaction',
    'trade-leg',
  ]
  const incomplete =
    !tao || !tracker || skipped > 0 || paused || findings.some((f) => gaps.includes(f.code))
  const banner = [
    sample ? 'Synthetic sample' : 'Imported records',
    redacted ? 'Redacted' : 'Full details',
    ...(scope ? ['One wallet'] : []),
    incomplete ? 'Incomplete comparison' : 'Limited to supplied files',
  ].join(scope ? '   /   ' : '     /     ')

  const severityCounts: Record<Severity, number> = { check: 0, review: 0, info: 0 }
  const decisionsCount: Record<Decision, number> = { open: 0, 'follow-up': 0, explained: 0 }
  for (const finding of findings) {
    severityCounts[finding.severity]++
    decisionsCount[choice(finding)]++
  }
  const swaps = ties.filter((t) => t.type === 'swap').length
  const unpriced = totals.reduce((sum, total) => sum + total.unpriced, 0)
  const coverage: Cell[][] = [
    [
      'Coverage',
      'Source files',
      sources.length,
      redacted || scope
        ? 'Match file IDs by import order. The CSV header counts as line 1.'
        : 'See Sources for filenames. The CSV header counts as line 1.',
    ],
  ]
  if (scope) {
    const count = (field: 'outside' | 'unassigned' | 'partial') =>
      scope.sources.reduce((sum, source) => sum + source[field], 0)
    coverage.unshift(
      [
        'Scope',
        'Wallet filter v' + scope.version,
        '',
        'The reviewer linked one CoinTracker wallet label to this Taostats coldkey and network.',
      ],
      ['Scope', 'Taostats coldkey', '', show.wallet(scope.coldkey)],
      ['Scope', 'Network', '', show.network(scope.network)],
      ['Scope', 'CoinTracker wallet', '', show.wallet(scope.label)],
    )
    coverage.push(
      [
        'Coverage',
        'Original source rows',
        sources.reduce((sum, source) => sum + source.count, 0),
        'All files before filtering. See Sources for the counts by file.',
      ],
      [
        'Coverage',
        'Outside wallet',
        count('outside'),
        'CoinTracker rows for other wallets are omitted.',
      ],
      [
        'Coverage',
        'Unassigned rows',
        count('unassigned'),
        'CoinTracker rows without a reliable wallet label are omitted.',
      ],
      [
        'Coverage',
        'Rows in scope',
        rows.length,
        'All Taostats rows and selected CoinTracker rows retain their original CSV line numbers.',
      ],
      [
        'Coverage',
        'Partial rows',
        count('partial'),
        'These selected rows are excluded from matching. Check the original lines for withheld details.',
      ],
    )
  } else {
    coverage.push([
      'Coverage',
      'Total source rows',
      rows.length,
      'Row IDs combine the file ID and original CSV line.',
    ])
  }
  const summary: Sheet = {
    name: 'Summary',
    tab: '184E50',
    onePage: true,
    note: 'This review covers only the records supplied. It cannot establish complete history, cost basis or tax treatment.',
    columns: [
      ['Area', 18, 'label'],
      ['Measure', 32, 'label'],
      ['Count', 14, 'count'],
      ['How to read the report', 80],
    ],
    rows: [
      ...coverage,
      [
        'Coverage',
        'Eligible Taostats rows',
        tao,
        tao
          ? 'See Totals for each wallet, network and asset.'
          : 'No eligible Taostats rows. Totals and comparison are unavailable.',
      ],
      [
        'Coverage',
        'Eligible CoinTracker rows',
        tracker,
        paused
          ? 'Comparison paused. ' + paused.title + '.'
          : tracker
            ? 'Different date ranges or filters can leave rows unmatched.'
            : 'No eligible CoinTracker rows. Taostats alone cannot show what CoinTracker omitted.',
      ],
      [
        'Coverage',
        scope ? 'Excluded rows in scope' : 'Excluded rows',
        skipped,
        'Source sheets retain these rows. Matching and totals omit them.',
      ],
      [
        'Review',
        'Findings',
        findings.length,
        'Filter Evidence by finding ID. Repeated checks can share a finding.',
      ],
      [
        'Review',
        level('check'),
        severityCounts.check,
        'Check these items against the original downloads first.',
      ],
      [
        'Review',
        level('review'),
        severityCounts.review,
        'These items may need more context from the original records.',
      ],
      [
        'Review',
        level('info'),
        severityCounts.info,
        'Informational findings provide context about the supplied records.',
      ],
      [
        'Decisions',
        status('open'),
        decisionsCount.open,
        'See Decisions for the review snapshot. Edits do not update counts.',
      ],
      [
        'Decisions',
        status('follow-up'),
        decisionsCount['follow-up'],
        'These items were marked for further review.',
      ],
      [
        'Decisions',
        status('explained'),
        decisionsCount.explained,
        'An explanation leaves the underlying evidence and totals unchanged.',
      ],
      ['Matching', 'Swap pairs', swaps, 'Each swap in Ties links two Taostats rows.'],
      [
        'Matching',
        'CoinTracker links',
        ties.length - swaps,
        report.mapNumberedAlpha
          ? 'Numbered ALPHA → SN mapping enabled. ALPHA0 stays separate.'
          : 'Numbered ALPHA → SN mapping off. Each link represents one amount.',
      ],
      [
        'Pricing',
        'Unpriced rows',
        unpriced,
        'Amounts and prices are exact decimal text. Blanks mean unavailable.',
      ],
      [
        'Sharing',
        redacted ? 'Redacted copy' : 'Full details',
        '',
        redacted
          ? 'Aliases apply within this file. Notes and hashes are withheld. Times, amounts, assets and line numbers can still identify activity.'
          : scope
            ? 'Keep this copy private. It may contain wallet details, transaction references, file hashes and review notes. Filenames use aliases.'
            : 'This copy may contain wallet identifiers, filenames, transaction references, file hashes and review notes.',
      ],
    ],
  }

  function* evidence() {
    for (const finding of findings) {
      for (const id of finding.refs) {
        const row = byId.get(id)
        yield [
          show.finding(finding.id),
          finding.code,
          show.row(id),
          row ? show.file(row.fileId) : '',
          row?.line ?? '',
          row ? show.origin(row.origin) : '',
          row ? show.time(row.time) : '',
          row ? show.action(row.action) : '',
          row ? exclusion(row) : '',
        ]
      }
    }
  }

  function* normalized(origin: Row['origin']) {
    for (const row of rows) {
      if (row.origin !== origin) continue
      const common = [
        show.row(row.id),
        show.file(row.fileId),
        row.line,
        exclusion(row),
        show.time(row.time),
        row.precision,
        show.action(row.action),
      ]
      if (row.origin === 'taostats') {
        yield [
          ...common,
          show.asset(row.token),
          show.amount(row.debit),
          show.amount(row.credit),
          show.amount(row.income),
          show.amount(row.incomeUsd),
          show.amount(row.priceUsd),
          show.amount(row.priceTao),
          show.amount(row.balance),
          show.amount(row.staked),
          show.asset(row.otherToken),
          show.wallet(row.wallet),
          show.network(row.network),
          show.block(row.block),
          show.extrinsic(row.extrinsic),
        ]
      } else {
        yield [
          ...common,
          show.amount(row.sent),
          show.asset(row.sentToken),
          show.amount(row.received),
          show.asset(row.receivedToken),
          show.amount(row.fee),
          show.asset(row.feeToken),
          show.wallet(row.sentWallet),
          show.wallet(row.receivedWallet),
          show.tx(row.txId ?? (row.txHash ? '' : row.tx)),
          show.txHash(row.txHash ?? ''),
        ]
      }
    }
  }
  const common: Column[] = [rowId, fileId, csvLine, excluded, utc, precision, action]
  const sourceCounts: Column[] = scope
    ? [
        ['Original rows', 17, 'count'],
        ['Selected', 14, 'count'],
        ['Outside', 14, 'count'],
        ['Unassigned', 16, 'count'],
        ['Partial', 13, 'count'],
        ['Excluded in scope', 19, 'count'],
      ]
    : [
        ['Rows', 12, 'count'],
        ['Excluded', 15, 'count'],
      ]

  return xlsx(
    [
      summary,
      {
        name: 'Findings',
        tab: 'BA532F',
        note: 'Filter by level or decision. See Evidence for all linked row IDs and Decisions for the review notes.',
        columns: [
          findingId,
          decision,
          ['Level', 14],
          code,
          ['Finding', 38, 'label'],
          ['First row', 17, 'ref'],
          ['Rows', 11, 'count'],
          ['Detail', 62],
          ['Next check', 52],
        ],
        rows: table(findings, (f) => [
          show.finding(f.id),
          status(choice(f)),
          level(f.severity),
          f.code,
          f.title,
          show.row(f.refs[0] ?? ''),
          f.refs.length,
          f.detail,
          f.next,
        ]),
      },
      {
        name: 'Decisions',
        tab: 'B97F28',
        note: redacted
          ? 'Review status at export. Private notes are withheld from this copy.'
          : 'Review status and notes at export. A decision does not change the source records or the totals.',
        columns: [findingId, decision, ['Review note', 60], code, ['Finding', 45, 'label']],
        rows: table(findings, (f) => [
          show.finding(f.id),
          status(choice(f)),
          show.note(decisions[f.id]?.note ?? ''),
          f.code,
          f.title,
        ]),
      },
      {
        name: 'Evidence',
        tab: 'B97F28',
        note: 'One line per finding and linked row. Match Row ID to Taostats or CoinTracker and File ID to Sources. Findings without row references have no entries here.',
        columns: [findingId, code, rowId, fileId, csvLine, ['Source', 18], utc, action, excluded],
        rows: evidence(),
      },
      {
        name: 'Totals',
        tab: '29726F',
        note: 'Taostats only. Debits include fees and registration debits. Income USD is a subtotal of reported values and may be incomplete.',
        columns: [
          wallet,
          network,
          asset,
          ['Rows', 12, 'count'],
          amount('Debits'),
          amount('Credits'),
          amount('Income'),
          amount('Income USD'),
          amount('Fees'),
          amount('Registration debits'),
          ['Unpriced', 15, 'count'],
        ],
        rows: table(totals, (t) => [
          show.wallet(t.wallet),
          show.network(t.network),
          show.asset(t.token),
          t.rows,
          show.amount(t.debits),
          show.amount(t.credits),
          show.amount(t.income),
          show.amount(t.incomeUsd),
          show.amount(t.fees),
          show.amount(t.burns),
          t.unpriced,
        ]),
      },
      {
        name: 'Taostats',
        tab: '29726F',
        note: 'Normalized source rows, including exclusions. Exact quantities and prices are text. Blank values are unavailable. Precision records the source time resolution.',
        columns: [
          ...common,
          asset,
          amount('Debit'),
          amount('Credit'),
          amount('Income'),
          amount('Income USD'),
          amount('Price USD'),
          amount('Price TAO'),
          amount('Balance'),
          amount('Staked'),
          ['Other asset', 18],
          wallet,
          network,
          ['Block', 18, 'ref'],
          ['Extrinsic ID', 32],
        ],
        rows: normalized('taostats'),
      },
      {
        name: 'CoinTracker',
        tab: '29726F',
        note: scope
          ? 'Selected wallet only. Partial rows show the selected side and are excluded from matching. Check the original line for withheld amounts, fees and references.'
          : 'Normalized source rows, including exclusions. Each amount uses its adjacent asset. A blank fee or amount is unavailable.',
        columns: [
          ...common,
          amount('Sent'),
          ['Sent asset', 17],
          amount('Received'),
          ['Received asset', 20],
          amount('Fee'),
          ['Fee asset', 16],
          ['Sent wallet', 33],
          ['Received wallet', 33],
          ['Transaction ID', 43],
          ['Transaction hash', 55],
        ],
        rows: normalized('cointracker'),
      },
      {
        name: 'Ties',
        tab: '516D87',
        note: 'Swaps pair Taostats rows. Compatible amounts and times identify candidates. They cannot prove two rows describe the same transaction. Verify wallet scope, time precision and filters independently. A fresh export can change links and finding IDs. Assets retain their original labels.',
        columns: [
          ['Link type', 18, 'label'],
          ['Taostats row', 20, 'ref'],
          ['CSV line A', 16, 'count'],
          ['Time A (UTC)', 30, 'ref'],
          ['Source B', 18],
          ['Linked row', 20, 'ref'],
          ['CSV line B', 16, 'count'],
          ['Time B (UTC)', 30, 'ref'],
          ['Asset A', 16, 'label'],
          amount('Amount A'),
          ['Asset B', 16, 'label'],
          amount('Amount B'),
        ],
        rows: table(ties, (tie) => {
          const a = byId.get(tie.a)
          const b = byId.get(tie.b)
          const [assetA, unitsA] = linkedAmount(a, tie.type, false)
          const [assetB, unitsB] = linkedAmount(b, tie.type, true)
          return [
            tie.type,
            show.row(tie.a),
            a?.line ?? '',
            show.time(a?.time ?? ''),
            b ? show.origin(b.origin) : '',
            show.row(tie.b),
            b?.line ?? '',
            show.time(b?.time ?? ''),
            show.asset(assetA),
            show.amount(unitsA),
            show.asset(assetB),
            show.amount(unitsB),
          ]
        }),
      },
      {
        name: 'Sources',
        tab: '516D87',
        note: scope
          ? 'Original rows = selected + outside + unassigned. All Taostats rows are selected. Time ranges use valid timestamps from selected rows, including exclusions. Partial rows count as both selected and excluded. ' +
            (redacted
              ? 'Filenames use aliases and file hashes are withheld.'
              : 'SHA-256 covers the original file bytes, including omitted lines. A blank means no digest was available.')
          : redacted
            ? 'Filenames use aliases and file hashes are withheld. The time range covers valid timestamps, including excluded rows.'
            : 'Match the file ID to each row. Time ranges include excluded rows with valid timestamps. A blank SHA-256 means no digest was available.',
        columns: [
          fileId,
          ['Source', 18],
          scope ? ['Filename alias', 19] : ['Filename', 43],
          ...sourceCounts,
          ['First time (UTC)', 30, 'ref'],
          ['Last time (UTC)', 30, 'ref'],
          ['SHA-256', 76, 'ref'],
        ],
        rows: table(sources, (source) => {
          const file = byFile.get(source.id)
          const counts = scopeByFile.get(source.id)
          return [
            show.file(source.id),
            show.origin(source.origin),
            showFilename(source),
            source.count,
            ...(scope
              ? [
                  counts?.selected ?? source.count,
                  counts?.outside ?? 0,
                  counts?.unassigned ?? 0,
                  counts?.partial ?? 0,
                ]
              : []),
            file?.excluded ?? 0,
            show.time(file?.first ?? ''),
            show.time(file?.last ?? ''),
            show.note(source.sha256),
          ]
        }),
      },
    ],
    banner,
  )
}
