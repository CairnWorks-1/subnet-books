import { useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  CaretLeft,
  CaretRight,
  FileCsv,
  MagnifyingGlass,
  LinkSimple,
  WarningCircle,
} from '@phosphor-icons/react'
import type { Report, Row, Source, Tie } from '../engine/model'
import { display, money } from '../engine/amounts'
import { Modal, plural } from './common'

export const originName = (r: Row | Source) => (r.origin === 'taostats' ? 'Taostats' : 'CoinTracker')
export const eventName = (action: string) =>
  action ? (action[0].toUpperCase() + action.slice(1)).replace(/_/g, ' ') : 'Unclassified'
export function utc(r: Row) {
  if (!r.time) return 'No valid time'
  const clock = r.time
    .replace('T', ' ')
    .replace('Z', '')
    .replace(/\.000$/, '')
  return (r.precision === 'minute' ? clock.slice(0, 16) : clock) + (r.precision !== 'day' ? ' UTC' : '')
}
export function entry(r: Row) {
  if (r.origin === 'cointracker') {
    const items = []
    if (r.sent && r.sent !== '0') items.push('−' + display(r.sent) + ' ' + r.sentToken)
    if (r.received && r.received !== '0') items.push('+' + display(r.received) + ' ' + r.receivedToken)
    if (r.fee && r.fee !== '0') items.push('Fee ' + display(r.fee) + ' ' + r.feeToken)
    return items.join('  ·  ') || '—'
  }
  if (r.action === 'balance') return display(r.balance || r.staked) + ' ' + r.token
  const amt = r.income || (r.debit && r.debit !== '0' ? r.debit : r.credit || r.debit)
  if (!amt) return '—'
  return (r.debit && r.debit !== '0' ? '−' : amt === '0' ? '' : '+') + display(amt) + ' ' + r.token
}

export function shorten(value: string, n = 17) {
  return value.length > n ? value.slice(0, n - 7) + '…' + value.slice(-6) : value
}

export function rowIndex(report: Report) {
  const rows = new Map(report.rows.map((r) => [r.id, r]))
  const files = new Map(report.sources.map((s) => [s.id, s]))
  const links = new Map<string, { id: string; kind: Tie['type'] }[]>()
  for (const t of report.ties) {
    const left = links.get(t.a) ?? [],
      right = links.get(t.b) ?? []
    left.push({ id: t.b, kind: t.type })
    right.push({ id: t.a, kind: t.type })
    links.set(t.a, left)
    links.set(t.b, right)
  }
  const flagged = new Map<string, string[]>()
  for (const f of report.findings)
    for (const id of f.refs) {
      const notices = flagged.get(id) ?? []
      if (!notices.includes(f.id)) notices.push(f.id)
      flagged.set(id, notices)
    }
  return { rows, files, links, flagged }
}
export type Index = ReturnType<typeof rowIndex>

export function Evidence({
  row,
  index,
  open,
  annotation,
}: {
  row: Row
  index: Index
  open: (r: Row) => void
  annotation?: string
}) {
  const file = index.files.get(row.fileId)
  return (
    <button className="evidence" onClick={() => open(row)}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex gap-1.5 items-center text-sm font-medium">
          {annotation ? (
            <>
              <LinkSimple />
              {annotation}
            </>
          ) : (
            <>
              <FileCsv />
              {originName(row)}
            </>
          )}
          <span className="subtle">/</span>
          {eventName(row.action)}
        </span>
        <span className="amount">{entry(row)}</span>
      </div>
      <span className="flex mt-1.5 items-center gap-1.5 justify-between">
        <span className="meta truncate">
          {file?.name} · line {row.line}
        </span>
        <ArrowRight className="shrink-0" />
      </span>
    </button>
  )
}
export function PageNav({
  count,
  page,
  length,
  change,
}: {
  count: number
  page: number
  length: number
  change: (n: number) => void
}) {
  const pages = Math.ceil(count / length)
  return pages > 1 ? (
    <div className="pagination flex gap-3 items-center justify-between">
      <span>
        {page * length + 1}–{Math.min((page + 1) * length, count)} of {count.toLocaleString('en-US')}
      </span>
      <span className="inline-flex items-center gap-2">
        <button
          className="icon-button"
          aria-label="Previous page"
          disabled={page === 0}
          onClick={() => change(page - 1)}
        >
          <CaretLeft />
        </button>
        {page + 1} / {pages}
        <button
          className="icon-button"
          aria-label="Next page"
          disabled={page >= pages - 1}
          onClick={() => change(page + 1)}
        >
          <CaretRight />
        </button>
      </span>
    </div>
  ) : null
}

export function RowDialog({
  row,
  index,
  close,
  open,
  review,
}: {
  row: Row
  index: Index
  close: () => void
  open: (r: Row) => void
  review: (id: string) => void
}) {
  const fields: [string, string][] = [
    ['File', index.files.get(row.fileId)?.name || ''],
    ['When', utc(row)],
    ['Type', eventName(row.action)],
    ['Status', row.excluded ? 'Excluded from totals and links' : 'Included for review'],
  ]
  if (row.origin === 'taostats') {
    fields.push(
      ['Token', row.token],
      ['Wallet', row.wallet],
      ['Network', row.network],
      ['Block', row.block],
      ['Extrinsic', row.extrinsic],
      ['Related asset', row.otherToken],
      ['Debit', row.debit],
      ['Credit', row.credit],
      ['Daily income', row.income],
      ['Daily USD value', row.incomeUsd],
      ['Price in USD', row.priceUsd],
      ['Price in TAO', row.priceTao],
      ['Balance', row.balance],
      ['Staked', row.staked],
    )
  } else {
    fields.push(
      ['Sent', row.sent ? row.sent + ' ' + row.sentToken : ''],
      ['Received', row.received ? row.received + ' ' + row.receivedToken : ''],
      ['Fee', row.fee ? row.fee + ' ' + row.feeToken : ''],
      ['Sent wallet', row.sentWallet],
      ['Received wallet', row.receivedWallet],
      ['Transaction ID', row.txId || ''],
      ['Transaction hash', row.txHash || ''],
    )
  }
  const links = index.links.get(row.id)
  const issues = index.flagged.get(row.id)
  return (
    <Modal title={originName(row) + ' · line ' + row.line} sub="Source evidence" onClose={close}>
      <dl className="row-fields">
        {fields
          .filter((item) => item[1])
          .map(([name, val]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{val}</dd>
            </div>
          ))}
      </dl>
      {issues?.length && (
        <div className="mt-4 flex gap-2 flex-wrap">
          {issues.map((id) => (
            <button key={id} className="link" onClick={() => review(id)}>
              <WarningCircle />
              View finding {id}
            </button>
          ))}
        </div>
      )}
      {links?.length && (
        <>
          <h3 className="mt-6 mb-3">Related rows</h3>
          {links.map((link, i) => (
            <Evidence
              key={i}
              index={index}
              annotation={link.kind === 'swap' ? 'Other side' : 'Candidate ' + link.kind}
              open={open}
              row={index.rows.get(link.id)!}
            />
          ))}
        </>
      )}
      <div className="modal-actions flex justify-end">
        <button onClick={close} className="btn">
          Close row
        </button>
      </div>
    </Modal>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}
export function RowList({
  rows,
  index,
  open,
  file,
  setFile,
}: {
  rows: Row[]
  index: Index
  open: (r: Row) => void
  file: string
  setFile: (v: string) => void
}) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [status, setStatus] = useState('all')
  const query = useDeferredValue(q.trim().toLowerCase())
  const items = useMemo(
    () =>
      rows.filter((r) => {
        if (file && file !== r.fileId) return false
        if (
          (status === 'flagged' && !index.flagged.has(r.id)) ||
          (status === 'linked' && !index.links.has(r.id)) ||
          (status === 'excluded' && !r.excluded)
        )
          return false
        if (!query) return true
        return [
          r.id,
          r.time,
          r.action,
          eventName(r.action),
          originName(r),
          entry(r),
          r.line,
          ...(r.origin === 'taostats'
            ? [r.token, r.otherToken, r.block, r.extrinsic, r.wallet, r.priceUsd, r.network]
            : [
                r.txId,
                r.txHash,
                r.receivedToken,
                r.sentToken,
                r.feeToken,
                r.sentWallet,
                r.receivedWallet,
              ]),
        ]
          .join(' ')
          .toLowerCase()
          .includes(query)
      }),
    [rows, index, file, query, status],
  )
  const length = 45
  const current = Math.max(0, Math.min(page, Math.ceil(items.length / length) - 1))
  return (
    <div className="panel">
      <div className="row-controls flex flex-wrap items-center gap-3">
        <label className="searchbox flex flex-auto items-center gap-2">
          <MagnifyingGlass />
          <input
            aria-label="Search rows"
            placeholder="Find a token, block or amount…"
            value={q}
            onChange={(e) => {
              setPage(0)
              setQ(e.target.value)
            }}
          />
        </label>
        <select
          aria-label="Source file"
          className="control"
          value={file}
          onChange={(e) => {
            setPage(0)
            setFile(e.target.value)
          }}
        >
          <option value="">All files</option>
          {Array.from(index.files.values()).map((f) => (
            <option key={f.id} value={f.id}>
              {f.id} · {f.name}
            </option>
          ))}
        </select>
        <select
          className="control"
          aria-label="Row status"
          value={status}
          onChange={(e) => {
            setPage(0)
            setStatus(e.target.value)
          }}
        >
          <option value="all">All rows</option>
          <option value="flagged">With findings</option>
          <option value="linked">With links</option>
          <option value="excluded">Excluded</option>
        </select>
      </div>
      {items.length === 0 ? (
        <Empty>
          No rows match.{' '}
          <button
            className="link"
            onClick={() => {
              setQ('')
              setFile('')
              setStatus('all')
              setPage(0)
            }}
          >
            Clear filters
          </button>
        </Empty>
      ) : (
        <>
          <div className="table-wrap">
            <table className="records">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Source</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Review</th>
                  <th>
                    <span className="sr-only">View</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.slice(current * length, (current + 1) * length).map((row) => (
                  <tr key={row.id} onClick={() => open(row)}>
                    <td className="mono">{utc(row)}</td>
                    <td>
                      {originName(row)} <span className="meta mono">{row.id}</span>
                    </td>
                    <td>{eventName(row.action)}</td>
                    <td className="mono">{entry(row)}</td>
                    <td>
                      {row.excluded ? (
                        <span className="sensitive">Excluded</span>
                      ) : index.flagged.has(row.id) ? (
                        <span className="sensitive">{index.flagged.get(row.id)?.join(', ')}</span>
                      ) : index.links.has(row.id) ? (
                        plural(index.links.get(row.id)!.length, 'link')
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <button
                        aria-label={'Inspect ' + row.id}
                        onClick={(e) => {
                          e.stopPropagation()
                          open(row)
                        }}
                        className="icon-button"
                      >
                        <ArrowRight />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PageNav count={items.length} page={current} length={length} change={setPage} />
          <p className="table-note">
            {plural(items.length, 'row')} · All times in UTC. Select a row for source fields and
            candidate links.
          </p>
        </>
      )}
    </div>
  )
}

export function Totals({ report }: { report: Report }) {
  return (
    <div className="panel">
      <p className="table-note">
        Totals use eligible Taostats rows only. Registration costs and fees are included in debits. The
        USD column sums reported daily income values only.
      </p>
      {report.totals.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Token</th>
                <th>Wallet</th>
                <th>Rows</th>
                <th>Credits</th>
                <th>Debits</th>
                <th>Registration</th>
                <th>Fees</th>
                <th>Daily income</th>
                <th>Income USD</th>
                <th>Price gaps</th>
              </tr>
            </thead>
            <tbody>
              {report.totals.map((t, i) => (
                <tr key={i}>
                  <td className="font-semibold">{t.token}</td>
                  <td title={t.wallet} className="mono">
                    {shorten(t.wallet, 12)}
                    <br />
                    <small>{t.network}</small>
                  </td>
                  <td className="mono">{t.rows.toLocaleString('en-US')}</td>
                  {[t.credits, t.debits, t.burns, t.fees, t.income].map((v, j) => (
                    <td className="mono" key={j}>
                      {display(v)}
                    </td>
                  ))}
                  <td className="mono" title={t.incomeUsd}>
                    {money(t.incomeUsd)}
                  </td>
                  <td className={'mono ' + (t.unpriced ? 'sensitive' : '')}>{t.unpriced}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No eligible source amounts.</Empty>
      )}
      <p className="table-note">
        A dash indicates an unavailable value. Income is separate from credits. Values can be incomplete
        when rows were excluded or prices are missing.
      </p>
    </div>
  )
}
export function Sources({ report, select }: { report: Report; select: (f: string) => void }) {
  const counts = useMemo(() => {
    const c = new Map<string, number>()
    for (const r of report.rows) if (r.excluded) c.set(r.fileId, (c.get(r.fileId) ?? 0) + 1)
    return c
  }, [report])
  const scoped = new Map(report.scope?.sources.map((s) => [s.fileId, s]))
  return (
    <div className="panel">
      {report.scope && (
        <p className="table-note">
          Filenames are hidden for this review. Match each ID to its original import position.
          Fingerprints cover the entire file, including rows left out of the review.
        </p>
      )}
      {report.sources.map((s) => {
        const filter = scoped.get(s.id)
        return (
          <div key={s.id} className="source-tile">
            <div className="flex gap-3 items-center">
              <FileCsv className="shrink-0" size={24} />
              <div className="min-w-0 grow">
                <h3 className="wrap-any">{s.name}</h3>
                <p className="meta mt-1">
                  {s.id} · {originName(s)} · {plural(s.count, 'original row')}
                  {filter
                    ? ' · ' +
                      filter.selected +
                      ' selected · ' +
                      filter.outside +
                      ' outside · ' +
                      filter.unassigned +
                      ' unassigned · ' +
                      filter.partial +
                      ' partial'
                    : ''}{' '}
                  · {counts.get(s.id) ?? 0} excluded from matching
                </p>
              </div>
              <button className="link shrink-0" onClick={() => select(s.id)}>
                Rows <ArrowRight />
              </button>
            </div>
            <details className="mt-2 ml-9">
              <summary>SHA-256 fingerprint</summary>
              <code className="mono wrap-any">{s.sha256}</code>
            </details>
          </div>
        )
      })}
    </div>
  )
}
